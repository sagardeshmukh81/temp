from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import BalanceIn, LiabilityIn
from ..serialization import J
from ..services import liabilities as svc

router = APIRouter(prefix="/liabilities", tags=["liabilities"])


@router.get("")
def list_liabilities(include_closed: bool = False, s: Session = Depends(get_session)):
    return J(svc.list_liabilities(s, include_closed))


@router.post("")
def create_liability(data: LiabilityIn, s: Session = Depends(get_session)):
    return J(svc.save_liability(s, data), 201)


@router.put("/{liability_id}")
def update_liability(liability_id: int, data: LiabilityIn, s: Session = Depends(get_session)):
    return J(svc.save_liability(s, data, liability_id))


@router.delete("/{liability_id}")
def close_liability(liability_id: int, s: Session = Depends(get_session)):
    return J(svc.close_liability(s, liability_id))


@router.get("/{liability_id}/history")
def history(liability_id: int, s: Session = Depends(get_session)):
    return J(svc.balance_history(s, liability_id))


@router.post("/{liability_id}/balances")
def add_balance(liability_id: int, data: BalanceIn, s: Session = Depends(get_session)):
    return J(svc.add_balance(s, liability_id, data), 201)
