import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { Card, Field, MoneyInput, PageHeader, PercentInput } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import type { Assumption } from '../../lib/types';

export default function Assumptions() {
  const { assumptions, reloadRef, toast, confirm } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => setValues(Object.fromEntries(assumptions.map((a) => [a.key, a.value ?? '']))), [assumptions]);
  const groups = useMemo(() => {
    const g = new Map<string, Assumption[]>();
    assumptions.forEach((a) => g.set(a.group, [...(g.get(a.group) ?? []), a]));
    return [...g.entries()];
  }, [assumptions]);
  const dirty = assumptions.filter((a) => (a.value ?? '') !== (values[a.key] ?? ''));

  const save = async () => {
    try {
      await api.put('/assumptions', { values: Object.fromEntries(dirty.map((a) => [a.key, values[a.key] === '' ? null : values[a.key]])) });
      toast('Assumptions saved');
      reloadRef();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const reset = async () => {
    if (!(await confirm({ title: 'Reset all assumptions to defaults?', message: 'Saved scenarios and financial records are not affected.', confirmLabel: 'Reset' }))) return;
    await api.post('/assumptions/reset');
    toast('Defaults restored');
    reloadRef();
  };

  const input = (a: Assumption) => {
    const v = values[a.key] ?? '';
    const set = (x: string) => setValues((s) => ({ ...s, [a.key]: x }));
    if (a.value_type === 'money') return <MoneyInput value={v} onChange={set} />;
    if (a.value_type === 'percent') return <PercentInput value={v} onChange={set} />;
    if (a.value_type === 'integer') return <input inputMode="numeric" value={v} onChange={(e) => /^\d*$/.test(e.target.value) && set(e.target.value)} />;
    return <input value={v} onChange={(e) => set(e.target.value)} />;
  };

  return (
    <>
      <PageHeader title="Financial Assumptions" sub="Every rate and default used by calculations lives here — nothing is hardcoded. Scenarios keep their own copies, so changing these never alters saved scenarios.">
        <button className="btn" onClick={reset}><RotateCcw size={15} strokeWidth={1.5} /> Reset defaults</button>
        <button className="btn btn-primary" onClick={save} disabled={!dirty.length}><Save size={15} strokeWidth={1.5} /> Save{dirty.length ? ` (${dirty.length})` : ''}</button>
      </PageHeader>
      <div className="grid g2">
        {groups.map(([group, items]) => (
          <Card key={group} title={group}>
            <div className="form-grid">
              {items.map((a) => (
                <Field key={a.key} label={a.label} hint={a.description ?? undefined}>{input(a)}</Field>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
