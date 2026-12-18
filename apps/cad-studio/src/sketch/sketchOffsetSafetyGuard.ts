export interface SketchOffsetCandidate {
  sourceLoopCount: number;
  offsetDistanceMm: number;
  resultVertexCount: number;
  hasNonFiniteCoordinate: boolean;
  snapshotId: string | null;
}

export type SketchOffsetGuardDecision =
  | { ok: true; commitAtomically: true; vertexCount: number }
  | {
      ok: false;
      code: 'INVALID_OFFSET_GEOMETRY' | 'OFFSET_COMPLEXITY_LIMIT';
      rollbackSnapshotId: string | null;
    };

export const MAX_OFFSET_RESULT_VERTICES = 2048;

export function guardSketchOffsetCommit(
  candidate: SketchOffsetCandidate,
): SketchOffsetGuardDecision {
  if (
    candidate.sourceLoopCount <= 0 ||
    !Number.isFinite(candidate.offsetDistanceMm) ||
    candidate.offsetDistanceMm === 0 ||
    candidate.hasNonFiniteCoordinate ||
    candidate.resultVertexCount <= 0
  ) {
    return {
      ok: false,
      code: 'INVALID_OFFSET_GEOMETRY',
      rollbackSnapshotId: candidate.snapshotId,
    };
  }

  if (candidate.resultVertexCount > MAX_OFFSET_RESULT_VERTICES) {
    return {
      ok: false,
      code: 'OFFSET_COMPLEXITY_LIMIT',
      rollbackSnapshotId: candidate.snapshotId,
    };
  }

  return {
    ok: true,
    commitAtomically: true,
    vertexCount: candidate.resultVertexCount,
  };
}
