import type { Command } from '@barocss/cad-model/app';
import { withNode, type ModelNode, type SkeletonSegmentCurve, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { skeletonPathToSweepCurve, type SketchPlane } from '@barocss/cad-model/sketch';
import type { V3 } from '@barocss/cad-model/frames/sketch3d';
import { resolveSkeletonPoint } from './skeletonBounds';
import type { SkeletonDraft } from './skeletonTool';

export interface PlanarSkeletonLoop {
  readonly plane: SketchPlane;
  readonly points2D: readonly [number, number][];
  readonly areaMm2: number;
}

function round4(n: number): number {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Detects whether a 3D `SkeletonDraft` contains a closed, simple, coplanar polygon loop (`>= 3` vertices)
 * and extracts its exact float64 orthonormal `SketchPlane` + 2D `(u, v)` vertices for 1-click Extrude.
 */
export function extractClosedPlanarLoopFromSkeleton(draft: SkeletonDraft, coplanarTolMm = 0.05): PlanarSkeletonLoop | null {
  const { points, segments } = draft;
  if (points.length < 3 || segments.length < 3) return null;

  // Weld coincident points (< 1e-2 mm) so typing ΔXYZ coordinates that land back on point 0 closes the loop cleanly.
  const weldTolSq = 1e-4;
  const canonPts: V3[] = [];
  const remap = new Map<number, number>();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !p.every(Number.isFinite)) continue;
    let found = -1;
    for (let j = 0; j < canonPts.length; j++) {
      const q = canonPts[j]!;
      const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
      if (dx * dx + dy * dy + dz * dz <= weldTolSq) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      found = canonPts.length;
      canonPts.push(p);
    }
    remap.set(i, found);
  }
  if (canonPts.length < 3) return null;

  // Build adjacency list over welded point indices
  const adj = new Map<number, number[]>();
  for (const [rawA, rawB] of segments) {
    const a = remap.get(rawA);
    const b = remap.get(rawB);
    if (a === undefined || b === undefined || a === b) continue;
    const la = adj.get(a) ?? [];
    if (!la.includes(b)) la.push(b);
    adj.set(a, la);
    const lb = adj.get(b) ?? [];
    if (!lb.includes(a)) lb.push(a);
    adj.set(b, lb);
  }

  // Find a simple closed cycle where every vertex has degree 2
  const visited = new Set<number>();
  let loopIndices: number[] | null = null;
  for (const [start, neighbors] of adj) {
    if (visited.has(start) || neighbors.length !== 2) continue;
    const cycle: number[] = [start];
    let prev = start;
    let cur = neighbors[0]!;
    let closed = false;
    while (cycle.length <= canonPts.length) {
      if (cur === start) {
        closed = true;
        break;
      }
      const nbs = adj.get(cur);
      if (!nbs || nbs.length !== 2) break;
      cycle.push(cur);
      const next = nbs[0] === prev ? nbs[1]! : nbs[0]!;
      prev = cur;
      cur = next;
    }
    for (const idx of cycle) visited.add(idx);
    if (closed && cycle.length >= 3) {
      loopIndices = cycle;
      break;
    }
  }
  if (!loopIndices) return null;

  const verts: V3[] = loopIndices.map(i => canonPts[i]!);
  if (!verts.every(v => v.every(Number.isFinite))) return null;

  // Compute centroid & Newell normal
  const n = verts.length;
  let cx = 0, cy = 0, cz = 0;
  for (const v of verts) {
    cx += v[0];
    cy += v[1];
    cz += v[2];
  }
  const origin: V3 = [cx / n, cy / n, cz / n];

  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < n; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (!Number.isFinite(nLen) || nLen < 1e-6) return null;
  const normal: V3 = [nx / nLen, ny / nLen, nz / nLen];

  // Verify coplanarity within tolerance
  for (const v of verts) {
    const dist = Math.abs((v[0] - origin[0]) * normal[0] + (v[1] - origin[1]) * normal[1] + (v[2] - origin[2]) * normal[2]);
    if (dist > coplanarTolMm) return null;
  }

  // Construct float64 orthonormal xAxis & yAxis
  const ref: V3 = Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let ux = ref[1] * normal[2] - ref[2] * normal[1];
  let uy = ref[2] * normal[0] - ref[0] * normal[2];
  let uz = ref[0] * normal[1] - ref[1] * normal[0];
  const uLen = Math.hypot(ux, uy, uz);
  if (uLen < 1e-12) return null;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  const xAxis: V3 = [ux, uy, uz];
  const yAxis: V3 = [
    normal[1] * xAxis[2] - normal[2] * xAxis[1],
    normal[2] * xAxis[0] - normal[0] * xAxis[2],
    normal[0] * xAxis[1] - normal[1] * xAxis[0],
  ];

  const points2D: [number, number][] = verts.map(v => {
    const dx = v[0] - origin[0];
    const dy = v[1] - origin[1];
    const dz = v[2] - origin[2];
    return [
      round4(dx * xAxis[0] + dy * xAxis[1] + dz * xAxis[2]),
      round4(dx * yAxis[0] + dy * yAxis[1] + dz * yAxis[2]),
    ];
  });

  // Compute signed 2D shoelace area & enforce CCW winding
  let area2 = 0;
  for (let i = 0; i < points2D.length; i++) {
    const a = points2D[i]!;
    const b = points2D[(i + 1) % points2D.length]!;
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  const areaMm2 = Math.abs(area2) * 0.5;
  if (areaMm2 < 1e-4) return null;
  if (area2 < 0) points2D.reverse();

  return {
    plane: { origin, xAxis, normal },
    points2D,
    areaMm2: Math.round(areaMm2 * 100) / 100,
  };
}

/**
 * Converts a detected closed planar 3D-sketch loop into a real parametric `SketchNode` + `ExtrudeNode`
 * so the user gets an editable 3D solid (whose sketch supports all 2D tools + full Undo/Redo).
 */
export function buildExtrudeFromPlanarSkeletonLoop(
  doc: StudioDoc,
  loop: PlanarSkeletonLoop,
  heightMm = 10,
): { readonly doc: StudioDoc; readonly sketchIndex: number; readonly extrudeIndex: number } {
  const sketchIndex = doc.nodes.length;
  const sketchNode: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    plane: loop.plane,
    points: loop.points2D.map(([x, y]) => [x, y] as [number, number]),
  };
  let next = withNode(doc, sketchNode);
  const extrudeIndex = next.nodes.length;
  next = withNode(next, {
    kind: 'extrude',
    sketch: sketchIndex,
    height: Math.max(0.5, heightMm),
  });
  return { doc: next, sketchIndex, extrudeIndex };
}

/** Computes a right-handed orthonormal `(uAxis, vAxis)` basis perpendicular to any 3D `normal`. */
export function orthonormalBasisFromNormal(normal: V3): { readonly uAxis: V3; readonly vAxis: V3; readonly normal: V3 } {
  const nLen = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const n: V3 = [normal[0] / nLen, normal[1] / nLen, normal[2] / nLen];
  const ref: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let ux = ref[1] * n[2] - ref[2] * n[1];
  let uy = ref[2] * n[0] - ref[0] * n[2];
  let uz = ref[0] * n[1] - ref[1] * n[0];
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux /= uLen;
  uy /= uLen;
  uz /= uLen;
  const uAxis: V3 = [ux, uy, uz];
  const vAxis: V3 = [
    n[1] * uAxis[2] - n[2] * uAxis[1],
    n[2] * uAxis[0] - n[0] * uAxis[2],
    n[0] * uAxis[1] - n[1] * uAxis[0],
  ];
  return { uAxis, vAxis, normal: n };
}

/**
 * Appends a closed 4-vertex 3D rectangle spanned by `cornerA` → `cornerB` in the 3D plane `(uAxis, vAxis)`.
 * Works on any arbitrary 3D camera plane (e.g. 45° orbit) or XY/XZ/YZ work plane.
 */
export function append3DRectangleToDraft(
  draft: SkeletonDraft,
  cornerA: V3,
  cornerB: V3,
  uAxis: V3,
  vAxis: V3,
): SkeletonDraft | null {
  const dx = cornerB[0] - cornerA[0];
  const dy = cornerB[1] - cornerA[1];
  const dz = cornerB[2] - cornerA[2];
  const du = dx * uAxis[0] + dy * uAxis[1] + dz * uAxis[2];
  const dv = dx * vAxis[0] + dy * vAxis[1] + dz * vAxis[2];
  if (Math.abs(du) < 0.1 || Math.abs(dv) < 0.1) return null;

  const p0: V3 = [round4(cornerA[0]), round4(cornerA[1]), round4(cornerA[2])];
  const p1: V3 = [
    round4(cornerA[0] + uAxis[0] * du),
    round4(cornerA[1] + uAxis[1] * du),
    round4(cornerA[2] + uAxis[2] * du),
  ];
  const p2: V3 = [
    round4(cornerA[0] + uAxis[0] * du + vAxis[0] * dv),
    round4(cornerA[1] + uAxis[1] * du + vAxis[1] * dv),
    round4(cornerA[2] + uAxis[2] * du + vAxis[2] * dv),
  ];
  const p3: V3 = [
    round4(cornerA[0] + vAxis[0] * dv),
    round4(cornerA[1] + vAxis[1] * dv),
    round4(cornerA[2] + vAxis[2] * dv),
  ];

  const base = draft.points.length;
  return {
    ...draft,
    points: [...draft.points, p0, p1, p2, p3],
    segments: [
      ...draft.segments,
      [base, base + 1],
      [base + 1, base + 2],
      [base + 2, base + 3],
      [base + 3, base],
    ],
    ...(draft.curves ? { curves: [...draft.curves, null, null, null, null] } : {}),
  };
}

/**
 * Appends a closed N-segment regular circle centered at `center` with radius `|rimPoint - center|`
 * in the 3D plane `(uAxis, vAxis)`.
 */
export function append3DCircleToDraft(
  draft: SkeletonDraft,
  center: V3,
  rimPoint: V3,
  uAxis: V3,
  vAxis: V3,
  sides = 24,
): SkeletonDraft | null {
  const r = Math.hypot(rimPoint[0] - center[0], rimPoint[1] - center[1], rimPoint[2] - center[2]);
  if (!Number.isFinite(r) || r < 0.1) return null;
  const n = Math.max(12, Math.min(48, Math.round(sides)));
  const base = draft.points.length;
  const newPts: V3[] = [];
  const newSegs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * r;
    newPts.push([
      round4(center[0] + uAxis[0] * ca + vAxis[0] * sa),
      round4(center[1] + uAxis[1] * ca + vAxis[1] * sa),
      round4(center[2] + uAxis[2] * ca + vAxis[2] * sa),
    ]);
    newSegs.push([base + i, base + ((i + 1) % n)]);
  }
  return {
    ...draft,
    points: [...draft.points, ...newPts],
    segments: [...draft.segments, ...newSegs],
    ...(draft.curves ? { curves: [...draft.curves, ...Array(n).fill(null)] } : {}),
  };
}

/**
 * Appends a closed 3D stadium/slot loop between `centerA` and `centerB` in the 3D plane `(uAxis, vAxis)`.
 */
export function append3DSlotToDraft(
  draft: SkeletonDraft,
  centerA: V3,
  centerB: V3,
  uAxis: V3,
  vAxis: V3,
  halfWidthMm?: number,
  arcSegments = 10,
): SkeletonDraft | null {
  const dx = centerB[0] - centerA[0];
  const dy = centerB[1] - centerA[1];
  const dz = centerB[2] - centerA[2];
  const du = dx * uAxis[0] + dy * uAxis[1] + dz * uAxis[2];
  const dv = dx * vAxis[0] + dy * vAxis[1] + dz * vAxis[2];
  const span = Math.hypot(du, dv);
  if (!Number.isFinite(span) || span < 0.2) return null;

  const r = halfWidthMm !== undefined && Number.isFinite(halfWidthMm) && halfWidthMm > 0.1
    ? halfWidthMm
    : Math.max(1.5, span * 0.28);
  const ux = du / span;
  const uy = dv / span;
  // Local 3D axes along the slot centerline (`aDir`) and perpendicular in-plane (`pDir`)
  const aDir: V3 = [uAxis[0] * ux + vAxis[0] * uy, uAxis[1] * ux + vAxis[1] * uy, uAxis[2] * ux + vAxis[2] * uy];
  const pDir: V3 = [-uAxis[0] * uy + vAxis[0] * ux, -uAxis[1] * uy + vAxis[1] * ux, -uAxis[2] * uy + vAxis[2] * ux];
  const k = Math.max(6, Math.min(24, Math.round(arcSegments)));
  const newPts: V3[] = [];
  // Semicircle around centerB from -pi/2 to +pi/2
  for (let i = 0; i <= k; i++) {
    const ang = -Math.PI / 2 + (i / k) * Math.PI;
    const ca = Math.cos(ang) * r;
    const sa = Math.sin(ang) * r;
    newPts.push([
      round4(centerB[0] + aDir[0] * ca + pDir[0] * sa),
      round4(centerB[1] + aDir[1] * ca + pDir[1] * sa),
      round4(centerB[2] + aDir[2] * ca + pDir[2] * sa),
    ]);
  }
  // Semicircle around centerA from +pi/2 to +3*pi/2
  for (let i = 0; i <= k; i++) {
    const ang = Math.PI / 2 + (i / k) * Math.PI;
    const ca = Math.cos(ang) * r;
    const sa = Math.sin(ang) * r;
    newPts.push([
      round4(centerA[0] + aDir[0] * ca + pDir[0] * sa),
      round4(centerA[1] + aDir[1] * ca + pDir[1] * sa),
      round4(centerA[2] + aDir[2] * ca + pDir[2] * sa),
    ]);
  }
  const base = draft.points.length;
  const total = newPts.length;
  const newSegs: [number, number][] = Array.from({ length: total }, (_, i) => [base + i, base + ((i + 1) % total)]);
  return {
    ...draft,
    points: [...draft.points, ...newPts],
    segments: [...draft.segments, ...newSegs],
    ...(draft.curves ? { curves: [...draft.curves, ...Array(total).fill(null)] } : {}),
  };
}

/**
 * Appends a closed regular N-gon centered at `center` with its first vertex at `cornerPoint`
 * in the 3D plane `(uAxis, vAxis)`.
 */
export function append3DPolygonToDraft(
  draft: SkeletonDraft,
  center: V3,
  cornerPoint: V3,
  uAxis: V3,
  vAxis: V3,
  sides = 6,
): SkeletonDraft | null {
  const dx = cornerPoint[0] - center[0];
  const dy = cornerPoint[1] - center[1];
  const dz = cornerPoint[2] - center[2];
  const du = dx * uAxis[0] + dy * uAxis[1] + dz * uAxis[2];
  const dv = dx * vAxis[0] + dy * vAxis[1] + dz * vAxis[2];
  const r = Math.hypot(du, dv);
  if (!Number.isFinite(r) || r < 0.1) return null;
  const n = Math.max(3, Math.min(24, Math.round(sides)));
  const startAngle = Math.atan2(dv, du);
  const base = draft.points.length;
  const newPts: V3[] = [];
  const newSegs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = startAngle + (i / n) * Math.PI * 2;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * r;
    newPts.push([
      round4(center[0] + uAxis[0] * ca + vAxis[0] * sa),
      round4(center[1] + uAxis[1] * ca + vAxis[1] * sa),
      round4(center[2] + uAxis[2] * ca + vAxis[2] * sa),
    ]);
    newSegs.push([base + i, base + ((i + 1) % n)]);
  }
  return {
    ...draft,
    points: [...draft.points, ...newPts],
    segments: [...draft.segments, ...newSegs],
    ...(draft.curves ? { curves: [...draft.curves, ...Array(n).fill(null)] } : {}),
  };
}

/**
 * Appends an analytic 3D circular arc defined by `center`, `startPoint`, and `endDirPoint`
 * in the 3D plane `(uAxis, vAxis)`. Supports both minor (`<= 180°`) and major (`> 180°`) arcs
 * by placing the analytic 3D midpoint `mid` along the CCW (or CW) sweep from `startPoint` to `endPoint`.
 */
export function append3DCenterArcToDraft(
  draft: SkeletonDraft,
  center: V3,
  startPoint: V3,
  endDirPoint: V3,
  uAxis: V3,
  vAxis: V3,
  ccw = true,
): SkeletonDraft | null {
  const sdx = startPoint[0] - center[0];
  const sdy = startPoint[1] - center[1];
  const sdz = startPoint[2] - center[2];
  const su = sdx * uAxis[0] + sdy * uAxis[1] + sdz * uAxis[2];
  const sv = sdx * vAxis[0] + sdy * vAxis[1] + sdz * vAxis[2];
  const r = Math.hypot(su, sv);
  if (!Number.isFinite(r) || r < 0.1) return null;

  const edx = endDirPoint[0] - center[0];
  const edy = endDirPoint[1] - center[1];
  const edz = endDirPoint[2] - center[2];
  const eu = edx * uAxis[0] + edy * uAxis[1] + edz * uAxis[2];
  const ev = edx * vAxis[0] + edy * vAxis[1] + edz * vAxis[2];
  if (Math.hypot(eu, ev) < 0.1) return null;

  const a0 = Math.atan2(sv, su);
  const a1 = Math.atan2(ev, eu);
  let sweep = a1 - a0;
  if (ccw) {
    while (sweep <= 1e-4) sweep += Math.PI * 2;
    if (sweep >= Math.PI * 2 - 1e-4) return null;
  } else {
    while (sweep >= -1e-4) sweep -= Math.PI * 2;
    if (sweep <= -(Math.PI * 2 - 1e-4)) return null;
  }

  const endAngle = a0 + sweep;
  const midAngle = a0 + sweep * 0.5;
  const pStart: V3 = [
    round4(center[0] + uAxis[0] * Math.cos(a0) * r + vAxis[0] * Math.sin(a0) * r),
    round4(center[1] + uAxis[1] * Math.cos(a0) * r + vAxis[1] * Math.sin(a0) * r),
    round4(center[2] + uAxis[2] * Math.cos(a0) * r + vAxis[2] * Math.sin(a0) * r),
  ];
  const pMid: [number, number, number] = [
    round4(center[0] + uAxis[0] * Math.cos(midAngle) * r + vAxis[0] * Math.sin(midAngle) * r),
    round4(center[1] + uAxis[1] * Math.cos(midAngle) * r + vAxis[1] * Math.sin(midAngle) * r),
    round4(center[2] + uAxis[2] * Math.cos(midAngle) * r + vAxis[2] * Math.sin(midAngle) * r),
  ];
  const pEnd: V3 = [
    round4(center[0] + uAxis[0] * Math.cos(endAngle) * r + vAxis[0] * Math.sin(endAngle) * r),
    round4(center[1] + uAxis[1] * Math.cos(endAngle) * r + vAxis[1] * Math.sin(endAngle) * r),
    round4(center[2] + uAxis[2] * Math.cos(endAngle) * r + vAxis[2] * Math.sin(endAngle) * r),
  ];

  const base = draft.points.length;
  const nextSegs: [number, number][] = [...draft.segments, [base, base + 1]];
  const nextCurves = Array.from({ length: nextSegs.length }, (_, idx) =>
    idx === nextSegs.length - 1 ? ({ kind: 'arc' as const, mid: pMid }) : (draft.curves?.[idx] ?? null),
  );
  return {
    ...draft,
    points: [...draft.points, pStart, pEnd],
    segments: nextSegs,
    curves: nextCurves,
  };
}

type SkeletonNode = Extract<ModelNode, { kind: 'skeleton' }>;
type SurfacePatchCurve = NonNullable<Extract<ModelNode, { kind: 'surface-patch' }>['curves']>[number];

function reverseSegmentCurve(curve: SkeletonSegmentCurve | null | undefined): SkeletonSegmentCurve | null {
  if (!curve || curve.kind === 'line') return null;
  if (curve.kind === 'arc') {
    return {
      ...curve,
      ...(curve.sweep !== undefined ? { sweep: -curve.sweep } : {}),
    };
  }
  return {
    kind: 'cubic-bezier',
    c1: [curve.c2[0], curve.c2[1], curve.c2[2]],
    c2: [curve.c1[0], curve.c1[1], curve.c1[2]],
    ...(curve.tangentSymmetry ? { tangentSymmetry: curve.tangentSymmetry } : {}),
  };
}

/**
 * Extracts an ordered closed 3D boundary loop of NURBS `Curve[]` from a `skeleton` node
 * (supporting BOTH planar AND non-planar 3D saddle/Coons loops with straight, arc, or Bézier
 * segments, #1477) so `Surface Patch (곡면 패치)` can directly patch closed 3D sketch loops!
 */
export function extractClosed3DSkeletonLoopCurves(
  node: ModelNode | undefined | null,
  parameters?: Readonly<Record<string, number>>,
): SurfacePatchCurve[] | null {
  if (!node || node.kind !== 'skeleton' || node.suppressed) return null;
  const rawPts = node.points.map(pt => resolveSkeletonPoint(pt, parameters));
  if (rawPts.length < 3 || node.segments.length < 3) return null;

  // Weld coincident 3D vertices (< 1e-2 mm)
  const weldTolSq = 1e-4;
  const canonPts: V3[] = [];
  const remap = new Map<number, number>();
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (!p || !p.every(Number.isFinite)) continue;
    let found = -1;
    for (let j = 0; j < canonPts.length; j++) {
      const q = canonPts[j]!;
      const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
      if (dx * dx + dy * dy + dz * dz <= weldTolSq) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      found = canonPts.length;
      canonPts.push([p[0], p[1], p[2]]);
    }
    remap.set(i, found);
  }
  if (canonPts.length < 3) return null;

  type AdjEdge = { readonly to: number; readonly segIdx: number; readonly reversed: boolean };
  const adj = new Map<number, AdjEdge[]>();
  for (let k = 0; k < node.segments.length; k++) {
    const [rawA, rawB] = node.segments[k]!;
    const a = remap.get(rawA);
    const b = remap.get(rawB);
    if (a === undefined || b === undefined || a === b) continue;
    const la = adj.get(a) ?? [];
    if (!la.some(e => e.to === b)) la.push({ to: b, segIdx: k, reversed: false });
    adj.set(a, la);
    const lb = adj.get(b) ?? [];
    if (!lb.some(e => e.to === a)) lb.push({ to: a, segIdx: k, reversed: true });
    adj.set(b, lb);
  }

  // Find a simple closed cycle of >= 3 edges
  const visited = new Set<number>();
  let cycleEdges: Array<{ readonly from: number; readonly to: number; readonly segIdx: number; readonly reversed: boolean }> | null = null;
  for (const [start, neighbors] of adj) {
    if (visited.has(start) || neighbors.length !== 2) continue;
    const edges: Array<{ readonly from: number; readonly to: number; readonly segIdx: number; readonly reversed: boolean }> = [];
    const seenInWalk = new Set<number>([start]);
    let prev = start;
    let curEdge = neighbors[0]!;
    let closed = false;
    while (edges.length <= canonPts.length) {
      edges.push({ from: prev, to: curEdge.to, segIdx: curEdge.segIdx, reversed: curEdge.reversed });
      if (curEdge.to === start) {
        closed = true;
        break;
      }
      if (seenInWalk.has(curEdge.to)) break;
      seenInWalk.add(curEdge.to);
      const nbs = adj.get(curEdge.to);
      if (!nbs || nbs.length !== 2) break;
      const nextEdge = nbs[0]!.to === prev ? nbs[1]! : nbs[0]!;
      prev = curEdge.to;
      curEdge = nextEdge;
    }
    for (const v of seenInWalk) visited.add(v);
    if (closed && edges.length >= 3) {
      cycleEdges = edges;
      break;
    }
  }
  if (!cycleEdges) return null;

  const curves: SurfacePatchCurve[] = [];
  for (const edge of cycleEdges) {
    const p0 = canonPts[edge.from]!;
    const p1 = canonPts[edge.to]!;
    const rawCurve = (node as SkeletonNode).curves?.[edge.segIdx] ?? null;
    const orientedCurve = edge.reversed ? reverseSegmentCurve(rawCurve) : rawCurve;
    const res = skeletonPathToSweepCurve({
      points: [p0, p1],
      segments: [[0, 1]],
      ...(orientedCurve ? { curves: [orientedCurve] } : {}),
    });
    if (!res.ok || !res.curve) return null;
    curves.push(res.curve as SurfacePatchCurve);
  }
  return curves.length >= 3 ? curves : null;
}

/**
 * Wraps the standard `surface-patch` command so it builds a `surface-patch` node directly from
 * a closed 3D `skeleton` boundary loop (`curves: Curve[]`), preserving Continuity (`C0`/`G1`)
 * and `bulge` controls, live preview, and 1-step Undo (#1477).
 */
export function createSkeletonSurfacePatchCommand(
  baseCmd: Command,
  curves: readonly SurfacePatchCurve[],
  sourceSkeletonIndex?: number,
): Command {
  return {
    ...baseCmd,
    available: () => ({ ok: true }),
    build: (ctx, values) => {
      const continuity = values.continuity === 'C0' ? 'C0' : 'G1';
      const bulge = Number(values.bulge ?? 0);
      const node: ModelNode = {
        kind: 'surface-patch',
        version: 1,
        curves: structuredClone(curves) as SurfacePatchCurve[],
        continuity,
        ...(Number.isFinite(bulge) && bulge !== 0 ? { bulge } : {}),
        ...(typeof sourceSkeletonIndex === 'number' && Number.isInteger(sourceSkeletonIndex) && sourceSkeletonIndex >= 0
          ? { made: { command: 'surface-patch', values: { sourceSkeleton: sourceSkeletonIndex }, nodes: 1 } }
          : {}),
      };
      return withNode(ctx.doc, node);
    },
  };
}
