export interface FilletRadiusFieldState {
  radiusMm: number;
  isInvalid: boolean;
  errorKey: string | null;
}

export function evaluateSketchFilletRadiusState(
  radiusMm: number,
  maxAllowedRadiusMm: number,
): FilletRadiusFieldState {
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    return {
      radiusMm,
      isInvalid: true,
      errorKey: 'sketch.fillet.radiusMustBePositive',
    };
  }
  if (Number.isFinite(maxAllowedRadiusMm) && radiusMm > maxAllowedRadiusMm) {
    return {
      radiusMm,
      isInvalid: true,
      errorKey: 'sketch.fillet.radiusExceedsCorner',
    };
  }
  return {
    radiusMm,
    isInvalid: false,
    errorKey: null,
  };
}
