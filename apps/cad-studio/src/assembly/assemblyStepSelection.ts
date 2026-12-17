export interface AssemblyStepSelectionInput {
  treeSelectedPartIds: readonly string[];
  viewportSelectedPartIds: readonly string[];
}

export type AddAssemblyStepResult =
  | { ok: true; partIds: string[] }
  | { ok: false; reason: 'no-parts-selected'; hintKey: 'assembly.step.selectPartsFirst' };

export function resolveAssemblyStepPartIds(
  input: AssemblyStepSelectionInput,
): AddAssemblyStepResult {
  const merged = Array.from(
    new Set(
      [...input.treeSelectedPartIds, ...input.viewportSelectedPartIds]
        .map((id) => id.trim())
        .filter((id) => id.length > 0),
    ),
  );

  if (merged.length === 0) {
    return {
      ok: false,
      reason: 'no-parts-selected',
      hintKey: 'assembly.step.selectPartsFirst',
    };
  }

  return { ok: true, partIds: merged };
}
