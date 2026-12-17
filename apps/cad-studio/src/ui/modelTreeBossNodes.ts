export interface FeatureTreeInput {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly booleanOp?: 'new' | 'join' | 'cut' | 'intersect';
  readonly distanceMm?: number;
}

export interface FeatureTreeRow {
  readonly id: string;
  readonly label: string;
  readonly isJoinedBoss: boolean;
}

/**
 * Ensures joined extrude/boss features remain visible in the model tree projection
 * with up-to-date distance labels instead of being hidden inside the parent Union node.
 */
export function buildVisibleFeatureTreeRows(features: readonly FeatureTreeInput[]): FeatureTreeRow[] {
  return features.map(feature => {
    const isJoinedBoss =
      feature.booleanOp === 'join' &&
      (feature.kind === 'extrude' || feature.kind === 'cylinder' || feature.kind === 'boss');
    const label =
      typeof feature.distanceMm === 'number' && Number.isFinite(feature.distanceMm)
        ? `${feature.label} ${Number(feature.distanceMm.toFixed(2))}`
        : feature.label;

    return {
      id: feature.id,
      label,
      isJoinedBoss,
    };
  });
}
