import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { topologyKey } from './instanceGeometry';

/** One placed assembly occurrence eligible for GPU instancing & spatial frustum culling. */
export interface AssemblyOccurrenceInput {
  readonly id: string;
  readonly geometryHash: string;
  readonly triangleCount: number;
  /** Column-major 4x4 world matrix (16 numbers). */
  readonly transform16: ArrayLike<number>;
  /** World-space AABB minimum `[minX, minY, minZ]`. */
  readonly boundsMin: readonly [number, number, number];
  /** World-space AABB maximum `[maxX, maxY, maxZ]`. */
  readonly boundsMax: readonly [number, number, number];
  readonly visible?: boolean;
}

/** Normalized clip plane `nx*x + ny*y + nz*z + d >= 0` defining the inside half-space. */
export interface FrustumPlane {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly d: number;
}

/** One GPU-instanced draw batch grouping occurrences sharing an identical geometry hash. */
export interface InstanceBatch {
  readonly geometryHash: string;
  readonly instanceCount: number;
  readonly triangleCountPerInstance: number;
  readonly totalTriangles: number;
  /** Tightly packed column-major 4x4 matrices (`instanceCount * 16` floats) ready for GPU storage buffer upload. */
  readonly transforms: Float32Array;
  readonly occurrenceIds: readonly string[];
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
}

/** Compact flat-array BVH over assembly occurrence world AABBs for O(log N) frustum culling. */
export interface AssemblyBvh {
  readonly nodeCount: number;
  readonly leafCapacity: number;
  readonly indices: Uint32Array;
  /** 6 floats per node: `[minX, minY, minZ, maxX, maxY, maxZ]`. */
  readonly bounds: Float32Array;
  /** Left child index (`>= 0`) for internal nodes, or `-1` for leaves. */
  readonly left: Int32Array;
  /** Right child index (`>= 0`) for internal nodes, or `-1` for leaves. */
  readonly right: Int32Array;
  /** First index into `indices` for leaves. */
  readonly first: Uint32Array;
  /** Occurrence count for leaves (`0` for internal nodes). */
  readonly count: Uint32Array;
}

export interface AssemblyBatchOptions {
  /** Optional 6 frustum planes (`extractFrustumPlanes(viewProj16)`). Omit to skip frustum culling. */
  readonly frustumPlanes?: readonly FrustumPlane[];
  /** Build a spatial BVH (default `true` when `occurrences.length >= 64` or frustum culling is active). */
  readonly buildBvh?: boolean;
  /** Leaf capacity for the BVH (default `16`). */
  readonly leafCapacity?: number;
  /** Reuse a previously built BVH for the same occurrence array across camera moves. */
  readonly cachedBvh?: AssemblyBvh;
}

export interface AssemblyBatchReport {
  readonly totalOccurrences: number;
  readonly visibleOccurrences: number;
  readonly hiddenOccurrences: number;
  readonly frustumCulledOccurrences: number;
  readonly batchCount: number;
  readonly drawCallReductionPct: number;
  readonly totalRenderedTriangles: number;
  readonly bvhNodeCount: number;
  readonly batchBuildMs: number;
  readonly frustumCullMs: number;
  readonly batches: readonly InstanceBatch[];
  readonly bvh: AssemblyBvh | null;
}

export interface StudioInstancingSummary {
  readonly occurrences: number;
  readonly batches: number;
  readonly drawCallReductionPct: number;
}

const DEFAULT_LEAF_CAPACITY = 16;
const BVH_AUTO_THRESHOLD = 64;
const IDENTITY_MAT4 = Object.freeze([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Compute a deterministic geometry signature suitable for GPU instance batching keys. */
export function hashGeometrySignature(
  vertexCount: number,
  indexCount: number,
  edgeLineCount: number,
  topologyHash: number,
  quantizedSizeMm: readonly [number, number, number],
): string {
  let h = 2166136261;
  const mix = (n: number) => {
    h ^= n | 0;
    h = Math.imul(h, 16777619);
  };
  mix(vertexCount);
  mix(indexCount);
  mix(edgeLineCount);
  mix(topologyHash);
  mix(Math.round(quantizedSizeMm[0] * 100));
  mix(Math.round(quantizedSizeMm[1] * 100));
  mix(Math.round(quantizedSizeMm[2] * 100));
  return `geom_${vertexCount}_${indexCount}_${(h >>> 0).toString(16)}`;
}

/**
 * Extract 6 normalized clip-space frustum planes (Gribb-Hartmann) from a column-major 4x4 View-Projection matrix.
 * Plane inequality `nx*x + ny*y + nz*z + d >= 0` defines points inside the frustum.
 */
export function extractFrustumPlanes(viewProj16: ArrayLike<number>): readonly FrustumPlane[] {
  const m = viewProj16;
  const makePlane = (nx: number, ny: number, nz: number, d: number): FrustumPlane => {
    const inv = 1 / Math.max(1e-12, Math.hypot(nx, ny, nz));
    return { nx: nx * inv, ny: ny * inv, nz: nz * inv, d: d * inv };
  };
  // Rows of column-major matrix M:
  // row 0: m[0], m[4], m[8],  m[12]
  // row 1: m[1], m[5], m[9],  m[13]
  // row 2: m[2], m[6], m[10], m[14]
  // row 3: m[3], m[7], m[11], m[15]
  return Object.freeze([
    makePlane(m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]), // Left
    makePlane(m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]), // Right
    makePlane(m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]), // Bottom
    makePlane(m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]), // Top
    makePlane(m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]), // Near
    makePlane(m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]), // Far
  ]);
}

/**
 * Classify an AABB against frustum planes:
 * `-1` = completely outside, `0` = intersecting frustum boundary, `+1` = completely inside.
 */
export function classifyAabbAgainstFrustum(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  planes: readonly FrustumPlane[],
): -1 | 0 | 1 {
  let allInside = true;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    const px = p.nx >= 0 ? maxX : minX;
    const py = p.ny >= 0 ? maxY : minY;
    const pz = p.nz >= 0 ? maxZ : minZ;
    if (p.nx * px + p.ny * py + p.nz * pz + p.d < 0) return -1;
    if (allInside) {
      const nx = p.nx >= 0 ? minX : maxX;
      const ny = p.ny >= 0 ? minY : maxY;
      const nz = p.nz >= 0 ? minZ : maxZ;
      if (p.nx * nx + p.ny * ny + p.nz * nz + p.d < 0) allInside = false;
    }
  }
  return allInside ? 1 : 0;
}

/**
 * Build a flat-array midpoint-split BVH over assembly occurrence AABBs.
 * Pre-allocates typed arrays to keep GC pause near zero for 10,000+ occurrences.
 */
export function buildAssemblyBvh(
  occurrences: readonly AssemblyOccurrenceInput[],
  leafCapacity = DEFAULT_LEAF_CAPACITY,
): AssemblyBvh {
  const n = occurrences.length;
  const cap = Math.max(4, leafCapacity | 0);
  const indices = new Uint32Array(n);
  const centroids = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    indices[i] = i;
    const bMin = occurrences[i].boundsMin;
    const bMax = occurrences[i].boundsMax;
    const off = i * 3;
    centroids[off] = (bMin[0] + bMax[0]) * 0.5;
    centroids[off + 1] = (bMin[1] + bMax[1]) * 0.5;
    centroids[off + 2] = (bMin[2] + bMax[2]) * 0.5;
  }

  const maxNodes = Math.max(1, n * 2);
  const bounds = new Float32Array(maxNodes * 6);
  const left = new Int32Array(maxNodes);
  const right = new Int32Array(maxNodes);
  const first = new Uint32Array(maxNodes);
  const count = new Uint32Array(maxNodes);
  let nodeCount = 0;

  if (n === 0) {
    return { nodeCount: 0, leafCapacity: cap, indices, bounds: bounds.subarray(0, 0), left: left.subarray(0, 0), right: right.subarray(0, 0), first: first.subarray(0, 0), count: count.subarray(0, 0) };
  }

  // Iterative stack avoids recursion overhead on deep skewed assemblies.
  const stackNode = new Int32Array(256);
  const stackStart = new Uint32Array(256);
  const stackEnd = new Uint32Array(256);
  let sp = 0;

  const root = nodeCount++;
  stackNode[sp] = root;
  stackStart[sp] = 0;
  stackEnd[sp] = n;
  sp++;

  while (sp > 0) {
    sp--;
    const node = stackNode[sp];
    const start = stackStart[sp];
    const end = stackEnd[sp];
    const span = end - start;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
    let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

    for (let i = start; i < end; i++) {
      const idx = indices[i];
      const occ = occurrences[idx];
      const bMin = occ.boundsMin;
      const bMax = occ.boundsMax;
      if (bMin[0] < minX) minX = bMin[0];
      if (bMin[1] < minY) minY = bMin[1];
      if (bMin[2] < minZ) minZ = bMin[2];
      if (bMax[0] > maxX) maxX = bMax[0];
      if (bMax[1] > maxY) maxY = bMax[1];
      if (bMax[2] > maxZ) maxZ = bMax[2];

      const off = idx * 3;
      const cx = centroids[off], cy = centroids[off + 1], cz = centroids[off + 2];
      if (cx < cMinX) cMinX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cx > cMaxX) cMaxX = cx;
      if (cy > cMaxY) cMaxY = cy;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    const bOff = node * 6;
    bounds[bOff] = minX;
    bounds[bOff + 1] = minY;
    bounds[bOff + 2] = minZ;
    bounds[bOff + 3] = maxX;
    bounds[bOff + 4] = maxY;
    bounds[bOff + 5] = maxZ;

    const ex = cMaxX - cMinX;
    const ey = cMaxY - cMinY;
    const ez = cMaxZ - cMinZ;
    const maxExtent = ex >= ey ? (ex >= ez ? ex : ez) : (ey >= ez ? ey : ez);

    if (span <= cap || maxExtent <= 1e-6 || nodeCount + 2 > maxNodes) {
      left[node] = -1;
      right[node] = -1;
      first[node] = start;
      count[node] = span;
      continue;
    }

    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const split = axis === 0 ? (cMinX + cMaxX) * 0.5 : axis === 1 ? (cMinY + cMaxY) * 0.5 : (cMinZ + cMaxZ) * 0.5;

    let i = start;
    let j = end - 1;
    while (i <= j) {
      if (centroids[indices[i] * 3 + axis] < split) {
        i++;
      } else {
        const tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
        j--;
      }
    }

    let mid = i;
    if (mid <= start || mid >= end) {
      mid = start + (span >>> 1);
    }

    const lChild = nodeCount++;
    const rChild = nodeCount++;
    left[node] = lChild;
    right[node] = rChild;
    first[node] = 0;
    count[node] = 0;

    stackNode[sp] = rChild;
    stackStart[sp] = mid;
    stackEnd[sp] = end;
    sp++;

    stackNode[sp] = lChild;
    stackStart[sp] = start;
    stackEnd[sp] = mid;
    sp++;
  }

  return {
    nodeCount,
    leafCapacity: cap,
    indices,
    bounds: bounds.subarray(0, nodeCount * 6),
    left: left.subarray(0, nodeCount),
    right: right.subarray(0, nodeCount),
    first: first.subarray(0, nodeCount),
    count: count.subarray(0, nodeCount),
  };
}

/**
 * Query occurrence indices intersecting the given frustum using hierarchical BVH traversal.
 * Whole subtrees strictly inside the frustum bypass individual per-occurrence plane tests.
 */
export function queryFrustumVisibleIndices(
  bvh: AssemblyBvh,
  occurrences: readonly AssemblyOccurrenceInput[],
  planes: readonly FrustumPlane[],
): Uint32Array {
  const n = occurrences.length;
  if (n === 0 || bvh.nodeCount === 0) return new Uint32Array(0);
  const out = new Uint32Array(n);
  let outLen = 0;

  const stackNode = new Int32Array(256);
  const stackInside = new Uint8Array(256);
  let sp = 0;
  stackNode[sp] = 0;
  stackInside[sp] = 0;
  sp++;

  const { bounds, left, right, first, count, indices } = bvh;

  while (sp > 0) {
    sp--;
    const node = stackNode[sp];
    let inside = stackInside[sp] === 1;

    if (!inside) {
      const bOff = node * 6;
      const cls = classifyAabbAgainstFrustum(
        bounds[bOff], bounds[bOff + 1], bounds[bOff + 2],
        bounds[bOff + 3], bounds[bOff + 4], bounds[bOff + 5],
        planes,
      );
      if (cls < 0) continue;
      if (cls > 0) inside = true;
    }

    const leafCount = count[node];
    if (leafCount > 0) {
      const start = first[node];
      const end = start + leafCount;
      if (inside) {
        for (let i = start; i < end; i++) {
          const idx = indices[i];
          if (occurrences[idx].visible !== false) out[outLen++] = idx;
        }
      } else {
        for (let i = start; i < end; i++) {
          const idx = indices[i];
          const occ = occurrences[idx];
          if (occ.visible === false) continue;
          const bMin = occ.boundsMin;
          const bMax = occ.boundsMax;
          if (classifyAabbAgainstFrustum(bMin[0], bMin[1], bMin[2], bMax[0], bMax[1], bMax[2], planes) >= 0) {
            out[outLen++] = idx;
          }
        }
      }
    } else {
      const l = left[node];
      const r = right[node];
      if (r >= 0) {
        stackNode[sp] = r;
        stackInside[sp] = inside ? 1 : 0;
        sp++;
      }
      if (l >= 0) {
        stackNode[sp] = l;
        stackInside[sp] = inside ? 1 : 0;
        sp++;
      }
    }
  }

  return out.subarray(0, outLen);
}

interface MutableBatchBucket {
  readonly geometryHash: string;
  readonly triangleCount: number;
  readonly indices: number[];
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/**
 * Batch assembly occurrences by `geometryHash` into tightly packed GPU instance transform buffers,
 * optionally applying hierarchical BVH frustum culling.
 */
export function batchAssemblyOccurrences(
  occurrences: readonly AssemblyOccurrenceInput[],
  options: AssemblyBatchOptions = {},
): AssemblyBatchReport {
  const tStart = nowMs();
  const totalOccurrences = occurrences.length;
  const planes = options.frustumPlanes;
  const wantBvh = options.buildBvh ?? (Boolean(planes?.length) || totalOccurrences >= BVH_AUTO_THRESHOLD);

  let hiddenOccurrences = 0;
  for (let i = 0; i < totalOccurrences; i++) {
    if (occurrences[i].visible === false) hiddenOccurrences++;
  }

  let bvh: AssemblyBvh | null = options.cachedBvh ?? null;
  if (!bvh && wantBvh && totalOccurrences > 0) {
    bvh = buildAssemblyBvh(occurrences, options.leafCapacity ?? DEFAULT_LEAF_CAPACITY);
  }

  let candidateIndices: Uint32Array | null = null;
  let frustumCullMs = 0;

  if (planes && planes.length > 0 && totalOccurrences > 0) {
    const tCull = nowMs();
    if (bvh) {
      candidateIndices = queryFrustumVisibleIndices(bvh, occurrences, planes);
    } else {
      const tmp = new Uint32Array(totalOccurrences);
      let len = 0;
      for (let i = 0; i < totalOccurrences; i++) {
        const occ = occurrences[i];
        if (occ.visible === false) continue;
        const bMin = occ.boundsMin;
        const bMax = occ.boundsMax;
        if (classifyAabbAgainstFrustum(bMin[0], bMin[1], bMin[2], bMax[0], bMax[1], bMax[2], planes) >= 0) {
          tmp[len++] = i;
        }
      }
      candidateIndices = tmp.subarray(0, len);
    }
    frustumCullMs = nowMs() - tCull;
  }

  const buckets = new Map<string, MutableBatchBucket>();
  const addOccurrence = (idx: number) => {
    const occ = occurrences[idx];
    if (occ.visible === false) return;
    let bucket = buckets.get(occ.geometryHash);
    const bMin = occ.boundsMin;
    const bMax = occ.boundsMax;
    if (!bucket) {
      bucket = {
        geometryHash: occ.geometryHash,
        triangleCount: occ.triangleCount,
        indices: [idx],
        minX: bMin[0], minY: bMin[1], minZ: bMin[2],
        maxX: bMax[0], maxY: bMax[1], maxZ: bMax[2],
      };
      buckets.set(occ.geometryHash, bucket);
    } else {
      bucket.indices.push(idx);
      if (bMin[0] < bucket.minX) bucket.minX = bMin[0];
      if (bMin[1] < bucket.minY) bucket.minY = bMin[1];
      if (bMin[2] < bucket.minZ) bucket.minZ = bMin[2];
      if (bMax[0] > bucket.maxX) bucket.maxX = bMax[0];
      if (bMax[1] > bucket.maxY) bucket.maxY = bMax[1];
      if (bMax[2] > bucket.maxZ) bucket.maxZ = bMax[2];
    }
  };

  if (candidateIndices) {
    for (let i = 0; i < candidateIndices.length; i++) addOccurrence(candidateIndices[i]);
  } else {
    for (let i = 0; i < totalOccurrences; i++) addOccurrence(i);
  }

  const batches: InstanceBatch[] = [];
  let visibleOccurrences = 0;
  let totalRenderedTriangles = 0;

  for (const bucket of buckets.values()) {
    const count = bucket.indices.length;
    const transforms = new Float32Array(count * 16);
    const occurrenceIds: string[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const occ = occurrences[bucket.indices[i]];
      occurrenceIds[i] = occ.id;
      const mat = occ.transform16.length >= 16 ? occ.transform16 : IDENTITY_MAT4;
      const dst = i * 16;
      for (let k = 0; k < 16; k++) transforms[dst + k] = mat[k];
    }
    const totalTris = bucket.triangleCount * count;
    visibleOccurrences += count;
    totalRenderedTriangles += totalTris;
    batches.push({
      geometryHash: bucket.geometryHash,
      instanceCount: count,
      triangleCountPerInstance: bucket.triangleCount,
      totalTriangles: totalTris,
      transforms,
      occurrenceIds,
      boundsMin: [bucket.minX, bucket.minY, bucket.minZ],
      boundsMax: [bucket.maxX, bucket.maxY, bucket.maxZ],
    });
  }

  const unhiddenOccurrences = totalOccurrences - hiddenOccurrences;
  const frustumCulledOccurrences = Math.max(0, unhiddenOccurrences - visibleOccurrences);
  const drawCallReductionPct = visibleOccurrences > 0
    ? Number((((visibleOccurrences - batches.length) / visibleOccurrences) * 100).toFixed(2))
    : 0;

  return {
    totalOccurrences,
    visibleOccurrences,
    hiddenOccurrences,
    frustumCulledOccurrences,
    batchCount: batches.length,
    drawCallReductionPct,
    totalRenderedTriangles,
    bvhNodeCount: bvh?.nodeCount ?? 0,
    batchBuildMs: Number((nowMs() - tStart).toFixed(3)),
    frustumCullMs: Number(frustumCullMs.toFixed(3)),
    batches,
    bvh,
  };
}

/**
 * Summarize live GPU instancing consolidation across a Studio document's placed part instances.
 * Uses `topologyKey()` when evaluated meshes are available, falling back to part name/feature signature.
 */
export function summarizeStudioInstancesBatching(
  doc: StudioDoc,
  evaluatedByInstanceId?: ReadonlyMap<string, readonly BodyResult[]>,
): StudioInstancingSummary | null {
  const instances = doc.instances ?? [];
  if (instances.length === 0) return null;
  const uniqueKeys = new Set<string>();
  let visibleCount = 0;
  for (const inst of instances) {
    if (inst.hidden) continue;
    visibleCount++;
    const bodies = evaluatedByInstanceId?.get(inst.id);
    if (bodies && bodies.length > 0) {
      const sig = bodies.map(b => (b.mesh ? topologyKey(b.mesh) : b.key)).join('|');
      uniqueKeys.add(sig);
    } else {
      const nodeCount = inst.doc.nodes?.length ?? 0;
      const bodyCount = inst.doc.instances?.length ?? 0;
      uniqueKeys.add(`${inst.name}:${nodeCount}:${bodyCount}`);
    }
  }
  if (visibleCount === 0) return null;
  const batches = uniqueKeys.size;
  const drawCallReductionPct = Number((((visibleCount - batches) / visibleCount) * 100).toFixed(1));
  return { occurrences: visibleCount, batches, drawCallReductionPct };
}
