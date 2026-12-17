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
  const parsed = typeof rawWidth === 'number' ? rawWidth : Number(rawWidth.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      ok: false,
      restoredWidthMm: previousValidWidthMm,
      reasonKey: 'sketch.slot.widthMustBePositive',
    };
  }
  return { ok: true, widthMm: parsed };
}
