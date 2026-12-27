"""Historical net-worth reconstruction from valuation history (pure).

For each reporting date the value of every asset is its latest valuation on or
before that date. Assets with no valuation yet on that date were not being
tracked then and are left out (they are not "missing"). Assets closed on or
before the date are left out, so closed FDs and accounts keep their history
without inflating later totals.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Sequence

from .expenses import month_end
from .money import ZERO
from .portfolio import AssetRecord, is_open_on, value_as_of


@dataclass(frozen=True)
class HistoricAsset:
    record: AssetRecord
    history: tuple[tuple[date, Decimal], ...]  # sorted by date


@dataclass(frozen=True)
class HistoricLiability:
    opened_date: date | None
    closed_date: date | None
    history: tuple[tuple[date, Decimal], ...]


def month_ends(start: date, end: date) -> list[date]:
    out: list[date] = []
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        out.append(min(month_end(y, m), end))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def position_on(assets: Sequence[HistoricAsset], liabilities: Sequence[HistoricLiability], on: date) -> dict:
    total = current = retirement = ZERO
    by_kind: dict[str, Decimal] = {}
    for h in assets:
        a = h.record
        if not a.include_in_net_worth or not is_open_on(a, on):
            continue
        v = value_as_of(h.history, on)
        if v is None:
            continue
        total += v
        if a.purpose == "retirement":
            retirement += v
        else:
            current += v
        by_kind[a.asset_kind] = by_kind.get(a.asset_kind, ZERO) + v
    liab = ZERO
    for l in liabilities:
        if l.opened_date and l.opened_date > on:
            continue
        if l.closed_date and l.closed_date <= on:
            continue
        v = value_as_of(l.history, on)
        if v is not None:
            liab += v
    return {
        "date": on,
        "total_assets": total,
        "current_assets": current,
        "retirement_assets": retirement,
        "by_kind": by_kind,
        "total_liabilities": liab,
        "net_worth": total - liab,
    }


def net_worth_series(
    assets: Sequence[HistoricAsset], liabilities: Sequence[HistoricLiability], dates: Sequence[date]
) -> list[dict]:
    return [position_on(assets, liabilities, d) for d in dates]
