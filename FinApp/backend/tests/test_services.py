"""Service-layer tests against a real (temporary) SQLite database.

These cover the data-integrity rules from the design document: no double counting,
closed FDs excluded, history preserved, one-time expenses kept out of recurring
totals, projections never modifying records, and missing values never treated as zero.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.errors import ValidationFailed
from app.schemas import (
    AssetIn,
    ExpenseIn,
    FDEstimateIn,
    FDRenewIn,
    FDStatusIn,
    FixedDepositIn,
    ValuationIn,
)
from app.seed import seed_defaults
from app.services import assets, backup, dashboard, expenses, fixed_deposits, reports, scenarios

D = Decimal


def kpi(pos: dict, key: str) -> Decimal:
    v = pos["kpis"][key]
    return v["value"] if isinstance(v, dict) else v


# ------------------------------------------------------------ seeding
def test_seed_defaults_is_idempotent(session):
    before = len(assets.list_assets(session))
    seed_defaults(session)
    seed_defaults(session)
    assert len(assets.list_assets(session)) == before == 0


def test_demo_dashboard_figures(demo):
    pos = dashboard.position(demo)
    assert kpi(pos, "total_assets") == D("15630000")
    assert kpi(pos, "liquid_assets") == D("880000")
    assert kpi(pos, "retirement_corpus") == D("13900000")
    assert kpi(pos, "active_fixed_deposits") == D("700000")
    assert kpi(pos, "total_liabilities") == D("320000")
    assert kpi(pos, "net_worth") == D("15310000")


def test_retirement_register_matches_dashboard(demo):
    """The register and the dashboard read the same Asset rows, so they must agree."""
    assert assets.retirement_summary(demo)["total_corpus"]["value"] == kpi(dashboard.position(demo), "retirement_corpus")


def test_empty_database_reports_missing_not_zero(session):
    pos = dashboard.position(session)
    assert kpi(pos, "monthly_expenses") is None
    assert kpi(pos, "savings_rate") is None


# ------------------------------------------------------------- assets
def test_institution_is_found_case_insensitively(session):
    a = assets.create_asset(session, AssetIn(asset_kind="bank_account", description="A", current_value="1", institution_name="hdfc bank"))
    b = assets.create_asset(session, AssetIn(asset_kind="bank_account", description="B", current_value="1", institution_name="HDFC Bank"))
    assert a["institution"]["id"] == b["institution"]["id"]


def test_valuation_history_is_appended_not_overwritten(session):
    a = assets.create_asset(session, AssetIn(asset_kind="bank_account", description="Acct", current_value="1000"))
    a = assets.add_valuation(session, a["id"], ValuationIn(valuation_date="2020-01-01", value="500"))
    assert a["current_value"] == D("1000")  # a back-dated value does not replace today's
    a = assets.update_asset(session, a["id"], AssetIn(asset_kind="bank_account", description="Acct", current_value="1500"))
    values = sorted(h["value"] for h in assets.valuation_history(session, a["id"]))
    assert values == [D("500"), D("1000"), D("1500")]


def test_future_valuations_are_rejected(session):
    a = assets.create_asset(session, AssetIn(asset_kind="bank_account", description="Acct", current_value="1"))
    with pytest.raises(ValidationFailed):
        assets.add_valuation(session, a["id"], ValuationIn(valuation_date=date.today() + timedelta(days=2), value="5"))


def test_closed_asset_leaves_totals_but_keeps_history(session):
    a = assets.create_asset(session, AssetIn(asset_kind="bank_account", description="Acct", current_value="1000"))
    assert kpi(dashboard.position(session), "total_assets") == D("1000")
    assets.close_asset(session, a["id"])
    assert kpi(dashboard.position(session), "total_assets") == D("0")
    assert len(assets.valuation_history(session, a["id"])) == 1
    assets.reopen_asset(session, a["id"])
    assert kpi(dashboard.position(session), "total_assets") == D("1000")


# ------------------------------------------------------ fixed deposits
def fd_in(**kw) -> FixedDepositIn:
    v = dict(description="FD", principal="100000", start_date="2026-01-01", maturity_date="2027-01-01",
             expected_maturity_amount="107000")
    v.update(kw)
    return FixedDepositIn(**v)


def test_fd_expected_interest_and_counting(session):
    f = fixed_deposits.create_fd(session, fd_in())
    assert f["fixed_deposit"]["expected_interest"] == D("7000")
    assert f["counted"] is True
    fixed_deposits.set_status(session, f["id"], FDStatusIn(status="Closed"))
    assert assets.get_asset(session, f["id"])["counted"] is False
    assert kpi(dashboard.position(session), "active_fixed_deposits") == D("0")


def test_fd_renewal_links_old_and_new_without_double_counting(session):
    f = fixed_deposits.create_fd(session, fd_in())
    n = fixed_deposits.renew_fd(session, f["id"], FDRenewIn(principal="107000", start_date="2027-01-01", maturity_date="2028-01-01"))
    old = assets.get_asset(session, f["id"])
    assert old["fixed_deposit"]["status"] == "Renewed"
    assert old["counted"] is False
    assert n["counted"] is True
    assert n["fixed_deposit"]["renewed_from_id"] == f["id"]
    assert kpi(dashboard.position(session), "active_fixed_deposits") == D("107000")


def test_fd_estimate_service():
    r = fixed_deposits.estimate(FDEstimateIn(principal="100000", interest_rate="7", start_date="2025-01-01", maturity_date="2026-01-01"))
    assert r["expected_maturity_amount"] == D("107185.90")


# ------------------------------------------------------------ expenses
def test_same_day_edit_corrects_in_place(session):
    e = expenses.create_expense(session, ExpenseIn(description="Gym", amount="2000"))
    e2 = expenses.update_expense(session, e["id"], ExpenseIn(description="Gym", amount="2500"))
    assert e2["versions"] == 1
    assert e2["amount"] == D("2500")


def test_later_amount_change_creates_a_new_version(session):
    start = date.today() - timedelta(days=90)
    e = expenses.create_expense(session, ExpenseIn(description="Rent", amount="30000", effective_from=start))
    e2 = expenses.update_expense(session, e["id"], ExpenseIn(description="Rent", amount="33000", effective_from=date.today()))
    assert e2["versions"] == 2
    hist = expenses.expense_history(session, e2["id"])
    assert sorted(h["amount"] for h in hist) == [D("30000"), D("33000")]
    assert expenses.current_monthly_expenses(session) == D("33000")
    # the earlier month still shows the old amount
    assert expenses.current_monthly_expenses(session, start + timedelta(days=5)) == D("30000")


def test_one_time_expense_is_not_in_monthly_total(session):
    expenses.create_expense(session, ExpenseIn(description="Insurance", amount="24000", frequency="annual"))
    expenses.create_expense(session, ExpenseIn(description="Fridge", amount="60000", frequency="one_time", expense_date=date.today()))
    s = expenses.expense_summary(session)
    assert s["monthly_total"] == D("2000")
    assert s["one_time_all"]["total"] == D("60000")


# ---------------------------------------------- history / projections
def test_networth_history_and_historical_position(demo):
    h = dashboard.networth_history(demo)
    assert len(h["series"]) > 12
    past = dashboard.position(demo, date.today() - timedelta(days=200))
    assert kpi(past, "net_worth") != kpi(dashboard.position(demo), "net_worth")


def test_snapshot_is_stored(demo):
    snap = dashboard.create_snapshot(demo)
    assert snap["net_worth"] == D("15310000")
    assert len(dashboard.list_snapshots(demo)) == 1


def test_simulating_a_scenario_does_not_change_records(demo):
    before = kpi(dashboard.position(demo), "net_worth")
    sc = scenarios.list_scenarios(demo)[0]
    scenarios.simulate_scenario(demo, sc["id"])
    assert kpi(dashboard.position(demo), "net_worth") == before


# ------------------------------------------------------------- reports
def test_every_report_builds_and_exports_csv(demo):
    sc = scenarios.list_scenarios(demo)[0]
    for r in reports.catalog():
        params = {"scenario_id": sc["id"]} if r["key"] == "scenario_projection" else {}
        title, cols, rows = reports.build(demo, r["key"], params)
        assert title
        assert reports.to_csv(cols, rows)


# -------------------------------------------------------------- backup
def test_backup_and_restore_roundtrip(db, tmp_path):
    with db.session() as s:
        assets.create_asset(s, AssetIn(asset_kind="bank_account", description="Keep me", current_value="10"))
    bdir = tmp_path / "backups"
    bk = backup.create_backup(db, bdir)
    with db.session() as s:
        assets.create_asset(s, AssetIn(asset_kind="bank_account", description="After backup", current_value="20"))
    backup.restore(db, bdir, bdir / bk["name"])
    with db.session() as s:
        names = [a["description"] for a in assets.list_assets(s)]
    assert names == ["Keep me"]
    # a safety copy of the pre-restore database is kept
    assert len(backup.list_backups(bdir)) >= 2


def test_restore_rejects_non_database_files(db, tmp_path):
    bdir = tmp_path / "backups"
    bdir.mkdir()
    bad = bdir / "bad.db"
    bad.write_bytes(b"not a database")
    with pytest.raises(ValidationFailed):
        backup.restore(db, bdir, bad)
