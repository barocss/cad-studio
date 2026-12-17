export interface SketchExitCheckInput {
  entityCount: number;
  isDirty: boolean;
  hasActiveSnapshot: boolean;
}

export type SketchExitDecision =
  | { action: 'exit-immediately' }
  | { action: 'confirm-discard'; allowUndoRestore: boolean };

export function evaluateSketchExit(
  input: SketchExitCheckInput,
): SketchExitDecision {
  if (input.entityCount > 0 || input.isDirty) {
    return {
      action: 'confirm-discard',
      allowUndoRestore: input.hasActiveSnapshot,
    };
  }
  return { action: 'exit-immediately' };
}
