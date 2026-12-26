import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BarocadMateSpec } from './barocadCompiler';

/** Minimum air-gap clearance (mm) maintained when clamping separated rigid bodies at contact. */
const COLLISION_GUARD_MM = 0.15;
/** Rest-pose proximity band (mm) within which points are treated as intentional sliding/pin contacts. */
const REST_CONTACT_EXCLUSION_MM = 0.35;
/** Penetration threshold (mm) required to trigger a stop for points already in rest-pose contact. */
const REST_CONTACT_PENETRATION_LIMIT_MM = -0.12;
/** 3D boundary spatial grid expansion margin (mm) for exact point-to-triangle distance lookup. */
const BOUNDARY_DISTANCE_BAND_MM = 0.45;

const XY_GRID_RES = 16;
const BOUNDARY_GRID_RES = 12;

const ELASTIC_NAME_RE = /spring|coil|helix|bellows/i;

export interface MateCollisionClampEntry {
  readonly requested: number;
  readonly applied: number;
  readonly collided: boolean;
}

export interface ClampMateValuesResult {
  readonly effectiveValues: Readonly<Record<string, number>>;
  readonly clampedMates: Readonly<Record<string, MateCollisionClampEntry>>;
}

export interface BridgedElasticSpringSpec {
  readonly bodyIndex: number;
  readonly axisIdx: 0 | 1 | 2;
  readonly anchorPos: number;
  readonly restLength: number;
  readonly dirSign: 1 | -1;
}

interface AxisBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

interface PrecomputedBodyCollider {
  readonly posLen: number;
  readonly idxLen: number;
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  /** Flat [ax, ay, az, bx, by, bz, cx, cy, cz] per triangle (9 * triCount). */
  readonly tris: Float64Array;
  readonly triCount: number;
  /** 2D XY grid over [minX, maxX] x [minY, maxY] for O(1) +Z ray-cast parity. */
  readonly xyMinX: number;
  readonly xyMinY: number;
  readonly xyInvStepX: number;
  readonly xyInvStepY: number;
  readonly xyBuckets: readonly Int32Array[];
  /** 3D grid over [boundsMin - pad, boundsMax + pad] for exact near-surface triangle distance. */
  readonly gridMinX: number;
  readonly gridMinY: number;
  readonly gridMinZ: number;
  readonly gridInvStepX: number;
  readonly gridInvStepY: number;
  readonly gridInvStepZ: number;
  readonly boundaryBuckets: readonly Int32Array[];
  /** Deterministic boundary sample points [x, y, z, ...] (vertices + edge midpoints + face centroids). */
  readonly samplePoints: Float64Array;
}

const colliderCache = new WeakMap<BodyResult, PrecomputedBodyCollider>();

export function bodyMatchesPartName(body: BodyResult, partName: string, doc: StudioDoc): boolean {
  const label = doc.bodies?.[body.key]?.name ?? body.key;
  return (
    label === partName
    || label.startsWith(`${partName}.`)
    || label.startsWith(`${partName}_`)
    || body.key === partName
  );
}

export function axisToIndex(axis: 'x' | 'y' | 'z' | undefined): 0 | 1 | 2 {
  if (axis === 'x') return 0;
  if (axis === 'y') return 1;
  return 2;
}

export function makeAxialScaleAroundAnchorMat4(
  axisIdx: 0 | 1 | 2,
  scale: number,
  anchorPos: number,
): Float64Array {
  const m = new Float64Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
  m[axisIdx * 4 + axisIdx] = scale;
  m[12 + axisIdx] = anchorPos * (1 - scale);
  return m;
}

function isHelicalControlPath(controlPoints: unknown): boolean {
  if (!Array.isArray(controlPoints) || controlPoints.length < 12) return false;
  let signChanges0 = 0;
  let signChanges1 = 0;
  let prev0 = 0;
  let prev1 = 0;
  for (const pt of controlPoints) {
    if (!Array.isArray(pt) || pt.length < 3) return false;
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const s0 = Math.abs(x) > 1e-3 ? Math.sign(x) : 0;
    const s1 = Math.abs(y) > 1e-3 ? Math.sign(y) : 0;
    if (s0 !== 0 && prev0 !== 0 && s0 !== prev0) signChanges0++;
    if (s1 !== 0 && prev1 !== 0 && s1 !== prev1) signChanges1++;
    if (s0 !== 0) prev0 = s0;
    if (s1 !== 0) prev1 = s1;
  }
  return signChanges0 >= 3 && signChanges1 >= 3;
}

function isElasticSpringBodyCandidate(body: BodyResult, doc: StudioDoc): boolean {
  const label = doc.bodies?.[body.key]?.name ?? body.key;
  if (ELASTIC_NAME_RE.test(label)) return true;

  const keyMatch = /^b(\d+)$/.exec(body.key);
  if (!keyMatch) return false;
  let nodeIdx = Number(keyMatch[1]);
  const visited = new Set<number>();
  while (Number.isInteger(nodeIdx) && nodeIdx >= 0 && nodeIdx < doc.nodes.length && !visited.has(nodeIdx)) {
    visited.add(nodeIdx);
    const node = doc.nodes[nodeIdx] as unknown as Record<string, unknown>;
    if (!node || typeof node !== 'object') break;
    if (typeof node.name === 'string' && ELASTIC_NAME_RE.test(node.name)) return true;
    const kind = typeof node.kind === 'string' ? node.kind : '';
    if (kind === 'helix') return true;
    if (kind === 'sweep-curve') {
      const pathObj = node.path as Record<string, unknown> | undefined;
      if (pathObj && isHelicalControlPath(pathObj.controlPoints)) return true;
    }
    const parent = node.parent as Record<string, unknown> | undefined;
    if (parent && typeof parent.node === 'number') {
      nodeIdx = parent.node;
      continue;
    }
    break;
  }
  return false;
}

function unionBoundsForIndices(bodies: readonly BodyResult[], indices: readonly number[]): AxisBounds | null {
  if (indices.length === 0) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const idx of indices) {
    const b = bodies[idx].mesh.bounds;
    if (b.min[0] < minX) minX = b.min[0];
    if (b.min[1] < minY) minY = b.min[1];
    if (b.min[2] < minZ) minZ = b.min[2];
    if (b.max[0] > maxX) maxX = b.max[0];
    if (b.max[1] > maxY) maxY = b.max[1];
    if (b.max[2] > maxZ) maxZ = b.max[2];
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

/**
 * Detects elastic spring / coil / helix bodies bridged axially between `partA` and `partB`.
 */
export function findBridgedElasticSpringBodies(
  mate: BarocadMateSpec,
  axisIdx: 0 | 1 | 2,
  partAIndices: readonly number[],
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
): readonly BridgedElasticSpringSpec[] {
  if (partBIndices.length === 0) return [];
  const boundsB = unionBoundsForIndices(bodies, partBIndices);
  if (!boundsB) return [];

  const fallbackAIndices =
    partAIndices.length > 0
      ? partAIndices
      : bodies
          .map((_, i) => i)
          .filter(i => !partBIndices.includes(i) && !isElasticSpringBodyCandidate(bodies[i], doc));
  const boundsA = unionBoundsForIndices(bodies, fallbackAIndices);
  if (!boundsA) return [];

  const centerA = 0.5 * (boundsA.min[axisIdx] + boundsA.max[axisIdx]);
  const centerB = 0.5 * (boundsB.min[axisIdx] + boundsB.max[axisIdx]);
  const partBOnPlusSide = centerB >= centerA;
  const dirSign: 1 | -1 = partBOnPlusSide ? 1 : -1;

  const uAxis = ((axisIdx + 1) % 3) as 0 | 1 | 2;
  const vAxis = ((axisIdx + 2) % 3) as 0 | 1 | 2;
  const latMinU = Math.min(boundsA.min[uAxis], boundsB.min[uAxis]) - 8;
  const latMaxU = Math.max(boundsA.max[uAxis], boundsB.max[uAxis]) + 8;
  const latMinV = Math.min(boundsA.min[vAxis], boundsB.min[vAxis]) - 8;
  const latMaxV = Math.max(boundsA.max[vAxis], boundsB.max[vAxis]) + 8;

  const partBSet = new Set(partBIndices);
  const partASet = new Set(partAIndices);
  const specs: BridgedElasticSpringSpec[] = [];

  for (let i = 0; i < bodies.length; i++) {
    if (partBSet.has(i) || partASet.has(i)) continue;
    const body = bodies[i];
    if (body.mesh.indices.length === 0) continue;
    if (!isElasticSpringBodyCandidate(body, doc)) continue;

    const sb = body.mesh.bounds;
    // Lateral overlap check
    if (sb.max[uAxis] < latMinU || sb.min[uAxis] > latMaxU) continue;
    if (sb.max[vAxis] < latMinV || sb.min[vAxis] > latMaxV) continue;

    // Axial bridging check between partA and partB
    const restLength = Math.max(1e-3, sb.max[axisIdx] - sb.min[axisIdx]);
    const nearA = partBOnPlusSide
      ? sb.min[axisIdx] >= boundsA.min[axisIdx] - 6 && sb.min[axisIdx] <= boundsA.max[axisIdx] + 10
      : sb.max[axisIdx] >= boundsA.min[axisIdx] - 10 && sb.max[axisIdx] <= boundsA.max[axisIdx] + 6;
    const nearB = partBOnPlusSide
      ? sb.max[axisIdx] >= boundsB.min[axisIdx] - 10 && sb.max[axisIdx] <= boundsB.max[axisIdx] + 6
      : sb.min[axisIdx] >= boundsB.min[axisIdx] - 6 && sb.min[axisIdx] <= boundsB.max[axisIdx] + 10;

    if (!nearA || !nearB) continue;

    specs.push({
      bodyIndex: i,
      axisIdx,
      anchorPos: partBOnPlusSide ? sb.min[axisIdx] : sb.max[axisIdx],
      restLength,
      dirSign,
    });
  }

  return specs;
}

function buildSurfaceSamplePoints(positions: ArrayLike<number>, indices: ArrayLike<number>): Float64Array {
  const vertCount = Math.floor(positions.length / 3);
  const triCount = Math.floor(indices.length / 3);
  if (vertCount === 0 || triCount === 0) return new Float64Array(0);

  const coords: number[] = [];
  const maxVertSamples = 140;
  const vertStride = Math.max(1, Math.floor(vertCount / maxVertSamples));
  for (let vi = 0; vi < vertCount; vi += vertStride) {
    const o = vi * 3;
    coords.push(positions[o], positions[o + 1], positions[o + 2]);
  }

  // For coarse meshes (like boxes/plates with <= 48 triangles), include dense edge & interior triangle samples
  // so wide flat plates never straddle narrow risers or thin shell walls.
  const denseTriangles = triCount <= 48;
  const maxTriSamples = 120;
  const triStride = denseTriangles ? 1 : Math.max(1, Math.floor(triCount / maxTriSamples));

  for (let ti = 0; ti < triCount; ti += triStride) {
    const i0 = indices[ti * 3] * 3;
    const i1 = indices[ti * 3 + 1] * 3;
    const i2 = indices[ti * 3 + 2] * 3;
    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];

    // Face centroid
    coords.push((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
    // Edge midpoints
    coords.push(0.5 * (ax + bx), 0.5 * (ay + by), 0.5 * (az + bz));
    if (denseTriangles) {
      coords.push(0.5 * (bx + cx), 0.5 * (by + cy), 0.5 * (bz + cz));
      coords.push(0.5 * (cx + ax), 0.5 * (cy + ay), 0.5 * (cz + az));
      // Quarter-points on long edges (> 16 mm) + interior barycentric samples
      if (Math.hypot(bx - ax, by - ay, bz - az) > 16) {
        coords.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by, 0.75 * az + 0.25 * bz);
        coords.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by, 0.25 * az + 0.75 * bz);
      }
      if (Math.hypot(cx - bx, cy - by, cz - bz) > 16) {
        coords.push(0.75 * bx + 0.25 * cx, 0.75 * by + 0.25 * cy, 0.75 * bz + 0.25 * cz);
        coords.push(0.25 * bx + 0.75 * cx, 0.25 * by + 0.75 * cy, 0.25 * bz + 0.75 * cz);
      }
      coords.push(
        0.5 * ax + 0.25 * bx + 0.25 * cx,
        0.5 * ay + 0.25 * by + 0.25 * cy,
        0.5 * az + 0.25 * bz + 0.25 * cz,
      );
      coords.push(
        0.25 * ax + 0.5 * bx + 0.25 * cx,
        0.25 * ay + 0.5 * by + 0.25 * cy,
        0.25 * az + 0.5 * bz + 0.25 * cz,
      );
      coords.push(
        0.25 * ax + 0.25 * bx + 0.5 * cx,
        0.25 * ay + 0.25 * by + 0.5 * cy,
        0.25 * az + 0.25 * bz + 0.5 * cz,
      );
    }
  }

  return new Float64Array(coords);
}

function getOrBuildCollider(body: BodyResult): PrecomputedBodyCollider {
  const positions = body.mesh.positions;
  const indices = body.mesh.indices;
  const cached = colliderCache.get(body);
  if (cached && cached.posLen === positions.length && cached.idxLen === indices.length) {
    return cached;
  }

  const triCount = Math.floor(indices.length / 3);
  const tris = new Float64Array(triCount * 9);
  const bMin = body.mesh.bounds.min;
  const bMax = body.mesh.bounds.max;

  const xyMinX = bMin[0] - 1e-3;
  const xyMinY = bMin[1] - 1e-3;
  const xySpanX = Math.max(1e-3, bMax[0] - bMin[0] + 2e-3);
  const xySpanY = Math.max(1e-3, bMax[1] - bMin[1] + 2e-3);
  const xyInvStepX = XY_GRID_RES / xySpanX;
  const xyInvStepY = XY_GRID_RES / xySpanY;
  const xyTemp: number[][] = Array.from({ length: XY_GRID_RES * XY_GRID_RES }, () => []);

  const pad = BOUNDARY_DISTANCE_BAND_MM + 0.05;
  const gridMinX = bMin[0] - pad;
  const gridMinY = bMin[1] - pad;
  const gridMinZ = bMin[2] - pad;
  const gridInvStepX = BOUNDARY_GRID_RES / Math.max(1e-3, bMax[0] - bMin[0] + 2 * pad);
  const gridInvStepY = BOUNDARY_GRID_RES / Math.max(1e-3, bMax[1] - bMin[1] + 2 * pad);
  const gridInvStepZ = BOUNDARY_GRID_RES / Math.max(1e-3, bMax[2] - bMin[2] + 2 * pad);
  const boundaryTemp: number[][] = Array.from(
    { length: BOUNDARY_GRID_RES * BOUNDARY_GRID_RES * BOUNDARY_GRID_RES },
    () => [],
  );

  for (let ti = 0; ti < triCount; ti++) {
    const i0 = indices[ti * 3] * 3;
    const i1 = indices[ti * 3 + 1] * 3;
    const i2 = indices[ti * 3 + 2] * 3;
    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];

    const base = ti * 9;
    tris[base] = ax; tris[base + 1] = ay; tris[base + 2] = az;
    tris[base + 3] = bx; tris[base + 4] = by; tris[base + 5] = bz;
    tris[base + 6] = cx; tris[base + 7] = cy; tris[base + 8] = cz;

    const tMinX = Math.min(ax, bx, cx);
    const tMaxX = Math.max(ax, bx, cx);
    const tMinY = Math.min(ay, by, cy);
    const tMaxY = Math.max(ay, by, cy);
    const tMinZ = Math.min(az, bz, cz);
    const tMaxZ = Math.max(az, bz, cz);

    const x0 = Math.max(0, Math.min(XY_GRID_RES - 1, Math.floor((tMinX - xyMinX) * xyInvStepX)));
    const x1 = Math.max(0, Math.min(XY_GRID_RES - 1, Math.floor((tMaxX - xyMinX) * xyInvStepX)));
    const y0 = Math.max(0, Math.min(XY_GRID_RES - 1, Math.floor((tMinY - xyMinY) * xyInvStepY)));
    const y1 = Math.max(0, Math.min(XY_GRID_RES - 1, Math.floor((tMaxY - xyMinY) * xyInvStepY)));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        xyTemp[gy * XY_GRID_RES + gx].push(ti);
      }
    }

    const bx0 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMinX - BOUNDARY_DISTANCE_BAND_MM - gridMinX) * gridInvStepX)),
    );
    const bx1 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMaxX + BOUNDARY_DISTANCE_BAND_MM - gridMinX) * gridInvStepX)),
    );
    const by0 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMinY - BOUNDARY_DISTANCE_BAND_MM - gridMinY) * gridInvStepY)),
    );
    const by1 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMaxY + BOUNDARY_DISTANCE_BAND_MM - gridMinY) * gridInvStepY)),
    );
    const bz0 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMinZ - BOUNDARY_DISTANCE_BAND_MM - gridMinZ) * gridInvStepZ)),
    );
    const bz1 = Math.max(
      0,
      Math.min(BOUNDARY_GRID_RES - 1, Math.floor((tMaxZ + BOUNDARY_DISTANCE_BAND_MM - gridMinZ) * gridInvStepZ)),
    );
    for (let gz = bz0; gz <= bz1; gz++) {
      for (let gy = by0; gy <= by1; gy++) {
        for (let gx = bx0; gx <= bx1; gx++) {
          boundaryTemp[(gz * BOUNDARY_GRID_RES + gy) * BOUNDARY_GRID_RES + gx].push(ti);
        }
      }
    }
  }

  const built: PrecomputedBodyCollider = {
    posLen: positions.length,
    idxLen: indices.length,
    boundsMin: [bMin[0], bMin[1], bMin[2]],
    boundsMax: [bMax[0], bMax[1], bMax[2]],
    tris,
    triCount,
    xyMinX,
    xyMinY,
    xyInvStepX,
    xyInvStepY,
    xyBuckets: xyTemp.map(arr => Int32Array.from(arr)),
    gridMinX,
    gridMinY,
    gridMinZ,
    gridInvStepX,
    gridInvStepY,
    gridInvStepZ,
    boundaryBuckets: boundaryTemp.map(arr => Int32Array.from(arr)),
    samplePoints: buildSurfaceSamplePoints(positions, indices),
  };
  colliderCache.set(body, built);
  return built;
}

/** Exact squared Euclidean distance from point P to 3D triangle ABC (Ericson closest-point region test). */
function pointToTriangleDistSq(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    return apx * apx + apy * apy + apz * apz;
  }

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    return bpx * bpx + bpy * bpy + bpz * bpz;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const dx = px - (ax + v * abx);
    const dy = py - (ay + v * aby);
    const dz = pz - (az + v * abz);
    return dx * dx + dy * dy + dz * dz;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    return cpx * cpx + cpy * cpy + cpz * cpz;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const dx = px - (ax + w * acx);
    const dy = py - (ay + w * acy);
    const dz = pz - (az + w * acz);
    return dx * dx + dy * dy + dz * dz;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    const dx = px - (bx + w * (cx - bx));
    const dy = py - (by + w * (cy - by));
    const dz = pz - (bz + w * (cz - bz));
    return dx * dx + dy * dy + dz * dz;
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const dx = px - (ax + abx * v + acx * w);
  const dy = py - (ay + aby * v + acy * w);
  const dz = pz - (az + abz * v + acz * w);
  return dx * dx + dy * dy + dz * dz;
}

function castPlusZParity(
  collider: PrecomputedBodyCollider,
  ox: number,
  oy: number,
  oz: number,
): { readonly inside: boolean; readonly nearEdge: boolean } {
  const gx = Math.floor((ox - collider.xyMinX) * collider.xyInvStepX);
  const gy = Math.floor((oy - collider.xyMinY) * collider.xyInvStepY);
  if (gx < 0 || gx >= XY_GRID_RES || gy < 0 || gy >= XY_GRID_RES) {
    return { inside: false, nearEdge: false };
  }
  const bucket = collider.xyBuckets[gy * XY_GRID_RES + gx];
  const tris = collider.tris;
  let hits = 0;
  let nearEdge = false;

  for (let bi = 0; bi < bucket.length; bi++) {
    const base = bucket[bi] * 9;
    const ax = tris[base], ay = tris[base + 1], az = tris[base + 2];
    const bx = tris[base + 3], by = tris[base + 4], bz = tris[base + 5];
    const cx = tris[base + 6], cy = tris[base + 7], cz = tris[base + 8];
    if (az <= oz && bz <= oz && cz <= oz) continue;

    const e1x = bx - ax, e1y = by - ay;
    const e2x = cx - ax, e2y = cy - ay;
    const det = e1x * e2y - e1y * e2x;
    if (Math.abs(det) < 1e-12) continue;

    const invDet = 1 / det;
    const dx = ox - ax, dy = oy - ay;
    const u = (dx * e2y - dy * e2x) * invDet;
    if (u < -1e-7 || u > 1 + 1e-7) continue;
    const v = (e1x * dy - e1y * dx) * invDet;
    if (v < -1e-7 || u + v > 1 + 1e-7) continue;

    if (u < 1e-6 || v < 1e-6 || u + v > 1 - 1e-6) {
      nearEdge = true;
    }
    if (u >= 0 && v >= 0 && u + v <= 1) {
      const zHit = az + u * (bz - az) + v * (cz - az);
      if (zHit > oz) hits++;
    }
  }

  return { inside: (hits & 1) === 1, nearEdge };
}

function isPointInsideSolid(
  collider: PrecomputedBodyCollider,
  px: number,
  py: number,
  pz: number,
): boolean {
  const bMin = collider.boundsMin;
  const bMax = collider.boundsMax;
  if (
    px <= bMin[0] + 1e-6 || px >= bMax[0] - 1e-6
    || py <= bMin[1] + 1e-6 || py >= bMax[1] - 1e-6
    || pz <= bMin[2] + 1e-6 || pz >= bMax[2] - 1e-6
  ) {
    return false;
  }
  const first = castPlusZParity(collider, px + 1.3713e-5, py + 2.9177e-5, pz);
  if (!first.nearEdge) return first.inside;
  return castPlusZParity(collider, px - 2.3117e-5, py + 1.7391e-5, pz).inside;
}

/**
 * Signed distance (mm) from `(px, py, pz)` to `collider`:
 * - `> 0`: outside solid (exact within `0.45 mm`, capped at `+1.0` when further outside)
 * - `< 0`: inside solid interior (exact within `-0.45 mm`, capped at `-1.0` when deeper inside)
 */
function signedDistanceToCollider(
  collider: PrecomputedBodyCollider,
  px: number,
  py: number,
  pz: number,
): number {
  const bMin = collider.boundsMin;
  const bMax = collider.boundsMax;
  if (
    px < bMin[0] - BOUNDARY_DISTANCE_BAND_MM || px > bMax[0] + BOUNDARY_DISTANCE_BAND_MM
    || py < bMin[1] - BOUNDARY_DISTANCE_BAND_MM || py > bMax[1] + BOUNDARY_DISTANCE_BAND_MM
    || pz < bMin[2] - BOUNDARY_DISTANCE_BAND_MM || pz > bMax[2] + BOUNDARY_DISTANCE_BAND_MM
  ) {
    return 1.0;
  }

  let minDist = 1.0;
  const gx = Math.floor((px - collider.gridMinX) * collider.gridInvStepX);
  const gy = Math.floor((py - collider.gridMinY) * collider.gridInvStepY);
  const gz = Math.floor((pz - collider.gridMinZ) * collider.gridInvStepZ);
  if (
    gx >= 0 && gx < BOUNDARY_GRID_RES
    && gy >= 0 && gy < BOUNDARY_GRID_RES
    && gz >= 0 && gz < BOUNDARY_GRID_RES
  ) {
    const bucket = collider.boundaryBuckets[(gz * BOUNDARY_GRID_RES + gy) * BOUNDARY_GRID_RES + gx];
    if (bucket.length > 0) {
      const tris = collider.tris;
      let minDistSq = 1.0;
      for (let bi = 0; bi < bucket.length; bi++) {
        const base = bucket[bi] * 9;
        const dSq = pointToTriangleDistSq(
          px, py, pz,
          tris[base], tris[base + 1], tris[base + 2],
          tris[base + 3], tris[base + 4], tris[base + 5],
          tris[base + 6], tris[base + 7], tris[base + 8],
        );
        if (dSq < minDistSq) minDistSq = dSq;
      }
      minDist = Math.sqrt(minDistSq);
    }
  }

  const inside = isPointInsideSolid(collider, px, py, pz);
  return inside ? -minDist : minDist;
}

function makeMateRigidMat4(
  mate: BarocadMateSpec,
  val: number,
  pivot: readonly [number, number, number],
): Float64Array {
  const axis = mate.axis ?? 'z';
  if (mate.kind === 'slider') {
    const tx = axis === 'x' ? val : 0;
    const ty = axis === 'y' ? val : 0;
    const tz = axis === 'z' ? val : 0;
    return new Float64Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      tx, ty, tz, 1,
    ]);
  }

  const rad = (val * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [px, py, pz] = pivot;
  let r00 = 1, r01 = 0, r02 = 0;
  let r10 = 0, r11 = 1, r12 = 0;
  let r20 = 0, r21 = 0, r22 = 1;
  if (axis === 'x') {
    r11 = c; r12 = -s;
    r21 = s; r22 = c;
  } else if (axis === 'y') {
    r00 = c; r02 = s;
    r20 = -s; r22 = c;
  } else {
    r00 = c; r01 = -s;
    r10 = s; r11 = c;
  }
  const tx = px - (r00 * px + r01 * py + r02 * pz);
  const ty = py - (r10 * px + r11 * py + r12 * pz);
  const tz = pz - (r20 * px + r21 * py + r22 * pz);
  return new Float64Array([
    r00, r10, r20, 0,
    r01, r11, r21, 0,
    r02, r12, r22, 0,
    tx, ty, tz, 1,
  ]);
}

/** Exact inverse of a rigid (orthonormal rotation + translation) column-major 4x4 matrix. */
function invertRigidMat4(m: Float64Array): Float64Array {
  const r00 = m[0], r10 = m[1], r20 = m[2];
  const r01 = m[4], r11 = m[5], r21 = m[6];
  const r02 = m[8], r12 = m[9], r22 = m[10];
  const tx = m[12], ty = m[13], tz = m[14];
  // R^T * (-t)
  const itx = -(r00 * tx + r10 * ty + r20 * tz);
  const ity = -(r01 * tx + r11 * ty + r21 * tz);
  const itz = -(r02 * tx + r12 * ty + r22 * tz);
  return new Float64Array([
    r00, r01, r02, 0,
    r10, r11, r12, 0,
    r20, r21, r22, 0,
    itx, ity, itz, 1,
  ]);
}

interface SampleThresholdPair {
  readonly samples: Float64Array;
  readonly targetCollider: PrecomputedBodyCollider;
  /** Per-sample minimum allowed signed distance before collision triggers (-Infinity = excluded). */
  readonly thresholds: Float64Array;
  /** Direction: true = transform sample by M (moving -> static), false = transform sample by M^-1 (static -> moving). */
  readonly forwardTransform: boolean;
}

function buildPairThresholds(
  samples: Float64Array,
  targetCollider: PrecomputedBodyCollider,
  forwardTransform: boolean,
): SampleThresholdPair | null {
  const count = Math.floor(samples.length / 3);
  if (count === 0 || targetCollider.triCount === 0) return null;
  const thresholds = new Float64Array(count);
  let activeCount = 0;

  for (let si = 0; si < count; si++) {
    const o = si * 3;
    const d0 = signedDistanceToCollider(targetCollider, samples[o], samples[o + 1], samples[o + 2]);
    if (d0 > REST_CONTACT_EXCLUSION_MM) {
      thresholds[si] = COLLISION_GUARD_MM;
      activeCount++;
    } else if (d0 >= -REST_CONTACT_EXCLUSION_MM) {
      thresholds[si] = Math.min(REST_CONTACT_PENETRATION_LIMIT_MM, d0 - 0.10);
      activeCount++;
    } else {
      thresholds[si] = -Infinity;
    }
  }

  if (activeCount === 0) return null;
  return { samples, targetCollider, thresholds, forwardTransform };
}

/**
 * Clamps articulated `.barocad` mate values (`slider`, `revolute`, `cylindrical`) against
 * rigid-body solid interpenetration using a memoized 3D mesh collision guard (`< 2 ms`).
 */
export function clampMateValuesAgainstCollision(
  mates: readonly BarocadMateSpec[],
  mateValues: Readonly<Record<string, number>>,
  bodies: readonly BodyResult[],
  doc: StudioDoc,
): ClampMateValuesResult {
  const effectiveValues: Record<string, number> = { ...mateValues };
  const clampedMates: Record<string, MateCollisionClampEntry> = {};

  const articulated = mates.filter(
    m => m.kind === 'revolute' || m.kind === 'slider' || m.kind === 'cylindrical',
  );
  if (articulated.length === 0 || bodies.length < 2) {
    for (const m of articulated) {
      const req = Number.isFinite(mateValues[m.id]) ? (mateValues[m.id] ?? 0) : 0;
      effectiveValues[m.id] = req;
      clampedMates[m.id] = { requested: req, applied: req, collided: false };
    }
    return { effectiveValues, clampedMates };
  }

  for (const mate of articulated) {
    const requested = mateValues[mate.id] ?? 0;
    if (!Number.isFinite(requested) || Math.abs(requested) < 1e-6) {
      effectiveValues[mate.id] = 0;
      clampedMates[mate.id] = { requested: 0, applied: 0, collided: false };
      continue;
    }

    const partBIndices: number[] = [];
    const partAIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodies[i].mesh.indices.length === 0) continue;
      if (bodyMatchesPartName(bodies[i], mate.partB, doc)) {
        partBIndices.push(i);
      } else if (bodyMatchesPartName(bodies[i], mate.partA, doc)) {
        partAIndices.push(i);
      }
    }

    if (partBIndices.length === 0) {
      effectiveValues[mate.id] = requested;
      clampedMates[mate.id] = { requested, applied: requested, collided: false };
      continue;
    }

    const axisIdx = axisToIndex(mate.axis);
    const elasticSpecs = findBridgedElasticSpringBodies(
      mate,
      axisIdx,
      partAIndices,
      partBIndices,
      bodies,
      doc,
    );
    const elasticSet = new Set(elasticSpecs.map(s => s.bodyIndex));
    const partBSet = new Set(partBIndices);

    const staticIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (partBSet.has(i) || elasticSet.has(i)) continue;
      if (bodies[i].role === 'infill' || bodies[i].band || bodies[i].mesh.indices.length === 0) continue;
      staticIndices.push(i);
    }

    if (staticIndices.length === 0) {
      effectiveValues[mate.id] = requested;
      clampedMates[mate.id] = { requested, applied: requested, collided: false };
      continue;
    }

    const boundsB = unionBoundsForIndices(bodies, partBIndices)!;
    const pivot: readonly [number, number, number] = mate.at ?? [
      0.5 * (boundsB.min[0] + boundsB.max[0]),
      0.5 * (boundsB.min[1] + boundsB.max[1]),
      0.5 * (boundsB.min[2] + boundsB.max[2]),
    ];

    const movingColliders = partBIndices.map(i => getOrBuildCollider(bodies[i]));
    const staticColliders = staticIndices.map(i => getOrBuildCollider(bodies[i]));

    const pairs: SampleThresholdPair[] = [];
    for (const mc of movingColliders) {
      for (const sc of staticColliders) {
        const fwd = buildPairThresholds(mc.samplePoints, sc, true);
        if (fwd) pairs.push(fwd);
        const rev = buildPairThresholds(sc.samplePoints, mc, false);
        if (rev) pairs.push(rev);
      }
    }

    if (pairs.length === 0) {
      effectiveValues[mate.id] = requested;
      clampedMates[mate.id] = { requested, applied: requested, collided: false };
      continue;
    }

    const poseCollides = (val: number): boolean => {
      const mat = makeMateRigidMat4(mate, val, pivot);
      const invMat = invertRigidMat4(mat);
      for (let pi = 0; pi < pairs.length; pi++) {
        const pair = pairs[pi];
        const m = pair.forwardTransform ? mat : invMat;
        const pts = pair.samples;
        const thresh = pair.thresholds;
        const target = pair.targetCollider;
        const tMin = target.boundsMin;
        const tMax = target.boundsMax;

        for (let si = 0; si < thresh.length; si++) {
          const limit = thresh[si];
          if (limit === -Infinity) continue;
          const o = si * 3;
          const sx = pts[o], sy = pts[o + 1], sz = pts[o + 2];
          const wx = m[0] * sx + m[4] * sy + m[8] * sz + m[12];
          if (wx < tMin[0] - BOUNDARY_DISTANCE_BAND_MM || wx > tMax[0] + BOUNDARY_DISTANCE_BAND_MM) continue;
          const wy = m[1] * sx + m[5] * sy + m[9] * sz + m[13];
          if (wy < tMin[1] - BOUNDARY_DISTANCE_BAND_MM || wy > tMax[1] + BOUNDARY_DISTANCE_BAND_MM) continue;
          const wz = m[2] * sx + m[6] * sy + m[10] * sz + m[14];
          if (wz < tMin[2] - BOUNDARY_DISTANCE_BAND_MM || wz > tMax[2] + BOUNDARY_DISTANCE_BAND_MM) continue;

          const sd = signedDistanceToCollider(target, wx, wy, wz);
          if (sd < limit) return true;
        }
      }
      return false;
    };

    const stepQuantum = mate.kind === 'slider' ? 1.0 : 2.0;
    const coarseSteps = Math.max(8, Math.min(32, Math.ceil(Math.abs(requested) / stepQuantum)));
    let applied = requested;
    let collided = false;

    for (let k = 1; k <= coarseSteps; k++) {
      const tHi = k / coarseSteps;
      if (poseCollides(tHi * requested)) {
        let lo = (k - 1) / coarseSteps;
        let hi = tHi;
        for (let iter = 0; iter < 8; iter++) {
          const mid = 0.5 * (lo + hi);
          if (poseCollides(mid * requested)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        applied = Math.round(lo * requested * 1000) / 1000;
        if (Math.abs(applied) < 1e-4) applied = 0;
        collided = Math.abs(requested - applied) > 1e-2;
        break;
      }
    }

    effectiveValues[mate.id] = applied;
    clampedMates[mate.id] = { requested, applied, collided };
  }

  return { effectiveValues, clampedMates };
}
