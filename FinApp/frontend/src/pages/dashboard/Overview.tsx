import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AllocationDonut, HBarChart, TrendChart } from '../../components/Charts';
import { Async, Card, Kpi, PageHeader, Pill, PositionBadge } from '../../components/ui';
import { simulateAccumulation } from '../../calc/accumulation';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, num, percent, todayISO } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { NetWorthPoint, Position, Snapshot } from '../../lib/types';
import { defaultAccumulation } from '../planning/Accumulation';

const monthLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export function KpiBlock({ p }: { p: Position }) {
  const { money } = useApp();
  const k = p.kpis;
  const missing = (t: { missing: number }) => (t.missing ? <Pill tone="warn">{t.missing} missing</Pill> : null);
  return (
    <div className="kpi-grid">
      <Kpi hero label="Net worth" value={money(k.net_worth)} foot={<>Assets − liabilities</>} />
      <Kpi label="Total assets" value={money(k.total_assets.value)} foot={<>{k.total_assets.count} holdings {missing(k.total_assets)}</>} title="Each asset counted once, whichever registers show it" />
      <Kpi label="Liquid assets" value={money(k.liquid_assets.value)} foot={<>Cash, emergency & liquid {missing(k.liquid_assets)}</>} />
      <Kpi label="Retirement corpus" value={money(k.retirement_corpus.value)} foot={missing(k.retirement_corpus) ?? `${k.retirement_corpus.count} holdings`} />
      <Kpi label="Investment portfolio" value={money(k.investment_portfolio.value)} foot="Market-linked & other investments" />
      <Kpi label="Active fixed deposits" value={money(k.active_fixed_deposits.value)} foot={`${k.active_fixed_deposits.count} deposits`} />
      <Kpi label="Total liabilities" value={money(k.total_liabilities)} />
      <Kpi label="Monthly expenses" value={money(k.monthly_expenses)} foot="Recurring, monthly equivalent" />
      <Kpi label="Annual expenses" value={money(k.annual_expenses)} foot="Excludes one-time items" />
      <Kpi label="Monthly savings" value={money(k.monthly_savings)} foot={k.monthly_income === null ? <Link to="/settings/assumptions">Set household income</Link> : `Income ${money(k.monthly_income)}`} />
      <Kpi label="Savings rate" value={percent(k.savings_rate)} foot={k.emergency_fund_months !== null ? `Emergency fund: ${num(k.emergency_fund_months, 1)} months` : undefined} />
    </div>
  );
}

export default function Overview() {
  const { money, assumption, refLoaded } = useApp();
  const [asOf, setAsOf] = useState('');
  const pos = useAsync(() => api.get<Position>('/dashboard', { as_of: asOf || undefined }), [asOf]);
  const hist = useAsync(() => api.get<{ series: NetWorthPoint[]; snapshots: Snapshot[] }>('/networth/history', { end: asOf || undefined }), [asOf]);

  const corpus = Number(pos.data?.kpis.retirement_corpus.value ?? 0);
  const projection = useMemo(() => {
    if (!refLoaded || !pos.data) return null;
    const inp = defaultAccumulation(assumption, corpus);
    const res = simulateAccumulation(inp);
    return { inp, res, data: [{ age: inp.currentAge, corpus }].concat(res.rows.map((r) => ({ age: r.age, corpus: r.closing }))) };
  }, [refLoaded, pos.data, corpus, assumption]);

  return (
    <>
      <PageHeader title="Financial Overview" sub="All figures are calculated from your records. Projections are shown separately and never mixed with actual values.">
        <label className="small muted" htmlFor="asof">Reporting date</label>
        <input id="asof" type="date" style={{ width: 160 }} max={todayISO()} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        {asOf && <button className="btn" onClick={() => setAsOf('')}>Today</button>}
      </PageHeader>

      <Async state={pos}>
        {(p) => (
          <>
            <div className="section-title" style={{ marginTop: 0 }}>
              <h2>{p.position_type === 'actual' ? 'Current financial position' : `Financial position on ${fmtDate(p.as_of)}`}</h2>
              <PositionBadge type={p.position_type} />
              {p.position_type === 'historical' && <span className="small muted">Reconstructed from valuation history</span>}
            </div>
            <KpiBlock p={p} />
            <div className="grid g3" style={{ marginTop: 16 }}>
              <Card title="Asset allocation by category"><AllocationDonut data={p.allocation.by_category} height={190} /></Card>
              <Card title="By account holder" sub="Joint assets split by ownership share"><AllocationDonut data={p.allocation.by_holder} height={190} /></Card>
              <Card title="Retirement portfolio distribution"><AllocationDonut data={p.allocation.retirement_by_category} height={190} /></Card>
              <Card title="Bank-wise liquid assets"><HBarChart data={p.allocation.bank_wise_liquid} /></Card>
              <Card title="Monthly expense distribution" sub="Recurring, monthly equivalent">
                <AllocationDonut data={p.expense_by_category.map((g) => ({ key: g.key, value: g.monthly }))} height={190} emptyText="No recurring expenses recorded." />
              </Card>
              <Card title="Current vs retirement assets">
                <AllocationDonut data={p.allocation.by_purpose} labelOf={(k) => (k === 'current' ? 'Current' : k === 'retirement' ? 'Retirement' : k)} height={190} />
              </Card>
            </div>
          </>
        )}
      </Async>

      <div className="section-title">
        <h2>History</h2>
        <PositionBadge type="historical" />
      </div>
      <div className="grid g2">
        <Card title="Net-worth trend" sub="Month-end, reconstructed from valuation history">
          <Async state={hist}>
            {(h) => <TrendChart data={h.series.map((x) => ({ date: x.date, net: Number(x.net_worth) }))} xKey="date" xFormatter={monthLabel} tipTitle={fmtDate} series={[{ key: 'net', label: 'Net worth' }]} area height={260} />}
          </Async>
        </Card>
        <Card title="Historical asset growth" sub="Current vs retirement assets">
          <Async state={hist}>
            {(h) => (
              <TrendChart
                data={h.series.map((x) => ({ date: x.date, current: Number(x.current_assets), retirement: Number(x.retirement_assets) }))}
                xKey="date"
                xFormatter={monthLabel}
                tipTitle={fmtDate}
                series={[{ key: 'retirement', label: 'Retirement', colorIndex: 0 }, { key: 'current', label: 'Current', colorIndex: 2 }]}
                height={260}
              />
            )}
          </Async>
        </Card>
      </div>

      <div className="section-title">
        <h2>Projection</h2>
        <PositionBadge type="projected" />
        <span className="small muted">Uses your Financial Assumptions; hypothetical, not a guarantee.</span>
      </div>
      <Card
        title="Retirement corpus projection"
        sub={projection ? `From today's retirement corpus at ${projection.inp.annualReturn}% p.a. with ${money(projection.inp.streams[0].amount)}/month SIP (+${projection.inp.streams[0].annualIncrease}%/yr)` : undefined}
        actions={<Link className="btn btn-sm" to="/planning/accumulation">Open planner</Link>}
      >
        {projection && (
          <>
            <div className="row wrap" style={{ marginBottom: 8 }}>
              <Pill tone="brand">At age {projection.inp.retirementAge}: {money(projection.res.corpusAtRetirement)}</Pill>
              <Pill tone="info">In today's ₹: {money(projection.res.realCorpusAtRetirement)}</Pill>
            </div>
            <TrendChart data={projection.data} xKey="age" tipTitle={(v) => `Age ${v}`} series={[{ key: 'corpus', label: 'Projected corpus' }]} area height={260} />
          </>
        )}
      </Card>
    </>
  );
}
