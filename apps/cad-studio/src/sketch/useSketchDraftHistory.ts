import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { ellipseError } from '@barocss/cad-model/sketch/ellipse';
import { shapeNode } from '@barocss/cad-model/sketch';
import { isSettled, type EditRefusalClassification } from '@barocss/cad-model/sketch';
import { autoScalePendingFirstDimension, syncSketchOffsets } from '@barocss/cad-model/sketch';
import { settleShape } from '@barocss/cad-model/sketch';
import { joinOpen } from '@barocss/cad-model/sketch';
import { bezierEdit, detachSketchLink, draftShapeOrder, equationCurveEdit } from '../app/sketchControls';
import { coordinateMessage, type CoordinateFeedback, type CoordinateIntent } from './coordinateFeedback';
import { canRecordOpenSplineFitPointDraft, isOpenSplineFitPointChange } from './openSplineFitPointHistory';
import { canRecordOpenArcRadiusDraft, isOpenArcRadiusChange } from './openArcRadiusHistory';
import { canEditOpenPolylineTerminalDraft, isOpenPolylineTerminalLengthChange } from './openPolylineTerminalLength';
import { isOpenLineLengthChange } from './openLineLength';
import { createDraftHistory, draftHistoryState, outlineHistoryState, restoreDraftHistory } from './draftHistory';
import { syncSketchAssociativePatterns } from './sketchPattern2d';
import { getSketchDerivedOps, syncSketchDerivedOps } from './vectorNetworkSketch';

interface SketchDraftHistoryOptions {
  doc: StudioDoc;
  docNow: RefObject<StudioDoc>;
  sketch: SketchState | null;
  sketchGeneration: RefObject<number>;
  setSketch: Dispatch<SetStateAction<SketchState | null>>;
  autoScaleOnFirstDimension?: boolean;
}

type SketchEditOrigin = 'panel' | 'open-line-length' | 'open-arc-radius' | 'open-spline-fit-point'
  | 'line-point' | 'spline-point' | 'chord-circle' | 'ellipse-finish' | 'centre-arc-finish' | 'text-anchor' | 'placement-cancel'
  | `${'rectangle' | 'circle' | 'slot' | 'arc'}-${'start' | 'preview' | 'finish'}`;

/**
 * Finalizes the restored sketch after an interactive Undo/Redo replay.
 * When Undo removes the last shape (e.g. deleting a freshly created Ellipse) leaving an empty sketch,
 * resets stale shape-creation tool state (`ellipse`) back to `'select'` so the Sketch Inspector title
 * never stays stuck on `Sketch · Ellipse` (#632).
 */
export function finalizeSketchReplayState(
  previous: SketchState,
  restored: SketchState,
  forward: boolean,
): SketchState {
  if (forward) return restored;
  const hadShape = Boolean(previous.shape) || (previous.done?.length ?? 0) > 0;
  const nowEmpty = !restored.shape && (restored.done?.length ?? 0) === 0;
  if (hadShape && nowEmpty && restored.tool === 'ellipse') {
    return { ...restored, tool: 'select', picked: [], editDim: null };
  }
  return restored;
}

function syncActiveDraftOffsets(
  draft: SketchState,
  nextShape: SketchShape | null,
  nextDone: SketchShape[] | undefined,
  nextActiveIndex: number | undefined,
  parameters: Readonly<Record<string, number>>,
): { ok: true; shape: SketchShape | null; done: SketchShape[] | undefined; offsets: SketchState['offsets'] } | { ok: false; error: string } {
  if (!draft.offsets?.length || draft.band) {
    return { ok: true, shape: nextShape, done: nextDone, offsets: draft.offsets };
  }
  const done = [...(nextDone ?? [])];
  const insertAt = nextShape ? Math.min(nextActiveIndex ?? done.length, done.length) : -1;
  const flat = [...done];
  if (nextShape) flat.splice(insertAt, 0, nextShape);
  const synced = syncSketchOffsets(flat, draft.offsets, parameters, { pruneMissingSources: true, skipProfileCheck: true });
  if (!synced.ok) return { ok: false, error: synced.error };
  if (!nextShape) return { ok: true, shape: null, done: synced.shapes, offsets: synced.offsets };
  const activeId0 = nextShape.ids?.[0];
  let idx = activeId0 ? synced.shapes.findIndex(x => x.ids?.[0] === activeId0) : -1;
  if (idx < 0) {
    const baseBefore = flat.slice(0, insertAt).filter(x => !x.offsetOf).length;
    let seen = 0;
    idx = synced.shapes.findIndex(x => !x.offsetOf && seen++ === baseBefore);
  }
  if (idx < 0) idx = Math.min(insertAt, synced.shapes.length - 1);
  return {
    ok: true,
    shape: idx >= 0 ? synced.shapes[idx] : null,
    done: synced.shapes.filter((_, k) => k !== idx),
    offsets: synced.offsets,
  };
}

/** Draft shape changes and their history belong to the current document and sketch session. */
export function useSketchDraftHistory({ doc, docNow, sketch, setSketch, sketchGeneration, autoScaleOnFirstDimension = true }: SketchDraftHistoryOptions) {
  const [coordinateFeedback, setCoordinateFeedback] = useState<CoordinateFeedback | null>(null);
  const [sketchIssue, setSketchIssue] = useState<{ reason: string; classification?: EditRefusalClassification; ellipse?: { doc: StudioDoc; draft: SketchState }; conflict?: { doc: StudioDoc; source: SketchShape; ids: readonly string[] } } | null>(null);
  const setSketchError = useCallback((reason: string | null, classification?: EditRefusalClassification) =>
    setSketchIssue(reason ? { reason, ...(classification ? { classification } : {}) } : null), []);
  // The last shape handed to the sketch, ahead of React's batched re-render (rapid pointer events).
  const liveShape = useRef<SketchShape | null>(null);
  useEffect(() => {
    liveShape.current = sketch?.shape ?? null;
    queuedSketchHistory.current = null;
  }, [sketch]);
  /** Every profile edit (viewport or panel) is settled against its constraints before it is shown. */
  // A new shape keeps the current one beside it when that one is closed (one profile of several loops).
  const [sketchHistory] = useState(createDraftHistory);
  const [, setHistoryVersion] = useState(0);
  const shapePlacement = useRef<{ doc: StudioDoc; generation: number; kind: 'rectangle' | 'circle' | 'slot' | 'polygon'; before: ReturnType<typeof draftHistoryState> } | null>(null);
  const queuedSketchHistory = useRef<{ doc: StudioDoc; generation: number; draft: SketchState } | null>(null);
  const renderedSketch = useRef({ draft: sketch, generation: sketchGeneration.current });
  renderedSketch.current = { draft: sketch, generation: sketchGeneration.current };
  const constructRef = useRef(false); constructRef.current = !!sketch?.construct;
  const updateShape = useCallback((shape: SketchShape | null, fresh = false, origin?: SketchEditOrigin, coordinate?: CoordinateIntent) => {
    if (origin === 'placement-cancel') {
      const draftDoc = docNow.current;
      const generation = sketchGeneration.current;
      const queued = queuedSketchHistory.current;
      const rendered = renderedSketch.current;
      const draft = queued?.doc === draftDoc && queued.generation === generation
        ? queued.draft
        : rendered.generation === generation
          ? rendered.draft
          : null;
      const placement = shapePlacement.current;
      shapePlacement.current = null;
      if (draft && placement && placement.doc === draftDoc) {
        const restored = restoreDraftHistory(draft, placement.before);
        liveShape.current = restored.shape;
        setSketchError(null);
        setSketch(restored);
        queuedSketchHistory.current = { doc: draftDoc, generation: sketchGeneration.current, draft: restored };
      } else if (draft) {
        const cleared = { ...draft, shape: null, editDim: null };
        liveShape.current = null;
        setSketchError(null);
        setSketch(cleared);
        queuedSketchHistory.current = { doc: draftDoc, generation: sketchGeneration.current, draft: cleared };
      } else {
        liveShape.current = null;
      }
      return;
    }
    const placementEvent = origin === 'rectangle-start' || origin === 'rectangle-preview' || origin === 'rectangle-finish'
      || origin === 'circle-start' || origin === 'circle-preview' || origin === 'circle-finish'
      || origin === 'slot-start' || origin === 'slot-preview' || origin === 'slot-finish'
      || origin === 'arc-start' || origin === 'arc-preview' || origin === 'arc-finish';
    const placementFinished = origin === 'rectangle-finish' || origin === 'circle-finish' || origin === 'slot-finish' || origin === 'arc-finish';
    // Inline dimension commits on Rectangle / Slot pass `(nextShape, true)` without `origin`; treat them as
    // in-place panel edits so `draftHistory` records Undo/Redo instead of duplicating `prev` into `done` (#1784).
    const prev = liveShape.current;
    const inlineDimShapeEdit = Boolean(
      fresh && !origin && prev && shape && prev.kind === shape.kind
      && (shape.kind === 'rectangle' || shape.kind === 'slot')
      && shape.dimHints,
    );
    const fromPanel = inlineDimShapeEdit || origin === 'open-spline-fit-point' || origin === 'panel' || origin === 'open-line-length' || origin === 'open-arc-radius';
    // (An open line or arc stays too: pieces meeting end to end join, and close into an outline.)
    const keep = fresh && !inlineDimShapeEdit && prev && (shapeNode(prev, docNow.current.parameters) || prev.construction || prev.kind === 'bezier' || prev.kind === 'equation-curve' || prev.kind === 'text' || (prev.kind === 'polygon' && !prev.closed && !prev.pending && prev.points.length >= 2)) ? prev : null;
    if (origin === 'open-line-length') {
      const rendered = renderedSketch.current;
      if (fresh || !rendered.draft || rendered.generation !== sketchGeneration.current || rendered.draft?.shape !== prev
        || rendered.draft.association || rendered.draft.band || rendered.draft.anchor?.face?.linkSource
        || !(isOpenLineLengthChange(prev, shape) || canEditOpenPolylineTerminalDraft(rendered.draft) && isOpenPolylineTerminalLengthChange(prev, shape))) return;
    }
    if (origin === 'open-arc-radius') {
      const rendered = renderedSketch.current;
      if (fresh || !rendered.draft || rendered.generation !== sketchGeneration.current || rendered.draft.shape !== prev
        || !canRecordOpenArcRadiusDraft(rendered.draft) || !isOpenArcRadiusChange(prev, shape)) return;
    }
    if (origin === 'open-spline-fit-point') {
      const rendered = renderedSketch.current;
      if (fresh || !rendered.draft || rendered.generation !== sketchGeneration.current || rendered.draft.shape !== prev
        || !canRecordOpenSplineFitPointDraft(rendered.draft) || !isOpenSplineFitPointChange(prev, shape)) return;
    }
    if (!placementEvent) shapePlacement.current = null;
    // A new shape is construction while the mode is on; the one being drawn stays what it began as.
    // A Bézier curve with no usable curve is refused (the reason shows in the panel), and is never construction: it stays the curve it is (D354).
    // An ellipse the model cannot build (no narrower than 1 : 5, within the kernel's range) is refused with the reason and the sketch stays.
    if (shape?.kind === 'polygon' && shape.ellipse) { const why = ellipseError(shape.ellipse); if (why) { setSketchError(why); return; } }
    if (shape?.kind === 'bezier') { const b = bezierEdit(shape); if ('error' in b) { setSketchError(b.error); return; } shape = b.shape; }
    else if (shape?.kind === 'equation-curve') {
      const c = !prev || fresh ? constructRef.current : !!prev.construction;
      const marked = c ? { ...shape, construction: true as const } : shape.construction ? (({ construction: _c, ...rest }) => rest as SketchShape)(shape) : shape;
      const eq = equationCurveEdit(marked as Extract<SketchShape, { kind: 'equation-curve' }>, docNow.current.parameters);
      if ('error' in eq) { setSketchError(eq.error); return; }
      shape = eq.shape;
    } else if (shape) { const c = !prev || fresh ? constructRef.current : !!prev.construction; shape = c ? { ...shape, construction: true } : shape.construction ? (({ construction: _c, ...rest }) => rest as SketchShape)(shape) : shape; }
    const preScaled = shape && !keep && !fresh && autoScaleOnFirstDimension ? autoScalePendingFirstDimension(prev, shape) : shape;
    const r = settleShape(preScaled, keep ? null : prev); liveShape.current = r.shape;
    const coordinateReason = fromPanel && renderedSketch.current.draft?.shape === prev
      && renderedSketch.current.generation === sketchGeneration.current ? coordinateMessage(coordinate, prev, r.shape, r.error) : null;
    setCoordinateFeedback(coordinateReason && r.shape ? { doc: docNow.current, shape: r.shape,
      generation: sketchGeneration.current + 1, message: coordinateReason } : null);
    const resizedRectangle = prev?.kind === 'rectangle' && r.shape?.kind === 'rectangle'
      && !!shapeNode(prev) && !!shapeNode(r.shape)
      && (prev.a[0] !== r.shape.a[0] || prev.a[1] !== r.shape.a[1] || prev.b[0] !== r.shape.b[0] || prev.b[1] !== r.shape.b[1]);
    const changedCircle = prev?.kind === 'circle' && r.shape?.kind === 'circle'
      && (prev.r !== r.shape.r || prev.c[0] !== r.shape.c[0] || prev.c[1] !== r.shape.c[1]);
    const bezier = r.shape?.kind === 'bezier' ? r.shape : null;
    const changedSlot = prev?.kind === 'slot' && r.shape?.kind === 'slot'
      && !!shapeNode(prev) && !!shapeNode(r.shape)
      && (prev.r !== r.shape.r || prev.a[0] !== r.shape.a[0] || prev.a[1] !== r.shape.a[1]
        || prev.b[0] !== r.shape.b[0] || prev.b[1] !== r.shape.b[1]);
    const changedBezier = fromPanel && prev?.kind === 'bezier' && bezier && prev.poles.length === bezier.poles.length
      && prev.poles.some(([x, y], i) => x !== bezier.poles[i][0] || y !== bezier.poles[i][1]);
    const changedEquation = fromPanel && r.shape?.kind === 'equation-curve'
      && (prev?.kind !== 'equation-curve' || JSON.stringify(prev) !== JSON.stringify(r.shape));
    const changedText = fromPanel && r.shape?.kind === 'text'
      && (prev?.kind !== 'text' || JSON.stringify(prev) !== JSON.stringify(r.shape));
    const draftDoc = docNow.current, generation = sketchGeneration.current;
    const queued = queuedSketchHistory.current, rendered = renderedSketch.current;
    const draft = queued?.doc === draftDoc && queued.generation === generation ? queued.draft
      : rendered.generation === generation ? rendered.draft : null;
    // Rectangle/Circle/Slot placements and an Arc endpoint-to-bend span each form one step.
    // Capture the complete draft before parking its previous outline; only the final click
    // commits history, even when its coordinates equal the last pointer preview.
    if (origin === 'rectangle-start' || origin === 'circle-start' || origin === 'slot-start' || origin === 'arc-start') shapePlacement.current = draft
      ? { doc: draftDoc, generation, kind: origin === 'arc-start' ? 'polygon' : origin === 'slot-start' ? 'slot' : origin === 'circle-start' ? 'circle' : 'rectangle', before: draftHistoryState(draftDoc, draft, prev) } : null;
    const placement = shapePlacement.current;
    const placementMatches = Boolean(
      placement && placement.doc === draftDoc && placement.kind === r.shape?.kind
      && (placement.generation === generation || draft?.shape === prev),
    );
    if (placementEvent && draft && placement && placementMatches) {
      const next = { ...detachSketchLink(draft), editDim: null, shape: r.shape,
        ...(keep ? { done: joinOpen(draftShapeOrder({ ...draft, shape: keep })), activeOutlineIndex: undefined } : {}) };
      // Draft history also records a degenerate two-click rectangle. Geometry validation
      // belongs to Finish; silently skipping this state would break the earlier Undo chain.
      if (placementFinished) {
        sketchHistory.push(placement.before, draftHistoryState(draftDoc, next));
        setHistoryVersion(v => v + 1);
      }
      setSketch(next);
      queuedSketchHistory.current = { doc: draftDoc, generation: sketchGeneration.current, draft: next };
      shapePlacement.current = placementFinished ? null : { ...placement, generation: sketchGeneration.current };
      setSketchError(r.error, r.classification);
      return;
    }
    shapePlacement.current = null;
    const recordEdit = !keep && ((isSettled(prev) && isSettled(r.shape)) || resizedRectangle || changedCircle || changedSlot || changedBezier || changedEquation || changedText);
    const geometryChanged = prev !== r.shape && JSON.stringify(prev) !== JSON.stringify(r.shape);
    const panelShapeEdit = fromPanel && !keep && (resizedRectangle || changedCircle || changedSlot || changedBezier || changedEquation || changedText);
    const confirmedPlacement = origin === 'open-spline-fit-point' || origin === 'open-arc-radius' || origin === 'open-line-length' || origin === 'line-point' || origin === 'spline-point' || origin === 'chord-circle' || origin === 'ellipse-finish' || origin === 'centre-arc-finish' || origin === 'text-anchor';
    if (draft && (confirmedPlacement || panelShapeEdit || changedEquation || changedText || (recordEdit && (draft.association || draft.associationDetached || draft.offsets?.length || draft.patterns?.length || getSketchDerivedOps(draft).length > 0))) && (geometryChanged || keep)) {
      const nextDone = keep ? joinOpen(draftShapeOrder({ ...draft, shape: keep })) : draft.done;
      const nextActiveIndex = keep ? undefined : draft.activeOutlineIndex;
      const synced = syncActiveDraftOffsets(draft, r.shape, nextDone, nextActiveIndex, draftDoc.parameters);
      if (!synced.ok) {
        setSketchError(synced.error, 'invalid');
        return;
      }
      const next = syncSketchAssociativePatterns(syncSketchDerivedOps({
        ...detachSketchLink(draft),
        editDim: null,
        shape: synced.shape,
        done: synced.done,
        activeOutlineIndex: nextActiveIndex,
        offsets: synced.offsets,
      }, draft));
      sketchHistory.push(draftHistoryState(draftDoc, draft, prev), draftHistoryState(draftDoc, next));
      setSketch(next);
      queuedSketchHistory.current = { doc: draftDoc, generation: sketchGeneration.current, draft: next };
      setHistoryVersion(v => v + 1);
      setSketchError(r.error, r.classification);
      return;
    }
    if (recordEdit && prev && r.shape) {
      sketchHistory.push(outlineHistoryState(prev), outlineHistoryState(r.shape));
      setHistoryVersion(v => v + 1);
    }
    setSketchError(r.error, r.classification);
    setSketch(s => {
      if (!s) return s;
      const changed = keep || JSON.stringify(s.shape) !== JSON.stringify(r.shape);
      const nextDone = keep ? joinOpen(draftShapeOrder({ ...s, shape: keep })) : s.done;
      const nextActiveIndex = keep ? undefined : s.activeOutlineIndex;
      const synced = changed ? syncActiveDraftOffsets(s, r.shape, nextDone, nextActiveIndex, docNow.current.parameters) : null;
      const baseNext: SketchState = {
        ...(changed ? { ...detachSketchLink(s), editDim: null } : s),
        shape: synced?.ok ? synced.shape : r.shape,
        ...(synced?.ok ? { done: synced.done, offsets: synced.offsets } : keep ? { done: nextDone } : {}),
        ...(keep ? { activeOutlineIndex: undefined } : {}),
      };
      return changed ? syncSketchAssociativePatterns(syncSketchDerivedOps(baseNext, s)) : baseNext;
    });
  }, [docNow, setSketchError, setSketch, sketchGeneration, sketchHistory]);
  useEffect(() => { if (!sketch) { setSketchError(null); sketchHistory.clear(); queuedSketchHistory.current = null; shapePlacement.current = null; setHistoryVersion(v => v + 1); } }, [sketch, sketchHistory, setSketchError]);

  const recordSketchDraft = (before: SketchState, after: SketchState) => {
    sketchHistory.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
    liveShape.current = after.shape;
    queuedSketchHistory.current = { doc, generation: sketchGeneration.current, draft: after };
    setHistoryVersion(v => v + 1);
  };
  const setActiveOutline = (next: SketchState) => {
    liveShape.current = next.shape;
    setSketchError(null);
    setSketch(next);
  };
  const baseHistoryAvail = sketch ? sketchHistory.available(draftHistoryState(doc, sketch)) : null;
  const placementActiveForUndo = Boolean(
    sketch && shapePlacement.current?.doc === doc && shapePlacement.current.generation === sketchGeneration.current,
  );
  const sketchHistoryAvailable = baseHistoryAvail
    ? { undo: baseHistoryAvail.undo || placementActiveForUndo, redo: baseHistoryAvail.redo }
    : null;
  const sketchHistoryGeneration = sketchGeneration.current;
  const replaySketchHistory = (forward: boolean, beforeReplay: () => void, frameRestoredPlane: (plane: SketchState['plane']) => void) => {
    if (!sketch || docNow.current !== doc) return;
    const queued = queuedSketchHistory.current, generation = sketchGeneration.current;
    // Consecutive history keys may arrive before React renders the preceding full draft.
    const pending = queued?.doc === doc && queued.generation === generation ? queued.draft : null;
    const draft = pending ?? (generation === sketchHistoryGeneration ? sketch : null);
    if (!draft) return;
    // Undo during an uncommitted corner/centre/slot/arc placement cancels that in-progress shape cleanly
    // without touching earlier completed history steps (#468). Redo stays ignored mid-placement.
    if (shapePlacement.current?.doc === doc && shapePlacement.current.generation === generation) {
      if (forward) return;
      const before = shapePlacement.current.before;
      shapePlacement.current = null;
      beforeReplay();
      const restored = finalizeSketchReplayState(draft, restoreDraftHistory(draft, before), false);
      if (restored.plane !== draft.plane) frameRestoredPlane(restored.plane);
      liveShape.current = restored.shape;
      setSketchError(null);
      setSketch(restored);
      queuedSketchHistory.current = { doc, generation: sketchGeneration.current, draft: restored };
      setHistoryVersion(v => v + 1);
      return;
    }
    beforeReplay();
    const current = draftHistoryState(doc, draft, pending ? pending.shape : liveShape.current);
    const step = forward ? sketchHistory.redo(current) : sketchHistory.undo(current);
    if (!step) {
      setHistoryVersion(v => v + 1);
      return;
    }
    const next = finalizeSketchReplayState(draft, restoreDraftHistory(draft, step), forward);
    if (next.plane !== draft.plane) frameRestoredPlane(next.plane);
    liveShape.current = next.shape;
    setSketchError(null);
    setSketch(next);
    queuedSketchHistory.current = { doc, generation: sketchGeneration.current, draft: next };
    setHistoryVersion(v => v + 1);
  };

  return { coordinateFeedback, sketchIssue, setSketchIssue, setSketchError, liveShape, renderedSketch,
    updateShape, recordSketchDraft, setActiveOutline, sketchHistoryAvailable, replaySketchHistory };
}
