import { useCallback, useEffect, useMemo, useState } from 'react';
import type { P2, SketchPick, SketchShape, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { collectActiveCanvasCornerHandles, computePenSmartGuides, getPenRubberBandPreview, getVisibleTangentHandles, isNativeParametricSketchShape, unifySketchVectorNetwork, type CanvasVectorNetwork, type CanvasVectorTool, type PenSmartGuide } from '../sketch/canvasVectorNetwork';
import { flattenSketchBooleanGroup } from '../sketch/vectorNetworkSketch';
import { activateSelectedShapeInSketch, getSketchShapes, hitTestSketchShape, snapPointToModelTargets, type ModelSnapTarget2D, type SmartAlignmentGuide } from '../sketch/sketch2dTransform';
import type { FloatingConstraintAction, ModifyInlinePillKind } from '../sketch/sketchToolDockModel';
import { applyAdaptiveConstraintWithConflictCheck, applyConstraintConflictAlternative, type AdaptiveConstraintId, type ConstraintConflictAlternative } from '../sketch/constraintContextBar';
import type { FilletSegmentHit } from '../sketch/sketchCornerFillet';
export interface UseCanvasVnGuidesAndConstraintsContext {
  sketch: SketchState;
  activeMode: CanvasVectorTool | null;
  spacePanActive: boolean;
  modelSnapTargets: readonly ModelSnapTarget2D[];
  onChangeSelectedShapes: (indices: readonly number[]) => void;
  onChangeMode: (next: CanvasVectorTool | null) => void;
  onSelectSketchTool: (tool: SketchTool) => void;
  onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean; }) => void;
  onNotify: ((title: string, hint?: string) => void) | undefined;
  width: number;
  height: number;
  unproject: (clientX: number, clientY: number) => P2 | null;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  network: CanvasVectorNetwork;
  setNetwork: import("react").Dispatch<import("react").SetStateAction<CanvasVectorNetwork>>;
  hoverWorld: P2 | null;
  suppressGuides: boolean;
  setFilletFirstSegment: import("react").Dispatch<import("react").SetStateAction<FilletSegmentHit | null>>;
  setPendingConstraintId: import("react").Dispatch<import("react").SetStateAction<AdaptiveConstraintId | null>>;
  handleChangeActiveModifyPill: (next: ModifyInlinePillKind) => void;
  isDragging: boolean;
  setIsDragging: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  altHeld: boolean;
  pathEditTarget: number | null;
  setPathEditTarget: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  setContextMenu: import("react").Dispatch<import("react").SetStateAction<{ readonly x: number; readonly y: number; } | null>>;
  svgRef: import("react").RefObject<SVGSVGElement | null>;
  networkRef: import("react").RefObject<CanvasVectorNetwork>;
  latestSketchRef: import("react").RefObject<SketchState>;
  dragStartSketchRef: import("react").RefObject<SketchState | null>;
  lastShapeDblAtRef: import("react").RefObject<number>;
  shapes: readonly SketchShape[];
  validSelectedIndices: number[];
  isSelectDirect: boolean;
  isPathEditing: boolean;
  pathEditCircle: ({ kind: "circle"; c: [number, number]; r: number; expressions?: Record<string, string>; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  pathEditSlot: ({ kind: "slot"; a: [number, number]; b: [number, number]; r: number; expressions?: { length?: string; width?: string; }; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  snapTolMm: number;
  pxPerMm: number;
  enterPathEditMode: (index: number) => void;
  exitPathEditMode: () => void;
}
export function useCanvasVnGuidesAndConstraints(ctx: UseCanvasVnGuidesAndConstraintsContext) {
  const { sketch, activeMode, spacePanActive, modelSnapTargets, onChangeSelectedShapes, onChangeMode, onSelectSketchTool, onUpdateSketch, onNotify, width, height, unproject, t, network, setNetwork, hoverWorld, suppressGuides, setFilletFirstSegment, setPendingConstraintId, handleChangeActiveModifyPill, isDragging, setIsDragging, altHeld, pathEditTarget, setPathEditTarget, setContextMenu, svgRef, networkRef, latestSketchRef, dragStartSketchRef, lastShapeDblAtRef, shapes, validSelectedIndices, isSelectDirect, isPathEditing, pathEditCircle, pathEditSlot, snapTolMm, pxPerMm, enterPathEditMode, exitPathEditMode } = ctx;
  const isPathEditNative =
    isPathEditing &&
    pathEditTarget !== null &&
    Boolean(pathEditCircle || pathEditSlot || isNativeParametricSketchShape(shapes[pathEditTarget]));

  // Compute cyan corner-radius dots ONLY for the exact live pathEditTarget shape (NEVER orphan/stale dots — #340)
  // Pass uniform screen-space ~14px inset so handles sit at consistent visual depth regardless of zoom (Wave 62B).
  const preferredCornerInsetMm = 14 / Math.max(pxPerMm, 0.25);
  const cornerData = useMemo(
    () =>
      isPathEditing && pathEditTarget !== null && !isPathEditNative
        ? collectActiveCanvasCornerHandles(sketch, undefined, pathEditTarget, preferredCornerInsetMm)
        : null,
    [isPathEditNative, isPathEditing, pathEditTarget, preferredCornerInsetMm, sketch],
  );

  // Strictly scope Path Edit Mode's rendered segments, vertices & tangent handles to pathEditTarget (#111 / #346 P1-REMNANT-1)
  const pathEditVisibleSegments = useMemo(() => {
    if (!isPathEditing || pathEditTarget === null) return network.segments;
    if (isPathEditNative) return [];
    const scoped = network.segments.filter(
      seg => seg.sourceShapeIndex === undefined || seg.sourceShapeIndex === pathEditTarget,
    );
    return scoped;
  }, [isPathEditNative, isPathEditing, network.segments, pathEditTarget]);

  const pathEditVisibleVertices = useMemo(() => {
    if (!isPathEditing || pathEditTarget === null) return network.vertices;
    if (isPathEditNative) return [];
    const segVertIds = new Set<string>();
    for (const seg of pathEditVisibleSegments) {
      segVertIds.add(seg.startVertexId);
      segVertIds.add(seg.endVertexId);
    }
    return network.vertices.filter(
      v => segVertIds.has(v.id) || v.sourceShapeIndex === pathEditTarget,
    );
  }, [isPathEditNative, isPathEditing, network.vertices, pathEditTarget, pathEditVisibleSegments]);

  const tangentHandles = useMemo(() => {
    const all = getVisibleTangentHandles(network);
    if (!isPathEditing || pathEditTarget === null) return all;
    if (isPathEditNative) return [];
    const segIds = new Set(pathEditVisibleSegments.map(s => s.id));
    return all.filter(h => segIds.has(h.segmentId));
  }, [isPathEditNative, isPathEditing, network, pathEditTarget, pathEditVisibleSegments]);

  const effectiveSuppressSnap = suppressGuides || altHeld;

  // Smart Alignment & Tangent Inference Guides + Projected 3D Model Snaps (#95, #97, #149)
  const smartGuidesResult = useMemo(() => {
    if (!hoverWorld || isDragging || (activeMode !== 'pen' && activeMode !== 'select')) {
      return {
        snappedPoint: hoverWorld,
        guides: [] as readonly PenSmartGuide[],
        modelGuides: [] as readonly SmartAlignmentGuide[],
        lockedPoints: [] as readonly ModelSnapTarget2D[],
      };
    }
    const activeId = activeMode === 'pen' ? network.activeVertexId : null;
    const modelSnap =
      activeMode === 'pen'
        ? snapPointToModelTargets(hoverWorld, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, effectiveSuppressSnap)
        : { point: hoverWorld, snapped: false, guides: [] as readonly SmartAlignmentGuide[], lockedPoints: [] as readonly ModelSnapTarget2D[] };
    const res = computePenSmartGuides(network, modelSnap.point, activeId, snapTolMm * 0.6, effectiveSuppressSnap);
    // Direct 3D point magnet takes precedence over loose 2D axis inference
    const hasDirectModelMagnet = modelSnap.lockedPoints.length > 0 && modelSnap.guides.length >= 2;
    return {
      snappedPoint: hasDirectModelMagnet ? modelSnap.point : res.snappedPoint,
      guides: hasDirectModelMagnet ? [] : res.guides,
      modelGuides: modelSnap.guides,
      lockedPoints: modelSnap.lockedPoints,
    };
  }, [activeMode, effectiveSuppressSnap, hoverWorld, isDragging, modelSnapTargets, network, snapTolMm]);

  const penPreview = useMemo(
    () => (activeMode === 'pen' && !isDragging
      ? getPenRubberBandPreview(network, smartGuidesResult.snappedPoint ?? hoverWorld, snapTolMm)
      : null),
    [activeMode, hoverWorld, isDragging, network, smartGuidesResult.snappedPoint, snapTolMm],
  );

  const closedShapeIndices = useMemo(() => {
    const allShapes = getSketchShapes(sketch);
    const indices: number[] = [];
    allShapes.forEach((sh, idx) => {
      if (sh.construction) return;
      if (
        sh.kind === 'rectangle' ||
        sh.kind === 'circle' ||
        sh.kind === 'slot' ||
        (sh.kind === 'polygon' &&
          sh.closed &&
          (sh.points.length >= 3 ||
            (sh.points.length === 2 &&
              (Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-6)) ||
                Boolean(sh.beziers?.some(Boolean))))))
      ) {
        indices.push(idx);
      }
    });
    return indices;
  }, [sketch]);

  const handleFlatten = useCallback(() => {
    if (closedShapeIndices.length < 2) return;
    const res = flattenSketchBooleanGroup(sketch, {
      id: `canvas-vn-flatten-${closedShapeIndices.join('-')}`,
      op: 'union',
      sourceIndices: closedShapeIndices,
      active: true,
    }, { preserveSourcesAsConstruction: true });
    if (!res.ok) {
      onNotify?.('Flatten unavailable', res.reason);
      return;
    }
    onUpdateSketch(() => res.next);
    const unified = unifySketchVectorNetwork(res.next);
    networkRef.current = unified.network;
    setNetwork(unified.network);
    onNotify?.(
      'Flattened to Vector Network',
      `${res.flattenedCount} clean contour${res.flattenedCount === 1 ? '' : 's'} (0 mm² slivers removed)`,
    );
  }, [closedShapeIndices, onNotify, onUpdateSketch, sketch]);

  const [constraintConflict, setConstraintConflict] = useState<{
    readonly reason: string;
    readonly conflictIds: readonly string[];
    readonly conflictLabels: readonly string[];
    readonly alternative: ConstraintConflictAlternative;
  } | null>(null);

  useEffect(() => {
    setConstraintConflict(null);
  }, [sketch.picked]);

  const adaptiveSelectionContext = useMemo(() => ({
    selectedShapeIndices: validSelectedIndices,
    isPathEditing,
    pathEditShapeIndex: pathEditTarget,
    pathEditVertexCount: network.selectedVertexIds.length,
    pathEditSegmentCount: network.selectedSegmentIds.length,
  }), [isPathEditing, network.selectedSegmentIds.length, network.selectedVertexIds.length, pathEditTarget, validSelectedIndices]);

  const handleApplyAdaptiveConstraint = useCallback(
    (
      constraintId: AdaptiveConstraintId,
      overrideSelectedIndices?: readonly number[],
      overridePicked?: readonly SketchPick[],
    ) => {
      const ctx = overrideSelectedIndices
        ? { ...adaptiveSelectionContext, selectedShapeIndices: overrideSelectedIndices }
        : adaptiveSelectionContext;
      const targetSketch = overridePicked ? { ...sketch, picked: [...overridePicked] } : sketch;
      const res = applyAdaptiveConstraintWithConflictCheck(targetSketch, constraintId, ctx);
      if (!res.ok) {
        setConstraintConflict({
          reason: res.reason,
          conflictIds: res.conflictIds,
          conflictLabels: res.conflictLabels,
          alternative: res.alternative,
        });
        onNotify?.(t('sketch.constraint.conflictTitle'), res.reason);
        return;
      }
      setConstraintConflict(null);
      setPendingConstraintId(null);
      const nextSketch = { ...res.next, picked: [] };
      latestSketchRef.current = nextSketch;
      onUpdateSketch(() => nextSketch);
      // Immediately resync vector network overlay handles after GCS constraint solve (#1785).
      const syncedNet = unifySketchVectorNetwork(nextSketch).network;
      networkRef.current = syncedNet;
      setNetwork(syncedNet);
      const constraintName = t(`sketch.constraint.${constraintId}` as Parameters<typeof t>[0]);
      onNotify?.(t('sketch.constraint.appliedTitle', { name: constraintName }), res.summary);
    },
    [adaptiveSelectionContext, networkRef, onNotify, onUpdateSketch, setNetwork, sketch, t],
  );

  const handleArmConstraintTool = useCallback(
    (constraintId: AdaptiveConstraintId) => {
      setPathEditTarget(null);
      handleChangeActiveModifyPill(null);
      setFilletFirstSegment(null);
      setConstraintConflict(null);
      onSelectSketchTool('select');
      onChangeMode('select');
      setPendingConstraintId(constraintId);
      const constraintName = t(`sketch.constraint.${constraintId}` as Parameters<typeof t>[0]);
      onNotify?.(t('sketch.constraints.menuTitle'), t('sketch.constraints.selectPrompt', { name: constraintName }));
    },
    [handleChangeActiveModifyPill, onChangeMode, onNotify, onSelectSketchTool, t],
  );

  const handleApplyConstraintAlternative = useCallback(
    (alternative: ConstraintConflictAlternative) => {
      const res = applyConstraintConflictAlternative(sketch, alternative);
      if (!res.ok) {
        onNotify?.(t('sketch.constraint.conflictTitle'), res.reason);
        return;
      }
      setConstraintConflict(null);
      latestSketchRef.current = res.next;
      onUpdateSketch(() => res.next);
      onNotify?.(t(alternative.labelKey), res.summary);
    },
    [onNotify, onUpdateSketch, sketch, t],
  );

  const handleApplyFloatingConstraint = useCallback(
    (action: FloatingConstraintAction) => {
      handleApplyAdaptiveConstraint(action.id as AdaptiveConstraintId);
    },
    [handleApplyAdaptiveConstraint],
  );

  const beginCapture = (event: React.PointerEvent<Element>) => {
    dragStartSketchRef.current = latestSketchRef.current;
    setIsDragging(true);
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* synthetic test events may lack active pointerId */
    }
  };

  const openSketchContextMenu = useCallback(
    (clientX: number, clientY: number) => {
      const pt = unproject(clientX, clientY);
      if (pt) {
        const hitIdx = hitTestSketchShape(shapes, pt, snapTolMm * 0.75, validSelectedIndices);
        if (hitIdx !== null && !validSelectedIndices.includes(hitIdx)) {
          onChangeSelectedShapes([hitIdx]);
          onUpdateSketch(prev => {
            if (!prev) return prev;
            const synced = activateSelectedShapeInSketch(prev, hitIdx);
            latestSketchRef.current = synced;
            return synced;
          }, { transient: true });
        }
      }
      const rect = svgRef.current?.getBoundingClientRect();
      const rawX = rect ? clientX - rect.left : clientX;
      const rawY = rect ? clientY - rect.top : clientY;
      const clampedX = Math.max(8, Math.min(Math.max(8, width - 212), rawX));
      const clampedY = Math.max(56, Math.min(Math.max(56, height - 268), rawY));
      setContextMenu({ x: clampedX, y: clampedY });
    },
    [height, onChangeSelectedShapes, onUpdateSketch, shapes, snapTolMm, unproject, validSelectedIndices, width],
  );

  const handleSvgDoubleClick = useCallback(
    (event: React.MouseEvent<SVGSVGElement>) => {
      if (spacePanActive || !isSelectDirect) return;
      if (performance.now() - lastShapeDblAtRef.current < 400) return;
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;
      const hitIdx = hitTestSketchShape(shapes, pt, snapTolMm * 0.75, validSelectedIndices);
      if (hitIdx !== null) {
        event.preventDefault();
        event.stopPropagation();
        lastShapeDblAtRef.current = performance.now();
        enterPathEditMode(hitIdx);
        return;
      }
      if (isPathEditing) {
        event.preventDefault();
        event.stopPropagation();
        exitPathEditMode();
      }
    },
    [enterPathEditMode, exitPathEditMode, isPathEditing, isSelectDirect, shapes, snapTolMm, spacePanActive, unproject, validSelectedIndices],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCanvasDblClick = (ev: Event) => {
      if (spacePanActive || sketch.tool !== 'select') return;
      if (performance.now() - lastShapeDblAtRef.current < 400) return;
      const detail = (ev as CustomEvent<{ clientX?: number; clientY?: number }>).detail;
      if (!detail || typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') return;
      const pt = unproject(detail.clientX, detail.clientY);
      if (!pt) return;
      const hitIdx = hitTestSketchShape(shapes, pt, snapTolMm * 0.75, validSelectedIndices);
      if (hitIdx !== null) {
        lastShapeDblAtRef.current = performance.now();
        enterPathEditMode(hitIdx);
      } else if (isPathEditing) {
        exitPathEditMode();
      }
    };
    window.addEventListener('barocss:sketch-canvas-dblclick', onCanvasDblClick);
    return () => window.removeEventListener('barocss:sketch-canvas-dblclick', onCanvasDblClick);
  }, [enterPathEditMode, exitPathEditMode, isPathEditing, lastShapeDblAtRef, shapes, sketch.tool, snapTolMm, spacePanActive, unproject, validSelectedIndices]);

  return { cornerData, pathEditVisibleSegments, pathEditVisibleVertices, tangentHandles, effectiveSuppressSnap, smartGuidesResult, penPreview, closedShapeIndices, handleFlatten, constraintConflict, setConstraintConflict, handleApplyAdaptiveConstraint, handleArmConstraintTool, handleApplyConstraintAlternative, handleApplyFloatingConstraint, beginCapture, openSketchContextMenu, handleSvgDoubleClick };
}
