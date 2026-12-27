// Indian currency & number formatting (lakh/crore grouping, tabular display).

export type NumberMode = 'full' | 'compact';
export type Numeric = number | string | null | undefined;

export const MISSING = '—';

export function toNum(v: Numeric): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

const fullFmt = new Map<number, Intl.NumberFormat>();
function full(digits: number): Intl.NumberFormat {
  if (!fullFmt.has(digits)) {
    fullFmt.set(
      digits,
      new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: digits, maximumFractionDigits: digits }),
    );
  }
  return fullFmt.get(digits)!;
}

const plain = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/**
 * ₹ formatting.
 *  full:    ₹1,00,00,000
 *  compact: ₹2.70 Cr / ₹45.20 L / ₹80,000 (below one lakh stays in full)
 */
export function inr(v: Numeric, mode: NumberMode = 'full', paise = false): string {
  const n = toNum(v);
  if (n === null) return MISSING;
  if (mode === 'compact') {
    const abs = Math.abs(n);
    const sign = n < 0 ? '−' : '';
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  }
  return full(paise ? 2 : 0).format(n).replace('-', '−');
}

/** Short tick labels for chart axes: ₹2.7Cr, ₹45L, ₹80K. */
export function inrAxis(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  const trim = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, '');
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

export function num(v: Numeric, digits = 2): string {
  const n = toNum(v);
  if (n === null) return MISSING;
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(n);
}

export function percent(v: Numeric, digits = 1): string {
  const n = toNum(v);
  if (n === null) return MISSING;
  return `${n.toFixed(digits)}%`;
}

export function plainNumber(v: Numeric): string {
  const n = toNum(v);
  return n === null ? '' : plain.format(n);
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export function fmtDate(v: string | null | undefined): string {
  if (!v) return MISSING;
  const dt = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(dt.getTime()) ? v : dateFmt.format(dt);
}

export function todayISO(): string {
  const d = new Date();
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((new Date(`${toISO}T00:00:00`).getTime() - new Date(`${fromISO}T00:00:00`).getTime()) / 86_400_000);
}

export const LABELS: Record<string, string> = {
  bank_account: 'Bank / cash',
  investment: 'Investment',
  fixed_deposit: 'Fixed deposit',
  current: 'Current',
  retirement: 'Retirement',
  cash: 'Cash',
  emergency_fund: 'Emergency fund',
  liquid: 'Liquid',
  illiquid: 'Illiquid / locked',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
  one_time: 'One-time',
  equity: 'Equity',
  debt: 'Debt',
  hybrid: 'Hybrid',
  gold: 'Gold',
  arbitrage: 'Arbitrage',
  insurance: 'Insurance',
  other: 'Other',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  retirement_goal: 'Retirement',
  education: 'Education',
  major_purchase: 'Major purchase',
};

export const label = (k: string | null | undefined) => (k ? LABELS[k] ?? k : MISSING);
