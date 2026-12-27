import { useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { useAsync } from '../lib/hooks';
import { fmtDate, todayISO } from '../lib/format';
import type { Asset, Ownership, Valuation } from '../lib/types';
import { TrendChart } from './Charts';
import { DataTable } from './DataTable';
import { Async, Drawer, Field, ICON, MoneyInput, PercentInput } from './ui';

export function PersonSelect({ value, onChange, placeholder = '— None —', includeInactive }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; includeInactive?: boolean }) {
  const { people } = useApp();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{placeholder}</option>
      {people
        .filter((p) => includeInactive || p.active || p.id === value)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.active ? '' : ' (inactive)'}
          </option>
        ))}
    </select>
  );
}

export function InstitutionInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { institutions } = useApp();
  return (
    <>
      <input list="institution-list" value={value} placeholder="e.g. HDFC Bank" onChange={(e) => onChange(e.target.value)} />
      <datalist id="institution-list">
        {institutions.map((i) => (
          <option key={i.id} value={i.name} />
        ))}
      </datalist>
    </>
  );
}

export function OwnershipEditor({ value, onChange }: { value: Ownership[]; onChange: (v: Ownership[]) => void }) {
  const total = value.reduce((s, o) => s + (Number(o.share_percent) || 0), 0);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {value.map((o, i) => (
        <div className="row" key={i}>
          <div style={{ flex: 2 }}>
            <PersonSelect value={o.person_id || null} placeholder="Select person" onChange={(v) => onChange(value.map((x, j) => (j === i ? { ...x, person_id: v ?? 0 } : x)))} />
          </div>
          <div style={{ flex: 1 }}>
            <PercentInput value={o.share_percent} onChange={(v) => onChange(value.map((x, j) => (j === i ? { ...x, share_percent: v } : x)))} />
          </div>
          <button type="button" className="icon-btn danger" aria-label="Remove owner" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <Trash2 size={15} strokeWidth={1.5} />
          </button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={() => onChange([...value, { person_id: 0, share_percent: value.length ? '' : '50' }])}>
          <Plus size={14} strokeWidth={1.5} /> Add joint owner
        </button>
        {value.length > 0 && (
          <span className={`small ${total > 100 ? 'err' : 'muted'}`} style={total > 100 ? { color: 'var(--neg-fg)' } : undefined}>
            Total {total}%{total < 100 ? ` · ${100 - total}% unassigned` : ''}
          </span>
        )}
      </div>
    </div>
  );
}

/** Shared add/edit form for bank accounts and investments (current or retirement). */
export interface AssetFormState {
  asset_kind: 'bank_account' | 'investment';
  purpose: 'current' | 'retirement';
  description: string;
  asset_category_id: number | null;
  institution_name: string;
  branch: string;
  account_holder_id: number | null;
  nominee_id: number | null;
  current_value: string;
  valuation_date: string;
  acquisition_value: string;
  liquidity_type: Asset['liquidity_type'];
  include_in_net_worth: boolean;
  maturity_date: string;
  notes: string;
  ownership: Ownership[];
}

export function assetToForm(a: Asset | null, defaults: Partial<AssetFormState>): AssetFormState {
  return {
    asset_kind: (a?.asset_kind as 'bank_account' | 'investment') ?? 'bank_account',
    purpose: a?.purpose ?? 'current',
    description: a?.description ?? '',
    asset_category_id: a?.category?.id ?? null,
    institution_name: a?.institution?.name ?? '',
    branch: a?.branch ?? '',
    account_holder_id: a?.account_holder?.id ?? null,
    nominee_id: a?.nominee?.id ?? null,
    current_value: a?.current_value ?? '',
    // Unchanged value keeps its original date, so editing other fields adds no history entry.
    valuation_date: a?.valuation_date ?? todayISO(),
    acquisition_value: a?.acquisition_value ?? '',
    liquidity_type: a?.liquidity_type ?? 'liquid',
    include_in_net_worth: a?.include_in_net_worth ?? true,
    maturity_date: a?.maturity_date ?? '',
    notes: a?.notes ?? '',
    ownership: a?.ownership.map((o) => ({ person_id: o.person_id, share_percent: String(o.share_percent) })) ?? [],
    ...(a ? {} : defaults),
  };
}

export function AssetFormDrawer({ asset, defaults, title, categoryTypes, onClose, onSaved, variant }: {
  asset: Asset | null;
  defaults: Partial<AssetFormState>;
  title: string;
  categoryTypes: string[];
  onClose: () => void;
  onSaved: () => void;
  variant: 'bank' | 'investment' | 'retirement';
}) {
  const { assetCategories, toast, reloadRef } = useApp();
  const [f, setF] = useState<AssetFormState>(() => assetToForm(asset, defaults));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof AssetFormState>(k: K, v: AssetFormState[K]) => setF((x) => ({ ...x, [k]: v }));
  const cats = assetCategories.filter((c) => categoryTypes.includes(c.category_type) && (c.active || c.id === f.asset_category_id));

  const save = async () => {
    if (!f.description.trim()) return setErr('Description is required');
    if (f.ownership.some((o) => !o.person_id || !o.share_percent)) return setErr('Complete or remove incomplete joint-owner rows');
    setSaving(true);
    setErr(null);
    const body = {
      ...f,
      current_value: f.current_value === '' ? null : f.current_value,
      acquisition_value: f.acquisition_value === '' ? null : f.acquisition_value,
      maturity_date: f.maturity_date || null,
      valuation_date: f.valuation_date || null,
    };
    try {
      if (asset) await api.put(`/assets/${asset.id}`, body);
      else await api.post('/assets', body);
      toast(asset ? 'Record updated' : 'Record added');
      reloadRef();
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const valueChanged = asset && f.current_value !== (asset.current_value ?? '');
  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={
        <>
          {err && <span className="small" style={{ color: 'var(--neg-fg)', marginRight: 'auto' }}>{err}</span>}
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Description" full>
          <input value={f.description} onChange={(e) => set('description', e.target.value)} autoFocus placeholder={variant === 'bank' ? 'e.g. HDFC Savings' : 'e.g. Employee Provident Fund'} />
        </Field>
        {variant === 'investment' && (
          <Field label="Kind">
            <select value={f.asset_kind} onChange={(e) => set('asset_kind', e.target.value as AssetFormState['asset_kind'])}>
              <option value="investment">Investment</option>
              <option value="bank_account">Bank / cash account</option>
            </select>
          </Field>
        )}
        <Field label={variant === 'bank' ? 'Account type' : 'Investment type'}>
          <select value={f.asset_category_id ?? ''} onChange={(e) => set('asset_category_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">— Select —</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label={variant === 'bank' ? 'Financial institution' : 'Institution'}>
          <InstitutionInput value={f.institution_name} onChange={(v) => set('institution_name', v)} />
        </Field>
        <Field label="Branch">
          <input value={f.branch} onChange={(e) => set('branch', e.target.value)} />
        </Field>
        <Field label="Account holder">
          <PersonSelect value={f.account_holder_id} onChange={(v) => set('account_holder_id', v)} />
        </Field>
        <Field label="Nominee">
          <PersonSelect value={f.nominee_id} onChange={(v) => set('nominee_id', v)} />
        </Field>
        <Field label={variant === 'bank' ? 'Current balance' : 'Investment amount / current value'} hint="Leave blank if unknown — it will show as missing, not zero.">
          <MoneyInput
            value={f.current_value}
            onChange={(v) => {
              set('current_value', v);
              // A new value is "as of today" unless the user picks another date.
              if (asset && f.valuation_date === asset.valuation_date) set('valuation_date', todayISO());
            }}
          />
        </Field>
        <Field label="Value as of" hint={valueChanged ? 'A new history entry is recorded; older values are kept.' : 'Last updated date'}>
          <input type="date" value={f.valuation_date} max={todayISO()} onChange={(e) => set('valuation_date', e.target.value)} />
        </Field>
        {variant !== 'bank' && (
          <>
            <Field label="Amount invested (cost)" hint="Optional">
              <MoneyInput value={f.acquisition_value} onChange={(v) => set('acquisition_value', v)} />
            </Field>
            <Field label="Maturity date" hint="Optional">
              <input type="date" value={f.maturity_date} onChange={(e) => set('maturity_date', e.target.value)} />
            </Field>
          </>
        )}
        {variant !== 'retirement' && (
          <Field label="Classification" hint={variant === 'bank' ? 'Cash / emergency-fund / liquid count towards liquid assets' : undefined}>
            <select value={f.liquidity_type} onChange={(e) => set('liquidity_type', e.target.value as Asset['liquidity_type'])}>
              <option value="liquid">Liquid</option>
              <option value="emergency_fund">Emergency fund</option>
              <option value="cash">Cash</option>
              <option value="illiquid">Illiquid / locked</option>
            </select>
          </Field>
        )}
        <Field label="Purpose" hint="Retirement assets appear in the Retirement Portfolio (counted once).">
          <select value={f.purpose} onChange={(e) => set('purpose', e.target.value as AssetFormState['purpose'])}>
            <option value="current">Current</option>
            <option value="retirement">Earmarked for retirement</option>
          </select>
        </Field>
        <Field label="Joint ownership" full hint="Optional. Without owners, 100% belongs to the account holder.">
          <OwnershipEditor value={f.ownership} onChange={(v) => set('ownership', v)} />
        </Field>
        <Field label="Comments" full>
          <textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        <label className="check full">
          <input type="checkbox" checked={f.include_in_net_worth} onChange={(e) => set('include_in_net_worth', e.target.checked)} />
          Include in net worth and totals
        </label>
      </div>
    </Drawer>
  );
}

/** Valuation history: list + chart + add a dated value (never overwrites). */
export function HistoryDrawer({ asset, onClose, onChanged }: { asset: Asset; onClose: () => void; onChanged: () => void }) {
  const { money, toast } = useApp();
  const hist = useAsync(() => api.get<Valuation[]>(`/assets/${asset.id}/history`), [asset.id]);
  const [date, setDate] = useState(todayISO());
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const add = async () => {
    if (value === '') return;
    try {
      await api.post(`/assets/${asset.id}/valuations`, { valuation_date: date, value, note: note || null });
      toast('Valuation recorded');
      setValue('');
      setNote('');
      hist.reload();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={`History · ${asset.description}`} onClose={onClose} wide>
      <div className="stack">
        <div className="notice">Each update is stored as a dated entry. Past values are never overwritten; the latest-dated value is the current value.</div>
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <Field label="Date">
            <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Value">
            <MoneyInput value={value} onChange={setValue} allowEmpty={false} />
          </Field>
          <div style={{ flex: 1, minWidth: 160 }}>
            <Field label="Note">
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <button className="btn btn-primary" onClick={add} disabled={value === ''}>
            <Plus {...ICON} /> Record value
          </button>
        </div>
        <Async state={hist}>
          {(rows) => (
            <>
              <TrendChart
                data={rows.map((r) => ({ d: r.valuation_date, value: Number(r.value) }))}
                xKey="d"
                xFormatter={fmtDate}
                series={[{ key: 'value', label: 'Value' }]}
                height={220}
                area
              />
              <DataTable
                rows={[...rows].reverse()}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'd', header: 'Date', render: (r) => fmtDate(r.valuation_date) },
                  { key: 'v', header: 'Value', align: 'right', render: (r) => money(r.value, { mode: 'full' }) },
                  { key: 's', header: 'Source', render: (r) => <span className="chip">{r.source}</span> },
                  { key: 'n', header: 'Note', render: (r) => r.note ?? '' },
                ]}
              />
            </>
          )}
        </Async>
      </div>
    </Drawer>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="kpi-grid" style={{ marginBottom: 16 }}>{children}</div>;
}
