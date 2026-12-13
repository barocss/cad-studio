import {
  emptyDoc,
  withNode,
  type DocPlane,
  type SketchNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { withLook } from '@barocss/cad-model/app';
import { evaluatePart, type BodyResult } from '@barocss/cad-model/engine';
import {
  shapeNode,
  sketchShapes,
  type P2,
  type Polygon,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { computeShapeBounds } from '../sketch/sketch2dTransform';

type Plane = SketchState['plane'];
type StudioDocNode = StudioDoc['nodes'][number];

function planeYAxis(plane: Plane): [number, number, number] {
  return normalize3(cross3(plane.normal, plane.xAxis));
}

/**
 * Multi-View Silhouette Carving (`Carve Solid / 다방향 실루엣 조각`, Issue #115).
 *
 * Synthesizes 100% real parametric B-Rep `extrude` + `intersect` (+ optional `fillet`)
 * nodes in `StudioDoc` from 2 or 3 orthogonal directional sketches (`Front XZ`, `Side YZ`,
 * optional `Top XY`) so editing any source sketch later in 2D Sketch Mode immediately
 * re-carves the watertight 3D solid live.
 */

export type CarveViewSlotId = 'front-xz' | 'side-yz' | 'top-xy';
export type CarvePresetId = 'concept-car' | 'ergonomic-mouse' | 'sculpted-chess';

export interface CarveSlotConfig {
  readonly frontSketchIndex: number | null;
  readonly sideSketchIndex: number | null;
  readonly topSketchIndex: number | null;
  readonly softFilletRadius: number;
}

export interface Bounds3D {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface CarvableSketchInfo {
  readonly nodeIndex: number;
  readonly name: string;
  readonly planeKind: CarveViewSlotId | 'other';
  readonly plane: Plane;
  readonly bounds3D: Bounds3D;
}

export interface CarveOverlapIssue {
  readonly axis: 'X' | 'Y' | 'Z';
  readonly viewA: string;
  readonly viewB: string;
  readonly intervalA: readonly [number, number];
  readonly intervalB: readonly [number, number];
  readonly message: string;
}

export interface CarveBuildResult {
  readonly ok: true;
  readonly doc: StudioDoc;
  readonly carvedNodeIndex: number;
  readonly finalNodeIndex: number;
  readonly body: BodyResult;
  readonly filletApplied: boolean;
  readonly filletStatus: 'none' | 'applied' | 'fallback';
  readonly appliedFilletRadius: number;
  readonly filletNote: string | null;
  readonly upgradedInPlace: boolean;
  readonly viewCount: 2 | 3;
  readonly updatedSlots: CarveSlotConfig;
}

export interface CarveBuildOptions {
  readonly createNew?: boolean;
  readonly bodyName?: string;
}

export interface CarveBuildFailure {
  readonly ok: false;
  readonly reason: string;
  readonly overlapIssues?: readonly CarveOverlapIssue[];
}

export interface CarveStarterPresetMeta {
  readonly id: CarvePresetId;
  readonly title: string;
  readonly badge: string;
  readonly subtitle: string;
  readonly defaultFilletRadius: number;
}

export const CARVE_PLANE_FRONT_XZ: DocPlane = Object.freeze({
  origin: [0, 0, 0] as [number, number, number],
  xAxis: [1, 0, 0] as [number, number, number],
  normal: [0, -1, 0] as [number, number, number],
});

export const CARVE_PLANE_SIDE_YZ: DocPlane = Object.freeze({
  origin: [0, 0, 0] as [number, number, number],
  xAxis: [0, 1, 0] as [number, number, number],
  normal: [1, 0, 0] as [number, number, number],
});

export const CARVE_PLANE_TOP_XY: DocPlane = Object.freeze({
  origin: [0, 0, 0] as [number, number, number],
  xAxis: [1, 0, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
});

export const CARVE_SLOT_META: Readonly<Record<CarveViewSlotId, {
  readonly label: string;
  readonly shortLabel: string;
  readonly anchorKind: 'xz' | 'yz' | 'xy';
  readonly docPlane: DocPlane;
  readonly optional?: boolean;
}>> = Object.freeze({
  'front-xz': Object.freeze({
    label: 'Front (XZ)',
    shortLabel: 'Front XZ',
    anchorKind: 'xz',
    docPlane: CARVE_PLANE_FRONT_XZ,
  }),
  'side-yz': Object.freeze({
    label: 'Side (YZ)',
    shortLabel: 'Side YZ',
    anchorKind: 'yz',
    docPlane: CARVE_PLANE_SIDE_YZ,
  }),
  'top-xy': Object.freeze({
    label: 'Top (XY · Optional)',
    shortLabel: 'Top XY',
    anchorKind: 'xy',
    docPlane: CARVE_PLANE_TOP_XY,
    optional: true,
  }),
});

export const CARVE_STARTER_PRESETS: readonly CarveStarterPresetMeta[] = Object.freeze([
  Object.freeze({
    id: 'concept-car',
    title: 'Concept Car',
    badge: '2-View',
    subtitle: 'Front XZ fastback silhouette ∩ Side YZ fenders',
    defaultFilletRadius: 0,
  }),
  Object.freeze({
    id: 'ergonomic-mouse',
    title: 'Ergonomic Mouse',
    badge: '3-View',
    subtitle: 'Front XZ dome ∩ Side YZ arch ∩ Top XY teardrop',
    defaultFilletRadius: 0,
  }),
  Object.freeze({
    id: 'sculpted-chess',
    title: 'Sculpted Emblem',
    badge: '2-View Curved',
    subtitle: 'Curved hourglass silhouette carved on XZ ∩ YZ',
    defaultFilletRadius: 0,
  }),
]);

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function classifyPlaneKind(plane: Plane): CarveViewSlotId | 'other' {
  const [nx, ny, nz] = plane.normal;
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);
  if (ay >= 0.7 && ay >= ax && ay >= az) return 'front-xz';
  if (ax >= 0.7 && ax >= ay && ax >= az) return 'side-yz';
  if (az >= 0.7 && az >= ax && az >= ay) return 'top-xy';
  return 'other';
}

function computeSketchNodeBounds3D(node: SketchNode, plane: Plane): Bounds3D | null {
  try {
    const { shape, done } = sketchShapes(node);
    const allShapes = [...(done ?? []), ...(shape ? [shape] : [])].filter(s => !s.construction);
    if (allShapes.length === 0) return null;
    const yAxis = planeYAxis(plane);
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const sh of allShapes) {
      const b2 = computeShapeBounds(sh);
      if (!b2) continue;
      const corners: readonly P2[] = [
        [b2.minX, b2.minY],
        [b2.maxX, b2.minY],
        [b2.maxX, b2.maxY],
        [b2.minX, b2.maxY],
      ];
      for (const c of corners) {
        const wx = plane.origin[0] + c[0] * plane.xAxis[0] + c[1] * yAxis[0];
        const wy = plane.origin[1] + c[0] * plane.xAxis[1] + c[1] * yAxis[1];
        const wz = plane.origin[2] + c[0] * plane.xAxis[2] + c[1] * yAxis[2];
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }
    if (!Number.isFinite(minX)) return null;
    return {
      min: [round2(minX), round2(minY), round2(minZ)],
      max: [round2(maxX), round2(maxY), round2(maxZ)],
    };
  } catch {
    return null;
  }
}

function normalize3(v: readonly [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/** Resolve the exact 3D `SketchPlane` basis (`origin, normal, xAxis`) of any `SketchNode`. */
export function sketchPlaneFromNode(node: SketchNode): Plane {
  const dp = node.plane;
  if (!dp) {
    return { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };
  }
  const normal = normalize3([Number(dp.normal[0]) || 0, Number(dp.normal[1]) || 0, Number(dp.normal[2]) || 0]);
  const origin: [number, number, number] = [
    Number(dp.origin?.[0]) || 0,
    Number(dp.origin?.[1]) || 0,
    Number(dp.origin?.[2]) || 0,
  ];
  let xAxis: [number, number, number];
  if (dp.xAxis) {
    const rawU: [number, number, number] = [Number(dp.xAxis[0]) || 0, Number(dp.xAxis[1]) || 0, Number(dp.xAxis[2]) || 0];
    const dot = rawU[0] * normal[0] + rawU[1] * normal[1] + rawU[2] * normal[2];
    xAxis = normalize3([rawU[0] - dot * normal[0], rawU[1] - dot * normal[1], rawU[2] - dot * normal[2]]);
  } else {
    const ref: [number, number, number] = Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    xAxis = normalize3(cross3(ref, normal));
  }
  return { origin, xAxis, normal };
}

/** List all closed carvable sketch nodes in `doc`, classified by orthogonal view plane. */
export function listCarvableSketches(doc: StudioDoc): readonly CarvableSketchInfo[] {
  const out: CarvableSketchInfo[] = [];
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (node.kind !== 'sketch' || node.suppressed) continue;
    const plane = sketchPlaneFromNode(node);
    const bounds3D = computeSketchNodeBounds3D(node, plane);
    if (!bounds3D) continue;
    const planeKind = classifyPlaneKind(plane);
    const defaultLabel = planeKind === 'front-xz'
      ? `Sketch ${i + 1} (XZ)`
      : planeKind === 'side-yz'
        ? `Sketch ${i + 1} (YZ)`
        : planeKind === 'top-xy'
          ? `Sketch ${i + 1} (XY)`
          : `Sketch ${i + 1}`;
    const friendlyId = node.id && !/^n\d+$/.test(node.id)
      ? node.id.replace(/[_-]+/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase())
      : null;
    out.push({
      nodeIndex: i,
      name: friendlyId ?? defaultLabel,
      planeKind,
      plane,
      bounds3D,
    });
  }
  return out;
}

/** Auto-match existing document sketches to Front (XZ), Side (YZ), and optional Top (XY) slots. */
export function autoMatchCarveSlots(doc: StudioDoc): CarveSlotConfig {
  const sketches = listCarvableSketches(doc);
  const rev = [...sketches].reverse();
  const front = rev.find(s => s.planeKind === 'front-xz') ?? null;
  const side = rev.find(s => s.planeKind === 'side-yz' && s.nodeIndex !== front?.nodeIndex) ?? null;
  const top = rev.find(
    s => s.planeKind === 'top-xy' && s.nodeIndex !== front?.nodeIndex && s.nodeIndex !== side?.nodeIndex,
  ) ?? null;
  return {
    frontSketchIndex: front?.nodeIndex ?? null,
    sideSketchIndex: side?.nodeIndex ?? null,
    topSketchIndex: top?.nodeIndex ?? null,
    softFilletRadius: 0,
  };
}

function axisSpan(b: Bounds3D, axis: 0 | 1 | 2): readonly [number, number] {
  return [b.min[axis], b.max[axis]];
}

function isFlatOnAxis(b: Bounds3D, axis: 0 | 1 | 2): boolean {
  return Math.abs(b.max[axis] - b.min[axis]) < 1e-3;
}

/**
 * Detect whether any two assigned directional sketches fail to overlap along a shared 3D axis
 * (e.g., Front Z=[0..20] vs Side Z=[30..50]).
 */
export function checkCarveViewOverlap(
  doc: StudioDoc,
  config: Pick<CarveSlotConfig, 'frontSketchIndex' | 'sideSketchIndex' | 'topSketchIndex'>,
): readonly CarveOverlapIssue[] {
  const sketches = listCarvableSketches(doc);
  const byIdx = new Map(sketches.map(s => [s.nodeIndex, s]));
  const chosen: { readonly label: string; readonly info: CarvableSketchInfo }[] = [];
  if (config.frontSketchIndex !== null && byIdx.has(config.frontSketchIndex)) {
    chosen.push({ label: 'Front', info: byIdx.get(config.frontSketchIndex)! });
  }
  if (config.sideSketchIndex !== null && byIdx.has(config.sideSketchIndex)) {
    chosen.push({ label: 'Side', info: byIdx.get(config.sideSketchIndex)! });
  }
  if (config.topSketchIndex !== null && byIdx.has(config.topSketchIndex)) {
    chosen.push({ label: 'Top', info: byIdx.get(config.topSketchIndex)! });
  }

  const issues: CarveOverlapIssue[] = [];
  const axes: readonly { readonly idx: 0 | 1 | 2; readonly name: 'X' | 'Y' | 'Z' }[] = [
    { idx: 0, name: 'X' },
    { idx: 1, name: 'Y' },
    { idx: 2, name: 'Z' },
  ];

  for (let i = 0; i < chosen.length; i++) {
    for (let j = i + 1; j < chosen.length; j++) {
      const a = chosen[i];
      const b = chosen[j];
      for (const axis of axes) {
        // Only check axes that BOTH sketches span in-plane (ignore their extrusion normal axes!)
        if (isFlatOnAxis(a.info.bounds3D, axis.idx) || isFlatOnAxis(b.info.bounds3D, axis.idx)) {
          continue;
        }
        const intA = axisSpan(a.info.bounds3D, axis.idx);
        const intB = axisSpan(b.info.bounds3D, axis.idx);
        const overlap = Math.min(intA[1], intB[1]) - Math.max(intA[0], intB[0]);
        if (overlap <= 0.1) {
          issues.push({
            axis: axis.name,
            viewA: a.label,
            viewB: b.label,
            intervalA: intA,
            intervalB: intB,
            message: `${a.label} ${axis.name}=[${intA[0]}..${intA[1]}] does not overlap ${b.label} ${axis.name}=[${intB[0]}..${intB[1]}] mm.`,
          });
        }
      }
    }
  }
  return issues;
}

/**
 * 1-click Auto-Align View Centers: shifts Side / Top sketch plane origins along shared axes so
 * all assigned directional silhouettes share the same center without distorting drawn shapes.
 */
export function autoAlignCarveSketches(
  doc: StudioDoc,
  config: Pick<CarveSlotConfig, 'frontSketchIndex' | 'sideSketchIndex' | 'topSketchIndex'>,
): { readonly doc: StudioDoc; readonly alignedCount: number } {
  const sketches = listCarvableSketches(doc);
  const byIdx = new Map(sketches.map(s => [s.nodeIndex, s]));
  const front = config.frontSketchIndex !== null ? byIdx.get(config.frontSketchIndex) ?? null : null;
  const side = config.sideSketchIndex !== null ? byIdx.get(config.sideSketchIndex) ?? null : null;
  const top = config.topSketchIndex !== null ? byIdx.get(config.topSketchIndex) ?? null : null;
  if (!front) return { doc, alignedCount: 0 };

  const targetCenter: [number, number, number] = [
    (front.bounds3D.min[0] + front.bounds3D.max[0]) * 0.5,
    side ? (side.bounds3D.min[1] + side.bounds3D.max[1]) * 0.5 : (front.bounds3D.min[1] + front.bounds3D.max[1]) * 0.5,
    (front.bounds3D.min[2] + front.bounds3D.max[2]) * 0.5,
  ];

  const nextNodes: StudioDocNode[] = [...doc.nodes];
  let alignedCount = 0;

  const shiftSketchOrigin = (info: CarvableSketchInfo | null, axes: readonly (0 | 1 | 2)[]) => {
    if (!info) return;
    const node = nextNodes[info.nodeIndex];
    if (!node || node.kind !== 'sketch') return;
    const curOrigin = info.plane.origin;
    const delta: [number, number, number] = [0, 0, 0];
    let moved = false;
    for (const ax of axes) {
      if (isFlatOnAxis(info.bounds3D, ax)) continue;
      const c = (info.bounds3D.min[ax] + info.bounds3D.max[ax]) * 0.5;
      const d = round2(targetCenter[ax] - c);
      if (Math.abs(d) > 0.05) {
        delta[ax] = d;
        moved = true;
      }
    }
    if (!moved) return;
    const nextPlane: DocPlane = {
      origin: [
        round2(curOrigin[0] + delta[0]),
        round2(curOrigin[1] + delta[1]),
        round2(curOrigin[2] + delta[2]),
      ],
      xAxis: [info.plane.xAxis[0], info.plane.xAxis[1], info.plane.xAxis[2]],
      normal: [info.plane.normal[0], info.plane.normal[1], info.plane.normal[2]],
    };
    nextNodes[info.nodeIndex] = { ...node, plane: nextPlane };
    alignedCount += 1;
  };

  // Align Side to Front's shared Z center (and X if non-flat)
  shiftSketchOrigin(side, [2]);
  // Align Top to Front's X center and Side's Y center
  shiftSketchOrigin(top, [0, 1]);

  if (alignedCount === 0) return { doc, alignedCount: 0 };
  return {
    doc: { ...doc, nodes: nextNodes },
    alignedCount,
  };
}

/**
 * Reconcile persisted Carve panel slot selections against the live `StudioDoc`:
 * - Strictly enforces orthogonal plane matching (`front-xz`, `side-yz`, `top-xy`) so an `XZ`/`YZ`
 *   sketch NEVER populates `Top (XY · Optional)`.
 * - If no `XY` sketch exists, `topSketchIndex` stays strictly `null` (`None · 2-View Carve`).
 * - Prevents duplicate sketch indices across slots and hydrates from an existing `carve-views` node
 *   when present.
 */
export function reconcileCarveSlots(doc: StudioDoc, prev: CarveSlotConfig | null): CarveSlotConfig {
  const sketches = listCarvableSketches(doc);
  const byIdx = new Map(sketches.map(s => [s.nodeIndex, s]));
  const auto = autoMatchCarveSlots(doc);

  const isValidFor = (idx: number | null | undefined, slot: CarveViewSlotId): idx is number => {
    if (idx === null || idx === undefined) return false;
    const info = byIdx.get(idx);
    if (!info) return false;
    if (slot === 'top-xy') return info.planeKind === 'top-xy';
    return info.planeKind === slot || info.planeKind === 'other';
  };

  // Prefer the latest live unsuppressed `carve-views` feature if no valid user override exists
  let existingCarve: Extract<StudioDocNode, { kind: 'carve-views' }> | null = null;
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const n = doc.nodes[i];
    if (n.kind === 'carve-views' && !n.suppressed) {
      existingCarve = n;
      break;
    }
  }

  let front: number | null = isValidFor(prev?.frontSketchIndex, 'front-xz') ? prev!.frontSketchIndex : null;
  let side: number | null = isValidFor(prev?.sideSketchIndex, 'side-yz') ? prev!.sideSketchIndex : null;
  let top: number | null = isValidFor(prev?.topSketchIndex, 'top-xy') ? prev!.topSketchIndex : null;

  if (existingCarve) {
    for (const vIdx of existingCarve.views) {
      const info = byIdx.get(vIdx);
      if (!info) continue;
      if (info.planeKind === 'front-xz' && front === null) front = vIdx;
      else if (info.planeKind === 'side-yz' && side === null) side = vIdx;
      else if (info.planeKind === 'top-xy' && top === null) top = vIdx;
    }
  }

  if (front === null) front = auto.frontSketchIndex;
  if (side === null && auto.sideSketchIndex !== front) side = auto.sideSketchIndex;
  if (top === null && auto.topSketchIndex !== front && auto.topSketchIndex !== side) top = auto.topSketchIndex;

  // Enforce strict distinctness across slots
  if (side !== null && side === front) side = null;
  if (top !== null && (top === front || top === side)) top = null;

  const prevRadius = prev?.softFilletRadius;
  const existingRadius = existingCarve && typeof existingCarve.softFilletRadius === 'number'
    ? existingCarve.softFilletRadius
    : 0;
  const softFilletRadius = typeof prevRadius === 'number' && prevRadius > 0
    ? prevRadius
    : existingRadius;

  return {
    frontSketchIndex: front,
    sideSketchIndex: side,
    topSketchIndex: top,
    softFilletRadius,
  };
}

/** Find an existing `carve-views` node in `doc` that shares >= 2 views (or matches) `viewIndices`. */
export function findExistingCarveNodeIndex(doc: StudioDoc, viewIndices: readonly number[]): number {
  const targetSet = new Set(viewIndices);
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const n = doc.nodes[i];
    if (n.kind !== 'carve-views' || n.suppressed) continue;
    let shared = 0;
    for (const v of n.views) {
      if (targetSet.has(v)) shared += 1;
    }
    if (shared >= 2 || (n.views.length === targetSet.size && shared === n.views.length)) {
      return i;
    }
  }
  return -1;
}

function nodeReferencesIndex(node: StudioDocNode, targetIdx: number): boolean {
  const checkVal = (val: unknown): boolean => {
    if (!val || typeof val !== 'object') return false;
    if (Array.isArray(val)) return val.some(checkVal);
    const obj = val as Record<string, unknown>;
    if (typeof obj.node === 'number' && obj.node === targetIdx) return true;
    return Object.values(obj).some(checkVal);
  };
  if (node.kind === 'carve-views' && node.views.includes(targetIdx)) return true;
  if ('sketch' in node && typeof node.sketch === 'number' && node.sketch === targetIdx) return true;
  if ('sketches' in node && Array.isArray(node.sketches) && node.sketches.includes(targetIdx)) return true;
  if ('path' in node && typeof node.path === 'number' && node.path === targetIdx) return true;
  if ('section' in node && typeof node.section === 'number' && node.section === targetIdx) return true;
  return checkVal(node);
}

function shiftNodeIndicesAfterRemoval(node: StudioDocNode, removedIdx: number): StudioDocNode {
  const shift = (n: number) => (n > removedIdx ? n - 1 : n);
  const patchRef = (val: unknown): unknown => {
    if (!val || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(patchRef);
    const obj = val as Record<string, unknown>;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'node' && typeof v === 'number' && v > removedIdx) {
        next[k] = v - 1;
        changed = true;
      } else {
        const pv = patchRef(v);
        if (pv !== v) changed = true;
        next[k] = pv;
      }
    }
    return changed ? next : val;
  };
  const patched = patchRef(node) as StudioDocNode;
  if (patched.kind === 'carve-views') {
    return { ...patched, views: patched.views.map(shift) };
  }
  if ('sketch' in patched && typeof patched.sketch === 'number' && patched.sketch > removedIdx) {
    return { ...patched, sketch: patched.sketch - 1 };
  }
  if ('sketches' in patched && Array.isArray(patched.sketches)) {
    return { ...patched, sketches: patched.sketches.map(s => (typeof s === 'number' ? shift(s) : s)) };
  }
  return patched;
}

function uniqueCarveNodeId(nodes: readonly StudioDocNode[], viewCount: 2 | 3, excludeIdx = -1): string {
  const base = viewCount === 3 ? 'carve_3view' : 'carve_2view';
  const taken = new Set(
    nodes
      .filter((_, i) => i !== excludeIdx)
      .map(n => n.id)
      .filter((id): id is string => typeof id === 'string'),
  );
  if (!taken.has(base)) return base;
  for (let k = 2; k < 100; k++) {
    const candidate = `${base}_${k}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}_${Date.now()}`;
}

function bodyVolumeApprox(body: BodyResult): number {
  if (typeof body.volume === 'number' && Number.isFinite(body.volume) && body.volume > 0) {
    return body.volume;
  }
  const pos = body.mesh.positions;
  const idx = body.mesh.indices;
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(vol);
}

/**
 * Synthesize or upgrade a first-class parametric `carve-views` B-Rep feature
 * for 2–3 directional sketches and verify watertight B-Rep evaluation via `evaluatePart()`.
 */
export function buildCarveSolidDoc(
  doc: StudioDoc,
  config: CarveSlotConfig,
  options?: CarveBuildOptions,
): CarveBuildResult | CarveBuildFailure {
  const sketches = listCarvableSketches(doc);
  const byIdx = new Map(sketches.map(s => [s.nodeIndex, s]));

  const slots: { readonly slotId: CarveViewSlotId; readonly slotLabel: string; readonly info: CarvableSketchInfo }[] = [];
  if (config.frontSketchIndex !== null) {
    const info = byIdx.get(config.frontSketchIndex);
    if (info) slots.push({ slotId: 'front-xz', slotLabel: 'Front', info });
  }
  if (config.sideSketchIndex !== null) {
    const info = byIdx.get(config.sideSketchIndex);
    if (info && !slots.some(s => s.info.nodeIndex === info.nodeIndex)) {
      slots.push({ slotId: 'side-yz', slotLabel: 'Side', info });
    }
  }
  if (config.topSketchIndex !== null) {
    const info = byIdx.get(config.topSketchIndex);
    if (info && !slots.some(s => s.info.nodeIndex === info.nodeIndex)) {
      slots.push({ slotId: 'top-xy', slotLabel: 'Top', info });
    }
  }

  if (slots.length < 2) {
    return {
      ok: false,
      reason: 'Assign at least 2 distinct directional sketches (e.g. Front XZ + Side YZ) to carve a 3D solid.',
    };
  }

  const overlapIssues = checkCarveViewOverlap(doc, config);
  if (overlapIssues.length > 0) {
    return {
      ok: false,
      reason: `${overlapIssues[0].message} Click "Auto-Align Centers" to align your directional sketches.`,
      overlapIssues,
    };
  }

  const viewCount: 2 | 3 = slots.length >= 3 ? 3 : 2;
  const rawViewIndices = slots.map(({ info }) => info.nodeIndex);
  const radius = round2(Math.max(0, Math.min(5, config.softFilletRadius || 0)));
  const wantFillet = radius >= 0.05;
  const displayName = options?.bodyName ?? (viewCount === 3 ? 'Carve 3-View' : 'Carve 2-View');

  // Determine whether to upgrade an existing `carve-views` node in-place instead of appending a duplicate body (#173).
  const existingIdx = options?.createNew ? -1 : findExistingCarveNodeIndex(doc, rawViewIndices);
  let upgradedInPlace = false;
  let targetDoc: StudioDoc = doc;
  let viewIndices: number[] = [...rawViewIndices];
  let carvedNodeIndex = doc.nodes.length;
  let replaceMode: 'append' | 'inplace' = 'append';
  let staleCarveKey: string | null = null;

  if (existingIdx >= 0) {
    const maxViewIdx = Math.max(...rawViewIndices);
    const oldNode = doc.nodes[existingIdx];
    staleCarveKey = oldNode?.id ?? `b${existingIdx}`;
    if (maxViewIdx < existingIdx) {
      // All referenced sketches precede the existing carve node — update strictly in-place!
      replaceMode = 'inplace';
      carvedNodeIndex = existingIdx;
      upgradedInPlace = true;
    } else {
      // A newer sketch (e.g. Top XY) was added AFTER the existing 2-view carve node.
      // Remove the superseded carve node (if nothing downstream depends on it) and place the upgraded
      // 3-view carve node cleanly at the end so there is still only ONE carved body!
      const hasDependents = doc.nodes.slice(existingIdx + 1).some(n => nodeReferencesIndex(n, existingIdx));
      if (!hasDependents) {
        const compactedNodes = doc.nodes
          .filter((_, i) => i !== existingIdx)
          .map((n, newIdx) => (newIdx >= existingIdx ? shiftNodeIndicesAfterRemoval(n, existingIdx) : n));
        targetDoc = { ...doc, nodes: compactedNodes };
        viewIndices = rawViewIndices.map(v => (v > existingIdx ? v - 1 : v));
        carvedNodeIndex = compactedNodes.length;
        replaceMode = 'append';
        upgradedInPlace = true;
      }
    }
  }

  const nodeId = uniqueCarveNodeId(
    targetDoc.nodes,
    viewCount,
    replaceMode === 'inplace' ? carvedNodeIndex : -1,
  );

  const materializeDoc = (softFilletRadius?: number): StudioDoc => {
    const carveNode: StudioDocNode = {
      id: nodeId,
      kind: 'carve-views',
      views: viewIndices,
      ...(softFilletRadius !== undefined ? { softFilletRadius } : {}),
    };
    if (replaceMode === 'inplace') {
      const nextNodes = [...targetDoc.nodes];
      nextNodes[carvedNodeIndex] = carveNode;
      return { ...targetDoc, nodes: nextNodes };
    }
    return withNode(targetDoc, carveNode);
  };

  const attachCleanBodyName = (builtDoc: StudioDoc, body: BodyResult): StudioDoc => {
    let cleaned = builtDoc;
    if (staleCarveKey && staleCarveKey !== body.key && cleaned.bodies?.[staleCarveKey]) {
      const nextBodies = { ...cleaned.bodies };
      delete nextBodies[staleCarveKey];
      cleaned = { ...cleaned, bodies: nextBodies };
    }
    return withLook(cleaned, body, { name: displayName });
  };

  const updatedSlots: CarveSlotConfig = {
    frontSketchIndex: slots.find(s => s.slotId === 'front-xz')
      ? viewIndices[slots.findIndex(s => s.slotId === 'front-xz')]
      : null,
    sideSketchIndex: slots.find(s => s.slotId === 'side-yz')
      ? viewIndices[slots.findIndex(s => s.slotId === 'side-yz')]
      : null,
    topSketchIndex: slots.find(s => s.slotId === 'top-xy')
      ? viewIndices[slots.findIndex(s => s.slotId === 'top-xy')]
      : null,
    softFilletRadius: radius,
  };

  // Always evaluate the crisp carved solid first so Soft-Fillet feedback is 100% honest (never claims
  // ridge rounding succeeded if geometry/volume/face-count did not actually change!).
  const crispDoc = materializeDoc(undefined);
  const crispEval = evaluatePart(crispDoc, 0);
  if (!crispEval.ok || crispEval.bodies.length === 0) {
    return {
      ok: false,
      reason: !crispEval.ok
        ? (crispEval.error.detail || crispEval.error.title || 'Directional sketches could not intersect into a valid solid.')
        : 'Carve intersection produced an empty solid. Ensure both directional profiles overlap.',
    };
  }
  const crispBody = crispEval.bodies.find(b => b.ref?.node === carvedNodeIndex) ?? crispEval.bodies[crispEval.bodies.length - 1];
  const crispVol = bodyVolumeApprox(crispBody);
  const crispFaces = crispBody.mesh.faces.length;

  if (wantFillet) {
    const filletedDoc = materializeDoc(radius);
    const evF = evaluatePart(filletedDoc, 0);
    if (evF.ok && evF.bodies.length > 0) {
      const filletBody = evF.bodies.find(b => b.ref?.node === carvedNodeIndex) ?? evF.bodies[evF.bodies.length - 1];
      const filletVol = bodyVolumeApprox(filletBody);
      const filletFaces = filletBody.mesh.faces.length;
      const actuallyFilleted = Math.abs(filletVol - crispVol) > 1e-2 || filletFaces > crispFaces;
      if (actuallyFilleted) {
        return {
          ok: true,
          doc: attachCleanBodyName(filletedDoc, filletBody),
          carvedNodeIndex,
          finalNodeIndex: carvedNodeIndex,
          body: filletBody,
          filletApplied: true,
          filletStatus: 'applied',
          appliedFilletRadius: radius,
          filletNote: `Soft-Carve rounded ridge edges at R${radius} mm`,
          upgradedInPlace,
          viewCount,
          updatedSlots,
        };
      }
    }
  }

  return {
    ok: true,
    doc: attachCleanBodyName(crispDoc, crispBody),
    carvedNodeIndex,
    finalNodeIndex: carvedNodeIndex,
    body: crispBody,
    filletApplied: false,
    filletStatus: wantFillet ? 'fallback' : 'none',
    appliedFilletRadius: 0,
    filletNote: wantFillet
      ? `Soft-Carve R${radius} mm exceeded local ridge clearance — kept crisp carved solid (try smaller R).`
      : null,
    upgradedInPlace,
    viewCount,
    updatedSlots,
  };
}

function polygonSketchNode(id: string, plane: DocPlane, poly: Polygon): StudioDocNode {
  const built = shapeNode(poly);
  if (!built) {
    throw new Error(`Invalid starter carve polygon for ${id}`);
  }
  return {
    ...built,
    id,
    plane,
  };
}

function addNamedSketch(doc: StudioDoc, id: string, _label: string, plane: DocPlane, poly: Polygon): StudioDoc {
  return withNode(doc, polygonSketchNode(id, plane, poly));
}

/**
 * Build a complete parametric starter `StudioDoc` with editable directional sketches + live
 * carved 3D B-Rep solid (`concept-car` 2-view, `ergonomic-mouse` 3-view, `sculpted-chess` 2-view).
 */
export function buildCarvePresetDoc(
  presetId: CarvePresetId,
  softFilletRadius = 0,
): {
  readonly doc: StudioDoc;
  readonly config: CarveSlotConfig;
  readonly result: CarveBuildResult;
} {
  let doc = emptyDoc();
  let config: CarveSlotConfig;

  if (presetId === 'concept-car') {
    // Front XZ: sleek aerodynamic fastback car side silhouette (X = length -48..+48, Z = height 0..28)
    const carFront: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-48, 0],
        [48, 0],
        [46, 11],
        [24, 15],
        [6, 26],
        [-22, 25],
        [-44, 14],
      ],
      bulges: [0, 0.08, 0.08, 0.14, 0.12, 0.1, 0.08],
    };
    // Side YZ: wide athletic body cross-section tapering into cabin roof (Y = width -22..+22, Z = height 0..28)
    const carSide: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-22, 0],
        [22, 0],
        [21, 13],
        [15, 28],
        [-15, 28],
        [-21, 13],
      ],
      bulges: [0, 0.08, 0.08, 0.16, 0.08, 0.08],
    };
    doc = addNamedSketch(doc, 'carve_front_car', 'Carve Front (XZ) · Car Profile', CARVE_PLANE_FRONT_XZ, carFront);
    doc = addNamedSketch(doc, 'carve_side_car', 'Carve Side (YZ) · Car Section', CARVE_PLANE_SIDE_YZ, carSide);
    config = { frontSketchIndex: 0, sideSketchIndex: 1, topSketchIndex: null, softFilletRadius };
  } else if (presetId === 'ergonomic-mouse') {
    // Front XZ: convex palm-contoured dome (CCW polygon -> positive bulge bows outward/upward!)
    const mouseFront: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-42, 0],
        [42, 0],
        [38, 10],
        [14, 24],
        [-16, 25],
        [-38, 13],
      ],
      bulges: [0, 0.1, 0.14, 0.16, 0.14, 0.1],
    };
    // Side YZ: convex ergonomic palm arch
    const mouseSide: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-24, 0],
        [24, 0],
        [20, 17],
        [-20, 17],
      ],
      bulges: [0, 0.12, 0.34, 0.12],
    };
    // Top XY: convex sculpted pebble/teardrop mouse planform
    const mouseTop: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-34, -20],
        [32, -18],
        [32, 18],
        [-34, 20],
      ],
      bulges: [0.1, 0.38, 0.1, 0.4],
    };
    doc = addNamedSketch(doc, 'carve_front_mouse', 'Carve Front (XZ) · Mouse Dome', CARVE_PLANE_FRONT_XZ, mouseFront);
    doc = addNamedSketch(doc, 'carve_side_mouse', 'Carve Side (YZ) · Mouse Arch', CARVE_PLANE_SIDE_YZ, mouseSide);
    doc = addNamedSketch(doc, 'carve_top_mouse', 'Carve Top (XY) · Mouse Plan', CARVE_PLANE_TOP_XY, mouseTop);
    config = { frontSketchIndex: 0, sideSketchIndex: 1, topSketchIndex: 2, softFilletRadius };
  } else {
    // Sculpted Chess Piece / Emblem (2-View Curved XZ ∩ YZ)
    const chessFront: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-18, 0],
        [18, 0],
        [14, 10],
        [10, 32],
        [15, 42],
        [-15, 42],
        [-10, 32],
        [-14, 10],
      ],
      bulges: [0, 0.1, -0.14, 0.12, 0.38, 0.12, -0.14, 0.1],
    };
    const chessSide: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [-18, 0],
        [18, 0],
        [14, 10],
        [9, 32],
        [14, 42],
        [-14, 42],
        [-9, 32],
        [-14, 10],
      ],
      bulges: [0, 0.1, -0.14, 0.12, 0.38, 0.12, -0.14, 0.1],
    };
    doc = addNamedSketch(doc, 'carve_front_emblem', 'Carve Front (XZ) · Emblem', CARVE_PLANE_FRONT_XZ, chessFront);
    doc = addNamedSketch(doc, 'carve_side_emblem', 'Carve Side (YZ) · Emblem', CARVE_PLANE_SIDE_YZ, chessSide);
    config = { frontSketchIndex: 0, sideSketchIndex: 1, topSketchIndex: null, softFilletRadius };
  }

  const res = buildCarveSolidDoc(doc, config);
  if (!res.ok) {
    throw new Error(`Starter preset "${presetId}" failed to build: ${res.reason}`);
  }
  return { doc: res.doc, config, result: res };
}
