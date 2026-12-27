// Exact sums of API decimal strings for table footers (decimal.js, never float addition).
import { Dec, ZERO } from '../calc/decimal';

export function sumStr(values: (string | null | undefined)[]): { total: string; missing: number } {
  let t = ZERO;
  let missing = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === '') missing++;
    else t = t.plus(new Dec(v));
  }
  return { total: t.toString(), missing };
}
