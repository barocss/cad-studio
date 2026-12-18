export interface EdgeClickEvent {
  entityKind: 'edge' | 'face' | 'body';
  dragDistancePx: number;
  offsetDistanceMm: number;
  clickCount: number;
}

export type EdgeClickOutcome = 'keep-selection' | 'open-offset-face';

export function resolveEdgeRepeatedClick(
  event: EdgeClickEvent,
): EdgeClickOutcome {
  if (!Number.isFinite(event.dragDistancePx) || event.dragDistancePx < 0) {
    throw new RangeError('edgeGuard.invalidDragDistance: dragDistancePx must be a non-negative finite number');
  }
  if (!Number.isFinite(event.offsetDistanceMm)) {
    throw new RangeError('edgeGuard.invalidOffsetDistance: offsetDistanceMm must be a finite number');
  }
  if (!Number.isFinite(event.clickCount) || event.clickCount < 1) {
    throw new RangeError('edgeGuard.invalidClickCount: clickCount must be a finite number >= 1');
  }
  if (event.entityKind === 'edge') {
    return 'keep-selection';
  }
  if (event.dragDistancePx < 4 || Math.abs(event.offsetDistanceMm) <= 1e-4) {
    return 'keep-selection';
  }
  if (event.clickCount >= 2 && event.entityKind === 'face') {
    return 'open-offset-face';
  }
  return 'keep-selection';
}
