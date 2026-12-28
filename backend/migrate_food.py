"""Explicit PostgreSQL migrations, independent of the historical SQLite importer."""

from pathlib import Path
from hashlib import sha256
from storage import get_conn


def migrate():
    with get_conn() as conn:
        conn.execute("SELECT pg_advisory_xact_lock(6271401)")
        conn.execute("CREATE SCHEMA IF NOT EXISTS food")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS food.schema_migrations (name text PRIMARY KEY, digest text NOT NULL, applied timestamptz DEFAULT now())"
        )
        for file in sorted(
            Path(__file__).parent.joinpath("migrations", "food").glob("*.sql")
        ):
            sql = file.read_text(encoding="utf8")
            digest = sha256(sql.encode()).hexdigest()
            row = conn.execute(
                "SELECT digest FROM food.schema_migrations WHERE name=%s", (file.name,)
            ).fetchone()
            if row:
                if digest != row["digest"]:
                    raise RuntimeError(f"已执行脚本被修改 {file.name}")
                continue
            conn.execute(sql)
            conn.execute(
                "INSERT INTO food.schema_migrations(name,digest) VALUES(%s,%s)",
                (file.name, digest),
            )
            print("Applied", file.name)


if __name__ == "__main__":
    migrate()
