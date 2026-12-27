import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Async, Card, Drawer, Empty, Field, ICON, Kpi, MoneyInput, PageHeader, PercentInput, Pill, Progress } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, label, num, percent } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { sumStr } from '../../lib/money';
import type { Asset, Goal } from '../../lib/types';

const STATUS: Record<Goal['status'], [string, 'pos' | 'neg' | 'warn' | 'info']> = {
  on_track: ['On track', 'pos'],
  achieved: ['Achieved', 'pos'],
  shortfall: ['Projected shortfall', 'warn'],
  overdue: ['Target date passed', 'neg'],
  no_target_date: ['No target date', 'info'],
};
const TYPES = ['retirement', 'education', 'emergency_fund', 'major_purchase', 'other'];
const typeLabel = (t: string) => (t === 'retirement' ? 'Retirement' : label(t));

export default function Goals() {
  const { money, confirm, toast } = useApp();
  const goals = useAsync(() => api.get<Goal[]>('/goals'), []);
  const [editing, setEditing] = useState<Goal | null | 'new'>(null);
  const remove = async (g: Goal) => {
    if (!(await confirm({ title: `Delete goal “${g.name}”?`, message: 'Linked assets are not affected.', danger: true, confirmLabel: 'Delete' }))) return;
    await api.del(`/goals/${g.id}`);
    toast('Goal deleted');
    goals.reload();
  };
  return (
    <>
      <PageHeader title="Financial Goals" sub="Progress uses linked asset values (× allocation %) plus any manually allocated amount. Projections are hypothetical.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus {...ICON} /> Add goal</button>
      </PageHeader>
      <Async state={goals}>
        {(rows) => {
          const target = sumStr(rows.map((g) => g.target_amount));
          const alloc = sumStr(rows.map((g) => g.allocated));
          const short = sumStr(rows.map((g) => g.projected_shortfall));
          return rows.length === 0 ? (
            <Card><Empty>No goals yet. Add retirement, education, emergency-fund or purchase goals.</Empty></Card>
          ) : (
            <>
              <div className="kpi-grid" style={{ marginBottom: 16 }}>
                <Kpi label="Total goal targets" value={money(target.total)} foot={`${rows.length} goals`} />
                <Kpi label="Allocated so far" value={money(alloc.total)} />
                <Kpi label="Projected shortfall" value={money(short.total)} foot="At target dates, after expected growth" />
              </div>
              <div className="grid g3">
                {rows.map((g) => (
                  <Card
                    key={g.id}
                    title={g.name}
                    sub={<>{typeLabel(g.goal_type)} · {label(g.priority)} priority · by {fmtDate(g.target_date)}</>}
                    actions={
                      <div className="row-actions">
                        <button className="icon-btn ghost" aria-label="Edit" onClick={() => setEditing(g)}><Pencil size={15} strokeWidth={1.5} /></button>
                        <button className="icon-btn ghost danger" aria-label="Delete" onClick={() => remove(g)}><Trash2 size={15} strokeWidth={1.5} /></button>
                      </div>
                    }
                  >
                    <div className="row" style={{ alignItems: 'baseline' }}>
                      <span className="kpi-value" style={{ fontSize: 22, fontWeight: 700 }}>{money(g.allocated)}</span>
                      <span className="muted">of {money(g.target_amount)}</span>
                      <div className="spacer" />
                      <Pill tone={STATUS[g.status][1]}>{STATUS[g.status][0]}</Pill>
                    </div>
                    <div style={{ margin: '10px 0 14px' }}>
                      <Progress value={g.progress_percent} />
                      <div className="small muted" style={{ marginTop: 4 }}>{percent(g.progress_percent, 0)} funded</div>
                    </div>
                    <div className="metric-list" style={{ margin: '0 -20px -20px', gridTemplateColumns: '1fr 1fr' }}>
                      <div><div className="label">Projected at target</div><div className="v">{money(g.projected_value)}</div><div className="small muted">at {percent(g.effective_return, 1)} p.a.</div></div>
                      <div><div className="label">Shortfall</div><div className="v">{money(g.projected_shortfall)}</div></div>
                      <div><div className="label">Monthly SIP to close gap</div><div className="v">{money(g.required_monthly_sip)}</div></div>
                      <div><div className="label">Years left</div><div className="v">{num(g.years_remaining, 1)}</div></div>
                    </div>
                    {g.links.length > 0 && (
                      <div className="row wrap" style={{ marginTop: 28 }}>
                        {g.links.map((l) => <span className="chip" key={l.asset_id}>{l.description} · {Number(l.allocation_percent)}%{!l.asset_active && ' (closed)'}</span>)}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </>
          );
        }}
      </Async>
      {editing && <GoalForm goal={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); goals.reload(); }} />}
    </>
  );
}

function GoalForm({ goal, onClose, onSaved }: { goal: Goal | null; onClose: () => void; onSaved: () => void }) {
  const { toast, money } = useApp();
  const assets = useAsync(() => api.get<Asset[]>('/assets'), []);
  const [f, setF] = useState({
    name: goal?.name ?? '',
    goal_type: goal?.goal_type ?? 'other',
    target_amount: goal?.target_amount ?? '',
    current_amount: goal?.current_amount ?? '',
    target_date: goal?.target_date ?? '',
    priority: goal?.priority ?? 'medium',
    expected_return: goal?.expected_return ?? '',
    notes: goal?.notes ?? '',
    links: goal?.links.map((l) => ({ asset_id: l.asset_id, allocation_percent: String(l.allocation_percent) })) ?? [],
  });
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    const body = { ...f, current_amount: f.current_amount || null, target_date: f.target_date || null, expected_return: f.expected_return || null };
    try {
      if (goal) await api.put(`/goals/${goal.id}`, body);
      else await api.post('/goals', body);
      toast('Goal saved');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Drawer title={goal ? `Edit · ${goal.name}` : 'Add goal'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Goal name" full><input value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field>
        <Field label="Type"><select value={f.goal_type} onChange={(e) => set('goal_type', e.target.value)}>{TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select></Field>
        <Field label="Priority"><select value={f.priority} onChange={(e) => set('priority', e.target.value)}>{['high', 'medium', 'low'].map((p) => <option key={p} value={p}>{label(p)}</option>)}</select></Field>
        <Field label="Target amount" hint="Nominal amount needed on the target date"><MoneyInput value={f.target_amount} onChange={(v) => set('target_amount', v)} allowEmpty={false} /></Field>
        <Field label="Target date"><input type="date" value={f.target_date} onChange={(e) => set('target_date', e.target.value)} /></Field>
        <Field label="Manually allocated amount" hint="Optional, in addition to linked assets"><MoneyInput value={f.current_amount} onChange={(v) => set('current_amount', v)} /></Field>
        <Field label="Expected return" hint="Blank = default goal return assumption"><PercentInput value={f.expected_return} onChange={(v) => set('expected_return', v)} /></Field>
        <Field label="Linked assets" full hint="Share of each asset's current value allocated to this goal">
          <div className="stack" style={{ gap: 8 }}>
            {f.links.map((l, i) => (
              <div className="row" key={i}>
                <select style={{ flex: 2 }} value={l.asset_id || ''} onChange={(e) => set('links', f.links.map((x, j) => (j === i ? { ...x, asset_id: Number(e.target.value) } : x)))}>
                  <option value="">Select asset</option>
                  {(assets.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.description} · {money(a.current_value)}</option>)}
                </select>
                <div style={{ flex: 1 }}><PercentInput value={l.allocation_percent} onChange={(v) => set('links', f.links.map((x, j) => (j === i ? { ...x, allocation_percent: v } : x)))} /></div>
                <button className="icon-btn danger" aria-label="Remove link" onClick={() => set('links', f.links.filter((_, j) => j !== i))}><Trash2 size={15} strokeWidth={1.5} /></button>
              </div>
            ))}
            <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => set('links', [...f.links, { asset_id: 0, allocation_percent: '100' }])}><Plus size={14} strokeWidth={1.5} /> Link asset</button>
          </div>
        </Field>
        <Field label="Notes" full><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Drawer>
  );
}
