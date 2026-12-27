import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DataTable } from '../../components/DataTable';
import { Card, Drawer, Field, ICON, PageHeader, Pill } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import type { ExpenseCategory } from '../../lib/types';

export default function ExpenseCategories() {
  const { expenseCategories, reloadRef, toast, confirm } = useApp();
  const [editing, setEditing] = useState<ExpenseCategory | null | 'new'>(null);
  const remove = async (c: ExpenseCategory) => {
    if (!(await confirm({ title: `Remove “${c.name}”?`, message: 'Categories in use are deactivated instead of deleted.', danger: true, confirmLabel: 'Remove' }))) return;
    const r = await api.del<{ deleted: boolean }>(`/expense-categories/${c.id}`);
    toast(r.deleted ? 'Category deleted' : 'Category deactivated (in use)');
    reloadRef();
  };
  return (
    <>
      <PageHeader title="Expense Categories" sub="Household expense categories. Mark discretionary ones to see the essential vs discretionary split.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus {...ICON} /> Add category</button>
      </PageHeader>
      <Card flush>
        <DataTable
          rows={expenseCategories}
          rowKey={(c) => c.id}
          rowClass={(c) => (c.active ? '' : 'inactive')}
          columns={[
            { key: 'n', header: 'Name', sortValue: (c) => c.name, render: (c) => <b>{c.name}</b> },
            { key: 'e', header: 'Type', render: (c) => (c.is_essential ? <span className="chip">Essential</span> : <span className="chip">Discretionary</span>) },
            { key: 'o', header: 'Order', align: 'right', sortValue: (c) => c.sort_order, render: (c) => c.sort_order },
            { key: 'a', header: 'Status', render: (c) => (c.active ? <Pill tone="pos">Active</Pill> : <Pill tone="warn">Inactive</Pill>) },
            { key: 'x', header: '', render: (c) => (<div className="row-actions"><button className="icon-btn ghost" aria-label="Edit" onClick={() => setEditing(c)}><Pencil size={15} strokeWidth={1.5} /></button><button className="icon-btn ghost danger" aria-label="Remove" onClick={() => remove(c)}><Trash2 size={15} strokeWidth={1.5} /></button></div>) },
          ]}
        />
      </Card>
      {editing && <Form c={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Form({ c, onClose }: { c: ExpenseCategory | null; onClose: () => void }) {
  const { reloadRef, toast } = useApp();
  const [f, setF] = useState({ name: c?.name ?? '', is_essential: c?.is_essential ?? true, sort_order: c?.sort_order ?? 100, active: c?.active ?? true });
  const save = async () => {
    try {
      if (c) await api.put(`/expense-categories/${c.id}`, f);
      else await api.post('/expense-categories', f);
      toast('Saved');
      reloadRef();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={c ? `Edit · ${c.name}` : 'Add expense category'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name" full><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Sort order"><input inputMode="numeric" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} /></Field>
        <label className="check"><input type="checkbox" checked={f.is_essential} onChange={(e) => setF({ ...f, is_essential: e.target.checked })} /> Essential expense</label>
        <label className="check full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
    </Drawer>
  );
}
