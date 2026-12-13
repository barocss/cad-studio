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
  if (node.profile === 'curve' && node.curves.length >= 1) return true;
  if (node.profile === 'equation-curve' && !node.close) return true;
  return false;
}

/** True when `node` is an active closed 2D profile sketch usable as a Sweep cross-section. */
export function isClosedProfileSketchNode(node: ModelNode | undefined): node is SketchNode {
  if (!node || node.kind !== 'sketch' || node.suppressed) return false;
  if (node.profile === 'rectangle' || node.profile === 'circle' || node.profile === 'polygon') return true;
  if (node.profile === 'loop' && node.closed !== false && node.segments.length >= 1) return true;
  if (node.profile === 'equation-curve' && node.close) return true;
  return false;
}

/** True when the live 2D `SketchState` contains at least one non-construction open path. */
export function hasOpenPathInSketchState(sketch: SketchState | null | undefined): boolean {
  if (!sketch || sketch.band) return false;
  const shapes = getSketchShapes(sketch);
  return shapes.some(sh => {
    if (sh.construction) return false;
    if (sh.kind === 'polygon' && !sh.closed && !sh.pending && sh.points.length >= 2) return true;
    if (sh.kind === 'bezier' && sh.poles.length >= 3) return true;
    if (sh.kind === 'equation-curve' && !sh.close) return true;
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

function openLoopToNurbs3D(
  plane: SketchPlane,
  segments: readonly LoopSegment[],
  endPt: readonly [Dim, Dim] | undefined,
  params: Readonly<Record<string, number>>,
): { readonly path: SweepNurbsPath3D; readonly startPoint: V3; readonly startTangent: V3 } | null {
  const n = segments.length;
  if (n < 1) return null;

  const pt2 = (p: readonly [Dim, Dim]): [number, number] => [
    dimNumber(p[0], params),
    dimNumber(p[1], params),
  ];

  // Single NURBS segment in open loop
  if (n === 1 && segments[0].kind === 'nurbs') {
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

  interface QuadSpan {
    readonly p0: V3;
    readonly p1: V3;
    readonly p2: V3;
    readonly w: number;
  }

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
      const A = toWorld3(plane, a2);
      const B = toWorld3(plane, b2);
      if (Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) <= 1e-7) continue;
      if (!firstTangent) firstTangent = norm3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
      spans.push({
        p0: A,
        p1: [(A[0] + B[0]) * 0.5, (A[1] + B[1]) * 0.5, (A[2] + B[2]) * 0.5],
        p2: B,
        w: 1,
      });
    } else if (seg.kind === 'arc') {
      const c2 = pt2(seg.center);
      const r = Math.hypot(a2[0] - c2[0], a2[1] - c2[1]);
      if (!(r > 1e-7)) continue;
      const t0 = Math.atan2(a2[1] - c2[1], a2[0] - c2[0]);
      const t1 = Math.atan2(b2[1] - c2[1], b2[0] - c2[0]);
      let sweep = seg.direction === 'ccw' ? t1 - t0 : t0 - t1;
      while (sweep <= 1e-12) sweep += 2 * Math.PI;
      while (sweep > 2 * Math.PI + 1e-12) sweep -= 2 * Math.PI;
      if (seg.direction === 'cw') sweep = -sweep;

      if (!firstTangent) {
        const dirSign = seg.direction === 'ccw' ? 1 : -1;
        const tan2: [number, number] = [-Math.sin(t0) * dirSign, Math.cos(t0) * dirSign];
        const aW = toWorld3(plane, a2);
        const aPlus = toWorld3(plane, [a2[0] + tan2[0], a2[1] + tan2[1]]);
        firstTangent = norm3([aPlus[0] - aW[0], aPlus[1] - aW[1], aPlus[2] - aW[2]]);
      }

      const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
      const d = sweep / count;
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
    }
  }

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

/**
 * Extracts an exact 3D NURBS path curve and perpendicular section plane at `t = 0` from an open 2D sketch node (#143).
 */
export function sketchNodeToSweepPath3D(
  doc: StudioDoc,
  sketchIndex: number,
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
  if (!isOpenPathSketchNode(node)) {
    return { ok: false, reason: 'Select an open 2D sketch path (Line, Arc, Pen, Pencil, or Bézier).' };
  }

  const plane = resolveSketchPlaneForNode(doc, node);
  const params = doc.parameters ?? {};

  if (node.profile === 'curve') {
    const first = node.curves[0];
    if (!first || first.controlPoints.length < 2) {
      return { ok: false, reason: 'Open curve sketch has no valid curve geometry.' };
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

  if (node.profile === 'loop') {
    const loopNode = node as Extract<SketchNode, { profile: 'loop' }> & {
      readonly end?: readonly [Dim, Dim];
    };
    const converted = openLoopToNurbs3D(plane, loopNode.segments, loopNode.end, params);
    if (!converted) {
      return { ok: false, reason: 'Open sketch path could not be converted to a 3D sweep curve.' };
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

  return { ok: false, reason: 'Unsupported open sketch path type.' };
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

/**
 * 1-Click Open 2D Sketch Path -> 3D Sweep / Pipe Document Builder (#143):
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
  const extracted = sketchNodeToSweepPath3D(doc, pathSketchIndex);
  if (!extracted.ok) return extracted;

  const diameterMm = opts.diameterMm ?? 8;
  const wallMm = opts.wallMm ?? 0;
  const widthMm = opts.widthMm ?? 8;
  const heightMm = opts.heightMm ?? 6;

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

  const sweepNode: ModelNode = {
    kind: 'sweep-curve',
    sketch: sectionSketchIndex,
    name: sweepName,
    path: extracted.path,
    made: {
      command: OPEN_PATH_SWEEP_COMMAND_ID,
      nodes: 1,
      values: {
        pathSketch: pathSketchIndex,
        sectionSketch: sectionSketchIndex,
        profileKind: opts.profileKind,
        diameterMm,
        wallMm,
        widthMm,
        heightMm,
      },
    },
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

/**
 * Parametrically rebuilds all downstream open-path `sweep-curve` solids (and their auto-perpendicular
 * cross-section planes) whenever the user edits `editedSketchIndex` (#143 Scope #3).
 */
export function syncDependentOpenPathSweeps(
  doc: StudioDoc,
  editedSketchIndex: number,
): { readonly doc: StudioDoc; readonly updatedCount: number } {
  const dependents: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];
  doc.nodes.forEach((node, idx) => {
    const meta = readOpenPathSweepMeta(node);
    if (meta && meta.pathSketch === editedSketchIndex) {
      dependents.push({ sweepIndex: idx, meta });
    }
  });
  if (dependents.length === 0) return { doc, updatedCount: 0 };

  const extracted = sketchNodeToSweepPath3D(doc, editedSketchIndex);
  if (!extracted.ok) return { doc, updatedCount: 0 };

  const nextNodes = [...doc.nodes];
  let updatedCount = 0;

  for (const { sweepIndex, meta } of dependents) {
    const sweepNode = nextNodes[sweepIndex];
    if (!sweepNode || sweepNode.kind !== 'sweep-curve') continue;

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
    };
    updatedCount += 1;
  }

  return {
    doc: updatedCount > 0 ? { ...doc, nodes: nextNodes } : doc,
    updatedCount,
  };
}

/**
 * Live interactive section parameter editing (`Ø` / `Wall` / `W × H` / switching `Circle <-> Rect`)
 * on an existing open-path 3D Sweep / Pipe (#143 Scope #3).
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

  const extracted = sketchNodeToSweepPath3D(doc, meta.pathSketch);
  if (!extracted.ok) return extracted;

  const nextKind: 'circle' | 'rectangle' =
    patch.profileKind ?? (meta.profileKind === 'rectangle' ? 'rectangle' : 'circle');
  const nextDims = {
    diameterMm: patch.diameterMm ?? meta.diameterMm,
    wallMm: patch.wallMm ?? meta.wallMm,
    widthMm: patch.widthMm ?? meta.widthMm,
    heightMm: patch.heightMm ?? meta.heightMm,
  };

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
    made: {
      command: OPEN_PATH_SWEEP_COMMAND_ID,
      nodes: 1,
      values: {
        pathSketch: meta.pathSketch,
        sectionSketch: meta.sectionSketch,
        profileKind: nextKind,
        ...nextDims,
      },
    },
  } as ModelNode;

  return { ok: true, nextDoc: { ...doc, nodes: nextNodes } };
}
