// Chart building blocks (Recharts). Categorical hues follow a validated fixed order
// (light & dark variants) and are assigned by entity order, never cycled. Every chart
// pairs colour with labels (legend with values, or direct labels) and has a hover tooltip.
import { type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../lib/AppContext';
import { inr, inrAxis, toNum } from '../lib/format';
import { Empty } from './ui';

const LIGHT = ['#5b3fd9', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#257de0', '#ec4647'];
const DARK = ['#9887ef', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#338ced', '#eb6263'];
const OTHER_LIGHT = '#9ca3af';
const OTHER_DARK = '#6b7280';

export function useChartTheme() {
  const { prefs } = useApp();
  const dark = prefs.theme === 'dark';
  return {
    series: dark ? DARK : LIGHT,
    other: dark ? OTHER_DARK : OTHER_LIGHT,
    grid: dark ? '#232a34' : '#eef0f3',
    axis: dark ? '#9ca3af' : '#6b7280',
    surface: dark ? '#161b22' : '#ffffff',
    neg: dark ? '#fb7185' : '#dc2626',
    warn: dark ? '#fbbf24' : '#b45309',
  };
}

export interface Slice {
  key: string;
  value: number;
}

/** Keep the 7 largest slices and fold the rest into "Other" (never a 9th generated hue). */
export function foldSlices(data: { key: string; value: number | string | null }[], keep = 7): Slice[] {
  const clean = data.map((d) => ({ key: d.key, value: toNum(d.value) ?? 0 })).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  if (clean.length <= keep + 1) return clean;
  const head = clean.slice(0, keep);
  const rest = clean.slice(keep).reduce((s, d) => s + d.value, 0);
  return [...head, { key: 'Other', value: rest }];
}

function TipBox({ title, rows }: { title: ReactNode; rows: { color?: string; name: string; value: string }[] }) {
  return (
    <div className="chart-tip">
      <div className="t">{title}</div>
      {rows.map((r) => (
        <div className="r" key={r.name}>
          <span>
            {r.color && <i style={{ background: r.color }} />}
            {r.name}
          </span>
          <b>{r.value}</b>
        </div>
      ))}
    </div>
  );
}

export function AllocationDonut({ data, height = 220, emptyText = 'No values recorded yet.', labelOf }: {
  data: { key: string; value: number | string | null }[];
  height?: number;
  emptyText?: string;
  labelOf?: (k: string) => string;
}) {
  const t = useChartTheme();
  const { money } = useApp();
  const slices = foldSlices(data);
  const total = slices.reduce((s, d) => s + d.value, 0);
  if (!slices.length) return <Empty>{emptyText}</Empty>;
  const color = (i: number, k: string) => (k === 'Other' ? t.other : t.series[i % t.series.length]);
  const name = (k: string) => (labelOf ? labelOf(k) : k);
  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(160px, 220px) 1fr', alignItems: 'center' }}>
      <div style={{ height }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="key" innerRadius="62%" outerRadius="95%" stroke={t.surface} strokeWidth={2} isAnimationActive={false}>
              {slices.map((s, i) => (
                <Cell key={s.key} fill={color(i, s.key)} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TipBox
                    title={name(String(payload[0].name))}
                    rows={[
                      { name: 'Value', value: inr(payload[0].value as number) },
                      { name: 'Share', value: `${(((payload[0].value as number) / total) * 100).toFixed(1)}%` },
                    ]}
                  />
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="legend-list">
        {slices.map((s, i) => (
          <div className="li" key={s.key}>
            <span className="sw" style={{ background: color(i, s.key) }} />
            <span>{name(s.key)}</span>
            <span className="val num">{money(s.value)}</span>
            <span className="pct num">{((s.value / total) * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HBarChart({ data, height, labelOf }: { data: { key: string; value: number | string | null }[]; height?: number; labelOf?: (k: string) => string }) {
  const t = useChartTheme();
  const rows = data.map((d) => ({ key: labelOf ? labelOf(d.key) : d.key, value: toNum(d.value) ?? 0 })).filter((d) => d.value !== 0);
  if (!rows.length) return <Empty>No values recorded yet.</Empty>;
  const h = height ?? Math.max(120, rows.length * 34 + 30);
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 56, top: 4, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={t.grid} />
          <XAxis type="number" tickFormatter={inrAxis} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="key" width={130} tick={{ fill: t.axis, fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: 'rgba(91,63,217,0.06)' }} content={({ active, payload, label }) => (active && payload?.length ? <TipBox title={label} rows={[{ name: 'Value', value: inr(payload[0].value as number) }]} /> : null)} />
          <Bar dataKey="value" fill={t.series[0]} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} label={{ position: 'right', formatter: (v: number) => inrAxis(v), fill: t.axis, fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface SeriesDef {
  key: string;
  label: string;
  colorIndex?: number;
  color?: string;
  dashed?: boolean;
}

export interface Marker {
  x: number | string;
  label: string;
  tone: 'warn' | 'neg' | 'brand';
}

/** Multi-series line/area chart with crosshair tooltip, INR axis and optional vertical markers. */
export function TrendChart({ data, xKey, series, height = 300, area, markers = [], xFormatter, tipTitle, yFormatter }: {
  data: Record<string, any>[];
  xKey: string;
  series: SeriesDef[];
  height?: number;
  area?: boolean;
  markers?: Marker[];
  xFormatter?: (v: any) => string;
  tipTitle?: (x: any) => string;
  yFormatter?: (v: number) => string;
}) {
  const t = useChartTheme();
  if (!data.length) return <Empty>No data for this period.</Empty>;
  const colorOf = (s: SeriesDef, i: number) => s.color ?? t.series[(s.colorIndex ?? i) % t.series.length];
  const yf = yFormatter ?? inrAxis;
  const markerColor = (m: Marker) => (m.tone === 'neg' ? t.neg : m.tone === 'warn' ? t.warn : t.series[0]);
  const common = (
    <>
      <CartesianGrid vertical={false} stroke={t.grid} />
      <XAxis dataKey={xKey} tickFormatter={xFormatter} tick={{ fill: t.axis, fontSize: 11 }} axisLine={{ stroke: t.grid }} tickLine={false} minTickGap={18} />
      <YAxis tickFormatter={yf} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
      <Tooltip
        cursor={{ stroke: t.axis, strokeDasharray: '3 3' }}
        wrapperStyle={{ outline: 'none', zIndex: 5 }}
        allowEscapeViewBox={{ x: false, y: true }}
        content={({ active, payload, label }) =>
          active && payload?.length ? (
            <TipBox
              title={tipTitle ? tipTitle(label) : xFormatter ? xFormatter(label) : String(label)}
              rows={payload.map((p) => ({ name: String(p.name), color: p.color, value: yFormatter ? yFormatter(p.value as number) : inr(p.value as number) }))}
            />
          ) : null
        }
      />
      {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />}
      {markers.map((m) => (
        <ReferenceLine key={`${m.label}-${m.x}`} x={m.x} stroke={markerColor(m)} strokeDasharray="4 4" label={{ value: m.label, position: 'insideTopRight', fill: markerColor(m), fontSize: 11 }} />
      ))}
    </>
  );
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        {area ? (
          <AreaChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
            {common}
            {series.map((s, i) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colorOf(s, i)} fill={colorOf(s, i)} fillOpacity={0.1} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </AreaChart>
        ) : (
          <LineChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
            {common}
            {series.map((s, i) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colorOf(s, i)} strokeWidth={2} strokeDasharray={s.dashed ? '6 4' : undefined} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: t.surface }} isAnimationActive={false} connectNulls />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function StackedBars({ data, xKey, series, height = 280, xFormatter }: { data: Record<string, any>[]; xKey: string; series: SeriesDef[]; height?: number; xFormatter?: (v: any) => string }) {
  const t = useChartTheme();
  if (!data.length) return <Empty>No data for this period.</Empty>;
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis dataKey={xKey} tickFormatter={xFormatter} tick={{ fill: t.axis, fontSize: 11 }} axisLine={{ stroke: t.grid }} tickLine={false} minTickGap={8} />
          <YAxis tickFormatter={inrAxis} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
          <Tooltip
            cursor={{ fill: 'rgba(91,63,217,0.06)' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox title={xFormatter ? xFormatter(label) : String(label)} rows={payload.map((p) => ({ name: String(p.name), color: p.color, value: inr(p.value as number) }))} />
              ) : null
            }
          />
          {series.length > 1 && <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" fill={s.color ?? t.series[(s.colorIndex ?? i) % t.series.length]} stroke={t.surface} strokeWidth={1} radius={i === series.length - 1 ? [4, 4, 0, 0] : undefined} isAnimationActive={false} maxBarSize={36} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Percentile band (P10–P90) with median line for repeatable Monte Carlo runs. */
export function BandChart({ data, height = 300 }: { data: { year: number; band: [number, number]; p50: number; deterministic: number }[]; height?: number }) {
  const t = useChartTheme();
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={t.grid} />
          <XAxis dataKey="year" tick={{ fill: t.axis, fontSize: 11 }} tickLine={false} axisLine={{ stroke: t.grid }} tickFormatter={(v) => `Y${v}`} />
          <YAxis tickFormatter={inrAxis} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={`Year ${label}`}
                  rows={[
                    { name: 'P90 (optimistic)', value: inr((payload[0].payload as any).band[1]) },
                    { name: 'Median', value: inr((payload[0].payload as any).p50) },
                    { name: 'P10 (pessimistic)', value: inr((payload[0].payload as any).band[0]) },
                    { name: 'Fixed-return plan', value: inr((payload[0].payload as any).deterministic) },
                  ]}
                />
              ) : null
            }
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area dataKey="band" name="P10–P90 range" stroke="none" fill={t.series[0]} fillOpacity={0.14} isAnimationActive={false} />
          <Line dataKey="p50" name="Median" stroke={t.series[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="deterministic" name="Fixed-return plan" stroke={t.series[1]} strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
