"""Regenerate shared/test-vectors/withdrawal.json from the Python reference engine.

Run from backend/:  python tools/generate_test_vectors.py
Both test suites (pytest and vitest) assert their engine against this file, so
only regenerate it after deliberately changing the calculation rules.
"""
from __future__ import annotations

import json
import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.calculations.withdrawal import AssetClassAssumption, SimulationInputs, TaxConfig, simulate  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "shared" / "test-vectors" / "withdrawal.json"

ALLOC = [
    {"assetClass": "equity", "weight": 50, "grossReturn": 11, "taxRate": 12.5},
    {"assetClass": "debt", "weight": 30, "grossReturn": 7, "taxRate": 30},
    {"assetClass": "arbitrage", "weight": 20, "grossReturn": 7, "taxRate": 20},
]

CASES = [
    ("default annual", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=8, inflation=6, years=35, mode="annual")),
    ("default monthly", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=8, inflation=6, years=35, mode="monthly")),
    ("equal rates annual", dict(initialCorpus=10000000, monthlyExpense=80000, annualReturn=6, inflation=6, years=35, mode="annual")),
    ("equal rates monthly", dict(initialCorpus=10000000, monthlyExpense=80000, annualReturn=6, inflation=6, years=35, mode="monthly")),
    ("monthly nominal start smooth", dict(initialCorpus=20000000, monthlyExpense=100000, annualReturn=9, inflation=7, years=40,
                                          mode="monthly", monthlyRate="nominal", timing="start", expenseStep="smooth")),
    ("zero return zero inflation", dict(initialCorpus=10000000, monthlyExpense=50000, annualReturn=0, inflation=0, years=20, mode="annual")),
    ("zero return zero inflation monthly", dict(initialCorpus=10000000, monthlyExpense=50000, annualReturn=0, inflation=0, years=20, mode="monthly")),
    ("equity tilt", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=11, inflation=6, years=35, mode="annual")),
    ("high inflation", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=8, inflation=7.5, years=35, mode="annual")),
    ("flat drag", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=8, inflation=6, years=35, mode="annual",
                       tax={"mode": "flat_drag", "flatDrag": 1, "taxRate": 0, "allocations": []})),
    ("post tax monthly", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=10, inflation=6, years=35, mode="monthly",
                              tax={"mode": "post_tax", "flatDrag": 0, "taxRate": 20, "allocations": []})),
    ("asset class", dict(initialCorpus=27000000, monthlyExpense=80000, annualReturn=8, inflation=6, years=35, mode="annual",
                         tax={"mode": "asset_class", "flatDrag": 0, "taxRate": 0, "allocations": ALLOC})),
    ("near equal rates", dict(initialCorpus=15000000, monthlyExpense=60000, annualReturn=6.0000000001, inflation=6, years=30, mode="annual")),
]


def D(x) -> Decimal:
    return Decimal(str(x))


def to_inputs(c: dict) -> SimulationInputs:
    tax = c.get("tax", {"mode": "none", "flatDrag": 0, "taxRate": 0, "allocations": []})
    return SimulationInputs(
        initial_corpus=D(c["initialCorpus"]), monthly_expense=D(c["monthlyExpense"]), annual_return=D(c["annualReturn"]),
        inflation=D(c["inflation"]), years=c["years"], mode=c["mode"], monthly_rate=c.get("monthlyRate", "effective"),
        timing=c.get("timing", "end"), expense_step=c.get("expenseStep", "annual"),
        tax=TaxConfig(tax["mode"], D(tax["flatDrag"]), D(tax["taxRate"]),
                      [AssetClassAssumption(a["assetClass"], D(a["weight"]), D(a["grossReturn"]), D(a["taxRate"])) for a in tax["allocations"]]),
    )


def r2(x) -> str:
    return format(Decimal(x).quantize(Decimal("0.01")), "f")


def main() -> None:
    vectors = []
    for name, c in CASES:
        full = {"monthlyRate": "effective", "timing": "end", "expenseStep": "annual",
                "tax": {"mode": "none", "flatDrag": 0, "taxRate": 0, "allocations": []}, **c}
        res = simulate(to_inputs(full))
        m = res["metrics"]
        sample_years = sorted({1, min(10, full["years"]), full["years"]})
        vectors.append({
            "name": name,
            "inputs": full,
            "expected": {
                "nominalEnding": r2(m["nominal_ending"]),
                "realEnding": r2(m["real_ending"]),
                "totalWithdrawals": r2(m["total_withdrawals"]),
                "totalInterest": r2(m["total_interest"]),
                "peakCorpus": r2(m["peak_corpus"]),
                "modeledReturn": r2(m["modeled_return"]),
                "crossoverYear": m["crossover_year"],
                "depletionYear": m["depletion_year"],
                "depletionMonth": m["depletion_month"],
                "rows": [
                    {"year": y, "ending": r2(res["rows"][y - 1]["ending"]), "realEnding": r2(res["rows"][y - 1]["real_ending"]),
                     "interest": r2(res["rows"][y - 1]["interest"]), "actualWithdrawal": r2(res["rows"][y - 1]["actual_withdrawal"])}
                    for y in sample_years
                ],
            },
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(vectors, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(vectors)} vectors to {OUT}")


if __name__ == "__main__":
    main()
