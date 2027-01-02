import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { lookOf, type Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { MeshAssemblyGpuDrivenStats } from '../viewport/meshAssembly';
import { GPU_DRIVEN_INSTANCE_THRESHOLD } from '../viewport/meshAssembly';
import { computeQuickMeasurement } from '../app/quickMeasurement';
import { formatGridStepInUnit, normalizeLengthUnit } from '../app/lengthUnitFormat';
import { useExclusivePopover } from '../app/popoverBus';
import { VIEWPORT_LAYER_Z_INDEX } from '../app/viewportLayerZIndex';
import { formatShortcutBinding, formatShortcutKbd, type RepeatableTarget } from '../app/repeatCommand';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { CMD_LABEL_I18N_KEY } from './commandI18n';
import { Icon } from './atoms';
import { CursorReadout } from './CursorReadout';
import {
  countRenderedInstanceBodies,
  resolveStatusBarReadout,
  type EvaluatedInstanceTiming,
  type RenderedInstanceBodies,
} from './studioBodyReadout';
import {
  NAVIGATION_PRESETS,
  type NavigationPresetId,
  type NavigationPreferencesState,
  type OrbitAroundMode,
} from '../viewport/navigationPreferences';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface StatusBarNavigationControls {
  navigation: NavigationPreferencesState;
  spacePanActive?: boolean;
  onOpenPreferences?: () => void;
  onOpenGesturePreferences?: () => void;
  mouseGesturesEnabled?: boolean;
}

export interface StatusBarRepeatCommand {
  target: RepeatableTarget | null;
  shortcut: string;
  onRepeat(): void;
}

const ORBIT_PIVOT_ORDER: readonly OrbitAroundMode[] = ['view-center', 'cursor-point', 'origin'];
const ORBIT_PIVOT_I18N_KEY = Object.freeze({
  'view-center': 'statusBar.nav.pivotCenter',
  'cursor-point': 'statusBar.nav.pivotCursor',
  origin: 'statusBar.nav.pivotOrigin',
} as const);

export interface ViewportStatusBarProps {
  readonly ortho: boolean;
  readonly busy: boolean;
  readonly slow: boolean;
  readonly modelUnavailable: boolean;
  readonly fresh: boolean;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly shownBodies: readonly BodyResult[];
  /** True while transient previewBodies are rendered; keeps status bar topology synced with committed bodies (#444). */
  readonly previewing?: boolean;
  /** Number of free/unconsumed sketches in the active document for sketch-only status bar accuracy (#444). */
  readonly freeSketchCount?: number;
  readonly selection: Selection;
  readonly lastMs: number;
  readonly hasInstances: boolean;
  readonly viewportInstances: readonly RenderedInstanceBodies[];
  readonly instanceEntries: ReadonlyMap<string, EvaluatedInstanceTiming>;
  readonly placedBusy: boolean;
  readonly meshOccurrences?: number;
  readonly getGpuDrivenStats?: () => MeshAssemblyGpuDrivenStats | null;
  readonly quickMeasurementEnabled: boolean;
  readonly hideQuickMeasurement?: boolean;
  readonly cursorSink: MutableRefObject<((p: Vec3 | null) => void) | null>;
  readonly navigationControls?: StatusBarNavigationControls;
  readonly repeatCommand?: StatusBarRepeatCommand;
  /** Active viewport rendering backend ('webgpu' | 'webgl2' | 'cpu' | null) for explicit CPU indicator (#435). */
  readonly viewBackend?: 'webgpu' | 'webgl2' | 'cpu' | null;
  /** Collapse navigation controls behind a compact single-row `Nav ▾` popover to maximize 3D canvas area. */
  readonly compactNav?: boolean;
  /** Toggle Perspective <-> Orthographic projection from the status bar badge or Nav popover (#1385). */
  readonly onToggleOrtho?: () => void;
  /** Frame all visible geometry from the Nav popover (#1385). */
  readonly onFitView?: () => void;
  /** Global 3D viewport ground grid visibility (#1385). */
  readonly showGrid?: boolean;
  /** Toggle global 3D viewport ground grid visibility (#1385). */
  readonly onToggleGrid?: () => void;
  /** Live 100 mm real-scale overlay visibility (#2379). */
  readonly showRealScaleOverlay?: boolean;
  /** Toggle live 100 mm real-scale overlay visibility (#2379). */
  readonly onToggleRealScaleOverlay?: () => void;
}

/** Bottom-left viewport status bar showing live Quick Measurement above projection/body/timing readout. */
export const ViewportStatusBar = memo(function ViewportStatusBar({
  ortho,
  busy,
  slow,
  modelUnavailable,
  fresh,
  doc,
  bodies,
  shownBodies,
  previewing = false,
  freeSketchCount,
  selection,
  lastMs,
  hasInstances,
  viewportInstances,
  instanceEntries,
  placedBusy, meshOccurrences, getGpuDrivenStats,
  quickMeasurementEnabled,
  hideQuickMeasurement = false,
  cursorSink,
  navigationControls,
  repeatCommand,
  viewBackend = null,
  compactNav = false,
  onToggleOrtho,
  onFitView,
  showGrid = true,
  onToggleGrid,
  showRealScaleOverlay = false,
  onToggleRealScaleOverlay,
}: ViewportStatusBarProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const repeatLabel = repeatCommand?.target
    ? (() => {
        const key = repeatCommand.target.kind === 'command'
          ? CMD_LABEL_I18N_KEY[repeatCommand.target.commandId]
          : undefined;
        return key ? t(key) : repeatCommand.target.label;
      })()
    : '';
  const [navOpen, setNavOpen] = useState(false);
  const navAnchorRef = useRef<HTMLDivElement>(null);
  useExclusivePopover('nav', compactNav && navOpen, () => setNavOpen(false));
  const quickReadout = useMemo(() => {
    if (!quickMeasurementEnabled || hideQuickMeasurement || modelUnavailable || !fresh || busy) {
      return null;
    }
    return computeQuickMeasurement({ doc, bodies, selection });
  }, [quickMeasurementEnabled, hideQuickMeasurement, modelUnavailable, fresh, busy, doc, bodies, selection]);

  const [gpuStats, setGpuStats] = useState<MeshAssemblyGpuDrivenStats | null>(null);
  const largeAssemblyActive = (meshOccurrences ?? 0) >= GPU_DRIVEN_INSTANCE_THRESHOLD;

  useEffect(() => {
    if (!largeAssemblyActive || !getGpuDrivenStats) {
      setGpuStats(null);
      return;
    }
    const sample = () => {
      const next = getGpuDrivenStats();
      setGpuStats(next && next.active ? next : null);
    };
    sample();
    const id = window.setInterval(sample, 250);
    return () => window.clearInterval(id);
  }, [largeAssemblyActive, getGpuDrivenStats]);

  const rawAuthoritativeBodies = previewing ? bodies : shownBodies;
  const visibleAuthoritativeBodies = useMemo(
    () => rawAuthoritativeBodies.filter(b => !lookOf(doc, b).hidden),
    [rawAuthoritativeBodies, doc],
  );
  const authoritativeBodies = visibleAuthoritativeBodies.length > 0 ? visibleAuthoritativeBodies : rawAuthoritativeBodies;
  const statusText = meshOccurrences ? `${ortho ? 'Orthographic' : 'Perspective'} · ${meshOccurrences.toLocaleString('en-US')} mesh occurrences` : resolveStatusBarReadout({
    ortho,
    busy,
    slow,
    modelUnavailable,
    rootBodiesCount: bodies.length,
    shownBodies: authoritativeBodies,
    lastMs,
    hasInstances,
    viewportInstances,
    instanceEntries,
    placedBusy,
    locale,
  });

  const sketchCount = freeSketchCount ?? doc.nodes.filter(n => n.kind === 'sketch' || n.kind === 'driven-sketch').length;
  const zeroBodiesLabel = authoritativeBodies.length === 0 && !hasInstances && sketchCount > 0
    ? `${t('statusBar.zeroBodies')} · ${sketchCount === 1 ? t('selCtx.sketchOne') : t('selCtx.sketchMany', { count: sketchCount })}`
    : t('statusBar.zeroBodies');
  const selectionSummaryParts: string[] = [];
  if (selection.faces.length > 0) {
    selectionSummaryParts.push(selection.faces.length === 1 ? t('selCtx.faceOne') : t('selCtx.faceMany', { count: selection.faces.length }));
  }
  if (selection.edges.length > 0) {
    selectionSummaryParts.push(selection.edges.length === 1 ? t('selCtx.edgeOne') : t('selCtx.edgeMany', { count: selection.edges.length }));
  }
  if ((selection.vertices?.length ?? 0) > 0) {
    const vCount = selection.vertices!.length;
    selectionSummaryParts.push(vCount === 1 ? t('selCtx.vertexOne') : t('selCtx.vertexMany', { count: vCount }));
  }
  if (selection.bodies.length > 0) {
    selectionSummaryParts.push(selection.bodies.length === 1 ? t('selCtx.bodyOne') : t('selCtx.bodyMany', { count: selection.bodies.length }));
  }
  if ((selection.sketches?.length ?? 0) > 0) {
    const sCount = selection.sketches!.length;
    selectionSummaryParts.push(sCount === 1 ? t('selCtx.sketchOne') : t('selCtx.sketchMany', { count: sCount }));
  }
  const selectionCountBadge = selectionSummaryParts.join(' · ');

  const visibleDocOccurrenceCount = (doc.instances ?? []).filter(inst => !inst.hidden).length;
  const mixedPlacedBodyCount = authoritativeBodies.length > 0 && hasInstances && !busy && !modelUnavailable
    ? Math.max(countRenderedInstanceBodies(viewportInstances), visibleDocOccurrenceCount)
    : 0;
  const baseLocalizedStatusText = statusText
    .replace(/^Perspective\b/, t('statusBar.perspShort'))
    .replace(/^Orthographic\b/, t('statusBar.orthoShort'))
    .replace(/\bComputing(?:\u2026|\.\.\.)/g, t('statusBar.computing'))
    .replace(/\bWorking(?:\u2026|\.\.\.)/g, t('statusBar.working'))
    .replace(/\b(\d+)\s+solids\b/g, (_m, n) => t('statusBar.solidsCount', { count: n }))
    .replace(/\b(\d+)\s+solid\b/g, (_m, n) => t('statusBar.solidCount', { count: n }))
    .replace(/\b(\d+)\s+meshes\b/g, (_m, n) => t('statusBar.meshesCount', { count: n }))
    .replace(/\b(\d+)\s+mesh\b/g, (_m, n) => t('statusBar.meshCount', { count: n }))
    .replace(/\b(\d+)\s+open surfaces\b/g, (_m, n) => t('statusBar.openSurfacesCount', { count: n }))
    .replace(/\b(\d+)\s+open surface\b/g, (_m, n) => t('statusBar.openSurfaceCount', { count: n }))
    .replace(/\b(\d+)\s+surfaces\b/g, (_m, n) => t('statusBar.surfacesCount', { count: n }))
    .replace(/\b(\d+)\s+surface\b/g, (_m, n) => t('statusBar.surfaceCount', { count: n }))
    .replace(/\b0 bodies\b/g, zeroBodiesLabel);
  const localizedStatusText = mixedPlacedBodyCount > 0
    ? baseLocalizedStatusText.replace(
        /\s·\s([^·]+)$/,
        ` · ${t('statusBar.placedBodiesCount', { count: mixedPlacedBodyCount })} · $1`,
      )
    : baseLocalizedStatusText;
  const projectionLabel = ortho ? t('statusBar.orthoShort') : t('statusBar.perspShort');
  const isStandaloneBusyOrError = busy || modelUnavailable;
  const statusRestText = isStandaloneBusyOrError
    ? ` · ${localizedStatusText}`
    : localizedStatusText.startsWith(projectionLabel)
      ? localizedStatusText.slice(projectionLabel.length)
      : ` · ${localizedStatusText}`;
  const projectionBadge = onToggleOrtho ? (
    <button
      type="button"
      className="cursor-pointer rounded px-1 py-0 font-mono text-inherit underline-offset-2 transition-colors hover:bg-primary/15 hover:text-[var(--studio-accent-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
      data-projection-toggle="true"
      aria-pressed={ortho}
      aria-label={t('viewport.display.projectionTip')}
      title={t('viewport.display.projectionTip')}
      onClick={onToggleOrtho}
    >
      {projectionLabel}
    </button>
  ) : (
    projectionLabel
  );

  const nav = navigationControls?.navigation;
  const navPrefs = nav?.preferences;
  const lockedAxes = navPrefs
    ? (['yaw', 'pitch', 'roll'] as const).filter(axis => navPrefs.viewAngleLock[axis])
    : [];
  const navPresetLabel = (presetId: NavigationPresetId): string =>
    t(`navPrefs.preset.${presetId}.label` as Parameters<typeof t>[0]);
  const activePresetLabel = navPrefs
    ? navPresetLabel(navPrefs.preset)
    : navPresetLabel('default');

  const navControlsContent = nav && navPrefs ? (
    <>
      <Select
        value={navPrefs.preset}
        onValueChange={v => nav.setPreset(v as NavigationPresetId)}
      >
        <SelectTrigger
          className="nav-status-select h-6 text-[11px]"
          aria-label={t('navPrefs.presetAria')}
          title={t('navPrefs.presetTitle')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {NAVIGATION_PRESETS.map(p => (
            <SelectItem key={p.id} value={p.id}>
              {navPresetLabel(p.id)}{p.id === navPrefs.preset && navPrefs.overrides.length > 0 ? ' *' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <button
        type="button"
        className={navPrefs.freeOrbit ? 'nav-status-btn on' : 'nav-status-btn'}
        aria-pressed={navPrefs.freeOrbit}
        title={t('statusBar.nav.freeOrbitTip')}
        onClick={() => nav.setFreeOrbit(!navPrefs.freeOrbit)}
      >
        {navPrefs.freeOrbit ? t('statusBar.nav.freeOrbit') : t('statusBar.nav.turntable')}
      </button>
      <button
        type="button"
        className={navPrefs.orbitAround !== 'view-center' ? 'nav-status-btn on' : 'nav-status-btn'}
        title={t('statusBar.nav.pivotTip')}
        aria-label={t('statusBar.nav.orbitAroundAria', { target: t(ORBIT_PIVOT_I18N_KEY[navPrefs.orbitAround]) })}
        onClick={() => {
          const idx = ORBIT_PIVOT_ORDER.indexOf(navPrefs.orbitAround);
          nav.setOrbitAround(ORBIT_PIVOT_ORDER[(idx + 1) % ORBIT_PIVOT_ORDER.length]);
        }}
      >
        {t('statusBar.nav.pivotValue', { target: t(ORBIT_PIVOT_I18N_KEY[navPrefs.orbitAround]) })}
      </button>
      {onToggleOrtho && (
        <button
          type="button"
          className={ortho ? 'nav-status-btn on' : 'nav-status-btn'}
          data-nav-projection-toggle="true"
          aria-pressed={ortho}
          title={t('viewport.display.projectionTip')}
          onClick={onToggleOrtho}
        >
          {projectionLabel}
        </button>
      )}
      {onFitView && (
        <button
          type="button"
          className="nav-status-btn"
          data-nav-fit-view="true"
          title={t('viewport.frameAllTip')}
          onClick={() => {
            setNavOpen(false);
            onFitView();
          }}
        >
          <Icon name="fit_screen" small />
          <span>{t('viewport.display.fitToView')}</span>
        </button>
      )}
      {onToggleGrid && (
        <button
          type="button"
          className={showGrid ? 'nav-status-btn on' : 'nav-status-btn'}
          data-nav-grid-toggle="true"
          aria-pressed={showGrid}
          title={t('viewport.display.globalGridTip')}
          onClick={onToggleGrid}
        >
          {t('viewport.display.globalGrid')}
        </button>
      )}
      {onToggleRealScaleOverlay && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className={showRealScaleOverlay ? 'nav-status-btn on' : 'nav-status-btn'}
          data-nav-real-scale-toggle="true"
          aria-pressed={showRealScaleOverlay}
          title={t('viewport.realScale.toggleTip')}
          onClick={onToggleRealScaleOverlay}
        >
          {t('viewport.realScale.toggle')}
        </Button>
      )}
      {navigationControls?.onOpenGesturePreferences && (
        <button
          type="button"
          className={navigationControls.mouseGesturesEnabled ? 'nav-status-btn on' : 'nav-status-btn'}
          aria-label="Mouse gesture preferences"
          title={t('statusBar.nav.gesturesTip')}
          onClick={() => {
            setNavOpen(false);
            navigationControls.onOpenGesturePreferences?.();
          }}
        >
          <Icon name="gesture" small />
          <span>{t('statusBar.nav.gestures')}</span>
        </button>
      )}
      {navigationControls?.onOpenPreferences && (
        <button
          type="button"
          className="nav-status-btn"
          aria-label="Navigation preferences"
          title="Open navigation preferences"
          onClick={() => {
            setNavOpen(false);
            navigationControls.onOpenPreferences?.();
          }}
        >
          <Icon name="tune" small />
        </button>
      )}
    </>
  ) : null;

  return (
    <div className={compactNav ? 'corner-left corner-left-compact' : 'corner-left'}>
      {quickReadout && (
        <div
          className="quick-measure-bar"
          role="status"
          aria-label="Quick measurement"
          title={quickReadout.title}
          data-cad-scope="quick-measurement"
          data-cad-status="ready"
          data-quick-measure-kind={quickReadout.kind}
          data-quick-measure-unit={quickReadout.unit}
        >
          <Icon name="straighten" small />
          <span className="quick-measure-text">
            {quickReadout.text
              .replace(/^Face · Area /, `${t('quickMeasure.faceAreaPrefix')} `)
              .replace(/^Face · R /, `${t('quickMeasure.faceRadiusPrefix')} `)
              .replace(/ · Area /, ` · ${t('quickMeasure.areaWord')} `)}
          </span>
        </div>
      )}
      {gpuStats && gpuStats.active && (
        <span
          className="mono"
          role="status"
          data-gpu-driven-status="true"
          data-memory-status={gpuStats.memoryStatus}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 5,
            fontSize: 10,
            padding: '2px 7px',
            borderRadius: 99,
            background: 'rgba(15, 23, 42, 0.9)',
            border: `1px solid ${gpuStats.memoryStatus === 'critical' ? 'rgba(248,113,113,0.55)' : gpuStats.memoryStatus === 'warning' ? 'rgba(251,191,36,0.5)' : 'rgba(74,222,128,0.45)'}`,
            color: '#e2e8f0',
            whiteSpace: 'nowrap',
            marginTop: 2,
          }}
        >
          <span style={{ color: '#4ade80', fontWeight: 600 }}>GPU-Driven</span>
          <span>
            {gpuStats.visibleParts.toLocaleString('en-US')}/{gpuStats.instanceCount.toLocaleString('en-US')} vis
          </span>
          <span>· {gpuStats.drawCallReductionPct.toFixed(2)}% saved</span>
          <span>· {gpuStats.fps} fps</span>
          <span>· {(gpuStats.gpuBufferBytes / (1024 * 1024)).toFixed(2)} MB</span>
          <span
            style={{
              color: gpuStats.memoryStatus === 'critical' ? '#f87171' : gpuStats.memoryStatus === 'warning' ? '#fbbf24' : '#4ade80',
              fontWeight: 600,
            }}
          >
            · MEM {gpuStats.memoryStatus.toUpperCase()}
          </span>
        </span>
      )}
      {compactNav ? (
        <>
          {!modelUnavailable && (
            <span className="mono muted corner-cursor-line">
              <CursorReadout sink={cursorSink} units={doc.drawing?.units} />
            </span>
          )}
          <div className="corner-left-row" ref={navAnchorRef}>
            {showGrid && (
              <span
                className="mono muted inline-flex shrink-0 items-center rounded border border-border/50 bg-background/80 px-1.5 py-0.5 text-[11px] leading-none backdrop-blur-sm"
                data-viewport-grid-scale="true"
                data-grid-unit={normalizeLengthUnit(doc.drawing?.units)}
                title={t('viewport.gridScaleBadge', { step: formatGridStepInUnit(doc.drawing?.units === 'inch' ? 12.7 : 10, doc.drawing?.units) })}
              >
                {t('viewport.gridScaleBadge', { step: formatGridStepInUnit(doc.drawing?.units === 'inch' ? 12.7 : 10, doc.drawing?.units) })}
              </span>
            )}
            {viewBackend === 'cpu' && (
              <span
                className="inline-flex shrink-0 items-center rounded border border-primary/50 bg-primary/15 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold leading-none text-[var(--studio-accent-text)]"
                role="status"
                data-renderer-backend="cpu"
                title={t('viewport.cpu.badgeTip')}
              >
                {t('viewport.cpu.badge')}
              </span>
            )}
            <span
              className="mono muted corner-status-text inline-flex items-center rounded-full border border-border/50 bg-background/80 px-2 py-0.5 backdrop-blur-sm"
              data-viewport-status-pill="true"
              title={localizedStatusText}
            >
              {projectionBadge}
              {statusRestText}
            </span>
            {selectionCountBadge && (
              <span
                className="mono inline-flex shrink-0 items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--studio-accent-text)]"
                role="status"
                data-viewport-selection-count="true"
                title={selectionCountBadge}
              >
                {selectionCountBadge}
              </span>
            )}
          {nav && navPrefs && (
            <div className="nav-popover-anchor">
              <button
                type="button"
                className={navOpen || navPrefs.freeOrbit || navPrefs.orbitAround !== 'view-center' ? 'nav-status-btn on' : 'nav-status-btn'}
                data-nav-compact-trigger="true"
                aria-label={t('statusBar.nav.controlsAria')}
                aria-haspopup="dialog"
                aria-expanded={navOpen}
                title={`${t('statusBar.nav.trigger')}: ${activePresetLabel} · ${navPrefs.freeOrbit ? t('statusBar.nav.freeOrbit') : t('statusBar.nav.turntable')} · ${t('statusBar.nav.pivotValue', { target: t(ORBIT_PIVOT_I18N_KEY[navPrefs.orbitAround]) })}`}
                onClick={() => setNavOpen(v => !v)}
              >
                <span>{navPrefs.preset === 'default' ? t('statusBar.nav.trigger') : activePresetLabel}</span>
                <Icon name={navOpen ? 'expand_more' : 'expand_less'} small />
              </button>
              {navOpen && (
                <div className="card nav-popover" role="dialog" aria-label={t('layerZIndex.statusPopoverLabel')} style={{ zIndex: VIEWPORT_LAYER_Z_INDEX.statusPopover }}>
                  <div className="nav-status-bar">{navControlsContent}</div>
                </div>
              )}
            </div>
          )}
          {lockedAxes.length > 0 && (
            <span className="nav-status-tag" title={t('statusBar.nav.viewAngleLocksTip')}>
              {t('statusBar.nav.lockPrefix', { axes: lockedAxes.map(a => a[0].toUpperCase()).join('') })}
            </span>
          )}
          {navigationControls?.spacePanActive && (
            <span className="nav-status-tag on" role="status">
              {t('statusBar.nav.spacePan')}
            </span>
          )}
          {repeatCommand?.target && (
            <button
              type="button"
              className="nav-status-btn repeat-status-btn"
              aria-label={t('statusBar.repeatTooltip', { label: repeatLabel, shortcut: formatShortcutBinding(repeatCommand.shortcut) })}
              title={t('statusBar.repeatTooltip', { label: repeatLabel, shortcut: formatShortcutBinding(repeatCommand.shortcut) })}
              data-repeat-status={repeatCommand.target.label}
              onClick={repeatCommand.onRepeat}
            >
              <Icon name="restart_alt" small />
              <span>{t('statusBar.repeatPrefix', { label: repeatLabel })}</span>
              <span className="mono repeat-status-key">{formatShortcutKbd(repeatCommand.shortcut)}</span>
            </button>
          )}
          </div>
        </>
      ) : (
        <>
          <span
            className="mono muted corner-status-text inline-flex items-center rounded-full border border-border/50 bg-background/80 px-2 py-0.5 backdrop-blur-sm"
            data-viewport-status-pill="true"
            title={localizedStatusText}
          >
            {projectionBadge}
            {statusRestText}
            {!modelUnavailable && <CursorReadout sink={cursorSink} units={doc.drawing?.units} />}
          </span>
          {nav && navPrefs && (
            <div className="nav-status-bar" role="group" aria-label={t('statusBar.nav.controlsAria')}>
              {navControlsContent}
              {lockedAxes.length > 0 && (
                <span className="nav-status-tag" title={t('statusBar.nav.viewAngleLocksTip')}>
                  {t('statusBar.nav.lockPrefix', { axes: lockedAxes.map(a => a[0].toUpperCase()).join('') })}
                </span>
              )}
              {navigationControls?.spacePanActive && (
                <span className="nav-status-tag on" role="status">
                  {t('statusBar.nav.spacePan')}
                </span>
              )}
              {repeatCommand?.target && (
                <button
                  type="button"
                  className="nav-status-btn repeat-status-btn"
                  aria-label={t('statusBar.repeatTooltip', { label: repeatLabel, shortcut: formatShortcutBinding(repeatCommand.shortcut) })}
                  title={t('statusBar.repeatTooltip', { label: repeatLabel, shortcut: formatShortcutBinding(repeatCommand.shortcut) })}
                  data-repeat-status={repeatCommand.target.label}
                  onClick={repeatCommand.onRepeat}
                >
                  <Icon name="restart_alt" small />
                  <span>{t('statusBar.repeatPrefix', { label: repeatLabel })}</span>
                  <span className="mono repeat-status-key">{formatShortcutKbd(repeatCommand.shortcut)}</span>
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
});
