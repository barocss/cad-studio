export interface GearApplySelectionResult {
  selectedBodyId: string | null;
  inspectorTargetId: string | null;
  treeFocusedId: string | null;
}

export function resolvePostGearApplySelection(
  previousBodyId: string | null,
  createdGearBodyId: string | null | undefined,
): GearApplySelectionResult {
  const created =
    typeof createdGearBodyId === 'string' && createdGearBodyId.trim().length > 0
      ? createdGearBodyId.trim()
      : null;

  const target = created ?? previousBodyId;
  return {
    selectedBodyId: target,
    inspectorTargetId: target,
    treeFocusedId: target,
  };
}
