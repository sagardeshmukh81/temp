import { useState } from 'react';
import { Camera, Download, Trash2 } from 'lucide-react';
import { TrendChart } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Async, Card, Field, PageHeader, PositionBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { fmtDate, todayISO } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { NetWorthPoint, Snapshot } from '../../lib/types';

const monthLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export default function HistoricalNetWorth() {
  const { money, toast, confirm } = useApp();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [snapDate, setSnapDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const hist = useAsync(() => api.get<{ series: NetWorthPoint[]; snapshots: Snapshot[]; start: string; end: string }>('/networth/history', { start: start || undefined, end: end || undefined }), [start, end]);

  const snap = async () => {
    try {
      await api.post('/snapshots', { snapshot_date: snapDate, note: note || null });
      toast('Snapshot recorded');
      setNote('');
      hist.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const del = async (s: Snapshot) => {
    if (!(await confirm({ title: 'Delete snapshot?', message: `The frozen figures for ${fmtDate(s.snapshot_date)} will be removed. Underlying records are not affected.`, danger: true, confirmLabel: 'Delete' }))) return;
    await api.del(`/snapshots/${s.id}`);
    hist.reload();
  };

  return (
    <>
      <PageHeader title="Historical Net Worth" sub="Month-end positions rebuilt from dated valuations, plus frozen snapshots you record.">
        <PositionBadge type="historical" />
        <input type="date" style={{ width: 150 }} value={start} max={todayISO()} onChange={(e) => setStart(e.target.value)} aria-label="From" />
        <span className="muted">to</span>
        <input type="date" style={{ width: 150 }} value={end} max={todayISO()} onChange={(e) => setEnd(e.target.value)} aria-label="To" />
        <a className="btn" href={api.url('/reports/networth_history', { format: 'xlsx', start: start || undefined, end: end || undefined })}><Download size={15} strokeWidth={1.5} /> Excel</a>
      </PageHeader>
      <Async state={hist}>
        {(h) => (
          <div className="stack">
            <Card title="Net worth over time" sub={`${fmtDate(h.start)} – ${fmtDate(h.end)}`}>
              <TrendChart
                data={h.series.map((x) => ({ date: x.date, net: Number(x.net_worth), assets: Number(x.total_assets), liab: Number(x.total_liabilities) }))}
                xKey="date"
                xFormatter={monthLabel}
                tipTitle={fmtDate}
                height={320}
                series={[{ key: 'net', label: 'Net worth', colorIndex: 0 }, { key: 'assets', label: 'Total assets', colorIndex: 2 }, { key: 'liab', label: 'Liabilities', colorIndex: 7 }]}
              />
            </Card>
            <Card title="Portfolio progression" sub="Current vs retirement assets">
              <TrendChart
                area
                data={h.series.map((x) => ({ date: x.date, current: Number(x.current_assets), retirement: Number(x.retirement_assets) }))}
                xKey="date"
                xFormatter={monthLabel}
                tipTitle={fmtDate}
                height={280}
                series={[{ key: 'retirement', label: 'Retirement', colorIndex: 0 }, { key: 'current', label: 'Current', colorIndex: 2 }]}
              />
            </Card>
            <div className="grid g2">
              <Card flush title="Month-end values">
                <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                  <DataTable
                    rows={[...h.series].reverse()}
                    rowKey={(r) => r.date}
                    columns={[
                      { key: 'd', header: 'Date', render: (r) => fmtDate(r.date) },
                      { key: 'a', header: 'Assets', align: 'right', render: (r) => money(r.total_assets) },
                      { key: 'l', header: 'Liabilities', align: 'right', render: (r) => money(r.total_liabilities) },
                      { key: 'n', header: 'Net worth', align: 'right', render: (r) => <b>{money(r.net_worth)}</b> },
                    ]}
                  />
                </div>
              </Card>
              <Card flush title="Snapshots" sub="Frozen positions — kept even if records are later corrected">
                <div style={{ padding: '0 20px 14px' }} className="row wrap">
                  <Field label="Date"><input type="date" value={snapDate} max={todayISO()} onChange={(e) => setSnapDate(e.target.value)} /></Field>
                  <div style={{ flex: 1, minWidth: 140 }}><Field label="Note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Year-end review" /></Field></div>
                  <button className="btn btn-primary" style={{ alignSelf: 'flex-end' }} onClick={snap}><Camera size={15} strokeWidth={1.5} /> Record snapshot</button>
                </div>
                <DataTable
                  rows={[...h.snapshots].reverse()}
                  rowKey={(s) => s.id}
                  empty="No snapshots yet."
                  columns={[
                    { key: 'd', header: 'Date', render: (s) => (<>{fmtDate(s.snapshot_date)}{s.note && <span className="sub">{s.note}</span>}</>) },
                    { key: 'a', header: 'Assets', align: 'right', render: (s) => money(s.total_assets) },
                    { key: 'r', header: 'Retirement', align: 'right', render: (s) => money(s.retirement_corpus) },
                    { key: 'n', header: 'Net worth', align: 'right', render: (s) => <b>{money(s.net_worth)}</b> },
                    { key: 'x', header: '', render: (s) => <button className="icon-btn ghost danger" aria-label="Delete snapshot" onClick={() => del(s)}><Trash2 size={15} strokeWidth={1.5} /></button> },
                  ]}
                />
              </Card>
            </div>
          </div>
        )}
      </Async>
    </>
  );
}
