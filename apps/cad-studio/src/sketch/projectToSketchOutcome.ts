export interface ProjectToSketchExecutionResult {
  createdSketchId?: string | null;
  projectedRegionCount: number;
  selectedSolidCount: number;
  inSketchMode: boolean;
  errorMessage?: string | null;
}

export type ProjectToSketchToastOutcome =
  | { kind: 'success'; sketchId: string; regionCount: number; suppressRepeatNotice: true }
  | { kind: 'warning'; reason: 'select-one-solid' | 'exit-sketch-first' }
  | { kind: 'error'; reason: 'projection-failed'; message: string };

export function classifyProjectToSketchOutcome(
  result: ProjectToSketchExecutionResult,
): ProjectToSketchToastOutcome {
  const hasCreatedSketch =
    typeof result.createdSketchId === 'string' &&
    result.createdSketchId.trim().length > 0;

  if (hasCreatedSketch && result.projectedRegionCount >= 0) {
    return {
      kind: 'success',
      sketchId: result.createdSketchId!.trim(),
      regionCount: result.projectedRegionCount,
      suppressRepeatNotice: true,
    };
  }

  if (result.inSketchMode) {
    return { kind: 'warning', reason: 'exit-sketch-first' };
  }

  if (result.selectedSolidCount !== 1) {
    return { kind: 'warning', reason: 'select-one-solid' };
  }

  return {
    kind: 'error',
    reason: 'projection-failed',
    message: result.errorMessage?.trim() || 'Projection failed.',
  };
}
