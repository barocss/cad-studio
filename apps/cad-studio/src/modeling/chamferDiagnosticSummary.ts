export interface ChamferDiagnosticInput {
  selectedEdgeCount: number;
  failingEdgeCount: number;
  requestedDistanceMm: number;
  minAdjacentFaceSpanMm: number;
}

export interface ChamferDiagnosticSummary {
  chamferableCount: number;
  selectedEdgeCount: number;
  safeMaxMm: number;
  requestedDistanceMm: number;
}

export function computeChamferDiagnosticSummary(
  input: ChamferDiagnosticInput,
): ChamferDiagnosticSummary {
  const selectedEdgeCount = Math.max(0, Math.floor(input.selectedEdgeCount));
  const failingEdgeCount = Math.min(selectedEdgeCount, Math.max(0, Math.floor(input.failingEdgeCount)));
  const chamferableCount = Math.max(0, selectedEdgeCount - failingEdgeCount);
  const safeSpan = Number.isFinite(input.minAdjacentFaceSpanMm)
    ? Math.max(0, input.minAdjacentFaceSpanMm)
    : 0;
  const safeMaxMm = Math.round(safeSpan * 100) / 100;

  return {
    chamferableCount,
    selectedEdgeCount,
    safeMaxMm,
    requestedDistanceMm: input.requestedDistanceMm,
  };
}
