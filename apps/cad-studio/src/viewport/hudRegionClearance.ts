export interface HudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolveNonOverlappingTopOffset(
  preferredTopPx: number,
  reservedTopToolbarBottomPx: number,
  gapPx: number = 12,
): number {
  const safeGap = Math.max(4, Number.isFinite(gapPx) ? gapPx : 12);
  const minTop = Math.max(0, reservedTopToolbarBottomPx + safeGap);
  return Math.max(preferredTopPx, minTop);
}

export function resolveBalloonOffsetFromLabel(
  balloon: { x: number; y: number },
  labelRect: HudRect,
  shiftYPx: number = 18,
): { x: number; y: number } {
  const overlaps =
    balloon.x >= labelRect.x &&
    balloon.x <= labelRect.x + labelRect.width &&
    balloon.y >= labelRect.y &&
    balloon.y <= labelRect.y + labelRect.height;

  if (!overlaps) {
    return { x: balloon.x, y: balloon.y };
  }
  return {
    x: balloon.x,
    y: labelRect.y - Math.max(8, shiftYPx),
  };
}
