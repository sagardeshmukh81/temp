import { useEffect, useMemo, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { TrendChart } from '../../components/Charts';
import { Card, PageHeader, Pill, PositionBadge, Seg } from '../../components/ui';
import { simulateWithdrawal, type WithdrawalInputs } from '../../calc/withdrawal';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { downloadCsv } from '../../lib/csv';
import { useAsync } from '../../lib/hooks';
import { TAX_MODE_LABEL, defaultInputs, scenarioToInputs } from '../../lib/scenarios';
import type { Scenario } from '../../lib/types';

interface Row {
  id: string;
  name: string;
  inputs: WithdrawalInputs;
}
const MAX = 8;

export default function Compare() {
  const { assumption, refLoaded, money, toast } = useApp();
  const saved = useAsync(() => api.get<Scenario[]>('/scenarios', { scenario_type: 'withdrawal' }), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [view, setView] = useState<'nominal' | 'real'>('nominal');

  useEffect(() => {
    if (!refLoaded || !saved.data || rows.length) return;
    const base = defaultInputs(assumption);
    setRows(saved.data.slice(0, 3).map((s) => ({ id: `s${s.id}`, name: s.name, inputs: scenarioToInputs(s, base) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refLoaded, saved.data]);

  const results = useMemo(() => rows.map((r) => ({ ...r, res: simulateWithdrawal(r.inputs) })), [rows]);
  const maxYears = Math.max(0, ...rows.map((r) => r.inputs.years));
  const chart = useMemo(
    () =>
      Array.from({ length: maxYears + 1 }, (_, y) => {
        const p: Record<string, number | null> = { year: y };
        results.forEach((r) => {
          const pt = r.res.chart[y];
          p[r.id] = pt ? (view === 'nominal' ? pt.nominal : pt.real) : null;
        });
        return p;
      }),
    [results, maxYears, view],
  );

  const add = (s?: Scenario) => {
    if (rows.length >= MAX) return toast(`Compare up to ${MAX} scenarios at once`, 'info');
    const base = defaultInputs(assumption);
    setRows((r) => [...r, s ? { id: `s${s.id}-${Date.now()}`, name: s.name, inputs: scenarioToInputs(s, base) } : { id: `a${Date.now()}`, name: `Variant ${r.length + 1}`, inputs: base }]);
  };
  const upd = (id: string, patch: Partial<WithdrawalInputs>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, inputs: { ...r.inputs, ...patch } } : r)));
  const numIn = (r: Row, k: 'initialCorpus' | 'monthlyExpense' | 'annualReturn' | 'inflation' | 'years', w = 110) => (
    <input style={{ width: w, height: 30, textAlign: 'right' }} inputMode="decimal" value={r.inputs[k]} aria-label={k} onChange={(e) => upd(r.id, { [k]: Number(e.target.value) || 0 } as Partial<WithdrawalInputs>)} />
  );

  const exportCsv = () =>
    downloadCsv(
      'scenario-comparison.csv',
      [
        { header: 'Scenario', value: (r: (typeof results)[number]) => r.name },
        { header: 'Starting corpus', value: (r) => r.inputs.initialCorpus },
        { header: 'Monthly expense', value: (r) => r.inputs.monthlyExpense },
        { header: 'Return %', value: (r) => r.inputs.annualReturn },
        { header: 'Modelled return %', value: (r) => r.res.metrics.modeledReturn },
        { header: 'Inflation %', value: (r) => r.inputs.inflation },
        { header: 'Years', value: (r) => r.inputs.years },
        { header: 'Tax mode', value: (r) => r.inputs.tax.mode },
        { header: 'Ending corpus', value: (r) => r.res.metrics.nominalEnding },
        { header: 'Real ending corpus', value: (r) => r.res.metrics.realEnding },
        { header: 'Total withdrawals', value: (r) => r.res.metrics.totalWithdrawals },
        { header: 'Crossover year', value: (r) => r.res.metrics.crossoverYear ?? '' },
        { header: 'Depletion year', value: (r) => r.res.metrics.depletionYear ?? '' },
        { header: 'Sustainable', value: (r) => (r.res.metrics.sustainable ? 'yes' : 'no') },
      ],
      results,
    );

  return (
    <>
      <PageHeader title="Scenario Comparison" sub="Compare corpus, withdrawal, inflation, return, duration and tax assumptions side by side. Records are never modified.">
        <PositionBadge type="projected" />
        <select style={{ width: 220 }} value="" onChange={(e) => add(saved.data?.find((s) => String(s.id) === e.target.value))} aria-label="Add saved scenario">
          <option value="">Add saved scenario…</option>
          {(saved.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button className="btn" onClick={() => add()}><Plus size={15} strokeWidth={1.5} /> Ad-hoc variant</button>
        <button className="btn" onClick={exportCsv} disabled={!rows.length}><Download size={15} strokeWidth={1.5} /> CSV</button>
      </PageHeader>

      <div className="stack">
      <Card title="Corpus trajectories" actions={<Seg value={view} onChange={setView} items={[{ value: 'nominal', label: 'Nominal' }, { value: 'real', label: "Real (today's ₹)" }]} />}>
        <TrendChart data={chart} xKey="year" xFormatter={(v) => `Y${v}`} tipTitle={(v) => `Year ${v}`} height={340} series={results.map((r, i) => ({ key: r.id, label: r.name, colorIndex: i }))} />
      </Card>

      <Card flush title="Comparison" sub="Edit any assumption inline — results update instantly">
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table>
            <thead>
              <tr>
                <th>Scenario</th><th className="num">Corpus ₹</th><th className="num">Expense ₹/mo</th><th className="num">Return %</th><th className="num">Inflation %</th><th className="num">Years</th>
                <th>Model / tax</th><th className="num">Ending corpus</th><th className="num">Real ending</th><th className="num">Total withdrawals</th><th className="num">Crossover</th><th className="num">Depletion</th><th>Status</th><th />
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id}>
                  <td><input style={{ width: 170, height: 30, fontWeight: 600 }} value={r.name} aria-label="Scenario name" onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)))} /></td>
                  <td className="num">{numIn(r, 'initialCorpus', 120)}</td>
                  <td className="num">{numIn(r, 'monthlyExpense', 100)}</td>
                  <td className="num">{numIn(r, 'annualReturn', 64)}</td>
                  <td className="num">{numIn(r, 'inflation', 64)}</td>
                  <td className="num">{numIn(r, 'years', 56)}</td>
                  <td>
                    <select style={{ height: 30, width: 110 }} value={r.inputs.mode} onChange={(e) => upd(r.id, { mode: e.target.value as WithdrawalInputs['mode'] })} aria-label="Model">
                      <option value="annual">Annual</option><option value="monthly">Monthly</option>
                    </select>
                    <select style={{ height: 30, width: 150, marginTop: 4 }} value={r.inputs.tax.mode} onChange={(e) => upd(r.id, { tax: { ...r.inputs.tax, mode: e.target.value as WithdrawalInputs['tax']['mode'] } })} aria-label="Tax">
                      {Object.entries(TAX_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td className="num">{money(r.res.metrics.nominalEnding)}</td>
                  <td className="num">{money(r.res.metrics.realEnding)}</td>
                  <td className="num">{money(r.res.metrics.totalWithdrawals)}</td>
                  <td className="num">{r.res.metrics.crossoverYear ?? '—'}</td>
                  <td className="num">{r.res.metrics.depletionYear ?? '—'}</td>
                  <td>{r.res.metrics.sustainable ? <Pill tone="pos">Sustainable</Pill> : <Pill tone="neg">Depletes Y{r.res.metrics.depletionYear}</Pill>}</td>
                  <td><button className="icon-btn ghost danger" aria-label="Remove" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}><Trash2 size={15} strokeWidth={1.5} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      </div>
    </>
  );
}
