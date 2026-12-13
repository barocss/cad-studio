import {
  arcOf,
  type P2,
  type Polygon,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import {
  fitCubicBezierToBiarcSegments,
  type CanvasVectorNetwork,
  type SymmetryAxis,
  type TangentSymmetryMode,
  type VectorNetworkSegment,
  type VectorNetworkVertex,
} from './canvasVectorNetwork';
import {
  computeSelectionBounds,
  computeShapeBounds,
  sampleBulgeArcPoints,
  translateShape,
  type Bounds2D,
} from './sketch2dTransform';
import { applyRectCornerRadius } from './sketchUxV2';
import { rectangleToPolygon } from './vectorNetworkSketch';

/**
 * Pure 2D Vector Core Wave B Engine (Issue #119):
 * 1. G2 Curvature-Continuous Corner Smoothing (`0%–100%` Squircle superellipse transitions)
 * 2. Freehand Pencil Tool (`⇧P`) — Ramer-Douglas-Peucker simplification + Schneider smooth Cubic Bézier fitting
 * 3. Outline Stroke (`⇧⌘O`) — Open curve/path to watertight closed thick wall profile (`Round`/`Flat` cap, `Round`/`Miter` join)
 * 4. Smart Selection / Tidy Up + On-Canvas Uniform Gap Handles
 * 5. Proportional Scale Tool (`K`) — exact uniform scaling including Corner R, Text size, Slot radius & Circle radius
 */

const EPS = 1e-6;
const MAX_MITER_RATIO = 4;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function round4(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

function dist2(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function add2(a: P2, b: P2): P2 {
  return [a[0] + b[0], a[1] + b[1]];
}

function sub2(a: P2, b: P2): P2 {
  return [a[0] - b[0], a[1] - b[1]];
}

function scale2(v: P2, s: number): P2 {
  return [v[0] * s, v[1] * s];
}

function dot2(a: P2, b: P2): number {
  return a[0] * b[0] + a[1] * b[1];
}

function cross2(a: P2, b: P2): number {
  return a[0] * b[1] - a[1] * b[0];
}

function norm2(v: P2): P2 {
  const len = Math.hypot(v[0], v[1]);
  return len > EPS ? [v[0] / len, v[1] / len] : [0, 0];
}

function evalCubic(p0: P2, c1: P2, c2: P2, p3: P2, t: number): P2 {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * p0[0] + 3 * mt2 * t * c1[0] + 3 * mt * t2 * c2[0] + t2 * t * p3[0],
    mt2 * mt * p0[1] + 3 * mt2 * t * c1[1] + 3 * mt * t2 * c2[1] + t2 * t * p3[1],
  ];
}

function polygonSignedArea(points: readonly P2[]): number {
  let area2 = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return area2 * 0.5;
}

/** Fit an exact circular arc bulge (`tan(sweep / 4)`) passing through start `a`, midpoint `m`, and end `b`. */
function bulgeThroughThreePoints(a: P2, m: P2, b: P2): number {
  const ax = a[0], ay = a[1];
  const mx = m[0], my = m[1];
  const bx = b[0], by = b[1];
  const d = 2 * (ax * (my - by) + mx * (by - ay) + bx * (ay - my));
  if (Math.abs(d) < 1e-7) return 0;
  const a2 = ax * ax + ay * ay;
  const m2 = mx * mx + my * my;
  const b2 = bx * bx + by * by;
  const cx = (a2 * (my - by) + m2 * (by - ay) + b2 * (ay - my)) / d;
  const cy = (a2 * (bx - mx) + m2 * (ax - bx) + b2 * (mx - ax)) / d;
  const angA = Math.atan2(ay - cy, ax - cx);
  const angM = Math.atan2(my - cy, mx - cx);
  const angB = Math.atan2(by - cy, bx - cx);
  const normPos = (rad: number) => ((rad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const ccwM = normPos(angM - angA);
  const ccwB = normPos(angB - angA);
  const sweep = ccwM <= ccwB ? ccwB : ccwB - Math.PI * 2;
  if (!Number.isFinite(sweep) || Math.abs(sweep) < 1e-5 || Math.abs(sweep) > Math.PI * 1.95) return 0;
  return round4(Math.tan(sweep / 4));
}

// ---------------------------------------------------------------------------
// 1. G2 Curvature-Continuous Corner Smoothing (0%–100% Squircle)
// ---------------------------------------------------------------------------

export interface CornerSmoothingResult {
  readonly ok: true;
  readonly shape: Polygon;
  readonly radiusMm: number;
  readonly smoothingPercent: number;
}

export type CornerSmoothingOutcome = CornerSmoothingResult | { readonly ok: false; readonly reason: string };

const g2BaseCornersCache = new WeakMap<Polygon, readonly P2[]>();

/**
 * Evaluate a smooth G2 curvature-continuous squircle corner curve from incoming tangent point `p0`
 * toward `corner` and exiting to `p3` (`t ∈ [0, 1]`), using a mirrored quintic/cubic curvature ramp
 * (`κ(0) = 0`, `κ(1) = 0`, smooth peak curvature at `t = 0.5`).
 *
 * Clamps control handles strictly inside the corner wedge (`hApex <= apexOffset * tan(halfAngle) * 0.85`,
 * `hOuter <= p * 0.85`) so the Bézier convex hull guarantees 0.00 mm bounding-box overshoot (#133).
 */
function sampleG2CornerPoint(
  corner: P2,
  uIn: P2,
  uOut: P2,
  radius: number,
  smoothing01: number,
  t: number,
): P2 {
  // Pullback distance p grows smoothly from R (at s=0) to R * (1 + 0.52 * s)
  const p = radius * (1 + 0.52 * smoothing01);
  const p0 = add2(corner, scale2(uIn, p));
  const p3 = add2(corner, scale2(uOut, p));
  // Apex sits close to circular fillet apex (diagonal inset R * (sqrt(2) - 1)), nudged subtly inward for G2 fullness
  const diagBisector = norm2(add2(uIn, uOut));
  const apexOffset = radius * (Math.SQRT2 - 1) * (1 + 0.045 * smoothing01);
  const apex = add2(corner, scale2(diagBisector, apexOffset));
  const apexTangent = norm2(sub2(uOut, uIn));

  // Two symmetric G2-matched cubic Bézier halves kept strictly inside the corner wedge (#133):
  const cosTheta = Math.max(-0.999, Math.min(0.999, uIn[0] * uOut[0] + uIn[1] * uOut[1]));
  const halfAngle = Math.acos(cosTheta) * 0.5;
  const maxHApex = apexOffset * Math.tan(halfAngle) * 0.85;
  const chordHalf = dist2(p0, apex);
  const hOuter = Math.min(chordHalf * (0.52 + 0.14 * smoothing01), p * 0.85);
  const hApex = Math.min(chordHalf * (0.44 - 0.06 * smoothing01), maxHApex);

  if (t <= 0.5) {
    const u = t * 2;
    const c1 = add2(p0, scale2(uIn, -hOuter));
    const c2 = add2(apex, scale2(apexTangent, -hApex));
    return evalCubic(p0, c1, c2, apex, u);
  }
  const u = (t - 0.5) * 2;
  const c1 = add2(apex, scale2(apexTangent, hApex));
  const c2 = add2(p3, scale2(uOut, -hOuter));
  return evalCubic(apex, c1, c2, p3, u);
}

/**
 * Apply G2 Curvature-Continuous Corner Smoothing (`0%–100%` Squircle) to a `Rectangle`
 * or closed `Polygon`.
 *
 * - `0%`: standard circular fillet (`G1`, 4 exact circular arc bulges).
 * - `1%–100%` (`60%` = continuous-curvature industrial-design preset): smooth G2 curvature-ramped
 *   multi-arc superellipse corners with zero straight-line facets and valid 3D B-Rep Extrude topology.
 */
export function applyCornerSmoothingG2(
  shape: SketchShape,
  radiusMm: number,
  smoothingPercent: number,
): CornerSmoothingOutcome {
  if (!Number.isFinite(radiusMm) || radiusMm < 0) {
    return { ok: false, reason: 'Corner radius must be >= 0 mm.' };
  }
  const smoothing = Math.max(0, Math.min(100, Math.round(smoothingPercent)));

  // Extract canonical sharp 4-corner base polygon from Rectangle or existing rounded-rect bounds
  let baseCorners: P2[];
  let isConstruction = false;
  if (shape.kind === 'rectangle') {
    const poly = rectangleToPolygon(shape);
    baseCorners = poly.points.map(p => [p[0], p[1]] as P2);
    isConstruction = Boolean(shape.construction);
  } else if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 3) {
    isConstruction = Boolean(shape.construction);
    const cachedBase = g2BaseCornersCache.get(shape);
    if (cachedBase && cachedBase.length >= 3) {
      baseCorners = cachedBase.map(p => [p[0], p[1]] as P2);
    } else {
      const hasArcs = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
      if (hasArcs) {
        // Reconstruct clean outer bounding rectangle when no cached base corners exist
        const bounds = computeShapeBounds(shape);
        if (!bounds || bounds.width < 1 || bounds.height < 1) {
          return { ok: false, reason: 'Polygon bounds are too small for corner smoothing.' };
        }
        baseCorners = [
          [bounds.minX, bounds.minY],
          [bounds.maxX, bounds.minY],
          [bounds.maxX, bounds.maxY],
          [bounds.minX, bounds.maxY],
        ];
      } else {
        baseCorners = shape.points.map(p => [p[0], p[1]] as P2);
      }
    }
  } else {
    return { ok: false, reason: 'Corner smoothing requires a Rectangle or closed Polygon.' };
  }

  // Guarantee CCW orientation
  if (polygonSignedArea(baseCorners) < 0) {
    baseCorners = [...baseCorners].reverse();
  }

  const n = baseCorners.length;
  const edgeLens = baseCorners.map((pt, i) => dist2(pt, baseCorners[(i + 1) % n]));
  const minEdge = Math.min(...edgeLens);
  if (!Number.isFinite(minEdge) || minEdge < 1) {
    return { ok: false, reason: 'Edges are too short for corner smoothing.' };
  }

  const frozenBase: readonly P2[] = Object.freeze(baseCorners.map(p => [p[0], p[1]] as P2));

  if (radiusMm < 0.05) {
    const outShape: Polygon = {
      kind: 'polygon',
      points: baseCorners.map(p => [round2(p[0]), round2(p[1])]),
      closed: true,
      pending: false,
      ...(isConstruction ? { construction: true } : {}),
    };
    g2BaseCornersCache.set(outShape, frozenBase);
    return {
      ok: true,
      shape: outShape,
      radiusMm: 0,
      smoothingPercent: smoothing,
    };
  }

  const s = smoothing / 100;
  // Ensure corner pullbacks never collide along the shortest edge
  const maxR = Math.max(0.25, (minEdge * 0.46) / (1 + 0.52 * s));
  const clampedR = round2(Math.min(radiusMm, maxR));

  if (smoothing <= 0 && n === 4) {
    const basePoly: Polygon = {
      kind: 'polygon',
      points: baseCorners.map(p => [round2(p[0]), round2(p[1])]),
      closed: true,
      pending: false,
      ...(isConstruction ? { construction: true } : {}),
    };
    const res = applyRectCornerRadius(basePoly, clampedR);
    if (!res.ok || res.shape.kind !== 'polygon') {
      return { ok: false, reason: res.ok ? 'Expected polygon result.' : res.reason };
    }
    g2BaseCornersCache.set(res.shape, frozenBase);
    return { ok: true, shape: res.shape, radiusMm: clampedR, smoothingPercent: 0 };
  }

  // Build G2 smooth multi-arc corner transitions (4 smooth circular arc sub-segments per corner -> smooth curvature ramp)
  const SUBDIVS = smoothing <= 0 ? 1 : 4;
  const outPoints: [number, number][] = [];
  const outBulges: number[] = [];

  for (let i = 0; i < n; i++) {
    const prev = baseCorners[(i - 1 + n) % n];
    const curr = baseCorners[i];
    const next = baseCorners[(i + 1) % n];
    const uIn = norm2(sub2(prev, curr));
    const uOut = norm2(sub2(next, curr));

    // Sample SUBDIVS + 1 corner anchor points and fit exact arc bulges through mid-samples
    const cornerAnchors: P2[] = [];
    for (let k = 0; k <= SUBDIVS; k++) {
      cornerAnchors.push(sampleG2CornerPoint(curr, uIn, uOut, clampedR, s, k / SUBDIVS));
    }

    for (let k = 0; k < SUBDIVS; k++) {
      const a = cornerAnchors[k];
      const b = cornerAnchors[k + 1];
      const mid = sampleG2CornerPoint(curr, uIn, uOut, clampedR, s, (k + 0.5) / SUBDIVS);
      let bulge = bulgeThroughThreePoints(a, mid, b);
      // For the entry (k=0) and exit (k=SUBDIVS-1) sub-arcs where G2 curvature ramps from 0,
      // clamp |bulge| <= tan(alpha / 2) so the fitted circle tangent NEVER crosses outside the straight edge (#133).
      if (k === 0 || k === SUBDIVS - 1) {
        const chord = norm2(sub2(b, a));
        const edgeDir = k === 0 ? scale2(uIn, -1) : uOut;
        const dot = Math.max(-1, Math.min(1, chord[0] * edgeDir[0] + chord[1] * edgeDir[1]));
        const inwardAngle = Math.acos(dot);
        const maxBulge = Math.tan(inwardAngle * 0.5) * 0.98;
        if (Math.abs(bulge) > maxBulge) {
          bulge = Math.sign(bulge) * maxBulge;
        }
      }
      outPoints.push([round2(a[0]), round2(a[1])]);
      outBulges.push(bulge);
    }
    // End of corner -> straight edge to next corner's start
    const cornerEnd = cornerAnchors[SUBDIVS];
    outPoints.push([round2(cornerEnd[0]), round2(cornerEnd[1])]);
    outBulges.push(0);
  }

  // Remove any zero-length straight segment (when pullback touches midpoint of edge)
  const cleanPoints: [number, number][] = [];
  const cleanBulges: number[] = [];
  for (let i = 0; i < outPoints.length; i++) {
    const curPt = outPoints[i];
    const nextPt = outPoints[(i + 1) % outPoints.length];
    if (dist2(curPt, nextPt) < 0.02) continue;
    cleanPoints.push(curPt);
    cleanBulges.push(outBulges[i]);
  }

  if (cleanPoints.length < 3) {
    return { ok: false, reason: 'Failed to construct smooth corner profile.' };
  }

  const outShape: Polygon = {
    kind: 'polygon',
    points: cleanPoints,
    bulges: cleanBulges,
    closed: true,
    pending: false,
    ...(isConstruction ? { construction: true } : {}),
  };
  g2BaseCornersCache.set(outShape, frozenBase);

  return {
    ok: true,
    shape: outShape,
    radiusMm: clampedR,
    smoothingPercent: smoothing,
  };
}

// ---------------------------------------------------------------------------
// 2. Freehand Pencil Tool (⇧P) — RDP Simplification + Schneider Cubic Bézier Fit
// ---------------------------------------------------------------------------

export interface FittedCubicSegment {
  readonly p0: P2;
  readonly c1: P2;
  readonly c2: P2;
  readonly p3: P2;
}

function pointToSegmentDist(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return dist2(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/** Ramer-Douglas-Peucker polyline simplification preserving exact endpoints. */
export function simplifyPolylineRdp(points: readonly P2[], epsilonMm: number): P2[] {
  if (points.length <= 2) return points.map(p => [p[0], p[1]]);
  let maxDist = -1;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = pointToSegmentDist(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilonMm && splitIdx > 0 && splitIdx < points.length - 1) {
    const left = simplifyPolylineRdp(points.slice(0, splitIdx + 1), epsilonMm);
    const right = simplifyPolylineRdp(points.slice(splitIdx), epsilonMm);
    return [...left.slice(0, -1), ...right];
  }
  return [[first[0], first[1]], [last[0], last[1]]];
}

function chordLengthParameterize(pts: readonly P2[]): number[] {
  const u: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    u.push(u[i - 1] + dist2(pts[i], pts[i - 1]));
  }
  const total = u[u.length - 1];
  if (total > EPS) {
    for (let i = 1; i < u.length; i++) u[i] /= total;
  }
  return u;
}

function generateBezierFromTangents(
  pts: readonly P2[],
  u: readonly number[],
  tHat1: P2,
  tHat2: P2,
): FittedCubicSegment {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;

  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;
    const a1 = scale2(tHat1, b1);
    const a2 = scale2(tHat2, b2);
    c00 += dot2(a1, a1);
    c01 += dot2(a1, a2);
    c11 += dot2(a2, a2);

    const tmp = sub2(
      pts[i],
      add2(scale2(p0, b0 + b1), scale2(p3, b2 + b3)),
    );
    x0 += dot2(a1, tmp);
    x1 += dot2(a2, tmp);
  }

  const det = c00 * c11 - c01 * c01;
  let alphaL = 0;
  let alphaR = 0;
  if (Math.abs(det) > 1e-8) {
    alphaL = (c11 * x0 - c01 * x1) / det;
    alphaR = (c00 * x1 - c01 * x0) / det;
  }

  const chord = dist2(p0, p3);
  const minAlpha = 1e-4 * chord;
  if (alphaL < minAlpha || alphaR < minAlpha || alphaL > chord * 1.6 || alphaR > chord * 1.6) {
    const fallback = chord / 3;
    alphaL = fallback;
    alphaR = fallback;
  }

  return {
    p0,
    c1: add2(p0, scale2(tHat1, alphaL)),
    c2: add2(p3, scale2(tHat2, alphaR)),
    p3,
  };
}

function computeMaxBezierError(pts: readonly P2[], u: readonly number[], seg: FittedCubicSegment): { maxDist: number; splitIdx: number } {
  let maxDist = 0;
  let splitIdx = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const evaluated = evalCubic(seg.p0, seg.c1, seg.c2, seg.p3, u[i]);
    const d = dist2(evaluated, pts[i]);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  return { maxDist, splitIdx };
}

function fitCubicRecursive(
  pts: readonly P2[],
  tHat1: P2,
  tHat2: P2,
  errorTolMm: number,
  depth: number,
  out: FittedCubicSegment[],
): void {
  if (pts.length <= 2) {
    const chord = dist2(pts[0], pts[pts.length - 1]) / 3;
    out.push({
      p0: pts[0],
      c1: add2(pts[0], scale2(tHat1, chord)),
      c2: add2(pts[pts.length - 1], scale2(tHat2, chord)),
      p3: pts[pts.length - 1],
    });
    return;
  }

  const u = chordLengthParameterize(pts);
  const seg = generateBezierFromTangents(pts, u, tHat1, tHat2);
  const { maxDist, splitIdx } = computeMaxBezierError(pts, u, seg);

  if (maxDist <= errorTolMm || depth >= 4 || pts.length <= 4) {
    out.push(seg);
    return;
  }

  const prev = pts[Math.max(0, splitIdx - 1)];
  const next = pts[Math.min(pts.length - 1, splitIdx + 1)];
  const tHatCenter = norm2(sub2(prev, next));
  fitCubicRecursive(pts.slice(0, splitIdx + 1), tHat1, tHatCenter, errorTolMm, depth + 1, out);
  fitCubicRecursive(pts.slice(splitIdx), scale2(tHatCenter, -1), tHat2, errorTolMm, depth + 1, out);
}

/**
 * Fit a dense raw freehand stroke (`rawPoints`) into minimal smooth Cubic Bézier segments
 * via deduplication + RDP pre-smoothing + Schneider least-squares cubic fitting.
 */
export function fitCubicBezierSegments(
  rawPoints: readonly P2[],
  errorTolMm = 1.6,
): readonly FittedCubicSegment[] {
  // 1. Deduplicate near-coincident pointer jitter (< 0.35 mm)
  const deduped: P2[] = [];
  for (const pt of rawPoints) {
    if (deduped.length === 0 || dist2(deduped[deduped.length - 1], pt) >= 0.35) {
      deduped.push([pt[0], pt[1]]);
    }
  }
  if (deduped.length < 2) return [];
  if (deduped.length === 2) {
    const a = deduped[0];
    const b = deduped[1];
    const d = sub2(b, a);
    return [{
      p0: a,
      c1: add2(a, scale2(d, 1 / 3)),
      c2: add2(a, scale2(d, 2 / 3)),
      p3: b,
    }];
  }

  // 2. Mild RDP denoising so jitter does not force spurious splits
  const rdpEps = Math.max(0.25, errorTolMm * 0.28);
  const simplified = simplifyPolylineRdp(deduped, rdpEps);
  const pts = simplified.length >= 3 ? simplified : deduped;

  // 3. Detect sharp corner cusps (turning angle > 68°) and split into smooth sub-chains
  const subChains: P2[][] = [];
  let chainStart = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const v1 = norm2(sub2(pts[i], pts[i - 1]));
    const v2 = norm2(sub2(pts[i + 1], pts[i]));
    if (dot2(v1, v2) < Math.cos((68 * Math.PI) / 180)) {
      subChains.push(pts.slice(chainStart, i + 1));
      chainStart = i;
    }
  }
  subChains.push(pts.slice(chainStart));

  const fitted: FittedCubicSegment[] = [];
  for (const chain of subChains) {
    if (chain.length < 2) continue;
    const tHat1 = norm2(sub2(chain[1], chain[0]));
    const tHat2 = norm2(sub2(chain[chain.length - 2], chain[chain.length - 1]));
    fitCubicRecursive(chain, tHat1, tHat2, errorTolMm, 0, fitted);
  }
  return fitted;
}

export interface FreehandPencilResult {
  readonly ok: true;
  readonly next: CanvasVectorNetwork;
  readonly vertexCount: number;
  readonly segmentCount: number;
  readonly closedLoop: boolean;
}

/**
 * Convert a freehand `Pencil (⇧P)` stroke into minimal smooth Cubic Bézier anchors & handles
 * directly inside the active `CanvasVectorNetwork` (auto-closing/welding when end lands near start,
 * and honoring active `symmetryAxis` mirroring).
 */
export function fitFreehandStrokeToVectorNetwork(
  net: CanvasVectorNetwork,
  rawPoints: readonly P2[],
  opts: {
    readonly errorTolMm?: number;
    readonly closeThresholdMm?: number;
    readonly symmetryAxis?: SymmetryAxis;
  } = {},
): FreehandPencilResult | { readonly ok: false; readonly reason: string } {
  if (rawPoints.length < 2) {
    return { ok: false, reason: 'Pencil stroke needs at least 2 points.' };
  }
  // Measure bounding diagonal for adaptive tolerance & auto-close threshold
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of rawPoints) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 1.0) {
    return { ok: false, reason: 'Pencil stroke is too short.' };
  }

  const closeThreshold = opts.closeThresholdMm ?? Math.max(3.5, Math.min(12, diag * 0.1));
  const shouldClose = rawPoints.length >= 6 && dist2(rawPoints[0], rawPoints[rawPoints.length - 1]) <= closeThreshold;
  const workingPoints: P2[] = shouldClose
    ? [...rawPoints.slice(0, -1), rawPoints[0]]
    : [...rawPoints];

  const errorTol = opts.errorTolMm ?? Math.max(1.2, Math.min(4.0, diag * 0.03));
  const fitted = fitCubicBezierSegments(workingPoints, errorTol);
  if (fitted.length === 0) {
    return { ok: false, reason: 'Could not fit smooth Bézier segments.' };
  }

function appendVertex(
  net: CanvasVectorNetwork,
  pt: P2,
  tangentSymmetry: TangentSymmetryMode,
): { readonly next: CanvasVectorNetwork; readonly vertexId: string } {
  const id = `v${net.nextIdCounter}`;
  const vert: VectorNetworkVertex = { id, x: pt[0], y: pt[1], tangentSymmetry };
  return {
    next: { ...net, vertices: [...net.vertices, vert], nextIdCounter: net.nextIdCounter + 1 },
    vertexId: id,
  };
}

function appendCubicSegment(
  net: CanvasVectorNetwork,
  startVertexId: string,
  endVertexId: string,
  tangentStart: P2,
  tangentEnd: P2,
): CanvasVectorNetwork {
  const id = `s${net.nextIdCounter}`;
  const seg: VectorNetworkSegment = {
    id,
    startVertexId,
    endVertexId,
    kind: 'cubic-bezier',
    tangentStart,
    tangentEnd,
  };
  return { ...net, segments: [...net.segments, seg], nextIdCounter: net.nextIdCounter + 1 };
}

  const appendChain = (
    baseNet: CanvasVectorNetwork,
    segmentsToAdd: readonly FittedCubicSegment[],
    closeLoop: boolean,
  ): { next: CanvasVectorNetwork; addedVertices: number; addedSegments: number } => {
    let cur = baseNet;
    const vertIds: string[] = [];
    for (let i = 0; i < segmentsToAdd.length; i++) {
      const seg = segmentsToAdd[i];
      if (i === 0) {
        const added = appendVertex(cur, [round2(seg.p0[0]), round2(seg.p0[1])], 'angle');
        cur = added.next;
        vertIds.push(added.vertexId);
      }
      if (closeLoop && i === segmentsToAdd.length - 1 && vertIds.length >= 2) {
        vertIds.push(vertIds[0]);
      } else {
        const added = appendVertex(cur, [round2(seg.p3[0]), round2(seg.p3[1])], 'angle');
        cur = added.next;
        vertIds.push(added.vertexId);
      }
    }

    let addedSegments = 0;
    for (let i = 0; i < segmentsToAdd.length; i++) {
      const seg = segmentsToAdd[i];
      const startId = vertIds[i];
      const endId = vertIds[i + 1];
      if (!startId || !endId || startId === endId) continue;
      const tStart: P2 = [round2(seg.c1[0] - seg.p0[0]), round2(seg.c1[1] - seg.p0[1])];
      const tEnd: P2 = [round2(seg.c2[0] - seg.p3[0]), round2(seg.c2[1] - seg.p3[1])];
      cur = appendCubicSegment(cur, startId, endId, tStart, tEnd);
      addedSegments += 1;
    }

    const uniqueVertCount = closeLoop ? Math.max(0, vertIds.length - 1) : vertIds.length;
    return {
      next: { ...cur, activeVertexId: null, mirroredActiveVertexId: null, pendingOutHandle: null },
      addedVertices: uniqueVertCount,
      addedSegments,
    };
  };

  const primary = appendChain(net, fitted, shouldClose);
  let nextNet = primary.next;

  // Optional live mirror symmetry support (`y` or `x`)
  const sym = opts.symmetryAxis ?? 'off';
  if (sym !== 'off') {
    const mirrorPt = (p: P2): P2 => (sym === 'y' ? [-p[0], p[1]] : [p[0], -p[1]]);
    const mirroredSegs: FittedCubicSegment[] = fitted.map(s => ({
      p0: mirrorPt(s.p0),
      c1: mirrorPt(s.c1),
      c2: mirrorPt(s.c2),
      p3: mirrorPt(s.p3),
    }));
    nextNet = appendChain(nextNet, mirroredSegs, shouldClose).next;
  }

  return {
    ok: true,
    next: nextNet,
    vertexCount: primary.addedVertices,
    segmentCount: primary.addedSegments,
    closedLoop: shouldClose,
  };
}

// ---------------------------------------------------------------------------
// 3. Outline Stroke (⇧⌘O) — Open Path -> Watertight Closed Thick Wall Profile
// ---------------------------------------------------------------------------

export type StrokeCapStyle = 'round' | 'flat';
export type StrokeJoinStyle = 'round' | 'miter';

export interface OutlineStrokeOptions {
  readonly thicknessMm?: number;
  readonly cap?: StrokeCapStyle;
  readonly join?: StrokeJoinStyle;
}

export interface OutlineStrokeResult {
  readonly ok: true;
  readonly shape: Polygon;
  readonly areaMm2: number;
  readonly perimeterMm: number;
}

function intersectOffsetLines(a0: P2, dirA: P2, b0: P2, dirB: P2): P2 | null {
  const denom = cross2(dirA, dirB);
  if (Math.abs(denom) < 1e-6) return null;
  const t = cross2(sub2(b0, a0), dirB) / denom;
  if (!Number.isFinite(t)) return null;
  return [a0[0] + dirA[0] * t, a0[1] + dirA[1] * t];
}

function sampleOpenShapeCenterline(shape: SketchShape): P2[] | null {
  if (shape.kind === 'polygon' && !shape.closed && shape.points.length >= 2) {
    const pts: P2[] = [];
    const n = shape.points.length;
    for (let i = 0; i < n - 1; i++) {
      const a: P2 = [shape.points[i][0], shape.points[i][1]];
      const b: P2 = [shape.points[i + 1][0], shape.points[i + 1][1]];
      const bulge = shape.bulges?.[i] ?? 0;
      const segPts = Math.abs(bulge) > 1e-4 ? sampleBulgeArcPoints(a, b, bulge, 6) : [a, b];
      for (let k = i === 0 ? 0 : 1; k < segPts.length; k++) {
        const pt = segPts[k];
        if (pts.length === 0 || dist2(pts[pts.length - 1], pt) > 0.1) {
          pts.push([pt[0], pt[1]]);
        }
      }
    }
    const simplified = pts.length > 14 ? simplifyPolylineRdp(pts, 0.35) : pts;
    return simplified.length >= 2 ? simplified : null;
  }
  if (shape.kind === 'bezier' && shape.poles.length >= 2) {
    const poles = shape.poles;
    const pts: P2[] = [];
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let pt: P2;
      if (poles.length === 4) {
        pt = evalCubic(
          [poles[0][0], poles[0][1]],
          [poles[1][0], poles[1][1]],
          [poles[2][0], poles[2][1]],
          [poles[3][0], poles[3][1]],
          t,
        );
      } else {
        let tmp: P2[] = poles.map(p => [p[0], p[1]]);
        while (tmp.length > 1) {
          const next: P2[] = [];
          for (let k = 0; k < tmp.length - 1; k++) {
            next.push([
              tmp[k][0] + (tmp[k + 1][0] - tmp[k][0]) * t,
              tmp[k][1] + (tmp[k + 1][1] - tmp[k][1]) * t,
            ]);
          }
          tmp = next;
        }
        pt = tmp[0];
      }
      if (pts.length === 0 || dist2(pts[pts.length - 1], pt) > 0.1) {
        pts.push(pt);
      }
    }
    return pts.length >= 2 ? pts : null;
  }
  return null;
}

interface AnalyticCenterSeg {
  readonly a: P2;
  readonly b: P2;
  readonly bulge: number;
}

/** Extract exact analytic centerline segments (lines + exact circular arcs; open Béziers -> G1 biarcs, #135). */
function extractAnalyticOpenCenterline(shape: SketchShape): AnalyticCenterSeg[] | null {
  if (shape.kind === 'polygon' && !shape.closed && shape.points.length >= 2) {
    const out: AnalyticCenterSeg[] = [];
    for (let i = 0; i < shape.points.length - 1; i++) {
      const a: P2 = [shape.points[i][0], shape.points[i][1]];
      const b: P2 = [shape.points[i + 1][0], shape.points[i + 1][1]];
      if (dist2(a, b) < 0.02) continue;
      out.push({ a, b, bulge: shape.bulges?.[i] ?? 0 });
    }
    return out.length > 0 ? out : null;
  }
  if (shape.kind === 'bezier' && shape.poles.length >= 2) {
    const poles = shape.poles;
    if (poles.length === 4) {
      const biarcs = fitCubicBezierToBiarcSegments(
        [poles[0][0], poles[0][1]],
        [poles[1][0], poles[1][1]],
        [poles[2][0], poles[2][1]],
        [poles[3][0], poles[3][1]],
        0.05,
        2,
      );
      if (biarcs.length > 0) {
        return biarcs
          .filter(s => dist2(s.start, s.end) >= 0.02)
          .map(s => ({ a: s.start, b: s.end, bulge: s.bulge }));
      }
    }
    const sampled = sampleOpenShapeCenterline(shape);
    if (!sampled || sampled.length < 2) return null;
    const out: AnalyticCenterSeg[] = [];
    for (let i = 0; i < sampled.length - 1; i++) {
      if (dist2(sampled[i], sampled[i + 1]) >= 0.02) {
        out.push({ a: sampled[i], b: sampled[i + 1], bulge: 0 });
      }
    }
    return out.length > 0 ? out : null;
  }
  return null;
}

/**
 * Convert an open `Pen` / `Pencil` / `Line` / `Arc` / `Bezier` path into a watertight closed 2D wall
 * profile (`Polygon`) ready for immediate 3D `Extrude`, offsetting circular arcs analytically via
 * `arcOf` into exact concentric arcs (`R ± halfW`, exact `+bulge` / `-bulge`) with zero faceting (#119, #135).
 */
export function outlineStrokeToClosedProfile(
  shape: SketchShape,
  opts: OutlineStrokeOptions = {},
): OutlineStrokeResult | { readonly ok: false; readonly reason: string } {
  const thickness = opts.thicknessMm ?? 2.0;
  if (!Number.isFinite(thickness) || thickness < 0.2) {
    return { ok: false, reason: 'Stroke thickness must be >= 0.2 mm.' };
  }
  const cap: StrokeCapStyle = opts.cap ?? 'round';
  const join: StrokeJoinStyle = opts.join ?? 'round';
  const halfW = thickness * 0.5;

  const rawSegs = extractAnalyticOpenCenterline(shape);
  if (!rawSegs || rawSegs.length === 0) {
    return { ok: false, reason: 'Outline Stroke requires a selected open path (Line, Arc, Pen, Pencil, or Bézier).' };
  }

  interface AnalyticOffsetSeg {
    readonly a: P2;
    readonly b: P2;
    readonly isArc: boolean;
    readonly bulge: number;
    readonly startDir: P2;
    readonly endDir: P2;
    readonly startLeftNormal: P2;
    readonly endLeftNormal: P2;
    readonly lA: P2;
    readonly lB: P2;
    readonly rA: P2;
    readonly rB: P2;
  }

  const segs: AnalyticOffsetSeg[] = [];
  for (const s of rawSegs) {
    if (Math.abs(s.bulge) > 1e-4) {
      const arc = arcOf(s.a, s.b, s.bulge);
      if (arc && Number.isFinite(arc.radius) && arc.radius > 1e-4) {
        const sign = arc.sweep >= 0 ? 1 : -1;
        const uA = norm2(sub2(s.a, arc.center));
        const uB = norm2(sub2(s.b, arc.center));
        // Forward tangent along arc: sign * [-uy, ux]
        const startDir: P2 = [-uA[1] * sign, uA[0] * sign];
        const endDir: P2 = [-uB[1] * sign, uB[0] * sign];
        // Left normal = [-dir.y, dir.x] = -sign * u (inward for CCW, outward for CW)
        const startLeftNormal: P2 = [-startDir[1], startDir[0]];
        const endLeftNormal: P2 = [-endDir[1], endDir[0]];
        const rL = sign > 0 ? Math.max(0.1, arc.radius - halfW) : arc.radius + halfW;
        const rR = sign > 0 ? arc.radius + halfW : Math.max(0.1, arc.radius - halfW);
        segs.push({
          a: s.a,
          b: s.b,
          isArc: true,
          bulge: s.bulge,
          startDir,
          endDir,
          startLeftNormal,
          endLeftNormal,
          lA: add2(arc.center, scale2(uA, rL)),
          lB: add2(arc.center, scale2(uB, rL)),
          rA: add2(arc.center, scale2(uA, rR)),
          rB: add2(arc.center, scale2(uB, rR)),
        });
        continue;
      }
    }
    const d = dist2(s.a, s.b);
    if (d < 0.02) continue;
    const dir: P2 = [(s.b[0] - s.a[0]) / d, (s.b[1] - s.a[1]) / d];
    const leftNormal: P2 = [-dir[1], dir[0]];
    segs.push({
      a: s.a,
      b: s.b,
      isArc: false,
      bulge: 0,
      startDir: dir,
      endDir: dir,
      startLeftNormal: leftNormal,
      endLeftNormal: leftNormal,
      lA: add2(s.a, scale2(leftNormal, halfW)),
      lB: add2(s.b, scale2(leftNormal, halfW)),
      rA: add2(s.a, scale2(leftNormal, -halfW)),
      rB: add2(s.b, scale2(leftNormal, -halfW)),
    });
  }

  if (segs.length === 0) {
    return { ok: false, reason: 'Open path length is too short to outline.' };
  }

  // Exact 4-vertex / 4-arc fast path for single circular arc (Center Arc / 3-Point Arc, #135):
  // [rA -> rB (bulge +b), rB -> lB (cap +1 or 0), lB -> lA (bulge -b), lA -> rA (cap +1 or 0)]
  if (segs.length === 1 && segs[0].isArc) {
    const s = segs[0];
    const capBulge = cap === 'round' ? 1 : 0;
    const pts: [number, number][] = [
      [round2(s.rA[0]), round2(s.rA[1])],
      [round2(s.rB[0]), round2(s.rB[1])],
      [round2(s.lB[0]), round2(s.lB[1])],
      [round2(s.lA[0]), round2(s.lA[1])],
    ];
    const bulges: number[] = [round4(s.bulge), capBulge, round4(-s.bulge), capBulge];
    const centerArc = arcOf(s.a, s.b, s.bulge);
    const sweepAbs = centerArc ? Math.abs(centerArc.sweep) : Math.abs(4 * Math.atan(s.bulge));
    const rCenter = centerArc?.radius ?? 0;
    const rOuter = rCenter + halfW;
    const rInner = Math.max(0.1, rCenter - halfW);
    const ringArea = 0.5 * (rOuter * rOuter - rInner * rInner) * sweepAbs + (cap === 'round' ? Math.PI * halfW * halfW : 0);
    const ringPerim = (rOuter + rInner) * sweepAbs + (cap === 'round' ? 2 * Math.PI * halfW : 2 * (rOuter - rInner));
    return {
      ok: true,
      shape: {
        kind: 'polygon',
        points: pts,
        bulges,
        closed: true,
        pending: false,
        ...(shape.construction ? { construction: true } : {}),
      },
      areaMm2: round2(ringArea),
      perimeterMm: round2(ringPerim),
    };
  }

  const leftPts: P2[] = [segs[0].lA];
  const leftBulges: number[] = [];
  const rightPts: P2[] = [segs[0].rA];
  const rightBulges: number[] = [];

  for (let i = 0; i < segs.length - 1; i++) {
    const s1 = segs[i];
    const s2 = segs[i + 1];
    const turn = cross2(s1.endDir, s2.startDir); // > 0 left turn (right is outer), < 0 right turn (left is outer)
    const dot = s1.endDir[0] * s2.startDir[0] + s1.endDir[1] * s2.startDir[1];
    const isSmoothJoin = Math.abs(turn) < 1e-3 && dot > 0.995;
    const pivot = s1.b;
    const canMiter = !s1.isArc && !s2.isArc;

    // Left offset join (s1 -> s2)
    if (isSmoothJoin) {
      leftBulges.push(s1.bulge);
      leftPts.push(s2.lA);
    } else if (turn < 0) {
      // Left is outer (convex) side
      if (join === 'round' || !canMiter) {
        leftBulges.push(s1.bulge);
        leftPts.push(s1.lB);
        const midAngle = Math.atan2(s1.endLeftNormal[1] + s2.startLeftNormal[1], s1.endLeftNormal[0] + s2.startLeftNormal[0]);
        const midPt: P2 = [pivot[0] + Math.cos(midAngle) * halfW, pivot[1] + Math.sin(midAngle) * halfW];
        leftBulges.push(bulgeThroughThreePoints(s1.lB, midPt, s2.lA));
        leftPts.push(s2.lA);
      } else {
        const hit = intersectOffsetLines(s1.lA, s1.endDir, s2.lA, s2.startDir);
        if (hit && dist2(pivot, hit) <= halfW * MAX_MITER_RATIO) {
          leftBulges.push(0);
          leftPts.push(hit);
        } else {
          leftBulges.push(0);
          leftPts.push(s1.lB);
          leftBulges.push(0);
          leftPts.push(s2.lA);
        }
      }
    } else {
      // Left is inner (concave) side
      leftBulges.push(s1.bulge);
      if (canMiter) {
        const hit = intersectOffsetLines(s1.lA, s1.endDir, s2.lA, s2.startDir);
        const maxInnerDist = Math.min(dist2(s1.a, s1.b), dist2(s2.a, s2.b)) + halfW;
        leftPts.push(hit && dist2(pivot, hit) <= maxInnerDist ? hit : scale2(add2(s1.lB, s2.lA), 0.5));
      } else {
        leftPts.push(scale2(add2(s1.lB, s2.lA), 0.5));
      }
    }

    // Right offset join (s1 -> s2)
    if (isSmoothJoin) {
      rightBulges.push(s1.bulge);
      rightPts.push(s2.rA);
    } else if (turn > 0) {
      // Right is outer (convex) side
      if (join === 'round' || !canMiter) {
        rightBulges.push(s1.bulge);
        rightPts.push(s1.rB);
        const rn1 = scale2(s1.endLeftNormal, -1);
        const rn2 = scale2(s2.startLeftNormal, -1);
        const midAngle = Math.atan2(rn1[1] + rn2[1], rn1[0] + rn2[0]);
        const midPt: P2 = [pivot[0] + Math.cos(midAngle) * halfW, pivot[1] + Math.sin(midAngle) * halfW];
        rightBulges.push(bulgeThroughThreePoints(s1.rB, midPt, s2.rA));
        rightPts.push(s2.rA);
      } else {
        const hit = intersectOffsetLines(s1.rA, s1.endDir, s2.rA, s2.startDir);
        if (hit && dist2(pivot, hit) <= halfW * MAX_MITER_RATIO) {
          rightBulges.push(0);
          rightPts.push(hit);
        } else {
          rightBulges.push(0);
          rightPts.push(s1.rB);
          rightBulges.push(0);
          rightPts.push(s2.rA);
        }
      }
    } else {
      // Right is inner (concave) side
      rightBulges.push(s1.bulge);
      if (canMiter) {
        const hit = intersectOffsetLines(s1.rA, s1.endDir, s2.rA, s2.startDir);
        const maxInnerDist = Math.min(dist2(s1.a, s1.b), dist2(s2.a, s2.b)) + halfW;
        rightPts.push(hit && dist2(pivot, hit) <= maxInnerDist ? hit : scale2(add2(s1.rB, s2.rA), 0.5));
      } else {
        rightPts.push(scale2(add2(s1.rB, s2.rA), 0.5));
      }
    }
  }

  // Push terminal left & right endpoints preserving final segment arc bulge!
  const lastSeg = segs[segs.length - 1];
  leftBulges.push(lastSeg.bulge);
  leftPts.push(lastSeg.lB);
  rightBulges.push(lastSeg.bulge);
  rightPts.push(lastSeg.rB);

  // Assemble closed CCW contour:
  // Right side forward (r[0] -> r[last]), End Cap (r[last] -> l[last], CCW bulge = +1 if round),
  // Left side reversed (l[last] -> l[0], negating leftBulges), Start Cap (l[0] -> r[0], CCW bulge = +1 if round).
  const ringPts: [number, number][] = [];
  const ringBulges: number[] = [];

  for (let i = 0; i < rightPts.length; i++) {
    ringPts.push([round2(rightPts[i][0]), round2(rightPts[i][1])]);
    if (i < rightBulges.length) {
      ringBulges.push(rightBulges[i]);
    }
  }
  // End cap: r[last] -> l[last] (exact semicircle bulging outward along +segs[last].dir => CCW bulge = +1)
  ringBulges.push(cap === 'round' ? 1 : 0);

  for (let i = leftPts.length - 1; i >= 0; i--) {
    ringPts.push([round2(leftPts[i][0]), round2(leftPts[i][1])]);
    if (i > 0) {
      ringBulges.push(-(leftBulges[i - 1] ?? 0));
    }
  }
  // Start cap: l[0] -> r[0] (exact semicircle bulging outward along -segs[0].dir => CCW bulge = +1)
  ringBulges.push(cap === 'round' ? 1 : 0);

  // Deduplicate adjacent tiny vertices while preserving cap/join bulges
  const cleanPts: [number, number][] = [];
  const cleanBulges: number[] = [];
  for (let i = 0; i < ringPts.length; i++) {
    const a = ringPts[i];
    const b = ringPts[(i + 1) % ringPts.length];
    if (dist2(a, b) < 0.02) continue;
    cleanPts.push(a);
    cleanBulges.push(round4(ringBulges[i] ?? 0));
  }

  if (cleanPts.length < 3) {
    return { ok: false, reason: 'Resulting outline collapsed to fewer than 3 vertices.' };
  }

  // Compute approximate area & perimeter (including circular arc cap area)
  const polyArea = Math.abs(polygonSignedArea(cleanPts));
  const capBonus = cap === 'round' ? Math.PI * halfW * halfW : 0;
  let perimeter = 0;
  for (let i = 0; i < cleanPts.length; i++) {
    const a = cleanPts[i];
    const b = cleanPts[(i + 1) % cleanPts.length];
    const bulge = cleanBulges[i] ?? 0;
    if (Math.abs(bulge) > 1e-4) {
      const arc = arcOf(a, b, bulge);
      perimeter += arc ? arc.radius * Math.abs(arc.sweep) : dist2(a, b);
    } else {
      perimeter += dist2(a, b);
    }
  }

  const finalArea = round2(polyArea + capBonus);
  if (finalArea <= 0.01) {
    return { ok: false, reason: 'Resulting outline has zero area.' };
  }

  return {
    ok: true,
    shape: {
      kind: 'polygon',
      points: cleanPts,
      bulges: cleanBulges,
      closed: true,
      pending: false,
      ...(shape.construction ? { construction: true } : {}),
    },
    areaMm2: finalArea,
    perimeterMm: round2(perimeter),
  };
}

// ---------------------------------------------------------------------------
// 4. Smart Selection / Tidy Up + On-Canvas Pink Gap Drag Handles
// ---------------------------------------------------------------------------

export interface TidyUpResult {
  readonly ok: true;
  readonly shapes: SketchShape[];
  readonly layout: 'row' | 'column' | 'grid';
  readonly gapX: number;
  readonly gapY: number;
}

/**
 * Snap `>= 3` (or `>= 2`) scattered selected shapes into a clean evenly spaced
 * horizontal row, vertical column, or 2D grid (`Tidy Up`).
 */
export function tidyUpShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  opts: { readonly defaultGapMm?: number } = {},
): TidyUpResult | { readonly ok: false; readonly reason: string } {
  const items: { idx: number; box: Bounds2D }[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const box = computeShapeBounds(sh);
    if (box) items.push({ idx, box });
  }
  if (items.length < 2) {
    return { ok: false, reason: 'Select at least 2 shapes to Tidy Up.' };
  }

  const defaultGap = opts.defaultGapMm ?? 6;
  const minCx = Math.min(...items.map(i => i.box.cx));
  const maxCx = Math.max(...items.map(i => i.box.cx));
  const minCy = Math.min(...items.map(i => i.box.cy));
  const maxCy = Math.max(...items.map(i => i.box.cy));
  const spanX = maxCx - minCx;
  const spanY = maxCy - minCy;
  const avgW = items.reduce((s, i) => s + i.box.width, 0) / items.length;
  const avgH = items.reduce((s, i) => s + i.box.height, 0) / items.length;

  const isGrid =
    items.length >= 4 &&
    spanX > avgW * 0.75 &&
    spanY > avgH * 0.75 &&
    Math.min(spanX, spanY) / Math.max(spanX, spanY, 1) > 0.35;

  const out = [...shapes];

  if (isGrid) {
    // Cluster into rows sorted top-to-bottom (descending cy in Y-up CAD coords)
    const rowCount = Math.max(2, Math.round(Math.sqrt(items.length)));
    const colCount = Math.ceil(items.length / rowCount);
    const byYDesc = [...items].sort((a, b) => b.box.cy - a.box.cy);
    const rows: { idx: number; box: Bounds2D }[][] = [];
    for (let r = 0; r < byYDesc.length; r += colCount) {
      const slice = byYDesc.slice(r, r + colCount).sort((a, b) => a.box.cx - b.box.cx);
      rows.push(slice);
    }

    const colWidths = Array.from({ length: colCount }, (_, c) =>
      Math.max(1, ...rows.map(row => row[c]?.box.width ?? 0)),
    );
    const rowHeights = rows.map(row => Math.max(1, ...row.map(item => item.box.height)));

    const gapX = round2(defaultGap);
    const gapY = round2(defaultGap);
    const originX = Math.min(...items.map(i => i.box.minX));
    const originTopY = Math.max(...items.map(i => i.box.maxY));

    let curTopY = originTopY;
    for (let r = 0; r < rows.length; r++) {
      const rowH = rowHeights[r];
      const rowCy = curTopY - rowH * 0.5;
      let curLeftX = originX;
      for (let c = 0; c < rows[r].length; c++) {
        const item = rows[r][c];
        const colW = colWidths[c];
        const targetCx = curLeftX + colW * 0.5;
        const dx = targetCx - item.box.cx;
        const dy = rowCy - item.box.cy;
        out[item.idx] = translateShape(out[item.idx], dx, dy);
        curLeftX += colW + gapX;
      }
      curTopY -= rowH + gapY;
    }

    return { ok: true, shapes: out, layout: 'grid', gapX, gapY };
  }

  // 1D Horizontal Row vs Vertical Column
  const horizontal = spanX >= spanY;
  if (horizontal) {
    const sorted = [...items].sort((a, b) => a.box.minX - b.box.minX);
    const meanCy = sorted.reduce((s, i) => s + i.box.cy, 0) / sorted.length;
    const rawGaps: number[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      rawGaps.push(sorted[i + 1].box.minX - sorted[i].box.maxX);
    }
    const positiveAvg = rawGaps.reduce((s, g) => s + g, 0) / Math.max(1, rawGaps.length);
    const gapX = round2(positiveAvg >= 1 ? positiveAvg : defaultGap);

    let cursorX = sorted[0].box.minX;
    for (const item of sorted) {
      const dx = cursorX - item.box.minX;
      const dy = meanCy - item.box.cy;
      out[item.idx] = translateShape(out[item.idx], dx, dy);
      cursorX += item.box.width + gapX;
    }
    return { ok: true, shapes: out, layout: 'row', gapX, gapY: 0 };
  }

  // Vertical Column (top-to-bottom in Y-up CAD coords)
  const sorted = [...items].sort((a, b) => b.box.maxY - a.box.maxY);
  const meanCx = sorted.reduce((s, i) => s + i.box.cx, 0) / sorted.length;
  const rawGaps: number[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    rawGaps.push(sorted[i].box.minY - sorted[i + 1].box.maxY);
  }
  const positiveAvg = rawGaps.reduce((s, g) => s + g, 0) / Math.max(1, rawGaps.length);
  const gapY = round2(positiveAvg >= 1 ? positiveAvg : defaultGap);

  let cursorTopY = sorted[0].box.maxY;
  for (const item of sorted) {
    const dx = meanCx - item.box.cx;
    const dy = cursorTopY - item.box.maxY;
    out[item.idx] = translateShape(out[item.idx], dx, dy);
    cursorTopY -= item.box.height + gapY;
  }
  return { ok: true, shapes: out, layout: 'column', gapX: 0, gapY };
}

export interface SmartGapHandle {
  readonly axis: 'horizontal' | 'vertical';
  readonly index: number;
  readonly from: P2;
  readonly to: P2;
  readonly center: P2;
  readonly gapMm: number;
  readonly barLengthMm: number;
}

export interface SmartGapGroup {
  readonly axis: 'horizontal' | 'vertical';
  readonly uniformGapMm: number;
  readonly orderedShapeIndices: readonly number[];
  readonly handles: readonly SmartGapHandle[];
}

/**
 * Detect whether selected shapes (`>= 2`) form an evenly spaced horizontal row or vertical column
 * and emit interactive on-canvas pink gap handles between every adjacent pair.
 */
export function detectSmartGapHandles(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  toleranceMm = 1.5,
): SmartGapGroup | null {
  const items: { idx: number; box: Bounds2D }[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const box = computeShapeBounds(sh);
    if (box) items.push({ idx, box });
  }
  if (items.length < 2) return null;

  // Test horizontal row arrangement
  const byX = [...items].sort((a, b) => a.box.minX - b.box.minX);
  const hGaps: number[] = [];
  let hValid = true;
  for (let i = 0; i < byX.length - 1; i++) {
    const a = byX[i].box;
    const b = byX[i + 1].box;
    const gap = b.minX - a.maxX;
    const yOverlap = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    if (gap < -0.5 || yOverlap <= 0) {
      hValid = false;
      break;
    }
    hGaps.push(gap);
  }
  if (hValid && hGaps.length > 0) {
    const avgGap = hGaps.reduce((s, g) => s + g, 0) / hGaps.length;
    if (hGaps.every(g => Math.abs(g - avgGap) <= toleranceMm)) {
      const handles: SmartGapHandle[] = [];
      for (let i = 0; i < byX.length - 1; i++) {
        const a = byX[i].box;
        const b = byX[i + 1].box;
        const midX = (a.maxX + b.minX) * 0.5;
        const y0 = Math.max(a.minY, b.minY);
        const y1 = Math.min(a.maxY, b.maxY);
        const midY = (y0 + y1) * 0.5;
        const barLen = Math.max(4, (y1 - y0) * 0.45);
        handles.push({
          axis: 'horizontal',
          index: i,
          from: [a.maxX, midY],
          to: [b.minX, midY],
          center: [midX, midY],
          gapMm: round2(Math.max(0, hGaps[i])),
          barLengthMm: round2(barLen),
        });
      }
      return {
        axis: 'horizontal',
        uniformGapMm: round2(Math.max(0, avgGap)),
        orderedShapeIndices: byX.map(i => i.idx),
        handles,
      };
    }
  }

  // Test vertical column arrangement (top-to-bottom)
  const byY = [...items].sort((a, b) => b.box.maxY - a.box.maxY);
  const vGaps: number[] = [];
  let vValid = true;
  for (let i = 0; i < byY.length - 1; i++) {
    const a = byY[i].box;
    const b = byY[i + 1].box;
    const gap = a.minY - b.maxY;
    const xOverlap = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    if (gap < -0.5 || xOverlap <= 0) {
      vValid = false;
      break;
    }
    vGaps.push(gap);
  }
  if (vValid && vGaps.length > 0) {
    const avgGap = vGaps.reduce((s, g) => s + g, 0) / vGaps.length;
    if (vGaps.every(g => Math.abs(g - avgGap) <= toleranceMm)) {
      const handles: SmartGapHandle[] = [];
      for (let i = 0; i < byY.length - 1; i++) {
        const a = byY[i].box;
        const b = byY[i + 1].box;
        const midY = (a.minY + b.maxY) * 0.5;
        const x0 = Math.max(a.minX, b.minX);
        const x1 = Math.min(a.maxX, b.maxX);
        const midX = (x0 + x1) * 0.5;
        const barLen = Math.max(4, (x1 - x0) * 0.45);
        handles.push({
          axis: 'vertical',
          index: i,
          from: [midX, a.minY],
          to: [midX, b.maxY],
          center: [midX, midY],
          gapMm: round2(Math.max(0, vGaps[i])),
          barLengthMm: round2(barLen),
        });
      }
      return {
        axis: 'vertical',
        uniformGapMm: round2(Math.max(0, avgGap)),
        orderedShapeIndices: byY.map(i => i.idx),
        handles,
      };
    }
  }

  return null;
}

/**
 * Uniformly adjust spacing (`nextGapMm`) across all shapes in a Smart Gap row/column,
 * anchoring the first shape cleanly.
 */
export function applyUniformSmartGap(
  shapes: readonly SketchShape[],
  orderedShapeIndices: readonly number[],
  axis: 'horizontal' | 'vertical',
  nextGapMm: number,
): SketchShape[] {
  if (orderedShapeIndices.length < 2) return [...shapes];
  const clampedGap = Math.max(0, round2(nextGapMm));
  const out = [...shapes];
  const firstBox = computeShapeBounds(out[orderedShapeIndices[0]]);
  if (!firstBox) return out;

  if (axis === 'horizontal') {
    let cursorX = firstBox.maxX + clampedGap;
    for (let i = 1; i < orderedShapeIndices.length; i++) {
      const idx = orderedShapeIndices[i];
      const box = computeShapeBounds(out[idx]);
      if (!box) continue;
      const dx = cursorX - box.minX;
      out[idx] = translateShape(out[idx], dx, 0);
      cursorX += box.width + clampedGap;
    }
    return out;
  }

  let cursorTopY = firstBox.minY - clampedGap;
  for (let i = 1; i < orderedShapeIndices.length; i++) {
    const idx = orderedShapeIndices[i];
    const box = computeShapeBounds(out[idx]);
    if (!box) continue;
    const dy = cursorTopY - box.maxY;
    out[idx] = translateShape(out[idx], 0, dy);
    cursorTopY -= box.height + clampedGap;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Proportional Scale Tool (K) — Uniform Scaling Including Corner R, Text, Slot, Circle
// ---------------------------------------------------------------------------

/**
 * Scale a single `SketchShape` uniformly by exact `factor` around `anchor`:
 * - `Circle`: scales center + exact analytic radius `r * factor`
 * - `Slot`: scales endpoints + exact slot radius `r * factor`
 * - `Text`: scales anchor position + exact font size `size * factor`
 * - `Polygon` (including rounded Rects & G2 squircles): scales all vertices around `anchor`
 *   while preserving exact `bulges` (`tan(sweep/4)`), which scales every arc `Corner R` by exact `factor`!
 * - `Rectangle` / `Bezier`: scales all corner / pole coordinates around `anchor`.
 */
export function scaleShapeProportionally(
  shape: SketchShape,
  factor: number,
  anchor: P2,
): SketchShape {
  const f = Math.max(0.05, Math.min(100, factor));
  if (Math.abs(f - 1) < EPS) return shape;
  const mapPt = (p: readonly [number, number]): [number, number] => [
    round2(anchor[0] + (p[0] - anchor[0]) * f),
    round2(anchor[1] + (p[1] - anchor[1]) * f),
  ];

  switch (shape.kind) {
    case 'circle':
      return {
        ...shape,
        c: mapPt(shape.c),
        r: Math.max(0.25, round2(shape.r * f)),
        expressions: undefined,
      };
    case 'rectangle':
      return {
        ...shape,
        a: mapPt(shape.a),
        b: mapPt(shape.b),
        expressions: undefined,
      };
    case 'slot':
      return {
        ...shape,
        a: mapPt(shape.a),
        b: mapPt(shape.b),
        r: Math.max(0.25, round2(shape.r * f)),
        expressions: undefined,
      };
    case 'polygon':
      return {
        ...shape,
        points: shape.points.map(mapPt),
        // Uniform scaling preserves circular arc sweep angles exactly -> bulges stay identical & Corner R scales by f!
        lengths: undefined,
        radii: undefined,
        expressions: undefined,
        ...(shape.circles
          ? { circles: shape.circles.map(c => ({ ...c, c: mapPt(c.c), r: Math.max(0.25, round2(c.r * f)) })) }
          : {}),
        ...(shape.spline ? { spline: { ...shape.spline, fit: shape.spline.fit.map(mapPt) } } : {}),
        ...(shape.ellipse
          ? {
              ellipse: {
                ...shape.ellipse,
                center: mapPt(shape.ellipse.center),
                rx: Math.max(0.25, round2(shape.ellipse.rx * f)),
                ry: Math.max(0.25, round2(shape.ellipse.ry * f)),
              },
            }
          : {}),
      };
    case 'bezier':
      return {
        ...shape,
        poles: shape.poles.map(mapPt),
      };
    case 'text':
      return {
        ...shape,
        at: mapPt(shape.at),
        size: Math.max(1, round2(shape.size * f)),
      };
    default:
      return shape;
  }
}

/**
 * Proportionally scale all selected shapes around `anchor` (default: selection bounding-box center)
 * by exact `factor` (e.g. `1.5` = `1.5×`).
 */
export function scaleShapesProportionally(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  factor: number,
  anchor?: P2,
): SketchShape[] {
  if (!Number.isFinite(factor) || factor <= 0 || selectedIndices.length === 0) {
    return [...shapes];
  }
  const box = computeSelectionBounds(shapes, selectedIndices);
  if (!box) return [...shapes];
  const pivot: P2 = anchor ?? [box.cx, box.cy];
  const selSet = new Set(selectedIndices);
  return shapes.map((sh, i) => (selSet.has(i) ? scaleShapeProportionally(sh, factor, pivot) : sh));
}

export type { VectorNetworkSegment, VectorNetworkVertex };
