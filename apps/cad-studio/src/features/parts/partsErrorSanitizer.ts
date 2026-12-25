import enParts from '../../i18n/locales/en/parts.json';
import koParts from '../../i18n/locales/ko/parts.json';

export type PartsDiagLocale = 'en' | 'ko';

export type PartsRawErrorCode = 'INVALID_INPUT' | 'SHAFT_STEPS';

const PARTS_ERROR_DICT: Record<PartsDiagLocale, typeof enParts> = {
  en: enParts,
  ko: koParts,
};

function resolveLocale(locale?: string): PartsDiagLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function sanitizePartsInternalIds(
  label: string,
  localeInput?: string,
  bodyDisplayName?: string,
): string {
  const dict = PARTS_ERROR_DICT[resolveLocale(localeInput)];
  const replacement = bodyDisplayName?.trim() || dict['parts.error.bodyFallback'];
  return label
    .replace(/\b[nb]\d+\s*:\s*/gi, '')
    .replace(/\s*\([nb]\d+\)\s*/gi, ' ')
    .replace(/\bExtrude\s+(\d+)\b/gi, dict['parts.error.extrudeLabel'])
    .replace(/\bHole\s*Ø\s*(\d+(?:\.\d+)?)\b/gi, dict['parts.error.holeLabel'])
    .replace(/\b[b]\d+\b/gi, replacement)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatPartsError(
  rawMessage: string | null | undefined,
  localeInput?: string,
): { code: PartsRawErrorCode | 'SANITIZED'; message: string } {
  const locale = resolveLocale(localeInput);
  const dict = PARTS_ERROR_DICT[locale];
  const raw = (rawMessage ?? '').trim();

  if (/INVALID_INPUT/i.test(raw)) {
    return { code: 'INVALID_INPUT', message: dict['parts.error.invalidInput'] };
  }
  if (/SHAFT_STEPS/i.test(raw)) {
    return { code: 'SHAFT_STEPS', message: dict['parts.error.shaftSteps'] };
  }
  if (/\[FASTENER_SIZE_ROW\]|samples\/rows\/fastener-sizes\.json/i.test(raw)) {
    return { code: 'SANITIZED', message: dict['parts.error.samplePathFallback'] };
  }

  let cleaned = raw;
  const fieldReplacements: readonly [string, string][] = [
    ['gear: axialModule', dict['parts.error.field.axialModule']],
    ['axialModule', dict['parts.error.field.axialModule']],
  ];
  for (const [key, friendly] of fieldReplacements) {
    cleaned = cleaned.replaceAll(key, friendly);
  }
  cleaned = cleaned.replace(/samples\/[^\s)]+/gi, dict['parts.error.samplePathFallback']);
  cleaned = sanitizePartsInternalIds(cleaned, locale);

  return {
    code: 'SANITIZED',
    message: cleaned || dict['parts.error.invalidInput'],
  };
}
