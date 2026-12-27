import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { AllocationDonut, HBarChart } from '../../components/Charts';
import { AssetTable } from '../../components/AssetTable';
import { DataTable } from '../../components/DataTable';
import { AssetFormDrawer, HistoryDrawer, PersonSelect } from '../../components/forms';
import { Async, Card, ICON, Kpi, PageHeader, Pill, SearchBox } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, label, percent } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Asset, Group, TotalS } from '../../lib/types';

interface RetSummary {
  total_corpus: TotalS;
  by_category: Group[];
  by_holder: Group[];
  by_asset_class: Group[];
  by_kind: Group[];
  maturing_within_year: { id: number; description: string; maturity_date: string; value: string | null; days: number }[];
}

export default function Retirement() {
  const { money, assetCategories } = useApp();
  const [q, setQ] = useState('');
  const [holder, setHolder] = useState<number | null>(null);
  const [cat, setCat] = useState<number | ''>('');
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<Asset | null | 'new'>(null);
  const [history, setHistory] = useState<Asset | null>(null);
  const list = useAsync(() => api.get<Asset[]>('/assets', { purpose: 'retirement', include_closed: showClosed }), [showClosed]);
  const summary = useAsync(() => api.get<RetSummary>('/assets/summary/retirement'), []);
  const reload = () => {
    list.reload();
    summary.reload();
  };
  const total = Number(summary.data?.total_corpus.value ?? 0);

  const rows = useMemo(() => {
    const n = q.toLowerCase();
    return (list.data ?? []).filter(
      (a) =>
        (!n || `${a.description} ${a.institution?.name ?? ''} ${a.category?.name ?? ''} ${a.notes ?? ''}`.toLowerCase().includes(n)) &&
        (!holder || a.account_holder?.id === holder || a.ownership.some((o) => o.person_id === holder)) &&
        (!cat || a.category?.id === cat),
    );
  }, [list.data, q, holder, cat]);

  return (
    <>
      <PageHeader title="Retirement Portfolio" sub="Primary register for retirement corpus valuation. FDs and accounts earmarked for retirement appear here once — they are never double counted.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus {...ICON} /> Add investment
        </button>
      </PageHeader>

      <Async state={summary}>
        {(s) => (
          <div className="kpi-grid" style={{ marginBottom: 16 }}>
            <Kpi hero label="Total retirement corpus" value={money(s.total_corpus.value)} foot={<>{s.total_corpus.count} holdings{s.total_corpus.missing > 0 && <Pill tone="warn">{s.total_corpus.missing} missing values</Pill>}</>} />
            <Kpi label="Largest category" value={s.by_category[0]?.key ?? '—'} foot={s.by_category[0] ? `${money(s.by_category[0].value)} · ${percent(s.by_category[0].percent)}` : undefined} />
            <Kpi label="Equity share" value={percent(s.by_asset_class.find((g) => g.key === 'equity')?.percent ?? 0)} foot="By category asset class" />
            <Kpi label="Maturing in 12 months" value={String(s.maturing_within_year.length)} foot={s.maturing_within_year[0] ? `Next: ${s.maturing_within_year[0].description}` : 'Nothing due'} />
          </div>
        )}
      </Async>

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="By investment category">
          <Async state={summary}>{(s) => <AllocationDonut data={s.by_category} height={190} />}</Async>
        </Card>
        <Card title="By account holder" sub="Joint holdings split by share">
          <Async state={summary}>{(s) => <AllocationDonut data={s.by_holder} height={190} />}</Async>
        </Card>
        <Card title="By asset class">
          <Async state={summary}>{(s) => <HBarChart data={s.by_asset_class} labelOf={label} />}</Async>
        </Card>
      </div>

      <Card flush title="Register" sub="Allocation % is of the counted retirement corpus">
        <div style={{ padding: '0 20px' }}>
          <div className="toolbar">
            <SearchBox value={q} onChange={setQ} />
            <div style={{ width: 170 }}>
              <PersonSelect value={holder} onChange={setHolder} placeholder="All holders" />
            </div>
            <select value={cat} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : '')} aria-label="Category">
              <option value="">All categories</option>
              {assetCategories.filter((c) => c.category_type !== 'bank').map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <label className="check">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed
            </label>
          </div>
        </div>
        <Async state={list}>
          {() => (
            <AssetTable
              rows={rows}
              onEdit={(a) => setEditing(a)}
              onHistory={setHistory}
              onChanged={reload}
              valueHeader="Current value"
              readOnly={(a) =>
                a.asset_kind === 'fixed_deposit' ? (
                  <Link className="btn btn-sm" to="/assets/fixed-deposits">FD module</Link>
                ) : null
              }
              extraColumns={[
                {
                  key: 'pct',
                  header: 'Alloc.',
                  align: 'right',
                  sortValue: (a) => Number(a.current_value ?? 0),
                  render: (a) => (a.counted && a.current_value !== null && total ? percent((Number(a.current_value) / total) * 100) : '—'),
                },
                { key: 'maturity', header: 'Maturity', sortValue: (a) => a.maturity_date ?? '', render: (a) => fmtDate(a.maturity_date) },
              ]}
            />
          )}
        </Async>
      </Card>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <Card flush title="Category grouping">
          <Async state={summary}>
            {(s) => (
              <DataTable
                rows={s.by_category}
                rowKey={(g) => g.key}
                footer
                columns={[
                  { key: 'k', header: 'Category', render: (g) => g.key, footer: 'Total' },
                  { key: 'n', header: 'Holdings', align: 'right', render: (g) => g.count },
                  { key: 'v', header: 'Value', align: 'right', render: (g) => money(g.value), footer: money(s.total_corpus.value) },
                  { key: 'p', header: 'Share', align: 'right', render: (g) => percent(g.percent), footer: '100%' },
                ]}
              />
            )}
          </Async>
        </Card>
        <Card flush title="Maturity tracker" sub="Retirement holdings maturing in the next 12 months">
          <Async state={summary}>
            {(s) => (
              <DataTable
                rows={s.maturing_within_year}
                rowKey={(m) => m.id}
                empty="No maturities in the next 12 months."
                columns={[
                  { key: 'd', header: 'Holding', render: (m) => m.description },
                  { key: 'm', header: 'Matures', render: (m) => fmtDate(m.maturity_date) },
                  { key: 'days', header: 'In', align: 'right', render: (m) => <Pill tone={m.days <= 30 ? 'warn' : 'info'}>{m.days} days</Pill> },
                  { key: 'v', header: 'Value', align: 'right', render: (m) => money(m.value) },
                ]}
              />
            )}
          </Async>
        </Card>
      </div>

      {editing && (
        <AssetFormDrawer
          asset={editing === 'new' ? null : editing}
          variant="retirement"
          title={editing === 'new' ? 'Add retirement investment' : `Edit · ${editing.description}`}
          categoryTypes={editing !== 'new' && editing.asset_kind === 'bank_account' ? ['bank', 'investment'] : ['investment', 'other']}
          defaults={{ asset_kind: 'investment', purpose: 'retirement', liquidity_type: 'illiquid' }}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {history && <HistoryDrawer asset={history} onClose={() => setHistory(null)} onChanged={reload} />}
    </>
  );
}
