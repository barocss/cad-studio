import {
  AssemblySceneRenderer,
  type AssemblyPartInstance,
  type GeometryInput,
  type Mesh,
  type SceneRenderFramePlan,
  type Viewer,
} from '@barocss/gpu/viewer';
import type { GpuAabb3, GpuDrivenCullCamera } from '@barocss/gpu';
import { emptyDoc, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { poseMatrix } from './instancePose';
import { placementOf, rotationSteps, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';

/** Automatically activate GPU-driven indirect batching & culling telemetry above this total instance count. */
export const GPU_DRIVEN_INSTANCE_THRESHOLD = 250;
/** Soft memory guard budget (MB) covering JS heap + packed GPU instance/mesh buffers. */
export const GPU_MEMORY_BUDGET_MB = 512;

export type GpuMemoryGuardStatus = 'ok' | 'warning' | 'critical';

export interface MeshAssemblyGpuDrivenStats {
  readonly active: boolean;
  readonly threshold: number;
  readonly instanceCount: number;
  readonly batchCount: number;
  readonly naiveDrawCalls: number;
  readonly indirectDrawCalls: number;
  readonly drawCallReductionPct: number;
  readonly packedMatrixBytes: number;
  readonly gpuBufferBytes: number;
  readonly jsHeapUsedMB: number | null;
  readonly memoryBudgetMB: number;
  readonly memoryStatus: GpuMemoryGuardStatus;
  readonly frameTimeMs: number;
  readonly fps: number;
  readonly visibleParts: number;
  readonly frustumCulled: number;
  readonly hiZOccluded: number;
  readonly subPixelCulled: number;
  readonly cullTimeMs: number;
  readonly hiZActive: boolean;
}

export type Placement = { path: string; leaf: PartInstance; matrix: Float64Array };

/**
 * Structure-of-Arrays placement buffer packing all leaf occurrence paths, references,
 * and column-major 4x4 world transforms into one contiguous `Float32Array` instead of
 * allocating `N` wrapper objects and `4 * N` temporary `Float64Array` buffers.
 */
export class MeshAssemblyPlacements implements Iterable<Placement> {
  readonly paths: string[];
  readonly leaves: PartInstance[];
  readonly matrices: Float32Array;
  private cursor = 0;

  constructor(capacity: number) {
    this.paths = new Array<string>(capacity);
    this.leaves = new Array<PartInstance>(capacity);
    this.matrices = new Float32Array(capacity * 16);
  }

  get length(): number {
    return this.cursor;
  }

  /** Appends one composed leaf placement directly into the contiguous transform buffer. */
  append(
    path: string,
    leaf: PartInstance,
    parent: Float64Array,
    leafR: readonly number[] | null,
  ): void {
    const idx = this.cursor++;
    this.paths[idx] = path;
    this.leaves[idx] = leaf;
    const out = this.matrices;
    const off = idx * 16;
    const pos = leaf.position;
    const px = pos[0], py = pos[1], pz = pos[2];

    if (leafR === null) {
      // Zero-rotation fast path: columns 0..2 equal parent's 3x3 basis.
      out[off] = parent[0]; out[off + 1] = parent[1]; out[off + 2] = parent[2]; out[off + 3] = 0;
      out[off + 4] = parent[4]; out[off + 5] = parent[5]; out[off + 6] = parent[6]; out[off + 7] = 0;
      out[off + 8] = parent[8]; out[off + 9] = parent[9]; out[off + 10] = parent[10]; out[off + 11] = 0;
    } else {
      // General rotated leaf: parent * poseMatrix(leafR, pos), where leafR is row-major 3x3.
      for (let col = 0; col < 3; col++) {
        const r0 = leafR[col], r1 = leafR[3 + col], r2 = leafR[6 + col];
        const cOff = off + col * 4;
        out[cOff] = parent[0] * r0 + parent[4] * r1 + parent[8] * r2;
        out[cOff + 1] = parent[1] * r0 + parent[5] * r1 + parent[9] * r2;
        out[cOff + 2] = parent[2] * r0 + parent[6] * r1 + parent[10] * r2;
        out[cOff + 3] = 0;
      }
    }
    out[off + 12] = parent[0] * px + parent[4] * py + parent[8] * pz + parent[12];
    out[off + 13] = parent[1] * px + parent[5] * py + parent[9] * pz + parent[13];
    out[off + 14] = parent[2] * px + parent[6] * py + parent[10] * pz + parent[14];
    out[off + 15] = 1;
  }

  *[Symbol.iterator](): IterableIterator<Placement> {
    for (let i = 0; i < this.cursor; i++) {
      const mOff = i * 16;
      const mat = new Float64Array(16);
      for (let k = 0; k < 16; k++) mat[k] = this.matrices[mOff + k];
      yield { path: this.paths[i], leaf: this.leaves[i], matrix: mat };
    }
  }
}

export type MeshAssemblyPlan = { hosts: Set<string>; parts: Map<StudioDoc, MeshAssemblyPlacements> };
export type MeshAssemblyBatch = {
  geometry: GeometryInput;
  paths: string[];
  transforms: Float32Array | number[];
  colors: Float32Array | number[];
  opacity: number;
};
export type MeshAssemblyBody = { key: string; mesh: Pick<BodyResult['mesh'], 'positions' | 'normals' | 'indices'> };
type Bounds = { min: Vec3; max: Vec3 };

function hostMatrix(inst: PartInstance): Float64Array {
  const { m, t } = placementOf(inst);
  return poseMatrix({ R: Float64Array.from(m), t: Float64Array.from(t) }, undefined);
}

const plainDocKeys = new Set(['format', 'schema', 'units', 'parameters', 'nodes', 'outputs', 'nextId', 'instances']);
const plainSlotKeys = new Set(['id', 'name', 'doc', 'position', 'rotation', 'part', 'rigidity', 'hidden', 'looks']);

function hasOnlyKeys(obj: object, allowed: ReadonlySet<string>): boolean {
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && !allowed.has(key)) return false;
  }
  return true;
}

function plainSlot(inst: PartInstance): boolean {
  return inst.rigidity !== 'flexible' && hasOnlyKeys(inst, plainSlotKeys);
}

function validLooks(looks: PartInstance['looks'], validCache: WeakSet<object>): boolean {
  if (!looks) return true;
  if (validCache.has(looks)) return true;
  for (const bodyKey in looks) {
    if (!Object.prototype.hasOwnProperty.call(looks, bodyKey)) continue;
    const look = looks[bodyKey];
    if (!look || typeof look !== 'object') return false;
    for (const k in look) {
      if (Object.prototype.hasOwnProperty.call(look, k) && k !== 'color' && k !== 'opacity') return false;
    }
  }
  validCache.add(looks);
  return true;
}

type LeafDocMeta = { readonly nodeCount: number; readonly outputCount: number };

function inspectLeafDoc(leafDoc: StudioDoc, cache: Map<StudioDoc, LeafDocMeta | null>): LeafDocMeta | null {
  const cached = cache.get(leafDoc);
  if (cached !== undefined) return cached;
  if (
    leafDoc.instances?.length
    || leafDoc.nodes.length === 0
    || !hasOnlyKeys(leafDoc, plainDocKeys)
    || !leafDoc.nodes.every(node => node.kind === 'mesh')
  ) {
    cache.set(leafDoc, null);
    return null;
  }
  let outputCount = 0;
  for (const k in leafDoc.outputs) {
    if (Object.prototype.hasOwnProperty.call(leafDoc.outputs, k)) outputCount++;
  }
  const meta: LeafDocMeta = { nodeCount: leafDoc.nodes.length, outputCount };
  cache.set(leafDoc, meta);
  return meta;
}

type CachedRotation = { readonly stepsLen: number; readonly R: readonly number[] | null };

/** Mesh-only rigid racks can place their leaf results directly. Keep feature and assembly contexts on the ordinary evaluator. */
export function meshAssemblyPlan(doc: StudioDoc): MeshAssemblyPlan | null {
  if (!doc.instances?.length || !hasOnlyKeys(doc, plainDocKeys)) return null;

  const hosts = new Set<string>();
  const validHosts: PartInstance[] = [];
  const docMetaCache = new Map<StudioDoc, LeafDocMeta | null>();
  const validLooksCache = new WeakSet<object>();
  const rotationCache = new Map<string, CachedRotation>();
  const partCounts = new Map<StudioDoc, number>();
  let exceedsPartLimit = false;

  for (const host of doc.instances) {
    const leaves = host.doc.instances;
    if (
      !leaves?.length
      || !plainSlot(host)
      || host.looks
      || host.doc.nodes.length
      || !hasOnlyKeys(host.doc, plainDocKeys)
    ) {
      continue;
    }
    let allLeavesPlain = true;
    for (let i = 0; i < leaves.length; i++) {
      const leaf = leaves[i];
      if (!plainSlot(leaf) || !inspectLeafDoc(leaf.doc, docMetaCache) || !validLooks(leaf.looks, validLooksCache)) {
        allLeavesPlain = false;
        break;
      }
    }
    if (!allLeavesPlain) continue;

    hosts.add(host.id);
    if (host.hidden) continue;
    validHosts.push(host);

    let features = 0;
    for (let i = 0; i < leaves.length; i++) {
      const leaf = leaves[i];
      if (leaf.hidden) continue;
      const meta = docMetaCache.get(leaf.doc)!;
      const rot = leaf.rotation;
      let rotStepsLen = 0;
      if (rot[0] !== 0 || rot[1] !== 0 || rot[2] !== 0) {
        const rKey = `${rot[0]},${rot[1]},${rot[2]}`;
        let cachedRot = rotationCache.get(rKey);
        if (!cachedRot) {
          cachedRot = { stepsLen: rotationSteps(rot).length, R: placementOf(leaf).m };
          rotationCache.set(rKey, cachedRot);
        }
        rotStepsLen = cachedRot.stepsLen;
      }
      const pos = leaf.position;
      const hasOffset = pos[0] !== 0 || pos[1] !== 0 || pos[2] !== 0 ? 1 : 0;
      features += meta.nodeCount + meta.outputCount * (rotStepsLen + hasOffset);
      partCounts.set(leaf.doc, (partCounts.get(leaf.doc) ?? 0) + 1);
    }
    exceedsPartLimit ||= features > 512;
  }

  if (!exceedsPartLimit) return null;

  const parts = new Map<StudioDoc, MeshAssemblyPlacements>();
  for (const [leafDoc, count] of partCounts) {
    parts.set(leafDoc, new MeshAssemblyPlacements(count));
  }

  for (let hi = 0; hi < validHosts.length; hi++) {
    const host = validHosts[hi];
    const parent = hostMatrix(host);
    const prefix = host.id + '/';
    const leaves = host.doc.instances!;
    for (let li = 0; li < leaves.length; li++) {
      const leaf = leaves[li];
      if (leaf.hidden) continue;
      const rot = leaf.rotation;
      let leafR: readonly number[] | null = null;
      if (rot[0] !== 0 || rot[1] !== 0 || rot[2] !== 0) {
        leafR = rotationCache.get(`${rot[0]},${rot[1]},${rot[2]}`)!.R;
      }
      parts.get(leaf.doc)!.append(prefix + leaf.id, leaf, parent, leafR);
    }
  }

  return { hosts, parts };
}

function joinBodies(bodies: MeshAssemblyBody[]): GeometryInput {
  if (bodies.length === 1) {
    const { positions, normals, indices } = bodies[0].mesh;
    return {
      positions: positions instanceof Float32Array ? positions : new Float32Array(positions),
      normals: normals instanceof Float32Array ? normals : new Float32Array(normals),
      indices: indices instanceof Uint32Array ? indices : new Uint32Array(indices),
    };
  }
  const vertices = bodies.reduce((n, b) => n + b.mesh.positions.length, 0);
  const positions = new Float32Array(vertices), normals = new Float32Array(vertices);
  const indices = new Uint32Array(bodies.reduce((n, b) => n + b.mesh.indices.length, 0));
  let v = 0, i = 0;
  for (const { mesh } of bodies) {
    positions.set(mesh.positions, v); normals.set(mesh.normals, v);
    const baseVertex = v / 3;
    for (let k = 0; k < mesh.indices.length; k++) indices[i++] = mesh.indices[k] + baseVertex;
    v += mesh.positions.length;
  }
  return { positions, normals, indices };
}

const DEFAULT_BODY_COLOR = '#b7bac1';
const DEFAULT_BODY_RGB: readonly [number, number, number] = [
  0xb7 / 255,
  0xba / 255,
  0xc1 / 255,
];
const HEX_RGB_CACHE = new Map<string, readonly [number, number, number]>([
  [DEFAULT_BODY_COLOR, DEFAULT_BODY_RGB],
]);

function parseHexColorRgb(color: string): readonly [number, number, number] {
  const cached = HEX_RGB_CACHE.get(color);
  if (cached) return cached;
  const rgb: readonly [number, number, number] = [
    parseInt(color.slice(1, 3), 16) / 255,
    parseInt(color.slice(3, 5), 16) / 255,
    parseInt(color.slice(5, 7), 16) / 255,
  ];
  if (HEX_RGB_CACHE.size < 4096) HEX_RGB_CACHE.set(color, rgb);
  return rgb;
}

/**
 * Partitions `bodies` into style-equivalent draw groups without `JSON.stringify` / `JSON.parse`:
 * two bodies share a group iff every occurrence paints them with the exact same `(color, opacity)`.
 */
function partitionBodiesByStyle(
  bodies: MeshAssemblyBody[],
  leaves: readonly PartInstance[],
): MeshAssemblyBody[][] {
  const bodyCount = bodies.length;
  if (bodyCount === 0) return [];
  if (bodyCount === 1) return [bodies];

  const groupIds = new Int32Array(bodyCount);
  const groupRep = new Int32Array(bodyCount);
  let numGroups = 1;
  groupRep[0] = 0;

  for (let i = 0; i < leaves.length && numGroups < bodyCount; i++) {
    const looks = leaves[i].looks;
    if (!looks) continue;

    let needsSplit = false;
    for (let b = 1; b < bodyCount; b++) {
      const gid = groupIds[b];
      const repIdx = groupRep[gid];
      if (repIdx === b) continue;
      const lookB = looks[bodies[b].key];
      const lookRep = looks[bodies[repIdx].key];
      const colB = lookB?.color ?? DEFAULT_BODY_COLOR;
      const colRep = lookRep?.color ?? DEFAULT_BODY_COLOR;
      const opB = lookB?.opacity ?? 1;
      const opRep = lookRep?.opacity ?? 1;
      if (colB !== colRep || !Object.is(opB, opRep)) {
        needsSplit = true;
        break;
      }
    }
    if (!needsSplit) continue;

    const splitMap = new Map<string, number>();
    let nextGroupId = 0;
    for (let b = 0; b < bodyCount; b++) {
      const look = looks[bodies[b].key];
      const sig = `${groupIds[b]}\u0000${look?.color ?? DEFAULT_BODY_COLOR}\u0000${look?.opacity ?? 1}`;
      let gid = splitMap.get(sig);
      if (gid === undefined) {
        gid = nextGroupId++;
        splitMap.set(sig, gid);
        groupRep[gid] = b;
      }
      groupIds[b] = gid;
    }
    numGroups = nextGroupId;
  }

  if (numGroups === 1) return [bodies];

  const orderedGroups: MeshAssemblyBody[][] = [];
  const bucketByGroupId = new Int32Array(numGroups).fill(-1);
  for (let b = 0; b < bodyCount; b++) {
    const gid = groupIds[b];
    let bucketIdx = bucketByGroupId[gid];
    if (bucketIdx === -1) {
      bucketIdx = orderedGroups.length;
      bucketByGroupId[gid] = bucketIdx;
      orderedGroups.push([]);
    }
    orderedGroups[bucketIdx].push(bodies[b]);
  }
  return orderedGroups;
}

export function meshAssemblyBatches(
  bodies: MeshAssemblyBody[],
  placements: MeshAssemblyPlacements | readonly Placement[],
): MeshAssemblyBatch[] {
  const count = placements.length;
  if (bodies.length === 0 || count === 0) return [];

  let paths: string[];
  let leaves: readonly PartInstance[];
  let packedMatrices: Float32Array;
  let ownsPackedBuffers = false;

  if (placements instanceof MeshAssemblyPlacements) {
    paths = placements.paths;
    leaves = placements.leaves;
    packedMatrices = placements.matrices;
    ownsPackedBuffers = true;
  } else {
    paths = new Array<string>(count);
    const leafArr = new Array<PartInstance>(count);
    packedMatrices = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) {
      const p = placements[i];
      paths[i] = p.path;
      leafArr[i] = p.leaf;
      packedMatrices.set(p.matrix, i * 16);
    }
    leaves = leafArr;
  }

  const groups = partitionBodiesByStyle(bodies, leaves);
  const result: MeshAssemblyBatch[] = [];

  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi];
    const geometry = joinBodies(group);
    const repKey = group[0].key;

    const firstOpacity = leaves[0].looks?.[repKey]?.opacity ?? 1;
    let uniformOpacity = true;
    for (let i = 1; i < count; i++) {
      const op = leaves[i].looks?.[repKey]?.opacity ?? 1;
      if (op !== firstOpacity) {
        uniformOpacity = false;
        break;
      }
    }

    if (uniformOpacity) {
      const colors = new Float32Array(count * 3);
      let lastHex = DEFAULT_BODY_COLOR;
      let lastRgb = DEFAULT_BODY_RGB;
      for (let i = 0; i < count; i++) {
        const hex = leaves[i].looks?.[repKey]?.color ?? DEFAULT_BODY_COLOR;
        const rgb = hex === lastHex ? lastRgb : (lastHex = hex, lastRgb = parseHexColorRgb(hex));
        const cOff = i * 3;
        colors[cOff] = rgb[0];
        colors[cOff + 1] = rgb[1];
        colors[cOff + 2] = rgb[2];
      }
      result.push({
        geometry,
        paths: ownsPackedBuffers && groups.length === 1 ? paths : paths.slice(),
        transforms: ownsPackedBuffers && groups.length === 1 ? packedMatrices : packedMatrices.slice(),
        colors,
        opacity: firstOpacity,
      });
      continue;
    }

    const opacityCounts = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const op = leaves[i].looks?.[repKey]?.opacity ?? 1;
      opacityCounts.set(op, (opacityCounts.get(op) ?? 0) + 1);
    }

    const builders = new Map<number, {
      batch: MeshAssemblyBatch;
      transforms: Float32Array;
      colors: Float32Array;
      cursor: number;
    }>();
    for (const [opacity, bucketCount] of opacityCounts) {
      const batchPaths = new Array<string>(bucketCount);
      const transforms = new Float32Array(bucketCount * 16);
      const colors = new Float32Array(bucketCount * 3);
      builders.set(opacity, {
        batch: { geometry, paths: batchPaths, transforms, colors, opacity },
        transforms,
        colors,
        cursor: 0,
      });
    }

    let lastHex = DEFAULT_BODY_COLOR;
    let lastRgb = DEFAULT_BODY_RGB;
    for (let i = 0; i < count; i++) {
      const look = leaves[i].looks?.[repKey];
      const op = look?.opacity ?? 1;
      const hex = look?.color ?? DEFAULT_BODY_COLOR;
      const rgb = hex === lastHex ? lastRgb : (lastHex = hex, lastRgb = parseHexColorRgb(hex));
      const b = builders.get(op)!;
      const slot = b.cursor++;
      b.batch.paths[slot] = paths[i];
      const srcOff = i * 16;
      const dstOff = slot * 16;
      for (let k = 0; k < 16; k++) b.transforms[dstOff + k] = packedMatrices[srcOff + k];
      const cOff = slot * 3;
      b.colors[cOff] = rgb[0];
      b.colors[cOff + 1] = rgb[1];
      b.colors[cOff + 2] = rgb[2];
    }

    for (const { batch } of builders.values()) result.push(batch);
  }

  return result;
}

function localGeometryBounds(geometry: GeometryInput): GpuAabb3 {
  const pos = geometry.positions;
  if (!pos || pos.length < 3) return [0, 0, 0, 0, 0, 0];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

function transformLocalAabb(local: GpuAabb3, m: ArrayLike<number>, offset: number): GpuAabb3 {
  const l0 = local[0], l1 = local[1], l2 = local[2];
  const h0 = local[3], h1 = local[4], h2 = local[5];
  let minX = m[offset + 12], maxX = minX;
  let minY = m[offset + 13], maxY = minY;
  let minZ = m[offset + 14], maxZ = minZ;

  const m0 = m[offset], m1 = m[offset + 1], m2 = m[offset + 2];
  const x0a = m0 * l0, x0b = m0 * h0;
  minX += x0a < x0b ? x0a : x0b; maxX += x0a > x0b ? x0a : x0b;
  const y0a = m1 * l0, y0b = m1 * h0;
  minY += y0a < y0b ? y0a : y0b; maxY += y0a > y0b ? y0a : y0b;
  const z0a = m2 * l0, z0b = m2 * h0;
  minZ += z0a < z0b ? z0a : z0b; maxZ += z0a > z0b ? z0a : z0b;

  const m4 = m[offset + 4], m5 = m[offset + 5], m6 = m[offset + 6];
  const x1a = m4 * l1, x1b = m4 * h1;
  minX += x1a < x1b ? x1a : x1b; maxX += x1a > x1b ? x1a : x1b;
  const y1a = m5 * l1, y1b = m5 * h1;
  minY += y1a < y1b ? y1a : y1b; maxY += y1a > y1b ? y1a : y1b;
  const z1a = m6 * l1, z1b = m6 * h1;
  minZ += z1a < z1b ? z1a : z1b; maxZ += z1a > z1b ? z1a : z1b;

  const m8 = m[offset + 8], m9 = m[offset + 9], m10 = m[offset + 10];
  const x2a = m8 * l2, x2b = m8 * h2;
  minX += x2a < x2b ? x2a : x2b; maxX += x2a > x2b ? x2a : x2b;
  const y2a = m9 * l2, y2b = m9 * h2;
  minY += y2a < y2b ? y2a : y2b; maxY += y2a > y2b ? y2a : y2b;
  const z2a = m10 * l2, z2b = m10 * h2;
  minZ += z2a < z2b ? z2a : z2b; maxZ += z2a > z2b ? z2a : z2b;
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

export function computeBatchesBufferBytes(batches: readonly MeshAssemblyBatch[]): number {
  let bytes = 0;
  for (const b of batches) {
    bytes += (b.geometry.positions?.length ?? 0) * 4;
    bytes += (b.geometry.normals?.length ?? 0) * 4;
    bytes += (b.geometry.indices?.length ?? 0) * 4;
    bytes += b.transforms.length * 4;
    bytes += b.colors.length * 4;
  }
  return bytes;
}

export function evaluateMemoryGuard(
  gpuBufferBytes: number,
  memoryBudgetMB = GPU_MEMORY_BUDGET_MB,
): {
  readonly gpuBufferBytes: number;
  readonly jsHeapUsedMB: number | null;
  readonly memoryBudgetMB: number;
  readonly memoryStatus: GpuMemoryGuardStatus;
} {
  const perfMem = typeof performance !== 'undefined'
    ? (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
    : undefined;
  const jsHeapUsedMB = perfMem && Number.isFinite(perfMem.usedJSHeapSize)
    ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1))
    : null;
  const gpuMB = gpuBufferBytes / (1024 * 1024);
  const effectiveMB = (jsHeapUsedMB ?? 0) + gpuMB;
  const ratio = effectiveMB / Math.max(1, memoryBudgetMB);
  const memoryStatus: GpuMemoryGuardStatus = ratio >= 0.9 ? 'critical' : ratio >= 0.7 ? 'warning' : 'ok';
  return { gpuBufferBytes, jsHeapUsedMB, memoryBudgetMB, memoryStatus };
}

function emptyGpuDrivenStats(instanceCount = 0, batchCount = 0, gpuBufferBytes = 0): MeshAssemblyGpuDrivenStats {
  const mem = evaluateMemoryGuard(gpuBufferBytes);
  return {
    active: false,
    threshold: GPU_DRIVEN_INSTANCE_THRESHOLD,
    instanceCount,
    batchCount,
    naiveDrawCalls: instanceCount,
    indirectDrawCalls: batchCount,
    drawCallReductionPct: instanceCount > 0 ? Number((((instanceCount - batchCount) / instanceCount) * 100).toFixed(2)) : 0,
    packedMatrixBytes: instanceCount * 64,
    gpuBufferBytes: mem.gpuBufferBytes,
    jsHeapUsedMB: mem.jsHeapUsedMB,
    memoryBudgetMB: mem.memoryBudgetMB,
    memoryStatus: mem.memoryStatus,
    frameTimeMs: 0,
    fps: 0,
    visibleParts: instanceCount,
    frustumCulled: 0,
    hiZOccluded: 0,
    subPixelCulled: 0,
    cullTimeMs: 0,
    hiZActive: false,
  };
}

interface BatchPartMeta {
  readonly paths: readonly string[];
  readonly transforms: ArrayLike<number>;
  readonly geometryId: string;
  readonly materialId: string;
  readonly indexCount: number;
  readonly scratchMatrix: Float32Array;
}

/**
 * Lightweight flyweight view implementing `AssemblyPartInstance` without allocating
 * per-part `worldMatrix` 16-element slices or repeating constant batch strings/flags.
 */
class BatchPartView implements AssemblyPartInstance {
  readonly meta: BatchPartMeta;
  readonly index: number;
  readonly worldBounds: GpuAabb3;

  constructor(meta: BatchPartMeta, index: number, worldBounds: GpuAabb3) {
    this.meta = meta;
    this.index = index;
    this.worldBounds = worldBounds;
  }

  get id(): string {
    return this.meta.paths[this.index];
  }

  get geometryId(): string {
    return this.meta.geometryId;
  }

  get materialId(): string {
    return this.meta.materialId;
  }

  get indexCount(): number {
    return this.meta.indexCount;
  }

  get visible(): boolean {
    return true;
  }

  get worldMatrix(): Float32Array {
    const out = this.meta.scratchMatrix;
    const src = this.meta.transforms;
    const off = this.index * 16;
    for (let k = 0; k < 16; k++) out[k] = src[off + k];
    return out;
  }
}

interface PackedBatchInputLike {
  readonly geometryId: string;
  readonly materialId: string;
  readonly indexCount: number;
  readonly localBounds: GpuAabb3;
  readonly worldMatrices: Float32Array;
  readonly instanceCount: number;
  readonly instanceIds: readonly string[];
}

type PackedBatchCapableRenderer = AssemblySceneRenderer & {
  setPackedBatches?(
    batches: readonly PackedBatchInputLike[],
  ): ReturnType<AssemblySceneRenderer['setParts']>;
};

/**
 * Compacts `MeshAssemblyBatch[]` into `@barocss/gpu`'s `AssemblySceneRenderer` indirect draw batches
 * and optionally executes a frustum / Hi-Z culling pass for the supplied camera.
 */
export function planMeshAssemblyGpuDriven(
  batches: readonly MeshAssemblyBatch[],
  options?: {
    renderer?: AssemblySceneRenderer;
    selected?: ReadonlySet<string>;
    camera?: GpuDrivenCullCamera;
    threshold?: number;
  },
): {
  readonly stats: MeshAssemblyGpuDrivenStats;
  readonly framePlan: SceneRenderFramePlan | null;
} {
  const threshold = options?.threshold ?? GPU_DRIVEN_INSTANCE_THRESHOLD;
  let instanceCount = 0;
  for (let bi = 0; bi < batches.length; bi++) instanceCount += batches[bi].paths.length;
  const gpuBufferBytes = computeBatchesBufferBytes(batches);
  if (instanceCount < threshold) {
    return { stats: emptyGpuDrivenStats(instanceCount, batches.length, gpuBufferBytes), framePlan: null };
  }

  const renderer = options?.renderer ?? new AssemblySceneRenderer({ enableHiZ: true });
  const packedRenderer = renderer as PackedBatchCapableRenderer;
  let plan: ReturnType<AssemblySceneRenderer['setParts']>;

  if (typeof packedRenderer.setPackedBatches === 'function') {
    const packedInputs = new Array<PackedBatchInputLike>(batches.length);
    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      const rawIndices = batch.geometry.indices?.length ?? Math.floor((batch.geometry.positions?.length ?? 0) / 3);
      const worldMatrices =
        batch.transforms instanceof Float32Array
          ? batch.transforms
          : new Float32Array(batch.transforms);
      packedInputs[bi] = {
        geometryId: `mesh-batch-${bi}`,
        materialId: `opacity-${batch.opacity.toFixed(3)}`,
        indexCount: Math.max(3, rawIndices),
        localBounds: localGeometryBounds(batch.geometry),
        worldMatrices,
        instanceCount: batch.paths.length,
        instanceIds: batch.paths,
      };
    }
    plan = packedRenderer.setPackedBatches(packedInputs);
  } else {
    const parts = new Array<AssemblyPartInstance>(instanceCount);
    const scratchMatrix = new Float32Array(16);
    let cursor = 0;

    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      const localBounds = localGeometryBounds(batch.geometry);
      const rawIndices = batch.geometry.indices?.length ?? Math.floor((batch.geometry.positions?.length ?? 0) / 3);
      const meta: BatchPartMeta = {
        paths: batch.paths,
        transforms: batch.transforms,
        geometryId: `mesh-batch-${bi}`,
        materialId: `opacity-${batch.opacity.toFixed(3)}`,
        indexCount: Math.max(3, rawIndices),
        scratchMatrix,
      };
      const batchLen = batch.paths.length;
      const transforms = batch.transforms;
      for (let ii = 0; ii < batchLen; ii++) {
        parts[cursor++] = new BatchPartView(
          meta,
          ii,
          transformLocalAabb(localBounds, transforms, ii * 16),
        );
      }
    }

    plan = renderer.setParts(parts);
    // Release temporary BatchPartView references before memory-guard sampling.
    parts.length = 0;
  }

  if (options?.selected) renderer.setSelection(options.selected);
  const framePlan = options?.camera ? renderer.prepareFrame(options.camera) : null;
  const mem = evaluateMemoryGuard(gpuBufferBytes);

  const stats: MeshAssemblyGpuDrivenStats = framePlan
    ? {
        active: true,
        threshold,
        instanceCount: plan.visibleInputParts,
        batchCount: plan.batches.length,
        naiveDrawCalls: framePlan.telemetry.naiveDrawCalls,
        indirectDrawCalls: framePlan.telemetry.indirectDrawCalls,
        drawCallReductionPct: framePlan.telemetry.drawCallReductionPct,
        packedMatrixBytes: plan.packedMatrixBytes,
        gpuBufferBytes: mem.gpuBufferBytes,
        jsHeapUsedMB: mem.jsHeapUsedMB,
        memoryBudgetMB: mem.memoryBudgetMB,
        memoryStatus: mem.memoryStatus,
        frameTimeMs: Number(framePlan.telemetry.cullTimeMs.toFixed(2)),
        fps: framePlan.telemetry.cullTimeMs > 0 ? Math.min(120, Math.round(1000 / Math.max(8, framePlan.telemetry.cullTimeMs))) : 60,
        visibleParts: framePlan.telemetry.visibleParts,
        frustumCulled: framePlan.telemetry.frustumCulled,
        hiZOccluded: framePlan.telemetry.hiZOccluded,
        subPixelCulled: framePlan.telemetry.subPixelCulled,
        cullTimeMs: framePlan.telemetry.cullTimeMs,
        hiZActive: framePlan.telemetry.hiZActive,
      }
    : {
        active: true,
        threshold,
        instanceCount: plan.visibleInputParts,
        batchCount: plan.batches.length,
        naiveDrawCalls: plan.naiveDrawCalls,
        indirectDrawCalls: plan.batchedDrawCalls,
        drawCallReductionPct: plan.drawCallReductionPct,
        packedMatrixBytes: plan.packedMatrixBytes,
        gpuBufferBytes: mem.gpuBufferBytes,
        jsHeapUsedMB: mem.jsHeapUsedMB,
        memoryBudgetMB: mem.memoryBudgetMB,
        memoryStatus: mem.memoryStatus,
        frameTimeMs: 0,
        fps: 60,
        visibleParts: plan.visibleInputParts,
        frustumCulled: 0,
        hiZOccluded: 0,
        subPixelCulled: 0,
        cullTimeMs: 0,
        hiZActive: renderer.getDepthPyramid() !== undefined,
      };

  return { stats, framePlan };
}

export class MeshAssemblyScene {
  private draws = new Map<MeshAssemblyBatch, Mesh>();
  private paths = new Map<Mesh, string[]>();
  private readonly gpuDriven = new AssemblySceneRenderer({ enableHiZ: true });
  private gpuDrivenStats: MeshAssemblyGpuDrivenStats = emptyGpuDrivenStats();
  private lastFramePlan: SceneRenderFramePlan | null = null;
  private gpuBufferBytes = 0;
  private smoothedFrameMs = 0;
  bounds: Bounds | null = null;

  update(viewer: Viewer, batches: readonly MeshAssemblyBatch[]) {
    const keep = new Set(batches);
    for (const [batch, mesh] of this.draws) {
      if (keep.has(batch)) continue;
      mesh.remove(); mesh.geometry.dispose(); this.draws.delete(batch); this.paths.delete(mesh);
    }
    for (const batch of batches) {
      if (this.draws.has(batch)) continue;
      const mesh = viewer.add(batch.geometry, { name: 'assembly:' + batch.paths[0],
        instances: { transforms: batch.transforms, colors: this.colors(batch) },
        material: { color: '#ffffff', opacity: batch.opacity, doubleSided: true }, pickable: true });
      this.draws.set(batch, mesh); this.paths.set(mesh, batch.paths);
    }
    this.gpuBufferBytes = computeBatchesBufferBytes(batches);
    const planned = planMeshAssemblyGpuDriven(batches, {
      renderer: this.gpuDriven,
      selected: this.selected,
    });
    this.gpuDrivenStats = planned.stats;
    this.lastFramePlan = planned.framePlan;
    this.bounds = null;
    for (const mesh of this.draws.values()) {
      const b = mesh.bounds;
      if (!b) continue;
      this.bounds ??= { min: [...b.min] as Vec3, max: [...b.max] as Vec3 };
      for (let k = 0; k < 3; k++) {
        this.bounds.min[k] = Math.min(this.bounds.min[k], b.min[k]);
        this.bounds.max[k] = Math.max(this.bounds.max[k], b.max[k]);
      }
    }
  }

  isGpuDrivenActive(): boolean {
    return this.gpuDrivenStats.active;
  }

  prepareGpuDrivenFrame(camera: GpuDrivenCullCamera): SceneRenderFramePlan | null {
    if (!this.gpuDrivenStats.active) return null;
    const plan = this.gpuDriven.prepareFrame(camera);
    this.lastFramePlan = plan;
    const batchPlan = this.gpuDriven.getBatchPlan();
    const mem = evaluateMemoryGuard(this.gpuBufferBytes);
    const frameTimeMs = this.smoothedFrameMs > 0 ? Number(this.smoothedFrameMs.toFixed(2)) : Number(plan.telemetry.cullTimeMs.toFixed(2));
    const fps = frameTimeMs > 0 ? Math.min(120, Math.round(1000 / Math.max(8.33, frameTimeMs))) : 60;
    this.gpuDrivenStats = {
      active: true,
      threshold: GPU_DRIVEN_INSTANCE_THRESHOLD,
      instanceCount: batchPlan.visibleInputParts,
      batchCount: batchPlan.batches.length,
      naiveDrawCalls: plan.telemetry.naiveDrawCalls,
      indirectDrawCalls: plan.telemetry.indirectDrawCalls,
      drawCallReductionPct: plan.telemetry.drawCallReductionPct,
      packedMatrixBytes: batchPlan.packedMatrixBytes,
      gpuBufferBytes: mem.gpuBufferBytes,
      jsHeapUsedMB: mem.jsHeapUsedMB,
      memoryBudgetMB: mem.memoryBudgetMB,
      memoryStatus: mem.memoryStatus,
      frameTimeMs,
      fps,
      visibleParts: plan.telemetry.visibleParts,
      frustumCulled: plan.telemetry.frustumCulled,
      hiZOccluded: plan.telemetry.hiZOccluded,
      subPixelCulled: plan.telemetry.subPixelCulled,
      cullTimeMs: plan.telemetry.cullTimeMs,
      hiZActive: plan.telemetry.hiZActive,
    };
    return plan;
  }

  recordFrameTiming(renderMs: number): void {
    if (!this.gpuDrivenStats.active || !Number.isFinite(renderMs) || renderMs < 0) return;
    this.smoothedFrameMs = this.smoothedFrameMs === 0 ? renderMs : this.smoothedFrameMs * 0.82 + renderMs * 0.18;
    const frameTimeMs = Number(this.smoothedFrameMs.toFixed(2));
    const fps = Math.min(120, Math.round(1000 / Math.max(8.33, frameTimeMs)));
    this.gpuDrivenStats = { ...this.gpuDrivenStats, frameTimeMs, fps };
  }

  getGpuDrivenStats(): MeshAssemblyGpuDrivenStats {
    return this.gpuDrivenStats;
  }

  getLastGpuDrivenFramePlan(): SceneRenderFramePlan | null {
    return this.lastFramePlan;
  }

  private selected = new Set<string>();
  private highlighted(path: string, selected: ReadonlySet<string>) {
    return selected.has(path) || selected.has(path.slice(0, path.indexOf('/')));
  }
  private colors(batch: MeshAssemblyBatch) {
    if (!this.selected.size) return batch.colors;
    const colors = batch.colors.slice();
    for (let i = 0; i < batch.paths.length; i++) {
      if (this.highlighted(batch.paths[i], this.selected)) {
        colors[i * 3] = 0.15; colors[i * 3 + 1] = 0.8; colors[i * 3 + 2] = 0.95;
      }
    }
    return colors;
  }
  setSelection(selection: readonly string[]) {
    const before = this.selected, after = new Set(selection);
    this.selected = after;
    if (this.gpuDrivenStats.active) this.gpuDriven.setSelection(after);
    for (const [batch, mesh] of this.draws) {
      if (!batch.paths.some(path => this.highlighted(path, before) !== this.highlighted(path, after))) continue;
      mesh.setInstances({ transforms: batch.transforms, colors: this.colors(batch) });
    }
  }

  displayedPaths(): string[] {
    const visible = new Set<string>();
    for (const [mesh, paths] of this.paths) {
      if (mesh.visible && mesh.instanceCount === paths.length) for (const path of paths) visible.add(path);
    }
    return [...visible];
  }

  path(mesh: Mesh, index: number | null | undefined) { return this.paths.get(mesh)?.[index ?? 0]; }
}

const RACK_PALETTE = ['#60a5fa', '#38bdf8', '#818cf8', '#34d399', '#f59e0b', '#94a3b8'] as const;
const ZERO_ROTATION: [number, number, number] = [0, 0, 0];

/**
 * Constructs a rigid multi-tier mesh-assembly `StudioDoc` with `count` industrial module
 * occurrences (e.g. 1,200 or 5,000 parts) that routes through the GPU-driven instanced path.
 */
export function buildLargeMeshAssemblyDoc(count = 1200): StudioDoc {
  const n = Math.max(300, Math.floor(count));
  const w = 18, d = 14, h = 10;
  const positions = [
    0, 0, 0, w, 0, 0, w, d, 0, 0, d, 0,
    0, 0, h, w, 0, h, w, d, h, 0, d, h,
  ];
  const indices = [
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    2, 3, 7, 2, 7, 6,
    1, 2, 6, 1, 6, 5,
    3, 0, 4, 3, 4, 7,
  ];
  const part = withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'DriveModule',
    unit: 'mm',
    representation: 'facets',
    positions,
    indices,
  });
  const bodyKey = Object.keys(part.outputs)[0] ?? 'out_1';
  const paletteLooks = RACK_PALETTE.map(color => ({ [bodyKey]: { color } }));
  const cols = Math.ceil(Math.sqrt(n / 2));
  const rows = Math.ceil(Math.sqrt(n / 2));
  const pitchX = 28;
  const pitchY = 24;
  const pitchZ = 18;
  const instances = new Array<PartInstance>(n);
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / (cols * rows));
    const rem = i % (cols * rows);
    const r = Math.floor(rem / cols);
    const c = rem % cols;
    const looks = paletteLooks[(layer * 2 + (c % 3)) % paletteLooks.length];
    instances[i] = {
      id: `m_${i}`,
      name: `Module ${i + 1}`,
      doc: part,
      position: [
        (c - cols * 0.5) * pitchX,
        (r - rows * 0.5) * pitchY,
        layer * pitchZ,
      ],
      rotation: ZERO_ROTATION,
      looks,
    };
  }
  const rack: PartInstance = {
    id: 'gpu_factory_rack',
    name: `${n.toLocaleString('en-US')}-Part Industrial Cell`,
    position: [0, 0, 0],
    rotation: ZERO_ROTATION,
    doc: { ...emptyDoc(), instances },
  };
  return { ...emptyDoc(), instances: [rack] };
}
