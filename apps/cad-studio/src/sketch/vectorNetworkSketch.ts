import { sampleLoop } from '@barocss/cad-model/app/profiles';
import {
  arcOf,
  detectSketchRegions,
  radiusToBulge,
  roundCorner,
  sampleOutline,
  sampleSlot,
  type P2,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';

export type SketchBooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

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
const MIN_REGION_AREA_MM2 = 1e-3;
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
// 2D Sketch Boolean Engine (Union / Subtract / Intersect / Exclude + Flatten)
// ---------------------------------------------------------------------------

interface PlanarSegment {
  readonly a: P2;
  readonly b: P2;
  readonly sourceIdx: number;
}

function segmentIntersectionParams(a0: P2, a1: P2, b0: P2, b1: P2): { t: number; u: number } | null {
  const rX = a1[0] - a0[0];
  const rY = a1[1] - a0[1];
  const sX = b1[0] - b0[0];
  const sY = b1[1] - b0[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = b0[0] - a0[0];
  const qpy = b0[1] - a0[1];
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return { t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)) };
  }
  return null;
}

function pointKey(p: P2): string {
  return `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
}

function evaluateBooleanMembership(op: SketchBooleanOp, insideFlags: readonly boolean[]): boolean {
  if (insideFlags.length === 0) return false;
  if (op === 'union') return insideFlags.some(Boolean);
  if (op === 'intersect') return insideFlags.every(Boolean);
  if (op === 'subtract') return insideFlags[0] && insideFlags.slice(1).every(f => !f);
  // exclude (XOR): odd number of shapes contain the point
  let count = 0;
  for (const f of insideFlags) if (f) count++;
  return count % 2 === 1;
}

/**
 * Stitch directed boundary half-edges into closed 2D loops.
 */
function stitchBoundaryLoops(edges: readonly [P2, P2][]): P2[][] {
  if (edges.length === 0) return [];
  const adj = new Map<string, { to: P2; toKey: string; used: boolean; idx: number }[]>();
  const keyToPt = new Map<string, P2>();
  edges.forEach(([a, b], idx) => {
    const ka = pointKey(a);
    const kb = pointKey(b);
    if (ka === kb) return;
    keyToPt.set(ka, a);
    keyToPt.set(kb, b);
    const list = adj.get(ka) ?? [];
    list.push({ to: b, toKey: kb, used: false, idx });
    adj.set(ka, list);
  });

  const loops: P2[][] = [];
  for (const [startKey, outgoing] of adj.entries()) {
    for (const firstEdge of outgoing) {
      if (firstEdge.used) continue;
      const loop: P2[] = [keyToPt.get(startKey)!];
      firstEdge.used = true;
      let currKey = firstEdge.toKey;
      let prevPt = keyToPt.get(startKey)!;
      let currPt = firstEdge.to;
      let guard = 0;
      while (currKey !== startKey && guard++ < edges.length + 4) {
        loop.push(currPt);
        const candidates = (adj.get(currKey) ?? []).filter(e => !e.used);
        if (candidates.length === 0) break;
        // Prefer sharpest left turn for clean minimal boundary chaining
        const inAngle = Math.atan2(currPt[1] - prevPt[1], currPt[0] - prevPt[0]);
        let best = candidates[0];
        let bestTurn = Infinity;
        for (const cand of candidates) {
          const outAngle = Math.atan2(cand.to[1] - currPt[1], cand.to[0] - currPt[0]);
          let turn = outAngle - inAngle;
          while (turn <= -Math.PI) turn += Math.PI * 2;
          while (turn > Math.PI) turn -= Math.PI * 2;
          if (turn < bestTurn) {
            bestTurn = turn;
            best = cand;
          }
        }
        best.used = true;
        prevPt = currPt;
        currPt = best.to;
        currKey = best.toKey;
      }
      if (currKey === startKey && loop.length >= 3 && Math.abs(signedArea(loop)) > 1e-3) {
        loops.push(loop);
      }
    }
  }
  return loops;
}

/**
 * Evaluate a 2D Sketch Boolean operation (`union`, `subtract`, `intersect`, `exclude`)
 * across 2+ closed sketch shapes using exact planar edge subdivision and half-space classification.
 */
export function evaluateSketchBoolean2D(
  op: SketchBooleanOp,
  shapes: readonly SketchShape[],
): SketchBooleanResult | VectorNetworkRefusal {
  const rings = shapes.map(closedShapeToRing).filter((r): r is P2[] => r !== null);
  if (rings.length < 2) {
    return { ok: false, reason: 'Select at least 2 closed sketch shapes for a 2D Boolean operation.' };
  }

  // 1. Collect all segments from all rings
  const rawSegments: PlanarSegment[] = [];
  rings.forEach((ring, sIdx) => {
    for (let i = 0; i < ring.length; i++) {
      rawSegments.push({ a: ring[i], b: ring[(i + 1) % ring.length], sourceIdx: sIdx });
    }
  });

  // 2. Subdivide every segment at all pairwise intersections
  const splitParams: number[][] = rawSegments.map(() => [0, 1]);
  for (let i = 0; i < rawSegments.length; i++) {
    for (let j = i + 1; j < rawSegments.length; j++) {
      if (rawSegments[i].sourceIdx === rawSegments[j].sourceIdx) continue;
      const hit = segmentIntersectionParams(
        rawSegments[i].a,
        rawSegments[i].b,
        rawSegments[j].a,
        rawSegments[j].b,
      );
      if (hit) {
        splitParams[i].push(hit.t);
        splitParams[j].push(hit.u);
      }
    }
  }

  // 3. Classify each atomic sub-segment by probing tiny left/right offsets from its midpoint
  const boundaryEdges: [P2, P2][] = [];
  const dissolvedWalls: [P2, P2][] = [];
  const seenUndirected = new Set<string>();

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    const params = splitParams[i]
      .sort((a, b) => a - b)
      .filter((t, idx, arr) => idx === 0 || t - arr[idx - 1] > 1e-5);
    const dx = seg.b[0] - seg.a[0];
    const dy = seg.b[1] - seg.a[1];
    const len = Math.hypot(dx, dy);
    if (len < EPS) continue;
    // Left normal (-dy, dx)/len points into CCW polygon interior
    const nx = -dy / len;
    const ny = dx / len;
    const probeDist = Math.min(1e-2, len * 0.1);

    for (let k = 0; k + 1 < params.length; k++) {
      const t0 = params[k];
      const t1 = params[k + 1];
      if (t1 - t0 < 1e-5) continue;
      const p0: P2 = [seg.a[0] + dx * t0, seg.a[1] + dy * t0];
      const p1: P2 = [seg.a[0] + dx * t1, seg.a[1] + dy * t1];
      const uKey = [pointKey(p0), pointKey(p1)].sort().join('|');
      if (seenUndirected.has(uKey)) continue;
      seenUndirected.add(uKey);

      const mx = (p0[0] + p1[0]) * 0.5;
      const my = (p0[1] + p1[1]) * 0.5;
      const leftPt: P2 = [mx + nx * probeDist, my + ny * probeDist];
      const rightPt: P2 = [mx - nx * probeDist, my - ny * probeDist];

      const leftInside = evaluateBooleanMembership(op, rings.map(r => pointInPolygon(leftPt, r)));
      const rightInside = evaluateBooleanMembership(op, rings.map(r => pointInPolygon(rightPt, r)));

      if (leftInside && !rightInside) {
        boundaryEdges.push([p0, p1]);
      } else if (!leftInside && rightInside) {
        boundaryEdges.push([p1, p0]);
      } else if (leftInside && rightInside) {
        dissolvedWalls.push([p0, p1]);
      }
    }
  }

  const loops = stitchBoundaryLoops(boundaryEdges);
  if (loops.length === 0) {
    return {
      ok: false,
      reason: `2D ${op} produced an empty region — ensure the shapes overlap appropriately.`,
    };
  }
  const area = loops.reduce((sum, loop) => sum + signedArea(loop), 0);
  return {
    ok: true,
    op,
    loops,
    area: Math.abs(area),
    dissolvedWalls,
  };
}

/**
 * 1-click Flatten to Vector Network:
 * Converts a live 2D Sketch Boolean result into clean single-contour closed `polygon` sketch shapes,
 * removing the superseded source shapes while preserving untouched shapes.
 */
function circumcircleOf3(a: P2, b: P2, c: P2): { cx: number; cy: number; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (!Number.isFinite(d) || Math.abs(d) < 1e-6) return null;
  const a2 = a[0] * a[0] + a[1] * a[1];
  const b2 = b[0] * b[0] + b[1] * b[1];
  const c2 = c[0] * c[0] + c[1] * c[1];
  const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  const r = Math.hypot(a[0] - cx, a[1] - cy);
  if (!Number.isFinite(r) || r < MIN_RADIUS_MM || r > 1e5) return null;
  return { cx, cy, r };
}

/**
 * Simplifies collinear polyline runs and fits exact circular Arc bulges to sampled curved runs,
 * ensuring flattened 2D Booleans emit clean minimal-vertex exact Line + Arc contours (Issue #72 Bug #3).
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
  const n = pts.length;
  if (n <= 4) {
    return {
      kind: 'polygon',
      points: pts.map(p => [round2(p[0]), round2(p[1])]),
      closed: true,
      pending: false,
    };
  }

  const outPoints: [number, number][] = [];
  const outBulges: number[] = [];
  let i = 0;
  while (i < n) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    const p2 = pts[(i + 2) % n];
    const circle = i + 2 < n ? circumcircleOf3(p0, p1, p2) : null;
    const segLen0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const segLen1 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (circle && segLen0 < circle.r * 0.9 && Math.abs(segLen0 - segLen1) <= Math.max(0.5, segLen0 * 0.35)) {
      let endIdx = i + 2;
      const tol = Math.max(0.05, circle.r * 0.02);
      while (endIdx + 1 < n) {
        const cand = pts[endIdx + 1];
        const distErr = Math.abs(Math.hypot(cand[0] - circle.cx, cand[1] - circle.cy) - circle.r);
        if (distErr > tol) break;
        endIdx++;
      }
      if (endIdx - i >= 3) {
        let totalSweep = 0;
        for (let k = i; k < endIdx; k++) {
          const a0 = Math.atan2(pts[k][1] - circle.cy, pts[k][0] - circle.cx);
          const a1 = Math.atan2(pts[k + 1][1] - circle.cy, pts[k + 1][0] - circle.cx);
          let da = a1 - a0;
          while (da <= -Math.PI) da += Math.PI * 2;
          while (da > Math.PI) da -= Math.PI * 2;
          totalSweep += da;
        }
        if (Math.abs(totalSweep) > 0.05 && Math.abs(totalSweep) <= Math.PI * 1.05) {
          outPoints.push([round2(p0[0]), round2(p0[1])]);
          outBulges.push(Math.tan(totalSweep * 0.25));
          i = endIdx;
          continue;
        }
      }
    }
    outPoints.push([round2(p0[0]), round2(p0[1])]);
    outBulges.push(0);
    i += 1;
  }
  const hasArc = outBulges.some(b => Math.abs(b) > EPS);
  return {
    kind: 'polygon',
    points: outPoints,
    ...(hasArc ? { bulges: outBulges } : {}),
    closed: true,
    pending: false,
  };
}

export function flattenSketchBooleanGroup(
  sketch: SketchState,
  group: SketchBooleanGroup,
): { ok: true; next: SketchState; flattenedCount: number } | VectorNetworkRefusal {
  const allShapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const sources = group.sourceIndices
    .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < allShapes.length)
    .map(idx => allShapes[idx]);
  const evaluated = evaluateSketchBoolean2D(group.op, sources);
  if (!evaluated.ok) return evaluated;

  const validLoops = evaluated.loops.filter(loop => loop.length >= 3 && Math.abs(signedArea(loop)) >= MIN_REGION_AREA_MM2);
  if (validLoops.length === 0) {
    return { ok: false, reason: 'Flattened 2D Boolean produced no non-degenerate regions.' };
  }

  const sourceSet = new Set(group.sourceIndices);
  const untouched = allShapes.filter((_, idx) => !sourceSet.has(idx));
  const flattenedPolygons: Polygon[] = validLoops.map(loop => simplifyAndFitArcLoop(loop));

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
 * Bend any straight segment of a Polygon into an exact circular Arc passing through `dragPoint`.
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
  const ax = a[0];
  const ay = a[1];
  const bx = b[0];
  const by = b[1];
  const px = dragPoint[0];
  const py = dragPoint[1];

  const denom = 2 * (ax * (by - py) + bx * (py - ay) + px * (ay - by));
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-5) {
    return { ok: false, reason: 'Drag away from the straight segment to bend into a circular arc.' };
  }
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const p2 = px * px + py * py;
  const ux = (a2 * (by - py) + b2 * (py - ay) + p2 * (ay - by)) / denom;
  const uy = (a2 * (px - bx) + b2 * (ax - px) + p2 * (bx - ax)) / denom;
  const radius = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(radius) || radius < MIN_RADIUS_MM) {
    return { ok: false, reason: 'Arc radius is too small (minimum 0.25 mm).' };
  }

  const side = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const sign = side >= 0 ? -1 : 1;
  const minor = radiusToBulge(a, b, radius, sign);
  if (minor === null || !Number.isFinite(minor)) {
    return { ok: false, reason: 'Could not solve circular arc bulge for this drag position.' };
  }
  const midX = (ax + bx) * 0.5;
  const midY = (ay + by) * 0.5;
  const chord = Math.hypot(bx - ax, by - ay);
  const bulge = Math.hypot(px - midX, py - midY) > radius + chord * 0.25 ? 1 / minor : minor;
  if (!Number.isFinite(bulge) || Math.abs(bulge) > 10) {
    return { ok: false, reason: 'Drag closer to the segment for a stable circular arc.' };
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
  const arc = arcOf(a, b, bulge);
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
  // For a cubic Bézier with midpoint B(0.5) = (p0 + 3*c1 + 3*c2 + p3)/8,
  // shifting c1 & c2 by (4/3)*deflection makes the curve pass directly through dragPoint at t=0.5.
  const k = 4 / 3;
  let c1: P2;
  let c2: P2;
  if (symmetric) {
    c1 = [
      round2(a[0] + (b[0] - a[0]) / 3 + defX * k),
      round2(a[1] + (b[1] - a[1]) / 3 + defY * k),
    ];
    c2 = [
      round2(a[0] + (2 * (b[0] - a[0])) / 3 + defX * k),
      round2(a[1] + (2 * (b[1] - a[1])) / 3 + defY * k),
    ];
  } else {
    // Asymmetric: weight handle closer to drag projection along chord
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
 * a shared branch vertex (degree 3+ topology support).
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
  const inserted: P2 = [round2(a[0] + dx * t), round2(a[1] + dy * t)];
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
 * Removes the selected vertex and smoothly bridges its two adjacent neighbors with a single edge,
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
 * cleanly via 2D Union into a single closed contour.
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
  const merged = evaluateSketchBoolean2D('union', [polyA, polyB]);
  if (!merged.ok) return merged;
  const mergedPolygon: Polygon = {
    kind: 'polygon',
    points: merged.loops[0].map(p => [round2(p[0]), round2(p[1])]),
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
