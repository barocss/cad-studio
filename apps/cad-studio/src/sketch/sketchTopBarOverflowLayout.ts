export interface SketchTopBarLayoutInput {
  barWidthPx: number;
  undoRedoWidthPx: number;
  aiButtonWidthPx: number;
  badgeTextWidthPx: number;
  gapPx?: number;
}

export interface SketchTopBarLayout {
  keepUndoRedoVisible: true;
  keepAiButtonVisible: true;
  availableBadgeWidthPx: number;
  shouldTruncateBadges: boolean;
}

export function computeSketchTopBarLayout(
  input: SketchTopBarLayoutInput,
): SketchTopBarLayout {
  const gap = Math.max(8, Number.isFinite(input.gapPx) ? input.gapPx! : 12);
  const pinnedWidth =
    Math.max(0, input.undoRedoWidthPx) +
    Math.max(0, input.aiButtonWidthPx) +
    gap * 2;
  const availableBadgeWidthPx = Math.max(0, Math.floor(input.barWidthPx - pinnedWidth));

  return {
    keepUndoRedoVisible: true,
    keepAiButtonVisible: true,
    availableBadgeWidthPx,
    shouldTruncateBadges: input.badgeTextWidthPx > availableBadgeWidthPx,
  };
}
