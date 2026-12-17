export const TOOL_PANEL_Z_INDEX = 40;
export const GUIDANCE_POPOVER_Z_INDEX = 60;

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

export function resolveSheetFloatingRect(
  rect: SheetFloatingRect,
  bounds: SheetSafeBounds,
): SheetFloatingRect {
  const minLeft = Math.max(8, bounds.recoveryBadgeRightPx + 12);
  const maxLeft = Math.max(minLeft, bounds.viewportWidth - bounds.viewCubeReservePx - rect.width);
  const minTop = Math.max(8, bounds.recoveryBadgeBottomPx + 8);
  const maxTop = Math.max(minTop, bounds.viewportHeight - bounds.footerReservePx - rect.height);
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
  return popoverZ > panelZ;
}

export function computeErrorBoxMaxHeightPx(containerHeightPx: number, footerHeightPx: number): number {
  return Math.max(96, containerHeightPx - footerHeightPx - 16);
}
