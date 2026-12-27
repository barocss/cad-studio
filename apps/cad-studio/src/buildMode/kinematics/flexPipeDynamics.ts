import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { solveFlexPipeCenterline, type BarocadFlexPipeSpec } from '../barocadCompiler';
import { bodyMatchesPartName } from './elasticSpringCoupling';

const RADIAL_SEGMENTS = 14;
const CENTERLINE_SAMPLES = 28;

export interface FlexPipeDynamicDiagnostic {
  readonly id: string;
  readonly arcLengthMm: number;
  readonly chordLengthMm: number;
  readonly minBendRadiusMm: number;
  readonly outerRadiusMm: number;
  readonly kinked: boolean;
  readonly anchorA: readonly [number, number, number];
  readonly anchorB: readonly [number, number, number];
}

export interface FlexPipeDynamicsResult {
  readonly bodyOverrides: Map<number, BodyResult> | null;
  readonly diagnostics: readonly FlexPipeDynamicDiagnostic[];
}

export function isBodyFlexPipe(
  body: BodyResult,
  doc: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[],
): boolean {
  if (flexPipes.length === 0) return false;
  const label = doc.bodies?.[body.key]?.name ?? body.key;
  for (const fp of flexPipes) {
    if (label === fp.id || body.key === fp.id) return true;
  }
  return false;
}

export function collectFlexPipeBodyIndices(
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[] = [],
): Set<number> {
  const result = new Set<number>();
  if (flexPipes.length === 0) return result;
  for (let i = 0; i < bodies.length; i++) {
    if (isBodyFlexPipe(bodies[i], doc, flexPipes)) {
      result.add(i);
    }
  }
  return result;
}

function transformPoint(
  pt: readonly [number, number, number],
  m: Float64Array | undefined,
): [number, number, number] {
  if (!m) return [pt[0], pt[1], pt[2]];
  return [
    m[0] * pt[0] + m[4] * pt[1] + m[8] * pt[2] + m[12],
    m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13],
    m[2] * pt[0] + m[6] * pt[1] + m[10] * pt[2] + m[14],
  ];
}

function transformVector(
  v: readonly [number, number, number],
  m: Float64Array | undefined,
): [number, number, number] {
  const x = m ? m[0] * v[0] + m[4] * v[1] + m[8] * v[2] : v[0];
  const y = m ? m[1] * v[0] + m[5] * v[1] + m[9] * v[2] : v[1];
  const z = m ? m[2] * v[0] + m[6] * v[1] + m[10] * v[2] : v[2];
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 1];
  return [x / len, y / len, z / len];
}

function findPartTransform(
  partName: string | undefined,
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  bodyTransforms: ReadonlyMap<number, Float64Array> | null,
): Float64Array | undefined {
  if (!partName || !bodyTransforms || bodyTransforms.size === 0) return undefined;
  for (let i = 0; i < bodies.length; i++) {
    if (!bodyMatchesPartName(bodies[i], partName, doc)) continue;
    const mat = bodyTransforms.get(i);
    if (mat) return mat;
  }
  return undefined;
}

function cross(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v: readonly [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Sweeps a closed, watertight circular tube mesh along a sampled 3D centerline
 * using twist-free parallel-transport (Bishop) frames.
 */
function buildSweptTubeMesh(
  points: readonly (readonly [number, number, number])[],
  tangents: readonly (readonly [number, number, number])[],
  radius: number,
  radialSegments = RADIAL_SEGMENTS,
): BodyResult['mesh'] {
  const rings = points.length;
  const sideVertCount = rings * radialSegments;
  const capVertCount = 2 * (1 + radialSegments);
  const totalVerts = sideVertCount + capVertCount;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  const sideTris = (rings - 1) * radialSegments * 2;
  const capTris = 2 * radialSegments;
  const indices = new Uint32Array((sideTris + capTris) * 3);

  const t0 = normalize(tangents[0] ?? [0, 0, 1]);
  const ref: [number, number, number] = Math.abs(t0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let nVec = normalize(cross(t0, ref));
  let bVec = normalize(cross(t0, nVec));
  let prevT = t0;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const pushVert = (vi: number, x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    const o = vi * 3;
    positions[o] = x;
    positions[o + 1] = y;
    positions[o + 2] = z;
    normals[o] = nx;
    normals[o + 1] = ny;
    normals[o + 2] = nz;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  };

  for (let ri = 0; ri < rings; ri++) {
    const p = points[ri]!;
    const t = normalize(tangents[ri] ?? prevT);
    if (ri > 0) {
      const axis = cross(prevT, t);
      const sinLen = Math.hypot(axis[0], axis[1], axis[2]);
      if (sinLen > 1e-8) {
        const k = [axis[0] / sinLen, axis[1] / sinLen, axis[2] / sinLen] as const;
        const cosA = Math.max(-1, Math.min(1, prevT[0] * t[0] + prevT[1] * t[1] + prevT[2] * t[2]));
        const kDotN = k[0] * nVec[0] + k[1] * nVec[1] + k[2] * nVec[2];
        const kCrossN = cross(k, nVec);
        nVec = normalize([
          nVec[0] * cosA + kCrossN[0] * sinLen + k[0] * kDotN * (1 - cosA),
          nVec[1] * cosA + kCrossN[1] * sinLen + k[1] * kDotN * (1 - cosA),
          nVec[2] * cosA + kCrossN[2] * sinLen + k[2] * kDotN * (1 - cosA),
        ]);
      }
      bVec = normalize(cross(t, nVec));
    }
    prevT = t;

    for (let si = 0; si < radialSegments; si++) {
      const theta = (si / radialSegments) * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const nx = nVec[0] * c + bVec[0] * s;
      const ny = nVec[1] * c + bVec[1] * s;
      const nz = nVec[2] * c + bVec[2] * s;
      pushVert(
        ri * radialSegments + si,
        p[0] + nx * radius,
        p[1] + ny * radius,
        p[2] + nz * radius,
        nx,
        ny,
        nz,
      );
    }
  }

  let idx = 0;
  for (let ri = 0; ri < rings - 1; ri++) {
    const r0 = ri * radialSegments;
    const r1 = (ri + 1) * radialSegments;
    for (let si = 0; si < radialSegments; si++) {
      const sn = (si + 1) % radialSegments;
      const a = r0 + si;
      const b = r0 + sn;
      const c = r1 + sn;
      const d = r1 + si;
      indices[idx++] = a;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = a;
      indices[idx++] = c;
      indices[idx++] = d;
    }
  }

  // Start cap (normal = -tStart)
  const startCenterIdx = sideVertCount;
  const pStart = points[0]!;
  const tStart = normalize(tangents[0] ?? [0, 0, 1]);
  pushVert(startCenterIdx, pStart[0], pStart[1], pStart[2], -tStart[0], -tStart[1], -tStart[2]);
  for (let si = 0; si < radialSegments; si++) {
    const src = si * 3;
    pushVert(
      startCenterIdx + 1 + si,
      positions[src],
      positions[src + 1],
      positions[src + 2],
      -tStart[0],
      -tStart[1],
      -tStart[2],
    );
  }
  for (let si = 0; si < radialSegments; si++) {
    const sn = (si + 1) % radialSegments;
    indices[idx++] = startCenterIdx;
    indices[idx++] = startCenterIdx + 1 + sn;
    indices[idx++] = startCenterIdx + 1 + si;
  }

  // End cap (normal = +tEnd)
  const endCenterIdx = startCenterIdx + 1 + radialSegments;
  const lastRingOffset = (rings - 1) * radialSegments;
  const pEnd = points[rings - 1]!;
  const tEnd = normalize(tangents[rings - 1] ?? [0, 0, 1]);
  pushVert(endCenterIdx, pEnd[0], pEnd[1], pEnd[2], tEnd[0], tEnd[1], tEnd[2]);
  for (let si = 0; si < radialSegments; si++) {
    const src = (lastRingOffset + si) * 3;
    pushVert(
      endCenterIdx + 1 + si,
      positions[src],
      positions[src + 1],
      positions[src + 2],
      tEnd[0],
      tEnd[1],
      tEnd[2],
    );
  }
  for (let si = 0; si < radialSegments; si++) {
    const sn = (si + 1) % radialSegments;
    indices[idx++] = endCenterIdx;
    indices[idx++] = endCenterIdx + 1 + si;
    indices[idx++] = endCenterIdx + 1 + sn;
  }

  return {
    positions,
    normals,
    faceOfVertex: new Float32Array(totalVerts),
    indices,
    faces: [],
    edgeLines: new Float32Array(0),
    edgeOfSegment: new Float32Array(0),
    edges: [],
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  };
}

/**
 * Recomputes deformed `flex_pipe` centerlines and swept tube meshes live from
 * articulated joint transforms using `@barocss/barocad`'s `solveFlexPipeCenterline`.
 */
export function computeDynamicFlexPipeGeometry(
  flexPipes: readonly BarocadFlexPipeSpec[],
  bodyTransforms: ReadonlyMap<number, Float64Array> | null,
  bodies: readonly BodyResult[],
  doc: StudioDoc,
): FlexPipeDynamicsResult {
  if (flexPipes.length === 0 || bodies.length === 0) {
    return { bodyOverrides: null, diagnostics: [] };
  }

  const diagnostics: FlexPipeDynamicDiagnostic[] = [];
  let overrides: Map<number, BodyResult> | null = null;
  const hasActiveTransforms = Boolean(bodyTransforms && bodyTransforms.size > 0);

  for (const fp of flexPipes) {
    const matA = findPartTransform(fp.partA, bodies, doc, bodyTransforms);
    const matB = findPartTransform(fp.partB, bodies, doc, bodyTransforms);
    const anchorA = transformPoint(fp.anchorA, matA);
    const dirFrom = transformVector(fp.dirFrom, matA);
    const anchorB = transformPoint(fp.anchorB, matB);
    const dirTo = transformVector(fp.dirTo, matB);

    const solved = solveFlexPipeCenterline({
      from: anchorA,
      to: anchorB,
      dirFrom,
      dirTo,
      length: fp.length,
      sag: fp.sag,
      samples: CENTERLINE_SAMPLES,
    });

    const minBendLimit = fp.minBendR ?? fp.r;
    const kinked = solved.minBendRadiusMm <= minBendLimit;
    diagnostics.push({
      id: fp.id,
      arcLengthMm: solved.arcLengthMm,
      chordLengthMm: solved.chordLengthMm,
      minBendRadiusMm: solved.minBendRadiusMm,
      outerRadiusMm: fp.r,
      kinked,
      anchorA,
      anchorB,
    });

    if (!hasActiveTransforms || (!matA && !matB)) continue;

    const bodyIndex = bodies.findIndex(b => {
      const label = doc.bodies?.[b.key]?.name ?? b.key;
      return label === fp.id || b.key === fp.id;
    });
    if (bodyIndex < 0) continue;

    const baseBody = bodies[bodyIndex]!;
    const mesh = buildSweptTubeMesh(solved.points, solved.tangents, fp.r);
    if (!overrides) overrides = new Map<number, BodyResult>();
    overrides.set(bodyIndex, {
      ...baseBody,
      mesh,
    });
  }

  return { bodyOverrides: overrides, diagnostics };
}
