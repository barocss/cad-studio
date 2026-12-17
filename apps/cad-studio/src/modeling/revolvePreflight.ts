export interface RevolvePreflightInput {
  hasProfile: boolean;
  profileClosed: boolean;
  hasAxis: boolean;
  axisDegenerate: boolean;
  axisCrossesProfile: boolean;
  angleDeg: number;
}

export type RevolveBlockerCode =
  | 'profile-missing'
  | 'profile-open'
  | 'axis-missing'
  | 'axis-degenerate'
  | 'axis-intersects-profile'
  | 'invalid-angle';

export interface RevolvePreflightResult {
  canApply: boolean;
  blockers: RevolveBlockerCode[];
  primaryHintKey: string | null;
}

export function evaluateRevolvePreflight(
  input: RevolvePreflightInput,
): RevolvePreflightResult {
  const blockers: RevolveBlockerCode[] = [];

  if (!input.hasProfile) {
    blockers.push('profile-missing');
  } else if (!input.profileClosed) {
    blockers.push('profile-open');
  }

  if (!input.hasAxis) {
    blockers.push('axis-missing');
  } else if (input.axisDegenerate) {
    blockers.push('axis-degenerate');
  } else if (input.axisCrossesProfile) {
    blockers.push('axis-intersects-profile');
  }

  if (!Number.isFinite(input.angleDeg) || input.angleDeg <= 0 || input.angleDeg > 360) {
    blockers.push('invalid-angle');
  }

  return {
    canApply: blockers.length === 0,
    blockers,
    primaryHintKey: blockers.length > 0 ? `revolve.blocker.${blockers[0]}` : null,
  };
}
