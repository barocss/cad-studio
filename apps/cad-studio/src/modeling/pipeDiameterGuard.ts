export type PipeDiameterCheckResult =
  | { ok: true; diameterMm: number; fieldValueMm: number }
  | {
      ok: false;
      diameterMm: number;
      fieldValueMm: number;
      reasonKey: 'pipe.diameter.mustBePositive';
    };

export function validatePipeDiameterInput(
  rawDiameterMm: number,
  previousValidDiameterMm: number,
): PipeDiameterCheckResult {
  const safePrev =
    Number.isFinite(previousValidDiameterMm) && previousValidDiameterMm > 0
      ? previousValidDiameterMm
      : 8;

  if (!Number.isFinite(rawDiameterMm) || rawDiameterMm <= 0) {
    return {
      ok: false,
      diameterMm: safePrev,
      fieldValueMm: safePrev,
      reasonKey: 'pipe.diameter.mustBePositive',
    };
  }

  return {
    ok: true,
    diameterMm: rawDiameterMm,
    fieldValueMm: rawDiameterMm,
  };
}
