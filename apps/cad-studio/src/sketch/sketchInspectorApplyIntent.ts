export interface SketchInspectorApplyInput {
  activeField: 'corner-radius' | 'scale' | 'unknown';
  cornerRadiusMm: number;
  scaleFactor: number;
  defaultScaleFactor?: number;
}

export type SketchInspectorApplyAction =
  | { kind: 'apply-corner-radius'; radiusMm: number }
  | { kind: 'apply-scale'; factor: number }
  | { kind: 'noop'; reason: 'invalid-radius' | 'identity-scale' };

export function resolveSketchInspectorApply(
  input: SketchInspectorApplyInput,
): SketchInspectorApplyAction {
  const defaultScale = input.defaultScaleFactor ?? 1.5;

  if (input.activeField === 'corner-radius') {
    if (!Number.isFinite(input.cornerRadiusMm) || input.cornerRadiusMm <= 0) {
      return { kind: 'noop', reason: 'invalid-radius' };
    }
    return { kind: 'apply-corner-radius', radiusMm: input.cornerRadiusMm };
  }

  if (
    Number.isFinite(input.cornerRadiusMm) &&
    input.cornerRadiusMm > 0 &&
    input.scaleFactor === defaultScale
  ) {
    return { kind: 'apply-corner-radius', radiusMm: input.cornerRadiusMm };
  }

  if (!Number.isFinite(input.scaleFactor) || input.scaleFactor <= 0 || input.scaleFactor === 1) {
    return { kind: 'noop', reason: 'identity-scale' };
  }

  return { kind: 'apply-scale', factor: input.scaleFactor };
}
