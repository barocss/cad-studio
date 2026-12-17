export const MIN_SKETCH_DIMENSION_MM = 0.5;

export type SketchDimensionValidationErrorCode = 'empty' | 'not_finite' | 'below_min';

export type SketchDimensionValidationResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly code: SketchDimensionValidationErrorCode; readonly min: number };

export type SketchDimensionErrorKey =
  | 'sketch.slot.errWidthMin'
  | 'sketch.slot.errLengthMin'
  | 'diagnostic.validation.gtZeroMm'
  | 'diagnostic.validation.enterValid';

/**
 * Validates numeric sketch dimension edits (#627, #642) without silently clamping
 * empty, zero, or negative inputs to 0.5 mm.
 */
export function validateSketchDimensionDraft(
  raw: string,
  min: number = MIN_SKETCH_DIMENSION_MM,
): SketchDimensionValidationResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, code: 'empty', min };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, code: 'not_finite', min };
  }
  if (value < min) {
    return { ok: false, code: 'below_min', min };
  }
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}

/**
 * Maps a field id and validation error code to an existing localized EN/KO i18n key.
 */
export function sketchDimensionErrorKey(
  fieldId: string,
  code: SketchDimensionValidationErrorCode,
): SketchDimensionErrorKey {
  if (code === 'below_min') {
    if (fieldId === 'slot-width') return 'sketch.slot.errWidthMin';
    if (fieldId === 'slot-length') return 'sketch.slot.errLengthMin';
    return 'diagnostic.validation.gtZeroMm';
  }
  return 'diagnostic.validation.enterValid';
}
