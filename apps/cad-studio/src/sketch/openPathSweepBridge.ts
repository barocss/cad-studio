import { evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { equationCurveToNurbs3D } from '@barocss/cad';
import {
  dimNumber,
  type Dim,
  type LoopSegment,
  type ModelNode,
  type SketchNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { xyPlane, type SketchPlane, type SketchState } from '@barocss/cad-model/sketch';
import { getSketchShapes } from './sketch2dTransform';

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
  readonly existingProfileSketchIndex?: number;
  readonly name?: string;
}

export interface OpenPathSweepMeta {
  readonly pathSketch: number;
  readonly sectionSketch: number;
  readonly profileKind: OpenPathProfileKind;
  readonly diameterMm: number;
  readonly wallMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

export interface OpenPathSweepSectionPatch {
  readonly profileKind?: 'circle' | 'rectangle';
  readonly diameterMm?: number;
  readonly wallMm?: number;
  readonly widthMm?: number;
  readonly heightMm?: number;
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

/** True when `node` is an active closed 2D profile sketch usable as a Sweep cross-section. */
export function isClosedProfileSketchNode(node: ModelNode | undefined): node is SketchNode {
  if (!node || node.kind !== 'sketch' || node.suppressed) return false;
  if (node.profile === 'rectangle' || node.profile === 'circle' || node.profile === 'polygon') {
    if (node.profile === 'polygon' && node.closed === false) return false;
    return true;
  }
  if (node.profile === 'loop' && node.closed !== false && node.segments.length >= 1) return true;
  if (node.profile === 'equation-curve' && Boolean(node.close && node.close !== 'none')) return true;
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

/** Lists active closed profile sketches in `doc` that can be selected as a Sweep cross-section. */
export function listClosedProfileSketchOptions(
  doc: StudioDoc,
  excludeIndex?: number,
): readonly { readonly index: number; readonly label: string }[] {
  const out: { readonly index: number; readonly label: string }[] = [];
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
    out.push({ index, label: `Sketch ${index + 1} (${kindLabel})` });
  });
  return out;
}

function resolveSketchPlaneForNode(doc: StudioDoc, sk: SketchNode): SketchPlane {
  if (sk.planeRef !== undefined) {
    try {
      const evaluated = evaluateConstructionPlaneNode(doc, sk.planeRef);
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

function closedPolylineToNurbs3D(
  plane: SketchPlane,
  rawPoints: readonly (readonly [number, number])[],
  cornerBlendRadiusMm = 0,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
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
    return { ok: false, reason: 'Select a valid 2D sketch path (Line, Arc, Bézier, Rectangle, Circle, Slot, or Polygon).' };
  }

  const plane = resolveSketchPlaneForNode(doc, node);
  const params = doc.parameters ?? {};
  const cornerBlendRadiusMm = options?.cornerBlendRadiusMm ?? 0;

  if (node.profile === 'curve') {
    const first = node.curves[0];
    if (!first || first.controlPoints.length < 2) {
      return { ok: false, reason: 'Curve sketch has no valid curve geometry.' };
    }
    const controlPoints: V3[] = first.controlPoints.map(p => [
      dimNumber(p[0], params),
      dimNumber(p[1], params),
      dimNumber(p[2], params),
    ]);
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
      return { ok: false, reason: 'Rectangle sketch has zero area and cannot be used as a sweep path.' };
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
      return { ok: false, reason: 'Circle sketch has an invalid radius for a sweep path.' };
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
      return { ok: false, reason: 'Polygon sketch could not be converted to a 3D sweep path.' };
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
      return { ok: false, reason: 'Sketch loop could not be converted to a 3D sweep curve.' };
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
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  return { ok: false, reason: 'Unsupported sketch path type.' };
}

function buildAutoSectionSketchNode(
  startPlane: SketchPlane,
  profileKind: 'circle' | 'rectangle',
  dims: { readonly diameterMm: number; readonly wallMm: number; readonly widthMm: number; readonly heightMm: number },
): { readonly ok: true; readonly node: SketchNode } | { readonly ok: false; readonly reason: string } {
  if (profileKind === 'circle') {
    const diameter = Number(dims.diameterMm);
    const wall = Number(dims.wallMm);
    if (!Number.isFinite(diameter) || diameter < 0.4) {
      return { ok: false, reason: 'Pipe diameter must be at least 0.4 mm.' };
    }
    const rOut = Math.round((diameter * 0.5) * 1e6) / 1e6;
    if (Number.isFinite(wall) && wall > 0) {
      const rIn = Math.round((rOut - wall) * 1e6) / 1e6;
      if (!(rIn >= 0.2)) {
        return { ok: false, reason: `Wall thickness (${wall} mm) must be smaller than radius (${rOut} mm).` };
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
    return { ok: false, reason: 'Rectangle width and height must be at least 0.4 mm.' };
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

function cornerBlendForSweepSection(
  profileKind: OpenPathProfileKind,
  diameterMm: number,
  wallMm: number,
): number {
  return profileKind === 'circle' && wallMm > 0 ? Math.max(0.5, diameterMm * 0.55) : 0;
}

function buildSweepMadeRecord(meta: OpenPathSweepMeta) {
  return {
    command: OPEN_PATH_SWEEP_COMMAND_ID,
    nodes: 1,
    values: {
      pathSketch: meta.pathSketch,
      sectionSketch: meta.sectionSketch,
      profileKind: meta.profileKind,
      diameterMm: meta.diameterMm,
      wallMm: meta.wallMm,
      widthMm: meta.widthMm,
      heightMm: meta.heightMm,
    },
  };
}

/**
 * 1-Click 2D Sketch Path -> 3D Sweep / Pipe Document Builder (#143, #151):
 * Creates an auto-perpendicular circular (solid or hollow tube) or rectangular section sketch at
 * `t = 0` (or links an existing closed profile sketch) and appends a parametric `sweep-curve` feature.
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
  const cornerBlendRadiusMm = cornerBlendForSweepSection(opts.profileKind, diameterMm, wallMm);

  const extracted = sketchNodeToSweepPath3D(doc, pathSketchIndex, { cornerBlendRadiusMm });
  if (!extracted.ok) return extracted;

  const nextNodes = [...doc.nodes];
  let sectionSketchIndex: number;

  if (opts.profileKind === 'existing-sketch') {
    const picked = opts.existingProfileSketchIndex;
    if (picked === undefined || !isClosedProfileSketchNode(doc.nodes[picked])) {
      return { ok: false, reason: 'Choose an existing closed sketch as the sweep profile.' };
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
    sectionSketchIndex = nextNodes.length;
    nextNodes.push(builtSection.node);
  }

  const sweepNodeIndex = nextNodes.length;
  const sweepName =
    opts.name ??
    (opts.profileKind === 'circle'
      ? wallMm > 0
        ? `Pipe Ø${diameterMm}×${wallMm}`
        : `Pipe Ø${diameterMm}`
      : opts.profileKind === 'rectangle'
        ? `Sweep ${widthMm}×${heightMm}`
        : `Sweep Path ${pathSketchIndex + 1}`);

  const meta: OpenPathSweepMeta = {
    pathSketch: pathSketchIndex,
    sectionSketch: sectionSketchIndex,
    profileKind: opts.profileKind,
    diameterMm,
    wallMm,
    widthMm,
    heightMm,
  };

  const sweepNode: ModelNode = {
    kind: 'sweep-curve',
    sketch: sectionSketchIndex,
    name: sweepName,
    path: extracted.path,
    made: buildSweepMadeRecord(meta),
  } as ModelNode;

  nextNodes.push(sweepNode);
  return {
    ok: true,
    nextDoc: { ...doc, nodes: nextNodes },
    sweepNodeIndex,
    sectionSketchIndex,
  };
}

/** Reads structured open-path sweep metadata from a `sweep-curve` node created by this bridge. */
export function readOpenPathSweepMeta(node: ModelNode | undefined): OpenPathSweepMeta | null {
  if (!node || node.kind !== 'sweep-curve') return null;
  const made = (node as { readonly made?: { readonly command?: string; readonly values?: Record<string, unknown> } }).made;
  if (made?.command !== OPEN_PATH_SWEEP_COMMAND_ID || !made.values) return null;
  const pathSketch = Number(made.values.pathSketch);
  const sectionSketch = Number(made.values.sectionSketch ?? node.sketch);
  if (!Number.isInteger(pathSketch) || pathSketch < 0) return null;
  const rawKind = made.values.profileKind;
  const profileKind: OpenPathProfileKind =
    rawKind === 'rectangle' || rawKind === 'existing-sketch' ? rawKind : 'circle';
  return {
    pathSketch,
    sectionSketch: Number.isInteger(sectionSketch) ? sectionSketch : node.sketch,
    profileKind,
    diameterMm: Number(made.values.diameterMm ?? 8),
    wallMm: Number(made.values.wallMm ?? 0),
    widthMm: Number(made.values.widthMm ?? 8),
    heightMm: Number(made.values.heightMm ?? 6),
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

/** True when `sketchIndex` is currently linked as the path sketch of any 3D Sweep / Pipe (#151). */
export function isSweepPathSketch(doc: Pick<StudioDoc, 'nodes'>, sketchIndex: number | undefined): boolean {
  if (sketchIndex === undefined || sketchIndex < 0) return false;
  return findDependentOpenPathSweeps(doc, sketchIndex).length > 0;
}

/**
 * Ensures `dropStaleMade` NEVER strips `OPEN_PATH_SWEEP_COMMAND_ID` metadata off `sweep-curve`
 * nodes when either the path sketch, section sketch, or feature editor updates (#151 Scope 2).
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
    } as ModelNode;
  });
  return changed ? out : [...afterNodes];
}

/**
 * Parametrically rebuilds all downstream `sweep-curve` solids (and their auto-perpendicular
 * cross-section planes) whenever the user edits `editedSketchIndex` — supporting BOTH open
 * AND closed path shapes and preserving `made` metadata permanently (#143, #151).
 */
export function syncDependentOpenPathSweeps(
  doc: StudioDoc,
  editedSketchIndex: number,
  beforeNodes?: readonly ModelNode[],
): { readonly doc: StudioDoc; readonly updatedCount: number; readonly updatedSweepIndices: readonly number[] } {
  const restoredNodes = beforeNodes ? preserveOpenPathSweepMade(beforeNodes, doc.nodes) : [...doc.nodes];
  const workingDoc: StudioDoc = beforeNodes ? { ...doc, nodes: restoredNodes } : doc;

  const dependents = findDependentOpenPathSweeps(workingDoc, editedSketchIndex);
  if (dependents.length === 0) {
    return { doc: workingDoc, updatedCount: 0, updatedSweepIndices: [] };
  }

  const nextNodes = [...workingDoc.nodes];
  let updatedCount = 0;
  const updatedSweepIndices: number[] = [];

  for (const { sweepIndex, meta } of dependents) {
    const sweepNode = nextNodes[sweepIndex];
    if (!sweepNode || sweepNode.kind !== 'sweep-curve') continue;

    const cornerBlendRadiusMm = cornerBlendForSweepSection(meta.profileKind, meta.diameterMm, meta.wallMm);
    const extracted = sketchNodeToSweepPath3D(workingDoc, editedSketchIndex, { cornerBlendRadiusMm });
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

    nextNodes[sweepIndex] = {
      ...sweepNode,
      path: extracted.path,
      made: buildSweepMadeRecord(meta),
    } as ModelNode;
    updatedCount += 1;
    updatedSweepIndices.push(sweepIndex);
  }

  return {
    doc: updatedCount > 0 ? { ...workingDoc, nodes: nextNodes } : workingDoc,
    updatedCount,
    updatedSweepIndices,
  };
}

/**
 * Live interactive section parameter editing (`Ø` / `Wall` / `W × H` / switching `Circle <-> Rect`)
 * on an existing open/closed-path 3D Sweep / Pipe (#143, #151).
 */
export function updateOpenPathSweepSection(
  doc: StudioDoc,
  sweepIndex: number,
  patch: OpenPathSweepSectionPatch,
): { readonly ok: true; readonly nextDoc: StudioDoc } | { readonly ok: false; readonly reason: string } {
  const sweepNode = doc.nodes[sweepIndex];
  const meta = readOpenPathSweepMeta(sweepNode);
  if (!sweepNode || sweepNode.kind !== 'sweep-curve' || !meta) {
    return { ok: false, reason: 'Selected feature is not an open-path sweep.' };
  }
  if (meta.profileKind === 'existing-sketch' && !patch.profileKind) {
    return { ok: false, reason: 'Edit the linked profile sketch to resize this sweep.' };
  }

  const nextKind: 'circle' | 'rectangle' =
    patch.profileKind ?? (meta.profileKind === 'rectangle' ? 'rectangle' : 'circle');
  const nextDims = {
    diameterMm: patch.diameterMm ?? meta.diameterMm,
    wallMm: patch.wallMm ?? meta.wallMm,
    widthMm: patch.widthMm ?? meta.widthMm,
    heightMm: patch.heightMm ?? meta.heightMm,
  };
  const cornerBlendRadiusMm = cornerBlendForSweepSection(nextKind, nextDims.diameterMm, nextDims.wallMm);

  const extracted = sketchNodeToSweepPath3D(doc, meta.pathSketch, { cornerBlendRadiusMm });
  if (!extracted.ok) return extracted;

  const builtSection = buildAutoSectionSketchNode(extracted.startPlane, nextKind, nextDims);
  if (!builtSection.ok) return builtSection;

  const nextNodes = [...doc.nodes];
  nextNodes[meta.sectionSketch] = builtSection.node;
  const nextName =
    nextKind === 'circle'
      ? nextDims.wallMm > 0
        ? `Pipe Ø${nextDims.diameterMm}×${nextDims.wallMm}`
        : `Pipe Ø${nextDims.diameterMm}`
      : `Sweep ${nextDims.widthMm}×${nextDims.heightMm}`;

  nextNodes[sweepIndex] = {
    ...sweepNode,
    name: nextName,
    path: extracted.path,
    made: buildSweepMadeRecord({
      pathSketch: meta.pathSketch,
      sectionSketch: meta.sectionSketch,
      profileKind: nextKind,
      ...nextDims,
    }),
  } as ModelNode;

  return { ok: true, nextDoc: { ...doc, nodes: nextNodes } };
}

export type SelectedOpenPathSweepTarget =
  | { readonly kind: 'live-edit'; readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }
  | { readonly kind: 'sketch-node'; readonly sketchIndex: number }
  | null;

/**
 * Resolves the active `OpenPathSweepCard` target across ALL 4 selection entry points (#151 Scope 2):
 * 1. History Tree / Feature Editor (`editNode !== null`, Sweep OR linked path sketch)
 * 2. Viewport Body selection (`selection.bodies[0]`)
 * 3. Viewport Face / Edge / Vertex selection (`selection.faces[0]`, `selection.edges[0]`, `selection.vertices[0]`)
 * 4. History Tree Path Sketch selection (`selection.sketches[0]`) — even if swapped to a closed shape!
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

  // 1. Direct History Tree / Feature Editor selection
  if (editNode !== null) {
    const directMeta = readOpenPathSweepMeta(doc.nodes[editNode]);
    if (directMeta) {
      return { kind: 'live-edit', sweepIndex: editNode, meta: directMeta };
    }
    const linked = findDependentOpenPathSweeps(doc, editNode)[0];
    if (linked) {
      return { kind: 'live-edit', sweepIndex: linked.sweepIndex, meta: linked.meta };
    }
  }

  // 2 & 3. Viewport Body, Face, Edge, or Vertex click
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
      const meta = readOpenPathSweepMeta(doc.nodes[nodeIdx]);
      if (meta) {
        return { kind: 'live-edit', sweepIndex: nodeIdx, meta };
      }
    }
  }

  // 4. History Tree Sketch selection (linked Sweep path sketch even if closed, OR standalone open path)
  const singleSketchIdx = selection.sketches?.length === 1 ? selection.sketches[0] : undefined;
  if (singleSketchIdx !== undefined) {
    const linked = findDependentOpenPathSweeps(doc, singleSketchIdx)[0];
    if (linked) {
      return { kind: 'live-edit', sweepIndex: linked.sweepIndex, meta: linked.meta };
    }
    if (isOpenPathSketchNode(doc.nodes[singleSketchIdx])) {
      return { kind: 'sketch-node', sketchIndex: singleSketchIdx };
    }
  }

  return null;
}
