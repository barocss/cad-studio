/**
 * BaroCSS CAD Studio Plugin Marketplace & Schema-Driven Plugin Host Dialog (`@barocss/cad/plugin` v2).
 *
 * Strictly built on `@barocss/studio-ui` primitives (0 raw HTML controls, 0 inline styles):
 *   - Live catalog from `https://cad-plugins.barocss.com/registry.json` (with offline cache fallback)
 *   - Cryptographic SHA-384 SRI verification + static security gate before execution
 *   - Auto-generated schema-driven parameter UI (`PluginParamSchema`) -> live 3D B-Rep solid insertion
 *   - `?installPlugin=<id>` deep-link confirmation banner & Developer Mode custom ESM URL loader
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PluginParamSchema } from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import {
  classifyPluginExecutionError,
  createDevPluginRegistryEntry,
  DEFAULT_PLUGIN_REGISTRY_URL,
  DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES,
  DEFAULT_PLUGIN_WORKER_TIMEOUT_MS,
  defaultValuesForPluginSchema,
  executeLoadedPluginIntoDocAsync,
  fetchPluginRegistry,
  inspectLoadedPluginCatalog,
  isAllowedLoopbackDevPluginUrl,
  loadAndRegisterStudioPlugin,
  loadPersistedInstalledPlugins,
  paramSchemaToDeclarativeUiSchema,
  PLUGIN_MARKETPLACE_SITE_URL,
  resolvePluginTargetBadge,
  resolvePluginTrustBadge,
  resolveStudioUiDescriptor,
  savePersistedInstalledPlugins,
  validatePluginUiSchema,
  type LoadedStudioPlugin,
  type PersistedInstalledPlugin,
  type PluginExecutionFailure,
  type PluginRegistryDocument,
  type PluginRegistryEntry,
} from '../plugins/studioPluginHost';
import { StudioExtensionHostPanel } from './StudioExtensionHostPanel';
import { PluginDevKernelLabTab } from './PluginDevKernelLabTab';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface PluginMarketplaceDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly doc: StudioDoc;
  readonly onCommitDoc: (next: StudioDoc) => boolean;
  readonly onFrameViewport?: () => void;
  readonly deepLinkPluginId?: string | null;
  readonly onConsumeDeepLink?: () => void;
  readonly devPluginUrl?: string | null;
  readonly devPluginError?: string | null;
  readonly onConsumeDevPlugin?: () => void;
  /** Gate Dev URL & Plugin Dev / Kernel Lab tab behind Developer Mode (#986). */
  readonly developerMode?: boolean;
  readonly onOpenLabsDrawer?: () => void;
  readonly onNotice?: (notice: { title: string; hint: string; detail: string }) => void;
}

const CATEGORIES = Object.freeze(['All', 'Features', 'Frames', 'Sheet Metal', 'Parts', 'DFM', 'Drawings'] as const);

export function PluginMarketplaceDialog({
  open,
  onClose,
  doc,
  onCommitDoc,
  onFrameViewport,
  deepLinkPluginId,
  onConsumeDeepLink,
  devPluginUrl,
  devPluginError,
  onConsumeDevPlugin,
  developerMode = false,
  onOpenLabsDrawer,
  onNotice,
}: PluginMarketplaceDialogProps) {
  const t = useStudioT();
  const [dialogTab, setDialogTab] = useState<'marketplace' | 'dev-kernel-lab'>('marketplace');
  const [registry, setRegistry] = useState<PluginRegistryDocument | null>(null);
  const [loadingRegistry, setLoadingRegistry] = useState(false);
  const [registryNotice, setRegistryNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [installedMeta, setInstalledMeta] = useState<readonly PersistedInstalledPlugin[]>(() => loadPersistedInstalledPlugins());
  const [loadedPlugins, setLoadedPlugins] = useState<Readonly<Record<string, LoadedStudioPlugin>>>({});
  const [busyPluginId, setBusyPluginId] = useState<string | null>(null);
  const [insertingSolid, setInsertingSolid] = useState(false);
  const [activeRunnerId, setActiveRunnerId] = useState<string | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string | number | boolean>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [validationFailure, setValidationFailure] = useState<PluginExecutionFailure | null>(null);
  const [crashFailure, setCrashFailure] = useState<PluginExecutionFailure | null>(null);
  const [devUrl, setDevUrl] = useState('');
  const [showDevMode, setShowDevMode] = useState(false);
  const [copiedPkgId, setCopiedPkgId] = useState<string | null>(null);

  const handleCopyNpmInstall = useCallback((entry: PluginRegistryEntry) => {
    const pkgSpec = entry.npm ?? entry.id;
    const cmd = `pnpm add ${pkgSpec}`;
    void navigator.clipboard?.writeText(cmd);
    setCopiedPkgId(entry.id);
    onNotice?.({
      title: `Copied SDK install command`,
      hint: cmd,
      detail: '',
    });
    window.setTimeout(() => {
      setCopiedPkgId(curr => (curr === entry.id ? null : curr));
    }, 2000);
  }, [onNotice]);

  const refreshRegistry = useCallback(async () => {
    setLoadingRegistry(true);
    setErrorBanner(null);
    const res = await fetchPluginRegistry(DEFAULT_PLUGIN_REGISTRY_URL);
    setRegistry(res.registry);
    setRegistryNotice(res.fromCache ? `Offline cache active (${res.error ?? 'network unavailable'})` : null);
    setLoadingRegistry(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    void refreshRegistry();
  }, [open, refreshRegistry]);

  const deepLinkEntry = useMemo(() => {
    if (!deepLinkPluginId || !registry) return null;
    return registry.plugins.find(p => p.id === deepLinkPluginId) ?? null;
  }, [deepLinkPluginId, registry]);

  const filteredPlugins = useMemo(() => {
    const list = registry?.plugins ?? [];
    const q = search.trim().toLowerCase();
    return list.filter(p => {
      if (category !== 'All' && p.category !== category) return false;
      if (!q) return true;
      return [p.id, p.name, p.description, p.category, ...(p.tags ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [registry, search, category]);

  const devPluginEntry = useMemo(
    () => (devPluginUrl ? createDevPluginRegistryEntry(devPluginUrl) : null),
    [devPluginUrl],
  );

  const handleInstallPlugin = useCallback(async (entry: PluginRegistryEntry, opts?: { readonly cacheBust?: boolean }) => {
    setBusyPluginId(entry.id);
    setErrorBanner(null);
    try {
      const existing = loadedPlugins[entry.id];
      existing?.dispose();
      const loaded = await loadAndRegisterStudioPlugin(entry, globalThis.fetch, opts);
      setLoadedPlugins(prev => ({ ...prev, [entry.id]: loaded }));
      if (entry.trust !== 'local-dev') {
        const nextMeta: PersistedInstalledPlugin = {
          id: entry.id,
          name: entry.name,
          version: entry.version,
          bundleUrl: entry.resolvedBundleUrl ?? entry.cdnEntryUrl ?? '',
          sha384: loaded.verifiedSha384,
          installedAt: new Date().toISOString(),
        };
        setInstalledMeta(prev => {
          const updated = [nextMeta, ...prev.filter(item => item.id !== entry.id)];
          savePersistedInstalledPlugins(updated);
          return updated;
        });
      }
      setActiveRunnerId(entry.id);
      setParamValues(defaultValuesForPluginSchema(loaded.paramSchema));
      setValidationFailure(null);
      setCrashFailure(null);
      if (deepLinkPluginId === entry.id) onConsumeDeepLink?.();
      const sriMatched = loaded.sriStatus === 'verified';
      onNotice?.({
        title: entry.trust === 'local-dev' ? `Reloaded ${entry.name}` : `Installed ${entry.name}`,
        hint: sriMatched
          ? `Verified ${loaded.verifiedSha384.slice(0, 22)}… via SHA-384 SRI.`
          : `Loaded unsigned local loopback bundle (${loaded.verifiedSha384.slice(0, 18)}…).`,
        detail: '',
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyPluginId(null);
    }
  }, [loadedPlugins, deepLinkPluginId, onConsumeDeepLink, onNotice]);

  const handleUninstallPlugin = useCallback((id: string) => {
    loadedPlugins[id]?.dispose();
    setLoadedPlugins(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setInstalledMeta(prev => {
      const updated = prev.filter(item => item.id !== id);
      savePersistedInstalledPlugins(updated);
      return updated;
    });
    if (activeRunnerId === id) setActiveRunnerId(null);
  }, [loadedPlugins, activeRunnerId]);

  const handleOpenRunner = useCallback(async (entry: PluginRegistryEntry) => {
    const loaded = loadedPlugins[entry.id];
    if (loaded) {
      setActiveRunnerId(entry.id);
      setParamValues(defaultValuesForPluginSchema(loaded.paramSchema));
      setValidationFailure(null);
      setCrashFailure(null);
      return;
    }
    await handleInstallPlugin(entry);
  }, [loadedPlugins, handleInstallPlugin]);

  const activeLoaded = activeRunnerId ? loadedPlugins[activeRunnerId] ?? null : null;
  const activeInspection = useMemo(
    () => (activeLoaded ? inspectLoadedPluginCatalog(activeLoaded) : null),
    [activeLoaded],
  );
  const activeUiSchemaValidation = useMemo(() => {
    if (!activeLoaded) return null;
    const cmdName =
      activeLoaded.workerHandle?.operationKinds?.[0] ??
      activeLoaded.descriptor?.operations?.[0]?.kind ??
      activeLoaded.id;
    const declarativeSchema = paramSchemaToDeclarativeUiSchema(
      activeLoaded.id,
      activeLoaded.entry.name,
      activeLoaded.paramSchema,
      cmdName,
    );
    return validatePluginUiSchema(declarativeSchema);
  }, [activeLoaded]);

  const handleInsertSolid = useCallback(async () => {
    if (!activeRunnerId || insertingSolid) return;
    const loaded = loadedPlugins[activeRunnerId];
    if (!loaded) return;
    setInsertingSolid(true);
    setErrorBanner(null);
    setValidationFailure(null);
    setCrashFailure(null);
    if (activeUiSchemaValidation && !activeUiSchemaValidation.ok) {
      setValidationFailure(classifyPluginExecutionError(activeUiSchemaValidation));
      setInsertingSolid(false);
      return;
    }
    try {
      const result = await executeLoadedPluginIntoDocAsync(doc, loaded, paramValues, {
        budget: {
          timeoutMs: DEFAULT_PLUGIN_WORKER_TIMEOUT_MS,
          memoryCapBytes: DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES,
        },
        source: 'plugin',
      });
      if (onCommitDoc(result.doc)) {
        onNotice?.({
          title: `Inserted ${result.partName}`,
          hint: `Generated exact ${result.faceCount}-face B-Rep solid via ${loaded.entry.id}.`,
          detail: '',
        });
        onFrameViewport?.();
        onClose();
      }
    } catch (err) {
      const failure = classifyPluginExecutionError(err);
      if (failure.shouldOpenCrashDialog) {
        setCrashFailure(failure);
      } else {
        // Normal input validation refusals surface inline without opening a crash dialog (#2384).
        setValidationFailure(failure);
      }
    } finally {
      setInsertingSolid(false);
    }
  }, [activeRunnerId, insertingSolid, loadedPlugins, activeUiSchemaValidation, doc, paramValues, onCommitDoc, onNotice, onFrameViewport, onClose]);

  const handleLoadCustomUrl = useCallback(async () => {
    const trimmed = devUrl.trim();
    if (!trimmed) return;
    if (!isAllowedLoopbackDevPluginUrl(trimmed)) {
      setErrorBanner('Blocked non-loopback developer plugin URL. Only http://localhost or http://127.0.0.1 URLs are permitted.');
      return;
    }
    const customEntry = createDevPluginRegistryEntry(trimmed);
    await handleInstallPlugin(customEntry, { cacheBust: true });
    setDevUrl('');
  }, [devUrl, handleInstallPlugin]);

  const updateParamValue = useCallback((name: string, nextValue: string | number | boolean) => {
    setParamValues(prev => ({ ...prev, [name]: nextValue }));
    setValidationFailure(null);
  }, []);

  const renderSchemaField = (name: string, field: PluginParamSchema) => {
    const label = field.label ?? name;
    const val = paramValues[name];
    if (field.kind === 'enum') {
      return (
        <label key={name} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{label}</span>
          <Select
            value={String(val ?? field.default)}
            onValueChange={v => updateParamValue(name, v)}
          >
            <SelectTrigger aria-label={label} data-plugin-param={name} className="h-7 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {field.options.map(opt => (
                <SelectItem key={opt} value={opt}>{opt}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      );
    }
    if (field.kind === 'boolean') {
      return (
        <label key={name} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{label}</span>
          <Checkbox
            aria-label={label}
            data-plugin-param={name}
            checked={Boolean(val ?? field.default)}
            onCheckedChange={checked => updateParamValue(name, checked)}
          />
        </label>
      );
    }
    if (field.kind === 'string') {
      return (
        <label key={name} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{label}</span>
          <Input
            className="h-7 w-40 text-xs"
            aria-label={label}
            data-plugin-param={name}
            value={String(val ?? field.default)}
            onChange={e => updateParamValue(name, e.target.value)}
          />
        </label>
      );
    }
    if (field.kind === 'selection') return null;

    const min = field.kind === 'length' ? field.minMm : field.kind === 'angle' ? field.minDeg : field.min;
    const max = field.kind === 'length' ? field.maxMm : field.kind === 'angle' ? field.maxDeg : field.max;
    const step = field.kind === 'length'
      ? (field.stepMm ?? 0.5)
      : field.kind === 'angle'
        ? (field.stepDeg ?? 0.5)
        : field.kind === 'integer'
          ? (field.step ?? 1)
          : (field.step ?? 0.5);
    const unit = field.kind === 'length' ? 'mm' : field.kind === 'angle' ? '°' : '';
    const numVal = Number(val ?? (field.kind === 'length' ? field.defaultMm : field.kind === 'angle' ? field.defaultDeg : field.default));

    return (
      <div key={name} className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{label}</span>
          <div className="flex items-center gap-1">
            <Input
              type="number"
              className="h-7 w-24 text-right font-mono text-xs"
              aria-label={label}
              data-plugin-param={name}
              min={min}
              max={max}
              step={step}
              value={Number.isFinite(numVal) ? numVal : 0}
              onChange={e => {
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed)) {
                  updateParamValue(name, field.kind === 'integer' ? Math.round(parsed) : parsed);
                }
              }}
            />
            {unit && <span className="w-6 font-mono text-[10.5px] text-muted-foreground">{unit}</span>}
          </div>
        </div>
        {min !== undefined && max !== undefined && (
          <Slider
            aria-label={`${label} slider`}
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(numVal) ? numVal : min}
            onValueChange={v => updateParamValue(name, field.kind === 'integer' ? Math.round(v) : v)}
          />
        )}
      </div>
    );
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.code === 'Escape' || event.key === 'Escape') && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent
        role="dialog"
        aria-modal="true"
        className="flex max-h-[84vh] w-[min(920px,94vw)] max-w-[920px] flex-col gap-3 overflow-hidden p-4"
        aria-label="BaroCSS CAD Plugin Marketplace"
        data-plugin-marketplace-dialog="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/70 pb-2.5">
          <div>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <span>{t('pluginMarketplace.title')}</span>
              <Badge variant="secondary" className="font-mono text-[10px]">
                SPI v3 · SHA-384 SRI
              </Badge>
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
              {t('pluginMarketplace.subtitle')}{' '}
              <a
                href={PLUGIN_MARKETPLACE_SITE_URL}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline-offset-2 hover:underline"
              >
                cad-plugins.barocss.com
              </a>
            </DialogDescription>
          </div>
          <div className="flex items-center gap-1.5">
            {(developerMode || Boolean(devPluginUrl) || Boolean(devPluginError)) && (
              <Button
                type="button"
                size="xs"
                variant={showDevMode ? 'secondary' : 'outline'}
                data-plugin-dev-toggle="true"
                onClick={() => setShowDevMode(v => !v)}
              >
                Dev URL
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={loadingRegistry}
              onClick={() => void refreshRegistry()}
            >
              {loadingRegistry ? t('pluginMarketplace.syncing') : t('pluginMarketplace.refresh')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-8 w-8 min-h-8 min-w-8"
              aria-label={t('pluginMarketplace.close')}
              data-plugin-modal-close="true"
              onClick={onClose}
            >
              ×
            </Button>
          </div>
        </div>

        {/* 2-Tab Navigation: Marketplace | Plugin Dev & Kernel Lab (#184, #986) */}
        <div className="flex items-center gap-1.5 border-b border-border/60 pb-2" role="tablist" aria-label={t('pluginMarketplace.title')}>
          <Button
            type="button"
            size="xs"
            role="tab"
            aria-selected={dialogTab === 'marketplace'}
            data-state={dialogTab === 'marketplace' ? 'active' : 'inactive'}
            variant="ghost"
            data-plugin-tab="marketplace"
            className={
              'h-7 px-3 text-[12px] font-medium focus-visible:ring-0 ' +
              (dialogTab === 'marketplace'
                ? 'border border-primary bg-primary/15 text-foreground'
                : 'border border-border/60 bg-transparent text-muted-foreground')
            }
            onClick={() => setDialogTab('marketplace')}
          >
            {t('pluginLab.tabMarketplace')}
          </Button>
          {(developerMode || Boolean(devPluginUrl) || Boolean(devPluginError)) && (
            <Button
              type="button"
              size="xs"
              role="tab"
              aria-selected={dialogTab === 'dev-kernel-lab'}
              data-state={dialogTab === 'dev-kernel-lab' ? 'active' : 'inactive'}
              variant="ghost"
              data-plugin-tab="dev-kernel-lab"
              className={
                'h-7 px-3 text-[12px] font-medium focus-visible:ring-0 ' +
                (dialogTab === 'dev-kernel-lab'
                  ? 'border border-primary bg-primary/15 text-foreground'
                  : 'border border-border/60 bg-transparent text-muted-foreground')
              }
              onClick={() => setDialogTab('dev-kernel-lab')}
            >
              {t('pluginLab.tabDevKernelLab')}
            </Button>
          )}
        </div>

        {(developerMode || Boolean(devPluginUrl) || Boolean(devPluginError)) && dialogTab === 'dev-kernel-lab' ? (
          <PluginDevKernelLabTab doc={doc} onNotice={onNotice} onOpenLabsDrawer={onOpenLabsDrawer} />
        ) : (
        <>
        {/* Local Developer Mode (?devPlugin=http://localhost|127.0.0.1) banner */}
        {devPluginError && (
          <div
            role="alert"
            data-plugin-dev-rejected="true"
            className="flex items-center justify-between gap-2 rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs text-destructive"
          >
            <span>{devPluginError}</span>
            <Button type="button" size="xs" variant="ghost" onClick={onConsumeDevPlugin}>
              Dismiss
            </Button>
          </div>
        )}

        {devPluginEntry && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs"
            data-plugin-dev-banner="true"
          >
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <Badge variant="outline" className="border-amber-400/60 font-mono text-[9.5px] text-amber-300">
                  Local Developer Mode
                </Badge>
                <span className="font-semibold text-foreground">{devPluginEntry.name}</span>
              </div>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                Loopback ESM: {devPluginEntry.resolvedBundleUrl}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                data-plugin-dev-reload="true"
                disabled={busyPluginId === devPluginEntry.id}
                onClick={() => void handleInstallPlugin(devPluginEntry, { cacheBust: true })}
              >
                {busyPluginId === devPluginEntry.id
                  ? 'Reloading…'
                  : loadedPlugins[devPluginEntry.id]
                    ? 'Reload Plugin'
                    : 'Load Local Plugin'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={onConsumeDevPlugin}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* Deep-link ?installPlugin=<id> confirmation banner */}
        {deepLinkEntry && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-2 text-xs"
            data-plugin-deeplink-banner={deepLinkEntry.id}
          >
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold text-foreground">
                Ready to install: {deepLinkEntry.name} (v{deepLinkEntry.version})
              </span>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                Permissions: {deepLinkEntry.permissions.join(', ')} · {deepLinkEntry.sha384 ? `SRI ${deepLinkEntry.sha384.slice(0, 22)}…` : 'External'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="default"
                data-plugin-deeplink-install={deepLinkEntry.id}
                disabled={busyPluginId === deepLinkEntry.id}
                onClick={() => void handleInstallPlugin(deepLinkEntry)}
              >
                {busyPluginId === deepLinkEntry.id ? 'Verifying…' : `Install & Open ${deepLinkEntry.id}`}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={onConsumeDeepLink}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {showDevMode && (
          <div className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/20 p-2">
            <Input
              aria-label="Custom ESM plugin URL"
              placeholder="https://cad-plugins.barocss.com/bundles/barocss-gears-pro.mjs"
              className="h-7 flex-1 font-mono text-xs"
              data-plugin-dev-url-input="true"
              value={devUrl}
              onChange={e => setDevUrl(e.target.value)}
            />
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={!devUrl.trim() || busyPluginId !== null}
              onClick={() => void handleLoadCustomUrl()}
            >
              Load ESM
            </Button>
          </div>
        )}

        {registryNotice && (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
            {registryNotice}
          </div>
        )}

        {errorBanner && (
          <div role="alert" className="rounded border border-destructive/50 bg-destructive/15 px-2.5 py-1.5 text-xs text-destructive">
            {errorBanner}
          </div>
        )}

        {crashFailure && crashFailure.shouldOpenCrashDialog && (
          <div
            role="alertdialog"
            aria-label="Plugin execution crash"
            data-plugin-crash-dialog="true"
            data-plugin-error-kind={crashFailure.kind}
            className="flex flex-col gap-1.5 rounded-md border border-destructive/60 bg-destructive/15 px-3 py-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-destructive">Plugin Worker Crash</span>
                <Badge variant="outline" className="border-destructive/50 font-mono text-[10px] text-destructive">
                  {crashFailure.code}
                </Badge>
                {crashFailure.timedOut && (
                  <Badge variant="outline" className="border-destructive/50 font-mono text-[10px] text-destructive">
                    Timeout Terminated
                  </Badge>
                )}
                {crashFailure.memoryExceeded && (
                  <Badge variant="outline" className="border-destructive/50 font-mono text-[10px] text-destructive">
                    Memory Cap Exceeded
                  </Badge>
                )}
              </div>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setCrashFailure(null)}
              >
                Dismiss
              </Button>
            </div>
            <p className="m-0 text-xs text-foreground">{crashFailure.message}</p>
          </div>
        )}

        {/* Active Schema-Driven Plugin Runner View OR Marketplace Grid */}
        {activeLoaded ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1" data-plugin-runner={activeLoaded.id}>
            <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/20 p-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{activeLoaded.entry.name}</span>
                  {(() => {
                    const trust = resolvePluginTrustBadge(activeLoaded.entry);
                    const targetBadge = resolvePluginTargetBadge(activeLoaded.entry, activeLoaded.descriptor);
                    return (
                      <>
                        <Badge
                          variant={trust.tier === 'official' ? 'secondary' : 'outline'}
                          className="font-mono text-[9.5px]"
                          data-plugin-trust-badge={trust.tier}
                        >
                          {trust.label}
                        </Badge>
                        <Badge
                          variant={targetBadge.target === 'studio' ? 'default' : 'outline'}
                          className="font-mono text-[9.5px]"
                          data-plugin-target-badge={targetBadge.target}
                        >
                          {targetBadge.label}
                        </Badge>
                      </>
                    );
                  })()}
                  {activeLoaded.sriStatus === 'verified' && (
                    <Badge variant="secondary" className="font-mono text-[9.5px]" data-plugin-sri-verified="true">
                      SHA-384 Verified
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                  {activeInspection?.summary}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {activeLoaded.entry.trust === 'local-dev' && (
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    data-plugin-runner-reload="true"
                    disabled={busyPluginId === activeLoaded.id}
                    onClick={() => void handleInstallPlugin(activeLoaded.entry, { cacheBust: true })}
                  >
                    {busyPluginId === activeLoaded.id ? 'Reloading…' : 'Reload Plugin'}
                  </Button>
                )}
                <Button type="button" size="xs" variant="outline" onClick={() => setActiveRunnerId(null)}>
                  Back to Marketplace
                </Button>
              </div>
            </div>

            {(() => {
              const studioUi = resolveStudioUiDescriptor(activeLoaded.entry, activeLoaded.descriptor);
              return studioUi ? (
                <StudioExtensionHostPanel
                  pluginId={activeLoaded.id}
                  studioUi={studioUi}
                  doc={doc}
                />
              ) : null;
            })()}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* Auto-Generated PluginParamSchema Form */}
              <div className="flex flex-col gap-2.5 rounded-md border border-border/70 bg-background/60 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Schema-Driven Parameters
                </div>
                {Object.keys(activeLoaded.paramSchema).length === 0 ? (
                  <div className="text-xs text-muted-foreground">
                    This catalog plugin registers data directly into the BaroCSS SDK registry with zero extra parameters.
                  </div>
                ) : (
                  Object.entries(activeLoaded.paramSchema).map(([key, field]) => renderSchemaField(key, field))
                )}
                {validationFailure && !validationFailure.shouldOpenCrashDialog && (
                  <div
                    role="status"
                    data-plugin-invalid-input-feedback="true"
                    data-plugin-error-kind={validationFailure.kind}
                    className="rounded border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200"
                  >
                    <div className="font-semibold">Invalid input ({validationFailure.code})</div>
                    <div className="mt-0.5 text-xs">{validationFailure.message}</div>
                  </div>
                )}
                <div className="mt-2 flex items-center justify-end gap-2 border-t border-border/60 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    data-plugin-run-insert="true"
                    disabled={insertingSolid}
                    onClick={() => void handleInsertSolid()}
                  >
                    {insertingSolid ? 'Inserting…' : 'Insert 3D Solid into Viewport'}
                  </Button>
                </div>
              </div>

              {/* Catalog / Preview Inspection */}
              <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-background/60 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  {activeInspection?.kind === 'feature' ? 'Preview & Security Receipt' : 'Registered Catalog Entries'}
                </div>
                {activeLoaded.entry.resolvedPreviewUrl && (
                  <div className="plugin-preview-frame flex h-36 items-center justify-center rounded border border-border/60 p-2">
                    <img
                      src={activeLoaded.entry.resolvedPreviewUrl}
                      alt={activeLoaded.entry.name}
                      className="plugin-preview-img max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="font-mono text-[10px] text-muted-foreground break-all">
                  SRI: {activeLoaded.verifiedSha384}
                </div>
                {activeInspection && activeInspection.rows.length > 0 && (
                  <div className="flex max-h-36 flex-col gap-1 overflow-y-auto pt-1">
                    {activeInspection.rows.map(row => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-2 rounded border border-border/50 bg-muted/20 px-2 py-1 text-[11px]"
                      >
                        <span className="font-medium text-foreground">{row.label}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{row.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Search plugins"
                placeholder="Search gears, 80/20 extrusions, bend tables, DFM…"
                className="h-8 min-w-[220px] flex-1 text-xs"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-1">
                {CATEGORIES.map(cat => (
                  <Button
                    key={cat}
                    type="button"
                    size="xs"
                    variant={category === cat ? 'default' : 'outline'}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-y-auto pr-1 md:grid-cols-2" data-plugin-cards="true">
              {filteredPlugins.map(entry => {
                const isLoaded = Boolean(loadedPlugins[entry.id]);
                const isInstalled = isLoaded || installedMeta.some(m => m.id === entry.id);
                const rawUrl = entry.resolvedBundleUrl ?? entry.cdnEntryUrl ?? '';
                const isNpmOnly = entry.runtime === 'npm-package' || /\.tgz(?:$|\?)/i.test(rawUrl);
                const hasBundle = !isNpmOnly && Boolean(rawUrl);
                const isBusy = busyPluginId === entry.id;
                const trust = resolvePluginTrustBadge(entry);
                const targetBadge = resolvePluginTargetBadge(entry);
                return (
                  <div
                    key={entry.id}
                    data-plugin-card={entry.id}
                    className="flex flex-col justify-between gap-2 rounded-md border border-border/80 bg-background/60 p-3"
                  >
                    <div className="flex gap-3">
                      {entry.resolvedPreviewUrl && (
                        <div className="plugin-preview-frame flex h-20 w-24 shrink-0 items-center justify-center rounded border border-border/60 p-1.5">
                          <img
                            src={entry.resolvedPreviewUrl}
                            alt={entry.name}
                            className="plugin-preview-img h-full w-full object-contain"
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">{entry.name}</span>
                          <Badge
                            variant={trust.tier === 'official' ? 'secondary' : 'outline'}
                            className="font-mono text-[9px]"
                            data-plugin-trust-badge={trust.tier}
                          >
                            {trust.label}
                          </Badge>
                          <Badge
                            variant={targetBadge.target === 'studio' ? 'default' : 'outline'}
                            className="font-mono text-[9px]"
                            data-plugin-target-badge={targetBadge.target}
                          >
                            {targetBadge.label}
                          </Badge>
                          {entry.sha384 && (
                            <Badge variant="outline" className="font-mono text-[9px]">
                              SHA-384
                            </Badge>
                          )}
                          <Badge variant="outline" className="font-mono text-[9px]">
                            {entry.category}
                          </Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {entry.description}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                          <span className="font-mono">v{entry.version}</span>
                          {entry.permissions.length > 0 && (
                            <>
                              <span>·</span>
                              <span>
                                {entry.permissions
                                  .map(perm => {
                                    if (perm === 'brep:read') return t('pluginMarketplace.perm.brepRead');
                                    if (perm === 'brep:write') return t('pluginMarketplace.perm.brepWrite');
                                    if (perm === 'doc:read') return t('pluginMarketplace.perm.docRead');
                                    if (perm === 'doc:write') return t('pluginMarketplace.perm.docWrite');
                                    if (perm === 'ui:read') return t('pluginMarketplace.perm.uiRead');
                                    if (perm === 'network') return t('pluginMarketplace.perm.network');
                                    return perm;
                                  })
                                  .join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {developerMode ? entry.id : `v${entry.version}`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isInstalled && hasBundle && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => handleUninstallPlugin(entry.id)}
                          >
                            {t('pluginMarketplace.uninstall')}
                          </Button>
                        )}
                        {hasBundle ? (
                          <Button
                            type="button"
                            size="xs"
                            variant={isInstalled ? 'secondary' : 'default'}
                            data-plugin-install-btn={entry.id}
                            disabled={isBusy}
                            onClick={() => void (isInstalled ? handleOpenRunner(entry) : handleInstallPlugin(entry))}
                          >
                            {isBusy ? t('pluginMarketplace.verifying') : isInstalled ? t('pluginMarketplace.configureRun') : t('pluginMarketplace.install')}
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="font-mono text-[9.5px]" data-plugin-sdk-pkg={entry.id}>
                              SDK Package
                            </Badge>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              data-plugin-copy-install={entry.id}
                              onClick={() => handleCopyNpmInstall(entry)}
                            >
                              {copiedPkgId === entry.id ? 'Copied!' : 'Copy install'}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        </>
        )}
      </DialogContent>
    </Dialog>
  );
}
