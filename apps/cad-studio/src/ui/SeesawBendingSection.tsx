import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PanelCard, StatusBanner } from '@/components/ui/panel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusPill } from '@/components/ui/status-pill';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  advanceSimulationTime,
  DEFAULT_PLAYBACK_TIME_SCALE,
  formatTimeScaleBadge,
  formatTimeScaleMultiplier,
  PLAYBACK_TIME_SCALES,
  resolvePlaybackTimeScalePreset,
  shouldShowTimeScaleBadge,
  type PlaybackTimeScale,
} from '../viewport/playbackTimeScale';
import {
  buildSeesawViewportTransforms,
  clampSeesawStroke,
  createSeesawBendingDieDoc,
  DEFAULT_SEESAW_BENDING_PARAMS,
  evaluateSeesawBendSequence,
  evaluateSeesawFrameAt,
  SEESAW_MATERIAL_OPTIONS,
  solveSeesawBendingCycle,
  type SeesawBendingParams,
  type SeesawMaterialId,
} from './seesawBendingModel';
import { FIELD, NUM } from './panelStyles';

export interface SeesawBendingSectionProps {
  readonly doc?: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly docGeneration?: number;
  readonly onLoadAssemblyDoc?: (doc: StudioDoc) => void;
  readonly onTransformsChange?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onStatusChange?: (status: { badge: string; good: boolean; warn: boolean }) => void;
}

const CHART_W = 280;
const CHART_H = 118;
const PAD_L = 28;
const PAD_R = 10;
const PAD_T = 16;
const PAD_B = 18;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

export function SeesawBendingSection({
  doc,
  bodies,
  docGeneration,
  onLoadAssemblyDoc,
  onTransformsChange,
  onStatusChange,
}: SeesawBendingSectionProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const hasSheetBody = useMemo(
    () => Boolean(doc?.nodes?.some(n => typeof n.kind === 'string' && n.kind.startsWith('sheet-'))),
    [doc?.nodes],
  );

  const [materialId, setMaterialId] = useState<SeesawMaterialId>(DEFAULT_SEESAW_BENDING_PARAMS.materialId);
  const [thicknessText, setThicknessText] = useState(String(DEFAULT_SEESAW_BENDING_PARAMS.thicknessMm));
  const [pinRadiusText, setPinRadiusText] = useState(String(DEFAULT_SEESAW_BENDING_PARAMS.pinRadiusMm));
  const [stripWidthText, setStripWidthText] = useState(String(DEFAULT_SEESAW_BENDING_PARAMS.stripWidthMm));
  const [springKText, setSpringKText] = useState(String(DEFAULT_SEESAW_BENDING_PARAMS.springStiffnessNPerMm));
  const [targetCurlText, setTargetCurlText] = useState(String(DEFAULT_SEESAW_BENDING_PARAMS.targetCurlAngleDeg));

  const [strokeU, setStrokeU] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [timeScale, setTimeScale] = useState<PlaybackTimeScale>(DEFAULT_PLAYBACK_TIME_SCALE);
  const [bendOrderOverride, setBendOrderOverride] = useState<readonly string[] | undefined>(undefined);
  const [bendStepIndex, setBendStepIndex] = useState(0);
  const lastRafRef = useRef<number | null>(null);
  const onTransformsChangeRef = useRef(onTransformsChange);
  onTransformsChangeRef.current = onTransformsChange;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const lastStatusKeyRef = useRef<string>('');

  const params = useMemo<SeesawBendingParams>(() => {
    const parseOr = (raw: string, fallback: number) => {
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      ...DEFAULT_SEESAW_BENDING_PARAMS,
      materialId,
      thicknessMm: parseOr(thicknessText, DEFAULT_SEESAW_BENDING_PARAMS.thicknessMm),
      pinRadiusMm: parseOr(pinRadiusText, DEFAULT_SEESAW_BENDING_PARAMS.pinRadiusMm),
      stripWidthMm: parseOr(stripWidthText, DEFAULT_SEESAW_BENDING_PARAMS.stripWidthMm),
      springStiffnessNPerMm: parseOr(springKText, DEFAULT_SEESAW_BENDING_PARAMS.springStiffnessNPerMm),
      targetCurlAngleDeg: parseOr(targetCurlText, DEFAULT_SEESAW_BENDING_PARAMS.targetCurlAngleDeg),
    };
  }, [materialId, thicknessText, pinRadiusText, stripWidthText, springKText, targetCurlText]);

  const cycle = useMemo(() => solveSeesawBendingCycle(params, 81), [params]);
  const activeFrame = useMemo(
    () => evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, strokeU),
    [cycle, strokeU],
  );
  const bendSequence = useMemo(
    () => evaluateSeesawBendSequence(cycle.params, bendOrderOverride),
    [cycle.params, bendOrderOverride],
  );

  const clampedStepIndex = Math.max(
    0,
    Math.min(bendSequence.simulation.steps.length - 1, bendStepIndex),
  );
  const activeBendStep = bendSequence.simulation.steps[clampedStepIndex] ?? null;

  // Reset playback state when document generation changes.
  useEffect(() => {
    setPlaying(false);
    setStrokeU(0);
    onTransformsChangeRef.current?.(null);
  }, [docGeneration]);

  // Cleanly restore viewport transforms when unmounting Forming mode.
  useEffect(() => () => {
    onTransformsChangeRef.current?.(null);
  }, []);

  // Push live 3D seesaw die transforms into the viewport on stroke change.
  useEffect(() => {
    if (bodies.length === 0) {
      onTransformsChangeRef.current?.(null);
      return;
    }
    onTransformsChangeRef.current?.(buildSeesawViewportTransforms(cycle, strokeU, bodies));
  }, [cycle, strokeU, bodies]);

  // Report status badge to SimulateWorkspacePanel header only when value changes.
  useEffect(() => {
    const cb = onStatusChangeRef.current;
    if (!cb) return;
    const hasWarn = !cycle.springback.passesMinBendRadius || cycle.springback.purelyElasticWarning;
    const next = hasWarn
      ? { badge: t('simulate.forming.statusWarn'), good: false, warn: true }
      : playing
        ? { badge: t('simulate.forming.statusPlaying'), good: true, warn: false }
        : { badge: t('simulate.forming.statusReady'), good: true, warn: false };
    const key = `${next.badge}|${next.good ? 1 : 0}|${next.warn ? 1 : 0}`;
    if (lastStatusKeyRef.current === key) return;
    lastStatusKeyRef.current = key;
    cb(next);
  }, [cycle.springback.passesMinBendRadius, cycle.springback.purelyElasticWarning, playing, t]);

  // Playback RAF loop honoring canonical ×0.1 – ×2 time scale (#1081).
  useEffect(() => {
    if (!playing || cycle.params.cycleDurationS <= 0) {
      lastRafRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (nowMs: number) => {
      const prevMs = lastRafRef.current ?? nowMs;
      lastRafRef.current = nowMs;
      const wallDeltaS = Math.min(0.1, Math.max(0, (nowMs - prevMs) / 1000));
      const simDeltaS = advanceSimulationTime(0, wallDeltaS, timeScale);
      const du = simDeltaS / cycle.params.cycleDurationS;
      setStrokeU(prev => {
        const next = prev + du;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return clampSeesawStroke(next);
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      lastRafRef.current = null;
    };
  }, [playing, timeScale, cycle.params.cycleDurationS]);

  const handleLoadAssembly = useCallback(() => {
    if (!onLoadAssemblyDoc) return;
    setPlaying(false);
    setStrokeU(0);
    onLoadAssemblyDoc(createSeesawBendingDieDoc(cycle.params));
  }, [onLoadAssemblyDoc, cycle.params]);

  const handleReset = useCallback(() => {
    setPlaying(false);
    setStrokeU(0);
  }, []);

  const handleChartClick = useCallback((event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * CHART_W;
    const ratio = (svgX - PAD_L) / PLOT_W;
    setPlaying(false);
    setStrokeU(clampSeesawStroke(ratio));
  }, []);

  const chartModel = useMemo(() => {
    const maxAngle = Math.max(90, cycle.params.targetCurlAngleDeg * 1.08);
    const maxForce = Math.max(0.5, cycle.peakPressForceKN * 1.15);
    const xOf = (u: number) => PAD_L + clampSeesawStroke(u) * PLOT_W;
    const yAngle = (deg: number) => PAD_T + PLOT_H - (Math.max(0, Math.min(maxAngle, deg)) / maxAngle) * PLOT_H;
    const yForce = (kN: number) => PAD_T + PLOT_H - (Math.max(0, Math.min(maxForce, kN)) / maxForce) * PLOT_H;

    const curlPoints = cycle.frames
      .map(f => `${xOf(f.u).toFixed(1)},${yAngle(f.curlAngleDeg).toFixed(1)}`)
      .join(' ');
    const forcePoints = cycle.frames
      .map(f => `${xOf(f.u).toFixed(1)},${yForce(f.pressForceKN).toFixed(1)}`)
      .join(' ');
    const unloadStartX = xOf(cycle.params.loadingFraction);
    return { maxAngle, maxForce, xOf, yAngle, yForce, curlPoints, forcePoints, unloadStartX };
  }, [cycle]);

  const phaseLabel = activeFrame.phase === 'loading'
    ? t('simulate.forming.phaseLoading')
    : t('simulate.forming.phaseSpringback');

  return (
    <div data-simulate-forming-panel="true" className="mt-1.5 flex flex-col gap-2">
      {/* Phase 1 Provenance Banner */}
      <PanelCard className="flex flex-col gap-1.5" data-forming-provenance="true">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone="neutral" dot data-forming-provenance-badge="true">
            {t('simulate.forming.provenanceBadge')}
          </StatusPill>
        </div>
        <div className="text-[11px] leading-snug text-muted-foreground">
          {t('simulate.forming.provenanceNote')}
        </div>
        {doc && !hasSheetBody && (
          <StatusBanner tone="warn" data-forming-non-sheet-warning="true">
            {t('simulate.forming.nonSheetWarning')}
          </StatusBanner>
        )}
        {onLoadAssemblyDoc && (
          <Button
            type="button"
            size="sm"
            variant="default"
            className="w-full"
            data-forming-load-assembly="true"
            onClick={handleLoadAssembly}
          >
            {t('simulate.forming.loadAssemblyBtn')}
          </Button>
        )}
      </PanelCard>

      {/* Parameter Setup Card */}
      <PanelCard className="flex flex-col gap-2" data-forming-setup="true">
        <span className="text-[12px] font-semibold text-foreground">
          {t('simulate.forming.setupTitle')}
        </span>

        <label className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          <span>{t('simulate.forming.materialLabel')}</span>
          <Select
            value={materialId}
            onValueChange={v => setMaterialId(v as SeesawMaterialId)}
          >
            <SelectTrigger
              aria-label={t('simulate.forming.materialAria')}
              data-forming-material-select="true"
              className="h-7 w-full text-[12px]"
              title={t(`simulate.forming.material.${materialId}` as Parameters<typeof t>[0])}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SEESAW_MATERIAL_OPTIONS.map(mat => (
                <SelectItem key={mat.id} value={mat.id}>
                  {t(`simulate.forming.material.${mat.id}` as Parameters<typeof t>[0])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className="grid grid-cols-2 items-end gap-1.5">
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.forming.thicknessLabel')}</span>
            <Input
              type="number"
              step="0.1"
              min="0.2"
              max="12"
              aria-label={t('simulate.forming.thicknessAria')}
              data-forming-thickness="true"
              className={`${FIELD} ${NUM} h-7 w-full min-w-0 text-[12px]`}
              value={thicknessText}
              onChange={e => setThicknessText(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.forming.pinRadiusLabel')}</span>
            <Input
              type="number"
              step="0.5"
              min="1"
              max="60"
              aria-label={t('simulate.forming.pinRadiusAria')}
              data-forming-pin-radius="true"
              className={`${FIELD} ${NUM} h-7 w-full min-w-0 text-[12px]`}
              value={pinRadiusText}
              onChange={e => setPinRadiusText(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.forming.stripWidthLabel')}</span>
            <Input
              type="number"
              step="1"
              min="5"
              max="300"
              aria-label={t('simulate.forming.stripWidthAria')}
              data-forming-strip-width="true"
              className={`${FIELD} ${NUM} h-7 w-full min-w-0 text-[12px]`}
              value={stripWidthText}
              onChange={e => setStripWidthText(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.forming.springKLabel')}</span>
            <Input
              type="number"
              step="1"
              min="1"
              max="500"
              aria-label={t('simulate.forming.springKAria')}
              data-forming-spring-k="true"
              className={`${FIELD} ${NUM} h-7 w-full min-w-0 text-[12px]`}
              value={springKText}
              onChange={e => setSpringKText(e.target.value)}
            />
          </label>
        </div>

        <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
          <span className="truncate">{t('simulate.forming.targetCurlLabel')}</span>
          <Input
            type="number"
            step="5"
            min="30"
            max="360"
            aria-label={t('simulate.forming.targetCurlAria')}
            data-forming-target-curl="true"
            className={`${FIELD} ${NUM} h-7 w-full min-w-0 text-[12px]`}
            value={targetCurlText}
            onChange={e => setTargetCurlText(e.target.value)}
          />
        </label>
      </PanelCard>

      {/* Min Bend Radius / Purely Elastic Warnings */}
      {!cycle.springback.passesMinBendRadius && (
        <StatusBanner tone="warn" className="text-[11px]" data-forming-min-radius-warn="true">
          {t('simulate.forming.minRadiusWarning', {
            radius: cycle.params.pinRadiusMm.toFixed(1),
            minRadius: cycle.springback.minBendRadiusMm.toFixed(2),
            material: t(`simulate.forming.material.${materialId}` as Parameters<typeof t>[0]),
          })}
        </StatusBanner>
      )}
      {cycle.springback.purelyElasticWarning && (
        <StatusBanner tone="warn" className="text-[11px]" data-forming-elastic-warn="true">
          {t('simulate.forming.elasticWarning')}
        </StatusBanner>
      )}

      {/* Playback Transport & Normalized Stroke Scrubber */}
      <PanelCard className="flex flex-col gap-1.5" data-forming-transport="true">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant={playing ? 'secondary' : 'default'}
              data-forming-play-toggle="true"
              onClick={() => {
                if (!playing && strokeU >= 1) setStrokeU(0);
                setPlaying(p => !p);
              }}
            >
              {playing ? t('simulate.forming.pause') : t('simulate.forming.play')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-forming-reset="true"
              onClick={handleReset}
            >
              {t('simulate.forming.resetBtn')}
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            {shouldShowTimeScaleBadge(timeScale) && (
              <StatusPill tone="neutral" data-forming-timescale-badge="true">
                {formatTimeScaleBadge(timeScale, locale)}
              </StatusPill>
            )}
            <Select
              value={String(timeScale)}
              onValueChange={v => setTimeScale(resolvePlaybackTimeScalePreset(Number(v)))}
            >
              <SelectTrigger
                aria-label={t('simulate.forming.speedAria')}
                data-forming-speed-select="true"
                className="h-6 w-[66px] px-1.5 text-[11px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PLAYBACK_TIME_SCALES.map(scale => (
                  <SelectItem key={scale} value={String(scale)}>
                    {formatTimeScaleMultiplier(scale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={strokeU}
            aria-label={t('simulate.forming.scrubAria')}
            data-forming-scrub="true"
            className="flex-1 cursor-pointer accent-primary"
            onChange={e => {
              setPlaying(false);
              setStrokeU(clampSeesawStroke(Number(e.target.value)));
            }}
          />
          <span
            className={`whitespace-nowrap text-[11px] text-muted-foreground ${NUM}`}
            data-forming-stroke-readout="true"
          >
            {t('simulate.forming.strokeReadout', {
              u: strokeU.toFixed(2),
              phase: phaseLabel,
            })}
          </span>
        </div>
      </PanelCard>

      {/* Live Forming & Analytical Springback Metrics Grid */}
      <div className="grid grid-cols-2 gap-1.5" data-forming-metrics="true">
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricPunchStroke')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-stroke="true">
            {activeFrame.punchDisplacementMm.toFixed(1)} mm
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricRockerAngle')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-rocker="true">
            ±{activeFrame.rockerAbsDeg.toFixed(1)}°
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricCurlAngle')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-curl="true">
            {activeFrame.curlAngleDeg.toFixed(1)}°
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricSpringback')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-springback="true">
            {cycle.springback.springbackAngleDeg.toFixed(2)}° (Ks {cycle.springback.springbackFactorKs.toFixed(3)})
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricCompensated')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-compensated="true">
            {cycle.springback.compensatedTargetAngleDeg.toFixed(1)}°
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricPressForce')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-press="true">
            {activeFrame.pressForceKN.toFixed(2)} kN ({(activeFrame.pressForceKN / 9.80665).toFixed(2)} t)
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricSpringForce')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-spring="true">
            {activeFrame.springForceTotalN.toFixed(1)} N
          </div>
        </PanelCard>
        <PanelCard className="px-2 py-1.5">
          <div className="text-[11px] text-muted-foreground">{t('simulate.forming.metricStripLength')}</div>
          <div className={`text-[13px] font-semibold text-foreground ${NUM}`} data-forming-metric-arc="true">
            {activeFrame.totalStripLengthMm.toFixed(1)} mm
          </div>
        </PanelCard>
      </div>

      {/* Synchronized SVG Stroke vs. Curl Angle & Force Chart */}
      <PanelCard className="flex flex-col gap-1" data-forming-chart-card="true">
        <div className="flex flex-col gap-0.5">
          <span className="break-keep text-[12px] font-semibold leading-tight text-foreground">{t('simulate.forming.chartTitle')}</span>
          <span className="break-keep text-[10.5px] leading-tight text-muted-foreground">{t('simulate.forming.chartScrubHint')}</span>
        </div>
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          role="img"
          aria-label={t('simulate.forming.chartAria')}
          data-forming-chart="true"
          className="w-full cursor-pointer select-none rounded border border-border/50 bg-background/50"
          onClick={handleChartClick}
        >
          {/* Shaded springback unloading zone */}
          <rect
            x={chartModel.unloadStartX}
            y={PAD_T}
            width={PAD_L + PLOT_W - chartModel.unloadStartX}
            height={PLOT_H}
            fill="rgba(52, 211, 153, 0.14)"
            data-forming-unload-zone="true"
          />
          <text
            x={PAD_L + PLOT_W - 4}
            y={PAD_T - 4}
            textAnchor="end"
            fontSize={7.5}
            fill="#34d399"
          >
            {t('simulate.forming.chartUnloadZone')}
          </text>

          {/* Axes */}
          <line x1={PAD_L} y1={PAD_T + PLOT_H} x2={PAD_L + PLOT_W} y2={PAD_T + PLOT_H} stroke="currentColor" strokeOpacity={0.22} strokeWidth={1} />
          <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PAD_T + PLOT_H} stroke="currentColor" strokeOpacity={0.22} strokeWidth={1} />

          {/* Curl angle curve */}
          <polyline
            fill="none"
            stroke="#7db4ff"
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={chartModel.curlPoints}
            data-forming-curl-series="true"
          />

          {/* Press force curve */}
          <polyline
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="3 2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={chartModel.forcePoints}
            data-forming-force-series="true"
          />

          {/* Moving playhead */}
          {(() => {
            const cx = chartModel.xOf(activeFrame.u);
            const cy = chartModel.yAngle(activeFrame.curlAngleDeg);
            return (
              <g data-forming-playhead="true">
                <line x1={cx} y1={PAD_T} x2={cx} y2={PAD_T + PLOT_H} stroke="#7db4ff" strokeWidth={1.4} />
                <circle cx={cx} cy={cy} r={3.2} fill="#7db4ff" />
              </g>
            );
          })()}

          {/* Axis ticks */}
          <text x={PAD_L} y={CHART_H - 4} fontSize={8.5} fill="currentColor" opacity={0.6}>0.0</text>
          <text x={PAD_L + PLOT_W} y={CHART_H - 4} textAnchor="end" fontSize={8.5} fill="currentColor" opacity={0.6}>1.0</text>
          <text x={PAD_L - 3} y={PAD_T + 6} textAnchor="end" fontSize={8} fill="currentColor" opacity={0.6}>
            {Math.round(cycle.params.targetCurlAngleDeg)}°
          </text>
        </svg>
        <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: '#7db4ff' }} />
              {t('simulate.forming.chartCurlLegend')}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: '#f59e0b' }} />
              {t('simulate.forming.chartForceLegend')}
            </span>
          </div>
          <span className="text-[10.5px] leading-snug text-muted-foreground/85">{t('simulate.forming.springProxyNote')}</span>
        </div>
      </PanelCard>

      {/* 3D Bend-Sequence Playback Card (@barocss/cad-sheet simulateBendSequence) */}
      <PanelCard className="flex flex-col gap-1.5" data-forming-bend-sequence="true">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-foreground">{t('simulate.forming.bendSeqTitle')}</span>
          <StatusPill
            tone={bendSequence.simulation.collisionFree ? 'ok' : 'danger'}
            dot
            data-forming-bend-seq-status={bendSequence.simulation.collisionFree ? 'clear' : 'collision'}
          >
            {bendSequence.simulation.collisionFree
              ? t('simulate.forming.bendSeqClear')
              : t('simulate.forming.bendSeqCollision')}
          </StatusPill>
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-forming-bend-prev="true"
              disabled={clampedStepIndex <= 0}
              onClick={() => setBendStepIndex(i => Math.max(0, i - 1))}
            >
              {t('simulate.forming.bendSeqPrevBtn')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-forming-bend-next="true"
              disabled={clampedStepIndex >= bendSequence.simulation.steps.length - 1}
              onClick={() => setBendStepIndex(i => Math.min(bendSequence.simulation.steps.length - 1, i + 1))}
            >
              {t('simulate.forming.bendSeqNextBtn')}
            </Button>
          </div>
          <span className={`text-[11px] text-muted-foreground ${NUM}`} data-forming-bend-step-readout="true">
            {t('simulate.forming.bendSeqStepReadout', {
              step: clampedStepIndex + 1,
              total: bendSequence.simulation.steps.length,
            })}
          </span>
        </div>
        {activeBendStep && (
          <div className="text-[11px] text-muted-foreground" data-forming-bend-step-detail="true">
            {t('simulate.forming.bendSeqStepDetail', {
              flange: activeBendStep.flangeId === 'front-wall' || activeBendStep.flangeId === 'back-wall' || activeBendStep.flangeId === 'left-ear' || activeBendStep.flangeId === 'right-ear'
                ? t(`simulate.forming.flange.${activeBendStep.flangeId}` as Parameters<typeof t>[0])
                : activeBendStep.flangeId,
              side: activeBendStep.side === 'front' || activeBendStep.side === 'back' || activeBendStep.side === 'left' || activeBendStep.side === 'right'
                ? t(`simulate.forming.side.${activeBendStep.side}` as Parameters<typeof t>[0])
                : activeBendStep.side,
              clearance: activeBendStep.clearanceMM.toFixed(1),
            })}
          </div>
        )}
        {!bendSequence.simulation.collisionFree && bendSequence.simulation.recommendedOrder.length > 0 && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-forming-bend-auto-order="true"
            onClick={() => {
              setBendOrderOverride(bendSequence.simulation.recommendedOrder);
              setBendStepIndex(0);
            }}
          >
            {t('simulate.forming.bendSeqAutoOrderBtn')}
          </Button>
        )}
      </PanelCard>
    </div>
  );
}
