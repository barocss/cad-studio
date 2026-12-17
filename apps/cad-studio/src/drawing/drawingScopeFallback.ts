export type DrawingTargetScope = 'root' | 'assembly';

export interface DrawingScopeResolution {
  readonly scope: DrawingTargetScope;
  readonly drawableBodyCount: number;
  readonly hasDrawableGeometry: boolean;
}

export interface AutoDimensionActionTarget {
  readonly route: 'drawing-auto-dimension';
  readonly opensAiChat: false;
}

/**
 * Selects the default drawing projection scope automatically falling back to
 * "assembly" when root bodies are empty but placed instances contain solid bodies.
 */
export function resolveDefaultDrawingScope(
  requestedScope: DrawingTargetScope,
  rootBodyCount: number,
  instanceBodyCount: number,
): DrawingScopeResolution {
  const root = Math.max(0, Math.trunc(rootBodyCount));
  const inst = Math.max(0, Math.trunc(instanceBodyCount));

  if (requestedScope === 'root' && root === 0 && inst > 0) {
    return {
      scope: 'assembly',
      drawableBodyCount: inst,
      hasDrawableGeometry: true,
    };
  }

  const count = requestedScope === 'assembly' ? root + inst : root;
  return {
    scope: requestedScope,
    drawableBodyCount: count,
    hasDrawableGeometry: count > 0,
  };
}

/**
 * Ensures the Auto-Dimension ribbon button routes directly to the drawing
 * dimension command rather than opening the AI chat panel.
 */
export function resolveAutoDimensionAction(): AutoDimensionActionTarget {
  return {
    route: 'drawing-auto-dimension',
    opensAiChat: false,
  };
}
