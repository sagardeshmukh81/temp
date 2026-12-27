import { describe, expect, it } from 'vitest';
import { monteCarlo, newStream, simulateAccumulation, streamFlows, type AccumulationInputs } from './accumulation';
import { mulberry32 } from './random';

const base: AccumulationInputs = {
  currentAge: 40,
  retirementAge: 42,
  yearsAfterRetirement: 0,
  startingCorpus: 0,
  annualReturn: 10,
  inflation: 0,
  streams: [],
  returnMode: 'fixed',
  customReturns: [],
  randomStdDev: 10,
  seed: 42,
  runs: 200,
};

describe('accumulation planner', () => {
  it('compounds a one-time initial corpus annually', () => {
    const r = simulateAccumulation({ ...base, retirementAge: 41, startingCorpus: 1_000_000 });
    expect(r.corpusAtRetirement).toBe(1_100_000);
    expect(r.totalInterest).toBe(100_000);
  });

  it('invests annual contributions at the start of each year', () => {
    const r = simulateAccumulation({ ...base, streams: [newStream({ type: 'annual', amount: 100_000 })] });
    expect(r.corpusAtRetirement).toBe(231_000);
    expect(r.totalContributions).toBe(200_000);
    expect(r.totalInvested).toBe(200_000);
  });

  it('steps up contributions annually', () => {
    const r = simulateAccumulation({ ...base, annualReturn: 0, streams: [newStream({ amount: 10_000, annualIncrease: 10 })] });
    expect(r.totalContributions).toBe(120_000 + 132_000);
  });

  it('honours the number of contribution periods', () => {
    const r = simulateAccumulation({ ...base, retirementAge: 45, annualReturn: 0, streams: [newStream({ amount: 10_000, periods: 18 })] });
    expect(r.totalContributions).toBe(180_000);
  });

  it('stops contributions at retirement unless told otherwise', () => {
    const streams = [newStream({ id: 'a', amount: 10_000 }), newStream({ id: 'b', amount: 5_000, stopAtRetirement: false })];
    const r = simulateAccumulation({ ...base, annualReturn: 0, yearsAfterRetirement: 1, streams });
    expect(r.byStreamTotals.a).toBe(240_000);
    expect(r.byStreamTotals.b).toBe(180_000);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[1].isRetirementYear).toBe(true);
  });

  it('applies custom per-year returns and falls back to the default', () => {
    const r = simulateAccumulation({ ...base, startingCorpus: 100_000, returnMode: 'custom', customReturns: [20, null] });
    expect(r.rows[0].closing).toBe(120_000);
    expect(r.rows[1].closing).toBe(132_000);
  });

  it('runs a one-time contribution only in its start year', () => {
    const s = newStream({ type: 'one_time', amount: 50_000, startYear: 2 });
    expect(streamFlows(s, 1, 10).lump).toBe(false);
    expect(streamFlows(s, 2, 10).lump).toBe(true);
    expect(streamFlows(s, 3, 10).lump).toBe(false);
  });

  it('reports real values in today’s rupees', () => {
    const r = simulateAccumulation({ ...base, retirementAge: 41, startingCorpus: 1_000_000, inflation: 10 });
    expect(r.realCorpusAtRetirement).toBe(1_000_000);
  });
});

describe('seeded variable returns', () => {
  it('is repeatable for the same seed and differs for another seed', () => {
    const inp = { ...base, retirementAge: 60, startingCorpus: 1_000_000, returnMode: 'random' as const, streams: [newStream({ amount: 20_000 })] };
    const a = monteCarlo(inp);
    const b = monteCarlo(inp);
    const c = monteCarlo({ ...inp, seed: 7 });
    expect(a.finalP50).toBe(b.finalP50);
    expect(c.finalP50).not.toBe(a.finalP50);
    expect(a.finalP10).toBeLessThan(a.finalP50);
    expect(a.finalP50).toBeLessThan(a.finalP90);
  });

  it('mulberry32 produces the same sequence for the same seed', () => {
    const x = mulberry32(123);
    const y = mulberry32(123);
    for (let i = 0; i < 5; i++) expect(x()).toBe(y());
  });
});
