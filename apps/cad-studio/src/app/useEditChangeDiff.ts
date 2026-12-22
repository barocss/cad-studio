import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { modelHash } from './modelHash';
import type { EngineClient, ProposalOverlay } from '../engine/client';
import type { Lanes } from '../engine/lanes';
import { hasVisibleEditDiffGeometry } from './editChangeDiffHelpers';

export type EditChangeDiffSource = 'parameter' | 'gizmo';

export interface EditDiffGestureBaseline {
  readonly beforeDoc: StudioDoc;
  readonly source: EditChangeDiffSource;
}

export interface ResolvedEditDiffRecord {
  readonly beforeDoc: StudioDoc;
  readonly afterDoc: StudioDoc;
  readonly source: EditChangeDiffSource;
}

export interface EditDiffBaselineState {
  readonly isGestureActive: () => boolean;
  readonly beginGesture: (beforeDoc: StudioDoc, source: EditChangeDiffSource) => void;
  readonly endGesture: () => void;
  readonly resolveRecord: (
    beforeDoc: StudioDoc,
    afterDoc: StudioDoc,
    source: EditChangeDiffSource,
  ) => ResolvedEditDiffRecord | null;
  readonly reset: () => void;
}

/**
 * Pure baseline-freeze state tracker for continuous parameter slider or gizmo drag gestures.
 * While a gesture is active, every subsequent `resolveRecord` call preserves the frozen
 * `beforeDoc` captured at gesture start instead of overwriting it with intermediate ticks.
 */
export function createEditDiffBaselineState(): EditDiffBaselineState {
  let baseline: EditDiffGestureBaseline | null = null;
  return {
    isGestureActive: () => baseline !== null,
    beginGesture: (beforeDoc, source) => {
      baseline = { beforeDoc, source };
    },
    endGesture: () => {
      baseline = null;
    },
    resolveRecord: (beforeDoc, afterDoc, source) => {
      const effectiveBefore = baseline ? baseline.beforeDoc : beforeDoc;
      const effectiveSource = baseline ? baseline.source : source;
      if (effectiveBefore === afterDoc) return null;
      return { beforeDoc: effectiveBefore, afterDoc, source: effectiveSource };
    },
    reset: () => {
      baseline = null;
    },
  };
}

interface PendingEditDiff {
  readonly beforeDoc: StudioDoc;
  readonly afterDoc: StudioDoc;
  readonly source: EditChangeDiffSource;
  readonly id: number;
}

const AUTO_FADE_MS = 5500;

/**
 * Computes a lightweight, non-blocking 3D green (material added) / red (material removed)
 * volume diff overlay after parameter edits or gizmo drag commits using the native worker
 * `engine.proposalDiff` pipeline on a dedicated `'edit-diff'` lane.
 */
export function useEditChangeDiff({
  doc,
  docGeneration,
  engine,
  lanes,
  revision,
  suppressed,
}: {
  doc: StudioDoc;
  docGeneration: number;
  engine: EngineClient;
  lanes: Lanes;
  revision: RefObject<number>;
  suppressed: boolean;
}) {
  const [enabled, setEnabled] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [gestureActive, setGestureActive] = useState(false);
  const [pending, setPending] = useState<PendingEditDiff | null>(null);
  const [computed, setComputed] = useState<{
    readonly id: number;
    readonly doc: StudioDoc;
    readonly source: EditChangeDiffSource;
    readonly overlay: ProposalOverlay;
  } | null>(null);
  const baselineRef = useRef<EditDiffBaselineState>(createEditDiffBaselineState());

  // Reset diff whenever a brand-new document or template is loaded.
  useEffect(() => {
    lanes.cancel('edit-diff');
    baselineRef.current.reset();
    setGestureActive(false);
    setPending(null);
    setComputed(null);
    setPinned(false);
  }, [docGeneration, lanes]);

  // Clear immediately when user disables diff or when higher-priority overlays take over.
  useEffect(() => {
    if (!enabled || suppressed) {
      lanes.cancel('edit-diff');
      baselineRef.current.reset();
      setGestureActive(false);
      setPending(null);
      setComputed(null);
    }
  }, [enabled, suppressed, lanes]);

  const beginGesture = useCallback((beforeDoc: StudioDoc, source: EditChangeDiffSource) => {
    if (!enabled || suppressed) return;
    baselineRef.current.beginGesture(beforeDoc, source);
    setGestureActive(true);
  }, [enabled, suppressed]);

  const endGesture = useCallback(() => {
    baselineRef.current.endGesture();
    setGestureActive(false);
  }, []);

  const record = useCallback((beforeDoc: StudioDoc, afterDoc: StudioDoc, source: EditChangeDiffSource) => {
    if (!enabled || suppressed) return;
    const resolved = baselineRef.current.resolveRecord(beforeDoc, afterDoc, source);
    if (!resolved) {
      if (baselineRef.current.isGestureActive()) {
        setPending(null);
        setComputed(null);
      }
      return;
    }
    setPending({ ...resolved, id: Date.now() + Math.random() });
  }, [enabled, suppressed]);

  const clear = useCallback(() => {
    lanes.cancel('edit-diff');
    baselineRef.current.reset();
    setGestureActive(false);
    setPending(null);
    setComputed(null);
    setPinned(false);
  }, [lanes]);

  const togglePin = useCallback(() => {
    setPinned(v => !v);
  }, []);

  // Run worker boolean diff asynchronously on the dedicated 'edit-diff' lane.
  useEffect(() => {
    if (!pending || !enabled || suppressed) return;
    const at = revision.current++;
    const key = `edit-diff:${pending.source}:${pending.id}`;
    void lanes.run('edit-diff', { revision: at, source: key }, () =>
      engine.proposalDiff(pending.beforeDoc, pending.afterDoc, at, {
        revision: modelHash(pending.afterDoc),
        proposal: key,
      }),
    ).then(reply => {
      if (reply.stale) return;
      if ('error' in reply.result || !hasVisibleEditDiffGeometry(reply.result)) {
        setComputed(null);
        return;
      }
      setComputed({
        id: pending.id,
        doc: pending.afterDoc,
        source: pending.source,
        overlay: reply.result,
      });
    });
    return () => lanes.cancel('edit-diff');
  }, [pending, enabled, suppressed, engine, lanes, revision]);

  // Auto-fade the overlay after a calm viewing window unless pinned or actively dragging a gesture.
  useEffect(() => {
    if (!computed || pinned || gestureActive) return;
    const timer = window.setTimeout(() => {
      setComputed(prev => (prev?.id === computed.id ? null : prev));
      setPending(prev => (prev?.id === computed.id ? null : prev));
    }, AUTO_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [computed, pinned, gestureActive]);

  const activeOverlay = enabled && !suppressed && computed && computed.doc === doc
    ? computed.overlay
    : null;

  return {
    enabled,
    setEnabled,
    pinned,
    togglePin,
    gestureActive,
    beginGesture,
    endGesture,
    source: activeOverlay && computed ? computed.source : null,
    overlay: activeOverlay,
    record,
    clear,
  };
}
