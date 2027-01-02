import { addSketchOffset, type P2, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { ellipseError, ellipseShape, type EllipseDef } from '@barocss/cad-model/sketch/ellipse';
import {
  EPS,
  applyShapesToSketch,
  getSketchShapes,
  hasPolygonBeziers,
  round2,
  sampleBulgeArcPoints,
  sampleCubicBezierPoints,
} from './sketch2dTransformCore';
import { computeSelectionBounds, computeShapeBounds } from './sketch2dBoundsHitTest';
import {
  classifyHvTransformMode,
  rebuildAnalyticEllipse,
  rebuildAnalyticSpline,
  transformPolygonHv,
  transformPolygonRules,
} from './sketch2dTransformOps';

function isFinitePoint(p: readonly [number, number] | undefined | null): p is P2 {
  return Boolean(p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

function offsetClosedRingMiter(ring: readonly P2[], signedDistance: number): P2[] | null {
  const n = ring.length;
  if (n < 3 || !Number.isFinite(signedDistance)) return null;
  if (ring.some(p => !isFinitePoint(p))) return null;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    area2 += x1 * y2 - x2 * y1;
  }
  const ccwSign = area2 >= 0 ? 1 : -1;
  // Outward normal for CCW ring on edge (dx, dy) is (dy, -dx) / len
  const edgeNormals: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    edgeNormals.push([(dy / len) * ccwSign, (-dx / len) * ccwSign]);
  }
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const nPrev = edgeNormals[(i - 1 + n) % n];
    const nNext = edgeNormals[i];
    const bx = nPrev[0] + nNext[0];
    const by = nPrev[1] + nNext[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push([round2(ring[i][0] + nNext[0] * signedDistance), round2(ring[i][1] + nNext[1] * signedDistance)]);
      continue;
    }
    const ux = bx / bLen;
    const uy = by / bLen;
    const cosHalf = Math.max(0.25, ux * nNext[0] + uy * nNext[1]);
    const miter = signedDistance / cosHalf;
    out.push([round2(ring[i][0] + ux * miter), round2(ring[i][1] + uy * miter)]);
  }
  let outArea2 = 0;
  for (let i = 0; i < out.length; i++) {
    const [x1, y1] = out[i];
    const [x2, y2] = out[(i + 1) % out.length];
    outArea2 += x1 * y2 - x2 * y1;
  }
  // Reject inward offset that collapsed or inverted orientation
  if (
    !Number.isFinite(outArea2) ||
    out.some(p => !isFinitePoint(p)) ||
    Math.abs(outArea2) < 0.1 ||
    (area2 > 0 && outArea2 <= 0) ||
    (area2 < 0 && outArea2 >= 0)
  ) {
    return null;
  }
  return out;
}

function offsetOpenPolyline(pts: readonly P2[], signedDistance: number): P2[] | null {
  if (pts.length < 2 || !Number.isFinite(signedDistance) || pts.some(p => !isFinitePoint(p))) return null;
  const segNormals: P2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    segNormals.push([-dy / len, dx / len]);
  }
  if (segNormals.length === 0) return null;
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const nPrev = segNormals[Math.max(0, i - 1)];
    const nNext = segNormals[Math.min(segNormals.length - 1, i)];
    const bx = nPrev[0] + nNext[0];
    const by = nPrev[1] + nNext[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push([round2(pts[i][0] + nNext[0] * signedDistance), round2(pts[i][1] + nNext[1] * signedDistance)]);
    } else {
      const ux = bx / bLen;
      const uy = by / bLen;
      const cosHalf = Math.max(0.35, ux * nNext[0] + uy * nNext[1]);
      const miter = signedDistance / cosHalf;
      out.push([round2(pts[i][0] + ux * miter), round2(pts[i][1] + uy * miter)]);
    }
  }
  return out;
}

function samplePolygonPoints(shape: Polygon): P2[] {
  const pts: P2[] = [];
  const n = shape.points.length;
  const segCount = shape.closed ? n : Math.max(0, n - 1);
  for (let i = 0; i < segCount; i++) {
    const a = shape.points[i];
    const b = shape.points[(i + 1) % n];
    const bez = shape.beziers?.[i] ?? null;
    const bulge = shape.bulges?.[i] ?? 0;
    if (bez && bez.cp1.every(Number.isFinite) && bez.cp2.every(Number.isFinite)) {
      const bezPts = sampleCubicBezierPoints(a, bez.cp1, bez.cp2, b, 16);
      for (let s = 0; s < bezPts.length - 1; s++) pts.push(bezPts[s]);
    } else if (Math.abs(bulge) > 1e-4) {
      const arcPts = sampleBulgeArcPoints(a, b, bulge, 16);
      for (let s = 0; s < arcPts.length - 1; s++) pts.push(arcPts[s]);
    } else {
      pts.push([a[0], a[1]]);
    }
  }
  if (!shape.closed && n > 0) {
    const last = shape.points[n - 1];
    pts.push([last[0], last[1]]);
  }
  return pts;
}

function offsetSingleShape(shape: SketchShape, signedDistance: number): SketchShape | null {
  if (!Number.isFinite(signedDistance) || Math.abs(signedDistance) < 1e-4) return null;
  if (shape.kind === 'rectangle') {
    if (!isFinitePoint(shape.a) || !isFinitePoint(shape.b)) return null;
    const minX = Math.min(shape.a[0], shape.b[0]) - signedDistance;
    const maxX = Math.max(shape.a[0], shape.b[0]) + signedDistance;
    const minY = Math.min(shape.a[1], shape.b[1]) - signedDistance;
    const maxY = Math.max(shape.a[1], shape.b[1]) + signedDistance;
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) return null;
    if (maxX - minX < 0.5 || maxY - minY < 0.5) return null;
    return {
      kind: 'rectangle',
      a: [round2(minX), round2(minY)],
      b: [round2(maxX), round2(maxY)],
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'circle') {
    if (!isFinitePoint(shape.c) || !Number.isFinite(shape.r)) return null;
    const nextR = round2(shape.r + signedDistance);
    if (!Number.isFinite(nextR) || nextR < 0.25) return null;
    return {
      kind: 'circle',
      c: [shape.c[0], shape.c[1]],
      r: nextR,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'slot') {
    if (!isFinitePoint(shape.a) || !isFinitePoint(shape.b) || !Number.isFinite(shape.r)) return null;
    const nextR = round2(shape.r + signedDistance);
    if (!Number.isFinite(nextR) || nextR < 0.25) return null;
    return {
      kind: 'slot',
      a: [shape.a[0], shape.a[1]],
      b: [shape.b[0], shape.b[1]],
      r: nextR,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'polygon') {
    if (shape.points.some(p => !isFinitePoint(p))) return null;
    if (shape.ellipse) {
      if (
        !isFinitePoint(shape.ellipse.center) ||
        !Number.isFinite(shape.ellipse.rx) ||
        !Number.isFinite(shape.ellipse.ry)
      ) {
        return null;
      }
      const nextRx = round2(shape.ellipse.rx + signedDistance);
      const nextRy = round2(shape.ellipse.ry + signedDistance);
      if (!Number.isFinite(nextRx) || !Number.isFinite(nextRy) || nextRx < 0.25 || nextRy < 0.25) return null;
      const cand: EllipseDef = {
        ...shape.ellipse,
        rx: nextRx,
        ry: nextRy,
      };
      if (ellipseError(cand) === null) {
        const created = ellipseShape(cand);
        return shape.construction ? { ...created, construction: true } : created;
      }
    }
    const hasBezier = hasPolygonBeziers(shape);
    const hasCurves = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4)) || hasBezier;
    if (hasBezier) {
      // Delegate cubic Bézier polygons (including 2-vertex crescents and sharp-cusp loops) to kernel
      // `addSketchOffset` so curvature is preserved without self-intersecting miter spikes (#1544).
      const kernelRes = addSketchOffset(
        [shape],
        undefined,
        undefined,
        0,
        {
          distance: Math.abs(signedDistance),
          side: signedDistance > 0 ? 'out' : 'in',
        },
        {},
        { skipProfileCheck: !shape.closed },
      );
      if (kernelRes.ok && kernelRes.shapes.length >= 2) {
        const created = kernelRes.shapes[kernelRes.shapes.length - 1];
        if (created && created.kind === 'polygon' && created.points.length >= 2) {
          const cleaned: Polygon = {
            ...created,
            closed: shape.closed,
            pending: false,
            ...(shape.construction ? { construction: true } : {}),
          };
          const stripped = { ...cleaned } as Polygon & { offsetOf?: string; ids?: readonly string[] };
          delete stripped.offsetOf;
          delete stripped.ids;
          return stripped;
        }
      }
    }
    if (shape.closed) {
      const sourcePts: P2[] = hasCurves
        ? samplePolygonPoints(shape)
        : shape.points.map(p => [p[0], p[1]] as P2);
      const offsetPts = offsetClosedRingMiter(sourcePts, signedDistance);
      if (!offsetPts) return null;
      return {
        kind: 'polygon',
        points: offsetPts,
        closed: true,
        pending: false,
        ...(shape.construction ? { construction: true } : {}),
      };
    }
    const sourcePts: P2[] = hasCurves
      ? samplePolygonPoints(shape)
      : shape.points.map(p => [p[0], p[1]] as P2);
    const offsetPts = offsetOpenPolyline(sourcePts, signedDistance);
    if (!offsetPts) return null;
    return {
      kind: 'polygon',
      points: offsetPts,
      closed: false,
      pending: false,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  return null;
}

/**
 * Duplicate selected (or last active) sketch shape(s) offset outward (`signedDistance > 0`)
 * or inward (`signedDistance < 0`), preserving exact analytic `rectangle`/`circle`/`slot` forms (#128).
 */
export function offsetSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  signedDistance: number,
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };
  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const created = offsetSingleShape(shapes[idx], signedDistance);
    if (created) {
      addedIndices.push(next.length);
      next.push(created);
    }
  }
  if (addedIndices.length === 0) return { ok: false, reason: 'collapsed' };
  return { ok: true, shapes: next, addedIndices };
}

/**
 * Mirror-copy selected (or last active) shape(s) cleanly adjacent across their bounding edge
 * (`horizontal`: reflect across right edge `maxX`; `vertical`: reflect across bottom edge `minY`),
 * negating arc bulges so curved contours mirror accurately (#128).
 */
export function mirrorCopySelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  axis: 'horizontal' | 'vertical',
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };
  const box = computeSelectionBounds(shapes, targets);
  if (!box) return { ok: false, reason: 'no-bounds' };
  const mirrorPt = (p: readonly [number, number]): [number, number] =>
    axis === 'horizontal'
      ? [round2(2 * box.maxX - p[0]), p[1]]
      : [p[0], round2(2 * box.minY - p[1])];

  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const sh = structuredClone(shapes[idx]);
    let mirrored: SketchShape;
    switch (sh.kind) {
      case 'circle':
        mirrored = { ...sh, c: mirrorPt(sh.c) };
        break;
      case 'rectangle': {
        const a = mirrorPt(sh.a);
        const b = mirrorPt(sh.b);
        mirrored = {
          ...sh,
          a: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
          b: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
        };
        break;
      }
      case 'slot':
        mirrored = { ...sh, a: mirrorPt(sh.a), b: mirrorPt(sh.b) };
        break;
      case 'polygon': {
        const reflectDeg = (deg: number) => (axis === 'horizontal' ? 180 - deg : -deg);
        const mirCircles = sh.circles ? sh.circles.map(c => ({ ...c, c: mirrorPt(c.c) })) : undefined;
        if (sh.ellipse) {
          const rebuilt = rebuildAnalyticEllipse(sh, {
            ...sh.ellipse,
            center: mirrorPt(sh.ellipse.center),
            angle: reflectDeg(sh.ellipse.angle),
          });
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else if (sh.spline) {
          const rebuilt = rebuildAnalyticSpline(sh, sh.spline.fit.map(mirrorPt), reflectDeg);
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else {
          const nextRules = transformPolygonRules(sh.rules, { kind: 'mirrorCopy', hvMode: 'keep' });
          mirrored = {
            ...sh,
            points: sh.points.map(mirrorPt),
            ...(sh.bulges ? { bulges: sh.bulges.map(b => -b) } : {}),
            ...(sh.beziers
              ? {
                  beziers: sh.beziers.map(seg =>
                    seg ? { cp1: mirrorPt(seg.cp1), cp2: mirrorPt(seg.cp2) } : null,
                  ),
                }
              : {}),
            ...(sh.rules ? { rules: nextRules } : {}),
            ...(mirCircles ? { circles: mirCircles } : {}),
          };
        }
        break;
      }
      case 'bezier':
        mirrored = { ...sh, poles: sh.poles.map(mirrorPt) };
        break;
      case 'text':
        mirrored = { ...sh, at: mirrorPt(sh.at) };
        break;
      default:
        mirrored = sh;
        break;
    }
    addedIndices.push(next.length);
    next.push(mirrored);
  }
  return { ok: true, shapes: next, addedIndices };
}

function pointToSegmentDistSq(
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
  if (len2 <= 1e-12) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function pointInPolygon2D(px: number, py: number, pts: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect = (yi > py) !== (yj > py)
      && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function shapeBoundarySegments(sh: SketchShape): [P2, P2][] {
  switch (sh.kind) {
    case 'rectangle': {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      const p0: P2 = [minX, minY];
      const p1: P2 = [maxX, minY];
      const p2: P2 = [maxX, maxY];
      const p3: P2 = [minX, maxY];
      return [[p0, p1], [p1, p2], [p2, p3], [p3, p0]];
    }
    case 'polygon': {
      const segs: [P2, P2][] = [];
      const n = sh.points.length;
      if (n < 2) return segs;
      const hasCurves = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4)) || hasPolygonBeziers(sh);
      if (hasCurves) {
        const pts = samplePolygonPoints(sh);
        const limit = sh.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < limit; i++) {
          segs.push([pts[i], pts[(i + 1) % pts.length]]);
        }
        return segs;
      }
      const count = sh.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        segs.push([sh.points[i], sh.points[(i + 1) % n]]);
      }
      return segs;
    }
    case 'bezier': {
      const segs: [P2, P2][] = [];
      for (let i = 0; i + 1 < sh.poles.length; i++) {
        segs.push([sh.poles[i], sh.poles[i + 1]]);
      }
      return segs;
    }
    case 'slot':
      return [[sh.a, sh.b]];
    default:
      return [];
  }
}

export interface SketchMousePickHit {
  readonly shapeIndex: number;
  readonly segment?: readonly [P2, P2];
  readonly distanceMm: number;
}

/**
 * Pure 2D sketch hit-test for interactive Modify mouse-flow tools (`Offset` / `Mirror`, #419).
 * Prefers nearest boundary/edge segment within `tolMm`, falling back to interior containment
 * for closed shapes so clicking either an edge or the interior reliably picks the shape.
 */
export function pickSketchShapeOrSegmentAtPoint(
  shapes: readonly SketchShape[],
  pt: readonly [number, number],
  tolMm: number,
): SketchMousePickHit | null {
  const [px, py] = pt;
  const tolSq = tolMm * tolMm;
  let bestEdge: SketchMousePickHit | null = null;
  let bestInterior: SketchMousePickHit | null = null;

  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    if (!sh) continue;
    const segs = shapeBoundarySegments(sh);
    for (const seg of segs) {
      const d2 = pointToSegmentDistSq(px, py, seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
      if (d2 <= tolSq) {
        const dist = Math.sqrt(d2);
        if (!bestEdge || dist < bestEdge.distanceMm) {
          bestEdge = { shapeIndex: i, segment: seg, distanceMm: dist };
        }
      }
    }
    if (sh.kind === 'circle') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      const distToCenter = Math.hypot(px - sh.c[0], py - sh.c[1]);
      const rimDist = Math.abs(distToCenter - r);
      if (rimDist <= tolMm && (!bestEdge || rimDist < bestEdge.distanceMm)) {
        bestEdge = { shapeIndex: i, distanceMm: rimDist };
      } else if (distToCenter < r && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: distToCenter };
      }
    } else if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      if (px >= minX && px <= maxX && py >= minY && py <= maxY && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: 0 };
      }
    } else if (sh.kind === 'slot') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      const dist = Math.sqrt(pointToSegmentDistSq(px, py, sh.a[0], sh.a[1], sh.b[0], sh.b[1]));
      if (Math.abs(dist - r) <= tolMm && (!bestEdge || Math.abs(dist - r) < bestEdge.distanceMm)) {
        bestEdge = { shapeIndex: i, segment: [sh.a, sh.b], distanceMm: Math.abs(dist - r) };
      } else if (dist <= r && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: dist };
      }
    } else if (sh.kind === 'polygon' && sh.closed && sh.points.length >= 2) {
      const hasCurves = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4)) || hasPolygonBeziers(sh);
      const ring = hasCurves ? samplePolygonPoints(sh) : sh.points;
      if (ring.length >= 3 && pointInPolygon2D(px, py, ring) && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: 0 };
      }
    }
  }
  return bestEdge ?? bestInterior;
}

/**
 * Determine whether a canvas click/hover point lies `'inward'` or `'outward'` relative to the
 * selected sketch shape(s) for interactive 2-click Offset mouse-flow (#419).
 */
export function classifyOffsetDirectionForPoint(
  shapes: readonly SketchShape[],
  targetIndices: readonly number[],
  pt: readonly [number, number],
): 'inward' | 'outward' {
  const [px, py] = pt;
  for (const idx of targetIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      if (px > minX && px < maxX && py > minY && py < maxY) return 'inward';
    } else if (sh.kind === 'circle') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      if (Math.hypot(px - sh.c[0], py - sh.c[1]) < r) return 'inward';
    } else if (sh.kind === 'slot') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      if (Math.sqrt(pointToSegmentDistSq(px, py, sh.a[0], sh.a[1], sh.b[0], sh.b[1])) < r) return 'inward';
    } else if (sh.kind === 'polygon' && sh.closed && sh.points.length >= 2) {
      const hasCurves = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4)) || hasPolygonBeziers(sh);
      const ring = hasCurves ? samplePolygonPoints(sh) : sh.points;
      if (ring.length >= 3 && pointInPolygon2D(px, py, ring)) return 'inward';
    }
  }
  return 'outward';
}

export type SketchMirrorAxisMode = 'bounds' | 'origin-y' | 'origin-x' | 'pick-line';

/**
 * Resolves the 2D mirror axis line `(a, b)` for the active Mirror pill axis mode (#1476):
 * - `'origin-y'`: Origin Y-axis (`X = 0`)
 * - `'origin-x'`: Origin X-axis (`Y = 0`)
 * - `'pick-line'`: User-picked construction/reference line (or `null` if not picked yet)
 * - `'bounds'`: Bounding-box right edge (`mirror-h`) or bottom edge (`mirror-v`)
 */
export function resolveMirrorAxisForMode(
  shapes: readonly SketchShape[],
  targets: readonly number[],
  axisMode: SketchMirrorAxisMode,
  action: 'mirror-h' | 'mirror-v',
  pickedLine?: readonly [P2, P2] | null,
): readonly [P2, P2] | null {
  if (axisMode === 'origin-y') {
    return [[0, -100], [0, 100]];
  }
  if (axisMode === 'origin-x') {
    return [[-100, 0], [100, 0]];
  }
  if (axisMode === 'pick-line') {
    return pickedLine ?? null;
  }
  const box = computeSelectionBounds(shapes, targets);
  if (!box) return null;
  const axisA: P2 = action === 'mirror-h' ? [box.maxX, box.minY - 10] : [box.minX - 10, box.minY];
  const axisB: P2 = action === 'mirror-h' ? [box.maxX, box.maxY + 10] : [box.maxX + 10, box.minY];
  return [axisA, axisB];
}

/**
 * Exact analytic 2D reflection of selected sketch shape(s) across an arbitrary axis line
 * through `lineA -> lineB` (#419). Preserves exact rectangles for axis-aligned mirrors,
 * converts oblique reflected rectangles to exact 4-vertex polygons, and negates arc bulges.
 */
export function mirrorCopyShapesAcrossLine(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  lineA: readonly [number, number],
  lineB: readonly [number, number],
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const dx = lineB[0] - lineA[0];
  const dy = lineB[1] - lineA[1];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1e-6) return { ok: false, reason: 'degenerate-axis' };
  const ux = dx / len;
  const uy = dy / len;
  const axisAngleRad = Math.atan2(uy, ux);
  const axisAligned = Math.abs(ux) < 1e-5 || Math.abs(uy) < 1e-5;

  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };

  const mirrorPt = (p: readonly [number, number]): [number, number] => {
    const vx = p[0] - lineA[0];
    const vy = p[1] - lineA[1];
    const proj = vx * ux + vy * uy;
    return [
      round2(lineA[0] + 2 * proj * ux - vx),
      round2(lineA[1] + 2 * proj * uy - vy),
    ];
  };

  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const sh = structuredClone(shapes[idx]);
    let mirrored: SketchShape;
    switch (sh.kind) {
      case 'circle':
        mirrored = { ...sh, c: mirrorPt(sh.c) };
        break;
      case 'rectangle': {
        if (axisAligned) {
          const a = mirrorPt(sh.a);
          const b = mirrorPt(sh.b);
          mirrored = {
            ...sh,
            a: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
            b: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
          };
        } else {
          const minX = Math.min(sh.a[0], sh.b[0]);
          const maxX = Math.max(sh.a[0], sh.b[0]);
          const minY = Math.min(sh.a[1], sh.b[1]);
          const maxY = Math.max(sh.a[1], sh.b[1]);
          mirrored = {
            kind: 'polygon',
            closed: true,
            points: [
              mirrorPt([minX, minY]),
              mirrorPt([maxX, minY]),
              mirrorPt([maxX, maxY]),
              mirrorPt([minX, maxY]),
            ],
          };
        }
        break;
      }
      case 'slot':
        mirrored = { ...sh, a: mirrorPt(sh.a), b: mirrorPt(sh.b) };
        break;
      case 'polygon': {
        const axisAngleDeg = (axisAngleRad * 180) / Math.PI;
        const reflectDeg = (deg: number) => 2 * axisAngleDeg - deg;
        const mirCircles = sh.circles ? sh.circles.map(c => ({ ...c, c: mirrorPt(c.c) })) : undefined;
        if (sh.ellipse) {
          const rebuilt = rebuildAnalyticEllipse(sh, {
            ...sh.ellipse,
            center: mirrorPt(sh.ellipse.center),
            angle: reflectDeg(sh.ellipse.angle),
          });
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else if (sh.spline) {
          const rebuilt = rebuildAnalyticSpline(sh, sh.spline.fit.map(mirrorPt), reflectDeg);
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else {
          const hvMode = classifyHvTransformMode('reflect', axisAngleDeg);
          const nextHv = transformPolygonHv(sh.hv, hvMode);
          const nextRules = transformPolygonRules(sh.rules, { kind: 'mirrorCopy', hvMode });
          mirrored = {
            ...sh,
            points: sh.points.map(mirrorPt),
            ...(sh.bulges ? { bulges: sh.bulges.map(b => -b) } : {}),
            ...(sh.beziers
              ? {
                  beziers: sh.beziers.map(seg =>
                    seg ? { cp1: mirrorPt(seg.cp1), cp2: mirrorPt(seg.cp2) } : null,
                  ),
                }
              : {}),
            ...(sh.hv ? { hv: nextHv } : {}),
            ...(sh.rules ? { rules: nextRules } : {}),
            ...(mirCircles ? { circles: mirCircles } : {}),
          };
        }
        break;
      }
      case 'bezier':
        mirrored = { ...sh, poles: sh.poles.map(mirrorPt) };
        break;
      case 'text':
        mirrored = { ...sh, at: mirrorPt(sh.at) };
        break;
      default:
        mirrored = sh;
        break;
    }
    addedIndices.push(next.length);
    next.push(mirrored);
  }
  return { ok: true, shapes: next, addedIndices };
}

function isGeometricallySameShape(a: SketchShape, b: SketchShape): boolean {
  if (a.kind !== b.kind) return false;
  const eps = 1e-3;
  const ptEq = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < eps;
  switch (a.kind) {
    case 'circle':
      return b.kind === 'circle' && ptEq(a.c, b.c) && Math.abs(a.r - b.r) < eps;
    case 'rectangle':
      return b.kind === 'rectangle' && ptEq(a.a, b.a) && ptEq(a.b, b.b);
    case 'slot':
      return b.kind === 'slot' && Math.abs(a.r - b.r) < eps && ((ptEq(a.a, b.a) && ptEq(a.b, b.b)) || (ptEq(a.a, b.b) && ptEq(a.b, b.a)));
    case 'polygon': {
      if (b.kind !== 'polygon' || a.closed !== b.closed || a.points.length !== b.points.length) return false;
      if (a.ellipse && b.ellipse) {
        return ptEq(a.ellipse.center, b.ellipse.center)
          && Math.abs(a.ellipse.rx - b.ellipse.rx) < eps
          && Math.abs(a.ellipse.ry - b.ellipse.ry) < eps;
      }
      return a.points.every(p => b.points.some(q => ptEq(p, q)));
    }
    case 'bezier':
      return b.kind === 'bezier' && a.poles.length === b.poles.length && a.poles.every((p, i) => ptEq(p, b.poles[i]));
    case 'text':
      return b.kind === 'text' && ptEq(a.at, b.at) && a.text === b.text;
    default:
      return false;
  }
}

/**
 * Mirror a newly drawn primitive shape across the active 2D Sketch live symmetry axis
 * (`'y'` mirrors across vertical X=0; `'x'` mirrors across horizontal Y=0) (#530).
 * Skips self-symmetric shapes (e.g. circle centered on the axis or symmetric rectangle)
 * so duplicate overlapping shapes are never created.
 */
export function appendSymmetryMirrorShape(
  sketch: SketchState,
  drawnIndex: number,
  axis: 'off' | 'x' | 'y',
): { readonly sketch: SketchState; readonly addedIndex: number } | null {
  if (axis === 'off') return null;
  const shapes = getSketchShapes(sketch);
  if (drawnIndex < 0 || drawnIndex >= shapes.length) return null;
  const src = shapes[drawnIndex];
  const lineA: P2 = axis === 'y' ? [0, -100] : [-100, 0];
  const lineB: P2 = axis === 'y' ? [0, 100] : [100, 0];
  const res = mirrorCopyShapesAcrossLine(shapes, [drawnIndex], lineA, lineB);
  if (!res.ok || res.addedIndices.length === 0) return null;
  const addedIndex = res.addedIndices[0];
  const mirrored = res.shapes[addedIndex];
  if (isGeometricallySameShape(src, mirrored)) return null;
  return {
    sketch: applyShapesToSketch(sketch, res.shapes, drawnIndex),
    addedIndex,
  };
}

/**
 * Resolve the mirror axis line `[lineA, lineB]` for Step 2 of interactive Mirror mouse-flow (#419):
 * - If the pointer hits an edge/line segment (on a guide line or any shape edge), uses that exact segment.
 * - Otherwise infers the nearest bounding-box side toward the clicked point (left/right -> vertical mirror
 *   axis; top/bottom -> horizontal mirror axis) so clicking a side completes the mirror cleanly.
 */
export function resolveMirrorLineForCanvasClick(
  shapes: readonly SketchShape[],
  targetIndices: readonly number[],
  pt: readonly [number, number],
  tolMm: number,
): readonly [P2, P2] | null {
  const hit = pickSketchShapeOrSegmentAtPoint(shapes, pt, tolMm);
  if (hit?.segment) return hit.segment;
  const box = computeSelectionBounds(shapes, targetIndices);
  if (!box) return null;
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  const dx = pt[0] - cx;
  const dy = pt[1] - cy;
  const halfW = Math.max(1e-3, (box.maxX - box.minX) * 0.5);
  const halfH = Math.max(1e-3, (box.maxY - box.minY) * 0.5);
  // Compare normalized distance from center so aspect ratio doesn't skew side choice.
  if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) {
    const axisX = dx >= 0 ? box.maxX : box.minX;
    return [[axisX, box.minY], [axisX, box.maxY]];
  }
  const axisY = dy >= 0 ? box.maxY : box.minY;
  return [[box.minX, axisY], [box.maxX, axisY]];
}

/** Whether a shape carries a persisted `fixed` anchor constraint (Wave 24 P1.1). */
export function isShapeFixed(shape: SketchShape | null | undefined): boolean {
  if (!shape) return false;
  if ((shape as SketchShape & { readonly fixed?: boolean }).fixed === true) return true;
  if (shape.kind === 'polygon' && shape.points.length > 0 && shape.rules?.length) {
    const fixedPts = new Set(shape.rules.filter(r => r.kind === 'fix').map(r => r.point));
    if (fixedPts.size >= shape.points.length) return true;
  }
  return false;
}

/** Persist or clear `fixed` on any SketchShape (Wave 24 P1.1). */
export function setShapeFixed<T extends SketchShape>(shape: T, fixed: boolean): T {
  const copy = { ...shape } as T & { fixed?: boolean };
  if (fixed) {
    copy.fixed = true;
  } else {
    delete copy.fixed;
  }
  return copy;
}

/**
 * Canonical 2D sketch Offset preview calculation shared by Canvas gizmo, hover preview,
 * and inline Offset toolbar pill (#1784):
 * - Rejects `0 mm` / empty / non-finite distances (`valid: false`) instead of silently
 *   falling back to a stale `+2 mm` preview.
 * - Preserves exact inward (`-dist`) vs outward (`+dist`) sign and normalizes negative
 *   direct input against the active direction toggle without double-negation.
 */
export interface SketchOffsetPreviewState {
  readonly valid: boolean;
  readonly effectiveDir: 'outward' | 'inward';
  readonly absDist: number;
  readonly signedDist: number;
}

export function resolveOffsetPreviewState(
  offsetDistInput: string,
  offsetDir: 'outward' | 'inward',
): SketchOffsetPreviewState {
  const trimmed = offsetDistInput.trim();
  if (!trimmed) {
    return { valid: false, effectiveDir: offsetDir, absDist: 0, signedDist: 0 };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || Math.abs(parsed) < 1e-6) {
    return { valid: false, effectiveDir: offsetDir, absDist: 0, signedDist: 0 };
  }
  const effectiveDir: 'outward' | 'inward' =
    parsed < 0 ? (offsetDir === 'inward' ? 'outward' : 'inward') : offsetDir;
  const absDist = Math.abs(parsed);
  const signedDist = effectiveDir === 'inward' ? -absDist : absDist;
  return { valid: true, effectiveDir, absDist, signedDist };
}

/**
 * Unified Construction active/checked predicate across Toolbar `보조` pill,
 * Right Inspector `보조 형상` switch, and Transform header toggle (Wave 24 P0.3).
 */
