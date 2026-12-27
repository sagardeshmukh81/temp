// API shapes. Decimal values arrive as strings (S) to stay exact.
export type S = string;
export type Ref = { id: number; name: string } | null;

export interface Person {
  id: number;
  name: string;
  relationship: string | null;
  date_of_birth: string | null;
  active: boolean;
}

export interface Institution {
  id: number;
  name: string;
  institution_type: string;
}

export interface AssetCategory {
  id: number;
  name: string;
  parent_category_id: number | null;
  category_type: 'bank' | 'investment' | 'deposit' | 'other';
  asset_class: string;
  sort_order: number;
  active: boolean;
}

export interface ExpenseCategory {
  id: number;
  name: string;
  is_essential: boolean;
  sort_order: number;
  active: boolean;
}

export interface Ownership {
  person_id: number;
  name?: string;
  share_percent: S;
}

export interface FixedDepositInfo {
  id: number;
  principal: S;
  interest_rate: S | null;
  start_date: string | null;
  maturity_date: string | null;
  expected_maturity_amount: S | null;
  expected_interest: S | null;
  actual_maturity_amount: S | null;
  status: 'Active' | 'Matured' | 'Closed' | 'Renewed';
  closure_date: string | null;
  renewed_from_id: number | null;
}

export interface Asset {
  id: number;
  asset_kind: 'bank_account' | 'investment' | 'fixed_deposit';
  purpose: 'current' | 'retirement';
  description: string;
  category: Ref;
  asset_class: string | null;
  institution: Ref;
  branch: string | null;
  account_holder: Ref;
  nominee: Ref;
  current_value: S | null;
  acquisition_value: S | null;
  valuation_date: string | null;
  liquidity_type: 'cash' | 'emergency_fund' | 'liquid' | 'illiquid';
  include_in_net_worth: boolean;
  maturity_date: string | null;
  opened_date: string | null;
  closed_date: string | null;
  active: boolean;
  notes: string | null;
  ownership: Ownership[];
  fixed_deposit: FixedDepositInfo | null;
  counted: boolean;
  days_to_maturity?: number | null;
  reminder?: 'due' | 'overdue' | null;
}

export interface Valuation {
  id: number;
  valuation_date: string;
  value: S;
  source: string;
  note: string | null;
  recorded_at: string;
}

export interface TotalS {
  value: S;
  count: number;
  missing: number;
}

export interface Group {
  key: string;
  value: S;
  count: number;
  missing: number;
  percent: S | null;
}

export interface Expense {
  id: number;
  series_id: string;
  description: string;
  category: Ref;
  person: Ref;
  amount: S;
  frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time';
  recurring: boolean;
  monthly_equivalent: S | null;
  annual_equivalent: S | null;
  expense_date: string | null;
  effective_from: string;
  effective_to: string | null;
  active: boolean;
  notes: string | null;
  versions: number | null;
}

export interface ExpenseGroup {
  key: string;
  monthly: S;
  annual: S;
  percent: S | null;
}

export interface ExpenseSummary {
  monthly_total: S;
  annual_total: S;
  excluded_monthly: S;
  count: number;
  by_category: ExpenseGroup[];
  by_person: ExpenseGroup[];
  by_frequency: ExpenseGroup[];
  one_time_this_year: { total: S; count: number; by_year: { year: number | null; total: S }[] };
  one_time_all: { total: S; count: number; by_year: { year: number | null; total: S }[] };
  has_data: boolean;
}

export interface TrendPoint {
  period: string;
  recurring: S;
  one_time: S;
  months?: number;
  partial?: boolean;
}

export interface Liability {
  id: number;
  description: string;
  liability_type: string;
  institution: Ref;
  borrower: Ref;
  principal: S | null;
  outstanding_amount: S | null;
  interest_rate: S | null;
  emi_amount: S | null;
  start_date: string | null;
  end_date: string | null;
  valuation_date: string | null;
  closed_date: string | null;
  active: boolean;
  notes: string | null;
}

export interface Kpis {
  total_assets: TotalS;
  liquid_assets: TotalS;
  retirement_corpus: TotalS;
  investment_portfolio: TotalS;
  active_fixed_deposits: TotalS;
  current_assets: TotalS;
  emergency_fund: TotalS;
  total_liabilities: S;
  net_worth: S;
  monthly_expenses: S | null;
  annual_expenses: S | null;
  monthly_income: S | null;
  monthly_savings: S | null;
  savings_rate: S | null;
  emergency_fund_months: S | null;
}

export interface Position {
  position_type: 'actual' | 'historical';
  as_of: string;
  kpis: Kpis;
  allocation: Record<
    'by_category' | 'by_holder' | 'by_purpose' | 'by_asset_class' | 'by_kind' | 'by_liquidity' | 'bank_wise_liquid' | 'retirement_by_category',
    Group[]
  >;
  expense_by_category: ExpenseGroup[];
}

export interface NetWorthPoint {
  date: string;
  total_assets: S;
  current_assets: S;
  retirement_assets: S;
  by_kind: Record<string, S>;
  total_liabilities: S;
  net_worth: S;
}

export interface Snapshot {
  id: number;
  snapshot_date: string;
  total_assets: S;
  total_liabilities: S;
  net_worth: S;
  liquid_assets: S | null;
  retirement_corpus: S | null;
  note: string | null;
}

export interface Goal {
  id: number;
  name: string;
  goal_type: string;
  target_amount: S;
  current_amount: S | null;
  target_date: string | null;
  priority: 'high' | 'medium' | 'low';
  expected_return: S | null;
  effective_return: S | null;
  notes: string | null;
  links: { asset_id: number; description: string; asset_value: S | null; allocation_percent: S; asset_active: boolean }[];
  linked_missing_values: number;
  allocated: S;
  progress_percent: S | null;
  years_remaining: S | null;
  projected_value: S | null;
  projected_shortfall: S | null;
  required_monthly_sip: S | null;
  status: 'no_target_date' | 'achieved' | 'overdue' | 'on_track' | 'shortfall';
}

export interface Scenario {
  id: number;
  name: string;
  scenario_type: 'withdrawal' | 'accumulation';
  initial_corpus: S | null;
  monthly_expense: S | null;
  annual_return: S | null;
  inflation: S | null;
  duration: number | null;
  calculation_mode: 'annual' | 'monthly';
  tax_configuration: any;
  configuration: any;
  is_preset: boolean;
  updated_at: string;
}

export interface Assumption {
  key: string;
  value: string | null;
  value_type: 'percent' | 'money' | 'integer' | 'text' | 'json' | 'decimal';
  label: string;
  description: string | null;
  group: string;
}

export interface BackupInfo {
  name: string;
  size_bytes: number;
  created_at: string;
}
