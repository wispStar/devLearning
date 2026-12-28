"""Take a full custom-format backup before migration. Credentials never enter argv."""

import os
import subprocess
from pathlib import Path
from datetime import datetime, timezone
from psycopg.conninfo import conninfo_to_dict
from storage import DATABASE_URL


def backup(url=DATABASE_URL, folder=None):
    params = conninfo_to_dict(url)
    dest = Path(folder or os.getenv("FOOD_BACKUP_DIR") or Path.home() / "food-backups")
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = dest / datetime.now(timezone.utc).strftime(
        "before-food-%Y%m%dT%H%M%S%fZ.dump"
    )
    env = os.environ.copy()
    for k in [
        "host",
        "port",
        "user",
        "password",
        "dbname",
        "sslmode",
        "sslcert",
        "sslkey",
        "sslrootcert",
    ]:
        if k in params:
            env["PG" + ("DATABASE" if k == "dbname" else k.upper())] = params[k]
    with path.open("xb") as out:
        path.chmod(0o600)
        subprocess.run(
            ["pg_dump", "--no-password", "-Fc"], env=env, stdout=out, check=True
        )
    subprocess.run(
        ["pg_restore", "--list", str(path)], stdout=subprocess.DEVNULL, check=True
    )
    print("Backup verified", path)
    return path


if __name__ == "__main__":
    backup()
