export type SheetLocale = 'en' | 'ko';

export interface JogOffsetValidation {
  valid: boolean;
  reason: string | null;
  clampedSilently: false;
}

const JOG_MESSAGES: Record<SheetLocale, { nonPositive: string; tooLarge: string }> = {
  en: {
    nonPositive: 'Jog step offset must be greater than 0 mm.',
    tooLarge: 'Jog step offset exceeds the maximum allowed sheet limit.',
  },
  ko: {
    nonPositive: '조그 오프셋은 0 mm보다 커야 합니다.',
    tooLarge: '조그 오프셋이 허용 최대 판금 범위를 초과합니다.',
  },
};

const SELECTION_CHIP_LABELS: Record<SheetLocale, { bendFace: string; hole: string }> = {
  en: {
    bendFace: 'Bend face',
    hole: 'Hole',
  },
  ko: {
    bendFace: '굽힘 면',
    hole: '구멍',
  },
};

export function validateJogStepOffset(
  offsetMm: number,
  maxOffsetMm: number,
  locale: SheetLocale,
): JogOffsetValidation {
  const copy = JOG_MESSAGES[locale];
  if (!Number.isFinite(offsetMm) || offsetMm <= 0) {
    return { valid: false, reason: copy.nonPositive, clampedSilently: false };
  }
  if (Number.isFinite(maxOffsetMm) && maxOffsetMm > 0 && offsetMm > maxOffsetMm) {
    return { valid: false, reason: copy.tooLarge, clampedSilently: false };
  }
  return { valid: true, reason: null, clampedSilently: false };
}

export function formatCylindricalFaceChipLabel(options: {
  isSheetBendFace: boolean;
  radiusMm: number;
  locale: SheetLocale;
}): string {
  const copy = SELECTION_CHIP_LABELS[options.locale];
  if (options.isSheetBendFace) {
    return `${copy.bendFace} · R${Number(options.radiusMm.toFixed(2))} mm`;
  }
  const diameterMm = Number((options.radiusMm * 2).toFixed(2));
  return `${copy.hole} · Ø ${diameterMm} mm`;
}
