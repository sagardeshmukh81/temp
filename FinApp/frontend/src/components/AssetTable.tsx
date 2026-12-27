import type { ReactNode } from 'react';
import { ArchiveRestore, Archive, History, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { fmtDate, label } from '../lib/format';
import { sumStr } from '../lib/money';
import type { Asset } from '../lib/types';
import { DataTable, type Column } from './DataTable';
import { Pill } from './ui';

const IC = { size: 15, strokeWidth: 1.5 };

export function liquidityPill(a: Asset) {
  const tone = a.liquidity_type === 'emergency_fund' ? 'warn' : a.liquidity_type === 'illiquid' ? 'info' : 'pos';
  return <Pill tone={tone}>{label(a.liquidity_type)}</Pill>;
}

export function holderCell(a: Asset) {
  return (
    <>
      {a.account_holder?.name ?? <span className="muted">—</span>}
      {a.ownership.length > 0 && <span className="sub">Joint: {a.ownership.map((o) => `${o.name} ${Number(o.share_percent)}%`).join(', ')}</span>}
    </>
  );
}

export function AssetTable({ rows, extraColumns = [], onEdit, onHistory, onChanged, valueHeader = 'Value', readOnly }: {
  rows: Asset[];
  extraColumns?: Column<Asset>[];
  onEdit?: (a: Asset) => void;
  onHistory: (a: Asset) => void;
  onChanged: () => void;
  valueHeader?: string;
  readOnly?: (a: Asset) => ReactNode | null;
}) {
  const { money, confirm, toast } = useApp();
  const counted = rows.filter((r) => r.counted);
  const sum = sumStr(counted.map((r) => r.current_value));

  const close = async (a: Asset) => {
    const ok = await confirm({
      title: 'Close this record?',
      message: 'It will be excluded from current totals from today, but its full valuation history stays available for historical reports.',
      confirmLabel: 'Close record',
    });
    if (!ok) return;
    try {
      await api.del(`/assets/${a.id}`);
      toast('Record closed');
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const purge = async (a: Asset) => {
    const ok = await confirm({
      title: 'Delete permanently?',
      message: (
        <>
          <b>{a.description}</b> and all of its valuation history will be removed. Use this only for records created by mistake — to retire a real
          account, close it instead.
        </>
      ),
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/assets/${a.id}`, { permanent: true });
      toast('Record deleted');
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const reopen = async (a: Asset) => {
    try {
      await api.post(`/assets/${a.id}/reopen`);
      toast('Record reopened');
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const columns: Column<Asset>[] = [
    {
      key: 'description',
      header: 'Description',
      sortValue: (a) => a.description.toLowerCase(),
      render: (a) => (
        <>
          <span style={{ fontWeight: 600 }}>{a.description}</span>
          <span className="sub">
            {a.category?.name ?? 'Uncategorised'}
            {!a.active && ` · closed ${fmtDate(a.closed_date)}`}
            {!a.include_in_net_worth && ' · excluded from totals'}
          </span>
        </>
      ),
      footer: `${rows.length} record${rows.length === 1 ? '' : 's'}`,
    },
    {
      key: 'institution',
      header: 'Institution',
      sortValue: (a) => a.institution?.name ?? '',
      render: (a) => (
        <>
          {a.institution?.name ?? <span className="muted">—</span>}
          {a.branch && <span className="sub">{a.branch}</span>}
        </>
      ),
    },
    { key: 'holder', header: 'Account holder', sortValue: (a) => a.account_holder?.name ?? '', render: holderCell },
    { key: 'nominee', header: 'Nominee', render: (a) => a.nominee?.name ?? <span className="muted">—</span> },
    ...extraColumns,
    {
      key: 'value',
      header: valueHeader,
      align: 'right',
      sortValue: (a) => (a.current_value === null ? null : Number(a.current_value)),
      render: (a) => (a.current_value === null ? <Pill tone="warn">Missing</Pill> : money(a.current_value)),
      footer: (
        <>
          {money(sum.total)}
          {sum.missing > 0 && <span className="sub">{sum.missing} missing</span>}
        </>
      ),
    },
    { key: 'updated', header: 'Last updated', sortValue: (a) => a.valuation_date ?? '', render: (a) => fmtDate(a.valuation_date) },
    {
      key: 'actions',
      header: '',
      render: (a) => {
        const ro = readOnly?.(a);
        return (
          <div className="row-actions" onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn ghost" title="Valuation history" aria-label="Valuation history" onClick={() => onHistory(a)}>
              <History {...IC} />
            </button>
            {ro ?? (
              <>
                {onEdit && (
                  <button className="icon-btn ghost" title="Edit" aria-label="Edit" onClick={() => onEdit(a)}>
                    <Pencil {...IC} />
                  </button>
                )}
                {a.active ? (
                  <button className="icon-btn ghost" title="Close (keep history)" aria-label="Close" onClick={() => close(a)}>
                    <Archive {...IC} />
                  </button>
                ) : (
                  <button className="icon-btn ghost" title="Reopen" aria-label="Reopen" onClick={() => reopen(a)}>
                    <ArchiveRestore {...IC} />
                  </button>
                )}
                <button className="icon-btn ghost danger" title="Delete permanently" aria-label="Delete permanently" onClick={() => purge(a)}>
                  <Trash2 {...IC} />
                </button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(a) => a.id}
      rowClass={(a) => (a.active ? '' : 'inactive')}
      footer
      defaultSort={{ key: 'value', dir: 'desc' }}
      empty="No records yet — add your first one."
    />
  );
}
