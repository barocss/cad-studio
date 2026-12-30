import {
  dimNumber,
  prefixDoc,
  withNode,
  type ModelNode,
  type SkeletonSegmentCurve,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  applyFillet3DCornerToSkeleton,
  bend3DSegmentToArc,
  bend3DSegmentToBezier,
  evaluate3DArc,
  evaluateCubicBezier3D,
  healDelete3DVertex,
  insertMidPathVertex3D,
  resolveSkeletonArc3D,
  skeletonPathToSweepCurve,
  type SketchPlane,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import {
  assessSweepLawCompatibility,
  buildAutoSectionSketchNode,
  buildSweepKernelLawFields,
  buildSweepMadeRecord,
  cornerBlendForSweepSection,
  formatSweepBodyName,
  isClosedProfileSketchNode,
  readOpenPathSweepMeta,
  round3DSkeletonCorners,
  snapshotEmbeddedPathFromNode,
  withSweepBodyName,
  type OpenPathSweepMeta,
  type OpenPathSweepOptions,
  type SweepFrameLawMode,
} from '../sketch/openPathSweepBridge';
import type { SkeletonDraft } from './skeletonTool';

/**
 * 3D Sketch Spatial Path & Curve Studio Bridge (#144):
 * Pure, framework-free 3D spatial curve operations & Sweep/Pipe integration backed 100% by
 * `@barocss/cad-model/sketch` (`v0.5.1` #3566 exact analytic 3D arcs, 3D cubic Béziers,
 * 3D tangent corner fillets, mid-path subdivision, heal-delete, and NURBS sweep export).
 */

type SkeletonNode = Extract<ModelNode, { kind: 'skeleton' }>;
type BoundConstraint3D = NonNullable<SkeletonNode['constraints']>[number];
type V3 = [number, number, number];

export type Bend3DTargetKind = 'arc' | 'cubic-bezier';

export interface SegmentHit3D {
  readonly segment: number;
  readonly t: number;
  readonly point: V3;
  readonly screenX: number;
  readonly screenY: number;
  readonly distancePx: number;
}

const EPS = 1e-6;

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function toWorld3(plane: SketchPlane, p: readonly [number, number]): V3 {
  const y = cross3(plane.normal, plane.xAxis);
  return [
    plane.origin[0] + plane.xAxis[0] * p[0] + y[0] * p[1],
    plane.origin[1] + plane.xAxis[1] * p[0] + y[1] * p[1],
    plane.origin[2] + plane.xAxis[2] * p[0] + y[2] * p[1],
  ];
}

function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function cloneCurve(c: SkeletonSegmentCurve | null | undefined): SkeletonSegmentCurve | null {
  if (!c || c.kind === 'line') return null;
  if (c.kind === 'arc') {
    return {
      kind: 'arc',
      ...(c.mid ? { mid: [c.mid[0], c.mid[1], c.mid[2]] as [number, number, number] } : {}),
      ...(c.normal ? { normal: [c.normal[0], c.normal[1], c.normal[2]] as [number, number, number] } : {}),
      ...(c.center ? { center: [c.center[0], c.center[1], c.center[2]] as [number, number, number] } : {}),
      ...(c.radius !== undefined ? { radius: c.radius } : {}),
      ...(c.sweep !== undefined ? { sweep: c.sweep } : {}),
    };
  }
  return {
    kind: 'cubic-bezier',
    c1: [c.c1[0], c.c1[1], c.c1[2]],
    c2: [c.c2[0], c.c2[1], c.c2[2]],
    ...(c.tangentSymmetry ? { tangentSymmetry: c.tangentSymmetry } : {}),
  };
}

export function normalizeDraftCurves(
  segmentCount: number,
  curves?: readonly (SkeletonSegmentCurve | null)[] | null,
): (SkeletonSegmentCurve | null)[] | undefined {
  if (!curves || curves.length === 0) return undefined;
  const out: (SkeletonSegmentCurve | null)[] = Array.from({ length: segmentCount }, (_, i) =>
    cloneCurve(curves[i]),
  );
  return out.some(Boolean) ? out : undefined;
}

/** Sample any 3D skeleton segment (`line`, `arc`, or `cubic-bezier`) into an ordered polyline in 3D space for rendering/hit-testing. */
export function sampleSkeletonSegment3D(
  p0: V3,
  p1: V3,
  curve: SkeletonSegmentCurve | null | undefined,
  samples = 24,
): V3[] {
  if (!curve || curve.kind === 'line') {
    return [
      [p0[0], p0[1], p0[2]],
      [p1[0], p1[1], p1[2]],
    ];
  }
  const n = Math.max(8, samples);
  if (curve.kind === 'arc') {
    const arc = resolveSkeletonArc3D(p0, p1, curve);
    if (!arc) {
      return [
        [p0[0], p0[1], p0[2]],
        [p1[0], p1[1], p1[2]],
      ];
    }
    const pts: V3[] = [];
    for (let i = 0; i <= n; i++) {
      pts.push(evaluate3DArc(arc, i / n));
    }
    return pts;
  }
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    pts.push(evaluateCubicBezier3D(p0, curve.c1, curve.c2, p1, i / n));
  }
  return pts;
}

/** Evaluate a single point on any 3D skeleton segment at parameter `t ∈ [0, 1]`. */
export function evaluateSkeletonSegmentAt3D(
  p0: V3,
  p1: V3,
  curve: SkeletonSegmentCurve | null | undefined,
  t: number,
): V3 {
  const u = Math.max(0, Math.min(1, t));
  if (!curve || curve.kind === 'line') {
    return [
      p0[0] + (p1[0] - p0[0]) * u,
      p0[1] + (p1[1] - p0[1]) * u,
      p0[2] + (p1[2] - p0[2]) * u,
    ];
  }
  if (curve.kind === 'arc') {
    const arc = resolveSkeletonArc3D(p0, p1, curve);
    if (arc) return evaluate3DArc(arc, u);
  }
  if (curve.kind === 'cubic-bezier') {
    return evaluateCubicBezier3D(p0, curve.c1, curve.c2, p1, u);
  }
  return [
    p0[0] + (p1[0] - p0[0]) * u,
    p0[1] + (p1[1] - p0[1]) * u,
    p0[2] + (p1[2] - p0[2]) * u,
  ];
}

/** Curved screen-space hit-test across all straight, 3D arc, and 3D cubic Bézier segments in a draft. */
export function segmentHitTest3D(
  x: number,
  y: number,
  project: (p: V3) => readonly number[],
  draft: Pick<SkeletonDraft, 'points' | 'segments' | 'curves'>,
  px = 9,
): SegmentHit3D | null {
  let best: SegmentHit3D | null = null;
  let bestDist = px;
  for (let k = 0; k < draft.segments.length; k++) {
    const [i, j] = draft.segments[k];
    const p0 = draft.points[i];
    const p1 = draft.points[j];
    if (!p0 || !p1) continue;
    const curve = draft.curves?.[k] ?? null;
    const samples = sampleSkeletonSegment3D(p0, p1, curve, curve ? 24 : 1);
    const spanCount = samples.length - 1;
    for (let s = 0; s < spanCount; s++) {
      const a = project(samples[s]);
      const b = project(samples[s + 1]);
      if (!Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
        continue;
      }
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const lenSq = dx * dx + dy * dy;
      const localT = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lenSq)) : 0;
      const sx = a[0] + dx * localT;
      const sy = a[1] + dy * localT;
      const d = Math.hypot(x - sx, y - sy);
      if (d < bestDist) {
        bestDist = d;
        const globalT = Math.max(0.02, Math.min(0.98, (s + localT) / spanCount));
        const point = evaluateSkeletonSegmentAt3D(p0, p1, curve, globalT);
        const proj = project(point);
        best = {
          segment: k,
          t: globalT,
          point,
          screenX: Number.isFinite(proj[0]) ? proj[0] : sx,
          screenY: Number.isFinite(proj[1]) ? proj[1] : sy,
          distancePx: d,
        };
      }
    }
  }
  return best;
}

/** True when `vertexIndex` is a sharp degree-2 corner between two straight 3D segments eligible for 3D Corner Fillet. */
export function canFilletVertex3D(
  draft: Pick<SkeletonDraft, 'points' | 'segments' | 'curves'>,
  vertexIndex: number,
): boolean {
  if (vertexIndex < 0 || vertexIndex >= draft.points.length) return false;
  const incident: number[] = [];
  for (let k = 0; k < draft.segments.length; k++) {
    const [a, b] = draft.segments[k];
    if (a === vertexIndex || b === vertexIndex) incident.push(k);
  }
  if (incident.length !== 2) return false;
  const c0 = draft.curves?.[incident[0]];
  const c1 = draft.curves?.[incident[1]];
  if ((c0 && c0.kind !== 'line') || (c1 && c1.kind !== 'line')) return false;
  const [a0, b0] = draft.segments[incident[0]];
  const [a1, b1] = draft.segments[incident[1]];
  const prev = draft.points[a0 === vertexIndex ? b0 : a0];
  const corner = draft.points[vertexIndex];
  const next = draft.points[a1 === vertexIndex ? b1 : a1];
  if (!prev || !corner || !next) return false;
  const u: V3 = [prev[0] - corner[0], prev[1] - corner[1], prev[2] - corner[2]];
  const v: V3 = [next[0] - corner[0], next[1] - corner[1], next[2] - corner[2]];
  const lu = Math.hypot(u[0], u[1], u[2]);
  const lv = Math.hypot(v[0], v[1], v[2]);
  if (!(lu > EPS && lv > EPS)) return false;
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv);
  return Math.abs(cos) < 0.999;
}

function pruneConstraintsForPointBounds(
  constraints: readonly BoundConstraint3D[],
  pointCount: number,
  segmentCount: number,
  invalidPoint?: number,
): BoundConstraint3D[] {
  return constraints.filter(c => {
    switch (c.kind) {
      case 'fixed':
      case 'on-axis':
      case 'on-plane':
        return c.point >= 0 && c.point < pointCount && c.point !== invalidPoint;
      case 'coincident':
      case 'distance':
        return (
          c.a >= 0 &&
          c.a < pointCount &&
          c.b >= 0 &&
          c.b < pointCount &&
          c.a !== invalidPoint &&
          c.b !== invalidPoint
        );
      case 'length':
      case 'along':
        return c.segment >= 0 && c.segment < segmentCount;
      case 'parallel':
      case 'perpendicular':
      case 'angle':
        return c.a >= 0 && c.a < segmentCount && c.b >= 0 && c.b < segmentCount;
    }
  });
}

/** Apply an exact analytic 3D planar tangent circular arc fillet (`fillet3DCorner`) at a degree-2 corner vertex. */
export function filletDraftCorner3D(
  draft: SkeletonDraft,
  vertexIndex: number,
  radiusMm: number,
):
  | { readonly ok: true; readonly draft: SkeletonDraft; readonly arcSegmentIndex: number; readonly appliedRadiusMm: number }
  | { readonly ok: false; readonly reason: string } {
  const res = applyFillet3DCornerToSkeleton(
    {
      points: draft.points,
      segments: draft.segments,
      ...(draft.curves?.length ? { curves: draft.curves } : {}),
    },
    vertexIndex,
    radiusMm,
    { clampToMax: true },
  );
  if (!res.ok) return res;
  const points = res.sketch.points.map(p => [p[0], p[1], p[2]] as V3);
  const segments = res.sketch.segments.map(([a, b]) => [a, b] as [number, number]);
  const curves = normalizeDraftCurves(segments.length, res.sketch.curves);
  // Corner vertex was replaced by two tangent points; drop constraints that directly referenced the replaced corner or invalid segment indices.
  const constraints = pruneConstraintsForPointBounds(draft.constraints, points.length, segments.length, vertexIndex);
  return {
    ok: true,
    draft: { points, segments, ...(curves ? { curves } : {}), constraints },
    arcSegmentIndex: res.arcSegmentIndex,
    appliedRadiusMm: res.fillet.radius,
  };
}

/** Directly bend a 3D segment into an exact 3D circular arc or 3D cubic Bézier through `dragPoint`. */
export function bendDraftSegment3D(
  draft: SkeletonDraft,
  segmentIndex: number,
  dragPoint: V3,
  options?: {
    readonly targetKind?: Bend3DTargetKind;
    readonly planeNormal?: V3;
    readonly planeOrigin?: V3;
  },
): { readonly ok: true; readonly draft: SkeletonDraft; readonly curve: SkeletonSegmentCurve } | { readonly ok: false; readonly reason: string } {
  const seg = draft.segments[segmentIndex];
  if (!seg) return { ok: false, reason: 'Segment not found.' };
  const start = draft.points[seg[0]];
  const end = draft.points[seg[1]];
  if (!start || !end) return { ok: false, reason: 'Segment endpoints not found.' };

  const targetKind = options?.targetKind ?? 'arc';
  const workOpts = {
    ...(options?.planeNormal ? { planeNormal: options.planeNormal } : {}),
    ...(options?.planeOrigin ? { planeOrigin: options.planeOrigin } : {}),
  };
  const outcome =
    targetKind === 'cubic-bezier'
      ? bend3DSegmentToBezier(start, end, dragPoint, { ...workOpts, symmetric: true })
      : bend3DSegmentToArc(start, end, dragPoint, workOpts);
  if (!outcome.ok) return outcome;

  const nextCurves: (SkeletonSegmentCurve | null)[] = Array.from(
    { length: draft.segments.length },
    (_, i) => (i === segmentIndex ? (outcome.curve.kind === 'line' ? null : cloneCurve(outcome.curve)) : cloneCurve(draft.curves?.[i])),
  );
  const normalized = nextCurves.some(Boolean) ? nextCurves : undefined;
  return {
    ok: true,
    draft: {
      ...draft,
      ...(normalized ? { curves: normalized } : { curves: undefined }),
    },
    curve: outcome.curve,
  };
}

/** Move a 3D cubic Bézier tangent handle (`c1` or `c2`) directly in 3D space. */
export function updateBezierControlPoint3D(
  draft: SkeletonDraft,
  segmentIndex: number,
  handle: 'c1' | 'c2',
  targetPoint: V3,
): SkeletonDraft {
  const existing = draft.curves?.[segmentIndex];
  if (!existing || existing.kind !== 'cubic-bezier') return draft;
  const nextCurves: (SkeletonSegmentCurve | null)[] = Array.from(
    { length: draft.segments.length },
    (_, i) => {
      if (i !== segmentIndex) return cloneCurve(draft.curves?.[i]);
      return {
        kind: 'cubic-bezier',
        c1: handle === 'c1' ? [targetPoint[0], targetPoint[1], targetPoint[2]] : [existing.c1[0], existing.c1[1], existing.c1[2]],
        c2: handle === 'c2' ? [targetPoint[0], targetPoint[1], targetPoint[2]] : [existing.c2[0], existing.c2[1], existing.c2[2]],
        ...(existing.tangentSymmetry ? { tangentSymmetry: existing.tangentSymmetry } : {}),
      };
    },
  );
  return { ...draft, curves: nextCurves };
}

/** Insert a mid-path vertex along any straight, 3D arc, or 3D cubic Bézier segment at `t ∈ (0.01, 0.99)`. */
export function insertMidPointInDraft3D(
  draft: SkeletonDraft,
  segmentIndex: number,
  t: number,
):
  | { readonly ok: true; readonly draft: SkeletonDraft; readonly insertedVertexIndex: number; readonly point: V3 }
  | { readonly ok: false; readonly reason: string } {
  const res = insertMidPathVertex3D(
    {
      points: draft.points,
      segments: draft.segments,
      ...(draft.curves?.length ? { curves: draft.curves } : {}),
    },
    segmentIndex,
    t,
  );
  if (!res.ok) return res;
  const points = res.sketch.points.map(p => [p[0], p[1], p[2]] as V3);
  const segments = res.sketch.segments.map(([a, b]) => [a, b] as [number, number]);
  const curves = normalizeDraftCurves(segments.length, res.sketch.curves);
  // Drop segment-level constraints attached directly to the split segment so they don't over-constrain a half-span.
  const constraints = draft.constraints.filter(c => {
    if (c.kind === 'length' || c.kind === 'along') return c.segment !== segmentIndex;
    if (c.kind === 'parallel' || c.kind === 'perpendicular' || c.kind === 'angle') {
      return c.a !== segmentIndex && c.b !== segmentIndex;
    }
    return true;
  });
  return {
    ok: true,
    draft: { points, segments, ...(curves ? { curves } : {}), constraints },
    insertedVertexIndex: res.insertedVertexIndex,
    point: [res.point[0], res.point[1], res.point[2]],
  };
}

/** Heal-delete a 3D vertex (`⇧⌫`): trims endpoints or bridges degree-2 vertices with exact line/arc/G1 Bézier! */
export function healDeleteVertexInDraft3D(
  draft: SkeletonDraft,
  vertexIndex: number,
):
  | { readonly ok: true; readonly draft: SkeletonDraft; readonly healedKind: 'trimmed' | 'line' | 'arc' | 'cubic-bezier' }
  | { readonly ok: false; readonly reason: string } {
  const res = healDelete3DVertex(
    {
      points: draft.points,
      segments: draft.segments,
      ...(draft.curves?.length ? { curves: draft.curves } : {}),
    },
    vertexIndex,
  );
  if (!res.ok) return res;
  const points = res.sketch.points.map(p => [p[0], p[1], p[2]] as V3);
  const segments = res.sketch.segments.map(([a, b]) => [a, b] as [number, number]);
  const curves = normalizeDraftCurves(segments.length, res.sketch.curves);
  const constraints = pruneConstraintsForPointBounds(draft.constraints, points.length, segments.length, vertexIndex);
  return {
    ok: true,
    draft: { points, segments, ...(curves ? { curves } : {}), constraints },
    healedKind: res.healedKind,
  };
}

/**
 * Exact analytic conversion from 2D `SketchShape[]` on a `SketchPlane` to a 3D spatial `SkeletonNode`
 * (`points`, `segments`, `curves`), preserving exact circular arcs (`mid`) and cubic Béziers (`c1, c2`).
 */
export function sketchShapesToSkeleton3D(
  plane: SketchPlane,
  shapes: readonly SketchShape[],
):
  | { readonly ok: true; readonly points: V3[]; readonly segments: [number, number][]; readonly curves?: (SkeletonSegmentCurve | null)[] }
  | { readonly ok: false; readonly reason: string } {
  const solidShapes = shapes.filter(sh => !sh.construction);
  if (solidShapes.length === 0) {
    return { ok: false, reason: 'No solid 2D path geometry found to lift into 3D.' };
  }

  const points: V3[] = [];
  const segments: [number, number][] = [];
  const curves: (SkeletonSegmentCurve | null)[] = [];

  const addPoint = (p: V3): number => {
    for (let i = 0; i < points.length; i++) {
      if (dist3(points[i], p) <= 1e-4) return i;
    }
    points.push([p[0], p[1], p[2]]);
    return points.length - 1;
  };

  const addSeg = (a: V3, b: V3, curve: SkeletonSegmentCurve | null) => {
    const i = addPoint(a);
    const j = addPoint(b);
    if (i === j) return;
    segments.push([i, j]);
    curves.push(curve);
  };

  const arcMid2D = (a: readonly [number, number], b: readonly [number, number], bulge: number): [number, number] => {
    const mx = (a[0] + b[0]) * 0.5;
    const my = (a[1] + b[1]) * 0.5;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    // Perpendicular offset for bulge = tan(sweep / 4)
    return [mx + dy * bulge * 0.5, my - dx * bulge * 0.5];
  };

  const processPolygon = (
    pts2: readonly (readonly [number, number])[],
    closed: boolean,
    bulges?: readonly (number | undefined)[],
    beziers?: readonly ({ readonly cp1: readonly [number, number]; readonly cp2: readonly [number, number] } | null | undefined)[],
  ) => {
    const edgeCount = closed ? pts2.length : pts2.length - 1;
    for (let k = 0; k < edgeCount; k++) {
      const p0 = pts2[k];
      const p1 = pts2[(k + 1) % pts2.length];
      const w0 = toWorld3(plane, p0);
      const w1 = toWorld3(plane, p1);
      const bez = beziers?.[k];
      if (bez) {
        addSeg(w0, w1, {
          kind: 'cubic-bezier',
          c1: toWorld3(plane, bez.cp1),
          c2: toWorld3(plane, bez.cp2),
        });
        continue;
      }
      const bulge = bulges?.[k] ?? 0;
      if (Math.abs(bulge) > 1e-6) {
        const mid2 = arcMid2D(p0, p1, bulge);
        addSeg(w0, w1, { kind: 'arc', mid: toWorld3(plane, mid2) });
        continue;
      }
      addSeg(w0, w1, null);
    }
  };

  for (const sh of solidShapes) {
    if (sh.kind === 'polygon' && sh.points.length >= 2) {
      processPolygon(sh.points, sh.closed !== false, sh.bulges, sh.beziers);
    } else if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      const corners: [number, number][] = [
        [minX, minY],
        [maxX, minY],
        [maxX, maxY],
        [minX, maxY],
      ];
      processPolygon(corners, true);
    } else if (sh.kind === 'circle') {
      const [cx, cy] = sh.c;
      const r = sh.r;
      const pRight = toWorld3(plane, [cx + r, cy]);
      const pTop = toWorld3(plane, [cx, cy + r]);
      const pLeft = toWorld3(plane, [cx - r, cy]);
      const pBot = toWorld3(plane, [cx, cy - r]);
      addSeg(pRight, pLeft, { kind: 'arc', mid: pTop });
      addSeg(pLeft, pRight, { kind: 'arc', mid: pBot });
    } else if (sh.kind === 'slot') {
      const [ax, ay] = sh.a;
      const [bx, by] = sh.b;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len > EPS) {
        const nx = (-dy / len) * sh.r;
        const ny = (dx / len) * sh.r;
        const ux = (dx / len) * sh.r;
        const uy = (dy / len) * sh.r;
        const p0 = toWorld3(plane, [ax + nx, ay + ny]);
        const p1 = toWorld3(plane, [bx + nx, by + ny]);
        const p2 = toWorld3(plane, [bx - nx, by - ny]);
        const p3 = toWorld3(plane, [ax - nx, ay - ny]);
        addSeg(p0, p1, null);
        addSeg(p1, p2, { kind: 'arc', mid: toWorld3(plane, [bx + ux, by + uy]) });
        addSeg(p2, p3, null);
        addSeg(p3, p0, { kind: 'arc', mid: toWorld3(plane, [ax - ux, ay - uy]) });
      }
    } else if (sh.kind === 'bezier' && sh.poles.length >= 3) {
      const poles = sh.poles;
      if (poles.length === 3) {
        // Exact degree elevation from quadratic [p0, p1, p2] to cubic [p0, c1, c2, p2]
        const [p0, p1, p2] = poles;
        const c1: [number, number] = [p0[0] + (2 / 3) * (p1[0] - p0[0]), p0[1] + (2 / 3) * (p1[1] - p0[1])];
        const c2: [number, number] = [p2[0] + (2 / 3) * (p1[0] - p2[0]), p2[1] + (2 / 3) * (p1[1] - p2[1])];
        addSeg(toWorld3(plane, p0), toWorld3(plane, p2), {
          kind: 'cubic-bezier',
          c1: toWorld3(plane, c1),
          c2: toWorld3(plane, c2),
        });
      } else {
        addSeg(toWorld3(plane, poles[0]), toWorld3(plane, poles[3]), {
          kind: 'cubic-bezier',
          c1: toWorld3(plane, poles[1]),
          c2: toWorld3(plane, poles[2]),
        });
      }
    }
  }

  if (segments.length === 0) {
    return { ok: false, reason: 'Could not extract any 3D segments from the 2D path.' };
  }
  const normalizedCurves = curves.some(Boolean) ? curves : undefined;
  return { ok: true, points, segments, ...(normalizedCurves ? { curves: normalizedCurves } : {}) };
}

/** Resolve all `sweep-curve` nodes referencing `pathSkeleton === skeletonIndex`. */
export function findSweepsUsingSkeleton(
  doc: Pick<StudioDoc, 'nodes'>,
  skeletonIndex: number,
): readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] {
  const out: { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[] = [];
  doc.nodes.forEach((node, idx) => {
    const meta = readOpenPathSweepMeta(node);
    if (meta && meta.pathSkeleton === skeletonIndex) {
      out.push({ sweepIndex: idx, meta });
    }
  });
  return out;
}

/**
 * 1-Click 3D Sketch (`SkeletonNode`) → 3D Sweep / Pipe Document Builder (#144 Scope 3):
 * Uses `skeletonPathToSweepCurve` (`@barocss/cad-model/sketch` v0.5.1), creates perpendicular
 * circular (`Pipe Ø`) or rectangular (`Rect W×H`) section sketch on `startFrame`, links `pathSkeleton`,
 * and registers output via `withNode` (`BODIES += 1`)!
 */
export function build3DSkeletonSweepDocument(
  doc: StudioDoc,
  skeletonIndex: number,
  opts: OpenPathSweepOptions,
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly sweepNodeIndex: number; readonly sectionSketchIndex: number }
  | { readonly ok: false; readonly reason: string } {
  const skelNode = doc.nodes[skeletonIndex];
  if (!skelNode || skelNode.kind !== 'skeleton') {
    return { ok: false, reason: 'Select a valid 3D sketch path first.' };
  }
  const params = doc.parameters ?? {};
  const pts: V3[] = skelNode.points.map(pt => [
    dimNumber(pt[0], params),
    dimNumber(pt[1], params),
    dimNumber(pt[2], params),
  ]);
  const diameterMm = opts.diameterMm ?? 8;
  const wallMm = opts.wallMm ?? 0;
  const widthMm = opts.widthMm ?? 8;
  const heightMm = opts.heightMm ?? 6;
  const cornerRadiusMm = cornerBlendForSweepSection(
    opts.profileKind,
    diameterMm,
    wallMm,
    opts.cornerRadiusMm,
  );
  const twistDeg = opts.twistDeg ?? 0;
  const scaleFactor = opts.scaleFactor ?? 1;
  const frameLawMode: SweepFrameLawMode = opts.frameLawMode ?? 'auto';

  const roundedSkel = round3DSkeletonCorners(
    {
      points: pts,
      segments: skelNode.segments,
      ...(skelNode.curves?.length ? { curves: skelNode.curves } : {}),
    },
    cornerRadiusMm,
  );
  const exported = skeletonPathToSweepCurve(roundedSkel);
  if (!exported.ok) return { ok: false, reason: exported.reason };

  const compat = assessSweepLawCompatibility({
    isClosedPath: exported.closed,
    profileKind: opts.profileKind,
    widthMm,
    heightMm,
    wallMm,
    twistDeg,
    scaleFactor,
    frameLawMode,
  });
  if (!compat.ok) return { ok: false, reason: compat.reason ?? 'Unsupported sweep law configuration.' };

  const startPlane: SketchPlane = {
    origin: [...exported.startFrame.origin],
    normal: [...exported.startFrame.tangent],
    xAxis: [...exported.startFrame.xAxis],
  };

  let workingDoc = doc;
  let sectionSketchIndex: number;
  if (opts.profileKind === 'existing-sketch') {
    const picked = opts.existingProfileSketchIndex;
    if (picked === undefined || !isClosedProfileSketchNode(doc.nodes[picked])) {
      return { ok: false, reason: 'Choose an existing closed sketch as the sweep profile.' };
    }
    sectionSketchIndex = picked;
  } else {
    const builtSection = buildAutoSectionSketchNode(startPlane, opts.profileKind, {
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
  const meta: OpenPathSweepMeta = {
    pathSketch: null,
    pathSkeleton: skeletonIndex,
    sectionSketch: sectionSketchIndex,
    profileKind: opts.profileKind,
    diameterMm,
    wallMm,
    widthMm,
    heightMm,
    cornerRadiusMm,
    embeddedPath: null,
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
    path: {
      degree: exported.path.degree,
      knots: [...exported.path.knots],
      controlPoints: exported.path.controlPoints.map(p => [p[0], p[1], p[2]] as V3),
      weights: [...(exported.path.weights ?? exported.path.controlPoints.map(() => 1))],
    },
    ...lawFields,
    made: buildSweepMadeRecord(meta),
  } as unknown as ModelNode;

  workingDoc = withNode(workingDoc, sweepNode);
  workingDoc = withSweepBodyName(workingDoc, sweepNodeIndex, sweepName);
  return { ok: true, nextDoc: workingDoc, sweepNodeIndex, sectionSketchIndex };
}

/** Parametrically rebuild every 3D `sweep-curve` linked to `pathSkeleton === skeletonIndex` after editing a 3D Sketch. */
export function rebuildSweepsFromSkeleton(
  doc: StudioDoc,
  skeletonIndex: number,
): { readonly doc: StudioDoc; readonly updatedCount: number; readonly updatedSweepIndices: readonly number[] } {
  const dependents = findSweepsUsingSkeleton(doc, skeletonIndex);
  if (dependents.length === 0) return { doc, updatedCount: 0, updatedSweepIndices: [] };
  const skelNode = doc.nodes[skeletonIndex];
  if (!skelNode || skelNode.kind !== 'skeleton') return { doc, updatedCount: 0, updatedSweepIndices: [] };

  const params = doc.parameters ?? {};
  const pts: V3[] = skelNode.points.map(pt => [
    dimNumber(pt[0], params),
    dimNumber(pt[1], params),
    dimNumber(pt[2], params),
  ]);

  const nextNodes = [...doc.nodes];
  const updatedSweepIndices: number[] = [];

  for (const { sweepIndex, meta } of dependents) {
    const sweepNode = nextNodes[sweepIndex];
    if (!sweepNode || sweepNode.kind !== 'sweep-curve') continue;

    const cornerRadiusMm = cornerBlendForSweepSection(
      meta.profileKind,
      meta.diameterMm,
      meta.wallMm,
      meta.cornerRadiusMm,
    );
    const roundedSkel = round3DSkeletonCorners(
      {
        points: pts,
        segments: skelNode.segments,
        ...(skelNode.curves?.length ? { curves: skelNode.curves } : {}),
      },
      cornerRadiusMm,
    );
    const exported = skeletonPathToSweepCurve(roundedSkel);
    if (!exported.ok) continue;

    const startPlane: SketchPlane = {
      origin: [...exported.startFrame.origin],
      normal: [...exported.startFrame.tangent],
      xAxis: [...exported.startFrame.xAxis],
    };

    if (meta.profileKind !== 'existing-sketch') {
      const secNode = nextNodes[meta.sectionSketch];
      if (secNode && secNode.kind === 'sketch') {
        nextNodes[meta.sectionSketch] = { ...secNode, plane: startPlane };
      }
    }

    const nextFrameLawMode: SweepFrameLawMode =
      meta.frameLawMode !== 'auto' && !exported.closed ? 'auto' : meta.frameLawMode;
    const compat = assessSweepLawCompatibility({
      isClosedPath: exported.closed,
      profileKind: meta.profileKind,
      widthMm: meta.widthMm,
      heightMm: meta.heightMm,
      wallMm: meta.wallMm,
      twistDeg: meta.twistDeg,
      scaleFactor: meta.scaleFactor,
      frameLawMode: nextFrameLawMode,
    });
    const usesExact = compat.ok && compat.usesExactCubic;
    const nextMeta: OpenPathSweepMeta = {
      ...meta,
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
      path: {
        degree: exported.path.degree,
        knots: [...exported.path.knots],
        controlPoints: exported.path.controlPoints.map(p => [p[0], p[1], p[2]] as V3),
        weights: [...(exported.path.weights ?? exported.path.controlPoints.map(() => 1))],
      },
      ...lawFields,
      made: buildSweepMadeRecord(nextMeta),
    } as unknown as ModelNode;
    updatedSweepIndices.push(sweepIndex);
  }

  if (updatedSweepIndices.length === 0) return { doc, updatedCount: 0, updatedSweepIndices: [] };
  const nextDoc = prefixDoc({ ...doc, nodes: nextNodes }, nextNodes.length);
  return { doc: nextDoc, updatedCount: updatedSweepIndices.length, updatedSweepIndices };
}

/**
 * `Lift 2D Sweep Path to 3D` (`3D 패스로 전환` — #144):
 * Converts any 2D embedded or linked-sketch Sweep path into an exact 3D `SkeletonNode`
 * (preserving exact circular arcs & cubic Béziers in 3D space), links `pathSkeleton`,
 * and rebuilds the `sweep-curve` so the user can immediately drag vertices, bend segments,
 * and fillet corners in full 3D space!
 */
export function lift2DSweepPathTo3D(
  doc: StudioDoc,
  sweepIndex: number,
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly skeletonIndex: number; readonly sweepIndex: number }
  | { readonly ok: false; readonly reason: string } {
  const sweepNode = doc.nodes[sweepIndex];
  const meta = readOpenPathSweepMeta(sweepNode);
  if (!sweepNode || sweepNode.kind !== 'sweep-curve' || !meta) {
    return { ok: false, reason: 'Select a Sweep or Pipe feature first.' };
  }
  if (meta.pathSkeleton !== null && meta.pathSkeleton !== undefined && doc.nodes[meta.pathSkeleton]?.kind === 'skeleton') {
    return { ok: true, nextDoc: doc, skeletonIndex: meta.pathSkeleton, sweepIndex };
  }

  let source = meta.embeddedPath ?? null;
  if (!source && meta.pathSketch !== null && meta.pathSketch >= 0) {
    const skNode = doc.nodes[meta.pathSketch];
    if (skNode?.kind === 'sketch') {
      source = snapshotEmbeddedPathFromNode(doc, skNode);
    }
  }
  if (!source || source.shapes.length === 0) {
    return { ok: false, reason: 'This Sweep does not have an editable 2D path to lift into 3D.' };
  }

  const lifted = sketchShapesToSkeleton3D(source.plane, source.shapes);
  if (!lifted.ok) return lifted;

  const sweepLabel = (sweepNode as { readonly name?: string }).name ?? 'Sweep';
  const skeletonNode: SkeletonNode = {
    kind: 'skeleton',
    name: `${sweepLabel} 3D Path`,
    points: lifted.points.map(p => [p[0], p[1], p[2]]),
    segments: lifted.segments.map(([a, b]) => [a, b]),
    ...(lifted.curves?.length ? { curves: lifted.curves } : {}),
  };

  // Append the new 3D skeleton node (non-body node, so existing node indices & outputs stay intact!)
  const skeletonIndex = doc.nodes.length;
  const withSkel = withNode(doc, skeletonNode);
  const nextNodes = [...withSkel.nodes];
  const nextMeta: OpenPathSweepMeta = {
    ...meta,
    pathSketch: null,
    pathSkeleton: skeletonIndex,
    embeddedPath: null,
  };
  nextNodes[sweepIndex] = {
    ...nextNodes[sweepIndex],
    made: buildSweepMadeRecord(nextMeta),
  } as unknown as ModelNode;

  // Hide the detached 2D path sketch when no other active feature still references it
  // so lifting a 2D pipe path to 3D never leaves a stale Z=0 blue reference line ghost (#1572).
  if (meta.pathSketch !== null && meta.pathSketch >= 0 && meta.pathSketch < nextNodes.length) {
    const oldSketchIdx = meta.pathSketch;
    const oldSketchNode = nextNodes[oldSketchIdx];
    if (oldSketchNode?.kind === 'sketch' && !oldSketchNode.suppressed) {
      const stillReferenced = nextNodes.some((n, idx) => {
        if (idx === oldSketchIdx || idx === sweepIndex || n.suppressed) return false;
        const rec = n as unknown as Record<string, unknown>;
        if (rec.sketch === oldSketchIdx) return true;
        if (Array.isArray(rec.sketches) && rec.sketches.includes(oldSketchIdx)) return true;
        if (Array.isArray(rec.profiles) && rec.profiles.includes(oldSketchIdx)) return true;
        if (rec.pathSketch === oldSketchIdx) return true;
        const otherMeta = readOpenPathSweepMeta(n);
        if (otherMeta && (otherMeta.pathSketch === oldSketchIdx || otherMeta.sectionSketch === oldSketchIdx)) return true;
        return false;
      });
      if (!stillReferenced) {
        nextNodes[oldSketchIdx] = { ...oldSketchNode, suppressed: true };
      }
    }
  }

  const linkedDoc: StudioDoc = { ...withSkel, nodes: nextNodes };
  const rebuilt = rebuildSweepsFromSkeleton(linkedDoc, skeletonIndex);
  return {
    ok: true,
    nextDoc: rebuilt.doc,
    skeletonIndex,
    sweepIndex,
  };
}

export interface Direct3DSweepLaunchTarget {
  readonly skeletonIndex: number;
  readonly profileKind: 'circle' | 'rectangle' | 'existing-sketch';
  readonly existingProfileSketchIndex?: number;
}

function isSketchConsumedByActiveFeature(doc: Pick<StudioDoc, 'nodes'>, sketchIndex: number): boolean {
  for (let i = 0; i < doc.nodes.length; i++) {
    if (i === sketchIndex) continue;
    const node = doc.nodes[i];
    if (!node || node.suppressed) continue;
    const rec = node as unknown as Record<string, unknown>;
    if (rec.sketch === sketchIndex) return true;
    if (Array.isArray(rec.sketches) && rec.sketches.includes(sketchIndex)) return true;
    if (Array.isArray(rec.profiles) && rec.profiles.includes(sketchIndex)) return true;
    if (rec.pathSketch === sketchIndex) return true;
    const meta = readOpenPathSweepMeta(node);
    if (meta && (meta.pathSketch === sketchIndex || meta.sectionSketch === sketchIndex)) return true;
  }
  return false;
}

function skeletonFromSketchHostPlane(doc: Pick<StudioDoc, 'nodes'>, sketchIndex: number): number | undefined {
  const skNode = doc.nodes[sketchIndex];
  if (!skNode || skNode.kind !== 'sketch') return undefined;
  const planeRef = (skNode as { readonly planeRef?: unknown }).planeRef;
  if (typeof planeRef !== 'number' || !Number.isInteger(planeRef)) return undefined;
  const planeNode = doc.nodes[planeRef];
  if (!planeNode || planeNode.suppressed || planeNode.kind !== 'plane-along-path') return undefined;
  if (planeNode.source.kind === 'skeleton') {
    const skelIdx = planeNode.source.skeleton;
    const skel = doc.nodes[skelIdx];
    if (skel?.kind === 'skeleton' && !skel.suppressed && skel.segments.length > 0) {
      return skelIdx;
    }
  }
  return undefined;
}

/**
 * Resolves a direct 3D Skeleton Sweep target when the user clicks Ribbon `Sweep` or `Pipe` (#1687):
 * - Honors an explicitly selected 3D Skeleton, automatically pairing it with a selected or unconsumed
 *   closed 2D profile sketch when `cmdId === 'sweep-curve'`.
 * - When a closed 2D profile sketch is selected (or nothing is selected) and a 3D Skeleton path exists
 *   in the document, pairs the profile sketch with its host `plane-along-path` skeleton (or the unique
 *   unconsumed / latest 3D Skeleton) instead of forcing a brand-new 2D path sketch.
 */
export function resolveDirect3DSweepLaunchTarget(
  doc: Pick<StudioDoc, 'nodes'>,
  selection: {
    readonly faces: readonly unknown[];
    readonly bodies: readonly unknown[];
    readonly edges: readonly unknown[];
    readonly sketches?: readonly number[];
  },
  evaluatedSkeletonSel: readonly number[],
  cmdId: 'sweep-curve' | 'pipe',
): Direct3DSweepLaunchTarget | null {
  if (selection.faces.length > 0 || selection.bodies.length > 0 || selection.edges.length > 0) {
    return null;
  }
  const pickedClosedSketches = (selection.sketches ?? []).filter(
    idx => isClosedProfileSketchNode(doc.nodes[idx]),
  );
  const unconsumedClosedSketches = doc.nodes.flatMap((node, idx) =>
    isClosedProfileSketchNode(node) && !isSketchConsumedByActiveFeature(doc, idx) ? [idx] : [],
  );
  const allActiveSkeletons = doc.nodes.flatMap((node, idx) =>
    node?.kind === 'skeleton' && !node.suppressed && node.segments.length > 0 ? [idx] : [],
  );
  const unconsumedSkeletons = allActiveSkeletons.filter(idx => findSweepsUsingSkeleton(doc, idx).length === 0);

  const pickedSkeletonIdx = evaluatedSkeletonSel.length === 1 ? evaluatedSkeletonSel[0] : undefined;
  if (pickedSkeletonIdx !== undefined) {
    const explicitProfile = pickedClosedSketches.length === 1 ? pickedClosedSketches[0] : undefined;
    const inferredProfile =
      explicitProfile
      ?? (cmdId === 'sweep-curve'
        ? (unconsumedClosedSketches.find(idx => skeletonFromSketchHostPlane(doc, idx) === pickedSkeletonIdx)
          ?? (unconsumedClosedSketches.length === 1 ? unconsumedClosedSketches[0] : undefined))
        : undefined);
    return {
      skeletonIndex: pickedSkeletonIdx,
      profileKind: inferredProfile !== undefined ? 'existing-sketch' : cmdId === 'pipe' ? 'circle' : 'rectangle',
      ...(inferredProfile !== undefined ? { existingProfileSketchIndex: inferredProfile } : {}),
    };
  }

  if (allActiveSkeletons.length === 0) return null;

  const targetClosedSketch =
    pickedClosedSketches.length === 1
      ? pickedClosedSketches[0]
      : (cmdId === 'sweep-curve' && unconsumedClosedSketches.length > 0
        ? unconsumedClosedSketches[unconsumedClosedSketches.length - 1]
        : undefined);

  if (targetClosedSketch !== undefined) {
    const hostedSkeleton = skeletonFromSketchHostPlane(doc, targetClosedSketch);
    const targetSkeleton =
      hostedSkeleton
      ?? (unconsumedSkeletons.length === 1 ? unconsumedSkeletons[0] : undefined)
      ?? (allActiveSkeletons.length === 1 ? allActiveSkeletons[0] : undefined);
    if (targetSkeleton !== undefined) {
      return {
        skeletonIndex: targetSkeleton,
        profileKind: 'existing-sketch',
        existingProfileSketchIndex: targetClosedSketch,
      };
    }
  }

  if (unconsumedSkeletons.length === 1) {
    return {
      skeletonIndex: unconsumedSkeletons[0]!,
      profileKind: cmdId === 'pipe' ? 'circle' : 'rectangle',
    };
  }

  return null;
}
