export interface DofRelationSpec {
  id: string;
  driverJointId: string;
  drivenJointId: string;
  ratio: number;
  offset?: number;
}

export interface AsBuiltMateRecord {
  id: string;
  partA: string;
  partB: string;
  kind: 'fastened' | 'revolute' | 'prismatic';
  preservesPose: true;
  capturedTransform: readonly number[];
}

export function evaluateDofRelation(
  relation: DofRelationSpec,
  driverValue: number,
): number {
  const offset = Number.isFinite(relation.offset) ? relation.offset! : 0;
  return driverValue * relation.ratio + offset;
}

export function createAsBuiltMateRecord(
  id: string,
  partA: string,
  partB: string,
  kind: AsBuiltMateRecord['kind'],
  currentRelativeTransform: readonly number[],
): AsBuiltMateRecord {
  return {
    id,
    partA,
    partB,
    kind,
    preservesPose: true,
    capturedTransform: [...currentRelativeTransform],
  };
}
