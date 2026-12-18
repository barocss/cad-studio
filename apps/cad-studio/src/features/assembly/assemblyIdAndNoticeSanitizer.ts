export type AssemblySanitizeLocale = 'en' | 'ko';

function resolveLocale(locale?: string): AssemblySanitizeLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function formatInterferencePairLabel(
  firstId: string,
  secondId: string,
  nameMap: Readonly<Record<string, string>>,
): string {
  const left = nameMap[firstId]?.trim() || firstId;
  const right = nameMap[secondId]?.trim() || secondId;
  return `${left} ∩ ${right}`;
}

export function formatUnreachableJointWarning(
  partName: string,
  baseName: string,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const cleanPart = partName.replace(/\s*\((?:p\d+|body_\d+|base)\)\s*/gi, '').trim();
  const cleanBase = baseName.replace(/\s*\((?:p\d+|body_\d+|base)\)\s*/gi, '').trim();
  const templates: Record<AssemblySanitizeLocale, string> = {
    en: `${cleanPart} is not connected to the selected base part (${cleanBase}).`,
    ko: `${cleanPart} 부품이 기준 파트(${cleanBase})와 연결되어 있지 않습니다.`,
  };
  return templates[locale];
}

export function stripInternalLibraryDevNotes(rawNote: string): string {
  return rawNote
    .replace(/CC0-1\.0\s*\([^)]*legal review before release[^)]*\)\s*·?\s*/gi, '')
    .replace(/written for BaroCSS;?\s*legal review before release/gi, '')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
