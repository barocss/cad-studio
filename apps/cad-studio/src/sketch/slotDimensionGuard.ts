export type SlotWidthValidationResult =
  | { ok: true; widthMm: number }
  | {
      ok: false;
      restoredWidthMm: number;
      validationKey: 'sketch.slot.widthMustBePositive';
    };

export function validateSlotWidthInput(
  rawValue: number,
  previousValidWidthMm: number,
): SlotWidthValidationResult {
  if (!Number.isFinite(rawValue) || rawValue <= 0) {
    return {
      ok: false,
      restoredWidthMm: previousValidWidthMm,
      validationKey: 'sketch.slot.widthMustBePositive',
    };
  }
  return { ok: true, widthMm: rawValue };
}
