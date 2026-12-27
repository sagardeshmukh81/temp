import { useMemo, useState } from 'react';
import { History, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { AllocationDonut, HBarChart } from '../components/Charts';
import { DataTable } from '../components/DataTable';
import { PersonSelect } from '../components/forms';
import { Async, Card, Drawer, Field, ICON, Kpi, MoneyInput, PageHeader, Pill, SearchBox, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { fmtDate, label, todayISO } from '../lib/format';
import { useAsync, useLocalState } from '../lib/hooks';
import { sumStr } from '../lib/money';
import type { Expense, ExpenseSummary } from '../lib/types';

const IC = { size: 15, strokeWidth: 1.5 };

export function ExclusionPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const { expenseCategories } = useApp();
  return (
    <details style={{ position: 'relative' }}>
      <summary className="btn btn-sm">Exclude categories{value.length ? ` (${value.length})` : ''}</summary>
      <div className="card" style={{ position: 'absolute', right: 0, zIndex: 10, marginTop: 6, maxHeight: 320, overflowY: 'auto', width: 260, padding: 12 }}>
        {expenseCategories.map((c) => (
          <label className="check" key={c.id} style={{ display: 'flex', padding: '3px 0' }}>
            <input type="checkbox" checked={value.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))} />
            {c.name}
          </label>
        ))}
        {value.length > 0 && <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => onChange([])}>Clear</button>}
      </div>
    </details>
  );
}

export default function Expenses() {
  const { money, expenseCategories, confirm, toast } = useApp();
  const [tab, setTab] = useState<'recurring' | 'one_time'>('recurring');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<number | ''>('');
  const [person, setPerson] = useState<number | null>(null);
  const [freq, setFreq] = useState('');
  const [inactive, setInactive] = useState(false);
  const [exclude, setExclude] = useLocalState<number[]>('finapp.expense.exclude', []);
  const [editing, setEditing] = useState<Expense | null | 'new'>(null);
  const [historyOf, setHistoryOf] = useState<Expense | null>(null);

  const list = useAsync(() => api.get<Expense[]>('/expenses', { include_inactive: inactive, kind: tab }), [inactive, tab]);
  const summary = useAsync(() => api.get<ExpenseSummary>('/expenses/summary', { exclude_category_ids: exclude.join(',') }), [exclude.join(',')]);
  const reload = () => {
    list.reload();
    summary.reload();
  };

  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (e) =>
          (!q || `${e.description} ${e.notes ?? ''} ${e.category?.name ?? ''}`.toLowerCase().includes(q.toLowerCase())) &&
          (!cat || e.category?.id === cat) &&
          (!person || e.person?.id === person) &&
          (!freq || e.frequency === freq),
      ),
    [list.data, q, cat, person, freq],
  );
  const activeRows = rows.filter((r) => r.active);
  const mSum = sumStr(activeRows.map((r) => r.monthly_equivalent));
  const aSum = sumStr(activeRows.map((r) => r.annual_equivalent));
  const amtSum = sumStr(activeRows.map((r) => r.amount));

  const deactivate = async (e: Expense) => {
    if (!(await confirm({ title: 'Deactivate expense?', message: 'It stops counting from today. Its history stays available for trends.', confirmLabel: 'Deactivate' }))) return;
    await api.del(`/expenses/${e.id}`).then(() => toast('Expense deactivated'), (x) => toast(x.message, 'error'));
    reload();
  };
  const reactivate = async (e: Expense) => {
    await api
      .put(`/expenses/${e.id}`, { description: e.description, category_id: e.category?.id ?? null, person_id: e.person?.id ?? null, amount: e.amount, frequency: e.frequency, expense_date: e.expense_date, notes: e.notes, active: true })
      .then(() => toast('Expense reactivated'), (x) => toast(x.message, 'error'));
    reload();
  };
  const purge = async (e: Expense) => {
    if (!(await confirm({ title: 'Delete permanently?', message: 'All versions of this expense will be removed. Use only for entries made by mistake.', confirmLabel: 'Delete', danger: true }))) return;
    await api.del(`/expenses/${e.id}`, { permanent: true }).then(() => toast('Expense deleted'), (x) => toast(x.message, 'error'));
    reload();
  };

  return (
    <>
      <PageHeader title="Expenses" sub="Typical household expenses for retirement-corpus planning (not day-to-day tracking). One-time expenses are kept separate from recurring ones.">
        <ExclusionPicker value={exclude} onChange={setExclude} />
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus {...ICON} /> Add expense
        </button>
      </PageHeader>

      <Async state={summary}>
        {(s) => (
          <div className="kpi-grid" style={{ marginBottom: 16 }}>
            <Kpi label="Monthly recurring expenses" value={s.has_data ? money(s.monthly_total) : '—'} foot={exclude.length ? `Excluding ${money(s.excluded_monthly)}/mo in ${exclude.length} categories` : `${s.count} recurring items`} />
            <Kpi label="Annual recurring expenses" value={s.has_data ? money(s.annual_total) : '—'} foot="Monthly equivalent × 12" />
            <Kpi label="One-time this year" value={money(s.one_time_this_year.total)} foot={`${s.one_time_this_year.count} items · not part of recurring totals`} />
            <Kpi label="Top category" value={s.by_category[0]?.key ?? '—'} foot={s.by_category[0] ? `${money(s.by_category[0].monthly)}/mo` : undefined} />
          </div>
        )}
      </Async>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2.2fr) minmax(280px, 1fr)', alignItems: 'start' }}>
        <Card flush>
          <div style={{ padding: '6px 20px 0' }}>
            <Tabs value={tab} onChange={setTab} items={[{ value: 'recurring', label: 'Recurring' }, { value: 'one_time', label: 'One-time' }]} />
            <div className="toolbar">
              <SearchBox value={q} onChange={setQ} />
              <select value={cat} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : '')} aria-label="Category">
                <option value="">All categories</option>
                {expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div style={{ width: 160 }}><PersonSelect value={person} onChange={setPerson} placeholder="All people" /></div>
              {tab === 'recurring' && (
                <select value={freq} onChange={(e) => setFreq(e.target.value)} aria-label="Frequency">
                  <option value="">All frequencies</option>
                  {['monthly', 'quarterly', 'annual'].map((f) => <option key={f} value={f}>{label(f)}</option>)}
                </select>
              )}
              <label className="check"><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Show inactive</label>
            </div>
          </div>
          <Async state={list}>
            {() => (
              <DataTable
                rows={rows}
                rowKey={(e) => e.id}
                rowClass={(e) => (e.active ? '' : 'inactive')}
                footer
                defaultSort={{ key: 'm', dir: 'desc' }}
                columns={[
                  { key: 'd', header: 'Description', sortValue: (e) => e.description, render: (e) => (<><span style={{ fontWeight: 600 }}>{e.description}</span>{e.notes && <span className="sub">{e.notes}</span>}</>), footer: `${activeRows.length} active` },
                  { key: 'c', header: 'Category', sortValue: (e) => e.category?.name ?? '', render: (e) => (e.category ? <span className="chip">{e.category.name}</span> : '—') },
                  tab === 'recurring'
                    ? { key: 'f', header: 'Frequency', render: (e) => label(e.frequency) }
                    : { key: 'dt', header: 'Date', sortValue: (e) => e.expense_date ?? '', render: (e) => fmtDate(e.expense_date) },
                  { key: 'p', header: 'Person', render: (e) => e.person?.name ?? <span className="muted">Household</span> },
                  { key: 'a', header: 'Amount', align: 'right', sortValue: (e) => Number(e.amount), render: (e) => money(e.amount), footer: tab === 'one_time' ? money(amtSum.total) : undefined },
                  ...(tab === 'recurring'
                    ? [
                        { key: 'm', header: 'Monthly eq.', align: 'right' as const, sortValue: (e: Expense) => Number(e.monthly_equivalent ?? 0), render: (e: Expense) => money(e.monthly_equivalent), footer: money(mSum.total) },
                        { key: 'y', header: 'Annual eq.', align: 'right' as const, render: (e: Expense) => money(e.annual_equivalent), footer: money(aSum.total) },
                      ]
                    : []),
                  { key: 's', header: 'Status', render: (e) => (e.active ? <Pill tone="pos">Active</Pill> : <Pill tone="warn">Inactive</Pill>) },
                  {
                    key: 'x', header: '',
                    render: (e) => (
                      <div className="row-actions">
                        {(e.versions ?? 1) > 1 && (
                          <button className="icon-btn ghost" title={`${e.versions} versions`} aria-label="History" onClick={() => setHistoryOf(e)}><History {...IC} /></button>
                        )}
                        <button className="icon-btn ghost" title="Edit" aria-label="Edit" onClick={() => setEditing(e)}><Pencil {...IC} /></button>
                        <button className="icon-btn ghost" title={e.active ? 'Deactivate' : 'Reactivate'} aria-label={e.active ? 'Deactivate' : 'Reactivate'} onClick={() => (e.active ? deactivate(e) : reactivate(e))}><Power {...IC} /></button>
                        <button className="icon-btn ghost danger" title="Delete permanently" aria-label="Delete" onClick={() => purge(e)}><Trash2 {...IC} /></button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </Async>
        </Card>
        <div className="stack">
          <Card title="Monthly expenses by category" sub={exclude.length ? 'Excluding selected categories' : 'Recurring, monthly equivalent'}>
            <Async state={summary}>{(s) => <AllocationDonut data={s.by_category.map((g) => ({ key: g.key, value: g.monthly }))} height={180} />}</Async>
          </Card>
          <Card title="By person" sub="Monthly equivalent">
            <Async state={summary}>{(s) => <HBarChart data={s.by_person.map((g) => ({ key: g.key, value: g.monthly }))} />}</Async>
          </Card>
        </div>
      </div>

      {editing && <ExpenseForm expense={editing === 'new' ? null : editing} defaultKind={tab} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {historyOf && <ExpenseHistory expense={historyOf} onClose={() => setHistoryOf(null)} />}
    </>
  );
}

function ExpenseForm({ expense, defaultKind, onClose, onSaved }: { expense: Expense | null; defaultKind: 'recurring' | 'one_time'; onClose: () => void; onSaved: () => void }) {
  const { expenseCategories, money, toast } = useApp();
  const [f, setF] = useState({
    description: expense?.description ?? '',
    category_id: expense?.category?.id ?? (null as number | null),
    person_id: expense?.person?.id ?? (null as number | null),
    amount: expense?.amount ?? '',
    frequency: expense?.frequency ?? (defaultKind === 'one_time' ? 'one_time' : 'monthly'),
    expense_date: expense?.expense_date ?? todayISO(),
    effective_from: '',
    notes: expense?.notes ?? '',
    active: expense?.active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));
  const div = { monthly: 1, quarterly: 3, annual: 12 }[f.frequency as 'monthly'];
  const monthly = f.amount && div ? Number(f.amount) / div : null;
  const material = expense && (f.amount !== expense.amount || f.frequency !== expense.frequency || f.category_id !== (expense.category?.id ?? null) || f.person_id !== (expense.person?.id ?? null));

  const save = async () => {
    if (!f.description.trim() || f.amount === '') return setErr('Description and amount are required');
    const body = { ...f, effective_from: f.effective_from || null, expense_date: f.frequency === 'one_time' ? f.expense_date : null };
    try {
      if (expense) await api.put(`/expenses/${expense.id}`, body);
      else await api.post('/expenses', body);
      toast(expense ? 'Expense updated' : 'Expense added');
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Drawer
      title={expense ? `Edit · ${expense.description}` : 'Add expense'}
      onClose={onClose}
      footer={<>{err && <span className="small" style={{ color: 'var(--neg-fg)', marginRight: 'auto' }}>{err}</span>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}
    >
      <div className="form-grid">
        <Field label="Description" full><input value={f.description} onChange={(e) => set('description', e.target.value)} autoFocus /></Field>
        <Field label="Expense category">
          <select value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">— Uncategorised —</option>
            {expenseCategories.filter((c) => c.active || c.id === f.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Timeline / frequency">
          <select value={f.frequency} onChange={(e) => set('frequency', e.target.value)}>
            {['monthly', 'quarterly', 'annual', 'one_time'].map((x) => <option key={x} value={x}>{label(x)}</option>)}
          </select>
        </Field>
        <Field label="Person" hint="Leave empty for a household-wide expense"><PersonSelect value={f.person_id} onChange={(v) => set('person_id', v)} placeholder="Household" /></Field>
        <Field label="Amount" hint={f.frequency === 'one_time' ? 'One-time — not converted to a monthly figure' : monthly !== null ? `Monthly equivalent ${money(monthly, { mode: 'full', paise: true })}` : undefined}>
          <MoneyInput value={f.amount} onChange={(v) => set('amount', v)} allowEmpty={false} />
        </Field>
        {f.frequency === 'one_time' ? (
          <Field label="Date incurred / planned"><input type="date" value={f.expense_date} onChange={(e) => set('expense_date', e.target.value)} /></Field>
        ) : (
          <Field label={expense ? 'Change effective from' : 'Effective from'} hint={expense ? (material ? 'A new version starts on this date (default today); the old amount is kept for history.' : 'Only needed when amount, frequency, category or person changes') : 'Defaults to today; back-date to build history'}>
            <input type="date" value={f.effective_from} onChange={(e) => set('effective_from', e.target.value)} />
          </Field>
        )}
        <Field label="Comments" full><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Drawer>
  );
}

function ExpenseHistory({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const { money } = useApp();
  const st = useAsync(() => api.get<Expense[]>(`/expenses/${expense.id}/history`), [expense.id]);
  return (
    <Drawer title={`Versions · ${expense.description}`} onClose={onClose}>
      <Async state={st}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            columns={[
              { key: 'f', header: 'From', render: (r) => fmtDate(r.effective_from) },
              { key: 't', header: 'Until', render: (r) => (r.effective_to ? fmtDate(r.effective_to) : <Pill tone="pos">Current</Pill>) },
              { key: 'a', header: 'Amount', align: 'right', render: (r) => money(r.amount, { mode: 'full' }) },
              { key: 'q', header: 'Frequency', render: (r) => label(r.frequency) },
              { key: 'm', header: 'Monthly eq.', align: 'right', render: (r) => money(r.monthly_equivalent, { mode: 'full' }) },
            ]}
          />
        )}
      </Async>
    </Drawer>
  );
}
