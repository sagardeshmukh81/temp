"""Decimal helpers shared by all calculation modules.

Rules
-----
* Inputs are converted with ``Decimal(str(x))`` - never from a binary float directly.
* ``None`` means *missing*. Sums report how many inputs were missing instead of
  silently treating them as zero.
* Presentation rounding (to the paisa) happens only at the edges via :func:`q2`.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, getcontext
from typing import Iterable

getcontext().prec = 34  # IEEE 754 decimal128 precision

ZERO = Decimal("0")
HUNDRED = Decimal("100")
PAISA = Decimal("0.01")


def D(value) -> Decimal | None:
    """Convert to Decimal. None / '' stay None (missing)."""
    if value is None or value == "":
        return None
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        value = repr(value)
    return Decimal(str(value).replace(",", "").strip())


def q2(value: Decimal | None) -> Decimal | None:
    """Round half-up to 2 decimal places (paise)."""
    if value is None:
        return None
    return value.quantize(PAISA, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Total:
    value: Decimal
    count: int
    missing: int  # number of items whose value was missing (excluded from value)

    def as_dict(self) -> dict:
        return {"value": self.value, "count": self.count, "missing": self.missing}


def total(values: Iterable[Decimal | None]) -> Total:
    s, n, missing = ZERO, 0, 0
    for v in values:
        n += 1
        if v is None:
            missing += 1
        else:
            s += v
    return Total(s, n, missing)


def percent(part: Decimal | None, whole: Decimal | None) -> Decimal | None:
    """part / whole * 100, or None when undefined."""
    if part is None or whole is None or whole == 0:
        return None
    return part * HUNDRED / whole


def safe_sub(a: Decimal | None, b: Decimal | None) -> Decimal | None:
    if a is None or b is None:
        return None
    return a - b
