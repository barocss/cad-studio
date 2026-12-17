export type SketchExitDecision = 'exit-immediately' | 'confirm-discard';

export function resolveSketchExitAction(
  entityCount: number,
  hasUnsavedChanges: boolean,
): SketchExitDecision {
  if (entityCount > 0 && hasUnsavedChanges) {
    return 'confirm-discard';
  }
  return 'exit-immediately';
}
