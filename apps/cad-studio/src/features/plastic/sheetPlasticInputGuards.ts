import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../../i18n/studioI18n';

export type SheetPlasticDepthTool = 'dimple' | 'halfShear';

const MIN_DEPTH_MM: Readonly<Record<SheetPlasticDepthTool, number>> = {
  dimple: 0.5,
  halfShear: 0.2,
};

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

export interface SheetDepthValidationResult {
  valid: boolean;
  silentlyClamped: false;
  minRecommendedMm: number;
  code: 'DEPTH_NON_POSITIVE' | 'DEPTH_BELOW_MIN' | null;
  messageKey:
    | 'plastic.input.depthNonPositive'
    | 'plastic.input.depthBelowMin'
    | null;
  message: string | null;
}

export function validateDimpleOrHalfShearDepth(
  tool: SheetPlasticDepthTool,
  rawValue: number | string,
  localeInput?: string,
): SheetDepthValidationResult {
  const locale = resolveLocale(localeInput);
  const minMm = MIN_DEPTH_MM[tool];
  const labelKey =
    tool === 'dimple'
      ? 'plastic.input.dimpleDepth'
      : 'plastic.input.halfShearDepth';
  const label = studioT(locale, labelKey);
  const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      silentlyClamped: false,
      minRecommendedMm: minMm,
      code: 'DEPTH_NON_POSITIVE',
      messageKey: 'plastic.input.depthNonPositive',
      message: studioT(locale, 'plastic.input.depthNonPositive', {
        label,
        minMm,
      }),
    };
  }

  if (parsed < minMm) {
    return {
      valid: false,
      silentlyClamped: false,
      minRecommendedMm: minMm,
      code: 'DEPTH_BELOW_MIN',
      messageKey: 'plastic.input.depthBelowMin',
      message: studioT(locale, 'plastic.input.depthBelowMin', {
        label,
        minMm,
      }),
    };
  }

  return {
    valid: true,
    silentlyClamped: false,
    minRecommendedMm: minMm,
    code: null,
    messageKey: null,
    message: null,
  };
}

export function assertValidDimpleOrHalfShearDepth(
  tool: SheetPlasticDepthTool,
  rawValue: number | string,
  localeInput?: string,
): number {
  const result = validateDimpleOrHalfShearDepth(tool, rawValue, localeInput);
  if (!result.valid) {
    throw new RangeError(
      result.message ?? `Invalid ${tool} depth: ${String(rawValue)}`,
    );
  }
  return typeof rawValue === 'number' ? rawValue : Number(rawValue);
}

export interface CrushRibLengthValidationResult {
  valid: boolean;
  mode: 'auto' | 'explicit' | 'invalid';
  code: 'CRUSH_RIB_LENGTH_NEGATIVE' | null;
  messageKey: 'plastic.input.crushRibNegative' | null;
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
      messageKey: 'plastic.input.crushRibNegative',
      allowPreview: false,
      allowApply: false,
      message: studioT(locale, 'plastic.input.crushRibNegative'),
    };
  }

  return {
    valid: true,
    mode: parsed === 0 ? 'auto' : 'explicit',
    code: null,
    messageKey: null,
    allowPreview: true,
    allowApply: true,
    message: null,
  };
}

export function assertValidCrushRibLength(
  rawValue: number | string,
  localeInput?: string,
): number {
  const result = validateCrushRibLength(rawValue, localeInput);
  if (!result.valid) {
    throw new RangeError(
      result.message ?? `Invalid crush rib length: ${String(rawValue)}`,
    );
  }
  return typeof rawValue === 'number' ? rawValue : Number(rawValue);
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
