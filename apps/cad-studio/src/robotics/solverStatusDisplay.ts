export type MechanismDisplayState = 'movable' | 'redundant-ok' | 'fully-constrained' | 'blocked';

export interface SolverStatusInput {
  readonly rawOverConstrained: boolean;
  readonly movableJointCount: number;
  readonly motionPass: boolean;
  readonly redundantMateIds?: readonly string[];
  readonly dof: number;
  /** Number of closed kinematic cycles in the mechanism (`0` for open-loop serial/tree chains). */
  readonly kinematicLoopCount?: number;
}

export interface SolverStatusSummary {
  readonly state: MechanismDisplayState;
  readonly isError: boolean;
  readonly redundantMateIds: readonly string[];
  readonly dof: number;
}

/**
 * Reconciles raw solver over-constrained flags with verified mechanism mobility so
 * valid samples (e.g. 6-DOF, SCARA, Cartesian gantry) show a clear non-error state
 * while still identifying redundant mates/joints.
 * Open-loop acyclic chains (`kinematicLoopCount === 0` and no explicit redundant mate IDs)
 * with positive DOF report `'movable'` without false `(중복 구속)`.
 */
export function resolveMechanismSolverDisplay(input: SolverStatusInput): SolverStatusSummary {
  const safeDof = Math.max(0, Math.trunc(input.dof));
  const redundantMateIds = [...(input.redundantMateIds ?? [])];

  if (input.rawOverConstrained) {
    if (input.motionPass && input.movableJointCount > 0) {
      if (input.kinematicLoopCount === 0 && redundantMateIds.length === 0 && safeDof > 0) {
        return {
          state: 'movable',
          isError: false,
          redundantMateIds: [],
          dof: safeDof,
        };
      }
      return {
        state: 'redundant-ok',
        isError: false,
        redundantMateIds,
        dof: safeDof,
      };
    }
    return {
      state: 'blocked',
      isError: true,
      redundantMateIds,
      dof: safeDof,
    };
  }

  if (safeDof === 0) {
    return {
      state: 'fully-constrained',
      isError: false,
      redundantMateIds: [],
      dof: 0,
    };
  }

  return {
    state: 'movable',
    isError: false,
    redundantMateIds: [],
    dof: safeDof,
  };
}
