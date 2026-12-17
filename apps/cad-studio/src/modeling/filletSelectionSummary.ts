export interface FilletSelectionSummary {
  selectedCount: number;
  totalEdgeCount: number;
  headerCountLabel: string;
  footerCountLabel: string;
}

export function buildFilletSelectionSummary(
  selectedEdgeIds: readonly string[],
  totalEdgeCount: number,
): FilletSelectionSummary {
  const uniqueSelected = new Set(
    selectedEdgeIds.map((id) => id.trim()).filter((id) => id.length > 0),
  );
  const selectedCount = uniqueSelected.size;
  const safeTotal = Math.max(selectedCount, Math.floor(Number.isFinite(totalEdgeCount) ? totalEdgeCount : selectedCount));

  return {
    selectedCount,
    totalEdgeCount: safeTotal,
    headerCountLabel: `${selectedCount}/${safeTotal}`,
    footerCountLabel: `${selectedCount}`,
  };
}
