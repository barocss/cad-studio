import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export type DrivingDimension3dKind = 'parallel-face-distance' | 'circle-diameter' | 'edge-length';

export interface DrivingDimension3dDraft {
  readonly id: string;
  readonly kind: DrivingDimension3dKind;
  readonly targetIds: readonly string[];
  readonly valueMm: number;
  readonly parameterName?: string;
}

export interface Dimension3dValidation {
  readonly ok: boolean;
  readonly error?: string;
  readonly draft?: DrivingDimension3dDraft;
}

const REQUIRED_TARGETS: Record<DrivingDimension3dKind, number> = {
  'parallel-face-distance': 2,
  'circle-diameter': 1,
  'edge-length': 1,
};

/**
 * Validates and constructs a 3D driving dimension draft picked directly from
 * faces, circles, or edges in the 3D viewport (distinct from read-only measurements).
 */
export function createDrivingDimension3dDraft(input: DrivingDimension3dDraft): Dimension3dValidation {
  const required = REQUIRED_TARGETS[input.kind];
  const targets = input.targetIds.map(id => id.trim()).filter(id => id.length > 0);
  if (targets.length !== required) {
    return {
      ok: false,
      error: studioT(loadStudioLocale(), 'measure.requiresTargets', { kind: input.kind, count: required }),
    };
  }
  const invalidValue = input.kind === 'parallel-face-distance'
    ? !Number.isFinite(input.valueMm) || input.valueMm < 0
    : !Number.isFinite(input.valueMm) || input.valueMm <= 0;
  if (invalidValue) {
    return {
      ok: false,
      error: input.kind === 'parallel-face-distance'
        ? 'Dimension value must be a non-negative finite number'
        : 'Dimension value must be a positive finite number',
    };
  }
  return {
    ok: true,
    draft: {
      ...input,
      targetIds: targets,
    },
  };
}
