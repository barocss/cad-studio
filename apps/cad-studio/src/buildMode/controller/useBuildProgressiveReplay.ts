import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioLocale } from '../../i18n/studioI18n';
import type { ViewportHandle } from '../../viewport/view/viewportTypes';
import {
  computeShowreelCameraPose,
  computeShowreelStepDurationMs,
  extractBlueprintFloorPlan,
  type BlueprintFloorPlan,
} from '../blueprintShowreelModel';
import type { BuildTab } from '../buildModeTypes';
import {
  BUILD_REPLAY_STEP_MS,
  buildReplayPrefixDoc,
  computeSolidReplayCheckpoints,
  type BuildReplayCheckpoint,
} from './buildProgressiveReplay';

export interface UseBuildProgressiveReplayOptions {
  readonly doc: StudioDoc;
  readonly fileName: string;
  readonly fullBodies: readonly BodyResult[];
  readonly viewportRef?: RefObject<ViewportHandle | null>;
  readonly locale: StudioLocale;
  readonly streaming: boolean;
  readonly setActiveTab: (tab: BuildTab) => void;
  readonly onSuspendTurntable?: () => void;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
}

export function useBuildProgressiveReplay({
  doc,
  fileName,
  fullBodies,
  viewportRef,
  locale,
  streaming,
  setActiveTab,
  onSuspendTurntable,
  onPreviewStreamingDoc,
}: UseBuildProgressiveReplayOptions) {
  const checkpoints: readonly BuildReplayCheckpoint[] = useMemo(
    () => computeSolidReplayCheckpoints(doc, locale),
    [doc, locale],
  );
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayStepIdx, setReplayStepIdx] = useState(0);
  const [blueprintShowreel, setBlueprintShowreel] = useState(true);

  const onPreviewRef = useRef(onPreviewStreamingDoc);
  onPreviewRef.current = onPreviewStreamingDoc;
  const onSuspendTurntableRef = useRef(onSuspendTurntable);
  onSuspendTurntableRef.current = onSuspendTurntable;

  const fullBodiesRef = useRef(fullBodies);
  fullBodiesRef.current = fullBodies;
  const fileNameRef = useRef(fileName);
  fileNameRef.current = fileName;
  const blueprintShowreelRef = useRef(blueprintShowreel);
  blueprintShowreelRef.current = blueprintShowreel;
  const replayStepIdxRef = useRef(replayStepIdx);
  replayStepIdxRef.current = replayStepIdx;
  const userInterruptedCameraRef = useRef(false);

  const activePlan = useMemo<BlueprintFloorPlan | null>(
    () => (replayOpen && blueprintShowreel ? extractBlueprintFloorPlan(fullBodies, fileName) : null),
    [blueprintShowreel, fileName, fullBodies, replayOpen],
  );
  const activePlanRef = useRef<BlueprintFloorPlan | null>(activePlan);
  activePlanRef.current = activePlan;

  const applyShowreelCamera = useCallback(
    (progress01: number) => {
      const vp = viewportRef?.current;
      if (!vp) return;
      const plan =
        activePlanRef.current ?? extractBlueprintFloorPlan(fullBodiesRef.current, fileNameRef.current);
      if (!plan) return;
      const aspect = vp.camera.aspect > 0.2 ? vp.camera.aspect : 1.6;
      vp.setCamera(computeShowreelCameraPose(plan, progress01, aspect));
    },
    [viewportRef],
  );

  const wasReplayOpenRef = useRef(false);
  const prevDocRef = useRef(doc);

  // Close replay automatically when the committed document changes or an AI stream starts
  useEffect(() => {
    const docChanged = prevDocRef.current !== doc;
    prevDocRef.current = doc;
    if ((docChanged || streaming) && replayOpen) {
      setReplayOpen(false);
      setReplayPlaying(false);
    }
  }, [doc, replayOpen, streaming]);

  // Smooth 60fps progression & blueprint-to-3D rising camera choreography while playing
  useEffect(() => {
    if (!replayOpen || !replayPlaying || checkpoints.length < 2) return;
    const totalSteps = checkpoints.length;
    const stepDurationMs = computeShowreelStepDurationMs(
      totalSteps,
      blueprintShowreel,
      BUILD_REPLAY_STEP_MS,
    );
    const startIdx = Math.max(0, Math.min(totalSteps - 1, replayStepIdxRef.current));
    const playStartMs = performance.now() - startIdx * stepDurationMs;
    const totalDurationMs = totalSteps * stepDurationMs;

    if (blueprintShowreel && !userInterruptedCameraRef.current) {
      viewportRef?.current?.setAnimating?.(true);
    }

    let rafId = 0;
    const tick = (nowMs: number) => {
      const elapsedMs = Math.max(0, nowMs - playStartMs);
      const nextIdx = Math.min(totalSteps - 1, Math.floor(elapsedMs / stepDurationMs));
      if (nextIdx !== replayStepIdxRef.current) {
        replayStepIdxRef.current = nextIdx;
        setReplayStepIdx(nextIdx);
      }

      if (blueprintShowreelRef.current && !userInterruptedCameraRef.current) {
        const progress01 = Math.min(1, elapsedMs / Math.max(1, totalDurationMs));
        applyShowreelCamera(progress01);
      }

      if (elapsedMs >= totalDurationMs) {
        replayStepIdxRef.current = totalSteps - 1;
        setReplayStepIdx(totalSteps - 1);
        setReplayPlaying(false);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      viewportRef?.current?.setAnimating?.(false);
    };
  }, [applyShowreelCamera, blueprintShowreel, checkpoints.length, replayOpen, replayPlaying, viewportRef]);

  const clampedStepIdx =
    checkpoints.length > 0
      ? Math.max(0, Math.min(checkpoints.length - 1, replayStepIdx))
      : 0;

  // Drive non-undoable preview channel while replayOpen is active, and restore M/M on close
  useEffect(() => {
    if (replayOpen && checkpoints.length >= 2) {
      wasReplayOpenRef.current = true;
      if (clampedStepIdx < checkpoints.length - 1) {
        const targetCheckpoint = checkpoints[clampedStepIdx]!;
        onPreviewRef.current?.(buildReplayPrefixDoc(doc, targetCheckpoint.nodeCount));
      } else {
        onPreviewRef.current?.(null);
      }
      return;
    }

    if (wasReplayOpenRef.current) {
      wasReplayOpenRef.current = false;
      if (!streaming) {
        onPreviewRef.current?.(null);
      }
    }
  }, [checkpoints, clampedStepIdx, doc, replayOpen, streaming]);

  useEffect(
    () => () => {
      if (wasReplayOpenRef.current) {
        wasReplayOpenRef.current = false;
        onPreviewRef.current?.(null);
      }
    },
    [],
  );

  // Allow Escape to close active Build Replay cleanly
  useEffect(() => {
    if (!replayOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape' || event.key === 'Escape') {
        event.preventDefault();
        setReplayOpen(false);
        setReplayPlaying(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [replayOpen]);

  const handleStartReplay = useCallback(() => {
    if (streaming || checkpoints.length < 2) return;
    userInterruptedCameraRef.current = false;
    onSuspendTurntableRef.current?.();
    setActiveTab('view');
    replayStepIdxRef.current = 0;
    setReplayStepIdx(0);
    setReplayOpen(true);
    setReplayPlaying(true);
    if (blueprintShowreelRef.current) {
      applyShowreelCamera(0);
    }
  }, [applyShowreelCamera, checkpoints.length, setActiveTab, streaming]);

  const handleToggleViewReplay = useCallback(() => {
    if (replayOpen) {
      setReplayOpen(false);
      setReplayPlaying(false);
      return;
    }
    handleStartReplay();
  }, [handleStartReplay, replayOpen]);

  const handleToggleReplayPlay = useCallback(() => {
    if (!replayOpen || checkpoints.length < 2) return;
    if (replayPlaying) {
      setReplayPlaying(false);
      return;
    }
    userInterruptedCameraRef.current = false;
    onSuspendTurntableRef.current?.();
    if (clampedStepIdx >= checkpoints.length - 1) {
      replayStepIdxRef.current = 0;
      setReplayStepIdx(0);
      if (blueprintShowreelRef.current) {
        applyShowreelCamera(0);
      }
    }
    setReplayPlaying(true);
  }, [applyShowreelCamera, checkpoints.length, clampedStepIdx, replayOpen, replayPlaying]);

  const handleToggleBlueprintShowreel = useCallback(() => {
    setBlueprintShowreel(prev => {
      const next = !prev;
      blueprintShowreelRef.current = next;
      if (next) {
        userInterruptedCameraRef.current = false;
        onSuspendTurntableRef.current?.();
        if (replayOpen && checkpoints.length >= 2) {
          const progress = replayStepIdxRef.current / Math.max(1, checkpoints.length - 1);
          applyShowreelCamera(progress);
        }
      } else {
        viewportRef?.current?.setAnimating?.(false);
      }
      return next;
    });
  }, [applyShowreelCamera, checkpoints.length, replayOpen, viewportRef]);

  const handleNotifyUserCameraInteract = useCallback(() => {
    if (!replayOpen || !blueprintShowreelRef.current) return;
    userInterruptedCameraRef.current = true;
    viewportRef?.current?.setAnimating?.(false);
  }, [replayOpen, viewportRef]);

  const handleScrubReplayStep = useCallback(
    (stepNumber: number) => {
      if (checkpoints.length < 2) return;
      const nextIdx = Math.max(0, Math.min(checkpoints.length - 1, Math.round(stepNumber) - 1));
      replayStepIdxRef.current = nextIdx;
      setReplayPlaying(false);
      setReplayStepIdx(nextIdx);
      if (blueprintShowreelRef.current && !userInterruptedCameraRef.current) {
        applyShowreelCamera(nextIdx / Math.max(1, checkpoints.length - 1));
      }
    },
    [applyShowreelCamera, checkpoints.length],
  );

  const handleCloseReplay = useCallback(() => {
    setReplayOpen(false);
    setReplayPlaying(false);
    viewportRef?.current?.setAnimating?.(false);
  }, [viewportRef]);

  const currentCheckpoint = checkpoints[clampedStepIdx] ?? null;

  return {
    replayCheckpoints: checkpoints,
    canReplay: !streaming && checkpoints.length >= 2,
    replayOpen,
    replayPlaying,
    blueprintShowreel,
    replayStepIdx: clampedStepIdx,
    replayStepNumber: currentCheckpoint ? currentCheckpoint.stepNumber : 0,
    replayTotalSteps: checkpoints.length,
    replayStepLabel: currentCheckpoint ? currentCheckpoint.label : '',
    handleStartReplay,
    handleToggleViewReplay,
    handleToggleReplayPlay,
    handleToggleBlueprintShowreel,
    handleNotifyUserCameraInteract,
    handleScrubReplayStep,
    handleCloseReplay,
  };
}
