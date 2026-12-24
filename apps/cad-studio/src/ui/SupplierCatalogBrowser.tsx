import { memo, useCallback, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  COMMUNITY_SUPPLIER_PLUGIN_TEMPLATE,
  buildMateConnectorInsertPayload,
  defaultSupplierCatalogRegistry,
  parseExternalStepImportUrl,
  type MateConnectorInsertPayload,
  type SupplierCatalogPart,
  type SupplierPartCategory,
} from '../catalog/supplierPartCatalogBridge';
import { planAnchoredInsert } from '../assembly/anchoredInsert';
import { useStudioLocale } from '../i18n/StudioLocaleContext';

export interface SupplierCatalogBrowserProps {
  onInsertAtMateConnector?: (payload: MateConnectorInsertPayload) => void;
}

const CATEGORY_TABS: readonly { id: SupplierPartCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'fastener', label: 'Fasteners' },
  { id: 'extrusion', label: '80/20' },
  { id: 'bearing', label: 'Bearings' },
  { id: 'linear', label: 'Linear' },
];

const SIZE_FILTERS = ['all', 'M3', 'M4', 'M5', 'M6', 'M8', '2020', '4040', '608-2RS'] as const;

function PartPreviewThumb({ kind }: { kind: SupplierPartCategory }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className="h-8 w-8 shrink-0 rounded border border-[var(--line-soft)] bg-[var(--bg-soft)] p-1 text-[var(--fg)]"
      aria-hidden="true"
    >
      {kind === 'fastener' ? (
        <>
          <rect x="9" y="4" width="14" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="13" y="11" width="6" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <line x1="13" y1="15" x2="19" y2="15" stroke="currentColor" strokeWidth="1.2" />
          <line x1="13" y1="19" x2="19" y2="19" stroke="currentColor" strokeWidth="1.2" />
          <line x1="13" y1="23" x2="19" y2="23" stroke="currentColor" strokeWidth="1.2" />
        </>
      ) : kind === 'extrusion' ? (
        <>
          <rect x="5" y="5" width="22" height="22" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="16" cy="16" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <line x1="16" y1="5" x2="16" y2="11" stroke="currentColor" strokeWidth="1.5" />
          <line x1="16" y1="21" x2="16" y2="27" stroke="currentColor" strokeWidth="1.5" />
          <line x1="5" y1="16" x2="11" y2="16" stroke="currentColor" strokeWidth="1.5" />
          <line x1="21" y1="16" x2="27" y2="16" stroke="currentColor" strokeWidth="1.5" />
        </>
      ) : kind === 'bearing' ? (
        <>
          <circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="16" cy="16" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="16" cy="8" r="1.4" fill="currentColor" />
          <circle cx="24" cy="16" r="1.4" fill="currentColor" />
          <circle cx="16" cy="24" r="1.4" fill="currentColor" />
          <circle cx="8" cy="16" r="1.4" fill="currentColor" />
        </>
      ) : (
        <>
          <polygon points="16,4 27,10 27,22 16,28 5,22 5,10" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <line x1="16" y1="4" x2="16" y2="16" stroke="currentColor" strokeWidth="1.2" />
          <line x1="16" y1="16" x2="27" y2="22" stroke="currentColor" strokeWidth="1.2" />
          <line x1="16" y1="16" x2="5" y2="22" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
    </svg>
  );
}

export const SupplierCatalogBrowser = memo(function SupplierCatalogBrowser({
  onInsertAtMateConnector,
}: SupplierCatalogBrowserProps) {
  const locale = useStudioLocale();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SupplierPartCategory | 'all'>('all');
  const [sizeCode, setSizeCode] = useState<string>('all');
  const [stepUrl, setStepUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showPluginTemplate, setShowPluginTemplate] = useState(false);

  const parts = useMemo(
    () =>
      defaultSupplierCatalogRegistry.searchAll({
        query,
        category,
        sizeCode,
      }),
    [category, query, sizeCode],
  );

  const handleInsertPart = useCallback(
    (part: SupplierCatalogPart) => {
      const payload = buildMateConnectorInsertPayload(part, 'mc-active');
      const plan = planAnchoredInsert(
        {
          partId: part.id,
          partName: part.sku,
          anchor: {
            id: 'mc-source',
            label: part.standard,
            position: [0, 0, 0],
            normal: [0, 0, -1],
          },
          targetPartId: 'mc-active',
          targetFaceId: 'active-connector',
          targetPosition: [0, 0, 0],
          targetNormal: [0, 0, 1],
        },
        locale,
      );
      onInsertAtMateConnector?.(payload);
      setStatusMessage(
        `${part.sku} (${part.supplierName} · ${part.massGrams}g) — ${plan.followUpPrompt}`,
      );
    },
    [locale, onInsertAtMateConnector],
  );

  const handleImportStepUrl = useCallback(() => {
    const imported = parseExternalStepImportUrl(stepUrl);
    if (!imported) {
      setStatusMessage('Enter a valid STEP URL (e.g. MISUMI / TraceParts / GrabCAD / .step).');
      return;
    }
    handleInsertPart(imported);
    setStepUrl('');
  }, [handleInsertPart, stepUrl]);

  return (
    <section
      className="mt-2 flex flex-col gap-2 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-soft)]/70 p-2 text-xs"
      aria-label="Supplier standard parts catalog browser"
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-[var(--fg)]">Supplier Catalog Bridge</span>
          <Badge variant="secondary" className="text-[10px]">
            {parts.length}
          </Badge>
        </div>
        <Button
          size="xs"
          variant="ghost"
          className="h-5 px-1.5 text-[10px]"
          onClick={() => setShowPluginTemplate((v) => !v)}
        >
          {showPluginTemplate ? 'Hide SDK' : 'Plugin SDK'}
        </Button>
      </div>

      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.stopPropagation();
        }}
        placeholder="Search SKU, ISO/DIN, 80/20, MISUMI…"
        className="h-7 text-[11px]"
        aria-label="Search supplier standard parts"
      />

      <div className="flex flex-wrap gap-1" role="group" aria-label="Supplier part categories">
        {CATEGORY_TABS.map((tab) => (
          <Button
            key={tab.id}
            size="xs"
            variant={category === tab.id ? 'secondary' : 'outline'}
            className="h-5 px-1.5 text-[10px]"
            onClick={() => setCategory(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Parametric size filter">
        {SIZE_FILTERS.map((sz) => (
          <Button
            key={sz}
            size="xs"
            variant={sizeCode === sz ? 'secondary' : 'ghost'}
            className="h-5 px-1.5 font-mono text-[10px]"
            onClick={() => setSizeCode(sz)}
          >
            {sz === 'all' ? 'All sizes' : sz}
          </Button>
        ))}
      </div>

      <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {parts.length === 0 ? (
          <div className="py-2 text-center text-[11px] text-[var(--muted)]">No matching supplier parts.</div>
        ) : (
          parts.map((part) => (
            <div
              key={part.id}
              className="flex items-center gap-2 rounded-md border border-[var(--line-soft)] bg-[var(--studio-surface)]/80 p-1.5"
            >
              <PartPreviewThumb kind={part.thumbnailKind} />
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 break-words font-medium leading-snug text-[var(--fg)]" title={part.title}>
                  {part.title}
                </div>
                <div className="truncate font-mono text-[10px] text-[var(--muted)]">
                  {part.supplierName} · {part.sku} · {part.standard} · {part.massGrams}g
                </div>
              </div>
              <Button
                size="xs"
                variant="secondary"
                className="h-6 shrink-0 px-2 text-[10px]"
                title={`Insert ${part.sku} at active Mate Connector (preserves BOM SKU & mass)`}
                onClick={() => handleInsertPart(part)}
              >
                Insert
              </Button>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-[var(--line-soft)] pt-1.5">
        <Input
          value={stepUrl}
          onChange={(e) => setStepUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              handleImportStepUrl();
            }
            e.stopPropagation();
          }}
          placeholder="MISUMI / TraceParts / GrabCAD STEP URL…"
          className="h-7 flex-1 text-[10px]"
          aria-label="External supplier STEP URL"
        />
        <Button size="xs" variant="outline" className="h-7 px-2 text-[10px]" onClick={handleImportStepUrl}>
          Import STEP
        </Button>
      </div>

      {statusMessage && (
        <div className="rounded bg-[var(--studio-surface)] px-2 py-1 font-mono text-[10px] text-[var(--fg)]" role="status">
          {statusMessage}
        </div>
      )}

      {showPluginTemplate && (
        <pre className="max-h-36 overflow-auto rounded border border-[var(--line-soft)] bg-[var(--studio-surface)] p-2 font-mono text-[10px] text-[var(--muted)]">
          {COMMUNITY_SUPPLIER_PLUGIN_TEMPLATE}
        </pre>
      )}
    </section>
  );
});
