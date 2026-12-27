from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import FDEstimateIn, FDRenewIn, FDStatusIn, FixedDepositIn
from ..serialization import J
from ..services import assets as asset_svc
from ..services import fixed_deposits as svc

router = APIRouter(prefix="/fixed-deposits", tags=["fixed deposits"])


@router.get("")
def list_fds(
    status: Optional[str] = None,
    institution_id: Optional[int] = None,
    holder_id: Optional[int] = None,
    maturity_from: Optional[date] = None,
    maturity_to: Optional[date] = None,
    purpose: Optional[str] = None,
    q: Optional[str] = None,
    s: Session = Depends(get_session),
):
    return J(svc.list_fds(s, status, institution_id, holder_id, maturity_from, maturity_to, purpose, q))


@router.get("/summary")
def summary(s: Session = Depends(get_session)):
    return J(svc.fd_summary(s))


@router.post("/estimate")
def estimate(data: FDEstimateIn):
    return J(svc.estimate(data))


@router.post("")
def create_fd(data: FixedDepositIn, s: Session = Depends(get_session)):
    return J(svc.create_fd(s, data), 201)


@router.put("/{asset_id}")
def update_fd(asset_id: int, data: FixedDepositIn, s: Session = Depends(get_session)):
    return J(svc.update_fd(s, asset_id, data))


@router.post("/{asset_id}/status")
def set_status(asset_id: int, data: FDStatusIn, s: Session = Depends(get_session)):
    return J(svc.set_status(s, asset_id, data))


@router.post("/{asset_id}/renew")
def renew(asset_id: int, data: FDRenewIn, s: Session = Depends(get_session)):
    return J(svc.renew_fd(s, asset_id, data), 201)


@router.delete("/{asset_id}")
def delete_fd(asset_id: int, s: Session = Depends(get_session)):
    """Permanent removal for mistakes. Use status Closed to retire a real deposit."""
    return J(asset_svc.purge_asset(s, asset_id))
