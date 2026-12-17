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
