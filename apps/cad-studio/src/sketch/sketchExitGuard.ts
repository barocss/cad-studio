export interface SketchExitCheckInput {
  entityCount: number;
  isDirty: boolean;
  hasActiveSnapshot: boolean;
}

export type SketchExitDecision =
  | { action: 'exit-immediately' }
  | {
      action: 'confirm-discard';
      allowUndoRestore: boolean;
      titleKey: 'sketch.exit.confirmDiscardTitle';
      undoHintKey?: 'sketch.exit.confirmDiscardUndoHint';
    };

export type SimpleSketchExitDecision = 'exit-immediately' | 'confirm-discard';

export function evaluateSketchExit(
  input: SketchExitCheckInput,
): SketchExitDecision {
  if (!Number.isFinite(input.entityCount) || input.entityCount < 0) {
    throw new RangeError(
      `entityCount must be a finite non-negative number, got ${input.entityCount}`,
    );
  }

  if (input.entityCount > 0 || input.isDirty) {
    return {
      action: 'confirm-discard',
      allowUndoRestore: input.hasActiveSnapshot,
      titleKey: 'sketch.exit.confirmDiscardTitle',
      ...(input.hasActiveSnapshot
        ? { undoHintKey: 'sketch.exit.confirmDiscardUndoHint' as const }
        : {}),
    };
  }
  return { action: 'exit-immediately' };
}

/**
 * Compatibility wrapper delegating to `evaluateSketchExit`.
 */
export function resolveSketchExitAction(
  entityCount: number,
  hasUnsavedChanges: boolean,
): SimpleSketchExitDecision {
  return evaluateSketchExit({
    entityCount,
    isDirty: hasUnsavedChanges,
    hasActiveSnapshot: false,
  }).action;
}
