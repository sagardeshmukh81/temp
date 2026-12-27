"""Normalised relational model.

Key design points
-----------------
* ``Asset`` is the single source of truth for anything that has a value. Bank accounts,
  retirement investments and fixed deposits are all assets; ``FixedDeposit`` is a 1:1
  subtype row keyed on ``asset_id``. An FD earmarked for retirement is ONE asset that
  appears in both the FD register and the retirement register, so it is never
  counted twice.
* ``Asset.purpose`` (current / retirement) keeps current and retirement assets
  separately identifiable; ``Asset.asset_kind`` decides which register edits it.
* Every value change writes an ``AssetValuationHistory`` row; history is never
  updated in place. ``Asset.current_value`` is a cache of the latest valuation.
* Expenses are versioned: a material edit closes the current row
  (``effective_to``) and inserts a new row sharing the same ``series_id``.
* Monetary values use :class:`DecimalText` (exact decimal stored as text).
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base, DecimalText

ASSET_KINDS = ("bank_account", "investment", "fixed_deposit")
PURPOSES = ("current", "retirement")
LIQUIDITY_TYPES = ("cash", "emergency_fund", "liquid", "illiquid")
FD_STATUSES = ("Active", "Matured", "Closed", "Renewed")
FREQUENCIES = ("monthly", "quarterly", "annual", "one_time")


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class Household(Base):
    __tablename__ = "household"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class Person(Base):
    __tablename__ = "person"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    relationship_: Mapped[str | None] = mapped_column("relationship", String(60))
    date_of_birth: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (UniqueConstraint("household_id", "name", name="uq_person_name"),)


class FinancialInstitution(Base):
    __tablename__ = "financial_institution"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160), unique=True)
    institution_type: Mapped[str] = mapped_column(String(40), default="bank")


class AssetCategory(Base):
    __tablename__ = "asset_category"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    parent_category_id: Mapped[int | None] = mapped_column(ForeignKey("asset_category.id"))
    # bank | investment | deposit | other  -> which registers offer the category
    category_type: Mapped[str] = mapped_column(String(30), default="investment")
    # equity | debt | hybrid | gold | cash | arbitrage | fixed_deposit | insurance | other
    asset_class: Mapped[str] = mapped_column(String(30), default="other")
    sort_order: Mapped[int] = mapped_column(Integer, default=100)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Asset(TimestampMixin, Base):
    __tablename__ = "asset"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    asset_kind: Mapped[str] = mapped_column(String(20))
    purpose: Mapped[str] = mapped_column(String(20), default="current")
    description: Mapped[str] = mapped_column(String(200))
    asset_category_id: Mapped[int | None] = mapped_column(ForeignKey("asset_category.id"))
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("financial_institution.id"))
    branch: Mapped[str | None] = mapped_column(String(120))
    account_holder_id: Mapped[int | None] = mapped_column(ForeignKey("person.id"))
    nominee_id: Mapped[int | None] = mapped_column(ForeignKey("person.id"))
    current_value = mapped_column(DecimalText, nullable=True)  # None = missing, not zero
    acquisition_value = mapped_column(DecimalText, nullable=True)
    valuation_date: Mapped[date | None] = mapped_column(Date)
    liquidity_type: Mapped[str] = mapped_column(String(20), default="liquid")
    include_in_net_worth: Mapped[bool] = mapped_column(Boolean, default=True)
    maturity_date: Mapped[date | None] = mapped_column(Date)
    opened_date: Mapped[date | None] = mapped_column(Date)
    closed_date: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)

    category: Mapped[AssetCategory | None] = relationship(lazy="joined")
    institution: Mapped[FinancialInstitution | None] = relationship(lazy="joined")
    account_holder: Mapped[Person | None] = relationship(foreign_keys=[account_holder_id], lazy="joined")
    nominee: Mapped[Person | None] = relationship(foreign_keys=[nominee_id], lazy="joined")
    ownerships: Mapped[list["AssetOwnership"]] = relationship(
        back_populates="asset", cascade="all, delete-orphan", lazy="selectin"
    )
    fixed_deposit: Mapped["FixedDeposit | None"] = relationship(
        back_populates="asset", uselist=False, cascade="all, delete-orphan", lazy="joined",
        foreign_keys="FixedDeposit.asset_id",
    )

    __table_args__ = (
        CheckConstraint(f"asset_kind IN {ASSET_KINDS}", name="ck_asset_kind"),
        CheckConstraint(f"purpose IN {PURPOSES}", name="ck_asset_purpose"),
        CheckConstraint(f"liquidity_type IN {LIQUIDITY_TYPES}", name="ck_asset_liquidity"),
        Index("ix_asset_household_kind", "household_id", "asset_kind"),
        Index("ix_asset_household_purpose", "household_id", "purpose"),
        Index("ix_asset_category", "asset_category_id"),
        Index("ix_asset_holder", "account_holder_id"),
    )


class AssetOwnership(Base):
    """Joint ownership shares. No rows = 100% owned by the account holder."""

    __tablename__ = "asset_ownership"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("asset.id", ondelete="CASCADE"))
    person_id: Mapped[int] = mapped_column(ForeignKey("person.id"))
    share_percent = mapped_column(DecimalText, nullable=False)
    asset: Mapped[Asset] = relationship(back_populates="ownerships")
    person: Mapped[Person] = relationship(lazy="joined")
    __table_args__ = (UniqueConstraint("asset_id", "person_id", name="uq_ownership"),)


class AssetValuationHistory(Base):
    __tablename__ = "asset_valuation_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("asset.id", ondelete="CASCADE"))
    valuation_date: Mapped[date] = mapped_column(Date)
    value = mapped_column(DecimalText, nullable=False)
    source: Mapped[str] = mapped_column(String(30), default="manual")
    note: Mapped[str | None] = mapped_column(String(300))
    recorded_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    __table_args__ = (Index("ix_valuation_asset_date", "asset_id", "valuation_date"),)


class FixedDeposit(Base):
    __tablename__ = "fixed_deposit"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("asset.id", ondelete="CASCADE"), unique=True)
    principal = mapped_column(DecimalText, nullable=False)
    interest_rate = mapped_column(DecimalText, nullable=True)  # % p.a.
    start_date: Mapped[date | None] = mapped_column(Date)
    maturity_date: Mapped[date | None] = mapped_column(Date, index=True)
    expected_maturity_amount = mapped_column(DecimalText, nullable=True)
    actual_maturity_amount = mapped_column(DecimalText, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="Active", index=True)
    closure_date: Mapped[date | None] = mapped_column(Date)
    renewed_from_id: Mapped[int | None] = mapped_column(ForeignKey("fixed_deposit.id"))
    asset: Mapped[Asset] = relationship(back_populates="fixed_deposit", foreign_keys=[asset_id])
    __table_args__ = (CheckConstraint(f"status IN {FD_STATUSES}", name="ck_fd_status"),)


class ExpenseCategory(Base):
    __tablename__ = "expense_category"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    is_essential: Mapped[bool] = mapped_column(Boolean, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=100)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Expense(Base):
    __tablename__ = "expense"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    series_id: Mapped[str] = mapped_column(String(36), index=True)
    description: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[int | None] = mapped_column(ForeignKey("expense_category.id"))
    person_id: Mapped[int | None] = mapped_column(ForeignKey("person.id"))
    amount = mapped_column(DecimalText, nullable=False)
    frequency: Mapped[str] = mapped_column(String(20))
    recurring: Mapped[bool] = mapped_column(Boolean, default=True)
    expense_date: Mapped[date | None] = mapped_column(Date)  # date incurred (one-time)
    effective_from: Mapped[date] = mapped_column(Date)
    effective_to: Mapped[date | None] = mapped_column(Date)  # None = current version
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    category: Mapped[ExpenseCategory | None] = relationship(lazy="joined")
    person: Mapped[Person | None] = relationship(lazy="joined")
    __table_args__ = (
        CheckConstraint(f"frequency IN {FREQUENCIES}", name="ck_expense_frequency"),
        Index("ix_expense_household_current", "household_id", "effective_to"),
    )


class Liability(TimestampMixin, Base):
    __tablename__ = "liability"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    description: Mapped[str] = mapped_column(String(200))
    liability_type: Mapped[str] = mapped_column(String(40), default="Loan")
    institution_id: Mapped[int | None] = mapped_column(ForeignKey("financial_institution.id"))
    borrower_id: Mapped[int | None] = mapped_column(ForeignKey("person.id"))
    principal = mapped_column(DecimalText, nullable=True)
    outstanding_amount = mapped_column(DecimalText, nullable=True)
    interest_rate = mapped_column(DecimalText, nullable=True)
    emi_amount = mapped_column(DecimalText, nullable=True)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    valuation_date: Mapped[date | None] = mapped_column(Date)
    closed_date: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    institution: Mapped[FinancialInstitution | None] = relationship(lazy="joined")
    borrower: Mapped[Person | None] = relationship(lazy="joined")


class LiabilityBalanceHistory(Base):
    __tablename__ = "liability_balance_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    liability_id: Mapped[int] = mapped_column(ForeignKey("liability.id", ondelete="CASCADE"))
    balance_date: Mapped[date] = mapped_column(Date)
    balance = mapped_column(DecimalText, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    __table_args__ = (Index("ix_liability_hist", "liability_id", "balance_date"),)


class FinancialSnapshot(Base):
    __tablename__ = "financial_snapshot"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    snapshot_date: Mapped[date] = mapped_column(Date)
    total_assets = mapped_column(DecimalText, nullable=False)
    total_liabilities = mapped_column(DecimalText, nullable=False)
    net_worth = mapped_column(DecimalText, nullable=False)
    liquid_assets = mapped_column(DecimalText, nullable=True)
    retirement_corpus = mapped_column(DecimalText, nullable=True)
    details_json: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    __table_args__ = (UniqueConstraint("household_id", "snapshot_date", name="uq_snapshot_date"),)


class RetirementScenario(Base):
    __tablename__ = "retirement_scenario"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    name: Mapped[str] = mapped_column(String(120))
    scenario_type: Mapped[str] = mapped_column(String(20), default="withdrawal")  # withdrawal | accumulation
    initial_corpus = mapped_column(DecimalText, nullable=True)
    monthly_expense = mapped_column(DecimalText, nullable=True)
    annual_return = mapped_column(DecimalText, nullable=True)
    inflation = mapped_column(DecimalText, nullable=True)
    duration: Mapped[int | None] = mapped_column(Integer)
    calculation_mode: Mapped[str] = mapped_column(String(20), default="annual")
    tax_configuration: Mapped[str | None] = mapped_column(Text)  # JSON
    configuration_json: Mapped[str | None] = mapped_column(Text)  # JSON (full input set)
    is_preset: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


class FinancialGoal(TimestampMixin, Base):
    __tablename__ = "financial_goal"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    name: Mapped[str] = mapped_column(String(160))
    goal_type: Mapped[str] = mapped_column(String(30), default="other")
    target_amount = mapped_column(DecimalText, nullable=False)
    current_amount = mapped_column(DecimalText, nullable=True)  # manually allocated amount
    target_date: Mapped[date | None] = mapped_column(Date)
    priority: Mapped[str] = mapped_column(String(10), default="medium")
    expected_return = mapped_column(DecimalText, nullable=True)  # override of assumption
    notes: Mapped[str | None] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    links: Mapped[list["GoalAssetLink"]] = relationship(cascade="all, delete-orphan", lazy="selectin")


class GoalAssetLink(Base):
    __tablename__ = "goal_asset_link"
    id: Mapped[int] = mapped_column(primary_key=True)
    goal_id: Mapped[int] = mapped_column(ForeignKey("financial_goal.id", ondelete="CASCADE"))
    asset_id: Mapped[int] = mapped_column(ForeignKey("asset.id"))
    allocation_percent = mapped_column(DecimalText, nullable=False)
    asset: Mapped[Asset] = relationship(lazy="joined")
    __table_args__ = (UniqueConstraint("goal_id", "asset_id", name="uq_goal_asset"),)


class Assumption(Base):
    """Configurable financial assumptions (never hardcoded in calculation logic)."""

    __tablename__ = "assumption"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("household.id"))
    key: Mapped[str] = mapped_column(String(80))
    value: Mapped[str | None] = mapped_column(String(400))
    value_type: Mapped[str] = mapped_column(String(20), default="percent")
    label: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(String(400))
    group_name: Mapped[str] = mapped_column(String(60), default="General")
    sort_order: Mapped[int] = mapped_column(Integer, default=100)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("household_id", "key", name="uq_assumption_key"),)


class AppPreference(Base):
    __tablename__ = "app_preference"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(String(400))
