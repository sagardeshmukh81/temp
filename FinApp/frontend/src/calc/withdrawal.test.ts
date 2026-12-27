import { describe, expect, it } from 'vitest';
import vectors from '../../../shared/test-vectors/withdrawal.json';
import { closedFormCorpus, describeMonth, effectiveReturn, simulateWithdrawal, DEFAULT_INPUTS, type WithdrawalInputs } from './withdrawal';
import { Dec } from './decimal';

const near = (actual: number, expected: string | number, tol = 0.01) =>
  expect(Math.abs(actual - Number(expected))).toBeLessThanOrEqual(tol);

describe('withdrawal engine matches the shared Python test vectors', () => {
  for (const v of vectors as any[]) {
    it(v.name, () => {
      const r = simulateWithdrawal(v.inputs as WithdrawalInputs);
      const e = v.expected;
      near(r.metrics.nominalEnding, e.nominalEnding);
      near(r.metrics.realEnding, e.realEnding);
      near(r.metrics.totalWithdrawals, e.totalWithdrawals);
      near(r.metrics.totalInterest, e.totalInterest);
      near(r.metrics.peakCorpus, e.peakCorpus);
      near(r.metrics.modeledReturn, e.modeledReturn);
      expect(r.metrics.crossoverYear).toBe(e.crossoverYear);
      expect(r.metrics.depletionYear).toBe(e.depletionYear);
      expect(r.metrics.depletionMonth).toBe(e.depletionMonth);
      for (const row of e.rows) {
        const got = r.rows[row.year - 1];
        near(got.ending, row.ending);
        near(got.realEnding, row.realEnding);
        near(got.interest, row.interest);
        near(got.actualWithdrawal, row.actualWithdrawal);
      }
    });
  }
});

describe('annual closed-form model', () => {
  it('equals year-by-year iteration when the corpus never depletes', () => {
    const c0 = new Dec(27_000_000);
    const w1 = new Dec(960_000);
    const r = new Dec('0.08');
    const g = new Dec('0.06');
    let c = c0;
    for (let t = 1; t <= 35; t++) {
      c = c.times(r.plus(1)).minus(w1.times(g.plus(1).pow(t - 1)));
      near(closedFormCorpus(c0, w1, r, g, t).toNumber(), c.toNumber());
    }
  });

  it('uses the stable equal-rate formula when r == g', () => {
    const c0 = new Dec(10_000_000);
    const w1 = new Dec(960_000);
    const r = new Dec('0.06');
    const expected = c0.times(r.plus(1).pow(5)).minus(w1.times(5).times(r.plus(1).pow(4)));
    near(closedFormCorpus(c0, w1, r, r, 5).toNumber(), expected.toNumber());
  });

  it('never returns a negative corpus and stops withdrawals after depletion', () => {
    const r = simulateWithdrawal({ ...DEFAULT_INPUTS, initialCorpus: 5_000_000, years: 40 });
    expect(r.rows.every((x) => x.ending >= 0)).toBe(true);
    const dep = r.metrics.depletionYear!;
    expect(dep).toBeGreaterThan(0);
    r.rows.filter((x) => x.year > dep).forEach((x) => expect(x.actualWithdrawal).toBe(0));
    expect(r.metrics.sustainable).toBe(false);
  });

  it('starts the chart at year 0 with the initial corpus', () => {
    const r = simulateWithdrawal(DEFAULT_INPUTS);
    expect(r.chart[0]).toEqual({ year: 0, nominal: 27_000_000, real: 27_000_000 });
    expect(r.chart).toHaveLength(36);
  });

  it('applies inflation to withdrawals: W_t = W1 (1+g)^(t-1)', () => {
    const r = simulateWithdrawal(DEFAULT_INPUTS);
    near(r.rows[0].scheduledWithdrawal, 960_000);
    near(r.rows[1].scheduledWithdrawal, 1_017_600);
    near(r.rows[1].yoyExpenseIncrease, 57_600);
    near(r.rows[1].expenseInflationPct, 6);
  });
});

describe('monthly model', () => {
  it('tracks the exact depletion month with zero returns', () => {
    const r = simulateWithdrawal({ ...DEFAULT_INPUTS, mode: 'monthly', initialCorpus: 1_000_000, monthlyExpense: 50_000, annualReturn: 0, inflation: 0, years: 5 });
    expect(r.metrics.depletionMonth).toBe(20);
    expect(describeMonth(20)).toBe('Year 2, month 8');
    expect(r.months!.every((m) => m.closing >= 0)).toBe(true);
  });

  it('beginning-of-month withdrawals earn less interest than end-of-month', () => {
    const end = simulateWithdrawal({ ...DEFAULT_INPUTS, mode: 'monthly', timing: 'end' });
    const start = simulateWithdrawal({ ...DEFAULT_INPUTS, mode: 'monthly', timing: 'start' });
    expect(start.metrics.totalInterest).toBeLessThan(end.metrics.totalInterest);
  });

  it('a 12-month year at the effective monthly rate equals one annual period with no withdrawals', () => {
    const r = simulateWithdrawal({ ...DEFAULT_INPUTS, mode: 'monthly', monthlyExpense: 0, years: 1 });
    near(r.metrics.nominalEnding, 27_000_000 * 1.08, 0.05);
  });
});

describe('tax modes', () => {
  it('flat drag subtracts percentage points', () => {
    expect(effectiveReturn({ annualReturn: 8, tax: { mode: 'flat_drag', flatDrag: 1, taxRate: 0, allocations: [] } }).net.toNumber()).toBe(7);
  });
  it('post-tax mode taxes the gross return', () => {
    expect(effectiveReturn({ annualReturn: 10, tax: { mode: 'post_tax', flatDrag: 0, taxRate: 20, allocations: [] } }).net.toNumber()).toBe(8);
  });
  it('asset-class mode blends weighted post-tax returns', () => {
    const res = effectiveReturn({
      annualReturn: 0,
      tax: {
        mode: 'asset_class', flatDrag: 0, taxRate: 0,
        allocations: [
          { assetClass: 'equity', weight: 50, grossReturn: 12, taxRate: 10 },
          { assetClass: 'debt', weight: 50, grossReturn: 6, taxRate: 50 },
        ],
      },
    });
    expect(res.gross.toNumber()).toBe(9);
    expect(res.net.toNumber()).toBeCloseTo(6.9, 10);
    expect(res.postTax).toBe(true);
  });
  it('no-tax mode reports a pre-tax return', () => {
    expect(effectiveReturn(DEFAULT_INPUTS).postTax).toBe(false);
  });
});
