export interface UndoHistoryEntry {
  id: string;
  label: string;
  transactionBoundary?: boolean;
}

export function ensureRecoveryUndoBoundaries(
  entries: readonly UndoHistoryEntry[],
): UndoHistoryEntry[] {
  return entries.map((entry, idx) => ({
    ...entry,
    transactionBoundary: idx === entries.length - 1 ? true : Boolean(entry.transactionBoundary),
  }));
}

export function popSingleUndoStep(
  entries: readonly UndoHistoryEntry[],
): { popped: UndoHistoryEntry | null; remaining: UndoHistoryEntry[] } {
  if (entries.length === 0) {
    return { popped: null, remaining: [] };
  }
  const popped = entries[entries.length - 1];
  return {
    popped,
    remaining: entries.slice(0, -1),
  };
}
