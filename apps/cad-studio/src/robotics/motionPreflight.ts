export interface JointLimitSpec {
  readonly jointId: string;
  readonly min?: number;
  readonly max?: number;
}

export interface MotionPreflightResult {
  readonly ok: boolean;
  readonly code?: 'LIMITS_MISSING';
  readonly missingJointIds: readonly string[];
  readonly recoveryHint?: string;
}

export interface DofParityCheck {
  readonly jointPanelDof: number;
  readonly solverDof: number;
  readonly matches: boolean;
  readonly canonicalDof: number;
}

/**
 * Verifies that the joint panel and solver report the same non-negative DOF count.
 */
export function checkDofParity(jointPanelDof: number, solverDof: number): DofParityCheck {
  const normalizedPanel = Math.max(0, Math.trunc(jointPanelDof));
  const normalizedSolver = Math.max(0, Math.trunc(solverDof));
  return {
    jointPanelDof: normalizedPanel,
    solverDof: normalizedSolver,
    matches: normalizedPanel === normalizedSolver,
    canonicalDof: normalizedSolver,
  };
}

/**
 * Checks whether all target joints have valid finite min/max limits before motion planning,
 * returning structured LIMITS_MISSING details when any joint lacks limits.
 */
export function preflightDraftMotionLimits(joints: readonly JointLimitSpec[]): MotionPreflightResult {
  const missingJointIds: string[] = [];
  for (const joint of joints) {
    const hasMin = typeof joint.min === 'number' && Number.isFinite(joint.min);
    const hasMax = typeof joint.max === 'number' && Number.isFinite(joint.max);
    if (!hasMin || !hasMax || (joint.min as number) >= (joint.max as number)) {
      missingJointIds.push(joint.jointId);
    }
  }
  if (missingJointIds.length > 0) {
    return {
      ok: false,
      code: 'LIMITS_MISSING',
      missingJointIds,
      recoveryHint: `Set joint limits for: ${missingJointIds.join(', ')}`,
    };
  }
  return { ok: true, missingJointIds: [] };
}
