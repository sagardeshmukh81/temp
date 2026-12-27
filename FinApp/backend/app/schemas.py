"""Request schemas (pydantic v2). Monetary fields are Decimal; the frontend sends strings."""
from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

AssetKind = Literal["bank_account", "investment", "fixed_deposit"]
Purpose = Literal["current", "retirement"]
Liquidity = Literal["cash", "emergency_fund", "liquid", "illiquid"]
FDStatus = Literal["Active", "Matured", "Closed", "Renewed"]
Frequency = Literal["monthly", "quarterly", "annual", "one_time"]
Priority = Literal["high", "medium", "low"]
GoalType = Literal["retirement", "education", "emergency_fund", "major_purchase", "other"]

Money = Decimal
NonNegMoney = Decimal


class _In(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    @field_validator("*", mode="before")
    @classmethod
    def _blank_to_none(cls, v):
        return None if v == "" else v


# ---------- reference data ----------
class PersonIn(_In):
    name: str = Field(min_length=1, max_length=120)
    relationship: Optional[str] = None
    date_of_birth: Optional[date] = None
    active: bool = True


class InstitutionIn(_In):
    name: str = Field(min_length=1, max_length=160)
    institution_type: str = "bank"


class AssetCategoryIn(_In):
    name: str = Field(min_length=1, max_length=120)
    parent_category_id: Optional[int] = None
    category_type: Literal["bank", "investment", "deposit", "other"] = "investment"
    asset_class: str = "other"
    sort_order: int = 100
    active: bool = True


class ExpenseCategoryIn(_In):
    name: str = Field(min_length=1, max_length=120)
    is_essential: bool = True
    sort_order: int = 100
    active: bool = True


# ---------- assets ----------
class OwnershipIn(_In):
    person_id: int
    share_percent: Decimal = Field(gt=0, le=100)


class AssetIn(_In):
    asset_kind: AssetKind = "investment"
    purpose: Purpose = "current"
    description: str = Field(min_length=1, max_length=200)
    asset_category_id: Optional[int] = None
    institution_id: Optional[int] = None
    institution_name: Optional[str] = None  # find-or-create convenience
    branch: Optional[str] = None
    account_holder_id: Optional[int] = None
    nominee_id: Optional[int] = None
    current_value: Optional[Decimal] = None
    acquisition_value: Optional[Decimal] = None
    valuation_date: Optional[date] = None
    liquidity_type: Liquidity = "liquid"
    include_in_net_worth: bool = True
    maturity_date: Optional[date] = None
    opened_date: Optional[date] = None
    notes: Optional[str] = None
    ownership: list[OwnershipIn] = []

    @field_validator("ownership")
    @classmethod
    def _shares(cls, v: list[OwnershipIn]):
        if sum((o.share_percent for o in v), Decimal(0)) > 100:
            raise ValueError("Ownership shares cannot exceed 100%")
        if len({o.person_id for o in v}) != len(v):
            raise ValueError("A person can appear only once in ownership")
        return v


class ValuationIn(_In):
    valuation_date: date
    value: Decimal = Field(ge=0)
    note: Optional[str] = None


# ---------- fixed deposits ----------
class FixedDepositIn(_In):
    description: str = Field(min_length=1, max_length=200)
    purpose: Purpose = "current"
    institution_id: Optional[int] = None
    institution_name: Optional[str] = None
    branch: Optional[str] = None
    account_holder_id: Optional[int] = None
    nominee_id: Optional[int] = None
    principal: Decimal = Field(gt=0)
    interest_rate: Optional[Decimal] = Field(default=None, ge=0, le=50)
    start_date: Optional[date] = None
    maturity_date: Optional[date] = None
    expected_maturity_amount: Optional[Decimal] = Field(default=None, ge=0)
    actual_maturity_amount: Optional[Decimal] = Field(default=None, ge=0)
    status: FDStatus = "Active"
    closure_date: Optional[date] = None
    include_in_net_worth: bool = True
    notes: Optional[str] = None
    ownership: list[OwnershipIn] = []


class FDStatusIn(_In):
    status: FDStatus
    closure_date: Optional[date] = None
    actual_maturity_amount: Optional[Decimal] = Field(default=None, ge=0)


class FDRenewIn(_In):
    principal: Decimal = Field(gt=0)
    interest_rate: Optional[Decimal] = None
    start_date: date
    maturity_date: Optional[date] = None
    expected_maturity_amount: Optional[Decimal] = None
    actual_maturity_amount_of_old: Optional[Decimal] = None


class FDEstimateIn(_In):
    principal: Decimal = Field(gt=0)
    interest_rate: Decimal = Field(ge=0, le=50)
    start_date: date
    maturity_date: date
    compounding: Literal["monthly", "quarterly", "half_yearly", "annual"] = "quarterly"


# ---------- expenses ----------
class ExpenseIn(_In):
    description: str = Field(min_length=1, max_length=200)
    category_id: Optional[int] = None
    person_id: Optional[int] = None
    amount: Decimal = Field(ge=0)
    frequency: Frequency = "monthly"
    expense_date: Optional[date] = None
    effective_from: Optional[date] = None
    active: bool = True
    notes: Optional[str] = None


# ---------- liabilities ----------
class LiabilityIn(_In):
    description: str = Field(min_length=1, max_length=200)
    liability_type: str = "Loan"
    institution_id: Optional[int] = None
    institution_name: Optional[str] = None
    borrower_id: Optional[int] = None
    principal: Optional[Decimal] = None
    outstanding_amount: Optional[Decimal] = Field(default=None, ge=0)
    interest_rate: Optional[Decimal] = None
    emi_amount: Optional[Decimal] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    valuation_date: Optional[date] = None
    notes: Optional[str] = None


class BalanceIn(_In):
    balance_date: date
    balance: Decimal = Field(ge=0)


# ---------- goals ----------
class GoalLinkIn(_In):
    asset_id: int
    allocation_percent: Decimal = Field(gt=0, le=100)


class GoalIn(_In):
    name: str = Field(min_length=1, max_length=160)
    goal_type: GoalType = "other"
    target_amount: Decimal = Field(gt=0)
    current_amount: Optional[Decimal] = Field(default=None, ge=0)
    target_date: Optional[date] = None
    priority: Priority = "medium"
    expected_return: Optional[Decimal] = None
    notes: Optional[str] = None
    links: list[GoalLinkIn] = []


# ---------- scenarios / settings ----------
class ScenarioIn(_In):
    name: str = Field(min_length=1, max_length=120)
    scenario_type: Literal["withdrawal", "accumulation"] = "withdrawal"
    initial_corpus: Optional[Decimal] = None
    monthly_expense: Optional[Decimal] = None
    annual_return: Optional[Decimal] = None
    inflation: Optional[Decimal] = None
    duration: Optional[int] = None
    calculation_mode: Literal["annual", "monthly"] = "annual"
    tax_configuration: Optional[dict] = None
    configuration: Optional[dict] = None


class ScenarioRenameIn(_In):
    name: str = Field(min_length=1, max_length=120)


class SnapshotIn(_In):
    snapshot_date: Optional[date] = None
    note: Optional[str] = None


class KeyValues(_In):
    values: dict[str, Optional[str]]
