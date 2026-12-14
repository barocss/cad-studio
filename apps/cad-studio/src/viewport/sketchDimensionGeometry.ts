import type { Polygon } from '@barocss/cad-model/sketch';

export type ScreenXY = readonly [number, number];
export type ScreenPt = readonly [number, number, ...number[]];

export interface ArcRadialLeaderGeometry {
  readonly center: ScreenXY;
  readonly arcMid: ScreenXY;
  readonly dir: ScreenXY;
  readonly leaderEnd: ScreenXY;
  readonly pillAt: ScreenXY;
  readonly arrowPath: string;
}

export interface LinearSpanDimensionGeometry {
  readonly ext1: readonly [ScreenXY, ScreenXY];
  readonly ext2: readonly [ScreenXY, ScreenXY];
  readonly line: readonly [ScreenXY, ScreenXY];
  readonly arrow1Path: string;
  readonly arrow2Path: string;
  readonly pillAt: ScreenXY;
  readonly outward: ScreenXY;
}

function xy(p: ScreenPt): ScreenXY {
  return [p[0], p[1]];
}

function unitVec(a: ScreenPt, b: ScreenPt, fallback: ScreenXY = [1, 0]): ScreenXY {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (!(l > 1e-6)) return fallback;
  return [dx / l, dy / l];
}

function addVec(a: ScreenPt, dir: ScreenXY, k: number): [number, number] {
  return [a[0] + dir[0] * k, a[1] + dir[1] * k];
}

export function buildDimensionArrowPath(tip: ScreenPt, dir: ScreenXY, length = 8, halfWidth = 3.5): string {
  const back = addVec(tip, dir, -length);
  const sx = -dir[1] * halfWidth;
  const sy = dir[0] * halfWidth;
  return `M${tip[0]},${tip[1]}L${back[0] + sx},${back[1] + sy}L${back[0] - sx},${back[1] - sy}Z`;
}

/**
 * Computes outward radial leader geometry for a 2D sketch arc (`•──▶ R16`):
 * places the pill cleanly outside the curve along the true outward radial vector `center -> arcMid`
 * (never a hardcoded upward pixel offset that collides with bottom/side curves or vertices).
 */
export function computeArcRadialLeader(
  center: ScreenPt,
  arcMid: ScreenPt,
  offsetPx = 30,
): ArcRadialLeaderGeometry {
  const c = xy(center);
  const m = xy(arcMid);
  const dir = unitVec(c, m, [0, -1]);
  const pillAt = addVec(m, dir, offsetPx);
  const leaderEnd = addVec(pillAt, dir, -Math.min(12, offsetPx * 0.4));
  return {
    center: c,
    arcMid: m,
    dir,
    leaderEnd,
    pillAt,
    arrowPath: buildDimensionArrowPath(m, dir),
  };
}

/**
 * Computes CAD perpendicular witness/extension lines, double-headed span dimension arrows
 * (`|◀── L ──▶|`), and a centered pill position offset cleanly away from `centroid`.
 */
export function computeLinearSpanGeometry(
  a: ScreenPt,
  b: ScreenPt,
  centroid: ScreenPt,
  offsetPx = 26,
  ends: readonly [ScreenPt, ScreenPt] = [a, b],
): LinearSpanDimensionGeometry {
  const u = unitVec(ends[0], ends[1], [1, 0]);
  const nrm: ScreenXY = [-u[1], u[0]];
  const mid: ScreenXY = [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2];
  const dPlus = (mid[0] + nrm[0] - centroid[0]) ** 2 + (mid[1] + nrm[1] - centroid[1]) ** 2;
  const dMinus = (mid[0] - nrm[0] - centroid[0]) ** 2 + (mid[1] - nrm[1] - centroid[1]) ** 2;
  const outward: ScreenXY = dPlus >= dMinus
    ? [nrm[0] || 0, nrm[1] || 0]
    : [(-nrm[0]) || 0, (-nrm[1]) || 0];
  const startGap = Math.min(Math.abs(offsetPx), 4);
  const extDir: ScreenXY = offsetPx < 0 ? [-outward[0], -outward[1]] : outward;
  const a2 = addVec(ends[0], outward, offsetPx);
  const b2 = addVec(ends[1], outward, offsetPx);
  return {
    ext1: [addVec(a, extDir, startGap), addVec(a2, extDir, 5)],
    ext2: [addVec(b, extDir, startGap), addVec(b2, extDir, 5)],
    line: [a2, b2],
    arrow1Path: buildDimensionArrowPath(a2, [-u[0], -u[1]]),
    arrow2Path: buildDimensionArrowPath(b2, u),
    pillAt: [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2],
    outward,
  };
}

/**
 * Normalizes a polygon edge dimension key so bulged arc edges ALWAYS edit their true arc radius
 * (`rad{i}`) rather than straight-line chord length (`len{i}`), and straight edges always edit `len{i}`.
 */
export function normalizePolygonDimKey(shape: Polygon, key: string): string {
  const m = /^(len|rad)(\d+)$/.exec(key);
  if (!m) return key;
  const idx = Number(m[2]);
  if (!Number.isSafeInteger(idx) || idx < 0 || idx >= shape.points.length) return key;
  const isArc = Math.abs(shape.bulges?.[idx] ?? 0) > 1e-6;
  return `${isArc ? 'rad' : 'len'}${idx}`;
}
