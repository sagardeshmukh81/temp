// Isolated decimal.js constructor for financial calculations (40 significant digits).
// Using a clone keeps these settings from leaking into any other decimal.js usage.
import Decimal from 'decimal.js';

export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof Dec>;

export const ZERO = new Dec(0);
export const ONE = new Dec(1);
export const HUNDRED = new Dec(100);
export const TWELVE = new Dec(12);

/** Convert a UI number/string to Decimal via its string form (never via binary float maths). */
export function d(x: number | string | null | undefined): Dec {
  if (x === null || x === undefined || x === '') return ZERO;
  return new Dec(typeof x === 'number' ? String(x) : x.replace(/,/g, ''));
}

/** Round to paise and hand back a JS number for display/charting only. */
export function money(x: Dec): number {
  return x.toDecimalPlaces(2).toNumber();
}

export function pct(x: Dec): number {
  return x.toDecimalPlaces(4).toNumber();
}
