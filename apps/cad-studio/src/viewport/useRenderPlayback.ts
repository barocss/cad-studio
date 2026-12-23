import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type RefObject } from 'react';
import { offsetsAt, type RenderCamera, type RenderSettings } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import type { ViewportHandle } from './Viewport';
import { downloadBytes } from '../ui/files';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { syncTurntableCamera, turntableDuration, type TurntableAppliedPose, type TurntableSyncState } from './turntableCamera';
import {
  advanceSimulationTime,
  computeScaledVideoFramePlan,
  DEFAULT_PLAYBACK_TIME_SCALE,
  drawTimeScaleWatermark,
  formatTimeScaleBadge,
  resolvePlaybackTimeScalePreset,
  sanitizePlaybackTimeScale,
  shouldShowTimeScaleBadge,
  type PlaybackTimeScale,
} from './playbackTimeScale';
import {
  drawPlaybackMetricOverlay,
  type EvaluatedPlaybackMetric,
} from './playbackMetricOverlay';
import {
  sampleAssemblyTimelineAt,
  type AnimationTimeline,
  type AssemblyTimelineSample,
} from './assemblyTimelineController';

export interface RecordVideoOptions {
  timeScale?: number;
  includeTimeScaleOverlay?: boolean;
  evaluateMetrics?: (simTime: number) => readonly EvaluatedPlaybackMetric[];
}

interface RenderPlaybackOptions {
  render: RenderSettings;
  rendering: boolean;
  state: { time: number; setTime: Dispatch<SetStateAction<number>>; playing: boolean; setPlaying: Dispatch<SetStateAction<boolean>>; turnFrom: RefObject<RenderCamera | null> };
  viewport: RefObject<ViewportHandle | null>;
  fileName: string;
  onNotice(notice: FriendlyError): void;
  evaluateMetrics?: (simTime: number) => readonly EvaluatedPlaybackMetric[];
  assemblyTimeline?: AnimationTimeline | null;
  onAssemblyTimelineSample?: (sample: AssemblyTimelineSample) => void;
}
/** Minimum interval (ms) between React `setTime` commits during pure turntable playback to avoid 60 Hz full-app re-renders. */
export const TURNTABLE_UI_SYNC_INTERVAL_MS = 100;
const MAX_FRAME_DT_SECONDS = 0.1;

export function useRenderPlayback({ render, rendering, state, viewport, fileName, onNotice: setToast, evaluateMetrics, assemblyTimeline, onAssemblyTimelineSample }: RenderPlaybackOptions) {
  const { time, setTime, playing, setPlaying, turnFrom } = state;
  const [timeScale, setTimeScaleState] = useState<PlaybackTimeScale>(DEFAULT_PLAYBACK_TIME_SCALE);
  const [includeTimeScaleOverlay, setIncludeTimeScaleOverlay] = useState<boolean>(true);
  const timeScaleRef = useRef<PlaybackTimeScale>(timeScale);
  const includeTimeScaleOverlayRef = useRef<boolean>(includeTimeScaleOverlay);
  const setTimeScale = useCallback((next: PlaybackTimeScale) => {
    const resolved = resolvePlaybackTimeScalePreset(next);
    timeScaleRef.current = resolved;
    setTimeScaleState(resolved);
  }, []);
  useEffect(() => { timeScaleRef.current = timeScale; }, [timeScale]);
  useEffect(() => { includeTimeScaleOverlayRef.current = includeTimeScaleOverlay; }, [includeTimeScaleOverlay]);
  const lastApplied = useRef<TurntableAppliedPose | null>(null);
  const timeRef = useRef(time);
  const lastUiSyncTimeRef = useRef(time);
  const { turntable, duration } = render.animation;
  const hasAssemblyTracks = Boolean(assemblyTimeline && assemblyTimeline.tracks.length > 0);
  const effectiveDuration = hasAssemblyTracks && assemblyTimeline ? assemblyTimeline.durationS : duration;
  const hasTracks = Object.keys(render.animation.tracks).length > 0 || hasAssemblyTracks;
  const syncAssemblySample = useCallback((nextTime: number) => {
    if (!hasAssemblyTracks || !assemblyTimeline || !onAssemblyTimelineSample) return;
    onAssemblyTimelineSample(sampleAssemblyTimelineAt(assemblyTimeline, nextTime));
  }, [assemblyTimeline, hasAssemblyTracks, onAssemblyTimelineSample]);
  const syncTurntable = useCallback((nextTime: number) => {
    const syncState: TurntableSyncState = { base: turnFrom.current, lastApplied: lastApplied.current };
    const applied = syncTurntableCamera(syncState, { rendering, turntable, time: nextTime, duration: effectiveDuration, viewport: viewport.current });
    turnFrom.current = syncState.base;
    lastApplied.current = syncState.lastApplied;
    return applied;
  }, [effectiveDuration, rendering, turnFrom, turntable, viewport]);
  // Playing: drive the turntable camera directly inside rAF (interactive shading on) and throttle
  // React state sync during pure turntable playback so the full Studio tree doesn't re-render at 60 Hz.
  useEffect(() => {
    if (!playing || !rendering) return;
    viewport.current?.setAnimating?.(true);
    let raf = 0;
    let last = performance.now();
    let lastUiSync = last;
    const step = (now: number) => {
      const dt = Math.min(Math.max(0, (now - last) / 1000), MAX_FRAME_DT_SECONDS);
      last = now;
      const next = advanceSimulationTime(timeRef.current, dt, timeScaleRef.current) % turntableDuration(effectiveDuration);
      timeRef.current = next;
      syncTurntable(next);
      syncAssemblySample(next);
      if (hasTracks || now - lastUiSync >= TURNTABLE_UI_SYNC_INTERVAL_MS) {
        lastUiSync = now;
        lastUiSyncTimeRef.current = next;
        setTime(next);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      viewport.current?.setAnimating?.(false);
      if (Math.abs(timeRef.current - lastUiSyncTimeRef.current) > 1e-9) {
        lastUiSyncTimeRef.current = timeRef.current;
        setTime(timeRef.current);
      }
    };
  }, [playing, rendering, effectiveDuration, hasTracks, setTime, syncAssemblySample, syncTurntable, viewport]);
  useEffect(() => {
    // External time changes (scrubbing, keyframe jump, reset) update the live clock immediately.
    if (Math.abs(time - lastUiSyncTimeRef.current) > 1e-9) {
      timeRef.current = time;
      lastUiSyncTimeRef.current = time;
      syncTurntable(time);
      syncAssemblySample(time);
    }
  }, [playing, syncAssemblySample, syncTurntable, time]);
  useEffect(() => () => {
    turnFrom.current = null;
    lastApplied.current = null;
  }, [turnFrom]);
  const play = (on: boolean) => {
    if (on) {
      syncTurntable(timeRef.current);
      setPlaying(true);
    } else {
      const pausedTime = timeRef.current;
      lastUiSyncTimeRef.current = pausedTime;
      viewport.current?.setAnimating?.(false);
      setTime(pausedTime);
      setPlaying(false);
    }
  };
  // (By body key; put on the bodies shown — in a section the kept ones and the exact section's pieces, each moved as
  // its body is: G19.5 — further down.)
  const animatedAt = useMemo(() => !rendering || !hasTracks ? null : offsetsAt(render.animation, time), [rendering, hasTracks, render.animation, time]);
  // (RS2's recorder: a video of the motion at its own timing, or of the Render workspace's animation over its duration.)
  const [videoBusy, setVideoBusy] = useState(false);
  const recordVideo = async (seconds: number, draw: (t: number) => void, name: string, options?: RecordVideoOptions) => {
    if (!viewport.current || !(seconds > 0) || videoBusy) return;
    setVideoBusy(true);
    try {
      const FPS = 30;
      const effectiveScale = sanitizePlaybackTimeScale(options?.timeScale ?? timeScaleRef.current);
      const includeOverlay = options?.includeTimeScaleOverlay ?? includeTimeScaleOverlayRef.current;
      const plan = computeScaledVideoFramePlan(seconds, FPS, effectiveScale);
      const badgeLabel = includeOverlay && shouldShowTimeScaleBadge(effectiveScale)
        ? formatTimeScaleBadge(effectiveScale, loadStudioLocale())
        : null;
      const metricsEvaluator = options?.evaluateMetrics;
      const postDraw = badgeLabel || metricsEvaluator
        ? (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, frameIndex: number) => {
            if (badgeLabel) {
              drawTimeScaleWatermark(ctx, width, height, badgeLabel);
            }
            if (metricsEvaluator) {
              const evaluated = metricsEvaluator(plan.simTimeAtFrame(frameIndex));
              if (evaluated.length > 0) {
                drawPlaybackMetricOverlay(ctx, width, height, evaluated);
              }
            }
          }
        : undefined;
      const blob = await viewport.current.recordVideo(plan.frameCount, plan.fps, i => draw(plan.simTimeAtFrame(i)), postDraw);
      downloadBytes(new Uint8Array(await blob.arrayBuffer()), name, 'video/webm');
    } catch (e) { setToast({ title: studioT(loadStudioLocale(), 'render.recordFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' }); }
    finally { setVideoBusy(false); }
  };
  const exportRenderVideo = () => {
    setPlaying(false);
    viewport.current?.setAnimating?.(false);
    syncTurntable(timeRef.current);
    syncAssemblySample(timeRef.current);
    void recordVideo(effectiveDuration, t => {
      timeRef.current = t;
      lastUiSyncTimeRef.current = t;
      syncTurntable(t);
      syncAssemblySample(t);
      setTime(t);
    }, `${fileName}-render.webm`, {
      timeScale: timeScaleRef.current,
      includeTimeScaleOverlay: includeTimeScaleOverlayRef.current,
      evaluateMetrics,
    });
  };
  const exportImage = async () => {
    const png = await viewport.current?.capture();
    if (png) downloadBytes(new Uint8Array(await png.arrayBuffer()), `${fileName}.png`, 'image/png');
    else {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'render.exportImageFailedTitle'), hint: studioT(locale, 'render.needsWebgpuHint'), detail: '' });
    }
  };

  return {
    play,
    animatedAt,
    videoBusy,
    recordVideo,
    exportRenderVideo,
    exportImage,
    timeScale,
    setTimeScale,
    includeTimeScaleOverlay,
    setIncludeTimeScaleOverlay,
  };
}
