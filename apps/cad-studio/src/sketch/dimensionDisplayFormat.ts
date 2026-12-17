export function formatDimensionForReedit(
  authoredValueMm: number | null | undefined,
  measuredValueMm: number,
  maxDecimals: number = 2,
): string {
  const candidate =
    typeof authoredValueMm === 'number' && Number.isFinite(authoredValueMm) && authoredValueMm > 0
      ? authoredValueMm
      : measuredValueMm;

  if (!Number.isFinite(candidate)) return '0';
  const decimals = Math.max(0, Math.min(6, Math.floor(maxDecimals)));
  const factor = 10 ** decimals;
  const rounded = Math.round(candidate * factor) / factor;
  return Number.isInteger(rounded) ? String(rounded) : String(Number(rounded.toFixed(decimals)));
}
