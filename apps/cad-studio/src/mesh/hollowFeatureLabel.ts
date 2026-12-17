export type HollowLabelLocale = 'en' | 'ko';

const HOLLOW_FEATURE_PREFIX: Record<HollowLabelLocale, string> = {
  en: 'Hollow',
  ko: '속 비우기',
};

const HOLLOW_TOAST_PREFIX: Record<HollowLabelLocale, Record<'undo' | 'redo', string>> = {
  en: {
    undo: 'Undid',
    redo: 'Redid',
  },
  ko: {
    undo: '실행 취소됨',
    redo: '다시 실행됨',
  },
};

export function formatHollowFeatureLabel(
  wallThicknessMm: number,
  locale: HollowLabelLocale = 'en',
): string {
  const safeWall =
    Number.isFinite(wallThicknessMm) && wallThicknessMm > 0
      ? Math.round(wallThicknessMm * 100) / 100
      : 2;

  return `${HOLLOW_FEATURE_PREFIX[locale]} ${safeWall} mm`;
}

export function formatHollowUndoToast(
  action: 'undo' | 'redo',
  wallThicknessMm: number,
  locale: HollowLabelLocale = 'en',
): string {
  const feature = formatHollowFeatureLabel(wallThicknessMm, locale);
  return `${HOLLOW_TOAST_PREFIX[locale][action]}: ${feature}`;
}
