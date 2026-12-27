import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DataTable } from '../../components/DataTable';
import { Card, Drawer, Field, ICON, PageHeader, Pill } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { label } from '../../lib/format';
import type { AssetCategory } from '../../lib/types';

const TYPE_LABEL: Record<string, string> = { bank: 'Bank / cash account', investment: 'Investment', deposit: 'Deposit (FD)', other: 'Other' };
const CLASSES = ['equity', 'debt', 'hybrid', 'gold', 'cash', 'arbitrage', 'fixed_deposit', 'insurance', 'real_estate', 'other'];

export default function AssetCategories() {
  const { assetCategories, reloadRef, toast, confirm } = useApp();
  const [editing, setEditing] = useState<AssetCategory | null | 'new'>(null);
  const remove = async (c: AssetCategory) => {
    if (!(await confirm({ title: `Remove “${c.name}”?`, message: 'Categories in use are deactivated instead of deleted.', danger: true, confirmLabel: 'Remove' }))) return;
    const r = await api.del<{ deleted: boolean }>(`/asset-categories/${c.id}`);
    toast(r.deleted ? 'Category deleted' : 'Category deactivated (in use)');
    reloadRef();
  };
  return (
    <>
      <PageHeader title="Asset Categories" sub="Investment types, bank account types and their asset class (used for allocation and tax modelling).">
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus {...ICON} /> Add category</button>
      </PageHeader>
      <Card flush>
        <DataTable
          rows={assetCategories}
          rowKey={(c) => c.id}
          rowClass={(c) => (c.active ? '' : 'inactive')}
          columns={[
            { key: 'n', header: 'Name', sortValue: (c) => c.name, render: (c) => <b>{c.name}</b> },
            { key: 'p', header: 'Parent', render: (c) => assetCategories.find((x) => x.id === c.parent_category_id)?.name ?? '—' },
            { key: 't', header: 'Used for', sortValue: (c) => c.category_type, render: (c) => <span className="chip">{TYPE_LABEL[c.category_type]}</span> },
            { key: 'c', header: 'Asset class', render: (c) => label(c.asset_class) },
            { key: 'o', header: 'Order', align: 'right', sortValue: (c) => c.sort_order, render: (c) => c.sort_order },
            { key: 'a', header: 'Status', render: (c) => (c.active ? <Pill tone="pos">Active</Pill> : <Pill tone="warn">Inactive</Pill>) },
            { key: 'x', header: '', render: (c) => (<div className="row-actions"><button className="icon-btn ghost" aria-label="Edit" onClick={() => setEditing(c)}><Pencil size={15} strokeWidth={1.5} /></button><button className="icon-btn ghost danger" aria-label="Remove" onClick={() => remove(c)}><Trash2 size={15} strokeWidth={1.5} /></button></div>) },
          ]}
        />
      </Card>
      {editing && <CategoryForm c={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CategoryForm({ c, onClose }: { c: AssetCategory | null; onClose: () => void }) {
  const { assetCategories, reloadRef, toast } = useApp();
  const [f, setF] = useState({
    name: c?.name ?? '', parent_category_id: c?.parent_category_id ?? (null as number | null), category_type: c?.category_type ?? 'investment',
    asset_class: c?.asset_class ?? 'other', sort_order: c?.sort_order ?? 100, active: c?.active ?? true,
  });
  const save = async () => {
    try {
      if (c) await api.put(`/asset-categories/${c.id}`, f);
      else await api.post('/asset-categories', f);
      toast('Saved');
      reloadRef();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={c ? `Edit · ${c.name}` : 'Add asset category'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name" full><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Used for">
          <select value={f.category_type} onChange={(e) => setF({ ...f, category_type: e.target.value as AssetCategory['category_type'] })}>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Asset class">
          <select value={f.asset_class} onChange={(e) => setF({ ...f, asset_class: e.target.value })}>{CLASSES.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        </Field>
        <Field label="Parent category" hint="Optional grouping">
          <select value={f.parent_category_id ?? ''} onChange={(e) => setF({ ...f, parent_category_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">— None —</option>
            {assetCategories.filter((x) => x.id !== c?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Sort order"><input inputMode="numeric" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} /></Field>
        <label className="check full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
    </Drawer>
  );
}
