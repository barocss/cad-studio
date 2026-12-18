import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PanelCard, PanelHeader, StatusBanner } from '@/components/ui/panel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  buildPluginCatalogFromPlugins,
  buildPluginNodeInsertPayload,
  filterPluginNodeCatalog,
  groupPluginCatalogByPack,
  type PluginCatalogNodeEntry,
  type PluginCatalogPack,
  type PluginNodeInsertPayload,
} from '../plugins/pluginNodeCatalog';
import { OFFICIAL_DOMAIN_PLUGINS_V3 } from '../plugins/studioPluginHostV3';

export interface PluginNodeCatalogSectionProps {
  readonly onPrepareInsert?: (payload: PluginNodeInsertPayload) => void;
}

const PACK_FILTERS: readonly {
  readonly id: 'all' | PluginCatalogPack;
  readonly labelKey:
    | 'library.pluginCatalog.packAll'
    | 'library.pluginCatalog.packFrames'
    | 'library.pluginCatalog.packSheet'
    | 'library.pluginCatalog.packParts';
}[] = Object.freeze([
  { id: 'all', labelKey: 'library.pluginCatalog.packAll' },
  { id: 'frames', labelKey: 'library.pluginCatalog.packFrames' },
  { id: 'sheet', labelKey: 'library.pluginCatalog.packSheet' },
  { id: 'parts', labelKey: 'library.pluginCatalog.packParts' },
]);

const PACK_LABEL_KEYS: Readonly<Record<PluginCatalogPack, 'library.pluginCatalog.packFrames' | 'library.pluginCatalog.packSheet' | 'library.pluginCatalog.packParts'>> = Object.freeze({
  frames: 'library.pluginCatalog.packFrames',
  sheet: 'library.pluginCatalog.packSheet',
  parts: 'library.pluginCatalog.packParts',
});

/**
 * Searchable, pack-grouped catalog section for official `frames` / `sheet` / `parts` plugin nodes
 * inside the Library panel. Enforces explicit selection + confirm/cancel before preparing insert payloads.
 */
export function PluginNodeCatalogSection({ onPrepareInsert }: PluginNodeCatalogSectionProps) {
  const t = useStudioT();
  const [packFilter, setPackFilter] = useState<'all' | PluginCatalogPack>('all');
  const [query, setQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<PluginCatalogNodeEntry | null>(null);
  const [preparedNotice, setPreparedNotice] = useState<PluginNodeInsertPayload | null>(null);

  const catalog = useMemo(
    () => buildPluginCatalogFromPlugins(OFFICIAL_DOMAIN_PLUGINS_V3),
    [],
  );

  const filtered = useMemo(
    () => filterPluginNodeCatalog(catalog, {
      ...(packFilter === 'all' ? {} : { pack: packFilter }),
      query,
    }),
    [catalog, packFilter, query],
  );

  const grouped = useMemo(() => groupPluginCatalogByPack(filtered), [filtered]);
  const visiblePacks: readonly PluginCatalogPack[] = packFilter === 'all'
    ? (['frames', 'sheet', 'parts'] as const).filter(pack => grouped[pack].length > 0)
    : grouped[packFilter].length > 0 ? [packFilter] : [];

  const handleConfirm = () => {
    if (!selectedEntry) return;
    const payload = buildPluginNodeInsertPayload(selectedEntry);
    onPrepareInsert?.(payload);
    setPreparedNotice(payload);
    setSelectedEntry(null);
  };

  return (
    <PanelCard className="flex flex-col gap-2" data-plugin-node-catalog="true" aria-label={t('library.pluginCatalog.title')}>
      <div className="flex items-center justify-between gap-2">
        <PanelHeader title={t('library.pluginCatalog.title')} />
        <span className="text-[12px] text-muted-foreground">
          {t('library.pluginCatalog.count', { count: filtered.length })}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <Input
          type="text"
          aria-label={t('library.pluginCatalog.searchAria')}
          placeholder={t('library.pluginCatalog.searchPlaceholder')}
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setPreparedNotice(null);
          }}
        />
        {(query || packFilter !== 'all') && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setQuery('');
              setPackFilter('all');
              setSelectedEntry(null);
              setPreparedNotice(null);
            }}
          >
            {t('library.pluginCatalog.clear')}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label={t('library.pluginCatalog.title')}>
        {PACK_FILTERS.map(item => (
          <Button
            key={item.id}
            type="button"
            size="xs"
            variant={packFilter === item.id ? 'default' : 'outline'}
            aria-pressed={packFilter === item.id}
            onClick={() => {
              setPackFilter(item.id);
              setPreparedNotice(null);
            }}
          >
            {t(item.labelKey)}
          </Button>
        ))}
      </div>

      {selectedEntry && (
        <div className="flex flex-col gap-1.5 rounded border border-primary/40 bg-primary/5 p-2">
          <div className="text-[12px] font-medium text-foreground">
            {t('library.pluginCatalog.selectedPreview', {
              label: selectedEntry.label,
              pack: t(PACK_LABEL_KEYS[selectedEntry.pack]),
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" variant="default" onClick={handleConfirm}>
              {t('library.pluginCatalog.confirmInsert')}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={() => setSelectedEntry(null)}>
              {t('library.pluginCatalog.cancel')}
            </Button>
          </div>
        </div>
      )}

      {preparedNotice && (
        <StatusBanner tone="ok" data-plugin-node-prepared="true">
          {t('library.pluginCatalog.preparedNotice', {
            label: preparedNotice.label,
            kind: preparedNotice.nodeKind,
          })}
        </StatusBanner>
      )}

      {visiblePacks.length === 0 ? (
        <div className="text-[12px] text-muted-foreground">{t('library.pluginCatalog.empty')}</div>
      ) : (
        <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
          {visiblePacks.map(pack => (
            <div key={pack} className="flex flex-col gap-1">
              <div className="text-[12px] font-semibold text-muted-foreground">
                {t(PACK_LABEL_KEYS[pack])} ({grouped[pack].length})
              </div>
              {grouped[pack].map(entry => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded border border-border/50 px-2 py-1"
                >
                  <span className="truncate text-[12px] text-foreground" title={entry.id}>
                    {entry.label}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant={selectedEntry?.id === entry.id ? 'default' : 'outline'}
                    onClick={() => {
                      setSelectedEntry(entry);
                      setPreparedNotice(null);
                    }}
                  >
                    {t('library.pluginCatalog.select')}
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </PanelCard>
  );
}
