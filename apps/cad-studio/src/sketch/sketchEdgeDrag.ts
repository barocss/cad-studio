import {
  arcOf,
  radiusToBulge,
  solveShape,
  type P2,
  type Polygon,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import { srT } from './sketchReasonI18n';

export type SketchRectangleShape = Extract<SketchShape, { kind: 'rectangle' }>;

export interface SketchEdgeDragSuccess<T extends SketchShape = SketchShape> {
  readonly ok: true;
  readonly shape: T;
  readonly readout: string;
}

export interface SketchEdgeDragRefusal {
  readonly ok: false;
  readonly reason: string;
}

export type SketchEdgeDragResult<T extends SketchShape = SketchShape> =
  | SketchEdgeDragSuccess<T>
  | SketchEdgeDragRefusal;

const MIN_RECT_SPAN_MM = 0.5;
const MIN_ARC_RADIUS_MM = 0.5;
const MOVE_EPS_MM = 1e-4;
const BLOCKED_MOVE_REQUEST_MM = 0.25;

function roundReadout(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function pointToSegmentDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function rectangleOrderedCorners(rect: SketchRectangleShape): readonly [P2, P2, P2, P2] {
  const [x0, y0] = rect.a;
  const [x1, y1] = rect.b;
  return Object.freeze([
    Object.freeze([x0, y0] as const) as unknown as P2,
    Object.freeze([x1, y0] as const) as unknown as P2,
    Object.freeze([x1, y1] as const) as unknown as P2,
    Object.freeze([x0, y1] as const) as unknown as P2,
  ] as const);
}

/**
 * Hit-test the 4 edges of a Sketch rectangle in viewport pixels.
 * Edge 0 = bottom (a.y), Edge 1 = right (b.x), Edge 2 = top (b.y), Edge 3 = left (a.x).
 */
export function hitRectangleEdge(
  rect: SketchRectangleShape,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  edgePx = 8,
): 0 | 1 | 2 | 3 | null {
  const corners = rectangleOrderedCorners(rect);
  let best: 0 | 1 | 2 | 3 | null = null;
  let bestD = edgePx;
  for (let i = 0; i < 4; i++) {
    const a = project(corners[i][0], corners[i][1]);
    const b = project(corners[(i + 1) % 4][0], corners[(i + 1) % 4][1]);
    const d = pointToSegmentDist2D(x, y, a[0], a[1], b[0], b[1]);
    if (d <= bestD) {
      bestD = d;
      best = i as 0 | 1 | 2 | 3;
    }
  }
  return best;
}

/**
 * Drag one edge of a Sketch rectangle along its normal axis without shifting its perpendicular dimension.
 * Edge 0 = a.y, Edge 1 = b.x, Edge 2 = b.y, Edge 3 = a.x.
 */
export function dragRectangleEdge(
  rect: SketchRectangleShape,
  edgeIndex: 0 | 1 | 2 | 3,
  target: P2,
): SketchEdgeDragResult<SketchRectangleShape> {
  if (!target.every(Number.isFinite)) {
    return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragInvalidCoord') });
  }
  let [x0, y0] = rect.a;
  let [x1, y1] = rect.b;
  if (edgeIndex === 0) y0 = target[1];
  else if (edgeIndex === 1) x1 = target[0];
  else if (edgeIndex === 2) y1 = target[1];
  else x0 = target[0];

  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  if (width < MIN_RECT_SPAN_MM || height < MIN_RECT_SPAN_MM) {
    return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragRectMinSide') });
  }
  const unchanged = x0 === rect.a[0] && y0 === rect.a[1] && x1 === rect.b[0] && y1 === rect.b[1];
  const shape: SketchRectangleShape = unchanged ? rect : { ...rect, a: [x0, y0], b: [x1, y1] };
  const isHorizontal = edgeIndex === 0 || edgeIndex === 2;
  const readout = isHorizontal
    ? `Height ${roundReadout(height)} mm`
    : `Width ${roundReadout(width)} mm`;
  return Object.freeze({ ok: true, shape, readout });
}

/** Compute circle radius & bulge sign for an arc passing through endpoints a, b and dragged rim point p. */
function arcBulgeThroughPoint(a: P2, b: P2, p: P2, fallbackSign: number): { bulge: number; radius: number } | null {
  const ax = a[0], ay = a[1];
  const bx = b[0], by = b[1];
  const px = p[0], py = p[1];
  const d = 2 * (ax * (by - py) + bx * (py - ay) + px * (ay - by));
  if (!Number.isFinite(d) || Math.abs(d) < 1e-6) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const p2 = px * px + py * py;
  const ux = (a2 * (by - py) + b2 * (py - ay) + p2 * (ay - by)) / d;
  const uy = (a2 * (px - bx) + b2 * (ax - px) + p2 * (bx - ax)) / d;
  const radius = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(radius) || radius < MIN_ARC_RADIUS_MM) return null;
  // Cross product (b - a) x (p - a) decides which side of chord the arc passes through
  const side = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const sign = side === 0 ? (fallbackSign || 1) : (side > 0 ? -1 : 1);
  const minor = radiusToBulge(a, b, radius, sign);
  if (minor === null || !Number.isFinite(minor)) return null;
  // Determine if p lies on the minor or major arc
  const midX = (ax + bx) / 2;
  const midY = (ay + by) / 2;
  const chordLen = Math.hypot(bx - ax, by - ay);
  const bulge = Math.hypot(px - midX, py - midY) > radius + chordLen * 0.25 ? 1 / minor : minor;
  if (!Number.isFinite(bulge) || Math.abs(bulge) > 10) return null;
  return { bulge, radius };
}

/**
 * Drag a polygon straight edge (normal translation preserving constraints via the sketch solver)
 * or an unlocked polygon arc rim (resizing its radius).
 */
export function dragPolygonEdge(
  poly: Polygon,
  edgeIndex: number,
  fromAt: P2,
  targetAt: P2,
): SketchEdgeDragResult<Polygon> {
  const n = poly.points.length;
  const maxEdge = poly.closed ? n : n - 1;
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= maxEdge) {
    return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragInvalidIndex') });
  }
  if (!fromAt.every(Number.isFinite) || !targetAt.every(Number.isFinite)) {
    return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragInvalidCoord') });
  }

  const nextIdx = (edgeIndex + 1) % n;
  const a = poly.points[edgeIndex] as P2;
  const b = poly.points[nextIdx] as P2;
  const existingBulge = poly.bulges?.[edgeIndex] ?? 0;

  // Case 1: Arc edge rim drag (resizes unlocked arc radius)
  if (existingBulge !== 0) {
    if (poly.radii?.[edgeIndex] !== undefined) {
      return Object.freeze({
        ok: false,
        reason: srT('sketch.reason.edgeDragArcLocked'),
      });
    }
    const solvedArc = arcBulgeThroughPoint(a, b, targetAt, Math.sign(existingBulge));
    if (!solvedArc) {
      return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragArcTooClose') });
    }
    const nextBulges = [...(poly.bulges ?? poly.points.map(() => 0))];
    nextBulges[edgeIndex] = solvedArc.bulge;
    const candidate: Polygon = { ...poly, bulges: nextBulges };
    if (poly.closed && !poly.pending) {
      const solved = solveShape(candidate);
      if (!solved.ok) {
        return Object.freeze({
          ok: false,
          reason: srT('sketch.reason.edgeDragArcConstrained'),
        });
      }
      const resolved: Polygon = { ...candidate, points: solved.points, bulges: solved.bulges };
      const finalArc = arcOf(resolved.points[edgeIndex] as P2, resolved.points[nextIdx] as P2, resolved.bulges?.[edgeIndex] ?? solvedArc.bulge);
      return Object.freeze({
        ok: true,
        shape: resolved,
        readout: `R ${roundReadout(finalArc.radius)} mm`,
      });
    }
    return Object.freeze({
      ok: true,
      shape: candidate,
      readout: `R ${roundReadout(solvedArc.radius)} mm`,
    });
  }

  // Case 2: Straight edge normal translation
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const edgeLen = Math.hypot(ex, ey);
  if (edgeLen < 1e-6) {
    return Object.freeze({ ok: false, reason: srT('sketch.reason.edgeDragDegenerate') });
  }
  // Outward normal for a CCW closed polygon is (ey, -ex)/len so dragging outward produces a positive +offset.
  const nx = ey / edgeLen;
  const ny = -ex / edgeLen;
  const deltaX = targetAt[0] - fromAt[0];
  const deltaY = targetAt[1] - fromAt[1];
  const offset = deltaX * nx + deltaY * ny;
  if (Math.abs(offset) < 1e-9) {
    return Object.freeze({ ok: true, shape: poly, readout: 'Offset 0 mm' });
  }

  const shiftX = nx * offset;
  const shiftY = ny * offset;
  const nextPoints: [number, number][] = poly.points.map(pt => [pt[0], pt[1]]);
  nextPoints[edgeIndex] = [a[0] + shiftX, a[1] + shiftY];
  nextPoints[nextIdx] = [b[0] + shiftX, b[1] + shiftY];

  // Shift any cubic Bézier control handles anchored to moved edge vertices so curves stay attached (#1645).
  const shiftBeziers = (orig: Polygon, resolvedPoints: readonly (readonly [number, number])[]): Polygon['beziers'] => {
    if (!orig.beziers?.some(Boolean)) return orig.beziers;
    const prevEdge = orig.closed ? (edgeIndex - 1 + n) % n : edgeIndex - 1;
    const nextEdge = orig.closed ? nextIdx : (nextIdx < n - 1 ? nextIdx : -1);
    const dAx = resolvedPoints[edgeIndex][0] - a[0];
    const dAy = resolvedPoints[edgeIndex][1] - a[1];
    const dBx = resolvedPoints[nextIdx][0] - b[0];
    const dBy = resolvedPoints[nextIdx][1] - b[1];
    return orig.beziers.map((bez, idx) => {
      if (!bez) return bez;
      if (idx === edgeIndex) {
        return {
          ...bez,
          cp1: [bez.cp1[0] + dAx, bez.cp1[1] + dAy],
          cp2: [bez.cp2[0] + dBx, bez.cp2[1] + dBy],
        };
      }
      if (idx === prevEdge) {
        return {
          ...bez,
          cp2: [bez.cp2[0] + dAx, bez.cp2[1] + dAy],
        };
      }
      if (idx === nextEdge) {
        return {
          ...bez,
          cp1: [bez.cp1[0] + dBx, bez.cp1[1] + dBy],
        };
      }
      return bez;
    });
  };

  // For open polylines, apply direct endpoint translation immediately.
  if (!poly.closed || poly.pending) {
    const nextBeziers = shiftBeziers(poly, nextPoints);
    const candidate: Polygon = { ...poly, points: nextPoints, ...(nextBeziers ? { beziers: nextBeziers } : {}) };
    const signPrefix = offset >= 0 ? '+' : '';
    return Object.freeze({
      ok: true,
      shape: candidate,
      readout: `Offset ${signPrefix}${roundReadout(offset)} mm`,
    });
  }

  // For closed settled polygons, solve with existing constraints preserved.
  // Check whether edge endpoints can move while respecting all locked lengths & rules.
  const candidate: Polygon = { ...poly, points: nextPoints };
  const solved = solveShape(candidate);
  if (!solved.ok) {
    return Object.freeze({
      ok: false,
      reason: srT('sketch.reason.edgeDragFullyConstrained'),
    });
  }

  const movedA = Math.hypot(solved.points[edgeIndex][0] - a[0], solved.points[edgeIndex][1] - a[1]);
  const movedB = Math.hypot(solved.points[nextIdx][0] - b[0], solved.points[nextIdx][1] - b[1]);
  if (Math.abs(offset) >= BLOCKED_MOVE_REQUEST_MM && movedA < MOVE_EPS_MM && movedB < MOVE_EPS_MM) {
    return Object.freeze({
      ok: false,
      reason: srT('sketch.reason.edgeDragFullyConstrained'),
    });
  }

  const nextBeziers = shiftBeziers(poly, solved.points);
  const resolved: Polygon = {
    ...candidate,
    points: solved.points,
    bulges: solved.bulges,
    ...(nextBeziers ? { beziers: nextBeziers } : {}),
  };
  const actualShiftA = (resolved.points[edgeIndex][0] - a[0]) * nx + (resolved.points[edgeIndex][1] - a[1]) * ny;
  const actualShiftB = (resolved.points[nextIdx][0] - b[0]) * nx + (resolved.points[nextIdx][1] - b[1]) * ny;
  const avgShift = (actualShiftA + actualShiftB) / 2;
  const signPrefix = avgShift >= 0 ? '+' : '';
  return Object.freeze({
    ok: true,
    shape: resolved,
    readout: `Offset ${signPrefix}${roundReadout(avgShift)} mm`,
  });
}

/** Midpoint of a sketch edge in 2D sketch plane coordinates. */
export function sketchEdgeMidpoint(shape: SketchShape, edgeIndex: number): P2 | null {
  if (shape.kind === 'rectangle') {
    const corners = rectangleOrderedCorners(shape);
    const a = corners[edgeIndex % 4];
    const b = corners[(edgeIndex + 1) % 4];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  if (shape.kind === 'polygon') {
    const n = shape.points.length;
    const a = shape.points[edgeIndex];
    const b = shape.points[(edgeIndex + 1) % n];
    if (!a || !b) return null;
    const bez = shape.beziers?.[edgeIndex];
    if (bez) {
      return [
        (a[0] + 3 * bez.cp1[0] + 3 * bez.cp2[0] + b[0]) / 8,
        (a[1] + 3 * bez.cp1[1] + 3 * bez.cp2[1] + b[1]) / 8,
      ];
    }
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  return null;
}
