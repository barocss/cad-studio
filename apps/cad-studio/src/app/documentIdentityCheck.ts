export interface RecoverySnapshotCandidate {
  readonly docId: string;
  readonly title: string;
  readonly updatedAtMs: number;
}

/**
 * Computes the accurate total solid count for save toasts by combining root solids
 * and placed assembly instance solids (preventing false "0 solids" messages).
 */
export function countSavableSolids(rootBodyCount: number, instanceBodyCount: number): number {
  const root = Math.max(0, Math.trunc(Number.isFinite(rootBodyCount) ? rootBodyCount : 0));
  const inst = Math.max(0, Math.trunc(Number.isFinite(instanceBodyCount) ? instanceBodyCount : 0));
  return root + inst;
}

/**
 * Resolves the active tab display title so empty new part tabs never show stale titles.
 */
export function resolveActiveTabTitle(docTitle: string | undefined, isEmptyDoc: boolean): string {
  const trimmed = (docTitle ?? '').trim();
  if (isEmptyDoc && trimmed.length === 0) return 'Untitled';
  return trimmed.length > 0 ? trimmed : 'Untitled';
}

/**
 * Picks the most recently modified recovery snapshot so reload recovery restores
 * the latest active document rather than an older unrelated document.
 */
export function selectLatestRecoverySnapshot(
  snapshots: readonly RecoverySnapshotCandidate[],
): RecoverySnapshotCandidate | null {
  if (snapshots.length === 0) return null;
  let latest = snapshots[0];
  for (let i = 1; i < snapshots.length; i += 1) {
    if (snapshots[i].updatedAtMs > latest.updatedAtMs) {
      latest = snapshots[i];
    }
  }
  return latest;
}
