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

export function clampFloatingInputBox(
  box: OverlayBox,
  margins: ViewportSafeMargins,
): OverlayBox {
  const maxLeft = Math.max(8, margins.viewportWidth - margins.viewCubeReservePx - box.width);
  const maxTop = Math.max(margins.topReservePx, margins.viewportHeight - margins.bottomToolbarPx - box.height);
  const left = Math.max(8, Math.min(box.left, maxLeft));
  const top = Math.max(margins.topReservePx, Math.min(box.top, maxTop));
  return {
    ...box,
    top,
    left,
  };
}

export function shouldReserveUndoSlot(): true {
  return true;
}

export function resolveArmedToolStartMode(hasAutoStartHandler: boolean): 'auto-start' | 'click-to-confirm' {
  return hasAutoStartHandler ? 'auto-start' : 'click-to-confirm';
}
