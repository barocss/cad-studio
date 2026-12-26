import { useCallback, useEffect, useRef, useState } from 'react';
import type { SurfaceAnalysis } from '../viewport/AnalysisPanel';
import type { SurfaceAnalysisSettings } from '../viewport/analysis';
import type { Section } from '../viewport/sectionView';

export interface InspectionHistorySnapshot {
  readonly section: Section | null;
  readonly sectionHatchOn: boolean;
  readonly analysis: SurfaceAnalysis | null;
  readonly surfaceAnalysisSettings: SurfaceAnalysisSettings;
}

export interface InspectionHistoryState {
  readonly current: InspectionHistorySnapshot;
  readonly undoStack: readonly InspectionHistorySnapshot[];
  readonly redoStack: readonly InspectionHistorySnapshot[];
}

const MAX_INSPECTION_HISTORY = 50;

function cloneSection(section: Section | null): Section | null {
  if (!section) return null;
  return {
    mode: section.mode,
    planes: section.planes.map(p => ({
      normal: [p.normal[0], p.normal[1], p.normal[2]],
      offset: p.offset,
    })),
  };
}

export function cloneInspectionSnapshot(snap: InspectionHistorySnapshot): InspectionHistorySnapshot {
  return {
    section: cloneSection(snap.section),
    sectionHatchOn: snap.sectionHatchOn,
    analysis: snap.analysis,
    surfaceAnalysisSettings: { ...snap.surfaceAnalysisSettings },
  };
}

export function isInspectionSnapshotActive(snap: InspectionHistorySnapshot): boolean {
  return snap.section !== null || snap.analysis !== null;
}

/**
 * Only geometry-cutting Section View and angle-editing Draft Analysis isolate empty-stack
 * Ctrl+Z from the modeling document (#1754). Pure display/shader overlays (`zebra`, `curvature`)
 * must never sever access to the modeling Undo/Redo history stack once exhausted (#1962).
 */
export function shouldGuardModelingUndoDuringInspection(snap: InspectionHistorySnapshot): boolean {
  return snap.section !== null || snap.analysis === 'draft';
}

export function sameInspectionSnapshot(a: InspectionHistorySnapshot, b: InspectionHistorySnapshot): boolean {
  if (a.sectionHatchOn !== b.sectionHatchOn) return false;
  if (a.analysis !== b.analysis) return false;
  const sa = a.surfaceAnalysisSettings;
  const sb = b.surfaceAnalysisSettings;
  if (
    sa.zebraAxis !== sb.zebraAxis
    || sa.zebraStripes !== sb.zebraStripes
    || sa.draftPullAxis !== sb.draftPullAxis
    || sa.draftAngle !== sb.draftAngle
    || sa.curvatureScale !== sb.curvatureScale
    || sa.curvatureMetric !== sb.curvatureMetric
  ) {
    return false;
  }
  if (a.section === null && b.section === null) return true;
  if (a.section === null || b.section === null) return false;
  if (a.section.mode !== b.section.mode) return false;
  if (a.section.planes.length !== b.section.planes.length) return false;
  for (let i = 0; i < a.section.planes.length; i++) {
    const pa = a.section.planes[i]!;
    const pb = b.section.planes[i]!;
    if (Math.abs(pa.offset - pb.offset) > 1e-6) return false;
    if (
      Math.abs(pa.normal[0] - pb.normal[0]) > 1e-6
      || Math.abs(pa.normal[1] - pb.normal[1]) > 1e-6
      || Math.abs(pa.normal[2] - pb.normal[2]) > 1e-6
    ) {
      return false;
    }
  }
  return true;
}

export function createInspectionHistoryState(initial: InspectionHistorySnapshot): InspectionHistoryState {
  return {
    current: cloneInspectionSnapshot(initial),
    undoStack: [],
    redoStack: [],
  };
}

/**
 * Records a new inspection view/analysis state onto the local inspection undo stack (#1754).
 * When both `prev` and `next` are inactive, no history entry is recorded.
 * When leaving inspection completely (`active -> inactive`), stacks are cleared so normal
 * 3D model document Undo/Redo resumes cleanly.
 */
export function recordInspectionHistoryChange(
  state: InspectionHistoryState,
  next: InspectionHistorySnapshot,
): InspectionHistoryState {
  if (sameInspectionSnapshot(state.current, next)) return state;
  const nextActive = isInspectionSnapshotActive(next);
  if (!nextActive) {
    return {
      current: cloneInspectionSnapshot(next),
      undoStack: [],
      redoStack: [],
    };
  }
  const prevActive = isInspectionSnapshotActive(state.current);
  // Entering inspection from idle establishes the baseline snapshot without pushing an entry
  // that would close the tool on the very first Ctrl+Z unless the user actually modified a parameter;
  // however, if the user *did* change section offset / flip / hatch / draft angle / curvature metric
  // after entering, every change is pushed and undoable.
  if (!prevActive) {
    return {
      current: cloneInspectionSnapshot(next),
      undoStack: [],
      redoStack: [],
    };
  }
  const nextUndo = [...state.undoStack, cloneInspectionSnapshot(state.current)];
  if (nextUndo.length > MAX_INSPECTION_HISTORY) {
    nextUndo.splice(0, nextUndo.length - MAX_INSPECTION_HISTORY);
  }
  return {
    current: cloneInspectionSnapshot(next),
    undoStack: nextUndo,
    redoStack: [],
  };
}

export function undoInspectionHistory(
  state: InspectionHistoryState,
): { readonly state: InspectionHistoryState; readonly restored: InspectionHistorySnapshot | null } {
  if (state.undoStack.length === 0) return { state, restored: null };
  const restored = cloneInspectionSnapshot(state.undoStack[state.undoStack.length - 1]!);
  return {
    state: {
      current: restored,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, cloneInspectionSnapshot(state.current)],
    },
    restored,
  };
}

export function redoInspectionHistory(
  state: InspectionHistoryState,
): { readonly state: InspectionHistoryState; readonly restored: InspectionHistorySnapshot | null } {
  if (state.redoStack.length === 0) return { state, restored: null };
  const restored = cloneInspectionSnapshot(state.redoStack[state.redoStack.length - 1]!);
  return {
    state: {
      current: restored,
      undoStack: [...state.undoStack, cloneInspectionSnapshot(state.current)],
      redoStack: state.redoStack.slice(0, -1),
    },
    restored,
  };
}

export interface UseInspectionHistoryOptions {
  readonly snapshot: InspectionHistorySnapshot;
  readonly applySnapshot: (snap: InspectionHistorySnapshot) => void;
  readonly onUndone?: () => void;
  readonly onRedone?: () => void;
  readonly onBlocked?: (direction: 'undo' | 'redo') => void;
}

export interface InspectionHistoryController {
  readonly active: boolean;
  readonly guardWhenEmpty?: boolean;
  readonly availability: { readonly undo: boolean; readonly redo: boolean };
  undo(): void;
  redo(): void;
  onBlocked(direction: 'undo' | 'redo'): void;
}

/**
 * React hook maintaining a local Undo/Redo stack for non-model inspection tools
 * (Section View planes/offset/flip/hatch and Draft/Curvature/Zebra analysis parameters)
 * so Ctrl+Z during inspection never silently deletes 3D design features (#1754).
 */
export function useInspectionHistory({
  snapshot,
  applySnapshot,
  onUndone,
  onRedone,
  onBlocked,
}: UseInspectionHistoryOptions): InspectionHistoryController {
  const [history, setHistory] = useState<InspectionHistoryState>(() => createInspectionHistoryState(snapshot));
  const historyRef = useRef(history);
  historyRef.current = history;
  const replayingRef = useRef(false);
  const applyRef = useRef(applySnapshot);
  applyRef.current = applySnapshot;
  const onUndoneRef = useRef(onUndone);
  onUndoneRef.current = onUndone;
  const onRedoneRef = useRef(onRedone);
  onRedoneRef.current = onRedone;
  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;

  useEffect(() => {
    if (replayingRef.current) {
      replayingRef.current = false;
      return;
    }
    setHistory(prev => {
      const next = recordInspectionHistoryChange(prev, snapshot);
      return next === prev ? prev : next;
    });
  }, [
    snapshot.section,
    snapshot.sectionHatchOn,
    snapshot.analysis,
    snapshot.surfaceAnalysisSettings.zebraAxis,
    snapshot.surfaceAnalysisSettings.zebraStripes,
    snapshot.surfaceAnalysisSettings.draftPullAxis,
    snapshot.surfaceAnalysisSettings.draftAngle,
    snapshot.surfaceAnalysisSettings.curvatureScale,
    snapshot.surfaceAnalysisSettings.curvatureMetric,
  ]);

  const undo = useCallback(() => {
    const res = undoInspectionHistory(historyRef.current);
    if (!res.restored) {
      onBlockedRef.current?.('undo');
      return;
    }
    replayingRef.current = true;
    historyRef.current = res.state;
    setHistory(res.state);
    applyRef.current(res.restored);
    onUndoneRef.current?.();
  }, []);

  const redo = useCallback(() => {
    const res = redoInspectionHistory(historyRef.current);
    if (!res.restored) {
      onBlockedRef.current?.('redo');
      return;
    }
    replayingRef.current = true;
    historyRef.current = res.state;
    setHistory(res.state);
    applyRef.current(res.restored);
    onRedoneRef.current?.();
  }, []);

  const handleBlocked = useCallback((direction: 'undo' | 'redo') => {
    onBlockedRef.current?.(direction);
  }, []);

  const active = isInspectionSnapshotActive(snapshot);
  const guardWhenEmpty = shouldGuardModelingUndoDuringInspection(snapshot);
  return {
    active,
    guardWhenEmpty,
    availability: {
      undo: active && history.undoStack.length > 0,
      redo: active && history.redoStack.length > 0,
    },
    undo,
    redo,
    onBlocked: handleBlocked,
  };
}
