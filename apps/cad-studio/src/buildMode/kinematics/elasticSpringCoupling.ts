import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BarocadMateSpec } from '../barocadCompiler';

const ELASTIC_NAME_RE = /spring|coil|helix|bellows/i;

export interface AxisBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface BridgedElasticSpringSpec {
  readonly bodyIndex: number;
  readonly axisIdx: 0 | 1 | 2;
  readonly anchorPos: number;
  readonly restLength: number;
  readonly dirSign: 1 | -1;
}

export function bodyMatchesPartName(body: BodyResult, partName: string, doc: StudioDoc): boolean {
  const label = doc.bodies?.[body.key]?.name ?? body.key;
  return (
    label === partName
    || label.startsWith(`${partName}.`)
    || label.startsWith(`${partName}_`)
    || body.key === partName
  );
}

export function extractBodyPartPrefix(body: BodyResult, doc: StudioDoc): string | null {
  const label = doc.bodies?.[body.key]?.name;
  if (!label || /^b\d+$/.test(label)) return null;
  const dotIdx = label.indexOf('.');
  return dotIdx > 0 ? label.slice(0, dotIdx) : label;
}

export function partRefsMatch(refA: string, refB: string): boolean {
  return refA === refB || refA.startsWith(`${refB}.`) || refB.startsWith(`${refA}.`);
}

/**
 * Collects all downstream child part names reachable from `rootPart` via directed
 * structural/joint `mate.partA -> mate.partB` links (excluding `gear` couplings, cycle-safe BFS).
 * Matches exact part names as well as dot-qualified subassembly children (e.g. `asm_x_carriage.saddle`).
 */
export function collectKinematicDescendantPartNames(
  rootPart: string,
  mates: readonly Pick<BarocadMateSpec, 'partA' | 'partB' | 'kind'>[],
): ReadonlySet<string> {
  const descendants = new Set<string>();
  const queue: string[] = [rootPart];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const mate of mates) {
      if (mate.kind === 'gear') continue;
      if (!partRefsMatch(mate.partA, curr)) continue;
      if (partRefsMatch(mate.partB, rootPart) || descendants.has(mate.partB)) continue;
      descendants.add(mate.partB);
      queue.push(mate.partB);
    }
  }
  return descendants;
}

export function axisToIndex(axis: 'x' | 'y' | 'z' | undefined): 0 | 1 | 2 {
  if (axis === 'x') return 0;
  if (axis === 'y') return 1;
  return 2;
}

export function axisToUnitVec3(axis: 'x' | 'y' | 'z'): readonly [number, number, number] {
  if (axis === 'x') return [1, 0, 0];
  if (axis === 'y') return [0, 1, 0];
  return [0, 0, 1];
}

export function normalizeVec3(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function crossVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): readonly [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function dotVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function subVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): readonly [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scaleVec3(
  v: readonly [number, number, number],
  s: number,
): readonly [number, number, number] {
  return [v[0] * s, v[1] * s, v[2] * s];
}

export function rotatePointAroundPivot(
  pt: readonly [number, number, number],
  axis: 'x' | 'y' | 'z',
  angleDeg: number,
  pivot: readonly [number, number, number],
): readonly [number, number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = pt[0] - pivot[0];
  const dy = pt[1] - pivot[1];
  const dz = pt[2] - pivot[2];
  if (axis === 'x') return [pivot[0] + dx, pivot[1] + (c * dy - s * dz), pivot[2] + (s * dy + c * dz)];
  if (axis === 'y') return [pivot[0] + (c * dx + s * dz), pivot[1] + dy, pivot[2] + (-s * dx + c * dz)];
  return [pivot[0] + (c * dx - s * dy), pivot[1] + (s * dx + c * dy), pivot[2] + dz];
}

export function parseFiniteVec3(
  raw: unknown,
  fallback: readonly [number, number, number],
): readonly [number, number, number] {
  if (
    Array.isArray(raw)
    && raw.length >= 3
    && Number.isFinite(Number(raw[0]))
    && Number.isFinite(Number(raw[1]))
    && Number.isFinite(Number(raw[2]))
  ) {
    return [Number(raw[0]), Number(raw[1]), Number(raw[2])];
  }
  return fallback;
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

export function unionBoundsForIndices(
  bodies: readonly BodyResult[],
  indices: readonly number[],
): AxisBounds | null {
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
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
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

/**
 * Detects elastic spring / coil / helix bodies bridged axially between `partA` and `partB`.
 */
export function findBridgedElasticSpringBodies(
  _mate: BarocadMateSpec,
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
    if (sb.max[uAxis] < latMinU || sb.min[uAxis] > latMaxU) continue;
    if (sb.max[vAxis] < latMinV || sb.min[vAxis] > latMaxV) continue;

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
