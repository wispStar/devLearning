import json
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from storage import get_conn

from .auth import admin, audit

owner_dependency = Depends(admin)
router = APIRouter(prefix="/admin")
Kind = Literal["shops", "pools", "settings", "rounds", "draws", "events", "meals"]


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", allow_inf_nan=False, str_strip_whitespace=True
    )


class Named(Strict):
    id: UUID
    name: str = Field(min_length=1, max_length=150)


class Shop(Named):
    address: str = ""
    dishes: list[Named] = []
    price: float | None = Field(default=None, ge=0, le=999999)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    hours: str = ""
    updated: int = 0


class Restaurant(Shop):
    weight: float = Field(default=1, ge=0, le=100000)
    tags: list[str] = []
    note: str = ""
    provider: str = ""
    poi: str = ""


class Pool(Named):
    members: list[UUID]
    visibility: Literal["private", "public"] = "private"


class Settings(Strict):
    id: UUID
    include: list[UUID]
    exclude: list[UUID]
    all: bool = False
    open: bool = False
    prefer: bool = False
    recent: bool = False
    unique: bool = True
    explore: bool = False
    remember: bool = True


class Timed(Strict):
    id: UUID
    at: int = Field(gt=0, lt=8640000000000000)


class Round(Timed):
    temporary: bool = False
    scope: list[UUID]
    ended: int | None = None
    reason: str = ""


class Fortune(Strict):
    sign: str
    poem: str
    tip: str


class Result(Strict):
    shop: Shop
    fortune: Fortune


class Draw(Timed, Result):
    roundId: UUID
    pools: list[Named]


class Event(Timed):
    roundId: UUID
    drawId: UUID
    type: Literal["排除"]


class Meal(Timed):
    shop: Shop
    shopId: UUID
    drawId: UUID | None = None
    roundId: UUID | None = None
    confirmed: int | None = None
    count: int = 0
    pools: list[Named] = []


models = {
    "shops": Restaurant,
    "pools": Pool,
    "settings": Settings,
    "rounds": Round,
    "draws": Draw,
    "events": Event,
    "meals": Meal,
}


class Op(Strict):
    op: UUID
    kind: Kind
    id: UUID
    base: int = Field(ge=0)
    previous: UUID | None = None
    value: dict | None


class Batch(Strict):
    operations: list[Op] = Field(min_length=1, max_length=200)


def record(c, owner, kind, id):
    return c.execute(
        "SELECT version,payload FROM food.records WHERE owner_id=%s AND kind=%s AND id=%s",
        (owner, kind, id),
    ).fetchone() or {"version": 0, "payload": None}


def valid_hours(value):
    return all(
        re.fullmatch(
            r"(?:[1-7]+\s+)?(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d",
            s.strip(),
        )
        for s in re.split("[;；\n]+", value)
    )


def validate(c, owner, op, previous, online=False):
    if op.value is None:
        if op.kind not in ("shops", "pools", "meals"):
            raise HTTPException(422, "该记录不可删除")
        return None
    if len(json.dumps(op.value, ensure_ascii=False)) > 200000:
        raise HTTPException(413, "单条数据过大")
    try:
        model = models[op.kind].model_validate(op.value)
    except ValidationError:
        raise HTTPException(422, "数据格式错误，请检查内容")
    if model.id != op.id:
        raise HTTPException(422, "记录标识不一致")
    if op.kind in ("draws", "events") and previous:
        raise HTTPException(409, "历史抽签记录不可覆盖")
    shop = model if op.kind == "shops" else getattr(model, "shop", None)
    if shop and (
        (shop.lat is None) != (shop.lng is None)
        or (shop.hours and not valid_hours(shop.hours))
    ):
        raise HTTPException(422, "无效坐标或营业时间")
    if op.kind == "pools":
        if not online and model.visibility != (previous or {}).get(
            "visibility", "private"
        ):
            raise HTTPException(403, "请通过在线权限接口修改可见性")
        if len(set(model.members)) != len(model.members):
            raise HTTPException(422, "重复店铺")
    if op.kind == "meals":
        if model.shop.id != model.shopId or bool(model.drawId) != bool(model.roundId):
            raise HTTPException(422, "用餐关联错误")
        if model.drawId:
            draw = record(c, owner, "draws", model.drawId)["payload"]
            if (
                not draw
                or draw["roundId"] != str(model.roundId)
                or draw["shop"]["id"] != str(model.shopId)
            ):
                raise HTTPException(422, "食签关联错误")
    if (
        op.kind in ("draws", "events")
        and not record(c, owner, "rounds", model.roundId)["payload"]
    ):
        raise HTTPException(422, "轮次不存在")
    return model.model_dump(mode="json", exclude_unset=True)


def apply(c, owner, op, online=False):
    saved = c.execute(
        "SELECT result FROM food.operations WHERE owner_id=%s AND id=%s", (owner, op.op)
    ).fetchone()
    if saved:
        return saved["result"]
    prev = record(c, owner, op.kind, op.id)
    result = {"op": str(op.op), "version": prev["version"]}
    dependency = (
        c.execute(
            "SELECT result FROM food.operations WHERE owner_id=%s AND id=%s",
            (owner, op.previous),
        ).fetchone()
        if op.previous
        else None
    )
    if op.base != prev["version"] or (
        op.previous and (not dependency or dependency["result"].get("conflict"))
    ):
        result["conflict"] = True
    else:
        value = validate(c, owner, op, prev["payload"], online)
        try:
            with c.transaction():
                c.execute(
                    """INSERT INTO food.records(owner_id,kind,id,payload,version) VALUES(%s,%s,%s,%s,1)
                ON CONFLICT(owner_id,kind,id) DO UPDATE SET payload=excluded.payload,version=food.records.version+1,seq=DEFAULT,updated=now()""",
                    (
                        owner,
                        op.kind,
                        op.id,
                        Jsonb(value) if value is not None else None,
                    ),
                )
            result["version"] += 1
            if op.kind == "pools" and value is None:
                c.execute(
                    "UPDATE food.shares SET revoked=now() WHERE owner_id=%s AND pool_id=%s",
                    (owner, op.id),
                )
            audit(c, owner, op.kind, op.id)
        except UniqueViolation:
            result["conflict"] = True
    if result.get("conflict"):
        c.execute(
            "INSERT INTO food.conflicts(owner_id,id,local_data,remote_data) VALUES(%s,%s,%s,%s)",
            (owner, op.op, Jsonb(op.model_dump(mode="json")), Jsonb(prev)),
        )
    c.execute(
        "INSERT INTO food.operations VALUES(%s,%s,%s,now())",
        (owner, op.op, Jsonb(result)),
    )
    return result


def lock(c, owner):
    # Serialize commits for the owner so a later cursor cannot hide earlier writes.
    c.execute("SELECT id FROM food.admins WHERE id=%s FOR UPDATE", (owner,))


@router.post("/sync/push")
def push(batch: Batch, owner=owner_dependency):
    with get_conn() as c:
        lock(c, owner)
        return [apply(c, owner, op) for op in batch.operations]


@router.get("/sync/pull")
def pull(cursor: int = 0, owner=owner_dependency):
    with get_conn() as c:
        rows = c.execute(
            """SELECT kind,id,payload AS value,version,seq FROM food.records
        WHERE owner_id=%s AND seq>%s ORDER BY seq LIMIT 500""",
            (owner, cursor),
        ).fetchall()
        return {
            "rows": rows,
            "cursor": rows[-1]["seq"] if rows else cursor,
            "more": len(rows) == 500,
        }


@router.get("/sync/conflicts")
def conflicts(owner=owner_dependency):
    with get_conn() as c:
        return c.execute(
            "SELECT id,local_data,remote_data FROM food.conflicts WHERE owner_id=%s ORDER BY created",
            (owner,),
        ).fetchall()


@router.post("/sync/conflicts/{id}/resolve")
def resolve(id: UUID, choice: Literal["local", "remote"], owner=owner_dependency):
    from uuid import uuid4

    with get_conn() as c:
        lock(c, owner)
        row = c.execute(
            "DELETE FROM food.conflicts WHERE owner_id=%s AND id=%s RETURNING *",
            (owner, id),
        ).fetchone()
        if not row:
            raise HTTPException(404, "冲突已处理")
        if choice == "local":
            op = Op(**row["local_data"])
            op.op = uuid4()
            op.previous = None
            op.base = row["remote_data"]["version"]
            if op.kind == "pools" and op.value:
                op.value["visibility"] = (row["remote_data"]["payload"] or {}).get(
                    "visibility", "private"
                )
            return apply(c, owner, op)
        return {"ok": True}


@router.patch("/pools/{id}/visibility")
def visibility(
    id: UUID, visibility: Literal["private", "public"], owner=owner_dependency
):
    from uuid import uuid4

    with get_conn() as c:
        lock(c, owner)
        current = record(c, owner, "pools", id)
        if not current["payload"]:
            raise HTTPException(404, "请先同步美食池")
        current["payload"]["visibility"] = visibility
        if visibility == "private":
            c.execute(
                "UPDATE food.shares SET revoked=now() WHERE owner_id=%s AND pool_id=%s",
                (owner, id),
            )
        return apply(
            c,
            owner,
            Op(
                op=uuid4(),
                kind="pools",
                id=id,
                base=current["version"],
                value=current["payload"],
            ),
            True,
        )
