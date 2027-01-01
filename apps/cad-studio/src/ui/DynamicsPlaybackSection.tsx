import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Input } from '@/components/ui/input';
import { PanelCard, StatusBanner } from '@/components/ui/panel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusPill } from '@/components/ui/status-pill';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  DEFAULT_PLAYBACK_TIME_SCALE,
  formatTimeScaleBadge,
  formatTimeScaleMultiplier,
  PLAYBACK_TIME_SCALES,
  resolvePlaybackTimeScalePreset,
  shouldShowTimeScaleBadge,
  type PlaybackTimeScale,
} from '../viewport/playbackTimeScale';
import {
  buildDynamicsViewportTransforms,
  clampDynamicsCursor,
  DEFAULT_DYNAMICS_CONFIG,
  isContactActiveAtTime,
  jumpToDynamicsEvent,
  resolveDynamicsTargetBodies,
  runAssemblyDynamicsSimulation,
  sampleDynamicsFrameAt,
  stepDynamicsPlaybackState,
  toggleDynamicsPlaybackState,
  type DynamicsRunOutcome,
  type DynamicsSimulationResult,
} from './dynamicsPlaybackModel';
import { FIELD, NUM } from './panelStyles';

export interface DynamicsPlaybackSectionProps {
  readonly doc: StudioDoc;
  readonly docGeneration?: number;
  readonly bodies: readonly BodyResult[];
  /** Placed solid instance bodies when the active tab is an Assembly without Part Studio base bodies (#1909). */
  readonly assemblyBodies?: readonly BodyResult[];
  readonly onTransformsChange?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onFocusBody?: (bodyIndex: number, bodyKey: string) => void;
  readonly onStatusChange?: (status: { badge: string; good: boolean; warn: boolean }) => void;
}

const CHART_W = 280;
const CHART_H = 112;
const PAD_L = 28;
const PAD_R = 8;
const PAD_T = 12;
const PAD_B = 18;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

const SERIES_COLORS = ['#7db4ff', '#34d399', '#a78bfa', '#f472b6'] as const;

export function DynamicsPlaybackSection({
  doc,
  docGeneration,
  bodies,
  assemblyBodies,
  onTransformsChange,
  onFocusBody,
  onStatusChange,
}: DynamicsPlaybackSectionProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [durationText, setDurationText] = useState(String(DEFAULT_DYNAMICS_CONFIG.durationS));
  const [gravityText, setGravityText] = useState(String(DEFAULT_DYNAMICS_CONFIG.gravityMPerS2));
  const [torqueLimitText, setTorqueLimitText] = useState(String(DEFAULT_DYNAMICS_CONFIG.torqueLimitNm));
  const [integrator, setIntegrator] = useState<'auto' | 'implicit-trbdf2' | 'rk4'>(DEFAULT_DYNAMICS_CONFIG.integrator);
  const [outcome, setOutcome] = useState<DynamicsRunOutcome | null>(null);
  const [cursorTimeS, setCursorTimeS] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [timeScale, setTimeScale] = useState<PlaybackTimeScale>(DEFAULT_PLAYBACK_TIME_SCALE);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [highlightJointId, setHighlightJointId] = useState<string | null>(null);
  const lastRafRef = useRef<number | null>(null);
  const rafIdRef = useRef<number>(0);
  const playingRef = useRef<boolean>(false);
  const cursorTimeRef = useRef<number>(0);

  const effectiveBodies = useMemo(
    () => resolveDynamicsTargetBodies(bodies, assemblyBodies),
    [bodies, assemblyBodies],
  );
  const hasMeshedBody = effectiveBodies.some(b => b.mesh.indices.length > 0);
  const result: DynamicsSimulationResult | null = outcome?.ok ? outcome : null;

  const stopPlayback = useCallback(() => {
    playingRef.current = false;
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    lastRafRef.current = null;
    setPlaying(false);
  }, []);

  const setCursorImmediate = useCallback((nextTimeS: number, simResult?: DynamicsSimulationResult | null) => {
    cursorTimeRef.current = nextTimeS;
    setCursorTimeS(nextTimeS);
    const active = simResult === undefined ? result : simResult;
    if (onTransformsChange) {
      onTransformsChange(active ? buildDynamicsViewportTransforms(sampleDynamicsFrameAt(active, nextTimeS)) : null);
    }
  }, [onTransformsChange, result]);

  // Reset playback state when document generation changes.
  useEffect(() => {
    stopPlayback();
    setOutcome(null);
    cursorTimeRef.current = 0;
    setCursorTimeS(0);
    setActiveEventId(null);
    setHighlightJointId(null);
    onTransformsChange?.(null);
  }, [docGeneration, onTransformsChange, stopPlayback]);

  // Ensure viewport transforms are cleanly restored when leaving Dynamics mode.
  useEffect(() => () => {
    onTransformsChange?.(null);
  }, [onTransformsChange]);

  const sampled = useMemo(
    () => (result ? sampleDynamicsFrameAt(result, cursorTimeS) : null),
    [result, cursorTimeS],
  );

  // Report status pill state back to parent panel header.
  useEffect(() => {
    if (!onStatusChange) return;
    if (!hasMeshedBody) {
      onStatusChange({ badge: t('simulate.dynamics.statusEmpty'), good: false, warn: false });
      return;
    }
    if (!result) {
      onStatusChange({ badge: t('simulate.dynamics.statusReady'), good: false, warn: false });
      return;
    }
    const anyExceeded = result.joints.some(j => j.exceeded);
    onStatusChange({
      badge: anyExceeded ? t('simulate.dynamics.statusAlert') : t('simulate.dynamics.statusOk'),
      good: !anyExceeded,
      warn: anyExceeded,
    });
  }, [hasMeshedBody, result, onStatusChange, t]);

  // Animation loop honoring canonical playback timeScale (×0.1 – ×2) with clean pause semantics (#1909).
  useEffect(() => {
    if (!playing || !result || result.durationS <= 0) {
      playingRef.current = false;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      lastRafRef.current = null;
      return;
    }
    let cancelled = false;
    playingRef.current = true;
    const step = (nowMs: number) => {
      if (cancelled || !playingRef.current) return;
      const prevMs = lastRafRef.current ?? nowMs;
      lastRafRef.current = nowMs;
      const wallDeltaS = Math.min(0.1, Math.max(0, (nowMs - prevMs) / 1000));
      const stepped = stepDynamicsPlaybackState(
        { playing: true, cursorTimeS: cursorTimeRef.current },
        wallDeltaS,
        timeScale,
        result.durationS,
      );
      cursorTimeRef.current = stepped.cursorTimeS;
      setCursorTimeS(stepped.cursorTimeS);
      onTransformsChange?.(buildDynamicsViewportTransforms(sampleDynamicsFrameAt(result, stepped.cursorTimeS)));
      if (stepped.finished || !stepped.playing) {
        playingRef.current = false;
        rafIdRef.current = 0;
        lastRafRef.current = null;
        setPlaying(false);
        return;
      }
      if (!cancelled && playingRef.current) {
        rafIdRef.current = requestAnimationFrame(step);
      }
    };
    rafIdRef.current = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      playingRef.current = false;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      lastRafRef.current = null;
    };
  }, [playing, result, timeScale, onTransformsChange]);

  const hasAssemblyJoints = (doc.instances?.length ?? 0) > 0 && (doc.mates?.length ?? 0) > 0;
  const [singleBodyWarning, setSingleBodyWarning] = useState(false);

  const handleRun = useCallback(() => {
    stopPlayback();
    // Guard against fabricating contact impact forces on single-body parts with 0 assembly joints (#1747).
    if (!hasAssemblyJoints) {
      setSingleBodyWarning(true);
      setOutcome(null);
      return;
    }
    setSingleBodyWarning(false);
    const durationS = Number(durationText);
    const gravityMPerS2 = Number(gravityText);
    const torqueLimitNm = Number(torqueLimitText);
    const next = runAssemblyDynamicsSimulation(doc, effectiveBodies, {
      durationS: Number.isFinite(durationS) ? durationS : DEFAULT_DYNAMICS_CONFIG.durationS,
      gravityMPerS2: Number.isFinite(gravityMPerS2) ? gravityMPerS2 : DEFAULT_DYNAMICS_CONFIG.gravityMPerS2,
      torqueLimitNm: Number.isFinite(torqueLimitNm) ? torqueLimitNm : DEFAULT_DYNAMICS_CONFIG.torqueLimitNm,
      integrator,
    });
    setOutcome(next);
    setCursorImmediate(0, next.ok ? next : null);
    setActiveEventId(null);
    setHighlightJointId(null);
  }, [hasAssemblyJoints, doc, effectiveBodies, durationText, gravityText, torqueLimitText, integrator, stopPlayback, setCursorImmediate]);

  const handleResetPose = useCallback(() => {
    stopPlayback();
    setCursorImmediate(0);
    setActiveEventId(null);
    setHighlightJointId(null);
    onTransformsChange?.(null);
  }, [onTransformsChange, stopPlayback, setCursorImmediate]);

  const handleTogglePlayPause = useCallback(() => {
    if (!result || result.durationS <= 0) return;
    const next = toggleDynamicsPlaybackState(
      { playing: playingRef.current || playing, cursorTimeS: cursorTimeRef.current },
      result.durationS,
    );
    if (!next.playing) {
      stopPlayback();
      setCursorImmediate(next.cursorTimeS);
      return;
    }
    setCursorImmediate(next.cursorTimeS);
    playingRef.current = true;
    lastRafRef.current = null;
    setPlaying(true);
  }, [result, playing, stopPlayback, setCursorImmediate]);

  const handleChartClick = useCallback((event: React.MouseEvent<SVGSVGElement>) => {
    if (!result || result.durationS <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * CHART_W;
    const ratio = (svgX - PAD_L) / PLOT_W;
    const nextTime = clampDynamicsCursor(ratio * result.durationS, result.durationS);
    stopPlayback();
    setCursorImmediate(nextTime);
  }, [result, stopPlayback, setCursorImmediate]);

  const handleJumpToEvent = useCallback((eventId: string) => {
    if (!result) return;
    const target = jumpToDynamicsEvent(result, eventId);
    if (!target) return;
    stopPlayback();
    setCursorImmediate(target.time);
    setActiveEventId(target.event.id);
    setHighlightJointId(target.highlightJointId);
    const focusIndex = target.focusBodyIndices[0];
    const focusKey = target.focusBodyIds[0];
    if (focusIndex !== undefined && focusKey) {
      onFocusBody?.(focusIndex, focusKey);
    }
  }, [result, onFocusBody, stopPlayback, setCursorImmediate]);

  // Precompute chart geometry when result is available.
  const chartModel = useMemo(() => {
    if (!result || result.durationS <= 0) return null;
    const maxY = Math.max(result.torqueLimitNm * 1.25, result.peakTorqueNm * 1.12, 1);
    const xOf = (timeS: number) => PAD_L + (clampDynamicsCursor(timeS, result.durationS) / result.durationS) * PLOT_W;
    const yOf = (val: number) => PAD_T + PLOT_H - (Math.max(0, Math.min(maxY, val)) / maxY) * PLOT_H;
    const limitY = yOf(result.torqueLimitNm);
    const polylines = result.jointTorques.map((series, idx) => ({
      jointId: series.jointId,
      color: SERIES_COLORS[idx % SERIES_COLORS.length]!,
      points: series.samples.map(s => `${xOf(s.timeS).toFixed(1)},${yOf(s.torqueNm).toFixed(1)}`).join(' '),
    }));
    const contactRects = result.contacts.map(interval => {
      const x0 = xOf(interval.startTimeS);
      const x1 = Math.max(x0 + 3, xOf(interval.endTimeS));
      return {
        id: interval.id,
        x: x0,
        width: Math.min(PAD_L + PLOT_W - x0, x1 - x0),
        interval,
      };
    });
    return { maxY, xOf, yOf, limitY, polylines, contactRects };
  }, [result]);

  return (
    <div data-simulate-dynamics-panel="true" className="mt-1.5 flex flex-col gap-2">
      <PanelCard className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
            {t('simulate.dynamics.setupTitle')}
            {result && (
              <span
                className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
                data-dynamics-integrator-used={result.integratorUsed}
              >
                {result.integratorUsed === 'implicit-trbdf2' ? 'TR-BDF2' : 'RK4'}
              </span>
            )}
          </span>
          <Button
            type="button"
            size="xs"
            variant="default"
            data-dynamics-run="true"
            disabled={!hasMeshedBody}
            onClick={handleRun}
          >
            {result ? t('simulate.dynamics.rerunBtn') : t('simulate.dynamics.runBtn')}
          </Button>
        </div>
        {singleBodyWarning && (
          <StatusBanner tone="warn" data-dynamics-need-joints="true">
            {t('simulate.dynamics.needAssemblyJoints')}
          </StatusBanner>
        )}

        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.dynamics.durationLabel')}</span>
            <Input
              type="number"
              step="0.1"
              min="0.2"
              max="10"
              aria-label={t('simulate.dynamics.durationAria')}
              data-dynamics-duration="true"
              className={`${NUM} h-7 w-full min-w-0 px-1.5 text-[12px]`}
              value={durationText}
              onChange={e => setDurationText(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.dynamics.gravityLabel')}</span>
            <Input
              type="number"
              step="0.1"
              min="0"
              max="50"
              aria-label={t('simulate.dynamics.gravityAria')}
              data-dynamics-gravity="true"
              className={`${NUM} h-7 w-full min-w-0 px-1.5 text-[12px]`}
              value={gravityText}
              onChange={e => setGravityText(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{t('simulate.dynamics.torqueLimitLabel')}</span>
            <Input
              type="number"
              step="1"
              min="0.5"
              max="500"
              aria-label={t('simulate.dynamics.torqueLimitAria')}
              data-dynamics-torque-limit="true"
              className={`${NUM} h-7 w-full min-w-0 px-1.5 text-[12px]`}
              value={torqueLimitText}
              onChange={e => setTorqueLimitText(e.target.value)}
            />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{t('simulate.dynamics.integratorLabel')}</span>
          <Select value={integrator} onValueChange={v => setIntegrator(v as 'auto' | 'implicit-trbdf2' | 'rk4')}>
            <SelectTrigger className="h-7 w-auto min-w-[140px] text-[12px]" aria-label={t('simulate.dynamics.integratorAria')} data-dynamics-integrator="true">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{t('simulate.dynamics.integratorAuto')}</SelectItem>
              <SelectItem value="implicit-trbdf2">{t('simulate.dynamics.integratorTrbdf2')}</SelectItem>
              <SelectItem value="rk4">{t('simulate.dynamics.integratorRk4')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PanelCard>

      {!hasMeshedBody && (
        <StatusBanner tone="warn" className="text-[12px]" data-dynamics-empty="true">
          {t('simulate.dynamics.emptyBodies')}
        </StatusBanner>
      )}

      {hasMeshedBody && outcome && !outcome.ok && (
        <StatusBanner tone="warn" className="text-[12px]" data-dynamics-refusal="true">
          {t(outcome.messageKey)}
        </StatusBanner>
      )}

      {hasMeshedBody && !outcome && (
        <StatusBanner tone="info" role={undefined} className="text-[12px]" data-dynamics-prompt="true">
          {t('simulate.dynamics.promptRun')}
        </StatusBanner>
      )}

      {result && sampled && chartModel && (
        <>
          <div className="grid grid-cols-3 gap-1.5" data-dynamics-kpis="true">
            <PanelCard className="px-2 py-1.5">
              <div className="text-[11px] text-muted-foreground">{t('simulate.dynamics.metricPeakTorque')}</div>
              <div className={`text-[13px] font-semibold ${NUM} ${result.peakTorqueNm > result.torqueLimitNm ? 'text-destructive' : 'text-foreground'}`}>
                {result.peakTorqueNm.toFixed(1)} N·m
              </div>
            </PanelCard>
            <PanelCard className="px-2 py-1.5">
              <div className="text-[11px] text-muted-foreground">{t('simulate.dynamics.metricPeakContact')}</div>
              <div className={`text-[13px] font-semibold ${NUM} text-foreground`}>
                {result.peakContactForceN.toFixed(1)} N
              </div>
            </PanelCard>
            <PanelCard className="px-2 py-1.5">
              <div className="text-[11px] text-muted-foreground">{t('simulate.dynamics.metricActiveContacts')}</div>
              <div className={`text-[13px] font-semibold ${NUM} text-foreground`}>
                {result.contacts.length}
              </div>
            </PanelCard>
          </div>

          <PanelCard className="flex flex-col gap-1.5" data-dynamics-transport="true">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={playing ? 'secondary' : 'default'}
                  data-dynamics-play-toggle="true"
                  onClick={handleTogglePlayPause}
                >
                  {playing ? t('simulate.dynamics.pause') : t('simulate.dynamics.play')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-dynamics-reset-pose="true"
                  onClick={handleResetPose}
                >
                  {t('simulate.dynamics.resetPoseBtn')}
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                {shouldShowTimeScaleBadge(timeScale) && (
                  <StatusPill tone="neutral" data-dynamics-timescale-badge="true">
                    {formatTimeScaleBadge(timeScale, locale)}
                  </StatusPill>
                )}
                <Select
                  value={String(timeScale)}
                  onValueChange={v => setTimeScale(resolvePlaybackTimeScalePreset(Number(v)))}
                >
                  <SelectTrigger
                    aria-label={t('simulate.dynamics.speedAria')}
                    data-dynamics-speed-select="true"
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
              <Slider
                min={0}
                max={result.durationS}
                step={Math.max(0.005, result.durationS / 200)}
                value={cursorTimeS}
                aria-label={t('simulate.dynamics.scrubAria')}
                data-dynamics-scrub="true"
                className="flex-1"
                onValueChange={next => {
                  stopPlayback();
                  setCursorImmediate(clampDynamicsCursor(next, result.durationS));
                }}
              />
              <span className={`text-[11px] text-muted-foreground whitespace-nowrap ${NUM}`} data-dynamics-time-readout="true">
                {t('simulate.dynamics.timeReadout', {
                  current: cursorTimeS.toFixed(2),
                  total: result.durationS.toFixed(2),
                })}
              </span>
            </div>
          </PanelCard>

          <PanelCard className="flex flex-col gap-1" data-dynamics-chart-card="true">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-foreground">{t('simulate.dynamics.chartTitle')}</span>
              <span className="text-[11px] text-muted-foreground">{t('simulate.dynamics.chartScrubHint')}</span>
            </div>
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              role="img"
              aria-label={t('simulate.dynamics.chartAria')}
              data-dynamics-chart="true"
              className="w-full cursor-pointer select-none rounded border border-border/50 bg-background/50"
              onClick={handleChartClick}
            >
              {/* Contact intervals: render sustained full-span contact as a clean bottom strip + peak impulse tick so the chart background stays readable (#1812) */}
              {chartModel.contactRects.map(rect => {
                const active = isContactActiveAtTime(rect.interval, sampled.timeS);
                const isSustained = rect.width >= PLOT_W * 0.75;
                const peakX = chartModel.xOf(rect.interval.peakTimeS);
                return (
                  <g key={rect.id}>
                    {!isSustained && (
                      <rect
                        x={rect.x}
                        y={PAD_T}
                        width={rect.width}
                        height={PLOT_H}
                        fill={active ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.10)'}
                      />
                    )}
                    <rect
                      x={rect.x}
                      y={PAD_T + PLOT_H - 6}
                      width={rect.width}
                      height={6}
                      rx={1.5}
                      fill={active ? 'rgba(245, 158, 11, 0.75)' : 'rgba(245, 158, 11, 0.42)'}
                      data-dynamics-contact-band={rect.id}
                      data-active={active ? 'true' : 'false'}
                      data-sustained={isSustained ? 'true' : 'false'}
                    />
                    <line
                      x1={peakX}
                      y1={PAD_T + PLOT_H - 12}
                      x2={peakX}
                      y2={PAD_T + PLOT_H}
                      stroke="#f59e0b"
                      strokeWidth={1.5}
                      data-dynamics-contact-peak={rect.id}
                    />
                  </g>
                );
              })}

              {/* Baseline & Y axis */}
              <line x1={PAD_L} y1={PAD_T + PLOT_H} x2={PAD_L + PLOT_W} y2={PAD_T + PLOT_H} stroke="currentColor" strokeOpacity={0.22} strokeWidth={1} />
              <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PAD_T + PLOT_H} stroke="currentColor" strokeOpacity={0.22} strokeWidth={1} />

              {/* Torque limit dashed threshold line */}
              <line
                x1={PAD_L}
                y1={chartModel.limitY}
                x2={PAD_L + PLOT_W}
                y2={chartModel.limitY}
                stroke="#ef4444"
                strokeWidth={1.2}
                strokeDasharray="4 3"
                data-dynamics-limit-line="true"
              />
              <text
                x={PAD_L + PLOT_W - 2}
                y={Math.max(PAD_T + 8, chartModel.limitY - 3)}
                textAnchor="end"
                fontSize={8.5}
                fill="#ef4444"
              >
                {t('simulate.dynamics.chartLimit', { limit: result.torqueLimitNm.toFixed(1) })}
              </text>

              {/* Joint torque curves */}
              {chartModel.polylines.map(pl => {
                const isHighlighted = highlightJointId === pl.jointId;
                return (
                  <polyline
                    key={pl.jointId}
                    fill="none"
                    stroke={pl.color}
                    strokeWidth={isHighlighted ? 2.4 : 1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={pl.points}
                    data-dynamics-torque-series={pl.jointId}
                  />
                );
              })}

              {/* Synchronized moving playhead cursor */}
              {(() => {
                const cursorX = chartModel.xOf(sampled.timeS);
                const primaryJoint = result.joints[0];
                const currentTorque = primaryJoint ? (sampled.jointTorquesNm[primaryJoint.id] ?? 0) : 0;
                const cursorY = chartModel.yOf(currentTorque);
                return (
                  <g data-dynamics-playhead="true">
                    <line
                      x1={cursorX}
                      y1={PAD_T}
                      x2={cursorX}
                      y2={PAD_T + PLOT_H}
                      stroke="#7db4ff"
                      strokeWidth={1.5}
                    />
                    <circle
                      cx={cursorX}
                      cy={cursorY}
                      r={3.2}
                      fill={sampled.exceededJointIds.length > 0 ? '#ef4444' : '#7db4ff'}
                    />
                  </g>
                );
              })()}

              {/* Time ticks */}
              <text x={PAD_L} y={CHART_H - 4} fontSize={8.5} fill="currentColor" opacity={0.6}>0s</text>
              <text x={PAD_L + PLOT_W} y={CHART_H - 4} textAnchor="end" fontSize={8.5} fill="currentColor" opacity={0.6}>
                {result.durationS.toFixed(1)}s
              </text>
              <text x={PAD_L - 3} y={PAD_T + 6} textAnchor="end" fontSize={8} fill="currentColor" opacity={0.6}>
                {chartModel.maxY.toFixed(0)}
              </text>
            </svg>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#7db4ff' }} />
                {t('simulate.dynamics.chartTorqueLegend')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: 'rgba(245, 158, 11, 0.55)' }} />
                {t('simulate.dynamics.chartContactLegend')}
              </span>
            </div>
          </PanelCard>

          <PanelCard className="flex flex-col gap-1.5" data-dynamics-events="true">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-foreground">{t('simulate.dynamics.eventsTitle')}</span>
              <span className={`text-[11px] text-muted-foreground ${NUM}`}>{result.events.length}</span>
            </div>
            {result.events.length === 0 ? (
              <div className="text-[11px] text-muted-foreground">{t('simulate.dynamics.eventsEmpty')}</div>
            ) : (
              <div className="flex max-h-[156px] flex-col gap-1 overflow-y-auto pr-0.5">
                {result.events.map(evt => {
                  const selected = activeEventId === evt.id;
                  const label = evt.kind === 'torque_exceedance'
                    ? t('simulate.dynamics.eventTorque', { value: evt.value.toFixed(1), limit: (evt.limit ?? result.torqueLimitNm).toFixed(1) })
                    : t('simulate.dynamics.eventContact', { value: evt.value.toFixed(1) });
                  return (
                    <button
                      key={evt.id}
                      type="button"
                      data-dynamics-event-id={evt.id}
                      data-dynamics-event-kind={evt.kind}
                      aria-label={t('simulate.dynamics.eventJumpAria', { time: evt.timeS.toFixed(2) })}
                      onClick={() => handleJumpToEvent(evt.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left text-[12px] transition-colors ${
                        selected
                          ? 'border-primary bg-primary/15 text-foreground'
                          : 'border-border/50 bg-background/40 text-foreground hover:bg-muted/50'
                      }`}
                    >
                      <span className="truncate">{label}</span>
                      <span className={`shrink-0 text-[11px] ${NUM} ${evt.severity === 'critical' ? 'text-destructive' : 'text-amber-400'}`}>
                        {evt.timeS.toFixed(2)}s
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </PanelCard>
        </>
      )}
    </div>
  );
}
