"""Tabular reports with JSON, CSV and Excel output.

Each report builder returns ``(columns, rows)`` where a column is
``(key, header, type)`` and type is one of text | money | percent | date | int | bool.
"""
from __future__ import annotations

import csv
import io
from datetime import date
from decimal import Decimal
from typing import Callable

from sqlalchemy.orm import Session

from ..calculations import portfolio as pf
from ..errors import NotFound, ValidationFailed
from . import assets as asset_svc
from . import dashboard as dash_svc
from . import expenses as exp_svc
from . import fixed_deposits as fd_svc
from . import goals as goal_svc
from . import scenarios as sc_svc

Column = tuple[str, str, str]

GROUP_COLS: list[Column] = [("key", "Group", "text"), ("value", "Value (INR)", "money"), ("percent", "Share %", "percent"), ("count", "Items", "int"), ("missing", "Missing values", "int")]


def _asset_allocation(s, p):
    return GROUP_COLS, dash_svc.position(s, p.get("as_of"))["allocation"]["by_category"]


def _holder_allocation(s, p):
    return GROUP_COLS, dash_svc.position(s, p.get("as_of"))["allocation"]["by_holder"]


def _retirement(s, p):
    rows = asset_svc.list_assets(s, purpose="retirement")
    total = sum((r["current_value"] for r in rows if r["counted"] and r["current_value"] is not None), Decimal(0))
    out = []
    for r in rows:
        out.append({
            "description": r["description"],
            "category": (r["category"] or {}).get("name"),
            "institution": (r["institution"] or {}).get("name"),
            "branch": r["branch"],
            "holder": (r["account_holder"] or {}).get("name"),
            "nominee": (r["nominee"] or {}).get("name"),
            "value": r["current_value"],
            "percent": pf.percent(r["current_value"], total) if r["counted"] else None,
            "maturity_date": r["maturity_date"],
            "valuation_date": r["valuation_date"],
            "comments": r["notes"],
        })
    cols = [("description", "Description", "text"), ("category", "Investment type", "text"), ("institution", "Institution", "text"),
            ("branch", "Branch", "text"), ("holder", "Account holder", "text"), ("nominee", "Nominee", "text"),
            ("value", "Current value", "money"), ("percent", "Allocation %", "percent"), ("maturity_date", "Maturity date", "date"),
            ("valuation_date", "Last updated", "date"), ("comments", "Comments", "text")]
    return cols, out


def _current_assets(s, p):
    rows = asset_svc.list_assets(s, purpose="current", kind="bank_account,investment")
    out = [{
        "description": r["description"], "kind": r["asset_kind"], "institution": (r["institution"] or {}).get("name"),
        "branch": r["branch"], "holder": (r["account_holder"] or {}).get("name"), "nominee": (r["nominee"] or {}).get("name"),
        "type": (r["category"] or {}).get("name"), "liquidity": r["liquidity_type"], "value": r["current_value"],
        "valuation_date": r["valuation_date"], "comments": r["notes"],
    } for r in rows]
    cols = [("description", "Description", "text"), ("kind", "Kind", "text"), ("institution", "Institution", "text"),
            ("branch", "Branch", "text"), ("holder", "Account holder", "text"), ("nominee", "Nominee", "text"),
            ("type", "Account type", "text"), ("liquidity", "Classification", "text"), ("value", "Balance", "money"),
            ("valuation_date", "Last updated", "date"), ("comments", "Comments", "text")]
    return cols, out


def _fds(s, p):
    rows = fd_svc.list_fds(s, status=p.get("status"))
    out = []
    for r in rows:
        fd = r["fixed_deposit"]
        out.append({
            "description": r["description"], "institution": (r["institution"] or {}).get("name"), "branch": r["branch"],
            "holder": (r["account_holder"] or {}).get("name"), "start_date": fd["start_date"], "maturity_date": fd["maturity_date"],
            "rate": fd["interest_rate"], "principal": fd["principal"], "expected": fd["expected_maturity_amount"],
            "interest": fd["expected_interest"], "actual": fd["actual_maturity_amount"], "status": fd["status"],
            "purpose": r["purpose"], "nominee": (r["nominee"] or {}).get("name"), "comments": r["notes"],
        })
    cols = [("description", "Description", "text"), ("institution", "Institution", "text"), ("branch", "Branch", "text"),
            ("holder", "Account holder", "text"), ("start_date", "Start", "date"), ("maturity_date", "Maturity", "date"),
            ("rate", "Rate %", "percent"), ("principal", "Principal", "money"), ("expected", "Expected maturity", "money"),
            ("interest", "Expected interest", "money"), ("actual", "Actual maturity", "money"), ("status", "Status", "text"),
            ("purpose", "Purpose", "text"), ("nominee", "Nominee", "text"), ("comments", "Comments", "text")]
    return cols, out


def _fd_distribution(s, p):
    summ = fd_svc.fd_summary(s)
    rows = [{"dimension": "Institution", **g} for g in summ["by_institution"]] + [{"dimension": "Account holder", **g} for g in summ["by_holder"]]
    cols = [("dimension", "Dimension", "text"), ("key", "Group", "text"), ("principal", "Active principal", "money"),
            ("expected_maturity", "Expected maturity", "money"), ("percent", "Share %", "percent"), ("count", "Deposits", "int")]
    return cols, rows


def _expenses(s, p):
    rows = exp_svc.list_expenses(s, include_inactive=bool(p.get("include_inactive")))
    out = [{
        "description": r["description"], "category": (r["category"] or {}).get("name"), "frequency": r["frequency"],
        "person": (r["person"] or {}).get("name"), "amount": r["amount"], "monthly": r["monthly_equivalent"],
        "annual": r["annual_equivalent"], "date": r["expense_date"], "active": r["active"], "comments": r["notes"],
    } for r in rows]
    cols = [("description", "Description", "text"), ("category", "Category", "text"), ("frequency", "Frequency", "text"),
            ("person", "Person", "text"), ("amount", "Amount", "money"), ("monthly", "Monthly equivalent", "money"),
            ("annual", "Annual equivalent", "money"), ("date", "Date (one-time)", "date"), ("active", "Active", "bool"),
            ("comments", "Comments", "text")]
    return cols, out


def _expense_breakdown(s, p):
    summ = exp_svc.expense_summary(s, p.get("exclude_category_ids"))
    cols = [("key", "Category", "text"), ("monthly", "Monthly", "money"), ("annual", "Annual", "money"), ("percent", "Share %", "percent")]
    return cols, summ["by_category"]


def _expense_trend_monthly(s, p):
    t = exp_svc.expense_trend(s, int(p.get("months") or 24), p.get("exclude_category_ids"))
    cols = [("period", "Month", "text"), ("recurring", "Recurring run-rate", "money"), ("one_time", "One-time spend", "money")]
    return cols, t["monthly"]


def _expense_trend_annual(s, p):
    t = exp_svc.expense_trend(s, int(p.get("months") or 60), p.get("exclude_category_ids"))
    cols = [("period", "Year", "text"), ("recurring", "Recurring total", "money"), ("one_time", "One-time total", "money"),
            ("months", "Months covered", "int"), ("partial", "Partial year", "bool")]
    return cols, t["annual"]


def _networth(s, p):
    h = dash_svc.networth_history(s, p.get("start"), p.get("end"))
    cols = [("date", "Date", "date"), ("current_assets", "Current assets", "money"), ("retirement_assets", "Retirement assets", "money"),
            ("total_assets", "Total assets", "money"), ("total_liabilities", "Liabilities", "money"), ("net_worth", "Net worth", "money")]
    return cols, h["series"]


def _scenario_projection(s, p):
    sid = p.get("scenario_id")
    if not sid:
        raise ValidationFailed("scenario_id is required")
    res = sc_svc.simulate_scenario(s, int(sid))
    cols = [("year", "Year", "int"), ("opening", "Opening corpus", "money"), ("scheduled_withdrawal", "Scheduled withdrawal", "money"),
            ("actual_withdrawal", "Actual withdrawal", "money"), ("expense_inflation_pct", "Expense vs year 1 %", "percent"),
            ("yoy_expense_increase", "YoY expense increase", "money"), ("interest", "Interest earned", "money"),
            ("net_change", "Net change", "money"), ("ending", "Nominal ending corpus", "money"),
            ("real_ending", "Real ending corpus (today's INR)", "money"), ("is_crossover", "Crossover", "bool"),
            ("is_depletion", "Depletion", "bool")]
    return cols, res["rows"]


def _scenario_comparison(s, p):
    ids = p.get("ids") or [x["id"] for x in sc_svc.list_scenarios(s, "withdrawal")]
    out = []
    for i in ids:
        res = sc_svc.simulate_scenario(s, int(i))
        m, sc = res["metrics"], res["scenario"]
        out.append({
            "name": sc["name"], "corpus": sc["initial_corpus"], "expense": sc["monthly_expense"], "return": sc["annual_return"],
            "modeled_return": m["modeled_return"], "inflation": sc["inflation"], "years": sc["duration"], "mode": sc["calculation_mode"],
            "ending": m["nominal_ending"], "real_ending": m["real_ending"], "withdrawals": m["total_withdrawals"],
            "crossover": m["crossover_year"], "depletion": m["depletion_year"],
            "status": "Sustainable" if m["sustainable"] else "Depletes",
        })
    cols = [("name", "Scenario", "text"), ("corpus", "Starting corpus", "money"), ("expense", "Monthly expense", "money"),
            ("return", "Return %", "percent"), ("modeled_return", "Modeled return %", "percent"), ("inflation", "Inflation %", "percent"),
            ("years", "Years", "int"), ("mode", "Model", "text"), ("ending", "Ending corpus", "money"),
            ("real_ending", "Real ending corpus", "money"), ("withdrawals", "Total withdrawals", "money"),
            ("crossover", "Crossover year", "int"), ("depletion", "Depletion year", "int"), ("status", "Sustainability", "text")]
    return cols, out


def _goals(s, p):
    cols = [("name", "Goal", "text"), ("goal_type", "Type", "text"), ("priority", "Priority", "text"), ("target_amount", "Target", "money"),
            ("allocated", "Allocated", "money"), ("progress_percent", "Progress %", "percent"), ("target_date", "Target date", "date"),
            ("projected_value", "Projected value", "money"), ("projected_shortfall", "Projected shortfall", "money"),
            ("required_monthly_sip", "Required monthly SIP", "money")]
    return cols, goal_svc.list_goals(s)


REPORTS: dict[str, tuple[str, str, Callable]] = {
    "asset_allocation": ("Asset allocation", "Assets by category (actual position)", _asset_allocation),
    "holder_allocation": ("Account-holder allocation", "Assets by owner, honouring joint shares", _holder_allocation),
    "current_assets": ("Current assets & bank accounts", "Register of current assets", _current_assets),
    "retirement_portfolio": ("Retirement portfolio", "Retirement register with allocation %", _retirement),
    "fixed_deposits": ("Fixed deposits", "All deposits including closed ones", _fds),
    "fd_distribution": ("FD distribution", "Active FDs by bank and account holder", _fd_distribution),
    "expenses": ("Expense register", "Current expenses with monthly/annual equivalents", _expenses),
    "expense_breakdown": ("Expense breakdown", "Recurring expenses by category", _expense_breakdown),
    "expense_trend_monthly": ("Monthly expense trend", "Recurring run-rate and one-time spend per month", _expense_trend_monthly),
    "expense_trend_annual": ("Annual expense trend", "Totals per calendar year", _expense_trend_annual),
    "networth_history": ("Net-worth history", "Month-end net worth reconstructed from history", _networth),
    "scenario_projection": ("Retirement corpus projection", "Year-by-year ledger for a saved scenario", _scenario_projection),
    "scenario_comparison": ("Scenario comparison", "Key metrics across saved withdrawal scenarios", _scenario_comparison),
    "goals": ("Financial goals", "Goal progress and projected shortfall", _goals),
}


def catalog() -> list[dict]:
    return [{"key": k, "title": v[0], "description": v[1]} for k, v in REPORTS.items()]


def build(s: Session, key: str, params: dict) -> tuple[str, list[Column], list[dict]]:
    if key not in REPORTS:
        raise NotFound(f"Unknown report '{key}'")
    title, _, fn = REPORTS[key]
    cols, rows = fn(s, params)
    return title, cols, rows


def _cell(v, typ: str):
    if v is None:
        return ""
    if typ == "bool":
        return "Yes" if v else "No"
    if isinstance(v, Decimal):
        q = Decimal("0.01") if typ in ("money", "percent") else Decimal("0.0001")
        return format(v.quantize(q), "f")
    if isinstance(v, date):
        return v.isoformat()
    return v


def to_csv(cols: list[Column], rows: list[dict]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([c[1] for c in cols])
    for r in rows:
        w.writerow([_cell(r.get(c[0]), c[2]) for c in cols])
    return ("﻿" + buf.getvalue()).encode("utf-8")  # BOM so Excel opens UTF-8 (₹) correctly


INR_FORMAT = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00'


def to_xlsx(title: str, cols: list[Column], rows: list[dict]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = title[:31]
    ws.append([c[1] for c in cols])
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="5B3FD9")
    for r in rows:
        values = []
        for key, _, typ in cols:
            v = r.get(key)
            if typ == "bool" and v is not None:
                v = "Yes" if v else "No"
            elif isinstance(v, Decimal):
                v = float(v.quantize(Decimal("0.01")))  # Excel cells are binary floats; rounded to paise first
            values.append(v)
        ws.append(values)
    for idx, (_, header, typ) in enumerate(cols, start=1):
        letter = get_column_letter(idx)
        ws.column_dimensions[letter].width = max(12, min(40, len(header) + 4))
        fmt = {"money": INR_FORMAT, "percent": "0.00", "date": "yyyy-mm-dd"}.get(typ)
        if fmt:
            for row in ws.iter_rows(min_row=2, min_col=idx, max_col=idx):
                row[0].number_format = fmt
    ws.freeze_panes = "A2"
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
