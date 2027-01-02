import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import { addSketchOffset, type P2, type SketchMirrorRelation, type SketchShape, type SketchState, type SketchTool } from '@barocss/cad-model/sketch';
import { clickCanvasPaintBucket, computePenSmartGuides, evaluateCanvasPaintBucketHover, penEndChain, penPlaceVertexWithSymmetry, resolveSelectedCornerVertexIndices, unifySketchVectorNetwork, type CanvasBendFeedback, type CanvasVectorNetwork, type CanvasVectorTool, type SymmetryAxis, type TangentSymmetryMode, type VertexTapSample } from '../sketch/canvasVectorNetwork';
import { altClickBucketDissolveWall, deleteAndHealNetworkVertices, findMidPathInsertTarget, healDeleteSegmentWithRegionRetention, joinVectorNetworkSelection, setVertexTangentSymmetry, type OpenEndpointWeldTarget } from '../sketch/sketchVectorWaveA';
import { outlineStrokeToClosedProfile } from '../sketch/sketchVectorWaveB';
import { applySliceToSketchState, canSliceSketchShapes, getSketchDerivedOps } from '../sketch/vectorNetworkSketch';
import { activateSelectedShapeInSketch, classifyOffsetDirectionForPoint, computeSelectionBounds, deleteSelectedShapes, flipSelectedShapes, getSketchShapes, hitTestSketchShape, isShapeFixed, mirrorCopySelectedShapes, mirrorCopyShapesAcrossLine, offsetSelectedShapes, pickSketchShapeOrSegmentAtPoint, resolveMirrorAxisForMode, resolveMirrorLineForCanvasClick, resolveOffsetPreviewState, snapPointToModelTargets, translateSelectedShapes, type ModelSnapTarget2D, type SketchMirrorAxisMode, type SmartAlignmentGuide, type StepRepeatDelta } from '../sketch/sketch2dTransform';
import { requestSketchScaleInputFocus, useLiveSketchScalePreviewFactor } from '../sketch/sketchScalePreviewState';
import {
  applyAssociativeMirror2D,
  createAssociativeCircularPatternOnSketch,
  createAssociativeLinearPatternOnSketch,
} from '../sketch/sketchPattern2d';
import { SKETCH_OPEN_MODIFY_PILL_EVENT } from '../app/sketchPaletteCommands';
import { executeProject3DToSketch, pick3DEntityOnSketchPlane, type Project3DMode, type Selected3DRefs } from '../sketch/project3dToSketch';
import { getSketchProjectedRefs, mergeProjectedRefs, withSketchProjectedRefs } from '../sketch/associativeProjection';
import { addSketchGeometricConstraint, applyShapesToSketch, clampRegularPolygonSides, computeShapeBounds, createRegularPolygonShape, DEFAULT_REGULAR_POLYGON_SIDES } from '../sketch/sketch2dTransform';
import type { SketchProjectedRef } from '@barocss/cad-model/doc';
import { applySketch2DBlendSelection, type Sketch2DBlendConfig } from '../sketch/sketch2dBlend';
import { canCaptureInstantPostDrawSizing, closeActiveOpenSketchChain, finishActiveOpenSketchChain, hasActiveOpenSketchChain } from '../sketch/sketchUxV2';
import { downloadCleanSketchDxf, exportCleanSketchStateDxf } from '../sketch/cleanSketchDxf';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { resolvePreselectedParallelDimension, type TwoSegmentParallelDimInput } from '../viewport/crossShapeDimension';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getSketchGeometricConstraints, withSketchGeometricConstraints } from '../sketch/sketch2dTransformCore';
import { pickSubEntityForArmedConstraint, requiredEntityCountForConstraint, type AdaptiveConstraintId } from '../sketch/constraintContextBar';
import { checkConstrainedNudgeLock, computeArrowNudgeDelta, computeArrowNudgeStep, computeTouchHitToleranceMm, formatNudgeReadout, nudgeVectorNetworkVertices, resolveSelectedPolygonPointIndices, resolveSketchPhysicalKeyAction, TOUCH_ERGONOMICS_CONSTANTS, type TouchLoupeState } from '../sketch/sketchErgonomics';
import type { SketchDiagnosticRepairAction, SketchDiagnosticsReport } from '../sketch/sketchDiagnostics';
import { classifySketchRegionsForShade, formatExtrudeDepthMm, formatRegionHoverLabel, normalizeExtrudeDepthDraft, parseLiveExtrudeDepthDraft, SKETCH_REGION_SHADE_DEFAULTS, toggleSketchRegionBossHole, type InSketchExtrudeOp, type InSketchExtrudePreviewState } from '../sketch/sketchRegionShade';
import { isSnapSuppressedByModifier, penSplitAndConnectSegment, smartDeleteSelectedVertices } from '../sketch/sketchNodeTopology';
import { SketchToolDock, type OutlineStrokePillConfig, type Pattern2DPillConfig } from './SketchToolDock';
import type { ModifyInlinePillKind } from '../sketch/sketchToolDockModel';
import { DEFAULT_SKETCH_FILLET_RADIUS_MM, collectFilletableSketchCorners, evaluateInteractiveCornerChamfer, evaluateInteractiveCornerFillet, findFilletCornerTarget, findFilletSegmentHit, resolveFilletCornerFromTwoSegments, type FilletSegmentHit } from '../sketch/sketchCornerFillet';
import { CanvasVnContextMenuItems } from './CanvasVnContextMenuItems';
import { CanvasVnInlinePopovers } from './CanvasVnInlinePopovers';
import { CanvasVnTransformAndDiagnosticsSvg } from './CanvasVnTransformAndDiagnosticsSvg';
import { CanvasVnSlotAndGuidesSvg } from './CanvasVnSlotAndGuidesSvg';
import { CanvasVnSegmentsAndVerticesSvg } from './CanvasVnSegmentsAndVerticesSvg';
import { CanvasVnDefsAndRegionsSvg } from './CanvasVnDefsAndRegionsSvg';
import { useCanvasVnPointerMoveAndUp } from './useCanvasVnPointerMoveAndUp';
import { useCanvasVnGuidesAndConstraints } from './useCanvasVnGuidesAndConstraints';
import { readSharedSketchClipboard, useCanvasVnSnapAndClipboard } from './useCanvasVnSnapAndClipboard';

export interface CanvasVectorNetworkOverlayProps {
  readonly sketch: SketchState;
  readonly activeMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly spacePanActive?: boolean;
  readonly parameters?: Readonly<Record<string, number>>;
  readonly bodies?: readonly BodyResult[];
  readonly hiddenBodies?: ReadonlySet<number>;
  readonly selection3D?: Selected3DRefs;
  readonly onDeclareParameter?: (name: string, value: number, rawExpr: string | null) => void;
  readonly fileName?: string;
  readonly modelSnapTargets?: readonly ModelSnapTarget2D[];
  readonly selectedShapeIndices: readonly number[];
  readonly hoveredShapeIndex?: number | null;
  readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
  readonly toolLocked?: boolean;
  readonly onToggleToolLocked?: () => void;
  readonly centerRectangleMode?: boolean;
  readonly onChangeCenterRectangleMode?: (next: boolean) => void;
  readonly instantSizingIndex?: number | null;
  readonly onClearInstantSizing?: () => void;
  readonly autoPathEditTarget?: number | null;
  readonly onConsumeAutoPathEdit?: () => void;
  readonly diagnostics?: SketchDiagnosticsReport | null;
  readonly focusedDiagnosticId?: string | null;
  readonly onApplyDiagnosticRepair?: (repair: SketchDiagnosticRepairAction) => void;
  readonly regionShadeEnabled?: boolean;
  readonly onToggleRegionShade?: () => void;
  readonly extrudePreview?: InSketchExtrudePreviewState | null;
  readonly onToggleExtrudePreview?: () => void;
  readonly onFinishSketch?: () => void;
  readonly onFinishAndExtrude?: () => void;
  readonly onChangeExtrudePreview?: (patch: Partial<InSketchExtrudePreviewState>) => void;
  readonly onApplyExtrudePreview?: () => void;
  readonly onCloseExtrudePreview?: () => void;
  readonly onChangeMode: (next: CanvasVectorTool | null) => void;
  readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onOpenParametricProfile?: (kind: import('@barocss/cad-model/sketch').ParametricSketchProfileKind) => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  readonly onCommitSketchHistory?: (before: SketchState, after: SketchState) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
  readonly width: number;
  readonly height: number;
  readonly project: (pt: P2) => readonly [number, number];
  readonly unproject: (clientX: number, clientY: number) => P2 | null;
  readonly onWheelPassthrough?: (event: React.WheelEvent<SVGSVGElement>) => void;
  readonly onPointerPassthrough?: {
    readonly onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => void;
    readonly onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => void;
    readonly onPointerUp: (event: React.PointerEvent<SVGSVGElement>) => void;
  };
}

import { ORIGIN_BOX, TRANSFORM_HANDLE_CURSOR, ringToProjectedPoints, segmentToProjectedPath, type DragState, type InlineDimEditorState } from './canvasVectorNetworkTypes';
export {
  ORIGIN_BOX,
  TRANSFORM_HANDLE_CURSOR,
  ringToProjectedPoints,
  segmentToProjectedPath,
  type DragState,
  type InlineDimEditorState,
};

export const CanvasVectorNetworkOverlay = memo(function CanvasVectorNetworkOverlay({
  sketch,
  activeMode,
  snapStep,
  symmetryAxis,
  spacePanActive = false,
  parameters = {},
  bodies = [],
  hiddenBodies,
  selection3D,
  onDeclareParameter,
  fileName,
  modelSnapTargets = [],
  selectedShapeIndices,
  hoveredShapeIndex = null,
  onChangeSelectedShapes,
  toolLocked = false,
  onToggleToolLocked,
  centerRectangleMode = false,
  onChangeCenterRectangleMode,
  instantSizingIndex = null,
  onClearInstantSizing,
  autoPathEditTarget = null,
  onConsumeAutoPathEdit,
  diagnostics = null,
  focusedDiagnosticId = null,
  onApplyDiagnosticRepair,
  regionShadeEnabled = true,
  onToggleRegionShade,
  extrudePreview = null,
  onToggleExtrudePreview,
  onFinishSketch,
  onFinishAndExtrude,
  onChangeExtrudePreview,
  onApplyExtrudePreview,
  onCloseExtrudePreview,
  onChangeMode,
  onChangeSymmetryAxis,
  onTriggerTraceImage,
  onOpenParametricProfile,
  onSelectSketchTool,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onUpdateSketch,
  onCommitSketchHistory,
  onNotify,
  width,
  height,
  project,
  unproject,
  onWheelPassthrough,
  onPointerPassthrough,
}: CanvasVectorNetworkOverlayProps) {
  const middlePanActiveRef = useRef(false);
  const t = useStudioT();
  const [network, setNetwork] = useState<CanvasVectorNetwork>(() => unifySketchVectorNetwork(sketch).network);
  const [hoverWorld, setHoverWorld] = useState<P2 | null>(null);
  const [suppressGuides, setSuppressGuides] = useState(false);
  const [filletRadiusMm, setFilletRadiusMm] = useState<number>(DEFAULT_SKETCH_FILLET_RADIUS_MM);
  const [chamferDistanceMm, setChamferDistanceMm] = useState<number>(DEFAULT_SKETCH_FILLET_RADIUS_MM);
  const [cornerBlendKind, setCornerBlendKindState] = useState<'fillet' | 'chamfer'>('fillet');
  const activeCornerValueMm = cornerBlendKind === 'chamfer' ? chamferDistanceMm : filletRadiusMm;
  const filletRadiusRef = useRef<number>(activeCornerValueMm);
  filletRadiusRef.current = activeCornerValueMm;
  const cornerBlendKindRef = useRef<'fillet' | 'chamfer'>('fillet');
  cornerBlendKindRef.current = cornerBlendKind;
  const handleChangeFilletRadiusMm = useCallback((nextRadius: number) => {
    filletRadiusRef.current = nextRadius;
    if (cornerBlendKindRef.current === 'chamfer') {
      setChamferDistanceMm(nextRadius);
    } else {
      setFilletRadiusMm(nextRadius);
    }
  }, []);
  const setCornerBlendKind = useCallback((nextKind: 'fillet' | 'chamfer') => {
    cornerBlendKindRef.current = nextKind;
    setCornerBlendKindState(nextKind);
    setFilletFirstSegment(null);
    setCornerReadout(null);
    setNudgeReadout(null);
  }, []);
  const [filletFirstSegment, setFilletFirstSegment] = useState<FilletSegmentHit | null>(null);
  const [activeModifyPill, setActiveModifyPillState] = useState<ModifyInlinePillKind>(null);
  const [pendingConstraintId, setPendingConstraintId] = useState<AdaptiveConstraintId | null>(null);
  const [modifyTargetIndices, setModifyTargetIndices] = useState<readonly number[] | null>(null);
  const [offsetDistInput, setOffsetDistInput] = useState('2');
  const [offsetDir, setOffsetDir] = useState<'outward' | 'inward'>('outward');
  const [mirrorAssociative, setMirrorAssociative] = useState(true);
  const [mirrorAxisMode, setMirrorAxisMode] = useState<SketchMirrorAxisMode>('bounds');
  const [pickedMirrorAxisLine, setPickedMirrorAxisLine] = useState<readonly [P2, P2] | null>(null);
  const mirrorRelationsRef = useRef<readonly SketchMirrorRelation[]>([]);
  const [inkBeautifyEnabled, setInkBeautifyEnabled] = useState(true);
  const [patternDraft, setPatternDraft] = useState<Pattern2DPillConfig>({
    mode: 'linear',
    count: 4,
    countY: 1,
    dxMm: 25,
    dyMm: 25,
    totalAngleDeg: 360,
    centerX: 0,
    centerY: 0,
  });
  const [project3DMode, setProject3DMode] = useState<Project3DMode>('edges');
  const [project3DConstruction, setProject3DConstruction] = useState(false);
  const [blendDraft, setBlendDraft] = useState<Sketch2DBlendConfig>({
    mode: 'closed-loft',
    capStyle: 'tangent',
    tension: 0.4,
  });

  const latestValidSelectedRef = useRef<readonly number[]>([]);
  const handleChangeActiveModifyPill = useCallback((next: ModifyInlinePillKind) => {
    setActiveModifyPillState(next);
    if (next !== null) {
      const sel = latestValidSelectedRef.current;
      setModifyTargetIndices(sel.length > 0 ? [...sel] : null);
    } else {
      setModifyTargetIndices(null);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenModifyPill = (event: Event) => {
      const detail = (event as CustomEvent<ModifyInlinePillKind>).detail;
      if (!detail) return;
      onSelectSketchTool('select');
      onChangeMode('select');
      handleChangeActiveModifyPill(detail);
    };
    window.addEventListener(SKETCH_OPEN_MODIFY_PILL_EVENT, onOpenModifyPill);
    return () => window.removeEventListener(SKETCH_OPEN_MODIFY_PILL_EVENT, onOpenModifyPill);
  }, [handleChangeActiveModifyPill, onChangeMode, onSelectSketchTool]);

  useEffect(() => {
    if (activeMode !== 'fillet' && filletFirstSegment !== null) {
      setFilletFirstSegment(null);
    }
  }, [activeMode, filletFirstSegment]);
  // Invalidate pending two-segment fillet pick whenever sketch geometry changes externally (e.g. Undo/Redo, #1310)
  useEffect(() => {
    setFilletFirstSegment(null);
  }, [sketch.shape, sketch.done]);
  useEffect(() => {
    if (activeMode !== null && activeMode !== 'select' && activeModifyPill !== null) {
      setActiveModifyPillState(null);
      setModifyTargetIndices(null);
    }
  }, [activeMode, activeModifyPill]);
  const [bendFeedback, setBendFeedback] = useState<CanvasBendFeedback | null>(null);
  const [cornerReadout, setCornerReadout] = useState<string | null>(null);
  const [inlineDim, setInlineDim] = useState<InlineDimEditorState | null>(null);
  const dimFirstPickArmedRef = useRef<boolean>(false);
  const dimFirstSegmentRef = useRef<TwoSegmentParallelDimInput | null>(null);
  useEffect(() => {
    if (sketch.tool !== 'dimension') {
      dimFirstPickArmedRef.current = false;
      dimFirstSegmentRef.current = null;
    }
  }, [sketch.tool]);
  const [instantSizeDraft, setInstantSizeDraft] = useState<{
    readonly shapeIndex: number;
    readonly kind: 'rectangle' | 'circle' | 'slot';
    readonly primary: string;
    readonly secondary: string;
    readonly activeField: 'primary' | 'secondary';
  } | null>(null);
  const instantPrimaryRef = useRef<HTMLInputElement | null>(null);
  const instantSecondaryRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [activeRotationDeg, setActiveRotationDeg] = useState<number | null>(null);
  const [nudgeReadout, setNudgeReadout] = useState<{ readonly label: string; readonly blocked?: boolean } | null>(null);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [touchLoupe, setTouchLoupe] = useState<TouchLoupeState | null>(null);
  const longPressTimerRef = useRef<{
    timer: ReturnType<typeof setTimeout>;
    startClient: readonly [number, number];
  } | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current.timer);
      longPressTimerRef.current = null;
    }
  }, []);

  const flashNudgeReadout = useCallback((label: string, blocked = false) => {
    if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    setNudgeReadout({ label, blocked });
    nudgeTimerRef.current = setTimeout(() => {
      nudgeTimerRef.current = null;
      setNudgeReadout(null);
    }, 1500);
  }, []);

  useEffect(() => () => {
    clearLongPressTimer();
    if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
  }, [clearLongPressTimer]);
  const [marqueeRect, setMarqueeRect] = useState<{ readonly a: P2; readonly b: P2 } | null>(null);
  const [pathEditTarget, setPathEditTarget] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [dragSnapGuides, setDragSnapGuides] = useState<readonly SmartAlignmentGuide[]>([]);
  const [lockedModelSnaps, setLockedModelSnaps] = useState<readonly ModelSnapTarget2D[]>([]);
  const [weldPreview, setWeldPreview] = useState<OpenEndpointWeldTarget | null>(null);
  const [pencilPreviewPoints, setPencilPreviewPoints] = useState<readonly P2[] | null>(null);
  const [regularPolygonSides, setRegularPolygonSides] = useState<number>(DEFAULT_REGULAR_POLYGON_SIDES);
  const [regularPolygonPreview, setRegularPolygonPreview] = useState<{
    readonly center: P2;
    readonly radiusMm: number;
    readonly startAngleRad: number;
    readonly sides: number;
  } | null>(null);
  const [activeGapReadout, setActiveGapReadout] = useState<string | null>(null);
  const [activeScaleFactor, setActiveScaleFactor] = useState<number | null>(null);
  const liveScalePreviewFactor = useLiveSketchScalePreviewFactor();
  const weldPreviewRef = useRef<OpenEndpointWeldTarget | null>(null);
  weldPreviewRef.current = weldPreview;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;
  const latestSketchRef = useRef<SketchState>(sketch);
  latestSketchRef.current = sketch;
  const dragStartSketchRef = useRef<SketchState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const lastVertexTapRef = useRef<VertexTapSample | null>(null);
  const lastVertexToggleAtRef = useRef<number>(0);
  const lastShapeTapRef = useRef<{ readonly shapeIndex: number; readonly timeMs: number; readonly clientX: number; readonly clientY: number } | null>(null);
  const lastShapeDblAtRef = useRef<number>(0);
  const selfCommitRef = useRef(false);
  const clipboardRef = useRef<readonly SketchShape[]>([]);
  const lastStepDeltaRef = useRef<StepRepeatDelta | null>(null);
  const shapes = useMemo(() => getSketchShapes(sketch), [sketch]);
  const validSelectedIndices = useMemo(
    () => selectedShapeIndices.filter(i => i >= 0 && i < shapes.length),
    [selectedShapeIndices, shapes.length],
  );
  latestValidSelectedRef.current = validSelectedIndices;
  const prevDimModeRef = useRef<boolean>(false);
  useEffect(() => {
    const enteringDim = sketch.tool === 'dimension' && activeMode === null && !prevDimModeRef.current;
    prevDimModeRef.current = sketch.tool === 'dimension' && activeMode === null;
    if (!enteringDim || sketch.editDim || validSelectedIndices.length !== 2) return;
    const pre = resolvePreselectedParallelDimension(sketch, validSelectedIndices);
    if (pre && pre.kind === 'cross-shape') {
      onUpdateSketch(prev => prev && { ...prev, picked: [], editDim: pre.editDim }, { transient: true });
    }
  }, [activeMode, onUpdateSketch, sketch, validSelectedIndices]);
  const prevShapeCountRef = useRef(shapes.length);
  useEffect(() => {
    // Prune stale associative mirror relations when shapes are removed (e.g. Undo after Mirror) so
    // subsequent Circular/Linear patterns never snap back to an undone mirror position (#1848).
    if (mirrorRelationsRef.current.length > 0) {
      const nextRels = mirrorRelationsRef.current.filter(
        rel =>
          rel.sourceShapeIndex >= 0
          && rel.sourceShapeIndex < shapes.length
          && rel.mirroredShapeIndex >= 0
          && rel.mirroredShapeIndex < shapes.length,
      );
      if (nextRels.length !== mirrorRelationsRef.current.length) {
        mirrorRelationsRef.current = nextRels;
      }
    }
    // Close active Pattern/Modify pill on external Undo that shrinks shape count so preview target
    // never jumps to an unrelated remaining shape like a spline (#1837).
    if (shapes.length < prevShapeCountRef.current && !selfCommitRef.current && activeModifyPill === 'pattern') {
      setActiveModifyPillState(null);
      setModifyTargetIndices(null);
    }
    // Sync selected shape index to the active outline after external Undo/Redo changes shape count
    // (e.g. Duplicate -> Undo -> Redo) so Inspector coordinates never stay stuck on stale indices (#1844).
    if (shapes.length !== prevShapeCountRef.current && !selfCommitRef.current) {
      const activeIdx = sketch.activeOutlineIndex;
      if (typeof activeIdx === 'number' && activeIdx >= 0 && activeIdx < shapes.length) {
        onChangeSelectedShapes([activeIdx]);
      }
    }
    prevShapeCountRef.current = shapes.length;
  }, [activeModifyPill, onChangeSelectedShapes, shapes, sketch.activeOutlineIndex]);

  const selectionBounds = useMemo(
    () => computeSelectionBounds(shapes, validSelectedIndices),
    [shapes, validSelectedIndices],
  );
  const hasLiveDerivedOps = getSketchDerivedOps(sketch).length > 0;
  const isSelectDirect =
    !spacePanActive &&
    (activeMode === 'select' ||
      activeMode === 'scale' ||
      (activeMode === null && sketch.tool === 'select' && hasLiveDerivedOps));
  const isScaleMode = activeMode === 'scale';
  const isPathEditing = isSelectDirect && pathEditTarget !== null && pathEditTarget >= 0 && pathEditTarget < shapes.length;
  const pathEditShape = isPathEditing ? shapes[pathEditTarget] : null;
  const pathEditCircle = pathEditShape?.kind === 'circle' ? pathEditShape : null;
  const pathEditSlot = pathEditShape?.kind === 'slot' ? pathEditShape : null;
  const pathEditEllipse =
    pathEditShape?.kind === 'polygon' && pathEditShape.ellipse ? pathEditShape : null;
  const pathEditSpline =
    pathEditShape?.kind === 'polygon' && pathEditShape.spline ? pathEditShape : null;

  useEffect(() => {
    if (pathEditTarget !== null && (!isSelectDirect || pathEditTarget < 0 || pathEditTarget >= shapes.length)) {
      setPathEditTarget(null);
    }
  }, [isSelectDirect, pathEditTarget, shapes.length]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('blur', close);
    };
  }, [contextMenu]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => { if (e.key === 'Alt') setAltHeld(true); };
    const onUp = (e: KeyboardEvent) => { if (e.key === 'Alt') setAltHeld(false); };
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const { snapTolMm, pxPerMm, commitNetworkToSketch, applyShapesUpdate, enterPathEditMode, exitPathEditMode, handleCopySelected, handlePasteClipboard, handleDuplicateSelected, handleFlipSelected, handleToggleSelectedConstruction } = useCanvasVnSnapAndClipboard({ sketch, activeMode, onChangeSelectedShapes, onChangeMode, onSelectSketchTool, onToggleConstruction, onUpdateSketch, onNotify, project, t, setNetwork, setHoverWorld, setBendFeedback, setCornerReadout, inlineDim, setInlineDim, setActiveRotationDeg, pathEditTarget, setPathEditTarget, setContextMenu, setDragSnapGuides, networkRef, latestSketchRef, dragStateRef, selfCommitRef, clipboardRef, lastStepDeltaRef, mirrorRelationsRef, shapes, validSelectedIndices, isPathEditing });

  const handleRequestFilletPathEdit = useCallback((kind?: 'fillet' | 'chamfer') => {
    const isChamfer = (kind ?? cornerBlendKind) === 'chamfer';
    const corners = collectFilletableSketchCorners(latestSketchRef.current);
    if (corners.length === 0) {
      onNotify?.(
        t(isChamfer ? 'sketch.modify.toast.chamferNeedShape' : 'sketch.modify.toast.filletNeedShape'),
        t('sketch.modify.toast.filletNeedShapeDesc'),
      );
      return;
    }
    setPathEditTarget(null);
    setFilletFirstSegment(null);
    onSelectSketchTool('select');
    onChangeMode('fillet');
    onNotify?.(
      t(isChamfer ? 'sketch.modify.toast.chamferReady' : 'sketch.modify.toast.filletReady'),
      isChamfer ? `C${filletRadiusMm} mm` : `R${filletRadiusMm} mm`,
    );
  }, [cornerBlendKind, filletRadiusMm, onChangeMode, onNotify, onSelectSketchTool, t]);

  const applyLinkedOrDirectOffset = useCallback(
    (sourceShapes: readonly SketchShape[], targetIndices: readonly number[], signedDistanceMm: number): { readonly ok: true; readonly addedIndices: number[] } | { readonly ok: false } => {
      const targets = targetIndices.length > 0
        ? targetIndices.filter(i => i >= 0 && i < sourceShapes.length)
        : sourceShapes.length > 0 ? [sourceShapes.length - 1] : [];
      if (targets.length === 0 || !Number.isFinite(signedDistanceMm) || Math.abs(signedDistanceMm) < 1e-6) {
        return { ok: false };
      }
      // Prefer parametric kernel `addSketchOffset` for single-target offsets so resizing the
      // source rectangle updates its offset loop automatically instead of crossing (#2059).
      if (targets.length === 1) {
        const cur = latestSketchRef.current;
        const idx = targets[0]!;
        const targetShape = sourceShapes[idx];
        const isOpenTarget = Boolean(targetShape && targetShape.kind === 'polygon' && !targetShape.closed);
        const added = addSketchOffset(
          [...sourceShapes],
          cur.offsets,
          cur.offsetSeq,
          idx,
          { distance: Math.abs(signedDistanceMm), side: signedDistanceMm >= 0 ? 'out' : 'in' },
          parameters ?? {},
          { skipProfileCheck: Boolean(cur.band) || isOpenTarget || sourceShapes.length > 1 },
        );
        if (added.ok && added.shapes.length > sourceShapes.length) {
          const addedIndices: number[] = [];
          for (let k = sourceShapes.length; k < added.shapes.length; k++) addedIndices.push(k);
          onUpdateSketch(prev => {
            if (!prev) return prev;
            const next = applyShapesToSketch(prev, added.shapes, addedIndices[addedIndices.length - 1]);
            const withLinks: SketchState = {
              ...next,
              offsets: added.offsets,
              offsetSeq: added.offsetSeq,
            };
            latestSketchRef.current = withLinks;
            return withLinks;
          });
          return { ok: true, addedIndices };
        }
      }
      const res = offsetSelectedShapes(sourceShapes, targets, signedDistanceMm);
      if (!res.ok) return { ok: false };
      applyShapesUpdate(res.shapes);
      return { ok: true, addedIndices: res.addedIndices };
    },
    [applyShapesUpdate, onUpdateSketch, parameters],
  );

  const handleApplyModifyOffset = useCallback(
    (signedDistanceMm: number) => {
      const res = applyLinkedOrDirectOffset(shapes, validSelectedIndices, signedDistanceMm);
      if (!res.ok) {
        onNotify?.(t('sketch.modify.toast.offsetFailed'), t('sketch.modify.toast.offsetFailedDesc'));
        return;
      }
      onChangeSelectedShapes(res.addedIndices);
      const dir = signedDistanceMm >= 0 ? t('sketch.modify.pill.outward') : t('sketch.modify.pill.inward');
      const dist = String(Math.round(Math.abs(signedDistanceMm) * 100) / 100);
      onNotify?.(
        t('sketch.modify.toast.offsetApplied'),
        t('sketch.modify.toast.offsetAppliedDesc', { dir, dist }),
      );
    },
    [applyLinkedOrDirectOffset, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices],
  );

  const handleApplyModifyMirror = useCallback(
    (action: 'mirror-h' | 'mirror-v' | 'flip-h' | 'flip-v') => {
      const targets = validSelectedIndices.length > 0
        ? validSelectedIndices
        : shapes.length > 0 ? [shapes.length - 1] : [];
      if (targets.length === 0) {
        onNotify?.(t('sketch.modify.toast.mirrorNeedShape'), t('sketch.modify.toast.mirrorNeedShapeDesc'));
        return;
      }
      if (action === 'flip-h' || action === 'flip-v') {
        const nextShapes = flipSelectedShapes(shapes, targets, action === 'flip-h' ? 'horizontal' : 'vertical');
        applyShapesUpdate(nextShapes);
        onChangeSelectedShapes(targets);
        const label = action === 'flip-h' ? t('sketch.modify.pill.flipH') : t('sketch.modify.pill.flipV');
        onNotify?.(t('sketch.modify.toast.mirrorApplied'), t('sketch.modify.toast.mirrorAppliedDesc', { action: label }));
        return;
      }
      if (mirrorAxisMode === 'pick-line' && !pickedMirrorAxisLine) {
        setModifyTargetIndices(targets);
        onNotify?.(t('sketch.modify.mirror'), t('sketch.modify.pill.mirrorPickLineHint'));
        return;
      }
      const axisPair = resolveMirrorAxisForMode(shapes, targets, mirrorAxisMode, action, pickedMirrorAxisLine);
      const axisLabel =
        mirrorAxisMode === 'origin-y'
          ? t('sketch.modify.pill.mirrorAxisOriginY')
          : mirrorAxisMode === 'origin-x'
            ? t('sketch.modify.pill.mirrorAxisOriginX')
            : mirrorAxisMode === 'pick-line'
              ? t('sketch.modify.pill.mirrorAxisPickLine')
              : action === 'mirror-h'
                ? t('sketch.modify.pill.mirrorH')
                : t('sketch.modify.pill.mirrorV');
      if (mirrorAssociative) {
        if (axisPair) {
          const assoc = applyAssociativeMirror2D(shapes, targets, { a: axisPair[0], b: axisPair[1] });
          if (assoc.ok) {
            mirrorRelationsRef.current = [...mirrorRelationsRef.current, ...assoc.relations];
            onUpdateSketch(prev => {
              if (!prev) return prev;
              let next = applyShapesToSketch(prev, assoc.shapes);
              for (const rel of assoc.relations) {
                next = addSketchGeometricConstraint(next, 'symmetric', [rel.sourceShapeIndex, rel.mirroredShapeIndex]);
              }
              latestSketchRef.current = next;
              return next;
            });
            onChangeSelectedShapes(assoc.addedIndices);
            onNotify?.(t('sketch.modify.toast.mirrorApplied'), `${axisLabel} · ${t('sketch.modify.pill.associative')}`);
            return;
          }
        }
      }
      const res =
        mirrorAxisMode !== 'bounds' && axisPair
          ? mirrorCopyShapesAcrossLine(shapes, targets, axisPair[0], axisPair[1])
          : mirrorCopySelectedShapes(shapes, targets, action === 'mirror-h' ? 'horizontal' : 'vertical');
      if (!res.ok) {
        onNotify?.(t('sketch.modify.toast.mirrorNeedShape'), t('sketch.modify.toast.mirrorNeedShapeDesc'));
        return;
      }
      applyShapesUpdate(res.shapes);
      onChangeSelectedShapes(res.addedIndices);
      onNotify?.(t('sketch.modify.toast.mirrorApplied'), t('sketch.modify.toast.mirrorAppliedDesc', { action: axisLabel }));
    },
    [applyShapesUpdate, mirrorAssociative, mirrorAxisMode, onChangeSelectedShapes, onNotify, pickedMirrorAxisLine, shapes, t, validSelectedIndices],
  );

  const handleApplyPattern2D = useCallback(
    (cfg: Pattern2DPillConfig) => {
      const targets = validSelectedIndices.length > 0
        ? validSelectedIndices
        : shapes.length > 0 ? [shapes.length - 1] : [];
      if (targets.length === 0) {
        onNotify?.(t('sketch.modify.pattern'), t('sketch.pattern.needSelection'));
        return;
      }
      const res =
        cfg.mode === 'linear'
          ? createAssociativeLinearPatternOnSketch(sketch, {
              targetIndices: targets,
              countX: cfg.count,
              spacingX: cfg.dxMm,
              countY: cfg.countY,
              spacingY: cfg.dyMm,
            })
          : createAssociativeCircularPatternOnSketch(sketch, {
              targetIndices: targets,
              center: [cfg.centerX ?? 0, cfg.centerY ?? 0],
              count: cfg.count,
              totalAngleDeg: cfg.totalAngleDeg,
            });
      if (!res.ok) {
        const localizedErr =
          res.code === 'INVALID_SPACING'
            ? t('sketch.pattern.err.zeroSpacing')
            : res.code === 'INVALID_COUNT'
              ? t('sketch.pattern.err.invalidCount')
              : res.code === 'INVALID_ANGLE'
                ? t('sketch.pattern.err.invalidAngle')
                : res.code === 'INVALID_CENTER'
                  ? t('sketch.pattern.err.invalidCenter')
                  : res.reason || t('sketch.pattern.needSelection');
        onNotify?.(t('sketch.modify.pattern'), localizedErr);
        return;
      }
      // Apply the associative pattern sketch update and keep tool/mode switches strictly non-destructive
      // so the right Sketch Inspector never goes blank immediately after 2D Pattern (#2013).
      const nextPatternSketch: SketchState = {
        ...res.sketch,
        tool: 'select',
      };
      onUpdateSketch(() => {
        latestSketchRef.current = nextPatternSketch;
        return nextPatternSketch;
      });
      onChangeSelectedShapes([...res.addedIndices]);
      handleChangeActiveModifyPill(null);
      onChangeMode('select');
      onNotify?.(
        t('sketch.modify.pattern'),
        t('sketch.pattern.appliedHint', { count: res.addedIndices.length }),
      );
    },
    [handleChangeActiveModifyPill, onChangeMode, onChangeSelectedShapes, onNotify, onUpdateSketch, shapes.length, sketch, t, validSelectedIndices],
  );

  const handleApplyProject3D = useCallback(
    (pickedShapes?: readonly SketchShape[], pickedProjectedRefs?: readonly SketchProjectedRef[]) => {
      const res = executeProject3DToSketch({
        existingShapes: shapes,
        bodies,
        plane: sketch.plane,
        mode: project3DMode,
        construction: project3DConstruction,
        hiddenBodies,
        selection3D,
        pickedShapes,
        pickedProjectedRefs,
      });
      if (!res.ok) {
        onNotify?.(
          t('sketch.modify.project3d'),
          res.reason === 'no-bodies' ? t('sketch.project3d.noBodies') : t('sketch.project3d.noMatch'),
        );
        return;
      }
      if (res.projectedRefs.length > 0) {
        onUpdateSketch(prev => {
          if (!prev) return prev;
          const nextWithShapes = applyShapesToSketch(prev, res.shapes);
          const mergedRefs = mergeProjectedRefs(getSketchProjectedRefs(prev), res.projectedRefs);
          const next = withSketchProjectedRefs(nextWithShapes, mergedRefs);
          latestSketchRef.current = next;
          return next;
        });
      } else {
        applyShapesUpdate(res.shapes);
      }
      onChangeSelectedShapes(res.addedIndices);
      onNotify?.(
        t('sketch.modify.project3d'),
        t('sketch.project3d.appliedHint', { count: res.addedIndices.length }),
      );
    },
    [applyShapesUpdate, bodies, hiddenBodies, onChangeSelectedShapes, onNotify, onUpdateSketch, project3DConstruction, project3DMode, selection3D, shapes, sketch.plane, t],
  );

  const handleApplyBlend2D = useCallback(
    (cfg: Sketch2DBlendConfig = blendDraft, explicitIndices?: readonly number[]) => {
      const targetSel = explicitIndices ?? (modifyTargetIndices && modifyTargetIndices.length > 0 ? modifyTargetIndices : validSelectedIndices);
      const res = applySketch2DBlendSelection(latestSketchRef.current, targetSel, cfg);
      if (!res.ok) {
        onNotify?.(t('sketch.modify.blend'), t(res.reasonKey));
        return false;
      }
      onUpdateSketch(() => {
        latestSketchRef.current = res.nextSketch;
        return res.nextSketch;
      });
      onChangeSelectedShapes(res.newShapeIndices);
      setModifyTargetIndices(null);
      const doneTitleKey =
        res.kind === 'circle-loft'
          ? 'sketch.blend.doneCircleLoft'
          : res.kind === 'curve-closed-loft'
            ? 'sketch.blend.doneCurveLoft'
            : res.kind === 'polygon-loft'
              ? 'sketch.blend.donePolygonLoft'
              : 'sketch.blend.doneBridge';
      onNotify?.(t(doneTitleKey), t('sketch.blend.doneHint'));
      return true;
    },
    [blendDraft, modifyTargetIndices, onChangeSelectedShapes, onNotify, onUpdateSketch, t, validSelectedIndices],
  );

  const handleFinishOpenChain = useCallback(() => {
    const settled = finishActiveOpenSketchChain(latestSketchRef.current);
    if (!settled) return;
    onUpdateSketch(() => {
      latestSketchRef.current = settled;
      return settled;
    });
  }, [onUpdateSketch]);

  const handleCloseOpenChain = useCallback(() => {
    const closed = closeActiveOpenSketchChain(latestSketchRef.current);
    if (!closed) return;
    onUpdateSketch(() => {
      latestSketchRef.current = closed;
      return closed;
    });
  }, [onUpdateSketch]);

  const handleExportCleanDxf = useCallback(() => {
    const res = exportCleanSketchStateDxf(latestSketchRef.current, parameters);
    if (!res.ok) {
      onNotify?.(t('sketch.modify.exportCleanDxf'), res.reason);
      return;
    }
    downloadCleanSketchDxf(res.dxf, `${fileName || 'sketch'}-clean-1to1.dxf`);
    onNotify?.(
      t('sketch.modify.exportCleanDxf'),
      t('sketch.cleanDxf.exportedHint', { count: res.entityCount }),
    );
  }, [fileName, onNotify, parameters, t]);

  const handleClearProfileWithToast = useCallback(() => {
    setPathEditTarget(null);
    mirrorRelationsRef.current = [];
    onChangeSelectedShapes([]);
    onClearProfile();
    onNotify?.(t('sketch.modify.toast.clearDone'), t('sketch.modify.toast.clearDoneDesc'));
  }, [onChangeSelectedShapes, onClearProfile, onNotify, t]);

  const handleJoinSelection = useCallback(
    (smooth = false) => {
      const res = joinVectorNetworkSelection(networkRef.current, {
        smooth,
        allowedShapeIndices: validSelectedIndices.length > 0 ? validSelectedIndices : undefined,
      });
      if (!res.ok) {
        onNotify?.(t('sketch.modify.join'), res.reason);
        return;
      }
      networkRef.current = res.next;
      setNetwork(res.next);
      commitNetworkToSketch(res.next);
      onNotify?.(
        res.joinedKind === 'weld'
          ? t('sketch.weld.autoWeldedTitle')
          : t('sketch.modify.join'),
        res.joinedKind === 'cubic-bezier' ? 'Smooth G1 Cubic Bézier' : undefined,
      );
    },
    [commitNetworkToSketch, onNotify, t, validSelectedIndices],
  );

  const handleOutlineStrokeSelected = useCallback(
    (cfg?: OutlineStrokePillConfig) => {
      const thicknessMm = cfg?.thicknessMm ?? 2;
      const cap = cfg?.cap ?? 'round';
      const join = cfg?.join ?? 'round';
      const candidateIndices =
        validSelectedIndices.length > 0
          ? validSelectedIndices
          : shapes.map((_, i) => i).filter(i => {
              const sh = shapes[i];
              return (sh.kind === 'polygon' && !sh.closed) || sh.kind === 'bezier';
            });
      let converted = 0;
      let lastArea = 0;
      const nextShapes = shapes.map((sh, idx) => {
        if (!candidateIndices.includes(idx)) return sh;
        if (!((sh.kind === 'polygon' && !sh.closed) || sh.kind === 'bezier')) return sh;
        const res = outlineStrokeToClosedProfile(sh, { thicknessMm, cap, join });
        if (!res.ok) return sh;
        converted += 1;
        lastArea = res.areaMm2;
        return res.shape;
      });
      if (converted === 0) {
        onNotify?.(t('sketch.outline.title'), t('sketch.outline.selectOpenPath'));
        return;
      }
      applyShapesUpdate(nextShapes);
      onNotify?.(t('sketch.outline.title'), t('sketch.outline.doneDesc', { count: converted, area: lastArea }));
    },
    [applyShapesUpdate, onNotify, shapes, t, validSelectedIndices],
  );

  const handleSliceSelected = useCallback(() => {
    const targetIndices = canSliceSketchShapes(shapes, validSelectedIndices)
      ? validSelectedIndices
      : canSliceSketchShapes(shapes)
        ? undefined
        : validSelectedIndices;
    const res = applySliceToSketchState(sketch, targetIndices);
    if (!res.ok) {
      onNotify?.(
        t('sketch.booleans.slice'),
        res.reasonCode === 'need-shapes' ? t('sketch.slice.needShapes') : t('sketch.slice.noSplit'),
      );
      return;
    }
    onUpdateSketch(() => res.next);
    latestSketchRef.current = res.next;
    onChangeSelectedShapes(res.newIndices);
    onNotify?.(t('sketch.booleans.slice'), t('sketch.slice.doneDesc', { count: res.pieces.length }));
  }, [onChangeSelectedShapes, onNotify, onUpdateSketch, shapes, sketch, t, validSelectedIndices]);

  const handleHealDeleteSelectedVertices = useCallback(() => {
    const selVerts = networkRef.current.selectedVertexIds;
    if (selVerts.length === 0) return false;
    const res = deleteAndHealNetworkVertices(networkRef.current, selVerts);
    if (!res.ok) {
      onNotify?.(t('sketch.healVertex.title'), res.reason);
      return false;
    }
    networkRef.current = res.next;
    setNetwork(res.next);
    commitNetworkToSketch(res.next);
    onNotify?.(
      res.healedCount === 1
        ? t('sketch.healVertex.doneOne')
        : t('sketch.healVertex.doneMany', { count: res.healedCount }),
      t('sketch.healVertex.doneDesc'),
    );
    return true;
  }, [commitNetworkToSketch, onNotify, t]);

  const handleSetSelectedVertexTangentMode = useCallback(
    (mode: TangentSymmetryMode) => {
      const vid = networkRef.current.selectedVertexIds[0];
      if (!vid) return;
      const nextNet = setVertexTangentSymmetry(networkRef.current, vid, mode);
      networkRef.current = nextNet;
      setNetwork(nextNet);
      commitNetworkToSketch(nextNet);
    },
    [commitNetworkToSketch],
  );

  useEffect(() => {
    const onSetTangent = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: TangentSymmetryMode }>).detail?.mode;
      if (mode === 'independent' || mode === 'angle' || mode === 'mirror') {
        handleSetSelectedVertexTangentMode(mode);
      }
    };
    const onEnterPathEdit = (event: Event) => {
      const idx = (event as CustomEvent<{ index?: number }>).detail?.index;
      if (typeof idx === 'number') {
        enterPathEditMode(idx);
      }
    };
    window.addEventListener('barocss:sketch-set-tangent-symmetry', onSetTangent);
    window.addEventListener('barocss:sketch-enter-path-edit', onEnterPathEdit);
    return () => {
      window.removeEventListener('barocss:sketch-set-tangent-symmetry', onSetTangent);
      window.removeEventListener('barocss:sketch-enter-path-edit', onEnterPathEdit);
    };
  }, [enterPathEditMode, handleSetSelectedVertexTangentMode]);

  useEffect(() => {
    if (autoPathEditTarget === null) return;
    if (!isSelectDirect || shapes.length === 0) return;
    const clampedIdx = autoPathEditTarget >= 0 && autoPathEditTarget < shapes.length ? autoPathEditTarget : 0;
    enterPathEditMode(clampedIdx);
    onConsumeAutoPathEdit?.();
  }, [autoPathEditTarget, enterPathEditMode, isSelectDirect, onConsumeAutoPathEdit, shapes.length]);

  const handleDeleteSelected = useCallback(() => {
    if (validSelectedIndices.length === 0) return;
    const remaining = deleteSelectedShapes(shapes, validSelectedIndices);
    selfCommitRef.current = false;
    applyShapesUpdate(remaining);
    onChangeSelectedShapes([]);
    setPathEditTarget(null);
    setHoverWorld(null);
    const nextSketch = applyShapesToSketch(latestSketchRef.current, remaining);
    const syncedNet = unifySketchVectorNetwork(nextSketch).network;
    networkRef.current = syncedNet;
    setNetwork(syncedNet);
    onNotify?.(
      validSelectedIndices.length === 1
        ? t('sketch.deleteShapes.doneOne')
        : t('sketch.deleteShapes.doneMany', { count: validSelectedIndices.length }),
    );
  }, [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices]);

  const hasPendingSketchShape = Boolean(sketch.shape && 'pending' in sketch.shape && sketch.shape.pending);
  const canInstantSize = canCaptureInstantPostDrawSizing(sketch.tool, instantSizingIndex, shapes, hasPendingSketchShape);

  useEffect(() => {
    if (!canInstantSize) {
      if (instantSizeDraft !== null) {
        setInstantSizeDraft(null);
      }
      if (document.activeElement === instantPrimaryRef.current) {
        instantPrimaryRef.current?.blur();
      }
      if (document.activeElement === instantSecondaryRef.current) {
        instantSecondaryRef.current?.blur();
      }
    }
  }, [canInstantSize, instantSizeDraft]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const isTextTarget = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if (isTextTarget) return;
      const isPlainEnter = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter');
      if ((event.isComposing || event.keyCode === 229) && !(isPlainEnter && hasActiveOpenSketchChain(latestSketchRef.current))) return;
      if (
        typeof document !== 'undefined'
        && [...document.querySelectorAll('[role="dialog"]:not(.hud)')].some(el => el.getClientRects().length > 0)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;

      if (!mod && !event.altKey && canInstantSize && instantSizingIndex !== null && instantSizeDraft === null && /^[0-9]$/.test(event.key)) {
        const targetShape = shapes[instantSizingIndex];
        if (targetShape && (targetShape.kind === 'rectangle' || targetShape.kind === 'circle' || targetShape.kind === 'slot')) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const secondaryVal =
            targetShape.kind === 'rectangle'
              ? String(Math.round(Math.abs(targetShape.b[1] - targetShape.a[1]) * 10) / 10)
              : targetShape.kind === 'slot'
                ? String(Math.round(targetShape.r * 2 * 10) / 10)
                : '';
          setInstantSizeDraft({
            shapeIndex: instantSizingIndex,
            kind: targetShape.kind,
            primary: event.key,
            secondary: secondaryVal,
            activeField: 'primary',
          });
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
              instantPrimaryRef.current?.focus();
            });
          }
          return;
        }
      }

      if (event.key === 'Escape' && extrudePreview?.open && onCloseExtrudePreview) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseExtrudePreview();
        return;
      }

      if (
        !mod
        && !event.altKey
        && !event.shiftKey
        && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')
        && activeMode === 'pen'
        && (networkRef.current.activeVertexId !== null || networkRef.current.mirroredActiveVertexId != null)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const ended = penEndChain(networkRef.current);
        networkRef.current = ended;
        setNetwork(ended);
        setHoverWorld(null);
        dragStateRef.current = null;
        setIsDragging(false);
        return;
      }

      if (
        !mod
        && !event.altKey
        && !event.shiftKey
        && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')
        && hasActiveOpenSketchChain(latestSketchRef.current)
        && latestSketchRef.current.shape?.kind === 'polygon'
        && (latestSketchRef.current.tool === 'spline'
          ? (latestSketchRef.current.shape.spline?.fit.length ?? 0) >= 2
          : latestSketchRef.current.shape.points.length >= 2)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleFinishOpenChain();
        return;
      }

      const action = resolveSketchPhysicalKeyAction(event);
      if (!action) return;

      if (action.kind === 'select-all') {
        if (shapes.length > 0 && !spacePanActive) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onChangeMode('select');
          onSelectSketchTool('select');
          onChangeSelectedShapes(shapes.map((_, i) => i));
        }
        return;
      }

      if (action.kind === 'finish-sketch') {
        if (onFinishSketch) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onFinishSketch();
        }
        return;
      }

      if (action.kind === 'finish-and-extrude') {
        if (onFinishAndExtrude) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onFinishAndExtrude();
        }
        return;
      }

      if (action.kind === 'extrude-preview') {
        if (onToggleExtrudePreview) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onToggleExtrudePreview();
        }
        return;
      }

      if (action.kind === 'join') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleJoinSelection(action.smooth);
        return;
      }

      if (action.kind === 'outline-stroke') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleOutlineStrokeSelected();
        return;
      }

      if (action.kind === 'slice') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleSliceSelected();
        return;
      }

      if (isSelectDirect || (!spacePanActive && activeMode === null && sketch.tool === 'select')) {
        if (action.kind === 'copy') {
          const copyTargets = validSelectedIndices.length > 0
            ? validSelectedIndices
            : (sketch.shape ? [shapes.indexOf(sketch.shape)].filter(i => i >= 0) : []);
          if (copyTargets.length > 0) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (validSelectedIndices.length === 0) onChangeSelectedShapes(copyTargets);
            handleCopySelected();
            return;
          }
        }
        if (action.kind === 'paste' && (clipboardRef.current.length > 0 || (readSharedSketchClipboard()?.shapes.length ?? 0) > 0)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          handlePasteClipboard();
          return;
        }
        if (action.kind === 'duplicate' && validSelectedIndices.length > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          handleDuplicateSelected();
          return;
        }
      }

      if (action.kind === 'nudge' && isSelectDirect) {
        const step = computeArrowNudgeStep({ shiftKey: action.shiftKey, altKey: action.altKey, snapStep });
        const [dx, dy] = computeArrowNudgeDelta(action.direction, step);
        const readout = formatNudgeReadout(dx, dy);

        if (isPathEditing && networkRef.current.selectedVertexIds.length > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const selVertIds = networkRef.current.selectedVertexIds;
          const nudgeTargetShapes =
            pathEditTarget !== null && pathEditTarget >= 0 && pathEditTarget < shapes.length
              ? [pathEditTarget]
              : validSelectedIndices;
          const selectedPointIndices = resolveSelectedPolygonPointIndices(
            latestSketchRef.current,
            networkRef.current,
            selVertIds,
            nudgeTargetShapes,
          );
          const lock = checkConstrainedNudgeLock(latestSketchRef.current, {
            isPathEditing: true,
            selectedShapeIndices: nudgeTargetShapes,
            selectedPointIndices,
          });
          if (lock.blocked) {
            const blockedKind = lock.constraintKind ?? 'fixed';
            flashNudgeReadout(t('sketch.ergo.nudgeBlockedTitle'), true);
            onNotify?.(
              t('sketch.ergo.nudgeBlockedTitle'),
              t('sketch.ergo.nudgeBlockedDesc', { kind: blockedKind }),
            );
            return;
          }
          const moved = nudgeVectorNetworkVertices(networkRef.current, selVertIds, dx, dy);
          if (moved.ok) {
            networkRef.current = moved.next;
            setNetwork(moved.next);
            commitNetworkToSketch(moved.next);
            const title = t('sketch.ergo.nudgedTitle', { delta: readout });
            flashNudgeReadout(title);
            onNotify?.(title, t('sketch.ergo.nudgedVertexDesc', { count: moved.movedCount }));
          }
          return;
        }

        if (!isPathEditing && validSelectedIndices.length > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const lock = checkConstrainedNudgeLock(latestSketchRef.current, {
            isPathEditing: false,
            selectedShapeIndices: validSelectedIndices,
          });
          if (lock.blocked) {
            const blockedKind = lock.constraintKind ?? 'fixed';
            flashNudgeReadout(t('sketch.ergo.nudgeBlockedTitle'), true);
            onNotify?.(
              t('sketch.ergo.nudgeBlockedTitle'),
              t('sketch.ergo.nudgeBlockedDesc', { kind: blockedKind }),
            );
            return;
          }
          const nudged = translateSelectedShapes(shapes, validSelectedIndices, dx, dy);
          applyShapesUpdate(nudged);
          lastStepDeltaRef.current = { kind: 'move', dx, dy };
          const title = t('sketch.ergo.nudgedTitle', { delta: readout });
          flashNudgeReadout(title);
          onNotify?.(title, t('sketch.ergo.nudgedShapeDesc', { count: validSelectedIndices.length }));
          return;
        }
        return;
      }

      if (action.kind === 'enter' && isSelectDirect && !isPathEditing && validSelectedIndices.length === 1 && !inlineDim) {
        event.preventDefault();
        event.stopImmediatePropagation();
        enterPathEditMode(validSelectedIndices[0]);
        return;
      }

      if (action.kind === 'flip' && isSelectDirect && validSelectedIndices.length > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleFlipSelected(action.axis);
        return;
      }

      if (action.kind === 'mode') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPathEditTarget(null);
        handleChangeActiveModifyPill(null);
        setFilletFirstSegment(null);
        if (action.mode === 'select') {
          onSelectSketchTool('select');
          onChangeMode(null);
        } else if (action.mode === 'fillet') {
          if (activeMode === 'fillet') {
            onSelectSketchTool('select');
            onChangeMode('select');
          } else {
            handleRequestFilletPathEdit();
          }
        } else if (action.mode === 'scale') {
          onSelectSketchTool('select');
          const nextMode = activeMode === 'scale' ? 'select' : 'scale';
          onChangeMode(nextMode);
          if (nextMode === 'scale') {
            if (latestValidSelectedRef.current.length === 0 && shapes.length > 0) {
              onChangeSelectedShapes([shapes.length - 1]);
            }
            requestSketchScaleInputFocus();
          }
        } else {
          onChangeMode(activeMode === action.mode ? null : action.mode);
        }
        return;
      }

      if (action.kind === 'modify') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPathEditTarget(null);
        setFilletFirstSegment(null);
        onSelectSketchTool('select');
        onChangeMode('select');
        handleChangeActiveModifyPill(activeModifyPill === action.action ? null : action.action);
        return;
      }

      if (action.kind === 'tool') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPathEditTarget(null);
        handleChangeActiveModifyPill(null);
        setFilletFirstSegment(null);
        onChangeMode(null);
        onSelectSketchTool(action.tool);
        return;
      }

      if (action.kind === 'construction') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleToggleSelectedConstruction();
        return;
      }

      if (action.kind === 'delete' && (isSelectDirect || (!isPathEditing && validSelectedIndices.length > 0))) {
        if (isPathEditing) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const selVerts = networkRef.current.selectedVertexIds;
          if (selVerts.length > 0) {
            const delRes = smartDeleteSelectedVertices(networkRef.current, selVerts, { rawCut: action.shiftKey });
            if (delRes.ok) {
              networkRef.current = delRes.next;
              setNetwork(delRes.next);
              if (delRes.next.segments.length > 0 || (delRes.next.preservedShapes?.length ?? 0) > 0) {
                commitNetworkToSketch(delRes.next);
                if (delRes.next.segments.length === 0) setPathEditTarget(null);
              } else {
                handleDeleteSelected();
              }
              onNotify?.(
                delRes.bridged
                  ? t('sketch.topology.vertexBridged', { count: delRes.deletedCount })
                  : t('sketch.topology.vertexDeleted', { count: delRes.deletedCount }),
                delRes.bridged
                  ? t('sketch.topology.vertexBridgedHint')
                  : t('sketch.topology.remainingPathPreservedHint'),
              );
            }
            return;
          }
          const selSegIds = networkRef.current.selectedSegmentIds;
          if (selSegIds.length > 0) {
            let curSketch = latestSketchRef.current;
            let curNet = networkRef.current;
            let deletedCount = 0;
            let lastRetained = 0;
            let lastHealed = 0;
            for (const segId of selSegIds) {
              if (!curNet.segments.some(s => s.id === segId)) continue;
              const res = healDeleteSegmentWithRegionRetention(curSketch, curNet, segId, action.shiftKey);
              if (res.ok) {
                curNet = res.nextNet;
                curSketch = res.nextSketch;
                deletedCount += 1;
                lastRetained = res.retainedRegionIds.length;
                lastHealed = res.healedVertices.length;
              }
            }
            if (deletedCount > 0) {
              networkRef.current = curNet;
              setNetwork(curNet);
              selfCommitRef.current = true;
              onUpdateSketch(() => {
                latestSketchRef.current = curSketch;
                return curSketch;
              });
              if (curNet.segments.length === 0) setPathEditTarget(null);
              onNotify?.(
                action.shiftKey ? t('sketch.topology.rawCutSegment') : t('sketch.topology.edgeDeleted', { count: deletedCount }),
                lastRetained > 0
                  ? t('sketch.topology.mergedRegionPreserved', { count: lastRetained })
                  : lastHealed > 0
                    ? t('sketch.topology.mergedSeamVertex', { count: lastHealed })
                    : t('sketch.topology.remainingPathPreservedHint'),
              );
            }
            return;
          }
          return;
        }
        if (validSelectedIndices.length > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          handleDeleteSelected();
          return;
        }
        return;
      }
      const isCuttingToolActive = latestSketchRef.current.tool === 'trim' || latestSketchRef.current.tool === 'extend' || latestSketchRef.current.tool === 'split';
      if (action.kind === 'escape' && (isCuttingToolActive || instantSizeDraft !== null || contextMenu !== null || isPathEditing || hasActiveOpenSketchChain(latestSketchRef.current) || activeMode !== null || activeModifyPill !== null || inlineDim !== null || validSelectedIndices.length > 0 || pendingConstraintId !== null)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isCuttingToolActive) {
          onChangeMode(null);
          onSelectSketchTool('select');
          return;
        }
        if (instantSizeDraft) {
          setInstantSizeDraft(null);
          onClearInstantSizing?.();
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (inlineDim) {
          setInlineDim(null);
          dimFirstPickArmedRef.current = false;
          dimFirstSegmentRef.current = null;
          return;
        }
        if (isPathEditing) {
          exitPathEditMode();
          return;
        }
        if (hasActiveOpenSketchChain(latestSketchRef.current)) {
          handleFinishOpenChain();
          return;
        }
        if (activeMode === 'pen' && (networkRef.current.activeVertexId !== null || networkRef.current.mirroredActiveVertexId != null)) {
          const ended = penEndChain(networkRef.current);
          networkRef.current = ended;
          setNetwork(ended);
          setHoverWorld(null);
          dragStateRef.current = null;
          setIsDragging(false);
          return;
        }
        if (activeModifyPill !== null) {
          handleChangeActiveModifyPill(null);
          return;
        }
        if (pendingConstraintId !== null) {
          setPendingConstraintId(null);
          return;
        }
        if (activeMode === 'fillet' && filletFirstSegment !== null) {
          setFilletFirstSegment(null);
          return;
        }
        if (activeMode === 'fillet') {
          onChangeMode(null);
          onSelectSketchTool('select');
          return;
        }
        if (validSelectedIndices.length > 0) {
          onChangeSelectedShapes([]);
          return;
        }
        onChangeMode(null);
        onSelectSketchTool('select');
        setBendFeedback(null);
        setCornerReadout(null);
        setDragSnapGuides([]);
        setLockedModelSnaps([]);
        dragStateRef.current = null;
        setIsDragging(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeMode,
    activeModifyPill,
    applyShapesUpdate,
    commitNetworkToSketch,
    contextMenu,
    enterPathEditMode,
    exitPathEditMode,
    flashNudgeReadout,
    handleChangeActiveModifyPill,
    handleCopySelected,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleFinishOpenChain,
    handleFlipSelected,
    handleJoinSelection,
    handleOutlineStrokeSelected,
    handlePasteClipboard,
    handleRequestFilletPathEdit,
    handleSliceSelected,
    handleToggleSelectedConstruction,
    inlineDim,
    instantSizeDraft,
    instantSizingIndex,
    isPathEditing,
    isSelectDirect,
    onChangeMode,
    onChangeSelectedShapes,
    onClearInstantSizing,
    onCloseExtrudePreview,
    onFinishSketch,
    onFinishAndExtrude,
    onNotify,
    onSelectSketchTool,
    onToggleExtrudePreview,
    onUpdateSketch,
    extrudePreview?.open,
    filletFirstSegment,
    pathEditTarget,
    pendingConstraintId,
    shapes,
    sketch.tool,
    snapStep,
    t,
    validSelectedIndices,
  ]);

  const paintHover = useMemo(
    () => evaluateCanvasPaintBucketHover(sketch, activeMode === 'paint-bucket' ? hoverWorld : null),
    [activeMode, hoverWorld, sketch],
  );

  const regionShadeEval = useMemo(
    () => classifySketchRegionsForShade(
      sketch,
      regionShadeEnabled || activeMode === 'paint-bucket' ? hoverWorld : null,
      diagnostics,
    ),
    [activeMode, diagnostics, hoverWorld, regionShadeEnabled, sketch],
  );

  const [extrudeDepthDraft, setExtrudeDepthDraft] = useState<string>(() =>
    formatExtrudeDepthMm(extrudePreview?.depthMm ?? SKETCH_REGION_SHADE_DEFAULTS.extrudeDepthMm),
  );
  const extrudeDepthFocusedRef = useRef(false);

  useEffect(() => {
    if (!extrudePreview?.open) {
      extrudeDepthFocusedRef.current = false;
      return;
    }
    if (extrudeDepthFocusedRef.current) return;
    setExtrudeDepthDraft(formatExtrudeDepthMm(extrudePreview.depthMm));
  }, [extrudePreview?.open, extrudePreview?.depthMm]);

  const handleToggleRegionBossHole = useCallback((regionId: string) => {
    const toggled = toggleSketchRegionBossHole(latestSketchRef.current, regionId, diagnostics);
    if (!toggled) return;
    if (toggled.refused === 'last-solid') {
      onNotify?.(
        t('sketch.regionShade.lastSolidRefusedTitle'),
        t('sketch.regionShade.lastSolidRefusedHint'),
      );
      return;
    }
    onUpdateSketch(() => {
      latestSketchRef.current = toggled.next;
      return toggled.next;
    });
    onNotify?.(
      toggled.mode === 'solid' ? t('sketch.regionShade.toggledBoss') : t('sketch.regionShade.toggledHole'),
      t('sketch.regionShade.toggledHint', {
        count: toggled.activeCount,
        area: toggled.totalAreaMm2.toFixed(1),
      }),
    );
  }, [diagnostics, onNotify, onUpdateSketch, t]);

  const { cornerData, pathEditVisibleSegments, pathEditVisibleVertices, tangentHandles, effectiveSuppressSnap, smartGuidesResult, penPreview, closedShapeIndices, handleFlatten, constraintConflict, setConstraintConflict, handleApplyAdaptiveConstraint, handleArmConstraintTool, handleApplyConstraintAlternative, handleApplyFloatingConstraint, beginCapture, openSketchContextMenu, handleSvgDoubleClick } = useCanvasVnGuidesAndConstraints({ sketch, activeMode, spacePanActive, modelSnapTargets, onChangeSelectedShapes, onChangeMode, onSelectSketchTool, onUpdateSketch, onNotify, width, height, unproject, t, network, setNetwork, hoverWorld, suppressGuides, setFilletFirstSegment, setPendingConstraintId, handleChangeActiveModifyPill, isDragging, setIsDragging, altHeld, pathEditTarget, setPathEditTarget, setContextMenu, svgRef, networkRef, latestSketchRef, dragStartSketchRef, lastShapeDblAtRef, shapes, validSelectedIndices, isSelectDirect, isPathEditing, pathEditCircle, pathEditSlot, snapTolMm, pxPerMm, enterPathEditMode, exitPathEditMode });
  const selectedCornerVertexIndices = useMemo(
    () => (cornerData ? resolveSelectedCornerVertexIndices(network, cornerData.handles) : []),
    [cornerData, network],
  );
  const handleSvgPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button === 1 && onPointerPassthrough) {
        event.preventDefault();
        middlePanActiveRef.current = true;
        onPointerPassthrough.onPointerDown(event);
        return;
      }
      if (spacePanActive) return;
      if (event.button === 2 && isSelectDirect) {
        event.preventDefault();
        event.stopPropagation();
        openSketchContextMenu(event.clientX, event.clientY);
        return;
      }
      if (event.button !== 0) return;
      if (contextMenu) setContextMenu(null);
      clearLongPressTimer();
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;
      const hitTolMm = computeTouchHitToleranceMm({
        pointerType: event.pointerType,
        baseTolMm: snapTolMm,
        pxPerMm,
      });

      if (event.pointerType === 'touch' && isSelectDirect) {
        const downX = event.clientX;
        const downY = event.clientY;
        const timer = setTimeout(() => {
          longPressTimerRef.current = null;
          const activeDrag = dragStateRef.current;
          const hasMoved = activeDrag && 'moved' in activeDrag && activeDrag.moved;
          if (!hasMoved) {
            dragStateRef.current = null;
            setIsDragging(false);
            setTouchLoupe(null);
            openSketchContextMenu(downX, downY);
          }
        }, TOUCH_ERGONOMICS_CONSTANTS.longPressMs);
        longPressTimerRef.current = { timer, startClient: [downX, downY] };
      }

      if (activeModifyPill === 'project-3d' && project3DMode !== 'intersect') {
        event.stopPropagation();
        const picked = pick3DEntityOnSketchPlane(
          bodies,
          sketch.plane,
          pt,
          Math.max(hitTolMm * 2.2, 5),
          project3DMode,
          { hiddenBodies, construction: project3DConstruction },
        );
        if (picked) {
          handleApplyProject3D(picked.shapes, picked.projectedRefs);
        } else {
          onNotify?.(t('sketch.modify.project3d'), t('sketch.project3d.noMatch'));
        }
        return;
      }

      if (activeModifyPill === 'offset') {
        event.stopPropagation();
        const currentShapes = getSketchShapes(latestSketchRef.current);
        const pickTol = Math.max(hitTolMm * 2.0, 4);
        const activeTargets = (modifyTargetIndices ?? []).filter(i => i >= 0 && i < currentShapes.length);
        if (activeTargets.length === 0) {
          const hit = pickSketchShapeOrSegmentAtPoint(currentShapes, pt, pickTol);
          if (hit) {
            setModifyTargetIndices([hit.shapeIndex]);
            onChangeSelectedShapes([hit.shapeIndex]);
          } else {
            onNotify?.(t('sketch.modify.offset'), t('sketch.modify.hint.offsetStep1'));
          }
          return;
        }
        const dir = classifyOffsetDirectionForPoint(currentShapes, activeTargets, pt);
        const rawDist = Number.parseFloat(offsetDistInput);
        if (!Number.isFinite(rawDist) || Math.abs(rawDist) < 1e-6) {
          onNotify?.(t('sketch.modify.offset'), t('sketch.modify.offsetInvalidHint'));
          return;
        }
        const effectiveDir = rawDist < 0 ? (dir === 'inward' ? 'outward' : 'inward') : dir;
        setOffsetDir(effectiveDir);
        const distMm = Math.abs(rawDist);
        const signed = effectiveDir === 'inward' ? -distMm : distMm;
        const res = applyLinkedOrDirectOffset(currentShapes, activeTargets, signed);
        if (!res.ok) {
          onNotify?.(t('sketch.modify.toast.offsetFailed'), t('sketch.modify.toast.offsetFailedDesc'));
          return;
        }
        onChangeSelectedShapes(res.addedIndices);
        setModifyTargetIndices(null);
        const dirLabel = signed >= 0 ? t('sketch.modify.pill.outward') : t('sketch.modify.pill.inward');
        const distLabel = String(Math.round(Math.abs(signed) * 100) / 100);
        onNotify?.(
          t('sketch.modify.toast.offsetApplied'),
          t('sketch.modify.toast.offsetAppliedDesc', { dir: dirLabel, dist: distLabel }),
        );
        return;
      }

      if (activeModifyPill === 'mirror') {
        event.stopPropagation();
        const currentShapes = getSketchShapes(latestSketchRef.current);
        const pickTol = Math.max(hitTolMm * 2.0, 4);
        const activeTargets = (modifyTargetIndices ?? []).filter(i => i >= 0 && i < currentShapes.length);
        if (activeTargets.length === 0) {
          const hit = pickSketchShapeOrSegmentAtPoint(currentShapes, pt, pickTol);
          if (hit) {
            setModifyTargetIndices([hit.shapeIndex]);
            onChangeSelectedShapes([hit.shapeIndex]);
          } else {
            onNotify?.(t('sketch.modify.mirror'), t('sketch.modify.hint.mirrorStep1'));
          }
          return;
        }
        const axisLine = resolveMirrorLineForCanvasClick(currentShapes, activeTargets, pt, pickTol);
        if (!axisLine) {
          onNotify?.(t('sketch.modify.toast.mirrorNeedShape'), t('sketch.modify.toast.mirrorNeedShapeDesc'));
          return;
        }
        setPickedMirrorAxisLine(axisLine);
        if (mirrorAssociative) {
          const assoc = applyAssociativeMirror2D(currentShapes, activeTargets, { a: axisLine[0], b: axisLine[1] });
          if (assoc.ok) {
            mirrorRelationsRef.current = [...mirrorRelationsRef.current, ...assoc.relations];
            onUpdateSketch(prev => {
              if (!prev) return prev;
              let next = applyShapesToSketch(prev, assoc.shapes);
              for (const rel of assoc.relations) {
                next = addSketchGeometricConstraint(next, 'symmetric', [rel.sourceShapeIndex, rel.mirroredShapeIndex]);
              }
              latestSketchRef.current = next;
              return next;
            });
            onChangeSelectedShapes(assoc.addedIndices);
            setModifyTargetIndices(null);
            onNotify?.(
              t('sketch.modify.toast.mirrorApplied'),
              `${t('sketch.modify.mirror')} · ${t('sketch.modify.pill.associative')}`,
            );
            return;
          }
        }
        const res = mirrorCopyShapesAcrossLine(currentShapes, activeTargets, axisLine[0], axisLine[1]);
        if (!res.ok) {
          onNotify?.(t('sketch.modify.toast.mirrorNeedShape'), t('sketch.modify.toast.mirrorNeedShapeDesc'));
          return;
        }
        applyShapesUpdate(res.shapes);
        onChangeSelectedShapes(res.addedIndices);
        setModifyTargetIndices(null);
        onNotify?.(
          t('sketch.modify.toast.mirrorApplied'),
          t('sketch.modify.toast.mirrorAppliedDesc', { action: t('sketch.modify.mirror') }),
        );
        return;
      }

      if (activeModifyPill === 'pattern' && patternDraft.mode === 'circular') {
        event.stopPropagation();
        const snapTol = Math.max(hitTolMm * 1.8, 2.5);
        let nextCenter: P2 = [pt[0], pt[1]];
        if (!isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey })) {
          let bestDist = snapTol;
          let snapped: P2 | null = null;
          if (Math.hypot(pt[0], pt[1]) < bestDist) {
            bestDist = Math.hypot(pt[0], pt[1]);
            snapped = [0, 0];
          }
          for (const v of networkRef.current.vertices) {
            const d = Math.hypot(v.x - pt[0], v.y - pt[1]);
            if (d < bestDist) {
              bestDist = d;
              snapped = [v.x, v.y];
            }
          }
          for (const sh of getSketchShapes(latestSketchRef.current)) {
            if (sh.kind === 'circle') {
              const d = Math.hypot(sh.c[0] - pt[0], sh.c[1] - pt[1]);
              if (d < bestDist) {
                bestDist = d;
                snapped = [sh.c[0], sh.c[1]];
              }
            }
          }
          if (snapped) {
            nextCenter = snapped;
          } else if (snapStep > 0) {
            nextCenter = [Math.round(pt[0] / snapStep) * snapStep, Math.round(pt[1] / snapStep) * snapStep];
          }
        }
        const cx = Math.round(nextCenter[0] * 100) / 100;
        const cy = Math.round(nextCenter[1] * 100) / 100;
        const cleanCenter: P2 = [Object.is(cx, -0) ? 0 : cx, Object.is(cy, -0) ? 0 : cy];
        setPatternDraft(prev => ({ ...prev, centerX: cleanCenter[0], centerY: cleanCenter[1] }));
        dragStateRef.current = {
          kind: 'pattern-pivot',
          startClient: [event.clientX, event.clientY],
          startWorld: pt,
          startCenter: cleanCenter,
          moved: false,
        };
        beginCapture(event);
        return;
      }

      if (activeModifyPill === 'blend') {
        event.stopPropagation();
        const currentShapes = getSketchShapes(latestSketchRef.current);
        const pickTol = Math.max(hitTolMm * 2.0, 4);
        const hit = pickSketchShapeOrSegmentAtPoint(currentShapes, pt, pickTol);
        if (!hit) {
          onNotify?.(t('sketch.modify.blend'), t('sketch.blend.errSelectTwo'));
          return;
        }
        const activeTargets = (modifyTargetIndices ?? []).filter(i => i >= 0 && i < currentShapes.length);
        if (activeTargets.length === 0 || (activeTargets.length === 1 && activeTargets[0] === hit.shapeIndex)) {
          setModifyTargetIndices([hit.shapeIndex]);
          onChangeSelectedShapes([hit.shapeIndex]);
          return;
        }
        const pair = [activeTargets[0]!, hit.shapeIndex];
        handleApplyBlend2D(blendDraft, pair);
        return;
      }

      if (activeMode === 'fillet') {
        event.stopPropagation();
        const currentSketch = latestSketchRef.current;
        const activeFilletRadius = filletRadiusRef.current;
        const isChamfer = cornerBlendKindRef.current === 'chamfer';
        const opTitle = t(isChamfer ? 'sketch.modify.chamfer' : 'sketch.modify.fillet');
        const cornerTol = Math.max(hitTolMm * 1.4, 2.5);
        const directCorner = findFilletCornerTarget(currentSketch, pt, cornerTol);
        if (directCorner) {
          const res = isChamfer
            ? evaluateInteractiveCornerChamfer(currentSketch, directCorner, activeFilletRadius)
            : evaluateInteractiveCornerFillet(currentSketch, directCorner, activeFilletRadius);
          setFilletFirstSegment(null);
          if (res.ok) {
            applyShapesUpdate(res.nextShapes);
            onNotify?.(opTitle, res.readout);
          } else {
            onNotify?.(opTitle, res.reason);
            flashNudgeReadout(res.reason, true);
          }
          return;
        }
        const segHit = findFilletSegmentHit(currentSketch, pt, cornerTol);
        if (segHit) {
          if (filletFirstSegment) {
            const pairCorner = resolveFilletCornerFromTwoSegments(currentSketch, filletFirstSegment, segHit);
            if (pairCorner) {
              const res = isChamfer
                ? evaluateInteractiveCornerChamfer(currentSketch, pairCorner, activeFilletRadius)
                : evaluateInteractiveCornerFillet(currentSketch, pairCorner, activeFilletRadius);
              setFilletFirstSegment(null);
              if (res.ok) {
                applyShapesUpdate(res.nextShapes);
                onNotify?.(opTitle, res.readout);
              } else {
                onNotify?.(opTitle, res.reason);
                flashNudgeReadout(res.reason, true);
              }
              return;
            }
          }
          setFilletFirstSegment(segHit);
        } else {
          setFilletFirstSegment(null);
        }
        return;
      }

      if (activeMode === 'paint-bucket') {
        event.stopPropagation();
        if (event.altKey) {
          const dissolved = altClickBucketDissolveWall(latestSketchRef.current, networkRef.current, pt, hitTolMm);
          if (dissolved.ok) {
            networkRef.current = dissolved.nextNet;
            setNetwork(dissolved.nextNet);
            selfCommitRef.current = true;
            onUpdateSketch(() => {
              latestSketchRef.current = dissolved.nextSketch;
              return dissolved.nextSketch;
            });
            onNotify?.(t('sketch.bucket.dissolvedTitle'), t('sketch.bucket.dissolvedHint'));
          } else {
            onNotify?.(t('sketch.bucket.altWallTitle'), dissolved.reason);
          }
          return;
        }
        const shadeHit = classifySketchRegionsForShade(latestSketchRef.current, pt, diagnostics).hoveredRegion;
        if (shadeHit) {
          handleToggleRegionBossHole(shadeHit.id);
          return;
        }
        const toggled = clickCanvasPaintBucket(sketch, pt, event.shiftKey);
        if (toggled) {
          onUpdateSketch(() => toggled.next);
          onNotify?.(
            toggled.result.mode === 'solid' ? t('sketch.regionShade.toggledBoss') : t('sketch.regionShade.toggledHole'),
            t('sketch.regionShade.toggledHint', {
              count: toggled.result.selectedRegionIds.length,
              area: toggled.result.mergedArea.toFixed(1),
            }),
          );
        }
        return;
      }

      if (activeMode === 'pencil') {
        event.stopPropagation();
        const startPts: P2[] = [[pt[0], pt[1]]];
        dragStateRef.current = { kind: 'pencil-draw', points: startPts };
        setPencilPreviewPoints(startPts);
        beginCapture(event);
        return;
      }

      if (activeMode === 'regular-polygon') {
        event.stopPropagation();
        const center: P2 = [pt[0], pt[1]];
        const sides = clampRegularPolygonSides(regularPolygonSides);
        dragStateRef.current = { kind: 'regular-polygon-draw', center, current: center, sides };
        setRegularPolygonPreview({ center, radiusMm: 0, startAngleRad: 0, sides });
        beginCapture(event);
        return;
      }

      if (activeMode === 'pen') {
        event.stopPropagation();
        const snapOff = isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey });
        const modelSnap = snapPointToModelTargets(pt, modelSnapTargets, hitTolMm * 0.55, hitTolMm * 0.45, snapOff);
        const penSnap = snapOff
          ? modelSnap.point
          : computePenSmartGuides(networkRef.current, modelSnap.point, networkRef.current.activeVertexId, hitTolMm * 0.6, false).snappedPoint;
        const hasDirectModelMagnet = !snapOff && modelSnap.lockedPoints.length > 0 && modelSnap.guides.length >= 2;
        const guidedPt = hasDirectModelMagnet ? modelSnap.point : penSnap;

        if (!snapOff) {
          const insertHit = findMidPathInsertTarget(networkRef.current, guidedPt, hitTolMm);
          if (insertHit) {
            const splitConn = penSplitAndConnectSegment(networkRef.current, insertHit.segmentId, insertHit.t);
            if (splitConn.ok) {
              networkRef.current = splitConn.next;
              setNetwork(splitConn.next);
              commitNetworkToSketch(splitConn.next);
              onNotify?.(
                splitConn.mode === 'connected-t-junction'
                  ? t('sketch.topology.splitBranchConnected')
                  : t('sketch.topology.splitBranchStarted'),
                t('sketch.topology.splitBranchHint'),
              );
              return;
            }
          }
        }

        const placed = penPlaceVertexWithSymmetry(
          networkRef.current,
          guidedPt,
          symmetryAxis,
          null,
          { shiftKey: event.shiftKey, altKey: event.altKey },
          snapOff ? 0 : hitTolMm,
        );
        networkRef.current = placed.next;
        setNetwork(placed.next);
        if (placed.closedLoop) {
          commitNetworkToSketch(placed.next);
          onNotify?.(t('sketch.pen.closedLoopTitle'), t('sketch.pen.closedLoopHint', { count: placed.next.vertices.length }));
          return;
        }
        beginCapture(event);
        commitNetworkToSketch(placed.next, true);
        const placedVert = placed.next.vertices.find(v => v.id === placed.placedVertexId);
        dragStateRef.current = {
          kind: 'pen-drag',
          anchor: placedVert ? [placedVert.x, placedVert.y] : guidedPt,
          placedVertexId: placed.placedVertexId,
          createdSegmentId: placed.createdSegmentId,
          dragged: false,
        };
        return;
      }

      if (isSelectDirect) {
        event.stopPropagation();
        if (isPathEditing) {
          const hitOther = hitTestSketchShape(shapes, pt, hitTolMm * 0.75);
          if (hitOther !== null && hitOther !== pathEditTarget) {
            setPathEditTarget(null);
            onChangeSelectedShapes([hitOther]);
            onUpdateSketch(prev => {
              if (!prev) return prev;
              const synced = activateSelectedShapeInSketch(prev, hitOther);
              latestSketchRef.current = synced;
              return synced;
            }, { transient: true });
          }
          return;
        }
        if (event.altKey && regionShadeEnabled) {
          const shadeHit = classifySketchRegionsForShade(latestSketchRef.current, pt, diagnostics).hoveredRegion;
          if (shadeHit) {
            handleToggleRegionBossHole(shadeHit.id);
            return;
          }
        }
        // Wave 25 (#1176): When a constraint tool is armed, hit-test sub-entities (edges/vertices)
        // FIRST across all shapes with generous tolerance so users can click any polygon/rectangle
        // edge or vertex directly in default Select mode without switching to V / Path Edit Mode!
        if (pendingConstraintId !== null) {
          const needed = requiredEntityCountForConstraint(pendingConstraintId);
          const subHit = pickSubEntityForArmedConstraint(shapes, pt, hitTolMm * 1.15, pendingConstraintId);
          if (subHit) {
            const prevPicked = sketch.picked ?? [];
            const sameShapeAsPrev =
              validSelectedIndices.length === 1 && validSelectedIndices[0] === subHit.shapeIndex;
            const basePicks = sameShapeAsPrev ? prevPicked : [];
            const alreadyPicked = basePicks.some(
              p => p.kind === subHit.pick.kind && p.i === subHit.pick.i,
            );
            const nextPicks = alreadyPicked ? basePicks : [...basePicks, subHit.pick];
            if (nextPicks.length >= needed) {
              onChangeSelectedShapes([subHit.shapeIndex]);
              handleApplyAdaptiveConstraint(pendingConstraintId, [subHit.shapeIndex], nextPicks);
              return;
            }
            // If user already had a DIFFERENT shape selected as 1st pick for a 2-entity constraint,
            // pair both shapes immediately; otherwise store 1st sub-entity pick and highlight it.
            if (needed > 1 && validSelectedIndices.length === 1 && validSelectedIndices[0] !== subHit.shapeIndex) {
              const pair = [validSelectedIndices[0]!, subHit.shapeIndex];
              onChangeSelectedShapes(pair);
              handleApplyAdaptiveConstraint(pendingConstraintId, pair);
              return;
            }
            if (needed > 1 && nextPicks.length === 1) {
              onChangeSelectedShapes([subHit.shapeIndex]);
              onUpdateSketch(
                prev => (prev ? { ...activateSelectedShapeInSketch(prev, subHit.shapeIndex), picked: nextPicks } : prev),
                { transient: true },
              );
              return;
            }
          }
        }
        const hitIdx = hitTestSketchShape(
          shapes,
          pt,
          hitTolMm * 0.75,
          event.shiftKey ? undefined : validSelectedIndices,
        );
        if (hitIdx !== null) {
          const nowMs = performance.now();
          const prevTap = lastShapeTapRef.current;
          if (
            !event.shiftKey &&
            prevTap &&
            prevTap.shapeIndex === hitIdx &&
            nowMs - prevTap.timeMs <= 380 &&
            Math.hypot(event.clientX - prevTap.clientX, event.clientY - prevTap.clientY) <= 8
          ) {
            lastShapeTapRef.current = null;
            lastShapeDblAtRef.current = nowMs;
            enterPathEditMode(hitIdx);
            return;
          }
          lastShapeTapRef.current = { shapeIndex: hitIdx, timeMs: nowMs, clientX: event.clientX, clientY: event.clientY };
          if (instantSizingIndex !== null) onClearInstantSizing?.();
          if (pendingConstraintId !== null) {
            const needed = requiredEntityCountForConstraint(pendingConstraintId);
            const accumulated = validSelectedIndices.includes(hitIdx)
              ? [...validSelectedIndices]
              : [...validSelectedIndices, hitIdx];
            onChangeSelectedShapes(accumulated);
            if (accumulated.length >= needed) {
              handleApplyAdaptiveConstraint(pendingConstraintId, accumulated);
            }
            return;
          }
          let nextSel: number[];
          if (event.shiftKey) {
            nextSel = validSelectedIndices.includes(hitIdx)
              ? validSelectedIndices.filter(i => i !== hitIdx)
              : [...validSelectedIndices, hitIdx];
            onChangeSelectedShapes(nextSel);
          } else if (validSelectedIndices.includes(hitIdx)) {
            nextSel = [...validSelectedIndices];
          } else {
            nextSel = [hitIdx];
            onChangeSelectedShapes(nextSel);
          }
          if (nextSel.length >= 2) {
            onUpdateSketch(prev => {
              if (!prev || !prev.picked?.length) return prev;
              const cleared = { ...prev, picked: [] };
              latestSketchRef.current = cleared;
              return cleared;
            }, { transient: true });
          }
          if (nextSel.length === 1) {
            const targetIdx = nextSel[0]!;
            const targetShape = shapes[targetIdx];
            // Wave 25 (#1176): Single-clicking a polygon edge in default Select mode immediately
            // syncs `sketch.picked` with that edge so the context constraint bar offers H / V / Fix.
            const directEdgeHit = !event.shiftKey && targetShape?.kind === 'polygon'
              ? pickSubEntityForArmedConstraint([targetShape], pt, hitTolMm * 0.9, 'horizontal')
              : null;
            onUpdateSketch(prev => {
              if (!prev) return prev;
              const synced = activateSelectedShapeInSketch(prev, targetIdx);
              const withPick = directEdgeHit ? { ...synced, picked: [directEdgeHit.pick] } : synced;
              latestSketchRef.current = withPick;
              return withPick;
            }, { transient: true });
          }
          if (nextSel.length > 0) {
            const movableIndices = nextSel.filter(idx => !isShapeFixed(shapes[idx]));
            if (movableIndices.length > 0) {
              dragStateRef.current = {
                kind: 'shape-move',
                startPt: pt,
                baseShapes: shapes,
                movingIndices: movableIndices,
                plainClickIndex: event.shiftKey ? undefined : hitIdx,
                altDuplicated: false,
                moved: false,
                lastDx: 0,
                lastDy: 0,
              };
              beginCapture(event);
            }
          }
          return;
        }
        if (!event.shiftKey && validSelectedIndices.length > 0) {
          onChangeSelectedShapes([]);
        }
        setMarqueeRect({ a: pt, b: pt });
        dragStateRef.current = {
          kind: 'marquee',
          startPt: pt,
          currentPt: pt,
          additive: event.shiftKey,
          baseSelection: event.shiftKey ? validSelectedIndices : [],
        };
        beginCapture(event);
      }
    },
    [
      activeMode,
      activeModifyPill,
      applyShapesUpdate,
      beginCapture,
      blendDraft,
      bodies,
      clearLongPressTimer,
      commitNetworkToSketch,
      contextMenu,
      diagnostics,
      enterPathEditMode,
      filletFirstSegment,
      filletRadiusMm,
      handleApplyAdaptiveConstraint,
      handleApplyBlend2D,
      handleApplyProject3D,
      handleToggleRegionBossHole,
      hiddenBodies,
      instantSizingIndex,
      isPathEditing,
      isSelectDirect,
      mirrorAssociative,
      modelSnapTargets,
      modifyTargetIndices,
      offsetDistInput,
      onChangeSelectedShapes,
      onClearInstantSizing,
      onNotify,
      onPointerPassthrough,
      onUpdateSketch,
      openSketchContextMenu,
      pendingConstraintId,
      project3DConstruction,
      project3DMode,
      pxPerMm,
      regionShadeEnabled,
      shapes,
      sketch,
      snapTolMm,
      spacePanActive,
      symmetryAxis,
      t,
      unproject,
      validSelectedIndices,
    ],
  );

  const { handleSvgPointerMove, handleSvgPointerUp, handleCommitInlineDim, topologySummary, isDimensionMode, showInteractiveSvg, svgCapturesBackground, modifyStepHintKey, modifyHoverPreview, filletCorners, filletHoverPreview, smartGapGroup, redlineGuides, topHudReadout, liveCursorHudText, liveCursorScreen, inlineDimScreen, midPathInsertPreview, cursorInferenceSummary, activePathVertex } = useCanvasVnPointerMoveAndUp({ sketch, activeMode, snapStep, symmetryAxis, spacePanActive, parameters, modelSnapTargets, onChangeSelectedShapes, diagnostics, regionShadeEnabled, onUpdateSketch, onCommitSketchHistory, onNotify, width, height, project, unproject, onPointerPassthrough, middlePanActiveRef, t, network, setNetwork, hoverWorld, setHoverWorld, setSuppressGuides, filletRadiusMm: activeCornerValueMm, cornerBlendKind, filletFirstSegment, activeModifyPill, modifyTargetIndices, offsetDistInput, offsetDir, setOffsetDistInput, setOffsetDir, liveScalePreviewFactor, inkBeautifyEnabled, onDeclareParameter, patternDraft, setPatternDraft, blendDraft, project3DMode, project3DConstruction, bodies, hiddenBodies, bendFeedback, setBendFeedback, cornerReadout, setCornerReadout, inlineDim, setInlineDim, isDragging, setIsDragging, altHeld, activeRotationDeg, setActiveRotationDeg, setTouchLoupe, longPressTimerRef, clearLongPressTimer, setMarqueeRect, setDragSnapGuides, setLockedModelSnaps, setWeldPreview, setPencilPreviewPoints, setRegularPolygonPreview, toolLocked, onChangeMode, activeGapReadout, setActiveGapReadout, activeScaleFactor, setActiveScaleFactor, weldPreviewRef, svgRef, networkRef, latestSketchRef, dragStartSketchRef, dragStateRef, lastStepDeltaRef, shapes, validSelectedIndices, selectionBounds, isSelectDirect, isScaleMode, isPathEditing, pathEditCircle, pathEditSlot, snapTolMm, commitNetworkToSketch, applyShapesUpdate, paintHover, regionShadeEval, pathEditVisibleSegments, effectiveSuppressSnap, smartGuidesResult });
  return (
    <div
      className="canvas-vn-viewport-layer pointer-events-none absolute inset-0 overflow-hidden"
      data-canvas-vector-network
      data-active-tool={activeMode ?? (isDimensionMode ? 'dimension' : 'idle')}
      data-path-edit-mode={isPathEditing ? 'true' : 'false'}
      data-symmetry-axis={symmetryAxis}
    >
      {isPathEditing && (
        <div
          className="canvas-vn-top-hud pointer-events-auto flex items-center gap-2 rounded-full border border-sky-400/60 bg-popover/95 px-3.5 py-1.5 text-[13px] shadow-lg backdrop-blur-md"
          data-path-edit-banner="true"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" />
          <span className="font-semibold text-foreground">
            {pathEditSlot ? t('sketch.shape.slot') : pathEditCircle ? t('sketch.shape.circle') : t('sketch.panel.editingPath')}
          </span>
          {activePathVertex ? (
            <div className="flex items-center gap-1" data-path-edit-tangent-modes="true">
              {(['independent', 'angle', 'mirror'] as const).map(mode => (
                <Button
                  key={mode}
                  type="button"
                  size="xs"
                  variant={activePathVertex.tangentSymmetry === mode ? 'secondary' : 'ghost'}
                  className="h-[26px] rounded-full px-2.5 text-[12px] font-medium"
                  aria-pressed={activePathVertex.tangentSymmetry === mode}
                  data-vertex-tangent-mode={mode}
                  onClick={() => handleSetSelectedVertexTangentMode(mode)}
                >
                  {t(mode === 'independent' ? 'sketch.tangent.independent' : mode === 'angle' ? 'sketch.tangent.angle' : 'sketch.tangent.mirror')}
                </Button>
              ))}
            </div>
          ) : (
            <span className="text-[12px] text-muted-foreground">
              {pathEditCircle
                ? t('sketch.pathEdit.hintCircle')
                : pathEditSlot
                  ? t('sketch.pathEdit.hintSlot')
                  : t('sketch.pathEdit.hintDefault')}
            </span>
          )}
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[26px] rounded-full px-3 text-[12px] font-medium"
            data-path-edit-done="true"
            onClick={exitPathEditMode}
          >
            {t('sketch.panel.done')}
          </Button>
        </div>
      )}

      {extrudePreview?.open && (
        <div
          className="canvas-vn-top-hud pointer-events-auto flex max-w-[calc(100%-24px)] flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-xl border border-primary/60 bg-popover/96 px-2.5 py-1 text-[12px] shadow-xl backdrop-blur-md"
          style={isPathEditing ? { top: 92 } : undefined}
          role="toolbar"
          aria-label={t('sketch.extrudePreview.title')}
          data-sketch-extrude-preview-bar="true"
        >
          <span className="shrink-0 font-semibold text-foreground">{t('sketch.extrudePreview.title')}</span>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-border/80" aria-hidden="true" />
          <label className="flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground">
            <span>{t('sketch.extrudePreview.depth')}</span>
            <Input
              type="text"
              inputMode="decimal"
              value={extrudeDepthDraft}
              onFocus={() => {
                extrudeDepthFocusedRef.current = true;
              }}
              onChange={e => {
                const raw = e.target.value;
                setExtrudeDepthDraft(raw);
                const live = parseLiveExtrudeDepthDraft(raw);
                if (live !== null) onChangeExtrudePreview?.({ depthMm: live });
              }}
              onBlur={() => {
                extrudeDepthFocusedRef.current = false;
                const normalized = normalizeExtrudeDepthDraft(extrudeDepthDraft, extrudePreview.depthMm);
                setExtrudeDepthDraft(normalized.formatted);
                if (normalized.depthMm !== extrudePreview.depthMm) {
                  onChangeExtrudePreview?.({ depthMm: normalized.depthMm });
                }
              }}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const normalized = normalizeExtrudeDepthDraft(extrudeDepthDraft, extrudePreview.depthMm);
                  setExtrudeDepthDraft(normalized.formatted);
                  if (normalized.depthMm !== extrudePreview.depthMm) {
                    onChangeExtrudePreview?.({ depthMm: normalized.depthMm });
                    return;
                  }
                  extrudeDepthFocusedRef.current = false;
                  onApplyExtrudePreview?.();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  extrudeDepthFocusedRef.current = false;
                  onCloseExtrudePreview?.();
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  const step = e.shiftKey ? 0.1 : 1;
                  const base = parseLiveExtrudeDepthDraft(extrudeDepthDraft) ?? extrudePreview.depthMm;
                  const nextDepth = Math.max(
                    SKETCH_REGION_SHADE_DEFAULTS.minExtrudeDepthMm,
                    Math.round((base + (e.key === 'ArrowUp' ? step : -step)) * 1000) / 1000,
                  );
                  setExtrudeDepthDraft(formatExtrudeDepthMm(nextDepth));
                  onChangeExtrudePreview?.({ depthMm: nextDepth });
                }
              }}
              className="h-[26px] w-14 px-1.5 text-center font-mono text-[12.5px]"
              aria-label={t('sketch.extrudePreview.depth')}
              data-sketch-extrude-depth="true"
            />
            <span className="font-mono text-[12px]">mm</span>
          </label>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-border/80" aria-hidden="true" />
          <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={t('sketch.extrudePreview.operationGroup')}>
            {(['new', 'join', 'cut'] as readonly InSketchExtrudeOp[]).map(op => {
              const isSelected = extrudePreview.op === op;
              const labelKey = op === 'new' ? 'sketch.extrudePreview.opNew' : op === 'join' ? 'sketch.extrudePreview.opJoin' : 'sketch.extrudePreview.opCut';
              return (
                <Button
                  key={op}
                  type="button"
                  size="xs"
                  variant={isSelected ? 'secondary' : 'ghost'}
                  aria-pressed={isSelected}
                  data-sketch-extrude-op={op}
                  className={
                    'h-[26px] rounded-full px-2 text-[12px] font-medium ' +
                    (isSelected
                      ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                      : 'border border-transparent text-muted-foreground hover:text-foreground')
                  }
                  onClick={() => onChangeExtrudePreview?.({ op })}
                >
                  {t(labelKey)}
                </Button>
              );
            })}
          </div>
          <Button
            type="button"
            size="xs"
            variant={extrudePreview.symmetric ? 'secondary' : 'ghost'}
            aria-pressed={extrudePreview.symmetric}
            data-sketch-extrude-symmetric="true"
            className={
              'h-[26px] shrink-0 rounded-full px-2 text-[12px] font-medium ' +
              (extrudePreview.symmetric
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'border border-border/70 text-muted-foreground hover:text-foreground')
            }
            onClick={() => onChangeExtrudePreview?.({ symmetric: !extrudePreview.symmetric })}
          >
            ⟷ {t('sketch.extrudePreview.symmetric')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="default"
            data-sketch-extrude-apply="true"
            className="h-[26px] shrink-0 rounded-full px-2.5 text-[12px] font-semibold"
            onClick={() => onApplyExtrudePreview?.()}
          >
            {t('sketch.extrudePreview.apply')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('sketch.extrudePreview.close')}
            data-sketch-extrude-close="true"
            className="h-[26px] w-[26px] shrink-0 rounded-full px-0 text-[13px] text-muted-foreground"
            onClick={() => onCloseExtrudePreview?.()}
          >
            ×
          </Button>
        </div>
      )}

      {altHeld && !nudgeReadout && !extrudePreview?.open && (
        <div
          className="canvas-vn-top-hud pointer-events-none"
          style={isPathEditing ? { top: 54 } : undefined}
          data-snap-paused-alt="true"
        >
          <Badge variant="secondary" className="border border-primary/50 text-[12px] shadow-md">
            {t('sketch.topology.snapPausedAlt')}
          </Badge>
        </div>
      )}

      {nudgeReadout && (
        <div
          className="canvas-vn-top-hud pointer-events-none"
          style={isPathEditing || activeMode === 'fillet' || activeModifyPill !== null ? { top: 168, zIndex: 30 } : undefined}
          data-nudge-readout="true"
          data-nudge-blocked={nudgeReadout.blocked ? 'true' : 'false'}
        >
          <Badge
            variant={nudgeReadout.blocked ? 'destructive' : 'secondary'}
            className={nudgeReadout.blocked ? 'shadow-md' : 'border border-primary/50 shadow-md'}
          >
            {nudgeReadout.label}
          </Badge>
        </div>
      )}
      {!isPathEditing && !nudgeReadout && topHudReadout && (
        <div className="canvas-vn-top-hud pointer-events-none" data-canvas-vn-top-hud="true">
          <Badge variant="secondary" className="shadow-md">
            {topHudReadout}
          </Badge>
        </div>
      )}

      {showInteractiveSvg && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          className={`absolute inset-0 select-none ${svgCapturesBackground ? (isSelectDirect ? 'pointer-events-auto cursor-default' : 'pointer-events-auto cursor-crosshair') : 'pointer-events-none'}`}
          data-canvas-vn-svg
          data-camera-projected="true"
          onContextMenu={e => {
            e.preventDefault();
            if (isSelectDirect && !spacePanActive) {
              e.stopPropagation();
              openSketchContextMenu(e.clientX, e.clientY);
            }
          }}
          onDoubleClick={handleSvgDoubleClick}
          onWheel={onWheelPassthrough}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
        >
          <CanvasVnDefsAndRegionsSvg activeMode={activeMode} symmetryAxis={symmetryAxis} spacePanActive={spacePanActive} regionShadeEnabled={regionShadeEnabled} project={project} regionShadeEval={regionShadeEval} smartGuidesResult={smartGuidesResult} modifyHoverPreview={modifyHoverPreview} filletCorners={inlineDim ? [] : filletCorners} filletHoverPreview={inlineDim ? null : filletHoverPreview} />
          {/* In-canvas 2D Offset live preview & drag arrow gizmo (#1590, #1784) */}
          {activeModifyPill === 'offset' && (() => {
            const targetIdx = validSelectedIndices.length > 0 ? validSelectedIndices[0]! : shapes.length - 1;
            const targetShape = targetIdx >= 0 && targetIdx < shapes.length ? shapes[targetIdx] : null;
            const box = targetShape ? computeShapeBounds(targetShape) : null;
            if (!box) return null;
            const previewState = resolveOffsetPreviewState(offsetDistInput, offsetDir);
            if (!previewState.valid) return null;
            const dist = previewState.signedDist;
            const anchorWorld: P2 = [box.maxX, box.cy];
            const tipWorld: P2 = [box.maxX + dist, box.cy];
            const [ax, ay] = project(anchorWorld);
            const [tx, ty] = project(tipWorld);
            const [pMinX, pMinY] = project([box.minX - dist, box.minY - dist]);
            const [pMaxX, pMaxY] = project([box.maxX + dist, box.maxY + dist]);
            if (!Number.isFinite(ax) || !Number.isFinite(tx)) return null;
            const rectX = Math.min(pMinX, pMaxX);
            const rectY = Math.min(pMinY, pMaxY);
            const rectW = Math.abs(pMaxX - pMinX);
            const rectH = Math.abs(pMaxY - pMinY);
            const inwardCollapsed = dist < 0 && (
              targetShape?.kind === 'circle'
                ? targetShape.r + dist <= 0.1
                : Math.abs(dist) >= Math.min(box.width, box.height) * 0.5
            );
            const gizmoColor = inwardCollapsed ? '#f59e0b' : '#38bdf8';
            const labelOffsetX = dist < 0 ? -82 : 10;
            return (
              <g data-sketch-offset-gizmo="true" data-sketch-offset-dir={previewState.effectiveDir} data-sketch-offset-signed={String(Number(dist.toFixed(2)))}>
                {targetShape?.kind === 'circle' ? (() => {
                  if (inwardCollapsed) return null;
                  const [ccx, ccy] = project(targetShape.c);
                  const [erx] = project([targetShape.c[0] + Math.max(0.2, targetShape.r + dist), targetShape.c[1]]);
                  const rPx = Math.abs(erx - ccx);
                  return rPx > 2 ? (
                    <circle
                      cx={ccx}
                      cy={ccy}
                      r={rPx}
                      fill="none"
                      stroke={gizmoColor}
                      strokeWidth={1.75}
                      strokeDasharray="6 4"
                      data-sketch-offset-preview="true"
                      pointerEvents="none"
                    />
                  ) : null;
                })() : (
                  rectW > 2 && rectH > 2 && !inwardCollapsed ? (
                    <rect
                      x={rectX}
                      y={rectY}
                      width={rectW}
                      height={rectH}
                      fill="none"
                      stroke={gizmoColor}
                      strokeWidth={1.75}
                      strokeDasharray="6 4"
                      data-sketch-offset-preview="true"
                      pointerEvents="none"
                    />
                  ) : null
                )}
                <line x1={ax} y1={ay} x2={tx} y2={ty} stroke={gizmoColor} strokeWidth={2.5} pointerEvents="none" />
                <circle cx={tx} cy={ty} r={6} fill={gizmoColor} stroke="#0f172a" strokeWidth={1.5} pointerEvents="none" />
                <circle
                  cx={tx}
                  cy={ty}
                  r={15}
                  fill="transparent"
                  className="pointer-events-auto cursor-ew-resize"
                  data-sketch-offset-drag-handle="true"
                  onPointerDown={e => {
                    if (e.button !== 0 || spacePanActive) return;
                    e.stopPropagation();
                    const downPt = unproject(e.clientX, e.clientY) ?? tipWorld;
                    dragStateRef.current = {
                      kind: 'offset-drag',
                      startClient: [e.clientX, e.clientY],
                      startWorld: downPt,
                      startDistance: dist,
                      moved: false,
                    };
                    beginCapture(e);
                  }}
                />
                <g transform={`translate(${tx + labelOffsetX}, ${ty - 12})`} pointerEvents="none">
                  <rect x={0} y={-11} width={72} height={18} rx={9} fill="rgba(15,23,42,0.9)" stroke={gizmoColor} strokeWidth={1} />
                  <text x={36} y={1} textAnchor="middle" fill={inwardCollapsed ? '#fde68a' : '#e0f2fe'} fontSize={10.5} fontWeight={600} fontFamily="monospace" data-sketch-offset-label="true">
                    {`${dist >= 0 ? '+' : ''}${Number(dist.toFixed(1))} mm`}
                  </text>
                </g>
              </g>
            );
          })()}
          {/* In-canvas 2D Linear Pattern ΔX / ΔY spacing drag handles (#1590) */}
          {activeModifyPill === 'pattern' && patternDraft.mode === 'linear' && (() => {
            const targetIdx = validSelectedIndices.length > 0 ? validSelectedIndices[0]! : shapes.length - 1;
            const targetShape = targetIdx >= 0 && targetIdx < shapes.length ? shapes[targetIdx] : null;
            const box = targetShape ? computeShapeBounds(targetShape) : null;
            if (!box) return null;
            const [cx, cy] = project([box.cx, box.cy]);
            const [xTip, xTipY] = project([box.cx + patternDraft.dxMm, box.cy]);
            const [yTipX, yTip] = project([box.cx, box.cy + patternDraft.dyMm]);
            if (!Number.isFinite(cx) || !Number.isFinite(xTip)) return null;
            return (
              <g data-sketch-linear-pattern-gizmo="true">
                {patternDraft.count > 1 && (
                  <g>
                    <line x1={cx} y1={cy} x2={xTip} y2={xTipY} stroke="#38bdf8" strokeWidth={2.2} pointerEvents="none" />
                    <circle cx={xTip} cy={xTipY} r={6} fill="#38bdf8" stroke="#0f172a" strokeWidth={1.5} pointerEvents="none" />
                    <circle
                      cx={xTip}
                      cy={xTipY}
                      r={15}
                      fill="transparent"
                      className="pointer-events-auto cursor-ew-resize"
                      data-sketch-pattern-dx-handle="true"
                      onPointerDown={e => {
                        if (e.button !== 0 || spacePanActive) return;
                        e.stopPropagation();
                        const downPt = unproject(e.clientX, e.clientY) ?? [box.cx + patternDraft.dxMm, box.cy];
                        dragStateRef.current = {
                          kind: 'pattern-dx',
                          startClient: [e.clientX, e.clientY],
                          startWorld: downPt,
                          startSpacing: patternDraft.dxMm,
                          moved: false,
                        };
                        beginCapture(e);
                      }}
                    />
                    <g transform={`translate(${xTip + 10}, ${xTipY - 12})`} pointerEvents="none">
                      <rect x={0} y={-11} width={72} height={18} rx={9} fill="rgba(15,23,42,0.9)" stroke="#38bdf8" strokeWidth={1} />
                      <text x={36} y={1} textAnchor="middle" fill="#e0f2fe" fontSize={10.5} fontWeight={600} fontFamily="monospace">
                        {`ΔX ${patternDraft.dxMm}`}
                      </text>
                    </g>
                  </g>
                )}
                {patternDraft.countY > 1 && Number.isFinite(yTip) && (
                  <g>
                    <line x1={cx} y1={cy} x2={yTipX} y2={yTip} stroke="#34d399" strokeWidth={2.2} pointerEvents="none" />
                    <circle cx={yTipX} cy={yTip} r={6} fill="#34d399" stroke="#0f172a" strokeWidth={1.5} pointerEvents="none" />
                    <circle
                      cx={yTipX}
                      cy={yTip}
                      r={15}
                      fill="transparent"
                      className="pointer-events-auto cursor-ns-resize"
                      data-sketch-pattern-dy-handle="true"
                      onPointerDown={e => {
                        if (e.button !== 0 || spacePanActive) return;
                        e.stopPropagation();
                        const downPt = unproject(e.clientX, e.clientY) ?? [box.cx, box.cy + patternDraft.dyMm];
                        dragStateRef.current = {
                          kind: 'pattern-dy',
                          startClient: [e.clientX, e.clientY],
                          startWorld: downPt,
                          startSpacing: patternDraft.dyMm,
                          moved: false,
                        };
                        beginCapture(e);
                      }}
                    />
                    <g transform={`translate(${yTipX + 10}, ${yTip - 12})`} pointerEvents="none">
                      <rect x={0} y={-11} width={72} height={18} rx={9} fill="rgba(15,23,42,0.9)" stroke="#34d399" strokeWidth={1} />
                      <text x={36} y={1} textAnchor="middle" fill="#d1fae5" fontSize={10.5} fontWeight={600} fontFamily="monospace">
                        {`ΔY ${patternDraft.dyMm}`}
                      </text>
                    </g>
                  </g>
                )}
              </g>
            );
          })()}
          {/* In-canvas 2D Mirror axis preview line (#1590) */}
          {activeModifyPill === 'mirror' && (() => {
            const [ox, oy] = project([0, 0]);
            const [ax, ay] = project([0, 100]);
            if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
            const isVertical = Math.abs(ax - ox) <= Math.abs(ay - oy);
            return (
              <g data-sketch-mirror-axis-preview="true" pointerEvents="none">
                <line
                  x1={isVertical ? ox : 0}
                  y1={isVertical ? 0 : oy}
                  x2={isVertical ? ox : width}
                  y2={isVertical ? height : oy}
                  stroke="#a78bfa"
                  strokeWidth={1.6}
                  strokeDasharray="6 4"
                  opacity={0.8}
                />
              </g>
            );
          })()}
          {activeModifyPill === 'pattern' && patternDraft.mode === 'circular' && (() => {
            const pivotWorld: P2 = [patternDraft.centerX ?? 0, patternDraft.centerY ?? 0];
            const [px, py] = project(pivotWorld);
            if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
            const targetIdx = validSelectedIndices.length > 0 ? validSelectedIndices[0]! : shapes.length - 1;
            const targetBox = targetIdx >= 0 && targetIdx < shapes.length ? computeShapeBounds(shapes[targetIdx]!) : null;
            const orbitTargetScreen = targetBox ? project([targetBox.cx, targetBox.cy]) : null;
            const orbitR = orbitTargetScreen && Number.isFinite(orbitTargetScreen[0]) && Number.isFinite(orbitTargetScreen[1])
              ? Math.hypot(orbitTargetScreen[0] - px, orbitTargetScreen[1] - py)
              : 0;
            return (
              <g data-sketch-circular-pivot-gizmo="true">
                {orbitR > 6 && (
                  <circle
                    cx={px}
                    cy={py}
                    r={orbitR}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.25}
                    strokeDasharray="5 4"
                    opacity={0.75}
                    pointerEvents="none"
                  />
                )}
                <line x1={px - 12} y1={py} x2={px + 12} y2={py} stroke="#f59e0b" strokeWidth={1.6} pointerEvents="none" />
                <line x1={px} y1={py - 12} x2={px} y2={py + 12} stroke="#f59e0b" strokeWidth={1.6} pointerEvents="none" />
                <circle
                  cx={px}
                  cy={py}
                  r={7}
                  fill="rgba(245, 158, 11, 0.2)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  pointerEvents="none"
                />
                <circle
                  cx={px}
                  cy={py}
                  r={15}
                  fill="transparent"
                  className="pointer-events-auto cursor-grab"
                  data-sketch-circular-pivot-handle="true"
                  onPointerDown={e => {
                    if (e.button !== 0 || spacePanActive) return;
                    e.stopPropagation();
                    const downPt = unproject(e.clientX, e.clientY) ?? pivotWorld;
                    dragStateRef.current = {
                      kind: 'pattern-pivot',
                      startClient: [e.clientX, e.clientY],
                      startWorld: downPt,
                      startCenter: pivotWorld,
                      moved: false,
                    };
                    beginCapture(e);
                  }}
                />
                <g transform={`translate(${px + 12}, ${py - 12})`} pointerEvents="none">
                  <rect x={0} y={-11} width={88} height={18} rx={9} fill="rgba(15,23,42,0.88)" stroke="rgba(245,158,11,0.7)" strokeWidth={1} />
                  <text x={44} y={1} textAnchor="middle" fill="#fde68a" fontSize={10.5} fontWeight={600} fontFamily="monospace">
                    {`${pivotWorld[0]}, ${pivotWorld[1]}`}
                  </text>
                </g>
              </g>
            );
          })()}
          {(regionShadeEnabled || activeMode === 'paint-bucket') && regionShadeEval.hoveredRegion && !isDragging && !inlineDim && !isDimensionMode && (() => {
            const reg = regionShadeEval.hoveredRegion;
            const anchorPt = hoverWorld ?? reg.centroid;
            const [rx, ry] = project(anchorPt);
            if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
            const roleText = reg.degenerate
              ? t('sketch.regionShade.degenerateBadge')
              : reg.effectiveState === 'solid'
                ? t('sketch.regionShade.bossBadge')
                : t('sketch.regionShade.holeBadge');
            const metricsText = formatRegionHoverLabel(reg.areaMm2, reg.perimeterMm);
            const fullText = `${roleText} · ${metricsText}`;
            const pillW = Math.max(132, fullText.length * 6.8 + 20);
            const clampedX = Math.max(pillW * 0.5 + 10, Math.min(width - pillW * 0.5 - 10, rx));
            const clampedY = Math.max(88, Math.min(height - 110, ry - 44));
            const borderCol = reg.degenerate ? '#ef4444' : reg.effectiveState === 'solid' ? '#60a5fa' : '#94a3b8';
            return (
              <g className="pointer-events-none" data-region-hover-badge="true" data-region-hover-state={reg.effectiveState}>
                <rect
                  x={clampedX - pillW * 0.5}
                  y={clampedY - 12}
                  width={pillW}
                  height={24}
                  rx={6}
                  fill="rgba(15, 23, 42, 0.92)"
                  stroke={borderCol}
                  strokeWidth="1.25"
                />
                <text
                  x={clampedX}
                  y={clampedY + 4}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="11.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {fullText}
                </text>
              </g>
            );
          })()}

          <CanvasVnSegmentsAndVerticesSvg sketch={sketch} activeMode={activeMode} spacePanActive={spacePanActive} hoveredShapeIndex={hoveredShapeIndex} onChangeSelectedShapes={onChangeSelectedShapes} onUpdateSketch={onUpdateSketch} onPointerPassthrough={onPointerPassthrough} dimFirstPickArmedRef={dimFirstPickArmedRef} dimFirstSegmentRef={dimFirstSegmentRef} onNotify={onNotify} project={project} unproject={unproject} t={t} network={network} setNetwork={setNetwork} inlineDim={inlineDim} setInlineDim={setInlineDim} weldPreview={weldPreview} pencilPreviewPoints={pencilPreviewPoints} networkRef={networkRef} dragStateRef={dragStateRef} lastVertexTapRef={lastVertexTapRef} lastVertexToggleAtRef={lastVertexToggleAtRef} selfCommitRef={selfCommitRef} shapes={shapes} isPathEditing={isPathEditing} pathEditCircle={pathEditCircle} pathEditSlot={pathEditSlot} commitNetworkToSketch={commitNetworkToSketch} paintHover={paintHover} pathEditVisibleSegments={pathEditVisibleSegments} pathEditVisibleVertices={pathEditVisibleVertices} tangentHandles={tangentHandles} penPreview={penPreview} beginCapture={beginCapture} isDimensionMode={isDimensionMode} midPathInsertPreview={midPathInsertPreview} />
          {regularPolygonPreview && (() => {
            const previewR = regularPolygonPreview.radiusMm >= 1 ? regularPolygonPreview.radiusMm : 20;
            const previewPoly = createRegularPolygonShape(
              regularPolygonPreview.center,
              previewR,
              regularPolygonPreview.sides,
              regularPolygonPreview.radiusMm >= 1 ? regularPolygonPreview.startAngleRad : 0,
            );
            const screenPts = previewPoly.points.map(p => project(p));
            const pointsAttr = screenPts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
            const cScreen = project(regularPolygonPreview.center);
            const v0Screen = screenPts[0];
            return (
              <g data-regular-polygon-preview="true" pointerEvents="none">
                <polygon
                  points={pointsAttr}
                  fill="rgba(59, 130, 246, 0.12)"
                  stroke="#3b82f6"
                  strokeWidth="1.75"
                  strokeDasharray="5 3"
                />
                {v0Screen && (
                  <line
                    x1={cScreen[0]}
                    y1={cScreen[1]}
                    x2={v0Screen[0]}
                    y2={v0Screen[1]}
                    stroke="#60a5fa"
                    strokeWidth="1.25"
                    strokeDasharray="3 3"
                  />
                )}
                <circle cx={cScreen[0]} cy={cScreen[1]} r="3.5" fill="#3b82f6" stroke="#ffffff" strokeWidth="1.25" />
              </g>
            );
          })()}
          {/* Analytic Circle Handles (both Select mode and Path Edit mode — preserves kind: 'circle', #1588) */}
          {(() => {
            const activeCircleIdx =
              isPathEditing && pathEditCircle && pathEditTarget !== null
                ? pathEditTarget
                : isSelectDirect && !isPathEditing && !isDimensionMode && validSelectedIndices.length === 1 && shapes[validSelectedIndices[0]]?.kind === 'circle'
                  ? validSelectedIndices[0]
                  : null;
            const activeCircle = activeCircleIdx !== null ? shapes[activeCircleIdx] : null;
            if (activeCircleIdx === null || !activeCircle || activeCircle.kind !== 'circle') return null;
            const [cx, cy] = activeCircle.c;
            const r = activeCircle.r;
            const centerPt = project([cx, cy]);
            const cardinals: readonly { readonly idx: 0 | 1 | 2 | 3; readonly world: P2; readonly pt: readonly [number, number] }[] = [
              { idx: 0, world: [cx + r, cy], pt: project([cx + r, cy]) },
              { idx: 1, world: [cx, cy + r], pt: project([cx, cy + r]) },
              { idx: 2, world: [cx - r, cy], pt: project([cx - r, cy]) },
              { idx: 3, world: [cx, cy - r], pt: project([cx, cy - r]) },
            ];
            return (
              <g data-circle-path-edit="true">
                <circle
                  cx={centerPt[0]}
                  cy={centerPt[1]}
                  r="4.5"
                  fill="#3b82f6"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  className="pointer-events-auto cursor-move"
                  data-circle-center-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    const p = unproject(ev.clientX, ev.clientY);
                    if (!p) return;
                    dragStateRef.current = {
                      kind: 'circle-center',
                      shapeIndex: activeCircleIdx,
                      startClient: [ev.clientX, ev.clientY],
                      startWorld: p,
                      startPos: [cx, cy],
                      baseShapes: shapes,
                      moved: false,
                    };
                    beginCapture(ev);
                  }}
                />
                {cardinals.map(c => (
                  <circle
                    key={`cardinal-${c.idx}`}
                    cx={c.pt[0]}
                    cy={c.pt[1]}
                    r="4.75"
                    fill="#ffffff"
                    stroke="#3b82f6"
                    strokeWidth="1.75"
                    className="pointer-events-auto cursor-move"
                    data-circle-cardinal-vertex={String(c.idx)}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      const p = unproject(ev.clientX, ev.clientY);
                      if (!p) return;
                      dragStateRef.current = {
                        kind: 'circle-cardinal',
                        shapeIndex: activeCircleIdx,
                        cardinalIndex: c.idx,
                        circle: activeCircle,
                        startClient: [ev.clientX, ev.clientY],
                        startWorld: p,
                        startPos: c.world,
                        baseShapes: shapes,
                        moved: false,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
              </g>
            );
          })()}

          {/* Analytic Ellipse Handles: Center + ±Rx Major-Axis & ±Ry Minor-Axis (both Select mode and Path Edit mode, #1588) */}
          {(() => {
            const activeEllipseIdx =
              isPathEditing && pathEditEllipse && pathEditEllipse.ellipse && pathEditTarget !== null
                ? pathEditTarget
                : isSelectDirect && !isPathEditing && !isDimensionMode && validSelectedIndices.length === 1
                  && shapes[validSelectedIndices[0]]?.kind === 'polygon'
                  && Boolean((shapes[validSelectedIndices[0]] as Extract<SketchShape, { kind: 'polygon' }>).ellipse)
                  ? validSelectedIndices[0]
                  : null;
            const activeEllipse = activeEllipseIdx !== null ? shapes[activeEllipseIdx] : null;
            if (activeEllipseIdx === null || !activeEllipse || activeEllipse.kind !== 'polygon' || !activeEllipse.ellipse) return null;
            const def = activeEllipse.ellipse;
            const [cx, cy] = def.center;
            const rad = (def.angle * Math.PI) / 180;
            const ux = Math.cos(rad);
            const uy = Math.sin(rad);
            const nx = -uy;
            const ny = ux;
            const rxPosWorld: P2 = [cx + ux * def.rx, cy + uy * def.rx];
            const rxNegWorld: P2 = [cx - ux * def.rx, cy - uy * def.rx];
            const ryPosWorld: P2 = [cx + nx * def.ry, cy + ny * def.ry];
            const ryNegWorld: P2 = [cx - nx * def.ry, cy - ny * def.ry];
            const pC = project([cx, cy]);
            const pRxPos = project(rxPosWorld);
            const pRxNeg = project(rxNegWorld);
            const pRyPos = project(ryPosWorld);
            const pRyNeg = project(ryNegWorld);
            return (
              <g data-ellipse-path-edit="true">
                <line x1={pRxNeg[0]} y1={pRxNeg[1]} x2={pRxPos[0]} y2={pRxPos[1]} stroke="#38bdf8" strokeWidth="1.25" strokeDasharray="4 3" className="pointer-events-none" />
                <line x1={pRyNeg[0]} y1={pRyNeg[1]} x2={pRyPos[0]} y2={pRyPos[1]} stroke="#22d3ee" strokeWidth="1.25" strokeDasharray="3 3" className="pointer-events-none" />
                <circle
                  cx={pC[0]}
                  cy={pC[1]}
                  r="4.75"
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  className="pointer-events-auto cursor-move"
                  data-ellipse-center-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    const p = unproject(ev.clientX, ev.clientY);
                    if (!p) return;
                    dragStateRef.current = {
                      kind: 'ellipse-center',
                      shapeIndex: activeEllipseIdx,
                      startClient: [ev.clientX, ev.clientY],
                      startWorld: p,
                      startPos: [cx, cy],
                      baseShapes: shapes,
                      moved: false,
                    };
                    beginCapture(ev);
                  }}
                />
                {([
                  { sign: 1 as const, pt: pRxPos, world: rxPosWorld },
                  { sign: -1 as const, pt: pRxNeg, world: rxNegWorld },
                ]).map(item => (
                  <circle
                    key={`ellipse-rx-${item.sign}`}
                    cx={item.pt[0]}
                    cy={item.pt[1]}
                    r="4.75"
                    fill="#ffffff"
                    stroke="#38bdf8"
                    strokeWidth="1.75"
                    className="pointer-events-auto cursor-ew-resize"
                    data-ellipse-rx-handle={String(item.sign)}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      const p = unproject(ev.clientX, ev.clientY);
                      if (!p) return;
                      dragStateRef.current = {
                        kind: 'ellipse-rx',
                        shapeIndex: activeEllipseIdx,
                        sign: item.sign,
                        startClient: [ev.clientX, ev.clientY],
                        startWorld: p,
                        startPos: item.world,
                        baseShapes: shapes,
                        moved: false,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
                {([
                  { sign: 1 as const, pt: pRyPos, world: ryPosWorld },
                  { sign: -1 as const, pt: pRyNeg, world: ryNegWorld },
                ]).map(item => (
                  <circle
                    key={`ellipse-ry-${item.sign}`}
                    cx={item.pt[0]}
                    cy={item.pt[1]}
                    r="4.75"
                    fill="#06b6d4"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    className="pointer-events-auto cursor-ns-resize"
                    data-ellipse-ry-handle={String(item.sign)}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      const p = unproject(ev.clientX, ev.clientY);
                      if (!p) return;
                      dragStateRef.current = {
                        kind: 'ellipse-ry',
                        shapeIndex: activeEllipseIdx,
                        sign: item.sign,
                        startClient: [ev.clientX, ev.clientY],
                        startWorld: p,
                        startPos: item.world,
                        baseShapes: shapes,
                        moved: false,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
              </g>
            );
          })()}

          {/* Analytic Fit-Point Spline Path Edit Mode: Exact Fit-Point Handles (preserving smooth G1 spline) */}
          {isPathEditing && pathEditSpline && pathEditSpline.spline && pathEditTarget !== null && (
            <g data-spline-path-edit="true">
              {pathEditSpline.spline.fit.map((fp, fitIdx) => {
                const pt = project(fp);
                return (
                  <circle
                    key={`spline-fit-${fitIdx}`}
                    cx={pt[0]}
                    cy={pt[1]}
                    r="4.75"
                    fill="#ffffff"
                    stroke="#38bdf8"
                    strokeWidth="1.75"
                    className="pointer-events-auto cursor-move"
                    data-spline-fit-handle={String(fitIdx)}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      const p = unproject(ev.clientX, ev.clientY);
                      if (!p) return;
                      dragStateRef.current = {
                        kind: 'spline-fit',
                        shapeIndex: pathEditTarget,
                        fitIndex: fitIdx,
                        startClient: [ev.clientX, ev.clientY],
                        startWorld: p,
                        startPos: [fp[0], fp[1]],
                        baseShapes: shapes,
                        moved: false,
                      };
                      beginCapture(ev);
                    }}
                  />
                );
              })}
            </g>
          )}

          <CanvasVnSlotAndGuidesSvg spacePanActive={spacePanActive} project={project} isDragging={isDragging} marqueeRect={marqueeRect} pathEditTarget={pathEditTarget} dragStateRef={dragStateRef} shapes={shapes} isPathEditing={isPathEditing} pathEditCircle={pathEditCircle} pathEditSlot={pathEditSlot} cornerData={inlineDim ? null : cornerData} selectedCornerVertexIndices={selectedCornerVertexIndices} beginCapture={beginCapture} redlineGuides={redlineGuides} />
          {(isDragging ? dragSnapGuides : smartGuidesResult.modelGuides).map((g, idx) => {
            const p0 = project(g.from);
            const p1 = project(g.to);
            if (![p0[0], p0[1], p1[0], p1[1]].every(Number.isFinite)) return null;
            const isModelGuide = Boolean(g.sourceKind);
            const strokeColor = isModelGuide ? '#22d3ee' : '#ec4899';
            return (
              <g
                key={`snap-guide-${g.axis}-${idx}`}
                className="pointer-events-none"
                data-smart-guide={g.axis}
                data-smart-guide-source={isModelGuide ? 'model-3d' : 'sketch-2d'}
              >
                <line
                  x1={p0[0]}
                  y1={p0[1]}
                  x2={p1[0]}
                  y2={p1[1]}
                  stroke={strokeColor}
                  strokeWidth="1.4"
                  strokeDasharray="4 3"
                />
                <circle cx={p0[0]} cy={p0[1]} r="2.5" fill={strokeColor} />
                <circle cx={p1[0]} cy={p1[1]} r="2.5" fill={strokeColor} />
              </g>
            );
          })}
          {(isDragging ? lockedModelSnaps : smartGuidesResult.lockedPoints).map((mt, idx) => {
            const ptPx = project(mt.point);
            if (!Number.isFinite(ptPx[0]) || !Number.isFinite(ptPx[1])) return null;
            return (
              <g
                key={`model-snap-marker-${mt.kind}-${idx}`}
                className="pointer-events-none"
                data-model-snap-marker={mt.kind}
              >
                <circle
                  cx={ptPx[0]}
                  cy={ptPx[1]}
                  r="8"
                  fill="rgba(34, 211, 238, 0.14)"
                  stroke="#22d3ee"
                  strokeWidth="1.5"
                />
                <circle cx={ptPx[0]} cy={ptPx[1]} r="2.5" fill="#22d3ee" />
              </g>
            );
          })}

          {/* Cross-shape Geometric Constraint Badges (∥, ⊥, =) (#1908, #1923) */}
          {!isPathEditing && getSketchGeometricConstraints(sketch).map(gc => {
            const glyph = gc.kind === 'parallel' ? '∥' : gc.kind === 'perpendicular' ? '⊥' : gc.kind === 'equal' ? '=' : null;
            if (!glyph) return null;
            return gc.shapeIndices.map((sIdx, ord) => {
              const sh = shapes[sIdx];
              if (!sh) return null;
              let midWorld: P2 | null = null;
              if (sh.kind === 'polygon' && sh.points.length >= 2) {
                midWorld = [(sh.points[0]![0] + sh.points[1]![0]) * 0.5, (sh.points[0]![1] + sh.points[1]![1]) * 0.5];
              } else if (sh.kind === 'circle') {
                midWorld = [sh.c[0] + sh.r * 0.7, sh.c[1] + sh.r * 0.7];
              } else if (sh.kind === 'rectangle') {
                midWorld = [(sh.a[0] + sh.b[0]) * 0.5, Math.max(sh.a[1], sh.b[1])];
              }
              if (!midWorld) return null;
              const [mx, my] = project(midWorld);
              if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;
              const bx = mx + (ord % 2 === 0 ? -14 : 14);
              const by = my - 16;
              return (
                <g
                  key={`${gc.id}-${sIdx}`}
                  className="pointer-events-auto cursor-pointer"
                  data-sketch-geo-badge={gc.kind}
                  data-sketch-geo-shape={String(sIdx)}
                  onPointerDown={ev => {
                    ev.stopPropagation();
                    onUpdateSketch(prev => {
                      if (!prev) return prev;
                      const remaining = getSketchGeometricConstraints(prev).filter(item => item.id !== gc.id);
                      const next = withSketchGeometricConstraints(prev, remaining);
                      latestSketchRef.current = next;
                      return next;
                    });
                    onNotify?.(t('sketch.constraint.removedTitle', { name: glyph }));
                  }}
                >
                  <title>{t('sketch.constraint.removeBadgeTip', { name: glyph })}</title>
                  <rect x={bx - 9} y={by - 9} width={18} height={18} rx={4} fill="#1d4ed8" stroke="#93c5fd" strokeWidth="1" />
                  <text x={bx} y={by + 3.5} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700" fontFamily="IBM Plex Mono, monospace">{glyph}</text>
                </g>
              );
            });
          })}
          {/* Visual Lock Badges for Fixed Shapes (#1176) */}
          {shapes.map((sh, shapeIdx) => {
            if (!isShapeFixed(sh)) return null;
            let anchorWorld: P2 | null = null;
            if (sh.kind === 'circle') {
              anchorWorld = [sh.c[0], sh.c[1]];
            } else if (sh.kind === 'slot') {
              anchorWorld = [(sh.a[0] + sh.b[0]) * 0.5, (sh.a[1] + sh.b[1]) * 0.5];
            } else if (sh.kind === 'rectangle') {
              anchorWorld = [Math.min(sh.a[0], sh.b[0]), Math.max(sh.a[1], sh.b[1])];
            } else if (sh.kind === 'polygon' && sh.points.length > 0) {
              anchorWorld = [sh.points[0]![0], sh.points[0]![1]];
            }
            if (!anchorWorld) return null;
            const [bx, by] = project(anchorWorld);
            if (!Number.isFinite(bx) || !Number.isFinite(by)) return null;
            const cx = bx + 12;
            const cy = by - 12;
            return (
              <g
                key={`fixed-badge-${shapeIdx}`}
                className="pointer-events-none"
                data-vn-fixed-badge={shapeIdx}
                transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}
              >
                <circle r="8.5" fill="rgba(15, 23, 42, 0.92)" stroke="#34d399" strokeWidth="1.25" />
                <path
                  d="M -2.5 -0.5 V -2.5 A 2.5 2.5 0 0 1 2.5 -2.5 V -0.5 M -3.5 -0.5 H 3.5 V 4 H -3.5 Z"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          <CanvasVnTransformAndDiagnosticsSvg activeMode={activeMode} spacePanActive={spacePanActive} diagnostics={diagnostics} focusedDiagnosticId={focusedDiagnosticId} onApplyDiagnosticRepair={onApplyDiagnosticRepair} onNotify={onNotify} width={width} project={project} unproject={unproject} t={t} network={network} hoverWorld={hoverWorld} isDragging={isDragging} activeRotationDeg={activeRotationDeg} setActiveRotationDeg={setActiveRotationDeg} touchLoupe={touchLoupe} setActiveGapReadout={setActiveGapReadout} dragStateRef={dragStateRef} shapes={shapes} validSelectedIndices={validSelectedIndices} selectionBounds={selectionBounds} isSelectDirect={isSelectDirect} isScaleMode={isScaleMode} isPathEditing={isPathEditing} applyShapesUpdate={applyShapesUpdate} beginCapture={beginCapture} topologySummary={topologySummary} smartGapGroup={smartGapGroup} liveCursorHudText={inlineDim ? null : liveCursorHudText} liveCursorScreen={liveCursorScreen} cursorInferenceSummary={cursorInferenceSummary} />
        </svg>
      )}

      <CanvasVnInlinePopovers onClearInstantSizing={onClearInstantSizing} onNotify={onNotify} inlineDim={inlineDim} setInlineDim={setInlineDim} instantSizeDraft={instantSizeDraft} setInstantSizeDraft={setInstantSizeDraft} instantPrimaryRef={instantPrimaryRef} instantSecondaryRef={instantSecondaryRef} shapes={shapes} applyShapesUpdate={applyShapesUpdate} handleCommitInlineDim={handleCommitInlineDim} inlineDimScreen={inlineDimScreen} />
      {contextMenu && (
        <div
          role="menu"
          aria-label="2D Sketch shape actions"
          data-sketch-context-menu="true"
          className="pointer-events-auto absolute z-20 flex w-56 flex-col gap-0.5 rounded-lg border border-border bg-popover/95 p-1.5 text-[13px] shadow-xl backdrop-blur-md"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onPointerDown={e => e.stopPropagation()}
          onContextMenu={e => e.preventDefault()}
        >
          <CanvasVnContextMenuItems activeMode={activeMode} onChangeMode={onChangeMode} onSelectSketchTool={onSelectSketchTool} t={t} network={network} setContextMenu={setContextMenu} clipboardRef={clipboardRef} shapes={shapes} validSelectedIndices={validSelectedIndices} isPathEditing={isPathEditing} enterPathEditMode={enterPathEditMode} exitPathEditMode={exitPathEditMode} handleCopySelected={handleCopySelected} handlePasteClipboard={handlePasteClipboard} handleDuplicateSelected={handleDuplicateSelected} handleFlipSelected={handleFlipSelected} handleToggleSelectedConstruction={handleToggleSelectedConstruction} handleJoinSelection={handleJoinSelection} handleOutlineStrokeSelected={() => handleOutlineStrokeSelected()} handleSliceSelected={handleSliceSelected} handleHealDeleteSelectedVertices={handleHealDeleteSelectedVertices} handleDeleteSelected={handleDeleteSelected} />
        </div>
      )}

      <SketchToolDock
        sketch={sketch}
        activeCanvasMode={activeMode}
        snapStep={snapStep}
        symmetryAxis={symmetryAxis}
        canFlatten={closedShapeIndices.length >= 2}
        selectedCount={validSelectedIndices.length}
        selectedShapeIndices={validSelectedIndices}
        isPathEditing={isPathEditing}
        pathEditShapeIndex={pathEditTarget}
        pathEditVertexCount={network.selectedVertexIds.length}
        pathEditSegmentCount={network.selectedSegmentIds.length}
        toolLocked={toolLocked}
        onToggleToolLocked={onToggleToolLocked}
        centerRectangleMode={centerRectangleMode}
        onChangeCenterRectangleMode={onChangeCenterRectangleMode}
        regionShadeEnabled={regionShadeEnabled}
        onToggleRegionShade={onToggleRegionShade}
        onSelectSketchTool={onSelectSketchTool}
        regularPolygonSides={regularPolygonSides}
        onChangeRegularPolygonSides={sides => setRegularPolygonSides(clampRegularPolygonSides(sides))}
        onInsertRegularPolygon={sides => {
          const effectiveSides = clampRegularPolygonSides(sides ?? regularPolygonSides);
          const existing = getSketchShapes(sketch);
          const basePoly = createRegularPolygonShape([0, 0], 20, effectiveSides);
          const poly = sketch.construct ? { ...basePoly, construction: true as const } : basePoly;
          const nextShapes = [...existing, poly];
          const nextIndex = nextShapes.length - 1;
          applyShapesUpdate(nextShapes, { activeIndex: nextIndex });
          onChangeSelectedShapes([nextIndex]);
          onNotify?.(
            t('sketch.regularPolygon.createdTitle', { sides: effectiveSides }),
            t('sketch.regularPolygon.createdHint', { radius: 20 }),
          );
        }}
        onChangeCanvasMode={onChangeMode}
        onChangeSymmetryAxis={onChangeSymmetryAxis}
        onTriggerTraceImage={onTriggerTraceImage}
        onOpenParametricProfile={onOpenParametricProfile}
        onToggleConstruction={handleToggleSelectedConstruction}
        onClearProfile={handleClearProfileWithToast}
        onCycleSnapStep={onCycleSnapStep}
        onFlatten={handleFlatten}
        onJoinSelection={handleJoinSelection}
        onOutlineStroke={handleOutlineStrokeSelected}
        onSliceSelection={handleSliceSelected}
        onExportCleanDxf={handleExportCleanDxf}
        onRequestFilletPathEdit={handleRequestFilletPathEdit}
        filletRadiusMm={activeCornerValueMm}
        cornerBlendKind={cornerBlendKind}
        onChangeCornerBlendKind={setCornerBlendKind}
        onChangeFilletRadiusMm={handleChangeFilletRadiusMm}
        activeModifyPill={activeModifyPill}
        onChangeActiveModifyPill={handleChangeActiveModifyPill}
        modifyStepHintKey={modifyStepHintKey}
        offsetDistInput={offsetDistInput}
        onChangeOffsetDistInput={setOffsetDistInput}
        offsetDir={offsetDir}
        onChangeOffsetDir={setOffsetDir}
        onApplyModifyOffset={handleApplyModifyOffset}
        onInvalidOffsetSubmit={() => onNotify?.(t('sketch.modify.offset'), t('sketch.modify.offsetInvalidHint'))}
        onApplyModifyMirror={handleApplyModifyMirror}
        mirrorAssociative={mirrorAssociative}
        onToggleMirrorAssociative={() => setMirrorAssociative(v => !v)}
        mirrorAxisMode={mirrorAxisMode}
        onChangeMirrorAxisMode={mode => {
          setMirrorAxisMode(mode);
          if (mode === 'pick-line') {
            const targets = validSelectedIndices.length > 0
              ? validSelectedIndices
              : shapes.length > 0 ? [shapes.length - 1] : [];
            if (targets.length > 0) setModifyTargetIndices(targets);
            onNotify?.(t('sketch.modify.mirror'), t('sketch.modify.pill.mirrorPickLineHint'));
          }
        }}
        hasPickedMirrorAxisLine={Boolean(pickedMirrorAxisLine)}
        inkBeautifyEnabled={inkBeautifyEnabled}
        onToggleInkBeautify={() => setInkBeautifyEnabled(v => !v)}
        patternDraft={patternDraft}
        onChangePatternDraft={setPatternDraft}
        onApplyPattern2D={handleApplyPattern2D}
        project3DMode={project3DMode}
        onChangeProject3DMode={setProject3DMode}
        project3DConstruction={project3DConstruction}
        onToggleProject3DConstruction={() => setProject3DConstruction(v => !v)}
        onApplyProject3D={() => handleApplyProject3D()}
        blendDraft={blendDraft}
        onChangeBlendDraft={setBlendDraft}
        onApplyBlend2D={cfg => { handleApplyBlend2D(cfg); }}
        onFinishOpenChain={handleFinishOpenChain}
        onCloseOpenChain={handleCloseOpenChain}
        readyToExtrude={regionShadeEval.regions.length > 0}
        onFinishAndExtrude={onFinishAndExtrude}
        onApplyFloatingConstraint={handleApplyFloatingConstraint}
        onApplyAdaptiveConstraint={handleApplyAdaptiveConstraint}
        pendingConstraintId={pendingConstraintId}
        onArmConstraintTool={handleArmConstraintTool}
        onCancelPendingConstraint={() => setPendingConstraintId(null)}
        constraintConflict={constraintConflict}
        onApplyConstraintAlternative={handleApplyConstraintAlternative}
        onDismissConstraintConflict={() => setConstraintConflict(null)}
        onFinishSketch={onFinishSketch}
      />
    </div>
  );
});
