export type PrimitiveValidationResult =
  | { ok: true }
  | { ok: false; code: 'INVALID_DIMENSION'; messageKey: string };

export function validateSphereRadius(radiusMm: number): PrimitiveValidationResult {
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    return {
      ok: false,
      code: 'INVALID_DIMENSION',
      messageKey: 'primitive.sphere.radiusMustBePositive',
    };
  }
  return { ok: true };
}
