"""Run daily via uv run python -m food.maintenance."""

from storage import get_conn

if __name__ == "__main__":
    with get_conn() as c:
        c.execute("DELETE FROM food.shares WHERE revoked IS NOT NULL OR expires<=now()")
        c.execute("DELETE FROM food.limits WHERE expires<=now()")
        c.execute(
            "DELETE FROM food.sessions WHERE revoked IS NOT NULL OR created<now()-interval '12 hours'"
        )
