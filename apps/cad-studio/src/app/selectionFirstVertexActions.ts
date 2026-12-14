import {
  withNode,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import type { FaceSel } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Polygon, SketchPlane } from '@barocss/cad-model/sketch';
import {
  buildStandaloneSweepDocument,
  type OpenPathSweepOptions,
} from '../sketch/openPathSweepBridge';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export type V3 = [number, number, number];
type SkeletonNode = Extract<ModelNode, { kind: 'skeleton' }>;

const DIST_EPS = 1e-3;
const PLANE_TOL = 5e-2;

function sub3(a: readonly number[], b: readonly number[]): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: readonly number[], b: readonly number[]): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function len3(v: readonly number[]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm3(v: readonly number[]): V3 {
  const l = len3(v);
  if (l <= 1e-12) return [0, 0, 1];
  return [v[0] / l, v[1] / l, v[2] / l];
}

function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

function orthoAxis(dir: readonly number[]): V3 {
  const d = norm3(dir);
  const ref: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  return norm3(cross3(ref, d));
}

export interface VertexDistanceMeasurement {
  readonly distanceMm: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly midpoint: V3;
}

/** Exact 3D Euclidean distance and axis deltas between two picked 3D vertices (`#175`). */
export function measureTwoVertices(a: readonly number[], b: readonly number[]): VertexDistanceMeasurement {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  return {
    distanceMm: round3(Math.hypot(dx, dy, dz)),
    dx: round3(dx),
    dy: round3(dy),
    dz: round3(dz),
    midpoint: [round3((a[0] + b[0]) * 0.5), round3((a[1] + b[1]) * 0.5), round3((a[2] + b[2]) * 0.5)],
  };
}

/**
 * Find a planar face on `bodies[vertex.body]` that passes through `vertex.at` (within tolerance),
 * enabling 1-Vertex → `Hole` launch directly on that planar face (`#175`).
 */
export function resolveVertexPlanarFace(
  bodies: readonly BodyResult[],
  vertex: { readonly body: number; readonly at: readonly number[] },
): FaceSel | null {
  const body = bodies[vertex.body];
  if (!body) return null;
  const pt = vertex.at;
  let bestFace = -1;
  let bestDist = PLANE_TOL;
  for (let fi = 0; fi < body.mesh.faces.length; fi++) {
    const f = body.mesh.faces[fi];
    if (f.kind !== 'plane' || !f.normal || !f.centroid) continue;
    const n = norm3(f.normal);
    const d = Math.abs(dot3(sub3(pt, f.centroid), n));
    if (d <= bestDist) {
      // Prefer top/upward planar face when multiple orthogonal corner faces meet at the vertex
      const isUpward = Math.abs(n[2]) > 0.7;
      if (bestFace < 0 || d < bestDist - 1e-4 || (Math.abs(d - bestDist) <= 1e-4 && isUpward)) {
        bestDist = d;
        bestFace = fi;
      }
    }
  }
  return bestFace >= 0 ? { body: vertex.body, face: bestFace } : null;
}

/**
 * 2 Vertices → Instant 3D Line (`SkeletonNode`) directly connecting `a` and `b` (`#175`).
 */
export function build3DLineFromTwoVertices(
  doc: StudioDoc,
  a: readonly number[],
  b: readonly number[],
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly skeletonNodeIndex: number; readonly lengthMm: number }
  | { readonly ok: false; readonly reason: string } {
  const lengthMm = round3(len3(sub3(b, a)));
  if (lengthMm <= DIST_EPS) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'vertexAction.err.lineDistinct') };
  }
  const skelIdx = doc.nodes.length;
  const skelNode: SkeletonNode = {
    kind: 'skeleton',
    name: `3D Line (${lengthMm} mm)`,
    points: [
      [a[0], a[1], a[2]],
      [b[0], b[1], b[2]],
    ],
    segments: [[0, 1]],
  };
  return {
    ok: true,
    nextDoc: withNode(doc, skelNode),
    skeletonNodeIndex: skelIdx,
    lengthMm,
  };
}

/**
 * 2 Vertices → Instant Standalone 3D Pipe Ø8 (`sweep-curve`, 0 clutter path sketches, `#175`).
 */
export function build3DPipeFromTwoVertices(
  doc: StudioDoc,
  a: readonly number[],
  b: readonly number[],
  opts: OpenPathSweepOptions = { profileKind: 'circle', diameterMm: 8, wallMm: 0 },
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly sweepNodeIndex: number; readonly sectionSketchIndex: number; readonly lengthMm: number }
  | { readonly ok: false; readonly reason: string } {
  const diff = sub3(b, a);
  const lengthMm = round3(len3(diff));
  if (lengthMm <= DIST_EPS) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'vertexAction.err.pipeDistinct') };
  }
  const xAxis = norm3(diff);
  const normal = orthoAxis(xAxis);
  const plane: SketchPlane = {
    origin: [a[0], a[1], a[2]],
    xAxis,
    normal,
  };
  const poly: Polygon = {
    kind: 'polygon',
    closed: false,
    points: [
      [0, 0],
      [len3(diff), 0],
    ],
  };
  const built = buildStandaloneSweepDocument(doc, plane, [poly], opts);
  if (!built.ok) return built;
  return {
    ok: true,
    nextDoc: built.nextDoc,
    sweepNodeIndex: built.sweepNodeIndex,
    sectionSketchIndex: built.sectionSketchIndex,
    lengthMm,
  };
}

/**
 * 3 Vertices → Native `three-point-plane` construction plane + exact `SketchPlane` for immediate 2D Sketch launch (`#175`).
 */
export function buildThreePointPlaneFromVertices(
  doc: StudioDoc,
  p0: readonly number[],
  p1: readonly number[],
  p2: readonly number[],
):
  | { readonly ok: true; readonly nextDoc: StudioDoc; readonly planeNodeIndex: number; readonly sketchPlane: SketchPlane }
  | { readonly ok: false; readonly reason: string } {
  const v1 = sub3(p1, p0);
  const v2 = sub3(p2, p0);
  const c = cross3(v1, v2);
  if (len3(c) <= 1e-4) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'vertexAction.err.threePointPlaneNonCollinear') };
  }
  const normal = norm3(c);
  const xAxis = norm3(v1);
  const planeNodeIndex = doc.nodes.length;
  const planeNode: ModelNode = {
    kind: 'three-point-plane',
    points: [
      { kind: 'point', point: [p0[0], p0[1], p0[2]] },
      { kind: 'point', point: [p1[0], p1[1], p1[2]] },
      { kind: 'point', point: [p2[0], p2[1], p2[2]] },
    ],
  };
  return {
    ok: true,
    nextDoc: withNode(doc, planeNode),
    planeNodeIndex,
    sketchPlane: {
      origin: [p0[0], p0[1], p0[2]],
      xAxis,
      normal,
    },
  };
}
