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

function assertNonEmptyId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new RangeError(`${label} must be a non-empty string`);
  }
  return trimmed;
}

export function evaluateDofRelation(
  relation: DofRelationSpec,
  driverValue: number,
): number {
  assertNonEmptyId(relation.id, 'relation.id');
  assertNonEmptyId(relation.driverJointId, 'relation.driverJointId');
  assertNonEmptyId(relation.drivenJointId, 'relation.drivenJointId');
  if (!Number.isFinite(driverValue)) {
    throw new RangeError(`driverValue must be a finite number (got ${driverValue})`);
  }
  if (!Number.isFinite(relation.ratio)) {
    throw new RangeError(`relation.ratio must be a finite number (got ${relation.ratio})`);
  }
  if (relation.offset !== undefined && !Number.isFinite(relation.offset)) {
    throw new RangeError(`relation.offset must be a finite number when provided (got ${relation.offset})`);
  }
  const offset = relation.offset ?? 0;
  return driverValue * relation.ratio + offset;
}

export function createAsBuiltMateRecord(
  id: string,
  partA: string,
  partB: string,
  kind: AsBuiltMateRecord['kind'],
  currentRelativeTransform: readonly number[],
): AsBuiltMateRecord {
  const normId = assertNonEmptyId(id, 'id');
  const normA = assertNonEmptyId(partA, 'partA');
  const normB = assertNonEmptyId(partB, 'partB');
  if (normA === normB) {
    throw new RangeError(`As-Built mate cannot reference the same part (${normA})`);
  }
  if (currentRelativeTransform.length === 0) {
    throw new RangeError('currentRelativeTransform must not be empty');
  }
  for (let i = 0; i < currentRelativeTransform.length; i++) {
    if (!Number.isFinite(currentRelativeTransform[i])) {
      throw new RangeError(
        `currentRelativeTransform[${i}] must be finite (got ${currentRelativeTransform[i]})`,
      );
    }
  }
  return {
    id: normId,
    partA: normA,
    partB: normB,
    kind,
    preservesPose: true,
    capturedTransform: [...currentRelativeTransform],
  };
}
