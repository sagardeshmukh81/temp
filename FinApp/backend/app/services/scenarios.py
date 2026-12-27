"""Saved retirement scenarios (withdrawal & accumulation). Scenarios never touch actual records
or the default assumptions; they are self-contained input sets."""
from __future__ import annotations

import json
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..calculations import withdrawal as wd
from ..models import RetirementScenario
from ..schemas import ScenarioIn
from .common import DEFAULT_HOUSEHOLD_ID, get_or_404


def scenario_dict(x: RetirementScenario) -> dict:
    return {
        "id": x.id,
        "name": x.name,
        "scenario_type": x.scenario_type,
        "initial_corpus": x.initial_corpus,
        "monthly_expense": x.monthly_expense,
        "annual_return": x.annual_return,
        "inflation": x.inflation,
        "duration": x.duration,
        "calculation_mode": x.calculation_mode,
        "tax_configuration": json.loads(x.tax_configuration) if x.tax_configuration else None,
        "configuration": json.loads(x.configuration_json) if x.configuration_json else None,
        "is_preset": x.is_preset,
        "created_at": x.created_at,
        "updated_at": x.updated_at,
    }


def list_scenarios(s: Session, scenario_type: str | None = None) -> list[dict]:
    q = select(RetirementScenario).where(RetirementScenario.household_id == DEFAULT_HOUSEHOLD_ID)
    if scenario_type:
        q = q.where(RetirementScenario.scenario_type == scenario_type)
    return [scenario_dict(x) for x in s.scalars(q.order_by(RetirementScenario.is_preset.desc(), RetirementScenario.name))]


def get_scenario(s: Session, scenario_id: int) -> dict:
    return scenario_dict(get_or_404(s, RetirementScenario, scenario_id, "Scenario"))


def save_scenario(s: Session, data: ScenarioIn, scenario_id: int | None = None) -> dict:
    x = get_or_404(s, RetirementScenario, scenario_id, "Scenario") if scenario_id else RetirementScenario(
        household_id=DEFAULT_HOUSEHOLD_ID
    )
    x.name = data.name
    x.scenario_type = data.scenario_type
    x.initial_corpus = data.initial_corpus
    x.monthly_expense = data.monthly_expense
    x.annual_return = data.annual_return
    x.inflation = data.inflation
    x.duration = data.duration
    x.calculation_mode = data.calculation_mode
    x.tax_configuration = json.dumps(data.tax_configuration) if data.tax_configuration is not None else None
    x.configuration_json = json.dumps(data.configuration) if data.configuration is not None else None
    s.add(x)
    s.commit()
    return scenario_dict(x)


def rename_scenario(s: Session, scenario_id: int, name: str) -> dict:
    x = get_or_404(s, RetirementScenario, scenario_id, "Scenario")
    x.name = name
    s.commit()
    return scenario_dict(x)


def duplicate_scenario(s: Session, scenario_id: int) -> dict:
    x = get_or_404(s, RetirementScenario, scenario_id, "Scenario")
    copy = RetirementScenario(
        household_id=x.household_id,
        name=f"{x.name} (copy)",
        scenario_type=x.scenario_type,
        initial_corpus=x.initial_corpus,
        monthly_expense=x.monthly_expense,
        annual_return=x.annual_return,
        inflation=x.inflation,
        duration=x.duration,
        calculation_mode=x.calculation_mode,
        tax_configuration=x.tax_configuration,
        configuration_json=x.configuration_json,
        is_preset=False,
    )
    s.add(copy)
    s.commit()
    return scenario_dict(copy)


def delete_scenario(s: Session, scenario_id: int) -> dict:
    x = get_or_404(s, RetirementScenario, scenario_id, "Scenario")
    s.delete(x)
    s.commit()
    return {"deleted": True}


# ----------------------------------------------------------------- server-side simulation (reports)


def _dec(v, default: str) -> Decimal:
    return Decimal(str(v)) if v not in (None, "") else Decimal(default)


def inputs_from_scenario(sc: dict) -> wd.SimulationInputs:
    cfg = sc.get("configuration") or {}
    tax = sc.get("tax_configuration") or cfg.get("tax") or {}
    allocations = [
        wd.AssetClassAssumption(
            a.get("assetClass") or a.get("asset_class", ""),
            _dec(a.get("weight"), "0"),
            _dec(a.get("grossReturn") if "grossReturn" in a else a.get("gross_return"), "0"),
            _dec(a.get("taxRate") if "taxRate" in a else a.get("tax_rate"), "0"),
        )
        for a in tax.get("allocations", [])
    ]
    return wd.SimulationInputs(
        initial_corpus=_dec(sc.get("initial_corpus"), "0"),
        monthly_expense=_dec(sc.get("monthly_expense"), "0"),
        annual_return=_dec(sc.get("annual_return"), "0"),
        inflation=_dec(sc.get("inflation"), "0"),
        years=int(sc.get("duration") or 30),
        mode=sc.get("calculation_mode") or "annual",
        monthly_rate=cfg.get("monthlyRate", "effective"),
        timing=cfg.get("timing", "end"),
        expense_step=cfg.get("expenseStep", "annual"),
        tax=wd.TaxConfig(
            mode=tax.get("mode", "none"),
            flat_drag=_dec(tax.get("flatDrag", tax.get("flat_drag")), "0"),
            tax_rate=_dec(tax.get("taxRate", tax.get("tax_rate")), "0"),
            allocations=allocations,
        ),
    )


def simulate_scenario(s: Session, scenario_id: int) -> dict:
    sc = get_scenario(s, scenario_id)
    return {"scenario": sc, **wd.simulate(inputs_from_scenario(sc))}
