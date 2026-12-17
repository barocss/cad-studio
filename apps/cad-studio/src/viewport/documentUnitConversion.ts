export type DocumentLengthUnit = 'mm' | 'in';

const MM_PER_INCH = 25.4;

export const CANONICAL_EXPORT_FORMATS = [
  'stl',
  'obj',
  'glb',
  '3mf',
  'step',
  'pack-and-go',
] as const;

export function formatLengthForUnit(
  valueMm: number,
  unit: DocumentLengthUnit,
): string {
  const converted = unit === 'in' ? valueMm / MM_PER_INCH : valueMm;
  const rounded = Math.round(converted * 1000) / 1000;
  return `${rounded} ${unit}`;
}

export function formatAreaForUnit(
  areaMm2: number,
  unit: DocumentLengthUnit,
): string {
  const converted = unit === 'in' ? areaMm2 / (MM_PER_INCH * MM_PER_INCH) : areaMm2;
  const rounded = Math.round(converted * 100) / 100;
  const suffix = unit === 'in' ? 'in²' : 'mm²';
  return `${rounded} ${suffix}`;
}
