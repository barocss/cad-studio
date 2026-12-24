import type { Vec3 } from '@barocss/cad-model/engine';
import type { Values } from '@barocss/cad-model/app';
import type { SplitGizmoAxis } from '../gizmo';
import { isFiniteVec3, orthonormalTangentAxes } from './shared';

export const SPLIT_GIZMO_SOFT_MARGIN_MM = 0.25;

/**
 * Soft-clamps a dragged Split plane offset inside `[minProj + margin, maxProj - margin]`
 * so mouse-dragging never triggers empty-split boundary errors.
 */
export function clampSplitPlaneOffset(
  rawAt: number,
  minProj: number,
  maxProj: number,
  margin = SPLIT_GIZMO_SOFT_MARGIN_MM,
): number {
  const lo = minProj + margin;
  const hi = maxProj - margin;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return Math.round((Number.isFinite(rawAt) ? rawAt : 0) * 100) / 100 || 0;
  }
  if (lo >= hi) {
    return Math.round(((minProj + maxProj) / 2) * 100) / 100 || 0;
  }
  const safeRaw = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const clamped = Math.min(hi, Math.max(lo, safeRaw));
  return Math.round(clamped * 100) / 100 || 0;
}

export interface SplitPlaneGizmoSpec {
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly axisIndex: 0 | 1 | 2 | null;
  readonly minProj: number;
  readonly maxProj: number;
  readonly at: number;
}

/**
 * Computes the 3D normal-axis drag arrow gizmo geometry for the `split` command,
 * positioned at the split plane center on the target body and oriented along `X`/`Y`/`Z` or custom normal.
 */
export function resolveSplitPlaneGizmoSpec(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  values: Values,
): SplitPlaneGizmoSpec | null {
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const { min, max } = bounds;
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  if (values.axis === 'n') {
    const nx = Number(values.nx);
    const ny = Number(values.ny);
    const nz = Number(values.nz);
    const len = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(len) || len <= 1e-6) return null;
    const normal: Vec3 = [nx / len, ny / len, nz / len];
    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * normal[0] + y * normal[1] + z * normal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
    const centerProj = cx * normal[0] + cy * normal[1] + cz * normal[2];
    const rawAt = Number(values.at);
    const at = Number.isFinite(rawAt) ? rawAt : centerProj;
    const shift = at - centerProj;
    return {
      origin: [cx + normal[0] * shift, cy + normal[1] * shift, cz + normal[2] * shift],
      normal,
      axisIndex: null,
      minProj,
      maxProj,
      at,
    };
  }
  const axisIndex: 0 | 1 | 2 = values.axis === 'y' ? 1 : values.axis === 'z' ? 2 : 0;
  const normal: Vec3 = [0, 0, 0];
  normal[axisIndex] = 1;
  const minProj = min[axisIndex];
  const maxProj = max[axisIndex];
  const rawAt = Number(values.at);
  const at = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const origin: Vec3 = [cx, cy, cz];
  origin[axisIndex] = at;
  return { origin, normal, axisIndex, minProj, maxProj, at };
}

/**
 * Computes two orthonormal tangent axes `(u, v)` perpendicular to `normal` (`u × v = normal`).
 */
export function splitPlaneTangentAxes(normal: Vec3): readonly [Vec3, Vec3] {
  return orthonormalTangentAxes(normal);
}

export interface RotatedSplitPlane {
  readonly normal: Vec3;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly at: number;
  readonly minProj: number;
  readonly maxProj: number;
}

/**
 * Rotates a Split plane normal by `angleDeg` around `axis` (exact Rodrigues formula),
 * normalizes to unit length, preserves the plane through `pivot` (`dot(pivot, nextNormal)`),
 * and soft-clamps `at` inside `bodyBounds` when provided.
 */
export function rotateSplitPlaneNormal(
  normal: Vec3,
  axis: Vec3,
  angleDeg: number,
  pivot: Vec3,
  bodyBounds?: { readonly min: readonly number[]; readonly max: readonly number[] } | null,
): RotatedSplitPlane {
  const nLen = Math.hypot(normal[0], normal[1], normal[2]);
  const kLen = Math.hypot(axis[0], axis[1], axis[2]);
  const n0: Vec3 = Number.isFinite(nLen) && nLen > 1e-9 ? [normal[0] / nLen, normal[1] / nLen, normal[2] / nLen] : [1, 0, 0];
  const k: Vec3 = Number.isFinite(kLen) && kLen > 1e-9 ? [axis[0] / kLen, axis[1] / kLen, axis[2] / kLen] : [0, 0, 1];
  const rad = (Number.isFinite(angleDeg) ? angleDeg : 0) * Math.PI / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const d = n0[0] * k[0] + n0[1] * k[1] + n0[2] * k[2];
  const rx = n0[0] * c + (k[1] * n0[2] - k[2] * n0[1]) * s + k[0] * d * (1 - c);
  const ry = n0[1] * c + (k[2] * n0[0] - k[0] * n0[2]) * s + k[1] * d * (1 - c);
  const rz = n0[2] * c + (k[0] * n0[1] - k[1] * n0[0]) * s + k[2] * d * (1 - c);
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const unitNormal: Vec3 = [rx / rLen, ry / rLen, rz / rLen];
  const round4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

  let minProj = -Infinity;
  let maxProj = Infinity;
  if (bodyBounds && isFiniteVec3(bodyBounds.min) && isFiniteVec3(bodyBounds.max)) {
    const { min, max } = bodyBounds;
    minProj = Infinity;
    maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * unitNormal[0] + y * unitNormal[1] + z * unitNormal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
  }
  const rawAt = pivot[0] * unitNormal[0] + pivot[1] * unitNormal[1] + pivot[2] * unitNormal[2];
  const at = Number.isFinite(minProj) && Number.isFinite(maxProj)
    ? clampSplitPlaneOffset(rawAt, minProj, maxProj)
    : Math.round(rawAt * 100) / 100 || 0;

  return {
    normal: unitNormal,
    nx: round4(unitNormal[0]),
    ny: round4(unitNormal[1]),
    nz: round4(unitNormal[2]),
    at,
    minProj,
    maxProj,
  };
}

/**
 * Computes a clean Split command values patch when switching between `X`, `Y`, `Z`, and `Any` (`n`).
 * Initializes `(nx, ny, nz)` from the previous normal when switching to `'n'`, and centers `at`
 * cleanly inside the target body bounds so the split plane immediately lands inside the solid.
 */
export function switchSplitPlaneAxis(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  prevValues: Values,
  nextAxis: SplitGizmoAxis,
): Values {
  const prevNormal: Vec3 = (() => {
    if (prevValues.axis === 'n') {
      const nx = Number(prevValues.nx);
      const ny = Number(prevValues.ny);
      const nz = Number(prevValues.nz);
      const len = Math.hypot(nx, ny, nz);
      if (Number.isFinite(len) && len > 1e-6) {
        return [nx / len, ny / len, nz / len];
      }
      return [1, 0, 0];
    }
    if (prevValues.axis === 'y') return [0, 1, 0];
    if (prevValues.axis === 'z') return [0, 0, 1];
    return [1, 0, 0];
  })();

  const round4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;
  let normal: Vec3;
  const patch: Values = { axis: nextAxis };
  if (nextAxis === 'n') {
    normal = prevNormal;
    patch.nx = round4(normal[0]);
    patch.ny = round4(normal[1]);
    patch.nz = round4(normal[2]);
  } else {
    const k = nextAxis === 'y' ? 1 : nextAxis === 'z' ? 2 : 0;
    normal = [0, 0, 0];
    normal[k] = 1;
  }

  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    const { min, max } = bounds;
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    const cz = (min[2] + max[2]) / 2;
    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * normal[0] + y * normal[1] + z * normal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
    const centerProj = cx * normal[0] + cy * normal[1] + cz * normal[2];
    patch.at = clampSplitPlaneOffset(centerProj, minProj, maxProj);
  }
  return patch;
}
