import type { ScalarMap } from '../viewport/scalarMaps';

export interface FeaNodeSample {
  readonly nodeId: number;
  readonly position: readonly [number, number, number];
  readonly displacement: readonly [number, number, number];
  readonly vonMisesMpa: number;
  readonly safetyFactor: number;
}

export interface FeaFieldExtrema {
  readonly min: FeaNodeSample;
  readonly max: FeaNodeSample;
}

export interface LegendRange {
  readonly min: number;
  readonly max: number;
}

export const MAX_DEFORMATION_SCALE = 10_000;

function assertFiniteVec3(vec: readonly [number, number, number]): void {
  if (!Number.isFinite(vec[0]) || !Number.isFinite(vec[1]) || !Number.isFinite(vec[2])) {
    throw new RangeError('simulate.error.invalidProbeVector');
  }
}

/**
 * Finds the minimum and maximum von Mises stress samples to place min/max markers.
 */
export function findStressExtrema(samples: readonly FeaNodeSample[]): FeaFieldExtrema | null {
  if (samples.length === 0) return null;
  let min = samples[0];
  let max = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i];
    if (sample.vonMisesMpa < min.vonMisesMpa) min = sample;
    if (sample.vonMisesMpa > max.vonMisesMpa) max = sample;
  }
  return { min, max };
}

/**
 * Finds the minimum and maximum total displacement magnitude samples (`hypot(ux, uy, uz)`).
 * Used to locate the true deformed peak node (e.g. cantilever free tip) in exact model mm (#1901).
 */
export function findDisplacementExtrema(samples: readonly FeaNodeSample[]): FeaFieldExtrema | null {
  if (samples.length === 0) return null;
  const dispMag = (s: FeaNodeSample): number =>
    Math.hypot(s.displacement[0], s.displacement[1], s.displacement[2]);
  let min = samples[0];
  let max = samples[0];
  let minMag = dispMag(min);
  let maxMag = minMag;
  for (let i = 1; i < samples.length; i += 1) {
    const sample = samples[i];
    const mag = dispMag(sample);
    if (mag < minMag) {
      min = sample;
      minMag = mag;
    }
    if (mag > maxMag) {
      max = sample;
      maxMag = mag;
    }
  }
  return { min, max };
}

/**
 * Finds the closest sampled node to a 3D click point for interactive result probing.
 */
export function probeNearestNode(
  samples: readonly FeaNodeSample[],
  point: readonly [number, number, number],
): FeaNodeSample | null {
  if (samples.length === 0) return null;
  assertFiniteVec3(point);
  let best = samples[0];
  let bestDistSq = Infinity;
  for (const sample of samples) {
    const dx = sample.position[0] - point[0];
    const dy = sample.position[1] - point[1];
    const dz = sample.position[2] - point[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = sample;
    }
  }
  return best;
}

/**
 * Computes deformed node coordinates scaled by a non-negative deformation factor.
 * Throws a RangeError with an i18n message key for negative, non-finite, or oversized inputs.
 */
export function scaleDeformedPosition(
  position: readonly [number, number, number],
  displacement: readonly [number, number, number],
  scaleFactor: number,
): [number, number, number] {
  assertFiniteVec3(position);
  assertFiniteVec3(displacement);
  if (!Number.isFinite(scaleFactor) || scaleFactor < 0 || scaleFactor > MAX_DEFORMATION_SCALE) {
    throw new RangeError('simulate.error.invalidDeformationScale');
  }
  return [
    position[0] + displacement[0] * scaleFactor,
    position[1] + displacement[1] * scaleFactor,
    position[2] + displacement[2] * scaleFactor,
  ];
}

export type LegendRangeValidationResult =
  | { readonly valid: true; readonly range: LegendRange }
  | { readonly valid: false; readonly errorKey: 'simulate.error.invertedLegendRange' };

/**
 * Validates user-entered custom legend range bounds against `min < max` and finiteness.
 * Empty strings fall back to the active field's `[dataMin, dataMax]`.
 */
export function validateLegendRangeInput(
  minText: string,
  maxText: string,
  dataMin: number,
  dataMax: number,
): LegendRangeValidationResult {
  const safeDataMin = Number.isFinite(dataMin) ? dataMin : 0;
  const safeDataMax = Number.isFinite(dataMax) && dataMax > safeDataMin ? dataMax : safeDataMin + 1;
  const minVal = minText.trim() === '' ? safeDataMin : Number(minText);
  const maxVal = maxText.trim() === '' ? safeDataMax : Number(maxText);
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || minVal >= maxVal) {
    return { valid: false, errorKey: 'simulate.error.invertedLegendRange' };
  }
  return { valid: true, range: { min: minVal, max: maxVal } };
}

/**
 * Clamps and orders manual legend bounds so min <= max and values remain finite.
 */
export function clampLegendRange(input: LegendRange, dataMin: number, dataMax: number): LegendRange {
  const lo = Number.isFinite(dataMin) ? dataMin : 0;
  const hi = Number.isFinite(dataMax) ? Math.max(lo, dataMax) : lo;
  const safeMin = Number.isFinite(input.min) ? input.min : lo;
  const safeMax = Number.isFinite(input.max) ? input.max : hi;
  const orderedMin = Math.min(safeMin, safeMax);
  const orderedMax = Math.max(safeMin, safeMax);
  const clampedMin = Math.min(hi, Math.max(lo, orderedMin));
  const clampedMax = Math.max(clampedMin, Math.min(hi, orderedMax));
  return {
    min: clampedMin,
    max: clampedMax,
  };
}

/**
 * Applies 3D nodal deformation scaling (`u * deformScale`) and optional custom legend bounds
 * to FEA `ScalarMap[]` for live CPU & WebGPU viewport rendering without pulling in `@barocss/cad-cae` (#1511).
 */
export function applyScalarMapDeformationAndLegend(
  scalarMaps: ScalarMap[],
  refinedDisplacements: Float32Array | undefined,
  deformScale: number,
  customLegendRange?: LegendRange | null,
): ScalarMap[] {
  const safeScale = Number.isFinite(deformScale) && deformScale >= 0 && deformScale <= MAX_DEFORMATION_SCALE ? deformScale : 0;
  const hasCustomRange = Boolean(
    customLegendRange
    && Number.isFinite(customLegendRange.min)
    && Number.isFinite(customLegendRange.max)
    && customLegendRange.min < customLegendRange.max,
  );
  if (safeScale === 0 && !hasCustomRange) return scalarMaps;

  return scalarMaps.map(map => {
    let nextMesh = map.mesh;
    if (safeScale > 0 && map.mesh && refinedDisplacements && refinedDisplacements.length === map.mesh.positions.length) {
      const basePos = map.mesh.positions;
      const nextPos = new Float32Array(basePos.length);
      for (let i = 0; i < basePos.length; i++) {
        nextPos[i] = basePos[i] + refinedDisplacements[i] * safeScale;
      }
      const nextNrm = new Float32Array(map.mesh.normals.length);
      const idx = map.mesh.indices;
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
        const ax = nextPos[i1] - nextPos[i0], ay = nextPos[i1 + 1] - nextPos[i0 + 1], az = nextPos[i1 + 2] - nextPos[i0 + 2];
        const bx = nextPos[i2] - nextPos[i0], by = nextPos[i2 + 1] - nextPos[i0 + 1], bz = nextPos[i2 + 2] - nextPos[i0 + 2];
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const len = Math.hypot(nx, ny, nz);
        const ux = len > 1e-12 ? nx / len : map.mesh.normals[i0];
        const uy = len > 1e-12 ? ny / len : map.mesh.normals[i0 + 1];
        const uz = len > 1e-12 ? nz / len : map.mesh.normals[i0 + 2];
        nextNrm[i0] = ux; nextNrm[i0 + 1] = uy; nextNrm[i0 + 2] = uz;
        nextNrm[i1] = ux; nextNrm[i1 + 1] = uy; nextNrm[i1 + 2] = uz;
        nextNrm[i2] = ux; nextNrm[i2 + 1] = uy; nextNrm[i2 + 2] = uz;
      }
      nextMesh = {
        ...map.mesh,
        positions: nextPos,
        normals: nextNrm,
      };
    }

    let nextRange = map.range;
    let nextStops = map.legend.stops;
    if (hasCustomRange && customLegendRange) {
      const lo = customLegendRange.min;
      const hi = customLegendRange.max;
      nextRange = [lo, hi];
      const oldStops = map.legend.stops;
      if (oldStops.length >= 2) {
        const denom = Math.max(1, oldStops.length - 1);
        nextStops = oldStops.map(([, color], i) => [lo + ((hi - lo) * i) / denom, color] as [number, string]);
      }
    }

    return {
      ...map,
      ...(nextMesh ? { mesh: nextMesh } : {}),
      range: nextRange,
      legend: { ...map.legend, stops: nextStops },
    };
  });
}
