export interface HistoryBarStep {
  id: string;
  label: string;
  stepNumber: number;
}

export function buildOrderedHistoryBarSteps(
  entries: readonly { id: string; label: string; kind?: string }[],
): HistoryBarStep[] {
  return entries
    .filter((entry) => entry.id.trim().length > 0)
    .map((entry, idx) => ({
      id: entry.id,
      label: entry.label.trim() || entry.kind?.trim() || `Step ${idx + 1}`,
      stepNumber: idx + 1,
    }));
}
