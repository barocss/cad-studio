export interface OverlayBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ViewportSafeMargins {
  viewportWidth: number;
  viewportHeight: number;
  topReservePx: number;
  bottomToolbarPx: number;
  viewCubeReservePx: number;
}

export interface ShortcutKeyLike {
  code?: string;
  key?: string;
  keyCode?: number;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

function assertPositiveFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite positive number (received ${String(value)}).`);
  }
  return value;
}

function assertNonNegativeFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number (received ${String(value)}).`);
  }
  return value;
}

export function clampFloatingInputBox(
  box: OverlayBox,
  margins: ViewportSafeMargins,
): OverlayBox {
  const width = assertPositiveFinite(box.width, 'box.width');
  const height = assertPositiveFinite(box.height, 'box.height');
  const preferredLeft = Number.isFinite(box.left)
    ? box.left
    : (() => {
        throw new RangeError(`box.left must be a finite number (received ${String(box.left)}).`);
      })();
  const preferredTop = Number.isFinite(box.top)
    ? box.top
    : (() => {
        throw new RangeError(`box.top must be a finite number (received ${String(box.top)}).`);
      })();

  const viewportWidth = assertPositiveFinite(margins.viewportWidth, 'margins.viewportWidth');
  const viewportHeight = assertPositiveFinite(margins.viewportHeight, 'margins.viewportHeight');
  const topReservePx = assertNonNegativeFinite(margins.topReservePx, 'margins.topReservePx');
  const bottomToolbarPx = assertNonNegativeFinite(margins.bottomToolbarPx, 'margins.bottomToolbarPx');
  const viewCubeReservePx = assertNonNegativeFinite(margins.viewCubeReservePx, 'margins.viewCubeReservePx');

  const minLeft = 8;
  const maxLeft = viewportWidth - viewCubeReservePx - width;
  if (maxLeft < minLeft) {
    throw new RangeError(
      `Viewport width (${viewportWidth}px) cannot fit overlay width (${width}px) with ViewCube reserve (${viewCubeReservePx}px).`,
    );
  }
  const maxTop = viewportHeight - bottomToolbarPx - height;
  if (maxTop < topReservePx) {
    throw new RangeError(
      `Viewport height (${viewportHeight}px) cannot fit overlay height (${height}px) within safe vertical margins (${topReservePx}px top, ${bottomToolbarPx}px bottom).`,
    );
  }

  const left = Math.max(minLeft, Math.min(preferredLeft, maxLeft));
  const top = Math.max(topReservePx, Math.min(preferredTop, maxTop));
  return {
    top,
    left,
    width,
    height,
  };
}

export function isImeSafeShortcutEvent(
  event: ShortcutKeyLike,
  expectedCodes: readonly string[],
): boolean {
  if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) {
    return false;
  }
  if (!event.code) {
    return false;
  }
  return expectedCodes.includes(event.code);
}

export function shouldReserveUndoSlot(): true {
  return true;
}

export function resolveArmedToolStartMode(hasAutoStartHandler: boolean): 'auto-start' | 'click-to-confirm' {
  return hasAutoStartHandler ? 'auto-start' : 'click-to-confirm';
}
