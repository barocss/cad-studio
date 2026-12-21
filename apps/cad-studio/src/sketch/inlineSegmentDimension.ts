import { isSettled, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import type { CanvasVectorNetwork } from './canvasVectorNetwork';
import { commitDimensionFlipSafe } from './flipSafeDimension';

const ENDPOINT_MATCH_TOL_MM = 0.05;
const BULGE_EPS = 1e-6;

export type ConstrainedInlineSegmentResult =
  | { readonly handled: true; readonly ok: true; readonly nextShapes: SketchShape[]; readonly shapeIndex: number }
  | { readonly handled: true; readonly ok: false; readonly reason: string }
  | { readonly handled: false };

function matchPolygonEdgeIndex(poly: Polygon, ax: number, ay: number, bx: number, by: number): number {
  const pts = poly.points;
  const n = pts.length;
  const edgeCount = poly.closed ? n : n - 1;
  let bestIdx = -1;
  let bestErr = ENDPOINT_MATCH_TOL_MM;
  for (let i = 0; i < edgeCount; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    const fwd = Math.max(Math.hypot(p0[0] - ax, p0[1] - ay), Math.hypot(p1[0] - bx, p1[1] - by));
    const rev = Math.max(Math.hypot(p0[0] - bx, p0[1] - by), Math.hypot(p1[0] - ax, p1[1] - ay));
    const err = Math.min(fwd, rev);
    if (err <= bestErr) {
      bestErr = err;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Commit an inline edge-length dimension on a settled closed polygon through the 2D constraint
 * solver (`commitDimensionFlipSafe`) so all existing geometric constraints (`H`, `V`, `=`,
 * parallel, perpendicular, fixed vertices, existing driving lengths) stay intact and coupled
 * edges resize together instead of being wiped out by a raw Vector Network export.
 */
export function applyInlineSegmentDimensionToShapes(
  shapes: readonly SketchShape[],
  net: CanvasVectorNetwork,
  segmentId: string,
  targetLengthMm: number,
  options?: { readonly expression?: string },
): ConstrainedInlineSegmentResult {
  if (!Number.isFinite(targetLengthMm) || targetLengthMm <= 0) {
    return { handled: true, ok: false, reason: 'Target length must be positive.' };
  }
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg || seg.kind !== 'line' || seg.sourceShapeIndex === undefined) {
    return { handled: false };
  }
  const shapeIndex = seg.sourceShapeIndex;
  const target = shapes[shapeIndex];
  if (!target || !isSettled(target)) {
    return { handled: false };
  }
  const maybeBeziers = (target as Polygon & { readonly beziers?: readonly unknown[] }).beziers;
  if (Array.isArray(maybeBeziers) && maybeBeziers.length > 0) {
    return { handled: false };
  }
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) {
    return { handled: false };
  }
  const edgeIndex = matchPolygonEdgeIndex(target, va.x, va.y, vb.x, vb.y);
  if (edgeIndex < 0 || Math.abs(target.bulges?.[edgeIndex] ?? 0) > BULGE_EPS) {
    return { handled: false };
  }

  const dimKey = `len${edgeIndex}`;
  const solved = commitDimensionFlipSafe(target, dimKey, targetLengthMm, {
    autoScale: false,
    inline: true,
  });
  if (!solved.ok) {
    return { handled: true, ok: false, reason: solved.reason };
  }
  const updated: Polygon = options?.expression
    ? { ...solved.shape, expressions: { ...(solved.shape.expressions ?? {}), [dimKey]: options.expression } }
    : solved.shape;
  const nextShapes = shapes.map((sh, i) => (i === shapeIndex ? updated : sh));
  return { handled: true, ok: true, nextShapes, shapeIndex };
}
