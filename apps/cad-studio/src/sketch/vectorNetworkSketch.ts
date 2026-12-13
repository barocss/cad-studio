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
  roundCorner,
  sampleOutline,
  sampleSlot,
  splitNetworkEdge,
  type P2,
  type Polygon,
  type SketchBooleanOperand,
  type SketchBooleanOp as SdkSketchBooleanOp,
  type SketchShape,
  type SketchState,
  type VectorNetwork as SdkVectorNetwork,
  type VectorNetworkEdge as SdkVectorNetworkEdge,
} from '@barocss/cad-model/sketch';

type LoopSegmentLike =
  | { readonly kind: 'line'; readonly start: readonly [number, number] }
  | {
      readonly kind: 'arc';
      readonly start: readonly [number, number];
      readonly center: readonly [number, number];
      readonly direction: 'cw' | 'ccw';
    }
  | { readonly kind: string; readonly start: readonly [number, number] };

/** Sample a loop of line & circular-arc segments into 2D sketch-plane points (arcs ~6°/step). */
function sampleLoop(loop: readonly LoopSegmentLike[]): P2[] {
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
const MIN_REGION_AREA_MM2 = 0.05;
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
    const cross = p[0] * q[1] - q[0] * p[1];
    area2 += cross;
    cx += (p[0] + q[0]) * cross;
    cy += (p[1] + q[1]) * cross;
  }
  if (Math.abs(area2) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (const p of ring) {
      sx += p[0];
      sy += p[1];
    }
    return [sx / n, sy / n];
  }
  return [cx / (3 * area2), cy / (3 * area2)];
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
  } else if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 3) {
    raw = sampleOutline(shape.points, shape.bulges, true).map(p => [p[0], p[1]] as P2);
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
  return {
    kind: 'polygon',
    points: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    closed: true,
    pending: false,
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
    if (!ring) return { ok: false, reason: 'Offset distance collapsed the region contour.' };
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

    if (pts.length < (closed ? 3 : 2)) continue;
    const hasArc = bulges.some(b => Math.abs(b) > EPS);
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
    return { ok: false, reason: 'Select at least 2 closed sketch shapes for a 2D Boolean operation.' };
  }

  const sdkRes = sdkEvaluateSketchBoolean2D(operands, op);
  const validRegions = sdkRes.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) {
    return {
      ok: false,
      reason: `2D ${op} produced an empty region — ensure the shapes overlap appropriately.`,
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
    return {
      ok: false,
      reason: `2D ${op} produced an empty region — ensure the shapes overlap appropriately.`,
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

/**
 * 1-click Flatten to Vector Network — delegated to `@barocss/cad-model` v0.5.0 `flattenSketchBooleanGroup`.
 * Preserves exact `Line` and circular `Arc` segments with zero `0 mm²` degenerate slivers.
 */
export function flattenSketchBooleanGroup(
  sketch: SketchState,
  group: SketchBooleanGroup,
): { ok: true; next: SketchState; flattenedCount: number } | VectorNetworkRefusal {
  const allShapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const sources = group.sourceIndices
    .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < allShapes.length)
    .map(idx => allShapes[idx]);
  const operands = shapesToBooleanOperands(sources);
  if (operands.length < 2) {
    return { ok: false, reason: 'Select at least 2 closed sketch shapes for a 2D Boolean operation.' };
  }

  const sdkGroup = createSketchBooleanGroup(group.id, group.op, operands);
  const { network, evaluated } = sdkFlattenSketchBooleanGroup(sdkGroup);
  const validRegions = evaluated.regions.filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2);
  if (validRegions.length === 0) {
    return { ok: false, reason: 'Flattened 2D Boolean produced no non-degenerate regions.' };
  }

  const flattenedPolygons = sdkNetworkToPolygons(network).filter(poly => {
    const ring = closedShapeToRing(poly);
    return ring !== null && Math.abs(signedArea(ring)) >= MIN_REGION_AREA_MM2;
  });
  if (flattenedPolygons.length === 0) {
    return { ok: false, reason: 'Flattened 2D Boolean produced no non-degenerate regions.' };
  }

  const sourceSet = new Set(group.sourceIndices);
  const untouched = allShapes.filter((_, idx) => !sourceSet.has(idx));
  const primary = flattenedPolygons[0];
  const restDone: SketchShape[] = [...untouched, ...flattenedPolygons.slice(1)];
  return {
    ok: true,
    flattenedCount: flattenedPolygons.length,
    next: {
      ...sketch,
      shape: primary,
      done: restDone,
      picked: [],
      editDim: null,
      selectedRegionIds: undefined,
    },
  };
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
    return { ok: false, reason: 'Invalid segment index for Direct Bend.' };
  }
  if (!dragPoint.every(Number.isFinite)) {
    return { ok: false, reason: 'Invalid bend drag point.' };
  }
  const a = poly.points[edgeIndex] as P2;
  const b = poly.points[(edgeIndex + 1) % n] as P2;
  const { network, edgeIds } = polygonToSdkNetwork(poly);
  const bent = bendNetworkEdge(network, edgeIds[edgeIndex], dragPoint, { mode: 'arc' });
  const bulge = bent.edge.kind === 'arc' ? (bent.edge.bulge ?? 0) : 0;
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) {
    return { ok: false, reason: 'Drag away from the straight segment to bend into a circular arc.' };
  }
  if (Math.abs(bulge) > 10) {
    return { ok: false, reason: 'Drag closer to the segment for a stable circular arc.' };
  }
  const arc = arcOf(a, b, bulge);
  const radius = bent.radius ?? arc.radius;
  if (!Number.isFinite(radius) || radius < MIN_RADIUS_MM) {
    return { ok: false, reason: 'Arc radius is too small (minimum 0.25 mm).' };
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
    return { ok: false, reason: 'Invalid coordinates for Bézier bend.' };
  }
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (chord < EPS) {
    return { ok: false, reason: 'Cannot bend a zero-length segment.' };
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
      return { ok: false, reason: 'Could not solve cubic Bézier control handles.' };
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

/**
 * Compute Figma-style inner circular corner-radius handles for 1+ selected polygon vertices.
 */
function rotateVec2(x: number, y: number, rad: number): P2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [x * c - y * s, x * s + y * c];
}

/**
 * Compute Figma-style inner circular corner-radius handles for 1+ selected polygon vertices,
 * including vertices adjacent to circular Arcs (bulge != 0) using exact curve tangents (Issue #72 Bug #4).
 */
export function computeVertexCornerHandles(
  poly: Polygon,
  vertexIndices: readonly number[],
): VertexCornerHandle[] {
  if (!poly.closed || poly.points.length < 3) return [];
  const n = poly.points.length;
  const handles: VertexCornerHandle[] = [];
  for (const idx of vertexIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= n) continue;
    const prevIdx = (idx - 1 + n) % n;
    const nextIdx = (idx + 1) % n;
    const prevBulge = poly.bulges?.[prevIdx] ?? 0;
    const nextBulge = poly.bulges?.[idx] ?? 0;
    const prev = poly.points[prevIdx] as P2;
    const curr = poly.points[idx] as P2;
    const next = poly.points[nextIdx] as P2;
    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1 || l2 < 1) continue;
    const [u1x, u1y] = prevBulge !== 0
      ? rotateVec2(v1x / l1, v1y / l1, 2 * Math.atan(prevBulge))
      : [v1x / l1, v1y / l1];
    const [u2x, u2y] = nextBulge !== 0
      ? rotateVec2(v2x / l2, v2y / l2, -2 * Math.atan(nextBulge))
      : [v2x / l2, v2y / l2];
    const dot = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1y * u2y));
    const halfAngle = Math.acos(dot) * 0.5;
    const bx = u1x + u2x;
    const by = u1y + u2y;
    const bLen = Math.hypot(bx, by);
    if (bLen < EPS) continue;
    const bisector: P2 = [bx / bLen, by / bLen];
    const maxSetback = Math.min(l1, l2) * 0.45;
    const maxRadius = round2(maxSetback * Math.tan(halfAngle));
    if (maxRadius < MIN_RADIUS_MM) continue;
    const handleOffset = Math.min(maxSetback * 0.5, Math.max(3, Math.min(l1, l2) * 0.18));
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
  const v1x = prev[0] - curr[0];
  const v1y = prev[1] - curr[1];
  const v2x = next[0] - curr[0];
  const v2y = next[1] - curr[1];
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1 || l2 < 1) return null;
  const [u1x, u1y] = prevBulge !== 0 ? rotateVec2(v1x / l1, v1y / l1, 2 * Math.atan(prevBulge)) : [v1x / l1, v1y / l1];
  const [u2x, u2y] = nextBulge !== 0 ? rotateVec2(v2x / l2, v2y / l2, -2 * Math.atan(nextBulge)) : [v2x / l2, v2y / l2];
  const dot = Math.max(-0.999, Math.min(0.999, u1x * u2x + u1y * u2y));
  const halfAngle = Math.acos(dot) * 0.5;
  const tanHalf = Math.tan(halfAngle);
  if (tanHalf < 1e-3) return null;
  const setback = Math.min(Math.min(l1, l2) * 0.42, radius / tanHalf);
  const frac1 = Math.min(0.45, setback / l1);
  const frac2 = Math.min(0.45, setback / l2);
  const pIn: [number, number] = [round2(curr[0] + v1x * frac1), round2(curr[1] + v1y * frac1)];
  const pOut: [number, number] = [round2(curr[0] + v2x * frac2), round2(curr[1] + v2y * frac2)];
  const cross = u1x * u2y - u1y * u2x;
  const sweep = Math.PI - 2 * halfAngle;
  const filletBulge = Math.tan(sweep * 0.25) * (cross >= 0 ? -1 : 1);

  const nextPoints: [number, number][] = [];
  const nextBulges: number[] = [];
  const origBulges = poly.bulges ?? poly.points.map(() => 0);
  for (let i = 0; i < n; i++) {
    if (i === idx) {
      nextPoints.push(pIn, pOut);
      nextBulges.push(filletBulge, nextBulge * (1 - frac2));
    } else {
      nextPoints.push([poly.points[i][0], poly.points[i][1]]);
      nextBulges.push(i === prevIdx ? origBulges[i] * (1 - frac1) : origBulges[i]);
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
export function applyVertexCornerRadius(
  poly: Polygon,
  vertexIndices: readonly number[],
  radius: number,
): { ok: true; shape: Polygon; readout: string } | VectorNetworkRefusal {
  if (!Number.isFinite(radius) || radius < MIN_RADIUS_MM) {
    return { ok: false, reason: 'Corner radius must be at least 0.25 mm.' };
  }
  const uniqueDesc = [...new Set(vertexIndices)].sort((a, b) => b - a);
  if (uniqueDesc.length === 0) {
    return { ok: false, reason: 'Select at least one sketch vertex to round.' };
  }
  let current: Polygon = poly;
  for (const idx of uniqueDesc) {
    const res = roundCorner(current, idx, radius);
    if ('error' in res) {
      const arcFallback = roundCornerAdjacentToArc(current, idx, radius);
      if (!arcFallback) {
        return { ok: false, reason: res.error };
      }
      current = arcFallback;
    } else {
      current = res.shape;
    }
  }
  return {
    ok: true,
    shape: current,
    readout: `Corner R ${round2(radius)} mm (${uniqueDesc.length} ${uniqueDesc.length === 1 ? 'vertex' : 'vertices'})`,
  };
}

// ---------------------------------------------------------------------------
// Arbitrary-Degree Mid-Edge Split & Smart / Heal Delete
// ---------------------------------------------------------------------------

/**
 * Split a straight polygon segment at `point` (snapped onto the segment) to create
 * a shared branch vertex (degree 3+ topology support), delegated to `@barocss/cad-model` v0.5.0 `splitNetworkEdge`.
 */
export function splitSegmentAtMidEdge(
  poly: Polygon,
  edgeIndex: number,
  point?: P2,
): { ok: true; shape: Polygon; insertedIndex: number; vertex: P2 } | VectorNetworkRefusal {
  const n = poly.points.length;
  const maxEdge = poly.closed ? n : n - 1;
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= maxEdge) {
    return { ok: false, reason: 'Invalid segment index for mid-edge split.' };
  }
  if ((poly.bulges?.[edgeIndex] ?? 0) !== 0) {
    return { ok: false, reason: 'Mid-edge split currently supports straight segments.' };
  }
  const a = poly.points[edgeIndex] as P2;
  const b = poly.points[(edgeIndex + 1) % n] as P2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return { ok: false, reason: 'Cannot split a zero-length segment.' };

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
  return {
    ok: true,
    insertedIndex,
    vertex: inserted,
    shape: {
      ...poly,
      points: nextPoints,
      ...(nextBulges ? { bulges: nextBulges } : {}),
      lengths: undefined,
      radii: undefined,
    },
  };
}

/**
 * Heal-Delete (`Shift+Delete` on a vertex):
 * Delegated to `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 `healDeleteNetworkVertex`.
 * Removes the selected vertex and bridges its two adjacent neighbors with a single edge,
 * keeping the contour closed (for closed polygons with >= 4 vertices) or continuous (for open polylines with >= 3 vertices).
 */
export function healDeleteVertex(
  poly: Polygon,
  vertexIndex: number,
): { ok: true; shape: Polygon } | VectorNetworkRefusal {
  const n = poly.points.length;
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= n) {
    return { ok: false, reason: 'Invalid vertex index for Heal-Delete.' };
  }
  const minVertices = poly.closed ? 4 : 3;
  if (n < minVertices) {
    return {
      ok: false,
      reason: poly.closed
        ? 'Heal-Delete requires at least 4 vertices on a closed contour.'
        : 'Heal-Delete requires at least 3 vertices on an open path.',
    };
  }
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
        lengths: undefined,
        radii: undefined,
      },
    };
  }
  const nextPoints = poly.points
    .filter((_, i) => i !== vertexIndex)
    .map(p => [p[0], p[1]] as [number, number]);
  const nextBulges = poly.bulges
    ? poly.bulges.filter((_, i) => i !== vertexIndex)
    : undefined;
  return {
    ok: true,
    shape: {
      ...poly,
      points: nextPoints,
      ...(nextBulges && nextBulges.some(b => Math.abs(b) > EPS) ? { bulges: nextBulges } : { bulges: undefined }),
      lengths: undefined,
      radii: undefined,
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
    return { ok: false, reason: 'Select two adjacent regions to merge by deleting their internal wall.' };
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
    return { ok: false, reason: '2D union produced an empty region — ensure the shapes are adjacent.' };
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
