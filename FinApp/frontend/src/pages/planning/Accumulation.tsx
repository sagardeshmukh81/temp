import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Download, Link2, Play, Plus, Save, Trash2 } from 'lucide-react';
import { BandChart, StackedBars, TrendChart } from '../../components/Charts';
import { Card, Field, Kpi, MoneyInput, PageHeader, PercentInput, Pill, PositionBadge, Seg } from '../../components/ui';
import { monteCarlo, newStream, simulateAccumulation, type AccumulationInputs, type AccumulationRow, type ContributionStream, type MonteCarloResult } from '../../calc/accumulation';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { downloadCsv } from '../../lib/csv';
import { inr } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Scenario, TotalS } from '../../lib/types';

export function defaultAccumulation(assumption: (k: string) => number | null, corpus: number): AccumulationInputs {
  return {
    currentAge: assumption('current_age') ?? 40,
    retirementAge: assumption('retirement_age') ?? 60,
    yearsAfterRetirement: 0,
    startingCorpus: corpus,
    annualReturn: assumption('expected_return_pre_retirement') ?? 10,
    inflation: assumption('inflation') ?? 6,
    streams: [
      newStream({ id: 'sip', label: 'Monthly SIP', type: 'monthly', amount: assumption('monthly_retirement_contribution') ?? 0, annualIncrease: assumption('contribution_step_up') ?? 0 }),
      newStream({ id: 'annual', label: 'Annual top-up', type: 'annual', amount: 0 }),
    ],
    returnMode: 'fixed',
    customReturns: [],
    randomStdDev: 12,
    seed: 2024,
    runs: 500,
  };
}

export default function Accumulation() {
  const { assumption, refLoaded, money, toast } = useApp();
  const [inp, setInp] = useState<AccumulationInputs | null>(null);
  const [linked, setLinked] = useState(true);
  const [mc, setMc] = useState<MonteCarloResult | null>(null);
  const [target, setTarget] = useState('');
  const saved = useAsync(() => api.get<Scenario[]>('/scenarios', { scenario_type: 'accumulation' }), []);

  const fetchCorpus = async () => Number((await api.get<{ total_corpus: TotalS }>('/assets/summary/retirement')).total_corpus.value);
  useEffect(() => {
    if (!refLoaded || inp) return;
    fetchCorpus()
      .catch(() => 0)
      .then((c) => setInp(defaultAccumulation(assumption, Math.round(c))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refLoaded]);

  const deferred = useDeferredValue(inp);
  const res = useMemo(() => (deferred ? simulateAccumulation(deferred) : null), [deferred]);
  useEffect(() => setMc(null), [deferred]);
  if (!inp || !res) return null;

  const set = <K extends keyof AccumulationInputs>(k: K, v: AccumulationInputs[K]) => setInp((s) => ({ ...(s as AccumulationInputs), [k]: v }));
  const setStream = (id: string, patch: Partial<ContributionStream>) => set('streams', inp.streams.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const years = res.rows.length;
  const chart = [{ year: 0, age: inp.currentAge, corpus: inp.startingCorpus, invested: inp.startingCorpus }].concat(
    res.rows.map((r) => ({ year: r.year, age: r.age, corpus: r.closing, invested: res.startingCorpus + r.cumulativeContributions })),
  );

  const relink = async () => {
    const c = await fetchCorpus();
    set('startingCorpus', Math.round(c));
    setLinked(true);
    toast('Starting corpus linked to the retirement portfolio total', 'info');
  };
  const save = async () => {
    const name = window.prompt('Save accumulation plan as', 'My accumulation plan');
    if (!name) return;
    await api
      .post('/scenarios', { name, scenario_type: 'accumulation', initial_corpus: String(inp.startingCorpus), annual_return: String(inp.annualReturn), inflation: String(inp.inflation), duration: years, configuration: inp })
      .then(() => toast('Plan saved'), (e) => toast(e.message, 'error'));
    saved.reload();
  };
  const load = (id: string) => {
    const s = saved.data?.find((x) => String(x.id) === id);
    if (s?.configuration) {
      setInp({ ...defaultAccumulation(assumption, inp.startingCorpus), ...s.configuration });
      setLinked(false);
    }
  };

  const exportCsv = () =>
    downloadCsv<AccumulationRow>(
      'accumulation-ledger.csv',
      [
        { header: 'Year', value: (r) => r.year },
        { header: 'Age', value: (r) => r.age },
        { header: 'Return %', value: (r) => r.returnPct },
        { header: 'Opening', value: (r) => r.opening },
        ...inp.streams.map((s) => ({ header: s.label, value: (r: AccumulationRow) => r.byStream[s.id] ?? 0 })),
        { header: 'Total contributions', value: (r) => r.contributions },
        { header: 'Interest', value: (r) => r.interest },
        { header: 'Closing', value: (r) => r.closing },
        { header: "Closing in today's INR", value: (r) => r.realClosing },
      ],
      res.rows,
    );

  return (
    <>
      <PageHeader title="Retirement Accumulation Planner" sub="Projects how your corpus can grow until retirement. Hypothetical — your actual records are not changed.">
        <PositionBadge type="projected" />
        <select style={{ width: 200 }} value="" onChange={(e) => load(e.target.value)} aria-label="Load saved plan">
          <option value="">Load saved plan…</option>
          {(saved.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button className="btn" onClick={save}><Save size={15} strokeWidth={1.5} /> Save plan</button>
      </PageHeader>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(300px, 400px) minmax(0, 1fr)', alignItems: 'start' }}>
        <div className="stack">
          <Card title="Parameters">
            <div className="form-grid">
              <Field label="Current age"><input inputMode="numeric" value={inp.currentAge} onChange={(e) => set('currentAge', Number(e.target.value) || 0)} /></Field>
              <Field label="Retirement age"><input inputMode="numeric" value={inp.retirementAge} onChange={(e) => set('retirementAge', Number(e.target.value) || 0)} /></Field>
              <Field label="Starting corpus" full hint={linked ? 'Linked to Retirement Portfolio total' : 'Manual override for this scenario'}>
                <div className="row">
                  <div style={{ flex: 1 }}><MoneyInput value={String(inp.startingCorpus)} onChange={(v) => { set('startingCorpus', Number(v) || 0); setLinked(false); }} allowEmpty={false} /></div>
                  <button className="icon-btn" title="Link to retirement portfolio" aria-label="Link to retirement portfolio" onClick={relink}><Link2 size={15} strokeWidth={1.5} /></button>
                </div>
              </Field>
              <Field label="Expected annual return"><PercentInput value={String(inp.annualReturn)} onChange={(v) => set('annualReturn', Number(v) || 0)} /></Field>
              <Field label="Inflation (for today's ₹)"><PercentInput value={String(inp.inflation)} onChange={(v) => set('inflation', Number(v) || 0)} /></Field>
              <Field label="Extend ledger after retirement (years)" full hint="Streams not set to stop at retirement keep contributing">
                <input inputMode="numeric" value={inp.yearsAfterRetirement} onChange={(e) => set('yearsAfterRetirement', Math.max(0, Number(e.target.value) || 0))} />
              </Field>
            </div>
          </Card>

          <Card title="Contribution streams" actions={<button className="btn btn-sm" onClick={() => set('streams', [...inp.streams, newStream({ label: `Stream ${inp.streams.length + 1}` })])}><Plus size={14} strokeWidth={1.5} /> Add</button>}>
            <div className="stack">
              {inp.streams.map((s) => (
                <div key={s.id} className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
                  <div className="row" style={{ marginBottom: 8 }}>
                    <input value={s.label} onChange={(e) => setStream(s.id, { label: e.target.value })} aria-label="Stream name" style={{ fontWeight: 600 }} />
                    <button className="icon-btn danger" aria-label="Remove stream" onClick={() => set('streams', inp.streams.filter((x) => x.id !== s.id))}><Trash2 size={15} strokeWidth={1.5} /></button>
                  </div>
                  <div className="form-grid">
                    <Field label="Type">
                      <select value={s.type} onChange={(e) => setStream(s.id, { type: e.target.value as ContributionStream['type'] })}>
                        <option value="monthly">Monthly SIP</option>
                        <option value="annual">Annual investment</option>
                        <option value="one_time">One-time</option>
                      </select>
                    </Field>
                    <Field label="Amount"><MoneyInput value={String(s.amount)} onChange={(v) => setStream(s.id, { amount: Number(v) || 0 })} allowEmpty={false} /></Field>
                    <Field label="Starts in year"><input inputMode="numeric" value={s.startYear} onChange={(e) => setStream(s.id, { startYear: Math.max(1, Number(e.target.value) || 1) })} /></Field>
                    {s.type !== 'one_time' && (
                      <>
                        <Field label={s.type === 'monthly' ? 'No. of instalments (months)' : 'No. of instalments (years)'}>
                          <input inputMode="numeric" placeholder="Until retirement" value={s.periods ?? ''} onChange={(e) => setStream(s.id, { periods: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })} />
                        </Field>
                        <Field label="Annual increase"><PercentInput value={String(s.annualIncrease)} onChange={(v) => setStream(s.id, { annualIncrease: Number(v) || 0 })} /></Field>
                        <label className="check" style={{ alignSelf: 'end' }}>
                          <input type="checkbox" checked={s.stopAtRetirement} onChange={(e) => setStream(s.id, { stopAtRetirement: e.target.checked })} /> Stop at retirement
                        </label>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Returns">
            <div className="stack">
              <Seg value={inp.returnMode} onChange={(v) => set('returnMode', v)} items={[{ value: 'fixed', label: 'Fixed' }, { value: 'custom', label: 'Year-by-year' }, { value: 'random', label: 'Variable (random)' }]} />
              {inp.returnMode === 'custom' && (
                <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                  <p className="small muted" style={{ marginBottom: 6 }}>Blank years use the expected return ({inp.annualReturn}%).</p>
                  <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    {Array.from({ length: years }, (_, i) => (
                      <label key={i} className="small">
                        Y{i + 1} (age {inp.currentAge + i + 1})
                        <input inputMode="decimal" style={{ height: 30 }} value={inp.customReturns[i] ?? ''} placeholder={String(inp.annualReturn)}
                          onChange={(e) => { const arr = [...inp.customReturns]; arr[i] = e.target.value === '' ? null : Number(e.target.value); set('customReturns', arr); }} />
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {inp.returnMode === 'random' && (
                <>
                  <div className="form-grid">
                    <Field label="Volatility (std. dev.)"><PercentInput value={String(inp.randomStdDev)} onChange={(v) => set('randomStdDev', Number(v) || 0)} /></Field>
                    <Field label="Seed" hint="Same seed = same results"><input inputMode="numeric" value={inp.seed} onChange={(e) => set('seed', Number(e.target.value) || 0)} /></Field>
                    <Field label="Runs"><input inputMode="numeric" value={inp.runs} onChange={(e) => set('runs', Math.min(5000, Math.max(1, Number(e.target.value) || 1)))} /></Field>
                    <Field label="Target corpus (optional)"><MoneyInput value={target} onChange={setTarget} /></Field>
                  </div>
                  <button className="btn btn-primary" onClick={() => setMc(monteCarlo(inp))}><Play size={15} strokeWidth={1.5} /> Run simulation</button>
                </>
              )}
            </div>
          </Card>
        </div>

        <div className="stack">
          <div className="kpi-grid">
            <Kpi hero label={`Corpus at retirement (age ${inp.retirementAge})`} value={money(res.corpusAtRetirement)} foot={`In today's ₹: ${money(res.realCorpusAtRetirement)}`} />
            <Kpi label="Total invested" value={money(res.totalInvested)} foot={`Starting ${money(res.startingCorpus)} + contributions ${money(res.totalContributions)}`} />
            <Kpi label="Total interest earned" value={money(res.totalInterest)} foot={res.totalInvested > 0 ? `${((res.totalInterest / res.totalInvested) * 100).toFixed(0)}% on money invested` : undefined} />
            {inp.yearsAfterRetirement > 0 && <Kpi label="Corpus at end of ledger" value={money(res.finalCorpus)} foot={`Age ${inp.retirementAge + inp.yearsAfterRetirement}`} />}
          </div>

          <Card title="Corpus growth" sub="Closing balance vs money invested (starting corpus + contributions)">
            <TrendChart
              data={chart}
              xKey="age"
              xFormatter={(v) => `${v}`}
              tipTitle={(v) => `Age ${v}`}
              area
              height={300}
              markers={[{ x: inp.retirementAge, label: 'Retirement', tone: 'brand' }]}
              series={[{ key: 'corpus', label: 'Corpus', colorIndex: 0 }, { key: 'invested', label: 'Invested', colorIndex: 2 }]}
            />
          </Card>

          {inp.returnMode === 'random' && mc && (
            <Card title={`Variable returns · ${mc.runs} runs · seed ${mc.seed}`} sub={`Normal returns, mean ${inp.annualReturn}% ± ${inp.randomStdDev}% — statistical estimate`}>
              <div className="row wrap" style={{ marginBottom: 10 }}>
                <Pill tone="neg">P10 {inr(mc.finalP10, 'compact')}</Pill>
                <Pill tone="brand">Median {inr(mc.finalP50, 'compact')}</Pill>
                <Pill tone="pos">P90 {inr(mc.finalP90, 'compact')}</Pill>
                {target && <Pill tone="info">P(≥ {inr(target, 'compact')}) = {(mc.probabilityAbove(Number(target)) * 100).toFixed(0)}%</Pill>}
              </div>
              <BandChart data={mc.years.map((y, i) => ({ year: y, band: [mc.p10[i], mc.p90[i]] as [number, number], p50: mc.p50[i], deterministic: res.rows[i]?.closing ?? 0 }))} />
            </Card>
          )}

          <Card title="Contribution & interest breakdown" sub="Per year">
            <StackedBars
              data={res.rows.map((r) => ({ year: r.year, contributions: r.contributions, interest: r.interest }))}
              xKey="year"
              xFormatter={(v) => `Y${v}`}
              series={[{ key: 'contributions', label: 'Contributions', colorIndex: 2 }, { key: 'interest', label: 'Interest', colorIndex: 0 }]}
            />
            <div className="row wrap" style={{ marginTop: 10 }}>
              {inp.streams.map((s) => <span key={s.id} className="chip">{s.label}: {money(res.byStreamTotals[s.id] ?? 0)}</span>)}
            </div>
          </Card>

          <Card flush title="Annual ledger" actions={<button className="btn btn-sm" onClick={exportCsv}><Download size={14} strokeWidth={1.5} /> CSV</button>}>
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table>
                <thead style={{ position: 'sticky', top: 0 }}>
                  <tr>
                    <th>Year</th><th>Age</th><th className="num">Return</th><th className="num">Opening</th>
                    {inp.streams.map((s) => <th key={s.id} className="num">{s.label}</th>)}
                    <th className="num">Interest</th><th className="num">Closing</th><th className="num">Today's ₹</th>
                  </tr>
                </thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={r.year} className={r.isRetirementYear ? 'hl-ret' : ''}>
                      <td>{r.year}</td>
                      <td>{r.age}{r.isRetirementYear && <> <Pill tone="brand">retire</Pill></>}</td>
                      <td className="num">{r.returnPct}%</td>
                      <td className="num">{money(r.opening)}</td>
                      {inp.streams.map((s) => <td key={s.id} className="num">{money(r.byStream[s.id] ?? 0)}</td>)}
                      <td className="num">{money(r.interest)}</td>
                      <td className="num">{money(r.closing)}</td>
                      <td className="num">{money(r.realClosing)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
