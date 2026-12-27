import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DataTable } from '../../components/DataTable';
import { Card, Drawer, Field, ICON, PageHeader, Pill } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate } from '../../lib/format';
import type { Person } from '../../lib/types';

export default function People() {
  const { people, reloadRef, toast, confirm } = useApp();
  const [editing, setEditing] = useState<Person | null | 'new'>(null);
  const remove = async (p: Person) => {
    if (!(await confirm({ title: `Remove ${p.name}?`, message: 'People referenced by records are deactivated instead of deleted, so history stays intact.', confirmLabel: 'Remove', danger: true }))) return;
    try {
      const r = await api.del<{ deleted: boolean }>(`/people/${p.id}`);
      toast(r.deleted ? 'Person removed' : 'Person deactivated (referenced by records)');
      reloadRef();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <>
      <PageHeader title="Account Holders" sub="People in the household — account holders, joint owners, nominees and expense owners.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus {...ICON} /> Add person</button>
      </PageHeader>
      <Card flush>
        <DataTable
          rows={people}
          rowKey={(p) => p.id}
          rowClass={(p) => (p.active ? '' : 'inactive')}
          columns={[
            { key: 'n', header: 'Name', render: (p) => <b>{p.name}</b> },
            { key: 'r', header: 'Relationship', render: (p) => p.relationship ?? '—' },
            { key: 'd', header: 'Date of birth', render: (p) => fmtDate(p.date_of_birth) },
            { key: 'a', header: 'Status', render: (p) => (p.active ? <Pill tone="pos">Active</Pill> : <Pill tone="warn">Inactive</Pill>) },
            {
              key: 'x', header: '',
              render: (p) => (
                <div className="row-actions">
                  <button className="icon-btn ghost" aria-label="Edit" onClick={() => setEditing(p)}><Pencil size={15} strokeWidth={1.5} /></button>
                  <button className="icon-btn ghost danger" aria-label="Remove" onClick={() => remove(p)}><Trash2 size={15} strokeWidth={1.5} /></button>
                </div>
              ),
            },
          ]}
        />
      </Card>
      {editing && <PersonForm p={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PersonForm({ p, onClose }: { p: Person | null; onClose: () => void }) {
  const { reloadRef, toast } = useApp();
  const [f, setF] = useState({ name: p?.name ?? '', relationship: p?.relationship ?? '', date_of_birth: p?.date_of_birth ?? '', active: p?.active ?? true });
  const save = async () => {
    try {
      const body = { ...f, relationship: f.relationship || null, date_of_birth: f.date_of_birth || null };
      if (p) await api.put(`/people/${p.id}`, body);
      else await api.post('/people', body);
      toast('Saved');
      reloadRef();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={p ? `Edit · ${p.name}` : 'Add person'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name" full><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Relationship"><input value={f.relationship} placeholder="Self, Spouse, Child…" onChange={(e) => setF({ ...f, relationship: e.target.value })} /></Field>
        <Field label="Date of birth"><input type="date" value={f.date_of_birth} onChange={(e) => setF({ ...f, date_of_birth: e.target.value })} /></Field>
        <label className="check full"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
    </Drawer>
  );
}
