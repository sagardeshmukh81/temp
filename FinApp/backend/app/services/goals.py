"""Financial goals with linked assets, progress and projected shortfall."""
from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..calculations import goals as gc
from ..errors import ValidationFailed
from ..models import Asset, FinancialGoal, GoalAssetLink
from ..schemas import GoalIn
from .common import DEFAULT_HOUSEHOLD_ID, assumption_decimal, get_or_404, today


def goal_dict(s: Session, g: FinancialGoal, default_return=None) -> dict:
    links = [gc.GoalLink(l.asset.current_value if l.asset.active else None, l.allocation_percent) for l in g.links]
    allocated, missing = gc.allocated_amount(g.current_amount, links)
    rate = g.expected_return if g.expected_return is not None else default_return
    ev = gc.evaluate_goal(g.target_amount, allocated, g.target_date, today(), rate)
    return {
        "id": g.id,
        "name": g.name,
        "goal_type": g.goal_type,
        "target_amount": g.target_amount,
        "current_amount": g.current_amount,
        "target_date": g.target_date,
        "priority": g.priority,
        "expected_return": g.expected_return,
        "effective_return": rate,
        "notes": g.notes,
        "links": [
            {
                "asset_id": l.asset_id,
                "description": l.asset.description,
                "asset_value": l.asset.current_value,
                "allocation_percent": l.allocation_percent,
                "asset_active": l.asset.active,
            }
            for l in g.links
        ],
        "linked_missing_values": missing,
        **ev,
    }


def list_goals(s: Session) -> list[dict]:
    default_return = assumption_decimal(s, "goal_expected_return")
    rows = s.scalars(
        select(FinancialGoal).where(FinancialGoal.household_id == DEFAULT_HOUSEHOLD_ID, FinancialGoal.active.is_(True))
    ).unique()
    order = {"high": 0, "medium": 1, "low": 2}
    out = [goal_dict(s, g, default_return) for g in rows]
    return sorted(out, key=lambda g: (order.get(g["priority"], 3), g["target_date"] or date.max))


def save_goal(s: Session, data: GoalIn, goal_id: int | None = None) -> dict:
    g = get_or_404(s, FinancialGoal, goal_id, "Goal") if goal_id else FinancialGoal(household_id=DEFAULT_HOUSEHOLD_ID)
    if len({l.asset_id for l in data.links}) != len(data.links):
        raise ValidationFailed("Each asset can be linked only once per goal")
    for l in data.links:
        get_or_404(s, Asset, l.asset_id, "Asset")
    try:
        for k in ("name", "goal_type", "target_amount", "current_amount", "target_date", "priority", "expected_return", "notes"):
            setattr(g, k, getattr(data, k))
        g.links.clear()
        s.add(g)
        s.flush()
        for l in data.links:
            g.links.append(GoalAssetLink(asset_id=l.asset_id, allocation_percent=l.allocation_percent))
        s.commit()
    except Exception:
        s.rollback()
        raise
    s.refresh(g)
    return goal_dict(s, g, assumption_decimal(s, "goal_expected_return"))


def delete_goal(s: Session, goal_id: int) -> dict:
    g = get_or_404(s, FinancialGoal, goal_id, "Goal")
    s.delete(g)
    s.commit()
    return {"deleted": True}
