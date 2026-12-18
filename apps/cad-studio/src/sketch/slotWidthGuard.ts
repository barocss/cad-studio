export type SlotWidthValidationResult =
  | { ok: true; widthMm: number }
  | {
      ok: false;
      restoredWidthMm: number;
      reasonKey: 'sketch.slot.widthMustBePositive';
    };

export function validateSlotWidthInput(
  rawWidth: number | string,
  previousValidWidthMm: number,
): SlotWidthValidationResult {
  if (!Number.isFinite(previousValidWidthMm) || previousValidWidthMm <= 0) {
    throw new RangeError(
      `previousValidWidthMm must be a finite positive number, got ${previousValidWidthMm}`,
    );
  }

  const trimmed = typeof rawWidth === 'string' ? rawWidth.trim() : null;
  if (trimmed !== null && trimmed.length === 0) {
    return {
      ok: false,
      restoredWidthMm: previousValidWidthMm,
      reasonKey: 'sketch.slot.widthMustBePositive',
    };
  }

  const parsed = typeof rawWidth === 'number' ? rawWidth : Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      ok: false,
      restoredWidthMm: previousValidWidthMm,
      reasonKey: 'sketch.slot.widthMustBePositive',
    };
  }

  return { ok: true, widthMm: parsed };
}
