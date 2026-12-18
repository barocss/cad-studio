export type PartsDiagLocale = 'en' | 'ko';

export type PartsRawErrorCode = 'INVALID_INPUT' | 'SHAFT_STEPS';

const PARTS_ERROR_MESSAGES: Record<PartsDiagLocale, Record<PartsRawErrorCode, string>> = {
  en: {
    INVALID_INPUT: 'Enter valid positive dimensions for the selected part.',
    SHAFT_STEPS: 'Each shaft step diameter must be a positive value greater than 0 mm.',
  },
  ko: {
    INVALID_INPUT: '선택한 부품에 유효한 양수 치수를 입력하세요.',
    SHAFT_STEPS: '샤프트 각 단의 지름은 0 mm보다 큰 양수로 입력하세요.',
  },
};

const FIELD_KEY_LABELS: Record<PartsDiagLocale, Record<string, string>> = {
  en: {
    'gear: axialModule': 'axial module',
    axialModule: 'axial module',
  },
  ko: {
    'gear: axialModule': '축방향 모듈',
    axialModule: '축방향 모듈',
  },
};

const SAMPLE_PATH_FALLBACK: Record<PartsDiagLocale, string> = {
  en: 'Load the built-in fastener size library to continue.',
  ko: '계속하려면 기본 볼트·너트 규격 라이브러리를 불러오세요.',
};

const EXTRUDE_REPLACEMENT: Record<PartsDiagLocale, string> = {
  en: 'Extrude $1',
  ko: '돌출 $1',
};

const HOLE_REPLACEMENT: Record<PartsDiagLocale, string> = {
  en: 'Hole Ø$1',
  ko: '구멍 Ø$1',
};

const BODY_FALLBACK_LABEL: Record<PartsDiagLocale, string> = {
  en: 'selected body',
  ko: '선택된 바디',
};

function resolveLocale(locale?: string): PartsDiagLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function sanitizePartsInternalIds(
  label: string,
  localeInput?: string,
  bodyDisplayName?: string,
): string {
  const locale = resolveLocale(localeInput);
  const replacement = bodyDisplayName?.trim() || BODY_FALLBACK_LABEL[locale];
  return label
    .replace(/\b[nb]\d+\s*:\s*/gi, '')
    .replace(/\s*\([nb]\d+\)\s*/gi, ' ')
    .replace(/\bExtrude\s+(\d+)\b/gi, EXTRUDE_REPLACEMENT[locale])
    .replace(/\bHole\s*Ø\s*(\d+(?:\.\d+)?)\b/gi, HOLE_REPLACEMENT[locale])
    .replace(/\b[b]\d+\b/gi, replacement)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatPartsError(
  rawMessage: string | null | undefined,
  localeInput?: string,
): { code: PartsRawErrorCode | 'SANITIZED'; message: string } {
  const locale = resolveLocale(localeInput);
  const raw = (rawMessage ?? '').trim();

  if (/INVALID_INPUT/i.test(raw)) {
    return { code: 'INVALID_INPUT', message: PARTS_ERROR_MESSAGES[locale].INVALID_INPUT };
  }
  if (/SHAFT_STEPS/i.test(raw)) {
    return { code: 'SHAFT_STEPS', message: PARTS_ERROR_MESSAGES[locale].SHAFT_STEPS };
  }
  if (/samples\/rows\/fastener-sizes\.json/i.test(raw)) {
    return { code: 'SANITIZED', message: SAMPLE_PATH_FALLBACK[locale] };
  }

  let cleaned = raw;
  const keyDict = FIELD_KEY_LABELS[locale];
  for (const [key, friendly] of Object.entries(keyDict)) {
    cleaned = cleaned.replaceAll(key, friendly);
  }
  cleaned = cleaned.replace(/samples\/[^\s)]+/gi, SAMPLE_PATH_FALLBACK[locale]);
  cleaned = sanitizePartsInternalIds(cleaned, locale);

  return {
    code: 'SANITIZED',
    message: cleaned || PARTS_ERROR_MESSAGES[locale].INVALID_INPUT,
  };
}
