"""Use an isolated disposable database. Never fall back to the project database."""

import os
from uuid import uuid4

import pyotp
import pytest
import storage
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from migrate_food import migrate
from psycopg.conninfo import conninfo_to_dict

url = os.getenv("FOOD_TEST_URL", "")
if not url:
    pytest.skip("set FOOD_TEST_URL for isolated PostgreSQL", allow_module_level=True)
params = conninfo_to_dict(url)
assert (
    params.get("host") == "127.0.0.1"
    and params.get("user") == "foodtest"
    and params.get("port") == "55483"
)
storage.DATABASE_URL = url
os.environ["FOOD_MASTER_KEY"] = Fernet.generate_key().decode()
os.environ["ALLOWED_ORIGINS"] = "https://testserver"
import main
from food.auth import cipher, passwords


@pytest.fixture(scope="module")
def client():
    migrate()
    migrate()
    secret = pyotp.random_base32()
    with storage.get_conn() as c:
        c.execute("TRUNCATE food.admins, food.limits CASCADE")
        c.execute(
            "INSERT INTO food.admins(username,password_hash,secret) VALUES('owner',%s,%s)",
            (passwords.hash("testing-password"), cipher().encrypt(secret.encode())),
        )
    c = TestClient(
        main.app,
        base_url="https://testserver",
        headers={"origin": "https://testserver"},
    )
    assert c.get("/api/food/auth/me").status_code == 401
    res = c.post(
        "/api/food/auth/login",
        json={
            "username": "owner",
            "password": "testing-password",
            "code": pyotp.TOTP(secret).now(),
        },
    )
    assert res.status_code == 200, res.text
    assert "HttpOnly" in res.headers["set-cookie"]
    c.headers["x-csrf-token"] = res.json()["csrf"]
    yield c
    assert c.post("/api/food/auth/logout").is_success
    assert c.get("/api/food/auth/me").status_code == 401


def test_auth(client):
    assert client.get("/api/food/auth/me").is_success
    assert (
        client.post(
            "/api/food/auth/logout-all", headers={"origin": "https://invalid.test"}
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/food/auth/logout-all", headers={"x-csrf-token": "wrong"}
        ).status_code
        == 403
    )
    assert client.get("/api/food/health").is_success


def test_history(client):
    assert client.get("/api/profile").is_success
    assert client.post("/api/analyze", json={"text": "风很轻"}).is_success
    assert len(client.get("/api/history").json()) == 1
    assert TestClient(main.app).get("/api/history").json() == []


def operation(kind, data, base=0):
    return {
        "op": str(uuid4()),
        "kind": kind,
        "id": data["id"],
        "base": base,
        "value": data,
    }


def test_sync(client):
    path = "/api/food/admin/sync/"
    assert TestClient(main.app).get(path + "pull").status_code == 401
    shop = {"id": str(uuid4()), "name": "小店", "note": "secret"}
    rid = str(uuid4())
    draw = {
        "id": str(uuid4()),
        "at": 999,
        "roundId": rid,
        "shop": {"id": shop["id"], "name": "小店"},
        "pools": [],
        "fortune": {"sign": "好", "poem": "诗", "tip": "吃"},
    }
    meal = {
        "id": str(uuid4()),
        "at": 1000,
        "roundId": rid,
        "drawId": draw["id"],
        "shopId": shop["id"],
        "shop": draw["shop"],
    }
    batch = {
        "operations": [
            operation("shops", shop),
            operation("rounds", {"id": rid, "scope": [], "at": 998}),
            operation("draws", draw),
            operation("meals", meal),
        ]
    }
    res = client.post(path + "push", json=batch)
    assert res.is_success, res.text
    assert client.post(path + "push", json=batch).json() == res.json()
    assert (
        len(
            [
                r
                for r in client.get(path + "pull").json()["rows"]
                if r["kind"] == "meals"
            ]
        )
        == 1
    )
    shop["name"] = "改名"
    stale = operation("shops", shop)
    assert client.post(path + "push", json={"operations": [stale]}).json()[0][
        "conflict"
    ]
    follow = operation("shops", {**shop, "name": "继续修改"}, 1)
    follow["previous"] = stale["op"]
    assert client.post(path + "push", json={"operations": [follow]}).json()[0][
        "conflict"
    ]
    conflict = client.get(path + "conflicts").json()[0]
    assert conflict["remote_data"]["payload"]["name"] == "小店"
    assert (
        client.post(
            path + "conflicts/" + conflict["id"] + "/resolve?choice=local"
        ).json()["version"]
        == 2
    )
    pool = {"id": str(uuid4()), "name": "私密", "members": [], "visibility": "public"}
    assert (
        client.post(
            path + "push", json={"operations": [operation("pools", pool)]}
        ).status_code
        == 403
    )


def test_share(client):
    path = "/api/food/"
    shop = {"id": str(uuid4()), "name": "牛肉面", "note": "私密", "weight": 123}
    pool = {
        "id": str(uuid4()),
        "members": [shop["id"]],
        "name": "午餐",
        "visibility": "private",
    }
    assert client.post(
        path + "admin/sync/push",
        json={"operations": [operation("shops", shop), operation("pools", pool)]},
    ).is_success
    url = path + "public/pools/" + pool["id"]
    assert client.get(url).status_code == 404
    link = client.post(path + "admin/shares", json={"pool": pool["id"]}).json()
    token = {"token": link["token"]}
    view = client.post(path + "shares/resolve", json=token)
    assert view.is_success and "note" not in view.text and "weight" not in view.text
    assert client.delete(path + "admin/shares/" + link["id"]).is_success
    assert client.post(path + "shares/resolve", json=token).status_code == 404
    assert client.patch(
        path + "admin/pools/" + pool["id"] + "/visibility?visibility=public"
    ).is_success
    assert "牛肉面" in client.get(url).text and "私密" not in client.get(url).text
    result = {"shop": shop, "fortune": {"sign": "好", "poem": "诗", "tip": "吃"}}
    assert client.post(path + "public/result-shares", json=result).status_code == 422
    result["shop"] = {"id": shop["id"], "name": shop["name"]}
    link = client.post(path + "public/result-shares", json=result).json()
    assert client.post(
        path + "shares/resolve", json={"token": link["token"]}
    ).json() == {"result": result}
    with storage.get_conn() as c:
        c.execute("UPDATE food.shares SET expires=now() WHERE id=%s", (link["id"],))
    assert (
        client.post(path + "shares/resolve", json={"token": link["token"]}).status_code
        == 404
    )


def test_map(client, monkeypatch):
    import httpx

    monkeypatch.delenv("AMAP_WEB_KEY", raising=False)
    body = {"lat": 30, "lng": 120, "radius": 500}
    assert client.post("/api/food/maps/search", json=body).status_code == 503
    monkeypatch.setenv("AMAP_WEB_KEY", "test-only")

    def fake(*args, **kw):
        return httpx.Response(
            200,
            request=httpx.Request("GET", "https://example.org"),
            json={
                "status": "1",
                "pois": [{"name": "面馆", "location": "120,30", "id": "1"}],
            },
        )

    monkeypatch.setattr(httpx, "get", fake)
    assert client.post("/api/food/maps/search", json=body).json()[0]["name"] == "面馆"


def test_map_image(client, monkeypatch):
    import httpx

    monkeypatch.setenv("AMAP_WEB_KEY", "test-only")
    body = {"lng": 116.4, "lat": 39.9, "zoom": 14}

    def fake(url, params, timeout):
        assert url == "https://restapi.amap.com/v3/staticmap"
        assert params["key"] == "test-only" and params["size"] == "640*480"
        return httpx.Response(
            200, request=httpx.Request("GET", url), content=b"\x89PNG\r\n\x1a\nhello"
        )

    monkeypatch.setattr(httpx, "get", fake)
    response = client.post("/api/food/maps/image", json=body)
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "no-store"
    assert b"test-only" not in response.content
    for invalid in [{"zoom": 20}, {"lat": 91}, {"url": "https://example.com"}]:
        assert (
            client.post("/api/food/maps/image", json={**body, **invalid}).status_code
            == 422
        )
    monkeypatch.setattr(
        httpx,
        "get",
        lambda *a, **kw: httpx.Response(
            200,
            request=httpx.Request("GET", "https://example.com"),
            json={"info": "test-only"},
        ),
    )
    response = client.post("/api/food/maps/image", json=body)
    assert response.status_code == 503 and "test-only" not in response.text
