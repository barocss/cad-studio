import { fmt } from '@barocss/cad-model/doc';

export type DisplayLengthUnit = 'mm' | 'in' | 'cm' | 'm';

const MM_PER_UNIT: Readonly<Record<DisplayLengthUnit, number>> = Object.freeze({
  mm: 1,
  in: 25.4,
  cm: 10,
  m: 1000,
});

/** Normalizes document unit tokens (`'inch'`, `'in'`, `'cm'`, `'m'`, `'mm'`) into canonical display suffix. */
export function normalizeLengthUnit(raw?: string | null): DisplayLengthUnit {
  if (!raw) return 'mm';
  const lower = raw.toLowerCase();
  if (lower === 'inch' || lower === 'in') return 'in';
  if (lower === 'cm') return 'cm';
  if (lower === 'm') return 'm';
  return 'mm';
}

/** Converts a millimetre value into the active display unit. */
export function mmToDisplayUnit(mm: number, unit?: string | null): number {
  const u = normalizeLengthUnit(unit);
  return mm / MM_PER_UNIT[u];
}

/** Converts a value in the active display unit back to millimetres. */
export function displayUnitToMm(value: number, unit?: string | null): number {
  const u = normalizeLengthUnit(unit);
  return value * MM_PER_UNIT[u];
}

/** Formats a millimetre length value with the active display unit suffix (e.g. `-41.5 mm` or `-1.63 in`). */
export function formatLengthInUnit(mm: number, unit?: string | null): string {
  const u = normalizeLengthUnit(unit);
  const converted = mmToDisplayUnit(mm, u);
  if (!Number.isFinite(converted)) return `0 ${u}`;
  if (u === 'mm') return `${fmt(converted)} mm`;
  const precision = u === 'm' ? 1000 : 100;
  const rounded = (Math.sign(converted) * Math.round(Math.abs(converted) * precision)) / precision;
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return `${clean} ${u}`;
}

/** Formats a grid snap step (stored in mm) in the active display unit (e.g. `1 mm` or `0.04 in`). */
export function formatGridStepInUnit(stepMm: number, unit?: string | null): string {
  const u = normalizeLengthUnit(unit);
  if (u === 'mm') return `${fmt(stepMm)} mm`;
  const converted = mmToDisplayUnit(stepMm, u);
  if (!Number.isFinite(converted)) return `0 ${u}`;
  const precision = Math.abs(converted) < 0.01 ? 10000 : Math.abs(converted) < 0.1 ? 1000 : 100;
  const rounded = Math.round(converted * precision) / precision;
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return `${clean} ${u}`;
}
