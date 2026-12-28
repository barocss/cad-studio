import { useEffect, useLayoutEffect, useRef, useState, useId, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatWorkspaceError } from '../i18n/workspaceErrorI18n';
import { useRenderPanelSession } from '../app/workspacePanelSession';
import { APPEARANCES, type Appearance, type Hex, type RenderLight, type RenderPost, type RenderSettings } from '@barocss/cad-model/doc';
import { pointShadowConflict } from './renderShadowHint';
import { Icon } from './atoms';
import type { RenderPathTraceSession } from '../viewport/renderer';
import { CONTROL, FIELD, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CheckboxField, ColorField, SliderField } from '@/components/ui/fields';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import { NativeSelect } from '@/components/ui/native-select';
import { StatusBanner } from '@/components/ui/panel';

import { ToolIconButton } from '@/components/ui/tool-button';
/** Validate the complete candidate before the document's undoable render change. */
import { changeRenderLights, PRESET_KEYS, NO_POST, ENGINEERING_MATERIAL_SWATCHES, STUDIO_LIGHTING_PRESETS, matchEngineeringSwatch, matchStudioLightingPreset, applyStudioLightingPreset, full, captureTracePng, textureImage, type EngineeringMaterialSwatch, type StudioLightingPresetId, type StudioLightingPreset } from './renderPanelPresets';
import { RenderCameraEnvironmentTab } from './RenderCameraEnvironmentTab';
import { AssemblyVideoDialog } from './AssemblyVideoDialog';
import type { AssemblyVideoBodySource, AssemblyVideoFrame } from '../viewport/assemblyVideo';
import type { RenderCamera } from '@barocss/cad-model/doc';
import { RenderLookAndLightsTab } from './RenderLookAndLightsTab';
export {
  changeRenderLights,
  ENGINEERING_MATERIAL_SWATCHES,
  STUDIO_LIGHTING_PRESETS,
  matchEngineeringSwatch,
  matchStudioLightingPreset,
  applyStudioLightingPreset,
  type EngineeringMaterialSwatch,
  type StudioLightingPresetId,
  type StudioLightingPreset,
};

export interface RenderPanelShotsActions {
  count: number;
  max: number;
  capturing: boolean;
  compareActive: boolean;
  onCapture(): void;
  onRecordShot(blob: Blob, options: { method: 'raster' | 'path-tracing'; width?: number; height?: number; samples?: number; denoised?: boolean }): Promise<unknown> | void;
  onToggleCompare(): void;
}

/**
 * The Render workspace's panel: the appearance of the selected bodies (or of every body without one),
 * the lights, the environment and the saved camera. Every change is one undoable edit of the settings. O16: the
 * contents on shadcn (Button, Input, NativeSelect, FIELD / NUM / SLIDER rows); the shell (its title and Export image),
 * the tabs, the colour and range inputs and the source editors are the studio's.
 */
export function RenderPanel({ render, note, lookDisabled, selectedKeys, inheritedAppearance, onChange, onSaveCamera, onUseCamera, onExport, available, geometryReady, fov, onFov, onPickFocus, onCreatePathTrace, onSyncPathTraceCamera, imageName, onError, shots, assemblyVideo }: {
  render: RenderSettings;
  /** Body keys the appearance edits apply to; empty: the default appearance. */
  selectedKeys: string[];
  /** Optional inherited Render appearance (from part definition, engineering material PBR default, or Design colour) when the selected body has no explicit Render override yet. */
  inheritedAppearance?: Appearance;
  /** A short hint under the selection line (a nested part has no appearance of its own). */
  note?: string;
  /** Only nested parts are selected: the appearance controls would have no target. */
  lookDisabled?: boolean;
  onChange(next: RenderSettings): void;
  onSaveCamera(): void;
  onUseCamera(): void;
  onExport(): void;
  /** False when the viewport draws without WebGPU (no rendering). */
  available: boolean;
  geometryReady: boolean;
  /** The view's vertical field of view (degrees), and setting it. */
  fov: number; onFov(degrees: number): void;
  /** Arm a one-shot viewport surface pick; null cancels without changing the document. */
  onPickFocus(done: (focus: number | null) => void): (() => void) | undefined;
  onCreatePathTrace(options?: { temporalReprojection?: boolean }): Promise<RenderPathTraceSession>;
  onSyncPathTraceCamera?(session: RenderPathTraceSession): Promise<void> | undefined;
  imageName: string;
  onError?(message: string): void;
  shots?: RenderPanelShotsActions;
  assemblyVideo?: {
    bodies: readonly AssemblyVideoBodySource[];
    canRecord: boolean;
    disabledReason?: string;
    onPreviewFrame: (frame: AssemblyVideoFrame, camera: RenderCamera) => void;
    onResetPreview: () => void;
    onRecordVideo: (
      count: number,
      fps: number,
      drawFrame: (frameIndex: number) => void,
      postDraw?: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, frameIndex: number) => void,
    ) => Promise<Blob>;
  };
}) {
  const [renderSession, patchRenderSession] = useRenderPanelSession();
  const method = renderSession.method;
  const setMethod = (next: 'raster' | 'path-tracing') => patchRenderSession({ method: next });
  const [traceSamples, setTraceSamples] = useState(0), [tracePreviewSamples, setTracePreviewSamples] = useState(0), [traceRunning, setTraceRunning] = useState(false), [traceBusy, setTraceBusy] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null), [denoise, setDenoise] = useState(true), [temporalReprojection, setTemporalReprojection] = useState(true);
  const trace = useRef<RenderPathTraceSession | null>(null), traceEpoch = useRef(0), tracePreview = useRef<HTMLCanvasElement | null>(null);
  const queuedCapture = useRef<RenderPathTraceSession | null>(null);
  const denoiseRef = useRef(true), temporalRef = useRef(true), captureInFlight = useRef<RenderPathTraceSession | null>(null), lastPreview = useRef(0);
  const lastRecordedTrace = useRef<{ session: RenderPathTraceSession; samples: number } | null>(null);
  const disposeTrace = () => {
    traceEpoch.current++;
    const session = trace.current; trace.current = null;
    lastRecordedTrace.current = null;
    if (session) { session.stop(); session.dispose(); }
  };
  useEffect(() => () => { disposeTrace(); }, []);
  const showTrace = async (session: RenderPathTraceSession, epoch: number) => {
    if (captureInFlight.current === session) { queuedCapture.current = session; return; }
    captureInFlight.current = session;
    try {
      const frame = await session.capture(denoiseRef.current);
      if (traceEpoch.current !== epoch || trace.current !== session || !tracePreview.current) return;
      const canvas = tracePreview.current; canvas.width = frame.width; canvas.height = frame.height;
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0);
      canvas.dataset.samples = String(frame.samples); setTracePreviewSamples(frame.samples);
    } catch (error) {
      if (traceEpoch.current === epoch && trace.current === session) setTraceError(formatWorkspaceError(error, 'render', locale));
    } finally {
      if (captureInFlight.current === session) captureInFlight.current = null;
      if (queuedCapture.current === session) {
        queuedCapture.current = null;
        if (traceEpoch.current === epoch && trace.current === session) void showTrace(session, epoch);
      }
    }
  };
  const saveTraceShot = async (dedupeStop = false) => {
    const session = trace.current, epoch = traceEpoch.current;
    if (!session || !session.samples || !shots?.onRecordShot) return;
    if (dedupeStop && lastRecordedTrace.current?.session === session && lastRecordedTrace.current.samples === session.samples) return;
    try {
      const captured = await captureTracePng(session, denoiseRef.current);
      if (traceEpoch.current !== epoch || trace.current !== session) return;
      lastRecordedTrace.current = { session, samples: captured.samples };
      await shots.onRecordShot(captured.blob, {
        method: 'path-tracing',
        width: captured.width,
        height: captured.height,
        samples: captured.samples,
        denoised: denoiseRef.current,
      });
    } catch (error) {
      if (traceEpoch.current === epoch && trace.current === session) setTraceError(formatWorkspaceError(error, 'render', locale));
    }
  };
  const startTrace = async () => {
    disposeTrace(); const epoch = traceEpoch.current;
    setTraceSamples(0); setTracePreviewSamples(0); setTraceError(null); setTraceBusy(true); setTraceRunning(false);
    if (tracePreview.current) { tracePreview.current.width = 0; delete tracePreview.current.dataset.samples; }
    try {
      const session = await onCreatePathTrace({ temporalReprojection: temporalRef.current });
      if (traceEpoch.current !== epoch) { session.stop(); session.dispose(); return; }
      trace.current = session; setTraceBusy(false); setTraceRunning(true); lastPreview.current = 0;
      await session.start(samples => {
        if (traceEpoch.current !== epoch || trace.current !== session) return;
        setTraceSamples(samples);
        if (performance.now() - lastPreview.current > 500 || samples === 1) { lastPreview.current = performance.now(); void showTrace(session, epoch); }
      });
      if (traceEpoch.current === epoch && trace.current === session) { setTraceRunning(false); setTraceSamples(session.samples); if (session.samples) void showTrace(session, epoch); }
    } catch (error) {
      if (traceEpoch.current === epoch) { setTraceBusy(false); setTraceRunning(false); setTraceError(formatWorkspaceError(error, 'render', locale)); }
    }
  };
  const syncTraceCamera = async () => {
    const session = trace.current, epoch = traceEpoch.current;
    if (!session || !onSyncPathTraceCamera) return;
    try {
      await onSyncPathTraceCamera(session);
      if (traceEpoch.current === epoch && trace.current === session) {
        setTraceSamples(session.samples);
        lastPreview.current = 0;
      }
    } catch (error) {
      if (traceEpoch.current === epoch && trace.current === session) {
        setTraceError(formatWorkspaceError(error, 'render', locale));
      }
    }
  };
  const stopTrace = () => {
    if (!trace.current) { disposeTrace(); setTraceBusy(false); }
    else {
      trace.current.stop();
      if (trace.current.samples > 0) void saveTraceShot(true);
    }
    setTraceRunning(false);
  };
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const exportNoticeTimer = useRef<number | null>(null);
  const showExportNotice = (message: string) => {
    setExportNotice(message);
    if (exportNoticeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(exportNoticeTimer.current);
    if (typeof window !== 'undefined') {
      exportNoticeTimer.current = window.setTimeout(() => { setExportNotice(null); exportNoticeTimer.current = null; }, 4500);
    }
  };
  useEffect(() => () => {
    if (exportNoticeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(exportNoticeTimer.current);
  }, []);
  const exportStill = async () => {
    const session = trace.current, epoch = traceEpoch.current;
    if (!session || !session.samples) return;
    try {
      const captured = await captureTracePng(session, denoiseRef.current);
      if (traceEpoch.current !== epoch || trace.current !== session) return;
      const url = URL.createObjectURL(captured.blob), link = document.createElement('a'); link.href = url; link.download = imageName; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showExportNotice(t('render.trace.savedStillNotice', { name: imageName, width: captured.width, height: captured.height }));
    } catch (error) { if (traceEpoch.current === epoch) setTraceError(formatWorkspaceError(error, 'render', locale)); }
  };
  const locale = useStudioLocale();
  const t = useStudioT();
  const unavailableId = useId();
  const tab = renderSession.tab;
  const setTab = (next: 'look' | 'camera') => patchRenderSession({ tab: next });
  const showLightControls = renderSession.showLightControls;
  const setShowLightControls: Dispatch<SetStateAction<boolean>> = next =>
    patchRenderSession({ showLightControls: typeof next === 'function' ? next(renderSession.showLightControls) : next });
  const [showShadowLimits, setShowShadowLimits] = useState(false);
  const [assemblyVideoOpen, setAssemblyVideoOpen] = useState(false);
  const showPostControls = renderSession.showPostControls;
  const setShowPostControls: Dispatch<SetStateAction<boolean>> = next =>
    patchRenderSession({ showPostControls: typeof next === 'function' ? next(renderSession.showPostControls) : next });
  const [shadowErrors, setShadowErrors] = useState<Record<number, string>>({});
  const [lightError, setLightError] = useState<string | null>(null);
  const [radiusDrafts, setRadiusDrafts] = useState<Record<number, string>>({});
  const [radiusErrors, setRadiusErrors] = useState<Record<number, string>>({});
  // Light indices can change on removal or Undo. Do not carry a draft onto another light.
  useEffect(() => { setRadiusDrafts({}); setRadiusErrors({}); setShadowErrors({}); setLightError(null); }, [render.lights]);
  const latestRenderRef = useRef(render);
  latestRenderRef.current = render;
  const emitRender = (next: RenderSettings) => {
    latestRenderRef.current = next;
    onChange(next);
  };
  const fallbackAppearance: Appearance = inheritedAppearance ?? render.defaultAppearance;
  const current: Appearance = selectedKeys.length ? render.appearances[selectedKeys[0]] ?? fallbackAppearance : render.defaultAppearance;
  const setLook = (patch: Partial<Appearance>) => {
    if (lookDisabled) return;
    const base = latestRenderRef.current;
    const baseFallback: Appearance = inheritedAppearance ?? base.defaultAppearance;
    const baseCurrent: Appearance = selectedKeys.length ? base.appearances[selectedKeys[0]] ?? baseFallback : base.defaultAppearance;
    const next = { ...baseCurrent, ...patch };
    if (!selectedKeys.length) emitRender({ ...base, defaultAppearance: next });
    else emitRender({ ...base, appearances: { ...base.appearances, ...Object.fromEntries(selectedKeys.map(k => [k, next])) } });
  };
  const clearLook = () => {
    const base = latestRenderRef.current;
    const appearances = { ...base.appearances };
    for (const k of selectedKeys) delete appearances[k];
    emitRender({ ...base, appearances });
  };
  const changeLights = (lights: readonly RenderLight[], radiusIndex?: number, shadowIndex?: number) => {
    const base = latestRenderRef.current;
    try { changeRenderLights(base, lights, emitRender); setShadowErrors({}); setLightError(null); setRadiusDrafts({}); setRadiusErrors({}); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (shadowIndex !== undefined) {
        const conflict = lights[shadowIndex]?.castShadow ? pointShadowConflict(base.lights, shadowIndex) : null;
        setShadowErrors(errors => ({ ...errors, [shadowIndex]: conflict ?? message })); setLightError(null);
      } else if (radiusIndex === undefined) setLightError(message);
      else setRadiusErrors(errors => ({ ...errors, [radiusIndex]: message }));
    }
  };
  const setLight = (i: number, l: RenderLight, radiusEdit = false) => changeLights(latestRenderRef.current.lights.map((x, k) => k === i ? l : x), radiusEdit ? i : undefined);
  const env = render.environment, setEnv = (patch: Partial<RenderSettings['environment']>) => {
    const base = latestRenderRef.current;
    emitRender({ ...base, environment: { ...base.environment, ...patch } });
  };
  const textureRequest = useRef<object | null>(null), environmentRequest = useRef<object | null>(null);
  const textureTarget = JSON.stringify([!!lookDisabled, selectedKeys]);
  // The original change callback retains the document and work owner. A new owner cancels both inputs.
  useLayoutEffect(() => () => { textureRequest.current = null; environmentRequest.current = null; }, [onChange]);
  useLayoutEffect(() => () => { textureRequest.current = null; }, [textureTarget]);
  const importImage = async (file: File, request: RefObject<object | null>, apply: (image: string) => void, most = 1024) => {
    const token = {};
    request.current = token;
    try {
      const image = await textureImage(file, most);
      if (request.current === token) apply(image);
    } catch {
      if (request.current === token) onError?.('That file is not an image the browser can read.');
    }
  };
  // (G15d.1: the post, neutral until set; set back to neutral, it is dropped from the settings.)
  const post: RenderPost = env.post ?? NO_POST;
  const setPost = (patch: Partial<RenderPost>) => {
    const next = { ...post, ...patch }, neutral = next.grade === 'neutral' && next.contrast === 1 && next.saturation === 1 && next.vignette === 0 && !next.bloom && !next.depthOfField;
    if (!next.bloom) delete next.bloom;
    const rest = { ...env }; delete rest.post;
    onChange({ ...render, environment: neutral ? rest : { ...rest, post: next } });
  };
  const [pickingFocus, setPickingFocus] = useState(false);
  const cancelFocus = useRef<(() => void) | undefined>(undefined);
  const latestPost = useRef({ post, setPost }); latestPost.current = { post, setPost };
  useEffect(() => () => { cancelFocus.current?.(); }, []);
  const pickFocus = () => {
    if (pickingFocus) { cancelFocus.current?.(); cancelFocus.current = undefined; setPickingFocus(false); return; }
    setPickingFocus(true);
    const cancel = onPickFocus(focus => {
      cancelFocus.current = undefined; setPickingFocus(false);
      if (focus !== null) latestPost.current.setPost({ depthOfField: { focus, blur: latestPost.current.post.depthOfField?.blur ?? 6 } });
    });
    cancelFocus.current = cancel;
    if (!cancel) setPickingFocus(false);
  };
  // (A preset is the look's material — colour, metal, roughness, opacity and G15a's finish, coat and film; a texture or
  // a shader on top leaves it chosen. Choosing one replaces all of those, so a finish never carries over to one without.)
  const activeSwatchId = matchEngineeringSwatch(current);
  const matchedAppearanceId = APPEARANCES.find(p => PRESET_KEYS.every(k => JSON.stringify(p.appearance[k]) === JSON.stringify(current[k])))?.id ?? '';
  const preset = activeSwatchId ? `swatch:${activeSwatchId}` : matchedAppearanceId;
  const activeLightingPresetId = matchStudioLightingPreset(render);
  const applyLightingPreset = (presetId: StudioLightingPresetId) => {
    setShadowErrors({});
    setLightError(null);
    setRadiusDrafts({});
    setRadiusErrors({});
    emitRender(applyStudioLightingPreset(latestRenderRef.current, presetId));
  };
  const lightingPresetStrip = (
    <div className="flex flex-col gap-1" data-render-lighting-presets>
      <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t('render.studioLighting')}</div>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label={t('render.studioLighting')}>
        {STUDIO_LIGHTING_PRESETS.map(item => {
          const active = activeLightingPresetId === item.id;
          const localizedLabel = t(`render.lighting.${item.id}.label` as const);
          const localizedShort = t(`render.lighting.${item.id}.short` as const);
          const localizedDesc = t(`render.lighting.${item.id}.desc` as const);
          return (
            <button
              key={item.id}
              type="button"
              data-lighting-preset={item.id}
              aria-label={localizedLabel}
              aria-pressed={active}
              title={`${localizedLabel} — ${localizedDesc}`}
              onClick={() => applyLightingPreset(item.id)}
              className={
                'flex h-7 items-center justify-center rounded-md border px-2 text-[11.5px] font-medium transition-colors cursor-pointer '
                + (active
                  ? 'border-[var(--studio-accent-border)] bg-[var(--studio-accent-soft)] text-[var(--studio-accent-text)] font-semibold'
                  : 'border-border bg-[var(--studio-field)] text-foreground/85 hover:border-[var(--studio-border-strong)] hover:bg-muted/60 hover:text-foreground')
              }
            >
              {localizedShort}
            </button>
          );
        })}
      </div>
    </div>
  );

  const slider = (label: string, value: number, set: (v: number) => void, min = 0, max = 1, step = 0.01, help?: { unit: string; text: string }, numericInput = false) => (
    <SliderField
      key={label}
      label={label}
      value={value}
      onValueChange={set}
      min={min}
      max={max}
      step={step}
      unit={help?.unit}
      tooltip={help ? `${label} (${help.unit})` : undefined}
      tooltipDesc={help?.text}
      tooltipFocus={Boolean(help)}
      numericInput={numericInput}
    />
  );
  const color = (label: string, value: Hex, set: (v: Hex) => void) => (
    <ColorField key={label} label={label} value={full(value)} onValueChange={v => set(v as Hex)} />
  );
  const check = (label: string, value: boolean, set: (v: boolean) => void, name = label) => (
    <CheckboxField key={label} label={label} aria-label={name} checked={value} onChange={e => set(e.target.checked)} />
  );

  return (
    <aside className="card props render-panel" aria-label={t('render.panel.title')} data-render-panel="true">
      <div className="card-title">{t('render.panel.title')}
        <span className="flex items-center gap-1">
          {shots && <>
            <ToolIconButton type="button" size="tiny" aria-label={t('render.saveShot')} title={t('render.saveShot')} disabled={!geometryReady || shots.capturing || (method === 'path-tracing' && (!available || !traceSamples))} onClick={() => { if (method === 'path-tracing') void saveTraceShot(false); else shots.onCapture(); }}><Icon name="add_to_photos" small /></ToolIconButton>
            <button type="button" className={'tool tiny' + (shots.compareActive ? ' on' : '')} aria-label={t('render.toggleCompare')} aria-pressed={shots.compareActive} title={t('render.toggleCompare')} disabled={shots.count === 0 && !shots.compareActive} onClick={shots.onToggleCompare}><Icon name="compare" small /></button>
          </>}
          <ToolIconButton size="tiny" aria-label={t('render.exportImage')} title={t('render.exportImage')} aria-describedby={!available ? unavailableId : undefined} disabled={!geometryReady || (method === 'path-tracing' && (!available || !traceSamples))} onClick={() => { if (method === 'path-tracing') void exportStill(); else { onExport(); showExportNotice(t('render.trace.savedNotice', { name: imageName })); } }}><Icon name="photo_camera" small /></ToolIconButton>
        </span>
      </div>
      {exportNotice && <StatusBanner tone="ok" data-render-export-status>{exportNotice}</StatusBanner>}
      {!available && <div id={unavailableId} tabIndex={0} role="status" className="empty">{t('render.unavailable')}</div>}
      <label className={FIELD}><span>{t('render.method.label')}</span><NativeSelect className={CONTROL} aria-label={t('render.method.label')} value={method} onChange={event => {
        disposeTrace(); setTraceRunning(false); setTraceBusy(false); setTraceSamples(0); setTracePreviewSamples(0); setTraceError(null); setMethod(event.target.value as typeof method);
      }}><option value="raster">{t('render.method.raster')}</option><option value="path-tracing">{t('render.method.pathTracing')}</option></NativeSelect></label>
      {method === 'path-tracing' && <div className="render-section" aria-label={t('render.method.pathTracing')} data-trace-running={traceRunning}>
        {available && <div className="muted small">{temporalReprojection
          ? t('render.trace.temporalHint')
          : t('render.trace.frozenHint')}</div>}
        {available && <div className="muted small">{t('render.trace.scopeHint')}</div>}
        <div className="flex flex-wrap gap-1.5">
          <Button variant="default" size="xs" aria-label={t('render.startTrace')} aria-describedby={!available ? unavailableId : undefined} disabled={!available || !geometryReady || traceRunning || traceBusy} onClick={() => { void startTrace(); }}>{t('render.startTrace')}</Button>
          <Button variant="outline" size="xs" aria-label={t('render.stopTrace')} disabled={!traceRunning && !traceBusy} onClick={stopTrace}>{t('render.stopTrace')}</Button>
          {available && onSyncPathTraceCamera && <Button variant="outline" size="xs" aria-label={t('render.syncView')} title={t('render.trace.temporalHint')} disabled={!trace.current || traceBusy} onClick={() => { void syncTraceCamera(); }}>{t('render.syncView')}</Button>}
          {shots && available && <Button variant="secondary" size="xs" aria-label={t('render.saveTraceShot')} disabled={!geometryReady || !traceSamples} onClick={() => { void saveTraceShot(false); }}>{t('render.saveTraceShot')}</Button>}
        </div>
        {available && <output aria-label={t('render.trace.samples', { count: traceSamples })}>{traceBusy ? t('render.trace.preparing') : t('render.trace.samples', { count: traceSamples })}</output>}
        {available && <label className={FIELD}><span>{t('render.trace.denoise')}</span><Checkbox aria-label={t('render.trace.denoise')} checked={denoise} onCheckedChange={checked => {
          denoiseRef.current = checked; setDenoise(checked);
          if (trace.current?.samples) void showTrace(trace.current, traceEpoch.current);
        }} /></label>}
        {available && <label className={FIELD}><span>{t('render.trace.temporal')}</span><Checkbox aria-label={t('render.trace.temporal')} checked={temporalReprojection} onCheckedChange={checked => {
          temporalRef.current = checked; setTemporalReprojection(checked);
        }} /></label>}
        <canvas ref={tracePreview} aria-label="Path trace preview" width={0} height={0} style={{ width: '100%', height: 'auto' }} />
        {tracePreviewSamples > 0 && <div className="muted small">{trace.current?.width} × {trace.current?.height} px · preview {tracePreviewSamples} samples · {trace.current?.interactiveStats?.().temporalEnabled ? 'temporal WebGPU' : 'frozen still'}</div>}
        {traceError && <div role="alert" className="diag">{traceError}</div>}
      </div>}
      <DockTabs aria-label="Render settings sections" className="mb-2">
        {(['look', 'camera'] as const).map(item => (
          <DockTab
            key={item}
            active={tab === item}
            cadTabId={`render-${item}`}
            className="px-1.5 text-[11.5px]"
            onClick={() => setTab(item)}
          >
            {item === 'look' ? t('render.tab.look') : t('render.tab.camera')}
          </DockTab>
        ))}
      </DockTabs>

      {/* (A part inside a sub-assembly has no appearance of its own: with only such parts selected the controls are off, not editing the default.) */}
      <RenderLookAndLightsTab render={render} note={note} lookDisabled={lookDisabled} selectedKeys={selectedKeys} t={t} tab={tab} showLightControls={showLightControls} setShowLightControls={setShowLightControls} showShadowLimits={showShadowLimits} setShowShadowLimits={setShowShadowLimits} shadowErrors={shadowErrors} lightError={lightError} radiusDrafts={radiusDrafts} setRadiusDrafts={setRadiusDrafts} radiusErrors={radiusErrors} setRadiusErrors={setRadiusErrors} current={current} setLook={setLook} clearLook={clearLook} changeLights={changeLights} setLight={setLight} textureRequest={textureRequest} importImage={importImage} preset={preset} activeSwatchId={activeSwatchId} lightingPresetStrip={lightingPresetStrip} slider={slider} color={color} check={check} />

      <RenderCameraEnvironmentTab render={render} onChange={onChange} onSaveCamera={onSaveCamera} onUseCamera={onUseCamera} available={available} fov={fov} onFov={onFov} t={t} unavailableId={unavailableId} tab={tab} showPostControls={showPostControls} setShowPostControls={setShowPostControls} env={env} setEnv={setEnv} environmentRequest={environmentRequest} importImage={importImage} post={post} setPost={setPost} pickingFocus={pickingFocus} pickFocus={pickFocus} slider={slider} color={color} check={check} apertureDof={renderSession.apertureDof} onApertureDofChange={apertureDof => patchRenderSession({ apertureDof })} onOpenAssemblyVideo={assemblyVideo ? () => setAssemblyVideoOpen(true) : undefined} assemblyVideoDisabledReason={assemblyVideo?.disabledReason} />
      {assemblyVideo && (
        <AssemblyVideoDialog
          open={assemblyVideoOpen}
          onOpenChange={setAssemblyVideoOpen}
          bodies={assemblyVideo.bodies}
          fovYRad={fov * Math.PI / 180}
          videoFileName={imageName.replace(/\.png$/i, '') + '-assembly.webm'}
          canRecord={assemblyVideo.canRecord}
          onPreviewFrame={assemblyVideo.onPreviewFrame}
          onResetPreview={assemblyVideo.onResetPreview}
          onRecordVideo={assemblyVideo.onRecordVideo}
          t={t}
        />
      )}
    </aside>
  );
}
