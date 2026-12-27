"""Helpers shared by services."""
from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import TypeVar

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import NotFound
from ..models import Assumption, FinancialInstitution, Person

DEFAULT_HOUSEHOLD_ID = 1
T = TypeVar("T")


def today() -> date:
    """Single place to obtain 'today' (patched in tests)."""
    return date.today()


def get_or_404(s: Session, model: type[T], id_: int, label: str | None = None) -> T:
    obj = s.get(model, id_)
    if obj is None:
        raise NotFound(f"{label or model.__name__} {id_} not found")
    return obj


def resolve_institution(s: Session, institution_id: int | None, institution_name: str | None) -> int | None:
    """Use the given id, else find (case-insensitive) or create the institution by name."""
    if institution_id:
        get_or_404(s, FinancialInstitution, institution_id, "Institution")
        return institution_id
    name = (institution_name or "").strip()
    if not name:
        return None
    existing = s.scalar(select(FinancialInstitution).where(func.lower(FinancialInstitution.name) == name.lower()))
    if existing:
        return existing.id
    inst = FinancialInstitution(name=name, institution_type="bank")
    s.add(inst)
    s.flush()
    return inst.id


def check_person(s: Session, person_id: int | None) -> None:
    if person_id is not None:
        get_or_404(s, Person, person_id, "Person")


def assumption_values(s: Session, household_id: int = DEFAULT_HOUSEHOLD_ID) -> dict[str, str | None]:
    rows = s.scalars(select(Assumption).where(Assumption.household_id == household_id)).all()
    return {r.key: r.value for r in rows}


def assumption_decimal(s: Session, key: str, household_id: int = DEFAULT_HOUSEHOLD_ID) -> Decimal | None:
    raw = s.scalar(select(Assumption.value).where(Assumption.household_id == household_id, Assumption.key == key))
    if raw is None or str(raw).strip() == "":
        return None
    return Decimal(str(raw))


def assumption_int(s: Session, key: str, default: int, household_id: int = DEFAULT_HOUSEHOLD_ID) -> int:
    v = assumption_decimal(s, key, household_id)
    return default if v is None else int(v)


def person_ref(p: Person | None) -> dict | None:
    return None if p is None else {"id": p.id, "name": p.name}
