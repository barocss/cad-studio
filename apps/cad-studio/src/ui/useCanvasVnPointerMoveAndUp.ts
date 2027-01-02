import { useCallback, useEffect, useMemo } from 'react';
import { localizeInlineDimensionError } from '../app/inlineDimensionHelper';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { P2, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { ELLIPSE_MIN_RATIO, ellipseError, normalAngle, reellipse } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError } from '@barocss/cad-model/sketch/spline';
import { applyCanvasDirectBend, applyInlineArcRadiusDimension, applyInlineSegmentDimension, commitCornerRadiusDrag, computeDeadzonedVertexDragTarget, computePenSmartGuides, dragBezierTangentHandle, moveVectorNetworkVertex, parseInlineDimensionFormula, penDragHandleOnPlacedVertex, resolveCmdSegmentGesture, resolveCornerDragTargetIndices, translateVectorNetworkSegments, type CanvasBendFeedback, type CanvasVectorNetwork, type CanvasVectorTool, type PenSmartGuide, type SymmetryAxis } from '../sketch/canvasVectorNetwork';
import { applyInlineArcRadiusDimensionToShapes, applyInlineSegmentDimensionToShapes } from '../sketch/inlineSegmentDimension';
import { findExactClosestPointOnSegment, findMidPathInsertTarget, findOpenEndpointWeldTarget, insertMidPathVertexOnSegment, weldOpenEndpoints, type OpenEndpointWeldTarget } from '../sketch/sketchVectorWaveA';
import { applyUniformSmartGap, detectSmartGapHandles, fitFreehandStrokeToVectorNetwork, scaleShapesProportionally } from '../sketch/sketchVectorWaveB';
import { applyCircleDiameterDimension, applySlotLengthDimension, applySlotRadiusDimension, cloneSelectedShapes, computeAltRedlineGuides, computeScaledBox, computeSelectionBounds, computeShapeBounds, computeSmartAlignmentSnap, createRegularPolygonShape, hitTestSketchShape, isShapeFixed, mirrorCopyShapesAcrossLine, offsetSelectedShapes, resolveMirrorLineForCanvasClick, resolveOffsetPreviewState, rotateSelectedShapes, scaleSelectedShapes, selectShapesInMarquee, snapPointToModelTargets, snapRotationAngleDeg, translateSelectedShapes, type Bounds2D, type ModelSnapTarget2D, type SmartAlignmentGuide, type StepRepeatDelta } from '../sketch/sketch2dTransform';
import { computeScalePreviewShapes } from '../sketch/sketchScalePreviewState';
import { applyRectCornerRadius, resolveZoomAdaptiveSnapStep } from '../sketch/sketchUxV2';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { computeTouchLoupeState, TOUCH_ERGONOMICS_CONSTANTS, type TouchLoupeState } from '../sketch/sketchErgonomics';
import type { SketchDiagnosticsReport } from '../sketch/sketchDiagnostics';
import { classifyVectorNetworkTopologyNodes, isSnapSuppressedByModifier, resolveNearCursorInferenceGlyphs } from '../sketch/sketchNodeTopology';
import type { ModifyInlinePillKind } from '../sketch/sketchToolDockModel';
import { collectFilletableSketchCorners, evaluateInteractiveCornerChamfer, evaluateInteractiveCornerFillet, findFilletCornerTarget, findFilletSegmentHit, resolveFilletCornerFromTwoSegments, type FilletSegmentHit } from '../sketch/sketchCornerFillet';
import { beautifyFreehandStroke } from '../sketch/inkBeautifier';
import { applyCircularSketchPattern2D, applyLinearSketchPattern2D } from '../sketch/sketchPattern2d';
import { intersectBodiesWithSketchPlane, pick3DEntityOnSketchPlane, type Project3DMode } from '../sketch/project3dToSketch';
import { evaluateSketch2DBlendPair, resolveSketch2DBlendTargetIndices, type Sketch2DBlendConfig } from '../sketch/sketch2dBlend';
import type { Pattern2DPillConfig } from './SketchToolDock';
import { ORIGIN_BOX, type DragState, type InlineDimEditorState } from './CanvasVectorNetworkOverlay';

export interface UseCanvasVnPointerMoveAndUpContext {
  sketch: SketchState;
  activeMode: CanvasVectorTool | null;
  snapStep: number;
  symmetryAxis: SymmetryAxis;
  spacePanActive: boolean;
  parameters: Readonly<Record<string, number>>;
  modelSnapTargets: readonly ModelSnapTarget2D[];
  onChangeSelectedShapes: (indices: readonly number[]) => void;
  diagnostics: SketchDiagnosticsReport | null;
  regionShadeEnabled: boolean;
  onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean; }) => void;
  onCommitSketchHistory: ((before: SketchState, after: SketchState) => void) | undefined;
  onNotify: ((title: string, hint?: string) => void) | undefined;
  width: number;
  height: number;
  project: (pt: P2) => readonly [number, number];
  unproject: (clientX: number, clientY: number) => P2 | null;
  onPointerPassthrough: { readonly onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => void; readonly onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => void; readonly onPointerUp: (event: React.PointerEvent<SVGSVGElement>) => void; } | undefined;
  middlePanActiveRef: import("react").RefObject<boolean>;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  network: CanvasVectorNetwork;
  setNetwork: import("react").Dispatch<import("react").SetStateAction<CanvasVectorNetwork>>;
  hoverWorld: P2 | null;
  setHoverWorld: import("react").Dispatch<import("react").SetStateAction<P2 | null>>;
  setSuppressGuides: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  filletRadiusMm: number;
  cornerBlendKind?: 'fillet' | 'chamfer';
  filletFirstSegment: FilletSegmentHit | null;
  activeModifyPill: ModifyInlinePillKind;
  modifyTargetIndices: readonly number[] | null;
  offsetDistInput: string;
  offsetDir?: 'outward' | 'inward';
  setOffsetDistInput?: import("react").Dispatch<import("react").SetStateAction<string>>;
  setOffsetDir?: import("react").Dispatch<import("react").SetStateAction<'outward' | 'inward'>>;
  liveScalePreviewFactor?: number | null;
  inkBeautifyEnabled?: boolean;
  onDeclareParameter?: (name: string, value: number, rawExpr: string | null) => void;
  patternDraft?: Pattern2DPillConfig;
  setPatternDraft?: import("react").Dispatch<import("react").SetStateAction<Pattern2DPillConfig>>;
  blendDraft?: Sketch2DBlendConfig;
  project3DMode?: Project3DMode;
  project3DConstruction?: boolean;
  bodies?: readonly BodyResult[];
  hiddenBodies?: ReadonlySet<number>;
  bendFeedback: CanvasBendFeedback | null;
  setBendFeedback: import("react").Dispatch<import("react").SetStateAction<CanvasBendFeedback | null>>;
  cornerReadout: string | null;
  setCornerReadout: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  inlineDim: InlineDimEditorState | null;
  setInlineDim: import("react").Dispatch<import("react").SetStateAction<InlineDimEditorState | null>>;
  isDragging: boolean;
  setIsDragging: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  altHeld: boolean;
  activeRotationDeg: number | null;
  setActiveRotationDeg: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  setTouchLoupe: import("react").Dispatch<import("react").SetStateAction<TouchLoupeState | null>>;
  longPressTimerRef: import("react").RefObject<{ timer: ReturnType<typeof setTimeout>; startClient: readonly [number, number]; } | null>;
  clearLongPressTimer: () => void;
  setMarqueeRect: import("react").Dispatch<import("react").SetStateAction<{ readonly a: P2; readonly b: P2; } | null>>;
  setDragSnapGuides: import("react").Dispatch<import("react").SetStateAction<readonly SmartAlignmentGuide[]>>;
  setLockedModelSnaps: import("react").Dispatch<import("react").SetStateAction<readonly ModelSnapTarget2D[]>>;
  setWeldPreview: import("react").Dispatch<import("react").SetStateAction<OpenEndpointWeldTarget | null>>;
  setPencilPreviewPoints: import("react").Dispatch<import("react").SetStateAction<readonly P2[] | null>>;
  setRegularPolygonPreview: import("react").Dispatch<import("react").SetStateAction<{ readonly center: P2; readonly radiusMm: number; readonly startAngleRad: number; readonly sides: number } | null>>;
  toolLocked?: boolean;
  onChangeMode?: (mode: CanvasVectorTool | null) => void;
  activeGapReadout: string | null;
  setActiveGapReadout: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  activeScaleFactor: number | null;
  setActiveScaleFactor: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  weldPreviewRef: import("react").RefObject<OpenEndpointWeldTarget | null>;
  svgRef: import("react").RefObject<SVGSVGElement | null>;
  networkRef: import("react").RefObject<CanvasVectorNetwork>;
  latestSketchRef: import("react").RefObject<SketchState>;
  dragStartSketchRef: import("react").RefObject<SketchState | null>;
  dragStateRef: import("react").RefObject<DragState | null>;
  lastStepDeltaRef: import("react").RefObject<StepRepeatDelta | null>;
  shapes: readonly SketchShape[];
  validSelectedIndices: number[];
  selectionBounds: Bounds2D | null;
  isSelectDirect: boolean;
  isScaleMode: boolean;
  isPathEditing: boolean;
  pathEditCircle: ({ kind: "circle"; c: [number, number]; r: number; expressions?: Record<string, string>; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  pathEditSlot: ({ kind: "slot"; a: [number, number]; b: [number, number]; r: number; expressions?: { length?: string; width?: string; }; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  snapTolMm: number;
  commitNetworkToSketch: (nextNet: CanvasVectorNetwork, transient?: boolean) => void;
  applyShapesUpdate: (nextShapes: readonly SketchShape[], opts?: { readonly transient?: boolean; readonly activeIndex?: number; }) => void;
  paintHover: import("../sketch/canvasVectorNetwork").CanvasPaintBucketHover;
  regionShadeEval: import("../sketch/sketchRegionShade").SketchRegionShadeEvaluation;
  pathEditVisibleSegments: readonly import("../sketch/canvasVectorNetwork").VectorNetworkSegment[];
  effectiveSuppressSnap: boolean;
  smartGuidesResult: { snappedPoint: P2 | null; guides: readonly PenSmartGuide[]; modelGuides: readonly SmartAlignmentGuide[]; lockedPoints: readonly ModelSnapTarget2D[]; };
}
export function useCanvasVnPointerMoveAndUp(ctx: UseCanvasVnPointerMoveAndUpContext) {
  const { sketch, activeMode, snapStep, symmetryAxis, spacePanActive, parameters, modelSnapTargets, onChangeSelectedShapes, diagnostics, regionShadeEnabled, onUpdateSketch, onCommitSketchHistory, onNotify, width, height, project, unproject, onPointerPassthrough, middlePanActiveRef, t, network, setNetwork, hoverWorld, setHoverWorld, setSuppressGuides, filletRadiusMm, cornerBlendKind = 'fillet', filletFirstSegment, activeModifyPill, modifyTargetIndices, offsetDistInput, offsetDir = 'outward', setOffsetDistInput, setOffsetDir, liveScalePreviewFactor = null, inkBeautifyEnabled = true, onDeclareParameter, patternDraft, setPatternDraft, blendDraft, project3DMode = 'edges', project3DConstruction = false, bodies = [], hiddenBodies, bendFeedback, setBendFeedback, cornerReadout, setCornerReadout, inlineDim, setInlineDim, isDragging, setIsDragging, altHeld, activeRotationDeg, setActiveRotationDeg, setTouchLoupe, longPressTimerRef, clearLongPressTimer, setMarqueeRect, setDragSnapGuides, setLockedModelSnaps, setWeldPreview, setPencilPreviewPoints, setRegularPolygonPreview, toolLocked = true, onChangeMode, activeGapReadout, setActiveGapReadout, activeScaleFactor, setActiveScaleFactor, weldPreviewRef, svgRef, networkRef, latestSketchRef, dragStartSketchRef, dragStateRef, lastStepDeltaRef, shapes, validSelectedIndices, selectionBounds, isSelectDirect, isScaleMode, isPathEditing, pathEditCircle, pathEditSlot, snapTolMm, commitNetworkToSketch, applyShapesUpdate, paintHover, regionShadeEval, pathEditVisibleSegments, effectiveSuppressSnap, smartGuidesResult } = ctx;
  const handleSvgPointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (middlePanActiveRef.current && onPointerPassthrough) {
        onPointerPassthrough.onPointerMove(event);
        return;
      }
      if (spacePanActive) return;
      if (longPressTimerRef.current) {
        const [sx, sy] = longPressTimerRef.current.startClient;
        if (Math.hypot(event.clientX - sx, event.clientY - sy) > TOUCH_ERGONOMICS_CONSTANTS.longPressMoveTolPx) {
          clearLongPressTimer();
        }
      }
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;
      setHoverWorld(pt);
      setSuppressGuides(isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey }));

      const drag = dragStateRef.current;
      if (!drag) return;

      if (drag.kind === 'offset-drag') {
        const distPx = Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]);
        if (!drag.moved && distPx < 3.5) return;
        drag.moved = true;
        const delta = pt[0] - drag.startWorld[0];
        const rawNext = drag.startDistance + delta;
        const snapped = Math.round(rawNext * 2) / 2;
        const clamped = Math.abs(snapped) < 0.5 ? (snapped >= 0 ? 0.5 : -0.5) : snapped;
        // Keep `offsetDir` and positive magnitude synchronized so inward drag never double-negates (#1784).
        setOffsetDir?.(clamped < 0 ? 'inward' : 'outward');
        setOffsetDistInput?.(String(Math.abs(clamped)));
        return;
      }

      if (drag.kind === 'pattern-dx' || drag.kind === 'pattern-dy') {
        const distPx = Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]);
        if (!drag.moved && distPx < 3.5) return;
        drag.moved = true;
        const delta = drag.kind === 'pattern-dx' ? (pt[0] - drag.startWorld[0]) : (pt[1] - drag.startWorld[1]);
        const nextVal = Math.max(1, Math.round((drag.startSpacing + delta) * 2) / 2);
        setPatternDraft?.(prev =>
          drag.kind === 'pattern-dx' ? { ...prev, dxMm: nextVal } : { ...prev, dyMm: nextVal },
        );
        return;
      }

      if (drag.kind === 'pattern-pivot') {
        const distPx = Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]);
        if (!drag.moved && distPx < 3.5) return;
        drag.moved = true;
        let nextX = drag.startCenter[0] + (pt[0] - drag.startWorld[0]);
        let nextY = drag.startCenter[1] + (pt[1] - drag.startWorld[1]);
        if (!isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey })) {
          const snapTol = Math.max(snapTolMm * 1.6, 2.5);
          let snapped: P2 | null = null;
          let bestDist = snapTol;
          const originDist = Math.hypot(nextX, nextY);
          if (originDist < bestDist) {
            bestDist = originDist;
            snapped = [0, 0];
          }
          for (const v of networkRef.current.vertices) {
            const d = Math.hypot(v.x - nextX, v.y - nextY);
            if (d < bestDist) {
              bestDist = d;
              snapped = [v.x, v.y];
            }
          }
          for (const sh of shapes) {
            if (sh.kind === 'circle') {
              const d = Math.hypot(sh.c[0] - nextX, sh.c[1] - nextY);
              if (d < bestDist) {
                bestDist = d;
                snapped = [sh.c[0], sh.c[1]];
              }
            }
          }
          if (snapped) {
            nextX = snapped[0];
            nextY = snapped[1];
          } else if (snapStep > 0) {
            nextX = Math.round(nextX / snapStep) * snapStep;
            nextY = Math.round(nextY / snapStep) * snapStep;
          }
        }
        const rx = Math.round(nextX * 100) / 100;
        const ry = Math.round(nextY * 100) / 100;
        setPatternDraft?.(prev => ({
          ...prev,
          centerX: Object.is(rx, -0) ? 0 : rx,
          centerY: Object.is(ry, -0) ? 0 : ry,
        }));
        return;
      }

      if (drag.kind === 'pencil-draw') {
        const last = drag.points[drag.points.length - 1];
        if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.4) {
          drag.points.push([pt[0], pt[1]]);
          setPencilPreviewPoints([...drag.points]);
        }
        return;
      }

      if (drag.kind === 'regular-polygon-draw') {
        drag.current = [pt[0], pt[1]];
        const dx = pt[0] - drag.center[0];
        const dy = pt[1] - drag.center[1];
        const radiusMm = Math.hypot(dx, dy);
        const startAngleRad = radiusMm > 1e-6 ? Math.atan2(dy, dx) : 0;
        setRegularPolygonPreview({ center: drag.center, radiusMm, startAngleRad, sides: drag.sides });
        return;
      }

      if (drag.kind === 'smart-gap') {
        const rawDelta = drag.axis === 'horizontal' ? pt[0] - drag.startPt[0] : drag.startPt[1] - pt[1];
        const nextGapMm = Math.max(0, Math.round((drag.startGapMm + rawDelta / (drag.handleIndex + 1)) * 2) / 2);
        dragStateRef.current = { ...drag, currentGapMm: nextGapMm };
        setActiveGapReadout(`${nextGapMm.toFixed(1)} mm`);
        const updated = applyUniformSmartGap(drag.baseShapes, drag.orderedShapeIndices, drag.axis, nextGapMm);
        applyShapesUpdate(updated, { transient: true });
        return;
      }

      if (drag.kind === 'pen-drag') {
        const handleOut: P2 = [pt[0] - drag.anchor[0], pt[1] - drag.anchor[1]];
        const dragThreshold = Math.max(0.5, snapTolMm * 0.2);
        if (Math.hypot(handleOut[0], handleOut[1]) >= dragThreshold) {
          dragStateRef.current = { ...drag, dragged: true };
          const nextNet = penDragHandleOnPlacedVertex(
            networkRef.current,
            drag.placedVertexId,
            drag.createdSegmentId,
            handleOut,
            { shiftKey: event.shiftKey, altKey: event.altKey },
          );
          networkRef.current = nextNet;
          setNetwork(nextNet);
          commitNetworkToSketch(nextNet, true);
        }
        return;
      }

      if (drag.kind === 'tangent') {
        const distPx = Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]);
        if (!drag.moved && distPx < 4) return;
        drag.moved = true;
        const nextNet = dragBezierTangentHandle(networkRef.current, drag.segmentId, drag.end, pt, {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        });
        networkRef.current = nextNet;
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet, true);
        return;
      }

      if (drag.kind === 'vertex') {
        const step = computeDeadzonedVertexDragTarget(
          drag.startClient,
          [event.clientX, event.clientY],
          drag.startWorld,
          pt,
          drag.startPos,
          drag.moved,
          4,
        );
        if (!step.moved) return;
        drag.moved = true;
        const rawTarget = step.target;
        const dragSnapOff = isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey });
        const weldHit = dragSnapOff
          ? null
          : findOpenEndpointWeldTarget(networkRef.current, drag.vertexId, rawTarget, snapTolMm);
        setWeldPreview(weldHit);
        const vertexGuideTolMm = Math.min(2.0, snapTolMm * 0.35);
        const modelSnap = weldHit
          ? { point: rawTarget, snapped: false, guides: [] as readonly SmartAlignmentGuide[], lockedPoints: [] as readonly ModelSnapTarget2D[] }
          : snapPointToModelTargets(rawTarget, modelSnapTargets, snapTolMm * 0.55, vertexGuideTolMm, dragSnapOff);
        const hasDirectModelMagnet = !dragSnapOff && modelSnap.lockedPoints.length > 0 && modelSnap.guides.length >= 2;
        const guidedPt = weldHit
          ? weldHit.point
          : dragSnapOff
            ? rawTarget
            : hasDirectModelMagnet
              ? modelSnap.point
              : computePenSmartGuides(networkRef.current, modelSnap.point, drag.vertexId, vertexGuideTolMm, false).snappedPoint;
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const nextNet = moveVectorNetworkVertex(networkRef.current, drag.vertexId, guidedPt);
        networkRef.current = nextNet;
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet, true);
        if (drag.pointerType === 'touch' || drag.pointerType === 'pen') {
          const rect = svgRef.current?.getBoundingClientRect();
          const localScreen: readonly [number, number] = rect
            ? [event.clientX - rect.left, event.clientY - rect.top]
            : [event.clientX, event.clientY];
          setTouchLoupe(
            computeTouchLoupeState({
              pointerType: drag.pointerType,
              pointerScreen: localScreen,
              worldPt: guidedPt,
              viewportWidth: width,
              viewportHeight: height,
              snapped: Boolean(weldHit || modelSnap.snapped),
            }),
          );
        }
        return;
      }

      if (drag.kind === 'segment-move') {
        const distPx = Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]);
        if (!drag.moved && distPx < 3) return;
        drag.moved = true;
        let dx = pt[0] - drag.startWorld[0];
        let dy = pt[1] - drag.startWorld[1];
        if (event.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const segVerts: P2[] = [];
        const segIdSet = new Set(drag.segmentIds);
        for (const seg of drag.baseNetwork.segments) {
          if (!segIdSet.has(seg.id)) continue;
          const va = drag.baseNetwork.vertices.find(v => v.id === seg.startVertexId);
          const vb = drag.baseNetwork.vertices.find(v => v.id === seg.endVertexId);
          if (va) segVerts.push([va.x + dx, va.y + dy]);
          if (vb) segVerts.push([vb.x + dx, vb.y + dy]);
        }
        if (segVerts.length > 0 && !event.metaKey) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const [vx, vy] of segVerts) {
            if (vx < minX) minX = vx;
            if (vy < minY) minY = vy;
            if (vx > maxX) maxX = vx;
            if (vy > maxY) maxY = vy;
          }
          const segBox: Bounds2D = {
            minX,
            minY,
            maxX,
            maxY,
            cx: (minX + maxX) * 0.5,
            cy: (minY + maxY) * 0.5,
            width: Math.max(0, maxX - minX),
            height: Math.max(0, maxY - minY),
          };
          const snapRes = computeSmartAlignmentSnap(segBox, [], snapTolMm * 0.45, {
            suppress: false,
            mode: 'move',
            modelTargets: modelSnapTargets,
          });
          if (snapRes.dx !== 0 || snapRes.dy !== 0) {
            if (!event.shiftKey || Math.abs(dx) >= Math.abs(dy)) dx += snapRes.dx;
            if (!event.shiftKey || Math.abs(dy) > Math.abs(dx)) dy += snapRes.dy;
            setDragSnapGuides(snapRes.guides);
            setLockedModelSnaps(snapRes.lockedPoints);
          } else {
            setDragSnapGuides([]);
            setLockedModelSnaps([]);
            const p0 = project([0, 0]);
            const p1 = project([1, 0]);
            const vnPxPerMm = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
            const effStep = resolveZoomAdaptiveSnapStep(snapStep, vnPxPerMm);
            if (effStep > 0) {
              dx = Math.round((Math.round(dx / effStep) * effStep) * 10000) / 10000;
              dy = Math.round((Math.round(dy / effStep) * effStep) * 10000) / 10000;
            }
          }
        } else {
          setDragSnapGuides([]);
          setLockedModelSnaps([]);
        }
        const nextNet = translateVectorNetworkSegments(drag.baseNetwork, drag.segmentIds, dx, dy);
        networkRef.current = nextNet;
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet, true);
        return;
      }

      if (drag.kind === 'cmd-segment') {
        if (resolveCmdSegmentGesture(drag.startClient, [event.clientX, event.clientY], 4) === 'bend') {
          const nextDrag: DragState = { kind: 'bend', segmentId: drag.segmentId, altKey: drag.altKey || event.altKey };
          dragStateRef.current = nextDrag;
          const bent = applyCanvasDirectBend(networkRef.current, drag.segmentId, pt, {
            altKey: nextDrag.altKey,
          });
          if (bent.ok) {
            networkRef.current = bent.next;
            setNetwork(bent.next);
            setBendFeedback(bent.feedback);
            commitNetworkToSketch(bent.next, true);
          }
        }
        return;
      }

      if (drag.kind === 'bend') {
        const bent = applyCanvasDirectBend(networkRef.current, drag.segmentId, pt, {
          altKey: drag.altKey || event.altKey,
        });
        if (bent.ok) {
          networkRef.current = bent.next;
          setNetwork(bent.next);
          setBendFeedback(bent.feedback);
          commitNetworkToSketch(bent.next, true);
        }
        return;
      }

      if (drag.kind === 'corner') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) {
          return;
        }
        drag.moved = true;
        const dist = Math.hypot(pt[0] - drag.vertex[0], pt[1] - drag.vertex[1]);
        const altOverride = Boolean(event.altKey || altHeld);
        const targetIndices = resolveCornerDragTargetIndices(
          drag.allHandleIndices,
          drag.vertexIndex,
          drag.selectedVertexIndices,
          altOverride,
        );
        const maxBound = targetIndices.length > 1 ? drag.maxAllRadius : drag.maxRadius;
        const clampedR = Math.max(0.5, Math.min(maxBound, Math.round(dist * 2) / 2));
        onUpdateSketch(prev => {
          if (!prev) return prev;
          const res = commitCornerRadiusDrag(prev, drag.target, drag.basePolygon, targetIndices, clampedR);
          if (!res.ok) return prev;
          const radiusStr = res.appliedRadius.toFixed(1);
          const isAllMode = !altOverride && drag.selectedVertexIndices.length === 0 && targetIndices.length > 1;
          const readoutText = targetIndices.length <= 1
            ? t('sketch.corner.readoutSingle', { radius: radiusStr, index: (targetIndices[0] ?? drag.vertexIndex) + 1 })
            : isAllMode
              ? t('sketch.corner.readoutAll', { radius: radiusStr, count: res.appliedCount })
              : t('sketch.corner.readoutSelected', { radius: radiusStr, count: res.appliedCount });
          setCornerReadout(readoutText);
          latestSketchRef.current = res.next;
          return res.next;
        }, { transient: true });
        return;
      }

      if (drag.kind === 'ellipse-center') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        drag.moved = true;
        const deltaX = pt[0] - drag.startWorld[0];
        const deltaY = pt[1] - drag.startWorld[1];
        const rawCenter: P2 = [drag.startPos[0] + deltaX, drag.startPos[1] + deltaY];
        const modelSnap = snapPointToModelTargets(rawCenter, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const dx = modelSnap.point[0] - drag.startPos[0];
        const dy = modelSnap.point[1] - drag.startPos[1];
        const translated = translateSelectedShapes(drag.baseShapes, [drag.shapeIndex], dx, dy);
        applyShapesUpdate(translated, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'ellipse-rx') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        drag.moved = true;
        const basePoly = drag.baseShapes[drag.shapeIndex];
        if (basePoly?.kind === 'polygon' && basePoly.ellipse) {
          const targetPt: P2 = [
            drag.startPos[0] + (pt[0] - drag.startWorld[0]),
            drag.startPos[1] + (pt[1] - drag.startWorld[1]),
          ];
          const [cx, cy] = basePoly.ellipse.center;
          const vx = (targetPt[0] - cx) * drag.sign;
          const vy = (targetPt[1] - cy) * drag.sign;
          const rawRx = Math.hypot(vx, vy);
          const minRx = Math.max(0.01, basePoly.ellipse.ry * (ELLIPSE_MIN_RATIO + 0.005));
          const maxRx = basePoly.ellipse.ry / (ELLIPSE_MIN_RATIO + 0.005);
          const nextRx = Math.round(Math.max(minRx, Math.min(maxRx, rawRx)) * 10000) / 10000;
          const nextAngle = event.shiftKey
            ? basePoly.ellipse.angle
            : normalAngle((Math.atan2(vy, vx) * 180) / Math.PI);
          const nextDef = { ...basePoly.ellipse, rx: nextRx, angle: nextAngle };
          if (ellipseError(nextDef) === null) {
            const rebuilt = reellipse(basePoly, nextDef);
            const updated: SketchShape = {
              ...rebuilt,
              ...(basePoly.fromEllipse ? { fromEllipse: true as const } : {}),
              ...(basePoly.construction ? { construction: true as const } : {}),
            };
            const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updated : sh));
            applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
          }
        }
        return;
      }

      if (drag.kind === 'ellipse-ry') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        drag.moved = true;
        const basePoly = drag.baseShapes[drag.shapeIndex];
        if (basePoly?.kind === 'polygon' && basePoly.ellipse) {
          const targetPt: P2 = [
            drag.startPos[0] + (pt[0] - drag.startWorld[0]),
            drag.startPos[1] + (pt[1] - drag.startWorld[1]),
          ];
          const [cx, cy] = basePoly.ellipse.center;
          const rad = (basePoly.ellipse.angle * Math.PI) / 180;
          const nx = -Math.sin(rad) * drag.sign;
          const ny = Math.cos(rad) * drag.sign;
          const rawRy = Math.abs((targetPt[0] - cx) * nx + (targetPt[1] - cy) * ny);
          const minRy = Math.max(0.01, basePoly.ellipse.rx * (ELLIPSE_MIN_RATIO + 0.005));
          const maxRy = basePoly.ellipse.rx / (ELLIPSE_MIN_RATIO + 0.005);
          const nextRy = Math.round(Math.max(minRy, Math.min(maxRy, rawRy)) * 10000) / 10000;
          const nextDef = { ...basePoly.ellipse, ry: nextRy };
          if (ellipseError(nextDef) === null) {
            const rebuilt = reellipse(basePoly, nextDef);
            const updated: SketchShape = {
              ...rebuilt,
              ...(basePoly.fromEllipse ? { fromEllipse: true as const } : {}),
              ...(basePoly.construction ? { construction: true as const } : {}),
            };
            const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updated : sh));
            applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
          }
        }
        return;
      }

      if (drag.kind === 'spline-fit') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        drag.moved = true;
        const basePoly = drag.baseShapes[drag.shapeIndex];
        if (basePoly?.kind === 'polygon' && basePoly.spline) {
          const rawPt: P2 = [
            drag.startPos[0] + (pt[0] - drag.startWorld[0]),
            drag.startPos[1] + (pt[1] - drag.startWorld[1]),
          ];
          const modelSnap = snapPointToModelTargets(rawPt, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
          setDragSnapGuides(modelSnap.guides);
          setLockedModelSnaps(modelSnap.lockedPoints);
          const nextPt: [number, number] = [
            Math.round(modelSnap.point[0] * 10000) / 10000,
            Math.round(modelSnap.point[1] * 10000) / 10000,
          ];
          const nextFit = basePoly.spline.fit.map((fp, k) => (k === drag.fitIndex ? nextPt : fp));
          const nextDef = { ...basePoly.spline, fit: nextFit };
          if (splineEditError(nextDef) === null) {
            const rebuilt = respline(basePoly, nextDef);
            const updated: SketchShape = {
              ...rebuilt,
              ...(basePoly.fromSpline ? { fromSpline: true as const } : {}),
              ...(basePoly.construction ? { construction: true as const } : {}),
            };
            const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updated : sh));
            applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
          }
        }
        return;
      }

      if (drag.kind === 'circle-center') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        const baseCircle = drag.baseShapes[drag.shapeIndex];
        if (!baseCircle || baseCircle.kind !== 'circle' || isShapeFixed(baseCircle)) return;
        drag.moved = true;
        const deltaX = pt[0] - drag.startWorld[0];
        const deltaY = pt[1] - drag.startWorld[1];
        const rawCenter: P2 = [drag.startPos[0] + deltaX, drag.startPos[1] + deltaY];
        const modelSnap = snapPointToModelTargets(rawCenter, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
        const dx = modelSnap.point[0] - drag.startPos[0];
        const dy = modelSnap.point[1] - drag.startPos[1];
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const translated = translateSelectedShapes(drag.baseShapes, [drag.shapeIndex], dx, dy);
        applyShapesUpdate(translated, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'circle-cardinal') {
        if (!drag.moved && Math.hypot(event.clientX - drag.startClient[0], event.clientY - drag.startClient[1]) < 3.5) return;
        if (isShapeFixed(drag.circle)) return;
        drag.moved = true;
        const targetPt: P2 = [
          drag.startPos[0] + (pt[0] - drag.startWorld[0]),
          drag.startPos[1] + (pt[1] - drag.startWorld[1]),
        ];
        const modelSnap = snapPointToModelTargets(targetPt, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const nextR = Math.max(
          0.01,
          Math.round(Math.hypot(modelSnap.point[0] - drag.circle.c[0], modelSnap.point[1] - drag.circle.c[1]) * 10000) / 10000,
        );
        const updatedCircle: Extract<SketchShape, { kind: 'circle' }> = {
          ...drag.circle,
          r: nextR,
        };
        const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updatedCircle : sh));
        applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'slot-end') {
        const modelSnap = snapPointToModelTargets(pt, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const snappedEnd: [number, number] = [
          Math.round(modelSnap.point[0] * 10000) / 10000,
          Math.round(modelSnap.point[1] * 10000) / 10000,
        ];
        const updatedSlot: Extract<SketchShape, { kind: 'slot' }> =
          drag.end === 'a'
            ? { ...drag.slot, a: snappedEnd }
            : { ...drag.slot, b: snappedEnd };
        const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updatedSlot : sh));
        applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'slot-radius') {
        const ax = drag.slot.a[0], ay = drag.slot.a[1];
        const bx = drag.slot.b[0], by = drag.slot.b[1];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const tVal = len2 > 1e-6 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / len2)) : 0;
        const projX = ax + dx * tVal;
        const projY = ay + dy * tVal;
        const nextR = Math.max(0.01, Math.round(Math.hypot(pt[0] - projX, pt[1] - projY) * 10000) / 10000);
        const updatedSlot: Extract<SketchShape, { kind: 'slot' }> = { ...drag.slot, r: nextR };
        const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? updatedSlot : sh));
        applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'rect-corner') {
        const vx = pt[0] - drag.cornerPoint[0];
        const vy = pt[1] - drag.cornerPoint[1];
        const projDist = vx * drag.inwardBisector[0] + vy * drag.inwardBisector[1];
        const rawR = Math.max(0, Math.min(drag.maxRadius, Math.round(projDist * 2) / 2));
        const altOverride = Boolean(event.altKey || altHeld);
        const singleIdx = altOverride ? drag.cornerIndex : undefined;
        const res = applyRectCornerRadius(drag.baseRect, rawR, singleIdx);
        if (res.ok) {
          const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? res.shape : sh));
          applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
          const radiusStr = res.appliedRadius.toFixed(1);
          setCornerReadout(
            res.appliedRadius > 0
              ? singleIdx !== undefined
                ? t('sketch.corner.rectReadoutSingle', { radius: radiusStr })
                : t('sketch.corner.rectReadoutAll', { radius: radiusStr })
              : t('sketch.corner.rectReadoutSharp'),
          );
        }
        return;
      }

      if (drag.kind === 'shape-move') {
        const rawDx = pt[0] - drag.startPt[0];
        const rawDy = pt[1] - drag.startPt[1];
        if (!drag.moved && Math.hypot(rawDx, rawDy) < 0.35) return;
        let baseShapes = drag.baseShapes;
        let movingIndices = drag.movingIndices;
        let altDuplicated = drag.altDuplicated;
        if (event.altKey && !altDuplicated) {
          const cloned = cloneSelectedShapes(baseShapes, movingIndices, 0, 0);
          baseShapes = cloned.shapes;
          movingIndices = cloned.newIndices;
          altDuplicated = true;
          onChangeSelectedShapes(movingIndices);
          onNotify?.(t('sketch.clipboard.duplicatedTitle', { count: movingIndices.length }));
        }
        const baseMovingBox = computeSelectionBounds(baseShapes, movingIndices);
        let dx = rawDx;
        let dy = rawDy;
        if (baseMovingBox) {
          const candidateBox: Bounds2D = {
            minX: baseMovingBox.minX + rawDx,
            minY: baseMovingBox.minY + rawDy,
            maxX: baseMovingBox.maxX + rawDx,
            maxY: baseMovingBox.maxY + rawDy,
            cx: baseMovingBox.cx + rawDx,
            cy: baseMovingBox.cy + rawDy,
            width: baseMovingBox.width,
            height: baseMovingBox.height,
          };
          const movingSet = new Set(movingIndices);
          const otherBoxes = baseShapes
            .map((sh, i) => (movingSet.has(i) ? null : computeShapeBounds(sh)))
            .filter((b): b is Bounds2D => b !== null);
          const snapRes = computeSmartAlignmentSnap(candidateBox, otherBoxes, snapTolMm * 0.45, {
            suppress: event.metaKey,
            mode: 'move',
            modelTargets: modelSnapTargets,
          });
          dx = rawDx + snapRes.dx;
          dy = rawDy + snapRes.dy;
          setDragSnapGuides(snapRes.guides);
          setLockedModelSnaps(snapRes.lockedPoints);
        }
        dragStateRef.current = {
          ...drag,
          baseShapes,
          movingIndices,
          altDuplicated,
          moved: true,
          lastDx: dx,
          lastDy: dy,
        };
        const translated = translateSelectedShapes(baseShapes, movingIndices, dx, dy);
        applyShapesUpdate(translated, { transient: true, activeIndex: movingIndices.length === 1 ? movingIndices[0] : undefined });
        return;
      }

      if (drag.kind === 'marquee') {
        dragStateRef.current = { ...drag, currentPt: pt };
        setMarqueeRect({ a: drag.startPt, b: pt });
        const hit = selectShapesInMarquee(shapes, drag.startPt, pt);
        const merged = drag.additive ? [...new Set([...drag.baseSelection, ...hit])] : hit;
        onChangeSelectedShapes(merged);
        return;
      }

      if (drag.kind === 'shape-scale') {
        const singleShape = drag.indices.length === 1 ? drag.baseShapes[drag.indices[0]] : null;
        const singleCircle = singleShape?.kind === 'circle';
        const singleText = singleShape?.kind === 'text';
        const lockProportional = isScaleMode || event.shiftKey || singleCircle || singleText;
        const rawBox = computeScaledBox(drag.baseBox, drag.handle, pt, {
          lockAspect: lockProportional,
          fromCenter: event.altKey,
        });
        const movingSet = new Set(drag.indices);
        const otherBoxes = drag.baseShapes
          .map((sh, i) => (movingSet.has(i) ? null : computeShapeBounds(sh)))
          .filter((b): b is Bounds2D => b !== null);
        const snapRes = computeSmartAlignmentSnap(rawBox, otherBoxes, snapTolMm * 0.45, {
          suppress: event.metaKey || lockProportional,
          mode: 'scale',
          handle: drag.handle,
          modelTargets: modelSnapTargets,
        });
        const nextBox = snapRes.snappedBox;
        setDragSnapGuides(snapRes.guides);
        setLockedModelSnaps(snapRes.lockedPoints);
        const scaleX = drag.baseBox.width > 1e-4 ? nextBox.width / drag.baseBox.width : 1;
        const scaleY = drag.baseBox.height > 1e-4 ? nextBox.height / drag.baseBox.height : 1;
        dragStateRef.current = { ...drag, lastScaleX: scaleX, lastScaleY: scaleY };
        if (isScaleMode) {
          const isPureHorizHandle = drag.handle === 'e' || drag.handle === 'w';
          const isPureVertHandle = drag.handle === 'n' || drag.handle === 's';
          const rawFactor = isPureHorizHandle
            ? scaleX
            : isPureVertHandle
              ? scaleY
              : (scaleX + scaleY) * 0.5;
          const factor = Math.max(0.01, Math.min(100, Math.round(rawFactor * 1000) / 1000));
          setActiveScaleFactor(factor);
          const anchorX = event.altKey
            ? drag.baseBox.cx
            : drag.handle.includes('w')
              ? drag.baseBox.maxX
              : drag.handle.includes('e')
                ? drag.baseBox.minX
                : drag.baseBox.cx;
          const anchorY = event.altKey
            ? drag.baseBox.cy
            : drag.handle.includes('s')
              ? drag.baseBox.maxY
              : drag.handle.includes('n')
                ? drag.baseBox.minY
                : drag.baseBox.cy;
          const scaled = scaleShapesProportionally(drag.baseShapes, drag.indices, factor, [anchorX, anchorY]);
          applyShapesUpdate(scaled, { transient: true, activeIndex: drag.indices.length === 1 ? drag.indices[0] : undefined });
          return;
        }
        const scaled = scaleSelectedShapes(drag.baseShapes, drag.indices, drag.baseBox, nextBox);
        applyShapesUpdate(scaled, { transient: true, activeIndex: drag.indices.length === 1 ? drag.indices[0] : undefined });
        return;
      }

      if (drag.kind === 'shape-rotate') {
        const curAngleDeg = (Math.atan2(pt[1] - drag.center[1], pt[0] - drag.center[0]) * 180) / Math.PI;
        const deltaDeg = snapRotationAngleDeg(curAngleDeg - drag.startAngleDeg, event.shiftKey);
        dragStateRef.current = { ...drag, currentDeltaDeg: deltaDeg };
        setActiveRotationDeg(deltaDeg);
        const rotated = rotateSelectedShapes(drag.baseShapes, drag.indices, drag.center, deltaDeg);
        applyShapesUpdate(rotated, { transient: true, activeIndex: drag.indices.length === 1 ? drag.indices[0] : undefined });
      }
    },
    [applyShapesUpdate, clearLongPressTimer, commitNetworkToSketch, height, isScaleMode, modelSnapTargets, onChangeSelectedShapes, onNotify, onPointerPassthrough, onUpdateSketch, shapes, snapStep, snapTolMm, spacePanActive, t, unproject, width],
  );

  const handleSvgPointerUp = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      clearLongPressTimer();
      setTouchLoupe(null);
      if (middlePanActiveRef.current && onPointerPassthrough) {
        middlePanActiveRef.current = false;
        onPointerPassthrough.onPointerUp(event);
        return;
      }
      const drag = dragStateRef.current;
      if (drag) {
        const beforeDrag = dragStartSketchRef.current;
        if (drag.kind === 'shape-move') {
          if (drag.moved) {
            lastStepDeltaRef.current = { kind: 'move', dx: drag.lastDx, dy: drag.lastDy };
            if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
          } else if (drag.plainClickIndex !== undefined) {
            // Narrow multi-selection to the plain-clicked shape so subsequent 2D Pattern/Modify
            // only targets the visibly active shape (#1721).
            onChangeSelectedShapes([drag.plainClickIndex]);
          }
        } else if (drag.kind === 'shape-scale') {
          lastStepDeltaRef.current = { kind: 'scale', scaleX: drag.lastScaleX, scaleY: drag.lastScaleY };
          setActiveScaleFactor(null);
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else if (drag.kind === 'pencil-draw') {
          setPencilPreviewPoints(null);
          const beautified = inkBeautifyEnabled ? beautifyFreehandStroke(drag.points, { symmetryAxis }) : null;
          if (beautified?.recognized) {
            const created = beautified.mirroredShape
              ? [beautified.shape, beautified.mirroredShape]
              : [beautified.shape];
            const startIdx = shapes.length;
            const appended = [...shapes, ...created];
            applyShapesUpdate(appended, { activeIndex: appended.length - 1 });
            onChangeSelectedShapes(created.map((_, i) => startIdx + i));
            const localizedKind =
              beautified.kind === 'line'
                ? t('sketch.tool.line')
                : beautified.kind === 'circle'
                  ? t('sketch.shape.circle')
                  : beautified.kind === 'rectangle'
                    ? t('sketch.shape.rectangle')
                    : beautified.kind === 'arc'
                      ? t('sketch.tool.arc')
                      : beautified.kind;
            onNotify?.(
              t('sketch.inkBeautify.recognizedTitle', { kind: localizedKind }),
              beautified.summary,
            );
          } else {
            const fitted = fitFreehandStrokeToVectorNetwork(networkRef.current, drag.points, { symmetryAxis });
            if (fitted.ok) {
              networkRef.current = fitted.next;
              setNetwork(fitted.next);
              commitNetworkToSketch(fitted.next, true);
              if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
              onNotify?.(
                fitted.closedLoop ? t('sketch.pencil.closedLoop') : t('sketch.pencil.bezierCurve'),
                t('sketch.pencil.fittedHint', { vertices: fitted.vertexCount, segments: fitted.segmentCount }),
              );
            }
          }
        } else if (drag.kind === 'regular-polygon-draw') {
          setRegularPolygonPreview(null);
          const dx = drag.current[0] - drag.center[0];
          const dy = drag.current[1] - drag.center[1];
          const draggedR = Math.hypot(dx, dy);
          const effectiveRadius = draggedR >= 1 ? Math.round(draggedR * 100) / 100 : 20;
          const effectiveAngle = draggedR >= 1 ? Math.atan2(dy, dx) : 0;
          const basePoly = createRegularPolygonShape(drag.center, effectiveRadius, drag.sides, effectiveAngle);
          const poly = latestSketchRef.current.construct ? { ...basePoly, construction: true as const } : basePoly;
          const nextIndex = shapes.length;
          const appended = [...shapes, poly];
          applyShapesUpdate(appended, { activeIndex: nextIndex });
          onChangeSelectedShapes([nextIndex]);
          onNotify?.(
            t('sketch.regularPolygon.createdTitle', { sides: drag.sides }),
            t('sketch.regularPolygon.createdHint', { radius: Math.round(effectiveRadius * 10) / 10 }),
          );
          if (!toolLocked) {
            onChangeMode?.('select');
          }
        } else if (drag.kind === 'smart-gap') {
          setActiveGapReadout(null);
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
          onNotify?.(t('sketch.transform.tidyUp'), `${drag.currentGapMm.toFixed(1)} mm`);
        } else if (drag.kind === 'shape-rotate') {
          if (Math.abs(drag.currentDeltaDeg) > 1e-3) {
            lastStepDeltaRef.current = { kind: 'rotate', angleDeg: drag.currentDeltaDeg };
            if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
          }
          setActiveRotationDeg(null);
        } else if (
          ((drag.kind === 'circle-center' || drag.kind === 'circle-cardinal') && drag.moved) ||
          drag.kind === 'slot-end' ||
          drag.kind === 'slot-radius' ||
          (drag.kind === 'corner' && drag.moved) ||
          drag.kind === 'rect-corner' ||
          ((drag.kind === 'ellipse-center' ||
            drag.kind === 'ellipse-rx' ||
            drag.kind === 'ellipse-ry' ||
            drag.kind === 'spline-fit') &&
            drag.moved)
        ) {
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else if (drag.kind === 'cmd-segment') {
          const seg = networkRef.current.segments.find(s => s.id === drag.segmentId);
          if (seg) {
            const hit = findExactClosestPointOnSegment(networkRef.current, seg, drag.startWorld);
            if (hit && hit.t > 0.05 && hit.t < 0.95) {
              const split = insertMidPathVertexOnSegment(networkRef.current, seg.id, hit.t);
              if (split.ok) {
                networkRef.current = split.next;
                setNetwork(split.next);
                commitNetworkToSketch(split.next);
                onNotify?.(t('sketch.pathEdit.insertedVertex'), t('sketch.pathEdit.exactSplit', { kind: seg.kind }));
              }
            }
          }
        } else if (drag.kind === 'vertex') {
          const pendingWeld = weldPreviewRef.current;
          setWeldPreview(null);
          if (drag.moved) {
            if (pendingWeld) {
              const welded = weldOpenEndpoints(networkRef.current, drag.vertexId, pendingWeld.targetVertexId);
              if (welded.ok) {
                networkRef.current = welded.next;
                setNetwork(welded.next);
                commitNetworkToSketch(welded.next, true);
                if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
                onNotify?.(t('sketch.weld.autoWeldedTitle'), t('sketch.weld.autoWeldedHint'));
              }
            } else {
              commitNetworkToSketch(networkRef.current, true);
              if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
            }
          }
        } else if (drag.kind === 'tangent') {
          if (drag.moved) {
            commitNetworkToSketch(networkRef.current, true);
            if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
          }
        } else if (drag.kind === 'segment-move') {
          if (drag.moved) {
            commitNetworkToSketch(networkRef.current, true);
            if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
          }
        } else if (drag.kind === 'marquee') {
          const dist = Math.hypot(drag.currentPt[0] - drag.startPt[0], drag.currentPt[1] - drag.startPt[1]);
          if (dist > 1e-4) {
            const hit = selectShapesInMarquee(shapes, drag.startPt, drag.currentPt);
            const merged = drag.additive ? [...new Set([...drag.baseSelection, ...hit])] : hit;
            onChangeSelectedShapes(merged);
          }
          setMarqueeRect(null);
        } else if (drag.kind === 'pen-drag') {
          if (drag.dragged) {
            commitNetworkToSketch(networkRef.current, true);
          }
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else {
          commitNetworkToSketch(networkRef.current, true);
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        }
        dragStartSketchRef.current = null;
        dragStateRef.current = null;
        setWeldPreview(null);
        setDragSnapGuides([]);
        setLockedModelSnaps([]);
        setBendFeedback(null);
        setCornerReadout(null);
        setIsDragging(false);
        try {
          if (svgRef.current?.hasPointerCapture(event.pointerId)) {
            svgRef.current.releasePointerCapture(event.pointerId);
          }
        } catch {
          /* synthetic event */
        }
      }
    },
    [applyShapesUpdate, clearLongPressTimer, commitNetworkToSketch, inkBeautifyEnabled, onChangeSelectedShapes, onCommitSketchHistory, onNotify, onPointerPassthrough, shapes, symmetryAxis, t],
  );

  const handleCommitInlineDim = useCallback(() => {
    if (!inlineDim) return;
    const parsed = parseInlineDimensionFormula(inlineDim.value, parameters);
    if (!parsed.ok) {
      const displayError = /positive|greater than zero/i.test(parsed.reason)
        ? t('sketch.validation.dimensionPositive')
        : (localizeInlineDimensionError(parsed.reason) ?? parsed.reason);
      setInlineDim(prev => (prev ? { ...prev, error: displayError } : null));
      if (/positive|greater than zero/i.test(parsed.reason)) {
        onNotify?.(displayError);
      }
      return;
    }
    if (Math.abs(parsed.value) > 10000) {
      const maxMsg = t('sketch.reason.dimensionMaxLimit', { max: 10000 });
      setInlineDim(prev => (prev ? { ...prev, error: maxMsg } : null));
      onNotify?.(maxMsg);
      return;
    }
    if (parsed.declaredParam) {
      onDeclareParameter?.(
        parsed.declaredParam.name,
        parsed.declaredParam.value,
        parsed.declaredParam.rhsExpression,
      );
    }
    // Stage 2.2: Driven Reference Dimension (`(40)` / `ref:40`) records a non-driving reference hint without over-constraining (#1463)
    if (parsed.driven) {
      if (inlineDim.kind === 'slot-length' || inlineDim.kind === 'slot-radius' || inlineDim.kind === 'circle-diameter') {
        const target = shapes[inlineDim.shapeIndex];
        if (target && (target.kind === 'slot' || target.kind === 'circle')) {
          const hintKey = inlineDim.kind === 'circle-diameter' ? 'diameter' : inlineDim.kind === 'slot-length' ? 'length' : 'width';
          const nextExprs: Record<string, string> | undefined = target.expressions
            ? Object.fromEntries(Object.entries(target.expressions).filter(([k]) => k !== hintKey))
            : undefined;
          const updated: SketchShape = {
            ...target,
            dimHints: { ...(target.dimHints ?? {}), [hintKey]: `(${parsed.value})` },
            ...(nextExprs && Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : { expressions: undefined }),
          };
          const nextShapes = shapes.map((sh, i) => (i === inlineDim.shapeIndex ? updated : sh));
          applyShapesUpdate(nextShapes, { activeIndex: inlineDim.shapeIndex });
        }
      } else if (inlineDim.kind === 'segment' || inlineDim.kind === 'arc-radius') {
        const seg = networkRef.current.segments.find(s => s.id === inlineDim.segmentId);
        const shapeIdx = seg?.sourceShapeIndex;
        const target = shapeIdx !== undefined ? shapes[shapeIdx] : undefined;
        if (seg && target && shapeIdx !== undefined) {
          const va = networkRef.current.vertices.find(v => v.id === seg.startVertexId);
          const vb = networkRef.current.vertices.find(v => v.id === seg.endVertexId);
          if (target.kind === 'rectangle' && va && vb) {
            const isHorizontal = Math.abs(vb.y - va.y) <= Math.abs(vb.x - va.x);
            const hintKey = isHorizontal ? 'width' : 'height';
            const nextExprs = target.expressions ? Object.fromEntries(Object.entries(target.expressions).filter(([k]) => k !== hintKey)) : undefined;
            const updated: SketchShape = {
              ...target,
              dimHints: { ...(target.dimHints ?? {}), [hintKey]: `(${parsed.value})` },
              ...(nextExprs && Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : { expressions: undefined }),
            };
            const nextShapes = shapes.map((sh, i) => (i === shapeIdx ? updated : sh));
            applyShapesUpdate(nextShapes, { activeIndex: shapeIdx });
          } else if (target.kind === 'polygon' && va && vb) {
            const pts = target.points;
            const edgeCount = target.closed ? pts.length : pts.length - 1;
            let edgeIdx = -1;
            let bestErr = 0.05;
            for (let i = 0; i < edgeCount; i++) {
              const p0 = pts[i]!;
              const p1 = pts[(i + 1) % pts.length]!;
              const err = Math.min(
                Math.max(Math.hypot(p0[0] - va.x, p0[1] - va.y), Math.hypot(p1[0] - vb.x, p1[1] - vb.y)),
                Math.max(Math.hypot(p0[0] - vb.x, p0[1] - vb.y), Math.hypot(p1[0] - va.x, p1[1] - va.y)),
              );
              if (err <= bestErr) {
                bestErr = err;
                edgeIdx = i;
              }
            }
            if (edgeIdx >= 0) {
              const hintKey = inlineDim.kind === 'arc-radius' ? `rad${edgeIdx}` : `len${edgeIdx}`;
              const nextExprs = target.expressions ? Object.fromEntries(Object.entries(target.expressions).filter(([k]) => k !== hintKey)) : undefined;
              const nextLengths = inlineDim.kind === 'segment' && target.lengths
                ? Object.fromEntries(Object.entries(target.lengths).filter(([k]) => Number(k) !== edgeIdx))
                : target.lengths;
              const nextRadii = inlineDim.kind === 'arc-radius' && target.radii
                ? Object.fromEntries(Object.entries(target.radii).filter(([k]) => Number(k) !== edgeIdx))
                : target.radii;
              const updated: SketchShape = {
                ...target,
                dimHints: { ...(target.dimHints ?? {}), [hintKey]: `(${parsed.value})` },
                ...(nextLengths && Object.keys(nextLengths).length > 0 ? { lengths: nextLengths } : { lengths: undefined }),
                ...(nextRadii && Object.keys(nextRadii).length > 0 ? { radii: nextRadii } : { radii: undefined }),
                ...(nextExprs && Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : { expressions: undefined }),
              };
              const nextShapes = shapes.map((sh, i) => (i === shapeIdx ? updated : sh));
              applyShapesUpdate(nextShapes, { activeIndex: shapeIdx });
            }
          }
        }
      }
      setInlineDim(null);
      onNotify?.(t('sketch.dim.drivenTitle', { value: parsed.value }), t('sketch.dim.drivenHint'));
      return;
    }
    if (inlineDim.kind === 'slot-length' || inlineDim.kind === 'slot-radius') {
      const target = shapes[inlineDim.shapeIndex];
      if (!target || target.kind !== 'slot') {
        setInlineDim(null);
        return;
      }
      if (isShapeFixed(target)) {
        setInlineDim(prev => (prev ? { ...prev, error: t('sketch.dim.fixConflictError') } : null));
        return;
      }
      const resized =
        inlineDim.kind === 'slot-length'
          ? applySlotLengthDimension(target, parsed.value)
          : applySlotRadiusDimension(target, parsed.value);
      const exprKey = inlineDim.kind === 'slot-length' ? 'length' : 'width';
      const updated = {
        ...resized,
        dimHints: { ...(resized.dimHints ?? {}), [exprKey]: parsed.expression ?? String(parsed.value) },
        ...(parsed.expression ? { expressions: { ...(resized.expressions ?? {}), [exprKey]: parsed.expression } } : {}),
      };
      const nextShapes = shapes.map((sh, i) => (i === inlineDim.shapeIndex ? updated : sh));
      applyShapesUpdate(nextShapes, { activeIndex: inlineDim.shapeIndex });
      setInlineDim(null);
      onNotify?.(
        t('sketch.dim.setTitle', { value: parsed.value }),
        parsed.expression ? t('sketch.dim.setEvaluated', { expr: parsed.expression }) : undefined,
      );
      return;
    }
    if (inlineDim.kind === 'circle-diameter') {
      const target = shapes[inlineDim.shapeIndex];
      if (!target || target.kind !== 'circle') {
        setInlineDim(null);
        return;
      }
      if (isShapeFixed(target)) {
        setInlineDim(prev => (prev ? { ...prev, error: t('sketch.dim.fixConflictError') } : null));
        return;
      }
      const resized = applyCircleDiameterDimension(target, parsed.value);
      const updated = {
        ...resized,
        dimHints: { ...(resized.dimHints ?? {}), diameter: parsed.expression ?? String(parsed.value) },
        ...(parsed.expression ? { expressions: { ...(resized.expressions ?? {}), diameter: parsed.expression } } : {}),
      };
      const nextShapes = shapes.map((sh, i) => (i === inlineDim.shapeIndex ? updated : sh));
      applyShapesUpdate(nextShapes, { activeIndex: inlineDim.shapeIndex });
      setInlineDim(null);
      onNotify?.(
        t('sketch.dim.setTitle', { value: parsed.value }),
        parsed.expression ? t('sketch.dim.setEvaluated', { expr: parsed.expression }) : undefined,
      );
      return;
    }
    if (inlineDim.kind === 'arc-radius') {
      const constrainedArc = applyInlineArcRadiusDimensionToShapes(
        shapes,
        networkRef.current,
        inlineDim.segmentId,
        parsed.value,
        { expression: parsed.expression ?? undefined },
      );
      if (constrainedArc.handled) {
        if (!constrainedArc.ok) {
          setInlineDim(prev => (prev ? { ...prev, error: constrainedArc.reason } : null));
          return;
        }
        applyShapesUpdate(constrainedArc.nextShapes, { activeIndex: constrainedArc.shapeIndex });
        setInlineDim(null);
        onNotify?.(
          t('sketch.dim.setTitle', { value: parsed.value }),
          parsed.expression ? t('sketch.dim.setEvaluated', { expr: parsed.expression }) : t('sketch.dim.setUpdated'),
        );
        return;
      }
      const appliedArc = applyInlineArcRadiusDimension(networkRef.current, inlineDim.segmentId, parsed.value);
      if (!appliedArc.ok) {
        setInlineDim(prev => (prev ? { ...prev, error: appliedArc.reason } : null));
        return;
      }
      networkRef.current = appliedArc.next;
      setNetwork(appliedArc.next);
      commitNetworkToSketch(appliedArc.next);
      setInlineDim(null);
      onNotify?.(
        t('sketch.dim.setTitle', { value: parsed.value }),
        parsed.expression ? t('sketch.dim.setEvaluated', { expr: parsed.expression }) : t('sketch.dim.setUpdated'),
      );
      return;
    }
    const constrained = applyInlineSegmentDimensionToShapes(
      shapes,
      networkRef.current,
      inlineDim.segmentId,
      parsed.value,
      { expression: parsed.expression ?? undefined },
    );
    if (constrained.handled) {
      if (!constrained.ok) {
        setInlineDim(prev => (prev ? { ...prev, error: constrained.reason } : null));
        return;
      }
      applyShapesUpdate(constrained.nextShapes, { activeIndex: constrained.shapeIndex });
      setInlineDim(null);
      onNotify?.(
        t('sketch.dim.setTitle', { value: parsed.value }),
        parsed.expression
          ? t('sketch.dim.setEvaluated', { expr: parsed.expression })
          : t('sketch.dim.setUpdated'),
      );
      return;
    }
    const applied = applyInlineSegmentDimension(networkRef.current, inlineDim.segmentId, parsed.value);
    if (!applied.ok) {
      setInlineDim(prev => (prev ? { ...prev, error: applied.reason } : null));
      return;
    }
    networkRef.current = applied.next;
    setNetwork(applied.next);
    commitNetworkToSketch(applied.next);
    setInlineDim(null);
    onNotify?.(
      t('sketch.dim.setTitle', { value: parsed.value }),
      parsed.expression
        ? t('sketch.dim.setEvaluated', { expr: parsed.expression })
        : t('sketch.dim.setUpdated'),
    );
  }, [applyShapesUpdate, commitNetworkToSketch, inlineDim, onDeclareParameter, onNotify, parameters, shapes, t]);

  const topologySummary = useMemo(() => classifyVectorNetworkTopologyNodes(network), [network]);
  const isDimensionMode = sketch.tool === 'dimension' && activeMode === null;
  const hasDiagnosticMarkers = Boolean(diagnostics && diagnostics.totalIssueCount > 0);
  const hasAlwaysOnRegionShade = regionShadeEnabled && regionShadeEval.regions.length > 0;
  const showInteractiveSvg = (activeMode !== null || activeModifyPill !== null || isDimensionMode || isSelectDirect || symmetryAxis !== 'off' || hasDiagnosticMarkers || hasAlwaysOnRegionShade || topologySummary.branchCount > 0) && width > 0 && height > 0;

  useEffect(() => {
    if (!hasAlwaysOnRegionShade || activeMode !== null || isSelectDirect || spacePanActive) return;
    const onMove = (ev: PointerEvent) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) {
        return;
      }
      const pt = unproject(ev.clientX, ev.clientY);
      if (pt) setHoverWorld(pt);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [activeMode, hasAlwaysOnRegionShade, isSelectDirect, spacePanActive, unproject]);
  const svgCapturesBackground = !spacePanActive && (activeMode === 'pen' || activeMode === 'pencil' || activeMode === 'regular-polygon' || activeMode === 'paint-bucket' || activeMode === 'fillet' || activeModifyPill !== null || isSelectDirect || isDragging);
  const modifyStepHintKey: StudioMessageKey | null = useMemo(() => {
    if (activeModifyPill === 'offset') {
      const hasTargets = (modifyTargetIndices ?? []).some(i => i >= 0 && i < shapes.length);
      return hasTargets ? 'sketch.modify.hint.offsetStep2' : 'sketch.modify.hint.offsetStep1';
    }
    if (activeModifyPill === 'mirror') {
      const hasTargets = (modifyTargetIndices ?? []).some(i => i >= 0 && i < shapes.length);
      return hasTargets ? 'sketch.modify.hint.mirrorStep2' : 'sketch.modify.hint.mirrorStep1';
    }
    if (activeModifyPill === 'pattern') {
      return patternDraft?.mode === 'circular' ? 'sketch.pattern.circularHint' : 'sketch.pattern.hint';
    }
    if (activeModifyPill === 'project-3d') {
      return 'sketch.project3d.hint';
    }
    if (activeModifyPill === 'blend') {
      return 'sketch.blend.hint';
    }
    return null;
  }, [activeModifyPill, modifyTargetIndices, shapes.length]);

  const modifyHoverPreview = useMemo(() => {
    if (!activeModifyPill) return null;
    if (activeModifyPill === 'project-3d') {
      if (bodies.length === 0) return null;
      if (project3DMode === 'intersect') {
        const sliced = intersectBodiesWithSketchPlane(bodies, sketch.plane, {
          hiddenBodies,
          construction: project3DConstruction,
        });
        return sliced.length > 0 ? { kind: 'project-3d' as const, shapes: sliced, axisLine: null } : null;
      }
      if (!hoverWorld) return null;
      const picked = pick3DEntityOnSketchPlane(
        bodies,
        sketch.plane,
        hoverWorld,
        Math.max(snapTolMm * 2.2, 5),
        project3DMode,
        { hiddenBodies, construction: project3DConstruction },
      );
      return picked ? { kind: 'project-3d' as const, shapes: picked.shapes, axisLine: null } : null;
    }
    if (activeModifyPill === 'pattern' && patternDraft) {
      const targets = validSelectedIndices.length > 0 ? validSelectedIndices : shapes.length > 0 ? [shapes.length - 1] : [];
      if (targets.length === 0) return null;
      const res =
        patternDraft.mode === 'linear'
          ? applyLinearSketchPattern2D(shapes, {
              targetIndices: targets,
              countX: patternDraft.count,
              spacingX: patternDraft.dxMm,
              countY: patternDraft.countY,
              spacingY: patternDraft.dyMm,
            })
          : applyCircularSketchPattern2D(shapes, {
              targetIndices: targets,
              center: [patternDraft.centerX ?? 0, patternDraft.centerY ?? 0],
              count: patternDraft.count,
              totalAngleDeg: patternDraft.totalAngleDeg,
            });
      if (!res.ok) return null;
      return {
        kind: 'pattern' as const,
        shapes: res.addedIndices.map(i => res.shapes[i]).filter(Boolean),
        axisLine: null,
      };
    }
    if (activeModifyPill === 'blend' && blendDraft) {
      const baseSel = (modifyTargetIndices ?? validSelectedIndices).filter(i => i >= 0 && i < shapes.length);
      let pair = resolveSketch2DBlendTargetIndices(shapes, baseSel);
      if (!pair && baseSel.length === 1 && hoverWorld) {
        const hoverHit = hitTestSketchShape(shapes, hoverWorld, Math.max(snapTolMm * 2.0, 4));
        if (hoverHit !== null && hoverHit !== baseSel[0]) {
          pair = resolveSketch2DBlendTargetIndices(shapes, [baseSel[0]!, hoverHit]);
        }
      }
      if (!pair) return null;
      const evaluated = evaluateSketch2DBlendPair(shapes[pair[0]]!, shapes[pair[1]]!, blendDraft);
      if (!evaluated.ok) return null;
      return {
        kind: 'blend' as const,
        shapes: [evaluated.resultShape],
        axisLine: null,
      };
    }
    if (activeModifyPill === null && liveScalePreviewFactor !== null) {
      const scaledPreview = computeScalePreviewShapes(shapes, validSelectedIndices, liveScalePreviewFactor);
      if (scaledPreview) {
        return {
          kind: 'scale' as const,
          shapes: scaledPreview.shapes,
          axisLine: null as readonly [P2, P2] | null,
        };
      }
    }
    if (!hoverWorld) return null;
    const activeTargets = (modifyTargetIndices ?? []).filter(i => i >= 0 && i < shapes.length);
    if (activeTargets.length === 0) return null;
    if (activeModifyPill === 'offset') {
      const preview = resolveOffsetPreviewState(offsetDistInput, offsetDir);
      if (!preview.valid) return null;
      const res = offsetSelectedShapes(shapes, activeTargets, preview.signedDist);
      if (!res.ok) return null;
      return {
        kind: 'offset' as const,
        shapes: res.addedIndices.map(i => res.shapes[i]).filter(Boolean),
        axisLine: null as readonly [P2, P2] | null,
      };
    }
    if (activeModifyPill === 'mirror') {
      const axisLine = resolveMirrorLineForCanvasClick(shapes, activeTargets, hoverWorld, Math.max(snapTolMm * 2.0, 4));
      if (!axisLine) return null;
      const res = mirrorCopyShapesAcrossLine(shapes, activeTargets, axisLine[0], axisLine[1]);
      if (!res.ok) return null;
      return {
        kind: 'mirror' as const,
        shapes: res.addedIndices.map(i => res.shapes[i]).filter(Boolean),
        axisLine,
      };
    }
    return null;
  }, [activeModifyPill, blendDraft, bodies, hiddenBodies, hoverWorld, liveScalePreviewFactor, modifyTargetIndices, offsetDir, offsetDistInput, patternDraft, project3DConstruction, project3DMode, shapes, sketch.plane, snapTolMm, validSelectedIndices]);

  const filletCorners = useMemo(
    () => (activeMode === 'fillet' ? collectFilletableSketchCorners(sketch) : []),
    [activeMode, sketch],
  );
  const filletHoverPreview = useMemo(() => {
    if (activeMode !== 'fillet' || !hoverWorld) return null;
    const cornerTol = Math.max(snapTolMm * 1.4, 2.5);
    let target = findFilletCornerTarget(sketch, hoverWorld, cornerTol);
    if (!target && filletFirstSegment) {
      const hoverSeg = findFilletSegmentHit(sketch, hoverWorld, cornerTol);
      if (hoverSeg) {
        target = resolveFilletCornerFromTwoSegments(sketch, filletFirstSegment, hoverSeg);
      }
    }
    if (!target) return null;
    return cornerBlendKind === 'chamfer'
      ? evaluateInteractiveCornerChamfer(sketch, target, filletRadiusMm)
      : evaluateInteractiveCornerFillet(sketch, target, filletRadiusMm);
  }, [activeMode, cornerBlendKind, filletFirstSegment, filletRadiusMm, hoverWorld, sketch, snapTolMm]);
  const smartGapGroup = useMemo(
    () => (isSelectDirect && !isPathEditing && validSelectedIndices.length >= 2 ? detectSmartGapHandles(shapes, validSelectedIndices) : null),
    [isPathEditing, isSelectDirect, shapes, validSelectedIndices],
  );
  const redlineGuides = useMemo(() => {
    if (!isSelectDirect || !altHeld || isDragging || !selectionBounds || !hoverWorld) return [];
    const hoverIdx = hitTestSketchShape(shapes, hoverWorld, snapTolMm * 0.75);
    if (hoverIdx !== null && validSelectedIndices.includes(hoverIdx)) return [];
    const targetBox = hoverIdx !== null ? computeShapeBounds(shapes[hoverIdx]) : ORIGIN_BOX;
    if (!targetBox) return [];
    return computeAltRedlineGuides(selectionBounds, targetBox);
  }, [altHeld, hoverWorld, isDragging, isSelectDirect, selectionBounds, shapes, snapTolMm, validSelectedIndices]);
  const topHudReadout =
    activeGapReadout !== null
      ? `Gap ${activeGapReadout}`
      : activeScaleFactor !== null
        ? `${activeScaleFactor.toFixed(2)}×`
        : activeRotationDeg !== null
          ? `∠ ${activeRotationDeg.toFixed(1)}°`
          : bendFeedback?.readout ?? cornerReadout ?? null;
  const liveCursorHudText =
    activeGapReadout !== null
      ? `Gap ${activeGapReadout}`
      : activeScaleFactor !== null
        ? `${activeScaleFactor.toFixed(2)}×`
        : activeRotationDeg !== null
          ? `∠ ${activeRotationDeg.toFixed(1)}°`
          : bendFeedback?.readout ?? cornerReadout ?? (activeMode === 'fillet' && filletHoverPreview ? (filletHoverPreview.ok ? `${cornerBlendKind === 'chamfer' ? 'C' : 'R'} ${filletRadiusMm} mm` : filletHoverPreview.reason) : null) ?? (activeMode === 'paint-bucket' && !regionShadeEval.hoveredRegion ? paintHover.hoverReadout : null);
  const liveCursorScreen = hoverWorld ? project(hoverWorld) : null;
  const inlineDimScreen = inlineDim ? project(inlineDim.worldAnchor) : null;
  const midPathInsertPreview = useMemo(() => {
    if (isDragging || spacePanActive || !hoverWorld || effectiveSuppressSnap) return null;
    if (activeMode === 'pen') {
      return findMidPathInsertTarget(network, hoverWorld, snapTolMm);
    }
    if (isPathEditing && !pathEditCircle && !pathEditSlot) {
      return findMidPathInsertTarget(network, hoverWorld, snapTolMm, pathEditVisibleSegments);
    }
    return null;
  }, [activeMode, effectiveSuppressSnap, hoverWorld, isDragging, isPathEditing, network, pathEditCircle, pathEditSlot, pathEditVisibleSegments, snapTolMm, spacePanActive]);

  const cursorInferenceSummary = useMemo(
    () =>
      resolveNearCursorInferenceGlyphs({
        hoverWorld: !isDragging && !spacePanActive ? hoverWorld : null,
        net: network,
        shapes,
        smartGuides: smartGuidesResult.guides,
        lockedModelSnaps: smartGuidesResult.lockedPoints,
        midPathInsert: midPathInsertPreview,
        isPenMode: activeMode === 'pen',
        tolMm: snapTolMm,
        suppressed: effectiveSuppressSnap,
      }),
    [activeMode, effectiveSuppressSnap, hoverWorld, isDragging, midPathInsertPreview, network, shapes, smartGuidesResult.guides, smartGuidesResult.lockedPoints, snapTolMm, spacePanActive],
  );
  const activePathVertex = useMemo(() => {
    if (!isPathEditing || network.selectedVertexIds.length !== 1) return null;
    const vid = network.selectedVertexIds[0];
    const vert = network.vertices.find(v => v.id === vid) ?? null;
    if (!vert) return null;
    const hasBezier = network.segments.some(
      s => s.kind === 'cubic-bezier' && (s.startVertexId === vid || s.endVertexId === vid),
    );
    return hasBezier ? vert : null;
  }, [isPathEditing, network]);

  return { handleSvgPointerMove, handleSvgPointerUp, handleCommitInlineDim, topologySummary, isDimensionMode, showInteractiveSvg, svgCapturesBackground, modifyStepHintKey, modifyHoverPreview, filletCorners, filletHoverPreview, smartGapGroup, redlineGuides, topHudReadout, liveCursorHudText, liveCursorScreen, inlineDimScreen, midPathInsertPreview, cursorInferenceSummary, activePathVertex };
}
