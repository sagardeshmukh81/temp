import { useMemo } from 'react';
import { AllocationDonut, HBarChart, StackedBars } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Async, Card, Kpi, PageHeader, PositionBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, label, percent } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Asset, Position } from '../../lib/types';

export default function PortfolioAnalytics() {
  const { money } = useApp();
  const pos = useAsync(() => api.get<Position>('/dashboard'), []);
  const assets = useAsync(() => api.get<Asset[]>('/assets'), []);
  const fds = useAsync(() => api.get<{ by_institution: { key: string; principal: string }[] }>('/fixed-deposits/summary'), []);

  const counted = useMemo(() => (assets.data ?? []).filter((a) => a.counted && a.current_value !== null), [assets.data]);
  const total = counted.reduce((s, a) => s + Number(a.current_value), 0);
  const top = [...counted].sort((a, b) => Number(b.current_value) - Number(a.current_value)).slice(0, 10);
  const top5Share = total ? (top.slice(0, 5).reduce((s, a) => s + Number(a.current_value), 0) / total) * 100 : null;

  const maturity = useMemo(() => {
    const thisYear = new Date().getFullYear();
    const buckets = Array.from({ length: 6 }, (_, i) => ({ year: String(thisYear + i), fixed_deposit: 0, other: 0 }));
    counted.forEach((a) => {
      if (!a.maturity_date) return;
      const y = Number(a.maturity_date.slice(0, 4)) - thisYear;
      if (y < 0 || y > 5) return;
      const v = Number(a.fixed_deposit?.expected_maturity_amount ?? a.current_value);
      if (a.asset_kind === 'fixed_deposit') buckets[y].fixed_deposit += v;
      else buckets[y].other += v;
    });
    return buckets;
  }, [counted]);

  return (
    <>
      <PageHeader title="Portfolio Analytics" sub="Concentration, diversification and maturity profile of your counted assets.">
        <PositionBadge type="actual" />
      </PageHeader>
      <Async state={pos}>
        {(p) => (
          <>
            <div className="kpi-grid" style={{ marginBottom: 16 }}>
              <Kpi label="Counted holdings" value={String(p.kpis.total_assets.count)} foot={`${p.kpis.total_assets.missing} with missing values`} />
              <Kpi label="Top-5 concentration" value={percent(top5Share)} foot="Share of total assets in the 5 largest holdings" />
              <Kpi label="Equity exposure" value={percent(p.allocation.by_asset_class.find((g) => g.key === 'equity')?.percent ?? 0)} />
              <Kpi label="Liquid share" value={percent(total ? (Number(p.kpis.liquid_assets.value) / total) * 100 : null)} />
            </div>
            <div className="grid g3">
              <Card title="Asset-class mix"><AllocationDonut data={p.allocation.by_asset_class} labelOf={label} height={190} /></Card>
              <Card title="Account-holder allocation"><AllocationDonut data={p.allocation.by_holder} height={190} /></Card>
              <Card title="Liquidity profile"><AllocationDonut data={p.allocation.by_liquidity} labelOf={label} height={190} /></Card>
              <Card title="Retirement portfolio distribution"><HBarChart data={p.allocation.retirement_by_category} /></Card>
              <Card title="FD distribution by bank" sub="Active principal">
                <Async state={fds}>{(f) => <HBarChart data={f.by_institution.map((g) => ({ key: g.key, value: g.principal }))} />}</Async>
              </Card>
              <Card title="Maturity ladder" sub="Expected amounts maturing per calendar year">
                <StackedBars data={maturity} xKey="year" height={230} series={[{ key: 'fixed_deposit', label: 'Fixed deposits', colorIndex: 0 }, { key: 'other', label: 'Other investments', colorIndex: 1 }]} />
              </Card>
            </div>
          </>
        )}
      </Async>
      <div style={{ marginTop: 16 }}>
        <Card flush title="Largest holdings">
          <Async state={assets}>
            {() => (
              <DataTable
                rows={top}
                rowKey={(a) => a.id}
                columns={[
                  { key: 'd', header: 'Holding', render: (a) => (<><b>{a.description}</b><span className="sub">{a.category?.name ?? '—'} · {a.institution?.name ?? '—'}</span></>) },
                  { key: 'p', header: 'Purpose', render: (a) => label(a.purpose) },
                  { key: 'h', header: 'Holder', render: (a) => a.account_holder?.name ?? '—' },
                  { key: 'm', header: 'Maturity', render: (a) => fmtDate(a.maturity_date) },
                  { key: 'v', header: 'Value', align: 'right', render: (a) => money(a.current_value) },
                  { key: 's', header: 'Share', align: 'right', render: (a) => percent(total ? (Number(a.current_value) / total) * 100 : null) },
                ]}
              />
            )}
          </Async>
        </Card>
      </div>
    </>
  );
}
