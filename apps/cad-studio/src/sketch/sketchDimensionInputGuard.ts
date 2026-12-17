export type SketchDimensionParseResult =
  | { ok: true; valueMm: number }
  | {
      ok: false;
      restoredValueMm: number;
      reasonKey: 'sketch.dimension.empty' | 'sketch.dimension.mustBePositive';
    };

export function parseSketchDimensionInput(
  rawText: string,
  previousValidMm: number,
): SketchDimensionParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      restoredValueMm: previousValidMm,
      reasonKey: 'sketch.dimension.empty',
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      ok: false,
      restoredValueMm: previousValidMm,
      reasonKey: 'sketch.dimension.mustBePositive',
    };
  }
  return { ok: true, valueMm: parsed };
}
