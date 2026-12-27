"""Consolidated position (actual or historical as-of), net-worth history and snapshots.

Actual position  = latest recorded values (as_of omitted or today).
Historical       = values reconstructed from valuation history on a past date.
Projections are never mixed in here; they are computed separately (frontend
calculation modules) and labelled as hypothetical.
"""
from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..calculations import networth as nw
from ..calculations import portfolio as pf
from ..calculations.money import ZERO
from ..errors import ValidationFailed
from ..models import AssetValuationHistory, FinancialSnapshot
from ..serialization import dumps
from .assets import load_assets, to_record
from .common import DEFAULT_HOUSEHOLD_ID, assumption_decimal, get_or_404, today
from .expenses import current_monthly_expenses, expense_summary
from .liabilities import historic_liabilities, total_outstanding


def historic_assets(s: Session) -> list[nw.HistoricAsset]:
    hist: dict[int, list] = {}
    for h in s.scalars(
        select(AssetValuationHistory).order_by(AssetValuationHistory.valuation_date, AssetValuationHistory.id)
    ):
        hist.setdefault(h.asset_id, []).append((h.valuation_date, h.value))
    return [nw.HistoricAsset(to_record(a), tuple(hist.get(a.id, []))) for a in load_assets(s)]


def _records(s: Session, as_of: date | None) -> list[pf.AssetRecord]:
    if as_of is None:
        return [r for r in (to_record(a) for a in load_assets(s)) if pf.is_counted(r)]
    out = []
    for h in historic_assets(s):
        if not pf.is_counted(h.record, as_of):
            continue
        v = pf.value_as_of(h.history, as_of)
        if v is None:
            continue  # not yet tracked on that date
        out.append(to_record_with_value(h.record, v))
    return out


def to_record_with_value(r: pf.AssetRecord, v: Decimal) -> pf.AssetRecord:
    from dataclasses import replace

    return replace(r, value=v)


def _groups(gs: list[pf.Group]) -> list[dict]:
    return [g.as_dict() for g in gs]


def position(s: Session, as_of: date | None = None) -> dict:
    t = today()
    if as_of is not None and as_of > t:
        raise ValidationFailed("Reporting date cannot be in the future - use the planners for projections")
    historical = as_of is not None and as_of < t
    eff = as_of if historical else None
    recs = _records(s, eff)
    if historical:
        liab_pos = nw.position_on([], historic_liabilities(s), as_of)  # type: ignore[arg-type]
        liabilities = liab_pos["total_liabilities"]
    else:
        liabilities = total_outstanding(s)
    monthly_exp = current_monthly_expenses(s, eff)
    income = assumption_decimal(s, "monthly_household_income")
    k = pf.compute_kpis(recs, liabilities, monthly_exp, income)
    liquid_banks = [r for r in recs if pf.is_liquid(r) and r.asset_kind == "bank_account"]
    retirement = [r for r in recs if pf.is_retirement(r)]
    exp = expense_summary(s, as_of=eff)
    return {
        "position_type": "historical" if historical else "actual",
        "as_of": as_of or t,
        "kpis": {
            "total_assets": k.total_assets.as_dict(),
            "liquid_assets": k.liquid_assets.as_dict(),
            "retirement_corpus": k.retirement_corpus.as_dict(),
            "investment_portfolio": k.investment_portfolio.as_dict(),
            "active_fixed_deposits": k.active_fixed_deposits.as_dict(),
            "current_assets": k.current_assets.as_dict(),
            "emergency_fund": k.emergency_fund.as_dict(),
            "total_liabilities": k.total_liabilities,
            "net_worth": k.net_worth,
            "monthly_expenses": k.monthly_expenses,
            "annual_expenses": k.annual_expenses,
            "monthly_income": k.monthly_income,
            "monthly_savings": k.monthly_savings,
            "savings_rate": k.savings_rate,
            "emergency_fund_months": k.emergency_fund_months,
        },
        "allocation": {
            "by_category": _groups(pf.group_by(recs, lambda r: r.category)),
            "by_holder": _groups(pf.group_by_holder(recs)),
            "by_purpose": _groups(pf.group_by(recs, lambda r: r.purpose)),
            "by_asset_class": _groups(pf.group_by(recs, lambda r: r.asset_class)),
            "by_kind": _groups(pf.group_by(recs, lambda r: r.asset_kind)),
            "by_liquidity": _groups(pf.group_by(recs, lambda r: r.liquidity_type)),
            "bank_wise_liquid": _groups(pf.group_by(liquid_banks, lambda r: r.institution)),
            "retirement_by_category": _groups(pf.group_by(retirement, lambda r: r.category)),
        },
        "expense_by_category": exp["by_category"],
    }


def networth_history(s: Session, start: date | None = None, end: date | None = None) -> dict:
    t = today()
    end = min(end or t, t)
    assets = historic_assets(s)
    first = min((h.history[0][0] for h in assets if h.history), default=end)
    start = start or max(first, date(end.year - 5, end.month, 1))
    if start > end:
        raise ValidationFailed("Start date must be before end date")
    series = nw.net_worth_series(assets, historic_liabilities(s), nw.month_ends(start, end))
    return {"series": series, "snapshots": list_snapshots(s), "start": start, "end": end}


# ----------------------------------------------------------------- snapshots


def _snapshot_dict(x: FinancialSnapshot) -> dict:
    return {
        "id": x.id,
        "snapshot_date": x.snapshot_date,
        "total_assets": x.total_assets,
        "total_liabilities": x.total_liabilities,
        "net_worth": x.net_worth,
        "liquid_assets": x.liquid_assets,
        "retirement_corpus": x.retirement_corpus,
        "note": x.note,
        "details": json.loads(x.details_json) if x.details_json else None,
        "created_at": x.created_at,
    }


def list_snapshots(s: Session) -> list[dict]:
    rows = s.scalars(
        select(FinancialSnapshot)
        .where(FinancialSnapshot.household_id == DEFAULT_HOUSEHOLD_ID)
        .order_by(FinancialSnapshot.snapshot_date)
    )
    return [_snapshot_dict(x) for x in rows]


def create_snapshot(s: Session, on: date | None = None, note: str | None = None) -> dict:
    """Freeze the position for a date (re-recording the same date replaces that day's snapshot)."""
    t = today()
    on = on or t
    pos = position(s, None if on >= t else on)
    k = pos["kpis"]
    existing = s.scalars(
        select(FinancialSnapshot).where(
            FinancialSnapshot.household_id == DEFAULT_HOUSEHOLD_ID, FinancialSnapshot.snapshot_date == on
        )
    ).first()
    snap = existing or FinancialSnapshot(household_id=DEFAULT_HOUSEHOLD_ID, snapshot_date=on)
    snap.total_assets = k["total_assets"]["value"]
    snap.total_liabilities = k["total_liabilities"] or ZERO
    snap.net_worth = k["net_worth"]
    snap.liquid_assets = k["liquid_assets"]["value"]
    snap.retirement_corpus = k["retirement_corpus"]["value"]
    snap.details_json = dumps({"by_category": pos["allocation"]["by_category"], "by_purpose": pos["allocation"]["by_purpose"]})
    snap.note = note
    s.add(snap)
    s.commit()
    return _snapshot_dict(snap)


def delete_snapshot(s: Session, snapshot_id: int) -> dict:
    snap = get_or_404(s, FinancialSnapshot, snapshot_id, "Snapshot")
    s.delete(snap)
    s.commit()
    return {"deleted": True}
