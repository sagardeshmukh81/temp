import { useMemo, useState } from 'react';
import { BellRing, CheckCheck, Pencil, Plus, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import { AllocationDonut, HBarChart } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { InstitutionInput, OwnershipEditor, PersonSelect } from '../../components/forms';
import { Async, Card, Drawer, Field, ICON, Kpi, MoneyInput, PageHeader, PercentInput, Pill, SearchBox } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, todayISO } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { sumStr } from '../../lib/money';
import type { Asset, Ownership } from '../../lib/types';

interface FDSummary {
  active_count: number;
  total_active_principal: string;
  total_expected_maturity: string;
  total_expected_interest: string;
  missing_maturity_amounts: number;
  by_institution: { key: string; principal: string; expected_maturity: string; count: number; percent: string | null }[];
  by_holder: { key: string; principal: string; expected_maturity: string; count: number; percent: string | null }[];
  status_counts: Record<string, number>;
  upcoming: Asset[];
  reminder_window_days: number;
}

const STATUS_TONE = { Active: 'pos', Matured: 'info', Closed: 'warn', Renewed: 'brand' } as const;
const IC = { size: 15, strokeWidth: 1.5 };

export default function FixedDeposits() {
  const { money, confirm, toast } = useApp();
  const [status, setStatus] = useState('Active');
  const [bank, setBank] = useState('');
  const [holder, setHolder] = useState<number | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Asset | null | 'new'>(null);
  const [statusFor, setStatusFor] = useState<Asset | null>(null);
  const [renewFor, setRenewFor] = useState<Asset | null>(null);

  const list = useAsync(
    () => api.get<Asset[]>('/fixed-deposits', { status: status || undefined, holder_id: holder ?? undefined, maturity_from: from || undefined, maturity_to: to || undefined }),
    [status, holder, from, to],
  );
  const summary = useAsync(() => api.get<FDSummary>('/fixed-deposits/summary'), []);
  const reload = () => {
    list.reload();
    summary.reload();
  };
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (a) => (!bank || a.institution?.name === bank) && (!q || `${a.description} ${a.institution?.name ?? ''} ${a.notes ?? ''}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [list.data, bank, q],
  );
  const banks = [...new Set((list.data ?? []).map((a) => a.institution?.name).filter(Boolean))] as string[];
  const principalSum = sumStr(rows.map((r) => r.fixed_deposit!.principal));
  const maturitySum = sumStr(rows.map((r) => r.fixed_deposit!.expected_maturity_amount));
  const interestSum = sumStr(rows.map((r) => r.fixed_deposit!.expected_interest));

  const purge = async (a: Asset) => {
    if (!(await confirm({ title: 'Delete FD permanently?', message: 'Use this only for an FD entered by mistake. To retire a real deposit, set its status to Closed or Matured — it then stays in historical reports.', confirmLabel: 'Delete permanently', danger: true }))) return;
    try {
      await api.del(`/fixed-deposits/${a.id}`);
      toast('FD deleted');
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <>
      <PageHeader title="Fixed Deposits" sub="Expected interest = expected maturity amount − principal. Closed, matured and renewed deposits stay for history but are excluded from active totals.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus {...ICON} /> Add FD
        </button>
      </PageHeader>

      <Async state={summary}>
        {(s) => (
          <>
            <div className="kpi-grid" style={{ marginBottom: 16 }}>
              <Kpi label="Active FD principal" value={money(s.total_active_principal)} foot={`${s.active_count} active deposits`} />
              <Kpi label="Expected maturity amount" value={money(s.total_expected_maturity)} foot={s.missing_maturity_amounts ? <Pill tone="warn">{s.missing_maturity_amounts} without maturity amount</Pill> : 'All amounts entered'} />
              <Kpi label="Expected interest" value={money(s.total_expected_interest)} foot="On active deposits" />
              <Kpi label={`Maturing ≤ ${s.reminder_window_days} days`} value={String(s.upcoming.length)} foot={`${s.status_counts.Matured ?? 0} matured · ${s.status_counts.Closed ?? 0} closed · ${s.status_counts.Renewed ?? 0} renewed`} />
            </div>
            {s.upcoming.length > 0 && (
              <div className="notice warn" style={{ marginBottom: 16 }}>
                <BellRing {...ICON} />
                <div style={{ flex: 1 }}>
                  <b>Maturity reminders</b>
                  {s.upcoming.map((a) => (
                    <div key={a.id} className="row" style={{ marginTop: 6 }}>
                      <span>
                        {a.description} · {a.institution?.name} · {money(a.fixed_deposit!.expected_maturity_amount ?? a.fixed_deposit!.principal)} ·{' '}
                        {a.reminder === 'overdue' ? <b>matured {Math.abs(a.days_to_maturity ?? 0)} days ago — update status</b> : <>matures {fmtDate(a.fixed_deposit!.maturity_date)} ({a.days_to_maturity} days)</>}
                      </span>
                      <div className="spacer" />
                      <button className="btn btn-sm" onClick={() => setRenewFor(a)}>Renew</button>
                      <button className="btn btn-sm" onClick={() => setStatusFor(a)}>Mark matured</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="grid g2" style={{ marginBottom: 16 }}>
              <Card title="Bank-wise FD distribution" sub="Active principal">
                <HBarChart data={s.by_institution.map((g) => ({ key: g.key, value: g.principal }))} />
              </Card>
              <Card title="Account-holder-wise distribution" sub="Active principal">
                <AllocationDonut data={s.by_holder.map((g) => ({ key: g.key, value: g.principal }))} height={180} />
              </Card>
            </div>
          </>
        )}
      </Async>

      <Card flush title="FD register">
        <div style={{ padding: '0 20px' }}>
          <div className="toolbar">
            <SearchBox value={q} onChange={setQ} />
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">All statuses</option>
              {['Active', 'Matured', 'Closed', 'Renewed'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select value={bank} onChange={(e) => setBank(e.target.value)} aria-label="Bank">
              <option value="">All banks</option>
              {banks.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <div style={{ width: 160 }}>
              <PersonSelect value={holder} onChange={setHolder} placeholder="All holders" />
            </div>
            <span className="small muted">Maturity</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 150 }} aria-label="Maturity from" />
            <span className="small muted">to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 150 }} aria-label="Maturity to" />
          </div>
        </div>
        <Async state={list}>
          {() => (
            <DataTable
              rows={rows}
              rowKey={(a) => a.id}
              rowClass={(a) => (a.fixed_deposit!.status === 'Active' ? '' : 'inactive')}
              footer
              columns={[
                {
                  key: 'd', header: 'Deposit', sortValue: (a) => a.description,
                  render: (a) => (
                    <>
                      <span style={{ fontWeight: 600 }}>{a.description}</span>
                      <span className="sub">{a.institution?.name ?? '—'}{a.branch ? ` · ${a.branch}` : ''}{a.purpose === 'retirement' ? ' · retirement' : ''}</span>
                    </>
                  ),
                  footer: `${rows.length} deposits`,
                },
                { key: 'h', header: 'Holder', render: (a) => (<>{a.account_holder?.name ?? '—'}{a.nominee && <span className="sub">Nominee: {a.nominee.name}</span>}</>) },
                { key: 's', header: 'Start', sortValue: (a) => a.fixed_deposit!.start_date ?? '', render: (a) => fmtDate(a.fixed_deposit!.start_date) },
                {
                  key: 'm', header: 'Maturity', sortValue: (a) => a.fixed_deposit!.maturity_date ?? '',
                  render: (a) => (
                    <>
                      {fmtDate(a.fixed_deposit!.maturity_date)}
                      {a.reminder && <span className="sub"><Pill tone={a.reminder === 'overdue' ? 'neg' : 'warn'}>{a.reminder === 'overdue' ? 'Overdue' : `${a.days_to_maturity} days`}</Pill></span>}
                    </>
                  ),
                },
                { key: 'r', header: 'Rate', align: 'right', render: (a) => (a.fixed_deposit!.interest_rate ? `${Number(a.fixed_deposit!.interest_rate)}%` : '—') },
                { key: 'p', header: 'Principal', align: 'right', sortValue: (a) => Number(a.fixed_deposit!.principal), render: (a) => money(a.fixed_deposit!.principal), footer: money(principalSum.total) },
                { key: 'e', header: 'Expected maturity', align: 'right', render: (a) => money(a.fixed_deposit!.expected_maturity_amount), footer: money(maturitySum.total) },
                { key: 'i', header: 'Expected interest', align: 'right', render: (a) => money(a.fixed_deposit!.expected_interest), footer: money(interestSum.total) },
                { key: 'a', header: 'Actual maturity', align: 'right', render: (a) => money(a.fixed_deposit!.actual_maturity_amount) },
                { key: 'st', header: 'Status', render: (a) => <Pill tone={STATUS_TONE[a.fixed_deposit!.status]}>{a.fixed_deposit!.status}</Pill> },
                {
                  key: 'x', header: '',
                  render: (a) => (
                    <div className="row-actions">
                      <button className="icon-btn ghost" title="Edit" aria-label="Edit" onClick={() => setEditing(a)}><Pencil {...IC} /></button>
                      <button className="icon-btn ghost" title="Change status" aria-label="Change status" onClick={() => setStatusFor(a)}><CheckCheck {...IC} /></button>
                      {a.fixed_deposit!.status === 'Active' && (
                        <button className="icon-btn ghost" title="Renew" aria-label="Renew" onClick={() => setRenewFor(a)}><RefreshCw {...IC} /></button>
                      )}
                      <button className="icon-btn ghost danger" title="Delete permanently" aria-label="Delete" onClick={() => purge(a)}><Trash2 {...IC} /></button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>

      {editing && <FDForm fd={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {statusFor && <StatusForm fd={statusFor} onClose={() => setStatusFor(null)} onSaved={() => { setStatusFor(null); reload(); }} />}
      {renewFor && <RenewForm fd={renewFor} onClose={() => setRenewFor(null)} onSaved={() => { setRenewFor(null); reload(); }} />}
    </>
  );
}

function FDForm({ fd, onClose, onSaved }: { fd: Asset | null; onClose: () => void; onSaved: () => void }) {
  const { toast, reloadRef } = useApp();
  const x = fd?.fixed_deposit;
  const [f, setF] = useState({
    description: fd?.description ?? '',
    purpose: fd?.purpose ?? 'current',
    institution_name: fd?.institution?.name ?? '',
    branch: fd?.branch ?? '',
    account_holder_id: fd?.account_holder?.id ?? null as number | null,
    nominee_id: fd?.nominee?.id ?? null as number | null,
    principal: x?.principal ?? '',
    interest_rate: x?.interest_rate ?? '',
    start_date: x?.start_date ?? todayISO(),
    maturity_date: x?.maturity_date ?? '',
    expected_maturity_amount: x?.expected_maturity_amount ?? '',
    actual_maturity_amount: x?.actual_maturity_amount ?? '',
    status: x?.status ?? 'Active',
    closure_date: x?.closure_date ?? '',
    include_in_net_worth: fd?.include_in_net_worth ?? true,
    notes: fd?.notes ?? '',
    ownership: (fd?.ownership ?? []).map((o) => ({ person_id: o.person_id, share_percent: String(o.share_percent) })) as Ownership[],
  });
  const [compounding, setCompounding] = useState('quarterly');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));
  const interest = f.principal && f.expected_maturity_amount ? Number(f.expected_maturity_amount) - Number(f.principal) : null;
  const { money } = useApp();

  const estimate = async () => {
    try {
      const r = await api.post<{ expected_maturity_amount: string }>('/fixed-deposits/estimate', {
        principal: f.principal, interest_rate: f.interest_rate, start_date: f.start_date, maturity_date: f.maturity_date, compounding,
      });
      set('expected_maturity_amount', r.expected_maturity_amount);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const save = async () => {
    if (!f.description.trim() || !f.principal) return setErr('Description and principal are required');
    setSaving(true);
    setErr(null);
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v]));
    try {
      if (fd) await api.put(`/fixed-deposits/${fd.id}`, body);
      else await api.post('/fixed-deposits', body);
      toast(fd ? 'FD updated' : 'FD added');
      reloadRef();
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Drawer
      title={fd ? `Edit FD · ${fd.description}` : 'Add fixed deposit'}
      onClose={onClose}
      footer={
        <>
          {err && <span className="small" style={{ color: 'var(--neg-fg)', marginRight: 'auto' }}>{err}</span>}
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Description" full><input value={f.description} onChange={(e) => set('description', e.target.value)} autoFocus /></Field>
        <Field label="Institution"><InstitutionInput value={f.institution_name} onChange={(v) => set('institution_name', v)} /></Field>
        <Field label="Branch"><input value={f.branch} onChange={(e) => set('branch', e.target.value)} /></Field>
        <Field label="Account holder"><PersonSelect value={f.account_holder_id} onChange={(v) => set('account_holder_id', v)} /></Field>
        <Field label="Nominee"><PersonSelect value={f.nominee_id} onChange={(v) => set('nominee_id', v)} /></Field>
        <Field label="Principal amount"><MoneyInput value={f.principal} onChange={(v) => set('principal', v)} allowEmpty={false} /></Field>
        <Field label="Interest rate (% p.a.)"><PercentInput value={f.interest_rate} onChange={(v) => set('interest_rate', v)} /></Field>
        <Field label="Start date"><input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></Field>
        <Field label="Maturity date"><input type="date" value={f.maturity_date} onChange={(e) => set('maturity_date', e.target.value)} /></Field>
        <Field label="Expected maturity amount" hint={interest !== null ? `Expected interest: ${money(interest, { mode: 'full' })}` : 'Enter from the FD receipt, or estimate'}>
          <MoneyInput value={f.expected_maturity_amount} onChange={(v) => set('expected_maturity_amount', v)} />
        </Field>
        <Field label="Estimate (optional)" hint="Compound-interest helper; you can overwrite the result">
          <div className="row">
            <select value={compounding} onChange={(e) => setCompounding(e.target.value)} aria-label="Compounding">
              <option value="quarterly">Quarterly</option>
              <option value="monthly">Monthly</option>
              <option value="half_yearly">Half-yearly</option>
              <option value="annual">Annual</option>
            </select>
            <button type="button" className="btn" disabled={!f.principal || !f.interest_rate || !f.maturity_date} onClick={estimate}>
              <Wand2 size={15} strokeWidth={1.5} /> Estimate
            </button>
          </div>
        </Field>
        <Field label="Purpose" hint="Retirement FDs also appear in the retirement register (counted once)">
          <select value={f.purpose} onChange={(e) => set('purpose', e.target.value)}>
            <option value="current">Current</option>
            <option value="retirement">Earmarked for retirement</option>
          </select>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={(e) => set('status', e.target.value)}>
            {['Active', 'Matured', 'Closed', 'Renewed'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        {f.status !== 'Active' && (
          <>
            <Field label="Actual maturity amount"><MoneyInput value={f.actual_maturity_amount} onChange={(v) => set('actual_maturity_amount', v)} /></Field>
            <Field label="Closure date"><input type="date" value={f.closure_date} onChange={(e) => set('closure_date', e.target.value)} /></Field>
          </>
        )}
        <Field label="Joint ownership" full><OwnershipEditor value={f.ownership} onChange={(v) => set('ownership', v)} /></Field>
        <Field label="Comments" full><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        <label className="check full"><input type="checkbox" checked={f.include_in_net_worth} onChange={(e) => set('include_in_net_worth', e.target.checked)} /> Include in net worth and totals</label>
      </div>
    </Drawer>
  );
}

function StatusForm({ fd, onClose, onSaved }: { fd: Asset; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const x = fd.fixed_deposit!;
  const [status, setStatus] = useState<string>(x.status === 'Active' ? 'Matured' : x.status);
  const [closure, setClosure] = useState(x.closure_date ?? (x.maturity_date && x.maturity_date <= todayISO() ? x.maturity_date : todayISO()));
  const [actual, setActual] = useState(x.actual_maturity_amount ?? x.expected_maturity_amount ?? '');
  const save = async () => {
    try {
      await api.post(`/fixed-deposits/${fd.id}/status`, { status, closure_date: status === 'Active' ? null : closure, actual_maturity_amount: actual || null });
      toast(`Status set to ${status}`);
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={`Status · ${fd.description}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {['Active', 'Matured', 'Closed', 'Renewed'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        {status !== 'Active' && (
          <>
            <Field label="Closure / maturity date"><input type="date" value={closure} onChange={(e) => setClosure(e.target.value)} /></Field>
            <Field label="Actual maturity amount" full hint="Recorded as the final dated value in the FD's history"><MoneyInput value={actual} onChange={setActual} /></Field>
          </>
        )}
      </div>
    </Drawer>
  );
}

function RenewForm({ fd, onClose, onSaved }: { fd: Asset; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const x = fd.fixed_deposit!;
  const [f, setF] = useState({
    actual_maturity_amount_of_old: x.expected_maturity_amount ?? '',
    principal: x.expected_maturity_amount ?? x.principal,
    interest_rate: x.interest_rate ?? '',
    start_date: x.maturity_date ?? todayISO(),
    maturity_date: '',
    expected_maturity_amount: '',
  });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    try {
      await api.post(`/fixed-deposits/${fd.id}/renew`, Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v])));
      toast('FD renewed — the old deposit is kept as Renewed');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={`Renew · ${fd.description}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Renew</button></>}>
      <div className="notice" style={{ marginBottom: 16 }}>The current deposit is marked <b>Renewed</b> (kept for history) and a new linked deposit is created.</div>
      <div className="form-grid">
        <Field label="Actual maturity amount of old FD" full><MoneyInput value={f.actual_maturity_amount_of_old} onChange={(v) => set('actual_maturity_amount_of_old', v)} /></Field>
        <Field label="New principal"><MoneyInput value={f.principal} onChange={(v) => set('principal', v)} allowEmpty={false} /></Field>
        <Field label="New interest rate"><PercentInput value={f.interest_rate} onChange={(v) => set('interest_rate', v)} /></Field>
        <Field label="Start date"><input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></Field>
        <Field label="Maturity date"><input type="date" value={f.maturity_date} onChange={(e) => set('maturity_date', e.target.value)} /></Field>
        <Field label="Expected maturity amount" full><MoneyInput value={f.expected_maturity_amount} onChange={(v) => set('expected_maturity_amount', v)} /></Field>
      </div>
    </Drawer>
  );
}
