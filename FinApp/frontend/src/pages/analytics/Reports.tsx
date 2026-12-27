import { useState } from 'react';
import { Eye, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { DataTable } from '../../components/DataTable';
import { Async, Card, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { Scenario } from '../../lib/types';

interface ReportMeta { key: string; title: string; description: string }
interface ReportData { key: string; title: string; columns: { key: string; header: string; type: string }[]; rows: Record<string, any>[] }

export default function Reports() {
  const { money } = useApp();
  const catalog = useAsync(() => api.get<ReportMeta[]>('/reports'), []);
  const scenarios = useAsync(() => api.get<Scenario[]>('/scenarios', { scenario_type: 'withdrawal' }), []);
  const [active, setActive] = useState<string | null>(null);
  const [scenarioId, setScenarioId] = useState<string>('');
  const params = (key: string) => (key === 'scenario_projection' ? { scenario_id: scenarioId || scenarios.data?.[0]?.id } : {});
  const view = useAsync(() => (active ? api.get<ReportData>(`/reports/${active}`, params(active)) : Promise.resolve(null)), [active, scenarioId]);

  const cell = (v: any, type: string) => {
    if (v === null || v === undefined || v === '') return '—';
    if (type === 'money') return money(v, { mode: 'full' });
    if (type === 'percent') return `${Number(v).toFixed(2)}%`;
    if (type === 'date') return fmtDate(v);
    if (type === 'bool') return v ? 'Yes' : 'No';
    return String(v);
  };

  return (
    <>
      <PageHeader title="Financial Reports" sub="View, print, or export any report as CSV or Excel. Exports are generated on your server — nothing is sent elsewhere." />
      <Async state={catalog}>
        {(items) => (
          <div className="grid g3 no-print">
            {items.map((r) => (
              <Card key={r.key} title={r.title} sub={r.description}>
                {r.key === 'scenario_projection' && (
                  <select style={{ marginBottom: 10 }} value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} aria-label="Scenario">
                    {(scenarios.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
                <div className="row wrap">
                  <button className="btn btn-sm" onClick={() => setActive(r.key)}><Eye size={14} strokeWidth={1.5} /> View</button>
                  <a className="btn btn-sm" href={api.url(`/reports/${r.key}`, { format: 'csv', ...params(r.key) })}><FileText size={14} strokeWidth={1.5} /> CSV</a>
                  <a className="btn btn-sm" href={api.url(`/reports/${r.key}`, { format: 'xlsx', ...params(r.key) })}><FileSpreadsheet size={14} strokeWidth={1.5} /> Excel</a>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Async>
      {active && (
        <div style={{ marginTop: 20 }}>
          <Async state={view}>
            {(d) =>
              d && (
                <Card flush title={d.title} sub={`Generated ${fmtDate(new Date().toISOString())}`} actions={<button className="btn btn-sm no-print" onClick={() => window.print()}><Printer size={14} strokeWidth={1.5} /> Print</button>}>
                  <DataTable
                    rows={d.rows.map((r, i) => ({ ...r, __i: i }))}
                    rowKey={(r) => r.__i}
                    columns={d.columns.map((c) => ({
                      key: c.key,
                      header: c.header,
                      align: ['money', 'percent', 'int'].includes(c.type) ? ('right' as const) : undefined,
                      render: (r: Record<string, any>) => cell(r[c.key], c.type),
                      sortValue: (r: Record<string, any>) => (['money', 'percent', 'int'].includes(c.type) ? Number(r[c.key] ?? 0) : String(r[c.key] ?? '')),
                    }))}
                  />
                </Card>
              )
            }
          </Async>
        </div>
      )}
    </>
  );
}
