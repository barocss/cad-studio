import {
  withNode,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  resolveFaceSourceFeature,
  type EdgeSel,
} from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  bend3DSegmentToArc,
  toLocal,
  type P2,
  type Polygon,
  type SketchPlane,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import {
  buildStandaloneSweepDocument,
  readOpenPathSweepMeta,
  type OpenPathSweepOptions,
} from '../sketch/openPathSweepBridge';
import { build3DSkeletonSweepDocument } from '../skeleton/skeletonCurveBridge';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

type V3 = [number, number, number];
type DisplayEdge = BodyResult['mesh']['edges'][number];
type SkeletonNode = Extract<ModelNode, { kind: 'skeleton' }>;

const EPS = 1e-4;
const CHAIN_TOL = 2e-2;

function sub3(a: readonly number[], b: readonly number[]): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: readonly number[], b: readonly number[]): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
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

function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function orthoAxis(normal: readonly number[]): V3 {
  const n = norm3(normal);
  const ref: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  return norm3(cross3(ref, n));
}

function planeFromNormalAndOrigin(origin: V3, normal: V3, preferredX?: V3): SketchPlane {
  const n = norm3(normal);
  let xAxis: V3;
  if (preferredX && len3(preferredX) > 1e-6) {
    const proj = dot3(preferredX, n);
    const orth: V3 = [
      preferredX[0] - proj * n[0],
      preferredX[1] - proj * n[1],
      preferredX[2] - proj * n[2],
    ];
    xAxis = len3(orth) > 1e-6 ? norm3(orth) : orthoAxis(n);
  } else {
    xAxis = orthoAxis(n);
  }
  return { origin: [origin[0], origin[1], origin[2]], normal: n, xAxis };
}

/** Extract ordered 3D display polyline points for a single `DisplayEdge` from `mesh.edgeLines`. */
function extractEdgePolyline(body: BodyResult, edgeIdx: number): V3[] {
  const mesh = body.mesh;
  const edge = mesh.edges[edgeIdx];
  if (!edge) return [];
  const segs: [V3, V3][] = [];
  const lines = mesh.edgeLines;
  const ofSeg = mesh.edgeOfSegment;
  for (let s = 0; s < ofSeg.length / 2; s++) {
    if (ofSeg[2 * s] !== edgeIdx) continue;
    const base = s * 6;
    const p0: V3 = [lines[base], lines[base + 1], lines[base + 2]];
    const p1: V3 = [lines[base + 3], lines[base + 4], lines[base + 5]];
    if (dist3(p0, p1) > 1e-6) segs.push([p0, p1]);
  }
  if (segs.length === 0) {
    return [[edge.a[0], edge.a[1], edge.a[2]], [edge.b[0], edge.b[1], edge.b[2]]];
  }
  // Chain segments starting closest to edge.a
  const used = new Uint8Array(segs.length);
  let startSeg = 0;
  let flipStart = false;
  let bestD = Infinity;
  for (let i = 0; i < segs.length; i++) {
    const d0 = dist3(segs[i][0], edge.a);
    const d1 = dist3(segs[i][1], edge.a);
    if (d0 < bestD) { bestD = d0; startSeg = i; flipStart = false; }
    if (d1 < bestD) { bestD = d1; startSeg = i; flipStart = true; }
  }
  used[startSeg] = 1;
  const pts: V3[] = flipStart ? [segs[startSeg][1], segs[startSeg][0]] : [segs[startSeg][0], segs[startSeg][1]];
  for (let step = 1; step < segs.length; step++) {
    const tail = pts[pts.length - 1];
    let bestIdx = -1;
    let bestFlip = false;
    let dMin = CHAIN_TOL;
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      const d0 = dist3(segs[i][0], tail);
      const d1 = dist3(segs[i][1], tail);
      if (d0 < dMin) { dMin = d0; bestIdx = i; bestFlip = false; }
      if (d1 < dMin) { dMin = d1; bestIdx = i; bestFlip = true; }
    }
    if (bestIdx < 0) break;
    used[bestIdx] = 1;
    pts.push(bestFlip ? segs[bestIdx][0] : segs[bestIdx][1]);
  }
  return pts;
}

interface ExtractedEdgePiece {
  readonly start: V3;
  readonly end: V3;
  readonly midPoint: V3 | null;
  readonly isArc: boolean;
  readonly circle?: { readonly centre: V3; readonly normal: V3; readonly radius: number; readonly fullCircle: boolean };
  readonly samples: readonly V3[];
  readonly adjacentPlaneNormal: V3 | null;
}

function extractEdgePiece(body: BodyResult, edgeIdx: number): ExtractedEdgePiece | null {
  const edge: DisplayEdge | undefined = body.mesh.edges[edgeIdx];
  if (!edge) return null;
  const start: V3 = [edge.a[0], edge.a[1], edge.a[2]];
  const end: V3 = [edge.b[0], edge.b[1], edge.b[2]];

  let adjacentPlaneNormal: V3 | null = null;
  for (const fi of edge.faces) {
    const f = body.mesh.faces[fi];
    if (f?.kind === 'plane' && f.normal) {
      adjacentPlaneNormal = norm3(f.normal);
      break;
    }
  }

  if (edge.straight) {
    if (dist3(start, end) <= EPS) return null;
    return {
      start,
      end,
      midPoint: null,
      isArc: false,
      samples: [start, end],
      adjacentPlaneNormal,
    };
  }

  const samples = extractEdgePolyline(body, edgeIdx);
  const midPoint: V3 | null = samples.length >= 3 ? samples[Math.floor(samples.length / 2)] : null;
  if (edge.nativeCircle) {
    const centre: V3 = [edge.nativeCircle.centre[0], edge.nativeCircle.centre[1], edge.nativeCircle.centre[2]];
    const normal = norm3(edge.nativeCircle.normal);
    const radius = edge.nativeCircle.radius;
    const fullCircle = dist3(start, end) <= 1e-3 && (edge.nativeLength ?? 0) > radius * Math.PI * 1.5;
    return {
      start,
      end,
      midPoint,
      isArc: true,
      circle: { centre, normal, radius, fullCircle },
      samples,
      adjacentPlaneNormal: normal,
    };
  }

  if (samples.length < 2) return null;
  return {
    start: samples[0],
    end: samples[samples.length - 1],
    midPoint,
    isArc: false,
    samples,
    adjacentPlaneNormal,
  };
}

function reversePiece(p: ExtractedEdgePiece): ExtractedEdgePiece {
  return {
    ...p,
    start: p.end,
    end: p.start,
    samples: [...p.samples].reverse(),
  };
}

/** Order connected edge pieces into a single continuous directed chain. */
function chainEdgePieces(pieces: readonly ExtractedEdgePiece[]): ExtractedEdgePiece[] | null {
  if (pieces.length === 0) return null;
  if (pieces.length === 1) return [pieces[0]];
  const chain: ExtractedEdgePiece[] = [pieces[0]];
  const used = new Uint8Array(pieces.length);
  used[0] = 1;
  let progress = true;
  while (progress && chain.length < pieces.length) {
    progress = false;
    const head = chain[0].start;
    const tail = chain[chain.length - 1].end;
    for (let i = 0; i < pieces.length; i++) {
      if (used[i]) continue;
      const p = pieces[i];
      if (dist3(p.start, tail) <= CHAIN_TOL) {
        chain.push(p);
        used[i] = 1;
        progress = true;
        break;
      }
      if (dist3(p.end, tail) <= CHAIN_TOL) {
        chain.push(reversePiece(p));
        used[i] = 1;
        progress = true;
        break;
      }
      if (dist3(p.end, head) <= CHAIN_TOL) {
        chain.unshift(p);
        used[i] = 1;
        progress = true;
        break;
      }
      if (dist3(p.start, head) <= CHAIN_TOL) {
        chain.unshift(reversePiece(p));
        used[i] = 1;
        progress = true;
        break;
      }
    }
  }
  return chain.length === pieces.length ? chain : null;
}

/** Compute exact analytic bulge `tan(sweep / 4)` for a 2D circular arc from `p0` to `p1` passing through `mid`. */
function bulgeFromThreePoints2D(p0: P2, mid: P2, p1: P2): number {
  const ax = p0[0], ay = p0[1];
  const bx = mid[0], by = mid[1];
  const cx = p1[0], cy = p1[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) <= 1e-8) return 0;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const ang0 = Math.atan2(ay - uy, ax - ux);
  const angM = Math.atan2(by - uy, bx - ux);
  const ang1 = Math.atan2(cy - uy, cx - ux);
  const twoPi = Math.PI * 2;
  const norm = (a: number) => ((a % twoPi) + twoPi) % twoPi;
  const ccwTotal = norm(ang1 - ang0);
  const ccwMid = norm(angM - ang0);
  const sweep = ccwMid < ccwTotal ? ccwTotal : -(twoPi - ccwTotal);
  const b = Math.tan(sweep / 4);
  return Number.isFinite(b) ? Math.max(-50, Math.min(50, b)) : 0;
}

/** Try to fit a common 3D plane to a list of edge pieces (`null` if truly 3D non-planar). */
function fitCommonPlane(chain: readonly ExtractedEdgePiece[]): SketchPlane | null {
  const allPts: V3[] = [];
  for (const p of chain) {
    for (const s of p.samples) allPts.push(s);
  }
  if (allPts.length < 2) return null;
  const origin = chain[0].start;
  const dir0 = sub3(chain[0].end, chain[0].start);

  // Try candidate normal from non-collinear points first
  let normal: V3 | null = null;
  for (let i = 1; i < allPts.length; i++) {
    const v1 = sub3(allPts[i], origin);
    if (len3(v1) <= 1e-4) continue;
    for (let j = i + 1; j < allPts.length; j++) {
      const v2 = sub3(allPts[j], origin);
      const c = cross3(v1, v2);
      if (len3(c) > 1e-3) {
        normal = norm3(c);
        break;
      }
    }
    if (normal) break;
  }

  if (!normal) {
    // Collinear single straight line (or straight chain) — use adjacent planar face normal or orthogonal axis
    const adj = chain.find(p => p.adjacentPlaneNormal)?.adjacentPlaneNormal;
    if (adj && Math.abs(dot3(adj, norm3(dir0))) < 0.99) {
      normal = adj;
    } else {
      normal = orthoAxis(dir0);
    }
  }

  // Verify every sample point lies within 0.02 mm of this plane
  for (const pt of allPts) {
    const dist = Math.abs(dot3(sub3(pt, origin), normal));
    if (dist > 2e-2) return null;
  }

  return planeFromNormalAndOrigin(origin, normal, len3(dir0) > 1e-4 ? dir0 : undefined);
}

export type EdgeSweepResult =
  | {
      readonly ok: true;
      readonly nextDoc: StudioDoc;
      readonly sweepNodeIndex: number;
      readonly sectionSketchIndex: number;
      readonly skeletonNodeIndex: number | null;
      readonly is3DPath: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * 1-Click `Edge → 3D Pipe / Sweep` (`barocss/cad-studio#174`):
 * Extracts exact 3D curve(s) from 1+ picked solid edges into a clean standalone `sweep-curve`
 * solid (`Pipe Ø8` / `Sweep 8×6`, 0 clutter path sketches for coplanar edges, or a linked 3D
 * spatial `SkeletonNode` for non-planar 3D edge chains).
 */
export function buildSweepFromSelectedEdges(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  edges: readonly EdgeSel[],
  opts: OpenPathSweepOptions,
): EdgeSweepResult {
  if (!edges.length) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'edgeAction.err.selectEdgesFirst') };
  }

  const pieces: ExtractedEdgePiece[] = [];
  for (const sel of edges) {
    const body = bodies[sel.body];
    if (!body) continue;
    const piece = extractEdgePiece(body, sel.edge);
    if (piece) pieces.push(piece);
  }
  if (pieces.length === 0) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'edgeAction.err.extractCurveFailed') };
  }

  // Case 1: Single full circular edge (e.g. hole rim or cylinder cap rim) -> exact analytic Circle path
  if (pieces.length === 1 && pieces[0].circle?.fullCircle) {
    const circ = pieces[0].circle;
    const plane = planeFromNormalAndOrigin(circ.centre, circ.normal);
    // Clamp pipe diameter cleanly so small circular edges never self-intersect
    const safeDiameter = Math.min(opts.diameterMm ?? 8, Math.max(1, Math.round(circ.radius * 1.4 * 10) / 10));
    const safeWidth = Math.min(opts.widthMm ?? 8, Math.max(1, Math.round(circ.radius * 1.2 * 10) / 10));
    const safeHeight = Math.min(opts.heightMm ?? 6, Math.max(1, Math.round(circ.radius * 1.2 * 10) / 10));
    const circleShape: SketchShape = { kind: 'circle', c: [0, 0], r: circ.radius };
    const built = buildStandaloneSweepDocument(doc, plane, [circleShape], {
      ...opts,
      diameterMm: safeDiameter,
      widthMm: safeWidth,
      heightMm: safeHeight,
    });
    if (!built.ok) return built;
    return {
      ok: true,
      nextDoc: built.nextDoc,
      sweepNodeIndex: built.sweepNodeIndex,
      sectionSketchIndex: built.sectionSketchIndex,
      skeletonNodeIndex: null,
      is3DPath: false,
    };
  }

  // Chain multi-edge selections end-to-end
  const chain = chainEdgePieces(pieces);
  if (!chain) {
    return {
      ok: false,
      reason: studioT(loadStudioLocale(), 'edgeAction.err.mustBeConnected'),
    };
  }

  // Case 2: Coplanar 1+ edge path -> standalone embedded-path `sweep-curve` (0 clutter sketches!)
  const commonPlane = fitCommonPlane(chain);
  if (commonPlane) {
    const closedLoop = chain.length >= 2 && dist3(chain[0].start, chain[chain.length - 1].end) <= CHAIN_TOL;
    const points2D: P2[] = [];
    const bulges: number[] = [];

    for (let i = 0; i < chain.length; i++) {
      const piece = chain[i];
      const p0 = toLocal(commonPlane, piece.start);
      const p1 = toLocal(commonPlane, piece.end);
      if (i === 0) points2D.push(p0);
      if (piece.isArc && piece.midPoint) {
        const mid2 = toLocal(commonPlane, piece.midPoint);
        bulges.push(bulgeFromThreePoints2D(p0, mid2, p1));
        if (!closedLoop || i < chain.length - 1) points2D.push(p1);
      } else if (!piece.isArc && piece.samples.length > 2) {
        // Non-circular curved spline edge: preserve intermediate samples
        for (let k = 1; k < piece.samples.length; k++) {
          if (closedLoop && i === chain.length - 1 && k === piece.samples.length - 1) {
            bulges.push(0);
          } else {
            bulges.push(0);
            points2D.push(toLocal(commonPlane, piece.samples[k]));
          }
        }
      } else {
        bulges.push(0);
        if (!closedLoop || i < chain.length - 1) points2D.push(p1);
      }
    }

    const hasBulge = bulges.some(b => Math.abs(b) > 1e-5);
    const polyShape: Polygon = {
      kind: 'polygon',
      closed: closedLoop,
      points: points2D,
      ...(hasBulge ? { bulges } : {}),
    };
    const built = buildStandaloneSweepDocument(doc, commonPlane, [polyShape], opts);
    if (!built.ok) return built;
    return {
      ok: true,
      nextDoc: built.nextDoc,
      sweepNodeIndex: built.sweepNodeIndex,
      sectionSketchIndex: built.sectionSketchIndex,
      skeletonNodeIndex: null,
      is3DPath: false,
    };
  }

  // Case 3: Truly non-planar 3D multi-edge chain -> create linked 3D Skeleton path + 3D Sweep!
  const closed3D = chain.length >= 3 && dist3(chain[0].start, chain[chain.length - 1].end) <= CHAIN_TOL;
  const pts3D: V3[] = [];
  const segs3D: [number, number][] = [];
  const curves3D: (NonNullable<SkeletonNode['curves']>[number])[] = [];

  for (let i = 0; i < chain.length; i++) {
    const piece = chain[i];
    if (i === 0) pts3D.push([piece.start[0], piece.start[1], piece.start[2]]);
    const aIdx = pts3D.length - 1;
    let bIdx: number;
    if (closed3D && i === chain.length - 1) {
      bIdx = 0;
    } else {
      bIdx = pts3D.length;
      pts3D.push([piece.end[0], piece.end[1], piece.end[2]]);
    }
    segs3D.push([aIdx, bIdx]);
    if (piece.isArc && piece.midPoint) {
      const arcRes = bend3DSegmentToArc(piece.start, piece.end, piece.midPoint);
      curves3D.push(arcRes.ok && arcRes.curve.kind !== 'line' ? arcRes.curve : null);
    } else {
      curves3D.push(null);
    }
  }

  const skelIndex = doc.nodes.length;
  const skelNode: SkeletonNode = {
    kind: 'skeleton',
    name: '3D Edge Path',
    points: pts3D,
    segments: segs3D,
    ...(curves3D.some(Boolean) ? { curves: curves3D } : {}),
  };
  const docWithSkel = withNode(doc, skelNode);
  const built3D = build3DSkeletonSweepDocument(docWithSkel, skelIndex, opts);
  if (!built3D.ok) return built3D;
  return {
    ok: true,
    nextDoc: built3D.nextDoc,
    sweepNodeIndex: built3D.sweepNodeIndex,
    sectionSketchIndex: built3D.sectionSketchIndex,
    skeletonNodeIndex: skelIndex,
    is3DPath: true,
  };
}

export interface ResolvedEdgeSourceSketch {
  readonly sketchIndex: number;
  readonly featureIndex: number;
  readonly featureKind: string;
}

function isEditable2DSketch(doc: StudioDoc, idx: number, autoSectionSet: ReadonlySet<number>): boolean {
  const n = doc.nodes[idx];
  return Boolean(n && n.kind === 'sketch' && !n.suppressed && !autoSectionSet.has(idx));
}

function collectAutoSectionSketches(doc: StudioDoc): Set<number> {
  const set = new Set<number>();
  for (const node of doc.nodes) {
    const meta = readOpenPathSweepMeta(node);
    if (!meta) continue;
    if (meta.internalSectionSketch !== undefined && meta.internalSectionSketch !== null) {
      set.add(meta.internalSectionSketch);
    } else if (meta.profileKind !== 'existing-sketch' && typeof meta.sectionSketch === 'number') {
      set.add(meta.sectionSketch);
    }
  }
  return set;
}

function extractDirectSketchFromFeature(
  doc: StudioDoc,
  nodeIndex: number,
  autoSectionSet: ReadonlySet<number>,
): number | null {
  const node = doc.nodes[nodeIndex];
  if (!node) return null;
  if (node.kind === 'sketch') return isEditable2DSketch(doc, nodeIndex, autoSectionSet) ? nodeIndex : null;
  if ((node.kind === 'extrude' || node.kind === 'revolve' || node.kind === 'sweep') && typeof node.sketch === 'number') {
    return isEditable2DSketch(doc, node.sketch, autoSectionSet) ? node.sketch : null;
  }
  if (node.kind === 'sweep-curve') {
    const meta = readOpenPathSweepMeta(node);
    if (meta && typeof meta.pathSketch === 'number' && isEditable2DSketch(doc, meta.pathSketch, autoSectionSet)) {
      return meta.pathSketch;
    }
    if (typeof node.sketch === 'number' && isEditable2DSketch(doc, node.sketch, autoSectionSet)) {
      return node.sketch;
    }
  }
  if (node.kind === 'carve-views' && Array.isArray(node.views)) {
    for (const v of node.views) {
      if (isEditable2DSketch(doc, v, autoSectionSet)) return v;
    }
  }
  if (node.kind === 'loft' && Array.isArray(node.from)) {
    for (const s of node.from) {
      if (typeof s === 'number' && isEditable2DSketch(doc, s, autoSectionSet)) return s;
    }
  }
  return null;
}

function walkUpstreamForSketch(
  doc: StudioDoc,
  startNodeIndex: number,
  autoSectionSet: ReadonlySet<number>,
): ResolvedEdgeSourceSketch | null {
  const visited = new Set<number>();
  const queue: number[] = [startNodeIndex];
  while (queue.length > 0) {
    const idx = queue.shift()!;
    if (visited.has(idx) || idx < 0 || idx >= doc.nodes.length) continue;
    visited.add(idx);
    const node = doc.nodes[idx];
    if (!node) continue;
    const directSketch = extractDirectSketchFromFeature(doc, idx, autoSectionSet);
    if (directSketch !== null) {
      return { sketchIndex: directSketch, featureIndex: idx, featureKind: node.kind };
    }
    // Walk upstream solid parents (`parent`, `left`, `right`, `body`, `base`)
    const candidates: unknown[] = [];
    if ('parent' in node) candidates.push(node.parent);
    if ('left' in node) candidates.push(node.left);
    if ('right' in node) candidates.push(node.right);
    if ('body' in node) candidates.push(node.body);
    if ('target' in node) candidates.push(node.target);
    for (const ref of candidates) {
      if (ref && typeof ref === 'object' && 'node' in ref && typeof (ref as { node: unknown }).node === 'number') {
        queue.push((ref as { node: number }).node);
      }
    }
  }
  return null;
}

/**
 * Resolve a selected 3D solid edge back to its upstream editable 2D `SketchNode` (`barocss/cad-studio#174`):
 * Enables 1-click `Edit Source Sketch` (`원본 스케치 편집`) opening directly in Path Edit Mode (`enterPathEdit: true`).
 */
export function resolveEdgeSourceSketch(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  edgeSel: EdgeSel,
  limit?: number,
): ResolvedEdgeSourceSketch | null {
  const body = bodies[edgeSel.body];
  const edge = body?.mesh.edges[edgeSel.edge];
  if (!body || !edge) return null;

  const autoSectionSet = collectAutoSectionSketches(doc);

  // 1. Prefer direct face provenance of the edge's adjacent faces (e.g., hole or extruded side face)
  for (const faceIdx of edge.faces) {
    const resolvedFace = resolveFaceSourceFeature({ body: edgeSel.body, face: faceIdx }, bodies, doc, limit);
    if (resolvedFace) {
      const found = walkUpstreamForSketch(doc, resolvedFace.nodeIndex, autoSectionSet);
      if (found) return found;
    }
  }

  // 2. Fall back to walking upstream from the owning body's feature node
  if (typeof body.ref?.node === 'number') {
    return walkUpstreamForSketch(doc, body.ref.node, autoSectionSet);
  }
  return null;
}

/** Format a friendly 3D edge endpoint midpoint for tooltips/diagnostics. */
export function selectedEdgeMidpoint(body: BodyResult | undefined, edgeIdx: number): V3 | null {
  const e = body?.mesh.edges[edgeIdx];
  if (!e) return null;
  const s = add3(e.a, e.b);
  return [s[0] * 0.5, s[1] * 0.5, s[2] * 0.5];
}
