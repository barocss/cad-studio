import { dimNumber, type Dim, type StudioDoc } from '@barocss/cad-model/doc';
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

export interface CoupledGearFollowerSpec {
  readonly bodyIndex: number;
  readonly ratio: number;
  readonly pivot: readonly [number, number, number];
  readonly axis?: 'x' | 'y' | 'z';
}

export interface CoupledLinearFollowerSpec {
  readonly bodyIndex: number;
  readonly offsetPerDeg: readonly [number, number, number];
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

interface DetectedInvoluteGearInfo {
  readonly bodyIndex: number;
  readonly internal: boolean;
  readonly teeth: number;
  readonly mod: number;
  readonly pitchRadius: number;
  readonly tipRadius: number;
  readonly rootRadius: number;
  readonly outerRadius: number;
  readonly center: readonly [number, number, number];
  readonly axialMin: number;
  readonly axialMax: number;
  readonly faceWidth: number;
  readonly partPrefix: string | null;
}

interface DetectedInvoluteRackInfo {
  readonly bodyIndex: number;
  readonly mod: number;
  readonly pitchLinePoint: readonly [number, number, number];
  readonly outwardToothNormal: readonly [number, number, number];
  readonly travelDir: readonly [number, number, number];
  readonly extrudeAxis: 'x' | 'y' | 'z';
  readonly halfLength: number;
  readonly axialMin: number;
  readonly axialMax: number;
  readonly faceWidth: number;
  readonly partPrefix: string | null;
}

type RigidNodeTransformStep =
  | { readonly kind: 'translate'; readonly offset: readonly [number, number, number] }
  | {
      readonly kind: 'rotate';
      readonly axis: 'x' | 'y' | 'z';
      readonly angle: number;
      readonly pivot: readonly [number, number, number];
    };

function extractBodyPartPrefix(body: BodyResult, doc: StudioDoc): string | null {
  const label = doc.bodies?.[body.key]?.name;
  if (!label || /^b\d+$/.test(label)) return null;
  const dotIdx = label.indexOf('.');
  return dotIdx > 0 ? label.slice(0, dotIdx) : label;
}

function normalizeVec3(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function crossVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): readonly [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function rotatePointAroundPivot(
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
  if (axis === 'x') {
    return [pivot[0] + dx, pivot[1] + (c * dy - s * dz), pivot[2] + (s * dy + c * dz)];
  }
  if (axis === 'y') {
    return [pivot[0] + (c * dx + s * dz), pivot[1] + dy, pivot[2] + (-s * dx + c * dz)];
  }
  return [pivot[0] + (c * dx - s * dy), pivot[1] + (s * dx + c * dy), pivot[2] + dz];
}

function parseFiniteVec3(raw: unknown, fallback: readonly [number, number, number]): readonly [number, number, number] {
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

function dotVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function subVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): readonly [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scaleVec3(
  v: readonly [number, number, number],
  s: number,
): readonly [number, number, number] {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function axisToUnitVec3(axis: 'x' | 'y' | 'z'): readonly [number, number, number] {
  if (axis === 'x') return [1, 0, 0];
  if (axis === 'y') return [0, 1, 0];
  return [0, 0, 1];
}

function readFiniteDim(
  raw: unknown,
  parameters: Readonly<Record<string, number>> | null | undefined,
): number {
  if (typeof raw === 'number') return raw;
  const resolved = dimNumber(raw as Dim, parameters);
  if (Number.isFinite(resolved)) return resolved;
  return Number(raw);
}

interface TracedExtrudeSketchChain {
  readonly extrudeNode: Record<string, unknown>;
  readonly skNode: Record<string, unknown>;
  readonly reverseTransforms: readonly RigidNodeTransformStep[];
  readonly pureRigidChain: boolean;
}

function traceExtrudeSketchChain(
  body: BodyResult,
  doc: StudioDoc,
): TracedExtrudeSketchChain | null {
  if (body.mesh.indices.length === 0) return null;
  const keyMatch = /^b(\d+)$/.exec(body.key);
  if (!keyMatch) return null;

  let nodeIdx = Number(keyMatch[1]);
  const visited = new Set<number>();
  const reverseTransforms: RigidNodeTransformStep[] = [];
  let pureRigidChain = true;
  let extrudeNode: Record<string, unknown> | null = null;

  while (Number.isInteger(nodeIdx) && nodeIdx >= 0 && nodeIdx < doc.nodes.length && !visited.has(nodeIdx)) {
    visited.add(nodeIdx);
    const node = doc.nodes[nodeIdx] as unknown as Record<string, unknown>;
    if (!node || typeof node !== 'object') break;
    const kind = typeof node.kind === 'string' ? node.kind : '';

    if (kind === 'extrude') {
      extrudeNode = node;
      break;
    }
    if (kind === 'translate') {
      reverseTransforms.push({
        kind: 'translate',
        offset: parseFiniteVec3(node.offset, [0, 0, 0]),
      });
    } else if (kind === 'rotate') {
      const rotAxis = node.axis === 'x' || node.axis === 'y' || node.axis === 'z' ? node.axis : 'z';
      const angle = Number.isFinite(Number(node.angle)) ? Number(node.angle) : 0;
      reverseTransforms.push({
        kind: 'rotate',
        axis: rotAxis,
        angle,
        pivot: parseFiniteVec3(node.pivot, [0, 0, 0]),
      });
    } else if (kind !== 'fillet' && kind !== 'chamfer' && !(kind === 'boolean' && node.op === 'subtract')) {
      pureRigidChain = false;
    }

    const parent = node.parent as Record<string, unknown> | undefined;
    if (parent && typeof parent.node === 'number') {
      nodeIdx = parent.node;
      continue;
    }
    if (kind === 'boolean' && node.op === 'subtract') {
      const sideA = node.a as Record<string, unknown> | undefined;
      if (sideA && typeof sideA.node === 'number') {
        nodeIdx = sideA.node;
        continue;
      }
    }
    break;
  }

  if (!extrudeNode || typeof extrudeNode.sketch !== 'number') return null;
  const skIdx = extrudeNode.sketch;
  if (!Number.isInteger(skIdx) || skIdx < 0 || skIdx >= doc.nodes.length) return null;
  const skNode = doc.nodes[skIdx] as unknown as Record<string, unknown>;
  if (!skNode || skNode.kind !== 'sketch') return null;

  return { extrudeNode, skNode, reverseTransforms, pureRigidChain };
}

interface ParsedInvoluteToothLoop {
  readonly teeth: number;
  readonly rMin: number;
  readonly rMax: number;
  readonly c0x: number;
  readonly c0y: number;
}

function parseInvoluteToothLoop(
  segments: readonly Record<string, unknown>[],
  parameters: Readonly<Record<string, number>> | null | undefined,
): ParsedInvoluteToothLoop | null {
  if (segments.length < 24) return null;

  const arcRadii: number[] = [];
  let c0x = 0;
  let c0y = 0;
  let hasCenter = false;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || typeof seg !== 'object') return null;
    if (seg.kind !== 'arc') continue;

    // Alternating arc / flank requirement: concentric tip and root arcs must be separated by flank segments
    const nextSeg = segments[(i + 1) % segments.length];
    if (nextSeg && nextSeg.kind === 'arc') return null;

    const start = seg.start;
    const center = seg.center;
    if (
      !Array.isArray(start) || start.length < 2
      || !Array.isArray(center) || center.length < 2
    ) {
      return null;
    }
    const sx = readFiniteDim(start[0], parameters);
    const sy = readFiniteDim(start[1], parameters);
    const cx = readFiniteDim(center[0], parameters);
    const cy = readFiniteDim(center[1], parameters);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      return null;
    }
    if (!hasCenter) {
      c0x = cx;
      c0y = cy;
      hasCenter = true;
    } else if (Math.hypot(cx - c0x, cy - c0y) > 1e-2) {
      return null;
    }

    const r = Math.hypot(sx - cx, sy - cy);
    if (!Number.isFinite(r) || r <= 1e-4) return null;
    arcRadii.push(r);
  }

  if (arcRadii.length < 12 || arcRadii.length % 2 !== 0) return null;
  const teeth = arcRadii.length / 2;
  if (teeth < 6 || teeth > 200) return null;

  let rMax = -Infinity;
  let rMin = Infinity;
  for (const r of arcRadii) {
    if (r > rMax) rMax = r;
    if (r < rMin) rMin = r;
  }
  const radialBand = rMax - rMin;
  if (!Number.isFinite(radialBand) || radialBand <= 1e-3) return null;

  const bandTol = 0.06 * radialBand;
  let prevIsMax: boolean | null = null;
  let firstIsMax: boolean | null = null;
  let maxCount = 0;

  for (const r of arcRadii) {
    const isMax = Math.abs(r - rMax) <= bandTol;
    const isMin = Math.abs(r - rMin) <= bandTol;
    if (!isMax && !isMin) return null;
    if (prevIsMax !== null && isMax === prevIsMax) return null;
    if (firstIsMax === null) firstIsMax = isMax;
    prevIsMax = isMax;
    if (isMax) maxCount++;
  }
  if (maxCount !== teeth || prevIsMax === firstIsMax) return null;

  return { teeth, rMin, rMax, c0x, c0y };
}

function extractOuterCircularRimRadius(
  skNode: Record<string, unknown>,
  parameters: Readonly<Record<string, number>> | null | undefined,
): number | null {
  if (skNode.profile === 'circle') {
    const r = readFiniteDim(skNode.radius, parameters);
    return Number.isFinite(r) && r > 1e-4 ? r : null;
  }
  if (skNode.profile === 'loop' && skNode.closed !== false && Array.isArray(skNode.segments)) {
    const segs = skNode.segments as readonly Record<string, unknown>[];
    if (segs.length === 0) return null;
    let c0x = 0;
    let c0y = 0;
    let r0 = 0;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (!seg || typeof seg !== 'object' || seg.kind !== 'arc') return null;
      const start = seg.start;
      const center = seg.center;
      if (!Array.isArray(start) || start.length < 2 || !Array.isArray(center) || center.length < 2) {
        return null;
      }
      const sx = readFiniteDim(start[0], parameters);
      const sy = readFiniteDim(start[1], parameters);
      const cx = readFiniteDim(center[0], parameters);
      const cy = readFiniteDim(center[1], parameters);
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
        return null;
      }
      const r = Math.hypot(sx - cx, sy - cy);
      if (!Number.isFinite(r) || r <= 1e-4) return null;
      if (i === 0) {
        c0x = cx;
        c0y = cy;
        r0 = r;
      } else if (Math.hypot(cx - c0x, cy - c0y) > 1e-2 || Math.abs(r - r0) > 1e-2) {
        return null;
      }
    }
    return r0;
  }
  return null;
}

function detectInvoluteGearBody(
  body: BodyResult,
  bodyIndex: number,
  targetAxis: 'x' | 'y' | 'z',
  doc: StudioDoc,
): DetectedInvoluteGearInfo | null {
  const traced = traceExtrudeSketchChain(body, doc);
  if (!traced) return null;
  const { extrudeNode, skNode, reverseTransforms, pureRigidChain } = traced;
  const params = doc.parameters;

  let internal = false;
  let teeth = 0;
  let mod = 0;
  let tipRadius = 0;
  let rootRadius = 0;
  let outerRadius = 0;
  let c0x = 0;
  let c0y = 0;

  if (skNode.profile === 'loop' && Array.isArray(skNode.segments)) {
    const extLoop = parseInvoluteToothLoop(skNode.segments as readonly Record<string, unknown>[], params);
    if (extLoop) {
      const Ra = extLoop.rMax;
      const Rf = extLoop.rMin;
      const candidateMod = (Ra - Rf) / 2.25;
      if (
        Number.isFinite(candidateMod)
        && candidateMod > 1e-3
        && Math.abs(Ra - (extLoop.teeth / 2 + 1) * candidateMod) <= 0.15 * candidateMod
      ) {
        internal = false;
        teeth = extLoop.teeth;
        mod = candidateMod;
        tipRadius = Ra;
        rootRadius = Rf;
        outerRadius = Ra;
        c0x = extLoop.c0x;
        c0y = extLoop.c0y;
      }
    }
  }

  if (mod <= 0 && Array.isArray(skNode.holes) && skNode.holes.length > 0) {
    const outerRimR = extractOuterCircularRimRadius(skNode, params);
    if (outerRimR !== null) {
      for (const rawHole of skNode.holes) {
        if (!Array.isArray(rawHole)) continue;
        const intLoop = parseInvoluteToothLoop(rawHole as readonly Record<string, unknown>[], params);
        if (!intLoop || intLoop.teeth < 12) continue;
        const rTipIn = intLoop.rMin;
        const rRootOut = intLoop.rMax;
        const candidateMod = (rRootOut - rTipIn) / 2.25;
        if (!Number.isFinite(candidateMod) || candidateMod <= 1e-3) continue;
        if (Math.abs(rTipIn - (intLoop.teeth / 2 - 1) * candidateMod) > 0.15 * candidateMod) continue;
        if (outerRimR <= rRootOut + 1e-3) continue;

        internal = true;
        teeth = intLoop.teeth;
        mod = candidateMod;
        tipRadius = rTipIn;
        rootRadius = rRootOut;
        outerRadius = outerRimR;
        c0x = intLoop.c0x;
        c0y = intLoop.c0y;
        break;
      }
    }
  }

  if (mod <= 0) return null;
  const pitchRadius = 0.5 * teeth * mod;

  const axisIdx = axisToIndex(targetAxis);
  const uAxis = ((axisIdx + 1) % 3) as 0 | 1 | 2;
  const vAxis = ((axisIdx + 2) % 3) as 0 | 1 | 2;
  const b = body.mesh.bounds;
  const uSpan = b.max[uAxis] - b.min[uAxis];
  const vSpan = b.max[vAxis] - b.min[vAxis];
  const expectedDiam = 2 * outerRadius;
  if (
    Math.abs(uSpan - expectedDiam) > 0.15 * expectedDiam
    || Math.abs(vSpan - expectedDiam) > 0.15 * expectedDiam
  ) {
    return null;
  }

  const boundsCenter: readonly [number, number, number] = [
    0.5 * (b.min[0] + b.max[0]),
    0.5 * (b.min[1] + b.max[1]),
    0.5 * (b.min[2] + b.max[2]),
  ];

  // Reconstruct exact analytical 3D shaft center from sketch plane + extrude mid-height + transform chain
  // so odd-tooth gears (where AABB is slightly asymmetric between tip and opposite valley) keep 0.0000 mm wobble.
  let center: readonly [number, number, number] = boundsCenter;
  if (pureRigidChain) {
    const planeObj = (skNode.plane ?? {}) as Record<string, unknown>;
    const origin = parseFiniteVec3(planeObj.origin, [0, 0, 0]);
    const normal = normalizeVec3(parseFiniteVec3(planeObj.normal, [0, 0, 1]));
    const xAxis = normalizeVec3(parseFiniteVec3(planeObj.xAxis, [1, 0, 0]));
    const yAxis = normalizeVec3(crossVec3(normal, xAxis));
    const rawHeight = readFiniteDim(extrudeNode.height ?? extrudeNode.depth ?? 0, params);
    const height = Number.isFinite(rawHeight) ? rawHeight : 0;
    const zMidLocal = extrudeNode.symmetric === true ? 0 : 0.5 * height;

    let pt: readonly [number, number, number] = [
      origin[0] + c0x * xAxis[0] + c0y * yAxis[0] + zMidLocal * normal[0],
      origin[1] + c0x * xAxis[1] + c0y * yAxis[1] + zMidLocal * normal[1],
      origin[2] + c0x * xAxis[2] + c0y * yAxis[2] + zMidLocal * normal[2],
    ];
    let worldNormal = normal;

    for (let ti = reverseTransforms.length - 1; ti >= 0; ti--) {
      const step = reverseTransforms[ti];
      if (step.kind === 'translate') {
        pt = [pt[0] + step.offset[0], pt[1] + step.offset[1], pt[2] + step.offset[2]];
      } else {
        pt = rotatePointAroundPivot(pt, step.axis, step.angle, step.pivot);
        worldNormal = rotatePointAroundPivot(worldNormal, step.axis, step.angle, [0, 0, 0]);
      }
    }

    if (Math.abs(worldNormal[axisIdx]) < 0.96) {
      return null;
    }
    if (
      Math.hypot(pt[0] - boundsCenter[0], pt[1] - boundsCenter[1], pt[2] - boundsCenter[2])
      <= 0.35 * outerRadius
    ) {
      center = pt;
    }
  }

  const axialMin = b.min[axisIdx];
  const axialMax = b.max[axisIdx];
  const faceWidth = Math.max(1e-3, axialMax - axialMin);

  return {
    bodyIndex,
    internal,
    teeth,
    mod,
    pitchRadius,
    tipRadius,
    rootRadius,
    outerRadius,
    center,
    axialMin,
    axialMax,
    faceWidth,
    partPrefix: extractBodyPartPrefix(body, doc),
  };
}

function detectInvoluteRackBody(
  body: BodyResult,
  bodyIndex: number,
  doc: StudioDoc,
): DetectedInvoluteRackInfo | null {
  const traced = traceExtrudeSketchChain(body, doc);
  if (!traced || !traced.pureRigidChain) return null;
  const { extrudeNode, skNode, reverseTransforms } = traced;
  const params = doc.parameters;

  if (skNode.closed === false) return null;
  if (skNode.profile !== 'polygon' && skNode.profile !== 'loop') return null;

  const rawPts: [number, number][] = [];
  const rawIsLine: boolean[] = [];

  if (skNode.profile === 'polygon') {
    if (!Array.isArray(skNode.points)) return null;
    for (const pt of skNode.points) {
      if (!Array.isArray(pt) || pt.length < 2) return null;
      const x = readFiniteDim(pt[0], params);
      const y = readFiniteDim(pt[1], params);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      rawPts.push([x, y]);
      rawIsLine.push(true);
    }
  } else {
    if (!Array.isArray(skNode.segments)) return null;
    const segs = skNode.segments as readonly Record<string, unknown>[];
    if (parseInvoluteToothLoop(segs, params) !== null) return null;
    if (extractOuterCircularRimRadius(skNode, params) !== null) return null;
    for (const seg of segs) {
      if (!seg || typeof seg !== 'object' || !Array.isArray(seg.start) || seg.start.length < 2) {
        return null;
      }
      const x = readFiniteDim(seg.start[0], params);
      const y = readFiniteDim(seg.start[1], params);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      rawPts.push([x, y]);
      rawIsLine.push(seg.kind === 'line');
    }
  }

  const pts: [number, number][] = [];
  const edgeIsLine: boolean[] = [];
  for (let i = 0; i < rawPts.length; i++) {
    const cur = rawPts[i];
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) <= 1e-6) {
        continue;
      }
    }
    pts.push(cur);
    edgeIsLine.push(rawIsLine[i]);
  }
  if (
    pts.length >= 2
    && Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) <= 1e-6
  ) {
    pts.pop();
    edgeIsLine.pop();
  }

  const m = pts.length;
  if (m < 16) return null;

  // Collect deduplicated candidate outward tooth normals from straight polygon edges
  const candidateNormals: [number, number][] = [];
  const seenNormalKeys = new Set<string>();
  for (let i = 0; i < m; i++) {
    if (!edgeIsLine[i]) continue;
    const a = pts[i];
    const b = pts[(i + 1) % m];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len <= 1e-4) continue;
    const ux = dx / len;
    const uy = dy / len;
    for (const [nx, ny] of [[-uy, ux], [uy, -ux]] as const) {
      const key = `${Math.round(nx * 1000)},${Math.round(ny * 1000)}`;
      if (!seenNormalKeys.has(key)) {
        seenNormalKeys.add(key);
        candidateNormals.push([nx, ny]);
      }
    }
  }

  const hArr = new Float64Array(m);
  const sArr = new Float64Array(m);

  let matchedMod = 0;
  let matchedTeeth = 0;
  let matchedPitch = 0;
  let matchedPitch2D: [number, number] = [0, 0];
  let matchedNormal2D: [number, number] = [0, 1];
  let matchedTravel2D: [number, number] = [1, 0];

  for (const [nx, ny] of candidateNormals) {
    const tx = -ny;
    const ty = nx;

    let hMax = -Infinity;
    let hMin = Infinity;
    for (let i = 0; i < m; i++) {
      const h = nx * pts[i][0] + ny * pts[i][1];
      const s = tx * pts[i][0] + ty * pts[i][1];
      hArr[i] = h;
      sArr[i] = s;
      if (h > hMax) hMax = h;
      if (h < hMin) hMin = h;
    }

    const totalH = hMax - hMin;
    if (!Number.isFinite(totalH) || totalH <= 1e-3) continue;
    const topTol = Math.max(1e-3, 1e-3 * totalH);

    // Find a non-top vertex so cyclic crest runs never split across index 0
    let startAnchor = -1;
    for (let i = 0; i < m; i++) {
      if (hMax - hArr[i] > topTol) {
        startAnchor = i;
        break;
      }
    }
    if (startAnchor < 0) continue;

    interface CrestRun {
      readonly firstIdx: number;
      readonly lastIdx: number;
      readonly sMin: number;
      readonly sMax: number;
      readonly sMid: number;
      readonly width: number;
    }

    const runs: CrestRun[] = [];
    let step = 1;
    let validCrests = true;
    while (step < m) {
      const idx = (startAnchor + step) % m;
      if (hMax - hArr[idx] > topTol) {
        step++;
        continue;
      }
      const runIndices: number[] = [idx];
      let sMin = sArr[idx];
      let sMax = sArr[idx];
      while (step + 1 < m) {
        const prevIdx = runIndices[runIndices.length - 1];
        const nextIdx = (startAnchor + step + 1) % m;
        if (hMax - hArr[nextIdx] > topTol) break;
        if (!edgeIsLine[prevIdx]) {
          validCrests = false;
          break;
        }
        runIndices.push(nextIdx);
        if (sArr[nextIdx] < sMin) sMin = sArr[nextIdx];
        if (sArr[nextIdx] > sMax) sMax = sArr[nextIdx];
        step++;
      }
      if (!validCrests) break;
      const width = sMax - sMin;
      if (runIndices.length >= 2 && width > 1e-3) {
        runs.push({
          firstIdx: runIndices[0],
          lastIdx: runIndices[runIndices.length - 1],
          sMin,
          sMax,
          sMid: 0.5 * (sMin + sMax),
          width,
        });
      }
      step++;
    }

    if (!validCrests || runs.length < 4) continue;
    const nTeeth = runs.length;

    // Determine monotonic cyclic order of crests from minimum sMid to maximum sMid
    let idxMinS = 0;
    for (let i = 1; i < nTeeth; i++) {
      if (runs[i].sMid < runs[idxMinS].sMid) idxMinS = i;
    }

    let cycDir: 1 | -1 | 0 = 0;
    let incOk = true;
    let decOk = true;
    for (let k = 0; k < nTeeth - 1; k++) {
      const aInc = runs[(idxMinS + k) % nTeeth];
      const bInc = runs[(idxMinS + k + 1) % nTeeth];
      if (bInc.sMid <= aInc.sMid) incOk = false;

      const aDec = runs[(idxMinS - k + nTeeth) % nTeeth];
      const bDec = runs[(idxMinS - k - 1 + 2 * nTeeth) % nTeeth];
      if (bDec.sMid <= aDec.sMid) decOk = false;
    }
    if (incOk) cycDir = 1;
    else if (decOk) cycDir = -1;
    if (cycDir === 0) continue;

    const ordered: CrestRun[] = [];
    for (let k = 0; k < nTeeth; k++) {
      ordered.push(runs[(idxMinS + cycDir * k + 2 * nTeeth) % nTeeth]);
    }

    const pitch = (ordered[nTeeth - 1].sMid - ordered[0].sMid) / (nTeeth - 1);
    const mod = pitch / Math.PI;
    if (!Number.isFinite(mod) || mod < 0.05) continue;

    let uniformPitchAndWidth = true;
    let widthSum = 0;
    for (const c of ordered) widthSum += c.width;
    const meanWidth = widthSum / nTeeth;
    if (meanWidth < 0.06 * pitch || meanWidth > 0.80 * pitch) continue;

    for (let k = 0; k < nTeeth; k++) {
      if (Math.abs(ordered[k].width - meanWidth) > 0.12 * pitch) {
        uniformPitchAndWidth = false;
        break;
      }
      if (k < nTeeth - 1) {
        const pk = ordered[k + 1].sMid - ordered[k].sMid;
        if (Math.abs(pk - pitch) > 0.06 * pitch) {
          uniformPitchAndWidth = false;
          break;
        }
      }
    }
    if (!uniformPitchAndWidth) continue;

    // Inspect each of the (nTeeth - 1) inter-tooth valleys along the cyclic boundary
    let minRootH = Infinity;
    let depthSum = 0;
    let valleysValid = true;

    for (let k = 0; k < nTeeth - 1; k++) {
      const cA = ordered[k];
      const cB = ordered[k + 1];
      let vIdx = cycDir === 1 ? (cA.lastIdx + 1) % m : (cB.lastIdx + 1) % m;
      const stopIdx = cycDir === 1 ? cB.firstIdx : cA.firstIdx;

      let valleyMinH = Infinity;
      let valleyCount = 0;
      let guard = 0;
      while (vIdx !== stopIdx && guard < m) {
        if (hArr[vIdx] < valleyMinH) valleyMinH = hArr[vIdx];
        valleyCount++;
        vIdx = (vIdx + 1) % m;
        guard++;
      }
      if (valleyCount === 0 || !Number.isFinite(valleyMinH)) {
        valleysValid = false;
        break;
      }
      const toothDepth = hMax - valleyMinH;
      if (Math.abs(toothDepth - 2.25 * mod) > 0.28 * mod) {
        valleysValid = false;
        break;
      }
      if (valleyMinH < minRootH) minRootH = valleyMinH;
      depthSum += toothDepth;
    }
    if (!valleysValid) continue;

    const meanDepth = depthSum / (nTeeth - 1);
    if (Math.abs(meanDepth - 2.25 * mod) > 0.22 * mod) continue;

    // Solid backing bar must extend strictly below the tooth roots on the -normal side
    if (hMin >= minRootH - 0.05 * mod) continue;

    const sCenter = 0.5 * (ordered[0].sMid + ordered[nTeeth - 1].sMid);
    const hPitch = hMax - mod;
    matchedMod = mod;
    matchedTeeth = nTeeth;
    matchedPitch = pitch;
    matchedPitch2D = [sCenter * tx + hPitch * nx, sCenter * ty + hPitch * ny];
    matchedNormal2D = [nx, ny];
    matchedTravel2D = [tx, ty];
    break;
  }

  if (matchedMod <= 0 || matchedTeeth < 4) return null;

  const planeObj = (skNode.plane ?? {}) as Record<string, unknown>;
  const origin = parseFiniteVec3(planeObj.origin, [0, 0, 0]);
  const normal = normalizeVec3(parseFiniteVec3(planeObj.normal, [0, 0, 1]));
  const xAxis = normalizeVec3(parseFiniteVec3(planeObj.xAxis, [1, 0, 0]));
  const yAxis = normalizeVec3(crossVec3(normal, xAxis));
  const rawHeight = readFiniteDim(extrudeNode.height ?? extrudeNode.depth ?? 0, params);
  const height = Number.isFinite(rawHeight) ? rawHeight : 0;
  const zMidLocal = extrudeNode.symmetric === true ? 0 : 0.5 * height;

  let pitchLinePoint: readonly [number, number, number] = [
    origin[0] + matchedPitch2D[0] * xAxis[0] + matchedPitch2D[1] * yAxis[0] + zMidLocal * normal[0],
    origin[1] + matchedPitch2D[0] * xAxis[1] + matchedPitch2D[1] * yAxis[1] + zMidLocal * normal[1],
    origin[2] + matchedPitch2D[0] * xAxis[2] + matchedPitch2D[1] * yAxis[2] + zMidLocal * normal[2],
  ];
  let outwardToothNormal: readonly [number, number, number] = [
    matchedNormal2D[0] * xAxis[0] + matchedNormal2D[1] * yAxis[0],
    matchedNormal2D[0] * xAxis[1] + matchedNormal2D[1] * yAxis[1],
    matchedNormal2D[0] * xAxis[2] + matchedNormal2D[1] * yAxis[2],
  ];
  let travelDir: readonly [number, number, number] = [
    matchedTravel2D[0] * xAxis[0] + matchedTravel2D[1] * yAxis[0],
    matchedTravel2D[0] * xAxis[1] + matchedTravel2D[1] * yAxis[1],
    matchedTravel2D[0] * xAxis[2] + matchedTravel2D[1] * yAxis[2],
  ];
  let worldExtrudeAxis = normal;

  for (let ti = reverseTransforms.length - 1; ti >= 0; ti--) {
    const step = reverseTransforms[ti];
    if (step.kind === 'translate') {
      pitchLinePoint = [
        pitchLinePoint[0] + step.offset[0],
        pitchLinePoint[1] + step.offset[1],
        pitchLinePoint[2] + step.offset[2],
      ];
    } else {
      pitchLinePoint = rotatePointAroundPivot(pitchLinePoint, step.axis, step.angle, step.pivot);
      outwardToothNormal = rotatePointAroundPivot(outwardToothNormal, step.axis, step.angle, [0, 0, 0]);
      travelDir = rotatePointAroundPivot(travelDir, step.axis, step.angle, [0, 0, 0]);
      worldExtrudeAxis = rotatePointAroundPivot(worldExtrudeAxis, step.axis, step.angle, [0, 0, 0]);
    }
  }

  outwardToothNormal = normalizeVec3(outwardToothNormal);
  travelDir = normalizeVec3(travelDir);
  worldExtrudeAxis = normalizeVec3(worldExtrudeAxis);

  let extrudeAxis: 'x' | 'y' | 'z' | null = null;
  if (Math.abs(worldExtrudeAxis[0]) >= 0.96) extrudeAxis = 'x';
  else if (Math.abs(worldExtrudeAxis[1]) >= 0.96) extrudeAxis = 'y';
  else if (Math.abs(worldExtrudeAxis[2]) >= 0.96) extrudeAxis = 'z';
  if (!extrudeAxis) return null;

  const b = body.mesh.bounds;
  const boundMargin = 2 * matchedMod + 1;
  if (
    pitchLinePoint[0] < b.min[0] - boundMargin || pitchLinePoint[0] > b.max[0] + boundMargin
    || pitchLinePoint[1] < b.min[1] - boundMargin || pitchLinePoint[1] > b.max[1] + boundMargin
    || pitchLinePoint[2] < b.min[2] - boundMargin || pitchLinePoint[2] > b.max[2] + boundMargin
  ) {
    return null;
  }

  const axisIdx = axisToIndex(extrudeAxis);
  const axialMin = b.min[axisIdx];
  const axialMax = b.max[axisIdx];
  const faceWidth = Math.max(1e-3, axialMax - axialMin);

  return {
    bodyIndex,
    mod: matchedMod,
    pitchLinePoint,
    outwardToothNormal,
    travelDir,
    extrudeAxis,
    halfLength: 0.5 * matchedTeeth * matchedPitch,
    axialMin,
    axialMax,
    faceWidth,
    partPrefix: extractBodyPartPrefix(body, doc),
  };
}

interface SolvedCoupledMateKinematics {
  readonly coupledGearFollowers: readonly CoupledGearFollowerSpec[];
  readonly coupledLinearFollowers: readonly CoupledLinearFollowerSpec[];
}

function solveCoupledMateKinematics(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): SolvedCoupledMateKinematics {
  if (
    (mate.kind !== 'revolute' && mate.kind !== 'cylindrical' && mate.kind !== 'slider')
    || partBIndices.length === 0
    || bodies.length < 2
  ) {
    return { coupledGearFollowers: [], coupledLinearFollowers: [] };
  }

  const boundsB = unionBoundsForIndices(bodies, partBIndices);
  if (!boundsB) return { coupledGearFollowers: [], coupledLinearFollowers: [] };

  const partBSet = new Set(partBIndices);
  const partASet = new Set<number>();
  for (let i = 0; i < bodies.length; i++) {
    if (!partBSet.has(i) && bodyMatchesPartName(bodies[i], mate.partA, doc)) {
      partASet.add(i);
    }
  }

  const racksByIndex = new Map<number, DetectedInvoluteRackInfo>();
  for (let i = 0; i < bodies.length; i++) {
    const rack = detectInvoluteRackBody(bodies[i], i, doc);
    if (rack) {
      racksByIndex.set(i, rack);
    }
  }

  let gearAxis: 'x' | 'y' | 'z' | null = null;
  const drivingRacks: DetectedInvoluteRackInfo[] = [];

  if (mate.kind === 'slider') {
    const sliderVec = axisToUnitVec3(mate.axis ?? 'z');
    for (const idx of partBIndices) {
      const rack = racksByIndex.get(idx);
      if (!rack) continue;
      if (Math.abs(dotVec3(sliderVec, rack.travelDir)) < 0.96) continue;
      if (!gearAxis) gearAxis = rack.extrudeAxis;
      if (rack.extrudeAxis === gearAxis) {
        drivingRacks.push(rack);
      }
    }
    if (!gearAxis || drivingRacks.length === 0) {
      return { coupledGearFollowers: [], coupledLinearFollowers: [] };
    }
  } else {
    gearAxis = mate.axis ?? 'z';
  }

  const gearAxisIdx = axisToIndex(gearAxis);
  const uAxis = ((gearAxisIdx + 1) % 3) as 0 | 1 | 2;
  const vAxis = ((gearAxisIdx + 2) % 3) as 0 | 1 | 2;
  const gearAxisVec = axisToUnitVec3(gearAxis);

  const detectedByIndex = new Map<number, DetectedInvoluteGearInfo>();
  for (let i = 0; i < bodies.length; i++) {
    const info = detectInvoluteGearBody(bodies[i], i, gearAxis, doc);
    if (info) {
      detectedByIndex.set(i, info);
    }
  }

  const queue: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const activeGears: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const visitedGears = new Set<number>();
  const followersByBody = new Map<number, CoupledGearFollowerSpec>();
  const knownPartRatios = new Map<string, { readonly ratio: number; readonly gear?: DetectedInvoluteGearInfo }>();

  const recordFollowerPart = (
    primaryBodyIndex: number,
    ratio: number,
    pivot: readonly [number, number, number],
    partPrefix: string | null,
    gearInfo?: DetectedInvoluteGearInfo,
  ) => {
    followersByBody.set(primaryBodyIndex, {
      bodyIndex: primaryBodyIndex,
      ratio,
      pivot,
      axis: gearAxis!,
    });
    if (gearInfo) {
      activeGears.push({ gear: gearInfo, ratio });
    }
    if (partPrefix && partPrefix !== mate.partA && partPrefix !== mate.partB) {
      if (!knownPartRatios.has(partPrefix)) {
        knownPartRatios.set(partPrefix, { ratio, gear: gearInfo });
      }
      for (let j = 0; j < bodies.length; j++) {
        if (partBSet.has(j) || partASet.has(j) || followersByBody.has(j)) continue;
        if (bodies[j].mesh.indices.length === 0) continue;
        if (extractBodyPartPrefix(bodies[j], doc) !== partPrefix) continue;
        const siblingGear = detectedByIndex.get(j);
        if (siblingGear) {
          const d2 = Math.hypot(siblingGear.center[uAxis] - pivot[uAxis], siblingGear.center[vAxis] - pivot[vAxis]);
          if (d2 > Math.max(0.5, 0.15 * siblingGear.mod)) {
            continue;
          }
          followersByBody.set(j, { bodyIndex: j, ratio, pivot, axis: gearAxis! });
          if (!visitedGears.has(j)) {
            visitedGears.add(j);
            queue.push({ gear: siblingGear, ratio });
            activeGears.push({ gear: siblingGear, ratio });
          }
        } else {
          followersByBody.set(j, { bodyIndex: j, ratio, pivot, axis: gearAxis! });
        }
      }
    }
  };

  if (mate.kind === 'slider') {
    const sliderVec = axisToUnitVec3(mate.axis ?? 'z');
    for (const rack of drivingRacks) {
      const contactVelUnit = crossVec3(rack.outwardToothNormal, gearAxisVec);
      for (const g of detectedByIndex.values()) {
        if (g.internal || visitedGears.has(g.bodyIndex) || partBSet.has(g.bodyIndex) || partASet.has(g.bodyIndex)) {
          continue;
        }
        if (Math.abs(rack.mod - g.mod) > 0.08 * g.mod) continue;
        const axialOverlap = Math.min(rack.axialMax, g.axialMax) - Math.max(rack.axialMin, g.axialMin);
        if (axialOverlap < 0.2 * Math.min(rack.faceWidth, g.faceWidth)) continue;

        const rel = subVec3(g.center, rack.pitchLinePoint);
        const perpDist = dotVec3(rel, rack.outwardToothNormal);
        if (Math.abs(perpDist - g.pitchRadius) > 0.35 * g.mod) continue;
        const alongDist = Math.abs(dotVec3(rel, rack.travelDir));
        if (alongDist > rack.halfLength + g.pitchRadius + rack.mod) continue;

        const ratioG = (dotVec3(sliderVec, contactVelUnit) / g.pitchRadius) * (180 / Math.PI);
        if (Math.abs(ratioG) <= 1e-9) continue;

        visitedGears.add(g.bodyIndex);
        recordFollowerPart(g.bodyIndex, ratioG, g.center, g.partPrefix, g);
        queue.push({ gear: g, ratio: ratioG });
      }
    }
  } else {
    const matePivot: readonly [number, number, number] = mate.at ?? [
      0.5 * (boundsB.min[0] + boundsB.max[0]),
      0.5 * (boundsB.min[1] + boundsB.max[1]),
      0.5 * (boundsB.min[2] + boundsB.max[2]),
    ];

    for (const idx of partBIndices) {
      visitedGears.add(idx);
      const g = detectedByIndex.get(idx);
      if (!g) continue;
      const pivotDist2D = Math.hypot(g.center[uAxis] - matePivot[uAxis], g.center[vAxis] - matePivot[vAxis]);
      if (pivotDist2D <= Math.max(0.5, 0.15 * g.mod)) {
        queue.push({ gear: g, ratio: 1 });
        activeGears.push({ gear: g, ratio: 1 });
        knownPartRatios.set(mate.partB, { ratio: 1, gear: g });
        if (g.partPrefix) {
          knownPartRatios.set(g.partPrefix, { ratio: 1, gear: g });
        }
      }
    }
    if (!knownPartRatios.has(mate.partB)) {
      knownPartRatios.set(mate.partB, { ratio: 1 });
    }
  }

  const explicitGearMates = (allMates ?? []).filter(
    m => (m.kind as string) === 'gear' && (m.axis ?? 'z') === gearAxis,
  );

  let progressed = true;
  while (queue.length > 0 || progressed) {
    while (queue.length > 0) {
      const { gear: a, ratio: ratioA } = queue.shift()!;
      for (const b of detectedByIndex.values()) {
        if (visitedGears.has(b.bodyIndex) || partBSet.has(b.bodyIndex) || partASet.has(b.bodyIndex)) {
          continue;
        }
        if (Math.abs(a.mod - b.mod) > 0.05 * Math.max(1, a.mod)) continue;
        const axialOverlap = Math.min(a.axialMax, b.axialMax) - Math.max(a.axialMin, b.axialMin);
        if (axialOverlap < 0.2 * Math.min(a.faceWidth, b.faceWidth)) continue;

        const dist2D = Math.hypot(
          a.center[uAxis] - b.center[uAxis],
          a.center[vAxis] - b.center[vAxis],
        );

        let ratioB: number;
        if (!a.internal && !b.internal) {
          if (Math.abs(dist2D - (a.pitchRadius + b.pitchRadius)) > 0.28 * a.mod) continue;
          ratioB = -ratioA * (a.teeth / b.teeth);
        } else if (a.internal !== b.internal) {
          const ring = a.internal ? a : b;
          const ext = a.internal ? b : a;
          if (ring.teeth <= ext.teeth + 2) continue;
          if (Math.abs(dist2D - Math.abs(a.pitchRadius - b.pitchRadius)) > 0.28 * a.mod) continue;
          ratioB = ratioA * (a.teeth / b.teeth);
        } else {
          continue;
        }

        visitedGears.add(b.bodyIndex);
        recordFollowerPart(b.bodyIndex, ratioB, b.center, b.partPrefix, b);
        queue.push({ gear: b, ratio: ratioB });
      }
    }

    progressed = false;
    for (const gm of explicitGearMates) {
      const knownA = knownPartRatios.get(gm.partA);
      const knownB = knownPartRatios.get(gm.partB);
      if ((knownA && knownB) || (!knownA && !knownB)) continue;

      const forward = Boolean(knownA);
      const srcInfo = (forward ? knownA : knownB)!;
      const targetPart = forward ? gm.partB : gm.partA;
      if (targetPart === mate.partA || targetPart === mate.partB) continue;

      const targetIndices: number[] = [];
      for (let j = 0; j < bodies.length; j++) {
        if (partBSet.has(j) || partASet.has(j) || followersByBody.has(j)) continue;
        if (bodies[j].mesh.indices.length === 0) continue;
        if (bodyMatchesPartName(bodies[j], targetPart, doc)) {
          targetIndices.push(j);
        }
      }
      if (targetIndices.length === 0) continue;

      const targetGear = targetIndices
        .map(idx => detectedByIndex.get(idx))
        .find((g): g is DetectedInvoluteGearInfo => Boolean(g));
      const rawExplicitRatio = (gm as unknown as { readonly ratio?: number }).ratio;
      let ratioTarget: number;
      if (typeof rawExplicitRatio === 'number' && Number.isFinite(rawExplicitRatio) && Math.abs(rawExplicitRatio) > 1e-6) {
        ratioTarget = forward ? srcInfo.ratio * rawExplicitRatio : srcInfo.ratio / rawExplicitRatio;
      } else if (srcInfo.gear && targetGear) {
        const sign = srcInfo.gear.internal !== targetGear.internal ? 1 : -1;
        ratioTarget = sign * srcInfo.ratio * (srcInfo.gear.teeth / targetGear.teeth);
      } else {
        ratioTarget = -srcInfo.ratio;
      }

      const tb = unionBoundsForIndices(bodies, targetIndices)!;
      const pivot: readonly [number, number, number] = gm.at ?? targetGear?.center ?? [
        0.5 * (tb.min[0] + tb.max[0]),
        0.5 * (tb.min[1] + tb.max[1]),
        0.5 * (tb.min[2] + tb.max[2]),
      ];

      knownPartRatios.set(targetPart, { ratio: ratioTarget, gear: targetGear });
      for (const idx of targetIndices) {
        const g = detectedByIndex.get(idx);
        recordFollowerPart(idx, ratioTarget, g?.center ?? pivot, g?.partPrefix ?? targetPart, g);
        if (g && !visitedGears.has(idx)) {
          visitedGears.add(idx);
          queue.push({ gear: g, ratio: ratioTarget });
        }
      }
      progressed = true;
    }
  }

  // Propagate rotational external gear motion -> linear involute rack translation
  const linearFollowersByBody = new Map<number, CoupledLinearFollowerSpec>();
  for (const { gear: g, ratio: ratioG } of activeGears) {
    if (g.internal) continue;
    for (const rack of racksByIndex.values()) {
      if (
        rack.extrudeAxis !== gearAxis
        || partBSet.has(rack.bodyIndex)
        || partASet.has(rack.bodyIndex)
        || followersByBody.has(rack.bodyIndex)
        || linearFollowersByBody.has(rack.bodyIndex)
      ) {
        continue;
      }
      if (Math.abs(rack.mod - g.mod) > 0.08 * g.mod) continue;
      const axialOverlap = Math.min(rack.axialMax, g.axialMax) - Math.max(rack.axialMin, g.axialMin);
      if (axialOverlap < 0.2 * Math.min(rack.faceWidth, g.faceWidth)) continue;

      const rel = subVec3(g.center, rack.pitchLinePoint);
      const perpDist = dotVec3(rel, rack.outwardToothNormal);
      if (Math.abs(perpDist - g.pitchRadius) > 0.35 * g.mod) continue;
      const alongDist = Math.abs(dotVec3(rel, rack.travelDir));
      if (alongDist > rack.halfLength + g.pitchRadius + rack.mod) continue;

      // v_contact = A x (-Rp * outwardToothNormal) = -Rp * (A x outwardToothNormal), projected onto rack.travelDir
      const vPerRad = scaleVec3(crossVec3(gearAxisVec, rack.outwardToothNormal), -g.pitchRadius);
      const tangentScalar = dotVec3(vPerRad, rack.travelDir);
      if (Math.abs(tangentScalar) <= 1e-9) continue;

      const offsetPerDeg = scaleVec3(
        rack.travelDir,
        (Math.PI / 180) * ratioG * tangentScalar,
      );
      linearFollowersByBody.set(rack.bodyIndex, {
        bodyIndex: rack.bodyIndex,
        offsetPerDeg,
      });

      if (rack.partPrefix && rack.partPrefix !== mate.partA && rack.partPrefix !== mate.partB) {
        for (let j = 0; j < bodies.length; j++) {
          if (
            partBSet.has(j)
            || partASet.has(j)
            || followersByBody.has(j)
            || linearFollowersByBody.has(j)
            || bodies[j].mesh.indices.length === 0
          ) {
            continue;
          }
          if (extractBodyPartPrefix(bodies[j], doc) !== rack.partPrefix) continue;
          linearFollowersByBody.set(j, { bodyIndex: j, offsetPerDeg });
        }
      }
    }
  }

  return {
    coupledGearFollowers: [...followersByBody.values()],
    coupledLinearFollowers: [...linearFollowersByBody.values()],
  };
}

/**
 * Detects coupled involute spur & internal ring gear followers (plus rack-driven pinions
 * and explicit `kind === 'gear'` mates), propagating signed meshing ratios via BFS.
 */
export function findCoupledGearFollowers(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): readonly CoupledGearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates).coupledGearFollowers;
}

/**
 * Detects linear involute rack followers coupled to rotating pinion gears.
 */
export function findCoupledLinearFollowers(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): readonly CoupledLinearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates).coupledLinearFollowers;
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
    const { coupledGearFollowers, coupledLinearFollowers } = solveCoupledMateKinematics(
      mate,
      partBIndices,
      bodies,
      doc,
      mates,
    );
    const coupledSet = new Set<number>([
      ...coupledGearFollowers.map(f => f.bodyIndex),
      ...coupledLinearFollowers.map(f => f.bodyIndex),
    ]);
    const partBSet = new Set(partBIndices);

    const staticIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (partBSet.has(i) || elasticSet.has(i) || coupledSet.has(i)) continue;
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
