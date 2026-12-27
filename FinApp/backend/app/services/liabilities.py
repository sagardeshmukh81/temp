"""Liabilities (future-ready module): loans and other debts with balance history."""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..calculations.money import ZERO
from ..calculations.networth import HistoricLiability
from ..errors import ValidationFailed
from ..models import Liability, LiabilityBalanceHistory
from ..schemas import BalanceIn, LiabilityIn
from .common import DEFAULT_HOUSEHOLD_ID, check_person, get_or_404, person_ref, resolve_institution, today


def liability_dict(l: Liability) -> dict:
    return {
        "id": l.id,
        "description": l.description,
        "liability_type": l.liability_type,
        "institution": None if l.institution is None else {"id": l.institution.id, "name": l.institution.name},
        "borrower": person_ref(l.borrower),
        "principal": l.principal,
        "outstanding_amount": l.outstanding_amount,
        "interest_rate": l.interest_rate,
        "emi_amount": l.emi_amount,
        "start_date": l.start_date,
        "end_date": l.end_date,
        "valuation_date": l.valuation_date,
        "closed_date": l.closed_date,
        "active": l.active,
        "notes": l.notes,
    }


def _load(s: Session) -> list[Liability]:
    return list(s.scalars(select(Liability).where(Liability.household_id == DEFAULT_HOUSEHOLD_ID).order_by(Liability.description)).unique())


def list_liabilities(s: Session, include_closed: bool = False) -> list[dict]:
    return [liability_dict(l) for l in _load(s) if include_closed or l.active]


def total_outstanding(s: Session) -> Decimal:
    return sum((l.outstanding_amount for l in _load(s) if l.active and l.outstanding_amount is not None), ZERO)


def _add_balance(s: Session, l: Liability, on, balance: Decimal) -> None:
    s.add(LiabilityBalanceHistory(liability_id=l.id, balance_date=on, balance=balance))
    s.flush()
    latest = s.scalars(
        select(LiabilityBalanceHistory)
        .where(LiabilityBalanceHistory.liability_id == l.id)
        .order_by(LiabilityBalanceHistory.balance_date.desc(), LiabilityBalanceHistory.id.desc())
        .limit(1)
    ).one()
    l.outstanding_amount, l.valuation_date = latest.balance, latest.balance_date


def save_liability(s: Session, data: LiabilityIn, liability_id: int | None = None) -> dict:
    l = get_or_404(s, Liability, liability_id, "Liability") if liability_id else Liability(household_id=DEFAULT_HOUSEHOLD_ID)
    check_person(s, data.borrower_id)
    try:
        old_balance, old_date = l.outstanding_amount, l.valuation_date
        l.description = data.description
        l.liability_type = data.liability_type
        l.institution_id = resolve_institution(s, data.institution_id, data.institution_name)
        l.borrower_id = data.borrower_id
        l.principal = data.principal
        l.interest_rate = data.interest_rate
        l.emi_amount = data.emi_amount
        l.start_date = data.start_date
        l.end_date = data.end_date
        l.notes = data.notes
        s.add(l)
        s.flush()
        if data.outstanding_amount is not None:
            on = data.valuation_date or today()
            if data.outstanding_amount != old_balance or on != old_date:
                _add_balance(s, l, on, data.outstanding_amount)
        s.commit()
    except Exception:
        s.rollback()
        raise
    return liability_dict(l)


def add_balance(s: Session, liability_id: int, data: BalanceIn) -> dict:
    l = get_or_404(s, Liability, liability_id, "Liability")
    if data.balance_date > today():
        raise ValidationFailed("Balance date cannot be in the future")
    _add_balance(s, l, data.balance_date, data.balance)
    s.commit()
    return liability_dict(l)


def balance_history(s: Session, liability_id: int) -> list[dict]:
    get_or_404(s, Liability, liability_id, "Liability")
    rows = s.scalars(
        select(LiabilityBalanceHistory)
        .where(LiabilityBalanceHistory.liability_id == liability_id)
        .order_by(LiabilityBalanceHistory.balance_date, LiabilityBalanceHistory.id)
    )
    return [{"id": r.id, "balance_date": r.balance_date, "balance": r.balance} for r in rows]


def close_liability(s: Session, liability_id: int) -> dict:
    l = get_or_404(s, Liability, liability_id, "Liability")
    l.active, l.closed_date = False, today()
    s.commit()
    return liability_dict(l)


def historic_liabilities(s: Session) -> list[HistoricLiability]:
    hist: dict[int, list] = {}
    for r in s.scalars(select(LiabilityBalanceHistory).order_by(LiabilityBalanceHistory.balance_date, LiabilityBalanceHistory.id)):
        hist.setdefault(r.liability_id, []).append((r.balance_date, r.balance))
    return [HistoricLiability(l.start_date, l.closed_date, tuple(hist.get(l.id, []))) for l in _load(s)]
