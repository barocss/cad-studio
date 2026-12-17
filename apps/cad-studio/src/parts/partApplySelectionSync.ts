export interface PostPartApplySelection {
  selectedBodyId: string | null;
  inspectorTargetId: string | null;
  expandedTreeNodeIds: string[];
}

export function resolveSelectionAfterPartApply(
  createdPartId: string | null | undefined,
  previousSelectedBodyId: string | null,
  previousExpandedIds: readonly string[] = [],
): PostPartApplySelection {
  const nextId = createdPartId?.trim() || null;
  if (!nextId) {
    return {
      selectedBodyId: previousSelectedBodyId,
      inspectorTargetId: previousSelectedBodyId,
      expandedTreeNodeIds: [...previousExpandedIds],
    };
  }

  const expanded = new Set(previousExpandedIds);
  expanded.add(nextId);

  return {
    selectedBodyId: nextId,
    inspectorTargetId: nextId,
    expandedTreeNodeIds: Array.from(expanded),
  };
}
