import { evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { brepsForDoc } from '../viewport/constructionPlaneGeometry';
import { curveDomain, equationCurveToNurbs3D, evaluateCurve, type Curve } from '@barocss/cad';
import {
  bodyKeyFor,
  dimNumber,
  emptyDoc,
  prefixDoc,
  withNode,
  type Dim,
  type LoopSegment,
  type ModelNode,
  type SketchNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  applyFillet3DCornerToSkeleton,
  isDefaultPlane,
  openProfileOf,
  profileOf,
  skeletonPathToSweepCurve,
  sketchShapes,
  xyPlane,
  type SketchPlane,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { getSketchShapes, isDegenerateSketchShape } from './sketch2dTransform';
import { srT } from './sketchReasonI18n';

/**
 * Direct Open 2D Sketch Path -> 3D Sweep / Pipe / Loft Guide Bridge (#143).
 *
 * Pure geometry & document-level helpers (zero DOM/React dependencies):
 * - Extends `{ allowOpen: true }` auto-finish to `sweep`, `sweep-curve`, `surface-sweep`, `pipe`, `loft`.
 * - Extracts exact 3D NURBS path curves & perpendicular start planes (`t = 0`) from any open 2D sketch
 *   (`profile: 'curve'` Cubic/Quadratic Bézier, `profile: 'loop'` open Line/Arc/NURBS chain, or open `equation-curve`).
 * - Builds 1-click perpendicular circular (`Ø` + optional hollow `Wall`), rectangular (`W × H`), or
 *   existing-closed-sketch `sweep-curve` solids.
 * - Parametrically rebuilds dependent 3D sweeps/pipes whenever the underlying 2D open path sketch is edited.
 */

export const OPEN_PATH_LAUNCH_COMMAND_IDS: ReadonlySet<string> = Object.freeze(
  new Set([
    'thin-extrude',
    'surface-extrude',
    'sweep',
    'sweep-curve',
    'surface-sweep',
    'pipe',
    'loft',
  ]),
);

export const OPEN_PATH_SWEEP_COMMAND_ID = 'open-path-sweep' as const;

export type OpenPathProfileKind = 'circle' | 'rectangle' | 'existing-sketch';

export type SweepFrameLawMode = 'auto' | 'frenet' | 'binormal' | 'fixed';

export interface EmbeddedSweepPathData {
  readonly plane: SketchPlane;
  readonly shapes: readonly SketchShape[];
}

export interface SweepNurbsPath3D {
  readonly degree: number;
  readonly knots: number[];
  readonly controlPoints: [number, number, number][];
  readonly weights: number[];
}

export interface OpenPathSweepOptions {
  readonly profileKind: OpenPathProfileKind;
  readonly diameterMm?: number;
  readonly wallMm?: number;
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly cornerRadiusMm?: number;
  readonly existingProfileSketchIndex?: number;
  readonly twistDeg?: number;
  readonly scaleFactor?: number;
  readonly frameLawMode?: SweepFrameLawMode;
  readonly name?: string;
}

export interface OpenPathSweepMeta {
  /** Optional linked 2D sketch node index (`null` for standalone embedded-path or 3D-skeleton sweeps — #153, #144). */
  readonly pathSketch: number | null;
  /** Optional linked 3D skeleton node index for spatial 3D Sweep / Pipe paths (#144). */
  readonly pathSkeleton?: number | null;
  readonly sectionSketch: number;
  /** Dedicated auto-generated internal section sketch index (preserved & hidden when switching to `existing-sketch`, #1591). */
  readonly internalSectionSketch?: number | null;
  readonly profileKind: OpenPathProfileKind;
  readonly diameterMm: number;
  readonly wallMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  /** Optional elbow / corner bend radius in mm (`0` = sharp miter; `> 0` = exact tangent circular-arc elbows, #2007). */
  readonly cornerRadiusMm?: number;
  /** Editable 2D vector path stored directly inside `sweep-curve.made.values.embeddedPath` (#153). */
  readonly embeddedPath?: EmbeddedSweepPathData | null;
  readonly twistDeg: number;
  readonly scaleFactor: number;
  readonly frameLawMode: SweepFrameLawMode;
}

export interface OpenPathSweepSectionPatch {
  readonly profileKind?: OpenPathProfileKind;
  readonly diameterMm?: number;
  readonly wallMm?: number;
  readonly widthMm?: number;
  readonly heightMm?: number;
  readonly cornerRadiusMm?: number;
  readonly existingProfileSketchIndex?: number;
  readonly twistDeg?: number;
  readonly scaleFactor?: number;
  readonly frameLawMode?: SweepFrameLawMode;
}

export interface SweepLawCompatibilityResult {
  readonly ok: boolean;
  readonly usesExactCubic: boolean;
  readonly code?: 'frame-needs-closed' | 'law-needs-square' | 'twist-range' | 'scale-range';
  readonly reason?: string;
}

type V3 = [number, number, number];

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function norm3(v: readonly [number, number, number]): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (!(l > 1e-12)) return [1, 0, 0];
  return [v[0] / l, v[1] / l, v[2] / l];
}

function toWorld3(plane: SketchPlane, p: readonly [number, number]): V3 {
  const y = cross3(plane.normal, plane.xAxis);
  return [
    plane.origin[0] + plane.xAxis[0] * p[0] + y[0] * p[1],
    plane.origin[1] + plane.xAxis[1] * p[0] + y[1] * p[1],
    plane.origin[2] + plane.xAxis[2] * p[0] + y[2] * p[1],
  ];
}

function buildPerpendicularPlane(
  origin: V3,
  tangent: V3,
  hintAxis: readonly [number, number, number],
): SketchPlane {
  const n = norm3(tangent);
  const candidate = Math.abs(dot3(n, hintAxis)) < 0.92 ? hintAxis : Math.abs(n[2]) < 0.92 ? ([0, 0, 1] as const) : ([1, 0, 0] as const);
  const proj = dot3(candidate, n);
  const xAxis = norm3([
    candidate[0] - proj * n[0],
    candidate[1] - proj * n[1],
    candidate[2] - proj * n[2],
  ]);
  return {
    origin: [origin[0], origin[1], origin[2]],
    normal: n,
    xAxis,
  };
}

/** True when launching `commandId` from 2D Sketch mode should auto-finish open paths with `{ allowOpen: true }` (#143). */
export function shouldAllowOpenSketchForCommand(commandId: string): boolean {
  return OPEN_PATH_LAUNCH_COMMAND_IDS.has(commandId);
}

/** True when `node` is an active open-path 2D sketch usable as a 3D Sweep / Pipe / Loft guide rail (#143). */
export function isOpenPathSketchNode(node: ModelNode | undefined): node is SketchNode {
  if (!node || node.kind !== 'sketch' || node.suppressed) return false;
  if (node.profile === 'loop' && node.closed === false && node.segments.length >= 1) return true;
  if (node.profile === 'polygon' && node.closed === false && node.points.length >= 2) return true;
  if (node.profile === 'curve' && node.curves.length >= 1) return true;
  if (node.profile === 'equation-curve' && !node.close) return true;
  return false;
}

/** True when `node` is an active sketch containing unexploded non-construction text entities (#1508). */
export function isUnexplodedTextSketchNode(
  node: ModelNode | undefined,
): node is Extract<SketchNode, { profile: 'text' }> {
  return Boolean(
    node
    && node.kind === 'sketch'
    && !node.suppressed
    && node.profile === 'text'
    && Array.isArray(node.texts)
    && node.texts.some(item => !item.construction),
  );
}

/** True when `node` is an active closed 2D profile sketch usable as a Sweep cross-section or Extrude/Revolve profile. */
export function isClosedProfileSketchNode(node: ModelNode | undefined): node is SketchNode {
  if (!node || node.kind !== 'sketch' || node.suppressed) return false;
  if (node.profile === 'rectangle' || node.profile === 'circle' || node.profile === 'polygon') {
    if (node.profile === 'polygon' && node.closed === false) return false;
    return true;
  }
  if (node.profile === 'loop' && node.closed !== false && node.segments.length >= 1) return true;
  if (node.profile === 'equation-curve' && Boolean(node.close && node.close !== 'none')) return true;
  if (isUnexplodedTextSketchNode(node)) return true;
  return false;
}

/** True when `node` is ANY active 2D sketch (open OR closed) usable as a 3D Sweep path (#151). */
export function isSweepPathSketchNode(node: ModelNode | undefined): node is SketchNode {
  return isOpenPathSketchNode(node) || isClosedProfileSketchNode(node);
}

/** True when the live 2D `SketchState` contains at least one non-construction open path. */
export function hasOpenPathInSketchState(sketch: SketchState | null | undefined): boolean {
  if (!sketch || sketch.band) return false;
  const shapes = getSketchShapes(sketch);
  return shapes.some(sh => {
    if (sh.construction) return false;
    if (sh.kind === 'polygon' && !sh.closed && !sh.pending && sh.points.length >= 2) return true;
    if (sh.kind === 'bezier' && sh.poles.length >= 2) return true;
    if (sh.kind === 'equation-curve' && (!sh.close || sh.close === 'none')) return true;
    return false;
  });
}

/** True when the live 2D `SketchState` contains ANY non-construction sweepable shape (open OR closed — #151). */
export function hasSweepableShapeInSketchState(sketch: SketchState | null | undefined): boolean {
  if (!sketch || sketch.band) return false;
  const shapes = getSketchShapes(sketch);
  return shapes.some(sh => {
    if (sh.construction) return false;
    if (sh.kind === 'polygon') return !sh.pending && sh.points.length >= 2;
    if (sh.kind === 'bezier') return sh.poles.length >= 2;
    if (sh.kind === 'rectangle' || sh.kind === 'circle' || sh.kind === 'slot' || sh.kind === 'equation-curve') return true;
    return false;
  });
}

/** Measures the side length (mm) if a closed sketch node is already an axis-aligned square (`W === H >= 0.4 mm`). */
export function measureSquareProfileSketch(
  node: ModelNode | undefined,
  params: Readonly<Record<string, number>> = {},
): number | null {
  if (!node || node.kind !== 'sketch' || !isClosedProfileSketchNode(node)) return null;
  if (node.profile === 'rectangle') {
    const x0 = dimNumber(node.min[0], params);
    const y0 = dimNumber(node.min[1], params);
    const x1 = dimNumber(node.max[0], params);
    const y1 = dimNumber(node.max[1], params);
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 0.4 && Math.abs(w - h) <= 1e-4) {
      return Math.round(w * 1000) / 1000;
    }
    return null;
  }
  if (node.profile === 'polygon' && Array.isArray(node.points) && node.points.length === 4) {
    const pts = node.points.map(p => [dimNumber(p[0], params), dimNumber(p[1], params)] as const);
    if (pts.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return null;
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    if (w >= 0.4 && Math.abs(w - h) <= 1e-4) {
      // Confirm all 4 edges have equal length and 90-degree corners
      const edgeLens = [0, 1, 2, 3].map(i => {
        const a = pts[i]!;
        const b = pts[(i + 1) % 4]!;
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
      });
      if (edgeLens.every(l => Math.abs(l - edgeLens[0]!) <= 1e-4)) {
        return Math.round(edgeLens[0]! * 1000) / 1000;
      }
    }
  }
  return null;
}

/** Lists active closed profile sketches in `doc` that can be selected as a Sweep cross-section. */
export function listClosedProfileSketchOptions(
  doc: StudioDoc,
  excludeIndex?: number,
): readonly { readonly index: number; readonly label: string; readonly squareSideMm?: number }[] {
  const out: { readonly index: number; readonly label: string; readonly squareSideMm?: number }[] = [];
  doc.nodes.forEach((node, index) => {
    if (index === excludeIndex) return;
    if (!isClosedProfileSketchNode(node)) return;
    const kindLabel =
      node.profile === 'circle'
        ? 'Circle'
        : node.profile === 'rectangle'
          ? 'Rect'
          : node.profile === 'polygon'
            ? 'Polygon'
            : 'Profile';
    const sq = measureSquareProfileSketch(node, doc.parameters ?? {});
    out.push({
      index,
      label: `Sketch ${index + 1} (${kindLabel})`,
      ...(sq !== null ? { squareSideMm: sq } : {}),
    });
  });
  return out;
}

function resolveSketchPlaneForNode(doc: StudioDoc, sk: SketchNode): SketchPlane {
  if (sk.planeRef !== undefined) {
    try {
      const evaluated = evaluateConstructionPlaneNode(doc, sk.planeRef, undefined, brepsForDoc(doc));
      if (evaluated?.plane) {
        return {
          origin: [...evaluated.plane.origin] as V3,
          normal: [...evaluated.plane.normal] as V3,
          xAxis: [...evaluated.plane.xAxis] as V3,
        };
      }
    } catch {
      // Fallback to stored plane or XY below
    }
  }
  if (sk.plane) {
    return {
      origin: [...sk.plane.origin] as V3,
      normal: [...sk.plane.normal] as V3,
      xAxis: [...sk.plane.xAxis] as V3,
    };
  }
  return xyPlane();
}

function estimateControlPolylineLength(pts: readonly V3[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  }
  return Math.round(sum * 100) / 100;
}

function startTangentFromControlPoints(pts: readonly V3[]): V3 {
  const p0 = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - p0[0];
    const dy = pts[i][1] - p0[1];
    const dz = pts[i][2] - p0[2];
    if (Math.hypot(dx, dy, dz) > 1e-7) return norm3([dx, dy, dz]);
  }
  return [1, 0, 0];
}

interface QuadSpan {
  readonly p0: V3;
  readonly p1: V3;
  readonly p2: V3;
  readonly w: number;
}

function assembleQuadNurbs(
  spans: readonly QuadSpan[],
  firstTangent: V3 | null,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  if (spans.length === 0) return null;
  const controlPoints: V3[] = [spans[0].p0];
  const weights: number[] = [1];
  const knots: number[] = [0, 0, 0];
  spans.forEach((span, idx) => {
    controlPoints.push(span.p1, span.p2);
    weights.push(span.w, 1);
    if (idx === spans.length - 1) {
      knots.push(idx + 1, idx + 1, idx + 1);
    } else {
      knots.push(idx + 1, idx + 1);
    }
  });
  return {
    path: { degree: 2, knots, controlPoints, weights },
    startPoint: spans[0].p0,
    startTangent: firstTangent ?? startTangentFromControlPoints(controlPoints),
  };
}

function pushLineSpan(plane: SketchPlane, spans: QuadSpan[], a2: readonly [number, number], b2: readonly [number, number]): V3 | null {
  const A = toWorld3(plane, a2);
  const B = toWorld3(plane, b2);
  if (Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) <= 1e-7) return null;
  spans.push({
    p0: A,
    p1: [(A[0] + B[0]) * 0.5, (A[1] + B[1]) * 0.5, (A[2] + B[2]) * 0.5],
    p2: B,
    w: 1,
  });
  return norm3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
}

function pushArcSpans(
  plane: SketchPlane,
  spans: QuadSpan[],
  c2: readonly [number, number],
  r: number,
  t0: number,
  sweepSigned: number,
): V3 | null {
  if (!(r > 1e-7) || !(Math.abs(sweepSigned) > 1e-9)) return null;
  const dirSign = sweepSigned >= 0 ? 1 : -1;
  const a2: [number, number] = [c2[0] + r * Math.cos(t0), c2[1] + r * Math.sin(t0)];
  const aW = toWorld3(plane, a2);
  const aPlus = toWorld3(plane, [a2[0] - Math.sin(t0) * dirSign, a2[1] + Math.cos(t0) * dirSign]);
  const startTan = norm3([aPlus[0] - aW[0], aPlus[1] - aW[1], aPlus[2] - aW[2]]);

  const count = Math.max(1, Math.ceil(Math.abs(sweepSigned) / (Math.PI / 2) - 1e-9));
  const d = sweepSigned / count;
  for (let k = 0; k < count; k++) {
    const ang0 = t0 + d * k;
    const ang1 = ang0 + d;
    const mid = (ang0 + ang1) * 0.5;
    const cosHalf = Math.cos(d * 0.5);
    const R = r / cosHalf;
    const at = (ang: number, rad: number): V3 =>
      toWorld3(plane, [c2[0] + rad * Math.cos(ang), c2[1] + rad * Math.sin(ang)]);
    spans.push({
      p0: at(ang0, r),
      p1: at(mid, R),
      p2: at(ang1, r),
      w: cosHalf,
    });
  }
  return startTan;
}

function circleToNurbs3D(
  plane: SketchPlane,
  center: readonly [number, number],
  radius: number,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  if (!Number.isFinite(radius) || !(radius > 1e-5)) return null;
  const spans: QuadSpan[] = [];
  const firstTan = pushArcSpans(plane, spans, center, radius, 0, 2 * Math.PI);
  return assembleQuadNurbs(spans, firstTan);
}

function extractCollinearEndpoints2D(
  rawPoints: readonly (readonly [number, number])[],
): readonly [[number, number], [number, number]] | null {
  const pts: [number, number][] = [];
  for (const p of rawPoints) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-6) {
      pts.push([p[0], p[1]]);
    }
  }
  if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-6) {
    pts.pop();
  }
  if (pts.length < 2) return null;
  if (pts.length === 2) {
    return Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) > 1e-6
      ? [pts[0], pts[1]]
      : null;
  }
  const p0 = pts[0];
  let bestFar = pts[1];
  let maxDistSq = -1;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - p0[0];
    const dy = pts[i][1] - p0[1];
    const d2 = dx * dx + dy * dy;
    if (d2 > maxDistSq) {
      maxDistSq = d2;
      bestFar = pts[i];
    }
  }
  const span = Math.sqrt(maxDistSq);
  if (!(span > 1e-6)) return null;
  const ux = (bestFar[0] - p0[0]) / span;
  const uy = (bestFar[1] - p0[1]) / span;
  let minT = 0;
  let maxT = 0;
  let pMin: [number, number] = p0;
  let pMax: [number, number] = p0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - p0[0];
    const dy = pts[i][1] - p0[1];
    const perp = Math.abs(dx * uy - dy * ux);
    if (perp > 1e-5) return null;
    const t = dx * ux + dy * uy;
    if (t < minT) {
      minT = t;
      pMin = pts[i];
    }
    if (t > maxT) {
      maxT = t;
      pMax = pts[i];
    }
  }
  if (!(maxT - minT > 1e-6)) return null;
  return [pMin, pMax];
}

function openSegmentToNurbs3D(
  plane: SketchPlane,
  a2: readonly [number, number],
  b2: readonly [number, number],
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  const spans: QuadSpan[] = [];
  const firstTan = pushLineSpan(plane, spans, a2, b2);
  return assembleQuadNurbs(spans, firstTan);
}

function closedPolylineToNurbs3D(
  plane: SketchPlane,
  rawPoints: readonly (readonly [number, number])[],
  cornerBlendRadiusMm = 0,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  // Degenerate 2-point or zero-area collinear polygons (e.g. 64×0 mm horizontal line segments)
  // must map to an open straight path between their distinct extreme endpoints rather than a
  // self-overlapping midpoint-to-midpoint closed loop (#1853).
  const collinear = extractCollinearEndpoints2D(rawPoints);
  if (collinear) {
    return openSegmentToNurbs3D(plane, collinear[0], collinear[1]);
  }
  const pts: [number, number][] = [];
  for (const p of rawPoints) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-6) {
      pts.push([p[0], p[1]]);
    }
  }
  if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-6) {
    pts.pop();
  }
  const n = pts.length;
  if (n < 3) return null;

  if (cornerBlendRadiusMm > 1e-4) {
    interface CornerFillet {
      readonly pIn: [number, number];
      readonly pOut: [number, number];
      readonly center: [number, number];
      readonly radius: number;
      readonly t0: number;
      readonly sweep: number;
    }
    const corners: (CornerFillet | null)[] = [];
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const dxIn = curr[0] - prev[0];
      const dyIn = curr[1] - prev[1];
      const dxOut = next[0] - curr[0];
      const dyOut = next[1] - curr[1];
      const lenIn = Math.hypot(dxIn, dyIn);
      const lenOut = Math.hypot(dxOut, dyOut);
      if (!(lenIn > 1e-6) || !(lenOut > 1e-6)) {
        corners.push(null);
        continue;
      }
      const uIn: [number, number] = [dxIn / lenIn, dyIn / lenIn];
      const uOut: [number, number] = [dxOut / lenOut, dyOut / lenOut];
      const cosTurn = Math.max(-1, Math.min(1, uIn[0] * uOut[0] + uIn[1] * uOut[1]));
      const turnAngle = Math.acos(cosTurn);
      if (!(turnAngle > 1e-3 && turnAngle < Math.PI - 1e-3)) {
        corners.push(null);
        continue;
      }
      const tanHalf = Math.tan(turnAngle * 0.5);
      const maxTrim = Math.min(lenIn * 0.4, lenOut * 0.4);
      const trimDist = Math.min(cornerBlendRadiusMm * tanHalf, maxTrim);
      const rEff = trimDist / tanHalf;
      if (!(rEff > 1e-4) || !(trimDist > 1e-4)) {
        corners.push(null);
        continue;
      }
      const pIn: [number, number] = [curr[0] - uIn[0] * trimDist, curr[1] - uIn[1] * trimDist];
      const pOut: [number, number] = [curr[0] + uOut[0] * trimDist, curr[1] + uOut[1] * trimDist];
      const cross2 = uIn[0] * uOut[1] - uIn[1] * uOut[0];
      const turnSign = cross2 >= 0 ? 1 : -1;
      const center: [number, number] = [
        pIn[0] + -uIn[1] * turnSign * rEff,
        pIn[1] + uIn[0] * turnSign * rEff,
      ];
      const t0 = Math.atan2(pIn[1] - center[1], pIn[0] - center[0]);
      corners.push({
        pIn,
        pOut,
        center,
        radius: rEff,
        t0,
        sweep: turnSign * turnAngle,
      });
    }

    // Start at midpoint of first trimmed straight segment so seam t0===t1 is G1 collinear!
    const edgeStart = (i: number): [number, number] => corners[i]?.pOut ?? pts[i];
    const edgeEnd = (i: number): [number, number] => corners[(i + 1) % n]?.pIn ?? pts[(i + 1) % n];
    const a0 = edgeStart(0);
    const b0 = edgeEnd(0);
    const mid0: [number, number] = [(a0[0] + b0[0]) * 0.5, (a0[1] + b0[1]) * 0.5];

    const spans: QuadSpan[] = [];
    let firstTan = pushLineSpan(plane, spans, mid0, b0);
    for (let step = 1; step <= n; step++) {
      const idx = step % n;
      const c = corners[idx];
      if (c) {
        const tArc = pushArcSpans(plane, spans, c.center, c.radius, c.t0, c.sweep);
        if (!firstTan && tArc) firstTan = tArc;
      }
      if (step < n) {
        const tLine = pushLineSpan(plane, spans, edgeStart(idx), edgeEnd(idx));
        if (!firstTan && tLine) firstTan = tLine;
      } else {
        const tLine = pushLineSpan(plane, spans, a0, mid0);
        if (!firstTan && tLine) firstTan = tLine;
      }
    }
    return assembleQuadNurbs(spans, firstTan);
  }

  // Exact sharp corners starting at midpoint of edge 0 so seam t0===t1 is G1 smooth!
  const mid0: [number, number] = [(pts[0][0] + pts[1][0]) * 0.5, (pts[0][1] + pts[1][1]) * 0.5];
  const spans: QuadSpan[] = [];
  let firstTan = pushLineSpan(plane, spans, mid0, pts[1]);
  for (let i = 1; i < n; i++) {
    const tLine = pushLineSpan(plane, spans, pts[i], pts[(i + 1) % n]);
    if (!firstTan && tLine) firstTan = tLine;
  }
  const tClose = pushLineSpan(plane, spans, pts[0], mid0);
  if (!firstTan && tClose) firstTan = tClose;
  return assembleQuadNurbs(spans, firstTan);
}

function loopToNurbs3D(
  plane: SketchPlane,
  segments: readonly LoopSegment[],
  closed: boolean,
  endPt: readonly [Dim, Dim] | undefined,
  params: Readonly<Record<string, number>>,
  cornerBlendRadiusMm = 0,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  const n = segments.length;
  if (n < 1) return null;

  const pt2 = (p: readonly [Dim, Dim]): [number, number] => [
    dimNumber(p[0], params),
    dimNumber(p[1], params),
  ];

  // Single NURBS segment in open loop
  if (!closed && n === 1 && segments[0].kind === 'nurbs') {
    const seg = segments[0];
    const controlPoints = seg.controlPoints.map(cp => toWorld3(plane, pt2(cp)));
    if (controlPoints.length < 2) return null;
    return {
      path: {
        degree: seg.degree,
        knots: [...seg.knots],
        controlPoints,
        weights: [...(seg.weights ?? controlPoints.map(() => 1))],
      },
      startPoint: controlPoints[0],
      startTangent: startTangentFromControlPoints(controlPoints),
    };
  }

  // Closed single full-circle arc segment
  if (closed && n === 1 && segments[0].kind === 'arc') {
    const seg = segments[0];
    const a2 = pt2(seg.start);
    const c2 = pt2(seg.center);
    const r = Math.hypot(a2[0] - c2[0], a2[1] - c2[1]);
    return circleToNurbs3D(plane, c2, r);
  }

  // Closed all-line loop -> delegate to closedPolylineToNurbs3D (gets G1 midpoint seam + optional corner blend!)
  if (closed && segments.every(s => s.kind === 'line')) {
    return closedPolylineToNurbs3D(
      plane,
      segments.map(s => pt2(s.start)),
      cornerBlendRadiusMm,
    );
  }

  // Closed mixed line+arc loop (e.g., Slot / rounded rect / custom closed loop):
  // Rotate so we start at the midpoint of a straight line (or first arc) so seam t0===t1 is G1 smooth!
  if (closed) {
    const firstLineIdx = segments.findIndex(s => s.kind === 'line');
    const anchorIdx = firstLineIdx >= 0 ? firstLineIdx : 0;
    const spans: QuadSpan[] = [];
    let firstTan: V3 | null = null;

    const segEnd = (i: number): [number, number] => pt2(segments[(i + 1) % n].start);

    const anchorSeg = segments[anchorIdx];
    const anchorA = pt2(anchorSeg.start);
    const anchorB = segEnd(anchorIdx);

    if (anchorSeg.kind === 'line') {
      const mid: [number, number] = [(anchorA[0] + anchorB[0]) * 0.5, (anchorA[1] + anchorB[1]) * 0.5];
      firstTan = pushLineSpan(plane, spans, mid, anchorB);
      for (let step = 1; step < n; step++) {
        const idx = (anchorIdx + step) % n;
        const seg = segments[idx];
        const a2 = pt2(seg.start);
        const b2 = segEnd(idx);
        if (seg.kind === 'line') {
          const tLine = pushLineSpan(plane, spans, a2, b2);
          if (!firstTan && tLine) firstTan = tLine;
        } else if (seg.kind === 'arc') {
          const c2 = pt2(seg.center);
          const r = Math.hypot(a2[0] - c2[0], a2[1] - c2[1]);
          const t0 = Math.atan2(a2[1] - c2[1], a2[0] - c2[0]);
          const t1 = Math.atan2(b2[1] - c2[1], b2[0] - c2[0]);
          let sweep = seg.direction === 'ccw' ? t1 - t0 : t0 - t1;
          while (sweep <= 1e-12) sweep += 2 * Math.PI;
          while (sweep > 2 * Math.PI + 1e-12) sweep -= 2 * Math.PI;
          const tArc = pushArcSpans(plane, spans, c2, r, t0, seg.direction === 'cw' ? -sweep : sweep);
          if (!firstTan && tArc) firstTan = tArc;
        }
      }
      const tClose = pushLineSpan(plane, spans, anchorA, mid);
      if (!firstTan && tClose) firstTan = tClose;
      return assembleQuadNurbs(spans, firstTan);
    }

    // All-arc closed loop (e.g. 2-arc split circle or multi-arc closed loop)
    for (let step = 0; step < n; step++) {
      const idx = (anchorIdx + step) % n;
      const seg = segments[idx];
      const a2 = pt2(seg.start);
      const b2 = segEnd(idx);
      if (seg.kind === 'arc') {
        const c2 = pt2(seg.center);
        const r = Math.hypot(a2[0] - c2[0], a2[1] - c2[1]);
        const t0 = Math.atan2(a2[1] - c2[1], a2[0] - c2[0]);
        const t1 = Math.atan2(b2[1] - c2[1], b2[0] - c2[0]);
        let sweep = seg.direction === 'ccw' ? t1 - t0 : t0 - t1;
        while (sweep <= 1e-12) sweep += 2 * Math.PI;
        while (sweep > 2 * Math.PI + 1e-12) sweep -= 2 * Math.PI;
        const tArc = pushArcSpans(plane, spans, c2, r, t0, seg.direction === 'cw' ? -sweep : sweep);
        if (!firstTan && tArc) firstTan = tArc;
      } else if (seg.kind === 'line') {
        const tLine = pushLineSpan(plane, spans, a2, b2);
        if (!firstTan && tLine) firstTan = tLine;
      }
    }
    return assembleQuadNurbs(spans, firstTan);
  }

  // Open loop of line + arc segments
  const spans: QuadSpan[] = [];
  let firstTangent: V3 | null = null;

  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const a2 = pt2(seg.start);
    const rawEnd =
      i + 1 < n
        ? segments[i + 1].start
        : 'end' in seg && seg.end
          ? (seg.end as readonly [Dim, Dim])
          : endPt;
    if (!rawEnd) return null;
    const b2 = pt2(rawEnd);

    if (seg.kind === 'line') {
      const tLine = pushLineSpan(plane, spans, a2, b2);
      if (!firstTangent && tLine) firstTangent = tLine;
    } else if (seg.kind === 'arc') {
      const c2 = pt2(seg.center);
      const r = Math.hypot(a2[0] - c2[0], a2[1] - c2[1]);
      if (!(r > 1e-7)) continue;
      const t0 = Math.atan2(a2[1] - c2[1], a2[0] - c2[0]);
      const t1 = Math.atan2(b2[1] - c2[1], b2[0] - c2[0]);
      let sweep = seg.direction === 'ccw' ? t1 - t0 : t0 - t1;
      while (sweep <= 1e-12) sweep += 2 * Math.PI;
      while (sweep > 2 * Math.PI + 1e-12) sweep -= 2 * Math.PI;
      const tArc = pushArcSpans(plane, spans, c2, r, t0, seg.direction === 'cw' ? -sweep : sweep);
      if (!firstTangent && tArc) firstTangent = tArc;
    }
  }

  return assembleQuadNurbs(spans, firstTangent);
}

/**
 * Extracts an exact 3D NURBS path curve and perpendicular section plane at `t = 0` from ANY
 * open OR closed 2D sketch node (Line, Arc, Split Arc, Polyline, Bézier, Rectangle, Circle, Slot, Polygon — #143, #151).
 */
export function sketchNodeToSweepPath3D(
  doc: StudioDoc,
  sketchIndex: number,
  options?: { readonly cornerBlendRadiusMm?: number },
):
  | {
      readonly ok: true;
      readonly path: SweepNurbsPath3D;
      readonly startPlane: SketchPlane;
      readonly startPoint: V3;
      readonly startTangent: V3;
      readonly lengthApproxMm: number;
    }
  | { readonly ok: false; readonly reason: string } {
  const node = doc.nodes[sketchIndex];
  if (!isSweepPathSketchNode(node)) {
    return { ok: false, reason: srT('sketch.reason.sweepInvalidPath') };
  }

  const plane = resolveSketchPlaneForNode(doc, node);
  const params = doc.parameters ?? {};
  const cornerBlendRadiusMm = options?.cornerBlendRadiusMm ?? 0;

  if (node.profile === 'curve') {
    const first = node.curves[0];
    if (!first || first.controlPoints.length < 2) {
      return { ok: false, reason: srT('sketch.reason.sweepCurveEmpty') };
    }
    const controlPoints: V3[] = first.controlPoints.map(p => [
      dimNumber(p[0], params),
      dimNumber(p[1], params),
      dimNumber(p[2], params),
    ]);
    if (controlPoints.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2]))) {
      return { ok: false, reason: srT('sketch.reason.sweepCurveEmpty') };
    }
    const startPoint = controlPoints[0];
    const startTangent = startTangentFromControlPoints(controlPoints);
    const path: SweepNurbsPath3D = {
      degree: first.degree,
      knots: [...first.knots],
      controlPoints,
      weights: [...first.weights],
    };
    return {
      ok: true,
      path,
      startPlane: buildPerpendicularPlane(startPoint, startTangent, plane.normal),
      startPoint,
      startTangent,
      lengthApproxMm: estimateControlPolylineLength(controlPoints),
    };
  }

  if (node.profile === 'rectangle') {
    const x0 = dimNumber(node.min[0], params);
    const y0 = dimNumber(node.min[1], params);
    const x1 = dimNumber(node.max[0], params);
    const y1 = dimNumber(node.max[1], params);
    const converted = closedPolylineToNurbs3D(
      plane,
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      cornerBlendRadiusMm,
    );
    if (!converted) {
      return { ok: false, reason: srT('sketch.reason.sweepRectZeroArea') };
    }
    return {
      ok: true,
      path: converted.path,
      startPlane: buildPerpendicularPlane(converted.startPoint, converted.startTangent, plane.normal),
      startPoint: converted.startPoint,
      startTangent: converted.startTangent,
      lengthApproxMm: estimateControlPolylineLength(converted.path.controlPoints),
    };
  }

  if (node.profile === 'circle') {
    const cx = dimNumber(node.center[0], params);
    const cy = dimNumber(node.center[1], params);
    const r = dimNumber(node.radius, params);
    const converted = circleToNurbs3D(plane, [cx, cy], r);
    if (!converted) {
      return { ok: false, reason: srT('sketch.reason.sweepCircleInvalidRadius') };
    }
    return {
      ok: true,
      path: converted.path,
      startPlane: buildPerpendicularPlane(converted.startPoint, converted.startTangent, plane.normal),
      startPoint: converted.startPoint,
      startTangent: converted.startTangent,
      lengthApproxMm: Math.round(2 * Math.PI * r * 100) / 100,
    };
  }

  if (node.profile === 'polygon') {
    const pts2: [number, number][] = node.points.map(p => [dimNumber(p[0], params), dimNumber(p[1], params)]);
    const isClosed = node.closed !== false;
    let converted: { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null;
    if (isClosed) {
      converted = closedPolylineToNurbs3D(plane, pts2, cornerBlendRadiusMm);
    } else {
      const spans: QuadSpan[] = [];
      let firstTan: V3 | null = null;
      for (let i = 0; i < pts2.length - 1; i++) {
        const tLine = pushLineSpan(plane, spans, pts2[i], pts2[i + 1]);
        if (!firstTan && tLine) firstTan = tLine;
      }
      converted = assembleQuadNurbs(spans, firstTan);
    }
    if (!converted) {
      return { ok: false, reason: srT('sketch.reason.sweepPolygonConvertFailed') };
    }
    return {
      ok: true,
      path: converted.path,
      startPlane: buildPerpendicularPlane(converted.startPoint, converted.startTangent, plane.normal),
      startPoint: converted.startPoint,
      startTangent: converted.startTangent,
      lengthApproxMm: estimateControlPolylineLength(converted.path.controlPoints),
    };
  }

  if (node.profile === 'loop') {
    const loopNode = node as Extract<SketchNode, { profile: 'loop' }> & {
      readonly end?: readonly [Dim, Dim];
    };
    const isClosed = loopNode.closed !== false;
    const converted = loopToNurbs3D(plane, loopNode.segments, isClosed, loopNode.end, params, cornerBlendRadiusMm);
    if (!converted) {
      return { ok: false, reason: srT('sketch.reason.sweepLoopConvertFailed') };
    }
    return {
      ok: true,
      path: converted.path,
      startPlane: buildPerpendicularPlane(converted.startPoint, converted.startTangent, plane.normal),
      startPoint: converted.startPoint,
      startTangent: converted.startTangent,
      lengthApproxMm: estimateControlPolylineLength(converted.path.controlPoints),
    };
  }

  if (node.profile === 'equation-curve') {
    try {
      const input =
        node.mode === 'parametric'
          ? {
              mode: 'parametric' as const,
              xExpr: node.xExpr,
              yExpr: node.yExpr,
              tMin: dimNumber(node.tMin, params),
              tMax: dimNumber(node.tMax, params),
              ...(node.rangeUnit !== undefined ? { rangeUnit: node.rangeUnit } : {}),
              ...(node.samples !== undefined ? { samples: node.samples } : {}),
            }
          : {
              mode: 'explicit' as const,
              yExpr: node.yExpr,
              xMin: dimNumber(node.xMin, params),
              xMax: dimNumber(node.xMax, params),
              ...(node.rangeUnit !== undefined ? { rangeUnit: node.rangeUnit } : {}),
              ...(node.samples !== undefined ? { samples: node.samples } : {}),
            };
      const nurbs = equationCurveToNurbs3D(input, params, `eq_path_${sketchIndex}`, p => toWorld3(plane, p));
      const controlPoints: V3[] = nurbs.controlPoints.map(p => [p[0], p[1], p[2]]);
      const startPoint = controlPoints[0];
      const startTangent = startTangentFromControlPoints(controlPoints);
      return {
        ok: true,
        path: {
          degree: nurbs.degree,
          knots: [...nurbs.knots],
          controlPoints,
          weights: [...nurbs.weights],
        },
        startPlane: buildPerpendicularPlane(startPoint, startTangent, plane.normal),
        startPoint,
        startTangent,
        lengthApproxMm: estimateControlPolylineLength(controlPoints),
      };
    } catch {
      return { ok: false, reason: srT('sketch.reason.sweepEquationCurveFailed') };
    }
  }

  return { ok: false, reason: srT('sketch.reason.sweepUnsupportedPathType') };
}

function clonePlane(plane: SketchPlane): SketchPlane {
  return {
    origin: [plane.origin[0], plane.origin[1], plane.origin[2]],
    normal: [plane.normal[0], plane.normal[1], plane.normal[2]],
    xAxis: [plane.xAxis[0], plane.xAxis[1], plane.xAxis[2]],
  };
}

function cloneEmbeddedPath(data: EmbeddedSweepPathData): EmbeddedSweepPathData {
  return {
    plane: clonePlane(data.plane),
    shapes: JSON.parse(JSON.stringify(data.shapes)) as SketchShape[],
  };
}

export function snapshotEmbeddedPathFromNode(doc: StudioDoc, node: SketchNode): EmbeddedSweepPathData | null {
  try {
    const plane = resolveSketchPlaneForNode(doc, node);
    const reopened = sketchShapes(node, doc.parameters ?? {});
    const shapes: SketchShape[] = [
      ...(reopened.done ?? []),
      ...(reopened.shape ? [reopened.shape] : []),
    ].filter(sh => !sh.construction);
    if (shapes.length === 0) return null;
    return cloneEmbeddedPath({ plane, shapes });
  } catch {
    return null;
  }
}

/**
 * Finalizes any in-progress (`pending: true`) open polyline/arc/spline shapes with at least 2 points
 * when finishing a `'Draw sweep path'` sketch so `openProfileOf` never drops them and falls back to
 * `profileOf`'s closed-profile refusal (#1471).
 */
export function finalizeOpenSweepShapes(shapes: readonly SketchShape[]): SketchShape[] {
  return shapes
    .filter(sh => sh.construction || !isDegenerateSketchShape(sh))
    .map(sh => {
      if (!sh.construction && sh.kind === 'polygon' && !sh.closed && sh.pending && sh.points.length >= 2) {
        const copy = { ...sh };
        delete copy.pending;
        return copy;
      }
      return sh;
    });
}

function sketchShapesToVirtualNode(
  plane: SketchPlane,
  shapes: readonly SketchShape[],
  params: Readonly<Record<string, number>>,
): { readonly ok: true; readonly node: SketchNode } | { readonly ok: false; readonly reason: string } {
  const usable = finalizeOpenSweepShapes(shapes).filter(sh => !sh.construction);
  if (usable.length === 0) {
    return { ok: false, reason: srT('sketch.reason.sweepDrawPathFirst') };
  }
  const hasOpen = usable.some(
    sh =>
      (sh.kind === 'polygon' && !sh.closed && !sh.pending) ||
      sh.kind === 'bezier' ||
      (sh.kind === 'equation-curve' && (!sh.close || sh.close === 'none')),
  );
  const res = hasOpen
    ? openProfileOf([...usable], plane, params)
    : profileOf([...usable], params);
  if ('error' in res) {
    return { ok: false, reason: res.error };
  }
  return {
    ok: true,
    node: { ...res.node, plane: clonePlane(plane) } as SketchNode,
  };
}

function isClosedSweepSketchNode(node: SketchNode, params: Readonly<Record<string, number>> = {}): boolean {
  if (node.profile === 'circle') return true;
  if (node.profile === 'rectangle') {
    const w = Math.abs(dimNumber(node.max[0], params) - dimNumber(node.min[0], params));
    const h = Math.abs(dimNumber(node.max[1], params) - dimNumber(node.min[1], params));
    return w > 1e-5 && h > 1e-5;
  }
  if (node.profile === 'polygon') {
    if (node.closed === false || node.points.length < 3) return false;
    const pts2: [number, number][] = node.points.map(p => [dimNumber(p[0], params), dimNumber(p[1], params)]);
    return extractCollinearEndpoints2D(pts2) === null;
  }
  if (node.profile === 'loop') {
    if (node.closed === false) return false;
    if (node.segments.every(s => s.kind === 'line')) {
      const pts2: [number, number][] = node.segments.map(s => [dimNumber(s.start[0], params), dimNumber(s.start[1], params)]);
      return extractCollinearEndpoints2D(pts2) === null;
    }
    return true;
  }
  if (node.profile === 'equation-curve') return Boolean(node.close && node.close !== 'none');
  return false;
}

function periodicCubicToClamped3D(ctrlPts: readonly V3[]): SweepNurbsPath3D {
  const m = ctrlPts.length;
  const lerp3 = (a: V3, b: V3, t: number): V3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const beziers: [V3, V3, V3, V3][] = [];
  for (let i = 0; i < m; i++) {
    const p0 = ctrlPts[i % m];
    const p1 = ctrlPts[(i + 1) % m];
    const p2 = ctrlPts[(i + 2) % m];
    const p3 = ctrlPts[(i + 3) % m];
    const b1 = lerp3(p1, p2, 1 / 3);
    const b2 = lerp3(p1, p2, 2 / 3);
    const b0 = lerp3(lerp3(p0, p1, 2 / 3), b1, 0.5);
    const b3 = lerp3(b2, lerp3(p2, p3, 1 / 3), 0.5);
    beziers.push([b0, b1, b2, b3]);
  }
  const controlPoints: V3[] = [beziers[0][0]];
  const knots: number[] = [0, 0, 0, 0];
  for (let i = 0; i < m; i++) {
    controlPoints.push(beziers[i][1], beziers[i][2], beziers[i][3]);
    if (i < m - 1) knots.push(i + 1, i + 1, i + 1);
    else knots.push(m, m, m, m);
  }
  return {
    degree: 3,
    knots,
    controlPoints,
    weights: controlPoints.map(() => 1),
  };
}

function add3(a: readonly [number, number, number], s: number, b: readonly [number, number, number]): V3 {
  return [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
}

function sub3(a: readonly [number, number, number], b: readonly [number, number, number]): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function len3(v: readonly [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function buildExactCubicRail(
  basePath: SweepNurbsPath3D,
  node: SketchNode,
  plane: SketchPlane,
  params: Readonly<Record<string, number>>,
  isClosed: boolean,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } {
  const curve: Curve = {
    kind: 'curve',
    id: 'sweep_law_rail',
    degree: basePath.degree,
    knots: basePath.knots,
    controlPoints: basePath.controlPoints,
    weights: basePath.weights,
  };
  const [u0, u1] = curveDomain(curve);
  const sampleAt = (u: number): V3 => {
    const p = evaluateCurve(curve, u);
    return [p[0], p[1], p[2]];
  };

  if (isClosed) {
    let ctrlPts: V3[];
    if (node.profile === 'rectangle') {
      const x0 = dimNumber(node.min[0], params);
      const y0 = dimNumber(node.min[1], params);
      const x1 = dimNumber(node.max[0], params);
      const y1 = dimNumber(node.max[1], params);
      ctrlPts = [
        toWorld3(plane, [x1, y0]),
        toWorld3(plane, [x1, y1]),
        toWorld3(plane, [x0, y1]),
        toWorld3(plane, [x0, y0]),
      ];
    } else if (node.profile === 'circle') {
      const cx = dimNumber(node.center[0], params);
      const cy = dimNumber(node.center[1], params);
      const r = dimNumber(node.radius, params);
      const m = 6;
      const scaleR = r / ((4 + 2 * Math.cos((2 * Math.PI) / m)) / 6);
      ctrlPts = Array.from({ length: m }, (_, i) => {
        const ang = (i * 2 * Math.PI) / m;
        return toWorld3(plane, [cx + scaleR * Math.cos(ang), cy + scaleR * Math.sin(ang)]);
      });
    } else {
      const m = 6;
      ctrlPts = Array.from({ length: m }, (_, i) => sampleAt(u0 + ((u1 - u0) * i) / m));
    }
    const cubic = periodicCubicToClamped3D(ctrlPts);
    const startPoint = cubic.controlPoints[0];
    const startTangent = startTangentFromControlPoints(cubic.controlPoints);
    return { path: cubic, startPoint, startTangent };
  }

  // Open path: build a C1-smooth common-weight cubic rail with imperceptible 0.02 mm nonplanar micro-camber
  // so @barocss/cad's exact fitted open sweep admits sectionLaw (twist / scale) on 2D sketch paths (#153).
  const nNormal = norm3(plane.normal);
  const yAxis = cross3(nNormal, norm3(plane.xAxis));
  const MICRO_MM = 0.02;

  const pStart = sampleAt(u0);
  const pEnd = sampleAt(u1);
  const chordVec = sub3(pEnd, pStart);
  const chordLen = len3(chordVec);
  const pQuarter = sampleAt(u0 + (u1 - u0) * 0.25);
  const pMid = sampleAt(u0 + (u1 - u0) * 0.5);
  const pThreeQuarter = sampleAt(u0 + (u1 - u0) * 0.75);

  // Measure max deviation from straight chord
  let maxChordDev = 0;
  if (chordLen > 1e-6) {
    const uChord = norm3(chordVec);
    for (const pt of [pQuarter, pMid, pThreeQuarter]) {
      const rel = sub3(pt, pStart);
      const proj = dot3(rel, uChord);
      const perp = sub3(rel, add3([0, 0, 0], proj, uChord));
      maxChordDev = Math.max(maxChordDev, len3(perp));
    }
  }

  if (maxChordDev < 1e-3 && chordLen > 1e-4) {
    // Straight open line -> 1-span cubic with 0.02 mm nonplanar micro-camber
    const uChord = norm3(chordVec);
    const inPlanePerp = norm3(cross3(nNormal, uChord));
    const b0 = pStart;
    const b1 = add3(add3(add3(pStart, chordLen / 3, uChord), MICRO_MM, inPlanePerp), MICRO_MM, nNormal);
    const b2 = add3(add3(add3(pStart, (2 * chordLen) / 3, uChord), -MICRO_MM, inPlanePerp), MICRO_MM, nNormal);
    const b3 = pEnd;
    const cubic: SweepNurbsPath3D = {
      degree: 3,
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      controlPoints: [b0, b1, b2, b3],
      weights: [1, 1, 1, 1],
    };
    return { path: cubic, startPoint: b0, startTangent: norm3(sub3(b1, b0)) };
  }

  // Curved open path -> 2 C1-smooth cubic spans with exact matching interior velocity (b3 - b2 === b4 - b3)
  const epsU = (u1 - u0) * 1e-4;
  const t0 = norm3(sub3(sampleAt(u0 + epsU), pStart));
  const tMid = norm3(sub3(sampleAt(u0 + (u1 - u0) * 0.5 + epsU), sampleAt(u0 + (u1 - u0) * 0.5 - epsU)));
  const t1 = norm3(sub3(pEnd, sampleAt(u1 - epsU)));
  const l0 = len3(sub3(pMid, pStart));
  const l1 = len3(sub3(pEnd, pMid));
  const hMid = Math.min(l0, l1) * 0.36;

  // Check if path is already nonplanar
  const isPlanar = basePath.controlPoints.every(p => Math.abs(dot3(sub3(p, pStart), nNormal)) < 1e-3);
  const dZ = isPlanar ? MICRO_MM : 0;

  const b0 = pStart;
  const b1 = add3(add3(pStart, l0 * 0.36, t0), dZ, nNormal);
  // Exact C1 match at b3 = pMid: b3 - b2 = hMid*tMid - dZ*nNormal === b4 - b3!
  const b2 = add3(add3(pMid, -hMid, tMid), dZ, nNormal);
  const b3 = pMid;
  const b4 = add3(add3(pMid, hMid, tMid), -dZ, nNormal);
  const b5 = add3(add3(pEnd, -l1 * 0.36, t1), -dZ, nNormal);
  const b6 = pEnd;
  void yAxis;

  const cubic: SweepNurbsPath3D = {
    degree: 3,
    knots: [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2],
    controlPoints: [b0, b1, b2, b3, b4, b5, b6],
    weights: [1, 1, 1, 1, 1, 1, 1],
  };
  return { path: cubic, startPoint: b0, startTangent: norm3(sub3(b1, b0)) };
}

/** Checks whether requested Sweep own-properties (`twistDeg`, `scaleFactor`, `frameLawMode`) are supported by @barocss/cad. */
export function assessSweepLawCompatibility(input: {
  readonly isClosedPath: boolean;
  readonly profileKind: OpenPathProfileKind;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly wallMm: number;
  readonly twistDeg: number;
  readonly scaleFactor: number;
  readonly frameLawMode: SweepFrameLawMode;
  readonly existingSketchSquareSideMm?: number | null;
}): SweepLawCompatibilityResult {
  const twist = Number(input.twistDeg);
  const scale = Number(input.scaleFactor);
  const frameMode = input.frameLawMode;
  const hasTwist = Number.isFinite(twist) && Math.abs(twist) > 1e-6;
  const hasScale = Number.isFinite(scale) && Math.abs(scale - 1) > 1e-6;
  const hasFrame = frameMode !== 'auto';

  if (!Number.isFinite(twist) || Math.abs(twist) > 180) {
    return {
      ok: false,
      usesExactCubic: true,
      code: 'twist-range',
      reason: srT('sketch.reason.sweepTwistRange'),
    };
  }
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 5) {
    return {
      ok: false,
      usesExactCubic: true,
      code: 'scale-range',
      reason: srT('sketch.reason.sweepScaleRange'),
    };
  }
  if (!hasTwist && !hasScale && !hasFrame) {
    return { ok: true, usesExactCubic: false };
  }
  if (hasFrame && !input.isClosedPath) {
    return {
      ok: false,
      usesExactCubic: true,
      code: 'frame-needs-closed',
      reason: srT('sketch.reason.sweepFrameNeedsClosed'),
    };
  }
  const isSquareRect =
    input.profileKind === 'rectangle' &&
    Math.abs(input.widthMm - input.heightMm) <= 1e-4 &&
    input.widthMm >= 0.4;
  const isSquareExistingSketch =
    input.profileKind === 'existing-sketch' &&
    input.existingSketchSquareSideMm !== null &&
    input.existingSketchSquareSideMm !== undefined &&
    input.existingSketchSquareSideMm >= 0.4;
  if (!isSquareRect && !isSquareExistingSketch) {
    return {
      ok: false,
      usesExactCubic: true,
      code: 'law-needs-square',
      reason: srT('sketch.reason.sweepLawNeedsSquare'),
    };
  }
  return { ok: true, usesExactCubic: true };
}

export function buildSweepKernelLawFields(input: {
  readonly usesExactCubic: boolean;
  readonly twistDeg: number;
  readonly scaleFactor: number;
  readonly frameLawMode: SweepFrameLawMode;
}): {
  readonly mode?: 'exact';
  readonly sectionLaw?: { readonly twist: number; readonly scale: number };
  readonly frameLaw?: 'frenet' | 'binormal' | { readonly kind: 'fixed'; readonly direction: [number, number, number] };
} {
  if (!input.usesExactCubic) return {};
  const hasLaw = Math.abs(input.twistDeg) > 1e-6 || Math.abs(input.scaleFactor - 1) > 1e-6;
  const frameLaw =
    input.frameLawMode === 'frenet'
      ? ('frenet' as const)
      : input.frameLawMode === 'binormal'
        ? ('binormal' as const)
        : input.frameLawMode === 'fixed'
          ? ({ kind: 'fixed' as const, direction: [0, 0, 1] as [number, number, number] })
          : undefined;
  return {
    mode: 'exact',
    ...(hasLaw ? { sectionLaw: { twist: input.twistDeg, scale: input.scaleFactor } } : {}),
    ...(frameLaw ? { frameLaw } : {}),
  };
}

export function formatSweepBodyName(
  profileKind: OpenPathProfileKind,
  dims: { readonly diameterMm: number; readonly wallMm: number; readonly widthMm: number; readonly heightMm: number },
  explicitName?: string,
): string {
  if (explicitName) return explicitName;
  if (profileKind === 'circle') {
    return dims.wallMm > 0 ? `Pipe Ø${dims.diameterMm}×${dims.wallMm}` : `Pipe Ø${dims.diameterMm}`;
  }
  if (profileKind === 'rectangle') {
    return `Sweep ${dims.widthMm}×${dims.heightMm}`;
  }
  return studioT(loadStudioLocale(), 'body.name.customSweep');
}

export function withSweepBodyName(doc: StudioDoc, sweepNodeIndex: number, name: string): StudioDoc {
  const key = bodyKeyFor(doc.nodes, sweepNodeIndex, 'solid');
  return {
    ...doc,
    bodies: {
      ...(doc.bodies ?? {}),
      [key]: {
        ...(doc.bodies?.[key] ?? {}),
        name,
      },
    },
  };
}

/**
 * Extracts a 3D NURBS sweep path directly from live 2D `SketchShape[]` + `SketchPlane`
 * (zero `Sketch` node required in `doc.nodes` — #153 Scope 1).
 */
export function sketchShapesToSweepPath3D(
  plane: SketchPlane,
  shapes: readonly SketchShape[],
  params: Readonly<Record<string, number>> = {},
  options?: { readonly cornerBlendRadiusMm?: number; readonly exactCubic?: boolean },
):
  | {
      readonly ok: true;
      readonly path: SweepNurbsPath3D;
      readonly startPlane: SketchPlane;
      readonly startPoint: V3;
      readonly startTangent: V3;
      readonly lengthApproxMm: number;
      readonly isClosed: boolean;
    }
  | { readonly ok: false; readonly reason: string } {
  const virtual = sketchShapesToVirtualNode(plane, shapes, params);
  if (!virtual.ok) return virtual;
  const virtualDoc: StudioDoc = { ...emptyDoc(), parameters: { ...params }, nodes: [virtual.node] };
  const extracted = sketchNodeToSweepPath3D(virtualDoc, 0, options);
  if (!extracted.ok) return extracted;
  const isClosed = isClosedSweepSketchNode(virtual.node, params);
  if (options?.exactCubic) {
    const cubic = buildExactCubicRail(extracted.path, virtual.node, plane, params, isClosed);
    return {
      ok: true,
      path: cubic.path,
      startPlane: buildPerpendicularPlane(cubic.startPoint, cubic.startTangent, plane.normal),
      startPoint: cubic.startPoint,
      startTangent: cubic.startTangent,
      lengthApproxMm: extracted.lengthApproxMm,
      isClosed,
    };
  }
  return { ...extracted, isClosed };
}

/**
 * Non-destructively rounds every degree-2 straight-line corner of a 3D skeleton polyline with exact
 * analytic 3D planar tangent circular arcs (`applyFillet3DCornerToSkeleton`) for smooth G1 pipe elbows (#2007).
 * Leaves collinear corners and already-curved corners untouched and clamps per corner when legs are short.
 */
export function round3DSkeletonCorners(
  sketch: {
    readonly points: readonly (readonly [number, number, number])[];
    readonly segments: readonly (readonly [number, number])[];
    readonly curves?: Parameters<typeof skeletonPathToSweepCurve>[0]['curves'];
  },
  cornerRadiusMm: number,
): Parameters<typeof skeletonPathToSweepCurve>[0] {
  const r = Number(cornerRadiusMm);
  if (!Number.isFinite(r) || r <= 1e-4 || sketch.segments.length < 2) {
    return {
      points: sketch.points.map(p => [p[0], p[1], p[2]] as [number, number, number]),
      segments: sketch.segments.map(([a, b]) => [a, b] as [number, number]),
      ...(sketch.curves?.length ? { curves: sketch.curves } : {}),
    };
  }
  let working: Parameters<typeof skeletonPathToSweepCurve>[0] = {
    points: sketch.points.map(p => [p[0], p[1], p[2]] as [number, number, number]),
    segments: sketch.segments.map(([a, b]) => [a, b] as [number, number]),
    ...(sketch.curves?.length ? { curves: [...sketch.curves] } : {}),
  };
  const skipped = new Set<number>();
  const maxIterations = Math.min(128, sketch.points.length + 16);
  for (let iter = 0; iter < maxIterations; iter++) {
    const incident = new Map<number, { si: number; isLine: boolean }[]>();
    working.segments.forEach(([a, b], si) => {
      const isLine = !working.curves?.[si];
      const listA = incident.get(a) ?? [];
      listA.push({ si, isLine });
      incident.set(a, listA);
      const listB = incident.get(b) ?? [];
      listB.push({ si, isLine });
      incident.set(b, listB);
    });
    let targetVertex = -1;
    for (let vi = 0; vi < working.points.length; vi++) {
      if (skipped.has(vi)) continue;
      const inc = incident.get(vi);
      if (inc && inc.length === 2 && inc[0]!.isLine && inc[1]!.isLine) {
        targetVertex = vi;
        break;
      }
    }
    if (targetVertex < 0) break;
    const res = applyFillet3DCornerToSkeleton(working, targetVertex, r, { clampToMax: true });
    if (!res.ok) {
      skipped.add(targetVertex);
      continue;
    }
    working = {
      points: res.sketch.points.map(p => [p[0], p[1], p[2]] as [number, number, number]),
      segments: res.sketch.segments.map(([a, b]) => [a, b] as [number, number]),
      ...(res.sketch.curves?.length ? { curves: res.sketch.curves } : {}),
    };
  }
  return working;
}

function extractSweepPathForMeta(
  doc: StudioDoc,
  meta: Pick<OpenPathSweepMeta, 'pathSketch' | 'pathSkeleton' | 'embeddedPath'>,
  options?: { readonly cornerBlendRadiusMm?: number; readonly exactCubic?: boolean },
):
  | {
      readonly ok: true;
      readonly path: SweepNurbsPath3D;
      readonly startPlane: SketchPlane;
      readonly startPoint: V3;
      readonly startTangent: V3;
      readonly lengthApproxMm: number;
      readonly isClosed: boolean;
    }
  | { readonly ok: false; readonly reason: string } {
  if (meta.pathSkeleton !== null && meta.pathSkeleton !== undefined && meta.pathSkeleton >= 0) {
    const skelNode = doc.nodes[meta.pathSkeleton];
    if (skelNode?.kind === 'skeleton') {
      const params = doc.parameters ?? {};
      const pts: V3[] = skelNode.points.map(pt => [
        dimNumber(pt[0], params),
        dimNumber(pt[1], params),
        dimNumber(pt[2], params),
      ]);
      const roundedSkel = round3DSkeletonCorners(
        {
          points: pts,
          segments: skelNode.segments,
          ...(skelNode.curves?.length ? { curves: skelNode.curves } : {}),
        },
        options?.cornerBlendRadiusMm ?? 0,
      );
      const exported = skeletonPathToSweepCurve(roundedSkel);
      if (!exported.ok) return { ok: false, reason: exported.reason };
      const startPlane: SketchPlane = {
        origin: [...exported.startFrame.origin],
        normal: [...exported.startFrame.tangent],
        xAxis: [...exported.startFrame.xAxis],
      };
      return {
        ok: true,
        path: {
          degree: exported.path.degree,
          knots: [...exported.path.knots],
          controlPoints: exported.path.controlPoints.map(p => [p[0], p[1], p[2]] as V3),
          weights: [...(exported.path.weights ?? exported.path.controlPoints.map(() => 1))],
        },
        startPlane,
        startPoint: [...exported.startFrame.origin],
        startTangent: [...exported.startFrame.tangent],
        lengthApproxMm: exported.totalLengthMm,
        isClosed: exported.closed,
      };
    }
  }
  if (meta.pathSketch !== null && meta.pathSketch >= 0) {
    const node = doc.nodes[meta.pathSketch];
    if (node?.kind === 'sketch') {
      const base = sketchNodeToSweepPath3D(doc, meta.pathSketch, options);
      if (!base.ok) return base;
      const isClosed = isClosedSweepSketchNode(node, doc.parameters ?? {});
      if (options?.exactCubic) {
        const plane = resolveSketchPlaneForNode(doc, node);
        const cubic = buildExactCubicRail(base.path, node, plane, doc.parameters ?? {}, isClosed);
        return {
          ok: true,
          path: cubic.path,
          startPlane: buildPerpendicularPlane(cubic.startPoint, cubic.startTangent, plane.normal),
          startPoint: cubic.startPoint,
          startTangent: cubic.startTangent,
          lengthApproxMm: base.lengthApproxMm,
          isClosed,
        };
      }
      return { ...base, isClosed };
    }
  }
  if (meta.embeddedPath && meta.embeddedPath.shapes.length > 0) {
    return sketchShapesToSweepPath3D(
      meta.embeddedPath.plane,
      meta.embeddedPath.shapes,
      doc.parameters ?? {},
      options,
    );
  }
  return { ok: false, reason: srT('sketch.reason.sweepPathUnavailable') };
}

export function buildAutoSectionSketchNode(
  startPlane: SketchPlane,
  profileKind: 'circle' | 'rectangle',
  dims: { readonly diameterMm: number; readonly wallMm: number; readonly widthMm: number; readonly heightMm: number },
): { readonly ok: true; readonly node: SketchNode } | { readonly ok: false; readonly reason: string } {
  if (profileKind === 'circle') {
    const diameter = Number(dims.diameterMm);
    const wall = Number(dims.wallMm);
    if (!Number.isFinite(diameter) || diameter < 0.4) {
      return { ok: false, reason: srT('sketch.reason.sweepPipeMinDiameter') };
    }
    const rOut = Math.round((diameter * 0.5) * 1e6) / 1e6;
    if (Number.isFinite(wall) && wall > 0) {
      const rIn = Math.round((rOut - wall) * 1e6) / 1e6;
      if (!(rIn >= 0.2)) {
        return { ok: false, reason: srT('sketch.reason.sweepWallExceedsRadius', { wall, radius: rOut }) };
      }
      const hollowNode: SketchNode = {
        kind: 'sketch',
        profile: 'circle',
        center: [0, 0],
        radius: rOut,
        holes: [
          [
            { kind: 'arc', start: [rIn, 0], center: [0, 0], direction: 'cw' },
            { kind: 'arc', start: [-rIn, 0], center: [0, 0], direction: 'cw' },
          ],
        ],
        plane: startPlane,
      };
      return { ok: true, node: hollowNode };
    }
    const solidCircle: SketchNode = {
      kind: 'sketch',
      profile: 'circle',
      center: [0, 0],
      radius: rOut,
      plane: startPlane,
    };
    return { ok: true, node: solidCircle };
  }

  const width = Number(dims.widthMm);
  const height = Number(dims.heightMm);
  if (!Number.isFinite(width) || width < 0.4 || !Number.isFinite(height) || height < 0.4) {
    return { ok: false, reason: srT('sketch.reason.sweepRectMinSize') };
  }
  const hw = Math.round((width * 0.5) * 1e6) / 1e6;
  const hh = Math.round((height * 0.5) * 1e6) / 1e6;
  const rectNode: SketchNode = {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-hw, -hh],
    max: [hw, hh],
    plane: startPlane,
  };
  return { ok: true, node: rectNode };
}

export function cornerBlendForSweepSection(
  profileKind: OpenPathProfileKind,
  diameterMm: number,
  wallMm: number,
  explicitCornerRadiusMm?: number,
): number {
  if (explicitCornerRadiusMm !== undefined && Number.isFinite(explicitCornerRadiusMm)) {
    return Math.max(0, explicitCornerRadiusMm);
  }
  return profileKind === 'circle' && wallMm > 0 ? Math.max(0.5, diameterMm * 0.55) : 0;
}

export function buildSweepMadeRecord(meta: OpenPathSweepMeta) {
  return {
    command: OPEN_PATH_SWEEP_COMMAND_ID,
    nodes: 1,
    values: {
      pathSketch: meta.pathSketch,
      ...(meta.pathSkeleton !== undefined && meta.pathSkeleton !== null ? { pathSkeleton: meta.pathSkeleton } : {}),
      sectionSketch: meta.sectionSketch,
      ...(meta.internalSectionSketch !== undefined && meta.internalSectionSketch !== null
        ? { internalSectionSketch: meta.internalSectionSketch }
        : {}),
      profileKind: meta.profileKind,
      diameterMm: meta.diameterMm,
      wallMm: meta.wallMm,
      widthMm: meta.widthMm,
      heightMm: meta.heightMm,
      ...(meta.cornerRadiusMm !== undefined && Number.isFinite(meta.cornerRadiusMm)
        ? { cornerRadiusMm: Math.max(0, meta.cornerRadiusMm) }
        : {}),
      twistDeg: meta.twistDeg,
      scaleFactor: meta.scaleFactor,
      frameLawMode: meta.frameLawMode,
      ...(meta.embeddedPath ? { embeddedPath: cloneEmbeddedPath(meta.embeddedPath) } : {}),
    },
  };
}

/**
 * Standalone Embedded-Path Sweep / Pipe Document Builder (#153 Scope 1):
 * Creates ONLY the consumed internal `sectionSketch` (hidden from `SKETCHES`) + `sweep-curve`
 * storing `embeddedPath` directly (`pathSketch: null`), registered cleanly via `withNode` so
 * `doc.outputs` is always populated (`BODIES === 1`) and `SKETCHES` stays clutter-free!
 */
export function buildStandaloneSweepDocument(
  doc: StudioDoc,
  plane: SketchPlane,
  shapes: readonly SketchShape[],
  opts: OpenPathSweepOptions,
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly sweepNodeIndex: number; readonly sectionSketchIndex: number }
  | { readonly ok: false; readonly reason: string } {
  const diameterMm = opts.diameterMm ?? 8;
  const wallMm = opts.wallMm ?? 0;
  const widthMm = opts.widthMm ?? 8;
  const heightMm = opts.heightMm ?? 6;
  const twistDeg = opts.twistDeg ?? 0;
  const scaleFactor = opts.scaleFactor ?? 1;
  const frameLawMode: SweepFrameLawMode = opts.frameLawMode ?? 'auto';
  const cornerBlendRadiusMm = cornerBlendForSweepSection(opts.profileKind, diameterMm, wallMm, opts.cornerRadiusMm);

  const probe = sketchShapesToSweepPath3D(plane, shapes, doc.parameters ?? {}, { cornerBlendRadiusMm });
  if (!probe.ok) return probe;

  const existingSketchSquareSideMm =
    opts.profileKind === 'existing-sketch' && opts.existingProfileSketchIndex !== undefined
      ? measureSquareProfileSketch(doc.nodes[opts.existingProfileSketchIndex], doc.parameters ?? {})
      : null;
  const compat = assessSweepLawCompatibility({
    isClosedPath: probe.isClosed,
    profileKind: opts.profileKind,
    widthMm,
    heightMm,
    wallMm,
    twistDeg,
    scaleFactor,
    frameLawMode,
    existingSketchSquareSideMm,
  });
  if (!compat.ok) return { ok: false, reason: compat.reason ?? srT('sketch.reason.sweepUnsupportedLaw') };

  const extracted = compat.usesExactCubic
    ? sketchShapesToSweepPath3D(plane, shapes, doc.parameters ?? {}, { exactCubic: true })
    : probe;
  if (!extracted.ok) return extracted;

  let workingDoc = doc;
  let sectionSketchIndex: number;

  if (opts.profileKind === 'existing-sketch') {
    const picked = opts.existingProfileSketchIndex;
    if (picked === undefined || !isClosedProfileSketchNode(doc.nodes[picked])) {
      return { ok: false, reason: srT('sketch.reason.sweepChooseClosedProfile') };
    }
    sectionSketchIndex = picked;
  } else {
    const builtSection = buildAutoSectionSketchNode(extracted.startPlane, opts.profileKind, {
      diameterMm,
      wallMm,
      widthMm,
      heightMm,
    });
    if (!builtSection.ok) return builtSection;
    sectionSketchIndex = workingDoc.nodes.length;
    workingDoc = withNode(workingDoc, builtSection.node);
  }

  const sweepNodeIndex = workingDoc.nodes.length;
  const sweepName = formatSweepBodyName(opts.profileKind, { diameterMm, wallMm, widthMm, heightMm }, opts.name);
  const cleanShapes = shapes.filter(sh => !sh.construction);
  const meta: OpenPathSweepMeta = {
    pathSketch: null,
    sectionSketch: sectionSketchIndex,
    ...(opts.profileKind !== 'existing-sketch' ? { internalSectionSketch: sectionSketchIndex } : {}),
    profileKind: opts.profileKind,
    diameterMm,
    wallMm,
    widthMm,
    heightMm,
    ...(cornerBlendRadiusMm > 0 || opts.cornerRadiusMm !== undefined ? { cornerRadiusMm: cornerBlendRadiusMm } : {}),
    embeddedPath: cloneEmbeddedPath({ plane, shapes: cleanShapes }),
    twistDeg,
    scaleFactor,
    frameLawMode,
  };

  const lawFields = buildSweepKernelLawFields({
    usesExactCubic: compat.usesExactCubic,
    twistDeg,
    scaleFactor,
    frameLawMode,
  });

  const sweepNode: ModelNode = {
    kind: 'sweep-curve',
    sketch: sectionSketchIndex,
    name: sweepName,
    path: extracted.path,
    ...lawFields,
    made: buildSweepMadeRecord(meta),
  } as unknown as ModelNode;

  workingDoc = withNode(workingDoc, sweepNode);
  workingDoc = withSweepBodyName(workingDoc, sweepNodeIndex, sweepName);
  return {
    ok: true,
    nextDoc: workingDoc,
    sweepNodeIndex,
    sectionSketchIndex,
  };
}

/**
 * Path-preserving Pipe / Sweep builder (#410):
 * Saves the drawn path as an explicit SketchNode (`pathDoc`) before appending the section sketch
 * and linked `sweep-curve` (`nextDoc`), so pressing Undo after creating a Pipe removes ONLY the
 * 3D Pipe while preserving the original path sketch (and Redo cleanly restores the Pipe).
 * Falls back to `buildStandaloneSweepDocument` if the drawn shape cannot be serialized as a sketch.
 */
export function buildPathPreservingSweepDocument(
  doc: StudioDoc,
  plane: SketchPlane,
  shapes: readonly SketchShape[],
  opts: OpenPathSweepOptions,
):
  | {
      readonly ok: true;
      readonly pathDoc: StudioDoc | null;
      readonly nextDoc: StudioDoc;
      readonly sweepNodeIndex: number;
      readonly sectionSketchIndex: number;
    }
  | { readonly ok: false; readonly reason: string } {
  const finalizedShapes = finalizeOpenSweepShapes(shapes);
  const usable = finalizedShapes.filter(sh => !sh.construction);
  if (usable.length > 0) {
    const hasOpen = usable.some(sh => (sh.kind === 'polygon' && !sh.closed) || sh.kind === 'bezier' || sh.kind === 'equation-curve');
    const profileRes = hasOpen
      ? openProfileOf(usable, plane, doc.parameters ?? {})
      : profileOf(usable, doc.parameters ?? {});
    if (!('error' in profileRes)) {
      const placedPathNode: SketchNode = {
        ...profileRes.node,
        ...(isDefaultPlane(plane)
          ? {}
          : {
              plane: {
                origin: [...plane.origin] as [number, number, number],
                normal: [...plane.normal] as [number, number, number],
                xAxis: [...plane.xAxis] as [number, number, number],
              },
            }),
      };
      const pathSketchIndex = doc.nodes.length;
      const pathDoc = withNode(doc, placedPathNode);
      const linked = buildOpenPathSweepDocument(pathDoc, pathSketchIndex, opts);
      if (linked.ok) {
        return {
          ok: true,
          pathDoc,
          nextDoc: linked.nextDoc,
          sweepNodeIndex: linked.sweepNodeIndex,
          sectionSketchIndex: linked.sectionSketchIndex,
        };
      }
    }
  }
  const standalone = buildStandaloneSweepDocument(doc, plane, finalizedShapes, opts);
  if (!standalone.ok) return standalone;
  return {
    ok: true,
    pathDoc: null,
    nextDoc: standalone.nextDoc,
    sweepNodeIndex: standalone.sweepNodeIndex,
    sectionSketchIndex: standalone.sectionSketchIndex,
  };
}

/**
 * 1-Click 2D Sketch Path -> 3D Sweep / Pipe Document Builder (#143, #151, #153):
 * Uses `withNode` so `doc.outputs` is always populated (`BODIES === 1`), assigns clean body name,
 * and snapshots `embeddedPath` for optional 1-click Detach.
 */
export function buildOpenPathSweepDocument(
  doc: StudioDoc,
  pathSketchIndex: number,
  opts: OpenPathSweepOptions,
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly sweepNodeIndex: number; readonly sectionSketchIndex: number }
  | { readonly ok: false; readonly reason: string } {
  const diameterMm = opts.diameterMm ?? 8;
  const wallMm = opts.wallMm ?? 0;
  const widthMm = opts.widthMm ?? 8;
  const heightMm = opts.heightMm ?? 6;
  const twistDeg = opts.twistDeg ?? 0;
  const scaleFactor = opts.scaleFactor ?? 1;
  const frameLawMode: SweepFrameLawMode = opts.frameLawMode ?? 'auto';
  const cornerBlendRadiusMm = cornerBlendForSweepSection(opts.profileKind, diameterMm, wallMm, opts.cornerRadiusMm);

  const pathNode = doc.nodes[pathSketchIndex];
  if (!pathNode || pathNode.kind !== 'sketch') {
    return { ok: false, reason: srT('sketch.reason.sweepSelectValidPathFirst') };
  }
  const isClosed = isClosedSweepSketchNode(pathNode, doc.parameters ?? {});

  const existingSketchSquareSideMm =
    opts.profileKind === 'existing-sketch' && opts.existingProfileSketchIndex !== undefined
      ? measureSquareProfileSketch(doc.nodes[opts.existingProfileSketchIndex], doc.parameters ?? {})
      : null;
  const compat = assessSweepLawCompatibility({
    isClosedPath: isClosed,
    profileKind: opts.profileKind,
    widthMm,
    heightMm,
    wallMm,
    twistDeg,
    scaleFactor,
    frameLawMode,
    existingSketchSquareSideMm,
  });
  if (!compat.ok) return { ok: false, reason: compat.reason ?? srT('sketch.reason.sweepUnsupportedLaw') };

  const extracted = extractSweepPathForMeta(
    doc,
    { pathSketch: pathSketchIndex, embeddedPath: null },
    compat.usesExactCubic ? { exactCubic: true } : { cornerBlendRadiusMm },
  );
  if (!extracted.ok) return extracted;

  let workingDoc = doc;
  let sectionSketchIndex: number;

  if (opts.profileKind === 'existing-sketch') {
    const picked = opts.existingProfileSketchIndex;
    if (picked === undefined || !isClosedProfileSketchNode(doc.nodes[picked])) {
      return { ok: false, reason: srT('sketch.reason.sweepChooseClosedProfile') };
    }
    sectionSketchIndex = picked;
  } else {
    const builtSection = buildAutoSectionSketchNode(extracted.startPlane, opts.profileKind, {
      diameterMm,
      wallMm,
      widthMm,
      heightMm,
    });
    if (!builtSection.ok) return builtSection;
    sectionSketchIndex = workingDoc.nodes.length;
    workingDoc = withNode(workingDoc, builtSection.node);
  }

  const sweepNodeIndex = workingDoc.nodes.length;
  const sweepName = formatSweepBodyName(
    opts.profileKind,
    { diameterMm, wallMm, widthMm, heightMm },
    opts.name,
  );

  const meta: OpenPathSweepMeta = {
    pathSketch: pathSketchIndex,
    sectionSketch: sectionSketchIndex,
    ...(opts.profileKind !== 'existing-sketch' ? { internalSectionSketch: sectionSketchIndex } : {}),
    profileKind: opts.profileKind,
    diameterMm,
    wallMm,
    widthMm,
    heightMm,
    ...(cornerBlendRadiusMm > 0 || opts.cornerRadiusMm !== undefined ? { cornerRadiusMm: cornerBlendRadiusMm } : {}),
    embeddedPath: snapshotEmbeddedPathFromNode(doc, pathNode),
    twistDeg,
    scaleFactor,
    frameLawMode,
  };

  const lawFields = buildSweepKernelLawFields({
    usesExactCubic: compat.usesExactCubic,
    twistDeg,
    scaleFactor,
    frameLawMode,
  });

  const sweepNode: ModelNode = {
    kind: 'sweep-curve',
    sketch: sectionSketchIndex,
    name: sweepName,
    path: extracted.path,
    ...lawFields,
    made: buildSweepMadeRecord(meta),
  } as unknown as ModelNode;

  workingDoc = withNode(workingDoc, sweepNode);
  workingDoc = withSweepBodyName(workingDoc, sweepNodeIndex, sweepName);
  return {
    ok: true,
    nextDoc: workingDoc,
    sweepNodeIndex,
    sectionSketchIndex,
  };
}

/** Reads structured sweep metadata from a `sweep-curve` node (supports both linked & standalone embedded-path sweeps — #153). */
export function readOpenPathSweepMeta(node: ModelNode | undefined): OpenPathSweepMeta | null {
  if (!node || node.kind !== 'sweep-curve') return null;
  const made = (node as { readonly made?: { readonly command?: string; readonly values?: Record<string, unknown> } }).made;
  if (made?.command !== OPEN_PATH_SWEEP_COMMAND_ID || !made.values) return null;

  const rawPathSketch = made.values.pathSketch;
  const pathSketch =
    rawPathSketch === null || rawPathSketch === undefined
      ? null
      : Number.isInteger(Number(rawPathSketch)) && Number(rawPathSketch) >= 0
        ? Number(rawPathSketch)
        : null;

  const rawPathSkeleton = made.values.pathSkeleton;
  const pathSkeleton =
    rawPathSkeleton === null || rawPathSkeleton === undefined
      ? null
      : Number.isInteger(Number(rawPathSkeleton)) && Number(rawPathSkeleton) >= 0
        ? Number(rawPathSkeleton)
        : null;

  const rawEmbedded = made.values.embeddedPath as EmbeddedSweepPathData | null | undefined;
  const embeddedPath =
    rawEmbedded && typeof rawEmbedded === 'object' && rawEmbedded.plane && Array.isArray(rawEmbedded.shapes)
      ? rawEmbedded
      : null;

  if (pathSketch === null && pathSkeleton === null && !embeddedPath) return null;

  const sectionSketch = Number(made.values.sectionSketch ?? node.sketch);
  const rawKind = made.values.profileKind;
  const profileKind: OpenPathProfileKind =
    rawKind === 'rectangle' || rawKind === 'existing-sketch' ? rawKind : 'circle';
  const rawInternal = made.values.internalSectionSketch;
  const internalSectionSketch =
    rawInternal === null
      ? null
      : Number.isInteger(Number(rawInternal)) && Number(rawInternal) >= 0
        ? Number(rawInternal)
        : profileKind !== 'existing-sketch' && Number.isInteger(sectionSketch)
          ? sectionSketch
          : null;
  const rawFrame = made.values.frameLawMode;
  const frameLawMode: SweepFrameLawMode =
    rawFrame === 'frenet' || rawFrame === 'binormal' || rawFrame === 'fixed' ? rawFrame : 'auto';
  const twistDeg = Number.isFinite(Number(made.values.twistDeg)) ? Number(made.values.twistDeg) : 0;
  const scaleFactor =
    Number.isFinite(Number(made.values.scaleFactor)) && Number(made.values.scaleFactor) > 0
      ? Number(made.values.scaleFactor)
      : 1;

  const rawCornerRadius = made.values.cornerRadiusMm;
  const cornerRadiusMm =
    rawCornerRadius !== undefined && rawCornerRadius !== null && Number.isFinite(Number(rawCornerRadius))
      ? Math.max(0, Number(rawCornerRadius))
      : undefined;

  return {
    pathSketch,
    pathSkeleton,
    sectionSketch: Number.isInteger(sectionSketch) ? sectionSketch : node.sketch,
    ...(internalSectionSketch !== null ? { internalSectionSketch } : {}),
    profileKind,
    diameterMm: Number(made.values.diameterMm ?? 8),
    wallMm: Number(made.values.wallMm ?? 0),
    widthMm: Number(made.values.widthMm ?? 8),
    heightMm: Number(made.values.heightMm ?? 6),
    ...(cornerRadiusMm !== undefined ? { cornerRadiusMm } : {}),
    embeddedPath,
    twistDeg,
    scaleFactor,
    frameLawMode,
  };
}

/** Returns all `sweep-curve` features whose `pathSketch` links to `sketchIndex` (#151). */
export function findDependentOpenPathSweeps(
  doc: Pick<StudioDoc, 'nodes'>,
  sketchIndex: number,
): readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] {
  const dependents: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];
  doc.nodes.forEach((node, idx) => {
    const meta = readOpenPathSweepMeta(node);
    if (meta && meta.pathSketch === sketchIndex) {
      dependents.push({ sweepIndex: idx, meta });
    }
  });
  return dependents;
}

/** Returns all `sweep-curve` features whose `sectionSketch` links to `sketchIndex` (#153). */
export function findSweepsUsingSectionSketch(
  doc: Pick<StudioDoc, 'nodes'>,
  sketchIndex: number,
): readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] {
  const dependents: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];
  doc.nodes.forEach((node, idx) => {
    const meta = readOpenPathSweepMeta(node);
    if (meta && meta.sectionSketch === sketchIndex) {
      dependents.push({ sweepIndex: idx, meta });
    }
  });
  return dependents;
}

/** True when `sketchIndex` is currently linked as the path sketch of any 3D Sweep / Pipe (#151). */
export function isSweepPathSketch(doc: Pick<StudioDoc, 'nodes'>, sketchIndex: number | undefined): boolean {
  if (sketchIndex === undefined || sketchIndex < 0) return false;
  return findDependentOpenPathSweeps(doc, sketchIndex).length > 0;
}

/**
 * Ensures `dropStaleMade` NEVER strips `OPEN_PATH_SWEEP_COMMAND_ID` metadata off `sweep-curve`
 * nodes when either the path sketch, section sketch, or feature editor updates (#151, #153).
 */
export function preserveOpenPathSweepMade(
  beforeNodes: readonly ModelNode[],
  afterNodes: readonly ModelNode[],
): ModelNode[] {
  let changed = false;
  const out = afterNodes.map((node, idx) => {
    if (node.kind !== 'sweep-curve') return node;
    if (readOpenPathSweepMeta(node)) return node;
    const prevMeta = readOpenPathSweepMeta(beforeNodes[idx]);
    if (!prevMeta) return node;
    changed = true;
    return {
      ...node,
      made: buildSweepMadeRecord(prevMeta),
    } as unknown as ModelNode;
  });
  return changed ? out : [...afterNodes];
}

/**
 * Updates a standalone embedded-path Sweep IN-PLACE from edited 2D `plane` + `shapes` (#153 Scope 1):
 * Zero new `Sketch` nodes added to `SKETCHES`, preserves `outputs` (`BODIES === 1`) and sweep laws!
 */
export function updateEmbeddedPathSweep(
  doc: StudioDoc,
  sweepIndex: number,
  plane: SketchPlane,
  shapes: readonly SketchShape[],
): { readonly ok: true; readonly nextDoc: StudioDoc } | { readonly ok: false; readonly reason: string } {
  const sweepNode = doc.nodes[sweepIndex];
  const meta = readOpenPathSweepMeta(sweepNode);
  if (!sweepNode || sweepNode.kind !== 'sweep-curve' || !meta) {
    return { ok: false, reason: srT('sketch.reason.sweepNotEditable') };
  }

  const cornerBlendRadiusMm = cornerBlendForSweepSection(meta.profileKind, meta.diameterMm, meta.wallMm, meta.cornerRadiusMm);
  const probe = sketchShapesToSweepPath3D(plane, shapes, doc.parameters ?? {}, { cornerBlendRadiusMm });
  if (!probe.ok) return probe;

  // If existing frameLaw requires closed path and user swapped to open, auto-relax frameLaw to 'auto' cleanly
  const nextFrameLawMode: SweepFrameLawMode =
    meta.frameLawMode !== 'auto' && !probe.isClosed ? 'auto' : meta.frameLawMode;
  const existingSketchSquareSideMm =
    meta.profileKind === 'existing-sketch'
      ? measureSquareProfileSketch(doc.nodes[meta.sectionSketch], doc.parameters ?? {})
      : null;
  const compat = assessSweepLawCompatibility({
    isClosedPath: probe.isClosed,
    profileKind: meta.profileKind,
    widthMm: meta.widthMm,
    heightMm: meta.heightMm,
    wallMm: meta.wallMm,
    twistDeg: meta.twistDeg,
    scaleFactor: meta.scaleFactor,
    frameLawMode: nextFrameLawMode,
    existingSketchSquareSideMm,
  });

  const usesExact = compat.ok && compat.usesExactCubic;
  const extracted = usesExact
    ? sketchShapesToSweepPath3D(plane, shapes, doc.parameters ?? {}, { exactCubic: true })
    : probe;
  if (!extracted.ok) return extracted;

  const cleanShapes = shapes.filter(sh => !sh.construction);
  const nextMeta: OpenPathSweepMeta = {
    ...meta,
    pathSketch: null,
    embeddedPath: cloneEmbeddedPath({ plane, shapes: cleanShapes }),
    twistDeg: usesExact ? meta.twistDeg : 0,
    scaleFactor: usesExact ? meta.scaleFactor : 1,
    frameLawMode: usesExact ? nextFrameLawMode : 'auto',
  };

  const nextNodes = [...doc.nodes];
  if (meta.profileKind !== 'existing-sketch') {
    const secNode = nextNodes[meta.sectionSketch];
    if (secNode && secNode.kind === 'sketch') {
      nextNodes[meta.sectionSketch] = {
        ...secNode,
        plane: extracted.startPlane,
      };
    }
  }

  const lawFields = buildSweepKernelLawFields({
    usesExactCubic: usesExact,
    twistDeg: nextMeta.twistDeg,
    scaleFactor: nextMeta.scaleFactor,
    frameLawMode: nextMeta.frameLawMode,
  });

  const cleanedSweep: Record<string, unknown> = { ...sweepNode };
  delete cleanedSweep.mode;
  delete cleanedSweep.sectionLaw;
  delete cleanedSweep.frameLaw;

  nextNodes[sweepIndex] = {
    ...cleanedSweep,
    path: extracted.path,
    ...lawFields,
    made: buildSweepMadeRecord(nextMeta),
  } as unknown as ModelNode;

  const nextDoc = prefixDoc({ ...doc, nodes: nextNodes }, nextNodes.length);
  return { ok: true, nextDoc };
}

/**
 * 1-click Detach a linked-sketch Sweep into an independent standalone embedded-path Sweep (#153 Scope 1).
 */
export function detachSweepToEmbeddedPath(
  doc: StudioDoc,
  sweepIndex: number,
): { readonly ok: true; readonly nextDoc: StudioDoc } | { readonly ok: false; readonly reason: string } {
  const sweepNode = doc.nodes[sweepIndex];
  const meta = readOpenPathSweepMeta(sweepNode);
  if (!sweepNode || sweepNode.kind !== 'sweep-curve' || !meta) {
    return { ok: false, reason: srT('sketch.reason.sweepNotPathSweep') };
  }
  if (meta.pathSketch === null) {
    return { ok: true, nextDoc: prefixDoc(doc, doc.nodes.length) };
  }
  const pathNode = doc.nodes[meta.pathSketch];
  const snapshot =
    (pathNode?.kind === 'sketch' ? snapshotEmbeddedPathFromNode(doc, pathNode) : null) ??
    meta.embeddedPath ??
    null;
  if (!snapshot) {
    return { ok: false, reason: srT('sketch.reason.sweepSnapshotFailed') };
  }
  const nextMeta: OpenPathSweepMeta = {
    ...meta,
    pathSketch: null,
    embeddedPath: snapshot,
  };
  const nextNodes = doc.nodes.map((n, idx) =>
    idx === sweepIndex ? ({ ...n, made: buildSweepMadeRecord(nextMeta) } as unknown as ModelNode) : n,
  );
  return { ok: true, nextDoc: prefixDoc({ ...doc, nodes: nextNodes }, nextNodes.length) };
}

/**
 * Parametrically rebuilds all downstream `sweep-curve` solids whenever the user edits EITHER:
 * - their linked `pathSketch` (supporting open AND closed shapes, preserving `made` & `outputs`), OR
 * - their `sectionSketch` (custom cross-section edits via "Edit Section Sketch" — #153 Scope 3!).
 *
 * ALWAYS returns `prefixDoc(..., nodes.length)` when any sweep updates so `doc.outputs` is NEVER empty
 * (eliminates Scope 2 P0 `BODIES 0` bug on Straight-Line Finish & Ghost Toggle!).
 */
export function syncDependentOpenPathSweeps(
  doc: StudioDoc,
  editedSketchIndex: number,
  beforeNodes?: readonly ModelNode[],
): { readonly doc: StudioDoc; readonly updatedCount: number; readonly updatedSweepIndices: readonly number[]; readonly kind?: 'path' | 'section' } {
  const restoredNodes = beforeNodes ? preserveOpenPathSweepMade(beforeNodes, doc.nodes) : [...doc.nodes];
  const workingDoc: StudioDoc = beforeNodes ? { ...doc, nodes: restoredNodes } : doc;

  const pathDependents = findDependentOpenPathSweeps(workingDoc, editedSketchIndex);
  const sectionDependents = findSweepsUsingSectionSketch(workingDoc, editedSketchIndex);
  if (pathDependents.length === 0 && sectionDependents.length === 0) {
    return { doc: workingDoc, updatedCount: 0, updatedSweepIndices: [] };
  }

  const nextNodes = [...workingDoc.nodes];
  let updatedCount = 0;
  const updatedSweepIndices: number[] = [];

  for (const { sweepIndex, meta } of pathDependents) {
    const sweepNode = nextNodes[sweepIndex];
    if (!sweepNode || sweepNode.kind !== 'sweep-curve') continue;

    const editedNode = nextNodes[editedSketchIndex];
    const isClosed = editedNode?.kind === 'sketch' ? isClosedSweepSketchNode(editedNode) : false;
    const nextFrameLawMode: SweepFrameLawMode =
      meta.frameLawMode !== 'auto' && !isClosed ? 'auto' : meta.frameLawMode;
    const existingSketchSquareSideMm =
      meta.profileKind === 'existing-sketch'
        ? measureSquareProfileSketch(nextNodes[meta.sectionSketch], workingDoc.parameters ?? {})
        : null;
    const compat = assessSweepLawCompatibility({
      isClosedPath: isClosed,
      profileKind: meta.profileKind,
      widthMm: meta.widthMm,
      heightMm: meta.heightMm,
      wallMm: meta.wallMm,
      twistDeg: meta.twistDeg,
      scaleFactor: meta.scaleFactor,
      frameLawMode: nextFrameLawMode,
      existingSketchSquareSideMm,
    });
    const usesExact = compat.ok && compat.usesExactCubic;

    const cornerBlendRadiusMm = cornerBlendForSweepSection(meta.profileKind, meta.diameterMm, meta.wallMm, meta.cornerRadiusMm);
    const extracted = extractSweepPathForMeta(
      workingDoc,
      { pathSketch: editedSketchIndex, embeddedPath: meta.embeddedPath },
      usesExact ? { exactCubic: true } : { cornerBlendRadiusMm },
    );
    if (!extracted.ok) continue;

    if (meta.profileKind !== 'existing-sketch') {
      const secNode = nextNodes[meta.sectionSketch];
      if (secNode && secNode.kind === 'sketch') {
        nextNodes[meta.sectionSketch] = {
          ...secNode,
          plane: extracted.startPlane,
        };
      }
    }

    const updatedSnapshot =
      editedNode?.kind === 'sketch' ? snapshotEmbeddedPathFromNode(workingDoc, editedNode) : meta.embeddedPath;
    const nextMeta: OpenPathSweepMeta = {
      ...meta,
      embeddedPath: updatedSnapshot ?? meta.embeddedPath ?? null,
      twistDeg: usesExact ? meta.twistDeg : 0,
      scaleFactor: usesExact ? meta.scaleFactor : 1,
      frameLawMode: usesExact ? nextFrameLawMode : 'auto',
    };

    const lawFields = buildSweepKernelLawFields({
      usesExactCubic: usesExact,
      twistDeg: nextMeta.twistDeg,
      scaleFactor: nextMeta.scaleFactor,
      frameLawMode: nextMeta.frameLawMode,
    });
    const cleanedSweep: Record<string, unknown> = { ...sweepNode };
    delete cleanedSweep.mode;
    delete cleanedSweep.sectionLaw;
    delete cleanedSweep.frameLaw;

    nextNodes[sweepIndex] = {
      ...cleanedSweep,
      path: extracted.path,
      ...lawFields,
      made: buildSweepMadeRecord(nextMeta),
    } as unknown as ModelNode;
    updatedCount += 1;
    updatedSweepIndices.push(sweepIndex);
  }

  for (const { sweepIndex, meta } of sectionDependents) {
    if (updatedSweepIndices.includes(sweepIndex)) continue;
    const sweepNode = nextNodes[sweepIndex];
    if (!sweepNode || sweepNode.kind !== 'sweep-curve') continue;
    // Preserve sweep metadata permanently when custom section sketch is edited (#153 Scope 3)
    const secNode = nextNodes[editedSketchIndex];
    const nextProfileKind: OpenPathProfileKind =
      secNode?.kind === 'sketch' && secNode.profile !== 'circle' && secNode.profile !== 'rectangle'
        ? 'existing-sketch'
        : meta.profileKind;
    const nextMeta: OpenPathSweepMeta = {
      ...meta,
      profileKind: nextProfileKind,
    };
    const cleanedSweep: Record<string, unknown> = { ...sweepNode };
    if (nextProfileKind === 'existing-sketch') {
      delete cleanedSweep.mode;
      delete cleanedSweep.sectionLaw;
      delete cleanedSweep.frameLaw;
    }
    nextNodes[sweepIndex] = {
      ...cleanedSweep,
      made: buildSweepMadeRecord(
        nextProfileKind === 'existing-sketch'
          ? { ...nextMeta, twistDeg: 0, scaleFactor: 1, frameLawMode: 'auto' }
          : nextMeta,
      ),
    } as unknown as ModelNode;
    updatedCount += 1;
    updatedSweepIndices.push(sweepIndex);
  }

  if (updatedCount === 0) {
    return { doc: workingDoc, updatedCount: 0, updatedSweepIndices: [] };
  }

  const nextDoc = prefixDoc({ ...workingDoc, nodes: nextNodes }, nextNodes.length);
  return {
    doc: nextDoc,
    updatedCount,
    updatedSweepIndices,
    kind: pathDependents.length > 0 ? 'path' : 'section',
  };
}

/**
 * Live interactive section & sweep own-properties editing (`Ø` / `Wall` / `W × H` / `Existing Sketch` /
 * `Twist °` / `Scale` / `Frame Law`) on BOTH standalone embedded-path and linked-sketch Sweeps (#143, #151, #153).
 */
export function updateOpenPathSweepSection(
  doc: StudioDoc,
  sweepIndex: number,
  patch: OpenPathSweepSectionPatch,
): { readonly ok: true; readonly nextDoc: StudioDoc; readonly unchanged?: boolean } | { readonly ok: false; readonly reason: string } {
  const sweepNode = doc.nodes[sweepIndex];
  const meta = readOpenPathSweepMeta(sweepNode);
  if (!sweepNode || sweepNode.kind !== 'sweep-curve' || !meta) {
    return { ok: false, reason: srT('sketch.reason.sweepNotEditable') };
  }

  const nextKind: OpenPathProfileKind = patch.profileKind ?? meta.profileKind;
  const nextDims = {
    diameterMm: patch.diameterMm ?? meta.diameterMm,
    wallMm: patch.wallMm ?? meta.wallMm,
    widthMm: patch.widthMm ?? meta.widthMm,
    heightMm: patch.heightMm ?? meta.heightMm,
  };
  const nextTwistDeg = patch.twistDeg ?? meta.twistDeg;
  const nextScaleFactor = patch.scaleFactor ?? meta.scaleFactor;
  const nextFrameLawMode: SweepFrameLawMode = patch.frameLawMode ?? meta.frameLawMode;
  const prevCornerRadiusMm = meta.cornerRadiusMm ?? 0;
  const nextCornerRadiusMm =
    patch.cornerRadiusMm !== undefined && Number.isFinite(patch.cornerRadiusMm)
      ? Math.max(0, patch.cornerRadiusMm)
      : meta.cornerRadiusMm;
  const cornerBlendRadiusMm = cornerBlendForSweepSection(
    nextKind,
    nextDims.diameterMm,
    nextDims.wallMm,
    nextCornerRadiusMm,
  );

  const probe = extractSweepPathForMeta(doc, meta, { cornerBlendRadiusMm });
  if (!probe.ok) return probe;

  const pickedExistingIdx = nextKind === 'existing-sketch'
    ? (patch.existingProfileSketchIndex ?? meta.sectionSketch)
    : undefined;
  const existingSketchSquareSideMm =
    nextKind === 'existing-sketch' && pickedExistingIdx !== undefined
      ? measureSquareProfileSketch(doc.nodes[pickedExistingIdx], doc.parameters ?? {})
      : null;

  const compat = assessSweepLawCompatibility({
    isClosedPath: probe.isClosed,
    profileKind: nextKind,
    widthMm: nextDims.widthMm,
    heightMm: nextDims.heightMm,
    wallMm: nextDims.wallMm,
    twistDeg: nextTwistDeg,
    scaleFactor: nextScaleFactor,
    frameLawMode: nextFrameLawMode,
    existingSketchSquareSideMm,
  });
  if (!compat.ok) {
    return { ok: false, reason: compat.reason ?? srT('sketch.reason.sweepUnsupportedLaw') };
  }

  // Zero No-op Undo pollution (#1494): if every effective Sweep parameter is unchanged, skip committing a duplicate snapshot.
  const sameSectionSketch = nextKind !== 'existing-sketch' || pickedExistingIdx === meta.sectionSketch;
  const effectiveNextCornerRadiusMm = nextCornerRadiusMm ?? 0;
  if (
    nextKind === meta.profileKind &&
    sameSectionSketch &&
    Math.abs(nextDims.diameterMm - meta.diameterMm) <= 1e-6 &&
    Math.abs(nextDims.wallMm - meta.wallMm) <= 1e-6 &&
    Math.abs(nextDims.widthMm - meta.widthMm) <= 1e-6 &&
    Math.abs(nextDims.heightMm - meta.heightMm) <= 1e-6 &&
    Math.abs(effectiveNextCornerRadiusMm - prevCornerRadiusMm) <= 1e-6 &&
    Math.abs(nextTwistDeg - meta.twistDeg) <= 1e-6 &&
    Math.abs(nextScaleFactor - meta.scaleFactor) <= 1e-6 &&
    nextFrameLawMode === meta.frameLawMode
  ) {
    return { ok: true, nextDoc: doc, unchanged: true };
  }

  const extracted = compat.usesExactCubic
    ? extractSweepPathForMeta(doc, meta, { exactCubic: true })
    : probe;
  if (!extracted.ok) return extracted;

  const nextNodes = [...doc.nodes];
  let nextSectionSketch = meta.sectionSketch;
  const internalIdx =
    meta.internalSectionSketch !== undefined && meta.internalSectionSketch !== null
      ? meta.internalSectionSketch
      : meta.profileKind !== 'existing-sketch'
        ? meta.sectionSketch
        : null;

  if (nextKind === 'existing-sketch') {
    const picked = patch.existingProfileSketchIndex ?? meta.sectionSketch;
    if (picked === undefined || !isClosedProfileSketchNode(doc.nodes[picked])) {
      return { ok: false, reason: srT('sketch.reason.sweepChooseClosedProfile') };
    }
    nextSectionSketch = picked;
    // Suppress orphaned internal auto-generated section sketch so it never pollutes SKETCHES or Timeline (#1591).
    if (internalIdx !== null && internalIdx !== picked && nextNodes[internalIdx]?.kind === 'sketch') {
      nextNodes[internalIdx] = { ...nextNodes[internalIdx], suppressed: true };
    }
  } else {
    const builtSection = buildAutoSectionSketchNode(extracted.startPlane, nextKind, nextDims);
    if (!builtSection.ok) return builtSection;
    // Reuse dedicated internal section sketch (unsuppressing if previously switched to existing-sketch, #1591).
    const reuseIdx =
      internalIdx !== null && internalIdx < sweepIndex && nextNodes[internalIdx]?.kind === 'sketch'
        ? internalIdx
        : meta.profileKind !== 'existing-sketch' && meta.sectionSketch < sweepIndex && nextNodes[meta.sectionSketch]?.kind === 'sketch'
          ? meta.sectionSketch
          : null;
    if (reuseIdx !== null) {
      const existingSec = nextNodes[reuseIdx];
      nextNodes[reuseIdx] = {
        ...builtSection.node,
        ...(existingSec?.id ? { id: existingSec.id } : {}),
        suppressed: undefined,
      };
      nextSectionSketch = reuseIdx;
    } else {
      return { ok: false, reason: srT('sketch.reason.sweepSwitchSectionType') };
    }
  }

  const nextName = formatSweepBodyName(nextKind, nextDims);
  const nextMeta: OpenPathSweepMeta = {
    ...meta,
    sectionSketch: nextSectionSketch,
    ...(internalIdx !== null ? { internalSectionSketch: internalIdx } : {}),
    profileKind: nextKind,
    ...nextDims,
    ...(nextCornerRadiusMm !== undefined ? { cornerRadiusMm: nextCornerRadiusMm } : {}),
    twistDeg: nextTwistDeg,
    scaleFactor: nextScaleFactor,
    frameLawMode: nextFrameLawMode,
  };

  const lawFields = buildSweepKernelLawFields({
    usesExactCubic: compat.usesExactCubic,
    twistDeg: nextTwistDeg,
    scaleFactor: nextScaleFactor,
    frameLawMode: nextFrameLawMode,
  });

  const cleanedSweep: Record<string, unknown> = { ...sweepNode };
  delete cleanedSweep.mode;
  delete cleanedSweep.sectionLaw;
  delete cleanedSweep.frameLaw;

  nextNodes[sweepIndex] = {
    ...cleanedSweep,
    sketch: nextSectionSketch,
    name: nextName,
    path: extracted.path,
    ...lawFields,
    made: buildSweepMadeRecord(nextMeta),
  } as unknown as ModelNode;

  let nextDoc = prefixDoc({ ...doc, nodes: nextNodes }, nextNodes.length);
  nextDoc = withSweepBodyName(nextDoc, sweepIndex, nextName);
  return { ok: true, nextDoc };
}

export type SelectedOpenPathSweepTarget =
  | { readonly kind: 'live-edit'; readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }
  | { readonly kind: 'sketch-node'; readonly sketchIndex: number }
  | null;

/** Find all unsuppressed `sweep-curve` nodes whose `pathSkeleton` points to `skeletonIndex` (#296). */
export function findDependentOpenPathSweepsBySkeleton(
  doc: Pick<StudioDoc, 'nodes'>,
  skeletonIndex: number,
): readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] {
  const out: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!node || (node as { suppressed?: boolean }).suppressed) continue;
    const meta = readOpenPathSweepMeta(node);
    if (meta && meta.pathSkeleton === skeletonIndex) {
      out.push({ sweepIndex: i, meta });
    }
  }
  return out;
}

function extractUpstreamNodeRefs(node: ModelNode): number[] {
  const rec = node as unknown as Record<string, unknown>;
  const out: number[] = [];
  const pushRef = (val: unknown) => {
    if (typeof val === 'number' && Number.isInteger(val)) {
      out.push(val);
    } else if (val && typeof val === 'object' && 'node' in val && typeof (val as { node: unknown }).node === 'number') {
      out.push((val as { node: number }).node);
    }
  };
  pushRef(rec.parent);
  pushRef(rec.target);
  pushRef(rec.body);
  pushRef(rec.source);
  pushRef(rec.base);
  pushRef(rec.a);
  pushRef(rec.b);
  if (Array.isArray(rec.targets)) {
    for (const item of rec.targets) pushRef(item);
  }
  if (Array.isArray(rec.bodies)) {
    for (const item of rec.bodies) pushRef(item);
  }
  return out;
}

/**
 * Walk upstream body modifier ancestry (`move`, `transform`, `fillet`, `chamfer`, `shell`, `combine`, etc.)
 * from `startNodeIndex` to locate the originating `sweep-curve` with `OpenPathSweepMeta` (#296 / #809).
 */
export function resolveOriginatingOpenPathSweep(
  doc: Pick<StudioDoc, 'nodes'>,
  startNodeIndex: number,
): { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta } | null {
  const direct = readOpenPathSweepMeta(doc.nodes[startNodeIndex]);
  if (direct) return { sweepIndex: startNodeIndex, meta: direct };

  const visited = new Set<number>([startNodeIndex]);
  const queue: number[] = [startNodeIndex];
  const found: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = doc.nodes[cur];
    if (!node) continue;
    for (const refIdx of extractUpstreamNodeRefs(node)) {
      if (refIdx < 0 || refIdx >= doc.nodes.length || visited.has(refIdx)) continue;
      visited.add(refIdx);
      const upstream = doc.nodes[refIdx];
      if (!upstream || (upstream as { suppressed?: boolean }).suppressed) continue;
      const meta = readOpenPathSweepMeta(upstream);
      if (meta) {
        found.push({ sweepIndex: refIdx, meta });
      } else {
        queue.push(refIdx);
      }
    }
  }

  return found.length === 1 ? found[0]! : found.length > 1 ? found[0]! : null;
}

/**
 * Resolves the active `OpenPathSweepCard` target across ALL 4 selection entry points (#151, #153, #296):
 * 1. Viewport Body / Face / Edge / Vertex click ALWAYS takes precedence over stale `editNode` (#807),
 *    and walks upstream modifier ancestry (`move`/`fillet`/`shell`/etc.) to find the originating sweep (#809).
 * 2. History Tree Sketch selection (`selection.sketches[0]`) — linked sweep or standalone open path.
 * 3. History Tree / Feature Editor (`editNode !== null`, Sweep OR linked path/section sketch) when no
 *    conflicting viewport body is selected.
 */
export function resolveSelectedOpenPathSweepTarget(input: {
  readonly doc: Pick<StudioDoc, 'nodes'>;
  readonly bodies: readonly { readonly ref?: { readonly node?: number } }[];
  readonly editNode: number | null;
  readonly selection: {
    readonly bodies: readonly number[];
    readonly faces: readonly { readonly body: number }[];
    readonly edges: readonly { readonly body: number }[];
    readonly vertices?: readonly { readonly body: number }[];
    readonly sketches?: readonly number[];
  };
}): SelectedOpenPathSweepTarget {
  const { doc, bodies, editNode, selection } = input;

  // 1. Viewport Body, Face, Edge, or Vertex click ALWAYS beats stale `editNode` (#807 / #809).
  const bodyIdx =
    selection.bodies.length === 1
      ? selection.bodies[0]
      : selection.faces.length >= 1
        ? selection.faces[0].body
        : selection.edges.length >= 1
          ? selection.edges[0].body
          : selection.vertices && selection.vertices.length >= 1
            ? selection.vertices[0].body
            : undefined;
  if (bodyIdx !== undefined) {
    const nodeIdx = bodies[bodyIdx]?.ref?.node;
    if (nodeIdx !== undefined) {
      const origin = resolveOriginatingOpenPathSweep(doc, nodeIdx);
      if (origin) {
        return { kind: 'live-edit', sweepIndex: origin.sweepIndex, meta: origin.meta };
      }
    }
    // Concrete non-sweep body is selected in the viewport: NEVER fall back to a different body's stale `editNode`!
    return null;
  }

  // 2. History Tree Sketch selection (linked Sweep path sketch even if closed, OR standalone open path).
  // Do NOT let a stale open-path sketch selection hijack the inspector when editing a different
  // non-sweep feature (e.g. Extrude/Hole) in HistoryFeatureEditor (#1373).
  const singleSketchIdx = selection.sketches?.length === 1 ? selection.sketches[0] : undefined;
  const editingOtherNonSweepFeature =
    editNode !== null
    && editNode !== singleSketchIdx
    && doc.nodes[editNode]?.kind !== 'sweep-curve';
  if (singleSketchIdx !== undefined && !editingOtherNonSweepFeature) {
    const linked = findDependentOpenPathSweeps(doc, singleSketchIdx)[0];
    if (linked) {
      return { kind: 'live-edit', sweepIndex: linked.sweepIndex, meta: linked.meta };
    }
    if (isOpenPathSketchNode(doc.nodes[singleSketchIdx])) {
      return { kind: 'sketch-node', sketchIndex: singleSketchIdx };
    }
    return null;
  }

  // 3. Direct History Tree / Feature Editor selection (when no viewport body/sketch conflicts)
  if (editNode !== null) {
    const origin = resolveOriginatingOpenPathSweep(doc, editNode);
    if (origin) {
      return { kind: 'live-edit', sweepIndex: origin.sweepIndex, meta: origin.meta };
    }
    const linked = findDependentOpenPathSweeps(doc, editNode)[0]
      ?? findDependentOpenPathSweepsBySkeleton(doc, editNode)[0]
      ?? findSweepsUsingSectionSketch(doc, editNode)[0];
    if (linked) {
      return { kind: 'live-edit', sweepIndex: linked.sweepIndex, meta: linked.meta };
    }
  }

  return null;
}

/** True when the sweep's current path (linked sketch or embedded shapes) is a closed loop (#153). */
export function isSweepPathClosed(
  doc: StudioDoc,
  meta: Pick<OpenPathSweepMeta, 'pathSketch' | 'pathSkeleton' | 'embeddedPath'>,
): boolean {
  const res = extractSweepPathForMeta(doc, meta);
  return res.ok ? res.isClosed : false;
}
