export type LibraryLocale = 'en' | 'ko';

export interface LibraryPartEntry {
  readonly id: string;
  readonly name: string;
  readonly category: string;
}

export const VERSIONS_TAB_LABELS: Record<
  LibraryLocale,
  {
    readonly title: string;
    readonly connectCloud: string;
    readonly saveSnapshot: string;
    readonly cloudEndpointHiddenNotice: string;
  }
> = {
  en: {
    title: 'Versions',
    connectCloud: 'Connect cloud sync',
    saveSnapshot: 'Save snapshot',
    cloudEndpointHiddenNotice: 'Connected to BaroCSS Cloud',
  },
  ko: {
    title: '버전',
    connectCloud: '클라우드 동기화 연결',
    saveSnapshot: '스냅샷 저장',
    cloudEndpointHiddenNotice: 'BaroCSS 클라우드에 연결됨',
  },
};

export const MORE_TOOLS_LABELS: Record<
  LibraryLocale,
  Readonly<Record<'save' | 'versions' | 'export' | 'insert-part', string>>
> = {
  en: {
    save: 'Save',
    versions: 'Project & versions',
    export: 'Export',
    'insert-part': 'Insert part',
  },
  ko: {
    save: '저장',
    versions: '프로젝트 및 버전',
    export: '내보내기',
    'insert-part': '파트 삽입',
  },
};

const SPEC_TERM_REPLACEMENTS: Record<LibraryLocale, readonly (readonly [RegExp, string])[]> = {
  en: [
    [/\bDAG\b/g, 'dependency graph'],
    [/\bOPFS\b/g, 'local browser storage'],
  ],
  ko: [
    [/\bDAG\b/g, '의존성 그래프'],
    [/\bOPFS\b/g, '로컬 저장소'],
  ],
};

export function deduplicateLibraryParts(
  entries: readonly LibraryPartEntry[],
): readonly LibraryPartEntry[] {
  const seen = new Set<string>();
  const result: LibraryPartEntry[] = [];
  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return result;
}

export function filterLibraryParts(
  entries: readonly LibraryPartEntry[],
  query: string,
): readonly LibraryPartEntry[] {
  const deduped = deduplicateLibraryParts(entries);
  const normalized = query.trim().toLowerCase();
  if (!normalized) return deduped;
  return deduped.filter(
    (entry) =>
      entry.name.toLowerCase().includes(normalized) ||
      entry.category.toLowerCase().includes(normalized),
  );
}

export function resolveCloudSaveDefaultName(
  activeDocumentName: string | null | undefined,
  fallback = 'Untitled CAD Part',
): string {
  const trimmed = (activeDocumentName ?? '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeSpecTechnicalTerms(
  rawText: string,
  locale: LibraryLocale = 'en',
): string {
  let output = rawText;
  for (const [pattern, replacement] of SPEC_TERM_REPLACEMENTS[locale]) {
    output = output.replace(pattern, replacement);
  }
  return output.replace(/\bapi\.barocss\.com\b/gi, VERSIONS_TAB_LABELS[locale].cloudEndpointHiddenNotice);
}
