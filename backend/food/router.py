from fastapi import APIRouter, Depends
from storage import get_conn

from . import auth, public, records

router = APIRouter(prefix="/api/food", dependencies=[Depends(auth.origin)])
router.include_router(auth.router)
router.include_router(records.router)
router.include_router(public.router)


@router.get("/health")
def health():
    with get_conn() as conn:
        conn.execute("SELECT 1 FROM food.records LIMIT 1")
    return {"ok": True}
