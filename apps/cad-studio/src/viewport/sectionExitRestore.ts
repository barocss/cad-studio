export interface SectionExitSnapshot {
  bodyCount: number;
  selectedBodyId: string | null;
  shouldRefitCamera: boolean;
  inspectorShowsEmptyPart: boolean;
}

export function buildSectionExitRestoreState(
  activeBodyIds: readonly string[],
  previousSelectedBodyId: string | null,
): SectionExitSnapshot {
  const hasBodies = activeBodyIds.length > 0;
  const restoredSelection =
    previousSelectedBodyId && activeBodyIds.includes(previousSelectedBodyId)
      ? previousSelectedBodyId
      : activeBodyIds[0] ?? null;

  return {
    bodyCount: activeBodyIds.length,
    selectedBodyId: restoredSelection,
    shouldRefitCamera: hasBodies,
    inspectorShowsEmptyPart: !hasBodies,
  };
}
