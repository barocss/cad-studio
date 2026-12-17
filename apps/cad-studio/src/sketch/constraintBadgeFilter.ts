export interface SketchLineSegment {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface BadgePlacement {
  readonly showHorizontal: boolean;
  readonly showVertical: boolean;
  readonly offsetPx: readonly [number, number];
}

export const DEFAULT_AXIS_TOLERANCE_DEG = 0.5;

/**
 * Determines whether horizontal (H) or vertical (V) constraint badges apply to a
 * sketch segment and returns a non-overlapping offset relative to the length label.
 */
export function resolveConstraintBadgePlacement(
  seg: SketchLineSegment,
  angleToleranceDeg: number = DEFAULT_AXIS_TOLERANCE_DEG,
  labelClearancePx: number = 14,
): BadgePlacement {
  const dx = seg.x1 - seg.x0;
  const dy = seg.y1 - seg.y0;
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len <= 1e-9) {
    return { showHorizontal: false, showVertical: false, offsetPx: [0, 0] };
  }

  const angleFromHorizontalDeg = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
  const showHorizontal = angleFromHorizontalDeg <= angleToleranceDeg;
  const showVertical = Math.abs(90 - angleFromHorizontalDeg) <= angleToleranceDeg;

  // Offset perpendicular to the segment so H/V badge never overlaps the centered length label.
  const nx = -dy / len;
  const ny = dx / len;
  const offsetPx: [number, number] = [nx * labelClearancePx, ny * labelClearancePx];

  return { showHorizontal, showVertical, offsetPx };
}
