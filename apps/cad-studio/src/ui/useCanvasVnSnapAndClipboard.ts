import { useCallback, useEffect, useMemo } from 'react';
import {
  copySketchEntities,
  pasteSketchEntities,
  type P2,
  type SketchClipboardPayload,
  type SketchMirrorRelation,
  type SketchShape,
  type SketchState,
  type SketchTool,
} from '@barocss/cad-model/sketch';
import { isNativeParametricSketchShape, mergeExportedNetworkIntoCanonicalOrder, penEndChain, unifySketchVectorNetwork, type CanvasBendFeedback, type CanvasVectorNetwork, type CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { activateSelectedShapeInSketch, applyShapesToSketch, duplicateStepRepeatShapes, flipSelectedShapes, getSketchShapes, toggleConstructionOnShapes, type SmartAlignmentGuide, type StepRepeatDelta } from '../sketch/sketch2dTransform';
import { syncAssociativeMirrorsOnShapes } from '../sketch/sketchPattern2d';
import { type DragState, type InlineDimEditorState } from './CanvasVectorNetworkOverlay';

const SKETCH_CLIPBOARD_STORAGE_KEY = 'barocss.sketch.clipboard.v1';
let sharedSketchClipboardMemory: SketchClipboardPayload | null = null;

export function readSharedSketchClipboard(): SketchClipboardPayload | null {
  if (sharedSketchClipboardMemory && sharedSketchClipboardMemory.shapes.length > 0) {
    return sharedSketchClipboardMemory;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(SKETCH_CLIPBOARD_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SketchClipboardPayload;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.shapes) && parsed.shapes.length > 0) {
          sharedSketchClipboardMemory = parsed;
          return parsed;
        }
      }
    }
  } catch {
    /* ignore storage errors in restricted environments */
  }
  return null;
}

export function writeSharedSketchClipboard(payload: SketchClipboardPayload | null): void {
  sharedSketchClipboardMemory = payload;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (payload && payload.shapes.length > 0) {
        sessionStorage.setItem(SKETCH_CLIPBOARD_STORAGE_KEY, JSON.stringify(payload));
      } else {
        sessionStorage.removeItem(SKETCH_CLIPBOARD_STORAGE_KEY);
      }
    }
  } catch {
    /* ignore storage errors */
  }
}

export interface UseCanvasVnSnapAndClipboardContext {
  sketch: SketchState;
  activeMode: CanvasVectorTool | null;
  onChangeSelectedShapes: (indices: readonly number[]) => void;
  onChangeMode: (next: CanvasVectorTool | null) => void;
  onSelectSketchTool: (tool: SketchTool) => void;
  onToggleConstruction: () => void;
  onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean; }) => void;
  onNotify: ((title: string, hint?: string) => void) | undefined;
  project: (pt: P2) => readonly [number, number];
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  setNetwork: import("react").Dispatch<import("react").SetStateAction<CanvasVectorNetwork>>;
  setHoverWorld: import("react").Dispatch<import("react").SetStateAction<P2 | null>>;
  setBendFeedback: import("react").Dispatch<import("react").SetStateAction<CanvasBendFeedback | null>>;
  setCornerReadout: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  inlineDim: InlineDimEditorState | null;
  setInlineDim: import("react").Dispatch<import("react").SetStateAction<InlineDimEditorState | null>>;
  setActiveRotationDeg: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  pathEditTarget: number | null;
  setPathEditTarget: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  setContextMenu: import("react").Dispatch<import("react").SetStateAction<{ readonly x: number; readonly y: number; } | null>>;
  setDragSnapGuides: import("react").Dispatch<import("react").SetStateAction<readonly SmartAlignmentGuide[]>>;
  networkRef: import("react").RefObject<CanvasVectorNetwork>;
  latestSketchRef: import("react").RefObject<SketchState>;
  dragStateRef: import("react").RefObject<DragState | null>;
  selfCommitRef: import("react").RefObject<boolean>;
  clipboardRef: import("react").RefObject<readonly SketchShape[]>;
  lastStepDeltaRef: import("react").RefObject<StepRepeatDelta | null>;
  mirrorRelationsRef?: import("react").RefObject<readonly SketchMirrorRelation[]>;
  shapes: readonly SketchShape[];
  validSelectedIndices: number[];
  isPathEditing: boolean;
}
export function useCanvasVnSnapAndClipboard(ctx: UseCanvasVnSnapAndClipboardContext) {
  const { sketch, activeMode, onChangeSelectedShapes, onChangeMode, onSelectSketchTool, onToggleConstruction, onUpdateSketch, onNotify, project, t, setNetwork, setHoverWorld, setBendFeedback, setCornerReadout, inlineDim, setInlineDim, setActiveRotationDeg, pathEditTarget, setPathEditTarget, setContextMenu, setDragSnapGuides, networkRef, latestSketchRef, dragStateRef, selfCommitRef, clipboardRef, lastStepDeltaRef, mirrorRelationsRef, shapes, validSelectedIndices, isPathEditing } = ctx;

  // Hydrate per-overlay clipboardRef from shared cross-sketch clipboard so ⌘V & Context Menu Paste work across sketches/planes!
  useEffect(() => {
    if (clipboardRef.current.length === 0) {
      const shared = readSharedSketchClipboard();
      if (shared && shared.shapes.length > 0) {
        clipboardRef.current = shared.shapes;
      }
    }
  }, [clipboardRef, sketch.plane]);

  // Camera-scale-aware snap tolerance (~14 CSS px in sketch-plane mm, min 2.5 mm for reliable loop welding)
  const { snapTolMm, pxPerMm } = useMemo(() => {
    const p0 = project([0, 0]);
    const p1 = project([10, 0]);
    const pxFor10Mm = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (!Number.isFinite(pxFor10Mm) || pxFor10Mm < 1e-3) return { snapTolMm: 3.0, pxPerMm: 3.33 };
    const mmPerPx = 10 / pxFor10Mm;
    return {
      snapTolMm: Math.max(2.5, Math.min(28, mmPerPx * 14)),
      pxPerMm: pxFor10Mm / 10,
    };
  }, [project]);

  useEffect(() => {
    if (selfCommitRef.current) {
      selfCommitRef.current = false;
      return;
    }
    const curDrag = dragStateRef.current;
    const isNetworkDirectDrag =
      curDrag !== null &&
      (curDrag.kind === 'pen-drag' ||
        curDrag.kind === 'tangent' ||
        curDrag.kind === 'vertex' ||
        curDrag.kind === 'segment-move' ||
        curDrag.kind === 'bend' ||
        curDrag.kind === 'cmd-segment' ||
        curDrag.kind === 'pencil-draw' ||
        curDrag.kind === 'regular-polygon-draw');
    if (!isNetworkDirectDrag) {
      const prevNet = networkRef.current;
      const unified = unifySketchVectorNetwork(sketch);
      let nextNet = unified.network;
      // Preserve active Pen chain endpoint if it still exists in the reconciled sketch;
      // if an external Undo removed the last vertex, clear activeVertexId so the canvas updates immediately.
      if (activeMode === 'pen' && prevNet.activeVertexId !== null) {
        const prevActive = prevNet.vertices.find(v => v.id === prevNet.activeVertexId);
        const matchedActive = prevActive
          ? nextNet.vertices.find(v => v.id === prevActive.id || Math.hypot(v.x - prevActive.x, v.y - prevActive.y) <= 0.05)
          : undefined;
        if (matchedActive) {
          nextNet = { ...nextNet, activeVertexId: matchedActive.id };
        }
      }
      // Preserve selected vertices & segments across React/sketch re-sync while in Path Edit Mode (#373)
      if (isPathEditing && (prevNet.selectedVertexIds.length > 0 || prevNet.selectedSegmentIds.length > 0)) {
        const mappedVertIds: string[] = [];
        for (const oldVid of prevNet.selectedVertexIds) {
          if (nextNet.vertices.some(v => v.id === oldVid)) {
            mappedVertIds.push(oldVid);
            continue;
          }
          const oldV = prevNet.vertices.find(v => v.id === oldVid);
          if (!oldV) continue;
          const match = nextNet.vertices.find(v => Math.hypot(v.x - oldV.x, v.y - oldV.y) <= 0.05);
          if (match) mappedVertIds.push(match.id);
        }
        const mappedSegIds: string[] = [];
        for (const oldSid of prevNet.selectedSegmentIds) {
          if (nextNet.segments.some(s => s.id === oldSid)) {
            mappedSegIds.push(oldSid);
            continue;
          }
          const oldS = prevNet.segments.find(s => s.id === oldSid);
          const oldA = oldS ? prevNet.vertices.find(v => v.id === oldS.startVertexId) : undefined;
          const oldB = oldS ? prevNet.vertices.find(v => v.id === oldS.endVertexId) : undefined;
          if (!oldA || !oldB) continue;
          const match = nextNet.segments.find(s => {
            const a = nextNet.vertices.find(v => v.id === s.startVertexId);
            const b = nextNet.vertices.find(v => v.id === s.endVertexId);
            if (!a || !b) return false;
            const fwd = Math.hypot(a.x - oldA.x, a.y - oldA.y) <= 0.05 && Math.hypot(b.x - oldB.x, b.y - oldB.y) <= 0.05;
            const rev = Math.hypot(a.x - oldB.x, a.y - oldB.y) <= 0.05 && Math.hypot(b.x - oldA.x, b.y - oldA.y) <= 0.05;
            return fwd || rev;
          });
          if (match) mappedSegIds.push(match.id);
        }
        if (mappedVertIds.length > 0 || mappedSegIds.length > 0) {
          nextNet = { ...nextNet, selectedVertexIds: mappedVertIds, selectedSegmentIds: mappedSegIds };
        }
      }
      networkRef.current = nextNet;
      setNetwork(nextNet);
      // External sketch updates (such as Undo/Redo) must invalidate stale hover/fillet/bend overlays (#1310)
      setHoverWorld(null);
      setBendFeedback(null);
      setCornerReadout(null);
    }
  }, [activeMode, isPathEditing, sketch]);

  // Clear Bend / Corner feedback & Pen rubberband immediately whenever switching tools/modes (#95, #113)
  useEffect(() => {
    setBendFeedback(null);
    setCornerReadout(null);
    if (activeMode !== 'pen' && (networkRef.current.activeVertexId !== null || networkRef.current.mirroredActiveVertexId != null)) {
      const ended = penEndChain(networkRef.current);
      networkRef.current = ended;
      setNetwork(ended);
      setHoverWorld(null);
    }
    if (activeMode === null) {
      setHoverWorld(null);
    }
  }, [activeMode, sketch.tool]);

  // Clear all transient edit remnants whenever selection clears or tool changes (#340)
  useEffect(() => {
    if (validSelectedIndices.length === 0 && !isPathEditing) {
      setBendFeedback(null);
      setCornerReadout(null);
      setDragSnapGuides([]);
      setActiveRotationDeg(null);
    }
  }, [isPathEditing, validSelectedIndices.length]);
  useEffect(() => {
    if (sketch.tool !== 'dimension' && inlineDim) {
      setInlineDim(null);
    }
  }, [inlineDim, sketch.tool]);

  const commitNetworkToSketch = useCallback(
    (nextNet: CanvasVectorNetwork, transient = false) => {
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const prevShapes = getSketchShapes(prev);
        // Preserve canonical shape index order across construction, native parametric, and network shapes (Wave 24 P0.1).
        const mergedOrdered = mergeExportedNetworkIntoCanonicalOrder(prevShapes, nextNet);
        if (mergedOrdered.length === 0) return prev;
        const isFreehandDrawMode = activeMode === 'pen' || activeMode === 'pencil' || activeMode === 'regular-polygon';
        const rawOrdered =
          isFreehandDrawMode && prev.construct && mergedOrdered.length > prevShapes.length
            ? mergedOrdered.map((sh, i) => (i >= prevShapes.length ? { ...sh, construction: true as const } : sh))
            : mergedOrdered;

        const rels = mirrorRelationsRef?.current ?? [];
        const synced = rels.length > 0 ? syncAssociativeMirrorsOnShapes(rawOrdered, rels) : null;
        if (synced && mirrorRelationsRef) {
          mirrorRelationsRef.current = synced.activeRelations;
        }
        const ordered = synced ? synced.shapes : rawOrdered;
        if (ordered.length === prevShapes.length && ordered.every((sh, i) => sh === prevShapes[i])) {
          return prev;
        }

        const prevActiveIdx =
          typeof prev.activeOutlineIndex === 'number' &&
          prev.activeOutlineIndex >= 0 &&
          prev.activeOutlineIndex < ordered.length
            ? prev.activeOutlineIndex
            : null;
        const targetIdx =
          pathEditTarget !== null &&
          pathEditTarget >= 0 &&
          pathEditTarget < ordered.length &&
          !isNativeParametricSketchShape(ordered[pathEditTarget])
            ? pathEditTarget
            : prevActiveIdx !== null
              ? prevActiveIdx
              : ordered.length - 1;
        const next = applyShapesToSketch(prev, ordered, targetIdx, { preserveRegions: true });
        if (next === prev) return prev;
        // Only mark selfCommit when sketch actually mutates; setting it before a no-op return
        // leaves a stale flag that skips the next GCS constraint or Delete resync (#1785).
        selfCommitRef.current = true;
        latestSketchRef.current = next;
        return next;
      }, transient ? { transient: true } : undefined);
    },
    [activeMode, mirrorRelationsRef, onUpdateSketch, pathEditTarget],
  );

  const applyShapesUpdate = useCallback(
    (nextShapes: readonly SketchShape[], opts?: { readonly transient?: boolean; readonly activeIndex?: number }) => {
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const rels = mirrorRelationsRef?.current ?? [];
        const synced = rels.length > 0 ? syncAssociativeMirrorsOnShapes(nextShapes, rels) : null;
        if (synced && mirrorRelationsRef) {
          mirrorRelationsRef.current = synced.activeRelations;
        }
        const syncedShapes = synced ? synced.shapes : nextShapes;
        const next = applyShapesToSketch(prev, syncedShapes, opts?.activeIndex);
        latestSketchRef.current = next;
        return next;
      }, opts?.transient ? { transient: true } : undefined);
    },
    [mirrorRelationsRef, onUpdateSketch],
  );

  const enterPathEditMode = useCallback(
    (index: number) => {
      if (index < 0 || index >= shapes.length) return;
      const targetShape = shapes[index];
      if (activeMode !== 'select') {
        onSelectSketchTool('select');
        onChangeMode('select');
      }
      onChangeSelectedShapes([index]);
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const synced = activateSelectedShapeInSketch(prev, index);
        latestSketchRef.current = synced;
        return synced;
      }, { transient: true });
      setContextMenu(null);
      // Guard non-vertex parametric shapes from entering an empty 0-handle Path Edit Mode (#111 / #346 GAP 5I / #113 2.9 / #117 5/5 Text reliability)
      if (targetShape.kind === 'text') {
        setPathEditTarget(null);
        const focusTextInput = () => {
          const textInput = document.querySelector<HTMLInputElement>(
            'input[aria-label="Sketch text"], input[aria-label="Text"], input[placeholder*="text" i]',
          );
          if (textInput) {
            textInput.focus();
            textInput.select();
            return true;
          }
          return false;
        };
        if (!focusTextInput()) {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              if (!focusTextInput()) {
                window.setTimeout(() => {
                  if (!focusTextInput()) {
                    window.setTimeout(() => { focusTextInput(); }, 70);
                  }
                }, 35);
              }
            });
          } else {
            window.setTimeout(() => { focusTextInput(); }, 40);
          }
        }
        onNotify?.(t('sketch.pathEdit.editTextTitle'), t('sketch.pathEdit.editTextHint'));
        return;
      }
      if (targetShape.kind === 'equation-curve') {
        setPathEditTarget(null);
        onNotify?.(t('sketch.pathEdit.editEquationTitle'), t('sketch.pathEdit.editEquationHint'));
        return;
      }
      // Keep parametric Slot native on Path Edit entry so center A/B + cyan radius handles
      // and parametric Slot Inspector fields (Start X/Y, Length, Width, Angle) remain editable!
      setPathEditTarget(index);
    },
    [activeMode, applyShapesUpdate, onChangeMode, onChangeSelectedShapes, onNotify, onSelectSketchTool, onUpdateSketch, shapes, t],
  );

  const exitPathEditMode = useCallback(() => {
    setPathEditTarget(null);
    setBendFeedback(null);
    setCornerReadout(null);
    setContextMenu(null);
    if (networkRef.current.selectedVertexIds.length > 0 || networkRef.current.selectedSegmentIds.length > 0) {
      const cleared: CanvasVectorNetwork = {
        ...networkRef.current,
        selectedVertexIds: [],
        selectedSegmentIds: [],
      };
      networkRef.current = cleared;
      setNetwork(cleared);
    }
  }, []);

  const handleCopySelected = useCallback(() => {
    if (validSelectedIndices.length === 0) return;
    const payload = copySketchEntities(shapes, validSelectedIndices);
    clipboardRef.current = payload.shapes;
    writeSharedSketchClipboard(payload);
    onNotify?.(
      t('sketch.clipboard.copiedTitle', { count: payload.shapes.length }),
      t('sketch.clipboard.copiedHint'),
    );
  }, [clipboardRef, onNotify, shapes, t, validSelectedIndices]);

  const handlePasteClipboard = useCallback(() => {
    const shared = readSharedSketchClipboard();
    const payload: SketchClipboardPayload | null =
      shared && shared.shapes.length > 0
        ? shared
        : clipboardRef.current.length > 0
          ? copySketchEntities(clipboardRef.current)
          : null;
    if (!payload || payload.shapes.length === 0) return;
    clipboardRef.current = payload.shapes;
    const pastedRes = pasteSketchEntities(shapes, payload, { offset: [10, -10] });
    if (pastedRes.pastedIndices.length === 0) return;
    applyShapesUpdate(pastedRes.shapes, { activeIndex: pastedRes.pastedIndices[pastedRes.pastedIndices.length - 1] });
    onChangeSelectedShapes(pastedRes.pastedIndices);
    lastStepDeltaRef.current = { kind: 'move', dx: 10, dy: -10 };
    onNotify?.(
      t('sketch.clipboard.pastedTitle', { count: pastedRes.pastedIndices.length }),
      t('sketch.clipboard.pastedHint'),
    );
  }, [applyShapesUpdate, clipboardRef, lastStepDeltaRef, onChangeSelectedShapes, onNotify, shapes, t]);

  const handleDuplicateSelected = useCallback(() => {
    if (validSelectedIndices.length === 0) return;
    const dup = duplicateStepRepeatShapes(shapes, validSelectedIndices, lastStepDeltaRef.current);
    applyShapesUpdate(dup.shapes, { activeIndex: dup.newIndices[dup.newIndices.length - 1] });
    onChangeSelectedShapes(dup.newIndices);
    onNotify?.(
      t('sketch.clipboard.duplicatedTitle', { count: dup.newIndices.length }),
      lastStepDeltaRef.current ? t('sketch.clipboard.stepRepeatHint') : t('sketch.clipboard.pastedHint'),
    );
  }, [applyShapesUpdate, lastStepDeltaRef, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices]);

  const handleFlipSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      if (validSelectedIndices.length === 0) return;
      const flipped = flipSelectedShapes(shapes, validSelectedIndices, axis);
      applyShapesUpdate(flipped);
      onNotify?.(axis === 'horizontal' ? t('sketch.modify.pill.flipH') : t('sketch.modify.pill.flipV'));
    },
    [applyShapesUpdate, onNotify, shapes, t, validSelectedIndices],
  );

  const handleToggleSelectedConstruction = useCallback(() => {
    const isDrawTool = sketch.tool !== 'select' && sketch.tool !== 'dimension';
    if (isDrawTool || activeMode === 'pen' || activeMode === 'pencil' || activeMode === 'regular-polygon' || validSelectedIndices.length === 0) {
      onToggleConstruction();
      return;
    }
    const { shapes: toggled, markedConstruction } = toggleConstructionOnShapes(shapes, validSelectedIndices);
    applyShapesUpdate(toggled, { activeIndex: validSelectedIndices[validSelectedIndices.length - 1] });
    onNotify?.(
      markedConstruction
        ? t('sketch.modify.toast.constructionOn')
        : t('sketch.modify.toast.constructionOff'),
    );
  }, [activeMode, applyShapesUpdate, onNotify, onToggleConstruction, shapes, sketch.tool, t, validSelectedIndices]);

  return { snapTolMm, pxPerMm, commitNetworkToSketch, applyShapesUpdate, enterPathEditMode, exitPathEditMode, handleCopySelected, handlePasteClipboard, handleDuplicateSelected, handleFlipSelected, handleToggleSelectedConstruction };
}
