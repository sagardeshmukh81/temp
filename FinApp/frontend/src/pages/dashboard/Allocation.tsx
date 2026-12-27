import { useState } from 'react';
import { AllocationDonut, HBarChart } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Async, Card, PageHeader, PositionBadge, Seg } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { label, percent, todayISO } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Group, Position } from '../../lib/types';

type Dim = 'by_category' | 'by_asset_class' | 'by_holder' | 'by_purpose' | 'by_liquidity' | 'by_kind';
const DIMS: { value: Dim; label: string }[] = [
  { value: 'by_category', label: 'Category' },
  { value: 'by_asset_class', label: 'Asset class' },
  { value: 'by_holder', label: 'Account holder' },
  { value: 'by_purpose', label: 'Purpose' },
  { value: 'by_liquidity', label: 'Liquidity' },
  { value: 'by_kind', label: 'Asset type' },
];

export default function Allocation() {
  const { money } = useApp();
  const [dim, setDim] = useState<Dim>('by_category');
  const [asOf, setAsOf] = useState('');
  const pos = useAsync(() => api.get<Position>('/dashboard', { as_of: asOf || undefined }), [asOf]);
  const nice = dim === 'by_category' || dim === 'by_holder' ? undefined : label;
  return (
    <>
      <PageHeader title="Asset Allocation" sub="How your counted assets are distributed. Joint assets are split by ownership share in the holder view.">
        <input type="date" style={{ width: 160 }} max={todayISO()} value={asOf} onChange={(e) => setAsOf(e.target.value)} aria-label="Reporting date" />
        {asOf && <button className="btn" onClick={() => setAsOf('')}>Today</button>}
      </PageHeader>
      <div className="row wrap" style={{ marginBottom: 16 }}>
        <Seg value={dim} onChange={setDim} items={DIMS} ariaLabel="Allocation dimension" />
        {pos.data && <PositionBadge type={pos.data.position_type} />}
      </div>
      <Async state={pos}>
        {(p) => {
          const rows: Group[] = p.allocation[dim];
          return (
            <div className="grid g2">
              <Card title={`Allocation by ${DIMS.find((d) => d.value === dim)!.label.toLowerCase()}`}>
                <AllocationDonut data={rows} labelOf={nice} height={240} />
              </Card>
              <Card title="Relative size"><HBarChart data={rows} labelOf={nice} /></Card>
              <Card flush title="Table view" className="full">
                <DataTable
                  rows={rows}
                  rowKey={(g) => g.key}
                  footer
                  columns={[
                    { key: 'k', header: 'Group', render: (g) => (nice ? nice(g.key) : g.key), footer: 'Total' },
                    { key: 'c', header: 'Holdings', align: 'right', render: (g) => g.count },
                    { key: 'm', header: 'Missing values', align: 'right', render: (g) => g.missing || '—' },
                    { key: 'v', header: 'Value', align: 'right', render: (g) => money(g.value), footer: money(p.kpis.total_assets.value) },
                    { key: 'p', header: 'Share', align: 'right', render: (g) => percent(g.percent) },
                  ]}
                />
              </Card>
            </div>
          );
        }}
      </Async>
    </>
  );
}
