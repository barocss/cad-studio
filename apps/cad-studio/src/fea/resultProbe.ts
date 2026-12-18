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

/**
 * Clamps and orders manual legend bounds so min <= max and values remain finite.
 */
export function clampLegendRange(input: LegendRange, dataMin: number, dataMax: number): LegendRange {
  const safeMin = Number.isFinite(input.min) ? input.min : dataMin;
  const safeMax = Number.isFinite(input.max) ? input.max : dataMax;
  const orderedMin = Math.min(safeMin, safeMax);
  const orderedMax = Math.max(safeMin, safeMax);
  return {
    min: Math.max(dataMin, orderedMin),
    max: Math.min(dataMax, Math.max(orderedMax, Math.max(dataMin, orderedMin))),
  };
}
