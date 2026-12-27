"""Fixed-deposit calculations (pure).

Expected Interest = Expected Maturity Amount - Principal (spec 4.4). The maturity
amount is entered manually; :func:`estimate_maturity_amount` is an optional helper
offered in the UI and never overwrites a manual figure on its own.
"""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from .money import HUNDRED, ZERO, percent, q2, safe_sub

COMPOUNDING_PER_YEAR = {"monthly": 12, "quarterly": 4, "half_yearly": 2, "annual": 1}


@dataclass(frozen=True)
class FDRecord:
    id: int
    description: str
    principal: Decimal
    status: str
    institution: str | None = None
    holder: str | None = None
    interest_rate: Decimal | None = None
    start_date: date | None = None
    maturity_date: date | None = None
    expected_maturity_amount: Decimal | None = None
    actual_maturity_amount: Decimal | None = None


def expected_interest(fd: FDRecord) -> Decimal | None:
    return safe_sub(fd.expected_maturity_amount, fd.principal)


def estimate_maturity_amount(
    principal: Decimal,
    annual_rate_percent: Decimal,
    start: date,
    maturity: date,
    compounding: str = "quarterly",
) -> Decimal:
    """Compound-interest estimate P(1 + r/n)^(n*t), t = days/365.

    Indian banks compound quarterly for most term deposits; short (<6 months)
    deposits usually pay simple interest, which this helper also applies.
    """
    if maturity <= start:
        raise ValueError("Maturity date must be after start date")
    days = Decimal((maturity - start).days)
    years = days / Decimal(365)
    r = annual_rate_percent / HUNDRED
    if days < 180:
        return q2(principal * (1 + r * years))  # type: ignore[return-value]
    n = Decimal(COMPOUNDING_PER_YEAR[compounding])
    periods = n * years
    whole = int(periods)
    frac = periods - whole
    factor = (1 + r / n) ** whole * (1 + r / n * frac)  # simple interest for the broken period
    return q2(principal * factor)  # type: ignore[return-value]


def days_to_maturity(fd: FDRecord, today: date) -> int | None:
    return None if fd.maturity_date is None else (fd.maturity_date - today).days


def reminder_state(fd: FDRecord, today: date, window_days: int) -> str | None:
    """'overdue' = still Active but past maturity; 'due' = maturing within the window."""
    if fd.status != "Active" or fd.maturity_date is None:
        return None
    d = (fd.maturity_date - today).days
    if d < 0:
        return "overdue"
    if d <= window_days:
        return "due"
    return None


def _group(fds: list[FDRecord], attr: str) -> list[dict]:
    groups: "OrderedDict[str, dict]" = OrderedDict()
    for fd in fds:
        k = getattr(fd, attr) or "Unassigned"
        g = groups.setdefault(k, {"key": k, "principal": ZERO, "expected_maturity": ZERO, "count": 0})
        g["principal"] += fd.principal
        g["expected_maturity"] += fd.expected_maturity_amount or ZERO
        g["count"] += 1
    grand = sum((g["principal"] for g in groups.values()), ZERO)
    out = sorted(groups.values(), key=lambda g: g["principal"], reverse=True)
    for g in out:
        g["percent"] = percent(g["principal"], grand)
    return out


def summarize(fds: list[FDRecord], today: date, window_days: int) -> dict:
    """Totals use Active deposits only; closed/matured/renewed ones stay reportable."""
    active = [f for f in fds if f.status == "Active"]
    missing_maturity = sum(1 for f in active if f.expected_maturity_amount is None)
    total_principal = sum((f.principal for f in active), ZERO)
    total_maturity = sum((f.expected_maturity_amount for f in active if f.expected_maturity_amount is not None), ZERO)
    total_interest = sum((expected_interest(f) for f in active if f.expected_maturity_amount is not None), ZERO)
    upcoming = sorted(
        [f for f in active if reminder_state(f, today, window_days) is not None],
        key=lambda f: f.maturity_date,  # type: ignore[arg-type,return-value]
    )
    return {
        "active_count": len(active),
        "total_active_principal": total_principal,
        "total_expected_maturity": total_maturity,
        "total_expected_interest": total_interest,
        "missing_maturity_amounts": missing_maturity,
        "by_institution": _group(active, "institution"),
        "by_holder": _group(active, "holder"),
        "status_counts": {s: sum(1 for f in fds if f.status == s) for s in ("Active", "Matured", "Closed", "Renewed")},
        "upcoming_ids": [f.id for f in upcoming],
    }
