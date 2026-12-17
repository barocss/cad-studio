export const DEFAULT_SEW_BATCH_LIMIT = 64;
export const MAX_SEW_TOTAL_BODIES = 512;

export interface SewBatchPlan {
  canSew: boolean;
  reason?: 'too-few-bodies' | 'exceeds-total-limit';
  batches: string[][];
  passCount: number;
}

export function planSurfaceSewBatches(
  openBodyIds: readonly string[],
  batchLimit: number = DEFAULT_SEW_BATCH_LIMIT,
  totalLimit: number = MAX_SEW_TOTAL_BODIES,
): SewBatchPlan {
  const uniqueIds = Array.from(
    new Set(openBodyIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );

  if (uniqueIds.length < 2) {
    return {
      canSew: false,
      reason: 'too-few-bodies',
      batches: [],
      passCount: 0,
    };
  }

  if (uniqueIds.length > totalLimit) {
    return {
      canSew: false,
      reason: 'exceeds-total-limit',
      batches: [],
      passCount: 0,
    };
  }

  const effectiveLimit = Math.max(2, Math.floor(batchLimit));
  const batches: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += effectiveLimit) {
    batches.push(uniqueIds.slice(i, i + effectiveLimit));
  }

  return {
    canSew: true,
    batches,
    passCount: batches.length > 1 ? batches.length + 1 : 1,
  };
}
