export type PluginCatalogPack = 'frames' | 'sheet' | 'parts';

export interface PluginCatalogNodeEntry {
  readonly id: string;
  readonly pack: PluginCatalogPack;
  readonly label: string;
  readonly category: string;
  readonly defaultParams: Readonly<Record<string, number | string | boolean>>;
}

export interface PluginNodeInsertPayload {
  readonly nodeKind: string;
  readonly pack: PluginCatalogPack;
  readonly label: string;
  readonly params: Record<string, number | string | boolean>;
  readonly openInspector: true;
}

export interface PluginNodeSource {
  readonly id: string;
  readonly contributes: {
    readonly nodes?: ReadonlyArray<{
      readonly kind: string;
    }>;
  };
}

const OFFICIAL_PLUGIN_PACK_MAP: Readonly<Record<string, PluginCatalogPack>> = Object.freeze({
  'com.barocss.cad-frames': 'frames',
  'com.barocss.cad-sheet': 'sheet',
  'com.barocss.cad-parts': 'parts',
});

/** Converts a kebab-case plugin node kind into a human-readable catalog label. */
export function humanizePluginNodeKind(kind: string): string {
  return kind
    .replace(/^(frame|sheet|part)-/, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map(token => token.charAt(0).toUpperCase() + token.slice(1))
    .join(' ');
}

/** Extracts searchable catalog entries from registered official domain `CadPluginV3` packs (deduplicating alias node kinds that share the same pack + human label, #987). */
export function buildPluginCatalogFromPlugins(
  plugins: readonly PluginNodeSource[],
): PluginCatalogNodeEntry[] {
  const entries: PluginCatalogNodeEntry[] = [];
  const seenPackLabels = new Set<string>();
  for (const plugin of plugins) {
    const pack = OFFICIAL_PLUGIN_PACK_MAP[plugin.id];
    if (!pack) continue;
    for (const node of plugin.contributes.nodes ?? []) {
      const candidate = node as {
        readonly kind: string;
        readonly label?: string;
        readonly category?: string;
        readonly defaultParams?: Readonly<Record<string, number | string | boolean>>;
      };
      const label = typeof candidate.label === 'string' && candidate.label.trim().length > 0
        ? candidate.label.trim()
        : humanizePluginNodeKind(candidate.kind);
      const dedupeKey = `${pack}::${label.toLowerCase()}`;
      if (seenPackLabels.has(dedupeKey)) continue;
      seenPackLabels.add(dedupeKey);
      const category = typeof candidate.category === 'string' && candidate.category.trim().length > 0
        ? candidate.category.trim()
        : pack;
      entries.push({
        id: candidate.kind,
        pack,
        label,
        category,
        defaultParams: candidate.defaultParams ? { ...candidate.defaultParams } : {},
      });
    }
  }
  return entries;
}

/** Searches and filters registered plugin catalog nodes by pack and free-text query. */
export function filterPluginNodeCatalog(
  entries: readonly PluginCatalogNodeEntry[],
  filter: { readonly pack?: PluginCatalogPack; readonly query?: string } = {},
): PluginCatalogNodeEntry[] {
  const q = filter.query?.trim().toLowerCase() ?? '';
  return entries.filter(entry => {
    if (filter.pack && entry.pack !== filter.pack) return false;
    if (!q) return true;
    return (
      entry.label.toLowerCase().includes(q)
      || entry.id.toLowerCase().includes(q)
      || entry.category.toLowerCase().includes(q)
    );
  });
}

/** Groups plugin catalog entries by pack (`frames`, `sheet`, `parts`). */
export function groupPluginCatalogByPack(
  entries: readonly PluginCatalogNodeEntry[],
): Record<PluginCatalogPack, PluginCatalogNodeEntry[]> {
  return {
    frames: entries.filter(e => e.pack === 'frames'),
    sheet: entries.filter(e => e.pack === 'sheet'),
    parts: entries.filter(e => e.pack === 'parts'),
  };
}

/** Builds a document insertion payload with cloned default params and inspector focus enabled. */
export function buildPluginNodeInsertPayload(
  entry: PluginCatalogNodeEntry,
  overrides: Readonly<Record<string, number | string | boolean>> = {},
): PluginNodeInsertPayload {
  return {
    nodeKind: entry.id,
    pack: entry.pack,
    label: entry.label,
    params: { ...entry.defaultParams, ...overrides },
    openInspector: true,
  };
}
