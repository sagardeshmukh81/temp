import { useMemo, useState } from 'react';
import { AllocationDonut, HBarChart, StackedBars } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Async, Card, Kpi, PageHeader, Pill, Seg } from '../../components/ui';
import { api } from '../../lib/api';
import { useApp } from '../../lib/AppContext';
import { label, percent } from '../../lib/format';
import { useAsync, useLocalState } from '../../lib/hooks';
import type { ExpenseSummary, TrendPoint } from '../../lib/types';
import { ExclusionPicker } from '../Expenses';

const monthLabel = (p: string) => new Date(`${p}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export default function ExpenseAnalytics() {
  const { money, expenseCategories } = useApp();
  const [exclude, setExclude] = useLocalState<number[]>('finapp.expense.exclude', []);
  const [months, setMonths] = useState<'12' | '24' | '60'>('24');
  const ex = exclude.join(',');
  const summary = useAsync(() => api.get<ExpenseSummary>('/expenses/summary', { exclude_category_ids: ex }), [ex]);
  const trend = useAsync(() => api.get<{ monthly: TrendPoint[]; annual: TrendPoint[] }>('/expenses/trend', { months, exclude_category_ids: ex }), [ex, months]);

  const essential = useMemo(() => {
    if (!summary.data) return [];
    const ess = new Map(expenseCategories.map((c) => [c.name, c.is_essential]));
    let e = 0;
    let d = 0;
    summary.data.by_category.forEach((g) => (ess.get(g.key) === false ? (d += Number(g.monthly)) : (e += Number(g.monthly))));
    return [{ key: 'Essential', value: e }, { key: 'Discretionary', value: d }];
  }, [summary.data, expenseCategories]);

  return (
    <>
      <PageHeader title="Expense Analytics" sub="Recurring run-rate and one-time spend over time, by category and person. Edits create new versions, so trends reflect the amounts in force at each point in time.">
        <ExclusionPicker value={exclude} onChange={setExclude} />
        <Seg value={months} onChange={setMonths} items={[{ value: '12', label: '12 mo' }, { value: '24', label: '24 mo' }, { value: '60', label: '5 yrs' }]} />
      </PageHeader>
      <Async state={summary}>
        {(s) => (
          <>
            <div className="kpi-grid" style={{ marginBottom: 16 }}>
              <Kpi label="Monthly recurring" value={money(s.monthly_total)} foot={exclude.length ? <Pill tone="info">{exclude.length} categories excluded</Pill> : undefined} />
              <Kpi label="Annual recurring" value={money(s.annual_total)} />
              <Kpi label="One-time (all time)" value={money(s.one_time_all.total)} foot={`${s.one_time_all.count} items, tracked separately`} />
              <Kpi label="Discretionary share" value={percent(essential[1] && (essential[0].value + essential[1].value) ? (essential[1].value / (essential[0].value + essential[1].value)) * 100 : null)} foot="Based on category settings" />
            </div>
            <div className="grid g3" style={{ marginBottom: 16 }}>
              <Card title="By category"><AllocationDonut data={s.by_category.map((g) => ({ key: g.key, value: g.monthly }))} height={190} /></Card>
              <Card title="By person"><AllocationDonut data={s.by_person.map((g) => ({ key: g.key, value: g.monthly }))} height={190} /></Card>
              <Card title="Essential vs discretionary"><AllocationDonut data={essential} height={190} /></Card>
            </div>
          </>
        )}
      </Async>
      <div className="stack">
        <Card title="Monthly trend" sub="Recurring monthly run-rate + one-time spend in the month">
          <Async state={trend}>
            {(t) => (
              <StackedBars
                data={t.monthly.map((p) => ({ period: p.period, recurring: Number(p.recurring), one_time: Number(p.one_time) }))}
                xKey="period"
                xFormatter={monthLabel}
                series={[{ key: 'recurring', label: 'Recurring', colorIndex: 0 }, { key: 'one_time', label: 'One-time', colorIndex: 1 }]}
              />
            )}
          </Async>
        </Card>
        <div className="grid g2">
          <Card flush title="Annual trend" sub="Calendar years; partial years are flagged">
            <Async state={trend}>
              {(t) => (
                <DataTable
                  rows={t.annual}
                  rowKey={(r) => r.period}
                  columns={[
                    { key: 'y', header: 'Year', render: (r) => (<>{r.period} {r.partial && <Pill tone="info">{r.months} months</Pill>}</>) },
                    { key: 'r', header: 'Recurring', align: 'right', render: (r) => money(r.recurring) },
                    { key: 'o', header: 'One-time', align: 'right', render: (r) => money(r.one_time) },
                    { key: 't', header: 'Total', align: 'right', render: (r) => money(Number(r.recurring) + Number(r.one_time)) },
                  ]}
                />
              )}
            </Async>
          </Card>
          <Card title="Recurring by frequency" sub="Monthly equivalent">
            <Async state={summary}>{(s) => <HBarChart data={s.by_frequency.map((g) => ({ key: g.key, value: g.monthly }))} labelOf={label} />}</Async>
          </Card>
        </div>
      </div>
    </>
  );
}
