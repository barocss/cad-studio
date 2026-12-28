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
  return [Number.isFinite(p[0]) ? p[0] : 0, Number.isFinite(p[1]) ? p[1] : 0];
}

function unitVec(a: ScreenPt, b: ScreenPt, fallback: ScreenXY = [1, 0]): ScreenXY {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (!Number.isFinite(l) || !(l > 1e-6)) return fallback;
  return [dx / l, dy / l];
}

function addVec(a: ScreenPt, dir: ScreenXY, k: number): [number, number] {
  const sk = Number.isFinite(k) ? k : 0;
  const ax = Number.isFinite(a[0]) ? a[0] : 0;
  const ay = Number.isFinite(a[1]) ? a[1] : 0;
  return [ax + dir[0] * sk, ay + dir[1] * sk];
}

export function buildDimensionArrowPath(tip: ScreenPt, dir: ScreenXY, length = 8, halfWidth = 3.5): string {
  const safeTip = xy(tip);
  const safeLen = Number.isFinite(length) ? length : 8;
  const safeHalf = Number.isFinite(halfWidth) ? halfWidth : 3.5;
  const back = addVec(safeTip, dir, -safeLen);
  const sx = -dir[1] * safeHalf;
  const sy = dir[0] * safeHalf;
  return `M${safeTip[0]},${safeTip[1]}L${back[0] + sx},${back[1] + sy}L${back[0] - sx},${back[1] - sy}Z`;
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
  const safeOffset = Number.isFinite(offsetPx) ? offsetPx : 30;
  const dir = unitVec(c, m, [0, -1]);
  const pillAt = addVec(m, dir, safeOffset);
  const leaderEnd = addVec(pillAt, dir, -Math.min(12, safeOffset * 0.4));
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
  const sa = xy(a);
  const sb = xy(b);
  const sc = xy(centroid);
  const se0 = xy(ends[0]);
  const se1 = xy(ends[1]);
  const safeOffset = Number.isFinite(offsetPx) ? offsetPx : 26;
  const u = unitVec(se0, se1, [1, 0]);
  const nrm: ScreenXY = [-u[1], u[0]];
  const mid: ScreenXY = [(se0[0] + se1[0]) / 2, (se0[1] + se1[1]) / 2];
  const dPlus = (mid[0] + nrm[0] - sc[0]) ** 2 + (mid[1] + nrm[1] - sc[1]) ** 2;
  const dMinus = (mid[0] - nrm[0] - sc[0]) ** 2 + (mid[1] - nrm[1] - sc[1]) ** 2;
  const outward: ScreenXY = dPlus >= dMinus
    ? [nrm[0] || 0, nrm[1] || 0]
    : [(-nrm[0]) || 0, (-nrm[1]) || 0];
  const startGap = Math.min(Math.abs(safeOffset), 4);
  const extDir: ScreenXY = safeOffset < 0 ? [-outward[0], -outward[1]] : outward;
  const a2 = addVec(se0, outward, safeOffset);
  const b2 = addVec(se1, outward, safeOffset);
  return {
    ext1: [addVec(sa, extDir, startGap), addVec(a2, extDir, 5)],
    ext2: [addVec(sb, extDir, startGap), addVec(b2, extDir, 5)],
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
  const bulge = shape.bulges?.[idx] ?? 0;
  if (!Number.isFinite(bulge)) return key;
  const isArc = Math.abs(bulge) > 1e-6;
  return `${isArc ? 'rad' : 'len'}${idx}`;
}
