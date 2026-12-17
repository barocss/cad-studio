export type DomainLocale = 'en' | 'ko';

const CAGE_CONTROL_LABELS: Record<DomainLocale, Record<string, string>> = {
  en: {
    bevel: 'Bevel',
    flatten: 'Flatten',
    inset: 'Inset',
    proportional: 'Proportional Edit',
    thicken: 'Thicken',
    transform: 'Transform',
  },
  ko: {
    bevel: '베벨',
    flatten: '평탄화',
    inset: '인셋',
    proportional: '비례 편집',
    thicken: '두께 주기',
    transform: '변환',
  },
};

const RAW_STATUS_MAP: Record<DomainLocale, Record<string, string>> = {
  en: {
    'open-path-sweep': 'Open-path sweep',
    'Already horizontal': 'Already horizontal',
    'Thin extrude': 'Thin extrude',
  },
  ko: {
    'open-path-sweep': '열린 경로 스윕',
    'Already horizontal': '이미 수평입니다',
    'Thin extrude': '얇은 돌출',
  },
};

export function getCageControlLabel(locale: DomainLocale, controlKey: string): string {
  return CAGE_CONTROL_LABELS[locale][controlKey] ?? controlKey;
}

export function localizeDiagnosticToast(rawMessage: string, locale: DomainLocale): string {
  const mapped = RAW_STATUS_MAP[locale][rawMessage.trim()];
  if (mapped) {
    return mapped;
  }
  return rawMessage
    .replace(/\b[bB]\d+\b/g, '')
    .replace(/\b[A-Z][A-Za-z]+\.[a-z][A-Za-z0-9_]*\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
