export type CamGuardLocale = 'en' | 'ko';

export type CamParameterField = 'maxDepthMm' | 'feedRateMmMin' | 'rpm' | 'fzMm' | 'apMm';

export type CamValidationResult =
  | { readonly ok: true; readonly field: CamParameterField; readonly value: number }
  | {
      readonly ok: false;
      readonly field: CamParameterField;
      readonly code: 'invalid-number' | 'must-be-positive' | 'below-min' | 'above-max';
      readonly message: string;
    };

export interface CamParameterBounds {
  readonly min: number;
  readonly max: number;
  readonly label: Record<CamGuardLocale, string>;
}

export const CAM_PARAMETER_BOUNDS: Record<CamParameterField, CamParameterBounds> = {
  maxDepthMm: {
    min: 0.05,
    max: 100,
    label: { en: 'Max depth (mm)', ko: '최대 깊이(mm)' },
  },
  feedRateMmMin: {
    min: 10,
    max: 20000,
    label: { en: 'Feed rate (mm/min)', ko: '이송 속도(mm/min)' },
  },
  rpm: {
    min: 500,
    max: 60000,
    label: { en: 'Spindle RPM', ko: 'RPM' },
  },
  fzMm: {
    min: 0.005,
    max: 2,
    label: { en: 'Feed per tooth fz (mm)', ko: '날당 이송 fz (mm)' },
  },
  apMm: {
    min: 0.2,
    max: 100,
    label: { en: 'Axial depth ap (mm)', ko: '절입 깊이 ap (mm)' },
  },
};

export function parseStrictNumericInput(raw: string | number): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function validateCamParameter(
  field: CamParameterField,
  raw: string | number,
  locale: CamGuardLocale = 'en',
): CamValidationResult {
  const bounds = CAM_PARAMETER_BOUNDS[field];
  const label = bounds.label[locale];
  const parsed = parseStrictNumericInput(raw);

  const messages: Record<
    CamGuardLocale,
    {
      readonly invalid: string;
      readonly positive: string;
      readonly belowMin: string;
      readonly aboveMax: string;
    }
  > = {
    en: {
      invalid: `${label}: enter a valid number`,
      positive: `${label}: value must be greater than 0`,
      belowMin: `${label}: must be at least ${bounds.min}`,
      aboveMax: `${label}: must not exceed ${bounds.max}`,
    },
    ko: {
      invalid: `${label}: 올바른 숫자를 입력하세요`,
      positive: `${label}: 0보다 큰 값을 입력하세요`,
      belowMin: `${label}: 최소 ${bounds.min} 이상이어야 합니다`,
      aboveMax: `${label}: 최대 ${bounds.max} 이하이어야 합니다`,
    },
  };

  const localized = messages[locale];

  if (parsed === null) {
    return { ok: false, field, code: 'invalid-number', message: localized.invalid };
  }
  if (parsed <= 0) {
    return { ok: false, field, code: 'must-be-positive', message: localized.positive };
  }
  if (parsed < bounds.min) {
    return { ok: false, field, code: 'below-min', message: localized.belowMin };
  }
  if (parsed > bounds.max) {
    return { ok: false, field, code: 'above-max', message: localized.aboveMax };
  }

  return { ok: true, field, value: parsed };
}

export function replaceCamInputValueSafely(
  nextRawText: string,
): { readonly sanitizedText: string; readonly replaced: true } {
  return {
    sanitizedText: nextRawText.trim(),
    replaced: true,
  };
}

export function canComputeKienzleOutputs(
  results: readonly CamValidationResult[],
): boolean {
  return results.length > 0 && results.every((result) => result.ok);
}
