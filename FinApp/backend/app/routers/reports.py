from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..database import get_session
from ..serialization import J
from ..services import reports as svc
from .expenses import parse_ids

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("")
def catalog():
    return J(svc.catalog())


@router.get("/{key}")
def report(
    key: str,
    format: str = "json",
    as_of: Optional[date] = None,
    start: Optional[date] = None,
    end: Optional[date] = None,
    status: Optional[str] = None,
    scenario_id: Optional[int] = None,
    ids: Optional[str] = None,
    months: Optional[int] = None,
    exclude_category_ids: Optional[str] = None,
    include_inactive: bool = False,
    s: Session = Depends(get_session),
):
    params = {
        "as_of": as_of, "start": start, "end": end, "status": status, "scenario_id": scenario_id,
        "ids": parse_ids(ids) or None, "months": months, "exclude_category_ids": parse_ids(exclude_category_ids),
        "include_inactive": include_inactive,
    }
    title, cols, rows = svc.build(s, key, params)
    stamp = date.today().isoformat()
    if format == "csv":
        return Response(svc.to_csv(cols, rows), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{key}-{stamp}.csv"'})
    if format == "xlsx":
        return Response(svc.to_xlsx(title, cols, rows),
                        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{key}-{stamp}.xlsx"'})
    return J({"key": key, "title": title, "columns": [{"key": c[0], "header": c[1], "type": c[2]} for c in cols], "rows": rows})
