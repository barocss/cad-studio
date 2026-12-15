import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { arcOf, type P2, type Polygon, type SketchShape, type SketchState, type SketchTool } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  applyInlineSegmentDimension,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  commitCornerRadiusDrag,
  computeDeadzonedVertexDragTarget,
  computePenSmartGuides,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  getPenRubberBandPreview,
  getVisibleTangentHandles,
  isVertexDoubleTap,
  moveVectorNetworkVertex,
  parseInlineDimensionFormula,
  penDragHandleOnPlacedVertex,
  penEndChain,
  penPlaceVertexWithSymmetry,
  resolveCmdSegmentGesture,
  toggleSelectionId,
  toggleVertexSmoothSharp,
  translateVectorNetworkSegments,
  unifySketchVectorNetwork,
  type CanvasBendFeedback,
  type CanvasCornerTarget,
  type CanvasVectorNetwork,
  type CanvasVectorTool,
  type PenSmartGuide,
  type SymmetryAxis,
  type TangentSymmetryMode,
  type VertexTapSample,
} from '../sketch/canvasVectorNetwork';
import {
  altClickBucketDissolveWall,
  deleteAndHealNetworkVertices,
  findExactClosestPointOnSegment,
  findMidPathInsertTarget,
  findOpenEndpointWeldTarget,
  healDeleteSegmentWithRegionRetention,
  insertMidPathVertexOnSegment,
  joinVectorNetworkSelection,
  setVertexTangentSymmetry,
  weldOpenEndpoints,
  type OpenEndpointWeldTarget,
} from '../sketch/sketchVectorWaveA';
import {
  applyUniformSmartGap,
  detectSmartGapHandles,
  fitFreehandStrokeToVectorNetwork,
  outlineStrokeToClosedProfile,
  scaleShapesProportionally,
} from '../sketch/sketchVectorWaveB';
import {
  applySliceToSketchState,
  canSliceSketchShapes,
  flattenSketchBooleanGroup,
} from '../sketch/vectorNetworkSketch';
import {
  activateSelectedShapeInSketch,
  applyCircleDiameterDimension,
  applyShapesToSketch,
  applySlotLengthDimension,
  applySlotRadiusDimension,
  classifyOffsetDirectionForPoint,
  cloneSelectedShapes,
  computeAltRedlineGuides,
  computeScaledBox,
  computeSelectionBounds,
  computeShapeBounds,
  computeSmartAlignmentSnap,
  deleteSelectedShapes,
  duplicateStepRepeatShapes,
  flipSelectedShapes,
  formatSelectionDimensionLabel,
  getSketchShapes,
  hitTestSketchShape,
  mirrorCopySelectedShapes,
  mirrorCopyShapesAcrossLine,
  offsetSelectedShapes,
  pickSketchShapeOrSegmentAtPoint,
  promoteCircleToFourArcPolygon,
  resolveMirrorLineForCanvasClick,
  rotateSelectedShapes,
  scaleSelectedShapes,
  selectShapesInMarquee,
  slotToEditablePolygon,
  snapPointToModelTargets,
  snapRotationAngleDeg,
  toggleConstructionOnShapes,
  translateSelectedShapes,
  type Bounds2D,
  type ModelSnapTarget2D,
  type SmartAlignmentGuide,
  type StepRepeatDelta,
  type TransformHandleId,
} from '../sketch/sketch2dTransform';
import type { FloatingConstraintAction } from '../sketch/sketchToolDockModel';
import {
  applyInstantPostDrawSize,
  applyRectCornerRadius,
  computeRectObjectCornerHandles,
  isSharpFourCornerRect,
  type CornerEditableRectShape,
} from '../sketch/sketchUxV2';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import {
  applyAdaptiveConstraintWithConflictCheck,
  applyConstraintConflictAlternative,
  requiredEntityCountForConstraint,
  type AdaptiveConstraintId,
  type ConstraintConflictAlternative,
} from '../sketch/constraintContextBar';
import {
  checkConstrainedNudgeLock,
  computeArrowNudgeDelta,
  computeArrowNudgeStep,
  computeTouchHitToleranceMm,
  computeTouchLoupeState,
  formatNudgeReadout,
  nudgeVectorNetworkVertices,
  resolveSelectedPolygonPointIndices,
  resolveSketchPhysicalKeyAction,
  TOUCH_ERGONOMICS_CONSTANTS,
  type TouchLoupeState,
} from '../sketch/sketchErgonomics';
import type {
  SketchDiagnosticRepairAction,
  SketchDiagnosticsReport,
} from '../sketch/sketchDiagnostics';
import {
  classifySketchRegionsForShade,
  formatExtrudeDepthMm,
  formatRegionHoverLabel,
  normalizeExtrudeDepthDraft,
  parseLiveExtrudeDepthDraft,
  SKETCH_REGION_SHADE_DEFAULTS,
  toggleSketchRegionBossHole,
  type InSketchExtrudeOp,
  type InSketchExtrudePreviewState,
} from '../sketch/sketchRegionShade';
import {
  classifyVectorNetworkTopologyNodes,
  isSnapSuppressedByModifier,
  penSplitAndConnectSegment,
  resolveNearCursorInferenceGlyphs,
  smartDeleteSelectedVertices,
  TOPOLOGY_ERGONOMICS_CONSTANTS,
} from '../sketch/sketchNodeTopology';
import { SketchToolDock } from './SketchToolDock';
import type { ModifyInlinePillKind } from '../sketch/sketchToolDockModel';
import {
  DEFAULT_SKETCH_FILLET_RADIUS_MM,
  collectFilletableSketchCorners,
  evaluateInteractiveCornerFillet,
  findFilletCornerTarget,
  findFilletSegmentHit,
  resolveFilletCornerFromTwoSegments,
  type FilletSegmentHit,
} from '../sketch/sketchCornerFillet';

export interface CanvasVectorNetworkOverlayProps {
  readonly sketch: SketchState;
  readonly activeMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly spacePanActive?: boolean;
  readonly parameters?: Readonly<Record<string, number>>;
  /** Projected 3D model vertices, circular hole centers, midpoints, and edge crossings on sketch.plane (#149). */
  readonly modelSnapTargets?: readonly ModelSnapTarget2D[];
  readonly selectedShapeIndices: readonly number[];
  readonly hoveredShapeIndex?: number | null;
  readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
  readonly toolLocked?: boolean;
  readonly onToggleToolLocked?: () => void;
  readonly instantSizingIndex?: number | null;
  readonly onClearInstantSizing?: () => void;
  /** Auto-enter Path Edit Mode for this shape index upon sketch reopen (e.g. Sweep Edit Path Sketch — #151). */
  readonly autoPathEditTarget?: number | null;
  readonly onConsumeAutoPathEdit?: () => void;
  /** Explainable 2D Sketch diagnostics & 1-click repair hooks (#99). */
  readonly diagnostics?: SketchDiagnosticsReport | null;
  readonly focusedDiagnosticId?: string | null;
  readonly onApplyDiagnosticRepair?: (repair: SketchDiagnosticRepairAction) => void;
  /** Always-on translucent region shading & in-sketch quick extrude preview (#98). */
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
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  readonly onCommitSketchHistory?: (before: SketchState, after: SketchState) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
  /** Exact viewport canvas dimensions in CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Camera projection: 2D sketch-plane mm -> viewport CSS pixels [x, y]. */
  readonly project: (pt: P2) => readonly [number, number];
  /** Camera unprojection: client pointer [clientX, clientY] -> 2D sketch-plane mm. */
  readonly unproject: (clientX: number, clientY: number) => P2 | null;
  /** Optional wheel passthrough so canvas zoom works seamlessly over interactive sketch tools. */
  readonly onWheelPassthrough?: (event: React.WheelEvent<SVGSVGElement>) => void;
  /** Optional middle-drag pan passthrough so middle-button drag pans the 2D sketch smoothly (#168). */
  readonly onPointerPassthrough?: {
    readonly onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => void;
    readonly onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => void;
    readonly onPointerUp: (event: React.PointerEvent<SVGSVGElement>) => void;
  };
}

type DragState =
  | {
      readonly kind: 'pen-drag';
      readonly anchor: P2;
      readonly placedVertexId: string;
      readonly createdSegmentId: string | null;
      readonly dragged: boolean;
    }
  | {
      readonly kind: 'tangent';
      readonly segmentId: string;
      readonly end: 'start' | 'end';
      readonly startClient: readonly [number, number];
      moved: boolean;
    }
  | {
      readonly kind: 'vertex';
      readonly vertexId: string;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly pointerType?: string;
      moved: boolean;
    }
  | {
      readonly kind: 'segment-move';
      readonly segmentIds: readonly string[];
      readonly baseNetwork: CanvasVectorNetwork;
      readonly startWorld: P2;
      readonly startClient: readonly [number, number];
      moved: boolean;
    }
  | { readonly kind: 'bend'; readonly segmentId: string; readonly altKey: boolean }
  | {
      readonly kind: 'cmd-segment';
      readonly segmentId: string;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly altKey: boolean;
    }
  | {
      readonly kind: 'corner';
      readonly target: CanvasCornerTarget;
      readonly basePolygon: Polygon;
      readonly vertexIndex: number;
      readonly vertex: P2;
      readonly maxRadius: number;
    }
  | {
      readonly kind: 'shape-move';
      readonly startPt: P2;
      readonly baseShapes: readonly SketchShape[];
      readonly movingIndices: readonly number[];
      readonly altDuplicated: boolean;
      readonly moved: boolean;
      readonly lastDx: number;
      readonly lastDy: number;
    }
  | {
      readonly kind: 'marquee';
      readonly startPt: P2;
      readonly currentPt: P2;
      readonly additive: boolean;
      readonly baseSelection: readonly number[];
    }
  | {
      readonly kind: 'shape-scale';
      readonly handle: TransformHandleId;
      readonly baseBox: Bounds2D;
      readonly baseShapes: readonly SketchShape[];
      readonly indices: readonly number[];
      readonly lastScaleX: number;
      readonly lastScaleY: number;
    }
  | {
      readonly kind: 'shape-rotate';
      readonly center: P2;
      readonly startAngleDeg: number;
      readonly currentDeltaDeg: number;
      readonly baseShapes: readonly SketchShape[];
      readonly indices: readonly number[];
    }
  | {
      readonly kind: 'circle-center';
      readonly shapeIndex: number;
      readonly startPt: P2;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'circle-cardinal';
      readonly shapeIndex: number;
      readonly cardinalIndex: 0 | 1 | 2 | 3;
      readonly circle: Extract<SketchShape, { kind: 'circle' }>;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'slot-end';
      readonly shapeIndex: number;
      readonly end: 'a' | 'b';
      readonly slot: Extract<SketchShape, { kind: 'slot' }>;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'slot-radius';
      readonly shapeIndex: number;
      readonly slot: Extract<SketchShape, { kind: 'slot' }>;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'rect-corner';
      readonly shapeIndex: number;
      readonly cornerIndex: 0 | 1 | 2 | 3;
      readonly cornerPoint: P2;
      readonly inwardBisector: P2;
      readonly maxRadius: number;
      readonly baseRect: CornerEditableRectShape;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'pencil-draw';
      readonly points: P2[];
    }
  | {
      readonly kind: 'smart-gap';
      readonly axis: 'horizontal' | 'vertical';
      readonly handleIndex: number;
      readonly startGapMm: number;
      readonly startPt: P2;
      readonly orderedShapeIndices: readonly number[];
      readonly baseShapes: readonly SketchShape[];
      readonly currentGapMm: number;
    };

const TRANSFORM_HANDLE_CURSOR: Readonly<Record<TransformHandleId, string>> = Object.freeze({
  nw: 'cursor-nwse-resize',
  n: 'cursor-ns-resize',
  ne: 'cursor-nesw-resize',
  e: 'cursor-ew-resize',
  se: 'cursor-nwse-resize',
  s: 'cursor-ns-resize',
  sw: 'cursor-nesw-resize',
  w: 'cursor-ew-resize',
});

const ORIGIN_BOX: Bounds2D = Object.freeze({
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
  cx: 0,
  cy: 0,
  width: 0,
  height: 0,
});

type InlineDimEditorState =
  | {
      readonly kind: 'segment';
      readonly segmentId: string;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'slot-length';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'slot-radius';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'circle-diameter';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    };

function ringToProjectedPoints(ring: readonly P2[], project: (pt: P2) => readonly [number, number]): string {
  return ring
    .map(pt => {
      const [sx, sy] = project(pt);
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
}

function segmentToProjectedPath(
  net: CanvasVectorNetwork,
  seg: CanvasVectorNetwork['segments'][number],
  project: (pt: P2) => readonly [number, number],
): string | null {
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) return null;
  const [x0, y0] = project([va.x, va.y]);
  const [x1, y1] = project([vb.x, vb.y]);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;

  if (seg.kind === 'cubic-bezier' && seg.tangentStart && seg.tangentEnd) {
    const [cx1, cy1] = project([va.x + seg.tangentStart[0], va.y + seg.tangentStart[1]]);
    const [cx2, cy2] = project([vb.x + seg.tangentEnd[0], vb.y + seg.tangentEnd[1]]);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > 1e-5) {
    const chord = Math.hypot(vb.x - va.x, vb.y - va.y);
    if (chord > 1e-5) {
      const arc = arcOf([va.x, va.y], [vb.x, vb.y], seg.bulge);
      if (Number.isFinite(arc.radius) && arc.radius > 1e-5 && Math.abs(arc.sweep) > 1e-5) {
        const steps = Math.max(24, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 24)));
        const parts: string[] = [`M ${x0.toFixed(1)} ${y0.toFixed(1)}`];
        for (let i = 1; i <= steps; i++) {
          const ang = arc.start + (arc.sweep * i) / steps;
          const [px, py] = project([arc.center[0] + Math.cos(ang) * arc.radius, arc.center[1] + Math.sin(ang) * arc.radius]);
          parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
        }
        return parts.join(' ');
      }
    }
  }
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/**
 * Camera-Projected Unified Vector Network Overlay + Bottom-Center 7-Slot 2D Sketch Tool Dock (#83, #89, #90, #93, #94, #95, #101).
 */
export const CanvasVectorNetworkOverlay = memo(function CanvasVectorNetworkOverlay({
  sketch,
  activeMode,
  snapStep,
  symmetryAxis,
  spacePanActive = false,
  parameters = {},
  modelSnapTargets = [],
  selectedShapeIndices,
  hoveredShapeIndex = null,
  onChangeSelectedShapes,
  toolLocked = false,
  onToggleToolLocked,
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
  const filletRadiusRef = useRef<number>(filletRadiusMm);
  filletRadiusRef.current = filletRadiusMm;
  const handleChangeFilletRadiusMm = useCallback((nextRadius: number) => {
    filletRadiusRef.current = nextRadius;
    setFilletRadiusMm(nextRadius);
  }, []);
  const [filletFirstSegment, setFilletFirstSegment] = useState<FilletSegmentHit | null>(null);
  const [activeModifyPill, setActiveModifyPillState] = useState<ModifyInlinePillKind>(null);
  const [pendingConstraintId, setPendingConstraintId] = useState<AdaptiveConstraintId | null>(null);
  const [modifyTargetIndices, setModifyTargetIndices] = useState<readonly number[] | null>(null);
  const [offsetDistInput, setOffsetDistInput] = useState('2');
  const [offsetDir, setOffsetDir] = useState<'outward' | 'inward'>('outward');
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
    if (activeMode !== 'fillet' && filletFirstSegment !== null) {
      setFilletFirstSegment(null);
    }
  }, [activeMode, filletFirstSegment]);
  useEffect(() => {
    if (activeMode !== null && activeMode !== 'select' && activeModifyPill !== null) {
      setActiveModifyPillState(null);
      setModifyTargetIndices(null);
    }
  }, [activeMode, activeModifyPill]);
  const [bendFeedback, setBendFeedback] = useState<CanvasBendFeedback | null>(null);
  const [cornerReadout, setCornerReadout] = useState<string | null>(null);
  const [inlineDim, setInlineDim] = useState<InlineDimEditorState | null>(null);
  const [instantSizeDraft, setInstantSizeDraft] = useState<{
    readonly shapeIndex: number;
    readonly kind: 'rectangle' | 'circle';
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
  const [activeGapReadout, setActiveGapReadout] = useState<string | null>(null);
  const [activeScaleFactor, setActiveScaleFactor] = useState<number | null>(null);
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
  const selectionBounds = useMemo(
    () => computeSelectionBounds(shapes, validSelectedIndices),
    [shapes, validSelectedIndices],
  );
  const isSelectDirect =
    !spacePanActive &&
    (activeMode === 'select' || activeMode === 'scale' || (activeMode === null && sketch.tool === 'select'));
  const isScaleMode = activeMode === 'scale';
  const isPathEditing = isSelectDirect && pathEditTarget !== null && pathEditTarget >= 0 && pathEditTarget < shapes.length;
  const pathEditShape = isPathEditing ? shapes[pathEditTarget] : null;
  const pathEditCircle = pathEditShape?.kind === 'circle' ? pathEditShape : null;
  const pathEditSlot = pathEditShape?.kind === 'slot' ? pathEditShape : null;

  // Exit Path Edit Mode cleanly if user switches away from Select or deletes target shape (#108)
  useEffect(() => {
    if (pathEditTarget !== null && (!isSelectDirect || pathEditTarget < 0 || pathEditTarget >= shapes.length)) {
      setPathEditTarget(null);
    }
  }, [isSelectDirect, pathEditTarget, shapes.length]);

  // Close context menu when clicking outside or switching tools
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

  // Track Alt key for Option-Hover Red-Line distance guides (#103)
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
    if (!dragStateRef.current && !(activeMode === 'pen' && networkRef.current.activeVertexId !== null)) {
      const prevNet = networkRef.current;
      const unified = unifySketchVectorNetwork(sketch);
      let nextNet = unified.network;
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
      const exported = exportVectorNetworkToSketchShapes(nextNet);
      if (exported.length === 0) return;
      selfCommitRef.current = true;
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const prevShapes = getSketchShapes(prev);
        const constructionShapes = prevShapes.filter(s => s.construction);

        // Preserve any non-construction native sibling shape (e.g. analytic Circle/Slot/Text)
        // from `prev` if not already carried in `exported`, and keep polygon/bezier ordering
        // stable so Path Edit Mode never drops or swaps onto a sibling Circle (#370).
        const nativeKinds = new Set(['circle', 'slot', 'text', 'equation-curve', 'band', 'ellipse', 'spline']);
        const exportedNative = exported.filter(s => nativeKinds.has(s.kind));
        const exportedNetwork = exported.filter(s => !nativeKinds.has(s.kind));
        const missingNative = prevShapes.filter(
          s => !s.construction && nativeKinds.has(s.kind) && !exportedNative.includes(s),
        );
        const allNative = [...exportedNative, ...missingNative];
        const ordered: SketchShape[] = [...constructionShapes, ...exportedNetwork, ...allNative];
        if (ordered.length === 0) return prev;

        const targetIdx =
          pathEditTarget !== null && pathEditTarget < ordered.length && !nativeKinds.has(ordered[pathEditTarget].kind)
            ? pathEditTarget
            : ordered.length - 1;
        const next = applyShapesToSketch(prev, ordered, targetIdx, { preserveRegions: true });
        latestSketchRef.current = next;
        return next;
      }, transient ? { transient: true } : undefined);
    },
    [onUpdateSketch, pathEditTarget],
  );

  const applyShapesUpdate = useCallback(
    (nextShapes: readonly SketchShape[], opts?: { readonly transient?: boolean; readonly activeIndex?: number }) => {
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const next = applyShapesToSketch(prev, nextShapes, opts?.activeIndex);
        latestSketchRef.current = next;
        return next;
      }, opts?.transient ? { transient: true } : undefined);
    },
    [onUpdateSketch],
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
        onNotify?.('Edit Text in Inspector', 'Type text content or use Explode Text to convert to paths');
        return;
      }
      if (targetShape.kind === 'equation-curve') {
        setPathEditTarget(null);
        onNotify?.('Edit Equation Curve in Inspector', 'Adjust x(t), y(t) or y(x) expression in the right panel');
        return;
      }
      // Convert parametric Slot into exact 4-vertex / 4-segment CCW polygon (2 lines + 2 semicircles)
      // on Path Edit entry with full 2D Undo so ⌘Z restores the original parametric Slot (#127)!
      if (targetShape.kind === 'slot') {
        const promoted = slotToEditablePolygon(targetShape);
        const nextShapes = shapes.map((sh, i) => (i === index ? promoted : sh));
        applyShapesUpdate(nextShapes, { activeIndex: index });
        setPathEditTarget(index);
        onNotify?.('Slot converted to editable path', '4 vertices & 2 arc ends · ⌘Z restores parametric Slot');
        return;
      }
      setPathEditTarget(index);
    },
    [activeMode, applyShapesUpdate, onChangeMode, onChangeSelectedShapes, onNotify, onSelectSketchTool, onUpdateSketch, shapes],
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
    clipboardRef.current = validSelectedIndices
      .map(i => shapes[i])
      .filter((s): s is SketchShape => Boolean(s))
      .map(s => structuredClone(s));
    onNotify?.(
      `Copied ${clipboardRef.current.length} shape${clipboardRef.current.length === 1 ? '' : 's'}`,
      'Press ⌘V to paste or ⌘D to step-repeat',
    );
  }, [onNotify, shapes, validSelectedIndices]);

  const handlePasteClipboard = useCallback(() => {
    if (clipboardRef.current.length === 0) return;
    const appended: SketchShape[] = [...shapes];
    const newIndices: number[] = [];
    for (const clip of clipboardRef.current) {
      const pasted = cloneSelectedShapes([clip], [0], 10, -10).shapes[1];
      if (pasted) {
        newIndices.push(appended.length);
        appended.push(pasted);
      }
    }
    applyShapesUpdate(appended, { activeIndex: newIndices[newIndices.length - 1] });
    onChangeSelectedShapes(newIndices);
    lastStepDeltaRef.current = { kind: 'move', dx: 10, dy: -10 };
    onNotify?.(`Pasted ${newIndices.length} shape${newIndices.length === 1 ? '' : 's'}`, '+10, -10 mm offset');
  }, [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes]);

  const handleDuplicateSelected = useCallback(() => {
    if (validSelectedIndices.length === 0) return;
    const dup = duplicateStepRepeatShapes(shapes, validSelectedIndices, lastStepDeltaRef.current);
    applyShapesUpdate(dup.shapes, { activeIndex: dup.newIndices[dup.newIndices.length - 1] });
    onChangeSelectedShapes(dup.newIndices);
    onNotify?.(
      `Duplicated ${dup.newIndices.length} shape${dup.newIndices.length === 1 ? '' : 's'}`,
      lastStepDeltaRef.current ? 'Step-and-repeat applied' : '+10, -10 mm offset',
    );
  }, [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes, validSelectedIndices]);

  const handleFlipSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      if (validSelectedIndices.length === 0) return;
      const flipped = flipSelectedShapes(shapes, validSelectedIndices, axis);
      applyShapesUpdate(flipped);
      onNotify?.(axis === 'horizontal' ? 'Flipped horizontally' : 'Flipped vertically');
    },
    [applyShapesUpdate, onNotify, shapes, validSelectedIndices],
  );

  const handleToggleSelectedConstruction = useCallback(() => {
    if (validSelectedIndices.length === 0) {
      onToggleConstruction();
      return;
    }
    const { shapes: toggled, markedConstruction } = toggleConstructionOnShapes(shapes, validSelectedIndices);
    applyShapesUpdate(toggled);
    onNotify?.(
      markedConstruction
        ? t('sketch.modify.toast.constructionOn')
        : t('sketch.modify.toast.constructionOff'),
    );
  }, [applyShapesUpdate, onNotify, onToggleConstruction, shapes, t, validSelectedIndices]);

  const handleRequestFilletPathEdit = useCallback(() => {
    const corners = collectFilletableSketchCorners(latestSketchRef.current);
    if (corners.length === 0) {
      onNotify?.(t('sketch.modify.toast.filletNeedShape'), t('sketch.modify.toast.filletNeedShapeDesc'));
      return;
    }
    setPathEditTarget(null);
    setFilletFirstSegment(null);
    onSelectSketchTool('select');
    onChangeMode('fillet');
    onNotify?.(t('sketch.modify.toast.filletReady'), `R${filletRadiusMm} mm`);
  }, [filletRadiusMm, onChangeMode, onNotify, onSelectSketchTool, t]);

  const handleApplyModifyOffset = useCallback(
    (signedDistanceMm: number) => {
      const res = offsetSelectedShapes(shapes, validSelectedIndices, signedDistanceMm);
      if (!res.ok) {
        onNotify?.(t('sketch.modify.toast.offsetFailed'), t('sketch.modify.toast.offsetFailedDesc'));
        return;
      }
      applyShapesUpdate(res.shapes);
      onChangeSelectedShapes(res.addedIndices);
      const dir = signedDistanceMm >= 0 ? t('sketch.modify.pill.outward') : t('sketch.modify.pill.inward');
      const dist = String(Math.round(Math.abs(signedDistanceMm) * 100) / 100);
      onNotify?.(
        t('sketch.modify.toast.offsetApplied'),
        t('sketch.modify.toast.offsetAppliedDesc', { dir, dist }),
      );
    },
    [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices],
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
      const res = mirrorCopySelectedShapes(shapes, targets, action === 'mirror-h' ? 'horizontal' : 'vertical');
      if (!res.ok) {
        onNotify?.(t('sketch.modify.toast.mirrorNeedShape'), t('sketch.modify.toast.mirrorNeedShapeDesc'));
        return;
      }
      applyShapesUpdate(res.shapes);
      onChangeSelectedShapes(res.addedIndices);
      const label = action === 'mirror-h' ? t('sketch.modify.pill.mirrorH') : t('sketch.modify.pill.mirrorV');
      onNotify?.(t('sketch.modify.toast.mirrorApplied'), t('sketch.modify.toast.mirrorAppliedDesc', { action: label }));
    },
    [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices],
  );

  const handleClearProfileWithToast = useCallback(() => {
    setPathEditTarget(null);
    onChangeSelectedShapes([]);
    onClearProfile();
    onNotify?.(t('sketch.modify.toast.clearDone'), t('sketch.modify.toast.clearDoneDesc'));
  }, [onChangeSelectedShapes, onClearProfile, onNotify, t]);

  const handleJoinSelection = useCallback(
    (smooth = false) => {
      const res = joinVectorNetworkSelection(networkRef.current, { smooth });
      if (!res.ok) {
        onNotify?.('Join Paths', res.reason);
        return;
      }
      networkRef.current = res.next;
      setNetwork(res.next);
      commitNetworkToSketch(res.next);
      onNotify?.(
        res.joinedKind === 'weld'
          ? 'Welded open endpoints'
          : smooth
            ? 'Smooth-joined open paths'
            : 'Joined open paths',
        res.joinedKind === 'cubic-bezier' ? 'Smooth G1 Cubic Bézier bridge' : undefined,
      );
    },
    [commitNetworkToSketch, onNotify],
  );

  const handleOutlineStrokeSelected = useCallback(() => {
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
      const res = outlineStrokeToClosedProfile(sh, { thicknessMm: 2, cap: 'round', join: 'round' });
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
  }, [applyShapesUpdate, onNotify, shapes, t, validSelectedIndices]);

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

  // Sync 3-Mode Tangent Handle Mirroring from Right Inspector Vertex Panel (#118)
  // and Path Edit request from Left Sketch Elements List double-click (#126)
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

  // Auto-enter Path Edit Mode cleanly on reopen (e.g. Sweep Edit Path Sketch — #151 Scope 1)
  useEffect(() => {
    if (autoPathEditTarget === null) return;
    if (shapes.length === 0) return;
    const clampedIdx = autoPathEditTarget >= 0 && autoPathEditTarget < shapes.length ? autoPathEditTarget : 0;
    enterPathEditMode(clampedIdx);
    onConsumeAutoPathEdit?.();
  }, [autoPathEditTarget, enterPathEditMode, onConsumeAutoPathEdit, shapes.length]);

  const handleDeleteSelected = useCallback(() => {
    if (validSelectedIndices.length === 0) return;
    const remaining = deleteSelectedShapes(shapes, validSelectedIndices);
    applyShapesUpdate(remaining);
    onChangeSelectedShapes([]);
    setPathEditTarget(null);
    onNotify?.(
      validSelectedIndices.length === 1
        ? t('sketch.deleteShapes.doneOne')
        : t('sketch.deleteShapes.doneMany', { count: validSelectedIndices.length }),
    );
  }, [applyShapesUpdate, onChangeSelectedShapes, onNotify, shapes, t, validSelectedIndices]);

  // Dismiss & blur any open instant post-draw sizing pill whenever switching away from Select tool (#201)
  useEffect(() => {
    if (sketch.tool !== 'select' || instantSizingIndex === null) {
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
  }, [instantSizeDraft, instantSizingIndex, sketch.tool]);

  // Capture-phase shortcuts: IME-safe canonical 2D Sketch keys (V/P/L/A/C/R/D/T/E/M/X), ⌘J/⌘C/⌘V/⌘D,
  // Arrow Nudge (1mm / Shift 10mm / Alt 0.1mm) in Object & Path Edit Modes, ⇧H/⇧V Flip, Delete, Esc (#103, #203)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (
        typeof document !== 'undefined'
        && [...document.querySelectorAll('[role="dialog"]:not(.hud)')].some(el => el.getClientRects().length > 0)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;

      // Instant post-draw numeric sizing (`40 Tab 24 Enter` / `32 Enter` right after Rect / Circle draw — #117)
      // Strictly gated to `select` tool so active drawing (`L`/`R`/`C`/`A`/`Q` precision draw #201) is never hijacked.
      if (!mod && !event.altKey && sketch.tool === 'select' && instantSizingIndex !== null && instantSizeDraft === null && /^[0-9]$/.test(event.key)) {
        const targetShape = shapes[instantSizingIndex];
        if (targetShape && (targetShape.kind === 'rectangle' || targetShape.kind === 'circle')) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const secondaryVal =
            targetShape.kind === 'rectangle'
              ? String(Math.round(Math.abs(targetShape.b[1] - targetShape.a[1]) * 10) / 10)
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

      const action = resolveSketchPhysicalKeyAction(event);
      if (!action) return;

      // Ctrl+Enter / ⌘+Enter — Finish 2D Sketch cleanly (#491, #533)
      if (action.kind === 'finish-sketch') {
        if (onFinishSketch) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onFinishSketch();
        }
        return;
      }

      // ⇧E — Finish Sketch & Extrude when a closed profile is ready (IME-safe, zero conflict with E Extend — #264)
      if (action.kind === 'finish-and-extrude') {
        if (onFinishAndExtrude) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onFinishAndExtrude();
        }
        return;
      }

      // ⇧⌘E / Ctrl+Shift+E — Toggle In-Sketch Quick Extrude Preview (IME-safe — #98, #264)
      if (action.kind === 'extrude-preview') {
        if (onToggleExtrudePreview) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onToggleExtrudePreview();
        }
        return;
      }

      // ⌘J / Ctrl+J — Join Selection (or Shift+⌘J for Smooth Join — #118)
      if (action.kind === 'join') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleJoinSelection(action.smooth);
        return;
      }

      // ⇧⌘O / Shift+Ctrl+O — Outline Stroke (open path -> closed thick wall profile — #119)
      if (action.kind === 'outline-stroke') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleOutlineStrokeSelected();
        return;
      }

      // ⇧⌘X / Shift+Ctrl+X — 1-Click Slice Regions (split closed shapes with crossing curve or overlaps — #142)
      if (action.kind === 'slice') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleSliceSelected();
        return;
      }

      // ⌘C / ⌘V / ⌘D — Copy, Paste, and Step-and-Repeat Duplicate (#103, #108)
      if (isSelectDirect) {
        if (action.kind === 'copy' && validSelectedIndices.length > 0) {
          event.preventDefault();
          event.stopImmediatePropagation();
          handleCopySelected();
          return;
        }
        if (action.kind === 'paste' && clipboardRef.current.length > 0) {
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

      // Arrow Keys — Precision Nudge (1 mm / snapStep, Shift: 10 mm, Alt/Option: 0.1 mm) in Object & Path Edit Modes (#103, #108, #203)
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

      // Enter while 1 shape is selected in Object Mode -> Enter Path Edit Mode (#108)
      if (action.kind === 'enter' && isSelectDirect && !isPathEditing && validSelectedIndices.length === 1 && !inlineDim) {
        event.preventDefault();
        event.stopImmediatePropagation();
        enterPathEditMode(validSelectedIndices[0]);
        return;
      }

      // Shift+H / Shift+V — Flip Horizontal / Vertical (#103, #108)
      if (action.kind === 'flip' && isSelectDirect && validSelectedIndices.length > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleFlipSelected(action.axis);
        return;
      }

      // Canonical IME-safe vector overlay modes (V Select, P Pen, ⇧P Pencil, B Paint Bucket, K Scale, F 2D Corner Fillet)
      if (action.kind === 'mode') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPathEditTarget(null);
        handleChangeActiveModifyPill(null);
        setFilletFirstSegment(null);
        if (action.mode === 'select') {
          onSelectSketchTool('select');
          onChangeMode('select');
        } else if (action.mode === 'fillet') {
          if (activeMode === 'fillet') {
            onSelectSketchTool('select');
            onChangeMode('select');
          } else {
            handleRequestFilletPathEdit();
          }
        } else if (action.mode === 'scale') {
          onSelectSketchTool('select');
          onChangeMode(activeMode === 'scale' ? 'select' : 'scale');
        } else {
          onChangeMode(activeMode === action.mode ? null : action.mode);
        }
        return;
      }

      // Canonical IME-safe Modify pills (O Offset, M Mirror — #419 interactive mouse-flow)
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

      // Canonical IME-safe 2D Sketch tools (L/A/Q/C/R/D/T/E/M) — works from Pen/Select/Bucket & Korean IME (#203, #533)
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

      // X — Toggle Construction Geometry (IME-safe #203)
      if (action.kind === 'construction') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleToggleSelectedConstruction();
        return;
      }

      if (action.kind === 'delete' && isSelectDirect) {
        // In Path Edit Mode, Delete/Backspace MUST ONLY delete selected vertex(es) or edge(s)
        // and NEVER fall through to whole-shape delete (`handleDeleteSelected`) (#373)!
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
          // Nothing selected in Path Edit Mode: stay safe and do NOT delete the whole shape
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
      if (action.kind === 'escape' && (instantSizeDraft !== null || contextMenu !== null || isPathEditing || activeMode !== null || inlineDim !== null || validSelectedIndices.length > 0 || pendingConstraintId !== null)) {
        event.preventDefault();
        event.stopImmediatePropagation();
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
          return;
        }
        if (isPathEditing) {
          exitPathEditMode();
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
          onChangeMode('select');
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
    applyShapesUpdate,
    commitNetworkToSketch,
    contextMenu,
    enterPathEditMode,
    exitPathEditMode,
    flashNudgeReadout,
    handleCopySelected,
    handleDeleteSelected,
    handleDuplicateSelected,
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

  // Compute cyan corner-radius dots ONLY for the exact live pathEditTarget shape (NEVER orphan/stale dots — #340)
  const cornerData = useMemo(
    () =>
      isPathEditing && pathEditTarget !== null && !pathEditCircle && !pathEditSlot
        ? collectActiveCanvasCornerHandles(sketch, undefined, pathEditTarget)
        : null,
    [isPathEditing, pathEditCircle, pathEditSlot, pathEditTarget, sketch],
  );

  // Strictly scope Path Edit Mode's rendered segments, vertices & tangent handles to pathEditTarget (#111 / #346 P1-REMNANT-1)
  const pathEditVisibleSegments = useMemo(() => {
    if (!isPathEditing || pathEditTarget === null) return network.segments;
    if (pathEditCircle || pathEditSlot) return [];
    const scoped = network.segments.filter(
      seg => seg.sourceShapeIndex === undefined || seg.sourceShapeIndex === pathEditTarget,
    );
    return scoped;
  }, [isPathEditing, network.segments, pathEditCircle, pathEditSlot, pathEditTarget]);

  const pathEditVisibleVertices = useMemo(() => {
    if (!isPathEditing || pathEditTarget === null) return network.vertices;
    if (pathEditCircle || pathEditSlot) return [];
    const segVertIds = new Set<string>();
    for (const seg of pathEditVisibleSegments) {
      segVertIds.add(seg.startVertexId);
      segVertIds.add(seg.endVertexId);
    }
    return network.vertices.filter(
      v => segVertIds.has(v.id) || v.sourceShapeIndex === pathEditTarget,
    );
  }, [isPathEditing, network.vertices, pathEditCircle, pathEditSlot, pathEditTarget, pathEditVisibleSegments]);

  const tangentHandles = useMemo(() => {
    const all = getVisibleTangentHandles(network);
    if (!isPathEditing || pathEditTarget === null) return all;
    if (pathEditCircle || pathEditSlot) return [];
    const segIds = new Set(pathEditVisibleSegments.map(s => s.id));
    return all.filter(h => segIds.has(h.segmentId));
  }, [isPathEditing, network, pathEditCircle, pathEditSlot, pathEditTarget, pathEditVisibleSegments]);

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
        (sh.kind === 'polygon' && sh.closed && sh.points.length >= 3)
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
    });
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
    (constraintId: AdaptiveConstraintId, overrideSelectedIndices?: readonly number[]) => {
      const ctx = overrideSelectedIndices
        ? { ...adaptiveSelectionContext, selectedShapeIndices: overrideSelectedIndices }
        : adaptiveSelectionContext;
      const res = applyAdaptiveConstraintWithConflictCheck(sketch, constraintId, ctx);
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
      onUpdateSketch(() => res.next);
      const constraintName = t(`sketch.constraint.${constraintId}` as Parameters<typeof t>[0]);
      onNotify?.(t('sketch.constraint.appliedTitle', { name: constraintName }), res.summary);
    },
    [adaptiveSelectionContext, onNotify, onUpdateSketch, sketch, t],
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
    },
    [handleChangeActiveModifyPill, onChangeMode, onSelectSketchTool],
  );

  const handleApplyConstraintAlternative = useCallback(
    (alternative: ConstraintConflictAlternative) => {
      const res = applyConstraintConflictAlternative(sketch, alternative);
      if (!res.ok) {
        onNotify?.(t('sketch.constraint.conflictTitle'), res.reason);
        return;
      }
      setConstraintConflict(null);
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

  const handleSvgPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button === 1 && onPointerPassthrough) {
        event.preventDefault();
        middlePanActiveRef.current = true;
        onPointerPassthrough.onPointerDown(event);
        return;
      }
      if (spacePanActive) return;
      // Right-click in 2D Sketch Select mode suppresses 3D Orbit and opens 2D Sketch Context Menu (#108)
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
        setOffsetDir(dir);
        const rawDist = Number.parseFloat(offsetDistInput);
        const distMm = Number.isFinite(rawDist) && rawDist > 0 ? rawDist : 2;
        const signed = dir === 'inward' ? -distMm : distMm;
        const res = offsetSelectedShapes(currentShapes, activeTargets, signed);
        if (!res.ok) {
          onNotify?.(t('sketch.modify.toast.offsetFailed'), t('sketch.modify.toast.offsetFailedDesc'));
          return;
        }
        applyShapesUpdate(res.shapes);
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

      if (activeMode === 'fillet') {
        event.stopPropagation();
        const currentSketch = latestSketchRef.current;
        const activeFilletRadius = filletRadiusRef.current;
        const cornerTol = Math.max(hitTolMm * 1.4, 2.5);
        const directCorner = findFilletCornerTarget(currentSketch, pt, cornerTol);
        if (directCorner) {
          const res = evaluateInteractiveCornerFillet(currentSketch, directCorner, activeFilletRadius);
          setFilletFirstSegment(null);
          if (res.ok) {
            applyShapesUpdate(res.nextShapes);
            onNotify?.(t('sketch.modify.fillet'), res.readout);
          } else {
            onNotify?.(t('sketch.modify.fillet'), res.reason);
          }
          return;
        }
        const segHit = findFilletSegmentHit(currentSketch, pt, cornerTol);
        if (segHit) {
          if (filletFirstSegment) {
            const pairCorner = resolveFilletCornerFromTwoSegments(currentSketch, filletFirstSegment, segHit);
            if (pairCorner) {
              const res = evaluateInteractiveCornerFillet(currentSketch, pairCorner, activeFilletRadius);
              setFilletFirstSegment(null);
              if (res.ok) {
                applyShapesUpdate(res.nextShapes);
                onNotify?.(t('sketch.modify.fillet'), res.readout);
              } else {
                onNotify?.(t('sketch.modify.fillet'), res.reason);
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
        // Quick Alt+Click dissolves any interior dividing wall & widens filled region in 1 click (#118)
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
            onNotify?.('Dissolved dividing wall', 'Active fill region widened');
          } else {
            onNotify?.('Alt+Click on a wall', dissolved.reason);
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

      if (activeMode === 'pen') {
        event.stopPropagation();
        const snapOff = isSnapSuppressedByModifier({ altKey: event.altKey, metaKey: event.metaKey });
        const modelSnap = snapPointToModelTargets(pt, modelSnapTargets, hitTolMm * 0.55, hitTolMm * 0.45, snapOff);
        const penSnap = snapOff
          ? modelSnap.point
          : computePenSmartGuides(networkRef.current, modelSnap.point, networkRef.current.activeVertexId, hitTolMm * 0.6, false).snappedPoint;
        const hasDirectModelMagnet = !snapOff && modelSnap.lockedPoints.length > 0 && modelSnap.guides.length >= 2;
        const guidedPt = hasDirectModelMagnet ? modelSnap.point : penSnap;

        // Pen Analytic Segment-Split & T-Junction Connect on ANY Segment (line, arc, cubic-bezier — #97, #118)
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
        commitNetworkToSketch(placed.next);
        if (placed.closedLoop) {
          onNotify?.('Closed Vector Network loop', `${placed.next.vertices.length} vertices · ready for Paint Bucket & Extrude`);
          return;
        }
        const placedVert = placed.next.vertices.find(v => v.id === placed.placedVertexId);
        dragStateRef.current = {
          kind: 'pen-drag',
          anchor: placedVert ? [placedVert.x, placedVert.y] : guidedPt,
          placedVertexId: placed.placedVertexId,
          createdSegmentId: placed.createdSegmentId,
          dragged: false,
        };
        beginCapture(event);
        return;
      }

      // Universal 2D Select (V): Click any shape (fill or stroke) to select & drag-move, Shift+Click multi-select, or Marquee on empty canvas (#103, #108)
      if (isSelectDirect) {
        event.stopPropagation();
        if (isPathEditing) {
          // Clicking empty canvas in Path Edit Mode stays in Path Edit Mode (double-click empty / Esc / Done exits)
          return;
        }
        // Alt+Click inside any shaded closed region toggles Boss <-> Hole immediately in Select mode (#98)
        if (event.altKey && regionShadeEnabled) {
          const shadeHit = classifySketchRegionsForShade(latestSketchRef.current, pt, diagnostics).hoveredRegion;
          if (shadeHit) {
            handleToggleRegionBossHole(shadeHit.id);
            return;
          }
        }
        const hitIdx = hitTestSketchShape(
          shapes,
          pt,
          hitTolMm * 0.75,
          event.shiftKey ? undefined : validSelectedIndices,
        );
        if (hitIdx !== null) {
          // Reliable timestamp + distance double-tap detector so pointer capture on click 1 never swallows
          // double-click on deselected Text / shapes (#117 — fixes 2.9 off-glyph BBox Text double-click 5/5)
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
          // Issue #537 [P1]: Tool-first 2-entity constraint picking stays armed across clicks until required entities are picked.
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
          // Sync lower SKETCH Inspector (`sketch.shape`) with the single selected shape (#108)
          if (nextSel.length === 1) {
            onUpdateSketch(prev => {
              if (!prev) return prev;
              const synced = activateSelectedShapeInSketch(prev, nextSel[0]);
              latestSketchRef.current = synced;
              return synced;
            }, { transient: true });
          }
          if (nextSel.length > 0) {
            dragStateRef.current = {
              kind: 'shape-move',
              startPt: pt,
              baseShapes: shapes,
              movingIndices: nextSel,
              altDuplicated: false,
              moved: false,
              lastDx: 0,
              lastDy: 0,
            };
            beginCapture(event);
          }
          return;
        }
        // Empty canvas drag -> Marquee Box Selection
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
      clearLongPressTimer,
      commitNetworkToSketch,
      contextMenu,
      enterPathEditMode,
      filletFirstSegment,
      filletRadiusMm,
      handleApplyAdaptiveConstraint,
      handleToggleRegionBossHole,
      instantSizingIndex,
      isPathEditing,
      isSelectDirect,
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

      if (drag.kind === 'pencil-draw') {
        const last = drag.points[drag.points.length - 1];
        if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.4) {
          drag.points.push([pt[0], pt[1]]);
          setPencilPreviewPoints([...drag.points]);
        }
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
        // Require >= 4 CSS px movement before dragging so clicks/double-clicks NEVER teleport vertices (#136)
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
        // Direct edge drag in Path Edit Mode with 3px deadzone + 3D model snap guides (#134, #149)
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
            if (snapStep > 0) {
              dx = Math.round(dx / snapStep) * snapStep;
              dy = Math.round(dy / snapStep) * snapStep;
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
        const dist = Math.hypot(pt[0] - drag.vertex[0], pt[1] - drag.vertex[1]);
        const clampedR = Math.max(0.5, Math.min(drag.maxRadius, Math.round(dist * 2) / 2));
        onUpdateSketch(prev => {
          if (!prev) return prev;
          const res = commitCornerRadiusDrag(prev, drag.target, drag.basePolygon, drag.vertexIndex, clampedR);
          if (!res.ok) return prev;
          setCornerReadout(res.readout);
          latestSketchRef.current = res.next;
          return res.next;
        }, { transient: true });
        return;
      }

      if (drag.kind === 'circle-center') {
        const baseCircle = drag.baseShapes[drag.shapeIndex];
        let dx = pt[0] - drag.startPt[0];
        let dy = pt[1] - drag.startPt[1];
        if (baseCircle?.kind === 'circle') {
          const rawCenter: P2 = [baseCircle.c[0] + dx, baseCircle.c[1] + dy];
          const modelSnap = snapPointToModelTargets(rawCenter, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
          dx = modelSnap.point[0] - baseCircle.c[0];
          dy = modelSnap.point[1] - baseCircle.c[1];
          setDragSnapGuides(modelSnap.guides);
          setLockedModelSnaps(modelSnap.lockedPoints);
        }
        const translated = translateSelectedShapes(drag.baseShapes, [drag.shapeIndex], dx, dy);
        applyShapesUpdate(translated, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'circle-cardinal') {
        const promoted = promoteCircleToFourArcPolygon(drag.circle, drag.cardinalIndex, pt);
        const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? promoted : sh));
        applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
        return;
      }

      if (drag.kind === 'slot-end') {
        const modelSnap = snapPointToModelTargets(pt, modelSnapTargets, snapTolMm * 0.55, snapTolMm * 0.45, event.metaKey);
        setDragSnapGuides(modelSnap.guides);
        setLockedModelSnaps(modelSnap.lockedPoints);
        const snappedEnd: [number, number] = [
          Math.round(modelSnap.point[0] * 100) / 100,
          Math.round(modelSnap.point[1] * 100) / 100,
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
        const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / len2)) : 0;
        const projX = ax + dx * t;
        const projY = ay + dy * t;
        const nextR = Math.max(0.5, Math.round(Math.hypot(pt[0] - projX, pt[1] - projY) * 100) / 100);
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
        const singleIdx = event.altKey ? drag.cornerIndex : undefined;
        const res = applyRectCornerRadius(drag.baseRect, rawR, singleIdx);
        if (res.ok) {
          const nextShapes = drag.baseShapes.map((sh, i) => (i === drag.shapeIndex ? res.shape : sh));
          applyShapesUpdate(nextShapes, { transient: true, activeIndex: drag.shapeIndex });
          setCornerReadout(
            res.appliedRadius > 0
              ? `R ${res.appliedRadius.toFixed(1)} mm (${singleIdx !== undefined ? '1 corner · ⌥' : '4 corners'})`
              : 'R 0.0 mm (sharp)',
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
          onNotify?.(`Alt+Drag duplicated ${movingIndices.length} shape${movingIndices.length === 1 ? '' : 's'}`);
        }
        // Inter-Shape Smart Alignment Snap Guides during Move (#108; ⌘ suppresses snap)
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
          const factor = Math.max(0.05, Math.min(50, Math.round(((scaleX + scaleY) * 0.5) * 100) / 100));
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
    [applyShapesUpdate, clearLongPressTimer, commitNetworkToSketch, height, isScaleMode, modelSnapTargets, onChangeSelectedShapes, onNotify, onPointerPassthrough, onUpdateSketch, shapes, snapStep, snapTolMm, spacePanActive, unproject, width],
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
        if (drag.kind === 'shape-move' && drag.moved) {
          lastStepDeltaRef.current = { kind: 'move', dx: drag.lastDx, dy: drag.lastDy };
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else if (drag.kind === 'shape-scale') {
          lastStepDeltaRef.current = { kind: 'scale', scaleX: drag.lastScaleX, scaleY: drag.lastScaleY };
          setActiveScaleFactor(null);
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else if (drag.kind === 'pencil-draw') {
          setPencilPreviewPoints(null);
          const fitted = fitFreehandStrokeToVectorNetwork(networkRef.current, drag.points, { symmetryAxis });
          if (fitted.ok) {
            networkRef.current = fitted.next;
            setNetwork(fitted.next);
            commitNetworkToSketch(fitted.next, true);
            if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
            onNotify?.(
              fitted.closedLoop ? 'Closed Pencil loop' : 'Pencil Bézier curve',
              `${fitted.vertexCount} anchors · ${fitted.segmentCount} smooth curves`,
            );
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
          drag.kind === 'circle-center' ||
          drag.kind === 'circle-cardinal' ||
          drag.kind === 'slot-end' ||
          drag.kind === 'slot-radius' ||
          drag.kind === 'corner' ||
          drag.kind === 'rect-corner'
        ) {
          if (beforeDrag) onCommitSketchHistory?.(beforeDrag, latestSketchRef.current);
        } else if (drag.kind === 'cmd-segment') {
          // Released with < 4px movement -> true ⌘+Click exact mid-path split on ANY segment (#113 / #118)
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
          // Plain click (< 4px deadzone) NEVER commits geometry mutation or history (#136)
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
                onNotify?.('Auto-welded open endpoints', 'Closed into 1 shared vertex');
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
          setMarqueeRect(null);
        } else if (drag.kind !== 'shape-move') {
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
    [clearLongPressTimer, commitNetworkToSketch, onCommitSketchHistory, onNotify, onPointerPassthrough, symmetryAxis, t],
  );

  const handleCommitInlineDim = useCallback(() => {
    if (!inlineDim) return;
    const parsed = parseInlineDimensionFormula(inlineDim.value, parameters);
    if (!parsed.ok) {
      setInlineDim(prev => (prev ? { ...prev, error: parsed.reason } : null));
      return;
    }
    if (inlineDim.kind === 'slot-length' || inlineDim.kind === 'slot-radius') {
      const target = shapes[inlineDim.shapeIndex];
      if (!target || target.kind !== 'slot') {
        setInlineDim(null);
        return;
      }
      const updated =
        inlineDim.kind === 'slot-length'
          ? applySlotLengthDimension(target, parsed.value)
          : applySlotRadiusDimension(target, parsed.value);
      const nextShapes = shapes.map((sh, i) => (i === inlineDim.shapeIndex ? updated : sh));
      applyShapesUpdate(nextShapes, { activeIndex: inlineDim.shapeIndex });
      setInlineDim(null);
      onNotify?.(
        inlineDim.kind === 'slot-length' ? `Slot length: ${parsed.value} mm` : `Slot radius: R ${parsed.value} mm`,
        parsed.expression ? `Evaluated from =${parsed.expression}` : undefined,
      );
      return;
    }
    if (inlineDim.kind === 'circle-diameter') {
      const target = shapes[inlineDim.shapeIndex];
      if (!target || target.kind !== 'circle') {
        setInlineDim(null);
        return;
      }
      const updated = applyCircleDiameterDimension(target, parsed.value);
      const nextShapes = shapes.map((sh, i) => (i === inlineDim.shapeIndex ? updated : sh));
      applyShapesUpdate(nextShapes, { activeIndex: inlineDim.shapeIndex });
      setInlineDim(null);
      onNotify?.(
        `Circle diameter: Ø ${parsed.value} mm`,
        parsed.expression ? `Evaluated from =${parsed.expression}` : undefined,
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
  }, [applyShapesUpdate, commitNetworkToSketch, inlineDim, onNotify, parameters, shapes, t]);

  const topologySummary = useMemo(() => classifyVectorNetworkTopologyNodes(network), [network]);
  const isDimensionMode = sketch.tool === 'dimension' && activeMode === null;
  const hasDiagnosticMarkers = Boolean(diagnostics && diagnostics.totalIssueCount > 0);
  const hasAlwaysOnRegionShade = regionShadeEnabled && regionShadeEval.regions.length > 0;
  const showInteractiveSvg = (activeMode !== null || activeModifyPill !== null || isDimensionMode || isSelectDirect || symmetryAxis !== 'off' || hasDiagnosticMarkers || hasAlwaysOnRegionShade || topologySummary.branchCount > 0) && width > 0 && height > 0;

  // Passive hover tracking for Always-On Region Shade area/perimeter readout even while drawing tools own canvas input (#98)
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
  const svgCapturesBackground = !spacePanActive && (activeMode === 'pen' || activeMode === 'pencil' || activeMode === 'paint-bucket' || activeMode === 'fillet' || activeModifyPill !== null || isSelectDirect || isDragging);
  const modifyStepHintKey: StudioMessageKey | null = useMemo(() => {
    if (activeModifyPill === 'offset') {
      const hasTargets = (modifyTargetIndices ?? []).some(i => i >= 0 && i < shapes.length);
      return hasTargets ? 'sketch.modify.hint.offsetStep2' : 'sketch.modify.hint.offsetStep1';
    }
    if (activeModifyPill === 'mirror') {
      const hasTargets = (modifyTargetIndices ?? []).some(i => i >= 0 && i < shapes.length);
      return hasTargets ? 'sketch.modify.hint.mirrorStep2' : 'sketch.modify.hint.mirrorStep1';
    }
    return null;
  }, [activeModifyPill, modifyTargetIndices, shapes.length]);
  const modifyHoverPreview = useMemo(() => {
    if (!activeModifyPill || !hoverWorld) return null;
    const activeTargets = (modifyTargetIndices ?? []).filter(i => i >= 0 && i < shapes.length);
    if (activeTargets.length === 0) return null;
    if (activeModifyPill === 'offset') {
      const dir = classifyOffsetDirectionForPoint(shapes, activeTargets, hoverWorld);
      const rawDist = Number.parseFloat(offsetDistInput);
      const distMm = Number.isFinite(rawDist) && rawDist > 0 ? rawDist : 2;
      const res = offsetSelectedShapes(shapes, activeTargets, dir === 'inward' ? -distMm : distMm);
      if (!res.ok) return null;
      return {
        kind: 'offset' as const,
        shapes: res.addedIndices.map(i => res.shapes[i]).filter(Boolean),
        axisLine: null as readonly [P2, P2] | null,
      };
    }
    const axisLine = resolveMirrorLineForCanvasClick(shapes, activeTargets, hoverWorld, Math.max(snapTolMm * 2.0, 4));
    if (!axisLine) return null;
    const res = mirrorCopyShapesAcrossLine(shapes, activeTargets, axisLine[0], axisLine[1]);
    if (!res.ok) return null;
    return {
      kind: 'mirror' as const,
      shapes: res.addedIndices.map(i => res.shapes[i]).filter(Boolean),
      axisLine,
    };
  }, [activeModifyPill, hoverWorld, modifyTargetIndices, offsetDistInput, shapes, snapTolMm]);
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
    return evaluateInteractiveCornerFillet(sketch, target, filletRadiusMm);
  }, [activeMode, filletFirstSegment, filletRadiusMm, hoverWorld, sketch, snapTolMm]);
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
          : bendFeedback?.readout ?? cornerReadout ?? (activeMode === 'fillet' && filletHoverPreview ? (filletHoverPreview.ok ? `R ${filletRadiusMm} mm` : filletHoverPreview.reason) : null) ?? (activeMode === 'paint-bucket' ? paintHover.hoverReadout : null);
  const liveCursorScreen = hoverWorld ? project(hoverWorld) : null;
  const inlineDimScreen = inlineDim ? project(inlineDim.worldAnchor) : null;
  // Live Hover `+` Preview Dot for effortless mid-path point insertion / Pen Split & Connect (#97, #118)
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

  return (
    <div
      className="canvas-vn-viewport-layer pointer-events-none absolute inset-0 overflow-hidden"
      data-canvas-vector-network
      data-active-tool={activeMode ?? (isDimensionMode ? 'dimension' : 'idle')}
      data-path-edit-mode={isPathEditing ? 'true' : 'false'}
      data-symmetry-axis={symmetryAxis}
    >
      {/* Top-Center Path Edit Mode Banner (`Editing Path · [Done]` — #108, #375 13px KO/EN) */}
      {isPathEditing && (
        <div
          className="canvas-vn-top-hud pointer-events-auto flex items-center gap-2 rounded-full border border-sky-400/60 bg-popover/95 px-3.5 py-1.5 text-[13px] shadow-lg backdrop-blur-md"
          data-path-edit-banner="true"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" />
          <span className="font-semibold text-foreground">{t('sketch.panel.editingPath')}</span>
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

      {/* Inline In-Sketch Quick Extrude Preview Bar (#98 — Single-row Depth, New/Add/Cut, Symmetric, Apply) */}
      {extrudePreview?.open && (
        <div
          className="canvas-vn-top-hud pointer-events-auto flex max-w-[calc(100%-24px)] flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-xl border border-primary/60 bg-[var(--studio-surface)]/96 px-2.5 py-1 text-[12px] shadow-xl backdrop-blur-md"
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

      {/* Subtle Alt Snap Override HUD Badge (#97) */}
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

      {/* Top-Center Bend / Corner / Nudge Readout Pill — never overlaps bottom Display/Iso views bar (#95, #203) */}
      {nudgeReadout && (
        <div
          className="canvas-vn-top-hud pointer-events-none"
          style={isPathEditing ? { top: 54 } : undefined}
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

      {/* Camera-Projected Interactive Vector Network SVG — 1:1 aligned to 3D viewport canvas */}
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
          <defs>
            <pattern id="vn-hatch-active" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.5" />
            </pattern>
            <pattern id="vn-hatch-hover" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.75" />
            </pattern>
            <pattern id="vn-region-hole-hatch" width="9" height="9" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="9" stroke="#94a3b8" strokeOpacity="0.42" strokeWidth="1.4" />
            </pattern>
            <pattern id="vn-region-degenerate-hatch" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#ef4444" strokeOpacity="0.55" strokeWidth="1.6" />
            </pattern>
          </defs>

          {/* Live Symmetry Mirror Centerline Axis (#101) */}
          {symmetryAxis !== 'off' && (() => {
            const pA = symmetryAxis === 'y' ? project([0, -250]) : project([-250, 0]);
            const pB = symmetryAxis === 'y' ? project([0, 250]) : project([250, 0]);
            return (
              <g className="pointer-events-none" data-vn-symmetry-axis={symmetryAxis}>
                <line
                  x1={pA[0]}
                  y1={pA[1]}
                  x2={pB[0]}
                  y2={pB[1]}
                  stroke="#ec4899"
                  strokeWidth="1.5"
                  strokeDasharray="8 5"
                  strokeOpacity="0.85"
                />
              </g>
            );
          })()}

          {/* Smart Alignment & Tangent Inference Guides (#95) */}
          {!spacePanActive && smartGuidesResult.guides.map((g, idx) => {
            const [x0, y0] = project(g.from);
            const [x1, y1] = project(g.to);
            const mx = (x0 + x1) * 0.5;
            const my = (y0 + y1) * 0.5;
            return (
              <g key={`guide-${g.kind}-${idx}`} className="pointer-events-none" data-vn-smart-guide={g.kind}>
                <line
                  x1={x0}
                  y1={y0}
                  x2={x1}
                  y2={y1}
                  stroke="#f472b6"
                  strokeWidth="1.25"
                  strokeDasharray="4 3"
                  strokeOpacity="0.9"
                />
                <rect x={mx - 11} y={my - 9} width={22} height={16} rx={4} fill="#831843" fillOpacity="0.9" />
                <text x={mx} y={my + 2.5} textAnchor="middle" fill="#fbcfe8" fontSize="9.5" fontWeight="600">
                  {g.badge}
                </text>
              </g>
            );
          })}

          {/* Always-On Translucent Closed Region Shading + Nested Hole Hatch + Hover Area/Perimeter (#98) */}
          {regionShadeEnabled && activeMode !== 'paint-bucket' && regionShadeEval.regions.length > 0 && (
            <g className="pointer-events-none" data-sketch-region-shade-layer="true">
              {regionShadeEval.regions.map(region => {
                const isSolid = region.effectiveState === 'solid';
                const fillValue = region.degenerate
                  ? 'url(#vn-region-degenerate-hatch)'
                  : isSolid
                    ? (region.isHovered ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.13)')
                    : 'url(#vn-region-hole-hatch)';
                const strokeColor = region.degenerate
                  ? '#ef4444'
                  : isSolid
                    ? (region.isHovered ? '#7db4ff' : 'rgba(125, 180, 255, 0.45)')
                    : (region.isHovered ? '#94a3b8' : 'rgba(148, 163, 184, 0.42)');
                return (
                  <polygon
                    key={`shade-${region.id}`}
                    points={ringToProjectedPoints(region.ring, project)}
                    fill={fillValue}
                    stroke={strokeColor}
                    strokeWidth={region.isHovered ? 1.75 : 1}
                    strokeDasharray={!isSolid ? '5 4' : undefined}
                    data-shaded-region={region.id}
                    data-shaded-region-state={region.effectiveState}
                    data-shaded-region-nested-hole={region.isNestedHole ? 'true' : 'false'}
                    data-shaded-region-degenerate={region.degenerate ? 'true' : 'false'}
                  />
                );
              })}
            </g>
          )}

          {/* Interactive 2D Offset / Mirror (`O` / `M`) live dashed preview (#419) */}
          {modifyHoverPreview && (
            <g data-sketch-modify-preview={modifyHoverPreview.kind} pointerEvents="none">
              {modifyHoverPreview.axisLine && (() => {
                const a = project(modifyHoverPreview.axisLine[0]);
                const b = project(modifyHoverPreview.axisLine[1]);
                return (
                  <line
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                );
              })()}
              {modifyHoverPreview.shapes.map((sh, idx) => {
                if (sh.kind === 'rectangle') {
                  const minX = Math.min(sh.a[0], sh.b[0]);
                  const maxX = Math.max(sh.a[0], sh.b[0]);
                  const minY = Math.min(sh.a[1], sh.b[1]);
                  const maxY = Math.max(sh.a[1], sh.b[1]);
                  const corners = [
                    project([minX, minY]),
                    project([maxX, minY]),
                    project([maxX, maxY]),
                    project([minX, maxY]),
                  ];
                  return (
                    <polygon
                      key={`mp-rect-${idx}`}
                      points={corners.map(c => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ')}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                if (sh.kind === 'circle' && typeof sh.r === 'number') {
                  const sc = project(sh.c);
                  const sr = project([sh.c[0] + sh.r, sh.c[1]]);
                  const rPx = Math.hypot(sr[0] - sc[0], sr[1] - sc[1]);
                  return (
                    <circle
                      key={`mp-circ-${idx}`}
                      cx={sc[0]}
                      cy={sc[1]}
                      r={Math.max(1, rPx)}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                if (sh.kind === 'polygon' && sh.points.length >= 2) {
                  const pts = sh.points.map(p => {
                    const sp = project(p);
                    return `${sp[0].toFixed(1)},${sp[1].toFixed(1)}`;
                  }).join(' ');
                  return sh.closed ? (
                    <polygon
                      key={`mp-poly-${idx}`}
                      points={pts}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  ) : (
                    <polyline
                      key={`mp-poly-${idx}`}
                      points={pts}
                      fill="none"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                return null;
              })}
            </g>
          )}

          {/* Interactive 2D Corner Fillet (`F`) — corner targets & exact analytic tangent-arc preview (UX Overhaul #3) */}
          {activeMode === 'fillet' && (
            <g data-sketch-fillet-layer="true" pointerEvents="none">
              {filletCorners.map(corner => {
                const sp = project(corner.point);
                const isTarget =
                  filletHoverPreview !== null
                  && filletHoverPreview.target.shapeIndex === corner.shapeIndex
                  && filletHoverPreview.target.vertexIndex === corner.vertexIndex;
                return (
                  <circle
                    key={`fc-${corner.shapeIndex}-${corner.vertexIndex}`}
                    cx={sp[0]}
                    cy={sp[1]}
                    r={isTarget ? 7 : 4.5}
                    fill={isTarget ? 'rgba(59, 130, 246, 0.28)' : 'rgba(125, 180, 255, 0.16)'}
                    stroke={isTarget ? (filletHoverPreview?.ok ? '#7db4ff' : '#f87171') : '#7db4ff'}
                    strokeWidth={isTarget ? 2 : 1.25}
                    data-sketch-fillet-corner={`${corner.shapeIndex}:${corner.vertexIndex}`}
                    data-sketch-fillet-corner-target={isTarget ? 'true' : undefined}
                  />
                );
              })}
              {filletHoverPreview?.ok && filletHoverPreview.arc && filletHoverPreview.arc.sampledPoints.length >= 2 && (() => {
                const arc = filletHoverPreview.arc;
                const ptsStr = arc.sampledPoints
                  .map(p => {
                    const sp = project(p);
                    return `${sp[0].toFixed(1)},${sp[1].toFixed(1)}`;
                  })
                  .join(' ');
                const spStart = project(arc.start);
                const spEnd = project(arc.end);
                const spCenter = project(arc.center);
                return (
                  <g data-sketch-fillet-preview="true">
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke="#7db4ff"
                      strokeWidth={2.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx={spStart[0]} cy={spStart[1]} r={3} fill="#7db4ff" />
                    <circle cx={spEnd[0]} cy={spEnd[1]} r={3} fill="#7db4ff" />
                    <circle cx={spCenter[0]} cy={spCenter[1]} r={2} fill="rgba(125, 180, 255, 0.7)" />
                  </g>
                );
              })()}
            </g>
          )}

          {/* Direct Canvas Paint Bucket Regions (unified Boss/Hole classification + nested hole hatch — #98) */}
          {activeMode === 'paint-bucket' && regionShadeEval.regions.map(region => {
            const isSolid = region.effectiveState === 'solid';
            const fillValue = region.degenerate
              ? 'url(#vn-region-degenerate-hatch)'
              : region.isHovered
                ? 'url(#vn-hatch-hover)'
                : isSolid
                  ? 'url(#vn-hatch-active)'
                  : 'url(#vn-region-hole-hatch)';
            return (
              <polygon
                key={region.id}
                points={ringToProjectedPoints(region.ring, project)}
                fill={fillValue}
                stroke="currentColor"
                strokeWidth={region.isHovered ? 2.25 : 1.25}
                strokeDasharray={isSolid ? undefined : '5 4'}
                className={region.degenerate ? 'text-red-400' : isSolid ? 'text-sky-400' : region.isHovered ? 'text-emerald-400' : 'text-slate-400/80'}
                data-vn-region={region.id}
                data-vn-region-state={region.effectiveState}
              />
            );
          })}

          {/* Hover Analytic Area & Perimeter Floating Readout Badge (#98; hidden during dimension mode / inline dim popover to prevent overlap #492) */}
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

          {/* Dissolved Internal Walls Preview */}
          {activeMode === 'paint-bucket' && paintHover.dissolvedWalls.map(([a, b], idx) => {
            const [x0, y0] = project(a);
            const [x1, y1] = project(b);
            return (
              <line
                key={`wall-${idx}`}
                x1={x0}
                y1={y0}
                x2={x1}
                y2={y1}
                stroke="currentColor"
                strokeWidth="1.75"
                strokeDasharray="4 4"
                className="text-sky-300/85"
                data-vn-dissolved-wall
              />
            );
          })}

          {/* Interactive Segment Hit Targets — shown in Path Edit Mode (scoped to target shape), Bend, Pen, or Dimension (#108, #111) */}
          {(isPathEditing || activeMode === 'bend' || activeMode === 'pen' || isDimensionMode) && pathEditVisibleSegments.map(seg => {
            const d = segmentToProjectedPath(network, seg, project);
            if (!d) return null;
            const isSelected = network.selectedSegmentIds.includes(seg.id);
            const va = network.vertices.find(v => v.id === seg.startVertexId);
            const vb = network.vertices.find(v => v.id === seg.endVertexId);
            return (
              <g key={seg.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={
                    spacePanActive
                      ? 'pointer-events-none'
                      : activeMode === 'bend' || isPathEditing
                        ? 'pointer-events-auto cursor-grab'
                        : isDimensionMode
                          ? 'pointer-events-auto cursor-text'
                          : 'pointer-events-auto cursor-pointer'
                  }
                  data-vn-segment={seg.id}
                  data-vn-segment-kind={seg.kind}
                  onDoubleClick={e => {
                    if (spacePanActive || !isPathEditing) return;
                    const clickPt = unproject(e.clientX, e.clientY);
                    if (!clickPt) return;
                    const hit = findExactClosestPointOnSegment(networkRef.current, seg, clickPt);
                    if (hit && hit.t > 0.05 && hit.t < 0.95) {
                      e.preventDefault();
                      e.stopPropagation();
                      const split = insertMidPathVertexOnSegment(networkRef.current, seg.id, hit.t);
                      if (split.ok) {
                        networkRef.current = split.next;
                        setNetwork(split.next);
                        commitNetworkToSketch(split.next);
                        onNotify?.(t('sketch.pathEdit.insertedVertex'), t('sketch.pathEdit.exactSplit', { kind: seg.kind }));
                      }
                    }
                  }}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || activeMode === 'pen') return;
                    if (isDimensionMode && va && vb) {
                      e.stopPropagation();
                      const len = Math.hypot(vb.x - va.x, vb.y - va.y);
                      setInlineDim({
                        kind: 'segment',
                        segmentId: seg.id,
                        worldAnchor: [(va.x + vb.x) * 0.5, (va.y + vb.y) * 0.5],
                        value: String(Math.round(len * 100) / 100),
                        error: null,
                      });
                      return;
                    }
                    // ⌘+Drag = Direct Bend, ⌘+Click (< 4px) = Insert Split Vertex (#113 / 4.4)
                    if ((isPathEditing || activeMode === 'select') && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
                      const clickPt = unproject(e.clientX, e.clientY);
                      if (clickPt) {
                        e.stopPropagation();
                        dragStateRef.current = {
                          kind: 'cmd-segment',
                          segmentId: seg.id,
                          startClient: [e.clientX, e.clientY],
                          startWorld: clickPt,
                          altKey: e.altKey,
                        };
                        beginCapture(e);
                        return;
                      }
                    }
                    if (activeMode === 'bend' || e.metaKey || e.ctrlKey) {
                      e.stopPropagation();
                      dragStateRef.current = { kind: 'bend', segmentId: seg.id, altKey: e.altKey };
                      beginCapture(e);
                    } else if (activeMode === 'select' || isPathEditing) {
                      // Plain click selects segment (or keeps multi-selection if already selected) & starts 3px-deadzoned edge drag in Path Edit Mode (#113, #134, #373)
                      if (isPathEditing) e.stopPropagation();
                      const alreadySelected = networkRef.current.selectedSegmentIds.includes(seg.id);
                      const nextSegIds = e.shiftKey
                        ? toggleSelectionId(networkRef.current.selectedSegmentIds, seg.id, true)
                        : (isPathEditing && alreadySelected && networkRef.current.selectedSegmentIds.length > 1)
                          ? networkRef.current.selectedSegmentIds
                          : [seg.id];
                      const nextNet: CanvasVectorNetwork = {
                        ...networkRef.current,
                        selectedSegmentIds: nextSegIds,
                        selectedVertexIds: e.shiftKey ? networkRef.current.selectedVertexIds : [],
                      };
                      networkRef.current = nextNet;
                      setNetwork(nextNet);
                      if (isPathEditing) {
                        const segIdxList = nextSegIds
                          .map(id => pathEditVisibleSegments.findIndex(item => item.id === id))
                          .filter(idx => idx >= 0);
                        selfCommitRef.current = true;
                        onUpdateSketch(prev => prev && {
                          ...prev,
                          picked: segIdxList.map(i => ({ kind: 'edge' as const, i })),
                        }, { transient: true });
                        if (!e.shiftKey) {
                          const startWorld = unproject(e.clientX, e.clientY);
                          if (startWorld) {
                            dragStateRef.current = {
                              kind: 'segment-move',
                              segmentIds: nextSegIds,
                              baseNetwork: nextNet,
                              startWorld,
                              startClient: [e.clientX, e.clientY],
                              moved: false,
                            };
                            beginCapture(e);
                          }
                        }
                      }
                    }
                  }}
                />
                {(isSelected || activeMode === 'bend') && (
                  <path
                    d={d}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    className={isSelected ? 'pointer-events-none text-sky-400' : 'pointer-events-none text-sky-400/55'}
                  />
                )}
              </g>
            );
          })}

          {/* Dimension (D) Interactive Hit Targets for Parametric Slots (Length + Radius) & Circles (Diameter) (#127) */}
          {isDimensionMode && !spacePanActive && shapes.map((sh, shapeIdx) => {
            if (sh.kind === 'slot') {
              const dx = sh.b[0] - sh.a[0];
              const dy = sh.b[1] - sh.a[1];
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const nx = -uy;
              const ny = ux;
              const r = sh.r;
              const p0: P2 = [sh.a[0] - nx * r, sh.a[1] - ny * r];
              const p1: P2 = [sh.b[0] - nx * r, sh.b[1] - ny * r];
              const p2: P2 = [sh.b[0] + nx * r, sh.b[1] + ny * r];
              const p3: P2 = [sh.a[0] + nx * r, sh.a[1] + ny * r];
              const [x0, y0] = project(p0);
              const [x1, y1] = project(p1);
              const [x2, y2] = project(p2);
              const [x3, y3] = project(p3);
              if (![x0, y0, x1, y1, x2, y2, x3, y3].every(Number.isFinite)) return null;
              const sampleEndArc = (center: readonly [number, number], baseAng: number): string => {
                const pts: string[] = [];
                for (let k = 0; k <= 12; k++) {
                  const ang = baseAng + (Math.PI * k) / 12;
                  const [px, py] = project([center[0] + Math.cos(ang) * r, center[1] + Math.sin(ang) * r]);
                  pts.push(`${k === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`);
                }
                return pts.join(' ');
              };
              const baseAngle = Math.atan2(dy, dx);
              const arcBPath = sampleEndArc(sh.b, baseAngle - Math.PI * 0.5);
              const arcAPath = sampleEndArc(sh.a, baseAngle + Math.PI * 0.5);
              const openLenDim = (e: React.PointerEvent, midWorld: P2) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                setInlineDim({
                  kind: 'slot-length',
                  shapeIndex: shapeIdx,
                  worldAnchor: midWorld,
                  value: String(Math.round(len * 100) / 100),
                  error: null,
                });
              };
              const openRadDim = (e: React.PointerEvent, anchorWorld: P2) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                setInlineDim({
                  kind: 'slot-radius',
                  shapeIndex: shapeIdx,
                  worldAnchor: anchorWorld,
                  value: String(Math.round(r * 100) / 100),
                  error: null,
                });
              };
              return (
                <g key={`dim-slot-${shapeIdx}`}>
                  <line
                    x1={x0} y1={y0} x2={x1} y2={y1}
                    stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-length={String(shapeIdx)}
                    onPointerDown={e => openLenDim(e, [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5])}
                  />
                  <line
                    x1={x2} y1={y2} x2={x3} y2={y3}
                    stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-length={String(shapeIdx)}
                    onPointerDown={e => openLenDim(e, [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5])}
                  />
                  <path
                    d={arcBPath} fill="none" stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-radius={String(shapeIdx)}
                    onPointerDown={e => openRadDim(e, [sh.b[0] + ux * r, sh.b[1] + uy * r])}
                  />
                  <path
                    d={arcAPath} fill="none" stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-radius={String(shapeIdx)}
                    onPointerDown={e => openRadDim(e, [sh.a[0] - ux * r, sh.a[1] - uy * r])}
                  />
                </g>
              );
            }
            if (sh.kind === 'circle') {
              const [cxPx, cyPx] = project([sh.c[0], sh.c[1]]);
              const [exPx, eyPx] = project([sh.c[0] + sh.r, sh.c[1]]);
              const rPx = Math.hypot(exPx - cxPx, eyPx - cyPx);
              if (!Number.isFinite(cxPx) || !Number.isFinite(cyPx) || !Number.isFinite(rPx) || rPx < 2) return null;
              return (
                <circle
                  key={`dim-circle-${shapeIdx}`}
                  cx={cxPx}
                  cy={cyPx}
                  r={rPx}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className="pointer-events-auto cursor-text"
                  data-dim-circle-diameter={String(shapeIdx)}
                  onPointerDown={e => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    setInlineDim({
                      kind: 'circle-diameter',
                      shapeIndex: shapeIdx,
                      worldAnchor: [sh.c[0] + sh.r * 0.7, sh.c[1] + sh.r * 0.7],
                      value: String(Math.round(sh.r * 2 * 100) / 100),
                      error: null,
                    });
                  }}
                />
              );
            }
            return null;
          })}

          {/* Soft Hover Highlight for Left Sketch Elements List Row Hover (#126) */}
          {hoveredShapeIndex !== null && hoveredShapeIndex >= 0 && hoveredShapeIndex < shapes.length && (() => {
            const hb = computeShapeBounds(shapes[hoveredShapeIndex]);
            if (!hb) return null;
            const p0 = project([hb.minX, hb.maxY]);
            const p1 = project([hb.maxX, hb.maxY]);
            const p2 = project([hb.maxX, hb.minY]);
            const p3 = project([hb.minX, hb.minY]);
            if (![p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]].every(Number.isFinite)) return null;
            return (
              <polygon
                points={`${p0[0].toFixed(1)},${p0[1].toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)} ${p3[0].toFixed(1)},${p3[1].toFixed(1)}`}
                fill="rgba(56, 189, 248, 0.1)"
                stroke="#38bdf8"
                strokeWidth="2"
                strokeDasharray="6 4"
                className="pointer-events-none"
                data-sketch-layer-hover-highlight={String(hoveredShapeIndex)}
              />
            );
          })()}

          {/* Freehand Pencil Tool (⇧P) Live Ink Stroke Preview (#119) */}
          {pencilPreviewPoints && pencilPreviewPoints.length >= 2 && (() => {
            const pathStr = pencilPreviewPoints
              .map((p, idx) => {
                const [sx, sy] = project(p);
                return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
              })
              .join(' ');
            return (
              <path
                d={pathStr}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.92"
                className="pointer-events-none"
                data-pencil-stroke-preview="true"
              />
            );
          })()}

          {/* Live Hover `+` Preview Dot for Effortless Mid-Path Point Insertion on ANY Segment (#118, #151) */}
          {midPathInsertPreview && (() => {
            const [ix, iy] = project(midPathInsertPreview.point);
            if (!Number.isFinite(ix) || !Number.isFinite(iy)) return null;
            const interactiveDot = isPathEditing && !spacePanActive;
            return (
              <g
                className={interactiveDot ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                data-vn-insert-preview="true"
                data-vn-insert-kind={midPathInsertPreview.segmentKind}
                onPointerDown={e => {
                  if (!interactiveDot || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const split = insertMidPathVertexOnSegment(
                    networkRef.current,
                    midPathInsertPreview.segmentId,
                    midPathInsertPreview.t,
                  );
                  if (!split.ok) return;
                  networkRef.current = split.next;
                  setNetwork(split.next);
                  commitNetworkToSketch(split.next);
                  lastVertexTapRef.current = null;
                  lastVertexToggleAtRef.current = performance.now();
                  onNotify?.(t('sketch.pathEdit.insertedVertex'), t('sketch.pathEdit.exactSplit', { kind: midPathInsertPreview.segmentKind }));
                  const insertedVert = split.next.vertices.find(v => v.id === split.insertedVertexId);
                  if (insertedVert) {
                    const startPos: P2 = [insertedVert.x, insertedVert.y];
                    dragStateRef.current = {
                      kind: 'vertex',
                      vertexId: split.insertedVertexId,
                      startClient: [e.clientX, e.clientY],
                      startWorld: unproject(e.clientX, e.clientY) ?? startPos,
                      startPos,
                      moved: false,
                    };
                    beginCapture(e);
                  }
                }}
              >
                <circle cx={ix} cy={iy} r={10} fill="transparent" />
                <circle cx={ix} cy={iy} r={7} fill="#0284c7" stroke="#ffffff" strokeWidth="1.75" />
                <line x1={ix - 3.2} y1={iy} x2={ix + 3.2} y2={iy} stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
                <line x1={ix} y1={iy - 3.2} x2={ix} y2={iy + 3.2} stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
              </g>
            );
          })()}

          {/* Glowing Emerald Open-Endpoint Auto-Weld Snap Ring (#118) */}
          {weldPreview && (() => {
            const [wx, wy] = project(weldPreview.point);
            if (!Number.isFinite(wx) || !Number.isFinite(wy)) return null;
            const weldLabel = t('sketch.vn.weldHint');
            const pillW = Math.max(72, weldLabel.length * 7.2 + 16);
            return (
              <g className="pointer-events-none" data-vn-weld-ring="true">
                <circle cx={wx} cy={wy} r={12} fill="rgba(16, 185, 129, 0.22)" stroke="#34d399" strokeWidth="1.75" />
                <circle cx={wx} cy={wy} r={6.5} fill="none" stroke="#10b981" strokeWidth="2.25" />
                <rect x={wx + 14} y={wy - 22} width={pillW} height={19} rx={5} fill="#059669" />
                <text
                  x={wx + 14 + pillW * 0.5}
                  y={wy - 9}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10.5"
                  fontWeight="600"
                >
                  {weldLabel}
                </text>
              </g>
            );
          })()}

          {/* Live Pen Rubber-Band Preview Line / Curve, Close-Loop Magnet Ring & Segment Length Pill (#117) */}
          {activeMode === 'pen' && penPreview && (() => {
            const [x0, y0] = project(penPreview.from);
            const [x1, y1] = project(penPreview.to);
            let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            if (penPreview.kind === 'cubic-bezier' && penPreview.cp1 && penPreview.cp2) {
              const [c1x, c1y] = project(penPreview.cp1);
              const [c2x, c2y] = project(penPreview.cp2);
              d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            }
            const segLen = Math.hypot(penPreview.to[0] - penPreview.from[0], penPreview.to[1] - penPreview.from[1]);
            const isCloseLoop =
              penPreview.snap?.kind === 'vertex' &&
              network.vertices.length >= 3 &&
              penPreview.snap.id !== network.activeVertexId;
            const closeLabel = t('sketch.panel.closeLoop');
            const closePillW = Math.max(66, closeLabel.length * 7.2 + 16);
            const lenText = `${Math.round(segLen * 10) / 10} mm`;
            const lenPillW = Math.max(54, lenText.length * 6.8 + 12);
            return (
              <g className="pointer-events-none" data-vn-pen-rubberband={penPreview.kind}>
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeDasharray="5 4"
                  className={isCloseLoop ? 'text-emerald-400' : 'text-sky-400'}
                />
                {isCloseLoop ? (
                  <g data-vn-pen-close-ring="true" data-vn-pen-snap="close-loop">
                    <circle cx={x1} cy={y1} r={11.5} fill="rgba(16, 185, 129, 0.18)" stroke="#34d399" strokeWidth="1.5" />
                    <circle cx={x1} cy={y1} r={6.5} fill="none" stroke="#10b981" strokeWidth="2.25" />
                    <rect x={x1 + 14} y={y1 - 24} width={closePillW} height={19} rx={5} fill="#059669" />
                    <text
                      x={x1 + 14 + closePillW * 0.5}
                      y={y1 - 11}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="10.5"
                      fontWeight="600"
                    >
                      {closeLabel}
                    </text>
                  </g>
                ) : penPreview.snap ? (
                  <circle
                    cx={x1}
                    cy={y1}
                    r={8}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-emerald-400"
                    data-vn-pen-snap={penPreview.snap.kind}
                  />
                ) : null}
                {segLen >= 0.5 && Number.isFinite(x1) && Number.isFinite(y1) && (
                  <g data-vn-pen-length-pill="true">
                    <rect x={x1 + 14} y={y1 + 10} width={lenPillW} height={18} rx={4} fill="rgba(15, 23, 42, 0.88)" stroke="rgba(56, 189, 248, 0.65)" strokeWidth="1" />
                    <text
                      x={x1 + 14 + lenPillW * 0.5}
                      y={y1 + 22.5}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {lenText}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Interactive Cubic Bézier Diamond Tangent Handles — Path Edit / Pen / Bend (#108) */}
          {(isPathEditing || activeMode === 'pen' || activeMode === 'bend') && !isDimensionMode && tangentHandles.map(h => {
            const [ax, ay] = project(h.anchor);
            const [hx, hy] = project(h.handle);
            return (
              <g key={`${h.segmentId}-${h.end}`} data-vn-tangent-handle={`${h.segmentId}-${h.end}`}>
                <line
                  x1={ax}
                  y1={ay}
                  x2={hx}
                  y2={hy}
                  stroke="currentColor"
                  strokeWidth="1.25"
                  className="pointer-events-none text-sky-400/85"
                />
                <polygon
                  points={`${hx},${hy - 5} ${hx + 5},${hy} ${hx},${hy + 5} ${hx - 5},${hy}`}
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="1.25"
                  className={spacePanActive ? 'pointer-events-none text-sky-400' : 'pointer-events-auto cursor-grab text-sky-400'}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || h.end === 'pending-out') return;
                    e.stopPropagation();
                    dragStateRef.current = {
                      kind: 'tangent',
                      segmentId: h.segmentId,
                      end: h.end,
                      startClient: [e.clientX, e.clientY],
                      moved: false,
                    };
                    beginCapture(e);
                  }}
                />
              </g>
            );
          })}

          {/* Vector Network Vertices — Path Edit Mode (scoped to target shape) / Pen / Bend (Double-click toggles Smooth ↔ Sharp — #101, #108, #111) */}
          {(isPathEditing || activeMode === 'pen' || activeMode === 'bend') && !isDimensionMode && !pathEditCircle && !pathEditSlot && pathEditVisibleVertices.map(v => {
            const [vx, vy] = project([v.x, v.y]);
            const isSelected = network.selectedVertexIds.includes(v.id);
            const isActivePenNode = activeMode === 'pen' && network.activeVertexId === v.id;
            return (
              <g
                key={v.id}
                className={
                  !spacePanActive && isPathEditing
                    ? 'pointer-events-auto cursor-move text-sky-400'
                    : isActivePenNode
                      ? 'pointer-events-none text-emerald-400'
                      : 'pointer-events-none text-sky-300'
                }
                data-vn-vertex={v.id}
                data-vn-vertex-symmetry={v.tangentSymmetry}
                onPointerDown={e => {
                  if (spacePanActive || e.button !== 0 || !isPathEditing) return;
                  e.stopPropagation();
                  // Reliable timestamp + distance double-tap detector (pointer capture suppresses native dblclick — #113 / 4.3)
                  const tap: VertexTapSample = {
                    vertexId: v.id,
                    timeMs: performance.now(),
                    clientX: e.clientX,
                    clientY: e.clientY,
                  };
                  if (!e.shiftKey && isVertexDoubleTap(lastVertexTapRef.current, tap, 350, 6)) {
                    lastVertexTapRef.current = null;
                    lastVertexToggleAtRef.current = tap.timeMs;
                    const toggled = toggleVertexSmoothSharp(networkRef.current, v.id);
                    networkRef.current = toggled.next;
                    setNetwork(toggled.next);
                    commitNetworkToSketch(toggled.next);
                    onNotify?.(
                      toggled.mode === 'smooth' ? 'Vertex set to Smooth Bézier' : 'Vertex set to Sharp Cusp',
                      'Double-click any vertex to toggle Smooth ↔ Sharp',
                    );
                    return;
                  }
                  lastVertexTapRef.current = tap;
                  // Plain click keeps clicked vertex selected & clears segment selection; Shift+Click toggles multi-selection (#373)
                  const nextVertIds = e.shiftKey
                    ? toggleSelectionId(networkRef.current.selectedVertexIds, v.id, true)
                    : [v.id];
                  const nextNet: CanvasVectorNetwork = {
                    ...networkRef.current,
                    selectedVertexIds: nextVertIds,
                    selectedSegmentIds: e.shiftKey ? networkRef.current.selectedSegmentIds : [],
                  };
                  networkRef.current = nextNet;
                  setNetwork(nextNet);
                  if (e.shiftKey) {
                    const ptIdxList = nextVertIds
                      .map(id => pathEditVisibleVertices.findIndex(item => item.id === id))
                      .filter(idx => idx >= 0);
                    selfCommitRef.current = true;
                    onUpdateSketch(prev => prev && {
                      ...prev,
                      picked: ptIdxList.map(i => ({ kind: 'point' as const, i })),
                    }, { transient: true });
                    return;
                  }
                  const startWorld = unproject(e.clientX, e.clientY) ?? ([v.x, v.y] as P2);
                  dragStateRef.current = {
                    kind: 'vertex',
                    vertexId: v.id,
                    startClient: [e.clientX, e.clientY],
                    startWorld,
                    startPos: [v.x, v.y],
                    pointerType: e.pointerType,
                    moved: false,
                  };
                  beginCapture(e);
                }}
                onDoubleClick={e => {
                  if (spacePanActive || !isPathEditing) return;
                  e.stopPropagation();
                  if (performance.now() - lastVertexToggleAtRef.current < 400) return;
                  lastVertexToggleAtRef.current = performance.now();
                  const toggled = toggleVertexSmoothSharp(networkRef.current, v.id);
                  networkRef.current = toggled.next;
                  setNetwork(toggled.next);
                  commitNetworkToSketch(toggled.next);
                  onNotify?.(
                    toggled.mode === 'smooth' ? 'Vertex set to Smooth Bézier' : 'Vertex set to Sharp Cusp',
                    'Double-click any vertex to toggle Smooth ↔ Sharp',
                  );
                }}
              >
                {/* Generous 28px transparent touch hit halo preserving crisp 4.25–5.25px visual vertex dot (#203) */}
                {isPathEditing && !spacePanActive && (
                  <circle cx={vx} cy={vy} r={14} fill="transparent" />
                )}
                <circle
                  cx={vx}
                  cy={vy}
                  r={isActivePenNode || isSelected ? 5.25 : 4.25}
                  fill={isPathEditing ? '#ffffff' : 'currentColor'}
                  stroke={isPathEditing ? '#3b82f6' : 'white'}
                  strokeWidth="1.65"
                />
              </g>
            );
          })}

          {/* Circle Path Edit Mode: 4 Cardinal Quadrant Vertices + Center Handle (promotes to 4-arc Vector Network on deform — #108) */}
          {isPathEditing && pathEditCircle && pathEditTarget !== null && (() => {
            const [cx, cy] = pathEditCircle.c;
            const r = pathEditCircle.r;
            const centerPt = project([cx, cy]);
            const cardinals: readonly { readonly idx: 0 | 1 | 2 | 3; readonly pt: readonly [number, number] }[] = [
              { idx: 0, pt: project([cx + r, cy]) },
              { idx: 1, pt: project([cx, cy + r]) },
              { idx: 2, pt: project([cx - r, cy]) },
              { idx: 3, pt: project([cx, cy - r]) },
            ];
            return (
              <g data-circle-path-edit="true">
                {/* Center move handle */}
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
                      shapeIndex: pathEditTarget,
                      startPt: p,
                      baseShapes: shapes,
                    };
                    beginCapture(ev);
                  }}
                />
                {/* 4 Cardinal quadrant vertices */}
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
                      dragStateRef.current = {
                        kind: 'circle-cardinal',
                        shapeIndex: pathEditTarget,
                        cardinalIndex: c.idx,
                        circle: pathEditCircle,
                        baseShapes: shapes,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
              </g>
            );
          })()}

          {/* Slot Path Edit Mode: 2 Center Endpoints + Outer Radius Handle (#111 / #346 GAP 5I) */}
          {isPathEditing && pathEditSlot && pathEditTarget !== null && (() => {
            const pA = project(pathEditSlot.a);
            const pB = project(pathEditSlot.b);
            const dx = pathEditSlot.b[0] - pathEditSlot.a[0];
            const dy = pathEditSlot.b[1] - pathEditSlot.a[1];
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len;
            const ny = dx / len;
            const midWorld: P2 = [(pathEditSlot.a[0] + pathEditSlot.b[0]) * 0.5, (pathEditSlot.a[1] + pathEditSlot.b[1]) * 0.5];
            const radWorld: P2 = [midWorld[0] + nx * pathEditSlot.r, midWorld[1] + ny * pathEditSlot.r];
            const pMid = project(midWorld);
            const pRad = project(radWorld);
            return (
              <g data-slot-path-edit="true">
                <line x1={pA[0]} y1={pA[1]} x2={pB[0]} y2={pB[1]} stroke="#3b82f6" strokeWidth="1.25" strokeDasharray="4 3" className="pointer-events-none" />
                <line x1={pMid[0]} y1={pMid[1]} x2={pRad[0]} y2={pRad[1]} stroke="#06b6d4" strokeWidth="1.25" className="pointer-events-none" />
                {(['a', 'b'] as const).map(endKey => {
                  const pt = endKey === 'a' ? pA : pB;
                  return (
                    <circle
                      key={`slot-${endKey}`}
                      cx={pt[0]}
                      cy={pt[1]}
                      r="4.75"
                      fill="#ffffff"
                      stroke="#3b82f6"
                      strokeWidth="1.75"
                      className="pointer-events-auto cursor-move"
                      data-slot-end-handle={endKey}
                      onPointerDown={ev => {
                        if (ev.button !== 0 || spacePanActive) return;
                        ev.stopPropagation();
                        dragStateRef.current = {
                          kind: 'slot-end',
                          shapeIndex: pathEditTarget,
                          end: endKey,
                          slot: pathEditSlot,
                          baseShapes: shapes,
                        };
                        beginCapture(ev);
                      }}
                    />
                  );
                })}
                <circle
                  cx={pRad[0]}
                  cy={pRad[1]}
                  r="4.75"
                  fill="#06b6d4"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  className="pointer-events-auto cursor-ns-resize"
                  data-slot-radius-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    dragStateRef.current = {
                      kind: 'slot-radius',
                      shapeIndex: pathEditTarget,
                      slot: pathEditSlot,
                      baseShapes: shapes,
                    };
                    beginCapture(ev);
                  }}
                />
              </g>
            );
          })()}

          {/* On-Canvas Cyan Circular Corner-Radius Dot Handles — strictly gated to active Path Edit Mode & exact target shape (#108, #340) */}
          {isPathEditing && !pathEditCircle && !pathEditSlot && !spacePanActive && (!isDragging || dragStateRef.current?.kind === 'corner') && cornerData?.handles.map(handle => {
            const [hx, hy] = project(handle.handlePosition);
            return (
              <circle
                key={`corner-${handle.vertexIndex}`}
                cx={hx}
                cy={hy}
                r="5"
                fill="#06b6d4"
                stroke="white"
                strokeWidth="1.75"
                className="pointer-events-auto cursor-nwse-resize"
                data-vn-corner-handle={handle.vertexIndex}
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: 'corner',
                    target: cornerData.target,
                    basePolygon: cornerData.polygon,
                    vertexIndex: handle.vertexIndex,
                    vertex: handle.vertex,
                    maxRadius: handle.maxRadius,
                  };
                  beginCapture(e);
                }}
              />
            );
          })}

          {/* Marquee Multi-Select Box (#103) */}
          {marqueeRect && (() => {
            const p0 = project(marqueeRect.a);
            const p1 = project(marqueeRect.b);
            const x = Math.min(p0[0], p1[0]);
            const y = Math.min(p0[1], p1[1]);
            const mw = Math.abs(p1[0] - p0[0]);
            const mh = Math.abs(p1[1] - p0[1]);
            return (
              <rect
                x={x}
                y={y}
                width={mw}
                height={mh}
                fill="rgba(59, 130, 246, 0.12)"
                stroke="#3b82f6"
                strokeWidth="1.25"
                className="pointer-events-none"
                data-sketch-marquee="true"
              />
            );
          })()}

          {/* Option-Hover Red-Line Distance Guides (#103) */}
          {redlineGuides.map((g, idx) => {
            const p0 = project(g.from);
            const p1 = project(g.to);
            const mx = (p0[0] + p1[0]) * 0.5;
            const my = (p0[1] + p1[1]) * 0.5;
            const pillW = Math.max(54, g.label.length * 7.2 + 12);
            return (
              <g key={`redline-${g.kind}-${idx}`} className="pointer-events-none" data-sketch-redline={g.kind}>
                <line
                  x1={p0[0]}
                  y1={p0[1]}
                  x2={p1[0]}
                  y2={p1[1]}
                  stroke="#f43f5e"
                  strokeWidth="1.5"
                  strokeDasharray="4 2.5"
                />
                <circle cx={p0[0]} cy={p0[1]} r="2.5" fill="#f43f5e" />
                <circle cx={p1[0]} cy={p1[1]} r="2.5" fill="#f43f5e" />
                <rect x={mx - pillW * 0.5} y={my - 9} width={pillW} height={17} rx={4} fill="#e11d48" />
                <text x={mx} y={my + 2.5} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                  {g.label}
                </text>
              </g>
            );
          })}

          {/* Inter-Shape + Projected 3D Model Smart Alignment Snap Guides & Marker Rings (#108, #149) */}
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

          {/* 8-Handle 2D Transform Bounding Box + Top-Center Rotation Knob + W×H / Ø Badge — Object Mode ONLY (#103, #108) */}
          {isSelectDirect && !isPathEditing && selectionBounds && validSelectedIndices.length > 0 && (() => {
            const b = selectionBounds;
            const nw = project([b.minX, b.maxY]);
            const n = project([b.cx, b.maxY]);
            const ne = project([b.maxX, b.maxY]);
            const e = project([b.maxX, b.cy]);
            const se = project([b.maxX, b.minY]);
            const s = project([b.cx, b.minY]);
            const sw = project([b.minX, b.minY]);
            const w = project([b.minX, b.cy]);
            const allPts = [nw, n, ne, e, se, s, sw, w];
            if (!allPts.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;

            // Outward unit normal pointing away from the bottom toward the top edge for the rotate lollipop
            const upDx = n[0] - s[0];
            const upDy = n[1] - s[1];
            const upLen = Math.hypot(upDx, upDy) || 1;
            const ux = upDx / upLen;
            const uy = upDy / upLen;
            const rotKnobX = n[0] + ux * 20;
            const rotKnobY = n[1] + uy * 20;
            const badgeX = s[0] - ux * 18;
            const badgeY = s[1] - uy * 18;
            const dimLabel = formatSelectionDimensionLabel(shapes, validSelectedIndices, b, activeRotationDeg);
            const badgeW = Math.max(66, dimLabel.length * 6.8 + 14);

            const handles: readonly { readonly id: TransformHandleId; readonly pt: readonly [number, number] }[] = [
              { id: 'nw', pt: nw },
              { id: 'n', pt: n },
              { id: 'ne', pt: ne },
              { id: 'e', pt: e },
              { id: 'se', pt: se },
              { id: 's', pt: s },
              { id: 'sw', pt: sw },
              { id: 'w', pt: w },
            ];

            return (
              <g data-transform-box="true" data-selected-count={String(validSelectedIndices.length)}>
                <polygon
                  points={`${nw[0].toFixed(1)},${nw[1].toFixed(1)} ${ne[0].toFixed(1)},${ne[1].toFixed(1)} ${se[0].toFixed(1)},${se[1].toFixed(1)} ${sw[0].toFixed(1)},${sw[1].toFixed(1)}`}
                  fill={isScaleMode ? 'rgba(139, 92, 246, 0.08)' : 'rgba(59, 130, 246, 0.06)'}
                  stroke={isScaleMode ? '#8b5cf6' : '#3b82f6'}
                  strokeWidth="1.5"
                  strokeDasharray={isScaleMode ? '5 3' : undefined}
                  className="pointer-events-none"
                />
                {/* Rotation Stem + Lollipop Handle */}
                <line
                  x1={n[0]}
                  y1={n[1]}
                  x2={rotKnobX}
                  y2={rotKnobY}
                  stroke="#3b82f6"
                  strokeWidth="1.35"
                  className="pointer-events-none"
                />
                <circle
                  cx={rotKnobX}
                  cy={rotKnobY}
                  r="5.2"
                  fill="#ffffff"
                  stroke="#3b82f6"
                  strokeWidth="1.75"
                  className="pointer-events-auto cursor-grab"
                  data-rotate-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    const p = unproject(ev.clientX, ev.clientY);
                    if (!p) return;
                    const center: P2 = [b.cx, b.cy];
                    const startAngleDeg = (Math.atan2(p[1] - center[1], p[0] - center[0]) * 180) / Math.PI;
                    dragStateRef.current = {
                      kind: 'shape-rotate',
                      center,
                      startAngleDeg,
                      currentDeltaDeg: 0,
                      baseShapes: shapes,
                      indices: validSelectedIndices,
                    };
                    setActiveRotationDeg(0);
                    beginCapture(ev);
                  }}
                />
                {/* 8 Corner + Edge Square Scale Handles */}
                {handles.map(h => (
                  <rect
                    key={h.id}
                    x={h.pt[0] - 4}
                    y={h.pt[1] - 4}
                    width={8}
                    height={8}
                    rx={1.2}
                    fill="#ffffff"
                    stroke="#3b82f6"
                    strokeWidth="1.5"
                    className={`pointer-events-auto ${TRANSFORM_HANDLE_CURSOR[h.id]}`}
                    data-transform-handle={h.id}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      dragStateRef.current = {
                        kind: 'shape-scale',
                        handle: h.id,
                        baseBox: b,
                        baseShapes: shapes,
                        indices: validSelectedIndices,
                        lastScaleX: 1,
                        lastScaleY: 1,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
                {/* Object-Mode Inner 4-Corner Radius Handles for Single Selected Rectangle / 4-Corner Rect Polygon (#117) */}
                {!isDragging && !spacePanActive && validSelectedIndices.length === 1 && (() => {
                  const selIdx = validSelectedIndices[0];
                  const selShape = shapes[selIdx];
                  if (!isSharpFourCornerRect(selShape)) return null;
                  const pxW = Math.hypot(ne[0] - nw[0], ne[1] - nw[1]);
                  const pxH = Math.hypot(sw[0] - nw[0], sw[1] - nw[1]);
                  if (pxW < 42 || pxH < 42) return null;
                  const rectHandles = computeRectObjectCornerHandles(selShape);
                  return rectHandles.map(ch => {
                    const cScreen = project(ch.cornerPoint);
                    const centerScreen = project([b.cx, b.cy]);
                    const dx = centerScreen[0] - cScreen[0];
                    const dy = centerScreen[1] - cScreen[1];
                    const dist = Math.hypot(dx, dy) || 1;
                    const offsetPx = Math.max(12, Math.min(20, Math.min(pxW, pxH) * 0.2));
                    const hx = cScreen[0] + (dx / dist) * offsetPx;
                    const hy = cScreen[1] + (dy / dist) * offsetPx;
                    if (!Number.isFinite(hx) || !Number.isFinite(hy)) return null;
                    return (
                      <circle
                        key={`rect-corner-${ch.cornerIndex}`}
                        cx={hx}
                        cy={hy}
                        r="4.25"
                        fill="#ffffff"
                        stroke="#06b6d4"
                        strokeWidth="1.75"
                        className="pointer-events-auto cursor-nwse-resize"
                        data-rect-corner-handle={String(ch.cornerIndex)}
                        onPointerDown={ev => {
                          if (ev.button !== 0 || spacePanActive) return;
                          ev.stopPropagation();
                          dragStateRef.current = {
                            kind: 'rect-corner',
                            shapeIndex: selIdx,
                            cornerIndex: ch.cornerIndex,
                            cornerPoint: ch.cornerPoint,
                            inwardBisector: ch.inwardBisector,
                            maxRadius: ch.maxRadius,
                            baseRect: selShape,
                            baseShapes: shapes,
                          };
                          beginCapture(ev);
                        }}
                      />
                    );
                  });
                })()}
                {/* Interactive On-Canvas Pink Smart Gap Drag Handles (#119) */}
                {smartGapGroup && !spacePanActive && smartGapGroup.handles.map(gh => {
                  const [fx, fy] = project(gh.from);
                  const [tx, ty] = project(gh.to);
                  const [cxPx, cyPx] = project(gh.center);
                  if (![fx, fy, tx, ty, cxPx, cyPx].every(Number.isFinite)) return null;
                  const isHoriz = gh.axis === 'horizontal';
                  const barHalf = 11;
                  const labelText = `${gh.gapMm} mm`;
                  const pillW = Math.max(40, labelText.length * 6.2 + 10);
                  return (
                    <g key={`smart-gap-${gh.axis}-${gh.index}`}>
                      <line
                        x1={fx}
                        y1={fy}
                        x2={tx}
                        y2={ty}
                        stroke="#ec4899"
                        strokeWidth="1.25"
                        strokeDasharray="3 2"
                        strokeOpacity="0.8"
                        className="pointer-events-none"
                      />
                      <line
                        x1={isHoriz ? cxPx : cxPx - barHalf}
                        y1={isHoriz ? cyPx - barHalf : cyPx}
                        x2={isHoriz ? cxPx : cxPx + barHalf}
                        y2={isHoriz ? cyPx + barHalf : cyPx}
                        stroke="#ec4899"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        className={`pointer-events-auto ${isHoriz ? 'cursor-ew-resize' : 'cursor-ns-resize'}`}
                        data-smart-gap-handle="true"
                        data-smart-gap-axis={gh.axis}
                        onPointerDown={ev => {
                          if (ev.button !== 0 || spacePanActive) return;
                          ev.stopPropagation();
                          const startWorld = unproject(ev.clientX, ev.clientY);
                          if (!startWorld) return;
                          dragStateRef.current = {
                            kind: 'smart-gap',
                            axis: smartGapGroup.axis,
                            handleIndex: gh.index,
                            startGapMm: smartGapGroup.uniformGapMm,
                            startPt: startWorld,
                            orderedShapeIndices: smartGapGroup.orderedShapeIndices,
                            baseShapes: shapes,
                            currentGapMm: smartGapGroup.uniformGapMm,
                          };
                          setActiveGapReadout(`${smartGapGroup.uniformGapMm.toFixed(1)} mm`);
                          beginCapture(ev);
                        }}
                      />
                      <g className="pointer-events-none" data-smart-gap-badge="true">
                        <rect
                          x={cxPx - pillW * 0.5}
                          y={isHoriz ? cyPx - barHalf - 20 : cyPx - 8}
                          width={pillW}
                          height={16}
                          rx={4}
                          fill="#db2777"
                        />
                        <text
                          x={cxPx}
                          y={isHoriz ? cyPx - barHalf - 9 : cyPx + 3}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="9.5"
                          fontWeight="600"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {labelText}
                        </text>
                      </g>
                    </g>
                  );
                })}
                {/* Live Cobalt W × H / Ø / ∠ Badge */}
                <g className="pointer-events-none" data-sketch-dim-badge="true">
                  <rect
                    x={badgeX - badgeW * 0.5}
                    y={badgeY - 9}
                    width={badgeW}
                    height={18}
                    rx={4}
                    fill="#2563eb"
                  />
                  <text
                    x={badgeX}
                    y={badgeY + 3}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {dimLabel}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Live Cursor HUD Readout */}
          {liveCursorHudText && liveCursorScreen && liveCursorScreen.every(Number.isFinite) && (
            <g className="pointer-events-none" data-vn-cursor-hud>
              <rect
                x={liveCursorScreen[0] + 14}
                y={liveCursorScreen[1] - 26}
                width={Math.max(84, liveCursorHudText.length * 6.8 + 16)}
                height={22}
                rx={5}
                className="dim-chip"
              />
              <text
                x={liveCursorScreen[0] + 14 + Math.max(84, liveCursorHudText.length * 6.8 + 16) / 2}
                y={liveCursorScreen[1] - 11.5}
                textAnchor="middle"
                className="dim-text"
              >
                {liveCursorHudText}
              </text>
            </g>
          )}
          {/* Open-line H / V geometric constraint badges (#537): click to remove with Undo */}
          {!isPathEditing && shapes.map((sh, shapeIdx) => {
            if (sh.kind !== 'polygon' || sh.closed || sh.points.length !== 2) return null;
            const isH = Boolean(sh.hv?.h?.includes(0));
            const isV = Boolean(sh.hv?.v?.includes(0));
            if (!isH && !isV) return null;
            const p0 = project(sh.points[0]!);
            const p1 = project(sh.points[1]!);
            if (!p0.every(Number.isFinite) || !p1.every(Number.isFinite)) return null;
            const mx = (p0[0] + p1[0]) * 0.5;
            const my = (p0[1] + p1[1]) * 0.5;
            const badgeX = mx + (isV ? 14 : 0);
            const badgeY = my - (isH ? 14 : 0);
            const glyph = isH ? 'H' : 'V';
            return (
              <g
                key={`hv-badge-${shapeIdx}`}
                className="pointer-events-auto cursor-pointer"
                data-sketch-hv-badge={isH ? 'h' : 'v'}
                onPointerDown={e => {
                  e.stopPropagation();
                  const nextShapes = shapes.map((item, idx) =>
                    idx === shapeIdx && item.kind === 'polygon'
                      ? { ...item, hv: { h: [], v: [] } }
                      : item,
                  );
                  applyShapesUpdate(nextShapes);
                  onNotify?.(t('sketch.constraint.removedTitle', { name: glyph }));
                }}
              >
                <title>{t('sketch.constraint.removeBadgeTip', { name: glyph })}</title>
                <rect x={badgeX - 9} y={badgeY - 9} width={18} height={18} rx={4} fill="#1d4ed8" stroke="#93c5fd" strokeWidth="1" />
                <text x={badgeX} y={badgeY + 3.5} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">{glyph}</text>
              </g>
            );
          })}
          {/* Always-Visible Node Topology Markers (#97):
              - Branch / T-Junction (degree >= 3): crisp diamond ◆ using dark-mode-safe blue (#7db4ff / #2563eb)
              - Closed shared vertices (degree 2): subtle crisp filled circle on hover/active sketch */}
          {!isPathEditing && topologySummary.nodes.length > 0 && (
            <g className="pointer-events-none" data-sketch-topology-markers="true">
              {topologySummary.nodes.map(node => {
                const [nx, ny] = project([node.x, node.y]);
                if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
                if (node.role === 'branch') {
                  const s = TOPOLOGY_ERGONOMICS_CONSTANTS.branchDiamondHalfSizePx;
                  const pts = `${nx.toFixed(1)},${(ny - s).toFixed(1)} ${(nx + s).toFixed(1)},${ny.toFixed(1)} ${nx.toFixed(1)},${(ny + s).toFixed(1)} ${(nx - s).toFixed(1)},${ny.toFixed(1)}`;
                  return (
                    <polygon
                      key={`topo-branch-${node.vertexId}`}
                      points={pts}
                      fill="#2563eb"
                      stroke="#7db4ff"
                      strokeWidth="1.75"
                      data-topology-node="branch"
                      data-topology-degree={String(node.degree)}
                    />
                  );
                }
                if (node.role === 'shared' && (activeMode === 'pen' || Boolean(hoverWorld))) {
                  return (
                    <circle
                      key={`topo-shared-${node.vertexId}`}
                      cx={nx}
                      cy={ny}
                      r={TOPOLOGY_ERGONOMICS_CONSTANTS.sharedDotRadiusPx}
                      fill="#e2e8f0"
                      stroke="#3b82f6"
                      strokeWidth="1.25"
                      fillOpacity="0.88"
                      data-topology-node="shared"
                      data-topology-degree="2"
                    />
                  );
                }
                return null;
              })}
            </g>
          )}

          {/* Near-Cursor Crisp Inference Glyphs (H, V, Mid, Center, On-Edge, Intersection, Perp, Tangent, Split & Connect — #97) */}
          {cursorInferenceSummary.glyphs.length > 0 && liveCursorScreen && liveCursorScreen.every(Number.isFinite) && (
            <g className="pointer-events-none" data-cursor-inference-glyphs="true">
              {cursorInferenceSummary.glyphs.map((glyph, idx) => {
                const label = t(glyph.labelKey as Parameters<typeof t>[0]);
                const text = glyph.symbol === label ? glyph.symbol : `${glyph.symbol} ${label}`;
                const pillW = Math.max(36, text.length * 7.2 + 16);
                const gx = Math.min(width - pillW - 10, liveCursorScreen[0] + 16);
                const gy = Math.max(54, liveCursorScreen[1] + 14 + idx * 26);
                return (
                  <g key={`glyph-${glyph.kind}`} data-cursor-glyph={glyph.kind}>
                    <rect
                      x={gx}
                      y={gy}
                      width={pillW}
                      height={22}
                      rx={5}
                      fill="rgba(15, 23, 42, 0.94)"
                      stroke={glyph.color}
                      strokeWidth="1.25"
                    />
                    <text
                      x={gx + pillW * 0.5}
                      y={gy + 15}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="12"
                      fontWeight="600"
                      fontFamily="system-ui, -apple-system, sans-serif"
                    >
                      {text}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Explainable 2D Sketch Diagnostic Canvas Markers (#99):
              - Micro-gaps / Open endpoints: orange rings + dashed micro-gap guide + clickable distance pill
              - Self-intersections: red/amber × crossing markers (clickable 1-click split)
              - Duplicate overlapping segments: purple/violet highlight stroke (clickable 1-click remove) */}
          {diagnostics && diagnostics.issues.length > 0 && (
            <g data-sketch-diagnostic-markers="true">
              {diagnostics.issues.map(issue => {
                const isFocused = focusedDiagnosticId === issue.id;
                const [sx, sy] = project(issue.point);
                if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;

                if (issue.kind === 'micro-gap' && issue.pointB) {
                  const [bx, by] = project(issue.pointB);
                  if (!Number.isFinite(bx) || !Number.isFinite(by)) return null;
                  const mx = (sx + bx) * 0.5;
                  const my = (sy + by) * 0.5;
                  const gapLabel = `${(issue.distanceMm ?? 0).toFixed(2)} mm`;
                  const pillW = Math.max(54, gapLabel.length * 6.5 + 14);
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="micro-gap"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      {isFocused && (
                        <circle cx={mx} cy={my} r={22} fill="rgba(249, 115, 22, 0.16)" stroke="#fb923c" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      <line x1={sx} y1={sy} x2={bx} y2={by} stroke="#f97316" strokeWidth="2" strokeDasharray="4 3" />
                      <circle cx={sx} cy={sy} r={6.5} fill="rgba(249, 115, 22, 0.22)" stroke="#f97316" strokeWidth="2.2" />
                      <circle cx={bx} cy={by} r={6.5} fill="rgba(249, 115, 22, 0.22)" stroke="#f97316" strokeWidth="2.2" />
                      <rect x={mx - pillW * 0.5} y={my - 26} width={pillW} height={18} rx={5} fill="#c2410c" stroke="#fdba74" strokeWidth="1" />
                      <text
                        x={mx}
                        y={my - 13.5}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {gapLabel}
                      </text>
                    </g>
                  );
                }

                if (issue.kind === 'open-endpoint') {
                  const isBranchPt = (pt: P2) =>
                    topologySummary.nodes.some(
                      n => n.role === 'branch' && Math.hypot(n.x - pt[0], n.y - pt[1]) <= 0.15,
                    );
                  const drawA = !isBranchPt(issue.point);
                  const drawB = Boolean(issue.pointB && !isBranchPt(issue.pointB));
                  if (!drawA && !drawB) return null;
                  const ptB = drawB && issue.pointB ? project(issue.pointB) : null;
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="open-endpoint"
                      data-sketch-diag-id={issue.id}
                      className="pointer-events-none"
                    >
                      {isFocused && drawA && (
                        <circle cx={sx} cy={sy} r={18} fill="rgba(249, 115, 22, 0.16)" stroke="#fb923c" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      {drawA && (
                        <circle cx={sx} cy={sy} r={6.5} fill="rgba(249, 115, 22, 0.2)" stroke="#f97316" strokeWidth="2.2" />
                      )}
                      {ptB && Number.isFinite(ptB[0]) && Number.isFinite(ptB[1]) && (
                        <circle cx={ptB[0]} cy={ptB[1]} r={6.5} fill="rgba(249, 115, 22, 0.2)" stroke="#f97316" strokeWidth="2.2" />
                      )}
                    </g>
                  );
                }

                if (issue.kind === 'self-intersection') {
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="self-intersection"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      {isFocused && (
                        <circle cx={sx} cy={sy} r={20} fill="rgba(239, 68, 68, 0.18)" stroke="#f87171" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      <circle cx={sx} cy={sy} r={10} fill="rgba(239, 68, 68, 0.22)" stroke="#f59e0b" strokeWidth="1.75" />
                      <line x1={sx - 5} y1={sy - 5} x2={sx + 5} y2={sy + 5} stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />
                      <line x1={sx + 5} y1={sy - 5} x2={sx - 5} y2={sy + 5} stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />
                    </g>
                  );
                }

                if (issue.kind === 'duplicate-segment' && issue.pointB) {
                  const [bx, by] = project(issue.pointB);
                  if (!Number.isFinite(bx) || !Number.isFinite(by)) return null;
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="duplicate-segment"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      <line
                        x1={sx}
                        y1={sy}
                        x2={bx}
                        y2={by}
                        stroke="#a855f7"
                        strokeWidth={isFocused ? '6' : '4.5'}
                        strokeDasharray="7 4"
                        strokeLinecap="round"
                        strokeOpacity="0.88"
                      />
                    </g>
                  );
                }

                return null;
              })}
            </g>
          )}

          {/* Offset Touch / Pen Magnifier Loupe during vertex drags (#203) */}
          {touchLoupe?.visible && (() => {
            const { cx, cy, radius, worldPt, coordLabel, snapped } = touchLoupe;
            const [targetSx, targetSy] = project(worldPt);
            const zoom = 2;
            const pillW = Math.max(108, coordLabel.length * 6.4 + 16);
            return (
              <g className="pointer-events-none" data-touch-loupe="true" aria-label={t('sketch.ergo.loupeLabel')}>
                <defs>
                  <clipPath id="vn-touch-loupe-clip">
                    <circle cx={cx} cy={cy} r={radius - 2} />
                  </clipPath>
                </defs>
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="rgba(15, 23, 42, 0.92)"
                  stroke={snapped ? '#34d399' : '#60a5fa'}
                  strokeWidth="2.25"
                />
                <g clipPath="url(#vn-touch-loupe-clip)">
                  <g transform={`translate(${cx - targetSx * zoom}, ${cy - targetSy * zoom}) scale(${zoom})`}>
                    {network.segments.map(seg => {
                      const d = segmentToProjectedPath(network, seg, project);
                      if (!d) return null;
                      return (
                        <path
                          key={`loupe-${seg.id}`}
                          d={d}
                          fill="none"
                          stroke="#7db4ff"
                          strokeWidth="1.25"
                        />
                      );
                    })}
                  </g>
                  <line x1={cx - 12} y1={cy} x2={cx + 12} y2={cy} stroke="#94a3b8" strokeWidth="1" strokeDasharray="2 2" />
                  <line x1={cx} y1={cy - 12} x2={cx} y2={cy + 12} stroke="#94a3b8" strokeWidth="1" strokeDasharray="2 2" />
                  <circle cx={cx} cy={cy} r={4} fill={snapped ? '#34d399' : '#ffffff'} stroke="#2563eb" strokeWidth="1.75" />
                </g>
                <rect
                  x={cx - pillW * 0.5}
                  y={cy + radius + 4}
                  width={pillW}
                  height={20}
                  rx={5}
                  fill="rgba(15, 23, 42, 0.94)"
                  stroke="rgba(125, 180, 255, 0.5)"
                  strokeWidth="1"
                />
                <text
                  x={cx}
                  y={cy + radius + 17.5}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {coordLabel}
                </text>
              </g>
            );
          })()}
        </svg>
      )}

      {/* Inline On-Canvas Dimension Numeric / Formula Input (Dim D — #95, with Korean/CJK IME guard) */}
      {inlineDim && inlineDimScreen && inlineDimScreen.every(Number.isFinite) && (
        <div
          className="inline-canvas-dim-popover pointer-events-auto rounded-lg border border-sky-400/70 bg-popover/95 p-1.5 shadow-xl backdrop-blur-md"
          style={{ left: `${inlineDimScreen[0]}px`, top: `${Math.max(56, inlineDimScreen[1] - 10)}px` }}
          data-inline-canvas-dim-popover="true"
        >
          <div className="flex items-center gap-1">
            <Input
              autoFocus
              value={inlineDim.value}
              aria-label="Inline driving dimension (mm or =formula)"
              placeholder="64 or =Width/2"
              className="h-7 w-28 font-mono text-xs"
              data-inline-canvas-dim-input="true"
              onChange={e => setInlineDim(prev => (prev ? { ...prev, value: e.target.value, error: null } : null))}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitInlineDim();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInlineDim(null);
                }
              }}
            />
            <span className="text-[10.5px] text-muted-foreground">mm</span>
          </div>
          {inlineDim.error && (
            <div className="mt-1 text-[10px] text-destructive" role="alert">
              {inlineDim.error}
            </div>
          )}
        </div>
      )}

      {/* Instant Post-Draw Numeric Size Entry HUD (`40 Tab 24 Enter` / `32 Enter` — #117) */}
      {instantSizeDraft && (
        <div
          className="pointer-events-auto absolute bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-sky-400/75 bg-popover/95 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md"
          data-instant-size-hud="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-mono text-[10.5px] font-medium text-muted-foreground">
            {instantSizeDraft.kind === 'circle' ? 'Ø' : 'W'}
          </span>
          <Input
            ref={instantPrimaryRef}
            autoFocus
            type="number"
            step="any"
            aria-label={instantSizeDraft.kind === 'circle' ? 'Instant circle diameter mm' : 'Instant rectangle width mm'}
            className="h-6 w-16 px-1.5 font-mono text-xs"
            value={instantSizeDraft.primary}
            onChange={e => setInstantSizeDraft(prev => (prev ? { ...prev, primary: e.target.value } : null))}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.stopPropagation();
              if (e.key === 'Tab' && instantSizeDraft.kind === 'rectangle') {
                e.preventDefault();
                setInstantSizeDraft(prev => (prev ? { ...prev, activeField: 'secondary' } : null));
                instantSecondaryRef.current?.focus();
                instantSecondaryRef.current?.select();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pVal = Number(instantSizeDraft.primary);
                const sVal = instantSizeDraft.kind === 'rectangle' ? Number(instantSizeDraft.secondary) : undefined;
                const target = shapes[instantSizeDraft.shapeIndex];
                const resized = target ? applyInstantPostDrawSize(target, pVal, sVal) : null;
                if (resized) {
                  const nextShapes = shapes.map((sh, i) => (i === instantSizeDraft.shapeIndex ? resized : sh));
                  applyShapesUpdate(nextShapes, { activeIndex: instantSizeDraft.shapeIndex });
                }
                setInstantSizeDraft(null);
                onClearInstantSizing?.();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInstantSizeDraft(null);
                onClearInstantSizing?.();
              }
            }}
          />
          {instantSizeDraft.kind === 'rectangle' && (
            <>
              <span className="font-mono text-[10.5px] text-muted-foreground">× H</span>
              <Input
                ref={instantSecondaryRef}
                type="number"
                step="any"
                aria-label="Instant rectangle height mm"
                className="h-6 w-16 px-1.5 font-mono text-xs"
                value={instantSizeDraft.secondary}
                onChange={e => setInstantSizeDraft(prev => (prev ? { ...prev, secondary: e.target.value } : null))}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const pVal = Number(instantSizeDraft.primary);
                    const sVal = Number(instantSizeDraft.secondary);
                    const target = shapes[instantSizeDraft.shapeIndex];
                    const resized = target ? applyInstantPostDrawSize(target, pVal, sVal) : null;
                    if (resized) {
                      const nextShapes = shapes.map((sh, i) => (i === instantSizeDraft.shapeIndex ? resized : sh));
                      applyShapesUpdate(nextShapes, { activeIndex: instantSizeDraft.shapeIndex });
                    }
                    setInstantSizeDraft(null);
                    onClearInstantSizing?.();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setInstantSizeDraft(null);
                    onClearInstantSizing?.();
                  }
                }}
              />
            </>
          )}
          <span className="text-[10px] text-muted-foreground">mm · Enter</span>
        </div>
      )}

      {/* 2D Sketch Right-Click Context Menu — Vector 2D style, suppresses 3D Orbit (#108, #117 KO/EN) */}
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
          {(isPathEditing || validSelectedIndices.length === 1) && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
              data-sketch-ctx-action={isPathEditing ? 'exit-path' : 'edit-path'}
              onClick={() => {
                if (isPathEditing) exitPathEditMode();
                else enterPathEditMode(validSelectedIndices[0]);
              }}
            >
              <span>{isPathEditing ? t('sketch.ctx.exitPath') : t('sketch.ctx.editPath')}</span>
              <ShortcutKeys keys={isPathEditing ? 'Esc' : 'Enter'} />
            </Button>
          )}
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="join"
            onClick={() => { setContextMenu(null); handleJoinSelection(false); }}
          >
            <span>{t('sketch.ctx.join')}</span>
            <ShortcutKeys keys="⌘J" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="smooth-join"
            onClick={() => { setContextMenu(null); handleJoinSelection(true); }}
          >
            <span>{t('sketch.ctx.smoothJoin')}</span>
            <ShortcutKeys keys="⇧⌘J" />
          </Button>
          {isPathEditing && network.selectedVertexIds.length > 0 && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
              data-sketch-ctx-action="heal-delete-vertex"
              onClick={() => { setContextMenu(null); handleHealDeleteSelectedVertices(); }}
            >
              <span>{t('sketch.ctx.healDeleteVertex')}</span>
              <ShortcutKeys keys="⇧⌫" />
            </Button>
          )}
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="duplicate"
            onClick={() => { setContextMenu(null); handleDuplicateSelected(); }}
          >
            <span>{t('sketch.ctx.duplicate')}</span>
            <ShortcutKeys keys="⌘D" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="copy"
            onClick={() => { setContextMenu(null); handleCopySelected(); }}
          >
            <span>{t('sketch.ctx.copy')}</span>
            <ShortcutKeys keys="⌘C" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={clipboardRef.current.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="paste"
            onClick={() => { setContextMenu(null); handlePasteClipboard(); }}
          >
            <span>{t('sketch.ctx.paste')}</span>
            <ShortcutKeys keys="⌘V" />
          </Button>
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="flip-h"
            onClick={() => { setContextMenu(null); handleFlipSelected('horizontal'); }}
          >
            <span>{t('sketch.ctx.flipH')}</span>
            <ShortcutKeys keys="⇧H" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="flip-v"
            onClick={() => { setContextMenu(null); handleFlipSelected('vertical'); }}
          >
            <span>{t('sketch.ctx.flipV')}</span>
            <ShortcutKeys keys="⇧V" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="outline-stroke"
            onClick={() => { setContextMenu(null); handleOutlineStrokeSelected(); }}
          >
            <span>{t('sketch.ctx.outlineStroke')}</span>
            <ShortcutKeys keys="⇧⌘O" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={!canSliceSketchShapes(shapes, validSelectedIndices) && !canSliceSketchShapes(shapes)}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="slice"
            onClick={() => { setContextMenu(null); handleSliceSelected(); }}
          >
            <span>{t('sketch.ctx.slice')}</span>
            <ShortcutKeys keys="⇧⌘X" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="scale"
            onClick={() => {
              setContextMenu(null);
              onSelectSketchTool('select');
              onChangeMode(activeMode === 'scale' ? 'select' : 'scale');
            }}
          >
            <span>{t('sketch.ctx.scale')}</span>
            <ShortcutKeys keys="K" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="toggle-construction"
            onClick={() => { setContextMenu(null); handleToggleSelectedConstruction(); }}
          >
            <span>{t('sketch.ctx.toggleConstruction')}</span>
            <ShortcutKeys keys="X" />
          </Button>
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal text-destructive hover:text-destructive"
            data-sketch-ctx-action="delete"
            onClick={() => { setContextMenu(null); handleDeleteSelected(); }}
          >
            <span>{t('sketch.ctx.delete')}</span>
            <ShortcutKeys keys="⌫" />
          </Button>
        </div>
      )}

      {/* Bottom-Center 7-Slot 2D Sketch Tool Dock + Whisper-Quiet Hint Strip (#94, #101, #117) */}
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
        regionShadeEnabled={regionShadeEnabled}
        onToggleRegionShade={onToggleRegionShade}
        onSelectSketchTool={onSelectSketchTool}
        onChangeCanvasMode={onChangeMode}
        onChangeSymmetryAxis={onChangeSymmetryAxis}
        onTriggerTraceImage={onTriggerTraceImage}
        onToggleConstruction={handleToggleSelectedConstruction}
        onClearProfile={handleClearProfileWithToast}
        onCycleSnapStep={onCycleSnapStep}
        onFlatten={handleFlatten}
        onJoinSelection={handleJoinSelection}
        onOutlineStroke={handleOutlineStrokeSelected}
        onSliceSelection={handleSliceSelected}
        onRequestFilletPathEdit={handleRequestFilletPathEdit}
        filletRadiusMm={filletRadiusMm}
        onChangeFilletRadiusMm={handleChangeFilletRadiusMm}
        activeModifyPill={activeModifyPill}
        onChangeActiveModifyPill={handleChangeActiveModifyPill}
        modifyStepHintKey={modifyStepHintKey}
        offsetDistInput={offsetDistInput}
        onChangeOffsetDistInput={setOffsetDistInput}
        offsetDir={offsetDir}
        onChangeOffsetDir={setOffsetDir}
        onApplyModifyOffset={handleApplyModifyOffset}
        onApplyModifyMirror={handleApplyModifyMirror}
        onApplyFloatingConstraint={handleApplyFloatingConstraint}
        onApplyAdaptiveConstraint={handleApplyAdaptiveConstraint}
        pendingConstraintId={pendingConstraintId}
        onArmConstraintTool={handleArmConstraintTool}
        onCancelPendingConstraint={() => setPendingConstraintId(null)}
        constraintConflict={constraintConflict}
        onApplyConstraintAlternative={handleApplyConstraintAlternative}
        onDismissConstraintConflict={() => setConstraintConflict(null)}
      />
    </div>
  );
});
