from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_session
from ..schemas import AssetCategoryIn, ExpenseCategoryIn, InstitutionIn, KeyValues, PersonIn
from ..serialization import J
from ..services import reference as svc

router = APIRouter(tags=["reference"])


@router.get("/people")
def people(s: Session = Depends(get_session)):
    return J(svc.list_people(s))


@router.post("/people")
def create_person(data: PersonIn, s: Session = Depends(get_session)):
    return J(svc.save_person(s, data), 201)


@router.put("/people/{person_id}")
def update_person(person_id: int, data: PersonIn, s: Session = Depends(get_session)):
    return J(svc.save_person(s, data, person_id))


@router.delete("/people/{person_id}")
def delete_person(person_id: int, s: Session = Depends(get_session)):
    return J(svc.delete_person(s, person_id))


@router.get("/institutions")
def institutions(s: Session = Depends(get_session)):
    return J(svc.list_institutions(s))


@router.post("/institutions")
def create_institution(data: InstitutionIn, s: Session = Depends(get_session)):
    return J(svc.save_institution(s, data), 201)


@router.put("/institutions/{inst_id}")
def update_institution(inst_id: int, data: InstitutionIn, s: Session = Depends(get_session)):
    return J(svc.save_institution(s, data, inst_id))


@router.get("/asset-categories")
def asset_categories(s: Session = Depends(get_session)):
    return J(svc.list_asset_categories(s))


@router.post("/asset-categories")
def create_asset_category(data: AssetCategoryIn, s: Session = Depends(get_session)):
    return J(svc.save_asset_category(s, data), 201)


@router.put("/asset-categories/{cat_id}")
def update_asset_category(cat_id: int, data: AssetCategoryIn, s: Session = Depends(get_session)):
    return J(svc.save_asset_category(s, data, cat_id))


@router.delete("/asset-categories/{cat_id}")
def delete_asset_category(cat_id: int, s: Session = Depends(get_session)):
    return J(svc.delete_asset_category(s, cat_id))


@router.get("/expense-categories")
def expense_categories(s: Session = Depends(get_session)):
    return J(svc.list_expense_categories(s))


@router.post("/expense-categories")
def create_expense_category(data: ExpenseCategoryIn, s: Session = Depends(get_session)):
    return J(svc.save_expense_category(s, data), 201)


@router.put("/expense-categories/{cat_id}")
def update_expense_category(cat_id: int, data: ExpenseCategoryIn, s: Session = Depends(get_session)):
    return J(svc.save_expense_category(s, data, cat_id))


@router.delete("/expense-categories/{cat_id}")
def delete_expense_category(cat_id: int, s: Session = Depends(get_session)):
    return J(svc.delete_expense_category(s, cat_id))


@router.get("/assumptions")
def assumptions(s: Session = Depends(get_session)):
    return J(svc.list_assumptions(s))


@router.put("/assumptions")
def update_assumptions(data: KeyValues, s: Session = Depends(get_session)):
    return J(svc.update_assumptions(s, data.values))


@router.post("/assumptions/reset")
def reset_assumptions(s: Session = Depends(get_session)):
    return J(svc.reset_assumptions(s))


@router.get("/preferences")
def preferences(s: Session = Depends(get_session)):
    return J(svc.get_preferences(s))


@router.put("/preferences")
def update_preferences(data: KeyValues, s: Session = Depends(get_session)):
    return J(svc.update_preferences(s, data.values))
