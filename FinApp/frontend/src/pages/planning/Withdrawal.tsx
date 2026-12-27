import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Download, Info, Pencil, Save, Trash2, Wallet } from 'lucide-react';
import { TrendChart, type Marker } from '../../components/Charts';
import { Card, Field, ICON, PageHeader, PercentInput, Pill, PositionBadge, Seg, SliderInput } from '../../components/ui';
import { CORPUS_PRESETS, LIMITS, describeMonth, simulateWithdrawal, type TaxConfig, type WithdrawalInputs, type WithdrawalResult, type YearRow } from '../../calc/withdrawal';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { downloadCsv } from '../../lib/csv';
import { inr, percent } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { TAX_MODE_LABEL, defaultInputs, inputsToPayload, scenarioToInputs } from '../../lib/scenarios';
import type { Scenario, TotalS } from '../../lib/types';

const compact = (v: number) => inr(v, 'compact');

export default function Withdrawal() {
  const { assumption, refLoaded, money, toast, confirm } = useApp();
  const [inputs, setInputs] = useState<WithdrawalInputs | null>(null);
  const [scenarioId, setScenarioId] = useState<number | null>(null);
  const scenarios = useAsync(() => api.get<Scenario[]>('/scenarios', { scenario_type: 'withdrawal' }), []);

  useEffect(() => {
    if (refLoaded && inputs === null) setInputs(defaultInputs(assumption));
  }, [refLoaded, inputs, assumption]);

  // Calculations run locally; deferring keeps slider dragging smooth on slower devices.
  const deferred = useDeferredValue(inputs);
  const result = useMemo(() => (deferred ? simulateWithdrawal(deferred) : null), [deferred]);
  if (!inputs || !result) return null;

  const set = <K extends keyof WithdrawalInputs>(k: K, v: WithdrawalInputs[K]) => setInputs((s) => ({ ...(s as WithdrawalInputs), [k]: v }));
  const setTax = (patch: Partial<TaxConfig>) => setInputs((s) => ({ ...(s as WithdrawalInputs), tax: { ...(s as WithdrawalInputs).tax, ...patch } }));
  const current = scenarios.data?.find((s) => s.id === scenarioId) ?? null;

  const loadPortfolio = async () => {
    try {
      const s = await api.get<{ total_corpus: TotalS }>('/assets/summary/retirement');
      set('initialCorpus', Math.round(Number(s.total_corpus.value)));
      toast(`Corpus set to the retirement portfolio total (${inr(s.total_corpus.value, 'compact')}). You can still override it.`, 'info');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const loadScenario = (id: number | null) => {
    setScenarioId(id);
    const s = scenarios.data?.find((x) => x.id === id);
    setInputs(s ? scenarioToInputs(s, defaultInputs(assumption)) : defaultInputs(assumption));
  };
  const saveAs = async () => {
    const name = window.prompt('Scenario name', current ? `${current.name} (edited)` : 'My scenario');
    if (!name) return;
    try {
      const s = await api.post<Scenario>('/scenarios', inputsToPayload(name, inputs));
      scenarios.reload();
      setScenarioId(s.id);
      toast('Scenario saved');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const update = async () => {
    if (!current) return saveAs();
    await api.put(`/scenarios/${current.id}`, inputsToPayload(current.name, inputs)).then(() => toast('Scenario updated'), (e) => toast(e.message, 'error'));
    scenarios.reload();
  };
  const rename = async () => {
    if (!current) return;
    const name = window.prompt('New name', current.name);
    if (!name) return;
    await api.patch(`/scenarios/${current.id}`, { name }).then(() => toast('Renamed'), (e) => toast(e.message, 'error'));
    scenarios.reload();
  };
  const duplicate = async () => {
    if (!current) return;
    const s = await api.post<Scenario>(`/scenarios/${current.id}/duplicate`);
    scenarios.reload();
    setScenarioId(s.id);
    toast('Scenario duplicated');
  };
  const remove = async () => {
    if (!current || !(await confirm({ title: `Delete “${current.name}”?`, message: 'Only this saved scenario is removed. Your financial records and default assumptions are not affected.', danger: true, confirmLabel: 'Delete' }))) return;
    await api.del(`/scenarios/${current.id}`);
    scenarios.reload();
    loadScenario(null);
    toast('Scenario deleted');
  };

  const m = result.metrics;
  return (
    <>
      <PageHeader title="Corpus Withdrawal & Inflation Simulator" sub="Hypothetical projection — runs entirely in your browser and never changes your records or default assumptions.">
        <PositionBadge type="projected" />
      </PageHeader>

      <Card className="no-print" title="Scenario">
        <div className="row wrap">
          <select style={{ width: 260 }} value={scenarioId ?? ''} onChange={(e) => loadScenario(e.target.value ? Number(e.target.value) : null)} aria-label="Saved scenario">
            <option value="">Defaults (from assumptions)</option>
            {(scenarios.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}{s.is_preset ? ' · preset' : ''}</option>
            ))}
          </select>
          {(scenarios.data ?? []).filter((s) => s.is_preset).map((s) => (
            <button key={s.id} className={`btn btn-sm ${scenarioId === s.id ? 'btn-primary' : ''}`} onClick={() => loadScenario(s.id)}>{s.name}</button>
          ))}
          <div className="spacer" />
          <button className="btn btn-sm" onClick={update}><Save size={14} strokeWidth={1.5} /> {current ? 'Save' : 'Save scenario'}</button>
          <button className="btn btn-sm" onClick={saveAs}>Save as…</button>
          <button className="icon-btn" title="Rename" aria-label="Rename" disabled={!current} onClick={rename}><Pencil size={15} strokeWidth={1.5} /></button>
          <button className="icon-btn" title="Duplicate" aria-label="Duplicate" disabled={!current} onClick={duplicate}><Copy size={15} strokeWidth={1.5} /></button>
          <button className="icon-btn danger" title="Delete" aria-label="Delete" disabled={!current} onClick={remove}><Trash2 size={15} strokeWidth={1.5} /></button>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>Presets are editable scenario assumptions, not guaranteed returns.</p>
      </Card>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(300px, 380px) minmax(0, 1fr)', alignItems: 'start', marginTop: 16 }}>
        <div className="stack no-print">
          <Card title="Inputs">
            <div className="stack">
              <SliderInput label="Starting corpus" value={inputs.initialCorpus} onChange={(v) => set('initialCorpus', v)} {...LIMITS.initialCorpus} format={compact} prefix="₹" />
              <div className="row wrap" style={{ gap: 6, marginTop: -6 }}>
                {CORPUS_PRESETS.map((p) => (
                  <button key={p} className={`btn btn-sm ${inputs.initialCorpus === p ? 'btn-primary' : ''}`} onClick={() => set('initialCorpus', p)}>{inr(p, 'compact').replace('.00', '')}</button>
                ))}
                <button className="btn btn-sm" onClick={loadPortfolio} title="Use the current retirement portfolio total"><Wallet size={14} strokeWidth={1.5} /> From portfolio</button>
              </div>
              <SliderInput label="Initial monthly expense" value={inputs.monthlyExpense} onChange={(v) => set('monthlyExpense', v)} {...LIMITS.monthlyExpense} format={compact} prefix="₹" />
              <SliderInput label={`Expected annual return${inputs.tax.mode === 'asset_class' ? ' (unused: asset-class mode)' : ''}`} value={inputs.annualReturn} onChange={(v) => set('annualReturn', v)} {...LIMITS.annualReturn} format={(v) => `${v}%`} suffix="%" />
              <SliderInput label="Annual inflation" value={inputs.inflation} onChange={(v) => set('inflation', v)} {...LIMITS.inflation} format={(v) => `${v}%`} suffix="%" />
              <SliderInput label="Time horizon (years)" value={inputs.years} onChange={(v) => set('years', Math.round(v))} {...LIMITS.years} format={(v) => `${v} yrs`} />
            </div>
          </Card>

          <Card title="Calculation model">
            <div className="stack">
              <Seg value={inputs.mode} onChange={(v) => set('mode', v)} items={[{ value: 'annual', label: 'Annual (closed-form)' }, { value: 'monthly', label: 'Monthly (granular)' }]} />
              {inputs.mode === 'annual' ? (
                <p className="small muted">Withdrawals at the <b>end</b> of each year; interest = opening corpus × return.</p>
              ) : (
                <>
                  <Field label="Monthly rate">
                    <Seg value={inputs.monthlyRate} onChange={(v) => set('monthlyRate', v)} items={[{ value: 'effective', label: '(1+r)^(1/12) − 1' }, { value: 'nominal', label: 'r ÷ 12' }]} />
                  </Field>
                  <Field label="Withdrawal timing">
                    <Seg value={inputs.timing} onChange={(v) => set('timing', v)} items={[{ value: 'end', label: 'End of month' }, { value: 'start', label: 'Start of month' }]} />
                  </Field>
                  <Field label="Expense increase" hint="Annual step (default) keeps yearly totals equal to the annual model">
                    <Seg value={inputs.expenseStep} onChange={(v) => set('expenseStep', v)} items={[{ value: 'annual', label: 'Every 12 months' }, { value: 'smooth', label: 'Smooth monthly' }]} />
                  </Field>
                </>
              )}
            </div>
          </Card>

          <Card title="Tax assumptions" sub="Simplified — not a calculation of your personal tax liability">
            <div className="stack">
              <select value={inputs.tax.mode} onChange={(e) => setTax({ mode: e.target.value as TaxConfig['mode'] })} aria-label="Tax mode">
                {Object.entries(TAX_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {inputs.tax.mode === 'flat_drag' && (
                <Field label="Tax drag (percentage points)"><PercentInput value={String(inputs.tax.flatDrag)} onChange={(v) => setTax({ flatDrag: Number(v) || 0 })} /></Field>
              )}
              {inputs.tax.mode === 'post_tax' && (
                <Field label="Tax on returns"><PercentInput value={String(inputs.tax.taxRate)} onChange={(v) => setTax({ taxRate: Number(v) || 0 })} /></Field>
              )}
              {inputs.tax.mode === 'asset_class' && <AllocationEditor tax={inputs.tax} onChange={setTax} />}
              <div className="notice">
                <Info size={16} strokeWidth={1.5} />
                <span>
                  Modelled return: <b>{percent(m.modeledReturn, 2)}</b> {m.returnIsPostTax ? `post-tax (gross ${percent(m.grossReturn, 2)})` : 'pre-tax'}.
                </span>
              </div>
            </div>
          </Card>
        </div>

        <div className="stack">
          <Metrics result={result} />
          <Card title="Corpus over time" sub={`Nominal vs real (today's ₹) · ${inputs.mode === 'annual' ? 'annual closed-form' : 'monthly'} model`}>
            <CorpusChart result={result} />
          </Card>
          <Ledger result={result} inputs={inputs} />
        </div>
      </div>
    </>
  );
}

function AllocationEditor({ tax, onChange }: { tax: TaxConfig; onChange: (p: Partial<TaxConfig>) => void }) {
  const total = tax.allocations.reduce((s, a) => s + a.weight, 0);
  const upd = (i: number, k: 'weight' | 'grossReturn' | 'taxRate', v: string) =>
    onChange({ allocations: tax.allocations.map((a, j) => (j === i ? { ...a, [k]: Number(v) || 0 } : a)) });
  return (
    <div>
      <table style={{ fontSize: 12.5 }}>
        <thead>
          <tr><th>Class</th><th className="num">Weight %</th><th className="num">Return %</th><th className="num">Tax %</th></tr>
        </thead>
        <tbody>
          {tax.allocations.map((a, i) => (
            <tr key={a.assetClass}>
              <td style={{ padding: '6px 8px' }}>{a.assetClass}</td>
              {(['weight', 'grossReturn', 'taxRate'] as const).map((k) => (
                <td key={k} style={{ padding: '4px' }}>
                  <input style={{ height: 30, textAlign: 'right' }} inputMode="decimal" value={a[k]} onChange={(e) => upd(i, k, e.target.value)} aria-label={`${a.assetClass} ${k}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {total !== 100 && <p className="small" style={{ color: 'var(--warn-fg)', marginTop: 6 }}>Weights total {total}% — they are normalised to 100%.</p>}
    </div>
  );
}

const Metrics = memo(function Metrics({ result }: { result: WithdrawalResult }) {
  const { money } = useApp();
  const m = result.metrics;
  const items: [string, string, string?][] = [
    ['Initial corpus', money(m.initialCorpus)],
    ['Nominal ending corpus', money(m.nominalEnding)],
    ["Real ending corpus (today's ₹)", money(m.realEnding)],
    ['Year-1 withdrawals', money(m.firstYearWithdrawal), `${money(m.firstYearWithdrawal / 12)}/month`],
    ['Final-year withdrawals', money(m.finalYearWithdrawal)],
    ['Total withdrawals', money(m.totalWithdrawals)],
    ['Interest earned', money(m.totalInterest)],
    ['Expense increase', money(m.expenseIncrease), m.expenseIncreasePct === null ? undefined : `+${m.expenseIncreasePct.toFixed(0)}% vs year 1`],
    ['Peak nominal corpus', money(m.peakCorpus), `Year ${m.peakYear}`],
    ['Crossover year', m.crossoverYear === null ? 'Not reached' : `Year ${m.crossoverYear}`, 'Withdrawals ≥ interest'],
    ['Depletion year', m.depletionYear === null ? 'Not depleted' : `Year ${m.depletionYear}`],
    ['Depletion month', m.depletionMonth === null ? (m.depletionYear === null ? '—' : 'Monthly mode only') : describeMonth(m.depletionMonth)],
  ];
  return (
    <Card
      title="Results"
      actions={m.sustainable ? <Pill tone="pos">Sustainable for the full horizon</Pill> : <Pill tone="neg">Corpus depletes in year {m.depletionYear}</Pill>}
    >
      <div className="metric-list" style={{ margin: '0 -20px -20px' }}>
        {items.map(([k, v, sub]) => (
          <div key={k}>
            <div className="label">{k}</div>
            <div className="v">{v}</div>
            {sub && <div className="small muted">{sub}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
});

const CorpusChart = memo(function CorpusChart({ result }: { result: WithdrawalResult }) {
  const m = result.metrics;
  const markers: Marker[] = [];
  if (m.crossoverYear !== null) markers.push({ x: m.crossoverYear, label: `Crossover Y${m.crossoverYear}`, tone: 'warn' });
  if (m.depletionYear !== null) markers.push({ x: m.depletionYear, label: `Depleted Y${m.depletionYear}`, tone: 'neg' });
  return (
    <TrendChart
      data={result.chart}
      xKey="year"
      xFormatter={(v) => `Y${v}`}
      tipTitle={(v) => `Year ${v}`}
      height={340}
      markers={markers}
      series={[
        { key: 'nominal', label: 'Nominal corpus', colorIndex: 0 },
        { key: 'real', label: "Real corpus (today's ₹)", colorIndex: 1, dashed: true },
      ]}
    />
  );
});

function Ledger({ result, inputs }: { result: WithdrawalResult; inputs: WithdrawalInputs }) {
  const { money } = useApp();
  const [open, setOpen] = useState(true);
  const [monthYear, setMonthYear] = useState<number | null>(null);
  const exportCsv = () =>
    downloadCsv<YearRow>(
      'withdrawal-ledger.csv',
      [
        { header: 'Year', value: (r) => r.year },
        { header: 'Opening corpus', value: (r) => r.opening },
        { header: 'Scheduled withdrawal', value: (r) => r.scheduledWithdrawal },
        { header: 'Actual withdrawal', value: (r) => r.actualWithdrawal },
        { header: 'Expense inflation vs year 1 (%)', value: (r) => r.expenseInflationPct },
        { header: 'YoY expense increase', value: (r) => r.yoyExpenseIncrease },
        { header: 'Interest earned', value: (r) => r.interest },
        { header: 'Net annual change', value: (r) => r.netChange },
        { header: 'Nominal ending corpus', value: (r) => r.ending },
        { header: "Real ending corpus (today's INR)", value: (r) => r.realEnding },
        { header: 'Crossover', value: (r) => (r.isCrossover ? 'yes' : '') },
        { header: 'Depletion', value: (r) => (r.isDepletion ? 'yes' : '') },
      ],
      result.rows,
    );
  return (
    <Card
      flush
      title={
        <button className="btn btn-sm" style={{ border: 0, padding: 0, background: 'none', fontSize: 16, fontWeight: 600 }} onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown {...ICON} /> : <ChevronRight {...ICON} />} Year-by-year ledger
        </button>
      }
      sub={inputs.mode === 'monthly' ? 'Monthly calculations aggregated per year — click a year to inspect its months' : 'Annual closed-form model'}
      actions={
        <div className="row no-print">
          <span className="chip" style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>Crossover</span>
          <span className="chip" style={{ background: 'var(--neg-bg)', color: 'var(--neg-fg)' }}>Depletion</span>
          <button className="btn btn-sm" onClick={exportCsv}><Download size={14} strokeWidth={1.5} /> CSV</button>
        </div>
      }
    >
      {open && (
        <div className="table-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}>
          <table>
            <thead style={{ position: 'sticky', top: 0 }}>
              <tr>
                {['Year', 'Opening', 'Scheduled w/d', 'Actual w/d', 'Expense vs Y1', 'YoY increase', 'Interest', 'Net change', 'Nominal ending', "Real ending (today's ₹)"].map((h, i) => (
                  <th key={h} className={i ? 'num' : ''}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <LedgerRow key={r.year} r={r} money={money} monthly={inputs.mode === 'monthly'} open={monthYear === r.year} onToggle={() => setMonthYear(monthYear === r.year ? null : r.year)} result={result} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function LedgerRow({ r, money, monthly, open, onToggle, result }: { r: YearRow; money: (v: number) => string; monthly: boolean; open: boolean; onToggle: () => void; result: WithdrawalResult }) {
  const cls = r.isDepletion ? 'hl-dep' : r.isCrossover ? 'hl-cross' : '';
  return (
    <>
      <tr className={cls} onClick={monthly ? onToggle : undefined} style={monthly ? { cursor: 'pointer' } : undefined}>
        <td>
          {monthly && (open ? <ChevronDown size={13} /> : <ChevronRight size={13} />)} {r.year}
          {r.isCrossover && <Pill tone="warn">crossover</Pill>} {r.isDepletion && <Pill tone="neg">depleted</Pill>}
        </td>
        <td className="num">{money(r.opening)}</td>
        <td className="num">{money(r.scheduledWithdrawal)}</td>
        <td className="num">{money(r.actualWithdrawal)}</td>
        <td className="num">{r.expenseInflationPct.toFixed(1)}%</td>
        <td className="num">{money(r.yoyExpenseIncrease)}</td>
        <td className="num">{money(r.interest)}</td>
        <td className="num" style={{ color: r.netChange < 0 ? 'var(--neg-fg)' : 'var(--pos-fg)' }}>{money(r.netChange)}</td>
        <td className="num">{money(r.ending)}</td>
        <td className="num">{money(r.realEnding)}</td>
      </tr>
      {open &&
        result.months
          ?.filter((x) => x.year === r.year)
          .map((x) => (
            <tr key={`m${x.month}`} style={{ fontSize: 12.5 }} className="inactive">
              <td style={{ paddingLeft: 32 }}>Month {x.monthInYear}</td>
              <td className="num">{money(x.opening)}</td>
              <td className="num">{money(x.scheduledWithdrawal)}</td>
              <td className="num">{money(x.actualWithdrawal)}</td>
              <td />
              <td />
              <td className="num">{money(x.interest)}</td>
              <td className="num">{money(x.closing - x.opening)}</td>
              <td className="num">{money(x.closing)}</td>
              <td />
            </tr>
          ))}
    </>
  );
}
