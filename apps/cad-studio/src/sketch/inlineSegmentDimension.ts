import { isSettled, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { computeAnalyticBulgeForRadius, type CanvasVectorNetwork } from './canvasVectorNetwork';
import { commitDimensionFlipSafe } from './flipSafeDimension';
import { isShapeFixed } from './sketch2dTransform';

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
    return { handled: true, ok: false, reason: studioT(loadStudioLocale(), 'sketch.dim.err.positiveLength') };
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
    if (isShapeFixed(target)) {
      return {
        handled: true,
        ok: false,
        reason: studioT(loadStudioLocale(), 'sketch.dim.err.fixedRectDriving'),
      };
    }
    const x0 = Math.min(target.a[0], target.b[0]);
    const x1 = Math.max(target.a[0], target.b[0]);
    const y0 = Math.min(target.a[1], target.b[1]);
    const y1 = Math.max(target.a[1], target.b[1]);
    const isHorizontal = Math.abs(vb.y - va.y) <= Math.abs(vb.x - va.x);
    const dimKey = isHorizontal ? 'width' : 'height';
    const sideKey = isHorizontal ? 'widthSide' : 'heightSide';
    const currentSpan = isHorizontal ? Math.abs(x1 - x0) : Math.abs(y1 - y0);
    const segMidCoord = isHorizontal ? (va.y + vb.y) * 0.5 : (va.x + vb.x) * 0.5;
    const rectMidCoord = isHorizontal ? (y0 + y1) * 0.5 : (x0 + x1) * 0.5;
    const clickedSide = isHorizontal
      ? (segMidCoord <= rectMidCoord ? 'bottom' : 'top')
      : (segMidCoord <= rectMidCoord ? 'left' : 'right');
    const existingHint = target.dimHints?.[dimKey];
    const existingExpr = target.expressions?.[dimKey];
    const hasExistingDriving = Boolean(existingExpr) || (Boolean(existingHint) && !/^\s*\(.*\)\s*$/.test(existingHint!));
    const existingSide = target.dimHints?.[sideKey];
    if (
      hasExistingDriving
      && existingSide
      && existingSide !== clickedSide
      && Math.abs(targetLengthMm - currentSpan) > 1e-3
    ) {
      const locale = loadStudioLocale();
      return {
        handled: true,
        ok: false,
        reason: studioT(locale, 'sketch.dim.err.overConstrainedOpposite', {
          current: String(Math.round(currentSpan * 100) / 100),
          value: String(Math.round(targetLengthMm * 100) / 100),
        }),
      };
    }
    const nextDimHints = {
      ...(target.dimHints ?? {}),
      [dimKey]: options?.expression ?? String(targetLengthMm),
      [sideKey]: clickedSide,
    };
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
  // Handle open polygons (e.g. open lines/polylines) directly so Fix / H / V / lengths are NEVER
  // silently stripped by falling through to raw Vector Network commit (#1576).
  if (target.kind === 'polygon' && !target.closed) {
    const maybeBeziersOpen = (target as Polygon & { readonly beziers?: readonly unknown[] }).beziers;
    if (Array.isArray(maybeBeziersOpen) && maybeBeziersOpen.length > 0) {
      return { handled: false };
    }
    const edgeIndexOpen = matchPolygonEdgeIndex(target, va.x, va.y, vb.x, vb.y);
    if (edgeIndexOpen < 0 || Math.abs(target.bulges?.[edgeIndexOpen] ?? 0) > BULGE_EPS) {
      return { handled: false };
    }
    const pAIdx = edgeIndexOpen;
    const pBIdx = edgeIndexOpen + 1;
    const aFixed = isShapeFixed(target) || Boolean(target.rules?.some(r => r.kind === 'fix' && r.point === pAIdx));
    const bFixed = isShapeFixed(target) || Boolean(target.rules?.some(r => r.kind === 'fix' && r.point === pBIdx));
    if (aFixed && bFixed) {
      return {
        handled: true,
        ok: false,
        reason: 'Fixed segment cannot be resized by a driving dimension. Remove Fix first or enter a reference dimension like (40).',
      };
    }
    if (
      !Number.isFinite(targetLengthMm) ||
      targetLengthMm <= 0 ||
      target.points.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
    ) {
      return { handled: true, ok: false, reason: 'Cannot dimension a segment with non-finite coordinates.' };
    }
    const pA = target.points[pAIdx]!;
    const pB = target.points[pBIdx]!;
    const dx = pB[0] - pA[0];
    const dy = pB[1] - pA[1];
    const curLen = Math.hypot(dx, dy);
    if (!Number.isFinite(curLen) || curLen < 1e-6) {
      return { handled: true, ok: false, reason: 'Cannot dimension a zero-length or non-finite segment.' };
    }
    const ux = dx / curLen;
    const uy = dy / curLen;
    if (!Number.isFinite(ux) || !Number.isFinite(uy)) {
      return { handled: true, ok: false, reason: 'Cannot dimension a zero-length or non-finite segment.' };
    }
    const nextPoints = target.points.map(p => [p[0], p[1]] as [number, number]);
    if (bFixed && !aFixed) {
      // Anchor pB and shift pA backwards along the segment direction
      const shiftX = (pB[0] - ux * targetLengthMm) - pA[0];
      const shiftY = (pB[1] - uy * targetLengthMm) - pA[1];
      if (!Number.isFinite(shiftX) || !Number.isFinite(shiftY)) {
        return { handled: true, ok: false, reason: 'Cannot dimension a segment whose shift overflows.' };
      }
      for (let i = 0; i <= pAIdx; i++) {
        nextPoints[i] = [
          Math.round((nextPoints[i]![0] + shiftX) * 1e6) / 1e6,
          Math.round((nextPoints[i]![1] + shiftY) * 1e6) / 1e6,
        ];
      }
    } else {
      // Anchor pA (whether fixed or default) and extend pB along the segment direction
      const shiftX = (pA[0] + ux * targetLengthMm) - pB[0];
      const shiftY = (pA[1] + uy * targetLengthMm) - pB[1];
      if (!Number.isFinite(shiftX) || !Number.isFinite(shiftY)) {
        return { handled: true, ok: false, reason: 'Cannot dimension a segment whose shift overflows.' };
      }
      for (let i = pBIdx; i < nextPoints.length; i++) {
        nextPoints[i] = [
          Math.round((nextPoints[i]![0] + shiftX) * 1e6) / 1e6,
          Math.round((nextPoints[i]![1] + shiftY) * 1e6) / 1e6,
        ];
      }
    }
    if (nextPoints.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) {
      return { handled: true, ok: false, reason: 'Cannot dimension a segment with non-finite result coordinates.' };
    }
    const newLen = Math.hypot(
      nextPoints[pBIdx]![0] - nextPoints[pAIdx]![0],
      nextPoints[pBIdx]![1] - nextPoints[pAIdx]![1],
    );
    if (!Number.isFinite(newLen) || Math.abs(newLen - targetLengthMm) > Math.max(1e-3, targetLengthMm * 1e-3)) {
      return { handled: true, ok: false, reason: 'Segment length lost precision due to extreme coordinates.' };
    }
    const dimKey = `len${edgeIndexOpen}`;
    const updated: Polygon = {
      ...target,
      points: nextPoints,
      lengths: { ...(target.lengths ?? {}), [edgeIndexOpen]: targetLengthMm },
      dimHints: { ...(target.dimHints ?? {}), [dimKey]: options?.expression ?? String(targetLengthMm) },
      ...(options?.expression
        ? { expressions: { ...(target.expressions ?? {}), [dimKey]: options.expression } }
        : {}),
    };
    const nextShapes = shapes.map((sh, i) => (i === shapeIndex ? updated : sh));
    return { handled: true, ok: true, nextShapes, shapeIndex };
  }
  if (!isSettled(target)) {
    return { handled: false };
  }
  if (isShapeFixed(target)) {
    return {
      handled: true,
      ok: false,
      reason: 'Fixed shape cannot be resized by a driving dimension. Remove Fix first or enter a reference dimension like (40).',
    };
  }
  const maybeBeziers = (target as Polygon & { readonly beziers?: readonly unknown[] }).beziers;
  if (Array.isArray(maybeBeziers) && maybeBeziers.length > 0) {
    return { handled: false };
  }
  const edgeIndex = matchPolygonEdgeIndex(target, va.x, va.y, vb.x, vb.y);
  if (edgeIndex < 0 || Math.abs(target.bulges?.[edgeIndex] ?? 0) > BULGE_EPS) {
    return { handled: false };
  }
  const p0Fixed = Boolean(target.rules?.some(r => r.kind === 'fix' && r.point === edgeIndex));
  const p1Fixed = Boolean(target.rules?.some(r => r.kind === 'fix' && r.point === ((edgeIndex + 1) % target.points.length)));
  if (p0Fixed && p1Fixed) {
    return {
      handled: true,
      ok: false,
      reason: 'Fixed segment cannot be resized by a driving dimension. Remove Fix first or enter a reference dimension like (40).',
    };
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
