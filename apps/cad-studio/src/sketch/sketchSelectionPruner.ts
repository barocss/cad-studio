export interface SketchSelectionState {
  selectedEntityIds: readonly string[];
  inspectorEntityLabel: string | null;
}

export function pruneSketchSelectionAfterUndo(
  selection: SketchSelectionState,
  survivingEntityIds: ReadonlySet<string>,
): SketchSelectionState {
  const nextSelected = selection.selectedEntityIds.filter((id) =>
    survivingEntityIds.has(id),
  );

  if (nextSelected.length === 0) {
    return {
      selectedEntityIds: [],
      inspectorEntityLabel: null,
    };
  }

  return {
    selectedEntityIds: nextSelected,
    inspectorEntityLabel: selection.inspectorEntityLabel,
  };
}
