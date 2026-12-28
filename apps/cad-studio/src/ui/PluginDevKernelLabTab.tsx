import { memo, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  FlaskConical,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CadPluginChannel, KernelOpExecutionMode, KernelOpKind, ShadowDiffReport } from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  clearStudioShadowReports,
  getStudioPluginChannels,
  getStudioShadowMode,
  getStudioShadowReports,
  listLocalDevPluginsV3,
  loadLocalDevPluginV3FromUrl,
  runStudioKernelShadowBenchmark,
  setStudioPluginChannels,
  setStudioShadowMode,
  studioPluginHostV3,
  subscribeStudioPluginHostV3,
  unregisterLocalDevPluginV3,
} from '../plugins/studioPluginHostV3';
import { useStudioT } from '../i18n/StudioLocaleContext';

const ALL_CHANNELS: readonly CadPluginChannel[] = Object.freeze(['stable', 'lab', 'experimental']);
const SHADOW_MODES: readonly KernelOpExecutionMode[] = Object.freeze(['baseline', 'shadow-compare', 'override']);
const SHADOW_OPS: readonly KernelOpKind[] = Object.freeze(['boolean', 'fillet', 'carve']);

interface PluginDevKernelLabTabProps {
  readonly doc: StudioDoc;
  readonly onNotice?: (notice: { title: string; hint: string; detail: string }) => void;
  readonly onOpenLabsDrawer?: () => void;
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return '—';
  return ms < 1 ? `${ms.toFixed(2)} ms` : `${ms.toFixed(1)} ms`;
}

function formatDeltaVol(report: ShadowDiffReport): string {
  if (report.volumeDeltaMm3 === null || report.volumeDriftRatio === null) return '—';
  const pct = (report.volumeDriftRatio * 100).toFixed(3);
  const abs = Math.abs(report.volumeDeltaMm3) < 1e-4 ? '0' : report.volumeDeltaMm3.toFixed(2);
  return `${abs} mm³ (${pct}%)`;
}

function verdictStyle(verdict: ShadowDiffReport['verdict']): string {
  if (verdict === 'PROMOTE_CANDIDATE') {
    return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300';
  }
  if (verdict === 'BLOCKED_VOLUME_DRIFT') {
    return 'border-amber-500/50 bg-amber-500/15 text-amber-300';
  }
  return 'border-rose-500/50 bg-rose-500/15 text-rose-300';
}

/**
 * Plugin Dev & Kernel Lab tab inside `PluginMarketplaceDialog` (#184 Wave 3 S2):
 * Controls unified `CadPluginHostV3` channels, local `.mjs` plugin registration + hot-reload,
 * and `KernelOpShadowHarness` (`baseline` | `shadow-compare` | `override`) diff benchmarking.
 */
export const PluginDevKernelLabTab = memo(function PluginDevKernelLabTab({
  doc,
  onNotice,
  onOpenLabsDrawer,
}: PluginDevKernelLabTabProps) {
  const t = useStudioT();
  const [tick, setTick] = useState(0);
  const [devUrl, setDevUrl] = useState('');
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedOp, setSelectedOp] = useState<KernelOpKind>('boolean');

  useEffect(() => subscribeStudioPluginHostV3(() => setTick(v => v + 1)), []);

  void tick;
  const enabledChannels = getStudioPluginChannels();
  const shadowMode = getStudioShadowMode();
  const reports = getStudioShadowReports();
  const devPlugins = listLocalDevPluginsV3();
  const registeredPlugins = studioPluginHostV3.listPlugins();
  const enabledViews = studioPluginHostV3.listViews('inspector');
  const enabledOps = studioPluginHostV3.listKernelOps();

  const toggleChannel = useCallback((channel: CadPluginChannel) => {
    const current = getStudioPluginChannels();
    if (channel === 'stable') return; // stable channel always remains active
    const next = current.includes(channel)
      ? current.filter(c => c !== channel)
      : [...current, channel];
    setStudioPluginChannels(next);
  }, []);

  const handleLoadDevPlugin = useCallback(async (urlToLoad?: string) => {
    const target = (urlToLoad ?? devUrl).trim();
    if (!target) return;
    setLoadingUrl(true);
    setLoadError(null);
    try {
      const record = await loadLocalDevPluginV3FromUrl(target);
      if (!urlToLoad) setDevUrl('');
      onNotice?.({
        title: record.reloadCount > 0
          ? t('pluginLab.reloadedToast', { name: record.name })
          : t('pluginLab.registeredToast', { name: record.name }),
        hint: `${record.id} v${record.version} (${record.channel})`,
        detail: '',
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingUrl(false);
    }
  }, [devUrl, onNotice, t]);

  const handleRunShadow = useCallback(() => {
    setLoadError(null);
    try {
      const outcome = runStudioKernelShadowBenchmark(selectedOp, doc, shadowMode);
      if (outcome.report) {
        onNotice?.({
          title: t('pluginLab.shadowCompletedToast', { op: selectedOp, verdict: outcome.report.verdict }),
          hint: `${formatMs(outcome.report.baseMs)} vs ${formatMs(outcome.report.expMs)}`,
          detail: '',
        });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [doc, onNotice, selectedOp, shadowMode, t]);

  return (
    <div
      className="flex flex-1 flex-col gap-3 overflow-y-auto pr-1"
      data-plugin-dev-kernel-lab="true"
    >
      {/* 1. Unified CadPluginHostV3 Runtime Channels */}
      <section className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <FlaskConical className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
            <h3 className="m-0 text-[13px] font-semibold text-foreground">
              {t('pluginLab.channelsTitle')}
            </h3>
          </div>
          <span className="text-[12px] text-muted-foreground [font-family:var(--mono)]">
            {t('pluginLab.hostSummary', {
              plugins: registeredPlugins.length,
              views: enabledViews.length,
              ops: enabledOps.length,
            })}
          </span>
        </div>

        <p className="m-0 text-[12px] leading-snug text-muted-foreground">
          {t('pluginLab.channelsHint')}
        </p>

        <div className="grid grid-cols-3 gap-2">
          {ALL_CHANNELS.map(ch => {
            const active = enabledChannels.includes(ch);
            return (
              <Button
                key={ch}
                type="button"
                size="sm"
                variant={active ? 'secondary' : 'outline'}
                disabled={ch === 'stable'}
                aria-pressed={active}
                data-channel-toggle={ch}
                className={
                  'h-8 justify-between px-2.5 text-[12px] font-medium ' +
                  (active
                    ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                    : 'text-muted-foreground')
                }
                onClick={() => toggleChannel(ch)}
              >
                <span className="capitalize">{ch}</span>
                <span className="text-[11px] font-semibold">
                  {active ? t('pluginLab.stateOn') : t('pluginLab.stateOff')}
                </span>
              </Button>
            );
          })}
        </div>

        {onOpenLabsDrawer && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
            <span className="text-[12px] text-muted-foreground">
              {t('pluginLab.openLabsDrawerHint')}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-open-labs-drawer-btn="true"
              className="h-8 gap-1.5 border border-primary bg-primary/15 px-3 text-[12px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/25"
              onClick={onOpenLabsDrawer}
            >
              <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
              <span>{t('pluginLab.openLabsDrawerBtn', { count: enabledViews.length || 59 })}</span>
            </Button>
          </div>
        )}
      </section>

      {/* 2. Local Dev .mjs Plugin Registration & Hot-Reload */}
      <section className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3">
        <div className="flex items-center gap-1.5">
          <Upload className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
          <h3 className="m-0 text-[13px] font-semibold text-foreground">
            {t('pluginLab.localDevTitle')}
          </h3>
        </div>
        <p className="m-0 text-[12px] leading-snug text-muted-foreground">
          {t('pluginLab.localDevHint')}
        </p>
        <div className="flex items-center gap-2">
          <Input
            type="url"
            value={devUrl}
            onChange={e => setDevUrl(e.target.value)}
            placeholder="http://127.0.0.1:4173/my-cad-plugin-v3.mjs"
            aria-label={t('pluginLab.localDevUrlAria')}
            data-dev-v3-url-input="true"
            className="h-8 flex-1 text-[12px] [font-family:var(--mono)]"
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleLoadDevPlugin();
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="default"
            disabled={loadingUrl || !devUrl.trim()}
            data-dev-v3-load-btn="true"
            className="h-8 gap-1.5 px-3 text-[12px]"
            onClick={() => void handleLoadDevPlugin()}
          >
            <Upload className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{loadingUrl ? t('pluginLab.loading') : t('pluginLab.registerBtn')}</span>
          </Button>
        </div>

        {loadError && (
          <div
            role="alert"
            className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[12px] text-rose-300"
          >
            {loadError}
          </div>
        )}

        {devPlugins.length > 0 ? (
          <div className="flex flex-col gap-1.5" data-dev-v3-list="true">
            {devPlugins.map(rec => (
              <div
                key={rec.id}
                data-dev-v3-item={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-2"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-semibold text-foreground">
                      {rec.name}
                    </span>
                    <Badge variant="outline" className="h-4 px-1.5 font-mono text-[10px]">
                      v{rec.version} · {rec.channel}
                    </Badge>
                  </div>
                  <span className="truncate text-[11.5px] text-muted-foreground [font-family:var(--mono)]">
                    {rec.id} · N:{rec.counts.nodes} A:{rec.counts.actions} V:{rec.counts.views} K:{rec.counts.kernelOps}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={loadingUrl}
                    data-dev-v3-reload={rec.id}
                    className="h-7 gap-1 px-2 text-[12px]"
                    onClick={() => void handleLoadDevPlugin(rec.url)}
                  >
                    <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('pluginLab.hotReloadBtn')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t('pluginLab.unloadAria', { name: rec.name })}
                    data-dev-v3-unload={rec.id}
                    onClick={() => unregisterLocalDevPluginV3(rec.id)}
                  >
                    <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[12px] text-muted-foreground">
            {t('pluginLab.localDevEmpty')}
          </p>
        )}
      </section>

      {/* 3. Kernel Op Shadow / Override Switcher + Live ShadowDiffReport */}
      <section className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Activity className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
            <h3 className="m-0 text-[13px] font-semibold text-foreground">
              {t('pluginLab.shadowTitle')}
            </h3>
          </div>
          {reports.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-shadow-clear-btn="true"
              onClick={clearStudioShadowReports}
            >
              {t('pluginLab.clearReportsBtn')}
            </Button>
          )}
        </div>

        <p className="m-0 text-[12px] leading-snug text-muted-foreground">
          {t('pluginLab.shadowHint')}
        </p>

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('pluginLab.shadowModeAria')}>
          {SHADOW_MODES.map(mode => {
            const active = shadowMode === mode;
            const modeLabel = mode === 'baseline'
              ? t('pluginLab.modeBaseline')
              : mode === 'shadow-compare'
                ? t('pluginLab.modeShadowCompare')
                : t('pluginLab.modeOverride');
            return (
              <Button
                key={mode}
                type="button"
                size="xs"
                variant={active ? 'secondary' : 'outline'}
                aria-pressed={active}
                data-shadow-mode={mode}
                className={
                  'h-7 justify-center px-2 text-[12px] font-medium ' +
                  (active
                    ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                    : 'text-muted-foreground')
                }
                onClick={() => setStudioShadowMode(mode)}
              >
                {modeLabel}
              </Button>
            );
          })}
        </div>

        {/* Benchmark Trigger Bar */}
        <div className="flex items-center gap-2">
          <Select
            value={selectedOp}
            onValueChange={v => setSelectedOp(v as KernelOpKind)}
          >
            <SelectTrigger aria-label={t('pluginLab.shadowOpAria')} data-shadow-op-select="true" className="h-8 w-44 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SHADOW_OPS.map(op => (
                <SelectItem key={op} value={op}>{op}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="default"
            data-shadow-run-btn="true"
            className="h-8 gap-1.5 px-3 text-[12px]"
            onClick={handleRunShadow}
          >
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('pluginLab.runShadowBtn')}</span>
          </Button>
        </div>

        {/* Live ShadowDiffReport Telemetry Cards */}
        {reports.length > 0 ? (
          <div className="flex flex-col gap-2" data-shadow-report-list="true">
            {[...reports].reverse().slice(0, 6).map((rep, idx) => (
              <div
                key={`${rep.op}-${rep.candidateId}-${idx}`}
                data-shadow-report-item={rep.op}
                className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/70 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {rep.verdict === 'PROMOTE_CANDIDATE' ? (
                      <CheckCircle2 className="size-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
                    )}
                    <span className="text-[12.5px] font-semibold text-foreground [font-family:var(--mono)]">
                      {rep.op} · {rep.candidateId}
                    </span>
                  </div>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold [font-family:var(--mono)] ${verdictStyle(rep.verdict)}`}
                    data-shadow-verdict={rep.verdict}
                  >
                    {rep.verdict}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 text-[12px]">
                  <div className="flex flex-col rounded bg-muted/30 px-2 py-1">
                    <span className="text-[11px] text-muted-foreground">ΔV</span>
                    <span className="font-medium text-foreground [font-family:var(--mono)]">
                      {formatDeltaVol(rep)}
                    </span>
                  </div>
                  <div className="flex flex-col rounded bg-muted/30 px-2 py-1">
                    <span className="text-[11px] text-muted-foreground">Δfaces / Δedges</span>
                    <span className="font-medium text-foreground [font-family:var(--mono)]">
                      {rep.faceCountDelta ?? '—'} / {rep.edgeCountDelta ?? '—'}
                    </span>
                  </div>
                  <div className="flex flex-col rounded bg-muted/30 px-2 py-1">
                    <span className="text-[11px] text-muted-foreground">{t('pluginLab.manifoldLabel')}</span>
                    <span className={'font-semibold [font-family:var(--mono)] ' + (rep.baseValid && rep.expValid ? 'text-emerald-400' : 'text-rose-400')}>
                      {rep.baseValid && rep.expValid ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <div className="flex flex-col rounded bg-muted/30 px-2 py-1">
                    <span className="text-[11px] text-muted-foreground">base vs exp</span>
                    <span className="font-medium text-foreground [font-family:var(--mono)]">
                      {formatMs(rep.baseMs)} / {formatMs(rep.expMs)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[12px] text-muted-foreground" data-shadow-empty-hint="true">
            {t('pluginLab.shadowEmptyHint')}
          </p>
        )}
      </section>
    </div>
  );
});
