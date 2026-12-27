import { DEFAULT_INPUTS, DEFAULT_TAX, type AssetClassAssumption, type TaxConfig, type WithdrawalInputs } from '../calc/withdrawal';
import type { Scenario } from './types';

const n = (v: string | number | null | undefined, fallback: number) => {
  const x = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(x) ? x : fallback;
};

/** Default simulator inputs from the user's assumptions (never from actual portfolio data). */
export function defaultInputs(assumption: (k: string) => number | null): WithdrawalInputs {
  return {
    ...DEFAULT_INPUTS,
    initialCorpus: assumption('sim_default_corpus') ?? DEFAULT_INPUTS.initialCorpus,
    monthlyExpense: assumption('sim_default_monthly_expense') ?? DEFAULT_INPUTS.monthlyExpense,
    annualReturn: assumption('sim_default_return') ?? DEFAULT_INPUTS.annualReturn,
    inflation: assumption('sim_default_inflation') ?? DEFAULT_INPUTS.inflation,
    years: assumption('sim_default_years') ?? DEFAULT_INPUTS.years,
    tax: {
      ...DEFAULT_TAX,
      flatDrag: assumption('tax_flat_drag') ?? DEFAULT_TAX.flatDrag,
      taxRate: assumption('tax_post_tax_rate') ?? DEFAULT_TAX.taxRate,
      allocations: defaultAllocations(assumption),
    },
  };
}

export function defaultAllocations(assumption: (k: string) => number | null): AssetClassAssumption[] {
  const row = (assetClass: string, key: string, weight: number, r: number, t: number) => ({
    assetClass,
    weight,
    grossReturn: assumption(`tax_${key}_return`) ?? r,
    taxRate: assumption(`tax_${key}_rate`) ?? t,
  });
  return [
    row('Equity', 'equity', 50, 11, 12.5),
    row('Debt', 'debt', 20, 7, 30),
    row('Hybrid', 'hybrid', 10, 9, 20),
    row('Fixed deposits', 'fd', 10, 7, 30),
    row('Arbitrage funds', 'arbitrage', 10, 7, 20),
  ];
}

export function scenarioToInputs(s: Scenario, base: WithdrawalInputs): WithdrawalInputs {
  const cfg = s.configuration ?? {};
  const tax: TaxConfig = { ...base.tax, ...(s.tax_configuration ?? {}) };
  if (!Array.isArray(tax.allocations) || tax.allocations.length === 0) tax.allocations = base.tax.allocations;
  return {
    initialCorpus: n(s.initial_corpus, base.initialCorpus),
    monthlyExpense: n(s.monthly_expense, base.monthlyExpense),
    annualReturn: n(s.annual_return, base.annualReturn),
    inflation: n(s.inflation, base.inflation),
    years: n(s.duration, base.years),
    mode: s.calculation_mode ?? 'annual',
    monthlyRate: cfg.monthlyRate ?? 'effective',
    timing: cfg.timing ?? 'end',
    expenseStep: cfg.expenseStep ?? 'annual',
    tax,
  };
}

export function inputsToPayload(name: string, i: WithdrawalInputs) {
  return {
    name,
    scenario_type: 'withdrawal',
    initial_corpus: String(i.initialCorpus),
    monthly_expense: String(i.monthlyExpense),
    annual_return: String(i.annualReturn),
    inflation: String(i.inflation),
    duration: i.years,
    calculation_mode: i.mode,
    tax_configuration: i.tax,
    configuration: { monthlyRate: i.monthlyRate, timing: i.timing, expenseStep: i.expenseStep },
  };
}

export const TAX_MODE_LABEL: Record<TaxConfig['mode'], string> = {
  none: 'No tax (pre-tax return)',
  flat_drag: 'Flat effective tax drag',
  post_tax: 'Gross return → post-tax return',
  asset_class: 'Asset-class-specific assumptions',
};
