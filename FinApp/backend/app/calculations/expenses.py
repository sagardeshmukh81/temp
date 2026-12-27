"""Household expense calculations (pure).

Monthly equivalent: monthly = amount, quarterly = amount / 3, annual = amount / 12.
One-time expenses have NO monthly equivalent and are always reported separately;
they never enter recurring monthly/annual totals.
"""
from __future__ import annotations

import calendar
from collections import OrderedDict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Iterable, Sequence

from .money import ZERO, percent

MONTHS_PER_PERIOD = {"monthly": Decimal(1), "quarterly": Decimal(3), "annual": Decimal(12)}
ONE_TIME = "one_time"


@dataclass(frozen=True)
class ExpenseRecord:
    id: int
    series_id: str
    description: str
    amount: Decimal
    frequency: str
    effective_from: date
    effective_to: date | None = None
    active: bool = True
    category_id: int | None = None
    category: str | None = None
    person: str | None = None
    expense_date: date | None = None


def monthly_equivalent(amount: Decimal, frequency: str) -> Decimal | None:
    if frequency == ONE_TIME:
        return None
    return amount / MONTHS_PER_PERIOD[frequency]


def annual_equivalent(amount: Decimal, frequency: str) -> Decimal | None:
    m = monthly_equivalent(amount, frequency)
    return None if m is None else m * 12


def is_current(e: ExpenseRecord) -> bool:
    return e.active and e.effective_to is None


def is_effective_on(e: ExpenseRecord, on: date) -> bool:
    if e.frequency == ONE_TIME:
        return False
    return e.effective_from <= on and (e.effective_to is None or e.effective_to > on)


def _group(rows: Iterable[tuple[str, Decimal]]) -> list[dict]:
    g: "OrderedDict[str, Decimal]" = OrderedDict()
    for k, v in rows:
        g[k] = g.get(k, ZERO) + v
    grand = sum(g.values(), ZERO)
    return [
        {"key": k, "monthly": v, "annual": v * 12, "percent": percent(v, grand)}
        for k, v in sorted(g.items(), key=lambda kv: kv[1], reverse=True)
    ]


def summarize_recurring(expenses: Sequence[ExpenseRecord], exclude_category_ids: Iterable[int] = ()) -> dict:
    """Summary of the given (already date-filtered) recurring expense versions."""
    excluded = set(exclude_category_ids)
    recurring = [e for e in expenses if e.frequency != ONE_TIME]
    included = [e for e in recurring if e.category_id not in excluded]
    excluded_rows = [e for e in recurring if e.category_id in excluded]
    monthly = sum((monthly_equivalent(e.amount, e.frequency) for e in included), ZERO)  # type: ignore[misc]
    excluded_monthly = sum((monthly_equivalent(e.amount, e.frequency) for e in excluded_rows), ZERO)  # type: ignore[misc]
    return {
        "monthly_total": monthly,
        "annual_total": monthly * 12,
        "excluded_monthly": excluded_monthly,
        "count": len(included),
        "by_category": _group((e.category or "Uncategorised", monthly_equivalent(e.amount, e.frequency)) for e in included),  # type: ignore[misc]
        "by_person": _group((e.person or "Household", monthly_equivalent(e.amount, e.frequency)) for e in included),  # type: ignore[misc]
        "by_frequency": _group((e.frequency, monthly_equivalent(e.amount, e.frequency)) for e in included),  # type: ignore[misc]
    }


def summarize_one_time(expenses: Sequence[ExpenseRecord], year: int | None = None) -> dict:
    rows = [e for e in expenses if e.frequency == ONE_TIME and e.active and e.effective_to is None]
    if year is not None:
        rows = [e for e in rows if e.expense_date and e.expense_date.year == year]
    by_year: "OrderedDict[int, Decimal]" = OrderedDict()
    for e in sorted(rows, key=lambda e: e.expense_date or date.min):
        y = e.expense_date.year if e.expense_date else 0
        by_year[y] = by_year.get(y, ZERO) + e.amount
    return {
        "total": sum((e.amount for e in rows), ZERO),
        "count": len(rows),
        "by_year": [{"year": y or None, "total": v} for y, v in by_year.items()],
    }


def month_end(year: int, month: int) -> date:
    return date(year, month, calendar.monthrange(year, month)[1])


def months_back(today: date, n: int) -> list[tuple[int, int]]:
    out = []
    y, m = today.year, today.month
    for _ in range(n):
        out.append((y, m))
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return list(reversed(out))


def monthly_trend(
    versions: Sequence[ExpenseRecord],
    months: Sequence[tuple[int, int]],
    today: date,
    exclude_category_ids: Iterable[int] = (),
) -> list[dict]:
    """Recurring run-rate at each month end (or today for the current month) plus one-time spend in the month.

    Uses the full version history, so an expense edited in June shows its old
    amount for May and the new amount from June onwards.
    """
    excluded = set(exclude_category_ids)
    rows = [v for v in versions if v.category_id not in excluded]
    out = []
    for y, m in months:
        point = min(month_end(y, m), today)
        recurring = sum(
            (monthly_equivalent(v.amount, v.frequency) for v in rows if is_effective_on(v, point)),  # type: ignore[misc]
            ZERO,
        )
        one_time = sum(
            (
                v.amount
                for v in rows
                if v.frequency == ONE_TIME and v.active and v.effective_to is None
                and v.expense_date and v.expense_date.year == y and v.expense_date.month == m
            ),
            ZERO,
        )
        out.append({"period": f"{y:04d}-{m:02d}", "recurring": recurring, "one_time": one_time})
    return out


def annual_trend(monthly: Sequence[dict]) -> list[dict]:
    """Calendar-year totals built from :func:`monthly_trend` points (partial years flagged)."""
    years: "OrderedDict[str, dict]" = OrderedDict()
    for p in monthly:
        y = p["period"][:4]
        row = years.setdefault(y, {"period": y, "recurring": ZERO, "one_time": ZERO, "months": 0})
        row["recurring"] += p["recurring"]
        row["one_time"] += p["one_time"]
        row["months"] += 1
    for row in years.values():
        row["partial"] = row["months"] < 12
    return list(years.values())
