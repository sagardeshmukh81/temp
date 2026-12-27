import { Link } from 'react-router-dom';
import { HBarChart, TrendChart } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Async, Card, Kpi, PageHeader, PositionBadge, TrendPill } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, label } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { NetWorthPoint, Position, Snapshot } from '../../lib/types';

const monthLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export default function NetWorth() {
  const { money } = useApp();
  const pos = useAsync(() => api.get<Position>('/dashboard'), []);
  const hist = useAsync(() => api.get<{ series: NetWorthPoint[]; snapshots: Snapshot[] }>('/networth/history'), []);

  const change = (months: number) => {
    const s = hist.data?.series;
    if (!s || s.length < 2) return null;
    const last = Number(s[s.length - 1].net_worth);
    const prev = s[Math.max(0, s.length - 1 - months)];
    const p = Number(prev.net_worth);
    return p ? ((last - p) / Math.abs(p)) * 100 : null;
  };

  return (
    <>
      <PageHeader title="Net Worth" sub="Net worth = total assets (each counted once) − total liabilities.">
        <PositionBadge type="actual" />
        <Link className="btn" to="/analytics/net-worth">Full history & snapshots</Link>
      </PageHeader>
      <Async state={pos}>
        {(p) => (
          <>
            <div className="kpi-grid" style={{ marginBottom: 16 }}>
              <Kpi hero label="Net worth" value={money(p.kpis.net_worth)} foot={<><TrendPill value={change(12)} /> <span>vs 12 months ago</span></>} />
              <Kpi label="Total assets" value={money(p.kpis.total_assets.value)} />
              <Kpi label="Total liabilities" value={money(p.kpis.total_liabilities)} />
              <Kpi label="Current assets" value={money(p.kpis.current_assets.value)} foot="Not earmarked for retirement" />
              <Kpi label="Retirement assets" value={money(p.kpis.retirement_corpus.value)} />
            </div>
            <div className="grid g2">
              <Card title="Composition by asset type"><HBarChart data={p.allocation.by_kind} labelOf={label} /></Card>
              <Card flush title="How net worth is built" sub="Traceable breakdown of the headline figure">
                <DataTable
                  rows={[
                    ...p.allocation.by_kind.map((g) => ({ k: label(g.key), v: g.value, note: `${g.count} holdings${g.missing ? `, ${g.missing} missing` : ''}` })),
                    { k: 'Less: liabilities', v: String(-Number(p.kpis.total_liabilities) || 0), note: 'Outstanding balances' },
                  ]}
                  rowKey={(r) => r.k}
                  footer
                  columns={[
                    { key: 'k', header: 'Component', render: (r) => r.k, footer: 'Net worth' },
                    { key: 'n', header: 'Detail', render: (r) => <span className="muted">{r.note}</span> },
                    { key: 'v', header: 'Amount', align: 'right', render: (r) => money(r.v), footer: money(p.kpis.net_worth) },
                  ]}
                />
              </Card>
            </div>
          </>
        )}
      </Async>
      <div style={{ marginTop: 16 }}>
      <Card title="Net-worth trend" sub="Month-end values reconstructed from valuation history">
        <Async state={hist}>
          {(h) => (
            <TrendChart
              data={h.series.map((x) => ({ date: x.date, assets: Number(x.total_assets), liabilities: Number(x.total_liabilities), net: Number(x.net_worth) }))}
              xKey="date"
              xFormatter={monthLabel}
              tipTitle={fmtDate}
              height={320}
              series={[{ key: 'net', label: 'Net worth', colorIndex: 0 }, { key: 'assets', label: 'Total assets', colorIndex: 2 }, { key: 'liabilities', label: 'Liabilities', colorIndex: 7 }]}
            />
          )}
        </Async>
      </Card>
      </div>
    </>
  );
}
