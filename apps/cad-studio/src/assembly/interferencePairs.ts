export interface InterferencePairLike {
  readonly idA: string;
  readonly idB: string;
  readonly classification: string;
  readonly interferenceVolumeMm3: number;
}

/**
 * Filter out self-interference pairs (identical normalized IDs) and duplicate unordered pairs
 * from assembly interference results so only distinct component pairs are displayed (#662).
 */
export function filterDistinctActiveInterferencePairs<T extends InterferencePairLike>(
  pairs: readonly T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const pair of pairs) {
    if (pair.classification === 'clear') continue;
    const idA = pair.idA.trim();
    const idB = pair.idB.trim();
    if (!idA || !idB || idA === idB) continue;
    const key = idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pair);
  }
  return out;
}

/** Summarize collision/intentional counts and collision volume from distinct non-self pairs. */
export function summarizeDistinctInterferencePairs(pairs: readonly InterferencePairLike[]): {
  readonly collisionPairCount: number;
  readonly intentionalPairCount: number;
  readonly totalCollisionVolumeMm3: number;
  readonly hasCollision: boolean;
} {
  let collisionPairCount = 0;
  let intentionalPairCount = 0;
  let totalCollisionVolumeMm3 = 0;
  for (const pair of pairs) {
    if (pair.classification === 'collision') {
      collisionPairCount += 1;
      if (Number.isFinite(pair.interferenceVolumeMm3) && pair.interferenceVolumeMm3 > 0) {
        totalCollisionVolumeMm3 += pair.interferenceVolumeMm3;
      }
    } else if (pair.classification === 'intentional') {
      intentionalPairCount += 1;
    }
  }
  return {
    collisionPairCount,
    intentionalPairCount,
    totalCollisionVolumeMm3,
    hasCollision: collisionPairCount > 0,
  };
}
