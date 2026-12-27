// Retirement corpus withdrawal & inflation simulator - pure, framework-free, unit-tested.
// Mirrors backend/app/calculations/withdrawal.py; both are checked against
// shared/test-vectors/withdrawal.json.
//
// Annual closed-form model (withdrawals at the END of each year)
//   W_t = W1 (1+g)^(t-1), W1 = 12 M
//   C_t = max(0, C0 (1+r)^t - W1 ((1+r)^t - (1+g)^t) / (r - g))     r != g
//   C_t = max(0, C0 (1+r)^t - W1 t (1+r)^(t-1))                     r ~= g
//   Interest_t = Opening_t x r ; Real_t = C_t / (1+g)^t
// Monthly model
//   rm = (1+r)^(1/12) - 1 (effective, default) or r/12 (nominal)
//   Withdrawal(m) = M (1+g)^floor((m-1)/12)  (steps up every 12 months, default)
//                 = M (1+g)^((m-1)/12)       ('smooth' option)
//   timing 'end' (default): interest on the opening balance, withdrawal at month end
//   timing 'start': withdrawal at month start, interest on the remainder
//   Withdrawals stop at depletion; balances never go negative.
import { Dec, HUNDRED, ONE, TWELVE, ZERO, d, money, pct } from './decimal';

export type TaxMode = 'none' | 'flat_drag' | 'post_tax' | 'asset_class';

export interface AssetClassAssumption {
  assetClass: string;
  weight: number; // % of corpus
  grossReturn: number; // % p.a.
  taxRate: number; // % of returns
}

export interface TaxConfig {
  mode: TaxMode;
  flatDrag: number; // percentage points
  taxRate: number; // % of gross return
  allocations: AssetClassAssumption[];
}

export interface WithdrawalInputs {
  initialCorpus: number;
  monthlyExpense: number;
  annualReturn: number; // %
  inflation: number; // %
  years: number;
  mode: 'annual' | 'monthly';
  monthlyRate: 'effective' | 'nominal';
  timing: 'end' | 'start';
  expenseStep: 'annual' | 'smooth';
  tax: TaxConfig;
}

export interface YearRow {
  year: number;
  opening: number;
  scheduledWithdrawal: number;
  actualWithdrawal: number;
  expenseInflationPct: number;
  yoyExpenseIncrease: number;
  interest: number;
  netChange: number;
  ending: number;
  realEnding: number;
  isCrossover: boolean;
  isDepletion: boolean;
}

export interface MonthRow {
  month: number;
  year: number;
  monthInYear: number;
  opening: number;
  scheduledWithdrawal: number;
  actualWithdrawal: number;
  interest: number;
  closing: number;
}

export interface WithdrawalMetrics {
  initialCorpus: number;
  grossReturn: number;
  modeledReturn: number;
  returnIsPostTax: boolean;
  nominalEnding: number;
  realEnding: number;
  firstYearWithdrawal: number;
  finalYearWithdrawal: number;
  totalWithdrawals: number;
  totalInterest: number;
  expenseIncrease: number;
  expenseIncreasePct: number | null;
  peakCorpus: number;
  peakYear: number;
  crossoverYear: number | null;
  depletionYear: number | null;
  depletionMonth: number | null; // absolute month index (1 = first month); monthly mode only
  sustainable: boolean;
}

export interface ChartPoint {
  year: number;
  nominal: number;
  real: number;
}

export interface WithdrawalResult {
  metrics: WithdrawalMetrics;
  rows: YearRow[];
  months: MonthRow[] | null;
  chart: ChartPoint[];
}

export const DEFAULT_TAX: TaxConfig = { mode: 'none', flatDrag: 1, taxRate: 20, allocations: [] };

export const DEFAULT_INPUTS: WithdrawalInputs = {
  initialCorpus: 27_000_000,
  monthlyExpense: 80_000,
  annualReturn: 8,
  inflation: 6,
  years: 35,
  mode: 'annual',
  monthlyRate: 'effective',
  timing: 'end',
  expenseStep: 'annual',
  tax: DEFAULT_TAX,
};

/** Slider limits from the specification. */
export const LIMITS = {
  initialCorpus: { min: 500_000, max: 500_000_000, step: 500_000 },
  monthlyExpense: { min: 10_000, max: 1_000_000, step: 5_000 },
  annualReturn: { min: 0, max: 20, step: 0.5 },
  inflation: { min: 0, max: 15, step: 0.5 },
  years: { min: 1, max: 100, step: 1 },
} as const;

export const CORPUS_PRESETS = [10_000_000, 20_000_000, 27_000_000, 50_000_000];

const EPS = new Dec('1e-9');

interface Internal {
  year: number;
  opening: Dec;
  scheduled: Dec;
  actual: Dec;
  interest: Dec;
  ending: Dec;
}

/** Returns gross %, modeled % (after the chosen tax treatment) and whether it is post-tax. */
export function effectiveReturn(inp: Pick<WithdrawalInputs, 'annualReturn' | 'tax'>): {
  gross: Dec;
  net: Dec;
  postTax: boolean;
} {
  const t = inp.tax;
  const r = d(inp.annualReturn);
  if (t.mode === 'flat_drag') return { gross: r, net: r.minus(d(t.flatDrag)), postTax: true };
  if (t.mode === 'post_tax') return { gross: r, net: r.times(ONE.minus(d(t.taxRate).div(HUNDRED))), postTax: true };
  if (t.mode === 'asset_class' && t.allocations.length > 0) {
    let w = ZERO;
    let gross = ZERO;
    let net = ZERO;
    for (const a of t.allocations) {
      const wt = d(a.weight);
      w = w.plus(wt);
      gross = gross.plus(wt.times(d(a.grossReturn)));
      net = net.plus(wt.times(d(a.grossReturn)).times(ONE.minus(d(a.taxRate).div(HUNDRED))));
    }
    if (w.isZero()) return { gross: ZERO, net: ZERO, postTax: true };
    return { gross: gross.div(w), net: net.div(w), postTax: true };
  }
  return { gross: r, net: r, postTax: false };
}

export function closedFormCorpus(c0: Dec, w1: Dec, r: Dec, g: Dec, t: number): Dec {
  if (t === 0) return c0;
  const gr = ONE.plus(r).pow(t);
  let val: Dec;
  if (r.minus(g).abs().lt(EPS)) {
    val = c0.times(gr).minus(w1.times(t).times(ONE.plus(r).pow(t - 1)));
  } else {
    val = c0.times(gr).minus(w1.times(gr.minus(ONE.plus(g).pow(t))).div(r.minus(g)));
  }
  return Dec.max(ZERO, val);
}

function simulateAnnual(inp: WithdrawalInputs, r: Dec, g: Dec): Internal[] {
  const c0 = d(inp.initialCorpus);
  const w1 = d(inp.monthlyExpense).times(TWELVE);
  const rows: Internal[] = [];
  let opening = c0;
  let depleted = false;
  for (let t = 1; t <= inp.years; t++) {
    const scheduled = w1.times(ONE.plus(g).pow(t - 1));
    const interest = opening.times(r);
    let ending: Dec;
    let actual: Dec;
    if (depleted) {
      ending = ZERO;
      actual = ZERO;
    } else {
      ending = closedFormCorpus(c0, w1, r, g, t);
      actual = ending.gt(ZERO) ? scheduled : Dec.max(ZERO, opening.plus(interest));
      if (ending.lte(ZERO)) {
        ending = ZERO;
        depleted = true;
      }
    }
    rows.push({ year: t, opening, scheduled, actual, interest, ending });
    opening = ending;
  }
  return rows;
}

function simulateMonthly(inp: WithdrawalInputs, r: Dec, g: Dec): { rows: Internal[]; months: MonthRow[]; depletedMonth: number | null } {
  const rm = inp.monthlyRate === 'effective' ? ONE.plus(r).pow(ONE.div(TWELVE)).minus(ONE) : r.div(TWELVE);
  const M = d(inp.monthlyExpense);
  const onePlusG = ONE.plus(g);
  const rows: Internal[] = [];
  const months: MonthRow[] = [];
  let balance = d(inp.initialCorpus);
  let depletedMonth: number | null = null;
  for (let t = 1; t <= inp.years; t++) {
    const yOpen = balance;
    let ySched = ZERO;
    let yActual = ZERO;
    let yInt = ZERO;
    for (let mi = 1; mi <= 12; mi++) {
      const m = (t - 1) * 12 + mi;
      const exp = inp.expenseStep === 'smooth' ? new Dec(m - 1).div(TWELVE) : new Dec(Math.floor((m - 1) / 12));
      const sched = M.times(onePlusG.pow(exp));
      const opening = balance;
      let interest: Dec;
      let actual: Dec;
      let closing: Dec;
      if (depletedMonth !== null) {
        interest = ZERO;
        actual = ZERO;
        closing = ZERO;
      } else if (inp.timing === 'start') {
        actual = Dec.min(sched, opening);
        interest = opening.minus(actual).times(rm);
        closing = opening.minus(actual).plus(interest);
      } else {
        interest = opening.times(rm);
        actual = Dec.min(sched, opening.plus(interest));
        closing = opening.plus(interest).minus(actual);
      }
      if (depletedMonth === null && closing.lte(ZERO)) {
        closing = ZERO;
        depletedMonth = m;
      }
      balance = closing;
      ySched = ySched.plus(sched);
      yActual = yActual.plus(actual);
      yInt = yInt.plus(interest);
      months.push({
        month: m,
        year: t,
        monthInYear: mi,
        opening: money(opening),
        scheduledWithdrawal: money(sched),
        actualWithdrawal: money(actual),
        interest: money(interest),
        closing: money(closing),
      });
    }
    rows.push({ year: t, opening: yOpen, scheduled: ySched, actual: yActual, interest: yInt, ending: balance });
  }
  return { rows, months, depletedMonth };
}

export function simulateWithdrawal(inp: WithdrawalInputs): WithdrawalResult {
  const { gross, net, postTax } = effectiveReturn(inp);
  const r = net.div(HUNDRED);
  const g = d(inp.inflation).div(HUNDRED);
  const years = Math.max(0, Math.floor(inp.years));
  const input = { ...inp, years };

  let internal: Internal[];
  let months: MonthRow[] | null = null;
  let depletionMonth: number | null = null;
  if (inp.mode === 'monthly') {
    const res = simulateMonthly(input, r, g);
    internal = res.rows;
    months = res.months;
    depletionMonth = res.depletedMonth;
  } else {
    internal = simulateAnnual(input, r, g);
  }

  const crossover = internal.find((x) => x.scheduled.gte(x.interest))?.year ?? null;
  const depletion = internal.find((x) => x.ending.lte(ZERO))?.year ?? null;
  const onePlusG = ONE.plus(g);
  const c0 = d(inp.initialCorpus);

  const rows: YearRow[] = internal.map((x, i) => ({
    year: x.year,
    opening: money(x.opening),
    scheduledWithdrawal: money(x.scheduled),
    actualWithdrawal: money(x.actual),
    expenseInflationPct: pct(onePlusG.pow(x.year - 1).minus(ONE).times(HUNDRED)),
    yoyExpenseIncrease: i === 0 ? 0 : money(x.scheduled.minus(internal[i - 1].scheduled)),
    interest: money(x.interest),
    netChange: money(x.ending.minus(x.opening)),
    ending: money(x.ending),
    realEnding: money(x.ending.div(onePlusG.pow(x.year))),
    isCrossover: x.year === crossover,
    isDepletion: x.year === depletion,
  }));

  let peak = c0;
  let peakYear = 0;
  let totalW = ZERO;
  let totalI = ZERO;
  for (const x of internal) {
    if (x.ending.gt(peak)) {
      peak = x.ending;
      peakYear = x.year;
    }
    totalW = totalW.plus(x.actual);
    totalI = totalI.plus(x.interest);
  }
  const firstW = internal.length ? internal[0].scheduled : ZERO;
  const lastW = internal.length ? internal[internal.length - 1].scheduled : ZERO;
  const last = internal[internal.length - 1];

  const metrics: WithdrawalMetrics = {
    initialCorpus: money(c0),
    grossReturn: pct(gross),
    modeledReturn: pct(net),
    returnIsPostTax: postTax,
    nominalEnding: last ? money(last.ending) : money(c0),
    realEnding: last ? money(last.ending.div(onePlusG.pow(last.year))) : money(c0),
    firstYearWithdrawal: money(firstW),
    finalYearWithdrawal: money(lastW),
    totalWithdrawals: money(totalW),
    totalInterest: money(totalI),
    expenseIncrease: money(lastW.minus(firstW)),
    expenseIncreasePct: firstW.isZero() ? null : pct(lastW.div(firstW).minus(ONE).times(HUNDRED)),
    peakCorpus: money(peak),
    peakYear,
    crossoverYear: crossover,
    depletionYear: depletion,
    depletionMonth,
    sustainable: depletion === null,
  };

  const chart: ChartPoint[] = [{ year: 0, nominal: money(c0), real: money(c0) }].concat(
    rows.map((x) => ({ year: x.year, nominal: x.ending, real: x.realEnding })),
  );
  return { metrics, rows, months, chart };
}

/** Human description of the depletion month, e.g. "Year 11, month 9". */
export function describeMonth(absMonth: number | null): string {
  if (absMonth === null) return '—';
  return `Year ${Math.ceil(absMonth / 12)}, month ${((absMonth - 1) % 12) + 1}`;
}
