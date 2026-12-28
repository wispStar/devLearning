"""Local disposable test server for tests/admin.mjs. Never expose this server."""

import os
from pathlib import Path

import pyotp
import storage
import uvicorn
from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from psycopg.conninfo import conninfo_to_dict

url = os.environ["FOOD_TEST_URL"]
params = conninfo_to_dict(url)
assert (
    params.get("host") == "127.0.0.1"
    and params.get("user") == "foodtest"
    and params.get("port") == "55483"
)
storage.DATABASE_URL = url
os.environ["FOOD_MASTER_KEY"] = Fernet.generate_key().decode()
os.environ["ALLOWED_ORIGINS"] = "http://localhost:35482"
if not os.environ.get("FOOD_LIVE_MAP"):
    os.environ["AMAP_WEB_KEY"] = ""
from food.auth import cipher, passwords
from main import app
from migrate_food import migrate

out = Path(os.getenv("FOOD_TEST_OUT", Path(__file__).resolve().parents[2] / "out"))
app.mount("/_next", StaticFiles(directory=out / "_next"))


@app.get("/{path:path}")
def page(path: str):
    if path == "food-sw.js":
        return FileResponse(out / path, media_type="application/javascript")
    if path in ("food", "food/manage", "food/history", "food/share", "text-lab", ""):
        return FileResponse(out / ((path or "index") + ".html"))
    raise HTTPException(404)


if __name__ == "__main__":
    migrate()
    with storage.get_conn() as c:
        c.execute("TRUNCATE food.admins,food.limits CASCADE")
        c.execute(
            "INSERT INTO food.admins(username,password_hash,secret) VALUES('owner',%s,%s)",
            (
                passwords.hash("test-password-only"),
                cipher().encrypt(pyotp.random_base32().encode()),
            ),
        )
        from food.auth import digest

        c.execute(
            "INSERT INTO food.recovery_codes SELECT id,%s FROM food.admins",
            (digest("second-device-test"),),
        )

        c.execute(
            "INSERT INTO food.recovery_codes SELECT id,%s FROM food.admins",
            (digest("temporary-recovery"),),
        )
    import subprocess
    import threading
    import time

    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=35482, access_log=False)
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.05)
        if not server.started:
            raise RuntimeError("test server failed")
        subprocess.run(
            ["node", "tests/admin.mjs"],
            cwd=Path(__file__).resolve().parents[2],
            check=True,
        )
    finally:
        server.should_exit = True
        thread.join(5)
