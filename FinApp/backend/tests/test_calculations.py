"""Unit tests for the pure calculation modules (no database)."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.calculations import expenses as ex
from app.calculations import fixed_deposits as fd
from app.calculations import goals, money, networth, portfolio
from app.calculations.portfolio import AssetRecord, Ownership

D = Decimal


# ---------------------------------------------------------------- money
def test_D_keeps_missing_values_missing():
    assert money.D(None) is None
    assert money.D("") is None
    assert money.D("1,00,000") == D("100000")
    assert money.D(0.1) == D("0.1")  # floats go through repr, no binary noise


def test_total_counts_missing_separately_from_zero():
    t = money.total([D("10"), None, D("0"), D("5.5")])
    assert t.value == D("15.5")
    assert t.count == 4
    assert t.missing == 1


def test_percent_and_safe_sub_are_none_when_undefined():
    assert money.percent(D(1), D(0)) is None
    assert money.percent(None, D(10)) is None
    assert money.percent(D(25), D(200)) == D("12.5")
    assert money.safe_sub(None, D(1)) is None
    assert money.safe_sub(D(5), D(2)) == D(3)


def test_q2_rounds_half_up():
    assert money.q2(D("2.345")) == D("2.35")
    assert money.q2(D("2.344")) == D("2.34")


# ------------------------------------------------------------ portfolio
def asset(id, kind="investment", purpose="current", value="100", **kw) -> AssetRecord:
    return AssetRecord(id=id, description=f"A{id}", asset_kind=kind, purpose=purpose,
                       value=None if value is None else D(value), **kw)


def test_closed_fd_and_inactive_assets_are_not_counted():
    active_fd = asset(1, "fixed_deposit", fd_status="Active")
    closed_fd = asset(2, "fixed_deposit", fd_status="Closed")
    matured_fd = asset(3, "fixed_deposit", fd_status="Matured")
    inactive = asset(4, active=False)
    excluded = asset(5, include_in_net_worth=False)
    assert portfolio.is_counted(active_fd)
    assert not portfolio.is_counted(closed_fd)
    assert not portfolio.is_counted(matured_fd)
    assert not portfolio.is_counted(inactive)
    assert not portfolio.is_counted(excluded)


def test_historical_counting_uses_open_and_close_dates():
    a = asset(1, opened_date=date(2024, 1, 1), closed_date=date(2025, 1, 1), active=False)
    assert not portfolio.is_counted(a, date(2023, 12, 31))
    assert portfolio.is_counted(a, date(2024, 6, 30))
    assert not portfolio.is_counted(a, date(2025, 1, 1))


def test_kpis_never_double_count_an_asset():
    """A retirement FD appears once in total assets, once in retirement corpus and once in active FDs."""
    assets = [
        asset(1, "bank_account", "current", "50000", liquidity_type="cash"),
        asset(2, "bank_account", "current", "300000", liquidity_type="emergency_fund"),
        asset(3, "investment", "retirement", "1000000", liquidity_type="illiquid"),
        asset(4, "fixed_deposit", "retirement", "200000", fd_status="Active", liquidity_type="illiquid"),
        asset(5, "investment", "current", None),  # missing value
    ]
    k = portfolio.compute_kpis(assets, D("100000"), D("50000"), D("200000"))
    assert k.total_assets.value == D("1550000")
    assert k.total_assets.missing == 1
    assert k.liquid_assets.value == D("350000")
    assert k.retirement_corpus.value == D("1200000")
    assert k.investment_portfolio.value == D("1000000")
    assert k.active_fixed_deposits.value == D("200000")
    assert k.net_worth == D("1450000")
    assert k.annual_expenses == D("600000")
    assert k.monthly_savings == D("150000")
    assert k.savings_rate == D("75")
    assert k.emergency_fund_months == D("6")


def test_kpis_without_income_leave_savings_unknown():
    k = portfolio.compute_kpis([asset(1)], D(0), D("1000"), None)
    assert k.monthly_savings is None
    assert k.savings_rate is None


def test_group_by_holder_splits_joint_ownership():
    joint = asset(1, value="1000", ownership=(Ownership(1, "A", D(60)), Ownership(2, "B", D(30))))
    solo = asset(2, value="500", holder_name="A")
    groups = {g.key: g.value for g in portfolio.group_by_holder([joint, solo])}
    assert groups == {"A": D("1100"), "B": D("300"), portfolio.UNASSIGNED: D("100")}
    assert sum(groups.values()) == D("1500")  # split never invents or loses value


def test_group_by_percentages():
    groups = portfolio.group_by([asset(1, value="300", category="PF"), asset(2, value="100", category="PPF"),
                                 asset(3, value="100", category="PF")], lambda a: a.category)
    by = {g.key: g for g in groups}
    assert by["PF"].value == D("400")
    assert by["PF"].percent == D("80")


def test_value_as_of_takes_latest_on_or_before():
    h = [(date(2024, 1, 1), D(1)), (date(2024, 6, 1), D(2)), (date(2024, 6, 1), D(3)), (date(2025, 1, 1), D(4))]
    assert portfolio.value_as_of(h, date(2023, 1, 1)) is None
    assert portfolio.value_as_of(h, date(2024, 6, 1)) == D(3)
    assert portfolio.value_as_of(h, date(2024, 12, 31)) == D(3)


# -------------------------------------------------------- fixed deposits
def test_expected_interest_is_maturity_minus_principal():
    r = fd.FDRecord(1, "FD", D("100000"), "Active", expected_maturity_amount=D("107000"))
    assert fd.expected_interest(r) == D("7000")
    assert fd.expected_interest(fd.FDRecord(2, "FD", D("1"), "Active")) is None


def test_estimate_quarterly_compounding_one_year():
    # 7% p.a. quarterly for 365 days: 100000 * 1.0175^4
    v = fd.estimate_maturity_amount(D("100000"), D("7"), date(2025, 1, 1), date(2026, 1, 1))
    assert v == D("107185.90")


def test_estimate_short_deposit_uses_simple_interest():
    v = fd.estimate_maturity_amount(D("100000"), D("7.3"), date(2025, 1, 1), date(2025, 4, 11))  # 100 days
    assert v == D("102000.00")


def test_estimate_rejects_inverted_dates():
    with pytest.raises(ValueError):
        fd.estimate_maturity_amount(D(1), D(1), date(2025, 1, 2), date(2025, 1, 1))


def test_reminder_states():
    today = date(2025, 1, 1)
    mk = lambda m, s="Active": fd.FDRecord(1, "FD", D(1), s, maturity_date=m)  # noqa: E731
    assert fd.reminder_state(mk(date(2025, 1, 20)), today, 30) == "due"
    assert fd.reminder_state(mk(date(2025, 3, 1)), today, 30) is None
    assert fd.reminder_state(mk(date(2024, 12, 1)), today, 30) == "overdue"
    assert fd.reminder_state(mk(date(2025, 1, 20), "Closed"), today, 30) is None


# --------------------------------------------------------------- expenses
def exp(id, amount, freq, frm=date(2024, 1, 1), to=None, cat=1, **kw):
    return ex.ExpenseRecord(id=id, series_id=f"s{id}", description=f"E{id}", amount=D(amount), frequency=freq,
                            effective_from=frm, effective_to=to, category_id=cat, category=f"C{cat}", **kw)


def test_monthly_equivalents():
    assert ex.monthly_equivalent(D("3000"), "quarterly") == D("1000")
    assert ex.monthly_equivalent(D("12000"), "annual") == D("1000")
    assert ex.monthly_equivalent(D("1000"), "monthly") == D("1000")
    assert ex.monthly_equivalent(D("50000"), "one_time") is None


def test_one_time_expenses_are_not_recurring():
    rows = [exp(1, "1000", "monthly"), exp(2, "12000", "annual"), exp(3, "50000", "one_time", expense_date=date(2024, 5, 1))]
    s = ex.summarize_recurring(rows)
    assert s["monthly_total"] == D("2000")
    assert s["annual_total"] == D("24000")
    o = ex.summarize_one_time(rows)
    assert o["total"] == D("50000")


def test_category_exclusions_are_reported_separately():
    rows = [exp(1, "1000", "monthly", cat=1), exp(2, "500", "monthly", cat=2)]
    s = ex.summarize_recurring(rows, exclude_category_ids=[2])
    assert s["monthly_total"] == D("1000")
    assert s["excluded_monthly"] == D("500")


def test_monthly_trend_uses_version_history():
    old = exp(1, "1000", "monthly", frm=date(2024, 1, 1), to=date(2024, 3, 15))
    new = exp(2, "1500", "monthly", frm=date(2024, 3, 15))
    trip = exp(3, "20000", "one_time", expense_date=date(2024, 2, 10))
    t = ex.monthly_trend([old, new, trip], [(2024, 1), (2024, 2), (2024, 3)], today=date(2024, 12, 31))
    assert [p["recurring"] for p in t] == [D("1000"), D("1000"), D("1500")]
    assert [p["one_time"] for p in t] == [D(0), D("20000"), D(0)]


def test_months_back_crosses_year_boundary():
    assert ex.months_back(date(2025, 2, 10), 3) == [(2024, 12), (2025, 1), (2025, 2)]


# ------------------------------------------------------------------ goals
def test_goal_on_track_and_shortfall():
    today = date(2025, 1, 1)
    on = goals.evaluate_goal(D("100"), D("100"), date(2030, 1, 1), today, D("5"))
    assert on["status"] == "on_track"
    short = goals.evaluate_goal(D("1000000"), D("100000"), date(2030, 1, 1), today, D("8"))
    assert short["status"] == "shortfall"
    assert short["projected_shortfall"] > 0
    assert short["required_monthly_sip"] > 0
    assert short["progress_percent"] == D("10")


def test_goal_without_date_has_no_projection():
    r = goals.evaluate_goal(D("100"), D("10"), None, date(2025, 1, 1), D("8"))
    assert r["status"] == "no_target_date"
    assert r["projected_value"] is None


def test_allocated_amount_counts_missing_linked_values():
    total, missing = goals.allocated_amount(D("100"), [goals.GoalLink(D("1000"), D("50")), goals.GoalLink(None, D("100"))])
    assert total == D("600")
    assert missing == 1


# -------------------------------------------------------------- net worth
def test_net_worth_series_uses_history_not_current_value():
    a = networth.HistoricAsset(asset(1, value="999", opened_date=date(2024, 1, 1)),
                               ((date(2024, 1, 1), D("100")), (date(2024, 3, 10), D("150"))))
    loan = networth.HistoricLiability(date(2024, 1, 1), None, ((date(2024, 1, 1), D("40")), (date(2024, 2, 15), D("30"))))
    dates = networth.month_ends(date(2024, 1, 1), date(2024, 3, 31))
    assert dates == [date(2024, 1, 31), date(2024, 2, 29), date(2024, 3, 31)]
    s = networth.net_worth_series([a], [loan], dates)
    assert [p["net_worth"] for p in s] == [D("60"), D("70"), D("120")]
