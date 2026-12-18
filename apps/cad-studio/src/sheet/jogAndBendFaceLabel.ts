export type SheetLocale = 'en' | 'ko';

export const SHEET_I18N_KEYS = {
  jogOffsetNonPositive: 'sheet.jog.offsetNonPositive',
  jogOffsetTooLarge: 'sheet.jog.offsetTooLarge',
  jogMaxInvalid: 'sheet.jog.maxInvalid',
  selectionBendFace: 'sheet.selection.bendFace',
  selectionHole: 'sheet.selection.hole',
  selectionBendFaceChip: 'sheet.selection.bendFaceChip',
  selectionHoleChip: 'sheet.selection.holeChip',
} as const;

export interface JogOffsetValidation {
  valid: boolean;
  reason: string | null;
  reasonKey: string | null;
  clampedSilently: false;
}

const JOG_MESSAGES: Record<SheetLocale, { nonPositive: string; tooLarge: string; maxInvalid: string }> = {
  en: {
    nonPositive: 'Jog step offset must be greater than 0 mm.',
    tooLarge: 'Jog step offset exceeds the maximum allowed sheet limit.',
    maxInvalid: 'Jog maximum offset limit must be a positive finite number.',
  },
  ko: {
    nonPositive: '조그 오프셋은 0 mm보다 커야 합니다.',
    tooLarge: '조그 오프셋이 허용 최대 판금 범위를 초과합니다.',
    maxInvalid: '조그 최대 오프셋 한계는 양의 유한한 숫자여야 합니다.',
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
  if (!Number.isFinite(maxOffsetMm) || maxOffsetMm <= 0) {
    return {
      valid: false,
      reason: copy.maxInvalid,
      reasonKey: SHEET_I18N_KEYS.jogMaxInvalid,
      clampedSilently: false,
    };
  }
  if (!Number.isFinite(offsetMm) || offsetMm <= 0) {
    return {
      valid: false,
      reason: copy.nonPositive,
      reasonKey: SHEET_I18N_KEYS.jogOffsetNonPositive,
      clampedSilently: false,
    };
  }
  if (offsetMm > maxOffsetMm) {
    return {
      valid: false,
      reason: copy.tooLarge,
      reasonKey: SHEET_I18N_KEYS.jogOffsetTooLarge,
      clampedSilently: false,
    };
  }
  return { valid: true, reason: null, reasonKey: null, clampedSilently: false };
}

export function assertValidJogStepOffset(
  offsetMm: number,
  maxOffsetMm: number,
  locale: SheetLocale = 'en',
): number {
  const result = validateJogStepOffset(offsetMm, maxOffsetMm, locale);
  if (!result.valid) {
    throw new RangeError(result.reason ?? JOG_MESSAGES[locale].nonPositive);
  }
  return offsetMm;
}

export function formatCylindricalFaceChipLabel(options: {
  isSheetBendFace: boolean;
  radiusMm: number;
  locale: SheetLocale;
}): string {
  if (!Number.isFinite(options.radiusMm) || options.radiusMm <= 0) {
    throw new RangeError('Cylindrical face radius must be a positive finite number.');
  }
  const copy = SELECTION_CHIP_LABELS[options.locale];
  if (options.isSheetBendFace) {
    return `${copy.bendFace} · R${Number(options.radiusMm.toFixed(2))} mm`;
  }
  const diameterMm = Number((options.radiusMm * 2).toFixed(2));
  return `${copy.hole} · Ø ${diameterMm} mm`;
}
