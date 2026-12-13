import { fmt } from '@barocss/cad-model/engine/doc';

const NEAR_ZERO_EPS = 1e-9;

/** Clamp floating-point epsilon noise (e.g. 1.78e-15 from B-Rep transforms) to exact 0. */
export function clampMeasureZero(value: number): number {
  return Math.abs(value) < NEAR_ZERO_EPS ? 0 : value;
}

/** Keep the existing display text, except when it hides a finite nonzero quantity. */
export function quantityText(value: number, text = fmt(value)): string {
  const cleaned = clampMeasureZero(value);
  if (cleaned === 0) return '0';
  return Number.isFinite(cleaned) && cleaned !== 0 && Number(text.replace(/,/g, '')) === 0
    ? cleaned.toExponential(2) : text;
}

export function measureQuantityText(value: number, digits: 2 | 3): string {
  const cleaned = clampMeasureZero(value);
  if (cleaned === 0) return '0';
  const factor = 10 ** digits;
  return quantityText(cleaned, fmt(Math.round(cleaned * factor) / factor));
}
