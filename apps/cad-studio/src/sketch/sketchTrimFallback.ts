import { arcOf, trimAt } from '@barocss/cad-model/sketch';
import type { P2, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  getSketchGeometricConstraints,
  withSketchGeometricConstraints,
  type PersistedGeometricConstraint,
} from './sketch2dTransformCore';

type OpenPolygon = Extract<SketchShape, { kind: 'polygon' }>;
export type TrimInterval = readonly [P2, P2];

const EPS = 1e-6;
const END_TOL = 1e-4;
const MAX_FALLBACK_CUTS = 3;

function dist(a: P2, b: P2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function round6(p: P2): P2 {
  return [Math.round(p[0] * 1e6) / 1e6 || 0, Math.round(p[1] * 1e6) / 1e6 || 0];
}

function isOpenStraightSegment(shape: SketchShape): shape is OpenPolygon {
  return (
    shape.kind === 'polygon' &&
    !shape.closed &&
    shape.points.length === 2 &&
    !shape.fromSpline &&
    !shape.spline &&
    !shape.fromEllipse &&
    !shape.ellipse &&
    !(shape.bulges?.some(b => Math.abs(b) > 1e-9)) &&
    !(shape.beziers?.some(Boolean))
  );
}

function hasOnlyOrientationConstraint(shape: OpenPolygon): boolean {
  const hasHv = Boolean((shape.hv?.h?.length ?? 0) > 0 || (shape.hv?.v?.length ?? 0) > 0);
  if (!hasHv) return false;
  return (
    !shape.rules?.length &&
    !shape.tangents?.length &&
    !shape.equalRadii?.length &&
    !shape.concentric?.length &&
    !Object.keys(shape.lengths ?? {}).length &&
    !Object.keys(shape.radii ?? {}).length
  );
}

function stripHv(shape: OpenPolygon): OpenPolygon {
  if (!shape.hv) return shape;
  const { hv: _hv, ...rest } = shape;
  return rest;
}

function restoreHvIfCollinear(piece: SketchShape, sourceHv: OpenPolygon['hv']): SketchShape {
  if (!sourceHv || !isOpenStraightSegment(piece)) return piece;
  const [a, b] = piece.points;
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (sourceHv.h.length > 0 && dy <= 1e-4 && dx > 1e-4) {
    return { ...piece, hv: { h: [0], v: [] } };
  }
  if (sourceHv.v.length > 0 && dx <= 1e-4 && dy > 1e-4) {
    return { ...piece, hv: { h: [], v: [0] } };
  }
  return piece;
}

function pointToSegmentDist(p: P2, a: P2, b: P2): { dist: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return { dist: dist(p, a), t: 0 };
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const proj: P2 = [a[0] + dx * t, a[1] + dy * t];
  return { dist: dist(p, proj), t };
}

function extractBoundarySegments(
  shapes: readonly SketchShape[],
  skipShape: SketchShape,
  excluded?: ReadonlySet<SketchShape>,
): Array<readonly [P2, P2]> {
  const out: Array<readonly [P2, P2]> = [];
  for (const s of shapes) {
    if (s === skipShape || excluded?.has(s)) continue;
    if (s.kind === 'rectangle') {
      const x0 = Math.min(s.a[0], s.b[0]);
      const x1 = Math.max(s.a[0], s.b[0]);
      const y0 = Math.min(s.a[1], s.b[1]);
      const y1 = Math.max(s.a[1], s.b[1]);
      const c: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      for (let i = 0; i < 4; i++) out.push([c[i], c[(i + 1) % 4]]);
    } else if (s.kind === 'polygon' && s.points.length >= 2) {
      const n = s.points.length;
      const count = s.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        if (Math.abs(s.bulges?.[i] ?? 0) > 1e-9 || s.beziers?.[i]) continue;
        out.push([s.points[i], s.points[(i + 1) % n]]);
      }
    }
  }
  return out;
}

/** Exact segment-segment intersection parameter `t` in (0, 1) on [a, b] and `u` in [0, 1] on [c, d]. */
function segmentIntersectionT(a: P2, b: P2, c: P2, d: P2): { t: number; u: number } | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) <= 1e-10) return null;
  const qpx = c[0] - a[0];
  const qpy = c[1] - a[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return { t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)) };
  }
  return null;
}

/** Exact line-segment [a, b] vs circle (center, radius) intersection fractions `t` in (0, 1). */
function segmentCircleIntersectionsT(a: P2, b: P2, center: readonly [number, number], radius: number): number[] {
  if (!(radius > EPS)) return [];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const fx = a[0] - center[0];
  const fy = a[1] - center[1];
  const A = dx * dx + dy * dy;
  if (A <= 1e-12) return [];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * A * C;
  if (disc < -1e-9) return [];
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const out: number[] = [];
  for (const t of [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)]) {
    if (t >= -1e-6 && t <= 1 + 1e-6) {
      out.push(Math.max(0, Math.min(1, t)));
    }
  }
  return out;
}

function angleInArcSweep(angle: number, start: number, sweep: number, tol = 1e-5): boolean {
  if (Math.abs(sweep) >= Math.PI * 2 - tol) return true;
  const twoPi = Math.PI * 2;
  if (sweep >= 0) {
    let d = (angle - start) % twoPi;
    if (d < -tol) d += twoPi;
    return d >= -tol && d <= sweep + tol;
  }
  let d = (start - angle) % twoPi;
  if (d < -tol) d += twoPi;
  return d >= -tol && d <= -sweep + tol;
}

function interiorCutFractions(
  target: OpenPolygon,
  shapes: readonly SketchShape[],
  excluded?: ReadonlySet<SketchShape>,
): number[] {
  const [a, b] = target.points;
  const len = dist(a, b);
  if (len <= END_TOL) return [];
  const fracs: number[] = [];
  const pushFrac = (t: number) => {
    const pos = t * len;
    if (pos > END_TOL && pos < len - END_TOL) {
      if (!fracs.some(f => Math.abs(f - t) * len <= END_TOL)) {
        fracs.push(t);
      }
    }
  };
  const segs = extractBoundarySegments(shapes, target, excluded);
  for (const [c, d] of segs) {
    const hit = segmentIntersectionT(a, b, c, d);
    if (hit) pushFrac(hit.t);
  }
  // Exact analytic intersections against Circles, Slots, and curved Polygon arcs (#2D-8)
  for (const s of shapes) {
    if (s === target || excluded?.has(s)) continue;
    if (s.kind === 'circle') {
      for (const t of segmentCircleIntersectionsT(a, b, s.c, s.r)) pushFrac(t);
    } else if (s.kind === 'slot') {
      const sdx = s.b[0] - s.a[0];
      const sdy = s.b[1] - s.a[1];
      const sLen = Math.hypot(sdx, sdy);
      if (sLen > EPS && s.r > EPS) {
        const nx = (-sdy / sLen) * s.r;
        const ny = (sdx / sLen) * s.r;
        const p0: P2 = [s.a[0] + nx, s.a[1] + ny];
        const p1: P2 = [s.b[0] + nx, s.b[1] + ny];
        const p2: P2 = [s.b[0] - nx, s.b[1] - ny];
        const p3: P2 = [s.a[0] - nx, s.a[1] - ny];
        for (const [c, d] of [[p0, p1], [p2, p3]] as const) {
          const hit = segmentIntersectionT(a, b, c, d);
          if (hit) pushFrac(hit.t);
        }
        const baseAng = Math.atan2(sdy, sdx);
        for (const [center, startAng] of [
          [s.b, baseAng - Math.PI * 0.5],
          [s.a, baseAng + Math.PI * 0.5],
        ] as const) {
          for (const t of segmentCircleIntersectionsT(a, b, center, s.r)) {
            const px = a[0] + (b[0] - a[0]) * t;
            const py = a[1] + (b[1] - a[1]) * t;
            if (angleInArcSweep(Math.atan2(py - center[1], px - center[0]), startAng, Math.PI)) {
              pushFrac(t);
            }
          }
        }
      }
    } else if (s.kind === 'polygon' && s.points.length >= 2) {
      const n = s.points.length;
      const count = s.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        const bulge = s.bulges?.[i] ?? 0;
        if (Math.abs(bulge) <= 1e-9) continue;
        const arc = arcOf(s.points[i], s.points[(i + 1) % n], bulge);
        for (const t of segmentCircleIntersectionsT(a, b, arc.center, arc.radius)) {
          const px = a[0] + (b[0] - a[0]) * t;
          const py = a[1] + (b[1] - a[1]) * t;
          if (angleInArcSweep(Math.atan2(py - arc.center[1], px - arc.center[0]), arc.start, arc.sweep)) {
            pushFrac(t);
          }
        }
      }
    }
  }
  fracs.sort((x, y) => x - y);
  return fracs;
}

function makePiece(source: OpenPolygon, a: P2, b: P2): OpenPolygon {
  const base: OpenPolygon = {
    kind: 'polygon',
    points: [round6(a), round6(b)],
    closed: false,
    bulges: [0, 0],
    ...(source.construction ? { construction: true as const } : {}),
  };
  return restoreHvIfCollinear(base, source.hv) as OpenPolygon;
}

/**
 * Fallback for click-Trim (#732):
 * 1) If the clicked 2-point open straight line has only an auto-H/V orientation constraint,
 *    temporarily relax `hv`, run `trimAt`, and restore `hv` on surviving collinear pieces.
 * 2) If the clicked 2-point open segment has no interior crossings (e.g. already split at an
 *    intersection), remove that clicked segment cleanly instead of refusing with "Nothing to trim".
 */
export function trimClickFallback(
  shapes: SketchShape[],
  at: P2,
  tol: number,
  protectedShapes?: ReadonlySet<SketchShape>,
  excludedBoundaries?: ReadonlySet<SketchShape>,
): { shapes: SketchShape[] } | null {
  let hitIdx = -1;
  let bestDist = tol;
  let hitT = 0.5;
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    if (s.construction || protectedShapes?.has(s) || !isOpenStraightSegment(s)) continue;
    const res = pointToSegmentDist(at, s.points[0], s.points[1]);
    if (res.dist <= bestDist) {
      bestDist = res.dist;
      hitIdx = i;
      hitT = res.t;
    }
  }
  if (hitIdx < 0) return null;
  const target = shapes[hitIdx] as OpenPolygon;

  // Step 1: Retry `trimAt` with orientation-only `hv` stripped so H/V lines can be trimmed.
  if (hasOnlyOrientationConstraint(target)) {
    const relaxedTarget = stripHv(target);
    const relaxedShapes = shapes.map((s, idx) => (idx === hitIdx ? relaxedTarget : s));
    const retry = trimAt(relaxedShapes, at, tol, protectedShapes, undefined, excludedBoundaries ?? protectedShapes);
    if (!('error' in retry)) {
      const restored = retry.shapes.map(s => (shapes.includes(s) ? s : restoreHvIfCollinear(s, target.hv)));
      return { shapes: restored };
    }
  }

  // Step 2: Handle a 2-point open segment directly (1+ interior crossings or 0 interior crossings after split).
  const [a, b] = target.points;
  const len = dist(a, b);
  if (len <= END_TOL) return null;
  const cuts = interiorCutFractions(target, shapes, excludedBoundaries);

  if (cuts.length === 0) {
    // Already split at intersection (or standalone un-crossed open segment): delete the clicked segment.
    return { shapes: shapes.filter((_, idx) => idx !== hitIdx) };
  }

  const highIdx = cuts.findIndex(c => c > hitT);
  const low = highIdx > 0 ? cuts[highIdx - 1] : highIdx === -1 ? cuts[cuts.length - 1] : undefined;
  const high = highIdx >= 0 ? cuts[highIdx] : undefined;
  const lerp = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const replacements: OpenPolygon[] = [];
  if (low !== undefined && low * len > END_TOL) {
    replacements.push(makePiece(target, a, lerp(low)));
  }
  if (high !== undefined && (1 - high) * len > END_TOL) {
    replacements.push(makePiece(target, lerp(high), b));
  }
  if (replacements.length === 0 && low === undefined && high === undefined) return null;
  const next = [...shapes.slice(0, hitIdx), ...replacements, ...shapes.slice(hitIdx + 1)];
  return { shapes: weldAndJoinTrimmedShapes(next) };
}

/**
 * Computes exact analytic intersection between infinite line `(l0, l1)` and circle `(center, radius)`
 * nearest to `nearPt`, or `null` if no real intersection exists.
 */
function nearestLineCircleIntersection(
  l0: P2,
  l1: P2,
  center: readonly [number, number],
  radius: number,
  nearPt: P2,
): P2 | null {
  if (!(radius > EPS)) return null;
  const dx = l1[0] - l0[0];
  const dy = l1[1] - l0[1];
  const A = dx * dx + dy * dy;
  if (A <= 1e-12) return null;
  const fx = l0[0] - center[0];
  const fy = l0[1] - center[1];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * A * C;
  if (disc < -1e-7) return null;
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const candidates: P2[] = [
    [l0[0] + dx * ((-B - sqrtD) / (2 * A)), l0[1] + dy * ((-B - sqrtD) / (2 * A))],
    [l0[0] + dx * ((-B + sqrtD) / (2 * A)), l0[1] + dy * ((-B + sqrtD) / (2 * A))],
  ];
  return dist(candidates[0], nearPt) <= dist(candidates[1], nearPt) ? candidates[0] : candidates[1];
}

/** Recompute circular arc bulge (`tan(sweep / 4)`) preserving the original circle center & direction after a tiny endpoint weld. */
function recomputeArcBulgeForWeldedEndpoints(
  oldA: P2,
  oldB: P2,
  oldBulge: number,
  newA: P2,
  newB: P2,
): number {
  if (Math.abs(oldBulge) <= 1e-9) return 0;
  const arc = arcOf(oldA, oldB, oldBulge);
  if (!Number.isFinite(arc.radius) || arc.radius <= EPS) return oldBulge;
  const angA = Math.atan2(newA[1] - arc.center[1], newA[0] - arc.center[0]);
  const angB = Math.atan2(newB[1] - arc.center[1], newB[0] - arc.center[0]);
  const twoPi = Math.PI * 2;
  let sweep = angB - angA;
  if (oldBulge > 0) {
    while (sweep <= 0) sweep += twoPi;
    while (sweep > twoPi) sweep -= twoPi;
  } else {
    while (sweep >= 0) sweep -= twoPi;
    while (sweep < -twoPi) sweep += twoPi;
  }
  const nextBulge = Math.tan(sweep / 4);
  return Number.isFinite(nextBulge) ? Math.round(nextBulge * 1e9) / 1e9 : oldBulge;
}

type PolygonBezierSeg = NonNullable<OpenPolygon['beziers']>[number];

function cloneBezierSeg(seg: PolygonBezierSeg | undefined): PolygonBezierSeg {
  if (!seg) return null;
  return { cp1: [seg.cp1[0], seg.cp1[1]] as P2, cp2: [seg.cp2[0], seg.cp2[1]] as P2 };
}

function reverseBezierSeg(seg: PolygonBezierSeg | undefined): PolygonBezierSeg {
  if (!seg) return null;
  return { cp1: [seg.cp2[0], seg.cp2[1]] as P2, cp2: [seg.cp1[0], seg.cp1[1]] as P2 };
}

function reverseOpenPolygon(poly: OpenPolygon): OpenPolygon {
  const n = poly.points.length;
  const revPts: P2[] = [...poly.points].reverse().map(p => [p[0], p[1]]);
  const hasBulges = Boolean(poly.bulges?.some(b => Math.abs(b) > 1e-9));
  const hasBeziers = Boolean(poly.beziers?.some(Boolean));
  let bulgesField: { bulges: number[] } | Record<string, never> = {};
  if (hasBulges) {
    const revBulges: number[] = [];
    for (let k = 0; k < n - 1; k++) {
      const origEdge = n - 2 - k;
      const b = poly.bulges?.[origEdge] ?? 0;
      revBulges.push(Math.abs(b) > 1e-9 ? -b : 0);
    }
    revBulges.push(0);
    bulgesField = { bulges: revBulges };
  } else if (poly.bulges) {
    bulgesField = { bulges: revPts.map(() => 0) };
  }
  let beziersField: { beziers: PolygonBezierSeg[] } | Record<string, never> = {};
  if (hasBeziers) {
    const revBeziers: PolygonBezierSeg[] = [];
    for (let k = 0; k < n - 1; k++) {
      const origEdge = n - 2 - k;
      revBeziers.push(reverseBezierSeg(poly.beziers?.[origEdge]));
    }
    beziersField = { beziers: revBeziers };
  }
  return { ...poly, points: revPts, ...bulgesField, ...beziersField };
}

function concatOpenPolygons(first: OpenPolygon, second: OpenPolygon): OpenPolygon {
  const pts1 = first.points;
  const pts2 = second.points;
  const mergedPts: P2[] = [...pts1.map(p => [p[0], p[1]] as P2), ...pts2.slice(1).map(p => [p[0], p[1]] as P2)];
  const anyBulge = Boolean(first.bulges?.some(b => Math.abs(b) > 1e-9) || second.bulges?.some(b => Math.abs(b) > 1e-9));
  const anyBezier = Boolean(first.beziers?.some(Boolean) || second.beziers?.some(Boolean));
  const mergedBulges: number[] = [];
  for (let i = 0; i < pts1.length - 1; i++) mergedBulges.push(first.bulges?.[i] ?? 0);
  for (let i = 0; i < pts2.length - 1; i++) mergedBulges.push(second.bulges?.[i] ?? 0);
  mergedBulges.push(0);
  const mergedBeziers: PolygonBezierSeg[] = [];
  if (anyBezier) {
    for (let i = 0; i < pts1.length - 1; i++) mergedBeziers.push(cloneBezierSeg(first.beziers?.[i]));
    for (let i = 0; i < pts2.length - 1; i++) mergedBeziers.push(cloneBezierSeg(second.beziers?.[i]));
  }
  return {
    kind: 'polygon',
    points: mergedPts,
    closed: false,
    ...(anyBulge || first.bulges || second.bulges ? { bulges: mergedBulges } : {}),
    ...(anyBezier ? { beziers: mergedBeziers } : {}),
  };
}

/**
 * Post-trim endpoint welding & open-chain joining (#1476, #1634):
 * 1) Welds open polygon/arc/cubic-Bézier endpoints within `weldTolMm` (default `1e-2 mm`) to their
 *    exact shared analytic circle–line intersection (when an arc meets a line) or shared midpoint,
 *    preserving exact analytic circular arc geometry via `arcOf` + `Math.tan(sweep / 4)` and
 *    cubic Bézier control points (`Polygon.beziers`).
 * 2) Joins open polygon/arc/cubic-Bézier chains whose endpoints coincide within `1e-4 mm` (reversing
 *    chains, negating arc bulges, and swapping cubic `cp1`/`cp2` as needed) and closes single chains
 *    into `closed: true` loops (including 2-vertex curved loops) so trimmed profiles resolve cleanly
 *    to `0 open endpoints · 1 closed region`.
 */
export function weldAndJoinTrimmedShapes(shapes: SketchShape[], weldTolMm = 1e-2): SketchShape[] {
  const work: SketchShape[] = shapes.map(s =>
    s.kind === 'polygon' && !s.closed && !s.construction && s.points.length >= 2
      ? {
          ...s,
          points: s.points.map(p => [p[0], p[1]] as P2),
          ...(s.bulges ? { bulges: [...s.bulges] } : {}),
          ...(s.beziers ? { beziers: s.beziers.map(seg => cloneBezierSeg(seg)) } : {}),
        }
      : s,
  );

  // Step 1: Collect open endpoints of non-construction open polygons and weld near-coincident pairs.
  type EndRef = { readonly shapeIdx: number; readonly end: 'start' | 'end' };
  const openRefs: EndRef[] = [];
  for (let i = 0; i < work.length; i++) {
    const s = work[i];
    if (s.kind === 'polygon' && !s.closed && !s.construction && s.points.length >= 2) {
      openRefs.push({ shapeIdx: i, end: 'start' }, { shapeIdx: i, end: 'end' });
    }
  }

  const getPt = (r: EndRef): P2 => {
    const poly = work[r.shapeIdx] as OpenPolygon;
    return r.end === 'start' ? poly.points[0] : poly.points[poly.points.length - 1];
  };
  const getAdjSeg = (r: EndRef): { edgeIdx: number; a: P2; b: P2; bulge: number } => {
    const poly = work[r.shapeIdx] as OpenPolygon;
    const edgeIdx = r.end === 'start' ? 0 : poly.points.length - 2;
    return {
      edgeIdx,
      a: poly.points[edgeIdx],
      b: poly.points[edgeIdx + 1],
      bulge: poly.bulges?.[edgeIdx] ?? 0,
    };
  };
  const setPt = (r: EndRef, nextPt: P2) => {
    const poly = work[r.shapeIdx] as OpenPolygon;
    const seg = getAdjSeg(r);
    const oldA = seg.a;
    const oldB = seg.b;
    const ptIdx = r.end === 'start' ? 0 : poly.points.length - 1;
    const oldPt = poly.points[ptIdx]!;
    const dx = nextPt[0] - oldPt[0];
    const dy = nextPt[1] - oldPt[1];
    poly.points[ptIdx] = [nextPt[0], nextPt[1]];
    if (Math.abs(seg.bulge) > 1e-9 && poly.bulges) {
      const newA = r.end === 'start' ? nextPt : oldA;
      const newB = r.end === 'start' ? oldB : nextPt;
      poly.bulges[seg.edgeIdx] = recomputeArcBulgeForWeldedEndpoints(oldA, oldB, seg.bulge, newA, newB);
    }
    const bez = poly.beziers?.[seg.edgeIdx];
    if (bez && poly.beziers && (Math.abs(dx) > 1e-12 || Math.abs(dy) > 1e-12)) {
      const mutableBeziers = poly.beziers as PolygonBezierSeg[];
      mutableBeziers[seg.edgeIdx] = r.end === 'start'
        ? {
            cp1: round6([bez.cp1[0] + dx, bez.cp1[1] + dy]),
            cp2: [bez.cp2[0], bez.cp2[1]],
          }
        : {
            cp1: [bez.cp1[0], bez.cp1[1]],
            cp2: round6([bez.cp2[0] + dx, bez.cp2[1] + dy]),
          };
    }
  };

  for (let i = 0; i < openRefs.length; i++) {
    const ra = openRefs[i];
    const pa = getPt(ra);
    let bestJ = -1;
    let bestD = weldTolMm + 1e-12;
    for (let j = i + 1; j < openRefs.length; j++) {
      const rb = openRefs[j];
      if (ra.shapeIdx === rb.shapeIdx) {
        const poly = work[ra.shapeIdx] as OpenPolygon;
        const hasBulge = Boolean(poly.bulges?.some(b => Math.abs(b) > 1e-9));
        const hasBezier = Boolean(poly.beziers?.some(Boolean));
        if (poly.points.length < 3 && !hasBulge && !hasBezier) continue;
      }
      const d = dist(pa, getPt(rb));
      if (d > 1e-7 && d <= bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    if (bestJ < 0) continue;
    const rb = openRefs[bestJ];
    const pb = getPt(rb);
    const segA = getAdjSeg(ra);
    const segB = getAdjSeg(rb);
    const mid: P2 = [(pa[0] + pb[0]) * 0.5, (pa[1] + pb[1]) * 0.5];
    let target: P2 = round6(mid);

    // If an arc endpoint meets a straight line endpoint, snap both to the exact analytic circle–line intersection!
    const aIsArc = Math.abs(segA.bulge) > 1e-6;
    const bIsArc = Math.abs(segB.bulge) > 1e-6;
    if (aIsArc !== bIsArc) {
      const arcSeg = aIsArc ? segA : segB;
      const lineSeg = aIsArc ? segB : segA;
      const arc = arcOf(arcSeg.a, arcSeg.b, arcSeg.bulge);
      const exact = nearestLineCircleIntersection(lineSeg.a, lineSeg.b, arc.center, arc.radius, mid);
      if (exact && dist(exact, mid) <= weldTolMm * 2) {
        target = round6(exact);
      }
    }

    setPt(ra, target);
    setPt(rb, target);
  }

  // Step 2: Join open non-construction polygon chains whose endpoints match within END_TOL (1e-4 mm).
  const fixed: SketchShape[] = [];
  const openPolys: OpenPolygon[] = [];
  for (const s of work) {
    if (
      s.kind === 'polygon' &&
      !s.closed &&
      !s.construction &&
      s.points.length >= 2 &&
      !s.fromSpline &&
      !s.spline &&
      !s.fromEllipse &&
      !s.ellipse
    ) {
      openPolys.push(s);
    } else {
      fixed.push(s);
    }
  }

  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < openPolys.length; i++) {
      const a = openPolys[i];
      const aStart = a.points[0];
      const aEnd = a.points[a.points.length - 1];
      for (let j = i + 1; j < openPolys.length; j++) {
        const b = openPolys[j];
        const bStart = b.points[0];
        const bEnd = b.points[b.points.length - 1];
        let combined: OpenPolygon | null = null;
        if (dist(aEnd, bStart) <= END_TOL) {
          combined = concatOpenPolygons(a, b);
        } else if (dist(aEnd, bEnd) <= END_TOL) {
          combined = concatOpenPolygons(a, reverseOpenPolygon(b));
        } else if (dist(aStart, bEnd) <= END_TOL) {
          combined = concatOpenPolygons(b, a);
        } else if (dist(aStart, bStart) <= END_TOL) {
          combined = concatOpenPolygons(reverseOpenPolygon(b), a);
        }
        if (combined) {
          openPolys.splice(j, 1);
          openPolys[i] = combined;
          merged = true;
          break outer;
        }
      }
    }
  }

  // Step 3: Close any open chain whose start & end now coincide within END_TOL (including 2-vertex curved loops!).
  const finalizedOpen: SketchShape[] = openPolys.map(poly => {
    const firstPt = poly.points[0];
    const lastPt = poly.points[poly.points.length - 1];
    const hasBulge = Boolean(poly.bulges?.some(b => Math.abs(b) > 1e-9));
    const hasBezier = Boolean(poly.beziers?.some(Boolean));
    if (dist(firstPt, lastPt) <= END_TOL) {
      const closedPts = poly.points.slice(0, -1);
      if (closedPts.length >= 3 || (closedPts.length === 2 && (hasBulge || hasBezier))) {
        return {
          ...poly,
          points: closedPts,
          closed: true,
          ...(poly.bulges ? { bulges: poly.bulges.slice(0, closedPts.length) } : {}),
          ...(poly.beziers ? { beziers: poly.beziers.slice(0, closedPts.length) } : {}),
        };
      }
    }
    return poly;
  });

  return [...fixed, ...finalizedOpen];
}

/**
 * Fallback for drag-Trim (#732) when strict `planDragTrim` refuses (e.g. H/V-constrained lines,
 * single-intersection overhanging tails, or already-split open segments).
 */
export function planDragTrimFallback(
  shapes: SketchShape[],
  path: readonly P2[],
  protectedShapes?: ReadonlySet<SketchShape>,
  excludedBoundaries?: ReadonlySet<SketchShape>,
): { shapes: SketchShape[]; intervals: readonly TrimInterval[] } | null {
  if (path.length < 2) return null;
  const crossed: Array<{ shape: OpenPolygon; t: number }> = [];
  const seen = new Set<SketchShape>();

  for (let p = 0; p + 1 < path.length; p++) {
    const p0 = path[p];
    const p1 = path[p + 1];
    if (dist(p0, p1) <= EPS) continue;
    for (const s of shapes) {
      if (seen.has(s) || s.construction || protectedShapes?.has(s) || !isOpenStraightSegment(s)) continue;
      // Allow unconstrained open lines OR lines with orientation-only H/V constraints.
      const hasHardConstraints =
        Boolean(s.rules?.length) ||
        Boolean(s.tangents?.length) ||
        Boolean(s.equalRadii?.length) ||
        Boolean(s.concentric?.length) ||
        Object.keys(s.lengths ?? {}).length > 0 ||
        Object.keys(s.radii ?? {}).length > 0;
      if (hasHardConstraints) continue;
      const hit = segmentIntersectionT(s.points[0], s.points[1], p0, p1);
      if (hit) {
        seen.add(s);
        crossed.push({ shape: s, t: hit.t });
        if (crossed.length >= MAX_FALLBACK_CUTS) break;
      }
    }
    if (crossed.length >= MAX_FALLBACK_CUTS) break;
  }

  if (crossed.length === 0) return null;

  let draft = [...shapes];
  const intervals: TrimInterval[] = [];

  for (const { shape, t } of crossed) {
    const idx = draft.indexOf(shape);
    if (idx < 0) continue;
    const [a, b] = shape.points;
    const len = dist(a, b);
    if (len <= END_TOL) continue;
    const cuts = interiorCutFractions(shape, draft, excludedBoundaries);
    const lerp = (u: number): P2 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

    if (cuts.length === 0) {
      // Already split at intersection (0 interior crossings): remove the crossed segment.
      intervals.push([round6(a), round6(b)]);
      draft = [...draft.slice(0, idx), ...draft.slice(idx + 1)];
      continue;
    }

    const highIdx = cuts.findIndex(c => c > t);
    const low = highIdx > 0 ? cuts[highIdx - 1] : highIdx === -1 ? cuts[cuts.length - 1] : undefined;
    const high = highIdx >= 0 ? cuts[highIdx] : undefined;
    const trimStart = low !== undefined ? lerp(low) : a;
    const trimEnd = high !== undefined ? lerp(high) : b;
    const replacements: OpenPolygon[] = [];
    if (low !== undefined && low * len > END_TOL) {
      replacements.push(makePiece(shape, a, trimStart));
    }
    if (high !== undefined && (1 - high) * len > END_TOL) {
      replacements.push(makePiece(shape, trimEnd, b));
    }
    intervals.push([round6(trimStart), round6(trimEnd)]);
    draft = [...draft.slice(0, idx), ...replacements, ...draft.slice(idx + 1)];
  }

  return intervals.length > 0 ? { shapes: weldAndJoinTrimmedShapes(draft), intervals } : null;
}

const TRIM_COLLINEAR_TOL = 1e-3;

function isSegmentContainedInEdge(a: P2, b: P2, edgeA: P2, edgeB: P2): boolean {
  const edgeLen = dist(edgeA, edgeB);
  if (edgeLen <= END_TOL) return false;
  const da = pointToSegmentDist(a, edgeA, edgeB);
  const db = pointToSegmentDist(b, edgeA, edgeB);
  return da.dist <= TRIM_COLLINEAR_TOL && db.dist <= TRIM_COLLINEAR_TOL;
}

/**
 * Preserves surviving manual geometric constraints (`H`, `V`, `Fix`) on untouched and
 * split/trimmed segments after `Trim (T)` instead of letting `trimAt` strip them (#1589).
 */
export function preserveConstraintsAfterTrim(
  beforeShapes: readonly SketchShape[],
  afterShapes: readonly SketchShape[],
): SketchShape[] {
  const beforeSet = new Set(beforeShapes);
  const constrainedSources = beforeShapes.filter(
    (s): s is OpenPolygon =>
      s.kind === 'polygon'
      && s.points.length >= 2
      && Boolean((s.hv?.h?.length ?? 0) > 0 || (s.hv?.v?.length ?? 0) > 0 || (s.rules?.length ?? 0) > 0),
  );
  if (constrainedSources.length === 0) return [...afterShapes];

  return afterShapes.map(piece => {
    if (beforeSet.has(piece) || piece.kind !== 'polygon' || piece.pending || piece.points.length < 2) {
      return piece;
    }
    const n = piece.points.length;
    const segCount = piece.closed ? n : n - 1;
    const nextH = new Set<number>(piece.hv?.h ?? []);
    const nextV = new Set<number>(piece.hv?.v ?? []);
    const nextRules: NonNullable<OpenPolygon['rules']>[number][] = piece.rules ? [...piece.rules] : [];

    for (const src of constrainedSources) {
      const sn = src.points.length;
      const srcSegCount = src.closed ? sn : sn - 1;
      for (let si = 0; si < srcSegCount; si++) {
        if (Math.abs(src.bulges?.[si] ?? 0) > 1e-6 || src.beziers?.[si]) continue;
        const srcA = src.points[si]!;
        const srcB = src.points[(si + 1) % sn]!;
        const srcHasH = Boolean(src.hv?.h?.includes(si));
        const srcHasV = Boolean(src.hv?.v?.includes(si));
        if (!srcHasH && !srcHasV) continue;

        for (let pi = 0; pi < segCount; pi++) {
          if (Math.abs(piece.bulges?.[pi] ?? 0) > 1e-6 || piece.beziers?.[pi]) continue;
          const pa = piece.points[pi]!;
          const pb = piece.points[(pi + 1) % n]!;
          // Match both trimmed/split sub-segments (piece contained in src) AND extended segments (src contained in piece, #1817).
          if (!isSegmentContainedInEdge(pa, pb, srcA, srcB) && !isSegmentContainedInEdge(srcA, srcB, pa, pb)) continue;
          const dx = Math.abs(pb[0] - pa[0]);
          const dy = Math.abs(pb[1] - pa[1]);
          if (srcHasH && dy <= END_TOL && dx > END_TOL) nextH.add(pi);
          if (srcHasV && dx <= END_TOL && dy > END_TOL) nextV.add(pi);
        }
      }

      for (const rule of src.rules ?? []) {
        if (rule.kind !== 'fix') continue;
        const fixedPt = src.points[rule.point];
        if (!fixedPt) continue;
        for (let k = 0; k < piece.points.length; k++) {
          const vp = piece.points[k]!;
          if (dist(vp, fixedPt) <= TRIM_COLLINEAR_TOL && !nextRules.some(r => r.kind === 'fix' && r.point === k)) {
            nextRules.push({ kind: 'fix', point: k, at: [vp[0], vp[1]] });
          }
        }
      }
    }

    const hadHv = (piece.hv?.h?.length ?? 0) + (piece.hv?.v?.length ?? 0);
    const hasNewHv = nextH.size + nextV.size > hadHv;
    const hasNewRules = nextRules.length > (piece.rules?.length ?? 0);
    if (!hasNewHv && !hasNewRules) return piece;

    return {
      ...piece,
      ...(nextH.size > 0 || nextV.size > 0
        ? { hv: { h: [...nextH].sort((a, b) => a - b), v: [...nextV].sort((a, b) => a - b) } }
        : {}),
      ...(nextRules.length > 0 ? { rules: nextRules } : {}),
    };
  });
}

/**
 * Remaps sketch-level `geometricConstraints` across a `Trim (T)` operation so surviving
 * untouched and split segments keep their manual cross-shape constraints (#1589).
 */
export function remapGeometricConstraintsAfterTrim(
  beforeSketch: SketchState,
  afterSketch: SketchState,
  beforeShapes: readonly SketchShape[],
  afterShapes: readonly SketchShape[],
): SketchState {
  const existing = getSketchGeometricConstraints(beforeSketch);
  if (existing.length === 0) return afterSketch;

  const indexMap = new Map<number, number[]>();
  for (let bi = 0; bi < beforeShapes.length; bi++) {
    const bShape = beforeShapes[bi]!;
    const exactIdx = afterShapes.indexOf(bShape);
    if (exactIdx >= 0) {
      indexMap.set(bi, [exactIdx]);
      continue;
    }
    if (bShape.kind === 'polygon' && bShape.points.length >= 2) {
      const sn = bShape.points.length;
      const srcSegCount = bShape.closed ? sn : sn - 1;
      const matched: number[] = [];
      for (let ai = 0; ai < afterShapes.length; ai++) {
        const aShape = afterShapes[ai]!;
        if (aShape.kind !== 'polygon' || aShape.points.length < 2) continue;
        const an = aShape.points.length;
        const aSegCount = aShape.closed ? an : an - 1;
        let overlaps = false;
        for (let si = 0; si < srcSegCount && !overlaps; si++) {
          if (Math.abs(bShape.bulges?.[si] ?? 0) > 1e-6 || bShape.beziers?.[si]) continue;
          for (let pi = 0; pi < aSegCount; pi++) {
            if (Math.abs(aShape.bulges?.[pi] ?? 0) > 1e-6 || aShape.beziers?.[pi]) continue;
            if (
              isSegmentContainedInEdge(aShape.points[pi]!, aShape.points[(pi + 1) % an]!, bShape.points[si]!, bShape.points[(si + 1) % sn]!)
              || isSegmentContainedInEdge(bShape.points[si]!, bShape.points[(si + 1) % sn]!, aShape.points[pi]!, aShape.points[(pi + 1) % an]!)
            ) {
              overlaps = true;
              break;
            }
          }
        }
        if (overlaps) matched.push(ai);
      }
      if (matched.length > 0) indexMap.set(bi, matched);
    }
  }

  const nextConstraints: PersistedGeometricConstraint[] = [];
  for (const c of existing) {
    const mappedLists = c.shapeIndices.map(bi => indexMap.get(bi) ?? []);
    if (mappedLists.some(list => list.length === 0)) continue;
    // Emit constraint for surviving primary index tuple (and split children for directional constraints)
    if (c.shapeIndices.length === 2) {
      for (const i0 of mappedLists[0]!) {
        for (const i1 of mappedLists[1]!) {
          if (i0 === i1) continue;
          const pair = i0 < i1 ? [i0, i1] : [i1, i0];
          if (!nextConstraints.some(x => x.kind === c.kind && x.shapeIndices[0] === pair[0] && x.shapeIndices[1] === pair[1])) {
            nextConstraints.push(Object.freeze({
              ...c,
              id: `${c.id}-${pair[0]}-${pair[1]}`,
              shapeIndices: Object.freeze(pair),
            }));
          }
        }
      }
    } else {
      const flat = Array.from(new Set(mappedLists.flat())).sort((a, b) => a - b);
      if (flat.length >= 1) {
        nextConstraints.push(Object.freeze({ ...c, shapeIndices: Object.freeze(flat) }));
      }
    }
  }

  return withSketchGeometricConstraints(afterSketch, nextConstraints);
}
