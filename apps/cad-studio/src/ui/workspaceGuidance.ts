export interface FirstActionSuggestion {
  readonly id: string;
  readonly commandId: string;
  readonly stepLabel: string;
  readonly description: string;
}

export interface WorkspaceEmptyStateInput {
  readonly hasParts: boolean;
  readonly hasSketches: boolean;
  readonly hasGroundedPart: boolean;
  readonly hasMates: boolean;
  readonly hasDrawingViews: boolean;
}

/** Default toast corner that keeps the top-left toolbar and primary canvas clicks unobstructed. */
export const NON_BLOCKING_TOAST_POSITION = 'bottom-right' as const;

export interface ToastGeometry {
  readonly position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  readonly pointerEvents: 'none' | 'auto';
}

/** Returns whether a toast configuration could block interactive top-left canvas/template clicks. */
export function toastBlocksCanvasClick(toast: ToastGeometry): boolean {
  return toast.position === 'top-left' && toast.pointerEvents !== 'none';
}

/**
 * Returns the primary first-action suggestion for an empty or early-stage workspace:
 * - Design: select a plane → start a sketch.
 * - Assembly: insert a part → ground the base part → add a mate.
 * - Drawing: place a base view.
 */
export function getEmptyWorkspaceFirstAction(
  workspace: string,
  state: WorkspaceEmptyStateInput,
): FirstActionSuggestion | null {
  if (workspace === 'assemble' || workspace === 'assembly') {
    if (!state.hasParts) {
      return {
        id: 'assembly-insert-part',
        commandId: 'insert-part',
        stepLabel: '1. Insert part',
        description: 'Insert a base part, ground it, then connect additional parts with mates.',
      };
    }
    if (!state.hasGroundedPart) {
      return {
        id: 'assembly-ground-part',
        commandId: 'ground',
        stepLabel: '2. Ground base part',
        description: 'Ground one reference part so mates solve predictably.',
      };
    }
    if (!state.hasMates) {
      return {
        id: 'assembly-add-mate',
        commandId: 'mate',
        stepLabel: '3. Add mate',
        description: 'Select two faces to infer and apply the first mate.',
      };
    }
    return null;
  }

  if (workspace === 'drawing') {
    if (!state.hasDrawingViews) {
      return {
        id: 'drawing-base-view',
        commandId: 'drawing-base-view',
        stepLabel: '1. Place base view',
        description: 'Select a model body to project the first drawing view.',
      };
    }
    return null;
  }

  if (!state.hasSketches && !state.hasParts) {
    return {
      id: 'design-start-sketch',
      commandId: 'sketch',
      stepLabel: '1. Select plane & sketch',
      description: 'Pick a reference plane and draw a closed profile to begin modeling.',
    };
  }

  return null;
}

export interface FeatureDiagnostic {
  readonly featureId: string;
  readonly severity: 'error' | 'warning';
  readonly cause: string;
  readonly impact: string;
  readonly fixAction: string;
}

export interface AnnotatedFeatureDiagnostics {
  readonly byFeatureId: ReadonlyMap<string, readonly FeatureDiagnostic[]>;
  readonly firstFailure: FeatureDiagnostic | null;
  readonly totalErrors: number;
  readonly totalWarnings: number;
}

/**
 * Attaches diagnostics directly to their owning feature or instance so failures stay visible
 * in the history tree with cause, impact, and a corrective action instead of vanishing in a toast.
 */
export function attachDiagnosticsToFeatures(
  diagnostics: readonly FeatureDiagnostic[],
): AnnotatedFeatureDiagnostics {
  const map = new Map<string, FeatureDiagnostic[]>();
  let firstFailure: FeatureDiagnostic | null = null;
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const diag of diagnostics) {
    if (!diag.featureId.trim()) continue;
    const list = map.get(diag.featureId) ?? [];
    list.push(diag);
    map.set(diag.featureId, list);
    if (diag.severity === 'error') {
      totalErrors += 1;
      if (!firstFailure) firstFailure = diag;
    } else {
      totalWarnings += 1;
    }
  }

  return {
    byFeatureId: map,
    firstFailure,
    totalErrors,
    totalWarnings,
  };
}
