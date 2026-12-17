export type DisplayLengthUnit = 'mm' | 'in';

export const MM_PER_INCH = 25.4;

/**
 * Formats a length in millimeters into the active display unit (mm or in)
 * so section offsets and grid spacing update immediately when units change.
 */
export function formatLengthInUnit(valueMm: number, unit: DisplayLengthUnit, decimals?: number): string {
  if (!Number.isFinite(valueMm)) {
    return unit === 'in' ? '0in' : '0mm';
  }
  const converted = unit === 'in' ? valueMm / MM_PER_INCH : valueMm;
  const digits = decimals ?? (unit === 'in' ? 3 : 1);
  return `${Number(converted.toFixed(digits))}${unit}`;
}

export function formatGridStepLabel(stepMm: number, unit: DisplayLengthUnit): string {
  return formatLengthInUnit(stepMm, unit, unit === 'in' ? 3 : 2);
}
