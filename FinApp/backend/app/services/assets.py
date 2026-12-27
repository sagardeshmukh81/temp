"""Asset register service: bank accounts, investments (current & retirement), valuation history.

Fixed deposits are assets too, but are created/edited through services/fixed_deposits.py
so their subtype row stays consistent.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..calculations import portfolio as pf
from ..errors import ValidationFailed
from ..models import Asset, AssetCategory, AssetOwnership, AssetValuationHistory, GoalAssetLink
from ..schemas import AssetIn, OwnershipIn, ValuationIn
from .common import (
    DEFAULT_HOUSEHOLD_ID,
    assumption_decimal,
    check_person,
    get_or_404,
    person_ref,
    resolve_institution,
    today,
)

# ----------------------------------------------------------------- mapping


def fd_dict(a: Asset) -> dict | None:
    fd = a.fixed_deposit
    if fd is None:
        return None
    from ..calculations.fixed_deposits import expected_interest

    return {
        "id": fd.id,
        "principal": fd.principal,
        "interest_rate": fd.interest_rate,
        "start_date": fd.start_date,
        "maturity_date": fd.maturity_date,
        "expected_maturity_amount": fd.expected_maturity_amount,
        "expected_interest": expected_interest(fd_record(a)),
        "actual_maturity_amount": fd.actual_maturity_amount,
        "status": fd.status,
        "closure_date": fd.closure_date,
        "renewed_from_id": fd.renewed_from_id,
    }


def fd_record(a: Asset):
    from ..calculations.fixed_deposits import FDRecord

    fd = a.fixed_deposit
    return FDRecord(
        id=fd.id,
        description=a.description,
        principal=fd.principal,
        status=fd.status,
        institution=a.institution.name if a.institution else None,
        holder=a.account_holder.name if a.account_holder else None,
        interest_rate=fd.interest_rate,
        start_date=fd.start_date,
        maturity_date=fd.maturity_date,
        expected_maturity_amount=fd.expected_maturity_amount,
        actual_maturity_amount=fd.actual_maturity_amount,
    )


def to_record(a: Asset, value_override: Decimal | None = None, use_override: bool = False) -> pf.AssetRecord:
    return pf.AssetRecord(
        id=a.id,
        description=a.description,
        asset_kind=a.asset_kind,
        purpose=a.purpose,
        value=value_override if use_override else a.current_value,
        category=a.category.name if a.category else None,
        asset_class=a.category.asset_class if a.category else None,
        institution=a.institution.name if a.institution else None,
        holder_id=a.account_holder_id,
        holder_name=a.account_holder.name if a.account_holder else None,
        ownership=tuple(pf.Ownership(o.person_id, o.person.name, o.share_percent) for o in a.ownerships),
        liquidity_type=a.liquidity_type,
        include_in_net_worth=a.include_in_net_worth,
        active=a.active,
        fd_status=a.fixed_deposit.status if a.fixed_deposit else None,
        opened_date=a.opened_date,
        closed_date=a.closed_date,
        maturity_date=a.fixed_deposit.maturity_date if a.fixed_deposit else a.maturity_date,
    )


def asset_dict(a: Asset) -> dict:
    rec = to_record(a)
    return {
        "id": a.id,
        "asset_kind": a.asset_kind,
        "purpose": a.purpose,
        "description": a.description,
        "category": None if a.category is None else {"id": a.category.id, "name": a.category.name},
        "asset_class": a.category.asset_class if a.category else None,
        "institution": None if a.institution is None else {"id": a.institution.id, "name": a.institution.name},
        "branch": a.branch,
        "account_holder": person_ref(a.account_holder),
        "nominee": person_ref(a.nominee),
        "current_value": a.current_value,
        "acquisition_value": a.acquisition_value,
        "valuation_date": a.valuation_date,
        "liquidity_type": a.liquidity_type,
        "include_in_net_worth": a.include_in_net_worth,
        "maturity_date": rec.maturity_date,
        "opened_date": a.opened_date,
        "closed_date": a.closed_date,
        "active": a.active,
        "notes": a.notes,
        "ownership": [
            {"person_id": o.person_id, "name": o.person.name, "share_percent": o.share_percent} for o in a.ownerships
        ],
        "fixed_deposit": fd_dict(a),
        "counted": pf.is_counted(rec),
        "updated_at": a.updated_at,
    }


# ----------------------------------------------------------------- queries


def load_assets(s: Session, include_closed: bool = True) -> list[Asset]:
    q = select(Asset).where(Asset.household_id == DEFAULT_HOUSEHOLD_ID).order_by(Asset.description)
    if not include_closed:
        q = q.where(Asset.active.is_(True))
    return list(s.scalars(q).unique())


def list_assets(
    s: Session,
    kind: str | None = None,
    purpose: str | None = None,
    holder_id: int | None = None,
    category_id: int | None = None,
    institution_id: int | None = None,
    q: str | None = None,
    include_closed: bool = False,
) -> list[dict]:
    rows = load_assets(s, include_closed)
    if kind:
        kinds = set(kind.split(","))
        rows = [a for a in rows if a.asset_kind in kinds]
    if purpose:
        rows = [a for a in rows if a.purpose == purpose]
    if holder_id:
        rows = [a for a in rows if a.account_holder_id == holder_id or any(o.person_id == holder_id for o in a.ownerships)]
    if category_id:
        rows = [a for a in rows if a.asset_category_id == category_id]
    if institution_id:
        rows = [a for a in rows if a.institution_id == institution_id]
    if q:
        needle = q.lower()
        rows = [
            a
            for a in rows
            if needle in " ".join(
                filter(None, [a.description, a.branch, a.notes, a.institution.name if a.institution else None,
                              a.account_holder.name if a.account_holder else None,
                              a.category.name if a.category else None])
            ).lower()
        ]
    return [asset_dict(a) for a in rows]


def get_asset(s: Session, asset_id: int) -> dict:
    return asset_dict(get_or_404(s, Asset, asset_id, "Asset"))


# ----------------------------------------------------------------- writes


def _set_ownership(s: Session, a: Asset, ownership: list[OwnershipIn]) -> None:
    for o in ownership:
        check_person(s, o.person_id)
    a.ownerships.clear()
    s.flush()
    for o in ownership:
        a.ownerships.append(AssetOwnership(person_id=o.person_id, share_percent=o.share_percent))


def _record_valuation(s: Session, a: Asset, value: Decimal, on: date, source: str, note: str | None = None) -> None:
    s.add(AssetValuationHistory(asset_id=a.id, valuation_date=on, value=value, source=source, note=note))
    s.flush()
    _refresh_current_value(s, a)


def _refresh_current_value(s: Session, a: Asset) -> None:
    latest = s.scalars(
        select(AssetValuationHistory)
        .where(AssetValuationHistory.asset_id == a.id)
        .order_by(AssetValuationHistory.valuation_date.desc(), AssetValuationHistory.id.desc())
        .limit(1)
    ).first()
    if latest is not None:
        a.current_value, a.valuation_date = latest.value, latest.valuation_date


def apply_common_fields(s: Session, a: Asset, data, *, kind: str) -> None:
    check_person(s, data.account_holder_id)
    check_person(s, data.nominee_id)
    a.asset_kind = kind
    a.purpose = data.purpose
    a.description = data.description
    a.institution_id = resolve_institution(s, data.institution_id, data.institution_name)
    a.branch = data.branch
    a.account_holder_id = data.account_holder_id
    a.nominee_id = data.nominee_id
    a.include_in_net_worth = data.include_in_net_worth
    a.notes = data.notes


def create_asset(s: Session, data: AssetIn) -> dict:
    if data.asset_kind == "fixed_deposit":
        raise ValidationFailed("Create fixed deposits through the Fixed Deposits module")
    try:
        a = Asset(household_id=DEFAULT_HOUSEHOLD_ID)
        apply_common_fields(s, a, data, kind=data.asset_kind)
        _apply_asset_fields(s, a, data)
        s.add(a)
        s.flush()
        _set_ownership(s, a, data.ownership)
        if data.current_value is not None:
            _record_valuation(s, a, data.current_value, data.valuation_date or today(), "create")
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return asset_dict(a)


def _apply_asset_fields(s: Session, a: Asset, data: AssetIn) -> None:
    if data.asset_category_id is not None:
        get_or_404(s, AssetCategory, data.asset_category_id, "Category")
    a.asset_category_id = data.asset_category_id
    a.acquisition_value = data.acquisition_value
    a.liquidity_type = data.liquidity_type
    a.maturity_date = data.maturity_date
    a.opened_date = data.opened_date


def update_asset(s: Session, asset_id: int, data: AssetIn) -> dict:
    a = get_or_404(s, Asset, asset_id, "Asset")
    if a.asset_kind == "fixed_deposit" or data.asset_kind == "fixed_deposit":
        raise ValidationFailed("Edit fixed deposits through the Fixed Deposits module")
    try:
        apply_common_fields(s, a, data, kind=data.asset_kind)
        _apply_asset_fields(s, a, data)
        _set_ownership(s, a, data.ownership)
        if data.current_value is not None:
            on = data.valuation_date or today()
            if data.current_value != a.current_value or on != a.valuation_date:
                # Never overwrite: every change of value/date is a new history entry.
                _record_valuation(s, a, data.current_value, on, "edit")
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return asset_dict(a)


def add_valuation(s: Session, asset_id: int, data: ValuationIn) -> dict:
    a = get_or_404(s, Asset, asset_id, "Asset")
    if data.valuation_date > today():
        raise ValidationFailed("Valuation date cannot be in the future")
    try:
        _record_valuation(s, a, data.value, data.valuation_date, "manual", data.note)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return asset_dict(a)


def valuation_history(s: Session, asset_id: int) -> list[dict]:
    get_or_404(s, Asset, asset_id, "Asset")
    rows = s.scalars(
        select(AssetValuationHistory)
        .where(AssetValuationHistory.asset_id == asset_id)
        .order_by(AssetValuationHistory.valuation_date, AssetValuationHistory.id)
    )
    return [
        {"id": h.id, "valuation_date": h.valuation_date, "value": h.value, "source": h.source, "note": h.note,
         "recorded_at": h.recorded_at}
        for h in rows
    ]


def close_asset(s: Session, asset_id: int, closed_on: date | None = None) -> dict:
    """Soft delete: the asset leaves current totals but keeps its full history."""
    a = get_or_404(s, Asset, asset_id, "Asset")
    a.active = False
    a.closed_date = closed_on or today()
    s.commit()
    return asset_dict(a)


def reopen_asset(s: Session, asset_id: int) -> dict:
    a = get_or_404(s, Asset, asset_id, "Asset")
    if a.fixed_deposit is not None and a.fixed_deposit.status != "Active":
        raise ValidationFailed("Change the FD status to Active to reopen it")
    a.active, a.closed_date = True, None
    s.commit()
    return asset_dict(a)


def purge_asset(s: Session, asset_id: int) -> dict:
    """Permanent delete for records created by mistake (removes history too)."""
    a = get_or_404(s, Asset, asset_id, "Asset")
    try:
        s.execute(delete(GoalAssetLink).where(GoalAssetLink.asset_id == asset_id))
        s.delete(a)
        s.commit()
    except Exception:
        s.rollback()
        raise
    return {"deleted": True}


# ----------------------------------------------------------------- register summaries


def counted_records(s: Session) -> list[pf.AssetRecord]:
    return [r for r in (to_record(a) for a in load_assets(s)) if pf.is_counted(r)]


def _groups(groups: list[pf.Group]) -> list[dict]:
    return [g.as_dict() for g in groups]


def current_assets_summary(s: Session) -> dict:
    recs = [r for r in counted_records(s) if r.purpose == "current"]
    banks = [r for r in recs if r.asset_kind == "bank_account"]
    liquid = [r for r in recs if pf.is_liquid(r)]
    monthly_exp = None
    from .expenses import current_monthly_expenses

    monthly_exp = current_monthly_expenses(s)
    emergency = pf.sum_assets(recs, lambda r: r.liquidity_type == "emergency_fund")
    target_months = assumption_decimal(s, "emergency_fund_target_months")
    return {
        "total_current_assets": pf.sum_assets(recs).as_dict(),
        "total_liquid_assets": pf.sum_assets(liquid).as_dict(),
        "total_bank_balance": pf.sum_assets(banks).as_dict(),
        "by_bank": _groups(pf.group_by(banks, lambda r: r.institution)),
        "by_holder": _groups(pf.group_by_holder(liquid)),
        "by_liquidity": {k: v.as_dict() for k, v in pf.classify_liquidity(recs).items()},
        "emergency_fund": emergency.as_dict(),
        "emergency_fund_months": None if not monthly_exp else emergency.value / monthly_exp,
        "emergency_fund_target_months": target_months,
        "emergency_fund_target": None if (target_months is None or monthly_exp is None) else target_months * monthly_exp,
    }


def retirement_summary(s: Session) -> dict:
    recs = [r for r in counted_records(s) if pf.is_retirement(r)]
    t = today()
    maturing = pf.upcoming_maturities(recs, t, 365)
    return {
        "total_corpus": pf.sum_assets(recs).as_dict(),
        "by_category": _groups(pf.group_by(recs, lambda r: r.category)),
        "by_holder": _groups(pf.group_by_holder(recs)),
        "by_asset_class": _groups(pf.group_by(recs, lambda r: r.asset_class)),
        "by_kind": _groups(pf.group_by(recs, lambda r: r.asset_kind)),
        "maturing_within_year": [
            {"id": r.id, "description": r.description, "maturity_date": r.maturity_date, "value": r.value,
             "days": (r.maturity_date - t).days}  # type: ignore[operator]
            for r in maturing
        ],
    }
