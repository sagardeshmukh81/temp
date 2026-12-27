"""Household expense register with version history.

A *series* is one logical expense; each row is a version valid from
``effective_from`` until ``effective_to`` (exclusive). The latest row of a series
(highest id) is its current state. Material edits of recurring expenses (amount,
frequency, category, person) close the current version and add a new one, so
history is never overwritten. One-time expenses are dated events and are
corrected in place.
"""
from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..calculations import expenses as ec
from ..errors import ValidationFailed
from ..models import Expense, ExpenseCategory
from ..schemas import ExpenseIn
from .common import DEFAULT_HOUSEHOLD_ID, check_person, get_or_404, person_ref, today


def _record(e: Expense) -> ec.ExpenseRecord:
    return ec.ExpenseRecord(
        id=e.id,
        series_id=e.series_id,
        description=e.description,
        amount=e.amount,
        frequency=e.frequency,
        effective_from=e.effective_from,
        effective_to=e.effective_to,
        active=e.active,
        category_id=e.category_id,
        category=e.category.name if e.category else None,
        person=e.person.name if e.person else None,
        expense_date=e.expense_date,
    )


def expense_dict(e: Expense, versions: int | None = None) -> dict:
    return {
        "id": e.id,
        "series_id": e.series_id,
        "description": e.description,
        "category": None if e.category is None else {"id": e.category.id, "name": e.category.name},
        "person": person_ref(e.person),
        "amount": e.amount,
        "frequency": e.frequency,
        "recurring": e.recurring,
        "monthly_equivalent": ec.monthly_equivalent(e.amount, e.frequency),
        "annual_equivalent": ec.annual_equivalent(e.amount, e.frequency),
        "expense_date": e.expense_date,
        "effective_from": e.effective_from,
        "effective_to": e.effective_to,
        "active": e.active,
        "notes": e.notes,
        "versions": versions,
    }


def _all_versions(s: Session) -> list[Expense]:
    return list(
        s.scalars(select(Expense).where(Expense.household_id == DEFAULT_HOUSEHOLD_ID).order_by(Expense.id)).unique()
    )


def _latest_per_series(rows: list[Expense]) -> tuple[list[Expense], dict[str, int]]:
    latest: dict[str, Expense] = {}
    counts: dict[str, int] = {}
    for e in rows:
        latest[e.series_id] = e  # rows ordered by id -> last wins
        counts[e.series_id] = counts.get(e.series_id, 0) + 1
    return list(latest.values()), counts


def list_expenses(
    s: Session,
    include_inactive: bool = False,
    category_id: int | None = None,
    person_id: int | None = None,
    frequency: str | None = None,
    kind: str | None = None,  # recurring | one_time
    q: str | None = None,
) -> list[dict]:
    rows, counts = _latest_per_series(_all_versions(s))
    if not include_inactive:
        rows = [e for e in rows if e.active]
    if category_id:
        rows = [e for e in rows if e.category_id == category_id]
    if person_id:
        rows = [e for e in rows if e.person_id == person_id]
    if frequency:
        rows = [e for e in rows if e.frequency == frequency]
    if kind == "recurring":
        rows = [e for e in rows if e.frequency != ec.ONE_TIME]
    elif kind == "one_time":
        rows = [e for e in rows if e.frequency == ec.ONE_TIME]
    if q:
        n = q.lower()
        rows = [e for e in rows if n in f"{e.description} {e.notes or ''} {e.category.name if e.category else ''}".lower()]
    rows.sort(key=lambda e: (e.category.sort_order if e.category else 999, e.description.lower()))
    return [expense_dict(e, counts[e.series_id]) for e in rows]


def _validate(s: Session, data: ExpenseIn) -> None:
    if data.category_id is not None:
        get_or_404(s, ExpenseCategory, data.category_id, "Expense category")
    check_person(s, data.person_id)


def create_expense(s: Session, data: ExpenseIn) -> dict:
    _validate(s, data)
    t = today()
    one_time = data.frequency == ec.ONE_TIME
    expense_date = data.expense_date or (t if one_time else None)
    e = Expense(
        household_id=DEFAULT_HOUSEHOLD_ID,
        series_id=str(uuid.uuid4()),
        description=data.description,
        category_id=data.category_id,
        person_id=data.person_id,
        amount=data.amount,
        frequency=data.frequency,
        recurring=not one_time,
        expense_date=expense_date,
        effective_from=data.effective_from or (expense_date if one_time else t),
        effective_to=None if data.active else t,
        active=data.active,
        notes=data.notes,
    )
    try:
        s.add(e)
        s.commit()
    except Exception:
        s.rollback()
        raise
    return expense_dict(e, 1)


def _latest_of(s: Session, e: Expense) -> Expense:
    return s.scalars(select(Expense).where(Expense.series_id == e.series_id).order_by(Expense.id.desc()).limit(1)).one()


def update_expense(s: Session, expense_id: int, data: ExpenseIn) -> dict:
    e = get_or_404(s, Expense, expense_id, "Expense")
    if _latest_of(s, e).id != e.id:
        raise ValidationFailed("Only the current version of an expense can be edited")
    _validate(s, data)
    t = today()
    one_time = data.frequency == ec.ONE_TIME
    material = (
        data.amount != e.amount
        or data.frequency != e.frequency
        or data.category_id != e.category_id
        or data.person_id != e.person_id
    )
    try:
        if not e.active and data.active:
            # Reactivation always starts a new version from today (or the given date).
            new = _clone(e, data, effective_from=data.effective_from or t)
            s.add(new)
            target = new
        elif material and not one_time and e.frequency != ec.ONE_TIME and e.active:
            start = data.effective_from or t
            if start < e.effective_from:
                raise ValidationFailed("New version cannot start before the current version")
            if start == e.effective_from:
                _assign(e, data)  # same-day correction
                target = e
            else:
                e.effective_to = start
                new = _clone(e, data, effective_from=start)
                s.add(new)
                target = new
        else:
            _assign(e, data)
            if one_time:
                e.expense_date = data.expense_date or e.expense_date or t
                e.effective_from = e.expense_date
            target = e
        if not data.active and target.active:
            target.active = False
            target.effective_to = t if target.effective_from <= t else target.effective_from
        s.commit()
    except Exception:
        s.rollback()
        raise
    count = s.scalar(select(func.count()).select_from(Expense).where(Expense.series_id == target.series_id))
    return expense_dict(target, count)


def _assign(e: Expense, data: ExpenseIn) -> None:
    e.description = data.description
    e.category_id = data.category_id
    e.person_id = data.person_id
    e.amount = data.amount
    e.frequency = data.frequency
    e.recurring = data.frequency != ec.ONE_TIME
    e.notes = data.notes


def _clone(e: Expense, data: ExpenseIn, effective_from: date) -> Expense:
    new = Expense(
        household_id=e.household_id,
        series_id=e.series_id,
        expense_date=data.expense_date if data.frequency == ec.ONE_TIME else None,
        effective_from=effective_from,
        effective_to=None,
        active=True,
    )
    _assign(new, data)
    return new


def deactivate_expense(s: Session, expense_id: int) -> dict:
    e = get_or_404(s, Expense, expense_id, "Expense")
    e = _latest_of(s, e)
    t = today()
    e.active = False
    e.effective_to = t if e.effective_from <= t else e.effective_from
    s.commit()
    return expense_dict(e)


def purge_expense_series(s: Session, expense_id: int) -> dict:
    e = get_or_404(s, Expense, expense_id, "Expense")
    s.execute(delete(Expense).where(Expense.series_id == e.series_id))
    s.commit()
    return {"deleted": True}


def expense_history(s: Session, expense_id: int) -> list[dict]:
    e = get_or_404(s, Expense, expense_id, "Expense")
    rows = s.scalars(select(Expense).where(Expense.series_id == e.series_id).order_by(Expense.id))
    return [expense_dict(r) for r in rows]


# ----------------------------------------------------------------- analytics


def _records_effective(s: Session, as_of: date | None) -> list[ec.ExpenseRecord]:
    recs = [_record(e) for e in _all_versions(s)]
    if as_of is None:
        return [r for r in recs if ec.is_current(r)]
    return [r for r in recs if ec.is_effective_on(r, as_of)]


def current_monthly_expenses(s: Session, as_of: date | None = None) -> Decimal | None:
    """Recurring monthly expense run-rate. None (missing) when no recurring expense is recorded."""
    recs = [r for r in _records_effective(s, as_of) if r.frequency != ec.ONE_TIME]
    if not recs:
        return None
    return ec.summarize_recurring(recs)["monthly_total"]


def expense_summary(s: Session, exclude_category_ids: list[int] | None = None, as_of: date | None = None) -> dict:
    recs = _records_effective(s, as_of)
    all_recs = [_record(e) for e in _all_versions(s)]
    t = as_of or today()
    out = ec.summarize_recurring(recs, exclude_category_ids or [])
    out["one_time_this_year"] = ec.summarize_one_time(all_recs, t.year)
    out["one_time_all"] = ec.summarize_one_time(all_recs)
    out["as_of"] = as_of
    out["has_data"] = bool(recs)
    return out


def expense_trend(s: Session, months: int = 24, exclude_category_ids: list[int] | None = None) -> dict:
    t = today()
    versions = [_record(e) for e in _all_versions(s)]
    monthly = ec.monthly_trend(versions, ec.months_back(t, max(1, min(months, 240))), t, exclude_category_ids or [])
    return {"monthly": monthly, "annual": ec.annual_trend(monthly)}
