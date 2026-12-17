export type MeshRefinementTier = 'coarse' | 'medium' | 'fine';

export interface MeshRunSnapshot {
  readonly tier: MeshRefinementTier;
  readonly elementCount: number;
  readonly minAspectRatio: number;
  readonly maxStressMpa: number;
  readonly maxDisplacementMm: number;
  readonly maxStressLocation: readonly [number, number, number];
}

export interface MeshConvergenceReport {
  readonly previousTier: MeshRefinementTier;
  readonly currentTier: MeshRefinementTier;
  readonly stressDeltaRatio: number;
  readonly displacementDeltaRatio: number;
  readonly converged: boolean;
  readonly thresholdRatio: number;
  readonly possibleSingularity: boolean;
  readonly maxStressLocation: readonly [number, number, number];
  readonly elementCount: number;
  readonly minAspectRatio: number;
}

export const DEFAULT_CONVERGENCE_THRESHOLD = 0.05;

function relativeDelta(prev: number, curr: number): number {
  const denom = Math.max(Math.abs(prev), 1e-9);
  return Math.abs(curr - prev) / denom;
}

/**
 * Evaluates mesh refinement convergence between two FEA runs so large stress jumps
 * (such as coarse-to-fine voxel sensitivity or fixed-edge singularities) raise a warning.
 */
export function evaluateMeshConvergence(
  previous: MeshRunSnapshot,
  current: MeshRunSnapshot,
  thresholdRatio: number = DEFAULT_CONVERGENCE_THRESHOLD,
): MeshConvergenceReport {
  const stressDeltaRatio = relativeDelta(previous.maxStressMpa, current.maxStressMpa);
  const displacementDeltaRatio = relativeDelta(previous.maxDisplacementMm, current.maxDisplacementMm);
  const converged = stressDeltaRatio <= thresholdRatio && displacementDeltaRatio <= thresholdRatio;
  const possibleSingularity =
    current.elementCount > previous.elementCount &&
    current.maxStressMpa > previous.maxStressMpa &&
    stressDeltaRatio > Math.max(thresholdRatio * 4, 0.25);

  return {
    previousTier: previous.tier,
    currentTier: current.tier,
    stressDeltaRatio,
    displacementDeltaRatio,
    converged,
    thresholdRatio,
    possibleSingularity,
    maxStressLocation: current.maxStressLocation,
    elementCount: current.elementCount,
    minAspectRatio: current.minAspectRatio,
  };
}
