export type DrawingSnapKind = 'endpoint' | 'center' | 'edge-mid';

export interface DrawingSnapTarget {
  readonly id: string;
  readonly kind: DrawingSnapKind;
  readonly x: number;
  readonly y: number;
}

export interface DrawingSnapResult {
  readonly snapped: boolean;
  readonly target?: DrawingSnapTarget;
  readonly distance: number;
}

export const DEFAULT_DRAWING_SNAP_TOLERANCE_MM = 8;

/**
 * Finds the nearest snap target (endpoint, circle center, or edge midpoint) in an
 * orthographic drawing view (TOP/FRONT/RIGHT) for linear dimension placement.
 */
export function findNearestDrawingSnap(
  clickX: number,
  clickY: number,
  targets: readonly DrawingSnapTarget[],
  toleranceMm: number = DEFAULT_DRAWING_SNAP_TOLERANCE_MM,
): DrawingSnapResult {
  const safeTol = Math.max(0.5, Number.isFinite(toleranceMm) ? toleranceMm : DEFAULT_DRAWING_SNAP_TOLERANCE_MM);
  let best: DrawingSnapTarget | undefined;
  let bestDist = Infinity;

  for (const target of targets) {
    const dist = Math.hypot(target.x - clickX, target.y - clickY);
    if (dist <= safeTol && dist < bestDist) {
      bestDist = dist;
      best = target;
    }
  }

  if (!best) {
    return { snapped: false, distance: Infinity };
  }
  return { snapped: true, target: best, distance: bestDist };
}
