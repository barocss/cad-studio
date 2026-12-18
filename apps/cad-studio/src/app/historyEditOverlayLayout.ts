export interface HistoryEditOverlayInput {
  viewportHeightPx: number;
  bottomTabBarHeightPx: number;
  minMarginPx?: number;
}

export interface HistoryEditOverlayLayout {
  bottomOffsetPx: number;
  zIndex: number;
  isEscSupported: true;
}

export function computeHistoryEditOverlayLayout(
  input: HistoryEditOverlayInput,
): HistoryEditOverlayLayout {
  const safeTabBarHeight = Math.max(0, Number.isFinite(input.bottomTabBarHeightPx) ? input.bottomTabBarHeightPx : 0);
  const safeMargin = Math.max(8, Number.isFinite(input.minMarginPx) ? input.minMarginPx! : 12);
  const maxOffset = Math.max(safeMargin, Math.floor(input.viewportHeightPx * 0.5));

  return {
    bottomOffsetPx: Math.min(maxOffset, safeTabBarHeight + safeMargin),
    zIndex: 60,
    isEscSupported: true,
  };
}

export function resolveHistoryEditKeyAction(
  key: string,
  isEditingFeature: boolean,
): 'cancel-edit' | 'none' {
  if (!isEditingFeature) return 'none';
  if (key === 'Escape') return 'cancel-edit';
  return 'none';
}
