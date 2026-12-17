export type StudioUiLocale = 'en' | 'ko';

const COMMON_LOCALE_ENTRIES: Record<StudioUiLocale, Record<string, string>> = {
  en: {
    'drawing.standardSheet': 'Standard Sheet',
    'drawing.autoDim': 'Auto-Dim',
    'drawing.export': 'Export',
    'validation.positiveWidth': 'Width must be greater than 0 mm.',
    'validation.genericRefusal': 'The operation could not be applied with the current inputs.',
    'mesh.unsavedCageDraft': 'Unsaved cage edit draft',
  },
  ko: {
    'drawing.standardSheet': '표준 시트',
    'drawing.autoDim': '자동 치수',
    'drawing.export': '내보내기',
    'validation.positiveWidth': '너비는 0 mm보다 커야 합니다.',
    'validation.genericRefusal': '현재 입력값으로는 이 작업을 적용할 수 없습니다.',
    'mesh.unsavedCageDraft': '저장되지 않은 케이지 편집 초안',
  },
};

export function translateStudioUiKey(
  key: string,
  locale: StudioUiLocale = 'en',
): string {
  const table = COMMON_LOCALE_ENTRIES[locale];
  return table[key] ?? COMMON_LOCALE_ENTRIES.en[key] ?? key;
}
