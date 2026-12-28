import type { P2 } from '@barocss/cad-model/sketch';

/** Maximum angular deviation (degrees) for a segment to be treated as truly horizontal or vertical (#684). */
export const HV_BADGE_ANGLE_TOL_DEG = 1.0;

const HV_BADGE_TAN_TOL = Math.tan((HV_BADGE_ANGLE_TOL_DEG * Math.PI) / 180);
const HV_MIN_SEGMENT_LEN = 1e-6;

export type HvBadgeKind = 'H' | 'V';

/** Returns true iff segment `a -> b` has non-zero length and lies within `angleTolDeg` of horizontal. */
export function isSegmentHorizontal(
  a: readonly number[],
  b: readonly number[],
  angleTolDeg = HV_BADGE_ANGLE_TOL_DEG,
): boolean {
  const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(angleTolDeg)) {
    return false;
  }
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len <= HV_MIN_SEGMENT_LEN) return false;
  const tanTol = angleTolDeg === HV_BADGE_ANGLE_TOL_DEG ? HV_BADGE_TAN_TOL : Math.tan((angleTolDeg * Math.PI) / 180);
  return dy <= dx * tanTol;
}

/** Returns true iff segment `a -> b` has non-zero length and lies within `angleTolDeg` of vertical. */
export function isSegmentVertical(
  a: readonly number[],
  b: readonly number[],
  angleTolDeg = HV_BADGE_ANGLE_TOL_DEG,
): boolean {
  const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(angleTolDeg)) {
    return false;
  }
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len <= HV_MIN_SEGMENT_LEN) return false;
  const tanTol = angleTolDeg === HV_BADGE_ANGLE_TOL_DEG ? HV_BADGE_TAN_TOL : Math.tan((angleTolDeg * Math.PI) / 180);
  return dx <= dy * tanTol;
}

/**
 * Verifies that an `'H'` / `'V'` constraint badge matches the segment's actual geometry.
 * Prevents stale `hv` metadata or loose checks from displaying `'H'` / `'V'` badges on diagonal edges (#684).
 */
export function resolveVerifiedHvBadgeKind(
  a: readonly number[],
  b: readonly number[],
  declaredKind: HvBadgeKind | null,
  angleTolDeg = HV_BADGE_ANGLE_TOL_DEG,
): HvBadgeKind | null {
  if (declaredKind === 'H') return isSegmentHorizontal(a, b, angleTolDeg) ? 'H' : null;
  if (declaredKind === 'V') return isSegmentVertical(a, b, angleTolDeg) ? 'V' : null;
  if (isSegmentHorizontal(a, b, angleTolDeg)) return 'H';
  if (isSegmentVertical(a, b, angleTolDeg)) return 'V';
  return null;
}

/**
 * Computes a clean screen position `[cx, cy]` for an `'H'` / `'V'` constraint badge that stays clear
 * of midpoint length dimension labels (which sit above/along the segment midpoint at `my - 14..22`) (#684).
 */
export function computeHvBadgeScreenPosition(
  p0: readonly [number, number, ...number[]] | P2,
  p1: readonly [number, number, ...number[]] | P2,
  kind: HvBadgeKind,
): [number, number] {
  const x0 = Number.isFinite(p0[0]) ? p0[0] : 0;
  const y0 = Number.isFinite(p0[1]) ? p0[1] : 0;
  const x1 = Number.isFinite(p1[0]) ? p1[0] : 0;
  const y1 = Number.isFinite(p1[1]) ? p1[1] : 0;
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const screenLen = Math.hypot(x1 - x0, y1 - y0);
  if (kind === 'H') {
    // Place below the segment (+16px Y) and shifted off-center when long enough so it never overlaps
    // midpoint length pills rendered above (my - 14..22) or centered at (mx, my ± 20).
    const tangentShift = screenLen >= 72 ? 26 : 0;
    return [mx + tangentShift, my + 16];
  }
  // Vertical segment: shift to the right (+18px X) and slightly below midpoint (+18px Y when tall)
  // so it stays clear of midpoint length pills centered at (mx ± 20, my).
  const verticalShift = screenLen >= 72 ? 18 : 0;
  return [mx + 18, my + verticalShift];
}
