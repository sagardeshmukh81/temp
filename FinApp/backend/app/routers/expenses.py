from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import ExpenseIn
from ..serialization import J
from ..services import expenses as svc

router = APIRouter(prefix="/expenses", tags=["expenses"])


def parse_ids(raw: Optional[str]) -> list[int]:
    return [int(x) for x in raw.split(",") if x.strip()] if raw else []


@router.get("")
def list_expenses(
    include_inactive: bool = False,
    category_id: Optional[int] = None,
    person_id: Optional[int] = None,
    frequency: Optional[str] = None,
    kind: Optional[str] = None,
    q: Optional[str] = None,
    s: Session = Depends(get_session),
):
    return J(svc.list_expenses(s, include_inactive, category_id, person_id, frequency, kind, q))


@router.get("/summary")
def summary(exclude_category_ids: Optional[str] = None, as_of: Optional[date] = None, s: Session = Depends(get_session)):
    return J(svc.expense_summary(s, parse_ids(exclude_category_ids), as_of))


@router.get("/trend")
def trend(months: int = 24, exclude_category_ids: Optional[str] = None, s: Session = Depends(get_session)):
    return J(svc.expense_trend(s, months, parse_ids(exclude_category_ids)))


@router.post("")
def create_expense(data: ExpenseIn, s: Session = Depends(get_session)):
    return J(svc.create_expense(s, data), 201)


@router.put("/{expense_id}")
def update_expense(expense_id: int, data: ExpenseIn, s: Session = Depends(get_session)):
    return J(svc.update_expense(s, expense_id, data))


@router.delete("/{expense_id}")
def delete_expense(expense_id: int, permanent: bool = False, s: Session = Depends(get_session)):
    if permanent:
        return J(svc.purge_expense_series(s, expense_id))
    return J(svc.deactivate_expense(s, expense_id))


@router.get("/{expense_id}/history")
def history(expense_id: int, s: Session = Depends(get_session)):
    return J(svc.expense_history(s, expense_id))
