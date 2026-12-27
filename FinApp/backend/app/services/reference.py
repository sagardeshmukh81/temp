"""Reference data: people, institutions, categories, assumptions, preferences."""
from __future__ import annotations

import json
from decimal import Decimal, InvalidOperation

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..errors import Conflict, ValidationFailed
from ..models import (
    AppPreference,
    Asset,
    AssetCategory,
    Assumption,
    Expense,
    ExpenseCategory,
    FinancialInstitution,
    Liability,
    Person,
)
from ..schemas import AssetCategoryIn, ExpenseCategoryIn, InstitutionIn, PersonIn
from .common import DEFAULT_HOUSEHOLD_ID, get_or_404

# ----------------------------------------------------------------- people


def person_dict(p: Person) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "relationship": p.relationship_,
        "date_of_birth": p.date_of_birth,
        "active": p.active,
    }


def list_people(s: Session, include_inactive: bool = True) -> list[dict]:
    q = select(Person).where(Person.household_id == DEFAULT_HOUSEHOLD_ID).order_by(Person.name)
    if not include_inactive:
        q = q.where(Person.active.is_(True))
    return [person_dict(p) for p in s.scalars(q)]


def save_person(s: Session, data: PersonIn, person_id: int | None = None) -> dict:
    p = get_or_404(s, Person, person_id, "Person") if person_id else Person(household_id=DEFAULT_HOUSEHOLD_ID)
    p.name, p.relationship_, p.date_of_birth, p.active = data.name, data.relationship, data.date_of_birth, data.active
    s.add(p)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"A person named '{data.name}' already exists")
    return person_dict(p)


def delete_person(s: Session, person_id: int) -> dict:
    """Hard delete when unreferenced; otherwise deactivate to preserve history."""
    p = get_or_404(s, Person, person_id, "Person")
    refs = (
        s.scalar(select(func.count()).select_from(Asset).where((Asset.account_holder_id == person_id) | (Asset.nominee_id == person_id)))
        + s.scalar(select(func.count()).select_from(Expense).where(Expense.person_id == person_id))
        + s.scalar(select(func.count()).select_from(Liability).where(Liability.borrower_id == person_id))
    )
    if refs:
        p.active = False
        s.commit()
        return {"deleted": False, "deactivated": True, "references": refs}
    s.delete(p)
    s.commit()
    return {"deleted": True, "deactivated": False, "references": 0}


# ----------------------------------------------------------------- institutions


def list_institutions(s: Session) -> list[dict]:
    rows = s.scalars(select(FinancialInstitution).order_by(FinancialInstitution.name))
    return [{"id": i.id, "name": i.name, "institution_type": i.institution_type} for i in rows]


def save_institution(s: Session, data: InstitutionIn, inst_id: int | None = None) -> dict:
    i = get_or_404(s, FinancialInstitution, inst_id, "Institution") if inst_id else FinancialInstitution()
    i.name, i.institution_type = data.name, data.institution_type
    s.add(i)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"Institution '{data.name}' already exists")
    return {"id": i.id, "name": i.name, "institution_type": i.institution_type}


# ----------------------------------------------------------------- categories


def asset_category_dict(c: AssetCategory) -> dict:
    return {
        "id": c.id,
        "name": c.name,
        "parent_category_id": c.parent_category_id,
        "category_type": c.category_type,
        "asset_class": c.asset_class,
        "sort_order": c.sort_order,
        "active": c.active,
    }


def list_asset_categories(s: Session) -> list[dict]:
    rows = s.scalars(select(AssetCategory).order_by(AssetCategory.sort_order, AssetCategory.name))
    return [asset_category_dict(c) for c in rows]


def save_asset_category(s: Session, data: AssetCategoryIn, cat_id: int | None = None) -> dict:
    c = get_or_404(s, AssetCategory, cat_id, "Category") if cat_id else AssetCategory()
    if cat_id and data.parent_category_id == cat_id:
        raise ValidationFailed("A category cannot be its own parent")
    for k, v in data.model_dump().items():
        setattr(c, k, v)
    s.add(c)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"Category '{data.name}' already exists")
    return asset_category_dict(c)


def delete_asset_category(s: Session, cat_id: int) -> dict:
    c = get_or_404(s, AssetCategory, cat_id, "Category")
    used = s.scalar(select(func.count()).select_from(Asset).where(Asset.asset_category_id == cat_id))
    children = s.scalar(select(func.count()).select_from(AssetCategory).where(AssetCategory.parent_category_id == cat_id))
    if used or children:
        c.active = False
        s.commit()
        return {"deleted": False, "deactivated": True}
    s.delete(c)
    s.commit()
    return {"deleted": True, "deactivated": False}


def expense_category_dict(c: ExpenseCategory) -> dict:
    return {"id": c.id, "name": c.name, "is_essential": c.is_essential, "sort_order": c.sort_order, "active": c.active}


def list_expense_categories(s: Session) -> list[dict]:
    rows = s.scalars(select(ExpenseCategory).order_by(ExpenseCategory.sort_order, ExpenseCategory.name))
    return [expense_category_dict(c) for c in rows]


def save_expense_category(s: Session, data: ExpenseCategoryIn, cat_id: int | None = None) -> dict:
    c = get_or_404(s, ExpenseCategory, cat_id, "Category") if cat_id else ExpenseCategory()
    for k, v in data.model_dump().items():
        setattr(c, k, v)
    s.add(c)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise Conflict(f"Category '{data.name}' already exists")
    return expense_category_dict(c)


def delete_expense_category(s: Session, cat_id: int) -> dict:
    c = get_or_404(s, ExpenseCategory, cat_id, "Category")
    used = s.scalar(select(func.count()).select_from(Expense).where(Expense.category_id == cat_id))
    if used:
        c.active = False
        s.commit()
        return {"deleted": False, "deactivated": True}
    s.delete(c)
    s.commit()
    return {"deleted": True, "deactivated": False}


# ----------------------------------------------------------------- assumptions & preferences


def list_assumptions(s: Session) -> list[dict]:
    rows = s.scalars(
        select(Assumption)
        .where(Assumption.household_id == DEFAULT_HOUSEHOLD_ID)
        .order_by(Assumption.sort_order, Assumption.id)
    )
    return [
        {
            "key": a.key,
            "value": a.value,
            "value_type": a.value_type,
            "label": a.label,
            "description": a.description,
            "group": a.group_name,
            "updated_at": a.updated_at,
        }
        for a in rows
    ]


def _validate_value(value_type: str, raw: str | None, key: str) -> str | None:
    if raw is None or str(raw).strip() == "":
        return None
    raw = str(raw).strip()
    try:
        if value_type in ("percent", "money", "decimal"):
            Decimal(raw.replace(",", ""))
            return raw.replace(",", "")
        if value_type == "integer":
            return str(int(Decimal(raw)))
        if value_type == "json":
            json.loads(raw)
    except (InvalidOperation, ValueError):
        raise ValidationFailed(f"Invalid value for {key}: {raw!r}")
    return raw


def update_assumptions(s: Session, values: dict[str, str | None]) -> list[dict]:
    rows = {
        a.key: a
        for a in s.scalars(select(Assumption).where(Assumption.household_id == DEFAULT_HOUSEHOLD_ID))
    }
    for key, raw in values.items():
        a = rows.get(key)
        if a is None:
            raise ValidationFailed(f"Unknown assumption '{key}'")
        a.value = _validate_value(a.value_type, raw, key)
    s.commit()
    return list_assumptions(s)


def reset_assumptions(s: Session) -> list[dict]:
    from ..seed import DEFAULT_ASSUMPTIONS

    defaults = {d["key"]: d["value"] for d in DEFAULT_ASSUMPTIONS}
    for a in s.scalars(select(Assumption).where(Assumption.household_id == DEFAULT_HOUSEHOLD_ID)):
        if a.key in defaults:
            a.value = defaults[a.key]
    s.commit()
    return list_assumptions(s)


def get_preferences(s: Session) -> dict[str, str]:
    return {p.key: p.value for p in s.scalars(select(AppPreference))}


ALLOWED_PREFERENCES = {
    "theme": {"light", "dark"},
    "number_format": {"full", "compact"},
    "show_paise": {"true", "false"},
    "household_name": None,
}


def update_preferences(s: Session, values: dict[str, str | None]) -> dict[str, str]:
    for key, value in values.items():
        if key not in ALLOWED_PREFERENCES:
            raise ValidationFailed(f"Unknown preference '{key}'")
        allowed = ALLOWED_PREFERENCES[key]
        if value is None or (allowed is not None and value not in allowed):
            raise ValidationFailed(f"Invalid value for preference '{key}'")
        pref = s.get(AppPreference, key) or AppPreference(key=key)
        pref.value = value
        s.add(pref)
    s.commit()
    return get_preferences(s)
