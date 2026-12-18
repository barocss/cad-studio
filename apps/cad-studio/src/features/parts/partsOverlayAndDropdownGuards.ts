export interface Box2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PartsDropdownId = 'gears' | 'drives' | 'bearingsAndPins' | null;

export type PartsDropdownAction =
  | { type: 'TOGGLE'; menu: Exclude<PartsDropdownId, null> }
  | { type: 'RIBBON_BUTTON_CLICK'; target: string }
  | { type: 'ESCAPE' };

export function reducePartsDropdownState(
  current: PartsDropdownId,
  action: PartsDropdownAction,
): PartsDropdownId {
  switch (action.type) {
    case 'TOGGLE':
      return current === action.menu ? null : action.menu;
    case 'RIBBON_BUTTON_CLICK':
      return null;
    case 'ESCAPE':
      return null;
  }
}

export function resolvePartsFloatingClearOfViewCube(
  floatingBox: Box2D,
  viewCubeBox: Box2D,
  gapPx = 16,
): { box: Box2D; adjusted: boolean } {
  const gap = Number.isFinite(gapPx) && gapPx >= 0 ? gapPx : 16;
  const overlapX =
    floatingBox.x < viewCubeBox.x + viewCubeBox.width + gap &&
    floatingBox.x + floatingBox.width + gap > viewCubeBox.x;
  const overlapY =
    floatingBox.y < viewCubeBox.y + viewCubeBox.height + gap &&
    floatingBox.y + floatingBox.height + gap > viewCubeBox.y;

  if (!overlapX || !overlapY) {
    return { box: floatingBox, adjusted: false };
  }

  return {
    box: {
      ...floatingBox,
      x: Math.max(0, viewCubeBox.x - floatingBox.width - gap),
    },
    adjusted: true,
  };
}

export interface ErrorCardLayoutResult {
  top: number;
  maxHeight: number;
  autoScrollIntoView: true;
  clearOfBottomToolbar: boolean;
}

export function resolvePartsErrorCardLayout(
  viewportHeight: number,
  bottomToolbarHeight: number,
  desiredHeight: number,
  topMargin = 16,
  bottomGap = 12,
): ErrorCardLayoutResult {
  const safeBottom = Math.max(0, viewportHeight - bottomToolbarHeight - bottomGap);
  const available = Math.max(64, safeBottom - topMargin);
  const clampedHeight = Math.min(Math.max(40, desiredHeight), available);
  const top = Math.max(topMargin, safeBottom - clampedHeight);
  return {
    top,
    maxHeight: available,
    autoScrollIntoView: true,
    clearOfBottomToolbar: top + clampedHeight <= safeBottom,
  };
}
