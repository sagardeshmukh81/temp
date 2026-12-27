from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import AssetIn, ValuationIn
from ..serialization import J
from ..services import assets as svc

router = APIRouter(tags=["assets"])


@router.get("/assets")
def list_assets(
    kind: Optional[str] = None,
    purpose: Optional[str] = None,
    holder_id: Optional[int] = None,
    category_id: Optional[int] = None,
    institution_id: Optional[int] = None,
    q: Optional[str] = None,
    include_closed: bool = False,
    s: Session = Depends(get_session),
):
    return J(svc.list_assets(s, kind, purpose, holder_id, category_id, institution_id, q, include_closed))


@router.post("/assets")
def create_asset(data: AssetIn, s: Session = Depends(get_session)):
    return J(svc.create_asset(s, data), 201)


@router.get("/assets/summary/current")
def current_summary(s: Session = Depends(get_session)):
    return J(svc.current_assets_summary(s))


@router.get("/assets/summary/retirement")
def retirement_summary(s: Session = Depends(get_session)):
    return J(svc.retirement_summary(s))


@router.get("/assets/{asset_id}")
def get_asset(asset_id: int, s: Session = Depends(get_session)):
    return J(svc.get_asset(s, asset_id))


@router.put("/assets/{asset_id}")
def update_asset(asset_id: int, data: AssetIn, s: Session = Depends(get_session)):
    return J(svc.update_asset(s, asset_id, data))


@router.delete("/assets/{asset_id}")
def delete_asset(asset_id: int, permanent: bool = False, closed_on: Optional[date] = None, s: Session = Depends(get_session)):
    if permanent:
        return J(svc.purge_asset(s, asset_id))
    return J(svc.close_asset(s, asset_id, closed_on))


@router.post("/assets/{asset_id}/reopen")
def reopen_asset(asset_id: int, s: Session = Depends(get_session)):
    return J(svc.reopen_asset(s, asset_id))


@router.get("/assets/{asset_id}/history")
def history(asset_id: int, s: Session = Depends(get_session)):
    return J(svc.valuation_history(s, asset_id))


@router.post("/assets/{asset_id}/valuations")
def add_valuation(asset_id: int, data: ValuationIn, s: Session = Depends(get_session)):
    return J(svc.add_valuation(s, asset_id, data), 201)
