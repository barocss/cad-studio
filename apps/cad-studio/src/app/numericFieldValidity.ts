export interface NumericFieldBounds {
  minExclusive?: number;
  minInclusive?: number;
  maxInclusive?: number;
  required?: boolean;
}

export function isNumericFieldInvalid(
  value: number | null | undefined,
  bounds: NumericFieldBounds = { minExclusive: 0, required: true },
): boolean {
  if (value === null || value === undefined) {
    return Boolean(bounds.required);
  }
  if (!Number.isFinite(value)) return true;
  if (bounds.minExclusive !== undefined && value <= bounds.minExclusive) return true;
  if (bounds.minInclusive !== undefined && value < bounds.minInclusive) return true;
  if (bounds.maxInclusive !== undefined && value > bounds.maxInclusive) return true;
  return false;
}
