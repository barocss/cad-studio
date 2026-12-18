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

function assertNonNegativeFinite(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number, got ${value}`);
  }
  return value;
}

export function computeSketchTopBarLayout(
  input: SketchTopBarLayoutInput,
): SketchTopBarLayout {
  const barWidthPx = assertNonNegativeFinite('barWidthPx', input.barWidthPx);
  const undoRedoWidthPx = assertNonNegativeFinite('undoRedoWidthPx', input.undoRedoWidthPx);
  const aiButtonWidthPx = assertNonNegativeFinite('aiButtonWidthPx', input.aiButtonWidthPx);
  const badgeTextWidthPx = assertNonNegativeFinite('badgeTextWidthPx', input.badgeTextWidthPx);
  const gap = input.gapPx === undefined ? 12 : assertNonNegativeFinite('gapPx', input.gapPx);

  const pinnedWidth = undoRedoWidthPx + aiButtonWidthPx + gap * 2;
  const availableBadgeWidthPx = Math.max(0, Math.floor(barWidthPx - pinnedWidth));

  return {
    keepUndoRedoVisible: true,
    keepAiButtonVisible: true,
    availableBadgeWidthPx,
    shouldTruncateBadges: badgeTextWidthPx > availableBadgeWidthPx,
  };
}
