export interface PatternFaceSelection {
  faceId: string;
  featureId?: string | null;
  featureKind?: string | null;
}

export interface LinearPatternStartState {
  isToolActive: boolean;
  patternKind: 'linear-cut' | 'linear-join' | 'linear-body';
  preselectedFaces: readonly PatternFaceSelection[];
  newlyPickedFace?: PatternFaceSelection | null;
}

export type LinearPatternTransition =
  | { status: 'open-dialog'; patternKind: LinearPatternStartState['patternKind']; targetFaceIds: string[]; targetFeatureId: string | null }
  | { status: 'waiting-for-face'; hintKey: 'pattern.pickFeatureFace' }
  | { status: 'inactive' };

export function resolveLinearPatternAutoStart(
  state: LinearPatternStartState,
): LinearPatternTransition {
  if (!state.isToolActive) {
    return { status: 'inactive' };
  }

  const candidates = state.newlyPickedFace
    ? [state.newlyPickedFace]
    : [...state.preselectedFaces];

  const valid = candidates.filter((f) => f && f.faceId.trim().length > 0);
  if (valid.length === 0) {
    return { status: 'waiting-for-face', hintKey: 'pattern.pickFeatureFace' };
  }

  const firstWithFeature = valid.find((f) => typeof f.featureId === 'string' && f.featureId.trim().length > 0);

  return {
    status: 'open-dialog',
    patternKind: state.patternKind,
    targetFaceIds: valid.map((f) => f.faceId),
    targetFeatureId: firstWithFeature?.featureId?.trim() ?? null,
  };
}
