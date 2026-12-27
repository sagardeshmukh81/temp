"""Default reference data (idempotent) and optional demo records.

Defaults are inserted only when missing, so user edits are never overwritten.
Demo data loads only into an empty database when FINAPP_SEED_DEMO=1.
"""
from __future__ import annotations

import json
import uuid
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (
    AppPreference,
    Asset,
    AssetCategory,
    AssetOwnership,
    AssetValuationHistory,
    Assumption,
    Expense,
    ExpenseCategory,
    FinancialGoal,
    FinancialInstitution,
    FixedDeposit,
    GoalAssetLink,
    Household,
    Liability,
    LiabilityBalanceHistory,
    Person,
    RetirementScenario,
)

# (name, category_type, asset_class)
DEFAULT_ASSET_CATEGORIES = [
    ("Savings Account", "bank", "cash"),
    ("Current Account", "bank", "cash"),
    ("Salary Account", "bank", "cash"),
    ("Cash in Hand", "bank", "cash"),
    ("Wallet / Prepaid", "bank", "cash"),
    ("PF", "investment", "debt"),
    ("PPF", "investment", "debt"),
    ("Superannuation", "investment", "debt"),
    ("Gratuity", "investment", "debt"),
    ("Mutual Fund", "investment", "equity"),
    ("Mutual Fund - Arbitrage", "investment", "arbitrage"),
    ("Shares", "investment", "equity"),
    ("ETF - Gold", "investment", "gold"),
    ("Fixed Deposit", "deposit", "fixed_deposit"),
    ("Insurance Moneyback", "investment", "insurance"),
    ("Savings - Cash", "investment", "cash"),
]

DEFAULT_EXPENSE_CATEGORIES = [
    "Groceries", "Food Delivery", "Petrol", "Dining", "Electricity", "Gas", "Mobile Recharge", "Doctor",
    "Internet", "Clothing", "Medicines", "Vehicle Servicing", "Property Tax", "Maintenance", "Term Insurance",
    "House Maintenance", "Travel", "Vehicle Insurance", "Education", "Occupational Therapy", "Transport",
    "Daycare", "Other Expenses",
]
NON_ESSENTIAL = {"Food Delivery", "Dining", "Travel", "Clothing", "Other Expenses"}


def _a(key, label, value_type, group, value, description=None):
    return {"key": key, "label": label, "value_type": value_type, "group": group, "value": value, "description": description}


DEFAULT_ASSUMPTIONS = [
    _a("monthly_household_income", "Monthly household take-home income", "money", "Household", None,
       "Used for monthly savings and savings rate. Leave blank if you do not want these KPIs."),
    _a("emergency_fund_target_months", "Emergency fund target (months of expenses)", "integer", "Household", "6"),
    _a("fd_reminder_days", "FD maturity reminder window (days)", "integer", "Household", "30"),
    _a("current_age", "Current age", "integer", "Retirement planning", "40"),
    _a("retirement_age", "Retirement age", "integer", "Retirement planning", "60"),
    _a("life_expectancy", "Plan until age", "integer", "Retirement planning", "90"),
    _a("expected_return_pre_retirement", "Expected return before retirement (% p.a.)", "percent", "Retirement planning", "10"),
    _a("expected_return_post_retirement", "Expected return after retirement (% p.a.)", "percent", "Retirement planning", "8"),
    _a("inflation", "Expected inflation (% p.a.)", "percent", "Retirement planning", "6"),
    _a("monthly_retirement_contribution", "Monthly retirement contribution (SIP)", "money", "Retirement planning", "50000"),
    _a("contribution_step_up", "Annual increase in contributions (%)", "percent", "Retirement planning", "5"),
    _a("goal_expected_return", "Default expected return for goals (% p.a.)", "percent", "Goals", "8"),
    _a("sim_default_corpus", "Simulator default starting corpus", "money", "Withdrawal simulator defaults", "27000000"),
    _a("sim_default_monthly_expense", "Simulator default monthly expense", "money", "Withdrawal simulator defaults", "80000"),
    _a("sim_default_return", "Simulator default annual return (%)", "percent", "Withdrawal simulator defaults", "8"),
    _a("sim_default_inflation", "Simulator default inflation (%)", "percent", "Withdrawal simulator defaults", "6"),
    _a("sim_default_years", "Simulator default horizon (years)", "integer", "Withdrawal simulator defaults", "35"),
    _a("tax_flat_drag", "Flat effective tax drag (percentage points)", "percent", "Simplified tax assumptions", "1",
       "Illustrative only - not a calculation of personal tax liability."),
    _a("tax_post_tax_rate", "Tax on returns for gross/post-tax mode (%)", "percent", "Simplified tax assumptions", "20"),
    _a("tax_equity_return", "Equity: gross return (%)", "percent", "Simplified tax assumptions", "11"),
    _a("tax_equity_rate", "Equity: effective tax on returns (%)", "percent", "Simplified tax assumptions", "12.5"),
    _a("tax_debt_return", "Debt: gross return (%)", "percent", "Simplified tax assumptions", "7"),
    _a("tax_debt_rate", "Debt: effective tax on returns (%)", "percent", "Simplified tax assumptions", "30"),
    _a("tax_hybrid_return", "Hybrid: gross return (%)", "percent", "Simplified tax assumptions", "9"),
    _a("tax_hybrid_rate", "Hybrid: effective tax on returns (%)", "percent", "Simplified tax assumptions", "20"),
    _a("tax_fd_return", "Fixed deposits: gross return (%)", "percent", "Simplified tax assumptions", "7"),
    _a("tax_fd_rate", "Fixed deposits: effective tax on interest (%)", "percent", "Simplified tax assumptions", "30"),
    _a("tax_arbitrage_return", "Arbitrage funds: gross return (%)", "percent", "Simplified tax assumptions", "7"),
    _a("tax_arbitrage_rate", "Arbitrage funds: effective tax on returns (%)", "percent", "Simplified tax assumptions", "20"),
]

DEFAULT_PREFERENCES = {"theme": "light", "number_format": "compact", "show_paise": "false", "household_name": "My Household"}

PRESET_SCENARIOS = [
    ("Conservative 8%", "8", "6"),
    ("Equity Tilt 11%", "11", "6"),
    ("High Inflation 7.5%", "8", "7.5"),
]


def seed_defaults(s: Session) -> None:
    if s.get(Household, 1) is None:
        s.add(Household(id=1, name="My Household", currency="INR"))
        s.flush()
    if not s.scalar(select(func.count()).select_from(Person)):
        s.add(Person(household_id=1, name="Self", relationship_="Self"))
    existing = set(s.scalars(select(AssetCategory.name)))
    for i, (name, ctype, aclass) in enumerate(DEFAULT_ASSET_CATEGORIES):
        if name not in existing:
            s.add(AssetCategory(name=name, category_type=ctype, asset_class=aclass, sort_order=(i + 1) * 10))
    existing = set(s.scalars(select(ExpenseCategory.name)))
    for i, name in enumerate(DEFAULT_EXPENSE_CATEGORIES):
        if name not in existing:
            s.add(ExpenseCategory(name=name, is_essential=name not in NON_ESSENTIAL, sort_order=(i + 1) * 10))
    existing = set(s.scalars(select(Assumption.key).where(Assumption.household_id == 1)))
    for i, a in enumerate(DEFAULT_ASSUMPTIONS):
        if a["key"] not in existing:
            s.add(Assumption(household_id=1, key=a["key"], label=a["label"], value_type=a["value_type"],
                             group_name=a["group"], value=a["value"], description=a["description"], sort_order=(i + 1) * 10))
    for k, v in DEFAULT_PREFERENCES.items():
        if s.get(AppPreference, k) is None:
            s.add(AppPreference(key=k, value=v))
    if not s.scalar(select(func.count()).select_from(RetirementScenario)):
        for name, ret, infl in PRESET_SCENARIOS:
            s.add(RetirementScenario(
                household_id=1, name=name, scenario_type="withdrawal", initial_corpus=Decimal("27000000"),
                monthly_expense=Decimal("80000"), annual_return=Decimal(ret), inflation=Decimal(infl), duration=35,
                calculation_mode="annual", tax_configuration=json.dumps({"mode": "none"}),
                configuration_json=json.dumps({"monthlyRate": "effective", "timing": "end", "expenseStep": "annual"}),
                is_preset=True,
            ))
    s.commit()


# --------------------------------------------------------------------------- demo data


def _months_ago(t: date, n: int) -> date:
    """Same day-of-month n months earlier (negative n = later), clamped to day 28."""
    total = t.year * 12 + (t.month - 1) - n
    return date(total // 12, total % 12 + 1, min(t.day, 28))


def seed_demo(s: Session, today: date | None = None) -> bool:
    """Load illustrative records into an empty database. Returns True when loaded."""
    if s.scalar(select(func.count()).select_from(Asset)):
        return False
    t = today or date.today()
    cat = {c.name: c.id for c in s.scalars(select(AssetCategory))}
    ecat = {c.name: c.id for c in s.scalars(select(ExpenseCategory))}
    self_ = s.scalars(select(Person).order_by(Person.id)).first()
    spouse = Person(household_id=1, name="Spouse", relationship_="Spouse")
    child = Person(household_id=1, name="Child", relationship_="Child")
    s.add_all([spouse, child])
    s.flush()
    inst: dict[str, int] = {}

    def institution(name: str) -> int:
        if name not in inst:
            i = FinancialInstitution(name=name, institution_type="bank")
            s.add(i)
            s.flush()
            inst[name] = i.id
        return inst[name]

    def asset(desc, kind, purpose, category, inst_name, holder, value, liquidity="illiquid", monthly_growth="0.006",
              nominee=None, maturity=None, branch=None, joint=None):
        a = Asset(household_id=1, asset_kind=kind, purpose=purpose, description=desc, asset_category_id=cat[category],
                  institution_id=institution(inst_name) if inst_name else None, branch=branch,
                  account_holder_id=holder.id, nominee_id=nominee.id if nominee else None, liquidity_type=liquidity,
                  maturity_date=maturity, opened_date=_months_ago(t, 24))
        s.add(a)
        s.flush()
        if joint:
            for person, share in joint:
                s.add(AssetOwnership(asset_id=a.id, person_id=person.id, share_percent=Decimal(share)))
        v = Decimal(value)
        g = Decimal(monthly_growth)
        for n in range(18, -1, -3):  # quarterly history for 18 months
            hv = (v / (1 + g) ** n).quantize(Decimal("1"))
            s.add(AssetValuationHistory(asset_id=a.id, valuation_date=_months_ago(t, n) if n else t, value=hv, source="demo"))
        a.current_value, a.valuation_date = v, t
        return a

    asset("HDFC Savings - emergency fund", "bank_account", "current", "Savings Account", "HDFC Bank", self_, "450000", "emergency_fund", "0.004", spouse, branch="Koramangala")
    asset("SBI Savings", "bank_account", "current", "Savings Account", "State Bank of India", spouse, "225000", "liquid", "0.002", self_, branch="Indiranagar")
    asset("ICICI Salary Account", "bank_account", "current", "Salary Account", "ICICI Bank", self_, "180000", "liquid", "0.001")
    asset("Cash at home", "bank_account", "current", "Cash in Hand", None, self_, "25000", "cash", "0")
    asset("Nifty 50 Index Fund (goal: car)", "investment", "current", "Mutual Fund", "UTI AMC", self_, "350000", "illiquid", "0.009")
    pf_ = asset("Employee Provident Fund", "investment", "retirement", "PF", "EPFO", self_, "4200000", monthly_growth="0.007", nominee=spouse)
    asset("PPF - Self", "investment", "retirement", "PPF", "State Bank of India", self_, "1850000", monthly_growth="0.006", nominee=spouse, maturity=date(t.year + 4, 3, 31))
    ppf_sp = asset("PPF - Spouse", "investment", "retirement", "PPF", "HDFC Bank", spouse, "975000", monthly_growth="0.006", nominee=child, maturity=date(t.year + 7, 3, 31))
    asset("Superannuation", "investment", "retirement", "Superannuation", "LIC", self_, "640000", monthly_growth="0.006")
    asset("Gratuity (accrued)", "investment", "retirement", "Gratuity", "Employer", self_, "820000", monthly_growth="0.005")
    mf = asset("Flexi-cap Mutual Funds", "investment", "retirement", "Mutual Fund", "PPFAS AMC", self_, "2800000", monthly_growth="0.011", joint=[(self_, "60"), (spouse, "40")])
    asset("Arbitrage Fund", "investment", "retirement", "Mutual Fund - Arbitrage", "Kotak AMC", spouse, "750000", monthly_growth="0.006")
    asset("Direct equity portfolio", "investment", "retirement", "Shares", "Zerodha", self_, "980000", monthly_growth="0.012")
    asset("Gold ETF", "investment", "retirement", "ETF - Gold", "Nippon AMC", spouse, "325000", monthly_growth="0.010")
    asset("Money-back policy", "investment", "retirement", "Insurance Moneyback", "LIC", self_, "210000", monthly_growth="0.004", maturity=date(t.year + 5, 6, 30))
    asset("Retirement savings - cash", "investment", "retirement", "Savings - Cash", "Axis Bank", self_, "150000", monthly_growth="0.003")

    def fd(desc, inst_name, holder, principal, rate, start, maturity, expected, purpose="current", status="Active", actual=None):
        a = Asset(household_id=1, asset_kind="fixed_deposit", purpose=purpose, description=desc, asset_category_id=cat["Fixed Deposit"],
                  institution_id=institution(inst_name), account_holder_id=holder.id, liquidity_type="illiquid",
                  opened_date=start, maturity_date=maturity)
        a.fixed_deposit = FixedDeposit(principal=Decimal(principal), interest_rate=Decimal(rate), start_date=start,
                                       maturity_date=maturity, expected_maturity_amount=Decimal(expected), status=status)
        s.add(a)
        s.flush()
        s.add(AssetValuationHistory(asset_id=a.id, valuation_date=start, value=Decimal(principal), source="demo"))
        a.current_value, a.valuation_date = Decimal(principal), start
        if status != "Active":
            a.fixed_deposit.actual_maturity_amount = Decimal(actual)
            a.fixed_deposit.closure_date = maturity
            a.active, a.closed_date = False, maturity
            s.add(AssetValuationHistory(asset_id=a.id, valuation_date=maturity, value=Decimal(actual), source="demo"))
        return a

    fd("SBI FD 444 days", "State Bank of India", self_, "500000", "7.10", t - timedelta(days=420), t + timedelta(days=24), "543200")
    fd("HDFC tax-saver FD (retirement)", "HDFC Bank", spouse, "200000", "7.25", _months_ago(t, 20), _months_ago(t, -40), "286400", purpose="retirement")
    fd("Axis FD 2 years", "Axis Bank", self_, "300000", "6.90", _months_ago(t, 30), _months_ago(t, 6), "343500", status="Matured", actual="343500")

    start = _months_ago(t, 18)
    exp_rows = [
        ("Groceries", "Groceries", "monthly", "13000", None), ("Food delivery", "Food Delivery", "monthly", "4000", None),
        ("Petrol", "Petrol", "monthly", "6000", self_), ("Dining out", "Dining", "monthly", "5000", None),
        ("Electricity", "Electricity", "monthly", "3500", None), ("Cooking gas", "Gas", "monthly", "1100", None),
        ("Mobile recharge", "Mobile Recharge", "quarterly", "2400", None), ("Doctor visits", "Doctor", "monthly", "2000", None),
        ("Broadband", "Internet", "monthly", "1000", None), ("Clothing", "Clothing", "annual", "30000", None),
        ("Medicines", "Medicines", "monthly", "2500", None), ("Car servicing", "Vehicle Servicing", "annual", "12000", self_),
        ("Property tax", "Property Tax", "annual", "18000", None), ("Society maintenance", "Maintenance", "monthly", "4500", None),
        ("Term insurance premium", "Term Insurance", "annual", "36000", self_), ("Home repairs", "House Maintenance", "annual", "25000", None),
        ("Family vacation", "Travel", "annual", "120000", None), ("Car insurance", "Vehicle Insurance", "annual", "22000", self_),
        ("School fees", "Education", "quarterly", "60000", child), ("Occupational therapy", "Occupational Therapy", "monthly", "8000", child),
        ("Cabs & metro", "Transport", "monthly", "3000", spouse), ("Daycare", "Daycare", "monthly", "12000", child),
    ]
    for desc, cname, freq, amount, person in exp_rows:
        sid = str(uuid.uuid4())
        e = Expense(household_id=1, series_id=sid, description=desc, category_id=ecat[cname], person_id=person.id if person else None,
                    amount=Decimal(amount), frequency=freq, recurring=True, effective_from=start, active=True)
        s.add(e)
        if desc == "Groceries":  # price rise 6 months ago -> two versions
            changed = _months_ago(t, 6)
            e.effective_to = changed
            s.add(Expense(household_id=1, series_id=sid, description=desc, category_id=ecat[cname], amount=Decimal("15000"),
                          frequency=freq, recurring=True, effective_from=changed, active=True))
    s.add(Expense(household_id=1, series_id=str(uuid.uuid4()), description="New refrigerator", category_id=ecat["Other Expenses"],
                  amount=Decimal("65000"), frequency="one_time", recurring=False, expense_date=_months_ago(t, 3),
                  effective_from=_months_ago(t, 3), active=True))

    loan = Liability(household_id=1, description="Car loan", liability_type="Vehicle loan", institution_id=institution("HDFC Bank"),
                     borrower_id=self_.id, principal=Decimal("600000"), interest_rate=Decimal("9.1"), emi_amount=Decimal("15500"),
                     start_date=_months_ago(t, 24), end_date=_months_ago(t, -24))
    s.add(loan)
    s.flush()
    for n in range(18, -1, -3):
        bal = Decimal("320000") + Decimal(n) * Decimal("12500")
        s.add(LiabilityBalanceHistory(liability_id=loan.id, balance_date=_months_ago(t, n) if n else t, balance=bal))
    loan.outstanding_amount, loan.valuation_date = Decimal("320000"), t

    g1 = FinancialGoal(household_id=1, name="Child's higher education", goal_type="education", target_amount=Decimal("2500000"),
                       target_date=date(t.year + 10, 6, 1), priority="high")
    g1.links.append(GoalAssetLink(asset_id=ppf_sp.id, allocation_percent=Decimal("50")))
    g2 = FinancialGoal(household_id=1, name="Retirement corpus", goal_type="retirement", target_amount=Decimal("27000000"),
                       target_date=date(t.year + 20, 4, 1), priority="high")
    g2.links.append(GoalAssetLink(asset_id=pf_.id, allocation_percent=Decimal("100")))
    g2.links.append(GoalAssetLink(asset_id=mf.id, allocation_percent=Decimal("100")))
    g3 = FinancialGoal(household_id=1, name="Car replacement", goal_type="major_purchase", target_amount=Decimal("1200000"),
                       current_amount=Decimal("350000"), target_date=date(t.year + 4, 1, 1), priority="low")
    s.add_all([g1, g2, g3])
    inc = s.scalars(select(Assumption).where(Assumption.key == "monthly_household_income")).first()
    if inc is not None and inc.value is None:
        inc.value = "250000"
    s.commit()
    return True
