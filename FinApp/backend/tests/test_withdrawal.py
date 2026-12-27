"""Withdrawal engine tests.

The shared vectors in shared/test-vectors/withdrawal.json are also asserted by the
frontend (vitest), which guarantees the browser and the server agree to the paisa.
"""
from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.calculations.withdrawal import SimulationInputs, TaxConfig, closed_form_corpus, simulate

D = Decimal
VECTORS = Path(__file__).resolve().parents[2] / "shared" / "test-vectors" / "withdrawal.json"
CASES = json.loads(VECTORS.read_text(encoding="utf-8"))


def to_inputs(c: dict) -> SimulationInputs:
    from tools.generate_test_vectors import to_inputs as conv

    return conv(c)


def r2(x) -> str:
    return format(D(x).quantize(D("0.01")), "f")


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_shared_vector(case):
    res = simulate(to_inputs(case["inputs"]))
    m, e = res["metrics"], case["expected"]
    assert r2(m["nominal_ending"]) == e["nominalEnding"]
    assert r2(m["real_ending"]) == e["realEnding"]
    assert r2(m["total_withdrawals"]) == e["totalWithdrawals"]
    assert r2(m["total_interest"]) == e["totalInterest"]
    assert m["crossover_year"] == e["crossoverYear"]
    assert m["depletion_year"] == e["depletionYear"]
    assert m["depletion_month"] == e["depletionMonth"]
    for row in e["rows"]:
        actual = res["rows"][row["year"] - 1]
        assert r2(actual["ending"]) == row["ending"]


def base(**kw) -> SimulationInputs:
    v = dict(initial_corpus=D("27000000"), monthly_expense=D("80000"), annual_return=D("8"), inflation=D("6"), years=35)
    v.update(kw)
    return SimulationInputs(**v)


def test_annual_iteration_equals_closed_form():
    res = simulate(base())
    for t in (1, 10, 25, 35):
        cf = closed_form_corpus(D("27000000"), D("960000"), D("0.08"), D("0.06"), t)
        assert abs(res["rows"][t - 1]["ending"] - cf) < D("0.01")


def test_closed_form_equal_rates_branch():
    # r == g: C_t = C0(1+r)^t - W1 * t * (1+r)^(t-1)
    cf = closed_form_corpus(D("1000"), D("100"), D("0.05"), D("0.05"), 2)
    assert cf == D("1000") * D("1.05") ** 2 - D("100") * 2 * D("1.05")


def test_first_withdrawal_is_twelve_months_of_expense_and_inflates():
    rows = simulate(base())["rows"]
    assert rows[0]["scheduled_withdrawal"] == D("960000")
    assert rows[1]["scheduled_withdrawal"] == D("960000") * D("1.06")


def test_corpus_never_goes_negative_and_depletion_is_reported():
    res = simulate(base(initial_corpus=D("5000000")))
    assert res["metrics"]["depletion_year"] is not None
    assert all(r["ending"] >= 0 for r in res["rows"])
    assert res["metrics"]["sustainable"] is False


def test_monthly_mode_reports_depletion_month():
    res = simulate(base(initial_corpus=D("1000000"), mode="monthly"))
    assert res["metrics"]["depletion_month"] is not None
    assert res["months"] is not None


def test_tax_modes_reduce_the_modeled_return():
    flat = simulate(base(tax=TaxConfig(mode="flat_drag", flat_drag=D("1"))))["metrics"]
    post = simulate(base(annual_return=D("10"), tax=TaxConfig(mode="post_tax", tax_rate=D("20"))))["metrics"]
    assert flat["modeled_return"] == D("7")
    assert post["modeled_return"] == D("8")
    assert post["return_is_post_tax"] is True


def test_simulation_does_not_mutate_inputs():
    inp = base()
    before = repr(inp)
    simulate(inp)
    assert repr(inp) == before
