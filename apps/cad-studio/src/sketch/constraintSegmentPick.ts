export interface ConstraintPickTarget {
  entityId: string;
  edgeIndex: number | null;
  pickKey: string;
}

export function resolveConstraintPickTarget(
  entityId: string,
  hitEdgeIndex: number | null | undefined,
  existingSelections: readonly ConstraintPickTarget[],
): ConstraintPickTarget[] {
  const edgeIndex =
    typeof hitEdgeIndex === 'number' && Number.isInteger(hitEdgeIndex) && hitEdgeIndex >= 0
      ? hitEdgeIndex
      : null;

  const pickKey = edgeIndex !== null ? `${entityId}:edge:${edgeIndex}` : entityId;
  if (existingSelections.some((item) => item.pickKey === pickKey)) {
    return [...existingSelections];
  }

  return [...existingSelections, { entityId, edgeIndex, pickKey }].slice(-2);
}
