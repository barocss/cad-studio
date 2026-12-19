export type PartPlacementStatus = 'unplaced' | 'partial' | 'constrained';

export interface ConstraintSetDescriptor {
  id: string;
  name: string;
  activeMateIds: readonly string[];
}

export function classifyPartPlacementStatus(
  isPlaced: boolean,
  remainingDof: number,
): PartPlacementStatus {
  if (!Number.isFinite(remainingDof) || remainingDof < 0) {
    throw new RangeError(
      `remainingDof must be a finite non-negative number (received ${remainingDof})`,
    );
  }
  if (!isPlaced) return 'unplaced';
  if (remainingDof === 0) return 'constrained';
  return 'partial';
}

export function switchActiveConstraintSet(
  sets: readonly ConstraintSetDescriptor[],
  targetSetId: string,
): ConstraintSetDescriptor | null {
  return sets.find((set) => set.id === targetSetId) ?? null;
}
