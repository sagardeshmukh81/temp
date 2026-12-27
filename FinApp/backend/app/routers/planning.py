from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import GoalIn, ScenarioIn, ScenarioRenameIn
from ..serialization import J
from ..services import goals as goal_svc
from ..services import scenarios as sc_svc

router = APIRouter(tags=["planning"])


@router.get("/goals")
def goals(s: Session = Depends(get_session)):
    return J(goal_svc.list_goals(s))


@router.post("/goals")
def create_goal(data: GoalIn, s: Session = Depends(get_session)):
    return J(goal_svc.save_goal(s, data), 201)


@router.put("/goals/{goal_id}")
def update_goal(goal_id: int, data: GoalIn, s: Session = Depends(get_session)):
    return J(goal_svc.save_goal(s, data, goal_id))


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: int, s: Session = Depends(get_session)):
    return J(goal_svc.delete_goal(s, goal_id))


@router.get("/scenarios")
def scenarios(scenario_type: Optional[str] = None, s: Session = Depends(get_session)):
    return J(sc_svc.list_scenarios(s, scenario_type))


@router.post("/scenarios")
def create_scenario(data: ScenarioIn, s: Session = Depends(get_session)):
    return J(sc_svc.save_scenario(s, data), 201)


@router.get("/scenarios/{scenario_id}")
def get_scenario(scenario_id: int, s: Session = Depends(get_session)):
    return J(sc_svc.get_scenario(s, scenario_id))


@router.put("/scenarios/{scenario_id}")
def update_scenario(scenario_id: int, data: ScenarioIn, s: Session = Depends(get_session)):
    return J(sc_svc.save_scenario(s, data, scenario_id))


@router.patch("/scenarios/{scenario_id}")
def rename_scenario(scenario_id: int, data: ScenarioRenameIn, s: Session = Depends(get_session)):
    return J(sc_svc.rename_scenario(s, scenario_id, data.name))


@router.post("/scenarios/{scenario_id}/duplicate")
def duplicate_scenario(scenario_id: int, s: Session = Depends(get_session)):
    return J(sc_svc.duplicate_scenario(s, scenario_id), 201)


@router.delete("/scenarios/{scenario_id}")
def delete_scenario(scenario_id: int, s: Session = Depends(get_session)):
    return J(sc_svc.delete_scenario(s, scenario_id))


@router.get("/scenarios/{scenario_id}/simulate")
def simulate(scenario_id: int, s: Session = Depends(get_session)):
    """Server-side run of the Python reference engine (used by reports)."""
    res = sc_svc.simulate_scenario(s, scenario_id)
    res.pop("months", None)
    return J(res)
