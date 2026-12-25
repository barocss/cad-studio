import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';

export interface InterferenceBox3D {
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface LiveInterferencePair {
  readonly idA: string;
  readonly nameA: string;
  readonly idB: string;
  readonly nameB: string;
  readonly overlapBounds: InterferenceBox3D;
  readonly penetrationMm: number;
  readonly overlapVolumeMm3: number;
}

export interface LiveInterferenceSummary {
  readonly clashCount: number;
  readonly pairs: readonly LiveInterferencePair[];
  readonly totalOverlapVolumeMm3: number;
}

export interface InterferencePartBoundsInput {
  readonly id: string;
  readonly name: string;
  readonly bodies: readonly BodyResult[];
  readonly transform?: Float64Array | null;
}

/** Transforms a body's axis-aligned bounding box by a column-major 4×4 matrix. */
export function transformBounds3D(
  min: readonly number[],
  max: readonly number[],
  M?: ArrayLike<number> | null,
): InterferenceBox3D | null {
  if (![min[0], min[1], min[2], max[0], max[1], max[2]].every(Number.isFinite)) return null;
  if (!M || M.length < 16) {
    return { min: [min[0]!, min[1]!, min[2]!], max: [max[0]!, max[1]!, max[2]!] };
  }
  const outMin: Vec3 = [Infinity, Infinity, Infinity];
  const outMax: Vec3 = [-Infinity, -Infinity, -Infinity];
  const xs = [min[0]!, max[0]!];
  const ys = [min[1]!, max[1]!];
  const zs = [min[2]!, max[2]!];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        const tx = M[0]! * x + M[4]! * y + M[8]! * z + M[12]!;
        const ty = M[1]! * x + M[5]! * y + M[9]! * z + M[13]!;
        const tz = M[2]! * x + M[6]! * y + M[10]! * z + M[14]!;
        if (tx < outMin[0]) outMin[0] = tx;
        if (ty < outMin[1]) outMin[1] = ty;
        if (tz < outMin[2]) outMin[2] = tz;
        if (tx > outMax[0]) outMax[0] = tx;
        if (ty > outMax[1]) outMax[1] = ty;
        if (tz > outMax[2]) outMax[2] = tz;
      }
    }
  }
  return { min: outMin, max: outMax };
}

/** Computes the intersection box of two AABBs, or null when separated / merely touching within `tolMm`. */
export function intersectBoxes3D(
  a: InterferenceBox3D,
  b: InterferenceBox3D,
  tolMm = 0.05,
): { readonly box: InterferenceBox3D; readonly penetrationMm: number; readonly volumeMm3: number } | null {
  const minX = Math.max(a.min[0], b.min[0]);
  const minY = Math.max(a.min[1], b.min[1]);
  const minZ = Math.max(a.min[2], b.min[2]);
  const maxX = Math.min(a.max[0], b.max[0]);
  const maxY = Math.min(a.max[1], b.max[1]);
  const maxZ = Math.min(a.max[2], b.max[2]);
  const dx = maxX - minX;
  const dy = maxY - minY;
  const dz = maxZ - minZ;
  if (!(dx > tolMm && dy > tolMm && dz > tolMm)) return null;
  const penetrationMm = Math.min(dx, dy, dz);
  return {
    box: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
    penetrationMm,
    volumeMm3: dx * dy * dz,
  };
}

function unionBodyBounds(bodies: readonly BodyResult[], transform?: Float64Array | null): InterferenceBox3D | null {
  let outMin: Vec3 = [Infinity, Infinity, Infinity];
  let outMax: Vec3 = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (const body of bodies) {
    const b = body?.mesh?.bounds;
    if (!b) continue;
    const tb = transformBounds3D(b.min, b.max, transform);
    if (!tb) continue;
    any = true;
    outMin = [Math.min(outMin[0], tb.min[0]), Math.min(outMin[1], tb.min[1]), Math.min(outMin[2], tb.min[2])];
    outMax = [Math.max(outMax[0], tb.max[0]), Math.max(outMax[1], tb.max[1]), Math.max(outMax[2], tb.max[2])];
  }
  return any ? { min: outMin, max: outMax } : null;
}

/** Canonical order-independent key for a pair of part IDs. */
export function canonicalInterferencePairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}\0${idB}` : `${idB}\0${idA}`;
}

/**
 * Evaluates fast real-time pairwise interference between assembly parts at their current
 * posed world transforms (suitable for 60fps joint slider drag & Contact Stop, #1625).
 * Pass `ignoredPairs` (via `canonicalInterferencePairKey`) to exclude intentionally meshing
 * gear-coupled part pairs whose tooth addenda overlap in AABB space (#1881).
 */
export function evaluateLiveAssemblyInterference(
  parts: readonly InterferencePartBoundsInput[],
  tolMm = 0.05,
  ignoredPairs?: ReadonlySet<string>,
): LiveInterferenceSummary {
  const resolved: { id: string; name: string; box: InterferenceBox3D }[] = [];
  for (const part of parts) {
    const box = unionBodyBounds(part.bodies, part.transform);
    if (box) resolved.push({ id: part.id, name: part.name, box });
  }
  const pairs: LiveInterferencePair[] = [];
  let totalOverlapVolumeMm3 = 0;
  for (let i = 0; i < resolved.length; i++) {
    const a = resolved[i]!;
    for (let j = i + 1; j < resolved.length; j++) {
      const b = resolved[j]!;
      if (ignoredPairs?.has(canonicalInterferencePairKey(a.id, b.id))) continue;
      const hit = intersectBoxes3D(a.box, b.box, tolMm);
      if (!hit) continue;
      totalOverlapVolumeMm3 += hit.volumeMm3;
      pairs.push({
        idA: a.id,
        nameA: a.name,
        idB: b.id,
        nameB: b.name,
        overlapBounds: hit.box,
        penetrationMm: hit.penetrationMm,
        overlapVolumeMm3: hit.volumeMm3,
      });
    }
  }
  return { clashCount: pairs.length, pairs, totalOverlapVolumeMm3 };
}

/**
 * Clamps a joint slider value against real-time contact using binary search between `prevValue`
 * and `targetValue` when Contact Stop is active (#1625).
 */
export function clampJointValueAtContact(
  prevValue: number,
  targetValue: number,
  hasCollisionAt: (value: number) => boolean,
  iterations = 8,
): { readonly value: number; readonly stopped: boolean } {
  if (!Number.isFinite(targetValue) || !Number.isFinite(prevValue)) {
    return { value: prevValue, stopped: false };
  }
  if (!hasCollisionAt(targetValue)) {
    return { value: targetValue, stopped: false };
  }
  if (hasCollisionAt(prevValue)) {
    // Already penetrating: allow moving if it stays at prevValue or let binary search hold prevValue.
    return { value: prevValue, stopped: true };
  }
  let lo = prevValue;
  let hi = targetValue;
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) * 0.5;
    if (hasCollisionAt(mid)) hi = mid;
    else lo = mid;
  }
  return { value: lo, stopped: true };
}

/**
 * Generates vivid red (`#ef4444`) 3D wireframe + diagonal cross-hatch line segments for a list
 * of interference overlap boxes so both WebGPU and CPU renderers display crisp 3D clash highlights (#1625).
 */
export function buildInterferenceOverlaySegments(boxes: readonly InterferenceBox3D[]): Float64Array {
  const segs: number[] = [];
  for (const box of boxes) {
    const [x0, y0, z0] = box.min;
    const [x1, y1, z1] = box.max;
    const edges: [Vec3, Vec3][] = [
      // 12 box edges
      [[x0, y0, z0], [x1, y0, z0]],
      [[x1, y0, z0], [x1, y1, z0]],
      [[x1, y1, z0], [x0, y1, z0]],
      [[x0, y1, z0], [x0, y0, z0]],
      [[x0, y0, z1], [x1, y0, z1]],
      [[x1, y0, z1], [x1, y1, z1]],
      [[x1, y1, z1], [x0, y1, z1]],
      [[x0, y1, z1], [x0, y0, z1]],
      [[x0, y0, z0], [x0, y0, z1]],
      [[x1, y0, z0], [x1, y0, z1]],
      [[x1, y1, z0], [x1, y1, z1]],
      [[x0, y1, z0], [x0, y1, z1]],
      // 4 internal diagonals for unmistakable 3D volume emphasis
      [[x0, y0, z0], [x1, y1, z1]],
      [[x1, y0, z0], [x0, y1, z1]],
      [[x0, y1, z0], [x1, y0, z1]],
      [[x1, y1, z0], [x0, y0, z1]],
    ];
    for (const [a, b] of edges) {
      segs.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    }
  }
  return new Float64Array(segs);
}
