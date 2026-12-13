import { memo, useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import type { PluginNodeDiagnostic, StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useStoreValue } from '../state/valueStore';
import type { RebuildStore } from './RebuildPanel';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface PluginReadOnlySummary {
  readonly count: number;
  readonly cachedCount: number;
  readonly skippedCount: number;
  readonly providers: readonly string[];
}

/**
 * Pure summary helper for `EvalResult.pluginDiagnostics` (`PLUGIN_MISSING_READONLY`, #3583 K4).
 * Returns `null` when there are zero missing-plugin read-only diagnostics.
 */
export function summarizePluginReadOnlyDiagnostics(
  diagnostics: readonly PluginNodeDiagnostic[] | undefined,
): PluginReadOnlySummary | null {
  if (!diagnostics || diagnostics.length === 0) return null;
  const missing = diagnostics.filter(d => d.code === 'PLUGIN_MISSING_READONLY');
  if (missing.length === 0) return null;
  const providerSet = new Set<string>();
  let cachedCount = 0;
  let skippedCount = 0;
  for (const item of missing) {
    providerSet.add(item.pluginId ?? item.namespace ?? item.kind);
    if (item.mode === 'cached-brep') cachedCount++;
    else skippedCount++;
  }
  return Object.freeze({
    count: missing.length,
    cachedCount,
    skippedCount,
    providers: Object.freeze(Array.from(providerSet)),
  });
}

export interface PluginReadOnlyBannerProps {
  readonly rebuildStore: RebuildStore;
  readonly onOpenPlugins?: () => void;
}

/**
 * Non-blocking read-only badge surfaced when `.bcad` evaluation encounters
 * `PLUGIN_MISSING_READONLY` diagnostics and renders cached B-Rep geometry (#3583 K4).
 */
export const PluginReadOnlyBanner = memo(function PluginReadOnlyBanner({
  rebuildStore,
  onOpenPlugins,
}: PluginReadOnlyBannerProps) {
  const t = useStudioT();
  const entry = useStoreValue(rebuildStore);
  const [dismissedDoc, setDismissedDoc] = useState<StudioDoc | null>(null);

  useEffect(() => {
    if (entry?.doc && dismissedDoc && entry.doc !== dismissedDoc) {
      setDismissedDoc(null);
    }
  }, [entry?.doc, dismissedDoc]);

  const diagnostics = entry?.result.ok ? entry.result.pluginDiagnostics : undefined;
  const summary = summarizePluginReadOnlyDiagnostics(diagnostics);
  if (!summary || (entry?.doc && dismissedDoc === entry.doc)) return null;

  const providerList = summary.providers.slice(0, 3).join(', ')
    + (summary.providers.length > 3 ? ` +${summary.providers.length - 3}` : '');

  return (
    <div
      role="status"
      aria-live="polite"
      data-plugin-readonly-banner="true"
      className="pointer-events-auto absolute top-[calc(var(--chrome-top,166px)+10px)] left-1/2 z-30 flex max-w-[min(780px,90vw)] -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-500/45 bg-card/95 px-3 py-1.5 shadow-lg backdrop-blur-md"
    >
      <ShieldAlert className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
      <Badge
        variant="outline"
        className="border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300"
      >
        {t('pluginReadOnly.badge')}
      </Badge>
      <span className="text-[12px] text-foreground">
        {summary.cachedCount > 0
          ? t('pluginReadOnly.cachedSummary', { count: summary.count, providers: providerList })
          : t('pluginReadOnly.skippedSummary', { count: summary.count, providers: providerList })}
      </span>
      {onOpenPlugins && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-plugin-readonly-open-btn="true"
          className="h-6 border border-primary bg-primary/15 px-2 text-[12px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/25"
          onClick={onOpenPlugins}
        >
          {t('pluginReadOnly.openPluginsBtn')}
        </Button>
      )}
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={t('pluginReadOnly.dismissAria')}
        className="size-6 p-0 text-muted-foreground hover:text-foreground"
        onClick={() => setDismissedDoc(entry?.doc ?? null)}
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
});
