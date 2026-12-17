export type QaVideoScenarioId = 'mate-drag' | 'explode' | 'assembly-steps';

export const CANONICAL_QA_VIDEO_SCENARIOS: readonly QaVideoScenarioId[] = [
  'mate-drag',
  'explode',
  'assembly-steps',
];

export interface FrameContinuityVerdict {
  passed: boolean;
  maxDelta: number;
  jumpIndices: number[];
}

export function evaluateFrameContinuity(
  positions: readonly number[],
  maxAllowedDelta: number,
): FrameContinuityVerdict {
  let maxDelta = 0;
  const jumpIndices: number[] = [];
  for (let i = 1; i < positions.length; i += 1) {
    const delta = Math.abs(positions[i] - positions[i - 1]);
    if (delta > maxDelta) maxDelta = delta;
    if (delta > maxAllowedDelta) {
      jumpIndices.push(i);
    }
  }
  return {
    passed: jumpIndices.length === 0,
    maxDelta: Math.round(maxDelta * 1000) / 1000,
    jumpIndices,
  };
}
