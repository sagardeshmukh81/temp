"""Retirement corpus withdrawal & inflation simulator - Python reference engine.

The interactive simulator runs the TypeScript twin of this module in the browser
(frontend/src/calc/withdrawal.ts). This copy powers server-side reports/exports,
and both are verified against shared/test-vectors/withdrawal.json.

Annual closed-form model (withdrawals at END of each year)
    W_t = W1 (1+g)^(t-1),  W1 = 12 M
    C_t = max(0, C0 (1+r)^t - W1 ((1+r)^t - (1+g)^t) / (r - g))     r != g
    C_t = max(0, C0 (1+r)^t - W1 t (1+r)^(t-1))                     r ~= g
    Interest_t = Opening_t x r ; Real_t = C_t / (1+g)^t

Monthly model
    rm = (1+r)^(1/12) - 1  (effective, default)   or   r / 12 (nominal)
    Withdrawal(m) = M (1+g)^floor((m-1)/12)  (expense steps up every 12 months, default)
                  = M (1+g)^((m-1)/12)       ("smooth" option, literal formula)
    timing "end":   interest on opening, then withdraw at month end (default)
    timing "start": withdraw at month start, interest on the remainder
    Withdrawals stop at depletion; balances never go negative.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, localcontext

from .money import HUNDRED, ZERO

EPS = Decimal("1e-9")


@dataclass
class AssetClassAssumption:
    asset_class: str
    weight: Decimal  # % of corpus
    gross_return: Decimal  # % p.a.
    tax_rate: Decimal  # % of returns


@dataclass
class TaxConfig:
    mode: str = "none"  # none | flat_drag | post_tax | asset_class
    flat_drag: Decimal = ZERO  # percentage points deducted from return
    tax_rate: Decimal = ZERO  # % of gross return
    allocations: list[AssetClassAssumption] = field(default_factory=list)


@dataclass
class SimulationInputs:
    initial_corpus: Decimal
    monthly_expense: Decimal
    annual_return: Decimal  # % p.a., gross
    inflation: Decimal  # % p.a.
    years: int
    mode: str = "annual"  # annual | monthly
    monthly_rate: str = "effective"  # effective | nominal
    timing: str = "end"  # end | start (monthly mode)
    expense_step: str = "annual"  # annual | smooth (monthly mode)
    tax: TaxConfig = field(default_factory=TaxConfig)


def effective_return(inp: SimulationInputs) -> tuple[Decimal, Decimal, bool]:
    """(gross %, modeled %, is_post_tax)."""
    t = inp.tax
    if t.mode == "flat_drag":
        return inp.annual_return, inp.annual_return - t.flat_drag, True
    if t.mode == "post_tax":
        return inp.annual_return, inp.annual_return * (1 - t.tax_rate / HUNDRED), True
    if t.mode == "asset_class" and t.allocations:
        w = sum((a.weight for a in t.allocations), ZERO)
        if w == 0:
            return ZERO, ZERO, True
        gross = sum((a.weight * a.gross_return for a in t.allocations), ZERO) / w
        net = sum((a.weight * a.gross_return * (1 - a.tax_rate / HUNDRED) for a in t.allocations), ZERO) / w
        return gross, net, True
    return inp.annual_return, inp.annual_return, False


def closed_form_corpus(c0: Decimal, w1: Decimal, r: Decimal, g: Decimal, t: int) -> Decimal:
    if t == 0:
        return c0
    gr = (1 + r) ** t
    if abs(r - g) < EPS:
        val = c0 * gr - w1 * t * (1 + r) ** (t - 1)
    else:
        val = c0 * gr - w1 * (gr - (1 + g) ** t) / (r - g)
    return max(ZERO, val)


def _row(year, opening, scheduled, actual, w1, prev_sched, g, interest, ending):
    deflator = (1 + g) ** year
    return {
        "year": year,
        "opening": opening,
        "scheduled_withdrawal": scheduled,
        "actual_withdrawal": actual,
        "expense_inflation_pct": ((1 + g) ** (year - 1) - 1) * HUNDRED,
        "yoy_expense_increase": ZERO if prev_sched is None else scheduled - prev_sched,
        "interest": interest,
        "net_change": ending - opening,
        "ending": ending,
        "real_ending": ending / deflator,
    }


def _simulate_annual(inp: SimulationInputs, r: Decimal, g: Decimal):
    w1 = inp.monthly_expense * 12
    rows, depleted = [], False
    prev = None
    opening = inp.initial_corpus
    for t in range(1, inp.years + 1):
        scheduled = w1 * (1 + g) ** (t - 1)
        interest = opening * r
        if depleted:
            ending, actual = ZERO, ZERO
        else:
            ending = closed_form_corpus(inp.initial_corpus, w1, r, g, t)
            actual = scheduled if ending > 0 else max(ZERO, opening + interest)
            if ending <= 0:
                ending = ZERO
                depleted = True
        rows.append(_row(t, opening, scheduled, actual, w1, prev, g, interest, ending))
        prev = scheduled
        opening = ending
    return rows, None


def _simulate_monthly(inp: SimulationInputs, r: Decimal, g: Decimal):
    rm = (1 + r) ** (Decimal(1) / Decimal(12)) - 1 if inp.monthly_rate == "effective" else r / 12
    months, rows = [], []
    balance = inp.initial_corpus
    depleted_month = None
    prev = None
    for t in range(1, inp.years + 1):
        y_open, y_sched, y_actual, y_int = balance, ZERO, ZERO, ZERO
        for mi in range(1, 13):
            m = (t - 1) * 12 + mi
            exp = Decimal(m - 1) / 12 if inp.expense_step == "smooth" else Decimal((m - 1) // 12)
            sched = inp.monthly_expense * (1 + g) ** exp
            opening = balance
            if depleted_month is not None:
                interest, actual, closing = ZERO, ZERO, ZERO
            elif inp.timing == "start":
                actual = min(sched, opening)
                interest = (opening - actual) * rm
                closing = opening - actual + interest
            else:
                interest = opening * rm
                actual = min(sched, opening + interest)
                closing = opening + interest - actual
            if depleted_month is None and closing <= 0:
                closing = ZERO
                depleted_month = m
            balance = closing
            y_sched += sched
            y_actual += actual
            y_int += interest
            months.append({
                "month": m, "year": t, "month_in_year": mi, "opening": opening, "scheduled_withdrawal": sched,
                "actual_withdrawal": actual, "interest": interest, "closing": closing,
            })
        rows.append(_row(t, y_open, y_sched, y_actual, None, prev, g, y_int, balance))
        prev = y_sched
    return rows, (months, depleted_month)


def simulate(inp: SimulationInputs) -> dict:
    with localcontext() as ctx:
        ctx.prec = 40
        gross, net, post_tax = effective_return(inp)
        r, g = net / HUNDRED, inp.inflation / HUNDRED
        if inp.mode == "monthly":
            rows, (months, depleted_month) = _simulate_monthly(inp, r, g)
        else:
            rows, _ = _simulate_annual(inp, r, g)
            months, depleted_month = None, None

        crossover = next((row["year"] for row in rows if row["scheduled_withdrawal"] >= row["interest"]), None)
        depletion = next((row["year"] for row in rows if row["ending"] <= 0), None)
        for row in rows:
            row["is_crossover"] = row["year"] == crossover
            row["is_depletion"] = row["year"] == depletion
        peak_value, peak_year = inp.initial_corpus, 0
        for row in rows:
            if row["ending"] > peak_value:
                peak_value, peak_year = row["ending"], row["year"]
        first_w = rows[0]["scheduled_withdrawal"] if rows else ZERO
        last_w = rows[-1]["scheduled_withdrawal"] if rows else ZERO
        final = rows[-1]["ending"] if rows else inp.initial_corpus
        metrics = {
            "initial_corpus": inp.initial_corpus,
            "gross_return": gross,
            "modeled_return": net,
            "return_is_post_tax": post_tax,
            "nominal_ending": final,
            "real_ending": rows[-1]["real_ending"] if rows else inp.initial_corpus,
            "first_year_withdrawal": first_w,
            "final_year_withdrawal": last_w,
            "total_withdrawals": sum((row["actual_withdrawal"] for row in rows), ZERO),
            "total_interest": sum((row["interest"] for row in rows), ZERO),
            "expense_increase": last_w - first_w,
            "expense_increase_pct": ((last_w / first_w) - 1) * HUNDRED if first_w else None,
            "peak_corpus": peak_value,
            "peak_year": peak_year,
            "crossover_year": crossover,
            "depletion_year": depletion,
            "depletion_month": depleted_month,
            "sustainable": depletion is None,
        }
        return {"metrics": metrics, "rows": rows, "months": months}
