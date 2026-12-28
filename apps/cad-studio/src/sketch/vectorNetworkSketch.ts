import {
  addNetworkEdge,
  addNetworkVertex,
  arcOf,
  bendNetworkEdge,
  createSketchBooleanGroup,
  createVectorNetwork,
  detectSketchRegions,
  evaluateSketchBoolean2D as sdkEvaluateSketchBoolean2D,
  flattenSketchBooleanGroup as sdkFlattenSketchBooleanGroup,
  healDeleteNetworkVertex,
  sampleOutline,
  sampleSlot,
  solveAnalyticCornerFillet,
  splitNetworkEdge,
  type DetectedSketchRegion,
  type P2,
  type Polygon,
  type SketchBooleanOperand,
  type SketchBooleanOp as SdkSketchBooleanOp,
  type SketchShape,
  type SketchState,
  type VectorNetwork as SdkVectorNetwork,
  type VectorNetworkEdge as SdkVectorNetworkEdge,
} from '@barocss/cad-model/sketch';
import { sampleLoop as sdkSampleLoop } from '@barocss/cad-model/app/profiles';
import { fitCubicBezierToBiarcSegments } from './biarcFit';
import { applyShapesToSketch, computeShapeBounds, getSketchShapes } from './sketch2dTransform';
import { srT } from './sketchReasonI18n';

type LoopSegmentLike =
  | { readonly kind: 'line'; readonly start: readonly [number, number] }
  | {
      readonly kind: 'arc';
      readonly start: readonly [number, number];
      readonly center: readonly [number, number];
      readonly direction: 'cw' | 'ccw';
    }
  | { readonly kind: string; readonly start: readonly [number, number] };

/** Sample a loop of line, circular-arc, and NURBS/cubic-Bézier segments into 2D sketch-plane points (#1544). */
function sampleLoop(loop: readonly LoopSegmentLike[]): P2[] {
  if (loop.some(seg => seg.kind === 'nurbs')) {
    return sdkSampleLoop(loop as Parameters<typeof sdkSampleLoop>[0]).map(p => [Number(p[0]), Number(p[1])] as P2);
  }
  const out: P2[] = [];
  for (let i = 0; i < loop.length; i++) {
    const s = loop[i];
    const next = loop[(i + 1) % loop.length];
    const a: P2 = [Number(s.start[0]), Number(s.start[1])];
    const b: P2 = [Number(next.start[0]), Number(next.start[1])];
    out.push(a);
    if (s.kind === 'arc' && 'center' in s) {
      const c: P2 = [Number(s.center[0]), Number(s.center[1])];
      const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
      const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
      let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
      if (s.direction === 'ccw') {
        while (sweep <= 1e-12) sweep += 2 * Math.PI;
      } else {
        while (sweep >= -1e-12) sweep -= 2 * Math.PI;
      }
      const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 30)));
      for (let k = 1; k < steps; k++) {
        out.push([c[0] + r * Math.cos(a0 + (sweep * k) / steps), c[1] + r * Math.sin(a0 + (sweep * k) / steps)]);
      }
    }
  }
  return out;
}

export type SketchBooleanOp = SdkSketchBooleanOp;

export interface SketchBooleanGroup {
  readonly id: string;
  readonly op: SketchBooleanOp;
  /** Indices into the sketch's combined shape list (`[...done, shape]`) participating in the live group. */
  readonly sourceIndices: readonly number[];
  readonly active: boolean;
}

export interface VectorNetworkRegion {
  readonly id: string;
  readonly ring: readonly P2[];
  readonly area: number;
  readonly centroid: P2;
  readonly sourceEntityIds: readonly string[];
}

export interface PaintBucketToggleResult {
  readonly selectedRegionIds: readonly string[];
  readonly dissolvedWalls: readonly (readonly [P2, P2])[];
  readonly mergedArea: number;
  readonly mode: 'solid' | 'hole';
}

export interface DirectBendArcResult {
  readonly ok: true;
  readonly shape: Polygon;
  readonly radius: number;
  readonly bulge: number;
  readonly readout: string;
}

export interface DirectBendBezierResult {
  readonly ok: true;
  readonly shape: Extract<SketchShape, { kind: 'bezier' }>;
  readonly symmetric: boolean;
  readonly readout: string;
}

export interface VectorNetworkRefusal {
  readonly ok: false;
  readonly reason: string;
}

export interface VertexCornerHandle {
  readonly vertexIndex: number;
  readonly vertex: P2;
  readonly handlePosition: P2;
  readonly bisector: P2;
  readonly maxRadius: number;
  readonly currentRadius: number;
}

export interface SketchBooleanResult {
  readonly ok: true;
  readonly op: SketchBooleanOp;
  readonly loops: readonly (readonly P2[])[];
  readonly area: number;
  readonly dissolvedWalls: readonly (readonly [P2, P2])[];
}

const EPS = 1e-6;
export const MIN_REGION_AREA_MM2 = 0.05;
const MIN_RADIUS_MM = 0.25;
const CIRCLE_SAMPLES = 48;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function signedArea(ring: readonly P2[]): number {
  let a = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

export function polygonCentroid(ring: readonly P2[]): P2 {
  const n = ring.length;
  if (n === 0) return [0, 0];
  let cx = 0;
  let cy = 0;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) {
      return [0, 0];
    }
    const cross = p[0] * q[1] - q[0] * p[1];
    area2 += cross;
    cx += (p[0] + q[0]) * cross;
    cy += (p[1] + q[1]) * cross;
  }
  if (!Number.isFinite(area2) || Math.abs(area2) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (const p of ring) {
      sx += p[0];
      sy += p[1];
    }
    const ax = sx / n;
    const ay = sy / n;
    return [Number.isFinite(ax) ? ax : 0, Number.isFinite(ay) ? ay : 0];
  }
  const rx = cx / (3 * area2);
  const ry = cy / (3 * area2);
  return [Number.isFinite(rx) ? rx : 0, Number.isFinite(ry) ? ry : 0];
}

/** Ray-casting point-in-polygon test (inclusive of interior). */
export function pointInPolygon(point: P2, ring: readonly P2[]): boolean {
  const [px, py] = point;
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Convert a closed SketchShape into a sampled CCW 2D ring. */
export function closedShapeToRing(shape: SketchShape): P2[] | null {
  if (shape.construction) return null;
  let raw: P2[] | null = null;
  if (shape.kind === 'rectangle') {
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const x1 = Math.max(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    const y1 = Math.max(shape.a[1], shape.b[1]);
    if (x1 - x0 <= EPS || y1 - y0 <= EPS) return null;
    raw = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
  } else if (shape.kind === 'circle') {
    if (!(shape.r > EPS)) return null;
    raw = Array.from({ length: CIRCLE_SAMPLES }, (_, k) => {
      const a = (k * Math.PI * 2) / CIRCLE_SAMPLES;
      return [shape.c[0] + shape.r * Math.cos(a), shape.c[1] + shape.r * Math.sin(a)] as P2;
    });
  } else if (shape.kind === 'slot') {
    if (!(shape.r > EPS)) return null;
    raw = sampleSlot(shape.a, shape.b, shape.r).map(p => [p[0], p[1]] as P2);
  } else if (
    shape.kind === 'polygon' &&
    shape.closed &&
    (shape.points.length >= 3 ||
      (shape.points.length === 2 &&
        (Boolean(shape.bulges?.some(b => Math.abs(b) > EPS)) || Boolean(shape.beziers?.some(Boolean)))))
  ) {
    raw = sampleOutline(shape.points, shape.bulges, true, shape.beziers).map(p => [p[0], p[1]] as P2);
  }
  if (!raw || raw.length < 3) return null;
  // Drop duplicate closing point if present
  if (
    raw.length > 3 &&
    Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]) < EPS
  ) {
    raw = raw.slice(0, -1);
  }
  if (signedArea(raw) < 0) raw = [...raw].reverse();
  return raw;
}

/** Convert a Rectangle shape into a 4-vertex closed Polygon for direct bending or corner rounding. */
export function rectangleToPolygon(rect: Extract<SketchShape, { kind: 'rectangle' }>): Polygon {
  const x0 = Math.min(rect.a[0], rect.b[0]);
  const x1 = Math.max(rect.a[0], rect.b[0]);
  const y0 = Math.min(rect.a[1], rect.b[1]);
  const y1 = Math.max(rect.a[1], rect.b[1]);
  const pts: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const isFixed = Boolean((rect as { fixed?: boolean }).fixed);
  const rules: Polygon['rules'] = isFixed
    ? pts.map((pt, point) => ({ kind: 'fix' as const, point, at: [pt[0], pt[1]] as [number, number] }))
    : undefined;
  return {
    kind: 'polygon',
    points: pts,
    closed: true,
    pending: false,
    hv: { h: [0, 2], v: [1, 3] },
    ...(rules ? { rules } : {}),
    ...(rect.construction ? { construction: true as const } : {}),
  };
}

/** Collect minimal enclosed sketch regions from `detectSketchRegions`, falling back to individual closed shapes. */
export function collectSketchRegions(shapes: readonly SketchShape[]): VectorNetworkRegion[] {
  const nonConst = shapes.filter(s => !s.construction && s.kind !== 'bezier' && s.kind !== 'text');
  if (nonConst.length === 0) return [];
  const detected = detectSketchRegions(nonConst);
  if (detected.length > 0) {
    return detected
      .map(region => {
        const ring = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
        const area = Math.abs(region.area ?? signedArea(ring));
        return {
          id: region.id,
          ring,
          area,
          centroid: region.centroid ?? polygonCentroid(ring),
          sourceEntityIds: [...(region.sourceEntityIds ?? [])],
        };
      })
      .filter(r => r.ring.length >= 3 && r.area >= MIN_REGION_AREA_MM2);
  }
  const fallback: VectorNetworkRegion[] = [];
  nonConst.forEach((shape, idx) => {
    const ring = closedShapeToRing(shape);
    if (!ring) return;
    const area = Math.abs(signedArea(ring));
    if (area < MIN_REGION_AREA_MM2) return;
    fallback.push({
      id: `region-${idx + 1}`,
      ring,
      area,
      centroid: polygonCentroid(ring),
      sourceEntityIds: shape.ids ? [...shape.ids] : [`shape-${idx + 1}`],
    });
  });
  return fallback;
}

/**
 * Hit-test the minimal enclosed region under `point`.
 * When nested regions overlap, selects the smallest-area enclosing region.
 */
export function hitTestSketchRegion(
  regions: readonly VectorNetworkRegion[],
  point: P2,
): VectorNetworkRegion | null {
  let best: VectorNetworkRegion | null = null;
  for (const region of regions) {
    if (pointInPolygon(point, region.ring)) {
      if (!best || region.area < best.area) {
        best = region;
      }
    }
  }
  return best;
}

function samePoint(a: P2, b: P2, tol = 1e-3): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
}

function segmentsCoincide(a0: P2, a1: P2, b0: P2, b1: P2, tol = 1e-3): boolean {
  return (samePoint(a0, b0, tol) && samePoint(a1, b1, tol)) || (samePoint(a0, b1, tol) && samePoint(a1, b0, tol));
}

/**
 * Compute internal dividing walls shared between 2+ selected adjacent regions.
 * Used for live dissolved-wall preview on Shift+Click Paint Bucket multi-select.
 */
export function computeDissolvedSharedWalls(
  regions: readonly VectorNetworkRegion[],
  selectedIds: readonly string[],
): [P2, P2][] {
  if (selectedIds.length < 2) return [];
  const selectedSet = new Set(selectedIds);
  const picked = regions.filter(r => selectedSet.has(r.id));
  const walls: [P2, P2][] = [];
  for (let i = 0; i < picked.length; i++) {
    const rA = picked[i].ring;
    for (let j = i + 1; j < picked.length; j++) {
      const rB = picked[j].ring;
      for (let ei = 0; ei < rA.length; ei++) {
        const a0 = rA[ei];
        const a1 = rA[(ei + 1) % rA.length];
        for (let ej = 0; ej < rB.length; ej++) {
          const b0 = rB[ej];
          const b1 = rB[(ej + 1) % rB.length];
          if (segmentsCoincide(a0, a1, b0, b1)) {
            walls.push([a0, a1]);
          }
        }
      }
    }
  }
  return walls;
}

/**
 * Paint Bucket click handler:
 * - Single click toggles a region between Active Solid Profile and Hole / Excluded.
 * - Shift+Click adds/removes adjacent regions and computes dissolved internal walls.
 */
export function togglePaintBucketRegion(
  regions: readonly VectorNetworkRegion[],
  currentSelectedIds: readonly string[] | undefined,
  targetRegionId: string,
  shiftKey: boolean,
): PaintBucketToggleResult {
  const current = new Set(currentSelectedIds ?? []);
  let mode: 'solid' | 'hole';
  if (shiftKey) {
    if (current.has(targetRegionId)) {
      current.delete(targetRegionId);
      mode = 'hole';
    } else {
      current.add(targetRegionId);
      mode = 'solid';
    }
  } else {
    if (current.has(targetRegionId)) {
      current.delete(targetRegionId);
      mode = 'hole';
    } else {
      current.add(targetRegionId);
      mode = 'solid';
    }
  }
  const selectedRegionIds = [...current];
  const dissolvedWalls = computeDissolvedSharedWalls(regions, selectedRegionIds);
  const mergedArea = regions
    .filter(r => current.has(r.id))
    .reduce((sum, r) => sum + r.area, 0);
  return {
    selectedRegionIds,
    dissolvedWalls,
    mergedArea,
    mode,
  };
}

/** Offset a CCW closed polygon ring outward (distance > 0) or inward (distance < 0). */
export function offsetPolygonRing(ring: readonly P2[], distance: number): P2[] | null {
  const n = ring.length;
  if (n < 3 || !Number.isFinite(distance) || Math.abs(distance) < EPS) return null;
  const ccw = signedArea(ring) >= 0 ? ring : [...ring].reverse();
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n];
    const curr = ccw[i];
    const next = ccw[(i + 1) % n];
    const d1x = curr[0] - prev[0];
    const d1y = curr[1] - prev[1];
    const l1 = Math.hypot(d1x, d1y);
    const d2x = next[0] - curr[0];
    const d2y = next[1] - curr[1];
    const l2 = Math.hypot(d2x, d2y);
    if (l1 < EPS || l2 < EPS) continue;
    // Outward normals for CCW ring are (dy, -dx) / len
    const n1x = d1y / l1;
    const n1y = -d1x / l1;
    const n2x = d2y / l2;
    const n2y = -d2x / l2;
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bLen = Math.hypot(bx, by);
    if (bLen < EPS) {
      out.push([curr[0] + n1x * distance, curr[1] + n1y * distance]);
    } else {
      const ux = bx / bLen;
      const uy = by / bLen;
      const cosHalf = Math.max(0.25, ux * n1x + uy * n1y);
      const miter = distance / cosHalf;
      out.push([curr[0] + ux * miter, curr[1] + uy * miter]);
    }
  }
  if (out.length < 3 || Math.abs(signedArea(out)) < EPS) return null;
  return out;
}

/** Mirror a polygon ring across the X or Y axis passing through `origin`. */
export function mirrorPolygonRing(
  ring: readonly P2[],
  axis: 'x' | 'y',
  origin: P2 = [0, 0],
): P2[] {
  const mirrored = ring.map(([x, y]): P2 =>
    axis === 'y'
      ? [2 * origin[0] - x, y]
      : [x, 2 * origin[1] - y],
  );
  return signedArea(mirrored) < 0 ? mirrored.reverse() : mirrored;
}

/**
 * Direct Region Action (`O` Offset or `M` Mirror) producing a new closed Polygon shape.
 * For `E` (Extrude), callers pass `selectedRegionIds: [region.id]` directly to sketch finish / extrude.
 */
export function createDirectRegionShape(
  region: VectorNetworkRegion,
  action: { kind: 'offset'; distance: number } | { kind: 'mirror'; axis: 'x' | 'y'; origin?: P2 },
): { ok: true; shape: Polygon } | VectorNetworkRefusal {
  if (action.kind === 'offset') {
    const ring = offsetPolygonRing(region.ring, action.distance);
    if (!ring) return { ok: false, reason: srT('sketch.reason.offsetCollapsedContour') };
    return {
      ok: true,
      shape: {
        kind: 'polygon',
        points: ring.map(p => [round2(p[0]), round2(p[1])]),
        closed: true,
        pending: false,
      },
    };
  }
  const ring = mirrorPolygonRing(region.ring, action.axis, action.origin ?? [0, 0]);
  return {
    ok: true,
    shape: {
      kind: 'polygon',
      points: ring.map(p => [round2(p[0]), round2(p[1])]),
      closed: true,
      pending: false,
    },
  };
}

// ---------------------------------------------------------------------------
// SDK v0.5.0 (#3513) Adapters: Polygon <-> SdkVectorNetwork
// ---------------------------------------------------------------------------

function polygonToSdkNetwork(poly: Polygon): {
  readonly network: SdkVectorNetwork;
  readonly vertexIds: readonly string[];
  readonly edgeIds: readonly string[];
} {
  let net = createVectorNetwork();
  const vertexIds: string[] = [];
  for (let i = 0; i < poly.points.length; i++) {
    const pt = poly.points[i];
    const id = `v${i}`;
    const res = addNetworkVertex(net, [pt[0], pt[1]], { id });
    net = res.network;
    vertexIds.push(res.vertexId);
  }
  const edgeCount = poly.closed ? poly.points.length : Math.max(0, poly.points.length - 1);
  const edgeIds: string[] = [];
  for (let i = 0; i < edgeCount; i++) {
    const bulge = poly.bulges?.[i] ?? 0;
    const isArc = Math.abs(bulge) > EPS;
    const res = addNetworkEdge(net, vertexIds[i], vertexIds[(i + 1) % vertexIds.length], {
      id: `e${i}`,
      kind: isArc ? 'arc' : 'line',
      ...(isArc ? { bulge } : {}),
    });
    net = res.network;
    edgeIds.push(res.edgeId);
  }
  return { network: net, vertexIds, edgeIds };
}

function sdkNetworkToPolygons(net: SdkVectorNetwork): Polygon[] {
  const vertMap = new Map(net.vertices.map(v => [v.id, v]));
  const curveEdges = net.edges.filter(e => !e.construction && (e.kind === 'line' || e.kind === 'arc'));
  if (curveEdges.length === 0) return [];

  const adj = new Map<string, SdkVectorNetworkEdge[]>();
  for (const edge of curveEdges) {
    const listA = adj.get(edge.startVertexId) ?? [];
    listA.push(edge);
    adj.set(edge.startVertexId, listA);
    const listB = adj.get(edge.endVertexId) ?? [];
    listB.push(edge);
    adj.set(edge.endVertexId, listB);
  }

  const used = new Set<string>();
  const polygons: Polygon[] = [];

  for (const startEdge of curveEdges) {
    if (used.has(startEdge.id)) continue;
    used.add(startEdge.id);
    const vStart = vertMap.get(startEdge.startVertexId);
    const vNext = vertMap.get(startEdge.endVertexId);
    if (!vStart || !vNext) continue;

    const pts: [number, number][] = [[round2(vStart.x), round2(vStart.y)], [round2(vNext.x), round2(vNext.y)]];
    const bulges: number[] = [startEdge.kind === 'arc' ? (startEdge.bulge ?? 0) : 0];
    const originId = startEdge.startVertexId;
    let headId = startEdge.endVertexId;
    let closed = false;

    while (true) {
      const candidates = (adj.get(headId) ?? []).filter(e => !used.has(e.id));
      if (candidates.length === 0) break;
      const nextEdge = candidates.find(e => e.startVertexId === headId) ?? candidates[0];
      used.add(nextEdge.id);
      const forward = nextEdge.startVertexId === headId;
      const nextVertId = forward ? nextEdge.endVertexId : nextEdge.startVertexId;
      const rawBulge = nextEdge.kind === 'arc' ? (nextEdge.bulge ?? 0) : 0;
      const directedBulge = forward ? rawBulge : -rawBulge;
      bulges.push(directedBulge);
      if (nextVertId === originId) {
        closed = true;
        break;
      }
      const vCurr = vertMap.get(nextVertId);
      if (!vCurr) break;
      pts.push([round2(vCurr.x), round2(vCurr.y)]);
      headId = nextVertId;
    }

    const hasArc = bulges.some(b => Math.abs(b) > EPS);
    if (pts.length < (closed ? (hasArc ? 2 : 3) : 2)) continue;
    polygons.push({
      kind: 'polygon',
      points: pts,
      ...(hasArc ? { bulges: closed ? bulges : [...bulges, 0] } : {}),
      closed,
      pending: false,
    });
  }

  return polygons;
}

function shapesToBooleanOperands(shapes: readonly SketchShape[]): SketchBooleanOperand[] {
  const operands: SketchBooleanOperand[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i];
    if (shape.construction || shape.kind === 'bezier' || shape.kind === 'text') continue;
    if (closedShapeToRing(shape) === null) continue;
    operands.push({
      id: `operand-${i}`,
      kind: 'shapes',
      shapes: [shape],
    });
  }
  return operands;
}

// ---------------------------------------------------------------------------
// 2D Sketch Boolean Engine — Delegated to @barocss/cad-model v0.5.0 (#3513)
// ---------------------------------------------------------------------------

/**
 * Evaluate a 2D Sketch Boolean operation (`union`, `subtract`, `intersect`, `exclude`)
 * across 2+ closed sketch shapes directly via `@barocss/cad-model/sketch/vectorNetwork` v0.5.0.
 */
export function evaluateSketchBoolean2D(
  op: SketchBooleanOp,
  shapes: readonly SketchShape[],
): SketchBooleanResult | VectorNetworkRefusal {
  const operands = shapesToBooleanOperands(shapes);
  if (operands.length < 2) {
    return { ok: false, reason: srT('sketch.reason.booleanNeedTwoShapes') };
  }

  const sdkRes = sdkEvaluateSketchBoolean2D(operands, op);
  const validRegions = sdkRes.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) {
    if (op === 'intersect') {
      return { ok: true, op, loops: [], area: 0, dissolvedWalls: [] };
    }
    return {
      ok: false,
      reason: srT('sketch.reason.booleanEmptyRegion', { op }),
    };
  }

  const loops: P2[][] = [];
  for (const region of validRegions) {
    const outerRing = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
    if (outerRing.length >= 3 && Math.abs(signedArea(outerRing)) >= MIN_REGION_AREA_MM2) {
      loops.push(outerRing);
    }
    for (const hole of region.holes ?? []) {
      const holeRing = sampleLoop(hole).map(p => [p[0], p[1]] as P2);
      if (holeRing.length >= 3 && Math.abs(signedArea(holeRing)) >= MIN_REGION_AREA_MM2) {
        loops.push(holeRing);
      }
    }
  }
  if (loops.length === 0) {
    if (op === 'intersect') {
      return { ok: true, op, loops: [], area: 0, dissolvedWalls: [] };
    }
    return {
      ok: false,
      reason: srT('sketch.reason.booleanEmptyRegion', { op }),
    };
  }

  const elemRegions: VectorNetworkRegion[] = sdkRes.elementaryRegions
    .map(r => {
      const ring = sampleLoop(r.outer).map(p => [p[0], p[1]] as P2);
      return {
        id: r.id,
        ring,
        area: Math.abs(r.area),
        centroid: r.centroid ?? polygonCentroid(ring),
        sourceEntityIds: [...(r.sourceEntityIds ?? [])],
      };
    })
    .filter(r => r.ring.length >= 3 && r.area >= MIN_REGION_AREA_MM2);

  const dissolvedWalls = computeDissolvedSharedWalls(elemRegions, sdkRes.selectedElementaryIds);

  return {
    ok: true,
    op,
    loops,
    area: Math.abs(sdkRes.area),
    dissolvedWalls,
  };
}

/**
 * Simplifies collinear polyline runs into a clean closed `Polygon`.
 */
export function simplifyAndFitArcLoop(rawLoop: readonly P2[]): Polygon {
  const cleaned: P2[] = [];
  const m = rawLoop.length;
  for (let i = 0; i < m; i++) {
    const prev = rawLoop[(i - 1 + m) % m];
    const curr = rawLoop[i];
    const next = rawLoop[(i + 1) % m];
    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    const cosA = (dx1 * dx2 + dy1 * dy2) / (l1 * l2);
    if (cosA > 0.99985) continue;
    cleaned.push(curr);
  }
  const pts = cleaned.length >= 3 ? cleaned : [...rawLoop];
  return {
    kind: 'polygon',
    points: pts.map(p => [round2(p[0]), round2(p[1])]),
    closed: true,
    pending: false,
  };
}

export function isClosedExtractableShape(shape: SketchShape | undefined): boolean {
  if (!shape) return false;
  if (shape.kind === 'rectangle' || shape.kind === 'circle' || shape.kind === 'slot') return true;
  if (shape.kind === 'polygon' && shape.closed) {
    if (shape.points.length >= 3) return true;
    if (
      shape.points.length === 2 &&
      (Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-6)) || Boolean(shape.beziers?.some(Boolean)))
    ) {
      return true;
    }
  }
  return false;
}

export function isClosedBooleanShape(shape: SketchShape | undefined): boolean {
  if (!shape || shape.construction) return false;
  return isClosedExtractableShape(shape);
}

function boxesIntersect2D(
  a: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
  b: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
  tol = 1e-3,
): boolean {
  return (
    a.minX <= b.maxX + tol &&
    a.maxX >= b.minX - tol &&
    a.minY <= b.maxY + tol &&
    a.maxY >= b.minY - tol
  );
}

/**
 * Connected-component BFS over bounding-box overlap starting from `anchorIdx`.
 * Returns `anchorIdx` first followed by all transitively overlapping indices in ascending order.
 */
function collectConnectedOverlapComponent(
  allShapes: readonly SketchShape[],
  candidateIndices: readonly number[],
  anchorIdx: number,
): number[] {
  const boundsByIdx = new Map<number, NonNullable<ReturnType<typeof computeShapeBounds>>>();
  for (const idx of candidateIndices) {
    const b = computeShapeBounds(allShapes[idx]!);
    if (b) boundsByIdx.set(idx, b);
  }
  if (!boundsByIdx.has(anchorIdx)) return [];

  const visited = new Set<number>([anchorIdx]);
  const queue: number[] = [anchorIdx];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currBox = boundsByIdx.get(curr);
    if (!currBox) continue;
    for (const idx of candidateIndices) {
      if (visited.has(idx)) continue;
      const nextBox = boundsByIdx.get(idx);
      if (!nextBox) continue;
      if (boxesIntersect2D(currBox, nextBox)) {
        visited.add(idx);
        queue.push(idx);
      }
    }
  }
  const rest = [...visited].filter(i => i !== anchorIdx).sort((a, b) => a - b);
  return [anchorIdx, ...rest];
}

/**
 * Resolves which closed non-construction shape indices a 2D Boolean should operate on:
 * - If `>= 2` closed shapes are selected, operate ONLY on those selected closed indices (preserving all other shapes).
 * - If `< 2` closed shapes are selected and the sketch has exactly 2 closed shapes, use those 2.
 * - If `< 2` closed shapes are selected and `> 2` closed shapes exist, run a connected-component BFS
 *   (transitive closure of bounding-box overlap starting from `anchorIdx`) so chained overlapping shapes
 *   (`A ↔ B ↔ C`) merge in 1 click while truly disjoint shapes stay untouched!
 */
export function resolveBooleanTargetIndices(
  allShapes: readonly SketchShape[],
  selectedShapeIndices?: readonly number[],
  activeShapeIndex?: number,
): number[] {
  const closedIndices: number[] = [];
  allShapes.forEach((sh, idx) => {
    if (isClosedBooleanShape(sh)) closedIndices.push(idx);
  });
  if (closedIndices.length < 2) return [];

  const selectedClosed: number[] = [];
  const seen = new Set<number>();
  for (const idx of selectedShapeIndices ?? []) {
    if (Number.isInteger(idx) && idx >= 0 && idx < allShapes.length && !seen.has(idx) && isClosedBooleanShape(allShapes[idx])) {
      seen.add(idx);
      selectedClosed.push(idx);
    }
  }
  if (selectedClosed.length >= 2) return selectedClosed;
  if (closedIndices.length === 2) return closedIndices;

  const anchorIdx =
    selectedClosed.length === 1
      ? selectedClosed[0]!
      : activeShapeIndex !== undefined && isClosedBooleanShape(allShapes[activeShapeIndex])
        ? activeShapeIndex
        : -1;
  if (anchorIdx < 0) return [];
  const component = collectConnectedOverlapComponent(allShapes, closedIndices, anchorIdx);
  return component.length >= 2 ? component : [];
}

/**
 * Resolves target closed shape indices (normal OR construction) for Outer Boundary Extraction (`외곽선 추출`).
 * - If `>= 2` extractable closed shapes are explicitly selected → use those exact indices.
 * - If `1` extractable closed shape is explicitly selected → expand via connected-component BFS
 *   (returns the connected overlapping cluster, or `[idx]` if standalone).
 * - Otherwise → resolve the connected overlapping cluster from `activeShapeIndex` (or any overlapping
 *   cluster, or construction closed shapes if present).
 */
export function resolveOuterBoundaryTargetIndices(
  allShapes: readonly SketchShape[],
  selectedShapeIndices?: readonly number[],
  activeShapeIndex?: number,
): number[] {
  const extractableIndices: number[] = [];
  allShapes.forEach((sh, idx) => {
    if (isClosedExtractableShape(sh)) extractableIndices.push(idx);
  });
  if (extractableIndices.length === 0) return [];

  const selectedExtractable: number[] = [];
  const seen = new Set<number>();
  for (const idx of selectedShapeIndices ?? []) {
    if (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx < allShapes.length &&
      !seen.has(idx) &&
      isClosedExtractableShape(allShapes[idx])
    ) {
      seen.add(idx);
      selectedExtractable.push(idx);
    }
  }
  if (selectedExtractable.length >= 2) return selectedExtractable;
  if (selectedExtractable.length === 1) {
    const pickedIdx = selectedExtractable[0]!;
    if (allShapes[pickedIdx]?.construction) {
      const constructionOnly = extractableIndices.filter(idx => Boolean(allShapes[idx]?.construction));
      const constComp = collectConnectedOverlapComponent(allShapes, constructionOnly, pickedIdx);
      if (constComp.length >= 2) return constComp;
    }
    const comp = collectConnectedOverlapComponent(allShapes, extractableIndices, pickedIdx);
    return comp.length > 0 ? comp : selectedExtractable;
  }

  const constructionClosed = extractableIndices.filter(idx => Boolean(allShapes[idx]?.construction));
  const anchorIdx =
    activeShapeIndex !== undefined && isClosedExtractableShape(allShapes[activeShapeIndex])
      ? activeShapeIndex
      : constructionClosed.length > 0
        ? constructionClosed[0]!
        : extractableIndices[extractableIndices.length - 1]!;

  const primaryComp = collectConnectedOverlapComponent(allShapes, extractableIndices, anchorIdx);
  if (primaryComp.length >= 2) return primaryComp;

  // Scan for the largest overlapping cluster among all extractable shapes
  const visitedAll = new Set<number>(primaryComp);
  let bestCluster: number[] = primaryComp;
  for (const idx of extractableIndices) {
    if (visitedAll.has(idx)) continue;
    const comp = collectConnectedOverlapComponent(allShapes, extractableIndices, idx);
    for (const c of comp) visitedAll.add(c);
    if (comp.length > bestCluster.length) bestCluster = comp;
  }
  if (bestCluster.length >= 2) return bestCluster;
  if (constructionClosed.length >= 1) return [constructionClosed[0]!];
  return [anchorIdx];
}

function stripConstructionFlag(shape: SketchShape): SketchShape {
  if (!shape.construction) return shape;
  const copy = { ...shape };
  delete copy.construction;
  return copy;
}

/**
 * Convert an analytic `LoopSegment[]` (exact lines + circular arcs) into a closed solid `Polygon`,
 * preserving exact circular arc bulges (`Math.tan(sweep / 4)`) and 2-vertex curved loops.
 */
function loopSegmentsToSolidPolygon(loop: readonly LoopSegmentLike[]): Polygon | null {
  if (loop.length === 0) return null;
  const pts: [number, number][] = [];
  const bulges: number[] = [];
  const n = loop.length;
  const SEG_MIN_LEN = 1e-4;
  for (let i = 0; i < n; i++) {
    const seg = loop[i];
    const next = loop[(i + 1) % n];
    const a: P2 = [round6(Number(seg.start[0])), round6(Number(seg.start[1]))];
    const b: P2 = [round6(Number(next.start[0])), round6(Number(next.start[1]))];
    if (!Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
      return null;
    }
    const chordLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg.kind === 'arc' && 'center' in seg) {
      const c: P2 = [Number(seg.center[0]), Number(seg.center[1])];
      const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
      if (!Number.isFinite(r) || r < EPS) {
        if (chordLen <= SEG_MIN_LEN) continue;
        pts.push([a[0], a[1]]);
        bulges.push(0);
        continue;
      }
      const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
      let sweep = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
      if (seg.direction === 'ccw') {
        while (sweep <= 1e-9) sweep += 2 * Math.PI;
      } else {
        while (sweep >= -1e-9) sweep -= 2 * Math.PI;
      }
      if (Math.abs(sweep) >= 2 * Math.PI - 1e-5) {
        // Full 360° circle -> split into two exact 180° semicircular arcs (2-vertex curved loop)
        const midAngle = a0 + sweep * 0.5;
        const midPt: [number, number] = [round6(c[0] + r * Math.cos(midAngle)), round6(c[1] + r * Math.sin(midAngle))];
        const semiBulge = seg.direction === 'ccw' ? 1 : -1;
        pts.push([a[0], a[1]], midPt);
        bulges.push(semiBulge, semiBulge);
      } else {
        if (chordLen <= SEG_MIN_LEN) continue;
        pts.push([a[0], a[1]]);
        bulges.push(Math.tan(sweep / 4));
      }
    } else {
      if (chordLen <= SEG_MIN_LEN) continue;
      pts.push([a[0], a[1]]);
      bulges.push(0);
    }
  }
  // Remove any wrap-around duplicate vertex so solver/engine never sees a collapsed zero-length edge
  while (pts.length >= 2) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (Math.hypot(last[0] - first[0], last[1] - first[1]) <= SEG_MIN_LEN) {
      pts.pop();
      bulges.pop();
    } else {
      break;
    }
  }
  const hasArc = bulges.some(b => Math.abs(b) > EPS);
  if (pts.length < (hasArc ? 2 : 3)) return null;
  return {
    kind: 'polygon',
    points: pts,
    ...(hasArc ? { bulges } : {}),
    closed: true,
    pending: false,
  };
}

export interface ExtractOuterBoundaryResult {
  readonly ok: true;
  readonly next: SketchState;
  readonly extractedCount: number;
  readonly preservedConstructionCount: number;
  readonly newIndices: readonly number[];
  readonly area: number;
}

export interface SketchDerivedOp {
  readonly id: string;
  readonly kind: 'outer-boundary' | SketchBooleanOp;
  readonly sourceIds: readonly string[];
  readonly resultIds: readonly string[];
}

type SketchWithDerivedOps = SketchState & { readonly derivedOps?: readonly SketchDerivedOp[] };

let derivedTagCounter = 1;
function ensureShapeDerivedId(shape: SketchShape, prefix: string): { readonly shape: SketchShape; readonly id: string } {
  const existing = shape.ids?.[0];
  if (typeof existing === 'string' && existing.length > 0) {
    return { shape, id: existing };
  }
  const id = `${prefix}_${derivedTagCounter++}`;
  return { shape: { ...shape, ids: [id] }, id };
}

export function getSketchDerivedOps(sketch: SketchState): readonly SketchDerivedOp[] {
  return (sketch as SketchWithDerivedOps).derivedOps ?? [];
}

export function withSketchDerivedOps(sketch: SketchState, ops: readonly SketchDerivedOp[]): SketchState {
  if (ops.length === 0) {
    if (!(sketch as SketchWithDerivedOps).derivedOps?.length) return sketch;
    const next = { ...(sketch as SketchWithDerivedOps) };
    delete (next as { derivedOps?: readonly SketchDerivedOp[] }).derivedOps;
    return next;
  }
  return { ...(sketch as SketchWithDerivedOps), derivedOps: ops } as SketchState;
}

function computeOuterBoundaryPolygonsFromSources(sources: readonly SketchShape[]): SketchShape[] {
  const solidOperandsShapes = sources.map(stripConstructionFlag);
  if (solidOperandsShapes.length === 1) {
    const single = solidOperandsShapes[0]!;
    const ring = closedShapeToRing(single);
    if (!ring || Math.abs(signedArea(ring)) < MIN_REGION_AREA_MM2) return [];
    return [single];
  }
  const operands = shapesToBooleanOperands(solidOperandsShapes);
  if (operands.length < 2) return [];
  const sdkRes = sdkEvaluateSketchBoolean2D(operands, 'union');
  const validRegions = sdkRes.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) return [];
  const candidates = validRegions
    .map(region => {
      const ring = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
      const outerArea = ring.length >= 3 ? Math.abs(signedArea(ring)) : 0;
      const probe: P2 = region.interiorPoint ?? polygonCentroid(ring);
      return { region, ring, outerArea, probe };
    })
    .filter(c => c.ring.length >= 3 && c.outerArea >= MIN_REGION_AREA_MM2);
  const outermost = candidates.filter((cand, i) =>
    !candidates.some((other, j) =>
      i !== j &&
      other.outerArea > cand.outerArea + MIN_REGION_AREA_MM2 &&
      pointInPolygon(cand.probe, other.ring),
    ),
  );
  const chosen = outermost.length > 0 ? outermost : candidates;
  return chosen.map(item => loopSegmentsToSolidPolygon(item.region.outer) ?? simplifyAndFitArcLoop(item.ring));
}

function computeBooleanPolygonsFromSources(op: SketchBooleanOp, sources: readonly SketchShape[], id: string): SketchShape[] {
  const solidOperandsShapes = sources.map(stripConstructionFlag);
  const operands = shapesToBooleanOperands(solidOperandsShapes);
  if (operands.length < 2) return [];
  const sdkGroup = createSketchBooleanGroup(id, op, operands);
  const { network, evaluated } = sdkFlattenSketchBooleanGroup(sdkGroup);
  const validRegions = evaluated.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) return [];
  let polys: SketchShape[] = sdkNetworkToPolygons(network).filter(poly => {
    const ring = closedShapeToRing(poly);
    return ring !== null && Math.abs(signedArea(ring)) >= MIN_REGION_AREA_MM2;
  });
  if (polys.length === 0) {
    const fallback: SketchShape[] = [];
    for (const region of validRegions) {
      const outerRing = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
      if (outerRing.length >= 3 && Math.abs(signedArea(outerRing)) >= MIN_REGION_AREA_MM2) {
        fallback.push(loopSegmentsToSolidPolygon(region.outer) ?? simplifyAndFitArcLoop(outerRing));
      }
      for (const hole of region.holes ?? []) {
        const holeRing = sampleLoop(hole).map(p => [p[0], p[1]] as P2);
        if (holeRing.length >= 3 && Math.abs(signedArea(holeRing)) >= MIN_REGION_AREA_MM2) {
          fallback.push(loopSegmentsToSolidPolygon(hole) ?? simplifyAndFitArcLoop(holeRing));
        }
      }
    }
    polys = fallback;
  }
  return polys;
}

/**
 * Re-evaluates all live associative Outer Boundary and 2D Boolean derived operations whenever
 * any construction source shape is moved, resized, or edited — updating result contours in place
 * while preserving the user's active edited shape and selection.
 */
export function syncSketchDerivedOps(sketch: SketchState, prevSketch?: SketchState): SketchState {
  const ops = getSketchDerivedOps(sketch);
  if (ops.length === 0) return sketch;

  const prevShapes = prevSketch ? getSketchShapes(prevSketch) : null;
  let shapes = [...getSketchShapes(sketch)];
  const activeShape = sketch.shape;
  const activeId0 = activeShape?.ids?.[0];
  let activeIdx = activeShape ? shapes.indexOf(activeShape) : -1;
  let mutated = false;
  const nextOps: SketchDerivedOp[] = [];

  for (const op of ops) {
    const srcIndices = op.sourceIds
      .map(sid => shapes.findIndex(sh => sh.ids?.[0] === sid))
      .filter(i => i >= 0);
    const resIndices = op.resultIds
      .map(rid => shapes.findIndex(sh => sh.ids?.[0] === rid))
      .filter(i => i >= 0);
    const minSources = op.kind === 'outer-boundary' ? 1 : 2;
    // Prune op if required sources were deleted or if the user explicitly deleted all result shapes.
    if (srcIndices.length < minSources || (op.resultIds.length > 0 && resIndices.length === 0)) {
      mutated = true;
      continue;
    }
    if (prevShapes) {
      const anySourceChanged = op.sourceIds.some(sid => {
        const curSrc = shapes.find(sh => sh.ids?.[0] === sid);
        const prevSrc = prevShapes.find(sh => sh.ids?.[0] === sid);
        return curSrc !== prevSrc;
      });
      if (!anySourceChanged) {
        nextOps.push(op);
        continue;
      }
    }
    const sources = srcIndices.map(i => shapes[i]!);
    const recomputed = op.kind === 'outer-boundary'
      ? computeOuterBoundaryPolygonsFromSources(sources)
      : computeBooleanPolygonsFromSources(op.kind, sources, op.id);
    if (recomputed.length === 0) {
      if (resIndices.length > 0) {
        const resSet = new Set(resIndices);
        shapes = shapes.filter((_, i) => !resSet.has(i));
        mutated = true;
      }
      if (activeId0) {
        activeIdx = shapes.findIndex(sh => sh.ids?.[0] === activeId0);
      } else if (activeShape) {
        activeIdx = shapes.indexOf(activeShape);
      }
      nextOps.push({ ...op, resultIds: [] });
      continue;
    }
    const taggedResults: SketchShape[] = [];
    const nextResultIds: string[] = [];
    recomputed.forEach((sh, k) => {
      const rid = op.resultIds[k] ?? `${op.id}_res_${derivedTagCounter++}`;
      taggedResults.push({ ...sh, ids: [rid] });
      nextResultIds.push(rid);
    });
    const resSet = new Set(resIndices);
    const insertAt = resIndices.length > 0 ? Math.min(...resIndices) : shapes.length;
    const rebuilt: SketchShape[] = [];
    let inserted = false;
    for (let i = 0; i < shapes.length; i++) {
      if (i === insertAt && !inserted) {
        rebuilt.push(...taggedResults);
        inserted = true;
      }
      if (!resSet.has(i)) rebuilt.push(shapes[i]!);
    }
    if (!inserted) rebuilt.push(...taggedResults);
    shapes = rebuilt;
    if (activeId0) {
      const found = shapes.findIndex(sh => sh.ids?.[0] === activeId0);
      if (found >= 0) activeIdx = found;
    } else if (activeShape) {
      const found = shapes.indexOf(activeShape);
      if (found >= 0) activeIdx = found;
    }
    mutated = true;
    nextOps.push({ ...op, resultIds: nextResultIds });
  }

  if (!mutated) return sketch;
  const clampedActive = activeIdx >= 0 && activeIdx < shapes.length ? activeIdx : shapes.length - 1;
  const applied = applyShapesToSketch(sketch, shapes, clampedActive);
  return withSketchDerivedOps(applied, nextOps);
}

/**
 * Extract Outermost Solid Silhouette (`외곽선 추출`) from normal and/or construction closed shapes.
 * - Evaluates 2D union (temporarily treating construction shapes as solid operands).
 * - Keeps ONLY the outermost positive-area silhouette loop(s), discarding internal crossing segments
 *   and interior hole loops while preserving exact analytic lines & circular arcs.
 * - Non-destructive source preservation: ALL source shapes in the extracted cluster are preserved
 *   as construction reference guides (`construction: true`), and the extracted solid silhouette is
 *   appended as the new active solid profile so users can keep adjusting source shapes and re-extracting.
 */
export function extractSketchOuterBoundary(
  sketch: SketchState,
  options?: { readonly selectedShapeIndices?: readonly number[] },
): ExtractOuterBoundaryResult | VectorNetworkRefusal {
  const allShapes = getSketchShapes(sketch);
  const activeShapeIndex = sketch.shape ? allShapes.indexOf(sketch.shape) : -1;
  const targetIndices = resolveOuterBoundaryTargetIndices(
    allShapes,
    options?.selectedShapeIndices,
    activeShapeIndex >= 0 ? activeShapeIndex : undefined,
  );
  if (targetIndices.length === 0) {
    return { ok: false, reason: srT('sketch.reason.outerBoundaryNeedClosed') };
  }

  const targetSet = new Set<number>(targetIndices);
  const sources = targetIndices.map(idx => allShapes[idx]!);
  const solidOperandsShapes = sources.map(stripConstructionFlag);

  let extractedSolids: SketchShape[] = [];
  let totalArea = 0;

  if (solidOperandsShapes.length === 1) {
    const single = solidOperandsShapes[0]!;
    const ring = closedShapeToRing(single);
    if (!ring) {
      return { ok: false, reason: srT('sketch.reason.outerBoundaryEmpty') };
    }
    totalArea = Math.abs(signedArea(ring));
    if (totalArea < MIN_REGION_AREA_MM2) {
      return { ok: false, reason: srT('sketch.reason.outerBoundaryEmpty') };
    }
    extractedSolids = [single];
  } else {
    const operands = shapesToBooleanOperands(solidOperandsShapes);
    if (operands.length < 2) {
      return { ok: false, reason: srT('sketch.reason.outerBoundaryEmpty') };
    }
    const sdkRes = sdkEvaluateSketchBoolean2D(operands, 'union');
    const validRegions = sdkRes.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
    if (validRegions.length === 0) {
      return { ok: false, reason: srT('sketch.reason.outerBoundaryEmpty') };
    }

    // Sample outer loops to filter out any island strictly nested inside another region's outer loop
    const candidates = validRegions
      .map(region => {
        const ring = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
        const outerArea = ring.length >= 3 ? Math.abs(signedArea(ring)) : 0;
        const probe: P2 = region.interiorPoint ?? polygonCentroid(ring);
        return { region, ring, outerArea, probe };
      })
      .filter(c => c.ring.length >= 3 && c.outerArea >= MIN_REGION_AREA_MM2);

    const outermost = candidates.filter((cand, i) =>
      !candidates.some((other, j) =>
        i !== j &&
        other.outerArea > cand.outerArea + MIN_REGION_AREA_MM2 &&
        pointInPolygon(cand.probe, other.ring),
      ),
    );

    const chosen = outermost.length > 0 ? outermost : candidates;
    for (const item of chosen) {
      const analyticPoly = loopSegmentsToSolidPolygon(item.region.outer);
      const poly = analyticPoly ?? simplifyAndFitArcLoop(item.ring);
      extractedSolids.push(poly);
      totalArea += item.outerArea;
    }
  }

  if (extractedSolids.length === 0) {
    return { ok: false, reason: srT('sketch.reason.outerBoundaryEmpty') };
  }

  let preservedConstructionCount = 0;
  const keptShapes: SketchShape[] = [];
  const sourceIds: string[] = [];
  allShapes.forEach((sh, idx) => {
    if (!targetSet.has(idx)) {
      keptShapes.push(sh);
    } else {
      preservedConstructionCount++;
      const asGuide = sh.construction ? sh : { ...sh, construction: true as const };
      const tagged = ensureShapeDerivedId(asGuide, 'ob_src');
      sourceIds.push(tagged.id);
      keptShapes.push(tagged.shape);
    }
  });

  const opId = `outer_${derivedTagCounter++}`;
  const resultIds: string[] = [];
  const taggedExtracted = extractedSolids.map(sh => {
    const tagged = ensureShapeDerivedId(sh, `${opId}_res`);
    resultIds.push(tagged.id);
    return tagged.shape;
  });

  const newIndices = taggedExtracted.map((_, k) => keptShapes.length + k);
  const nextShapes: SketchShape[] = [...keptShapes, ...taggedExtracted];
  const nextActiveIndex = newIndices[newIndices.length - 1] ?? 0;
  const applied = applyShapesToSketch(sketch, nextShapes, nextActiveIndex);
  const prevOps = getSketchDerivedOps(sketch);
  const nextSketch = withSketchDerivedOps(
    {
      ...applied,
      picked: [],
      editDim: null,
      selectedRegionIds: undefined,
    },
    [...prevOps, { id: opId, kind: 'outer-boundary', sourceIds, resultIds }],
  );
  return {
    ok: true,
    next: nextSketch,
    extractedCount: taggedExtracted.length,
    preservedConstructionCount,
    newIndices,
    area: Math.round(totalArea * 100) / 100,
  };
}

/**
 * 1-click Flatten to Vector Network — delegated to `@barocss/cad-model` v0.5.0 `flattenSketchBooleanGroup`.
 * Preserves exact `Line` and circular `Arc` segments with zero `0 mm²` degenerate slivers.
 * Uses canonical `getSketchShapes(sketch)` order and leaves all non-source shapes 100% untouched.
 */
export function flattenSketchBooleanGroup(
  sketch: SketchState,
  group: SketchBooleanGroup,
  options?: { readonly preserveSourcesAsConstruction?: boolean },
): { ok: true; next: SketchState; flattenedCount: number } | VectorNetworkRefusal {
  const allShapes = getSketchShapes(sketch);
  const uniqueSourceIndices: number[] = [];
  const sourceSet = new Set<number>();
  for (const idx of group.sourceIndices) {
    if (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx < allShapes.length &&
      !sourceSet.has(idx) &&
      isClosedBooleanShape(allShapes[idx])
    ) {
      sourceSet.add(idx);
      uniqueSourceIndices.push(idx);
    }
  }
  const sources = uniqueSourceIndices.map(idx => allShapes[idx]!);
  const operands = shapesToBooleanOperands(sources);
  if (operands.length < 2) {
    return { ok: false, reason: srT('sketch.reason.booleanNeedTwoShapes') };
  }

  const sdkGroup = createSketchBooleanGroup(group.id, group.op, operands);
  const { network, evaluated } = sdkFlattenSketchBooleanGroup(sdkGroup);
  const validRegions = evaluated.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  const allowEmptyLiveIntersect = Boolean(options?.preserveSourcesAsConstruction && group.op === 'intersect');
  if (validRegions.length === 0 && !allowEmptyLiveIntersect) {
    return { ok: false, reason: srT('sketch.reason.booleanFlattenNoRegions') };
  }

  let flattenedPolygons: SketchShape[] = [];
  if (validRegions.length > 0) {
    flattenedPolygons = sdkNetworkToPolygons(network).filter(poly => {
      const ring = closedShapeToRing(poly);
      return ring !== null && Math.abs(signedArea(ring)) >= MIN_REGION_AREA_MM2;
    });
    if (flattenedPolygons.length === 0) {
      // Fallback to exact evaluated region boundaries when pinch/degree-4 vertices prevent greedy edge walking
      const fallbackPolys: Polygon[] = [];
      for (const region of validRegions) {
        const outerRing = sampleLoop(region.outer).map(p => [p[0], p[1]] as P2);
        if (outerRing.length >= 3 && Math.abs(signedArea(outerRing)) >= MIN_REGION_AREA_MM2) {
          fallbackPolys.push(loopSegmentsToSolidPolygon(region.outer) ?? simplifyAndFitArcLoop(outerRing));
        }
        for (const hole of region.holes ?? []) {
          const holeRing = sampleLoop(hole).map(p => [p[0], p[1]] as P2);
          if (holeRing.length >= 3 && Math.abs(signedArea(holeRing)) >= MIN_REGION_AREA_MM2) {
            fallbackPolys.push(loopSegmentsToSolidPolygon(hole) ?? simplifyAndFitArcLoop(holeRing));
          }
        }
      }
      flattenedPolygons = fallbackPolys;
    }
    if (flattenedPolygons.length === 0 && !allowEmptyLiveIntersect) {
      return { ok: false, reason: srT('sketch.reason.booleanFlattenNoRegions') };
    }
  }

  if (options?.preserveSourcesAsConstruction) {
    const keptShapes: SketchShape[] = [];
    const sourceIdByIndex = new Map<number, string>();
    allShapes.forEach((sh, idx) => {
      if (!sourceSet.has(idx)) {
        keptShapes.push(sh);
      } else {
        const asGuide = sh.construction ? sh : { ...sh, construction: true as const };
        const tagged = ensureShapeDerivedId(asGuide, `bool_${group.op}_src`);
        sourceIdByIndex.set(idx, tagged.id);
        keptShapes.push(tagged.shape);
      }
    });
    // Preserve exact operand order from `uniqueSourceIndices` so non-commutative `subtract`
    // (`A - B - C`) keeps its base operand FIRST on live preview and subsequent re-evaluations (#1576).
    const sourceIds: string[] = uniqueSourceIndices
      .map(idx => sourceIdByIndex.get(idx))
      .filter((id): id is string => Boolean(id));
    const opId = `bool_${group.op}_${derivedTagCounter++}`;
    const resultIds: string[] = [];
    const taggedResults = flattenedPolygons.map(poly => {
      const tagged = ensureShapeDerivedId(poly, `${opId}_res`);
      resultIds.push(tagged.id);
      return tagged.shape;
    });
    const nextShapes: SketchShape[] = [...keptShapes, ...taggedResults];
    const nextActiveIndex = taggedResults.length > 0 ? keptShapes.length : Math.max(0, keptShapes.length - 1);
    const applied = applyShapesToSketch(sketch, nextShapes, nextActiveIndex);
    const prevOps = getSketchDerivedOps(sketch);
    return {
      ok: true,
      flattenedCount: taggedResults.length,
      next: withSketchDerivedOps(
        {
          ...applied,
          picked: [],
          editDim: null,
          selectedRegionIds: undefined,
        },
        [...prevOps, { id: opId, kind: group.op, sourceIds, resultIds }],
      ),
    };
  }

  const untouched = allShapes.filter((_, idx) => !sourceSet.has(idx));
  const nextShapes: SketchShape[] = [...untouched, ...flattenedPolygons];
  const nextActiveIndex = untouched.length;
  const applied = applyShapesToSketch(sketch, nextShapes, nextActiveIndex);
  return {
    ok: true,
    flattenedCount: flattenedPolygons.length,
    next: {
      ...applied,
      picked: [],
      editDim: null,
      selectedRegionIds: undefined,
    },
  };
}

/** Returns the most recent active live 2D boolean derived op on `sketch`, if any (#1319). */
export function getActiveLiveSketchBooleanOp(sketch: SketchState): SketchDerivedOp | null {
  const ops = getSketchDerivedOps(sketch);
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]!;
    if (op.kind !== 'outer-boundary') return op;
  }
  return null;
}

/**
 * Applies or switches a live-associative 2D Boolean (`union | subtract | intersect | exclude`)
 * directly in `SketchState` (`derivedOps`) so it participates in ⌘Z/⌘⇧Z Undo/Redo, survives
 * Finish Sketch / Extrude without needing a separate Flatten click, and handles empty disjoint
 * `intersect` cleanly with 0 contours until sources re-overlap (#1319).
 */
export function applyLiveSketchBoolean(
  sketch: SketchState,
  op: SketchBooleanOp,
  options?: { readonly selectedShapeIndices?: readonly number[] },
): { ok: true; next: SketchState; flattenedCount: number; area: number; opId: string } | VectorNetworkRefusal {
  const allShapes = getSketchShapes(sketch);
  const existingOps = getSketchDerivedOps(sketch);
  const activeBool = getActiveLiveSketchBooleanOp(sketch);

  if (activeBool) {
    const sources = activeBool.sourceIds
      .map(sid => allShapes.find(sh => sh.ids?.[0] === sid))
      .filter((sh): sh is SketchShape => Boolean(sh));
    if (sources.length >= 2) {
      const recomputed = computeBooleanPolygonsFromSources(op, sources, activeBool.id);
      if (recomputed.length === 0 && op !== 'intersect') {
        return { ok: false, reason: srT('sketch.reason.booleanEmptyRegion', { op }) };
      }
      const resIdSet = new Set(activeBool.resultIds);
      const resIndices: number[] = [];
      allShapes.forEach((sh, idx) => {
        if (sh.ids?.[0] && resIdSet.has(sh.ids[0])) resIndices.push(idx);
      });
      const insertAt = resIndices.length > 0 ? Math.min(...resIndices) : allShapes.length;
      const nextResultIds: string[] = [];
      const taggedResults = recomputed.map((sh, k) => {
        const rid = activeBool.resultIds[k] ?? `${activeBool.id}_res_${derivedTagCounter++}`;
        nextResultIds.push(rid);
        return { ...sh, ids: [rid] };
      });
      const resIdxSet = new Set(resIndices);
      const rebuilt: SketchShape[] = [];
      let inserted = false;
      for (let i = 0; i < allShapes.length; i++) {
        if (i === insertAt && !inserted) {
          rebuilt.push(...taggedResults);
          inserted = true;
        }
        if (!resIdxSet.has(i)) rebuilt.push(allShapes[i]!);
      }
      if (!inserted) rebuilt.push(...taggedResults);
      const nextActiveIdx = taggedResults.length > 0
        ? rebuilt.findIndex(sh => sh.ids?.[0] === nextResultIds[0])
        : Math.max(0, rebuilt.length - 1);
      const applied = applyShapesToSketch(sketch, rebuilt, nextActiveIdx >= 0 ? nextActiveIdx : 0);
      const nextOps = existingOps.map(item =>
        item.id === activeBool.id ? { ...item, kind: op, resultIds: nextResultIds } : item,
      );
      let area = 0;
      for (const sh of taggedResults) {
        const ring = closedShapeToRing(sh);
        if (ring) area += Math.abs(signedArea(ring));
      }
      return {
        ok: true,
        flattenedCount: taggedResults.length,
        area: Math.round(area * 100) / 100,
        opId: activeBool.id,
        next: withSketchDerivedOps(
          { ...applied, tool: 'select', picked: [], editDim: null, selectedRegionIds: undefined },
          nextOps,
        ),
      };
    }
  }

  const activeShapeIndex = sketch.shape ? allShapes.indexOf(sketch.shape) : -1;
  const targetIndices = resolveBooleanTargetIndices(
    allShapes,
    options?.selectedShapeIndices,
    activeShapeIndex >= 0 ? activeShapeIndex : undefined,
  );
  if (targetIndices.length < 2) {
    return { ok: false, reason: srT('sketch.reason.booleanNeedTwoShapes') };
  }
  const group: SketchBooleanGroup = {
    id: `bool-${op}-${targetIndices.join('-')}`,
    op,
    sourceIndices: targetIndices,
    active: true,
  };
  const res = flattenSketchBooleanGroup(sketch, group, { preserveSourcesAsConstruction: true });
  if (!res.ok) return res;
  const createdOp = getActiveLiveSketchBooleanOp(res.next);
  const resultIdSet = new Set(createdOp?.resultIds ?? []);
  let area = 0;
  for (const sh of getSketchShapes(res.next)) {
    if (sh.ids?.[0] && resultIdSet.has(sh.ids[0])) {
      const ring = closedShapeToRing(sh);
      if (ring) area += Math.abs(signedArea(ring));
    }
  }
  return {
    ok: true,
    next: { ...res.next, tool: 'select' },
    flattenedCount: res.flattenedCount,
    area: Math.round(area * 100) / 100,
    opId: createdOp?.id ?? group.id,
  };
}

/** Bakes an active live 2D Boolean op so its contours become independent non-associative geometry. */
export function bakeLiveSketchBoolean(sketch: SketchState, opId: string): SketchState {
  const ops = getSketchDerivedOps(sketch);
  const nextOps = ops.filter(item => item.id !== opId);
  return withSketchDerivedOps(sketch, nextOps);
}

/** Releases an active live 2D Boolean op, restoring its construction sources back to solid shapes. */
export function releaseLiveSketchBoolean(sketch: SketchState, opId: string): SketchState {
  const ops = getSketchDerivedOps(sketch);
  const target = ops.find(item => item.id === opId);
  if (!target) return sketch;
  const sourceIdSet = new Set(target.sourceIds);
  const resultIdSet = new Set(target.resultIds);
  const allShapes = getSketchShapes(sketch);
  const nextShapes: SketchShape[] = [];
  for (const sh of allShapes) {
    const id0 = sh.ids?.[0];
    if (id0 && resultIdSet.has(id0)) continue;
    if (id0 && sourceIdSet.has(id0)) {
      nextShapes.push(stripConstructionFlag(sh));
    } else {
      nextShapes.push(sh);
    }
  }
  const nextOps = ops.filter(item => item.id !== opId);
  const applied = applyShapesToSketch(sketch, nextShapes, Math.max(0, nextShapes.length - 1));
  return withSketchDerivedOps(
    { ...applied, picked: [], editDim: null, selectedRegionIds: undefined },
    nextOps,
  );
}

// ---------------------------------------------------------------------------
// Direct Bend Tool (⌘+Drag -> Circular Arc, ⌥+⌘+Drag -> Cubic Bézier)
// ---------------------------------------------------------------------------

/**
 * Bend any straight segment of a Polygon into an exact circular Arc passing through `dragPoint`,
 * delegated to `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 `bendNetworkEdge`.
 * Returns exact bulge + radius `R` badge readout.
 */
export function bendSegmentToCircularArc(
  poly: Polygon,
  edgeIndex: number,
  dragPoint: P2,
): DirectBendArcResult | VectorNetworkRefusal {
  const n = poly.points.length;
  const maxEdge = poly.closed ? n : n - 1;
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= maxEdge) {
    return { ok: false, reason: srT('sketch.reason.bendInvalidSegment') };
  }
  if (!dragPoint.every(Number.isFinite)) {
    return { ok: false, reason: srT('sketch.reason.bendInvalidPoint') };
  }
  const a = poly.points[edgeIndex] as P2;
  const b = poly.points[(edgeIndex + 1) % n] as P2;
  const { network, edgeIds } = polygonToSdkNetwork(poly);
  const bent = bendNetworkEdge(network, edgeIds[edgeIndex], dragPoint, { mode: 'arc' });
  const bulge = bent.edge.kind === 'arc' ? (bent.edge.bulge ?? 0) : 0;
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) {
    return { ok: false, reason: srT('sketch.reason.bendDragAway') };
  }
  if (Math.abs(bulge) > 10) {
    return { ok: false, reason: srT('sketch.reason.bendDragCloser') };
  }
  const arc = arcOf(a, b, bulge);
  const radius = bent.radius ?? arc.radius;
  if (!Number.isFinite(radius) || radius < MIN_RADIUS_MM) {
    return { ok: false, reason: srT('sketch.reason.bendArcTooSmall') };
  }

  const bulges = [...(poly.bulges ?? poly.points.map(() => 0))];
  bulges[edgeIndex] = bulge;
  const lengths = poly.lengths ? { ...poly.lengths } : undefined;
  if (lengths) delete lengths[edgeIndex];
  const next: Polygon = {
    ...poly,
    bulges,
    ...(lengths && Object.keys(lengths).length ? { lengths } : { lengths: undefined }),
  };
  return {
    ok: true,
    shape: next,
    radius: arc.radius,
    bulge,
    readout: `R ${round2(arc.radius)} mm`,
  };
}

/**
 * Bend a segment into a smooth Cubic Bézier (`⌥+⌘+Drag`) with mirror (symmetric) or asymmetric tangent handles.
 * Symmetric mode delegates directly to `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 `bendNetworkEdge`.
 */
export function bendSegmentToCubicBezier(
  a: P2,
  b: P2,
  dragPoint: P2,
  symmetric = true,
): DirectBendBezierResult | VectorNetworkRefusal {
  if (!a.every(Number.isFinite) || !b.every(Number.isFinite) || !dragPoint.every(Number.isFinite)) {
    return { ok: false, reason: srT('sketch.reason.bezierBendInvalidCoords') };
  }
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (chord < EPS) {
    return { ok: false, reason: srT('sketch.reason.bezierBendZeroLength') };
  }
  const mx = (a[0] + b[0]) * 0.5;
  const my = (a[1] + b[1]) * 0.5;
  const defX = dragPoint[0] - mx;
  const defY = dragPoint[1] - my;
  let c1: P2;
  let c2: P2;
  if (symmetric) {
    let net = createVectorNetwork();
    const v0 = addNetworkVertex(net, a, { id: 'v0' });
    net = v0.network;
    const v1 = addNetworkVertex(net, b, { id: 'v1' });
    net = v1.network;
    const e0 = addNetworkEdge(net, v0.vertexId, v1.vertexId, { id: 'e0', kind: 'line' });
    const bent = bendNetworkEdge(e0.network, e0.edgeId, dragPoint, { mode: 'bezier' });
    const cp1 = bent.edge.cp1;
    const cp2 = bent.edge.cp2;
    if (!cp1 || !cp2) {
      return { ok: false, reason: srT('sketch.reason.bezierBendSolveFailed') };
    }
    c1 = [round2(cp1[0]), round2(cp1[1])];
    c2 = [round2(cp2[0]), round2(cp2[1])];
  } else {
    const k = 4 / 3;
    const tProj = Math.max(
      0.15,
      Math.min(0.85, ((dragPoint[0] - a[0]) * (b[0] - a[0]) + (dragPoint[1] - a[1]) * (b[1] - a[1])) / (chord * chord)),
    );
    const w1 = 2 * (1 - tProj);
    const w2 = 2 * tProj;
    c1 = [
      round2(a[0] + (b[0] - a[0]) * 0.25 + defX * k * w1),
      round2(a[1] + (b[1] - a[1]) * 0.25 + defY * k * w1),
    ];
    c2 = [
      round2(a[0] + (b[0] - a[0]) * 0.75 + defX * k * w2),
      round2(a[1] + (b[1] - a[1]) * 0.75 + defY * k * w2),
    ];
  }
  const shape: Extract<SketchShape, { kind: 'bezier' }> = {
    kind: 'bezier',
    poles: [[a[0], a[1]], c1, c2, [b[0], b[1]]],
  };
  return {
    ok: true,
    shape,
    symmetric,
    readout: `Cubic Bézier (${symmetric ? 'Mirror' : 'Asymmetric'}) · H ${round2(Math.hypot(defX, defY))} mm`,
  };
}

// ---------------------------------------------------------------------------
// Per-Vertex Live Corner Radius Handles
// ---------------------------------------------------------------------------

const TWO_PI = Math.PI * 2;
const G1_TANGENT_COS_THRESHOLD = -0.995; // within ~5.7° of 180° -> already G1 smooth

function unitAwayTangentAtCorner(
  a: P2,
  b: P2,
  bulge: number,
  atEnd: 'start' | 'end',
): P2 | null {
  if (Math.abs(bulge) > 1e-5) {
    const arc = arcOf(a, b, bulge);
    if (arc && Number.isFinite(arc.radius) && arc.radius > 1e-5) {
      const sign = arc.sweep >= 0 ? 1 : -1;
      const theta = atEnd === 'start' ? arc.start : arc.start + arc.sweep;
      // Forward unit tangent along a -> b at theta is sign * [-sin(theta), cos(theta)].
      // Away from corner: at start -> +forward; at end -> -forward.
      const dir = atEnd === 'start' ? sign : -sign;
      return [-Math.sin(theta) * dir, Math.cos(theta) * dir];
    }
  }
  const dx = atEnd === 'start' ? b[0] - a[0] : a[0] - b[0];
  const dy = atEnd === 'start' ? b[1] - a[1] : a[1] - b[1];
  const len = Math.hypot(dx, dy);
  return len > 1e-6 ? [dx / len, dy / len] : null;
}

/** Signed sweep from `fromAngle` to `toAngle` following the sign of `arcSweep`. */
function directedSweepDelta(fromAngle: number, toAngle: number, arcSweep: number): number {
  if (arcSweep >= 0) {
    return ((toAngle - fromAngle) % TWO_PI + TWO_PI) % TWO_PI;
  }
  return -(((fromAngle - toAngle) % TWO_PI + TWO_PI) % TWO_PI);
}

interface ArcFilletSolution {
  readonly center: P2;
  readonly pIn: P2;
  readonly pOut: P2;
  readonly filletBulge: number;
  readonly remBulge1: number;
  readonly remBulge2: number;
}

/**
 * Solve exact 2D analytic Line-Arc, Arc-Line, or Arc-Arc tangent fillet circle of radius `r`
 * at polygon vertex `curr` between incoming segment `(prev -> curr, prevBulge)` and outgoing
 * segment `(curr -> next, nextBulge)` (#127).
 */
function solveAnalyticArcCornerFillet(
  prev: P2,
  curr: P2,
  next: P2,
  prevBulge: number,
  nextBulge: number,
  r: number,
): ArcFilletSolution | null {
  if (!Number.isFinite(r) || r < 0.05) return null;
  const u1 = unitAwayTangentAtCorner(prev, curr, prevBulge, 'end');
  const u2 = unitAwayTangentAtCorner(curr, next, nextBulge, 'start');
  if (!u1 || !u2) return null;

  const dot12 = u1[0] * u2[0] + u1[1] * u2[1];
  if (dot12 <= G1_TANGENT_COS_THRESHOLD || dot12 >= 0.999) return null;

  // Incoming forward direction tIn = -u1, outgoing forward direction tOut = u2
  const tInX = -u1[0], tInY = -u1[1];
  const tOutX = u2[0], tOutY = u2[1];
  const turnCross = tInX * tOutY - tInY * tOutX;
  if (Math.abs(turnCross) < 1e-5) return null;

  const leftTurn = turnCross > 0;
  // Interior unit normals pointing into the turn interior (same side as u1 + u2)
  const n1: P2 = leftTurn ? [-tInY, tInX] : [tInY, -tInX];
  const n2: P2 = leftTurn ? [-tOutY, tOutX] : [tOutY, -tOutX];
  const bx = u1[0] + u2[0], by = u1[1] + u2[1];
  const bLen = Math.hypot(bx, by) || 1;
  const bisector: P2 = [bx / bLen, by / bLen];

  const isArc1 = Math.abs(prevBulge) > 1e-5;
  const isArc2 = Math.abs(nextBulge) > 1e-5;
  const arc1 = isArc1 ? arcOf(prev, curr, prevBulge) : null;
  const arc2 = isArc2 ? arcOf(curr, next, nextBulge) : null;
  if (isArc1 && !arc1) return null;
  if (isArc2 && !arc2) return null;

  const len1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
  const len2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);

  // Offset circle radius for an arc edge: internal tangency (R - r) if n points inward toward center,
  // external tangency (R + r) if n points outward away from center.
  const offsetArcRadius = (arc: NonNullable<ReturnType<typeof arcOf>>, n: P2): number | null => {
    const rx = curr[0] - arc.center[0];
    const ry = curr[1] - arc.center[1];
    const rLen = Math.hypot(rx, ry) || 1;
    const dotNR = (n[0] * rx + n[1] * ry) / rLen;
    const rt = dotNR < 0 ? arc.radius - r : arc.radius + r;
    return rt > 1e-4 ? rt : null;
  };

  // Collect candidate fillet centers `C_f` from exact offset locus intersections
  const candidates: P2[] = [];

  if (!arc1 && arc2) {
    // Line (prev -> curr) + Arc (curr -> next)
    const rt = offsetArcRadius(arc2, n2);
    if (rt === null) return null;
    const p0x = curr[0] + n1[0] * r;
    const p0y = curr[1] + n1[1] * r;
    const mx = p0x - arc2.center[0];
    const my = p0y - arc2.center[1];
    const bCoef = 2 * (mx * u1[0] + my * u1[1]);
    const cCoef = mx * mx + my * my - rt * rt;
    const disc = bCoef * bCoef - 4 * cCoef;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    for (const t of [(-bCoef - sq) * 0.5, (-bCoef + sq) * 0.5]) {
      if (t > 1e-4 && t < len1 * 0.94) {
        candidates.push([p0x + u1[0] * t, p0y + u1[1] * t]);
      }
    }
  } else if (arc1 && !arc2) {
    // Arc (prev -> curr) + Line (curr -> next)
    const rt = offsetArcRadius(arc1, n1);
    if (rt === null) return null;
    const p0x = curr[0] + n2[0] * r;
    const p0y = curr[1] + n2[1] * r;
    const mx = p0x - arc1.center[0];
    const my = p0y - arc1.center[1];
    const bCoef = 2 * (mx * u2[0] + my * u2[1]);
    const cCoef = mx * mx + my * my - rt * rt;
    const disc = bCoef * bCoef - 4 * cCoef;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    for (const t of [(-bCoef - sq) * 0.5, (-bCoef + sq) * 0.5]) {
      if (t > 1e-4 && t < len2 * 0.94) {
        candidates.push([p0x + u2[0] * t, p0y + u2[1] * t]);
      }
    }
  } else if (arc1 && arc2) {
    // Arc + Arc exact two-circle intersection
    const r1 = offsetArcRadius(arc1, n1);
    const r2 = offsetArcRadius(arc2, n2);
    if (r1 === null || r2 === null) return null;
    const dx = arc2.center[0] - arc1.center[0];
    const dy = arc2.center[1] - arc1.center[1];
    const d = Math.hypot(dx, dy);
    if (d < 1e-6 || d > r1 + r2 - 1e-6 || d < Math.abs(r1 - r2) + 1e-6) return null;
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const h2 = r1 * r1 - a * a;
    if (h2 < 0) return null;
    const h = Math.sqrt(h2);
    const xm = arc1.center[0] + (a * dx) / d;
    const ym = arc1.center[1] + (a * dy) / d;
    const rx = (-dy * h) / d;
    const ry = (dx * h) / d;
    candidates.push([xm + rx, ym + ry], [xm - rx, ym - ry]);
  } else {
    return null;
  }

  let best: { sol: ArcFilletSolution; score: number } | null = null;
  const idealCenter: P2 = [curr[0] + bisector[0] * r, curr[1] + bisector[1] * r];

  for (const cf of candidates) {
    // Project `cf` onto incoming segment (prev -> curr) to get exact pIn
    let pIn: P2;
    let remBulge1 = 0;
    if (arc1) {
      const vx = cf[0] - arc1.center[0];
      const vy = cf[1] - arc1.center[1];
      const vLen = Math.hypot(vx, vy);
      if (vLen < 1e-6) continue;
      pIn = [arc1.center[0] + (vx / vLen) * arc1.radius, arc1.center[1] + (vy / vLen) * arc1.radius];
      const angPrev = arc1.start;
      const angPin = Math.atan2(pIn[1] - arc1.center[1], pIn[0] - arc1.center[0]);
      const remSweep1 = directedSweepDelta(angPrev, angPin, arc1.sweep);
      const frac1 = Math.abs(remSweep1) / Math.abs(arc1.sweep);
      if (!(frac1 > 0.04 && frac1 < 0.99)) continue;
      remBulge1 = Math.tan(remSweep1 * 0.25);
    } else {
      const tProj = (cf[0] - curr[0]) * u1[0] + (cf[1] - curr[1]) * u1[1];
      if (!(tProj > 1e-3 && tProj < len1 * 0.94)) continue;
      pIn = [curr[0] + u1[0] * tProj, curr[1] + u1[1] * tProj];
    }

    // Project `cf` onto outgoing segment (curr -> next) to get exact pOut
    let pOut: P2;
    let remBulge2 = 0;
    if (arc2) {
      const vx = cf[0] - arc2.center[0];
      const vy = cf[1] - arc2.center[1];
      const vLen = Math.hypot(vx, vy);
      if (vLen < 1e-6) continue;
      pOut = [arc2.center[0] + (vx / vLen) * arc2.radius, arc2.center[1] + (vy / vLen) * arc2.radius];
      const angPout = Math.atan2(pOut[1] - arc2.center[1], pOut[0] - arc2.center[0]);
      const angNext = arc2.start + arc2.sweep;
      const remSweep2 = directedSweepDelta(angPout, angNext, arc2.sweep);
      const frac2 = Math.abs(remSweep2) / Math.abs(arc2.sweep);
      if (!(frac2 > 0.04 && frac2 < 0.99)) continue;
      remBulge2 = Math.tan(remSweep2 * 0.25);
    } else {
      const tProj = (cf[0] - curr[0]) * u2[0] + (cf[1] - curr[1]) * u2[1];
      if (!(tProj > 1e-3 && tProj < len2 * 0.94)) continue;
      pOut = [curr[0] + u2[0] * tProj, curr[1] + u2[1] * tProj];
    }

    // Verify tangency distance to both pIn and pOut matches r within tolerance
    if (Math.abs(Math.hypot(pIn[0] - cf[0], pIn[1] - cf[1]) - r) > 0.08) continue;
    if (Math.abs(Math.hypot(pOut[0] - cf[0], pOut[1] - cf[1]) - r) > 0.08) continue;

    // Exact fillet arc sweep from pIn -> pOut around cf matching turn orientation
    const angIn = Math.atan2(pIn[1] - cf[1], pIn[0] - cf[0]);
    const angOut = Math.atan2(pOut[1] - cf[1], pOut[0] - cf[0]);
    const filletSweep = leftTurn
      ? ((angOut - angIn) % TWO_PI + TWO_PI) % TWO_PI
      : -(((angIn - angOut) % TWO_PI + TWO_PI) % TWO_PI);
    if (Math.abs(filletSweep) < 1e-3 || Math.abs(filletSweep) > Math.PI * 1.1) continue;

    const score = Math.hypot(cf[0] - idealCenter[0], cf[1] - idealCenter[1]);
    if (!best || score < best.score) {
      best = {
        score,
        sol: {
          center: cf,
          pIn: [round2(pIn[0]), round2(pIn[1])],
          pOut: [round2(pOut[0]), round2(pOut[1])],
          filletBulge: Math.tan(filletSweep * 0.25),
          remBulge1,
          remBulge2,
        },
      };
    }
  }

  return best?.sol ?? null;
}

/**
 * Compute on-canvas corner radius handles for selected vertices of a closed polygon,
 * including vertices adjacent to circular Arcs (bulge != 0) using exact kernel `arcOf` tangents (#72, #127).
 * Skips G1-smooth tangent junctions (`dot(u1, u2) <= -0.995`) so smooth rounded corners never spawn duplicate dots!
 */
export function computeVertexCornerHandles(
  poly: Polygon,
  vertexIndices: readonly number[],
  preferredInsetMm?: number,
): VertexCornerHandle[] {
  if (!poly.closed || poly.points.length < 3) return [];
  const n = poly.points.length;
  const handles: VertexCornerHandle[] = [];
  const hasPreferredInset =
    typeof preferredInsetMm === 'number' &&
    Number.isFinite(preferredInsetMm) &&
    preferredInsetMm > 0;
  for (const idx of vertexIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= n) continue;
    const prevIdx = (idx - 1 + n) % n;
    const nextIdx = (idx + 1) % n;
    const prevBulge = poly.bulges?.[prevIdx] ?? 0;
    const nextBulge = poly.bulges?.[idx] ?? 0;
    const prev = poly.points[prevIdx] as P2;
    const curr = poly.points[idx] as P2;
    const next = poly.points[nextIdx] as P2;
    const l1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (l1 < 1 || l2 < 1) continue;
    const u1 = unitAwayTangentAtCorner(prev, curr, prevBulge, 'end');
    const u2 = unitAwayTangentAtCorner(curr, next, nextBulge, 'start');
    if (!u1 || !u2) continue;
    const rawDot = u1[0] * u2[0] + u1[1] * u2[1];
    // Skip G1-smooth tangent junctions (within ~5.7° of 180°) — no bogus duplicate cyan dots! (#127)
    if (rawDot <= G1_TANGENT_COS_THRESHOLD || rawDot >= 0.999) continue;
    const dot = Math.max(-0.999, Math.min(0.999, rawDot));
    const halfAngle = Math.acos(dot) * 0.5;
    const bx = u1[0] + u2[0];
    const by = u1[1] + u2[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < EPS) continue;
    const bisector: P2 = [bx / bLen, by / bLen];
    const maxSetback = Math.min(l1, l2) * 0.45;
    const maxRadius = round2(maxSetback * Math.tan(halfAngle));
    if (maxRadius < MIN_RADIUS_MM) continue;
    const maxInsetForCorner = maxSetback * 0.5;
    const handleOffset = hasPreferredInset
      ? Math.min(preferredInsetMm, maxInsetForCorner)
      : Math.min(maxInsetForCorner, Math.max(3, Math.min(l1, l2) * 0.18));
    handles.push({
      vertexIndex: idx,
      vertex: curr,
      handlePosition: [curr[0] + bisector[0] * handleOffset, curr[1] + bisector[1] * handleOffset],
      bisector,
      maxRadius,
      currentRadius: 0,
    });
  }
  return handles;
}

/**
 * Resolve which polygon corner vertex indices should be filleted during an on-canvas
 * cyan corner-radius handle drag (Wave 62B):
 *   - `altHeld === true` -> `[draggedVertexIndex]` (single-corner override)
 *   - `selectedVertexIndices` has >= 1 valid corner handles AND (includes `draggedVertexIndex` or >= 2 selected)
 *       -> all selected corner handle indices simultaneously
 *   - `selectedVertexIndices.length === 0` -> `allHandleIndices` (all corners simultaneously)
 *   - otherwise -> `[draggedVertexIndex]`
 */
export function resolveCornerDragTargetIndices(
  allHandleIndices: readonly number[],
  draggedVertexIndex: number,
  selectedVertexIndices: readonly number[],
  altHeld: boolean,
): readonly number[] {
  if (altHeld) return [draggedVertexIndex];
  const uniqueAll: number[] = [];
  const allSet = new Set<number>();
  for (const idx of allHandleIndices) {
    if (Number.isInteger(idx) && !allSet.has(idx)) {
      allSet.add(idx);
      uniqueAll.push(idx);
    }
  }
  const validSelected: number[] = [];
  const selSet = new Set<number>();
  for (const idx of selectedVertexIndices) {
    if (Number.isInteger(idx) && allSet.has(idx) && !selSet.has(idx)) {
      selSet.add(idx);
      validSelected.push(idx);
    }
  }
  if (validSelected.length > 0 && (selSet.has(draggedVertexIndex) || validSelected.length >= 2)) {
    return validSelected;
  }
  if (selectedVertexIndices.length === 0) {
    return uniqueAll.length > 0 ? uniqueAll : [draggedVertexIndex];
  }
  return [draggedVertexIndex];
}

function roundCornerAdjacentToArc(poly: Polygon, idx: number, radius: number): Polygon | null {
  const n = poly.points.length;
  if (!poly.closed || n < 3 || idx < 0 || idx >= n) return null;
  const prevIdx = (idx - 1 + n) % n;
  const nextIdx = (idx + 1) % n;
  const prevBulge = poly.bulges?.[prevIdx] ?? 0;
  const nextBulge = poly.bulges?.[idx] ?? 0;
  const prev = poly.points[prevIdx] as P2;
  const curr = poly.points[idx] as P2;
  const next = poly.points[nextIdx] as P2;

  let sol = solveAnalyticArcCornerFillet(prev, curr, next, prevBulge, nextBulge, radius);
  if (!sol) {
    // Clamp radius smoothly to max geometrically valid tangent radius via binary search so drags never spike
    let lo = MIN_RADIUS_MM;
    let hi = radius;
    let best: ArcFilletSolution | null = null;
    for (let iter = 0; iter < 12; iter++) {
      const mid = (lo + hi) * 0.5;
      const cand = solveAnalyticArcCornerFillet(prev, curr, next, prevBulge, nextBulge, mid);
      if (cand) {
        best = cand;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    sol = best;
  }
  if (!sol) return null;

  const nextPoints: [number, number][] = [];
  const nextBulges: number[] = [];
  const origBulges = poly.bulges ?? poly.points.map(() => 0);
  for (let i = 0; i < n; i++) {
    if (i === idx) {
      nextPoints.push([sol.pIn[0], sol.pIn[1]], [sol.pOut[0], sol.pOut[1]]);
      nextBulges.push(sol.filletBulge, sol.remBulge2);
    } else {
      nextPoints.push([poly.points[i][0], poly.points[i][1]]);
      nextBulges.push(i === prevIdx ? sol.remBulge1 : origBulges[i]);
    }
  }
  return {
    ...poly,
    points: nextPoints,
    bulges: nextBulges,
    lengths: undefined,
    radii: undefined,
  };
}

/**
 * Apply a live corner radius `R` across 1 or more selected polygon vertices,
 * supporting both straight-straight and arc-adjacent corners.
 * Processes indices from highest to lowest so earlier vertex indices remain stable.
 */
function hasFinitePolygonGeometry(poly: Polygon): boolean {
  if (!poly.points.length) return false;
  for (const pt of poly.points) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return false;
  }
  if (poly.bulges) {
    for (const b of poly.bulges) {
      if (!Number.isFinite(b)) return false;
    }
  }
  return true;
}

export function applyVertexCornerRadius(
  poly: Polygon,
  vertexIndices: readonly number[],
  radius: number,
  options?: { readonly clampToMax?: boolean },
): { ok: true; shape: Polygon; readout: string } | VectorNetworkRefusal {
  if (!Number.isFinite(radius) || radius < MIN_RADIUS_MM) {
    return { ok: false, reason: srT('sketch.reason.cornerMinRadius') };
  }
  if (!hasFinitePolygonGeometry(poly) || poly.points.length < 3) {
    return { ok: false, reason: srT('sketch.reason.cornerValidEdges') };
  }
  const uniqueDesc = [...new Set(vertexIndices)].sort((a, b) => b - a);
  if (uniqueDesc.length === 0) {
    return { ok: false, reason: srT('sketch.reason.cornerNeedVertex') };
  }
  let current: Polygon = poly;
  let appliedRadius = radius;
  for (const idx of uniqueDesc) {
    const n = current.points.length;
    if (idx < 0 || idx >= n || (!current.closed && (idx <= 0 || idx >= n - 1))) {
      return { ok: false, reason: srT('sketch.reason.cornerIndexOutOfRange') };
    }
    const prevIdx = current.closed ? (idx - 1 + n) % n : idx - 1;
    const nextIdx = current.closed ? (idx + 1) % n : idx + 1;
    if (current.beziers?.[prevIdx] || current.beziers?.[idx]) {
      return { ok: false, reason: srT('sketch.reason.cornerAdjacentBezier') };
    }
    const prev = current.points[prevIdx] as P2;
    const curr = current.points[idx] as P2;
    const next = current.points[nextIdx] as P2;
    const la = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
    const lb = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (!Number.isFinite(la) || !Number.isFinite(lb) || la < 1e-4 || lb < 1e-4) {
      return { ok: false, reason: srT('sketch.reason.cornerEdgesTooShort') };
    }
    const prevBulge = current.bulges?.[prevIdx] ?? 0;
    const nextBulge = current.bulges?.[idx] ?? 0;
    let sol = solveAnalyticCornerFillet(prev, curr, next, prevBulge, nextBulge, radius);
    if (!sol) {
      // Binary search exact max fitting analytic radius so we either clamp (during handle drag) or report exact max R
      let lo = MIN_RADIUS_MM;
      let hi = radius;
      let best: ReturnType<typeof solveAnalyticCornerFillet> = null;
      for (let iter = 0; iter < 16; iter++) {
        const mid = (lo + hi) * 0.5;
        const cand = solveAnalyticCornerFillet(prev, curr, next, prevBulge, nextBulge, mid);
        if (cand) {
          best = cand;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      if (options?.clampToMax && best) {
        sol = best;
        appliedRadius = best.radius;
      } else if (best) {
        return {
          ok: false,
          reason: srT('sketch.reason.cornerRadiusTooLarge', {
            r: round2(radius),
            max: Math.max(MIN_RADIUS_MM, Math.floor(best.radius * 10) / 10),
          }),
        };
      } else {
        return { ok: false, reason: srT('sketch.reason.cornerAlreadySmooth') };
      }
    }
    const origBulges = current.bulges ?? current.points.map(() => 0);
    const origBeziers = current.beziers;
    const nextPoints: [number, number][] = [];
    const nextBulges: number[] = [];
    const nextBeziers: (NonNullable<Polygon['beziers']>[number])[] = [];
    for (let i = 0; i < n; i++) {
      if (i === idx) {
        nextPoints.push([round2(sol.pIn[0]), round2(sol.pIn[1])], [round2(sol.pOut[0]), round2(sol.pOut[1])]);
        if (current.closed || i < n - 1) {
          nextBulges.push(sol.filletBulge, sol.remBulge2);
          if (origBeziers) nextBeziers.push(null, origBeziers[i] ?? null);
        }
      } else {
        nextPoints.push([current.points[i][0], current.points[i][1]]);
        if (current.closed || i < n - 1) {
          nextBulges.push(i === prevIdx ? sol.remBulge1 : (origBulges[i] ?? 0));
          if (origBeziers) nextBeziers.push(origBeziers[i] ?? null);
        } else if (!current.closed) {
          nextBulges.push(0);
          if (origBeziers) nextBeziers.push(null);
        }
      }
    }
    const hasAnyBezier = origBeziers ? nextBeziers.some(b => b !== null) : false;
    const candidate: Polygon = {
      ...current,
      points: nextPoints,
      bulges: nextBulges,
      ...(hasAnyBezier ? { beziers: nextBeziers } : { beziers: undefined }),
      // Clear solver tangents/lengths/radii that would under-constrain oblique corners into outward loops
      tangents: undefined,
      lengths: undefined,
      radii: undefined,
      expressions: undefined,
    };
    if (!hasFinitePolygonGeometry(candidate)) {
      return { ok: false, reason: srT('sketch.reason.cornerNonFinite') };
    }
    current = candidate;
  }
  return {
    ok: true,
    shape: current,
    readout: uniqueDesc.length === 1
      ? srT('sketch.reason.cornerReadoutOne', { r: round2(appliedRadius) })
      : srT('sketch.reason.cornerReadoutMany', { r: round2(appliedRadius), count: uniqueDesc.length }),
  };
}

export interface MultiVertexCornerRadiusSuccess {
  readonly ok: true;
  readonly shape: Polygon;
  readonly appliedCount: number;
  readonly appliedRadius: number;
  readonly requestedRadius: number;
  readonly clamped: boolean;
  readonly readout: string;
}

/**
 * Apply a simultaneous corner radius `radiusMm` across 1 or more target vertices of `poly`.
 * Computes per-corner symmetric edge setback caps against the base polygon so adjacent target
 * corners sharing an edge NEVER overlap past `edgeLength / 2` (capped at `0.45 * edgeLength`
 * per side on shared edges), then applies exact analytic fillets in descending vertex index order
 * so vertex index shifts never corrupt earlier corners.
 */
export function applyMultiVertexCornerRadius(
  poly: Polygon,
  targetVertexIndices: readonly number[],
  radiusMm: number,
): MultiVertexCornerRadiusSuccess | VectorNetworkRefusal {
  if (!Number.isFinite(radiusMm) || radiusMm < MIN_RADIUS_MM) {
    return { ok: false, reason: srT('sketch.reason.cornerMinRadius') };
  }
  if (!hasFinitePolygonGeometry(poly) || poly.points.length < 3) {
    return { ok: false, reason: srT('sketch.reason.cornerValidEdges') };
  }
  const baseN = poly.points.length;
  const uniqueDesc = [...new Set(targetVertexIndices)]
    .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < baseN && (poly.closed || (idx > 0 && idx < baseN - 1)))
    .sort((a, b) => b - a);
  if (uniqueDesc.length === 0) {
    return { ok: false, reason: srT('sketch.reason.cornerNeedVertex') };
  }

  const targetSet = new Set(uniqueDesc);

  // Precompute symmetric per-corner max radius against `poly` so two adjacent target corners
  // sharing an edge divide that edge fairly (<= 0.45 * L each, strictly < L / 2).
  const perCornerMaxRadius = new Map<number, number>();
  for (const idx of uniqueDesc) {
    const prevIdx = poly.closed ? (idx - 1 + baseN) % baseN : idx - 1;
    const nextIdx = poly.closed ? (idx + 1) % baseN : idx + 1;
    if (poly.beziers?.[prevIdx] || poly.beziers?.[idx]) continue;
    const prev = poly.points[prevIdx] as P2;
    const curr = poly.points[idx] as P2;
    const next = poly.points[nextIdx] as P2;
    const l1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (!Number.isFinite(l1) || !Number.isFinite(l2) || l1 < 1e-4 || l2 < 1e-4) continue;
    const prevBulge = poly.bulges?.[prevIdx] ?? 0;
    const nextBulge = poly.bulges?.[idx] ?? 0;
    const u1 = unitAwayTangentAtCorner(prev, curr, prevBulge, 'end');
    const u2 = unitAwayTangentAtCorner(curr, next, nextBulge, 'start');
    if (!u1 || !u2) continue;
    const rawDot = u1[0] * u2[0] + u1[1] * u2[1];
    if (rawDot <= G1_TANGENT_COS_THRESHOLD || rawDot >= 0.999) continue;
    const dot = Math.max(-0.999, Math.min(0.999, rawDot));
    const halfAngle = Math.acos(dot) * 0.5;
    const maxSetback1 = targetSet.has(prevIdx) ? l1 * 0.45 : l1 * 0.92;
    const maxSetback2 = targetSet.has(nextIdx) ? l2 * 0.45 : l2 * 0.92;
    const maxR = Math.min(maxSetback1, maxSetback2) * Math.tan(halfAngle);
    if (Number.isFinite(maxR) && maxR >= MIN_RADIUS_MM) {
      perCornerMaxRadius.set(idx, maxR);
    }
  }

  let current: Polygon = poly;
  let appliedCount = 0;
  let maxAppliedRadius = 0;
  let clamped = false;

  for (const idx of uniqueDesc) {
    const cornerCap = perCornerMaxRadius.get(idx);
    if (cornerCap === undefined) {
      if (uniqueDesc.length === 1) {
        return { ok: false, reason: srT('sketch.reason.cornerAlreadySmooth') };
      }
      continue;
    }
    const targetR = Math.min(radiusMm, cornerCap);
    if (targetR < radiusMm - 1e-4) clamped = true;
    const step = applyVertexCornerRadius(current, [idx], targetR, { clampToMax: true });
    if (!step.ok) {
      if (uniqueDesc.length === 1) return step;
      continue;
    }
    current = step.shape;
    appliedCount++;
    if (targetR > maxAppliedRadius) maxAppliedRadius = targetR;
  }

  if (appliedCount === 0) {
    return { ok: false, reason: srT('sketch.reason.cornerAlreadySmooth') };
  }

  const roundedApplied = round2(maxAppliedRadius);
  return {
    ok: true,
    shape: current,
    appliedCount,
    appliedRadius: roundedApplied,
    requestedRadius: round2(radiusMm),
    clamped,
    readout: appliedCount === 1
      ? srT('sketch.reason.cornerReadoutOne', { r: roundedApplied })
      : srT('sketch.reason.cornerReadoutMany', { r: roundedApplied, count: appliedCount }),
  };
}

// ---------------------------------------------------------------------------
// Arbitrary-Degree Mid-Edge Split & Smart / Heal Delete
// ---------------------------------------------------------------------------

function evalCubicBezier2D(p0: P2, c1: P2, c2: P2, p3: P2, t: number): P2 {
  const mt = 1 - t;
  return [
    mt * mt * mt * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t * t * t * p3[0],
    mt * mt * mt * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t * t * t * p3[1],
  ];
}

function deCasteljauSplitCubic(
  p0: P2,
  c1: P2,
  c2: P2,
  p3: P2,
  t: number,
): {
  readonly point: P2;
  readonly left: readonly [P2, P2, P2, P2];
  readonly right: readonly [P2, P2, P2, P2];
} {
  const lerp = (u: P2, v: P2): P2 => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
  const q0 = lerp(p0, c1);
  const q1 = lerp(c1, c2);
  const q2 = lerp(c2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);
  return {
    point: s,
    left: [p0, q0, r0, s],
    right: [s, r1, q2, p3],
  };
}

function closestCubicBezierT(p0: P2, c1: P2, c2: P2, p3: P2, target: P2, tMin = 0.05, tMax = 0.95): number {
  const samples = 64;
  let bestT = (tMin + tMax) * 0.5;
  let bestD2 = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= samples; i++) {
    const t = tMin + ((tMax - tMin) * i) / samples;
    const pt = evalCubicBezier2D(p0, c1, c2, p3, t);
    const d2 = (pt[0] - target[0]) ** 2 + (pt[1] - target[1]) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestT = t;
    }
  }
  let lo = Math.max(tMin, bestT - (tMax - tMin) / samples);
  let hi = Math.min(tMax, bestT + (tMax - tMin) / samples);
  for (let iter = 0; iter < 24; iter++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const p1 = evalCubicBezier2D(p0, c1, c2, p3, m1);
    const p2 = evalCubicBezier2D(p0, c1, c2, p3, m2);
    const d1 = (p1[0] - target[0]) ** 2 + (p1[1] - target[1]) ** 2;
    const d2 = (p2[0] - target[0]) ** 2 + (p2[1] - target[1]) ** 2;
    if (d1 < d2) hi = m2;
    else lo = m1;
  }
  return (lo + hi) * 0.5;
}

/**
 * Split a straight or cubic Bézier polygon segment at `point` (or midpoint `t = 0.5`) to create
 * a shared branch vertex (degree 3+ topology support). Straight segments delegate to
 * `@barocss/cad-model` v0.5.0 `splitNetworkEdge`; cubic Bézier segments use exact De Casteljau
 * subdivision (#1647).
 */
export function splitSegmentAtMidEdge(
  poly: Polygon,
  edgeIndex: number,
  point?: P2,
): { ok: true; shape: Polygon; insertedIndex: number; vertex: P2 } | VectorNetworkRefusal {
  const n = poly.points.length;
  const maxEdge = poly.closed ? n : n - 1;
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= maxEdge) {
    return { ok: false, reason: srT('sketch.reason.splitInvalidSegment') };
  }
  if ((poly.bulges?.[edgeIndex] ?? 0) !== 0) {
    return { ok: false, reason: srT('sketch.reason.splitStraightOnly') };
  }
  const a = poly.points[edgeIndex] as P2;
  const b = poly.points[(edgeIndex + 1) % n] as P2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const bez = poly.beziers?.[edgeIndex] ?? null;

  if (bez) {
    const cp1: P2 = [bez.cp1[0], bez.cp1[1]];
    const cp2: P2 = [bez.cp2[0], bez.cp2[1]];
    const c1Len2 = (cp1[0] - a[0]) ** 2 + (cp1[1] - a[1]) ** 2;
    const c2Len2 = (cp2[0] - a[0]) ** 2 + (cp2[1] - a[1]) ** 2;
    if (len2 < EPS && c1Len2 < EPS && c2Len2 < EPS) {
      return { ok: false, reason: srT('sketch.reason.splitZeroLength') };
    }
    const t = point && point.every(Number.isFinite)
      ? closestCubicBezierT(a, cp1, cp2, b, point, 0.05, 0.95)
      : 0.5;
    const sub = deCasteljauSplitCubic(a, cp1, cp2, b, t);
    const inserted: P2 = [round6(sub.point[0]), round6(sub.point[1])];
    const leftBez = {
      cp1: [round6(sub.left[1][0]), round6(sub.left[1][1])] as P2,
      cp2: [round6(sub.left[2][0]), round6(sub.left[2][1])] as P2,
    };
    const rightBez = {
      cp1: [round6(sub.right[1][0]), round6(sub.right[1][1])] as P2,
      cp2: [round6(sub.right[2][0]), round6(sub.right[2][1])] as P2,
    };
    const insertedIndex = edgeIndex + 1;
    const nextPoints: [number, number][] = [
      ...poly.points.slice(0, insertedIndex).map(p => [p[0], p[1]] as [number, number]),
      [inserted[0], inserted[1]],
      ...poly.points.slice(insertedIndex).map(p => [p[0], p[1]] as [number, number]),
    ];
    const nextBulges = poly.bulges
      ? [...poly.bulges.slice(0, edgeIndex), 0, 0, ...poly.bulges.slice(edgeIndex + 1)]
      : undefined;
    const baseBeziers = Array.from(
      { length: Math.max(poly.beziers?.length ?? 0, maxEdge) },
      (_, i) => poly.beziers?.[i] ?? null,
    );
    const nextBeziers = [
      ...baseBeziers.slice(0, edgeIndex),
      leftBez,
      rightBez,
      ...baseBeziers.slice(edgeIndex + 1),
    ];
    const nextHv = poly.hv
      ? {
          h: (poly.hv.h ?? [])
            .filter(i => i !== edgeIndex)
            .map(i => (i > edgeIndex ? i + 1 : i)),
          v: (poly.hv.v ?? [])
            .filter(i => i !== edgeIndex)
            .map(i => (i > edgeIndex ? i + 1 : i)),
        }
      : undefined;
    const nextRules = poly.rules
      ?.map(r => (r.kind === 'fix' && r.point >= insertedIndex ? { ...r, point: r.point + 1 } : r.kind === 'fix' ? r : null))
      .filter((r): r is NonNullable<typeof r> => r !== null);
    return {
      ok: true,
      insertedIndex,
      vertex: inserted,
      shape: {
        ...poly,
        points: nextPoints,
        ...(nextBulges ? { bulges: nextBulges } : {}),
        beziers: nextBeziers,
        hv: nextHv && (nextHv.h.length > 0 || nextHv.v.length > 0) ? nextHv : undefined,
        rules: nextRules?.length ? nextRules : undefined,
        tangents: undefined,
        equalRadii: undefined,
        concentric: undefined,
        lengths: undefined,
        radii: undefined,
        ids: undefined,
      },
    };
  }

  if (len2 < EPS) return { ok: false, reason: srT('sketch.reason.splitZeroLength') };

  let t = 0.5;
  if (point && point.every(Number.isFinite)) {
    t = Math.max(0.05, Math.min(0.95, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / len2));
  }
  const { network, edgeIds } = polygonToSdkNetwork(poly);
  const split = splitNetworkEdge(network, edgeIds[edgeIndex], t);
  const vNew = split.network.vertices.find(v => v.id === split.junctionVertexId);
  const inserted: P2 = vNew
    ? [round2(vNew.x), round2(vNew.y)]
    : [round2(a[0] + dx * t), round2(a[1] + dy * t)];
  const insertedIndex = edgeIndex + 1;
  const nextPoints: [number, number][] = [
    ...poly.points.slice(0, insertedIndex).map(p => [p[0], p[1]] as [number, number]),
    [inserted[0], inserted[1]],
    ...poly.points.slice(insertedIndex).map(p => [p[0], p[1]] as [number, number]),
  ];
  const nextBulges = poly.bulges
    ? [...poly.bulges.slice(0, edgeIndex), 0, 0, ...poly.bulges.slice(edgeIndex + 1)]
    : undefined;
  const nextBeziers = poly.beziers
    ? (() => {
        const baseBeziers = Array.from(
          { length: Math.max(poly.beziers.length, maxEdge) },
          (_, i) => poly.beziers?.[i] ?? null,
        );
        return [
          ...baseBeziers.slice(0, edgeIndex),
          null,
          null,
          ...baseBeziers.slice(edgeIndex + 1),
        ];
      })()
    : undefined;
  const nextHv = poly.hv
    ? {
        h: (poly.hv.h ?? []).flatMap(i => (i === edgeIndex ? [edgeIndex, edgeIndex + 1] : i > edgeIndex ? [i + 1] : [i])),
        v: (poly.hv.v ?? []).flatMap(i => (i === edgeIndex ? [edgeIndex, edgeIndex + 1] : i > edgeIndex ? [i + 1] : [i])),
      }
    : undefined;
  const nextRules = poly.rules
    ?.map(r => (r.kind === 'fix' && r.point >= insertedIndex ? { ...r, point: r.point + 1 } : r.kind === 'fix' ? r : null))
    .filter((r): r is NonNullable<typeof r> => r !== null);
  return {
    ok: true,
    insertedIndex,
    vertex: inserted,
    shape: {
      ...poly,
      points: nextPoints,
      ...(nextBulges ? { bulges: nextBulges } : {}),
      ...(nextBeziers ? { beziers: nextBeziers } : {}),
      hv: nextHv && (nextHv.h.length > 0 || nextHv.v.length > 0) ? nextHv : undefined,
      rules: nextRules?.length ? nextRules : undefined,
      tangents: undefined,
      equalRadii: undefined,
      concentric: undefined,
      lengths: undefined,
      radii: undefined,
      ids: undefined,
    },
  };
}

/**
 * Heal-Delete (`Shift+Delete` on a vertex):
 * Delegated to `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 `healDeleteNetworkVertex`
 * (with exact edge-index remapping for `Polygon.beziers` and edge-indexed constraints, #1668).
 * Removes the selected vertex and bridges its two adjacent neighbors with a single edge,
 * keeping the contour closed (for closed polygons with >= 4 vertices) or continuous (for open polylines with >= 3 vertices).
 */
export function healDeleteVertex(
  poly: Polygon,
  vertexIndex: number,
): { ok: true; shape: Polygon } | VectorNetworkRefusal {
  const n = poly.points.length;
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= n) {
    return { ok: false, reason: srT('sketch.reason.healDeleteInvalidVertex') };
  }
  const minVertices = poly.closed ? 4 : 3;
  if (n < minVertices) {
    return {
      ok: false,
      reason: poly.closed
        ? srT('sketch.reason.healDeleteClosedMin')
        : srT('sketch.reason.healDeleteOpenMin'),
    };
  }
  const hasBeziers = Boolean(poly.beziers?.some(Boolean));
  const newN = n - 1;
  const newEdgeCount = poly.closed ? newN : newN - 1;
  const oldEdgeToNewEdge = new Map<number, number>();
  const remappedBulges: number[] = [];
  const remappedBeziers: (NonNullable<Polygon['beziers']>[number])[] = [];
  for (let k = 0; k < newEdgeCount; k++) {
    const origA = k < vertexIndex ? k : k + 1;
    const nextK = (k + 1) % newN;
    const origB = nextK < vertexIndex ? nextK : nextK + 1;
    const untouched = poly.closed ? (origA + 1) % n === origB : origA + 1 === origB;
    if (untouched) {
      oldEdgeToNewEdge.set(origA, k);
      remappedBulges.push(poly.bulges?.[origA] ?? 0);
      const bz = poly.beziers?.[origA] ?? null;
      remappedBeziers.push(bz ? { cp1: [bz.cp1[0], bz.cp1[1]], cp2: [bz.cp2[0], bz.cp2[1]] } : null);
    } else {
      remappedBulges.push(0);
      remappedBeziers.push(null);
    }
  }
  if (!poly.closed && remappedBulges.length === newN - 1) {
    remappedBulges.push(0);
  }
  const remappedHv = poly.hv
    ? {
        h: (poly.hv.h ?? [])
          .map(oldIdx => oldEdgeToNewEdge.get(oldIdx))
          .filter((idx): idx is number => idx !== undefined),
        v: (poly.hv.v ?? [])
          .map(oldIdx => oldEdgeToNewEdge.get(oldIdx))
          .filter((idx): idx is number => idx !== undefined),
      }
    : undefined;
  const remappedRules = poly.rules
    ?.map(r => {
      if (r.kind !== 'fix' || r.point === vertexIndex) return null;
      return r.point > vertexIndex ? { ...r, point: r.point - 1 } : r;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (!hasBeziers) {
    const { network, vertexIds } = polygonToSdkNetwork(poly);
    const healed = healDeleteNetworkVertex(network, vertexIds[vertexIndex]);
    const rebuilt = sdkNetworkToPolygons(healed.network);
    if (rebuilt.length === 1 && rebuilt[0].points.length === n - 1) {
      return {
        ok: true,
        shape: {
          ...poly,
          points: rebuilt[0].points,
          ...(rebuilt[0].bulges ? { bulges: rebuilt[0].bulges } : { bulges: undefined }),
          beziers: undefined,
          hv: undefined,
          rules: undefined,
          tangents: undefined,
          equalRadii: undefined,
          concentric: undefined,
          lengths: undefined,
          radii: undefined,
          ids: undefined,
        },
      };
    }
  }
  const nextPoints = poly.points
    .filter((_, i) => i !== vertexIndex)
    .map(p => [p[0], p[1]] as [number, number]);
  return {
    ok: true,
    shape: {
      ...poly,
      points: nextPoints,
      ...(remappedBulges.some(b => Math.abs(b) > EPS) ? { bulges: remappedBulges } : { bulges: undefined }),
      ...(remappedBeziers.some(Boolean) ? { beziers: remappedBeziers } : { beziers: undefined }),
      hv: remappedHv && (remappedHv.h.length > 0 || remappedHv.v.length > 0) ? remappedHv : undefined,
      rules: remappedRules?.length ? remappedRules : undefined,
      tangents: undefined,
      equalRadii: undefined,
      concentric: undefined,
      lengths: undefined,
      radii: undefined,
      ids: undefined,
    },
  };
}

/**
 * Smart Delete on an internal dividing wall:
 * When two adjacent closed shapes share a wall, deleting that internal wall merges their regions
 * cleanly via `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 2D Union + Flatten into a single closed contour.
 */
export function smartDeleteInternalWall(
  sketch: SketchState,
  regionAId: string,
  regionBId: string,
): { ok: true; next: SketchState } | VectorNetworkRefusal {
  const allShapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const regions = collectSketchRegions(allShapes);
  const rA = regions.find(r => r.id === regionAId);
  const rB = regions.find(r => r.id === regionBId);
  if (!rA || !rB) {
    return { ok: false, reason: srT('sketch.reason.mergeWallNeedAdjacent') };
  }
  const polyA: Polygon = {
    kind: 'polygon',
    points: rA.ring.map(p => [p[0], p[1]]),
    closed: true,
    pending: false,
  };
  const polyB: Polygon = {
    kind: 'polygon',
    points: rB.ring.map(p => [p[0], p[1]]),
    closed: true,
    pending: false,
  };
  const sdkGroup = createSketchBooleanGroup('smart-delete-merge', 'union', [
    { id: 'region-a', kind: 'shapes', shapes: [polyA] },
    { id: 'region-b', kind: 'shapes', shapes: [polyB] },
  ]);
  const { network, evaluated } = sdkFlattenSketchBooleanGroup(sdkGroup);
  const validRegions = evaluated.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) {
    return { ok: false, reason: srT('sketch.reason.mergeWallEmptyUnion') };
  }
  const polygons = sdkNetworkToPolygons(network).filter(poly => {
    const ring = closedShapeToRing(poly);
    return ring !== null && Math.abs(signedArea(ring)) >= MIN_REGION_AREA_MM2;
  });
  const mergedPolygon = polygons[0] ?? {
    kind: 'polygon' as const,
    points: sampleLoop(validRegions[0].outer).map(p => [round2(p[0]), round2(p[1])] as [number, number]),
    closed: true,
    pending: false,
  };
  return {
    ok: true,
    next: {
      ...sketch,
      shape: mergedPolygon,
      done: (sketch.done ?? []).filter(s => s.construction),
      picked: [],
      editDim: null,
      selectedRegionIds: undefined,
    },
  };
}

interface ExactPolyPiece {
  readonly start: P2;
  readonly end: P2;
  readonly bulge: number;
}

type CurveSegmentLike =
  | { readonly kind: 'line'; readonly a: readonly [number, number]; readonly b: readonly [number, number] }
  | { readonly kind: 'arc'; readonly c: readonly [number, number]; readonly r: number; readonly t0: number; readonly sweep: number }
  | {
      readonly kind: 'curve';
      readonly f: (t: number) => readonly [number, number];
      readonly t0: number;
      readonly t1: number;
    };

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function isClosedSliceParticipant(shape: SketchShape): boolean {
  if (shape.construction) return false;
  if (shape.kind === 'rectangle' || shape.kind === 'circle' || shape.kind === 'slot') return true;
  if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 3) return true;
  return false;
}

function isOpenSliceCutter(shape: SketchShape): boolean {
  if (shape.construction) return false;
  if (shape.kind === 'polygon' && !shape.closed && shape.points.length >= 2) return true;
  if (shape.kind === 'bezier' && shape.poles.length >= 3) return true;
  return false;
}

/**
 * True when the target (or all non-construction) sketch shapes can participate in 1-Click Slice (#142):
 * requires `>= 1 closed + >= 1 open` (e.g. pill + crossing arc) OR `>= 2 closed` shapes.
 */
export function canSliceSketchShapes(
  shapes: readonly SketchShape[],
  targetIndices?: readonly number[],
): boolean {
  const candidates =
    targetIndices && targetIndices.length > 0
      ? targetIndices.filter(i => i >= 0 && i < shapes.length).map(i => shapes[i])
      : shapes;
  let closedCount = 0;
  let openCount = 0;
  for (const sh of candidates) {
    if (isClosedSliceParticipant(sh)) closedCount += 1;
    else if (isOpenSliceCutter(sh)) openCount += 1;
  }
  return (closedCount >= 1 && openCount >= 1) || closedCount >= 2;
}

function emitArcPieces(out: ExactPolyPiece[], cx: number, cy: number, r: number, t0: number, sweep: number): void {
  if (!(r > 1e-6) || Math.abs(sweep) <= 1e-7) return;
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI));
  const subSweep = sweep / count;
  const bulge = Math.tan(subSweep / 4);
  for (let i = 0; i < count; i++) {
    const a0 = t0 + subSweep * i;
    const a1 = t0 + subSweep * (i + 1);
    const p0: P2 = [round6(cx + r * Math.cos(a0)), round6(cy + r * Math.sin(a0))];
    const p1: P2 = [round6(cx + r * Math.cos(a1)), round6(cy + r * Math.sin(a1))];
    if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-6) continue;
    out.push({ start: p0, end: p1, bulge });
  }
}

function curvePieceToCubicBiarcs(
  seg: Extract<CurveSegmentLike, { readonly kind: 'curve' }>,
): readonly ExactPolyPiece[] {
  const { f, t0, t1 } = seg;
  const dt = t1 - t0;
  if (Math.abs(dt) <= 1e-9) return [];
  const p0Raw = f(t0);
  const p3Raw = f(t1);
  const p0: P2 = [round6(p0Raw[0]), round6(p0Raw[1])];
  const p3: P2 = [round6(p3Raw[0]), round6(p3Raw[1])];
  const h = dt * 1e-4;
  const f1 = f(t0 + h);
  const f2 = f(t0 + 2 * h);
  const d0x = ((-3 * p0Raw[0] + 4 * f1[0] - f2[0]) / (2 * h)) * dt;
  const d0y = ((-3 * p0Raw[1] + 4 * f1[1] - f2[1]) / (2 * h)) * dt;
  const g1 = f(t1 - h);
  const g2 = f(t1 - 2 * h);
  const d1x = ((3 * p3Raw[0] - 4 * g1[0] + g2[0]) / (2 * h)) * dt;
  const d1y = ((3 * p3Raw[1] - 4 * g1[1] + g2[1]) / (2 * h)) * dt;
  const cp1: P2 = [p0[0] + d0x / 3, p0[1] + d0y / 3];
  const cp2: P2 = [p3[0] - d1x / 3, p3[1] - d1y / 3];
  const biarcs = fitCubicBezierToBiarcSegments(p0, cp1, cp2, p3, 0.05);
  return biarcs.map(b => ({
    start: [round6(b.start[0]), round6(b.start[1])] as P2,
    end: [round6(b.end[0]), round6(b.end[1])] as P2,
    bulge: Math.abs(b.bulge) < 1e-7 ? 0 : b.bulge,
  }));
}

/**
 * Losslessly converts a `DetectedSketchRegion` into an independent closed `Polygon`
 * preserving exact circular arcs (`bulge = Math.tan(sweep / 4)`) and fitting any split
 * Bézier segments via smooth G1 circular biarcs — ZERO polyline faceting (#142).
 */
export function detectedRegionToExactPolygon(region: DetectedSketchRegion): Polygon | null {
  const pieces: ExactPolyPiece[] = [];
  const curveOuter = (region.curveRegion as { readonly outer?: readonly CurveSegmentLike[] } | undefined)?.outer;

  if (curveOuter && curveOuter.length > 0) {
    for (const seg of curveOuter) {
      if (seg.kind === 'line') {
        const a: P2 = [round6(seg.a[0]), round6(seg.a[1])];
        const b: P2 = [round6(seg.b[0]), round6(seg.b[1])];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1e-6) continue;
        pieces.push({ start: a, end: b, bulge: 0 });
      } else if (seg.kind === 'arc') {
        emitArcPieces(pieces, seg.c[0], seg.c[1], seg.r, seg.t0, seg.sweep);
      } else if (seg.kind === 'curve') {
        pieces.push(...curvePieceToCubicBiarcs(seg));
      }
    }
  } else {
    const loop = region.outer as readonly LoopSegmentLike[];
    for (let i = 0; i < loop.length; i++) {
      const seg = loop[i];
      const next = loop[(i + 1) % loop.length];
      const a: P2 = [round6(seg.start[0]), round6(seg.start[1])];
      const b: P2 = [round6(next.start[0]), round6(next.start[1])];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1e-6) continue;
      if (seg.kind === 'arc' && 'center' in seg) {
        const cx = seg.center[0];
        const cy = seg.center[1];
        const r = Math.hypot(a[0] - cx, a[1] - cy);
        const a0 = Math.atan2(a[1] - cy, a[0] - cx);
        let sweep = Math.atan2(b[1] - cy, b[0] - cx) - a0;
        if (seg.direction === 'ccw') {
          while (sweep <= 1e-12) sweep += 2 * Math.PI;
        } else {
          while (sweep >= -1e-12) sweep -= 2 * Math.PI;
        }
        emitArcPieces(pieces, cx, cy, r, a0, sweep);
      } else {
        pieces.push({ start: a, end: b, bulge: 0 });
      }
    }
  }

  if (pieces.length < 2) return null;

  const points: [number, number][] = [];
  const bulges: number[] = [];
  for (const piece of pieces) {
    points.push([piece.start[0], piece.start[1]]);
    bulges.push(Math.abs(piece.bulge) < 1e-7 ? 0 : piece.bulge);
  }
  if (points.length < 2) return null;
  // A 2-vertex closed shape (e.g., lens formed by 2 arcs) is valid iff at least one edge has non-zero bulge;
  // purely straight polygons require >= 3 vertices.
  const hasAnyBulge = bulges.some(b => Math.abs(b) > 1e-7);
  if (!hasAnyBulge && points.length < 3) return null;

  return {
    kind: 'polygon',
    points,
    ...(hasAnyBulge ? { bulges } : {}),
    closed: true,
    pending: false,
  };
}

export type SliceSketchShapesResult =
  | {
      readonly ok: true;
      readonly shapes: SketchShape[];
      readonly pieces: Polygon[];
      readonly newIndices: number[];
      readonly totalAreaMm2: number;
    }
  | {
      readonly ok: false;
      readonly reasonCode: 'need-shapes' | 'no-split';
      readonly reason: string;
    };

/**
 * 1-Click Slice (`면 분할`, #142):
 * Splits closed shapes with crossing open lines/arcs/Béziers OR overlapping closed shapes into
 * independent, arc-preserving closed `Polygon[]` using `@barocss/cad-model/sketch`'s exact
 * `detectSketchRegions` planar curve arrangement. Automatically prunes dangling open tails
 * and leaves non-participating siblings and construction guides completely untouched.
 */
export function sliceSketchShapes(
  shapes: readonly SketchShape[],
  targetIndices?: readonly number[],
): SliceSketchShapesResult {
  const rawIndices =
    targetIndices && targetIndices.length > 0
      ? [...new Set(targetIndices.filter(i => i >= 0 && i < shapes.length))].sort((a, b) => a - b)
      : shapes.map((_, i) => i);

  const participatingIndices = rawIndices.filter(i => {
    const sh = shapes[i];
    return isClosedSliceParticipant(sh) || isOpenSliceCutter(sh);
  });

  if (!canSliceSketchShapes(shapes, participatingIndices)) {
    return {
      ok: false,
      reasonCode: 'need-shapes',
      reason: srT('sketch.reason.sliceNeedShapes'),
    };
  }

  const targetShapes = participatingIndices.map(i => shapes[i]);
  const detected = detectSketchRegions(targetShapes).filter(r => r.area >= MIN_REGION_AREA_MM2);

  const pieces: Polygon[] = [];
  let totalAreaMm2 = 0;
  for (const region of detected) {
    const poly = detectedRegionToExactPolygon(region);
    if (!poly) continue;
    pieces.push(poly);
    totalAreaMm2 += region.area;
  }

  if (pieces.length < 2) {
    return {
      ok: false,
      reasonCode: 'no-split',
      reason: srT('sketch.reason.sliceNoSplit'),
    };
  }

  const participatingSet = new Set(participatingIndices);
  const insertAt = participatingIndices[0];
  const nextShapes: SketchShape[] = [];
  const newIndices: number[] = [];
  let inserted = false;

  for (let i = 0; i < shapes.length; i++) {
    if (i === insertAt && !inserted) {
      inserted = true;
      for (const piece of pieces) {
        newIndices.push(nextShapes.length);
        nextShapes.push(piece);
      }
    }
    if (participatingSet.has(i)) continue;
    nextShapes.push(shapes[i]);
  }
  if (!inserted) {
    for (const piece of pieces) {
      newIndices.push(nextShapes.length);
      nextShapes.push(piece);
    }
  }

  return {
    ok: true,
    shapes: nextShapes,
    pieces,
    newIndices,
    totalAreaMm2: round2(totalAreaMm2),
  };
}

/**
 * Applies `sliceSketchShapes` cleanly onto a `SketchState` (honoring `activeOutlineIndex`),
 * producing a single atomic Undo-friendly sketch update and returning the indices of the new pieces.
 */
export function applySliceToSketchState(
  sketch: SketchState,
  targetIndices?: readonly number[],
):
  | { readonly ok: true; readonly next: SketchState; readonly pieces: Polygon[]; readonly newIndices: number[]; readonly totalAreaMm2: number }
  | { readonly ok: false; readonly reasonCode: 'need-shapes' | 'no-split'; readonly reason: string } {
  const done = sketch.done ?? [];
  const allShapes: SketchShape[] = [...done];
  if (sketch.shape) {
    const idx = sketch.activeOutlineIndex;
    if (idx !== undefined && idx >= 0 && idx <= allShapes.length) {
      allShapes.splice(idx, 0, sketch.shape);
    } else {
      allShapes.push(sketch.shape);
    }
  }
  const res = sliceSketchShapes(allShapes, targetIndices);
  if (!res.ok) return res;

  const activeIdx = res.newIndices[res.newIndices.length - 1] ?? res.shapes.length - 1;
  const activeShape = res.shapes[activeIdx] ?? null;
  const nextDone = res.shapes.filter((_, i) => i !== activeIdx);
  return {
    ok: true,
    pieces: res.pieces,
    newIndices: res.newIndices,
    totalAreaMm2: res.totalAreaMm2,
    next: {
      ...sketch,
      shape: activeShape,
      done: nextDone,
      activeOutlineIndex: activeShape ? activeIdx : undefined,
      picked: [],
      editDim: null,
      selectedRegionIds: undefined,
    },
  };
}
