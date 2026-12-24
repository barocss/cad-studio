import { isSettled, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import { computeAnalyticBulgeForRadius, type CanvasVectorNetwork } from './canvasVectorNetwork';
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
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!target || !va || !vb) {
    return { handled: false };
  }
  // Native rectangle width/height dimension: preserve `kind: 'rectangle'` directly without converting to polygon (Wave 24 P0.4).
  // Also record a driving `dimHints` entry so `buildSketchDofReport` reduces DOF even for plain numeric dimensions (#1463).
  if (target.kind === 'rectangle') {
    const x0 = Math.min(target.a[0], target.b[0]);
    const x1 = Math.max(target.a[0], target.b[0]);
    const y0 = Math.min(target.a[1], target.b[1]);
    const y1 = Math.max(target.a[1], target.b[1]);
    const isHorizontal = Math.abs(vb.y - va.y) <= Math.abs(vb.x - va.x);
    const dimKey = isHorizontal ? 'width' : 'height';
    const nextDimHints = { ...(target.dimHints ?? {}), [dimKey]: options?.expression ?? String(targetLengthMm) };
    const updated: Extract<SketchShape, { kind: 'rectangle' }> = isHorizontal
      ? {
          ...target,
          a: [x0, y0],
          b: [x0 + targetLengthMm, y1],
          dimHints: nextDimHints,
          ...(options?.expression
            ? { expressions: { ...(target.expressions ?? {}), width: options.expression } }
            : {}),
        }
      : {
          ...target,
          a: [x0, y0],
          b: [x1, y0 + targetLengthMm],
          dimHints: nextDimHints,
          ...(options?.expression
            ? { expressions: { ...(target.expressions ?? {}), height: options.expression } }
            : {}),
        };
    const nextShapes = shapes.map((sh, i) => (i === shapeIndex ? updated : sh));
    return { handled: true, ok: true, nextShapes, shapeIndex };
  }
  if (!isSettled(target)) {
    return { handled: false };
  }
  const maybeBeziers = (target as Polygon & { readonly beziers?: readonly unknown[] }).beziers;
  if (Array.isArray(maybeBeziers) && maybeBeziers.length > 0) {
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

/**
 * Commit an exact analytic arc radius `R` dimension onto a polygon arc edge in `shapes`,
 * updating its bulge via `tan(sweep / 4)` while preserving sibling shapes and constraints (Wave 24 P0.4).
 */
export function applyInlineArcRadiusDimensionToShapes(
  shapes: readonly SketchShape[],
  net: CanvasVectorNetwork,
  segmentId: string,
  targetRadiusMm: number,
  options?: { readonly expression?: string },
): ConstrainedInlineSegmentResult {
  if (!Number.isFinite(targetRadiusMm) || targetRadiusMm <= 0) {
    return { handled: true, ok: false, reason: 'Target radius must be positive.' };
  }
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg || seg.kind !== 'arc' || seg.sourceShapeIndex === undefined) {
    return { handled: false };
  }
  const shapeIndex = seg.sourceShapeIndex;
  const target = shapes[shapeIndex];
  if (!target || target.kind !== 'polygon' || target.points.length < 2) {
    return { handled: false };
  }
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) {
    return { handled: false };
  }
  const edgeIndex = matchPolygonEdgeIndex(target, va.x, va.y, vb.x, vb.y);
  if (edgeIndex < 0) {
    return { handled: false };
  }
  const p0 = target.points[edgeIndex]!;
  const p1 = target.points[(edgeIndex + 1) % target.points.length]!;
  const curBulge = target.bulges?.[edgeIndex] ?? seg.bulge ?? 0.25;
  const computed = computeAnalyticBulgeForRadius(p0, p1, curBulge, targetRadiusMm);
  if (!computed.ok) {
    return { handled: true, ok: false, reason: computed.reason };
  }
  const nextBulges = Array.from({ length: target.points.length }, (_, idx) =>
    idx === edgeIndex ? computed.bulge : (target.bulges?.[idx] ?? 0),
  );
  const nextRadii = { ...(target.radii ?? {}), [edgeIndex]: targetRadiusMm };
  const updated: Polygon = {
    ...target,
    bulges: nextBulges,
    radii: nextRadii,
    ...(options?.expression
      ? { expressions: { ...(target.expressions ?? {}), [`rad${edgeIndex}`]: options.expression } }
      : {}),
  };
  const nextShapes = shapes.map((sh, i) => (i === shapeIndex ? updated : sh));
  return { handled: true, ok: true, nextShapes, shapeIndex };
}
