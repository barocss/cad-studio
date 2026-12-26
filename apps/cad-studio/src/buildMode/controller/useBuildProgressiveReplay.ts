import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { StudioLocale } from '../../i18n/studioI18n';
import type { BuildTab } from '../buildModeTypes';
import {
  BUILD_REPLAY_STEP_MS,
  buildReplayPrefixDoc,
  computeSolidReplayCheckpoints,
  type BuildReplayCheckpoint,
} from './buildProgressiveReplay';

export interface UseBuildProgressiveReplayOptions {
  readonly doc: StudioDoc;
  readonly locale: StudioLocale;
  readonly streaming: boolean;
  readonly setActiveTab: (tab: BuildTab) => void;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
}

export function useBuildProgressiveReplay({
  doc,
  locale,
  streaming,
  setActiveTab,
  onPreviewStreamingDoc,
}: UseBuildProgressiveReplayOptions) {
  const checkpoints: readonly BuildReplayCheckpoint[] = useMemo(
    () => computeSolidReplayCheckpoints(doc, locale),
    [doc, locale],
  );
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayStepIdx, setReplayStepIdx] = useState(0);

  const onPreviewRef = useRef(onPreviewStreamingDoc);
  onPreviewRef.current = onPreviewStreamingDoc;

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

  // Auto-advance step index every 520 ms while playing, pausing cleanly at M/M
  useEffect(() => {
    if (!replayOpen || !replayPlaying || checkpoints.length < 2) return;
    const maxIdx = checkpoints.length - 1;
    const timer = window.setInterval(() => {
      setReplayStepIdx(prev => {
        if (prev + 1 >= maxIdx) {
          setReplayPlaying(false);
          return maxIdx;
        }
        return prev + 1;
      });
    }, BUILD_REPLAY_STEP_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [checkpoints.length, replayOpen, replayPlaying]);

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
    setActiveTab('view');
    setReplayStepIdx(0);
    setReplayOpen(true);
    setReplayPlaying(true);
  }, [checkpoints.length, setActiveTab, streaming]);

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
    if (clampedStepIdx >= checkpoints.length - 1) {
      setReplayStepIdx(0);
    }
    setReplayPlaying(true);
  }, [checkpoints.length, clampedStepIdx, replayOpen, replayPlaying]);

  const handleScrubReplayStep = useCallback(
    (stepNumber: number) => {
      if (checkpoints.length < 2) return;
      const nextIdx = Math.max(0, Math.min(checkpoints.length - 1, Math.round(stepNumber) - 1));
      setReplayPlaying(false);
      setReplayStepIdx(nextIdx);
    },
    [checkpoints.length],
  );

  const handleCloseReplay = useCallback(() => {
    setReplayOpen(false);
    setReplayPlaying(false);
  }, []);

  const currentCheckpoint = checkpoints[clampedStepIdx] ?? null;

  return {
    replayCheckpoints: checkpoints,
    canReplay: !streaming && checkpoints.length >= 2,
    replayOpen,
    replayPlaying,
    replayStepIdx: clampedStepIdx,
    replayStepNumber: currentCheckpoint ? currentCheckpoint.stepNumber : 0,
    replayTotalSteps: checkpoints.length,
    replayStepLabel: currentCheckpoint ? currentCheckpoint.label : '',
    handleStartReplay,
    handleToggleViewReplay,
    handleToggleReplayPlay,
    handleScrubReplayStep,
    handleCloseReplay,
  };
}
