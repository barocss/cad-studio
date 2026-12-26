import type { Mate } from '@barocss/cad-model/assembly';

export type MateWithSuppression = Mate & { suppressed?: boolean };

/** True when an assembly mate is temporarily suppressed in Studio (excluded from solver, DOF, and joint tree) (#1758). */
export function isMateSuppressed(mate: Mate | null | undefined): boolean {
  return Boolean(mate && (mate as MateWithSuppression).suppressed);
}

/** Filters out suppressed mates while preserving original order for solver/DOF/joint-tree evaluation (#1758). */
export function activeMatesOnly(mates: readonly Mate[] | undefined): Mate[] {
  if (!mates?.length) return [];
  return mates.filter(m => !isMateSuppressed(m));
}
