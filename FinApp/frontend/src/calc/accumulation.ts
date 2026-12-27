// Retirement corpus accumulation planner - pure and unit-tested.
//
// Timing conventions (documented in docs/CALCULATIONS.md):
// * Interest compounds monthly at the effective monthly rate (1+r)^(1/12) - 1,
//   so a full year at a fixed rate grows by exactly (1+r).
// * One-time and annual contributions are invested at the START of their year.
// * Monthly (SIP) contributions are invested at the END of each month.
// * A stream's amount steps up by `annualIncrease`% each year after its start year.
// * `periods` caps the number of instalments (months for SIPs, years for annual).
// * Streams with stopAtRetirement contribute only up to the retirement year.
// The deterministic ledger uses decimal arithmetic. The optional Monte Carlo
// (random returns) is a statistical estimate and uses plain floating point.
import { Dec, HUNDRED, ONE, TWELVE, ZERO, d, money } from './decimal';
import { mulberry32, normalSampler, percentile } from './random';

export type StreamType = 'one_time' | 'monthly' | 'annual';

export interface ContributionStream {
  id: string;
  label: string;
  type: StreamType;
  amount: number;
  startYear: number; // 1 = first projection year
  periods: number | null; // null = no cap
  annualIncrease: number; // % step-up per year
  stopAtRetirement: boolean;
}

export type ReturnMode = 'fixed' | 'custom' | 'random';

export interface AccumulationInputs {
  currentAge: number;
  retirementAge: number;
  yearsAfterRetirement: number; // extend the ledger beyond retirement (0 = stop at retirement)
  startingCorpus: number;
  annualReturn: number; // %
  inflation: number; // % - only for "today's rupees" figures
  streams: ContributionStream[];
  returnMode: ReturnMode;
  customReturns: (number | null)[]; // % per projection year; null/missing = annualReturn
  randomStdDev: number; // % volatility around annualReturn
  seed: number;
  runs: number;
}

export interface AccumulationRow {
  year: number;
  age: number;
  returnPct: number;
  opening: number;
  contributions: number;
  byStream: Record<string, number>;
  interest: number;
  closing: number;
  realClosing: number;
  cumulativeContributions: number;
  cumulativeInterest: number;
  isRetirementYear: boolean;
}

export interface AccumulationResult {
  rows: AccumulationRow[];
  yearsToRetirement: number;
  corpusAtRetirement: number;
  realCorpusAtRetirement: number;
  finalCorpus: number;
  startingCorpus: number;
  totalContributions: number;
  totalInvested: number; // starting corpus + contributions
  totalInterest: number;
  byStreamTotals: Record<string, number>;
}

export interface MonteCarloResult {
  runs: number;
  seed: number;
  years: number[];
  p10: number[];
  p50: number[];
  p90: number[];
  finalP10: number;
  finalP50: number;
  finalP90: number;
  probabilityAbove: (target: number) => number;
}

export const newStream = (partial: Partial<ContributionStream> = {}): ContributionStream => ({
  id: Math.random().toString(36).slice(2, 9),
  label: 'Monthly SIP',
  type: 'monthly',
  amount: 0,
  startYear: 1,
  periods: null,
  annualIncrease: 0,
  stopAtRetirement: true,
  ...partial,
});

function horizon(inp: AccumulationInputs): { toRetirement: number; total: number } {
  const toRetirement = Math.max(0, Math.floor(inp.retirementAge - inp.currentAge));
  return { toRetirement, total: toRetirement + Math.max(0, Math.floor(inp.yearsAfterRetirement)) };
}

/**
 * Schedule of a stream in a given year: whether a start-of-year lump is due, how many
 * end-of-month SIP instalments are due, and how many annual step-ups apply.
 */
export function streamFlows(
  s: ContributionStream,
  year: number,
  toRetirement: number,
): { lump: boolean; months: number; steps: number } {
  const none = { lump: false, months: 0, steps: 0 };
  if (year < s.startYear || !(s.amount > 0)) return none;
  if (s.stopAtRetirement && year > toRetirement) return none;
  const k = year - s.startYear; // years since start
  if (s.type === 'one_time') return year === s.startYear ? { lump: true, months: 0, steps: 0 } : none;
  if (s.type === 'annual') {
    if (s.periods !== null && k >= s.periods) return none;
    return { lump: true, months: 0, steps: k };
  }
  const done = k * 12;
  const months = s.periods === null ? 12 : Math.max(0, Math.min(12, s.periods - done));
  return { lump: false, months, steps: k };
}

/** Stepped-up instalment in decimal arithmetic, rounded to paise. */
export function steppedAmount(s: ContributionStream, steps: number): Dec {
  return d(s.amount)
    .times(ONE.plus(d(s.annualIncrease).div(HUNDRED)).pow(steps))
    .toDecimalPlaces(2);
}

function yearReturn(inp: AccumulationInputs, year: number): number {
  if (inp.returnMode === 'custom') {
    const v = inp.customReturns[year - 1];
    if (v !== null && v !== undefined && !Number.isNaN(v)) return v;
  }
  return inp.annualReturn;
}

export function simulateAccumulation(inp: AccumulationInputs): AccumulationResult {
  const { toRetirement, total } = horizon(inp);
  const g = d(inp.inflation).div(HUNDRED);
  let balance = d(inp.startingCorpus);
  let cumC = ZERO;
  let cumI = ZERO;
  const totals: Record<string, Dec> = {};
  inp.streams.forEach((s) => (totals[s.id] = ZERO));
  const rows: AccumulationRow[] = [];
  let atRetirement = balance;

  for (let y = 1; y <= total; y++) {
    const rPct = yearReturn(inp, y);
    const rm = ONE.plus(d(rPct).div(HUNDRED)).pow(ONE.div(TWELVE)).minus(ONE);
    const opening = balance;
    const byStream: Record<string, Dec> = {};
    let lumps = ZERO;
    const sips: { id: string; amount: Dec; months: number }[] = [];
    for (const s of inp.streams) {
      const f = streamFlows(s, y, toRetirement);
      byStream[s.id] = ZERO;
      if (f.lump) {
        const lump = steppedAmount(s, f.steps);
        lumps = lumps.plus(lump);
        byStream[s.id] = byStream[s.id].plus(lump);
      }
      if (f.months > 0) sips.push({ id: s.id, amount: steppedAmount(s, f.steps), months: f.months });
    }
    balance = balance.plus(lumps);
    let interest = ZERO;
    let contrib = lumps;
    for (let m = 1; m <= 12; m++) {
      const i = balance.times(rm);
      interest = interest.plus(i);
      balance = balance.plus(i);
      for (const sip of sips) {
        if (m <= sip.months) {
          balance = balance.plus(sip.amount);
          contrib = contrib.plus(sip.amount);
          byStream[sip.id] = byStream[sip.id].plus(sip.amount);
        }
      }
    }
    cumC = cumC.plus(contrib);
    cumI = cumI.plus(interest);
    for (const id of Object.keys(byStream)) totals[id] = (totals[id] ?? ZERO).plus(byStream[id]);
    if (y === toRetirement) atRetirement = balance;
    const realClosing = balance.div(ONE.plus(g).pow(y));
    rows.push({
      year: y,
      age: inp.currentAge + y,
      returnPct: rPct,
      opening: money(opening),
      contributions: money(contrib),
      byStream: Object.fromEntries(Object.entries(byStream).map(([k, v]) => [k, money(v)])),
      interest: money(interest),
      closing: money(balance),
      realClosing: money(realClosing),
      cumulativeContributions: money(cumC),
      cumulativeInterest: money(cumI),
      isRetirementYear: y === toRetirement,
    });
  }
  const start = d(inp.startingCorpus);
  const realAtRet = atRetirement.div(ONE.plus(g).pow(toRetirement));
  return {
    rows,
    yearsToRetirement: toRetirement,
    corpusAtRetirement: money(atRetirement),
    realCorpusAtRetirement: money(realAtRet),
    finalCorpus: money(balance),
    startingCorpus: money(start),
    totalContributions: money(cumC),
    totalInvested: money(start.plus(cumC)),
    totalInterest: money(cumI),
    byStreamTotals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, money(v)])),
  };
}

/** Repeatable Monte Carlo: annual returns ~ Normal(annualReturn, randomStdDev), floored at -95%. */
export function monteCarlo(inp: AccumulationInputs): MonteCarloResult {
  const { toRetirement, total } = horizon(inp);
  const runs = Math.max(1, Math.min(5000, Math.floor(inp.runs)));
  const paths: number[][] = Array.from({ length: total }, () => []);
  for (let run = 0; run < runs; run++) {
    const normal = normalSampler(mulberry32((inp.seed >>> 0) + run * 7919));
    let bal = inp.startingCorpus;
    for (let y = 1; y <= total; y++) {
      const r = Math.max(-95, inp.annualReturn + inp.randomStdDev * normal()) / 100;
      const rm = Math.pow(1 + r, 1 / 12) - 1;
      let lumps = 0;
      const sips: { amount: number; months: number }[] = [];
      for (const s of inp.streams) {
        const f = streamFlows(s, y, toRetirement);
        const amt = s.amount * Math.pow(1 + s.annualIncrease / 100, f.steps);
        if (f.lump) lumps += amt;
        if (f.months > 0) sips.push({ amount: amt, months: f.months });
      }
      bal += lumps;
      for (let m = 1; m <= 12; m++) {
        bal += bal * rm;
        for (const sip of sips) if (m <= sip.months) bal += sip.amount;
      }
      paths[y - 1].push(bal);
    }
  }
  const sorted = paths.map((p) => [...p].sort((a, b) => a - b));
  const last = sorted[sorted.length - 1] ?? [inp.startingCorpus];
  return {
    runs,
    seed: inp.seed,
    years: sorted.map((_, i) => i + 1),
    p10: sorted.map((p) => percentile(p, 0.1)),
    p50: sorted.map((p) => percentile(p, 0.5)),
    p90: sorted.map((p) => percentile(p, 0.9)),
    finalP10: percentile(last, 0.1),
    finalP50: percentile(last, 0.5),
    finalP90: percentile(last, 0.9),
    probabilityAbove: (target: number) => last.filter((v) => v >= target).length / last.length,
  };
}
