import {
  arcOf,
  detectSketchRegions,
  sampleOutline,
  type P2,
  type Polygon,
  type SketchBezierSegment,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { applyShapesToSketch, getSketchShapes } from './sketch2dTransform';
import { rectangleToPolygon } from './vectorNetworkSketch';
import type { StudioMessageKey } from '../i18n/studioI18n';

/**
 * Pure Analytic 2D Blend / Bridge & 2D Tangent Loft Engine (`barocss/cad-studio#1110`).
 *
 * Follows `AGENTS.md` Rule #2 & #3:
 * - 100% analytic math (`arcOf`, exact external circle bitangents, exact G1 Cubic Bézier
 *   derivative matching, exact 2D convex-hull envelope — ZERO polyline approximation).
 * - Uses canonical `getSketchShapes(sketch)` and `applyShapesToSketch`.
 * - Produces native `Polygon` shapes (`bulges` + `beziers`) that seamlessly participate in
 *   `detectSketchRegions`, `buildInSketchExtrudeDoc`, 3D `Extrude`, Path Edit Mode, and `⌘Z` Undo.
 */

export type Sketch2DBlendMode = 'closed-loft' | 'bridge';
export type Sketch2DLoftCapStyle = 'tangent' | 'ruled';

export interface Sketch2DBlendConfig {
  readonly mode: Sketch2DBlendMode;
  readonly capStyle?: Sketch2DLoftCapStyle;
  /** G1 handle tension as fraction of endpoint chord distance (default `0.4`, clamped `[0.1, 1.2]`). */
  readonly tension?: number;
  /**
   * When `true`, keeps source shapes as `construction: true` dashed guides.
   * When omitted (`undefined`), defaults to `true` for 2-circle / 2-polygon lofts and `false` for open-curve lofts/bridges.
   */
  readonly keepSourcesAsConstruction?: boolean;
}

export type Sketch2DBlendKind =
  | 'circle-loft'
  | 'curve-closed-loft'
  | 'curve-bridge'
  | 'polygon-loft';

export interface OpenCurveEndpoints2D {
  readonly start: P2;
  readonly end: P2;
  /** Exact unit tangent pointing OUTWARD away from the curve beyond `start`. */
  readonly outwardStartTangent: P2;
  /** Exact unit tangent pointing OUTWARD away from the curve beyond `end`. */
  readonly outwardEndTangent: P2;
  readonly openPolygon: Polygon;
}

const EPS = 1e-6;
const WELD_TOL_MM = 1e-3;

function round6(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function roundPt(p: readonly [number, number]): P2 {
  return [round6(p[0]), round6(p[1])];
}

function dist2(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function unitVec(dx: number, dy: number, fallback: P2 = [1, 0]): P2 {
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) return fallback;
  return [dx / len, dy / len];
}

function signedRingArea(pts: readonly (readonly [number, number])[]): number {
  let a = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function cross2(o: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function segmentsProperlyCross(
  p1: readonly [number, number],
  q1: readonly [number, number],
  p2: readonly [number, number],
  q2: readonly [number, number],
): boolean {
  const d1 = cross2(p1, q1, p2);
  const d2 = cross2(p1, q1, q2);
  const d3 = cross2(p2, q2, p1);
  const d4 = cross2(p2, q2, q1);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS))
    && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** Reverse an open `Polygon` losslessly (preserving exact inverted arc bulges and swapped Bézier handles). */
export function reverseOpenPolygon2D(poly: Polygon): Polygon {
  const pts = [...poly.points].reverse().map(p => roundPt(p as [number, number]));
  const segCount = Math.max(0, pts.length - 1);
  const oldBulges = poly.bulges ?? [];
  const oldBeziers = poly.beziers ?? [];
  const bulges: number[] = [];
  const beziers: (SketchBezierSegment | null)[] = [];
  let hasBulge = false;
  let hasBezier = false;

  for (let k = 0; k < segCount; k++) {
    const oldIdx = segCount - 1 - k;
    const b = -(oldBulges[oldIdx] ?? 0);
    if (Math.abs(b) > EPS) hasBulge = true;
    bulges.push(Math.abs(b) > EPS ? round6(b) : 0);

    const bez = oldBeziers[oldIdx] ?? null;
    if (bez) {
      hasBezier = true;
      beziers.push({ cp1: roundPt(bez.cp2), cp2: roundPt(bez.cp1) });
    } else {
      beziers.push(null);
    }
  }
  bulges.push(0);
  beziers.push(null);

  return {
    kind: 'polygon',
    points: pts,
    ...(hasBulge ? { bulges } : {}),
    ...(hasBezier ? { beziers } : {}),
    closed: false,
    pending: false,
  };
}

/** Reverse a closed `Polygon` losslessly so winding flips (`CW <-> CCW`) while keeping identical curve geometry. */
export function reverseClosedPolygon2D(poly: Polygon): Polygon {
  const n = poly.points.length;
  if (n < 2) return poly;
  const pts = [...poly.points].reverse().map(p => roundPt(p as [number, number]));
  const oldBulges = poly.bulges ?? [];
  const oldBeziers = poly.beziers ?? [];
  const bulges: number[] = [];
  const beziers: (SketchBezierSegment | null)[] = [];
  let hasBulge = false;
  let hasBezier = false;

  for (let k = 0; k < n; k++) {
    const oldIdx = (n - 2 - k + n) % n;
    const b = -(oldBulges[oldIdx] ?? 0);
    if (Math.abs(b) > EPS) hasBulge = true;
    bulges.push(Math.abs(b) > EPS ? round6(b) : 0);

    const bez = oldBeziers[oldIdx] ?? null;
    if (bez) {
      hasBezier = true;
      beziers.push({ cp1: roundPt(bez.cp2), cp2: roundPt(bez.cp1) });
    } else {
      beziers.push(null);
    }
  }

  // Remap edge-indexed constraints cleanly to reversed winding; drop stale rules/tangents (#1655).
  const remapEdgeIdx = (oldIdx: number) => (n - 2 - oldIdx + n) % n;
  const remapRecord = <T>(rec: Readonly<Record<number, T>> | undefined): Record<number, T> | undefined => {
    if (!rec) return undefined;
    const entries = Object.entries(rec);
    if (entries.length === 0) return undefined;
    const out: Record<number, T> = {};
    for (const [k, v] of entries) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && idx < n) {
        out[remapEdgeIdx(idx)] = v;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };
  const nextLengths = remapRecord(poly.lengths);
  const nextRadii = remapRecord(poly.radii);
  const nextHv = poly.hv
    ? {
        h: poly.hv.h.map(remapEdgeIdx),
        v: poly.hv.v.map(remapEdgeIdx),
      }
    : undefined;

  return {
    ...poly,
    points: pts,
    ...(hasBulge ? { bulges } : { bulges: undefined }),
    ...(hasBezier ? { beziers } : { beziers: undefined }),
    lengths: nextLengths,
    radii: nextRadii,
    hv: nextHv,
    rules: undefined,
    tangents: undefined,
    closed: true,
    pending: false,
  };
}

function ensureCcwClosedPolygon(poly: Polygon): Polygon {
  const sampled = sampleOutline(poly.points, poly.bulges, true, poly.beziers);
  if (sampled.length >= 3 && signedRingArea(sampled as readonly [number, number][]) < -EPS) {
    return reverseClosedPolygon2D(poly);
  }
  return poly;
}

/**
 * 1. Exact Analytic 2-Circle External Bitangent 2D Loft (`buildTwoCircleTangentLoft2D`).
 *
 * Connects two non-nested circles `(c1, r1)` and `(c2, r2)` with their two exact external
 * bitangent straight lines and two exact concentric circular arcs (`bulge = tan(sweep / 4)`),
 * yielding a G1 tangent-continuous 4-vertex closed `Polygon` (`tangents: [0, 1, 2, 3]`).
 */
export function buildTwoCircleTangentLoft2D(
  c1: Extract<SketchShape, { kind: 'circle' }>,
  c2: Extract<SketchShape, { kind: 'circle' }>,
):
  | {
      readonly ok: true;
      readonly polygon: Polygon;
      readonly areaMm2: number;
      readonly centerDistanceMm: number;
    }
  | {
      readonly ok: false;
      readonly reasonKey: StudioMessageKey;
    } {
  const c1x = c1?.c?.[0];
  const c1y = c1?.c?.[1];
  const c2x = c2?.c?.[0];
  const c2y = c2?.c?.[1];
  const r1 = c1?.r;
  const r2 = c2?.r;
  if (
    !Number.isFinite(c1x) ||
    !Number.isFinite(c1y) ||
    !Number.isFinite(c2x) ||
    !Number.isFinite(c2y) ||
    !Number.isFinite(r1) ||
    !Number.isFinite(r2)
  ) {
    return { ok: false, reasonKey: 'sketch.blend.errUnsupportedPair' };
  }
  if (!(r1 > EPS && r2 > EPS)) {
    return { ok: false, reasonKey: 'sketch.blend.errInvalidCurve' };
  }
  const dx = c2x - c1x;
  const dy = c2y - c1y;
  const d = Math.hypot(dx, dy);
  if (!Number.isFinite(d)) {
    return { ok: false, reasonKey: 'sketch.blend.errUnsupportedPair' };
  }
  if (d <= Math.abs(r1 - r2) + 1e-4) {
    return { ok: false, reasonKey: 'sketch.blend.errNestedCircles' };
  }

  const cosBeta = Math.max(-1, Math.min(1, (r1 - r2) / d));
  const sinBeta = Math.sqrt(Math.max(0, 1 - cosBeta * cosBeta));
  const beta = Math.acos(cosBeta);
  const theta = Math.atan2(dy, dx);

  const phiTop = theta + beta;
  const phiBot = theta - beta;

  const p0: P2 = roundPt([c1.c[0] + r1 * Math.cos(phiTop), c1.c[1] + r1 * Math.sin(phiTop)]);
  const p1: P2 = roundPt([c1.c[0] + r1 * Math.cos(phiBot), c1.c[1] + r1 * Math.sin(phiBot)]);
  const p2: P2 = roundPt([c2.c[0] + r2 * Math.cos(phiBot), c2.c[1] + r2 * Math.sin(phiBot)]);
  const p3: P2 = roundPt([c2.c[0] + r2 * Math.cos(phiTop), c2.c[1] + r2 * Math.sin(phiTop)]);

  // CCW outer arc sweeps: Δψ1 = 2(π - β) on C1, Δψ2 = 2β on C2
  const bulge1 = round6(Math.tan((Math.PI - beta) / 2));
  const bulge2 = round6(Math.tan(beta / 2));

  const polygon: Polygon = {
    kind: 'polygon',
    points: [p0, p1, p2, p3],
    bulges: [bulge1, 0, bulge2, 0],
    tangents: [0, 1, 2, 3],
    closed: true,
    pending: false,
  };

  const areaMm2 = round6((r1 + r2) * d * sinBeta + r1 * r1 * (Math.PI - beta) + r2 * r2 * beta);

  return {
    ok: true,
    polygon,
    areaMm2,
    centerDistanceMm: round6(d),
  };
}

/**
 * Extracts exact endpoints, exact analytic outward unit tangents, and a normalized open `Polygon`
 * representation from any open 2D sketch curve (`polygon` with lines/arcs/splines/beziers, or `bezier`).
 */
export function extractOpenCurveEndpoints2D(shape: SketchShape): OpenCurveEndpoints2D | null {
  if (shape.kind === 'bezier') {
    const poles = shape.poles;
    if (poles.length < 2) return null;
    if (poles.length === 2) {
      const p0 = roundPt(poles[0]!);
      const p1 = roundPt(poles[1]!);
      if (dist2(p0, p1) <= EPS) return null;
      const dir = unitVec(p1[0] - p0[0], p1[1] - p0[1]);
      return {
        start: p0,
        end: p1,
        outwardStartTangent: [-dir[0], -dir[1]],
        outwardEndTangent: dir,
        openPolygon: { kind: 'polygon', points: [p0, p1], closed: false, pending: false },
      };
    }
    const p0 = roundPt(poles[0]!);
    const pLast = roundPt(poles[poles.length - 1]!);
    const cp1: P2 =
      poles.length === 3
        ? roundPt([
            poles[0]![0] + (2 / 3) * (poles[1]![0] - poles[0]![0]),
            poles[0]![1] + (2 / 3) * (poles[1]![1] - poles[0]![1]),
          ])
        : roundPt(poles[1]!);
    const cp2: P2 =
      poles.length === 3
        ? roundPt([
            poles[2]![0] + (2 / 3) * (poles[1]![0] - poles[2]![0]),
            poles[2]![1] + (2 / 3) * (poles[1]![1] - poles[2]![1]),
          ])
        : roundPt(poles[poles.length - 2]!);

    const startIn = dist2(p0, cp1) > EPS
      ? unitVec(cp1[0] - p0[0], cp1[1] - p0[1])
      : unitVec(pLast[0] - p0[0], pLast[1] - p0[1]);
    const endOut = dist2(cp2, pLast) > EPS
      ? unitVec(pLast[0] - cp2[0], pLast[1] - cp2[1])
      : unitVec(pLast[0] - p0[0], pLast[1] - p0[1]);

    return {
      start: p0,
      end: pLast,
      outwardStartTangent: [-startIn[0], -startIn[1]],
      outwardEndTangent: endOut,
      openPolygon: {
        kind: 'polygon',
        points: [p0, pLast],
        beziers: [{ cp1, cp2 }, null],
        closed: false,
        pending: false,
      },
    };
  }

  if (shape.kind === 'polygon' && !shape.closed && shape.points.length >= 2) {
    const pts = shape.points.map(p => roundPt(p as [number, number]));
    const n = pts.length;
    const firstPt = pts[0]!;
    const secondPt = pts[1]!;
    const prevLastPt = pts[n - 2]!;
    const lastPt = pts[n - 1]!;

    // Exact outward unit tangent at start (index 0)
    let outwardStartTangent: P2;
    const bez0 = shape.beziers?.[0] ?? null;
    const bulge0 = shape.bulges?.[0] ?? 0;
    if (bez0 && dist2(firstPt, bez0.cp1) > EPS) {
      const inDir = unitVec(bez0.cp1[0] - firstPt[0], bez0.cp1[1] - firstPt[1]);
      outwardStartTangent = [-inDir[0], -inDir[1]];
    } else if (Math.abs(bulge0) > EPS && dist2(firstPt, secondPt) > EPS) {
      const arc = arcOf(firstPt, secondPt, bulge0);
      const rx = firstPt[0] - arc.center[0];
      const ry = firstPt[1] - arc.center[1];
      // CCW inward at start is (-ry, rx) => outward leaving start is (ry, -rx)
      outwardStartTangent = bulge0 > 0 ? unitVec(ry, -rx) : unitVec(-ry, rx);
    } else {
      outwardStartTangent = unitVec(firstPt[0] - secondPt[0], firstPt[1] - secondPt[1]);
    }

    // Exact outward unit tangent at end (index n - 1)
    let outwardEndTangent: P2;
    const lastSegIdx = n - 2;
    const bezLast = shape.beziers?.[lastSegIdx] ?? null;
    const bulgeLast = shape.bulges?.[lastSegIdx] ?? 0;
    if (bezLast && dist2(bezLast.cp2, lastPt) > EPS) {
      outwardEndTangent = unitVec(lastPt[0] - bezLast.cp2[0], lastPt[1] - bezLast.cp2[1]);
    } else if (Math.abs(bulgeLast) > EPS && dist2(prevLastPt, lastPt) > EPS) {
      const arc = arcOf(prevLastPt, lastPt, bulgeLast);
      const rx = lastPt[0] - arc.center[0];
      const ry = lastPt[1] - arc.center[1];
      // Continuing forward beyond end of CCW arc is (-ry, rx); CW is (ry, -rx)
      outwardEndTangent = bulgeLast > 0 ? unitVec(-ry, rx) : unitVec(ry, -rx);
    } else {
      outwardEndTangent = unitVec(lastPt[0] - prevLastPt[0], lastPt[1] - prevLastPt[1]);
    }

    const bulges = shape.bulges
      ? pts.map((_, idx) => (idx < n - 1 ? round6(shape.bulges?.[idx] ?? 0) : 0))
      : undefined;
    const beziers = shape.beziers
      ? pts.map((_, idx) => {
          if (idx >= n - 1) return null;
          const seg = shape.beziers?.[idx] ?? null;
          return seg ? { cp1: roundPt(seg.cp1), cp2: roundPt(seg.cp2) } : null;
        })
      : undefined;

    return {
      start: firstPt,
      end: lastPt,
      outwardStartTangent,
      outwardEndTangent,
      openPolygon: {
        kind: 'polygon',
        points: pts,
        ...(bulges?.some(b => Math.abs(b) > EPS) ? { bulges } : {}),
        ...(beziers?.some(Boolean) ? { beziers } : {}),
        closed: false,
        pending: false,
      },
    };
  }

  return null;
}

function appendOpenPolySegments(
  ptsOut: P2[],
  bulgesOut: number[],
  beziersOut: (SketchBezierSegment | null)[],
  openPoly: Polygon,
  skipFirstPoint: boolean,
): void {
  const n = openPoly.points.length;
  const startIdx = skipFirstPoint ? 1 : 0;
  for (let i = startIdx; i < n; i++) {
    ptsOut.push(roundPt(openPoly.points[i] as [number, number]));
  }
  for (let i = 0; i < n - 1; i++) {
    bulgesOut.push(round6(openPoly.bulges?.[i] ?? 0));
    const bez = openPoly.beziers?.[i] ?? null;
    beziersOut.push(bez ? { cp1: roundPt(bez.cp1), cp2: roundPt(bez.cp2) } : null);
  }
}

/**
 * 2. Exact Analytic 2-Open-Curve G1 Tangent Bridge & Closed 2D Loft (`buildOpenCurveBlend2D`).
 *
 * - `'bridge'`: Bridges the nearest non-coincident free endpoint pair with an exact G1 Cubic Bézier
 *   curve (`cp1 = E_A + L * T_outA`, `cp2 = E_B + L * T_outB`) and welds both curves into one
 *   continuous path (auto-closing into a closed loop if the opposite endpoints already touch).
 * - `'closed-loft'`: Pairs the two open rails without self-crossing and closes both ends via G1
 *   Tangent Cubic Bézier caps (`'tangent'`) or straight ruled lines (`'ruled'`) into an extrudable
 *   watertight closed 2D `Polygon`.
 */
export function buildOpenCurveBlend2D(
  shapeA: SketchShape,
  shapeB: SketchShape,
  opts: {
    readonly mode?: Sketch2DBlendMode;
    readonly capStyle?: Sketch2DLoftCapStyle;
    readonly tension?: number;
  } = {},
):
  | {
      readonly ok: true;
      readonly kind: 'curve-bridge' | 'curve-closed-loft';
      readonly polygon: Polygon;
      readonly bridgeBezier: Extract<SketchShape, { kind: 'bezier' }> | null;
    }
  | {
      readonly ok: false;
      readonly reasonKey: StudioMessageKey;
    } {
  const endA = extractOpenCurveEndpoints2D(shapeA);
  const endB = extractOpenCurveEndpoints2D(shapeB);
  const isFiniteEnd = (e: OpenCurveEndpoints2D | null): e is OpenCurveEndpoints2D =>
    Boolean(
      e &&
      Number.isFinite(e.start[0]) && Number.isFinite(e.start[1]) &&
      Number.isFinite(e.end[0]) && Number.isFinite(e.end[1]) &&
      Number.isFinite(e.outwardStartTangent[0]) && Number.isFinite(e.outwardStartTangent[1]) &&
      Number.isFinite(e.outwardEndTangent[0]) && Number.isFinite(e.outwardEndTangent[1]),
    );
  if (!isFiniteEnd(endA) || !isFiniteEnd(endB)) {
    return { ok: false, reasonKey: 'sketch.blend.errInvalidCurve' };
  }

  const mode = opts.mode ?? 'closed-loft';
  const capStyle = opts.capStyle ?? 'tangent';
  const tension = Math.max(0.1, Math.min(1.2, Number.isFinite(opts.tension) ? Number(opts.tension) : 0.4));

  if (mode === 'bridge') {
    // 4 candidate endpoint pairings: orient A so chosen A-end is at end of orientedA, and chosen B-end is at start of orientedB
    const candidates: readonly {
      readonly reverseA: boolean;
      readonly reverseB: boolean;
      readonly ptA: P2;
      readonly tanOutA: P2;
      readonly ptB: P2;
      readonly tanOutB: P2;
      readonly otherPtA: P2;
      readonly otherPtB: P2;
      readonly dist: number;
    }[] = [
      {
        reverseA: false,
        reverseB: false,
        ptA: endA.end,
        tanOutA: endA.outwardEndTangent,
        ptB: endB.start,
        tanOutB: endB.outwardStartTangent,
        otherPtA: endA.start,
        otherPtB: endB.end,
        dist: dist2(endA.end, endB.start),
      },
      {
        reverseA: false,
        reverseB: true,
        ptA: endA.end,
        tanOutA: endA.outwardEndTangent,
        ptB: endB.end,
        tanOutB: endB.outwardEndTangent,
        otherPtA: endA.start,
        otherPtB: endB.start,
        dist: dist2(endA.end, endB.end),
      },
      {
        reverseA: true,
        reverseB: false,
        ptA: endA.start,
        tanOutA: endA.outwardStartTangent,
        ptB: endB.start,
        tanOutB: endB.outwardStartTangent,
        otherPtA: endA.end,
        otherPtB: endB.end,
        dist: dist2(endA.start, endB.start),
      },
      {
        reverseA: true,
        reverseB: true,
        ptA: endA.start,
        tanOutA: endA.outwardStartTangent,
        ptB: endB.end,
        tanOutB: endB.outwardEndTangent,
        otherPtA: endA.end,
        otherPtB: endB.start,
        dist: dist2(endA.start, endB.end),
      },
    ];

    const freeCandidates = candidates.filter(c => c.dist > WELD_TOL_MM);
    const picked = (freeCandidates.length > 0 ? freeCandidates : candidates).reduce((best, cur) =>
      cur.dist < best.dist ? cur : best,
    );

    const polyA = picked.reverseA ? reverseOpenPolygon2D(endA.openPolygon) : endA.openPolygon;
    const polyB = picked.reverseB ? reverseOpenPolygon2D(endB.openPolygon) : endB.openPolygon;

    const span = picked.dist;
    const handleLen = Math.max(0.25, span * tension);
    const cp1: P2 = roundPt([
      picked.ptA[0] + handleLen * picked.tanOutA[0],
      picked.ptA[1] + handleLen * picked.tanOutA[1],
    ]);
    const cp2: P2 = roundPt([
      picked.ptB[0] + handleLen * picked.tanOutB[0],
      picked.ptB[1] + handleLen * picked.tanOutB[1],
    ]);

    const pts: P2[] = [];
    const bulges: number[] = [];
    const beziers: (SketchBezierSegment | null)[] = [];

    appendOpenPolySegments(pts, bulges, beziers, polyA, false);
    if (span > WELD_TOL_MM) {
      bulges.push(0);
      beziers.push({ cp1, cp2 });
      appendOpenPolySegments(pts, bulges, beziers, polyB, false);
    } else {
      appendOpenPolySegments(pts, bulges, beziers, polyB, true);
    }

    const otherEndsTouch = dist2(picked.otherPtA, picked.otherPtB) <= WELD_TOL_MM && pts.length >= 3;
    if (otherEndsTouch) {
      pts.pop();
    } else {
      bulges.push(0);
      beziers.push(null);
    }

    const hasBulge = bulges.some(b => Math.abs(b) > EPS);
    const hasBezier = beziers.some(Boolean);
    const rawPoly: Polygon = {
      kind: 'polygon',
      points: pts,
      ...(hasBulge ? { bulges } : {}),
      ...(hasBezier ? { beziers } : {}),
      closed: otherEndsTouch,
      pending: false,
    };

    return {
      ok: true,
      kind: 'curve-bridge',
      polygon: otherEndsTouch ? ensureCcwClosedPolygon(rawPoly) : rawPoly,
      bridgeBezier:
        span > WELD_TOL_MM
          ? { kind: 'bezier', poles: [picked.ptA, cp1, cp2, picked.ptB] }
          : null,
    };
  }

  // `'closed-loft'`: pair both ends of curve A and curve B without self-crossing
  // Pairing 1: A(start -> end) -> cap1(A.end -> B.end) -> revB(end -> start) -> cap2(B.start -> A.start)
  // Pairing 2: A(start -> end) -> cap1(A.end -> B.start) -> B(start -> end) -> cap2(B.end -> A.start)
  const cross1 = segmentsProperlyCross(endA.end, endB.end, endB.start, endA.start);
  const cross2 = segmentsProperlyCross(endA.end, endB.start, endB.end, endA.start);
  const len1 = dist2(endA.end, endB.end) + dist2(endB.start, endA.start);
  const len2 = dist2(endA.end, endB.start) + dist2(endB.end, endA.start);

  const usePairing1 = cross1 !== cross2 ? !cross1 : len1 <= len2;

  const polyA = endA.openPolygon;
  const polyB = usePairing1 ? reverseOpenPolygon2D(endB.openPolygon) : endB.openPolygon;
  const cap1Start = endA.end;
  const cap1StartTan = endA.outwardEndTangent;
  const cap1End = usePairing1 ? endB.end : endB.start;
  const cap1EndTan = usePairing1 ? endB.outwardEndTangent : endB.outwardStartTangent;

  const cap2Start = usePairing1 ? endB.start : endB.end;
  const cap2StartTan = usePairing1 ? endB.outwardStartTangent : endB.outwardEndTangent;
  const cap2End = endA.start;
  const cap2EndTan = endA.outwardStartTangent;

  const buildClosedCandidate = (scaleFactor: number, forceRuled = false): Polygon => {
    const pts: P2[] = [];
    const bulges: number[] = [];
    const beziers: (SketchBezierSegment | null)[] = [];

    appendOpenPolySegments(pts, bulges, beziers, polyA, false);

    const dCap1 = dist2(cap1Start, cap1End);
    if (dCap1 > WELD_TOL_MM) {
      bulges.push(0);
      if (!forceRuled && capStyle === 'tangent') {
        const L1 = Math.max(0.2, dCap1 * tension * scaleFactor);
        beziers.push({
          cp1: roundPt([cap1Start[0] + L1 * cap1StartTan[0], cap1Start[1] + L1 * cap1StartTan[1]]),
          cp2: roundPt([cap1End[0] + L1 * cap1EndTan[0], cap1End[1] + L1 * cap1EndTan[1]]),
        });
      } else {
        beziers.push(null);
      }
      appendOpenPolySegments(pts, bulges, beziers, polyB, false);
    } else {
      appendOpenPolySegments(pts, bulges, beziers, polyB, true);
    }

    const dCap2 = dist2(cap2Start, cap2End);
    if (dCap2 > WELD_TOL_MM) {
      bulges.push(0);
      if (!forceRuled && capStyle === 'tangent') {
        const L2 = Math.max(0.2, dCap2 * tension * scaleFactor);
        beziers.push({
          cp1: roundPt([cap2Start[0] + L2 * cap2StartTan[0], cap2Start[1] + L2 * cap2StartTan[1]]),
          cp2: roundPt([cap2End[0] + L2 * cap2EndTan[0], cap2End[1] + L2 * cap2EndTan[1]]),
        });
      } else {
        beziers.push(null);
      }
    } else if (pts.length >= 3) {
      pts.pop();
    }

    const hasBulge = bulges.some(b => Math.abs(b) > EPS);
    const hasBezier = beziers.some(Boolean);
    const candidate: Polygon = {
      kind: 'polygon',
      points: pts,
      ...(hasBulge ? { bulges } : {}),
      ...(hasBezier ? { beziers } : {}),
      closed: true,
      pending: false,
    };
    return ensureCcwClosedPolygon(candidate);
  };

  let chosen: Polygon | null = null;
  if (capStyle === 'tangent') {
    for (const factor of [1, 0.5, 0.25]) {
      const cand = buildClosedCandidate(factor, false);
      if (cand.points.length >= 2 && detectSketchRegions([cand]).length >= 1) {
        chosen = cand;
        break;
      }
    }
  }
  if (!chosen) {
    const ruled = buildClosedCandidate(1, true);
    if (ruled.points.length < 3 || detectSketchRegions([ruled]).length === 0) {
      return { ok: false, reasonKey: 'sketch.blend.errSelfCrossing' };
    }
    chosen = ruled;
  }

  return {
    ok: true,
    kind: 'curve-closed-loft',
    polygon: chosen,
    bridgeBezier: null,
  };
}

function toStraightClosedPolygon(shape: SketchShape): Polygon | null {
  if (shape.kind === 'rectangle') {
    return rectangleToPolygon(shape);
  }
  if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 3) {
    const hasCurved = Boolean(
      shape.bulges?.some(b => Math.abs(b) > EPS) || shape.beziers?.some(Boolean),
    );
    if (!hasCurved) return shape;
  }
  return null;
}

/**
 * 3. Exact Analytic 2-Polygon / 2-Rectangle Convex Hull Loft (`buildTwoPolygonConvexLoft2D`).
 *
 * Computes the exact 2D Andrew monotone-chain CCW convex hull enveloping two straight-edged
 * closed shapes (`Rectangle` or `Polygon`) with zero vertex sampling approximation.
 */
export function buildTwoPolygonConvexLoft2D(
  shapeA: SketchShape,
  shapeB: SketchShape,
):
  | { readonly ok: true; readonly polygon: Polygon; readonly areaMm2: number }
  | { readonly ok: false; readonly reasonKey: StudioMessageKey } {
  const polyA = toStraightClosedPolygon(shapeA);
  const polyB = toStraightClosedPolygon(shapeB);
  if (!polyA || !polyB) {
    return { ok: false, reasonKey: 'sketch.blend.errUnsupportedPair' };
  }

  const pts: P2[] = [...polyA.points, ...polyB.points]
    .map(p => roundPt(p as [number, number]))
    .sort((a, b) => (Math.abs(a[0] - b[0]) > EPS ? a[0] - b[0] : a[1] - b[1]));

  const unique: P2[] = [];
  for (const p of pts) {
    const prev = unique[unique.length - 1];
    if (!prev || dist2(prev, p) > WELD_TOL_MM) {
      unique.push(p);
    }
  }
  if (unique.length < 3) {
    return { ok: false, reasonKey: 'sketch.blend.errInvalidCurve' };
  }

  const lower: P2[] = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= EPS) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i]!;
    while (upper.length >= 2 && cross2(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= EPS) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];
  const area = signedRingArea(hull);
  if (hull.length < 3 || area <= 1e-2) {
    return { ok: false, reasonKey: 'sketch.blend.errInvalidCurve' };
  }

  return {
    ok: true,
    polygon: {
      kind: 'polygon',
      points: hull,
      closed: true,
      pending: false,
    },
    areaMm2: round6(area),
  };
}

function isBlendEligibleShape(s: SketchShape): boolean {
  if (s.kind === 'circle' || s.kind === 'rectangle' || s.kind === 'bezier') return true;
  if (s.kind === 'polygon' && s.points.length >= 2) return true;
  return false;
}

/**
 * Resolves the 2 target shape indices for 2D Blend / Loft:
 * - If `selectedIndices` selects 2 valid distinct shapes, uses those 2.
 * - If `selectedIndices` is empty and the sketch has **exact 2 non-construction eligible shapes**,
 *   auto-targets those 2 shapes so 1-click `Apply` works immediately without tedious marquee picking.
 */
export function resolveSketch2DBlendTargetIndices(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): readonly [number, number] | null {
  const validSel: number[] = [];
  for (const idx of selectedIndices) {
    if (idx >= 0 && idx < shapes.length && !validSel.includes(idx) && isBlendEligibleShape(shapes[idx]!)) {
      validSel.push(idx);
    }
  }
  if (validSel.length === 2) {
    return [validSel[0]!, validSel[1]!];
  }
  if (selectedIndices.length === 0) {
    const nonConstEligible: number[] = [];
    shapes.forEach((sh, idx) => {
      if (!sh.construction && isBlendEligibleShape(sh)) {
        nonConstEligible.push(idx);
      }
    });
    if (nonConstEligible.length === 2) {
      return [nonConstEligible[0]!, nonConstEligible[1]!];
    }
  }
  return null;
}

/**
 * Evaluates 2D Blend / Tangent Loft on `shapes` at `[idxA, idxB]` without mutating `SketchState`
 * (used both for live canvas hover/pill preview and atomic history commit).
 */
export function evaluateSketch2DBlendPair(
  shapeA: SketchShape,
  shapeB: SketchShape,
  config: Sketch2DBlendConfig,
):
  | {
      readonly ok: true;
      readonly kind: Sketch2DBlendKind;
      readonly resultShape: Polygon;
      readonly bridgeBezier: Extract<SketchShape, { kind: 'bezier' }> | null;
      readonly defaultKeepConstruction: boolean;
    }
  | {
      readonly ok: false;
      readonly reasonKey: StudioMessageKey;
    } {
  // Case 1: 2 Analytic Circles -> External Bitangent Closed 2D Loft
  if (shapeA.kind === 'circle' && shapeB.kind === 'circle') {
    const loft = buildTwoCircleTangentLoft2D(shapeA, shapeB);
    if (!loft.ok) return loft;
    return {
      ok: true,
      kind: 'circle-loft',
      resultShape: loft.polygon,
      bridgeBezier: null,
      defaultKeepConstruction: true,
    };
  }

  // Case 2: 2 Open Curves (Line, Arc, Major Arc, Spline, Equation Curve, Bézier)
  const openA = extractOpenCurveEndpoints2D(shapeA);
  const openB = extractOpenCurveEndpoints2D(shapeB);
  if (openA && openB) {
    const blended = buildOpenCurveBlend2D(shapeA, shapeB, {
      mode: config.mode,
      capStyle: config.capStyle,
      tension: config.tension,
    });
    if (!blended.ok) return blended;
    return {
      ok: true,
      kind: blended.kind,
      resultShape: blended.polygon,
      bridgeBezier: blended.bridgeBezier,
      defaultKeepConstruction: false,
    };
  }

  // Case 3: 2 Straight Closed Polygons / Rectangles -> Exact 2D Convex Hull Envelope Loft
  if (config.mode === 'closed-loft') {
    const hull = buildTwoPolygonConvexLoft2D(shapeA, shapeB);
    if (hull.ok) {
      return {
        ok: true,
        kind: 'polygon-loft',
        resultShape: hull.polygon,
        bridgeBezier: null,
        defaultKeepConstruction: true,
      };
    }
  }

  return { ok: false, reasonKey: 'sketch.blend.errUnsupportedPair' };
}

/**
 * Unified atomic entry point applying 2D Blend / Tangent Loft to `SketchState`.
 */
export function applySketch2DBlendSelection(
  sketch: SketchState,
  selectedIndices: readonly number[],
  config: Sketch2DBlendConfig,
):
  | {
      readonly ok: true;
      readonly kind: Sketch2DBlendKind;
      readonly nextSketch: SketchState;
      readonly nextShapes: readonly SketchShape[];
      readonly newShapeIndices: readonly number[];
      readonly resultShape: Polygon;
    }
  | {
      readonly ok: false;
      readonly reasonKey: StudioMessageKey;
    } {
  const shapes = getSketchShapes(sketch);
  const pair = resolveSketch2DBlendTargetIndices(shapes, selectedIndices);
  if (!pair) {
    return { ok: false, reasonKey: 'sketch.blend.errSelectTwo' };
  }
  const [idxA, idxB] = pair;
  const evaluated = evaluateSketch2DBlendPair(shapes[idxA]!, shapes[idxB]!, config);
  if (!evaluated.ok) {
    return evaluated;
  }

  const keepAsGuides = config.keepSourcesAsConstruction ?? evaluated.defaultKeepConstruction;
  const nextShapes: SketchShape[] = [];

  for (let i = 0; i < shapes.length; i++) {
    if (i === idxA || i === idxB) {
      if (keepAsGuides) {
        nextShapes.push({ ...shapes[i]!, construction: true as const });
      }
      continue;
    }
    nextShapes.push(shapes[i]!);
  }

  const newIdx = nextShapes.length;
  nextShapes.push(evaluated.resultShape);
  const nextSketch = applyShapesToSketch(
    {
      ...sketch,
      picked: [],
      editDim: null,
    },
    nextShapes,
    newIdx,
  );

  return {
    ok: true,
    kind: evaluated.kind,
    nextSketch,
    nextShapes,
    newShapeIndices: [newIdx],
    resultShape: evaluated.resultShape,
  };
}
