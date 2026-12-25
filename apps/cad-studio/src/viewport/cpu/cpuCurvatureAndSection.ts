import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { Analysis } from '../analysis';
import type { ScalarMap } from '../scalarMaps';
import {
  isBodyIsolatedOut,
  type InstanceItem,
  type SectionClip,
  type ViewState,
} from '../viewportSceneShared';

type ExactCurvatureSurface = {
  kind?: string;
  r?: number;
  R?: number;
  half?: number;
  halfAngle?: number;
};

export type RGB = [number, number, number];

export interface CpuZebraState {
  axis: 'horizontal' | 'vertical' | 'diagonal';
  stripeCount: number;
  contrast: number;
}

export interface CpuDraftState {
  pullAxis: 'x' | 'y' | 'z' | '-x' | '-y' | '-z';
  draftAngleDeg: number;
}

export interface CpuCurvatureState {
  scale: number;
  metric: string;
}

export interface DrawBody {
  body: BodyResult;
  /** Index into the base bodies, or -1 for an instance body. */
  index: number;
  instanceId?: string;
  instanceBody?: number;
  selected: boolean;
}

export interface DirectCurve {
  id: string;
  segments: Float32Array;
  selected: boolean;
  preview: boolean;
}

export interface CpuInstancePoseState {
  transforms: ReadonlyMap<string, Float64Array> | null;
  preview: { id: string; matrix: Float64Array } | null;
}

export type ProjectCssFn = (p: Vec3) => [number, number, number];
export type ProjectSegmentCssFn = (p0: Vec3, p1: Vec3) => [[number, number, number], [number, number, number]] | null;
export type DepthAtFn = (x: number, y: number) => number;

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * Computes normalized curvature intensity in `[0, 1]` for CPU Curvature Analysis across
 * all 4 metrics (`mean`, `gaussian`, `max`, `min`), using exact analytic principal curvatures
 * `(k1, k2)` when available (cylinders/linear fillets have `k2 = 0` so Gaussian `K = 0` and
 * Min `κ₂ = 0`, while spheres have `k1 = k2 = 1/R` so `K = 1/R² > 0`) and a 2×2 Weingarten
 * shape-operator estimate from triangle vertex normals as fallback.
 */
export function computeCpuCurvatureNorm(
  face: { kind?: string; radius?: number; exact?: unknown } | undefined,
  normals: Float32Array | undefined,
  verts: readonly [number, number, number],
  world: readonly [Vec3, Vec3, Vec3],
  faceNormal: Vec3,
  metric: string,
  scale: number,
): number {
  const safeScale = Math.max(0.05, Number.isFinite(scale) ? scale : 1);
  let k1 = 0;
  let k2 = 0;
  const exact = face?.exact as ExactCurvatureSurface | undefined;
  const faceRadius = face && typeof face.radius === 'number' && Number.isFinite(face.radius) && face.radius > 1e-6
    ? face.radius
    : undefined;

  if (!face || exact?.kind === 'plane' || face.kind === 'plane') {
    k1 = 0;
    k2 = 0;
  } else if (exact?.kind === 'sphere') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) {
      k1 = 1 / r;
      k2 = 1 / r;
    }
  } else if (exact?.kind === 'cylinder') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) {
      k1 = 1 / r;
      k2 = 0;
    }
  } else if (exact?.kind === 'cone') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const half = typeof exact.half === 'number' ? exact.half : typeof exact.halfAngle === 'number' ? exact.halfAngle : 0;
    if (r) {
      k1 = Math.abs(Math.cos(half)) / r;
      k2 = 0;
    }
  } else if (exact?.kind === 'torus') {
    const minor = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const major = typeof exact.R === 'number' && Number.isFinite(exact.R) && exact.R > 1e-6 ? exact.R : undefined;
    if (minor) {
      k1 = 1 / minor;
      k2 = major ? 1 / (major + minor) : 0;
    }
  } else if (normals) {
    // 2×2 Weingarten shape operator on the triangle tangent plane so tessellated cylinders/fillets
    // without `face.exact` still yield `k2 ≈ 0` (and thus Gaussian K ≈ 0, Min κ₂ ≈ 0).
    const readN = (vi: number): Vec3 => {
      const nx = normals[vi * 3], ny = normals[vi * 3 + 1], nz = normals[vi * 3 + 2];
      const mag = Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz) ? Math.hypot(nx, ny, nz) : 0;
      return mag > 1e-6 ? [nx / mag, ny / mag, nz / mag] : faceNormal;
    };
    const n0 = readN(verts[0]);
    const n1 = readN(verts[1]);
    const n2 = readN(verts[2]);
    const e1 = sub(world[1], world[0]);
    const e2 = sub(world[2], world[0]);
    const e1Len = Math.hypot(e1[0], e1[1], e1[2]);
    if (e1Len > 1e-6) {
      const u: Vec3 = [e1[0] / e1Len, e1[1] / e1Len, e1[2] / e1Len];
      const e2DotU = dot(e2, u);
      const vRaw: Vec3 = [e2[0] - e2DotU * u[0], e2[1] - e2DotU * u[1], e2[2] - e2DotU * u[2]];
      const vLen = Math.hypot(vRaw[0], vRaw[1], vRaw[2]);
      if (vLen > 1e-6) {
        const v: Vec3 = [vRaw[0] / vLen, vRaw[1] / vLen, vRaw[2] / vLen];
        const dn1 = sub(n1, n0);
        const dn2 = sub(n2, n0);
        const s11 = dot(dn1, u) / e1Len;
        const s21 = dot(dn1, v) / e1Len;
        const s12Raw = (dot(dn2, u) - e2DotU * s11) / vLen;
        const s22 = (dot(dn2, v) - e2DotU * s21) / vLen;
        const s12 = 0.5 * (s21 + s12Raw);
        const tr = s11 + s22;
        const disc = Math.sqrt(Math.max(0, (s11 - s22) * (s11 - s22) + 4 * s12 * s12));
        const p1 = Math.abs(0.5 * (tr + disc));
        const p2 = Math.abs(0.5 * (tr - disc));
        k1 = Math.max(p1, p2);
        k2 = Math.min(p1, p2);
        // Suppress tiny tessellation noise along the zero-curvature generator of ruled surfaces.
        if (k1 > 1e-4 && k2 < k1 * 0.05) k2 = 0;
      } else if (faceRadius) {
        k1 = 1 / faceRadius;
        k2 = 0;
      }
    } else if (faceRadius) {
      k1 = 1 / faceRadius;
      k2 = 0;
    }
  } else if (faceRadius) {
    // Fallback for curved faces with a single analytic radius (cylinders, linear fillets): k2 = 0.
    k1 = 1 / faceRadius;
    k2 = 0;
  }

  if (metric === 'gaussian') {
    const gaussianK = Math.abs(k1 * k2);
    return Math.min(1, (gaussianK * safeScale) / 0.04);
  }
  if (metric === 'max' || metric === 'radius') {
    const kMax = Math.max(Math.abs(k1), Math.abs(k2));
    return Math.min(1, (kMax * safeScale) / 0.2);
  }
  if (metric === 'min') {
    const kMin = Math.min(Math.abs(k1), Math.abs(k2));
    return Math.min(1, (kMin * safeScale) / 0.2);
  }
  const meanH = 0.5 * (Math.abs(k1) + Math.abs(k2));
  return Math.min(1, (meanH * safeScale) / 0.2);
}

/** Returns true when a world-space point lies on the cut-away side of an active section clip. */
export function isPointClippedBySection(
  clip: SectionClip | null,
  px: number,
  py: number,
  pz: number,
  instancesOnly: boolean,
  instanceId?: string,
): boolean {
  if (!clip || clip.planes.length === 0) return false;
  if (!instancesOnly && clip.bodies === false) return false;
  if (instancesOnly && instanceId && clip.planes.length === 1 && clip.excludedInstances?.includes(instanceId)) {
    return false;
  }
  const eps = 1e-4;
  if (clip.cutout) {
    return clip.planes.every(p => p.normal[0] * px + p.normal[1] * py + p.normal[2] * pz < p.offset - eps);
  }
  return clip.planes.some(p => p.normal[0] * px + p.normal[1] * py + p.normal[2] * pz < p.offset - eps);
}

export function parseHexRgb(hex: string, fallback: RGB = [0.55, 0.58, 0.62]): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function sampleScalarMapColor(map: ScalarMap, value: number): RGB {
  const stops = map.legend.stops;
  if (!Number.isFinite(value) || stops.length === 0) return parseHexRgb(map.missing ?? '#6e7681');
  if (value <= stops[0][0]) return parseHexRgb(map.below ?? stops[0][1]);
  const last = stops.length - 1;
  if (value >= stops[last][0]) return parseHexRgb(map.above ?? stops[last][1]);
  for (let i = 0; i < last; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (value <= v1) {
      const span = v1 - v0;
      const t = span > 1e-12 ? Math.max(0, Math.min(1, (value - v0) / span)) : 0;
      return mix(parseHexRgb(c0), parseHexRgb(c1), t);
    }
  }
  return parseHexRgb(stops[last][1]);
}

/** Analytically integrated 50% square-wave antiderivative matching `@barocss/gpu` Zebra stripes. */
export function zebraIntegral(x: number): number {
  const fl = Math.floor(x);
  return 0.5 * fl + Math.min(x - fl, 0.5);
}

/** Active column-major 4×4 transform for a body or placed assembly instance (#520). */
export function matrixOfBody(
  d: DrawBody,
  view: ViewState,
  instancePose: CpuInstancePoseState,
): Float64Array | undefined {
  if (d.index >= 0) return view.transforms?.get(d.index);
  const id = d.instanceId;
  if (!id) return undefined;
  const pose = instancePose.transforms?.get(id);
  const drag = instancePose.preview?.id === id ? instancePose.preview.matrix : undefined;
  if (drag && pose) {
    const out = new Float64Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          drag[row] * pose[col * 4]
          + drag[4 + row] * pose[col * 4 + 1]
          + drag[8 + row] * pose[col * 4 + 2]
          + drag[12 + row] * pose[col * 4 + 3];
      }
    }
    return out;
  }
  return drag ?? pose;
}

/** A body-local or placed-instance point in the world: transform (column-major) then offset. */
export function placeBodyPoint(
  p: Vec3,
  d: DrawBody,
  view: ViewState,
  instancePose: CpuInstancePoseState,
): Vec3 {
  let [x, y, z] = p;
  const m = matrixOfBody(d, view, instancePose);
  if (m) {
    const nx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const ny = m[1] * x + m[5] * y + m[9] * z + m[13];
    const nz = m[2] * x + m[6] * y + m[10] * z + m[14];
    x = nx; y = ny; z = nz;
  }
  const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
  if (o) { x += o[0]; y += o[1]; z += o[2]; }
  return [x, y, z];
}

export function placeBodyNormal(
  n: Vec3,
  d: DrawBody,
  view: ViewState,
  instancePose: CpuInstancePoseState,
): Vec3 {
  const m = matrixOfBody(d, view, instancePose);
  if (!m) return unit(n);
  return unit([
    m[0] * n[0] + m[4] * n[1] + m[8] * n[2],
    m[1] * n[0] + m[5] * n[1] + m[9] * n[2],
    m[2] * n[0] + m[6] * n[1] + m[10] * n[2],
  ]);
}

export function collectDrawBodies(
  bodies: readonly BodyResult[],
  instances: readonly InstanceItem[],
  selectedInstances: readonly string[],
  view: ViewState,
): DrawBody[] {
  const out: DrawBody[] = bodies.map((body, index) => ({
    body,
    index,
    selected: view.selectedBodies.includes(index),
  }));
  for (const item of instances) {
    item.bodies.forEach((body, instanceBody) => out.push({
      body,
      index: -1,
      instanceId: item.id,
      instanceBody,
      selected: selectedInstances.includes(item.id),
    }));
  }
  return out;
}

export function isBodyVisible(d: DrawBody, view: ViewState): boolean {
  if (d.index < 0) return true;
  if (view.hiddenBodies?.has(d.index)) return false;
  if (isBodyIsolatedOut(view, d.index) && view.isolationContextMode === 'hide') return false;
  return true;
}

export interface ParsedCpuAnalysis {
  zebra: CpuZebraState | null;
  draft: CpuDraftState | null;
  curvature: CpuCurvatureState | null;
  unsupported: boolean;
}

export function parseCpuAnalysisMode(mode: Analysis | null): ParsedCpuAnalysis {
  if (!mode) return { zebra: null, draft: null, curvature: null, unsupported: false };
  if (mode === 'zebra') {
    return { zebra: { axis: 'horizontal', stripeCount: 12, contrast: 1 }, draft: null, curvature: null, unsupported: false };
  }
  if (mode === 'draft') {
    return { zebra: null, draft: { pullAxis: 'z', draftAngleDeg: 2 }, curvature: null, unsupported: false };
  }
  if (mode === 'curvature') {
    return { zebra: null, draft: null, curvature: { scale: 1, metric: 'mean' }, unsupported: false };
  }
  if (typeof mode === 'object') {
    if (mode.kind === 'zebra') {
      return {
        zebra: {
          axis: mode.axis ?? 'horizontal',
          stripeCount: Math.max(1, mode.stripeCount ?? 12),
          contrast: Math.max(0, Math.min(1, mode.contrast ?? 1)),
        },
        draft: null,
        curvature: null,
        unsupported: false,
      };
    }
    if (mode.kind === 'draft') {
      return {
        zebra: null,
        draft: {
          pullAxis: mode.pullAxis ?? 'z',
          draftAngleDeg: Math.max(0, mode.draftAngle ?? 2),
        },
        curvature: null,
        unsupported: false,
      };
    }
    if (mode.kind === 'curvature') {
      return {
        zebra: null,
        draft: null,
        curvature: {
          scale: Math.max(0.05, mode.curvatureScale ?? 1),
          metric: mode.curvatureMetric ?? 'mean',
        },
        unsupported: false,
      };
    }
  }
  return { zebra: null, draft: null, curvature: null, unsupported: true };
}

export function computeDrawBodiesBounds(
  drawBodies: readonly DrawBody[],
  view: ViewState,
  activeView: ViewState | null,
  instancePose: CpuInstancePoseState,
  visibleOnly: boolean,
): { min: Vec3; max: Vec3 } | null {
  let min: Vec3 | null = null;
  let max: Vec3 | null = null;
  for (const d of drawBodies) {
    if (visibleOnly && activeView && !isBodyVisible(d, activeView)) continue;
    const b = d.body.mesh.bounds;
    const xs: [number, number] = [b.min[0], b.max[0]];
    const ys: [number, number] = [b.min[1], b.max[1]];
    const zs: [number, number] = [b.min[2], b.max[2]];
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const p = placeBodyPoint([xs[ix], ys[iy], zs[iz]], d, view, instancePose);
          if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
          if (!min || !max) {
            min = [p[0], p[1], p[2]];
            max = [p[0], p[1], p[2]];
          } else {
            for (let k = 0; k < 3; k++) {
              if (p[k] < min[k]) min[k] = p[k];
              if (p[k] > max[k]) max[k] = p[k];
            }
          }
        }
      }
    }
  }
  return min && max ? { min, max } : null;
}
