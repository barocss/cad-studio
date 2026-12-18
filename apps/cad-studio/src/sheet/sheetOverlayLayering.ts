export const TOOL_PANEL_Z_INDEX = 40;
export const GUIDANCE_POPOVER_Z_INDEX = 60;
export const ERROR_BOX_FOOTER_GAP_PX = 16;

export interface SheetFloatingRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface SheetSafeBounds {
  viewportWidth: number;
  viewportHeight: number;
  recoveryBadgeRightPx: number;
  recoveryBadgeBottomPx: number;
  viewCubeReservePx: number;
  footerReservePx: number;
}

function assertFiniteNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative finite number.`);
  }
}

function assertFinitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
}

export function resolveSheetFloatingRect(
  rect: SheetFloatingRect,
  bounds: SheetSafeBounds,
): SheetFloatingRect {
  if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top)) {
    throw new RangeError('Floating rect origin coordinates must be finite numbers.');
  }
  assertFiniteNonNegative(rect.width, 'Floating rect width');
  assertFiniteNonNegative(rect.height, 'Floating rect height');
  assertFinitePositive(bounds.viewportWidth, 'Viewport width');
  assertFinitePositive(bounds.viewportHeight, 'Viewport height');
  assertFiniteNonNegative(bounds.recoveryBadgeRightPx, 'Recovery badge right reserve');
  assertFiniteNonNegative(bounds.recoveryBadgeBottomPx, 'Recovery badge bottom reserve');
  assertFiniteNonNegative(bounds.viewCubeReservePx, 'ViewCube reserve');
  assertFiniteNonNegative(bounds.footerReservePx, 'Footer reserve');

  const minLeft = Math.max(8, bounds.recoveryBadgeRightPx + 12);
  const maxLeft = bounds.viewportWidth - bounds.viewCubeReservePx - rect.width;
  if (maxLeft < minLeft) {
    throw new RangeError('Viewport width is insufficient to place floating rect clear of badge and ViewCube.');
  }
  const minTop = Math.max(8, bounds.recoveryBadgeBottomPx + 8);
  const maxTop = bounds.viewportHeight - bounds.footerReservePx - rect.height;
  if (maxTop < minTop) {
    throw new RangeError('Viewport height is insufficient to place floating rect clear of badge and footer.');
  }

  return {
    ...rect,
    left: Math.max(minLeft, Math.min(rect.left, maxLeft)),
    top: Math.max(minTop, Math.min(rect.top, maxTop)),
  };
}

export function getSheetPopoverZIndex(): number {
  return GUIDANCE_POPOVER_Z_INDEX;
}

export function isPopoverAboveToolPanel(popoverZ: number, panelZ: number): boolean {
  if (!Number.isFinite(popoverZ) || !Number.isFinite(panelZ)) {
    throw new RangeError('Z-index values must be finite numbers.');
  }
  return popoverZ > panelZ;
}

export function computeErrorBoxMaxHeightPx(containerHeightPx: number, footerHeightPx: number): number {
  assertFiniteNonNegative(containerHeightPx, 'Container height');
  assertFiniteNonNegative(footerHeightPx, 'Footer height');
  const available = containerHeightPx - footerHeightPx - ERROR_BOX_FOOTER_GAP_PX;
  if (available <= 0) {
    throw new RangeError('Container height is insufficient to display error box above the footer.');
  }
  return available;
}
