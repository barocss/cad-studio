export interface Aabb3 {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface BuriedOverlapInput {
  readonly partA: string;
  readonly partB: string;
  readonly boundsA: Aabb3;
  readonly boundsB: Aabb3;
  readonly holeClearanceMm?: number;
  readonly matedPairExcluded?: boolean;
}

export interface BuriedOverlapFinding {
  readonly status: 'buried-overlap' | 'excluded' | 'clear';
  readonly overlapVolumeMm3: number;
  readonly exclusionReason?: 'mated-pair-excluded';
  readonly partA: string;
  readonly partB: string;
}

function overlapSpan(minA: number, maxA: number, minB: number, maxB: number): number {
  return Math.max(0, Math.min(maxA, maxB) - Math.max(minA, minB));
}

/**
 * Checks axis-aligned footprint overlap between two mated parts so wider bosses
 * or gussets buried inside a plate are reported even when hole clearance looks positive.
 */
export function detectBuriedFootprintOverlap(input: BuriedOverlapInput): BuriedOverlapFinding {
  const dx = overlapSpan(input.boundsA.min[0], input.boundsA.max[0], input.boundsB.min[0], input.boundsB.max[0]);
  const dy = overlapSpan(input.boundsA.min[1], input.boundsA.max[1], input.boundsB.min[1], input.boundsB.max[1]);
  const dz = overlapSpan(input.boundsA.min[2], input.boundsA.max[2], input.boundsB.min[2], input.boundsB.max[2]);
  const overlapVolumeMm3 = dx * dy * dz;

  if (overlapVolumeMm3 > 0 && input.matedPairExcluded) {
    return {
      status: 'excluded',
      overlapVolumeMm3,
      exclusionReason: 'mated-pair-excluded',
      partA: input.partA,
      partB: input.partB,
    };
  }

  if (overlapVolumeMm3 > 0) {
    return {
      status: 'buried-overlap',
      overlapVolumeMm3,
      partA: input.partA,
      partB: input.partB,
    };
  }

  return {
    status: 'clear',
    overlapVolumeMm3: 0,
    partA: input.partA,
    partB: input.partB,
  };
}
