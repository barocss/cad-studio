export interface ConstraintDofToastPayload {
  constraintKind: string;
  beforeDof: number;
  afterDof: number;
  didReduceDof: boolean;
  label: string;
}

export function buildConstraintDofToast(
  constraintKind: string,
  beforeDof: number,
  solvedAfterDof: number,
): ConstraintDofToastPayload {
  const safeBefore = Math.max(0, Math.floor(Number.isFinite(beforeDof) ? beforeDof : 0));
  const safeAfter = Math.max(0, Math.floor(Number.isFinite(solvedAfterDof) ? solvedAfterDof : safeBefore));
  const didReduceDof = safeAfter < safeBefore;

  return {
    constraintKind: constraintKind.trim(),
    beforeDof: safeBefore,
    afterDof: safeAfter,
    didReduceDof,
    label: didReduceDof ? `${safeBefore} → ${safeAfter}` : `${safeAfter}`,
  };
}
