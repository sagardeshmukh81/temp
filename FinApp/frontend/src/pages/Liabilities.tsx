import { useState } from 'react';
import { Archive, History, Pencil, Plus } from 'lucide-react';
import { TrendChart } from '../components/Charts';
import { DataTable } from '../components/DataTable';
import { InstitutionInput, PersonSelect } from '../components/forms';
import { Async, Card, Drawer, Field, ICON, Kpi, MoneyInput, PageHeader, PercentInput, Pill } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { fmtDate, todayISO } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { sumStr } from '../lib/money';
import type { Liability } from '../lib/types';

const IC = { size: 15, strokeWidth: 1.5 };

export default function Liabilities() {
  const { money, confirm, toast } = useApp();
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<Liability | null | 'new'>(null);
  const [hist, setHist] = useState<Liability | null>(null);
  const list = useAsync(() => api.get<Liability[]>('/liabilities', { include_closed: showClosed }), [showClosed]);
  const active = (list.data ?? []).filter((l) => l.active);
  const out = sumStr(active.map((l) => l.outstanding_amount));
  const emi = sumStr(active.map((l) => l.emi_amount));

  const close = async (l: Liability) => {
    if (!(await confirm({ title: 'Mark as closed?', message: 'The liability leaves current totals; its balance history is kept.', confirmLabel: 'Close' }))) return;
    await api.del(`/liabilities/${l.id}`).then(() => toast('Liability closed'), (e) => toast(e.message, 'error'));
    list.reload();
  };

  return (
    <>
      <PageHeader title="Liabilities" sub="Loans and other debts. Outstanding balances reduce net worth; each balance update is kept as history.">
        <label className="check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label>
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus {...ICON} /> Add liability</button>
      </PageHeader>
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <Kpi label="Total outstanding" value={money(out.total)} foot={`${active.length} active`} />
        <Kpi label="Monthly EMIs" value={money(emi.total)} foot={emi.missing ? `${emi.missing} without EMI` : undefined} />
      </div>
      <Card flush>
        <Async state={list}>
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(l) => l.id}
              rowClass={(l) => (l.active ? '' : 'inactive')}
              empty="No liabilities recorded. This module is ready for loans when you need it."
              columns={[
                { key: 'd', header: 'Description', render: (l) => (<><b>{l.description}</b><span className="sub">{l.liability_type}{l.institution ? ` · ${l.institution.name}` : ''}</span></>) },
                { key: 'b', header: 'Borrower', render: (l) => l.borrower?.name ?? '—' },
                { key: 'r', header: 'Rate', align: 'right', render: (l) => (l.interest_rate ? `${Number(l.interest_rate)}%` : '—') },
                { key: 'e', header: 'EMI', align: 'right', render: (l) => money(l.emi_amount) },
                { key: 'end', header: 'Ends', render: (l) => fmtDate(l.end_date) },
                { key: 'o', header: 'Outstanding', align: 'right', render: (l) => (l.outstanding_amount === null ? <Pill tone="warn">Missing</Pill> : money(l.outstanding_amount)) },
                { key: 'u', header: 'As of', render: (l) => fmtDate(l.valuation_date) },
                {
                  key: 'x', header: '',
                  render: (l) => (
                    <div className="row-actions">
                      <button className="icon-btn ghost" title="Balance history" aria-label="History" onClick={() => setHist(l)}><History {...IC} /></button>
                      <button className="icon-btn ghost" title="Edit" aria-label="Edit" onClick={() => setEditing(l)}><Pencil {...IC} /></button>
                      {l.active && <button className="icon-btn ghost" title="Close" aria-label="Close" onClick={() => close(l)}><Archive {...IC} /></button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>
      {editing && <LiabilityForm l={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {hist && <BalanceHistory l={hist} onClose={() => setHist(null)} onChanged={list.reload} />}
    </>
  );
}

function LiabilityForm({ l, onClose, onSaved }: { l: Liability | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const [f, setF] = useState({
    description: l?.description ?? '',
    liability_type: l?.liability_type ?? 'Home loan',
    institution_name: l?.institution?.name ?? '',
    borrower_id: l?.borrower?.id ?? (null as number | null),
    principal: l?.principal ?? '',
    outstanding_amount: l?.outstanding_amount ?? '',
    valuation_date: l?.valuation_date ?? todayISO(),
    interest_rate: l?.interest_rate ?? '',
    emi_amount: l?.emi_amount ?? '',
    start_date: l?.start_date ?? '',
    end_date: l?.end_date ?? '',
    notes: l?.notes ?? '',
  });
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]));
    try {
      if (l) await api.put(`/liabilities/${l.id}`, body);
      else await api.post('/liabilities', body);
      toast('Saved');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={l ? `Edit · ${l.description}` : 'Add liability'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Description" full><input value={f.description} onChange={(e) => set('description', e.target.value)} autoFocus /></Field>
        <Field label="Type">
          <select value={f.liability_type} onChange={(e) => set('liability_type', e.target.value)}>
            {['Home loan', 'Vehicle loan', 'Personal loan', 'Education loan', 'Credit card', 'Loan against securities', 'Other'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
        <Field label="Lender"><InstitutionInput value={f.institution_name} onChange={(v) => set('institution_name', v)} /></Field>
        <Field label="Borrower"><PersonSelect value={f.borrower_id} onChange={(v) => set('borrower_id', v)} /></Field>
        <Field label="Original principal"><MoneyInput value={f.principal} onChange={(v) => set('principal', v)} /></Field>
        <Field label="Outstanding balance"><MoneyInput value={f.outstanding_amount} onChange={(v) => set('outstanding_amount', v)} /></Field>
        <Field label="Balance as of"><input type="date" value={f.valuation_date} max={todayISO()} onChange={(e) => set('valuation_date', e.target.value)} /></Field>
        <Field label="Interest rate"><PercentInput value={f.interest_rate} onChange={(v) => set('interest_rate', v)} /></Field>
        <Field label="EMI"><MoneyInput value={f.emi_amount} onChange={(v) => set('emi_amount', v)} /></Field>
        <Field label="Start date"><input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></Field>
        <Field label="End date"><input type="date" value={f.end_date} onChange={(e) => set('end_date', e.target.value)} /></Field>
        <Field label="Comments" full><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Drawer>
  );
}

function BalanceHistory({ l, onClose, onChanged }: { l: Liability; onClose: () => void; onChanged: () => void }) {
  const { money, toast } = useApp();
  const st = useAsync(() => api.get<{ id: number; balance_date: string; balance: string }[]>(`/liabilities/${l.id}/history`), [l.id]);
  const [d, setD] = useState(todayISO());
  const [v, setV] = useState('');
  const add = async () => {
    try {
      await api.post(`/liabilities/${l.id}/balances`, { balance_date: d, balance: v });
      setV('');
      st.reload();
      onChanged();
      toast('Balance recorded');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={`Balance history · ${l.description}`} onClose={onClose} wide>
      <div className="row wrap" style={{ alignItems: 'flex-end', marginBottom: 16 }}>
        <Field label="Date"><input type="date" value={d} max={todayISO()} onChange={(e) => setD(e.target.value)} /></Field>
        <Field label="Outstanding"><MoneyInput value={v} onChange={setV} allowEmpty={false} /></Field>
        <button className="btn btn-primary" disabled={!v} onClick={add}><Plus {...ICON} /> Record</button>
      </div>
      <Async state={st}>
        {(rows) => (
          <>
            <TrendChart data={rows.map((r) => ({ d: r.balance_date, v: Number(r.balance) }))} xKey="d" xFormatter={fmtDate} series={[{ key: 'v', label: 'Outstanding', colorIndex: 7 }]} height={220} area />
            <DataTable rows={[...rows].reverse()} rowKey={(r) => r.id} columns={[{ key: 'd', header: 'Date', render: (r) => fmtDate(r.balance_date) }, { key: 'b', header: 'Balance', align: 'right', render: (r) => money(r.balance, { mode: 'full' }) }]} />
          </>
        )}
      </Async>
    </Drawer>
  );
}
