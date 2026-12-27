"""Portfolio aggregation - pure functions over plain records (no database access).

Counting rules (see docs/CALCULATIONS.md):
* An asset is counted at most once, whatever registers show it.
* An asset counts towards totals when it is included in net worth, is open on the
  reporting date and (for fixed deposits) is in ``Active`` status.
* Missing values are excluded from sums and reported in ``missing``.
"""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Callable, Iterable, Sequence

from .money import HUNDRED, ZERO, Total, percent, total

LIQUID_TYPES = frozenset({"cash", "emergency_fund", "liquid"})
UNASSIGNED = "Unassigned"


@dataclass(frozen=True)
class Ownership:
    person_id: int
    person_name: str
    share_percent: Decimal


@dataclass(frozen=True)
class AssetRecord:
    id: int
    description: str
    asset_kind: str  # bank_account | investment | fixed_deposit
    purpose: str  # current | retirement
    value: Decimal | None
    category: str | None = None
    asset_class: str | None = None
    institution: str | None = None
    holder_id: int | None = None
    holder_name: str | None = None
    ownership: tuple[Ownership, ...] = ()
    liquidity_type: str = "liquid"
    include_in_net_worth: bool = True
    active: bool = True
    fd_status: str | None = None
    opened_date: date | None = None
    closed_date: date | None = None
    maturity_date: date | None = None


def is_open_on(a: AssetRecord, on: date) -> bool:
    if a.opened_date and a.opened_date > on:
        return False
    if a.closed_date and a.closed_date <= on:
        return False
    return True


def is_counted(a: AssetRecord, as_of: date | None = None) -> bool:
    """Whether the asset contributes to totals on ``as_of`` (None = current position)."""
    if not a.include_in_net_worth:
        return False
    if as_of is None:
        if not a.active:
            return False
        if a.asset_kind == "fixed_deposit" and a.fd_status != "Active":
            return False
        return True
    return is_open_on(a, as_of)


def is_liquid(a: AssetRecord) -> bool:
    return a.purpose == "current" and a.liquidity_type in LIQUID_TYPES


def is_retirement(a: AssetRecord) -> bool:
    return a.purpose == "retirement"


def is_investment(a: AssetRecord) -> bool:
    return a.asset_kind == "investment"


def is_fixed_deposit(a: AssetRecord) -> bool:
    return a.asset_kind == "fixed_deposit"


def sum_assets(assets: Iterable[AssetRecord], predicate: Callable[[AssetRecord], bool] = lambda a: True) -> Total:
    return total(a.value for a in assets if predicate(a))


@dataclass
class Group:
    key: str
    value: Decimal = ZERO
    count: int = 0
    missing: int = 0
    percent: Decimal | None = None
    ids: list[int] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "key": self.key,
            "value": self.value,
            "count": self.count,
            "missing": self.missing,
            "percent": self.percent,
        }


def _finish(groups: "OrderedDict[str, Group]") -> list[Group]:
    grand = sum((g.value for g in groups.values()), ZERO)
    out = sorted(groups.values(), key=lambda g: g.value, reverse=True)
    for g in out:
        g.percent = percent(g.value, grand)
    return out


def group_by(assets: Iterable[AssetRecord], key: Callable[[AssetRecord], str | None]) -> list[Group]:
    groups: OrderedDict[str, Group] = OrderedDict()
    for a in assets:
        k = key(a) or UNASSIGNED
        g = groups.setdefault(k, Group(k))
        g.count += 1
        g.ids.append(a.id)
        if a.value is None:
            g.missing += 1
        else:
            g.value += a.value
    return _finish(groups)


def ownership_split(a: AssetRecord) -> list[tuple[str, Decimal]]:
    """(person, fraction) pairs. Joint shares when present, else 100% to the holder.

    Shares that do not add up to 100 leave the remainder as ``Unassigned`` so the
    split never invents or loses value.
    """
    if not a.ownership:
        return [(a.holder_name or UNASSIGNED, Decimal(1))]
    parts = [(o.person_name, o.share_percent / HUNDRED) for o in a.ownership]
    assigned = sum((f for _, f in parts), ZERO)
    if assigned < 1:
        parts.append((UNASSIGNED, Decimal(1) - assigned))
    return parts


def group_by_holder(assets: Iterable[AssetRecord]) -> list[Group]:
    """Account-holder allocation honouring joint-ownership percentages."""
    groups: OrderedDict[str, Group] = OrderedDict()
    for a in assets:
        for person, frac in ownership_split(a):
            g = groups.setdefault(person, Group(person))
            g.count += 1
            g.ids.append(a.id)
            if a.value is None:
                g.missing += 1
            else:
                g.value += a.value * frac
    return _finish(groups)


def classify_liquidity(assets: Sequence[AssetRecord]) -> dict[str, Total]:
    return {lt: sum_assets(assets, lambda a, lt=lt: a.liquidity_type == lt) for lt in ("cash", "emergency_fund", "liquid", "illiquid")}


def upcoming_maturities(assets: Iterable[AssetRecord], today: date, within_days: int) -> list[AssetRecord]:
    out = [a for a in assets if a.maturity_date and 0 <= (a.maturity_date - today).days <= within_days]
    return sorted(out, key=lambda a: a.maturity_date)  # type: ignore[arg-type,return-value]


@dataclass(frozen=True)
class KPIs:
    total_assets: Total
    liquid_assets: Total
    retirement_corpus: Total
    investment_portfolio: Total
    active_fixed_deposits: Total
    current_assets: Total
    emergency_fund: Total
    total_liabilities: Decimal
    net_worth: Decimal
    monthly_expenses: Decimal | None
    annual_expenses: Decimal | None
    monthly_income: Decimal | None
    monthly_savings: Decimal | None
    savings_rate: Decimal | None
    emergency_fund_months: Decimal | None


def compute_kpis(
    counted_assets: Sequence[AssetRecord],
    total_liabilities: Decimal,
    monthly_expenses: Decimal | None,
    monthly_income: Decimal | None,
) -> KPIs:
    """Headline figures. ``counted_assets`` must already be filtered with :func:`is_counted`."""
    total_assets = sum_assets(counted_assets)
    emergency = sum_assets(counted_assets, lambda a: a.purpose == "current" and a.liquidity_type == "emergency_fund")
    savings = None
    rate = None
    if monthly_income is not None and monthly_expenses is not None:
        savings = monthly_income - monthly_expenses
        rate = percent(savings, monthly_income)
    ef_months = None
    if monthly_expenses:
        ef_months = emergency.value / monthly_expenses
    return KPIs(
        total_assets=total_assets,
        liquid_assets=sum_assets(counted_assets, is_liquid),
        retirement_corpus=sum_assets(counted_assets, is_retirement),
        investment_portfolio=sum_assets(counted_assets, is_investment),
        active_fixed_deposits=sum_assets(counted_assets, is_fixed_deposit),
        current_assets=sum_assets(counted_assets, lambda a: a.purpose == "current"),
        emergency_fund=emergency,
        total_liabilities=total_liabilities,
        net_worth=total_assets.value - total_liabilities,
        monthly_expenses=monthly_expenses,
        annual_expenses=None if monthly_expenses is None else monthly_expenses * 12,
        monthly_income=monthly_income,
        monthly_savings=savings,
        savings_rate=rate,
        emergency_fund_months=ef_months,
    )


def value_as_of(history: Sequence[tuple[date, Decimal]], on: date) -> Decimal | None:
    """Latest valuation dated on or before ``on``. ``history`` must be sorted by date
    (ties: later entries win, i.e. the most recently recorded value for that date)."""
    found: Decimal | None = None
    for d, v in history:
        if d <= on:
            found = v
        else:
            break
    return found
