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
  readonly messageKey:
    | 'assembly.buriedOverlap.detected'
    | 'assembly.buriedOverlap.excluded'
    | 'assembly.buriedOverlap.clear';
  readonly partA: string;
  readonly partB: string;
}

function assertValidBounds(label: string, bounds: Aabb3): void {
  for (let i = 0; i < 3; i++) {
    const lo = bounds.min[i];
    const hi = bounds.max[i];
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      throw new RangeError(`${label} bounds axis ${i} must be finite numbers.`);
    }
    if (lo > hi) {
      throw new RangeError(`${label} bounds axis ${i} has min (${lo}) greater than max (${hi}).`);
    }
  }
}

function overlapSpan(minA: number, maxA: number, minB: number, maxB: number): number {
  return Math.max(0, Math.min(maxA, maxB) - Math.max(minA, minB));
}

/**
 * Checks axis-aligned footprint overlap between two mated parts so wider bosses
 * or gussets buried inside a plate are reported even when hole clearance looks positive.
 * Rejects inverted/non-finite bounds, empty part names, and negative/non-finite clearances.
 */
export function detectBuriedFootprintOverlap(input: BuriedOverlapInput): BuriedOverlapFinding {
  const partA = input.partA.trim();
  const partB = input.partB.trim();
  if (!partA || !partB) {
    throw new RangeError('partA and partB must be non-empty strings.');
  }
  assertValidBounds('boundsA', input.boundsA);
  assertValidBounds('boundsB', input.boundsB);
  if (input.holeClearanceMm !== undefined) {
    if (!Number.isFinite(input.holeClearanceMm) || input.holeClearanceMm < 0) {
      throw new RangeError(`holeClearanceMm must be a finite non-negative number (received ${input.holeClearanceMm}).`);
    }
  }

  const dx = overlapSpan(input.boundsA.min[0], input.boundsA.max[0], input.boundsB.min[0], input.boundsB.max[0]);
  const dy = overlapSpan(input.boundsA.min[1], input.boundsA.max[1], input.boundsB.min[1], input.boundsB.max[1]);
  const dz = overlapSpan(input.boundsA.min[2], input.boundsA.max[2], input.boundsB.min[2], input.boundsB.max[2]);
  const overlapVolumeMm3 = dx * dy * dz;

  if (overlapVolumeMm3 > 0 && input.matedPairExcluded) {
    return {
      status: 'excluded',
      overlapVolumeMm3,
      exclusionReason: 'mated-pair-excluded',
      messageKey: 'assembly.buriedOverlap.excluded',
      partA,
      partB,
    };
  }

  if (overlapVolumeMm3 > 0) {
    return {
      status: 'buried-overlap',
      overlapVolumeMm3,
      messageKey: 'assembly.buriedOverlap.detected',
      partA,
      partB,
    };
  }

  return {
    status: 'clear',
    overlapVolumeMm3: 0,
    messageKey: 'assembly.buriedOverlap.clear',
    partA,
    partB,
  };
}
