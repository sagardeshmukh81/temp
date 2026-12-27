"""Fixed-deposit register. Each FD = one Asset (kind fixed_deposit) + one FixedDeposit subtype row.

Value used in totals: the principal (book value) while Active. Closed, matured
and renewed deposits are kept for history but excluded from active totals.
"""
from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..calculations import fixed_deposits as fdc
from ..errors import ValidationFailed
from ..models import Asset, AssetCategory, FixedDeposit
from ..schemas import FDEstimateIn, FDRenewIn, FDStatusIn, FixedDepositIn
from .assets import _record_valuation, _set_ownership, apply_common_fields, asset_dict, fd_record, load_assets
from .common import DEFAULT_HOUSEHOLD_ID, assumption_int, get_or_404, today


def _fd_category_id(s: Session) -> int | None:
    cat = s.scalars(
        select(AssetCategory).where(AssetCategory.category_type == "deposit").order_by(AssetCategory.sort_order)
    ).first()
    return cat.id if cat else None


def _window(s: Session) -> int:
    return assumption_int(s, "fd_reminder_days", 30)


def _fd_row(a: Asset, t: date, window: int) -> dict:
    d = asset_dict(a)
    rec = fd_record(a)
    d["days_to_maturity"] = fdc.days_to_maturity(rec, t)
    d["reminder"] = fdc.reminder_state(rec, t, window)
    return d


def _load_fd_assets(s: Session) -> list[Asset]:
    return [a for a in load_assets(s) if a.asset_kind == "fixed_deposit" and a.fixed_deposit is not None]


def list_fds(
    s: Session,
    status: str | None = None,
    institution_id: int | None = None,
    holder_id: int | None = None,
    maturity_from: date | None = None,
    maturity_to: date | None = None,
    purpose: str | None = None,
    q: str | None = None,
) -> list[dict]:
    t, w = today(), _window(s)
    out = []
    for a in _load_fd_assets(s):
        fd = a.fixed_deposit
        if status and fd.status not in set(status.split(",")):
            continue
        if institution_id and a.institution_id != institution_id:
            continue
        if holder_id and a.account_holder_id != holder_id and all(o.person_id != holder_id for o in a.ownerships):
            continue
        if maturity_from and (fd.maturity_date is None or fd.maturity_date < maturity_from):
            continue
        if maturity_to and (fd.maturity_date is None or fd.maturity_date > maturity_to):
            continue
        if purpose and a.purpose != purpose:
            continue
        if q and q.lower() not in f"{a.description} {a.branch or ''} {a.institution.name if a.institution else ''} {a.notes or ''}".lower():
            continue
        out.append(_fd_row(a, t, w))
    out.sort(key=lambda r: (r["fixed_deposit"]["maturity_date"] or date.max))
    return out


def _apply_fd(s: Session, a: Asset, fd: FixedDeposit, data: FixedDepositIn) -> None:
    if data.start_date and data.maturity_date and data.maturity_date <= data.start_date:
        raise ValidationFailed("Maturity date must be after the start date")
    apply_common_fields(s, a, data, kind="fixed_deposit")
    a.asset_category_id = a.asset_category_id or _fd_category_id(s)
    a.liquidity_type = "illiquid"
    a.opened_date = data.start_date
    a.maturity_date = data.maturity_date
    fd.principal = data.principal
    fd.interest_rate = data.interest_rate
    fd.start_date = data.start_date
    fd.maturity_date = data.maturity_date
    fd.expected_maturity_amount = data.expected_maturity_amount
    fd.actual_maturity_amount = data.actual_maturity_amount


def _apply_status(s: Session, a: Asset, fd: FixedDeposit, status: str, closure: date | None, actual=None) -> None:
    fd.status = status
    if actual is not None:
        fd.actual_maturity_amount = actual
    if status == "Active":
        fd.closure_date = None
        a.active, a.closed_date = True, None
        return
    t = today()
    if closure is None:
        closure = fd.maturity_date if (status == "Matured" and fd.maturity_date and fd.maturity_date <= t) else t
    fd.closure_date = closure
    a.active, a.closed_date = False, closure
    if fd.actual_maturity_amount is not None:
        _record_valuation(s, a, fd.actual_maturity_amount, closure, "fd_closure", f"FD {status.lower()}")


def create_fd(s: Session, data: FixedDepositIn) -> dict:
    try:
        a = Asset(household_id=DEFAULT_HOUSEHOLD_ID)
        fd = FixedDeposit()
        _apply_fd(s, a, fd, data)
        a.fixed_deposit = fd
        s.add(a)
        s.flush()
        _set_ownership(s, a, data.ownership)
        on = data.start_date if data.start_date and data.start_date <= today() else today()
        _record_valuation(s, a, data.principal, on, "create", "FD principal")
        if data.status != "Active":
            _apply_status(s, a, fd, data.status, data.closure_date)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return _fd_row(a, today(), _window(s))


def update_fd(s: Session, asset_id: int, data: FixedDepositIn) -> dict:
    a = get_or_404(s, Asset, asset_id, "Fixed deposit")
    if a.fixed_deposit is None:
        raise ValidationFailed("Asset is not a fixed deposit")
    fd = a.fixed_deposit
    try:
        old_principal = fd.principal
        _apply_fd(s, a, fd, data)
        _set_ownership(s, a, data.ownership)
        if data.principal != old_principal:
            _record_valuation(s, a, data.principal, today(), "edit", "Principal changed")
        if data.status != fd.status or (data.status != "Active" and data.closure_date != fd.closure_date):
            _apply_status(s, a, fd, data.status, data.closure_date)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return _fd_row(a, today(), _window(s))


def set_status(s: Session, asset_id: int, data: FDStatusIn) -> dict:
    a = get_or_404(s, Asset, asset_id, "Fixed deposit")
    if a.fixed_deposit is None:
        raise ValidationFailed("Asset is not a fixed deposit")
    try:
        _apply_status(s, a, a.fixed_deposit, data.status, data.closure_date, data.actual_maturity_amount)
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(a)
    return _fd_row(a, today(), _window(s))


def renew_fd(s: Session, asset_id: int, data: FDRenewIn) -> dict:
    """Close the old FD as 'Renewed' and create a new linked FD. Both stay in history."""
    old = get_or_404(s, Asset, asset_id, "Fixed deposit")
    if old.fixed_deposit is None:
        raise ValidationFailed("Asset is not a fixed deposit")
    if old.fixed_deposit.status != "Active":
        raise ValidationFailed("Only active deposits can be renewed")
    try:
        _apply_status(s, old, old.fixed_deposit, "Renewed", data.start_date, data.actual_maturity_amount_of_old)
        payload = FixedDepositIn(
            description=old.description,
            purpose=old.purpose,  # type: ignore[arg-type]
            institution_id=old.institution_id,
            branch=old.branch,
            account_holder_id=old.account_holder_id,
            nominee_id=old.nominee_id,
            principal=data.principal,
            interest_rate=data.interest_rate,
            start_date=data.start_date,
            maturity_date=data.maturity_date,
            expected_maturity_amount=data.expected_maturity_amount,
            include_in_net_worth=old.include_in_net_worth,
            notes=old.notes,
            ownership=[{"person_id": o.person_id, "share_percent": o.share_percent} for o in old.ownerships],  # type: ignore[list-item]
        )
        new = Asset(household_id=DEFAULT_HOUSEHOLD_ID)
        fd = FixedDeposit(renewed_from_id=old.fixed_deposit.id)
        _apply_fd(s, new, fd, payload)
        new.asset_category_id = old.asset_category_id
        new.fixed_deposit = fd
        s.add(new)
        s.flush()
        _set_ownership(s, new, payload.ownership)
        on = data.start_date if data.start_date <= today() else today()
        _record_valuation(s, new, data.principal, on, "create", "Renewed FD principal")
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(new)
    return _fd_row(new, today(), _window(s))


def fd_summary(s: Session) -> dict:
    t, w = today(), _window(s)
    assets = _load_fd_assets(s)
    included = [a for a in assets if a.include_in_net_worth]
    summary = fdc.summarize([fd_record(a) for a in included], t, w)
    by_fd_id = {a.fixed_deposit.id: a for a in assets}
    summary["upcoming"] = [_fd_row(by_fd_id[i], t, w) for i in summary.pop("upcoming_ids")]
    summary["reminder_window_days"] = w
    return summary


def estimate(data: FDEstimateIn) -> dict:
    amount = fdc.estimate_maturity_amount(
        data.principal, data.interest_rate, data.start_date, data.maturity_date, data.compounding
    )
    return {"expected_maturity_amount": amount, "expected_interest": amount - data.principal,
            "method": f"{data.compounding} compounding; simple interest under 180 days; 365-day year"}
