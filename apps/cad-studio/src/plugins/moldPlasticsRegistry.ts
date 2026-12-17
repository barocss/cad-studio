export type MoldSplitBackend = 'cad-cae' | 'plugin-mold-plastics';

export interface MoldPlasticsEntry {
  readonly id: 'mold-tooling-split' | 'plastic-enclosure' | 'general-draft';
  readonly label: string;
  readonly activeBackend: MoldSplitBackend;
}

export interface MoldPlasticsAudit {
  readonly entries: readonly MoldPlasticsEntry[];
  readonly hasDuplicateSplitBackend: boolean;
  readonly activeSplitBackend: MoldSplitBackend;
}

const DEFAULT_ENTRIES: readonly MoldPlasticsEntry[] = [
  { id: 'mold-tooling-split', label: 'Mold Tooling Split', activeBackend: 'cad-cae' },
  { id: 'plastic-enclosure', label: 'Plastic Enclosure', activeBackend: 'plugin-mold-plastics' },
  { id: 'general-draft', label: 'General Draft', activeBackend: 'plugin-mold-plastics' },
];

/**
 * Provides a single authoritative registry mapping mold/plastics capabilities to
 * their active backend so Studio avoids ambiguous duplicate mold-split implementations.
 */
export function resolveMoldPlasticsRegistry(
  preferredSplitBackend: MoldSplitBackend = 'cad-cae',
): MoldPlasticsAudit {
  const entries = DEFAULT_ENTRIES.map(entry =>
    entry.id === 'mold-tooling-split'
      ? { ...entry, activeBackend: preferredSplitBackend }
      : entry,
  );
  const splitEntries = entries.filter(e => e.id === 'mold-tooling-split');
  return {
    entries,
    hasDuplicateSplitBackend: splitEntries.length > 1,
    activeSplitBackend: preferredSplitBackend,
  };
}
