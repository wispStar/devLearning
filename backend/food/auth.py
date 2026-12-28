import hashlib
import hmac
import os
import secrets
import time

import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from storage import get_conn

COOKIE = "__Host-food"
passwords = PasswordHasher()


def cipher():
    key = os.getenv("FOOD_MASTER_KEY")
    if not key:
        raise HTTPException(503, "管理员尚未配置")
    return Fernet(key.encode())


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def csrf(token):
    return hmac.new(
        os.environ["FOOD_MASTER_KEY"].encode(), token.encode(), "sha256"
    ).hexdigest()


def origin(req: Request):
    if req.method != "GET" and req.headers.get("origin") not in os.getenv(
        "ALLOWED_ORIGINS", ""
    ).split(","):
        raise HTTPException(403, "请求来源不允许")


def limit(req, name, count, seconds, scope=None):
    subject = scope or req.client.host
    bucket = digest(name + ":" + subject)
    with get_conn() as c:
        row = c.execute(
            """INSERT INTO food.limits VALUES (%s,1,now()+%s*interval '1 second')
            ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN food.limits.expires<=now() THEN 1 ELSE food.limits.hits+1 END,
            expires=CASE WHEN food.limits.expires<=now() THEN excluded.expires ELSE food.limits.expires END RETURNING hits""",
            (bucket, seconds),
        ).fetchone()
    if row["hits"] > count:
        raise HTTPException(429, "请求频繁，请稍后再试")


def audit(c, owner, action, target=None):
    c.execute(
        "INSERT INTO food.audit(owner_id,action,target) VALUES(%s,%s,%s)",
        (owner, action, target),
    )


def admin(req: Request):
    token = req.cookies.get(COOKIE, "")
    if not token or not os.getenv("FOOD_MASTER_KEY"):
        raise HTTPException(401, "请先登录")
    if req.method != "GET" and not hmac.compare_digest(
        csrf(token), req.headers.get("x-csrf-token", "")
    ):
        raise HTTPException(403, "请刷新页面后重试")
    with get_conn() as c:
        row = c.execute(
            """UPDATE food.sessions s SET seen=now() FROM food.admins a
          WHERE s.digest=%s AND s.owner_id=a.id AND a.enabled AND s.revoked IS NULL
          AND s.seen>now()-interval '30 minutes' AND s.created>now()-interval '12 hours'
          RETURNING s.owner_id""",
            (digest(token),),
        ).fetchone()
    if not row:
        raise HTTPException(401, "登录已过期")
    return row["owner_id"]


owner_dependency = Depends(admin)
router = APIRouter(prefix="/auth")


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(max_length=256)
    code: str = Field(max_length=64)


@router.post("/login")
def login(body: Credentials, req: Request, res: Response):
    key = cipher()
    limit(req, "login", 10, 300)
    limit(req, "account", 25, 600, "owner")
    denied = HTTPException(401, "账号、密码或动态验证码错误")
    with get_conn() as c:
        user = c.execute(
            "SELECT * FROM food.admins WHERE enabled FOR UPDATE"
        ).fetchone()
        if not user:
            raise denied
        try:
            passwords.verify(user["password_hash"], body.password)
        except VerificationError:
            raise denied
        if body.username != user["username"]:
            raise denied
        owner = user["id"]
        step = int(time.time()) // 30
        totp = pyotp.TOTP(key.decrypt(bytes(user["secret"])).decode())
        if step > user["last_step"] and totp.verify(body.code, for_time=step * 30):
            c.execute("UPDATE food.admins SET last_step=%s WHERE id=%s", (step, owner))
        elif not c.execute(
            "DELETE FROM food.recovery_codes WHERE owner_id=%s AND digest=%s RETURNING digest",
            (owner, digest(body.code)),
        ).fetchone():
            raise denied
        token = secrets.token_urlsafe(32)
        c.execute(
            "INSERT INTO food.sessions(digest,owner_id) VALUES (%s,%s)",
            (digest(token), owner),
        )
        audit(c, owner, "login")
    res.set_cookie(
        COOKIE,
        token,
        max_age=43200,
        secure=True,
        httponly=True,
        samesite="strict",
        path="/",
    )
    return {"id": owner, "csrf": csrf(token)}


@router.get("/me")
def me(req: Request, owner=owner_dependency):
    return {"id": owner, "csrf": csrf(req.cookies[COOKIE])}


@router.post("/logout")
def logout(req: Request, res: Response):
    # Origin is enforced even when revoking an expired session after offline logout.
    token = req.cookies.get(COOKIE)
    if token:
        if os.getenv("FOOD_MASTER_KEY") and not hmac.compare_digest(
            csrf(token), req.headers.get("x-csrf-token", "")
        ):
            with get_conn() as c:
                if c.execute(
                    "SELECT 1 FROM food.sessions WHERE digest=%s AND revoked IS NULL AND seen>now()-interval '30 minutes' AND created>now()-interval '12 hours'",
                    (digest(token),),
                ).fetchone():
                    raise HTTPException(403, "缺少退出凭据")
        with get_conn() as c:
            row = c.execute(
                "UPDATE food.sessions SET revoked=now() WHERE digest=%s RETURNING owner_id",
                (digest(token),),
            ).fetchone()
            if row:
                audit(c, row["owner_id"], "logout")
    res.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict")
    return {"ok": True}


@router.post("/logout-all")
def logout_all(owner=owner_dependency):
    with get_conn() as c:
        c.execute("UPDATE food.sessions SET revoked=now() WHERE owner_id=%s", (owner,))
        audit(c, owner, "logout-all")
    return {"ok": True}
