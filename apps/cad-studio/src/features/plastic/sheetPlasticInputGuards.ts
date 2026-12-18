export type InputGuardLocale = 'en' | 'ko';

export type SheetPlasticDepthTool = 'dimple' | 'halfShear';

const MIN_DEPTH_MM: Record<SheetPlasticDepthTool, number> = {
  dimple: 0.5,
  halfShear: 0.2,
};

const DEPTH_TOOL_LABELS: Record<InputGuardLocale, Record<SheetPlasticDepthTool, string>> = {
  en: {
    dimple: 'Dimple depth',
    halfShear: 'Shear depth',
  },
  ko: {
    dimple: '딤플 깊이',
    halfShear: '하프 시어 깊이',
  },
};

const CRUSH_RIB_NEGATIVE_MESSAGES: Record<InputGuardLocale, string> = {
  en: 'Crush rib length cannot be negative. Enter 0 for auto or a positive value.',
  ko: '크러시 리브 길이는 음수가 될 수 없습니다. 자동(0) 또는 양수를 입력하세요.',
};

function resolveLocale(locale?: string): InputGuardLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export interface SheetDepthValidationResult {
  valid: boolean;
  silentlyClamped: false;
  minRecommendedMm: number;
  code: 'DEPTH_NON_POSITIVE' | 'DEPTH_BELOW_MIN' | null;
  message: string | null;
}

export function validateDimpleOrHalfShearDepth(
  tool: SheetPlasticDepthTool,
  rawValue: number | string,
  localeInput?: string,
): SheetDepthValidationResult {
  const locale = resolveLocale(localeInput);
  const minMm = MIN_DEPTH_MM[tool];
  const label = DEPTH_TOOL_LABELS[locale][tool];
  const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    const messages: Record<InputGuardLocale, string> = {
      en: `${label} must be greater than 0 mm (minimum recommended: ${minMm} mm).`,
      ko: `${label}는 0 mm보다 커야 합니다 (최소 권장: ${minMm} mm).`,
    };
    return {
      valid: false,
      silentlyClamped: false,
      minRecommendedMm: minMm,
      code: 'DEPTH_NON_POSITIVE',
      message: messages[locale],
    };
  }

  if (parsed < minMm) {
    const messages: Record<InputGuardLocale, string> = {
      en: `${label} must be at least ${minMm} mm.`,
      ko: `${label}는 최소 ${minMm} mm 이상이어야 합니다.`,
    };
    return {
      valid: false,
      silentlyClamped: false,
      minRecommendedMm: minMm,
      code: 'DEPTH_BELOW_MIN',
      message: messages[locale],
    };
  }

  return {
    valid: true,
    silentlyClamped: false,
    minRecommendedMm: minMm,
    code: null,
    message: null,
  };
}

export interface CrushRibLengthValidationResult {
  valid: boolean;
  mode: 'auto' | 'explicit' | 'invalid';
  code: 'CRUSH_RIB_LENGTH_NEGATIVE' | null;
  allowPreview: boolean;
  allowApply: boolean;
  message: string | null;
}

export function validateCrushRibLength(
  rawValue: number | string,
  localeInput?: string,
): CrushRibLengthValidationResult {
  const locale = resolveLocale(localeInput);
  const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      valid: false,
      mode: 'invalid',
      code: 'CRUSH_RIB_LENGTH_NEGATIVE',
      allowPreview: false,
      allowApply: false,
      message: CRUSH_RIB_NEGATIVE_MESSAGES[locale],
    };
  }

  return {
    valid: true,
    mode: parsed === 0 ? 'auto' : 'explicit',
    code: null,
    allowPreview: true,
    allowApply: true,
    message: null,
  };
}

export interface NumericDraftEditResult {
  draftValue: string;
  shouldShiftFocus: false;
  isIncomplete: boolean;
}

export function handleNumericFieldDraftEdit(
  previousDraft: string,
  nextInput: string,
): NumericDraftEditResult {
  const trimmed = nextInput.trim();

  if (trimmed === '' || trimmed === '-') {
    return {
      draftValue: trimmed,
      shouldShiftFocus: false,
      isIncomplete: true,
    };
  }

  if (previousDraft === '0' && /^0-\d/.test(trimmed)) {
    return {
      draftValue: trimmed.slice(1),
      shouldShiftFocus: false,
      isIncomplete: false,
    };
  }

  return {
    draftValue: trimmed,
    shouldShiftFocus: false,
    isIncomplete: !Number.isFinite(Number(trimmed)),
  };
}
