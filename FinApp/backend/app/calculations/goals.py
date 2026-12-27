"""Financial goal progress and projected shortfall (pure).

* Allocated = manual allocated amount + sum(linked asset value x allocation %).
* Projected value at target date = Allocated x (1 + r)^years   (annual compounding,
  years = days / 365.25, r = goal's expected return or the household assumption).
* Shortfall = max(0, Target - Projected).
* Required monthly SIP closes the shortfall with end-of-month contributions at the
  effective monthly rate (1 + r)^(1/12) - 1.
Target amounts are treated as nominal amounts needed on the target date.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Sequence

from .money import HUNDRED, ZERO, percent

DAYS_PER_YEAR = Decimal("365.25")


@dataclass(frozen=True)
class GoalLink:
    asset_value: Decimal | None
    allocation_percent: Decimal


def allocated_amount(manual: Decimal | None, links: Sequence[GoalLink]) -> tuple[Decimal, int]:
    """Returns (allocated, number of linked assets with missing values)."""
    total = manual or ZERO
    missing = 0
    for link in links:
        if link.asset_value is None:
            missing += 1
            continue
        total += link.asset_value * link.allocation_percent / HUNDRED
    return total, missing


def years_between(start: date, end: date) -> Decimal:
    return Decimal((end - start).days) / DAYS_PER_YEAR


def _pow(base: Decimal, exp: Decimal) -> Decimal:
    if exp == exp.to_integral_value():
        return base ** int(exp)
    return base**exp


def evaluate_goal(
    target: Decimal,
    allocated: Decimal,
    target_date: date | None,
    today: date,
    annual_return_percent: Decimal | None,
) -> dict:
    result = {
        "allocated": allocated,
        "progress_percent": percent(allocated, target),
        "years_remaining": None,
        "projected_value": None,
        "projected_shortfall": None,
        "required_monthly_sip": None,
        "status": "no_target_date",
    }
    if target_date is None or annual_return_percent is None:
        return result
    years = years_between(today, target_date)
    r = annual_return_percent / HUNDRED
    if years <= 0:
        shortfall = max(ZERO, target - allocated)
        result.update(years_remaining=ZERO, projected_value=allocated, projected_shortfall=shortfall,
                      status="achieved" if shortfall == 0 else "overdue")
        return result
    projected = allocated * _pow(1 + r, years)
    shortfall = max(ZERO, target - projected)
    months = int(years * 12)
    sip = None
    if shortfall > 0 and months > 0:
        i = _pow(1 + r, Decimal(1) / Decimal(12)) - 1
        sip = shortfall / months if i == 0 else shortfall * i / (_pow(1 + i, Decimal(months)) - 1)
    result.update(
        years_remaining=years,
        projected_value=projected,
        projected_shortfall=shortfall,
        required_monthly_sip=sip,
        status="on_track" if shortfall == 0 else "shortfall",
    )
    return result
