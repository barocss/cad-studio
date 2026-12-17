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
