import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { AllocationDonut, HBarChart } from '../../components/Charts';
import { AssetTable, liquidityPill } from '../../components/AssetTable';
import { AssetFormDrawer, HistoryDrawer, PersonSelect } from '../../components/forms';
import { Async, Card, ICON, Kpi, PageHeader, Pill, SearchBox, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { label, num } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Asset, Group, TotalS } from '../../lib/types';

interface CurrentSummary {
  total_current_assets: TotalS;
  total_liquid_assets: TotalS;
  total_bank_balance: TotalS;
  by_bank: Group[];
  by_holder: Group[];
  by_liquidity: Record<string, TotalS>;
  emergency_fund: TotalS;
  emergency_fund_months: string | null;
  emergency_fund_target_months: string | null;
  emergency_fund_target: string | null;
}

export default function CurrentAssets() {
  const { money } = useApp();
  const [tab, setTab] = useState<'bank' | 'other'>('bank');
  const [q, setQ] = useState('');
  const [holder, setHolder] = useState<number | null>(null);
  const [cls, setCls] = useState('');
  const [bank, setBank] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<Asset | null | 'new'>(null);
  const [history, setHistory] = useState<Asset | null>(null);

  const kind = tab === 'bank' ? 'bank_account' : 'investment';
  const list = useAsync(() => api.get<Asset[]>('/assets', { kind, include_closed: showClosed, purpose: tab === 'other' ? 'current' : undefined }), [kind, showClosed]);
  const summary = useAsync(() => api.get<CurrentSummary>('/assets/summary/current'), []);
  const reload = () => {
    list.reload();
    summary.reload();
  };

  const rows = useMemo(() => {
    const n = q.toLowerCase();
    return (list.data ?? []).filter(
      (a) =>
        (!n || `${a.description} ${a.institution?.name ?? ''} ${a.branch ?? ''} ${a.notes ?? ''}`.toLowerCase().includes(n)) &&
        (!holder || a.account_holder?.id === holder || a.ownership.some((o) => o.person_id === holder)) &&
        (!cls || a.liquidity_type === cls) &&
        (!bank || a.institution?.name === bank),
    );
  }, [list.data, q, holder, cls, bank]);
  const banks = [...new Set((list.data ?? []).map((a) => a.institution?.name).filter(Boolean))] as string[];

  return (
    <>
      <PageHeader title="Current Assets & Bank Accounts" sub="Liquid assets, bank balances and other current (non-retirement) holdings.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus {...ICON} /> {tab === 'bank' ? 'Add account' : 'Add asset'}
        </button>
      </PageHeader>

      <Async state={summary}>
        {(s) => (
          <div className="kpi-grid" style={{ marginBottom: 16 }}>
            <Kpi label="Total liquid assets" value={money(s.total_liquid_assets.value)} foot={`${s.total_liquid_assets.count} accounts · cash, emergency & liquid`} />
            <Kpi label="Bank & cash balances" value={money(s.total_bank_balance.value)} foot={s.total_bank_balance.missing ? <Pill tone="warn">{s.total_bank_balance.missing} missing</Pill> : 'All balances recorded'} />
            <Kpi
              label="Emergency fund"
              value={money(s.emergency_fund.value)}
              foot={
                s.emergency_fund_months !== null ? (
                  <>
                    <span>{num(s.emergency_fund_months, 1)} months of expenses</span>
                    {s.emergency_fund_target_months && (
                      <Pill tone={Number(s.emergency_fund_months) >= Number(s.emergency_fund_target_months) ? 'pos' : 'warn'}>
                        target {s.emergency_fund_target_months} mo
                      </Pill>
                    )}
                  </>
                ) : (
                  'Add expenses to see coverage'
                )
              }
            />
            <Kpi label="All current assets" value={money(s.total_current_assets.value)} foot="Includes FDs & current investments" />
          </div>
        )}
      </Async>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2.2fr) minmax(280px, 1fr)', alignItems: 'start' }}>
        <Card flush>
          <div style={{ padding: '6px 20px 0' }}>
            <Tabs
              value={tab}
              onChange={(v) => setTab(v)}
              items={[
                { value: 'bank', label: 'Bank & cash accounts' },
                { value: 'other', label: 'Other current investments' },
              ]}
            />
            <div className="toolbar">
              <SearchBox value={q} onChange={setQ} />
              <div style={{ width: 170 }}>
                <PersonSelect value={holder} onChange={setHolder} placeholder="All holders" />
              </div>
              {tab === 'bank' && (
                <select value={bank} onChange={(e) => setBank(e.target.value)} aria-label="Bank">
                  <option value="">All banks</option>
                  {banks.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              )}
              <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classification">
                <option value="">All classifications</option>
                {['liquid', 'emergency_fund', 'cash', 'illiquid'].map((c) => (
                  <option key={c} value={c}>{label(c)}</option>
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
                valueHeader={tab === 'bank' ? 'Balance' : 'Current value'}
                extraColumns={[
                  {
                    key: 'class',
                    header: 'Class',
                    render: (a) => (
                      <>
                        {liquidityPill(a)} {a.purpose === 'retirement' && <Pill tone="brand">Retirement</Pill>}
                      </>
                    ),
                  },
                ]}
              />
            )}
          </Async>
        </Card>
        <div className="stack">
          <Card title="Bank-wise balances" sub="Active bank & cash accounts">
            <Async state={summary}>{(s) => <HBarChart data={s.by_bank} />}</Async>
          </Card>
          <Card title="Liquid assets by account holder" sub="Joint accounts split by ownership share">
            <Async state={summary}>{(s) => <AllocationDonut data={s.by_holder} height={180} />}</Async>
          </Card>
        </div>
      </div>

      {editing && (
        <AssetFormDrawer
          asset={editing === 'new' ? null : editing}
          variant={tab === 'bank' ? 'bank' : 'investment'}
          title={editing === 'new' ? (tab === 'bank' ? 'Add bank / cash account' : 'Add current investment') : `Edit · ${editing.description}`}
          categoryTypes={tab === 'bank' ? ['bank'] : ['investment', 'other', 'bank']}
          defaults={tab === 'bank' ? { asset_kind: 'bank_account', liquidity_type: 'liquid' } : { asset_kind: 'investment', liquidity_type: 'illiquid' }}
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
