import { arcOf, type P2, type SketchShape } from '@barocss/cad-model/sketch';

const STRAIGHT_BULGE_TOL = 1e-4;
const SEMICIRCLE_BULGE_TOL = 1e-3;
const REL_GEOM_TOL = 1e-3;
const MIN_EXTENT_MM = 1e-3;

function round4(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

function midpoint(p: P2, q: P2): [number, number] {
  return [round4((p[0] + q[0]) * 0.5), round4((p[1] + q[1]) * 0.5)];
}

/**
 * Detect whether a closed 4-vertex polygon loop is an exact analytic Slot:
 * - 2 opposite straight edges (`|bulge| <= 1e-4`) of equal length, anti-parallel,
 * - 2 opposite semicircular arcs (`|bulge| ≈ 1`, same sign) of equal diameter `2r`,
 * - perpendicular to the straight edges and curving OUTWARD from the slot interior.
 *
 * Returns a native `{ kind: 'slot', a, b, r, ... }` preserving `ids`, `construction`,
 * `expressions` (`length`/`width`), `dimHints`, and `pendingParams` when present,
 * or `null` if the polygon is NOT an exact analytic slot (zero false positives on
 * plain rectangles, rounded rectangles, or constrained polygons).
 */
export function detectAnalyticSlotFromPolygon(
  shape: SketchShape | null | undefined,
): Extract<SketchShape, { kind: 'slot' }> | null {
  if (!shape || shape.kind !== 'polygon') return null;
  if (!shape.closed || shape.pending || shape.ellipse || shape.spline || shape.fromRectangle) return null;
  if (shape.points.length !== 4 || !shape.bulges || shape.bulges.length !== 4) return null;
  if (
    (shape.rules && shape.rules.length > 0) ||
    (shape.lengths && Object.keys(shape.lengths).length > 0) ||
    (shape.radii && Object.keys(shape.radii).length > 0) ||
    Boolean(shape.beziers?.some(Boolean))
  ) {
    return null;
  }

  const pts = shape.points as readonly P2[];
  const b = shape.bulges;

  const isStraight = (v: number) => Number.isFinite(v) && Math.abs(v) <= STRAIGHT_BULGE_TOL;
  const isSemi = (v: number) => Number.isFinite(v) && Math.abs(Math.abs(v) - 1) <= SEMICIRCLE_BULGE_TOL;

  let straightA: number;
  let arcA: number;
  let straightB: number;
  let arcB: number;

  if (isStraight(b[0]!) && isSemi(b[1]!) && isStraight(b[2]!) && isSemi(b[3]!)) {
    straightA = 0;
    arcA = 1;
    straightB = 2;
    arcB = 3;
  } else if (isSemi(b[0]!) && isStraight(b[1]!) && isSemi(b[2]!) && isStraight(b[3]!)) {
    straightA = 1;
    arcA = 2;
    straightB = 3;
    arcB = 0;
  } else {
    return null;
  }

  const bulgeA = b[arcA]!;
  const bulgeB = b[arcB]!;
  if (bulgeA * bulgeB <= 0) return null;

  const sA0 = pts[straightA]!;
  const sA1 = pts[(straightA + 1) % 4]!;
  const sB0 = pts[straightB]!;
  const sB1 = pts[(straightB + 1) % 4]!;

  const vAx = sA1[0] - sA0[0];
  const vAy = sA1[1] - sA0[1];
  const vBx = sB1[0] - sB0[0];
  const vBy = sB1[1] - sB0[1];

  const lenA = Math.hypot(vAx, vAy);
  const lenB = Math.hypot(vBx, vBy);
  if (lenA < MIN_EXTENT_MM || lenB < MIN_EXTENT_MM) return null;
  if (Math.abs(lenA - lenB) > REL_GEOM_TOL * Math.max(1, lenA, lenB)) return null;

  // Opposite straight edges of a closed loop must be anti-parallel (vA ≈ -vB).
  if (Math.hypot(vAx + vBx, vAy + vBy) > REL_GEOM_TOL * Math.max(1, lenA)) return null;

  const aA0 = pts[arcA]!;
  const aA1 = pts[(arcA + 1) % 4]!;
  const aB0 = pts[arcB]!;
  const aB1 = pts[(arcB + 1) % 4]!;

  const chordAx = aA1[0] - aA0[0];
  const chordAy = aA1[1] - aA0[1];
  const chordBx = aB1[0] - aB0[0];
  const chordBy = aB1[1] - aB0[1];

  const diamA = Math.hypot(chordAx, chordAy);
  const diamB = Math.hypot(chordBx, chordBy);
  if (diamA < MIN_EXTENT_MM || diamB < MIN_EXTENT_MM) return null;
  if (Math.abs(diamA - diamB) > REL_GEOM_TOL * Math.max(1, diamA, diamB)) return null;

  // Straight edges must be perpendicular to the semicircular chords.
  const perpDotA = Math.abs(vAx * chordAx + vAy * chordAy);
  const perpDotB = Math.abs(vBx * chordBx + vBy * chordBy);
  if (perpDotA > REL_GEOM_TOL * lenA * diamA || perpDotB > REL_GEOM_TOL * lenB * diamB) {
    return null;
  }

  const centerB = midpoint(aA0, aA1);
  const centerA = midpoint(aB0, aB1);
  const axisLen = Math.hypot(centerB[0] - centerA[0], centerB[1] - centerA[1]);
  if (Math.abs(axisLen - lenA) > REL_GEOM_TOL * Math.max(1, lenA)) return null;

  // Verify both semicircular arcs bulge OUTWARD (away from the opposite slot center).
  const arcInfoA = arcOf(aA0, aA1, bulgeA);
  const arcInfoB = arcOf(aB0, aB1, bulgeB);
  const midAngA = arcInfoA.start + arcInfoA.sweep * 0.5;
  const midAngB = arcInfoB.start + arcInfoB.sweep * 0.5;
  const midPtA: P2 = [
    arcInfoA.center[0] + Math.cos(midAngA) * arcInfoA.radius,
    arcInfoA.center[1] + Math.sin(midAngA) * arcInfoA.radius,
  ];
  const midPtB: P2 = [
    arcInfoB.center[0] + Math.cos(midAngB) * arcInfoB.radius,
    arcInfoB.center[1] + Math.sin(midAngB) * arcInfoB.radius,
  ];
  const distA = Math.hypot(midPtA[0] - centerA[0], midPtA[1] - centerA[1]);
  const distB = Math.hypot(midPtB[0] - centerB[0], midPtB[1] - centerB[1]);
  const r = round4((diamA + diamB) * 0.25);
  if (distA < axisLen + r * 0.5 || distB < axisLen + r * 0.5) return null;

  const rawExpr = shape.expressions as Record<string, string> | undefined;
  const slotExpressions: { length?: string; width?: string } | undefined =
    rawExpr && (rawExpr.length !== undefined || rawExpr.width !== undefined)
      ? {
          ...(rawExpr.length !== undefined ? { length: rawExpr.length } : {}),
          ...(rawExpr.width !== undefined ? { width: rawExpr.width } : {}),
        }
      : undefined;

  return {
    kind: 'slot',
    a: centerA,
    b: centerB,
    r,
    ...(shape.ids ? { ids: [...shape.ids] } : {}),
    ...(shape.construction ? { construction: true } : {}),
    ...(slotExpressions ? { expressions: slotExpressions } : {}),
    ...(shape.dimHints ? { dimHints: { ...shape.dimHints } } : {}),
    ...(shape.pendingParams ? { pendingParams: { ...shape.pendingParams } } : {}),
  };
}

/** Restore a single reopened sketch shape to a native `slot` if it is an exact analytic slot loop. */
export function restoreNativeSlotShape(shape: SketchShape | null): SketchShape | null {
  if (!shape) return null;
  return detectAnalyticSlotFromPolygon(shape) ?? shape;
}

/** Restore all exact analytic slot loops in a reopened sketch shape array back to native `slot` primitives (#1175). */
export function restoreNativeSlotsOnReopen(shapes: readonly SketchShape[]): SketchShape[] {
  return shapes.map(sh => detectAnalyticSlotFromPolygon(sh) ?? sh);
}
