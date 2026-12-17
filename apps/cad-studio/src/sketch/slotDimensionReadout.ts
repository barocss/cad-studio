export interface SlotReadoutInput {
  readonly overallLengthMm: number;
  readonly widthMm?: number;
  readonly radiusMm?: number;
  readonly areaMm2?: number;
}

export interface SlotReadout {
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly label: string;
}

/**
 * Resolves a consistent non-zero slot width from explicit width, radius, or area
 * so inspector labels never show contradictory values like "44.4 × 0".
 */
export function resolveSlotDimensionReadout(input: SlotReadoutInput): SlotReadout {
  const lengthMm = Math.max(0, Number.isFinite(input.overallLengthMm) ? input.overallLengthMm : 0);
  let widthMm = 0;

  if (typeof input.widthMm === 'number' && Number.isFinite(input.widthMm) && input.widthMm > 0) {
    widthMm = input.widthMm;
  } else if (typeof input.radiusMm === 'number' && Number.isFinite(input.radiusMm) && input.radiusMm > 0) {
    widthMm = input.radiusMm * 2;
  } else if (typeof input.areaMm2 === 'number' && Number.isFinite(input.areaMm2) && input.areaMm2 > 0 && lengthMm > 0) {
    // Approximate stadium width from area = (L - W)*W + pi*(W/2)^2 => solve quadratic for W > 0.
    const a = 1 - Math.PI / 4;
    const b = -lengthMm;
    const c = input.areaMm2;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const candidate = (-b - Math.sqrt(disc)) / (2 * a);
      if (candidate > 0 && candidate <= lengthMm) {
        widthMm = candidate;
      }
    }
  }

  const fmt = (n: number) => Number(n.toFixed(1)).toString();
  return {
    lengthMm,
    widthMm,
    label: `${fmt(lengthMm)} × ${fmt(widthMm)}`,
  };
}
