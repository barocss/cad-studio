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

export interface PartsShortcutEventLike {
  readonly code: string;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly key?: string;
}

function assertFinite(value: number, name: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
  return value;
}

function assertFiniteNonNegative(value: number, name: string): number {
  assertFinite(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be >= 0`);
  }
  return value;
}

function assertFinitePositive(value: number, name: string): number {
  assertFinite(value, name);
  if (value <= 0) {
    throw new RangeError(`${name} must be > 0`);
  }
  return value;
}

function assertValidBox(box: Box2D, name: string): void {
  assertFinite(box.x, `${name}.x`);
  assertFinite(box.y, `${name}.y`);
  assertFinitePositive(box.width, `${name}.width`);
  assertFinitePositive(box.height, `${name}.height`);
}

export function isImeComposingEvent(event: PartsShortcutEventLike): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229 || event.key === 'Process';
}

export function resolvePartsDropdownKeyboardAction(
  event: PartsShortcutEventLike,
  current: PartsDropdownId,
): PartsDropdownAction | null {
  if (isImeComposingEvent(event)) {
    return null;
  }
  if (current !== null && event.code === 'Escape') {
    return { type: 'ESCAPE' };
  }
  return null;
}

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
  assertValidBox(floatingBox, 'floatingBox');
  assertValidBox(viewCubeBox, 'viewCubeBox');
  const gap = assertFiniteNonNegative(gapPx, 'gapPx');

  const overlapX =
    floatingBox.x < viewCubeBox.x + viewCubeBox.width + gap &&
    floatingBox.x + floatingBox.width + gap > viewCubeBox.x;
  const overlapY =
    floatingBox.y < viewCubeBox.y + viewCubeBox.height + gap &&
    floatingBox.y + floatingBox.height + gap > viewCubeBox.y;

  if (!overlapX || !overlapY) {
    return { box: floatingBox, adjusted: false };
  }

  const shiftedX = viewCubeBox.x - floatingBox.width - gap;
  if (shiftedX < 0) {
    throw new RangeError(
      `Cannot place floating panel (width ${floatingBox.width}) clear of ViewCube (x ${viewCubeBox.x}) with gap ${gap} without overflowing left edge`,
    );
  }

  return {
    box: {
      ...floatingBox,
      x: shiftedX,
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
  const safeViewportHeight = assertFinitePositive(viewportHeight, 'viewportHeight');
  const safeToolbarHeight = assertFiniteNonNegative(bottomToolbarHeight, 'bottomToolbarHeight');
  const safeDesiredHeight = assertFinitePositive(desiredHeight, 'desiredHeight');
  const safeTopMargin = assertFiniteNonNegative(topMargin, 'topMargin');
  const safeBottomGap = assertFiniteNonNegative(bottomGap, 'bottomGap');

  const safeBottom = safeViewportHeight - safeToolbarHeight - safeBottomGap;
  const available = safeBottom - safeTopMargin;
  if (available <= 0) {
    throw new RangeError(
      `Insufficient vertical space (${available}px) between topMargin (${safeTopMargin}px) and bottom toolbar`,
    );
  }
  if (safeDesiredHeight > available) {
    throw new RangeError(
      `desiredHeight (${safeDesiredHeight}px) exceeds available height (${available}px) above bottom toolbar`,
    );
  }

  const top = safeBottom - safeDesiredHeight;
  return {
    top,
    maxHeight: available,
    autoScrollIntoView: true,
    clearOfBottomToolbar: top + safeDesiredHeight <= safeBottom,
  };
}
