import os
import secrets
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.types.json import Jsonb
from pydantic import Field
from storage import get_conn

from .auth import admin, audit, digest, limit
from .records import Result, Strict, lock, record

owner_dependency = Depends(admin)
router = APIRouter()
missing = HTTPException(404, "内容不存在或已失效")


def pool_view(c, owner, id, public=False):
    pool = record(c, owner, "pools", id)["payload"]
    if not pool or (public and pool.get("visibility") != "public"):
        raise missing
    rows = c.execute(
        """SELECT payload FROM food.records WHERE owner_id=%s AND kind='shops'
        AND id=ANY(%s::uuid[]) AND payload IS NOT NULL""",
        (owner, pool["members"]),
    ).fetchall()
    shops = []
    for row in rows:
        s = row["payload"]
        shops.append(
            {
                key: s[key]
                for key in (
                    "id",
                    "name",
                    "dishes",
                    "price",
                    "address",
                    "hours",
                    "lat",
                    "lng",
                    "updated",
                )
                if key in s
            }
        )
    return {"id": id, "name": pool["name"], "shops": shops}


@router.get("/public/pools")
def pools():
    with get_conn() as c:
        return c.execute("""SELECT r.id, r.payload->>'name' AS name FROM food.records r JOIN food.admins a ON a.id=r.owner_id
         WHERE a.enabled AND r.kind='pools' AND r.payload->>'visibility'='public'""").fetchall()


@router.get("/public/pools/{id}")
def public_pool(id: UUID):
    with get_conn() as c:
        row = c.execute("SELECT id FROM food.admins WHERE enabled").fetchone()
        if not row:
            raise missing
        return pool_view(c, row["id"], id, True)


class Share(Strict):
    pool: UUID | None = None
    result: Result | None = None


def grant(c, body, owner=None):
    if bool(body.pool) == bool(body.result):
        raise HTTPException(422, "请选择一个分享对象")
    if body.pool and (not owner or not record(c, owner, "pools", body.pool)["payload"]):
        raise missing
    if body.result:
        s = body.result.shop
        if (s.lat is None) != (s.lng is None):
            raise HTTPException(422, "无效坐标")
        if s.hours:
            from .records import valid_hours

            if not valid_hours(s.hours):
                raise HTTPException(422, "无效营业时间")
    value = (
        body.result.model_dump(mode="json", exclude_unset=True) if body.result else None
    )
    if value and len(str(value)) > 12000:
        raise HTTPException(413, "分享过大")
    token = secrets.token_urlsafe(32)
    row = c.execute(
        """INSERT INTO food.shares(owner_id,digest,pool_id,snapshot,expires)
      VALUES(%s,%s,%s,%s,now()+%s*interval '1 day') RETURNING id,expires""",
        (
            owner,
            digest(token),
            body.pool,
            Jsonb(value) if value else None,
            7 if body.pool else 1,
        ),
    ).fetchone()
    audit(c, owner, "share", row["id"])
    return {**row, "token": token}


@router.post("/admin/shares")
def share(body: Share, owner=owner_dependency):
    with get_conn() as c:
        lock(c, owner)
        return grant(c, body, owner)


@router.get("/admin/shares")
def list_shares(owner=owner_dependency):
    with get_conn() as c:
        return c.execute(
            "SELECT id,pool_id,expires FROM food.shares WHERE owner_id=%s AND revoked IS NULL AND expires>now() ORDER BY expires",
            (owner,),
        ).fetchall()


@router.delete("/admin/shares/{id}")
def revoke(id: UUID, owner=owner_dependency):
    with get_conn() as c:
        if not c.execute(
            "UPDATE food.shares SET revoked=now() WHERE id=%s AND owner_id=%s RETURNING id",
            (id, owner),
        ).fetchone():
            raise missing
        audit(c, owner, "revoke", id)
    return {"ok": True}


@router.post("/public/result-shares")
def guest_share(body: Result, req: Request):
    limit(req, "guest-share", 12, 3600)
    limit(req, "guest-global", 300, 86400, "global")
    with get_conn() as c:
        return grant(c, Share(result=body))


class Token(Strict):
    token: str = Field(max_length=100)


@router.post("/shares/resolve")
def resolve(body: Token, req: Request):
    limit(req, "resolve", 120, 60)
    with get_conn() as c:
        row = c.execute(
            """SELECT owner_id,pool_id,snapshot FROM food.shares WHERE digest=%s
          AND revoked IS NULL AND expires>now() AND (owner_id IS NULL OR EXISTS
          (SELECT 1 FROM food.admins WHERE enabled AND id=owner_id))""",
            (digest(body.token),),
        ).fetchone()
        if not row:
            raise missing
        if row["pool_id"]:
            return {"pool": pool_view(c, row["owner_id"], row["pool_id"])}
        return {"result": row["snapshot"]}


class Point(Strict):
    lng: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class Search(Point):
    gps: bool = False
    include_center: bool = False
    radius: int = Field(ge=100, le=5000)


def map_request(req, path, **params):
    key = os.getenv("AMAP_WEB_KEY")
    if not key:
        raise HTTPException(503, "地图服务未配置，可继续使用已有美食池")
    limit(req, "map-global", int(os.getenv("AMAP_DAILY_LIMIT", "300")), 86400, "global")
    return httpx.get(
        "https://restapi.amap.com/" + path, params={"key": key, **params}, timeout=5
    ).raise_for_status()


class MapView(Point):
    zoom: int = Field(ge=3, le=18)


@router.post("/maps/image")
def map_image(body: MapView, req: Request):
    # Fixed dimensions and upstream path. Never expose the provider URL or Key.
    limit(req, "map-image", 24, 60)
    try:
        response = map_request(
            req,
            "v3/staticmap",
            location=f"{body.lng:.6f},{body.lat:.6f}",
            zoom=body.zoom,
            size="640*480",
        )
        image = response.content
        if image.startswith(b"\x89PNG\r\n\x1a\n") and len(image) <= 3_000_000:
            return Response(
                image,
                media_type="image/png",
                headers={"X-Content-Type-Options": "nosniff"},
            )
    except httpx.HTTPError:
        pass
    raise HTTPException(503, "地图暂时无法显示，请使用店铺列表")


@router.post("/maps/search")
def search(body: Search, req: Request):
    limit(req, "map", 10, 60)

    def call(path, **params):
        data = map_request(req, path, **params).json()
        if data.get("status") != "1":
            raise ValueError()
        return data

    try:
        point = f"{body.lng},{body.lat}"
        if body.gps:
            point = call(
                "v3/assistant/coordinate/convert", locations=point, coordsys="gps"
            )["locations"]
        data = call(
            "v5/place/around",
            location=point,
            types="050000",
            radius=body.radius,
            page_size=25,
            sortrule="distance",
            show_fields="business",
        )
        shops = []
        for p in data["pois"]:
            lng, lat = map(float, p["location"].split(","))
            shops.append(
                {
                    "id": uuid4(),
                    "provider": "amap",
                    "poi": p["id"],
                    "name": p["name"],
                    "address": p.get("address") or "",
                    "lng": lng,
                    "lat": lat,
                    "distance": p.get("distance") or None,
                    "price": (p.get("business") or {}).get("cost") or None,
                }
            )
        if body.include_center:
            lng, lat = map(float, point.split(","))
            return {"shops": shops, "center": {"lng": lng, "lat": lat}}
        return shops
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(503, "地图服务暂不可用，请稍后重试") from None
