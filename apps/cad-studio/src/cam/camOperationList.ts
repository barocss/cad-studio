export type CamOperationKind = 'roughing' | 'finishing' | 'pocket' | 'contour' | 'drill';

export interface CamOperationEntry {
  readonly id: string;
  readonly kind: CamOperationKind;
  readonly name: string;
  readonly toolId: string;
  readonly stepdownMm: number;
  readonly stepoverMm: number;
  readonly enabled: boolean;
  readonly estimatedSeconds: number;
}

export interface CamTimelineSegment {
  readonly operationId: string;
  readonly kind: CamOperationKind;
  readonly startRatio: number;
  readonly endRatio: number;
}

export function toggleCamOperation(
  ops: readonly CamOperationEntry[],
  operationId: string,
): CamOperationEntry[] {
  return ops.map(op => (op.id === operationId ? { ...op, enabled: !op.enabled } : op));
}

export function reorderCamOperation(
  ops: readonly CamOperationEntry[],
  fromIndex: number,
  toIndex: number,
): CamOperationEntry[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ops.length ||
    toIndex >= ops.length ||
    fromIndex === toIndex
  ) {
    return [...ops];
  }
  const next = [...ops];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function assignCamOperationTool(
  ops: readonly CamOperationEntry[],
  operationId: string,
  toolId: string,
): CamOperationEntry[] {
  const cleanTool = toolId.trim();
  if (!cleanTool) return [...ops];
  return ops.map(op => (op.id === operationId ? { ...op, toolId: cleanTool } : op));
}

/**
 * Splits the normalized simulation timeline [0, 1] across enabled CAM operations
 * so the viewport can jump to each operation's in-process stock boundary.
 */
export function buildCamTimelineSegments(ops: readonly CamOperationEntry[]): CamTimelineSegment[] {
  const enabled = ops.filter(op => op.enabled && op.estimatedSeconds > 0);
  const totalSeconds = enabled.reduce((sum, op) => sum + op.estimatedSeconds, 0);
  if (totalSeconds <= 0) return [];

  const segments: CamTimelineSegment[] = [];
  let cursor = 0;
  for (const op of enabled) {
    const startRatio = cursor / totalSeconds;
    cursor += op.estimatedSeconds;
    const endRatio = cursor / totalSeconds;
    segments.push({
      operationId: op.id,
      kind: op.kind,
      startRatio,
      endRatio,
    });
  }
  return segments;
}
