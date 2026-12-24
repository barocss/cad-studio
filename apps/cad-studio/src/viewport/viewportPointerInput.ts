import { captureScalarHandleDrag, historyFilletPendingPress, scalarHandleDragValue, type ScalarHandleDrag } from './scalarHandleDrag';
import { hitTestConstructionPlanes, type ConstructionPlaneVisual } from './constructionPlanes';
import { beginWorldAngleDrag, ownsWorldAngleDrag, turnPlaneRadial, turnPlaneStep, worldAngleDragValue, type WorldAngleDrag } from './localTurnDrag';
import { wheelZoomFactor } from './wheelZoomPreference';
import { DEFAULT_NAVIGATION_PREFERENCES, resolvePointerNavigationAction, type NavigationPreferences } from './navigationPreferences';
import { computeCenterRectangleFromAnchor, resolveZoomAdaptiveSnapStep } from '../sketch/sketchUxV2';

/**
 * Clamp an interactive zoom-in factor (`factor < 1`) so the camera eye stops cleanly
 * before clipping through the nearest solid surface under the cursor (`#3876`).
 */
export function clampZoomFactorAtSurface(
  factor: number,
  cameraDist: number,
  surfaceDist: number | null | undefined,
  minClearanceMm = 2.5,
): number {
  if (!Number.isFinite(factor) || factor >= 1) return factor;
  if (!Number.isFinite(cameraDist) || cameraDist <= 0) return factor;
  if (surfaceDist === null || surfaceDist === undefined || !Number.isFinite(surfaceDist)) return factor;
  const clearance = Math.max(0.25, minClearanceMm);
  const maxStep = Math.max(0, surfaceDist - clearance);
  const minAllowedFactor = Math.min(1, Math.max(0.05, 1 - maxStep / cameraDist));
  return Math.max(factor, minAllowedFactor);
}
import {
  DEFAULT_MOUSE_GESTURE_PREFERENCES,
  activeGestureSlots,
  canTriggerMouseGestureRing,
  computeGestureSectorIndex,
  shouldOpenGestureRing,
  type GestureActionId,
  type GestureContextMode,
  type MouseGesturePreferences,
} from './mouseGestureRing';
import type { GestureRingOverlayState } from './MouseGestureRingOverlay';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent, type RefObject, type WheelEvent } from 'react';
import { CadPartLimits, ExtrudedProfileLimits } from '@barocss/cad';
import { snapPointCloudScreen } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import type { ModelAnnotation } from '@barocss/cad-model/drawing/annotations3d';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { DirectDisplay } from '@barocss/cad-model/engine';
import { insideRing, segmentDistance } from '@barocss/cad-model/engine/geom2';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { RenderSettings } from '@barocss/cad-model/doc';
import { bandShapes } from '@barocss/cad-model/sketch/band';
import { bezierError, wellFormedBezier } from '@barocss/cad-model/sketch';
import { ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import { nearestSnap, shapeSnaps, type SnapPoint } from '@barocss/cad-model/sketch';
import { currentModelSketchSnaps, modelSketchSnaps, type ModelSketchSnaps } from './modelSketchSnaps';
import { planeOfDisplayFace, rayOnPlane, toLocal, toWorld, type SketchPlane } from '@barocss/cad-model/sketch';
import { canAutoSnapSketchFacePlane } from '../sketch/sketchLaunch';
import { bulgeThrough, slotSegments } from '@barocss/cad-model/sketch';
import { pickShapeAt } from '@barocss/cad-model/sketch';
import { respline, splineEditError, splineOutline, type SplineDef } from '@barocss/cad-model/sketch/spline';
import { extendPreview, splitPreview, trimPreview } from '@barocss/cad-model/sketch';
import type { SketchPick, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { pickCage, type CageHit } from '@barocss/cad-model/subd/cageEdit';
import { sketchCutInputs } from '../app/sketchControls';
import { collectSketchBoxPicks } from '../sketch/deleteSketchSelection';
import { showsRearEdges } from './displayPolicy';
import { meshCrossesBox } from './boxSelectionCrossing';
import { bodyEntirelyBehindEye } from './boxSelectionDepth';
import type { OrbitCamera } from './camera';
import { ellipseClick, type EllipseDraft } from './ellipseDraft';
import { DragTrimStroke, type DragTrimOwner, type DragTrimPlan } from './dragTrimStroke';
import { scissorSwipeTrimSketchShapes } from '../sketch/sketchVectorWaveA';
import { dragAbout, dragAlong, dragIn, dragPlane, dragScale, dragTurn, GIZMO_PX, hitTest, snapTo, type FeatureHandle, type GizmoCancelReason, type GizmoHit, type Projector, type TransformGizmo } from './gizmo';
import { pmiPick, type PmiTextBounds } from './pmiGeometry';
import type { ScalarMap } from './scalarMaps';
import type { PrintDisplay } from './printDisplay';
import type { EdgeRef, FaceRef, SectionClip, ViewRenderer, ViewState } from './renderer';
import { renderFocusDistance } from './renderFocus';
import type { CentreArcDraft, SketchOverlayDraft } from './sketchOverlay';
import {
  applyPrecisionCommitToCircle,
  applyPrecisionCommitToLinePolygon,
  applyPrecisionCommitToRectangle,
  applyPrecisionCommitToSlot,
  applyPrecisionKey,
  buildPrecisionOverlayState,
  constrainCentreArcByPrecision,
  constrainCircleByPrecision,
  constrainPointByPrecisionLine,
  constrainRectByPrecision,
  constrainSlotLengthByPrecision,
  constrainSlotWidthByPrecision,
  createPrecisionDrawState,
  hasActivePrecisionInput,
  resolvePrecisionClickCommit,
  type PrecisionDrawMode,
  type PrecisionDrawState,
} from '../sketch/precisionDrawInput';
import { orthographicSketchScale, pickSketchViewport, projectSketchEdge, type SketchViewportPick } from './sketchOutlinePick';
import {
  encodeCrossShapeDimKey,
  pickCrossShapeAnchor,
  resolveCrossShapeAnchor,
  resolveCrossShapeMeasure,
  stepCrossShapeDimensionClick,
  type CrossShapeAnchor,
} from './crossShapeDimension';
import {
  computeSketchPullOutPreview,
  hasCrossedPullOutDeadzone,
  resolveSketchDimensionPressKey,
  resolveSketchPullOutTarget,
  type SketchPullOutDraft,
} from './sketchDimensionPullOut';
import {
  beginDirect3dPullOut,
  finishDirect3dPullOut,
  stepDirect3dPullOut,
  type Direct3dPullOutDraft,
} from './dimension3dPullOut';
import type { Direct3dPullOutHit, Direct3dPullOutSession } from '../app/useStudioMeasurementReadouts';
import type { PinnedMeasureDimension } from '../app/pinnedMeasureDimensions';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import { advanceSketchPointPress, findSketchDragTarget, outlineCornerPoint, type SketchPointPress } from './sketchPointDrag';
import { computeSlotRadiusFromPoint, defaultSlotRadius, isSketchDragDrawTool, resolveSlotPreviewRadius, shouldBeginSketchDragDraw, type SketchDragDrawState } from './sketchDragDraw';
import { closedSplineOf, draggedSpline, sameSplineDef, splineDragStarted, splineHandleHit, type SplineHandleHit } from './splineHandles';
import { arcExtensionPoint, uniqueArcTerminal } from '../sketch/arcExtension';
import { enabledObjectSnaps, type ObjectSnapKinds } from '../sketch/objectSnapKinds';
import {
  collectSketchAlignmentAnchors,
  createAlignmentReferenceRegistry,
  inferSketchAlignment,
  type SketchAlignmentResult,
} from '../sketch/sketchAlignmentGuides';
import { planPathGap } from '../sketch/pathGap';
import type { ArcExtensionInput } from '../sketch/useArcExtensionSnap';
import type { CircleChordDraft, CircleChordInput } from '../sketch/useCircleFromChord';
import type { PathGapDraft, PathGapInput } from '../sketch/usePathGap';
import type { TwoPointSnapInput } from '../sketch/useTwoPointSnap';
import { placedBoxSnapPoints, type PlacedBoxSnapPoint } from './placedBoxSnap';
import type { PlacedSketchSnapInput, PlacedSketchSnapSource } from './placedSketchSnaps';
import type { SectionCornerMesh } from './sectionEdgePick';
import { pickVertex } from './vertexPick';
import { findHiddenOrGhostUnderCursor, type HiddenCursorCandidateInstance, type HiddenCursorHit } from './hiddenUnderCursor';
import { appendLassoPoint, enclosedSelectedSubEntities, findLassoEnclosedEntities, type DragSelectMode, type LassoEnclosedResult, type LassoSelectionMode } from './lassoSelection';
import { collectSelectOtherCandidates, type SelectOtherCandidate } from './selectOther';
import { raycastPlaceOnFaceViewport, type PlaceOnFaceViewportInput } from './placeOnFaceSurface';
import { edgePickRadius } from './edgePickRadius';
import type { CageOverlay, Spot, ToolView, ViewportTool } from './Viewport';

export interface ViewportPointerProps {
  reverseWheelZoom?: boolean;
  navigationPreferences?: NavigationPreferences;
  mouseGesturePreferences?: MouseGesturePreferences;
  onInvokeGestureCommand?(actionId: GestureActionId): void;
  gestureSlotAvailability?(actionId: GestureActionId): { ok: boolean; reason?: string };
  gestureLastCommandLabel?: string | null;
  spacePan?: {
    heldRef: { current: boolean };
    usedRef: { current: boolean };
  };
  /** Bed-frame print display, separate from the authored/native document. */
  printDisplay?: PrintDisplay | null;
  printActive?: boolean;
  camActive?: boolean;
  /** G2: the section's clip plane keeps dot(normal, p) ≥ offset on native bodies or placed parts. */
  clip?: SectionClip | null;
  sectionVertexPicking?: readonly (SectionCornerMesh | null)[];
  /** G24: the drawing's annotations on the model (model-annotations-v1 items), the one picked, and a pick's callback. */
  annotations?: readonly ModelAnnotation[] | null;
  onPickAnnotation?(id: string): void;
  bodies: BodyResult[];
  direct?: DirectDisplay[];
  hiddenBodies?: Set<number>;
  /** Memoized set of base bodies excluded from model snaps, box-select, vertices, and pickThrough. */
  nonPickableBodies?: Set<number>;
  /** Base bodies marked ghost in the document (targetable by Show Hidden Under Cursor, distinct from transient sketchGhost). */
  docGhostBodies?: ReadonlySet<number>;
  /** Hidden or ghosted instances available to Show Hidden Under Cursor even when hidden from normal rendering. */
  hiddenCursorInstances?: readonly HiddenCursorCandidateInstance[];
  instanceTransforms?: ReadonlyMap<string, Float64Array>;
  /** Interactive preview/restore mode for hidden/ghost bodies under the cursor. */
  peekHiddenActive?: boolean;
  onPeekHiddenHover?(hit: HiddenCursorHit | null): void;
  onRestorePeekedHidden?(hit: HiddenCursorHit): void;
  /** Grid step in mm for sketch points, placing and gizmo moves (0: off). */
  snapStep?: number;
  sketch: SketchState | null;
  canvasVectorNetwork?: { readonly onPrimitiveFinished?: (origin: string, shiftKey: boolean) => void; readonly centerRectangleMode?: boolean };
  sketchParameters?: Readonly<Record<string, number>>;
  sketchAlignmentGuides?: boolean;
  sketchSnaps?: { twoPoint: TwoPointSnapInput; extension: ArcExtensionInput; crossingBodies?: readonly (BodyResult | undefined)[]; placed?: PlacedSketchSnapInput; objectKinds?: ObjectSnapKinds };
  /** Move / turn handles on the selection (see viewport/gizmo.ts), and arrows that drag one feature dimension. */
  gizmo: TransformGizmo | null;
  handles?: FeatureHandle[];
  /**
   * Placing a new shape: where it would stand under the pointer (an upward flat face, else the ground)
   * goes to `onSpot` as it moves, and `done` on a click or a drop (a command dragged from the rail).
   * `placeSkip`: keys of the bodies being placed (the preview), looked through.
   */
  placing?: boolean;
  placeSkip?: ReadonlySet<string>;
  onSpot?(spot: Spot | null, done: boolean): void;
  onDropFiles?(files: readonly File[], spot: Spot | null): void;
  /** Place on Face / Drag-on-Surface real-time surface raycast controller (#1185). */
  placeOnFace?: PlaceOnFaceViewportInput | null;
  /** A double-click on a placed instance enters Edit in Place (or selects the clicked body in Render mode); on a body's face: edit its originating feature (falling back to picking the body); on an edge: its chain (`onPickChain`). */
  onDoubleClickInstance?(id: string, bodyIndex?: number): void;
  onPickBody?(body: number): void;
  onDoubleClickFace?(face: FaceRef): void;
  constructionPlanes?: readonly ConstructionPlaneVisual[];
  onPickConstructionPlane?(plane: ConstructionPlaneVisual, additive: boolean): boolean;
  onDoubleClickConstructionPlane?(plane: ConstructionPlaneVisual): void;
  onPickChain?(body: number, edge: number): void;
  onPick(hit: { face: FaceRef | null; edge: EdgeRef | null; edgeMesh?: BodyResult['mesh']; faceMesh?: BodyResult['mesh']; point: Vec3 | null; endpointHint?: Vec3; direct?: string; instance?: string; instanceFace?: FaceRef; instanceCap?: { body: number }; vertex?: { body: number; at: Vec3 } }, additive: boolean): void;
  /** `fresh`: a new shape starts (the current one, if closed, is kept beside it). */
  onSketchShape(shape: SketchShape | null, fresh?: boolean, origin?: 'line-point' | 'rectangle-start' | 'rectangle-preview' | 'rectangle-finish' | 'circle-start' | 'circle-preview' | 'circle-finish' | 'slot-start' | 'slot-preview' | 'slot-finish' | 'ellipse-finish' | 'centre-arc-finish' | 'arc-start' | 'arc-preview' | 'arc-finish' | 'placement-cancel'): void;
  /** Commit a Select-mode direct drag of a parked `sketch.done[doneIndex]` shape with draft undo history (#1384). */
  onSketchDoneShape?(doneIndex: number, shape: SketchShape): void;
  onDegenerateSketchAttempt?(kind: 'rectangle'): void;
  onSketchDragChange?(active: boolean): void;
  onAutoSnapSketchPlane?(plane: SketchPlane): void;
  onCursor(p: Vec3 | null): void;
  /** Human-readable labels for base bodies (used in Select Other list). */
  bodyNames?: readonly string[];
  /** Current selection (needed for Alt-remove sub-entity parity during Lasso in All mode). */
  selection?: Selection;
  /** Drag selection tool when dragging from empty canvas ('box' | 'lasso'). */
  dragSelectMode?: DragSelectMode;
  /** Currently hovered candidate from Select Other menu for live viewport preview. */
  selectOtherPreview?: SelectOtherCandidate | null;
  /** Use projected triangle overlap for crossing boxes in the idle native Model view. */
  meshBoxCrossing?: boolean;
  onBoxSelect(bodies: number[], additive: boolean, sketches?: number[], directIds?: string[]): void;
  onLassoSelect?(result: LassoEnclosedResult, mode: LassoSelectionMode, subHits: { faces: FaceRef[]; edges: EdgeRef[]; vertices?: { body: number; at: Vec3 }[] }): void;
  onSelectOther?(at: { x: number; y: number }, candidates: SelectOtherCandidate[], additive: boolean): void;
  onContextMenu(at: { x: number; y: number }, hit: { face: FaceRef | null; edge: EdgeRef | null; point: Vec3 | null; instance?: string; instanceFace?: FaceRef; instanceMesh?: BodyResult['mesh']; instanceCap?: { body: number }; selectOtherCandidates?: SelectOtherCandidate[] }): void;
  /** Right-click in sketch mode: opens the sketch context menu with anchor coordinates on the sketch plane. */
  onSketchContextMenu?(at: { x: number; y: number }, point: [number, number] | null): void;
  /** Text tool click on the sketch plane at snapped `at` (plane mm). */
  onSketchTextPlace?(at: [number, number]): void;
  /** Select / Dimension tool clicks on the outline (null: empty space); opening and committing the dimension editor. */
  onSketchPick?(hit: SketchViewportPick | null, additive: boolean): void;
  onDimEdit?(key: string | null): void;
  onDimPullOutPlace?(dimKey: string, offsetPx: number, offsetMm: number, shape?: SketchShape): void;
  /** True when 3D Measure mode (`Shift+M`) is active so pressing & dragging directly on a 3D edge pulls out a 3D dimension. */
  measureActive?: boolean;
  /** Resolve a live 3D pull-out session directly from a 3D edge/vertex/face pointerdown hit. */
  onPreviewDirect3dPullOut?(hit: Direct3dPullOutHit): Direct3dPullOutSession | null;
  /** Commit & auto-pin a dragged direct 3D edge/target pull-out at `offsetVec`. */
  onCommitDirect3dPullOut?(session: Direct3dPullOutSession, offsetVec: Vec3): PinnedMeasureDimension | null;
  /** Marquee box selection in Sketch Select mode. */
  onSketchBoxPick?(picks: readonly SketchPick[], additive: boolean): void;
  /** Band tool clicks: the index (in done, then the current shape) of the closed shape under the pointer, or null. */
  onSketchBandPick?(index: number | null): void;
  /** Trim, Extend and Split tools: a click at `at` (plane mm), `tol` mm the pick reach. */
  onSketchTrim?(op: 'trim' | 'extend' | 'split', at: [number, number], tol: number): void;
  dragTrim?: Pick<DragTrimOwner, 'doc' | 'scope'> & { apply(owner: DragTrimOwner, plan: DragTrimPlan): void };
  pathGap?: PathGapInput;
  circleChord?: CircleChordInput;
  /** What clicks pick: whatever is under the pointer, or only faces, edges or whole bodies. */
  pickFilter?: 'all' | 'face' | 'edge' | 'vertex' | 'body';
  /** Prioritize 3D edges with a wider hit radius during edge-finishing commands (Fillet/Chamfer). */
  edgePickPriority?: boolean;
  /** Render settings (the Render workspace), or null for the modelling look. */
  render?: RenderSettings | null;
  /** The selected direct object's poles (drawn as dots; a click near one picks it), and the picked one. */
  poles?: { key: string; at: Vec3 }[];
  onPickPole?(key: string): void;
  scalarMaps?: readonly ScalarMap[] | null;
  onHoverScalar?(value: number | null): void;
  /** Finished sketches and their selected material regions in world coordinates. */
  profiles?: { id: number; rings: Vec3[][]; ringClosed?: readonly boolean[]; picked: boolean; outerCount: number; canPickRegion: boolean; retained: boolean; pickedRegions?: number[] }[];
  onPickProfile?(id: number | null, additive: boolean, region?: number): void;
  /**
   * A SubD cage being edited (R8.2, D81): drawn over the body (edges, vertices, the selection, what its validation
   * flags), clicks pick in its mode (Shift adds), a double-click on an edge its loop (Alt: its ring).
   */
  cage?: CageOverlay | null;
  /** A tool on the pointer and the overlay (G17: the 3D skeleton sketch), or none. */
  tool?: ViewportTool | null;
  onPickCage?(hit: CageHit | null, additive: boolean, grow?: 'loop' | 'ring'): void;
}

interface PointerInput {
  canvas: RefObject<HTMLCanvasElement | null>;
  camera: RefObject<OrbitCamera>;
  propsRef: RefObject<ViewportPointerProps>;
  rendering: {
    renderer: RefObject<ViewRenderer | null>;
    rendererBodies: RefObject<readonly BodyResult[]>;
    syncDisplayedBodies(renderer: ViewRenderer): void;
    syncDirect(renderer: ViewRenderer): void;
    bodiesForMeshPicking(): readonly BodyResult[];
    pmiTextBounds(): PmiTextBounds | undefined;
    isBandRail(hit: EdgeRef | null): boolean;
    selectBandRail(hit: EdgeRef | null): boolean;
    rendererInstances: RefObject<{ renderer: ViewRenderer; instances: readonly { id: string; bodies: readonly BodyResult[] }[] } | null>;
    request(): void;
    requestRef: RefObject<() => void>;
    moving: RefObject<() => void>;
    setGizmoInteracting?(active: boolean): void;
    viewState(): ViewState;
    hover: RefObject<ViewportHover>;
  };
  focus: {
    focusPick: RefObject<((focus: number | null) => void) | null>;
    finishFocusPick(focus: number | null): void;
  };
}

export interface ViewportHover {
  face: FaceRef | null;
  edge: EdgeRef | null;
  vertex?: { body: number; at: Vec3 } | null;
}

interface PointerDrag {
  mode: 'orbit' | 'pan' | 'zoom' | 'gizmo' | 'box' | 'lasso' | 'tool' | 'spline' | 'gesture-arm' | 'gesture-ring' | null;
  x: number;
  y: number;
  moved: boolean;
  x0?: number;
  y0?: number;
  pointerId?: number;
  /** Whether Shift was held at pointerdown so releasing Shift slightly before pointerup still performs additive picking (#398). */
  shiftDown?: boolean;
  pivot?: Vec3;
  viaSpace?: boolean;
  lassoPoints?: [number, number][];
  lassoMode?: LassoSelectionMode;

  circleChord?: { pointer: number; draft: CircleChordDraft; frame: string };
  splineArm?: { hit: SplineHandleHit; pointerId: number };
  splineHit?: SplineHandleHit;
  splineStart?: SketchShape;
  splineLast?: SketchShape;
  splineLastDef?: SplineDef;

  // A gizmo drag starts at `from` and keeps its latest point and values.
  hit?: GizmoHit;
  from?: [number, number];
  last?: [number, number];
  turned?: number;
  delta?: Vec3;
  degrees?: number;
  value?: number;
  start?: number;
  value2?: number;
  start2?: number;
  origin?: Vec3;
  handleAt?: Vec3;
  handleDir?: Vec3;
  shiftPickHandle?: FeatureHandle;
  handleToValue?: FeatureHandle['toValue'];
  handleSmart?: boolean;
  /** True when a smartDirect Push/Pull drag was armed directly on the selected face surface (#424). */
  handleFromFaceSurface?: boolean;
  handleDragFn?: FeatureHandle['onDrag'];
  handleCancelFn?: FeatureHandle['onCancelDrag'];
  handleId?: string;
  handleOwner?: unknown;
  handleShiftStart?: boolean;
  scalarHandleDrag?: ScalarHandleDrag | null;
  scalarDraft?: ReturnType<NonNullable<FeatureHandle['captureScalarDraft']>>;
  worldAngleDrag?: WorldAngleDrag;
  turnPlane?: { frame: string; radial: Vec3 };
  turnRingAxis?: Vec3;
  factor?: number;
  gizmo?: TransformGizmo;
  sessionKey?: TransformGizmo['sessionKey'];
  /** Press-drag-release drawing for 2D Sketch Rectangle/Circle (plain click still uses click-move-click). */
  sketchDragDraw?: SketchDragDrawState;
}

const sameRef = (a: { body: number; face?: number; edge?: number } | null | undefined, b: { body: number; face?: number; edge?: number } | null | undefined) =>
  a === b || (!!a && !!b && a.body === b.body && a.face === b.face && a.edge === b.edge);
/** Whether two hover states pick the same face, edge and vertex (they are compared on every pointer move). */
function sameHover(a: ViewportHover, b: ViewportHover): boolean {
  if (!sameRef(a.face, b.face) || !sameRef(a.edge, b.edge)) return false;
  const p = a.vertex ?? null, q = b.vertex ?? null;
  return p === q || (!!p && !!q && p.body === q.body && p.at[0] === q.at[0] && p.at[1] === q.at[1] && p.at[2] === q.at[2]);
}
/** Whether two gizmo hits are the same part of the gizmo. */
function sameGizmoHit(a: GizmoHit | null, b: GizmoHit | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'handle' || a.kind === 'turn-ring') return a.index === (b as typeof a).index;
  if (a.kind === 'plane') return a.axes[0] === (b as typeof a).axes[0] && a.axes[1] === (b as typeof a).axes[1];
  if (a.kind === 'move-along' || a.kind === 'turn-along') return true;
  return a.axis === (b as typeof a).axis;
}
/** A cap is an instance/body hit, with no native face operation authority. Unknown faces are not caps. */
export function instancePickFields(hit: { id: string; body: number; face: number; cap?: true }): { instance: string; instanceFace?: FaceRef; instanceCap?: { body: number } } {
  if (hit.cap === true) return { instance: hit.id, instanceCap: { body: hit.body } };
  return hit.face >= 0 ? { instance: hit.id, instanceFace: { body: hit.body, face: hit.face } } : { instance: hit.id };
}
/** The drag-and-drop type of a command dragged from the rail (its id is the data). */
export const DRAG_TYPE = 'application/x-cad-command';

export const picking = (sk: SketchState | null) => sk?.tool === 'select' || sk?.tool === 'dimension';
/** Trim, Extend and Split: a click edits the piece under it (no snapping). */
export const cutting = (sk: SketchState | null) => sk?.tool === 'trim' || sk?.tool === 'extend' || sk?.tool === 'split';
/** Band tool: a click picks a whole closed shape (no snapping). */
export const banding = (sk: SketchState | null) => sk?.tool === 'band';

function circleRadiusAt(centre: readonly number[], point: readonly number[], snapped: boolean, step = 1): number {
  const radius = Math.hypot(point[0] - centre[0], point[1] - centre[1]);
  if (snapped) return radius;
  const grid = step > 0 ? step : 0.001;
  const minR = Math.max(0.01, Math.min(1, grid));
  return Math.max(minR, Math.round(Math.round(radius / grid) * grid * 10000) / 10000);
}

const authoredSnapPoint = ([x, y]: [number, number]): [number, number] =>
  [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];

function slotRadiusAt(a: readonly number[], b: readonly number[], point: readonly number[], snapped: boolean, step = 1): number {
  return computeSlotRadiusFromPoint(a, b, point, snapped, step);
}

export function useViewportPointerInput({ canvas, camera, propsRef, rendering, focus }: PointerInput) {
  const { renderer, rendererBodies, rendererInstances, syncDisplayedBodies, syncDirect, bodiesForMeshPicking, isBandRail, selectBandRail, request, requestRef, moving, setGizmoInteracting, viewState, hover } = rendering;
  const { focusPick, finishFocusPick } = focus;
  const sketch = propsRef.current.sketch;

  const findScanPoint = (
    x: number,
    y: number,
    w: number,
    h: number,
    pixelRadius = 9,
  ): { body: number; at: Vec3; screenDistance: number; depth: number } | null => {
    const p = propsRef.current;
    if (p.printActive || p.camActive || p.render) return null;
    const view = viewState();
    const skipBodies = excludedBodies();
    const clip = p.clip && p.clip.bodies !== false && !p.clip.cutout && p.clip.planes.length === 1 ? p.clip.planes[0] : null;
    let best: { body: number; at: Vec3; screenDistance: number; depth: number } | null = null;
    p.bodies.forEach((b, bi) => {
      const pc = b.pointCloud;
      if (!pc || pc.displayedCount === 0) return;
      if (p.hiddenBodies?.has(bi) || view.ghostBodies.has(bi) || skipBodies?.has(bi)) return;
      const off = view.offsets.get(bi);
      const tr = view.transforms?.get(bi);
      const clampProj = (q: Vec3): Vec3 => (q[2] < -1 || q[2] > 1 ? [Number.NaN, Number.NaN, Number.NaN] : q);
      const project = tr
        ? (pt: readonly [number, number, number]) => clampProj(camera.current.project([
            tr[0] * pt[0] + tr[4] * pt[1] + tr[8] * pt[2] + tr[12],
            tr[1] * pt[0] + tr[5] * pt[1] + tr[9] * pt[2] + tr[13],
            tr[2] * pt[0] + tr[6] * pt[1] + tr[10] * pt[2] + tr[14],
          ], w, h))
        : off
          ? (pt: readonly [number, number, number]) => clampProj(camera.current.project([pt[0] + off[0], pt[1] + off[1], pt[2] + off[2]], w, h))
          : (pt: readonly [number, number, number]) => clampProj(camera.current.project(pt as Vec3, w, h));
      const hit = snapPointCloudScreen(pc, project, x, y, pixelRadius, {
        clipPlane: clip,
        displayedOnly: pc.displayedCount < pc.activeCount,
      });
      if (!hit) return;
      if (!best || hit.screenDistance < best.screenDistance - 0.35 || (Math.abs(hit.screenDistance - best.screenDistance) <= 0.35 && hit.depth < best.depth)) {
        const pt = tr
          ? [
              tr[0] * hit.point[0] + tr[4] * hit.point[1] + tr[8] * hit.point[2] + tr[12],
              tr[1] * hit.point[0] + tr[5] * hit.point[1] + tr[9] * hit.point[2] + tr[13],
              tr[2] * hit.point[0] + tr[6] * hit.point[1] + tr[10] * hit.point[2] + tr[14],
            ] as Vec3
          : off
            ? [hit.point[0] + off[0], hit.point[1] + off[1], hit.point[2] + off[2]] as Vec3
            : hit.point as Vec3;
        best = { body: bi, at: pt, screenDistance: hit.screenDistance, depth: hit.depth };
      }
    });
    return best;
  };

  /** A corner of the body under the pointer within 7 px (14 px in `'vertex'` filter; or a scan point on an imported point cloud), when the filter takes corners. */
  const vertexAt = (x: number, y: number, w: number, h: number, hit: { face: FaceRef | null; edge: EdgeRef | null }): { body: number; at: Vec3 } | null => {
    const f = propsRef.current.sectionVertexPicking ? 'all' : propsRef.current.pickFilter ?? 'all';
    if (f !== 'all' && f !== 'vertex') return null;
    let brepHit: { body: number; at: Vec3 } | null = null;
    const bi = hit.edge?.body ?? hit.face?.body;
    if (bi !== undefined) {
      const mesh = propsRef.current.bodies[bi]?.mesh;
      if (mesh) {
        const print = propsRef.current.printDisplay;
        if (!(print && hit.face && mesh.faces.some(face => face.index === hit.face!.face && face.id === 'section-cap'))) {
          const view = viewState();
          const native = !print && !propsRef.current.camActive
            && (!propsRef.current.clip || (propsRef.current.sectionVertexPicking && propsRef.current.clip.bodies === false))
            && !view.offsets.has(bi) && !view.transforms?.has(bi) && !view.ghostBodies.has(bi);
          const sectionCorner = propsRef.current.sectionVertexPicking?.[bi];
          const sectionVertices = sectionCorner?.mesh === mesh ? sectionCorner.vertices : undefined;
          const current = native && (!propsRef.current.sectionVertexPicking || !!sectionVertices);
          const source = current ? hit.edge ? { mesh, sectionVertices, edge: hit.edge.edge }
            : hit.face ? { mesh, sectionVertices, face: hit.face.face } : undefined : undefined;
          brepHit = pickVertex(f, bi, mesh.edges, x, y, p => camera.current.project(p as Vec3, w, h), print?.printed ? print.top : undefined, source, camera.current.ortho);
        }
      }
    } else if (f === 'vertex') {
      const skipBodies = excludedBodies();
      const print = propsRef.current.printDisplay;
      let bestGap = 14;
      propsRef.current.bodies.forEach((b, candidateBi) => {
        if (propsRef.current.hiddenBodies?.has(candidateBi) || skipBodies?.has(candidateBi)) return;
        const candidate = pickVertex('vertex', candidateBi, b.mesh.edges, x, y, p => camera.current.project(p as Vec3, w, h), print?.printed ? print.top : undefined, undefined, camera.current.ortho);
        if (!candidate) return;
        const proj = camera.current.project(candidate.at, w, h);
        const gap = Math.hypot(proj[0] - x, proj[1] - y);
        if (gap < bestGap) {
          bestGap = gap;
          brepHit = candidate;
        }
      });
    }
    const scanHit = findScanPoint(x, y, w, h, f === 'vertex' ? 14 : 9);
    if (!scanHit) return brepHit;
    if (!brepHit) return { body: scanHit.body, at: scanHit.at };
    const bProj = camera.current.project(brepHit.at, w, h);
    const bDist = Math.hypot(bProj[0] - x, bProj[1] - y);
    return scanHit.screenDistance + 0.35 < bDist ? { body: scanHit.body, at: scanHit.at } : brepHit;
  };
  const drag = useRef<PointerDrag>({ mode: null, x: 0, y: 0, moved: false });
  const [gestureRing, setGestureRing] = useState<GestureRingOverlayState | null>(null);
  const cancelGestureRing = useCallback(() => {
    if (drag.current.mode === 'gesture-arm' || drag.current.mode === 'gesture-ring') {
      drag.current = { mode: null, x: 0, y: 0, moved: drag.current.mode === 'gesture-ring' };
    }
    setGestureRing(null);
  }, []);
  useEffect(() => {
    if (!gestureRing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelGestureRing();
    };
    const onBlur = () => cancelGestureRing();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [gestureRing, cancelGestureRing]);
  const holdSelect = useRef<{ pointerId: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const clearHoldSelect = useCallback(() => {
    if (!holdSelect.current) return;
    clearTimeout(holdSelect.current.timer);
    holdSelect.current = null;
  }, []);
  useEffect(() => () => clearHoldSelect(), [clearHoldSelect]);
  const pointPress = useRef<SketchPointPress | null>(null);
  /** The gizmo handle under the pointer, drawn brighter. */
  const gizmoHot = useRef<GizmoHit | null>(null);
  /** The feature handle last let go and its command: its value box shows while that command runs (roadmap 20 ⑥). */
  const valueBox = useRef<{ id: string; owner: unknown; focus?: boolean } | null>(null);
  const drafting = useRef(false);
  const slotStage = useRef(0);
  const slotPendingAnchor = useRef<[number, number] | null>(null);
  const rectCenterAnchor = useRef<[number, number] | null>(null);
  const rectPendingAnchor = useRef<{ at: [number, number]; center: boolean } | null>(null);
  /** The Spline tool's points so far (the curve through them is drawn as tangent arcs). */
  const splineFit = useRef<[number, number][] | null>(null);
  /** The Bézier tool's control points before they make a shape (fewer than three); `open`: the current shape is a quadratic a fourth click makes cubic (D354). */
  const bezierDraft = useRef<{ poles: [number, number][]; open: boolean }>({ poles: [], open: false });
  /** The Ellipse tool's clicks so far: the centre, then the end of the first axis (the ellipse follows the pointer until the third). */
  const ellipseDraft = useRef<EllipseDraft | null>(null);
  /** The centre arc being drawn: its centre, then its start and how far it has turned (signed, radians). */
  const carc = useRef<CentreArcDraft | null>(null);
  const carcEnd = (d: NonNullable<typeof carc.current>): [number, number] => {
    const r = Math.hypot(d.a![0] - d.c[0], d.a![1] - d.c[1]), t = Math.atan2(d.a![1] - d.c[1], d.a![0] - d.c[0]) + d.sweep, r6 = (v: number) => Math.round(v * 1e6) / 1e6;
    return [r6(d.c[0] + r * Math.cos(t)), r6(d.c[1] + r * Math.sin(t))];
  };
  // Keep the emitted shape current until the app sends a different shape.
  const liveShape = useRef<SketchShape | null>(sketch?.shape ?? null), seenShape = useRef(sketch?.shape), seenDone = useRef(sketch?.done);
  if (sketch?.done !== seenDone.current) {
    const prevDone = seenDone.current;
    seenDone.current = sketch?.done;
    const nextFirstId = sketch?.shape?.ids?.[0];
    const promotedExisting = Boolean(
      sketch?.shape &&
      prevDone?.some(item => item === sketch.shape || (Boolean(nextFirstId) && item.ids?.[0] === nextFirstId)),
    );
    const deletedWhilePending = rectPendingAnchor.current !== null && (sketch?.done?.length ?? 0) < (prevDone?.length ?? 0);
    if (promotedExisting || deletedWhilePending) {
      drafting.current = false;
      slotStage.current = 0;
      slotPendingAnchor.current = null;
      rectCenterAnchor.current = null;
      rectPendingAnchor.current = null;
    }
  }
  if (sketch?.shape !== seenShape.current) {
    seenShape.current = sketch?.shape;
    liveShape.current = sketch?.shape ?? null;
    if (!sketch?.shape) {
      drafting.current = false;
      slotStage.current = 0;
      slotPendingAnchor.current = null;
      rectCenterAnchor.current = null;
      rectPendingAnchor.current = null;
    }
  }
  const emit = (shape: SketchShape | null, fresh = false, origin?: 'line-point' | 'rectangle-start' | 'rectangle-preview' | 'rectangle-finish' | 'circle-start' | 'circle-preview' | 'circle-finish' | 'slot-start' | 'slot-preview' | 'slot-finish' | 'ellipse-finish' | 'centre-arc-finish' | 'arc-start' | 'arc-preview' | 'arc-finish' | 'placement-cancel') => { liveShape.current = shape; propsRef.current.onSketchShape(shape, fresh, origin); };
  const sketchPxPerMm = (plane?: SketchPlane): number => {
    const view = canvas.current;
    const pl = plane ?? propsRef.current.sketch?.plane;
    if (!view || !pl || view.clientWidth <= 0 || view.clientHeight <= 0) return 0;
    const w = view.clientWidth, h = view.clientHeight;
    const c = toLocal(pl, camera.current.target);
    const p0 = camera.current.project(toWorld(pl, c), w, h);
    const p1 = camera.current.project(toWorld(pl, [c[0] + 1, c[1]]), w, h);
    const p2 = camera.current.project(toWorld(pl, [c[0], c[1] + 1]), w, h);
    return Math.max(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), Math.hypot(p2[0] - p0[0], p2[1] - p0[1]));
  };
  const effectiveSnapStep = (plane?: SketchPlane): number =>
    resolveZoomAdaptiveSnapStep(propsRef.current.snapStep ?? 1, sketchPxPerMm(plane));
  /** The zoom-adaptive grid step (mm) points snap to (subdividing down to 0.001 mm when zoomed in; 0: off). */
  const snap = (v: number, plane?: SketchPlane) => {
    const st = effectiveSnapStep(plane);
    return st > 0 ? Math.round(Math.round(v / st) * st * 10000) / 10000 : Math.round(v * 10000) / 10000;
  };
  const sketchDraft = useRef<SketchOverlayDraft>({ cursor: null });
  const crossDimFirstAnchor = useRef<CrossShapeAnchor | null>(null);
  const dimPullOutRef = useRef<SketchPullOutDraft | null>(null);
  const direct3dPullOutRef = useRef<Direct3dPullOutDraft<Direct3dPullOutSession> | null>(null);
  const clearCrossDim = useCallback(() => {
    crossDimFirstAnchor.current = null;
    sketchDraft.current.crossDimAnchor = null;
    sketchDraft.current.crossDimHover = null;
  }, []);
  const clearDimPullOut = useCallback(() => {
    dimPullOutRef.current = null;
    sketchDraft.current.dimPullOut = null;
  }, []);
  const clearDirect3dPullOut = useCallback(() => {
    direct3dPullOutRef.current = null;
  }, []);
  useEffect(() => {
    if (!propsRef.current.measureActive && direct3dPullOutRef.current) {
      direct3dPullOutRef.current = null;
      requestRef.current();
    }
  }, [propsRef.current.measureActive, requestRef]);
  useEffect(() => {
    if (sketch?.tool !== 'dimension') {
      clearCrossDim();
      clearDimPullOut();
    }
  }, [sketch?.tool, clearCrossDim, clearDimPullOut]);
  const precisionDraft = useRef<PrecisionDrawState | null>(null);
  const rawSketchCursor = useRef<[number, number] | null>(null);
  const clearPrecisionDraft = useCallback(() => {
    precisionDraft.current = null;
    sketchDraft.current.precision = null;
  }, []);
  const activePrecisionMode = (sk: SketchState | null | undefined): PrecisionDrawMode | null => {
    if (!sk || picking(sk) || cutting(sk) || banding(sk)) return null;
    const s = liveShape.current;
    if (sk.tool === 'rectangle' && drafting.current && (rectPendingAnchor.current || s?.kind === 'rectangle')) return 'rectangle';
    if (sk.tool === 'circle' && drafting.current && s?.kind === 'circle') return 'circle';
    if (sk.tool === 'slot' && drafting.current && (slotPendingAnchor.current || s?.kind === 'slot')) return slotStage.current === 2 ? 'slot-width' : 'slot-length';
    if (sk.tool === 'carc' && carc.current) return carc.current.a ? 'arc-sweep' : 'arc-radius';
    if ((sk.tool === 'polygon' || sk.tool === 'arc') && s?.kind === 'polygon' && !s.closed && !s.pending && s.points.length >= 1) {
      return 'line';
    }
    return null;
  };
  const applyPrecisionLivePreview = (sk: SketchState, rawCursor: [number, number]): [number, number] => {
    const mode = activePrecisionMode(sk);
    if (!mode) {
      sketchDraft.current.precision = null;
      return rawCursor;
    }
    const existing = precisionDraft.current;
    const activeState = existing && existing.mode === mode ? existing : createPrecisionDrawState(mode);
    const hasInput = hasActivePrecisionInput(activeState);
    const s = liveShape.current;
    if (mode === 'line' && s?.kind === 'polygon' && !s.closed && s.points.length >= 1) {
      const origin = s.points[s.points.length - 1];
      const constrained = constrainPointByPrecisionLine(origin, rawCursor, hasInput ? activeState : null);
      sketchDraft.current.cursor = constrained.point;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        length: constrained.length,
        angle: constrained.angleDeg,
      });
      return hasInput ? constrained.point : rawCursor;
    }
    if (mode === 'rectangle' && drafting.current && (rectPendingAnchor.current || s?.kind === 'rectangle')) {
      const pending = rectPendingAnchor.current;
      const baseShape: Extract<SketchShape, { kind: 'rectangle' }> = s?.kind === 'rectangle' && !pending
        ? s
        : { kind: 'rectangle', a: pending!.at, b: pending!.at };
      if (rectCenterAnchor.current) {
        const center = rectCenterAnchor.current;
        const constrained = constrainRectByPrecision(center, rawCursor, hasInput ? activeState : null);
        const centered = computeCenterRectangleFromAnchor(center, rawCursor, {
          width: constrained.width,
          height: constrained.height,
        });
        sketchDraft.current.cursor = centered.b;
        sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
          width: constrained.width,
          height: constrained.height,
        });
        if (hasInput && Math.abs(centered.b[0] - centered.a[0]) >= 1e-4 && Math.abs(centered.b[1] - centered.a[1]) >= 1e-4) {
          const wasPending = Boolean(rectPendingAnchor.current);
          rectPendingAnchor.current = null;
          emit({ ...baseShape, a: centered.a, b: centered.b }, wasPending, wasPending ? 'rectangle-start' : 'rectangle-preview');
        }
        return hasInput ? centered.b : rawCursor;
      }
      const constrained = constrainRectByPrecision(baseShape.a, rawCursor, hasInput ? activeState : null);
      sketchDraft.current.cursor = constrained.b;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        width: constrained.width,
        height: constrained.height,
      });
      if (hasInput && Math.abs(constrained.b[0] - baseShape.a[0]) >= 1e-4 && Math.abs(constrained.b[1] - baseShape.a[1]) >= 1e-4) {
        const wasPending = Boolean(rectPendingAnchor.current);
        rectPendingAnchor.current = null;
        emit({ ...baseShape, b: constrained.b }, wasPending, wasPending ? 'rectangle-start' : 'rectangle-preview');
      }
      return hasInput ? constrained.b : rawCursor;
    }
    if (mode === 'circle' && s?.kind === 'circle' && drafting.current) {
      const constrained = constrainCircleByPrecision(s.c, rawCursor, hasInput ? activeState : null);
      sketchDraft.current.cursor = sketchDraft.current.cursor ?? rawCursor;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        diameter: constrained.diameter,
      });
      if (hasInput) emit({ ...s, r: constrained.r }, false, 'circle-preview');
      return rawCursor;
    }
    if (mode === 'slot-length' && s?.kind === 'slot' && drafting.current) {
      const constrained = constrainSlotLengthByPrecision(s.a, rawCursor, hasInput ? activeState : null);
      sketchDraft.current.cursor = constrained.b;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        length: constrained.length,
        angle: constrained.angleDeg,
      });
      if (hasInput) emit({ ...s, b: constrained.b }, false, 'slot-preview');
      return hasInput ? constrained.b : rawCursor;
    }
    if (mode === 'slot-width' && s?.kind === 'slot' && drafting.current) {
      const constrained = constrainSlotWidthByPrecision(s.a, s.b, rawCursor, hasInput ? activeState : null);
      sketchDraft.current.cursor = sketchDraft.current.cursor ?? rawCursor;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        width: constrained.width,
      });
      if (hasInput) emit({ ...s, r: constrained.r }, false, 'slot-preview');
      return rawCursor;
    }
    if ((mode === 'arc-radius' || mode === 'arc-sweep') && carc.current) {
      const d = carc.current;
      const constrained = constrainCentreArcByPrecision(d.c, d.a, d.sweep, rawCursor, hasInput ? activeState : null);
      if (mode === 'arc-radius') {
        if (hasInput) d.cursor = constrained.startPoint;
        sketchDraft.current.cursor = constrained.startPoint;
        sketchDraft.current.precision = buildPrecisionOverlayState(activeState, { radius: constrained.radius });
        return hasInput ? constrained.startPoint : rawCursor;
      }
      if (hasInput) {
        d.sweep = constrained.sweepRad;
        d.cursor = constrained.endPoint;
      }
      sketchDraft.current.cursor = constrained.endPoint;
      sketchDraft.current.precision = buildPrecisionOverlayState(activeState, {
        sweep: Math.abs((constrained.sweepRad * 180) / Math.PI),
      });
      return hasInput ? constrained.endPoint : rawCursor;
    }
    return rawCursor;
  };
  const sketchHoverPointer = useRef<{ clientX: number; clientY: number } | null>(null);
  const [trimStroke] = useState(() => new DragTrimStroke());
  const trimSwipePoints = useRef<[number, number][]>([]);
  const pointerFrame = () => {
    const cam = camera.current, rect = canvas.current!.getBoundingClientRect();
    return [...cam.target, cam.distance, cam.yaw, cam.pitch, cam.fovY, cam.ortho,
      cam.aspect, rect.left, rect.top, rect.width, rect.height].join(':');
  };
  const trimOwner = (event?: { shiftKey: boolean; altKey: boolean }): DragTrimOwner | null => {
    const { sketch, dragTrim, pathGap } = propsRef.current;
    return !event?.shiftKey && !event?.altKey && sketch?.tool === 'trim' && dragTrim && !pathGap?.read(sketch)
      ? { sketch, doc: dragTrim.doc, scope: dragTrim.scope } : null;
  };
  const cancelDragTrim = (pointer?: number) => {
    if (!trimStroke.cancel(pointer)) return false;
    sketchDraft.current.trim = null;
    requestRef.current();
    return true;
  };
  const trimRail = (left: number, top: number) => {
    const rail = canvas.current?.closest('.studio')?.querySelector('nav.toolbar');
    const rect = rail?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left - left, right: rect.right - left, top: rect.top - top, bottom: rect.bottom - top }
      : undefined;
  };
  const livePolygonMiddle = useRef(false);
  const twoPointHover = useRef<{ points: readonly SnapPoint[]; hit: SnapPoint | null } | null>(null);
  const alignmentRegistry = useRef(createAlignmentReferenceRegistry());
  const modelSnapCache = useRef<ModelSketchSnaps | null>(null);
  const placedSnapCache = useRef<{ sources: readonly PlacedSketchSnapSource[]; plane: SketchState['plane']; points: PlacedBoxSnapPoint[] } | null>(null);
  const { bodies: snapBodies, hiddenBodies: rawSnapHidden, nonPickableBodies: snapNonPickable } = propsRef.current;
  const snapHidden = snapNonPickable ?? rawSnapHidden;
  const snapPlaneKey = sketch ? JSON.stringify(sketch.plane) : null;
  const alignmentGuidesEnabled = propsRef.current.sketchAlignmentGuides !== false;
  const { crossingBodies, objectKinds, placed } = propsRef.current.sketchSnaps ?? {};
  const placedSources = placed?.current() ? placed.sources : undefined;
  const extensionDraft = propsRef.current.sketchSnaps?.extension.read(sketch);
  const chordActive = !!propsRef.current.circleChord?.read(sketch);
  const clearSketchSnap = useCallback(() => {
    const draft = sketchDraft.current;
    if (!draft.snap && !draft.alignment) return;
    draft.snap = null;
    draft.alignment = null;
    draft.cursor = null;
    draft.extension = false;
    livePolygonMiddle.current = false;
    propsRef.current.onCursor(null);
    requestRef.current();
  }, [propsRef, requestRef]);
  useLayoutEffect(() => {
    alignmentRegistry.current.clear();
  }, [snapPlaneKey, alignmentGuidesEnabled]);
  useLayoutEffect(clearSketchSnap, [clearSketchSnap, snapPlaneKey, sketch?.plane, sketch?.done, sketch?.hideConstruction, sketch?.tool, extensionDraft, alignmentGuidesEnabled]);
  useLayoutEffect(() => {
    if (chordActive && sketchDraft.current.snap?.kind === 'crossing') clearSketchSnap();
  }, [chordActive, clearSketchSnap]);
  useLayoutEffect(() => {
    const snap = sketchDraft.current.snap;
    if (!livePolygonMiddle.current || !snap) return;
    const shape = sketch?.shape;
    // A pointer move can update a pending arc and leave earlier segments intact.
    // Keep the cue only while its point is still a midpoint of the live chain.
    if (shape?.kind === 'polygon' && shapeSnaps(shape).some(point =>
      point.kind === 'mid' && point.at[0] === snap.at[0] && point.at[1] === snap.at[1])) return;
    clearSketchSnap();
  }, [sketch?.shape, clearSketchSnap]);
  useLayoutEffect(() => {
    const cached = modelSnapCache.current;
    if (!cached || currentModelSketchSnaps(cached, snapBodies, snapHidden, snapPlaneKey, crossingBodies)) return;
    modelSnapCache.current = null;
    const snap = sketchDraft.current.snap;
    if (snap && (cached.points.includes(snap) || cached.crossings.includes(snap))) clearSketchSnap();
  }, [snapBodies, snapHidden, snapPlaneKey, crossingBodies, clearSketchSnap]);
  useLayoutEffect(() => {
    const cached = placedSnapCache.current;
    if (!cached || (cached.sources === placedSources && cached.plane === sketch?.plane)) return;
    placedSnapCache.current = null;
    const snap = sketchDraft.current.snap;
    if (snap && cached.points.some(point => point === snap)) clearSketchSnap();
  }, [placedSources, sketch?.plane, clearSketchSnap]);
  const currentPlacedPoints = (sketch: SketchState): readonly PlacedBoxSnapPoint[] => {
    const input = propsRef.current.sketchSnaps?.placed;
    if (sketch.tool !== 'rectangle' || !input?.current()) return [];
    const { sources } = input, { plane } = sketch, cached = placedSnapCache.current;
    if (cached?.sources === sources && cached.plane === plane) return cached.points;
    const points = sources.flatMap(({ instance, body }) => placedBoxSnapPoints(instance, body, plane));
    placedSnapCache.current = { sources, plane, points };
    return points;
  };
  /** The sketch point for the pointer: an eligible object snap within 8 px, then H/V alignment guides, then grid fallback. */
  const sketchSnap = (
    x: number,
    y: number,
    w: number,
    h: number,
    sk: SketchState,
    p: [number, number],
    options?: { bypassAlignment?: boolean },
  ): { at: [number, number]; snap: SnapPoint | null; alignment?: SketchAlignmentResult | null; liveMiddle?: boolean; extension?: boolean; terminal?: boolean } => {
    const { bodies, hiddenBodies, nonPickableBodies, sketchSnaps, circleChord } = propsRef.current;
    const model = modelSnapCache.current = modelSketchSnaps(modelSnapCache.current, bodies, nonPickableBodies ?? hiddenBodies, sk.plane, sketchSnaps?.crossingBodies);
    const live = liveShape.current;
    const livePoints = live ? shapeSnaps(live, drafting.current) : [];
    const guide = sketchSnaps?.extension.read(sk);
    const circleRadiusOrChord = sk.tool === 'circle' && (drafting.current || circleChord?.read(sk));
    const arcBend = sk.tool === 'arc' && live?.kind === 'polygon' && live.pending;
    const centreArcSize = sk.tool === 'carc' && carc.current !== null;
    const crossings = guide || circleRadiusOrChord || arcBend || centreArcSize ? [] : model.crossings;
    const placed = guide ? [] : currentPlacedPoints(sk);
    const done = (sk.done ?? []).filter(shape => !(sk.hideConstruction && shape.construction));
    const exactEnds = new Set<SnapPoint>();
    const draftPoints = done.flatMap(shape => {
      const snaps = shapeSnaps(shape);
      if (sk.tool === 'polygon' && shape.kind === 'polygon' && !shape.closed && !shape.pending
        && !shape.construction && shape.points.length === 2 && shape.bulges?.[0]) {
        for (const point of snaps) if (point.kind === 'end') exactEnds.add(point);
      }
      return snaps;
    });
    const points: SnapPoint[] = [{ at: [0, 0], kind: 'origin' }, ...model.points, ...draftPoints, ...livePoints, ...crossings, ...placed];
    const project = (q: [number, number]): [number, number] => { const v = camera.current.project(toWorld(sk.plane, q), w, h); return [v[0], v[1]]; };
    let candidates = guide ? points : enabledObjectSnaps(points, sketchSnaps?.objectKinds);
    if (sk.tool === 'circle' && drafting.current && live?.kind === 'circle') {
      candidates = candidates.filter(point => {
        const radius = circleRadiusAt(live.c, authoredSnapPoint(point.at), true);
        const startX = live.c[0] + radius;
        return radius <= CadPartLimits.length && Math.abs(startX) <= ExtrudedProfileLimits.coordinateMM
          && startX - live.c[0] >= ExtrudedProfileLimits.minimumRadiusMM;
      });
    }
    if (sk.tool === 'slot' && slotStage.current === 2 && live?.kind === 'slot') {
      const [ax, ay] = live.a, dx = live.b[0] - ax, dy = live.b[1] - ay;
      const lengthSquared = dx * dx + dy * dy;
      candidates = candidates.filter(point => {
        const at = authoredSnapPoint(point.at);
        const along = (at[0] - ax) * dx + (at[1] - ay) * dy;
        if (along < 0 || along > lengthSquared) return false;
        const radius = slotRadiusAt(live.a, live.b, at, true);
        const { coordinateMM, minimumRadiusMM, minimumLengthMM } = ExtrudedProfileLimits;
        if (!(radius >= minimumRadiusMM)) return false;
        const segments = slotSegments(live.a, live.b, radius);
        return segments.every((segment, index) => {
          const [x, y] = segment.start;
          const end = segments[(index + 1) % segments.length].start;
          if (Math.abs(x) > coordinateMM || Math.abs(y) > coordinateMM) return false;
          return segment.kind === 'arc'
            ? Math.hypot(x - segment.center[0], y - segment.center[1]) >= minimumRadiusMM
            : Math.hypot(x - end[0], y - end[1]) >= minimumLengthMM;
        });
      });
    }
    const ordinary = nearestSnap(candidates, project, [x, y]);
    const extensionPoint = !ordinary && guide?.stage === 'guide' ? arcExtensionPoint(guide.arc, p) : null;
    const extension = extensionPoint && nearestSnap([{ at: extensionPoint, kind: 'calculated' }], project, [x, y]);
    const hit = ordinary ?? extension;

    if (propsRef.current.sketchAlignmentGuides !== false && !guide) {
      const placedAlignmentPoints = placed.filter(point => point.kind === 'end' || point.kind === 'mid');
      const anchors = collectSketchAlignmentAnchors({
        sketch: sk,
        liveShape: live,
        drafting: drafting.current,
        modelPoints: model.points,
        placedPoints: placedAlignmentPoints,
        bezierPoles: sk.tool === 'bezier' ? bezierDraft.current.poles : undefined,
        ellipseDraft: sk.tool === 'ellipse' ? ellipseDraft.current : undefined,
        centreArcDraft: sk.tool === 'carc' ? carc.current : undefined,
        splineFitPoints: sk.tool === 'spline' ? splineFit.current : undefined,
        parameters: propsRef.current.sketchParameters,
        objectKinds: sketchSnaps?.objectKinds,
      });
      alignmentRegistry.current.prune(anchors);
      if (ordinary && (ordinary.kind === 'end' || ordinary.kind === 'mid' || ordinary.kind === 'centre' || ordinary.kind === 'origin')) {
        alignmentRegistry.current.register({ at: ordinary.at, kind: ordinary.kind });
      } else {
        alignmentRegistry.current.registerNear(anchors, project, [x, y], 8);
      }

      const alignmentAllowed = !options?.bypassAlignment && !arcBend && !(sk.tool === 'slot' && slotStage.current === 2);
      if (!hit && alignmentAllowed) {
        let alignment = inferSketchAlignment({
          cursorPlane: p,
          pointerScreen: [x, y],
          anchors,
          registeredRanks: alignmentRegistry.current.registeredRanks(),
          project,
          snapCoord: snap,
          viewportBounds: { width: w, height: h },
        });
        if (alignment && sk.tool === 'circle' && drafting.current && live?.kind === 'circle') {
          const radius = circleRadiusAt(live.c, alignment.point, true);
          const startX = live.c[0] + radius;
          if (!(radius <= CadPartLimits.length && Math.abs(startX) <= ExtrudedProfileLimits.coordinateMM
            && startX - live.c[0] >= ExtrudedProfileLimits.minimumRadiusMM)) {
            alignment = null;
          }
        }
        if (alignment) {
          return { at: alignment.point, snap: null, alignment };
        }
      }
    }

    return hit ? {
      at: exactEnds.has(hit) ? hit.at : authoredSnapPoint(hit.at),
      snap: hit, alignment: null, liveMiddle: live?.kind === 'polygon' && hit.kind === 'mid' && livePoints.includes(hit), extension: !!extension,
      terminal: guide?.stage === 'end' && uniqueArcTerminal(guide.arc.end, ordinary, points, project, [x, y]),
    } : { at: [snap(p[0]), snap(p[1])], snap: null, alignment: null };
  };
  /** Plane coordinates of the sketch → canvas pixels. */
  const sketchProject = (plane: SketchPlane) => { const w = canvas.current!.clientWidth, h = canvas.current!.clientHeight; return (u: number, v: number) => camera.current.project(toWorld(plane, [u, v]), w, h); };
  const sketchHit = (sketch: SketchState, shape: SketchShape | null, x: number, y: number) => {
    const view = canvas.current!;
    const scale = orthographicSketchScale(camera.current, view.clientWidth, view.clientHeight);
    return pickSketchViewport(sketch, shape, sketchProject(sketch.plane), x, y, scale);
  };
  const pathGapAt = (draft: PathGapDraft, sk: SketchState, point: [number, number], x: number, y: number) => {
    const plan = planPathGap(draft.source, point, Number(draft.length));
    if (!plan) return null;
    const [px, py] = sketchProject(sk.plane)(...plan.hit);
    return Math.hypot(px - x, py - y) < 8 ? plan : null;
  };
  const referenceSnap = (points: readonly SnapPoint[], plane: SketchPlane, x: number, y: number) => {
    const project = sketchProject(plane);
    return nearestSnap(points, ([u, v]) => { const [sx, sy] = project(u, v); return [sx, sy]; }, [x, y]);
  };
  const updateOrStartRectanglePreview = (targetPoint: [number, number]) => {
    const pending = rectPendingAnchor.current;
    if (pending) {
      const next = pending.center
        ? computeCenterRectangleFromAnchor(pending.at, targetPoint)
        : { a: pending.at, b: targetPoint };
      if (Math.abs(next.b[0] - next.a[0]) >= 1e-4 && Math.abs(next.b[1] - next.a[1]) >= 1e-4) {
        rectPendingAnchor.current = null;
        emit({ kind: 'rectangle', a: next.a, b: next.b }, true, 'rectangle-start');
      }
      return;
    }
    const cur = liveShape.current;
    if (cur?.kind === 'rectangle') {
      if (rectCenterAnchor.current) {
        const centered = computeCenterRectangleFromAnchor(rectCenterAnchor.current, targetPoint);
        emit({ ...cur, a: centered.a, b: centered.b }, false, 'rectangle-preview');
      } else if (cur.b[0] !== targetPoint[0] || cur.b[1] !== targetPoint[1]) {
        emit({ ...cur, b: targetPoint }, false, 'rectangle-preview');
      }
    }
  };
  const startSketchPrimitiveAt = (owner: SketchState, at: [number, number]) => {
    if (propsRef.current.sketch !== owner || drafting.current) return false;
    const { tool } = owner;
    if (tool === 'polygon') {
      if (liveShape.current) return false;
      emit({ kind: 'polygon', points: [at], closed: false, bulges: [0], pending: false }, true, 'line-point');
      request();
      return true;
    }
    if (tool === 'ellipse') {
      if (ellipseDraft.current) return false;
      ellipseDraft.current = ellipseClick(null, at).draft;
      request();
      return true;
    }
    if (tool !== 'rectangle' && tool !== 'circle' && tool !== 'slot') return false;
    drafting.current = true;
    if (tool === 'circle') {
      clearSketchSnap();
      const initR = Math.max(0.01, Math.min(1, effectiveSnapStep(owner.plane) || 0.01));
      emit({ kind: 'circle', c: at, r: initR }, true, 'circle-start');
    } else if (tool === 'slot') {
      slotStage.current = 1;
      slotPendingAnchor.current = [at[0], at[1]];
    } else {
      const isCenter = Boolean(propsRef.current.canvasVectorNetwork?.centerRectangleMode);
      rectCenterAnchor.current = isCenter ? [at[0], at[1]] : null;
      rectPendingAnchor.current = { at: [at[0], at[1]], center: isCenter };
    }
    request();
    return true;
  };
  /** The trim tool's reach: 8 pixels on the sketch plane, in mm. */
  const trimReach = (x: number, y: number, w: number, h: number, sk: SketchState) => { const a = sketchPoint(x, y, w, h, sk.plane), b = sketchPoint(x + 8, y, w, h, sk.plane); return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 1; };
  const cancelGizmo = (reason: GizmoCancelReason, pointerId?: number) => {
    const d = drag.current;
    if (d.mode !== 'gizmo' || (pointerId !== undefined && d.pointerId !== pointerId)) return;
    drag.current = { mode: null, x: 0, y: 0, moved: true };
    setGizmoInteracting?.(false);
    if (d.pointerId !== undefined && canvas.current?.hasPointerCapture(d.pointerId)) canvas.current.releasePointerCapture(d.pointerId);
    requestRef.current();
    d.scalarDraft?.cancel();
    d.handleCancelFn?.();
    if (d.pointerId !== undefined) d.gizmo?.onCancel?.(d.pointerId, reason);
  };
  const checkWorldAngleSource = () => {
    const d = drag.current;
    if (d.worldAngleDrag && d.hit?.kind === 'handle'
      && !ownsWorldAngleDrag(d.worldAngleDrag, propsRef.current.handles?.[d.hit.index])) cancelGizmo('session-change');
  };
  const splineCancelRef = useRef<() => void>(() => undefined);
  const pointCancelRef = useRef<() => void>(() => undefined);
  const listenForSketchKeys = () => {
    // (Capture phase: the drag's Escape is not also the app's.)
    // The pointer owns the gesture from the press. Escape cancels it without leaving the sketch.
    let trimEscaped = false, gizmoEscaped = false, pointEscaped = false;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) pointEscaped = pointPress.current !== null;
      if (pointPress.current || (e.key === 'Escape' && pointEscaped)) {
        if (e.key === 'Escape') pointCancelRef.current();
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        if (!e.repeat) {
          gizmoEscaped = drag.current.mode === 'gizmo' && (drag.current.gizmo?.cancelOnEscape === true || !!drag.current.worldAngleDrag);
          if (gizmoEscaped) cancelGizmo('escape');
        }
        if (gizmoEscaped) { e.stopImmediatePropagation(); e.preventDefault(); return; }
        selectBandRail(null);
        if (!e.repeat) trimEscaped = cancelDragTrim();
        if (trimEscaped) { e.stopImmediatePropagation(); e.preventDefault(); return; }
        if (direct3dPullOutRef.current) { clearDirect3dPullOut(); requestRef.current(); e.stopImmediatePropagation(); e.preventDefault(); return; }
        if (dimPullOutRef.current) { clearDimPullOut(); clearCrossDim(); requestRef.current(); e.stopImmediatePropagation(); e.preventDefault(); return; }
        if (crossDimFirstAnchor.current) { clearCrossDim(); requestRef.current(); e.stopImmediatePropagation(); e.preventDefault(); return; }
      }
      if (drag.current.mode !== 'spline' && !drag.current.splineArm) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === 'Escape') splineCancelRef.current();
    };
    // An Ellipse draft's or pending 1st-click Rectangle anchor's Escape drops the draft only (not the whole sketch).
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (ellipseDraft.current) {
        e.stopImmediatePropagation(); e.preventDefault(); ellipseDraft.current = null; requestRef.current(); return;
      }
      if (carc.current) {
        if (hasActivePrecisionInput(precisionDraft.current)) return;
        e.stopImmediatePropagation(); e.preventDefault();
        carc.current = null;
        sketchDraft.current.cursor = null;
        sketchDraft.current.alignment = null;
        clearPrecisionDraft();
        requestRef.current();
        return;
      }
      if (slotPendingAnchor.current) {
        if (hasActivePrecisionInput(precisionDraft.current)) return;
        e.stopImmediatePropagation(); e.preventDefault();
        slotPendingAnchor.current = null; slotStage.current = 0; drafting.current = false;
        sketchDraft.current.alignment = null;
        clearPrecisionDraft(); requestRef.current();
        return;
      }
      if (rectPendingAnchor.current) {
        if (hasActivePrecisionInput(precisionDraft.current)) return;
        e.stopImmediatePropagation(); e.preventDefault();
        rectPendingAnchor.current = null; rectCenterAnchor.current = null; drafting.current = false;
        clearPrecisionDraft(); requestRef.current();
      }
    };
    const blur = () => {
      cancelDragTrim(); pointCancelRef.current();
      if (direct3dPullOutRef.current) { clearDirect3dPullOut(); requestRef.current(); }
      if (drag.current.worldAngleDrag) cancelGizmo('session-change');
    };
    const visibility = () => { if (document.hidden) blur(); };
    window.addEventListener('keydown', key, true); window.addEventListener('keydown', esc, true);
    window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', key, true); window.removeEventListener('keydown', esc, true);
      window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility);
    };
  };

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width, h: rect.height };
  };
  const planePoint = (x: number, y: number, w: number, h: number, z: number): Vec3 | null => {
    const { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    if (Math.abs(dir[2]) < 1e-6) return null;
    const t = (z - origin[2]) / dir[2]; if (t < 0) return null;
    return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, z];
  };
  /**
   * The edge or else the face under a pixel. Over a face an edge must be within 4 px (a thin face such as
   * a plate's side stays pickable); elsewhere within 6 px.
   */
  const pickAt = (r: ViewRenderer, x: number, y: number, face?: FaceRef | null): { face: FaceRef | null; edge: EdgeRef | null; front?: { face: FaceRef | null; edge: EdgeRef | null } } => {
    syncDisplayedBodies(r);
    const view = viewState(), cameraNow = camera.current;
    const under = face === undefined ? r.pickFace(x, y, cameraNow, view) : face;
    const filter = propsRef.current.sectionVertexPicking ? 'all' : propsRef.current.pickFilter ?? 'all';
    if (filter === 'face' || filter === 'body') return { face: under, edge: null };
    const radius = edgePickRadius(filter, !!under, !!propsRef.current.edgePickPriority);
    const edge = r.pickEdge(x, y, cameraNow, view, radius);
    if (filter === 'edge') return { face: edge ? null : (propsRef.current.edgePickPriority ? under : null), edge };
    if (!edge) return { face: under, edge: null };
    // The front face owns its corners when the closest edge belongs to a different body.
    if (under && under.body !== edge.body) return { face: null, edge, front: { face: under, edge: null } };
    if (showsRearEdges(r.getDisplayModeStatus?.().effective ?? view.displayMode ?? 'shaded-with-edges')) {
      // Preserve the shaded edge hit for vertex provenance in the through-line modes.
      const frontEdge = r.pickEdge(x, y, cameraNow, view, radius, true);
      return { face: null, edge, front: { face: frontEdge ? null : under, edge: frontEdge } };
    }
    return { face: null, edge };
  };
  /** The sketch plane's coordinates under a pixel. */
  const sketchPoint = (x: number, y: number, w: number, h: number, plane: SketchPlane): [number, number] | null => {
    const { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    return rayOnPlane(plane, origin, dir);
  };
  const showSketchSnap = (sk: SketchState, target: ReturnType<typeof sketchSnap> | null, point: [number, number] | null) => {
    const draft = sketchDraft.current;
    draft.cursor = target?.at ?? (point ? [snap(point[0]), snap(point[1])] : null);
    draft.snap = target?.snap ?? null;
    draft.alignment = target?.alignment ?? null;
    draft.extension = !!target?.extension;
    livePolygonMiddle.current = !!target?.liveMiddle;
    propsRef.current.onCursor(draft.cursor ? toWorld(sk.plane, draft.cursor) : null);
  };
  const previousAlignmentGuides = useRef(alignmentGuidesEnabled);
  useLayoutEffect(() => {
    const previous = previousAlignmentGuides.current;
    previousAlignmentGuides.current = alignmentGuidesEnabled;
    if (previous === alignmentGuidesEnabled) return;
    const pointer = sketchHoverPointer.current;
    if (!alignmentGuidesEnabled || !pointer || !sketch || extensionDraft || chordActive
      || picking(sketch) || cutting(sketch) || banding(sketch) || drag.current.mode
      || propsRef.current.sketchSnaps?.twoPoint.read()
      || document.elementFromPoint(pointer.clientX, pointer.clientY) !== canvas.current) {
      clearSketchSnap();
      return;
    }
    const { x, y, w, h } = local(pointer);
    const point = sketchPoint(x, y, w, h, sketch.plane);
    if (!point) { clearSketchSnap(); return; }
    const target = sketchSnap(x, y, w, h, sketch, point);
    showSketchSnap(sketch, target, point);
    if (sketch.tool === 'rectangle' && drafting.current) updateOrStartRectanglePreview(target.at);
    requestRef.current();
  }, [alignmentGuidesEnabled, sketch, extensionDraft, chordActive, canvas, clearSketchSnap, propsRef, requestRef]);
  useEffect(() => {
    if (!sketch) return;
    const onAltKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Alt') return;
      const sk = propsRef.current.sketch;
      const pointer = sketchHoverPointer.current;
      if (!sk || !pointer || drag.current.mode || pointPress.current || picking(sk) || cutting(sk) || banding(sk)
        || propsRef.current.sketchSnaps?.twoPoint.read() || propsRef.current.sketchSnaps?.extension.read(sk)
        || propsRef.current.circleChord?.read(sk)
        || document.elementFromPoint(pointer.clientX, pointer.clientY) !== canvas.current) return;
      const { x, y, w, h } = local(pointer);
      const point = sketchPoint(x, y, w, h, sk.plane);
      if (!point) return;
      const target = sketchSnap(x, y, w, h, sk, point, { bypassAlignment: event.type === 'keydown' });
      showSketchSnap(sk, target, point);
      const shape = liveShape.current;
      if (target.at) {
        if (sk.tool === 'rectangle' && drafting.current) updateOrStartRectanglePreview(target.at);
        else if (shape?.kind === 'circle' && drafting.current) emit({ ...shape, r: circleRadiusAt(shape.c, target.at, !!(target.snap || target.alignment), effectiveSnapStep(sk.plane)) }, false, 'circle-preview');
      }
      requestRef.current();
    };
    window.addEventListener('keydown', onAltKey);
    window.addEventListener('keyup', onAltKey);
    return () => {
      window.removeEventListener('keydown', onAltKey);
      window.removeEventListener('keyup', onAltKey);
    };
  }, [Boolean(sketch), canvas, propsRef, requestRef]);
  useEffect(() => {
    if (!sketch || sketch.tool !== 'dimension') {
      clearCrossDim();
    }
  }, [clearCrossDim, sketch]);

  // Precision numeric/expression input while drawing in 2D Sketch (#201):
  // Digits/formulas lock the active dimension, Tab cycles fields (length<->angle, width<->height),
  // Enter commits driving dimensions, Esc unlocks/returns to free drawing.
  useEffect(() => {
    if (!sketch) {
      clearPrecisionDraft();
      return;
    }
    const onPrecisionKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const targetEl = event.target as HTMLElement | null;
      if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA' || targetEl.tagName === 'SELECT' || targetEl.isContentEditable)) {
        return;
      }
      const sk = propsRef.current.sketch;
      const mode = activePrecisionMode(sk);
      if (!sk || !mode) return;
      const current = precisionDraft.current && precisionDraft.current.mode === mode
        ? precisionDraft.current
        : createPrecisionDrawState(mode);
      const params = propsRef.current.sketchParameters ?? {};
      const step = applyPrecisionKey(current, event.key, event.code, params, event.shiftKey);
      if (!step.handled) return;
      event.preventDefault();
      event.stopImmediatePropagation();

      const fallbackCursor: [number, number] = rawSketchCursor.current ?? sketchDraft.current.cursor ?? [0, 0];
      if (step.action === 'cancel') {
        clearPrecisionDraft();
        sketchDraft.current.cursor = fallbackCursor;
        requestRef.current();
        return;
      }

      if (step.action === 'update') {
        precisionDraft.current = step.state;
        applyPrecisionLivePreview(sk, fallbackCursor);
        requestRef.current();
        return;
      }

      if (step.action === 'commit') {
        const committedState = step.state;
        const s = liveShape.current;
        if (mode === 'line' && s?.kind === 'polygon' && !s.closed && s.points.length >= 1) {
          const origin = s.points[s.points.length - 1];
          const constrained = constrainPointByPrecisionLine(origin, fallbackCursor, committedState);
          const nextPoly = applyPrecisionCommitToLinePolygon(s, origin, constrained.point, committedState);
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          sketchDraft.current.cursor = constrained.point;
          emit(nextPoly, false, 'line-point');
          requestRef.current();
          return;
        }
        if (mode === 'rectangle' && drafting.current && (rectPendingAnchor.current || s?.kind === 'rectangle')) {
          const wasPending = Boolean(rectPendingAnchor.current);
          const centerAnchor = rectCenterAnchor.current;
          const baseRect: Extract<SketchShape, { kind: 'rectangle' }> = s?.kind === 'rectangle' && !wasPending
            ? s
            : { kind: 'rectangle', a: rectPendingAnchor.current!.at, b: rectPendingAnchor.current!.at };
          const rawNextRect = applyPrecisionCommitToRectangle(
            centerAnchor ? { ...baseRect, a: centerAnchor } : baseRect,
            fallbackCursor,
            committedState,
          );
          const nextRect = centerAnchor
            ? (() => {
                const centered = computeCenterRectangleFromAnchor(centerAnchor, fallbackCursor, {
                  width: Math.abs(rawNextRect.b[0] - centerAnchor[0]),
                  height: Math.abs(rawNextRect.b[1] - centerAnchor[1]),
                });
                return { ...rawNextRect, a: centered.a, b: centered.b };
              })()
            : rawNextRect;
          drafting.current = false;
          rectPendingAnchor.current = null;
          rectCenterAnchor.current = null;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          if (Math.abs(nextRect.b[0] - nextRect.a[0]) < 1e-4 || Math.abs(nextRect.b[1] - nextRect.a[1]) < 1e-4) {
            if (!wasPending) emit(null, false, 'placement-cancel');
            propsRef.current.onDegenerateSketchAttempt?.('rectangle');
          } else {
            if (wasPending) emit(nextRect, true, 'rectangle-start');
            emit(nextRect, false, 'rectangle-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('rectangle-finish', event.shiftKey);
          }
          requestRef.current();
          return;
        }
        if (mode === 'circle' && s?.kind === 'circle' && drafting.current) {
          const nextCircle = applyPrecisionCommitToCircle(s, fallbackCursor, committedState);
          drafting.current = false;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          emit(nextCircle, false, 'circle-finish');
          propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('circle-finish', event.shiftKey);
          requestRef.current();
          return;
        }
        if (mode === 'slot-length' && s?.kind === 'slot' && drafting.current) {
          const nextSlot = applyPrecisionCommitToSlot(s, 1, fallbackCursor, committedState);
          slotStage.current = 2;
          clearPrecisionDraft();
          clearSketchSnap();
          sketchDraft.current.cursor = nextSlot.b;
          emit(nextSlot, false, 'slot-preview');
          requestRef.current();
          return;
        }
        if (mode === 'slot-width' && s?.kind === 'slot' && drafting.current) {
          const nextSlot = applyPrecisionCommitToSlot(s, 2, fallbackCursor, committedState);
          drafting.current = false;
          slotStage.current = 0;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          emit(nextSlot, false, 'slot-finish');
          propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('slot-finish', event.shiftKey);
          requestRef.current();
          return;
        }
        if (mode === 'arc-radius' && carc.current && !carc.current.a) {
          const d = carc.current;
          const constrained = constrainCentreArcByPrecision(d.c, undefined, 0, fallbackCursor, committedState);
          carc.current = {
            ...d,
            a: constrained.startPoint,
            last: Math.atan2(constrained.startPoint[1] - d.c[1], constrained.startPoint[0] - d.c[0]),
            sweep: 0,
            cursor: constrained.startPoint,
          };
          clearPrecisionDraft();
          requestRef.current();
          return;
        }
        if (mode === 'arc-sweep' && carc.current?.a) {
          const d = carc.current;
          const arcStart = d.a!;
          const constrained = constrainCentreArcByPrecision(d.c, arcStart, d.sweep || 1, fallbackCursor, committedState);
          const sw = Math.abs(constrained.sweepRad);
          if (sw > 1e-3 && sw < 2 * Math.PI - 1e-3) {
            const bulge = Math.tan(constrained.sweepRad / 4);
            const storedBulge = sw === Math.PI / 2 ? bulge : Math.round(bulge * 1e9) / 1e9;
            carc.current = null;
            sketchDraft.current.alignment = null;
            clearPrecisionDraft();
            emit({
              kind: 'polygon',
              points: [arcStart, constrained.endPoint],
              bulges: [storedBulge, 0],
              closed: false,
              radii: { 0: constrained.radius },
              dimHints: { arcTool: 'carc' },
            }, true, 'centre-arc-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('centre-arc-finish', event.shiftKey);
            requestRef.current();
          }
          return;
        }
      }
    };
    window.addEventListener('keydown', onPrecisionKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onPrecisionKeyDown, true);
    };
  }, [Boolean(sketch), clearPrecisionDraft, propsRef, requestRef]);
  const previousObjectKinds = useRef(objectKinds);
  useLayoutEffect(() => {
    const previous = previousObjectKinds.current;
    previousObjectKinds.current = objectKinds;
    if (previous === objectKinds) return;
    const pointer = sketchHoverPointer.current;
    if (previous?.has('crossing') === objectKinds?.has('crossing') || !pointer || !sketch || extensionDraft || chordActive
      || !crossingBodies || picking(sketch) || cutting(sketch) || banding(sketch) || drag.current.mode
      || propsRef.current.sketchSnaps?.twoPoint.read()
      || document.elementFromPoint(pointer.clientX, pointer.clientY) !== canvas.current) {
      clearSketchSnap();
      return;
    }
    const { x, y, w, h } = local(pointer);
    const point = sketchPoint(x, y, w, h, sketch.plane);
    if (!point) { clearSketchSnap(); return; }
    const target = sketchSnap(x, y, w, h, sketch, point);
    showSketchSnap(sketch, target, point);
    if (sketch.tool === 'rectangle' && drafting.current) updateOrStartRectanglePreview(target.at);
    requestRef.current();
  }, [objectKinds, sketch, extensionDraft, chordActive, crossingBodies, canvas, clearSketchSnap, propsRef, requestRef]);
  const surfacePoint = (x: number, y: number, w: number, h: number, face: FaceRef | null): Vec3 | null => {
    if (!face) return null;
    const f = propsRef.current.bodies[face.body]?.mesh.faces[face.face]; if (!f || f.kind !== 'plane') return null;
    const { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    const denom = f.normal[0] * dir[0] + f.normal[1] * dir[1] + f.normal[2] * dir[2]; if (Math.abs(denom) < 1e-9) return null;
    const t = ((f.centroid[0] - origin[0]) * f.normal[0] + (f.centroid[1] - origin[1]) * f.normal[1] + (f.centroid[2] - origin[2]) * f.normal[2]) / denom;
    return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
  };

  const excludedBodies = () => propsRef.current.nonPickableBodies ?? propsRef.current.hiddenBodies;
  const lastPointerRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const cursorInstanceCandidates = (): HiddenCursorCandidateInstance[] => {
    const p = propsRef.current;
    const byId = new Map<string, HiddenCursorCandidateInstance>();
    for (const item of rendererInstances.current?.instances ?? []) byId.set(item.id, item);
    for (const item of p.hiddenCursorInstances ?? []) {
      if (!byId.has(item.id)) byId.set(item.id, item);
      else if (item.name && !byId.get(item.id)!.name) byId.set(item.id, { ...byId.get(item.id)!, name: item.name, hidden: item.hidden, ghost: item.ghost });
    }
    return [...byId.values()];
  };

  const findHiddenAt = (x: number, y: number, w: number, h: number): HiddenCursorHit | null => {
    const c = canvas.current;
    if (!c || w <= 0 || h <= 0) return null;
    const p = propsRef.current;
    const cam = camera.current;
    cam.aspect = w / Math.max(1, h);
    const { origin, dir } = cam.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    const view = viewState();
    return findHiddenOrGhostUnderCursor({
      rayOrigin: origin,
      rayDir: dir,
      bodies: bodiesForMeshPicking(),
      hiddenBodies: p.hiddenBodies,
      docGhostBodies: p.docGhostBodies,
      bodyOffsets: view.offsets,
      bodyTransforms: view.transforms,
      instances: cursorInstanceCandidates(),
      instanceTransforms: p.instanceTransforms,
    });
  };

  const collectSelectOtherNow = (x: number, y: number, w: number, h: number): SelectOtherCandidate[] => {
    const c = canvas.current;
    if (!c || w <= 0 || h <= 0) return [];
    const p = propsRef.current;
    const cam = camera.current;
    cam.aspect = w / Math.max(1, h);
    const { origin, dir } = cam.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    const view = viewState();
    return collectSelectOtherCandidates({
      rayOrigin: origin,
      rayDir: dir,
      cursorX: x,
      cursorY: y,
      width: w,
      height: h,
      project: q => cam.project(q, w, h),
      bodies: bodiesForMeshPicking(),
      pickFilter: p.sectionVertexPicking ? 'all' : p.pickFilter ?? 'all',
      hiddenBodies: p.hiddenBodies,
      docGhostBodies: p.docGhostBodies,
      bodyOffsets: view.offsets,
      bodyTransforms: view.transforms,
      bodyNames: p.bodyNames,
      instances: cursorInstanceCandidates(),
      instanceTransforms: p.instanceTransforms,
    });
  };

  /** The view as a tool sees it (G17). */
  const toolView = (): ToolView => {
    const c = canvas.current!, w = Math.max(1, c.clientWidth), h = Math.max(1, c.clientHeight), cam = camera.current;
    cam.aspect = w / h;
    const skipBodies = excludedBodies();
    return {
      w, h, camera: cam, project: p => cam.project(p, w, h), ray: (x, y) => cam.ray((x / w) * 2 - 1, 1 - (y / h) * 2), request,
      vertices: () => {
        const out: Vec3[] = [];
        propsRef.current.bodies.forEach((b, i) => {
          if (skipBodies?.has(i)) return;
          for (const e of b.mesh.edges) {
            if (e.a) out.push(e.a as Vec3);
            if (e.b) out.push(e.b as Vec3);
          }
        });
        return out;
      },
      edgeMidpoints: () => {
        const out: Vec3[] = [];
        propsRef.current.bodies.forEach((b, i) => {
          if (skipBodies?.has(i)) return;
          for (const e of b.mesh.edges) {
            const pts = (e as { points?: readonly Vec3[] }).points;
            if (pts && pts.length >= 3) {
              const m = pts[Math.floor(pts.length / 2)];
              if (m) {
                out.push([m[0], m[1], m[2]]);
                continue;
              }
            }
            if (e.a && e.b) {
              const d = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]);
              if (d > 1e-4) {
                out.push([(e.a[0] + e.b[0]) * 0.5, (e.a[1] + e.b[1]) * 0.5, (e.a[2] + e.b[2]) * 0.5]);
              }
            }
          }
        });
        return out;
      },
      scanPointAt: (x, y, px = 10) => findScanPoint(x, y, w, h, px)?.at ?? null,
      surfacePointAt: (x, y) => {
        const { origin: o, dir: d } = cam.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
        let bestPt: Vec3 | null = null, bestN: Vec3 = [0, 0, 1], tBest = Infinity;
        bodiesForMeshPicking().forEach((b, bi) => {
          if (skipBodies?.has(bi)) return;
          const { min, max } = b.mesh.bounds; let t0 = 0, t1 = tBest;
          for (let k = 0; k < 3; k++) {
            if (Math.abs(d[k]) < 1e-12) { if (o[k] < min[k] || o[k] > max[k]) return; continue; }
            let a = (min[k] - o[k]) / d[k], c2 = (max[k] - o[k]) / d[k];
            if (a > c2) [a, c2] = [c2, a];
            t0 = Math.max(t0, a); t1 = Math.min(t1, c2); if (t0 > t1) return;
          }
          const P = b.mesh.positions, I = b.mesh.indices;
          for (let t = 0; t + 2 < I.length; t += 3) {
            const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
            const e1: Vec3 = [P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]];
            const e2: Vec3 = [P[i2] - P[i0], P[i2 + 1] - P[i0 + 1], P[i2 + 2] - P[i0 + 2]];
            const q: Vec3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
            const det = e1[0] * q[0] + e1[1] * q[1] + e1[2] * q[2];
            if (Math.abs(det) < 1e-12) continue;
            const sv: Vec3 = [o[0] - P[i0], o[1] - P[i0 + 1], o[2] - P[i0 + 2]];
            const u = (sv[0] * q[0] + sv[1] * q[1] + sv[2] * q[2]) / det;
            if (u < 0 || u > 1) continue;
            const r2: Vec3 = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]];
            const v = (d[0] * r2[0] + d[1] * r2[1] + d[2] * r2[2]) / det;
            if (v < 0 || u + v > 1) continue;
            const tt = (e2[0] * r2[0] + e2[1] * r2[1] + e2[2] * r2[2]) / det;
            if (tt > 1e-6 && tt < tBest) {
              tBest = tt;
              bestPt = [o[0] + d[0] * tt, o[1] + d[1] * tt, o[2] + d[2] * tt];
              const nx = e1[1] * e2[2] - e1[2] * e2[1];
              const ny = e1[2] * e2[0] - e1[0] * e2[2];
              const nz = e1[0] * e2[1] - e1[1] * e2[0];
              const nl = Math.hypot(nx, ny, nz) || 1;
              bestN = [nx / nl, ny / nl, nz / nl];
            }
          }
        });
        return bestPt ? { point: bestPt, normal: bestN } : null;
      },
    };
  };
  /** Canvas pixels of world points, for the gizmo and handles: they keep one size on screen (GIZMO_PX at their origin). */
  const projector = (): Projector => {
    const w = canvas.current!.clientWidth, h = canvas.current!.clientHeight, cam = camera.current, { right, forward } = cam.basis();
    const project = (p: Vec3): [number, number] => { const q = cam.project(p, w, h); return [q[0], q[1]]; };
    const o = propsRef.current.gizmo?.origin ?? propsRef.current.handles?.[0]?.at ?? cam.target, a = project(o), b = project([o[0] + right[0], o[1] + right[1], o[2] + right[2]]);
    const perMm = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { project, forward, size: GIZMO_PX / perMm };
  };
  /** The nearest face under a pixel among the bodies not in `skip` (a ray through their triangles). */
  const pickThrough = (x: number, y: number, w: number, h: number, skip: ReadonlySet<string>): FaceRef | null => {
    const { origin: o, dir: d } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    const skipBodies = excludedBodies();
    const activeClip = propsRef.current.clip;
    let best: FaceRef | null = null, tBest = Infinity;
    bodiesForMeshPicking().forEach((b, bi) => {
      if (skip.has(b.key) || skipBodies?.has(bi)) return;
      const { min, max } = b.mesh.bounds; let t0 = 0, t1 = tBest;
      for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-12) { if (o[k] < min[k] || o[k] > max[k]) return; continue; } let a = (min[k] - o[k]) / d[k], c = (max[k] - o[k]) / d[k]; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return; }
      const P = b.mesh.positions, I = b.mesh.indices;
      for (let t = 0; t < I.length; t += 3) {
        const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
        const e1 = [P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]], e2 = [P[i2] - P[i0], P[i2 + 1] - P[i0 + 1], P[i2 + 2] - P[i0 + 2]];
        const q = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * q[0] + e1[1] * q[1] + e1[2] * q[2];
        if (Math.abs(det) < 1e-12) continue;
        const sv = [o[0] - P[i0], o[1] - P[i0 + 1], o[2] - P[i0 + 2]], u = (sv[0] * q[0] + sv[1] * q[1] + sv[2] * q[2]) / det; if (u < 0 || u > 1) continue;
        const r2 = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]], v = (d[0] * r2[0] + d[1] * r2[1] + d[2] * r2[2]) / det; if (v < 0 || u + v > 1) continue;
        const tt = (e2[0] * r2[0] + e2[1] * r2[1] + e2[2] * r2[2]) / det;
        if (tt > 1e-6 && tt < tBest) {
          if (activeClip && activeClip.bodies !== false && activeClip.planes.length > 0) {
            const hx = o[0] + d[0] * tt, hy = o[1] + d[1] * tt, hz = o[2] + d[2] * tt;
            const clipped = activeClip.cutout
              ? activeClip.planes.every(pl => pl.normal[0] * hx + pl.normal[1] * hy + pl.normal[2] * hz < pl.offset - 1e-4)
              : activeClip.planes.some(pl => pl.normal[0] * hx + pl.normal[1] * hy + pl.normal[2] * hz < pl.offset - 1e-4);
            if (clipped) continue;
          }
          tBest = tt; best = { body: bi, face: b.mesh.faceOfVertex[I[t]] };
        }
      }
    });
    return best;
  };
  const lastSpot = useRef<Spot | null>(null);
  /** Where a shape being placed stands under a pixel (to 1 mm): an upward face, else the plane last stood on, else the ground. */
  const spotAt = (x: number, y: number, w: number, h: number): Spot | null => {
    const r = renderer.current; if (!r) return null;
    const p = propsRef.current;
    let face = r.pickFace(x, y, camera.current, viewState());
    // The shape being placed is looked through (to the hole or face behind it), unless it is fitted to a hole.
    if (face && p.placeSkip?.has(p.bodies[face.body]?.key) && !lastSpot.current?.hole) face = pickThrough(x, y, w, h, p.placeSkip) ?? face;
    const body = face ? p.bodies[face.body] : undefined, f = body?.mesh.faces[face!.face];
    const mm = snap;
    let spot: Spot | null = null;
    if (f && body && !p.placeSkip?.has(body.key)) {
      // A flat face facing along X, Y or Z: the point on it (to 1 mm across it), and its normal.
      const k = f.kind === 'plane' ? [0, 1, 2].find(i => Math.abs(Math.abs(f.normal[i]) - 1) < 1e-6) : undefined;
      if (k !== undefined) { const q = surfacePoint(x, y, w, h, face); if (q) { const n: Vec3 = [0, 0, 0]; n[k] = Math.sign(f.normal[k]); spot = { point: q.map((v, i) => i === k ? Math.round(v * 1000) / 1000 : mm(v)) as Vec3, normal: n }; } }
      // Over an upright round hole (or boss): its axis, at its upper rim — a bolt goes straight in.
      // Over a round hole (or boss) along X, Y or Z: its axis, at the rim nearer the eye, facing out — a bolt goes straight in.
      else if (f.kind === 'curved' && f.radius !== undefined) {
        const c = roundAxis(body.mesh, face!.face, f.radius);
        if (c) {
          const eye = camera.current.eye(), mid = [0, 1, 2].map(i => (c.lo[i] + c.hi[i]) / 2) as Vec3, up = eye[c.k] >= mid[c.k] ? 1 : -1;
          const point = [...mid] as Vec3; point[c.k] = up > 0 ? c.hi[c.k] : c.lo[c.k];
          const n: Vec3 = [0, 0, 0]; n[c.k] = up; spot = { point, normal: n, ...(c.hole ? { hole: { d: Math.round(f.radius * 2000) / 1000, depth: Math.round((c.hi[c.k] - c.lo[c.k]) * 1000) / 1000, through: up > 0 ? c.through.lo : c.through.hi } } : {}) };
        }
      }
    } else if (f && lastSpot.current?.hole) {
      // Over the shape fitted to a hole: it stays in that hole (moving off the shape lets it go).
      spot = lastSpot.current;
    } else if (f && lastSpot.current) {
      // Over the shape itself: stay on the surface it stands on (no jumping between it and what is behind).
      const ls = lastSpot.current, k = ls.normal.findIndex(v => v !== 0), { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
      if (Math.abs(dir[k]) > 1e-6) { const t = (ls.point[k] - origin[k]) / dir[k]; if (t > 0) spot = { point: [0, 1, 2].map(i => i === k ? ls.point[k] : mm(origin[i] + dir[i] * t)) as Vec3, normal: ls.normal }; }
    }
    if (!spot) { const q = planePoint(x, y, w, h, 0); if (q) spot = { point: [mm(q[0]), mm(q[1]), 0], normal: [0, 0, 1] }; }
    lastSpot.current = spot;
    return spot;
  };
  /**
   * A round hole's (or boss's) axis along X, Y or Z, when its vertices span a full circle of `r` across it:
   * its middle, both ends along the axis, and which axis.
   */
  type RoundAxis = { lo: Vec3; hi: Vec3; k: number; hole: boolean; through: { lo: boolean; hi: boolean } };
  const roundAxes = useRef(new WeakMap<object, Map<number, RoundAxis | null>>());
  const roundAxis = (mesh: BodyResult['mesh'], face: number, r: number): RoundAxis | null => {
    let byFace = roundAxes.current.get(mesh); if (!byFace) roundAxes.current.set(mesh, byFace = new Map());
    if (byFace.has(face)) return byFace.get(face)!;
    const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < mesh.faceOfVertex.length; v++) if (mesh.faceOfVertex[v] === face) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], mesh.positions[v * 3 + k]); hi[k] = Math.max(hi[k], mesh.positions[v * 3 + k]); }
    const across = (k: number) => Math.abs(hi[k] - lo[k] - 2 * r) < 0.02 * r + 1e-3;
    const k = [2, 0, 1].find(a => [0, 1, 2].filter(i => i !== a).every(across)), round = (v: number) => Math.round(v * 1000) / 1000;
    if (k === undefined) { byFace.set(face, null); return null; }
    const P = mesh.positions, mid = [0, 1, 2].map(i => (lo[i] + hi[i]) / 2);
    // A hole, not a boss: its wall's normals point in to the axis.
    let v0 = 0; while (v0 < mesh.faceOfVertex.length && mesh.faceOfVertex[v0] !== face) v0++;
    const hole = [0, 1, 2].reduce((t, i) => i === k ? t : t + mesh.normals[v0 * 3 + i] * (P[v0 * 3 + i] - mid[i]), 0) < 0;
    // Through at an end when no face of the body closes it there: no triangle across the axis at that end.
    const closed = (at: number) => {
      const [a, b] = [0, 1, 2].filter(i => i !== k), I = mesh.indices, q = [mid[a], mid[b]];
      for (let t = 0; t < I.length; t += 3) {
        const tri = [I[t], I[t + 1], I[t + 2]];
        if (!tri.every(v => Math.abs(P[v * 3 + k] - at) < 1e-4)) continue;
        const [p0, p1, p2] = tri.map(v => [P[v * 3 + a], P[v * 3 + b]]), side = (u: number[], w: number[]) => (w[0] - u[0]) * (q[1] - u[1]) - (w[1] - u[1]) * (q[0] - u[0]);
        const s0 = side(p0, p1), s1 = side(p1, p2), s2 = side(p2, p0);
        if ((s0 >= 0 && s1 >= 0 && s2 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0)) return true;
      }
      return false;
    };
    const out = { lo: lo.map(round) as Vec3, hi: hi.map(round) as Vec3, k, hole, through: { lo: hole && !closed(lo[k]), hi: hole && !closed(hi[k]) } };
    byFace.set(face, out); return out;
  };
  /** Pick the nearest sketch outline or any filled part of a finished sketch. */
  const profileAt = (x: number, y: number, w: number, h: number): { id: number; retained: boolean; region?: number } | null => {
    let edge: { id: number; retained: boolean } | null = null, fill: { id: number; retained: boolean; region?: number } | null = null, nearest = 6;
    const point = [x, y];
    for (const profile of propsRef.current.profiles ?? []) {
      let inside = false;
      const regions: number[] = [];
      for (const [index, ring] of profile.rings.entries()) {
        const projected = ring.map(vertex => camera.current.project(vertex, w, h));
        const closed = profile.ringClosed?.[index] !== false;
        // Open paths have no interior fill and do not connect their last vertex back to the first (#445).
        if (closed && insideRing(point, projected)) {
          inside = !inside;
          if (index < profile.outerCount) regions.push(index);
        }
        if (closed) {
          for (let i = 0, j = projected.length - 1; i < projected.length; j = i++) {
            const distance = segmentDistance(point, projected[i], projected[j]);
            if (distance < nearest) { nearest = distance; edge = { id: profile.id, retained: profile.retained }; }
          }
        } else {
          for (let i = 0; i < projected.length - 1; i++) {
            const distance = segmentDistance(point, projected[i], projected[i + 1]);
            if (distance < nearest) { nearest = distance; edge = { id: profile.id, retained: profile.retained }; }
          }
        }
      }
      if (inside && fill === null) {
        fill = { id: profile.id, retained: profile.retained, ...(profile.canPickRegion && regions.length === 1 ? { region: regions[0] } : {}) };
      }
    }
    return edge ?? fill;
  };
  const gizmoHit = (x: number, y: number) => { const p = propsRef.current; return (p.gizmo || p.handles?.length) && canvas.current ? hitTest([x, y], p.gizmo, p.handles ?? [], projector()) : null; };
  const localTurnRadial = (x: number, y: number, pivot: Vec3, normal: Vec3) => {
    const w = canvas.current!.clientWidth, h = canvas.current!.clientHeight, cam = camera.current;
    const [cx, cy] = cam.project(pivot, w, h);
    if (Math.hypot(x - cx, y - cy) < 4) return null;
    return turnPlaneRadial(cam.ray(x / w * 2 - 1, 1 - y / h * 2), pivot, normal);
  };
  /** A gizmo drag from its start to (x, y): calls the handler with the whole move, turn or value so far. */
  const gizmoDrag = (x: number, y: number, shift: boolean, done: boolean, d = drag.current) => {
    const p = propsRef.current, g = d.gizmo ?? p.gizmo, P = projector(), hit = d.hit!;
    d.x = x; d.y = y;
    if (hit.kind === 'handle') {
      const hd = p.handles?.[hit.index];
      const angle = d.worldAngleDrag;
      if (angle) {
        const frame = pointerFrame();
        const radial = frame === angle.frame ? localTurnRadial(x, y, angle.arc.centre, angle.arc.axis) : null;
        const value = worldAngleDragValue(angle, hd, frame, radial);
        if (value === null || !hd) {
          if (done) d.scalarDraft?.cancel();
          else cancelGizmo('invalid-projection', d.pointerId);
          return;
        }
        d.value = value;
        hd.onDrag(value, done, undefined, d.scalarDraft);
        if (done) valueBox.current = { id: hd.id, owner: hd.owner, focus: true };
        return;
      }
      if (d.scalarHandleDrag !== undefined) {
        const value = scalarHandleDragValue(d.scalarHandleDrag, hd, d.from!, [x, y]);
        if (value === null || !hd) {
          if (done) d.scalarDraft?.cancel();
          else cancelGizmo('session-change', d.pointerId);
          return;
        }
        d.value = value; hd.onDrag(value, done, undefined, d.scalarDraft);
        if (done) valueBox.current = { id: hd.id, owner: hd.owner, focus: true };
        return;
      }
      if (!hd && !d.handleSmart) return;
      // An arc adds up the angle swept round its centre step by step; an arrow measures mm along it — from the handle where
      // the drag began (G14: a handle drawn where its value now is, as SceneViewport's section handles are in each frame,
      // would measure each step from a moved point, and the release from another: its value one snap off the last shown).
      const at0 = d.handleAt ?? hd!.at, dir0 = d.handleDir ?? hd!.dir;
      if (d.handleSmart && d.handleDragFn) {
        const effectiveShift = shift || Boolean(d.handleShiftStart);
        d.value = (d.handleToValue ?? hd?.toValue ?? ((s, mm) => s + mm))(d.start ?? 0, dragAlong(d.from!, [x, y], at0, dir0, P));
        if (done && !d.moved) {
          // Click without dragging: start command/HUD & open focused HandleValueBox for exact numeric input.
          d.handleDragFn(d.start ?? 0, false, undefined, 'click-open', effectiveShift);
          valueBox.current = { id: d.handleId ?? hd?.id ?? '', owner: d.handleOwner ?? hd?.owner, focus: true };
          return;
        }
        d.handleDragFn(d.value, done, undefined, undefined, effectiveShift);
        if (done) {
          valueBox.current = { id: d.handleId ?? hd?.id ?? '', owner: d.handleOwner ?? hd?.owner, focus: true };
        }
        return;
      }
      if (!hd) return;
      if (hd.plane) { const [u, v] = dragIn(d.from!, [x, y], at0, hd.dir, hd.plane.dir2, P); d.value = hd.toValue(d.start!, u); d.value2 = hd.plane.toValue2(d.start2!, v); hd.onDrag(d.value, done, d.value2); return; }
      if (hd.arc) { d.turned = (d.turned ?? 0) + dragAbout(d.last!, [x, y], hd.arc.centre, hd.arc.axis, P); d.last = [x, y]; d.value = hd.toValue(d.start!, d.turned); }
      else d.value = (d.handleToValue ?? hd.toValue)(d.start!, dragAlong(d.from!, [x, y], at0, dir0, P));
      hd.onDrag(d.value, done, undefined, undefined, shift);
      // (Roadmap 20 ⑥: the handle let go or clicked offers its value in a box beside it while the command runs.)
      if (done) valueBox.current = { id: hd.id, owner: hd.owner, focus: !d.moved };
      return;
    }
    if (!g) return;
    if (hit.kind === 'turn-ring') {
      const ring = g.turnRings?.[hit.index];
      const axis = d.turnRingAxis ?? ring?.axis;
      if (!axis) return;
      d.turned = (d.turned ?? 0) + dragAbout(d.last!, [x, y], d.origin ?? g.origin, axis, P);
      d.last = [x, y];
      const step = shift ? 1 : ring?.snapDeg ?? 5;
      d.degrees = snapTo(d.turned, step);
      g.onTurnRing?.(hit.index, d.degrees, done, d.pointerId);
      return;
    }
    if (hit.kind === 'turn-along') {
      const plane = d.turnPlane, axis = g.turnAlong?.direction;
      const radial = plane && axis && plane.frame === pointerFrame()
        ? localTurnRadial(x, y, d.origin ?? g.origin, axis) : null;
      if (!plane || !axis || !radial) {
        // Pointer-up has already detached this drag from drag.current.
        if (done && d.pointerId !== undefined) g.onCancel?.(d.pointerId, 'invalid-projection');
        else cancelGizmo('invalid-projection', d.pointerId);
        return;
      }
      d.turned = (d.turned ?? 0) + turnPlaneStep(plane.radial, radial, axis);
      plane.radial = radial;
      d.degrees = snapTo(d.turned, shift ? 1 : 15);
      g.onTurnAlong?.(d.degrees, done, d.pointerId);
      return;
    }
    if (hit.kind === 'move' || hit.kind === 'plane' || hit.kind === 'move-along') {
      const grid = propsRef.current.snapStep ?? 1, delta: Vec3 = [0, 0, 0], step = shift ? Math.max(0.001, (grid || 1) / 10) : grid || 0.001;
      // (Measured from the gizmo where the drag began: it moves with the selection meanwhile.)
      const o = d.origin ?? g.origin;
      if (hit.kind === 'plane') { const [u, v] = dragPlane(d.from!, [x, y], o, hit.axes, P); delta[hit.axes[0]] = snapTo(u, step); delta[hit.axes[1]] = snapTo(v, step); }
      else if (hit.kind === 'move-along') {
        if (!g.moveAlong) return;
        const { direction } = g.moveAlong;
        const distance = snapTo(dragAlong(d.from!, [x, y], o, direction, P), step);
        if (!Number.isFinite(distance)) { cancelGizmo('session-change', d.pointerId); return; }
        d.value = distance;
        delta[0] = distance * direction[0];
        delta[1] = distance * direction[1];
        delta[2] = distance * direction[2];
      }
      else { const dir: Vec3 = [0, 0, 0]; dir[hit.axis] = 1; delta[hit.axis] = snapTo(dragAlong(d.from!, [x, y], o, dir, P), step); }
      const applied = g.onMove?.(delta, done, d.pointerId);
      d.delta = applied ?? delta;
      return;
    }
    if (hit.kind === 'scale') {
      const k = dragScale(d.from!, [x, y], d.origin ?? g.origin, hit.axis, P), step = shift ? 0.01 : 0.05;
      d.factor = Math.max(step, Math.round(k / step) * step); g.onScale?.(d.factor, done, d.pointerId, hit.axis); return;
    }
    // A turn adds up the sweep step by step, so it can go past half a turn.
    d.turned = (d.turned ?? 0) + dragTurn(d.last!, [x, y], d.origin ?? g.origin, hit.axis, P); d.last = [x, y];
    const step = shift ? 1 : g.turnSnap?.(hit.axis) ?? 15;
    d.degrees = snapTo(d.turned, step); g.onTurn?.(hit.axis, d.degrees, done, d.pointerId);
  };

  /** A spline drag at the pointer: the valid definition previews live (no history step); an unbuildable one keeps the last valid preview. */
  const splineDragTo = (d: PointerDrag, x: number, y: number, w: number, h: number, fine: boolean) => {
    const sk = propsRef.current.sketch, start = d.splineStart; if (!sk || !start || start.kind !== 'polygon' || !d.splineHit) return;
    const p = sketchPoint(x, y, w, h, sk.plane); if (!p) return;
    const def = draggedSpline(start.spline!, d.splineHit, p, { fine, step: effectiveSnapStep(sk.plane) });
    if (splineEditError(def)) return;
    d.splineLast = respline(start, def); d.splineLastDef = def; liveShape.current = d.splineLast; request();
  };
  /** Ends an armed or active spline drag without emitting: an active one restores the start shape. `moved` keeps the pick click away. */
  const splineDragCancel = () => {
    const d = drag.current; if (d.mode !== 'spline' && !d.splineArm) return;
    if (d.mode === 'spline') liveShape.current = d.splineStart ?? null;
    drag.current = { mode: null, x: 0, y: 0, moved: true };
    propsRef.current.onSketchDragChange?.(false);
    if (canvas.current) canvas.current.style.cursor = '';
    request();
  };
  splineCancelRef.current = splineDragCancel;
  /** A cancelled or lost pointer ends its own armed or active spline drag only. */
  const splineCancelOf = (pointerId: number) => { const d = drag.current; if ((d.splineArm?.pointerId ?? (d.mode === 'spline' ? d.pointerId : undefined)) === pointerId) splineDragCancel(); };
  const endPointPress = (cancelled: boolean) => {
    const press = pointPress.current;
    if (!press) return;
    pointPress.current = null;
    sketchDraft.current.alignment = null;
    sketchDraft.current.dragReadout = null;
    if (cancelled) {
      drag.current = { mode: null, x: 0, y: 0, moved: true };
      if (canvas.current?.hasPointerCapture(press.pointer)) canvas.current.releasePointerCapture(press.pointer);
    }
    if (press.active) propsRef.current.onSketchDragChange?.(false);
    if (canvas.current) canvas.current.style.cursor = '';
    requestRef.current();
  };
  pointCancelRef.current = () => endPointPress(true);
  useLayoutEffect(() => {
    if (pointPress.current && pointPress.current.owner !== sketch) pointCancelRef.current();
  }, [sketch]);
  const updatePointPress = (press: SketchPointPress, x: number, y: number, w: number, h: number, fine: boolean) => {
    const p = propsRef.current;
    if (press.owner !== p.sketch || press.frame !== pointerFrame()) { endPointPress(true); return; }
    const at = sketchPoint(x, y, w, h, press.owner.plane);
    if (!at) { endPointPress(true); return; }
    const started = press.active;
    let alignment: SketchAlignmentResult | null = null;
    if (p.sketchAlignmentGuides !== false && !fine && press.dragKind !== 'edge' && (press.active || Math.hypot(x - press.pixel[0], y - press.pixel[1]) > 4)) {
      const from = outlineCornerPoint(press.outline, press.point);
      const rawTarget: [number, number] = [from[0] + (at[0] - press.at[0]), from[1] + (at[1] - press.at[1])];
      const model = modelSnapCache.current = modelSketchSnaps(
        modelSnapCache.current, p.bodies, p.nonPickableBodies ?? p.hiddenBodies,
        press.owner.plane, p.sketchSnaps?.crossingBodies,
      );
      const anchors = collectSketchAlignmentAnchors({
        sketch: press.owner,
        modelPoints: model.points,
        parameters: p.sketchParameters,
        objectKinds: p.sketchSnaps?.objectKinds,
        ...(press.outline.kind === 'polygon' ? {
          draggingVertex: {
            outline: press.outline,
            pointIndex: press.point,
            currentPoints: press.last?.kind === 'polygon' ? press.last.points : undefined,
          },
        } : {}),
      });
      alignmentRegistry.current.prune(anchors);
      const project = (q: [number, number]): [number, number] => {
        const v = camera.current.project(toWorld(press.owner.plane, q), w, h);
        return [v[0], v[1]];
      };
      const rawScreen = project(rawTarget);
      alignment = inferSketchAlignment({
        cursorPlane: rawTarget,
        pointerScreen: [rawScreen[0], rawScreen[1]],
        anchors,
        registeredRanks: alignmentRegistry.current.registeredRanks(),
        project,
        viewportBounds: { width: w, height: h },
      });
    }
    advanceSketchPointPress(press, [x, y], at, effectiveSnapStep(press.owner.plane), fine, alignment);
    if (!press.active) return;
    if (alignment) {
      const resolved = outlineCornerPoint(press.last ?? press.outline, press.point);
      const hMatch = alignment.horizontal && Math.abs(resolved[1] - alignment.horizontal.anchor.at[1]) <= 1e-6
        ? alignment.horizontal : null;
      const vMatch = alignment.vertical && Math.abs(resolved[0] - alignment.vertical.anchor.at[0]) <= 1e-6
        ? alignment.vertical : null;
      sketchDraft.current.alignment = hMatch || vMatch ? {
        point: [resolved[0], resolved[1]],
        snappedAxes: hMatch && vMatch ? 'hv' : hMatch ? 'h' : 'v',
        horizontal: hMatch,
        vertical: vMatch,
      } : null;
    } else {
      sketchDraft.current.alignment = null;
    }
    if (!started) {
      p.onSketchDragChange?.(true);
      if (canvas.current) canvas.current.style.cursor = 'grabbing';
      sketchDraft.current.hover = { kind: press.dragKind === 'edge' ? 'edge' : 'point', i: press.point };
    }
    sketchDraft.current.dragReadout = press.blockedReason
      ? { at, text: press.blockedReason, blocked: true }
      : press.readout
        ? { at, text: press.readout }
        : null;
    requestRef.current();
  };
  /** A tool change or the end of the sketch cancels the drag and clears the drafts. */
  const resetSketchTool = () => {
    cancelDragTrim();
    pointCancelRef.current();
    drafting.current = false;
    slotStage.current = 0;
    rectCenterAnchor.current = null;
    rectPendingAnchor.current = null;
    splineCancelRef.current();
    if (canvas.current) canvas.current.style.cursor = '';
    bezierDraft.current = { poles: [], open: false };
    ellipseDraft.current = null;
    carc.current = null;
  };

  const resolveOrbitPivot = (x: number, y: number, w: number, h: number): Vec3 | undefined => {
    const navPrefs = propsRef.current.navigationPreferences;
    const mode = navPrefs?.orbitAround ?? 'view-center';
    if (mode === 'origin') return [0, 0, 0];
    const traceSurface = mode === 'cursor-point' || (navPrefs?.tracedPivot ?? true);
    if (!traceSurface) return undefined;
    const r = renderer.current;
    if (r && !propsRef.current.sketch) {
      const surfaceHit = r.pickSurfacePoint?.(x, y, camera.current);
      if (surfaceHit) return surfaceHit;
      if (mode === 'cursor-point') {
        const { face } = pickAt(r, x, y);
        const planeHit = surfacePoint(x, y, w, h, face);
        if (planeHit) return planeHit;
      }
    }
    if (mode !== 'cursor-point') return undefined;
    const cam = camera.current;
    cam.aspect = w / Math.max(1, h);
    const { origin, dir } = cam.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
    const forward = cam.basis().forward;
    const denom = dir[0] * forward[0] + dir[1] * forward[1] + dir[2] * forward[2];
    if (Math.abs(denom) > 1e-6) {
      const t = ((cam.target[0] - origin[0]) * forward[0] + (cam.target[1] - origin[1]) * forward[1] + (cam.target[2] - origin[2]) * forward[2]) / denom;
      if (Number.isFinite(t) && t > 0) {
        return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
      }
    }
    return undefined;
  };

  const applyGuardedZoom = (rawFactor: number, x: number, y: number, w: number, h: number) => {
    let factor = rawFactor;
    const stopAtModel = propsRef.current.navigationPreferences?.stopZoomAtModel ?? true;
    if (stopAtModel && factor < 1 && !propsRef.current.sketch && !camera.current.ortho) {
      const hit = renderer.current?.pickSurfacePoint?.(x, y, camera.current);
      if (hit) {
        const eye = camera.current.eye();
        const surfaceDist = Math.hypot(hit[0] - eye[0], hit[1] - eye[1], hit[2] - eye[2]);
        factor = clampZoomFactorAtSurface(factor, camera.current.distance, surfaceDist);
      }
    }
    const nx = (x / Math.max(1, w)) * 2 - 1;
    const ny = 1 - (y / Math.max(1, h)) * 2;
    camera.current.zoom(factor, nx, ny);
  };

  const beginCameraDrag = (
    mode: 'orbit' | 'pan' | 'zoom',
    x: number,
    y: number,
    w: number,
    h: number,
    viaSpace = false,
  ) => {
    const pivot = mode === 'orbit' ? resolveOrbitPivot(x, y, w, h) : undefined;
    drag.current = { mode, x, y, x0: x, y0: y, moved: false, pivot, viaSpace };
    if (viaSpace) {
      if (propsRef.current.spacePan) propsRef.current.spacePan.usedRef.current = true;
      if (canvas.current) canvas.current.style.cursor = 'grabbing';
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    propsRef.current.onHoverScalar?.(null);
    sketchHoverPointer.current = null;
    const held = drag.current;
    if (held.circleChord && !held.moved && held.circleChord.pointer !== e.pointerId) { held.moved = true; return; }
    if (trimStroke.interceptDown(e.pointerId)) { sketchDraft.current.trim = null; request(); return; }
    if (drag.current.mode === 'gizmo') return;
    if (pointPress.current || held.splineArm || held.mode === 'spline') return;
    try { canvas.current?.setPointerCapture(e.pointerId); } catch { /* synthetic or cross-target pointer event */ }
    const { x, y, w, h } = local(e);
    const navPrefs = propsRef.current.navigationPreferences ?? DEFAULT_NAVIGATION_PREFERENCES;
    const spaceHeld = Boolean(propsRef.current.spacePan?.heldRef.current && navPrefs.spaceToPan);
    if (spaceHeld && e.button === 0) {
      clearHoldSelect();
      beginCameraDrag('pan', x, y, w, h, true);
      return;
    }
    const navAction = resolvePointerNavigationAction(navPrefs, {
      button: e.button,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      spaceHeld: false,
    });
    const lassoAltRemove = propsRef.current.dragSelectMode === 'lasso' && !propsRef.current.sketch && e.button === 0 && e.altKey && !e.ctrlKey;
    if (e.button === 0 && (e.altKey || e.ctrlKey) && navAction !== 'nothing' && !lassoAltRemove) {
      clearHoldSelect();
      beginCameraDrag(navAction, x, y, w, h);
      return;
    }
    if (e.button === 0 && e.altKey && !e.shiftKey && !e.ctrlKey) {
      const gesturePrefs = propsRef.current.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES;
      const armedLeft = canTriggerMouseGestureRing(
        gesturePrefs,
        navPrefs,
        { button: e.button, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, spaceHeld: false },
        {
          placing: Boolean(propsRef.current.placing || propsRef.current.placeOnFace?.active),
          cage: Boolean(propsRef.current.cage),
          focusPick: Boolean(focusPick.current),
          disabled: Boolean(propsRef.current.render && !propsRef.current.sketch),
        },
      );
      if (armedLeft) {
        clearHoldSelect();
        drag.current = { mode: 'gesture-arm', x, y, moved: false, x0: x, y0: y, pointerId: e.pointerId };
        return;
      }
    }
    if (e.button === 1 || e.button === 2) {
      clearHoldSelect();
      if (e.button === 2) {
        const gesturePrefs = propsRef.current.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES;
        const armed = canTriggerMouseGestureRing(
          gesturePrefs,
          navPrefs,
          { button: e.button, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, spaceHeld: false },
          {
            placing: Boolean(propsRef.current.placing || propsRef.current.placeOnFace?.active),
            cage: Boolean(propsRef.current.cage),
            focusPick: Boolean(focusPick.current),
            disabled: Boolean(propsRef.current.render && !propsRef.current.sketch),
          },
        );
        if (armed) {
          drag.current = { mode: 'gesture-arm', x, y, moved: false, x0: x, y0: y, pointerId: e.pointerId };
          return;
        }
      }
      if (navAction !== 'nothing') beginCameraDrag(navAction, x, y, w, h);
      else drag.current = { mode: null, x, y, moved: false, x0: x, y0: y };
      return;
    }
    if (focusPick.current && e.button === 0 && !e.altKey) { drag.current = { mode: null, x, y, moved: false }; return; }
    const tool = propsRef.current.tool;
    if (tool && e.button === 0 && !e.altKey && tool.down(x, y, toolView(), e)) { drag.current = { mode: 'tool', x, y, moved: false }; request(); return; }
    const chord = e.button === 0 && !e.altKey ? propsRef.current.circleChord?.read(propsRef.current.sketch ?? null) : null;
    if (chord) {
      drag.current = { mode: null, x, y, moved: false, circleChord: { pointer: e.pointerId, draft: chord, frame: pointerFrame() } };
      return;
    }
    const trim = e.button === 0 ? trimOwner(e) : null;
    if (trim) {
      const point = sketchPoint(x, y, w, h, trim.sketch.plane);
      if (point) {
        trimSwipePoints.current = [point];
        trimStroke.begin(trim, e.pointerId, pointerFrame(), [x, y], point);
      } else {
        trimSwipePoints.current = [];
        trimStroke.ignore(e.pointerId);
      }
    }
    // (D353: a down on a closed spline's handle end or fit point arms a drag; a release before it starts is the ordinary click.)
    const sk1 = propsRef.current.sketch, sd = e.button === 0 && !e.altKey && sk1?.tool === 'select' ? closedSplineOf(liveShape.current) : null;
    const sh = sd ? splineHandleHit(sd, sketchProject(sk1!.plane), x, y) : null;
    if (sh) {
      drag.current = { mode: null, x, y, moved: false, x0: x, y0: y, splineArm: { hit: sh, pointerId: e.pointerId } };
      propsRef.current.onSketchDragChange?.(true);
      return;
    }
    if (e.button === 0 && !e.altKey && !e.shiftKey && !propsRef.current.sketchSnaps?.twoPoint.read() && sk1?.tool === 'select') {
      const proj = sketchProject(sk1.plane);
      const activeHit = sk1.shape ? sketchHit(sk1, sk1.shape, x, y) : null;
      const target = findSketchDragTarget(sk1, proj, x, y, activeHit);
      if (target) {
        const at = sketchPoint(x, y, w, h, sk1.plane);
        if (at) {
          pointPress.current = {
            owner: sk1,
            outline: target.outline,
            point: target.point,
            dragKind: target.dragKind,
            doneIndex: target.doneIndex,
            pointer: e.pointerId,
            frame: pointerFrame(),
            pixel: [x, y],
            at,
            active: false,
          };
          drag.current = { mode: null, x, y, moved: false };
          return;
        }
      }
    }
    let hit = e.button === 0 && !propsRef.current.sketch ? gizmoHit(x, y) : null;
    let hitFromFaceSurface = false;
    if (
      !hit
      && e.button === 0
      && !e.shiftKey
      && !e.altKey
      && !e.ctrlKey
      && !propsRef.current.sketch
      && !propsRef.current.placing
      && !propsRef.current.placeOnFace?.active
      && !propsRef.current.cage
      && navAction === 'nothing'
      && renderer.current
    ) {
      const handles = propsRef.current.handles ?? [];
      const selFaces = propsRef.current.selection?.faces ?? [];
      const smartIndex = selFaces.length === 1
        ? handles.findIndex(h => h.smartDirect)
        : -1;
      if (smartIndex >= 0) {
        const picked = pickAt(renderer.current, x, y);
        const selFace = selFaces[0];
        if (
          picked.face
          && picked.face.body === selFace.body
          && picked.face.face === selFace.face
        ) {
          hit = { kind: 'handle', index: smartIndex };
          hitFromFaceSurface = true;
        }
      }
    }
    if (hit) {
      const hd = hit.kind === 'handle' ? propsRef.current.handles![hit.index] : undefined;
      const g = hit.kind === 'handle' ? undefined : propsRef.current.gizmo ?? undefined;
      const filter = propsRef.current.pickFilter;
      const shiftPickHandle = !hd?.smartDirect && e.shiftKey && e.pointerType === 'mouse' && hd?.shiftPick && (!filter || filter === 'all' || filter === 'face' || filter === 'edge') ? hd : undefined;
      const historyPress = hd?.historyFilletProofPending ? historyFilletPendingPress(hd,projector(),!!shiftPickHandle) : undefined;
      if (historyPress === 'consume') {
        // Consume this gesture, even if evidence arrives before pointer-up.
        drag.current={mode:null,x,y,moved:true};
        return;
      }
      let turnPlane: PointerDrag['turnPlane'];
      if (hit.kind === 'turn-along') {
        const radial = g?.turnAlong && localTurnRadial(x, y, g.origin, g.turnAlong.direction);
        if (!radial) {
          drag.current = { mode: null, x, y, moved: true };
          return;
        }
        turnPlane = { frame: pointerFrame(), radial };
      }
      if (hd?.arc?.worldPlane) {
        const radial = localTurnRadial(x, y, hd.arc.centre, hd.arc.axis);
        const worldAngleDrag = radial && beginWorldAngleDrag(hd, pointerFrame(), radial);
        const scalarDraft = worldAngleDrag && hd.captureScalarDraft?.();
        drag.current = worldAngleDrag && scalarDraft
          ? { mode: 'gizmo', x, y, moved: false, hit, start: hd.value, worldAngleDrag, scalarDraft, pointerId: e.pointerId }
          : { mode: null, x, y, moved: true };
        return;
      }
      let turnRingAxis: Vec3 | undefined;
      if (hit.kind === 'turn-ring') {
        const ring = g?.turnRings?.[hit.index];
        if (ring) turnRingAxis = [...ring.axis] as Vec3;
      }
      // The existing Shift release remains a pick; movement past its threshold gets a canceled scalar frame.
      const scalarHandleDrag = historyPress === 'shift-pick-only' ? null : hd?.scalarDragSession ? captureScalarHandleDrag(hd, projector()) : undefined;
      drag.current = { mode: 'gizmo', x, y, moved: false, hit, shiftPickHandle, from: [x, y], last: [x, y], turned: 0, turnPlane, turnRingAxis, start: hd?.value, start2: hd?.plane?.value2,
        handleAt: hd ? [...hd.at] as Vec3 : undefined, handleDir: hd ? [...hd.dir] as Vec3 : undefined, handleToValue: hd?.toValue,
        handleSmart: Boolean(hd?.smartDirect), handleFromFaceSurface: hitFromFaceSurface, handleDragFn: hd?.smartDirect ? hd.onDrag : undefined, handleCancelFn: hd?.onCancelDrag,
        handleId: hd?.id, handleOwner: hd?.owner, handleShiftStart: e.shiftKey,
        scalarHandleDrag, scalarDraft: scalarHandleDrag ? hd?.captureScalarDraft?.() : undefined,
        origin: propsRef.current.gizmo ? [...propsRef.current.gizmo.origin] as Vec3 : undefined, gizmo: g, pointerId: e.pointerId, sessionKey: g?.sessionKey };
      g?.onStart?.(e.pointerId, e.shiftKey);
      return;
    }
    clearHoldSelect();
    if (
      e.button === 0
      && !e.shiftKey
      && !e.altKey
      && !e.ctrlKey
      && propsRef.current.measureActive
      && propsRef.current.onPreviewDirect3dPullOut
      && !sk1
      && !propsRef.current.placing
      && !propsRef.current.placeOnFace?.active
      && !propsRef.current.cage
      && !propsRef.current.printActive
      && !propsRef.current.camActive
      && !propsRef.current.render
      && renderer.current
    ) {
      const hit3d = pickAt(renderer.current, x, y);
      const vertex3d = vertexAt(x, y, w, h, hit3d.front ?? hit3d);
      const session3d = propsRef.current.onPreviewDirect3dPullOut({
        edge: vertex3d ? null : hit3d.edge,
        face: vertex3d || hit3d.edge ? null : hit3d.face,
        vertex: vertex3d ?? undefined,
        allowFacePair: navAction === 'nothing',
      });
      if (session3d) {
        direct3dPullOutRef.current = beginDirect3dPullOut({
          pointerId: e.pointerId,
          overlay: session3d.overlay,
          startClient: [e.clientX, e.clientY],
          session: session3d,
        });
        drag.current = { mode: null, x, y, moved: false, x0: x, y0: y, pointerId: e.pointerId };
        return;
      }
    }
    if (e.button === 0 && !e.shiftKey && !e.altKey && !e.ctrlKey && navAction !== 'nothing') {
      beginCameraDrag(navAction, x, y, w, h);
      return;
    }
    if (e.button === 0 && !e.altKey && !e.shiftKey && !e.ctrlKey && sk1?.tool === 'dimension') {
      if (dimPullOutRef.current?.clickMoveMode) {
        drag.current = { mode: null, x, y, moved: false, x0: x, y0: y };
        return;
      }
      const p0 = sketchPoint(x, y, w, h, sk1.plane);
      if (p0) {
        const proj0 = sketchProject(sk1.plane);
        const scale0 = orthographicSketchScale(camera.current, w, h);
        const anchor0 = pickCrossShapeAnchor(
          sk1,
          proj0,
          x,
          y,
          undefined,
          undefined,
          { includeCircleRim: crossDimFirstAnchor.current !== null },
        );
        const action0 = stepCrossShapeDimensionClick({
          sketch: sk1,
          firstAnchor: crossDimFirstAnchor.current,
          clickedAnchor: anchor0,
          cursorWorld: p0,
        });
        const hit0 = sketchHit(sk1, liveShape.current, x, y);
        const candidateDimKey = resolveSketchDimensionPressKey({
          sketch: sk1,
          liveShape: liveShape.current,
          project: proj0,
          x,
          y,
          scale: scale0,
          anchor: anchor0,
          action: action0,
          hit: hit0,
        });
        const pullTarget = candidateDimKey ? resolveSketchPullOutTarget(sk1, candidateDimKey) : null;
        if (pullTarget) {
          dimPullOutRef.current = {
            target: pullTarget,
            startClient: [e.clientX, e.clientY],
            cursorWorld: p0,
            cursorScreen: [x, y],
            dragged: false,
            clickMoveMode: false,
            ...(action0.kind === 'arm' ? { armAnchorOnClick: action0.anchor } : {}),
          };
          drag.current = { mode: null, x, y, moved: false, x0: x, y0: y };
          return;
        }
      }
    }
    const armLassoRemove = e.button === 0 && e.altKey && !e.ctrlKey && propsRef.current.dragSelectMode === 'lasso' && !propsRef.current.sketch;
    let sketchDragDraw: PointerDrag['sketchDragDraw'];
    if (
      e.button === 0 && !e.altKey && !e.shiftKey && !e.ctrlKey
      && sk1 && !drafting.current
      && isSketchDragDrawTool(sk1.tool)
      && !propsRef.current.circleChord?.read(sk1)
      && !propsRef.current.sketchSnaps?.twoPoint.read()
      && !propsRef.current.sketchSnaps?.extension.read(sk1)
    ) {
      const snappedPlane = tryAutoSnapSketchFacePlane(sk1, x, y, 0);
      const activePlane = snappedPlane ?? sk1.plane;
      const p0 = sketchPoint(x, y, w, h, activePlane);
      if (p0) {
        const skForSnap = snappedPlane ? { ...sk1, plane: snappedPlane } : sk1;
        const at0 = sketchSnap(x, y, w, h, skForSnap, p0, { bypassAlignment: e.altKey });
        const start: [number, number] = at0?.at ?? [snap(p0[0]), snap(p0[1])];
        sketchDragDraw = { tool: sk1.tool, start, started: false };
      }
    }
    drag.current = {
      mode: null,
      x,
      y,
      moved: false,
      x0: x,
      y0: y,
      shiftDown: e.shiftKey,
      ...(armLassoRemove ? { lassoMode: 'remove' as const } : {}),
      ...(sketchDragDraw ? { sketchDragDraw } : {}),
    };
    const allowHold = e.button === 0 && !e.altKey && !propsRef.current.sketch && !propsRef.current.placeOnFace?.active
      && !propsRef.current.placing && !propsRef.current.cage && !!propsRef.current.onSelectOther;
    if (allowHold) {
      const pointerId = e.pointerId, clientX = e.clientX, clientY = e.clientY, shiftKey = e.shiftKey;
      const timer = setTimeout(() => {
        holdSelect.current = null;
        if (!canvas.current || drag.current.mode || drag.current.moved) return;
        const candidates = collectSelectOtherNow(x, y, w, h);
        if (!candidates.length) return;
        drag.current = { mode: null, x, y, moved: true };
        propsRef.current.onSelectOther?.({ x: clientX, y: clientY }, candidates, shiftKey);
      }, 450);
      holdSelect.current = { pointerId, x, y, timer };
    }
  };

  const lastFaceSnapMsRef = useRef(0);
  const tryAutoSnapSketchFacePlane = (
    sk: SketchState | null | undefined,
    x: number,
    y: number,
    throttleMs: number,
  ): SketchPlane | null => {
    if (!sk || !canAutoSnapSketchFacePlane(sk)) return null;
    if (!renderer.current || !propsRef.current.onAutoSnapSketchPlane) return null;
    const now = performance.now();
    if (throttleMs > 0 && now - lastFaceSnapMsRef.current < throttleMs) return null;
    lastFaceSnapMsRef.current = now;
    const hit = pickAt(renderer.current, x, y);
    if (!hit.face) return null;
    const body = propsRef.current.bodies[hit.face.body];
    const face = body?.mesh.faces[hit.face.face];
    if (!face || (face.kind !== 'plane' && face.exact?.kind !== 'plane')) return null;
    const facePlane = planeOfDisplayFace(face);
    if (!facePlane) return null;
    const cur = sk.plane;
    const sameNormal =
      Math.abs(facePlane.normal[0] - cur.normal[0]) < 1e-4 &&
      Math.abs(facePlane.normal[1] - cur.normal[1]) < 1e-4 &&
      Math.abs(facePlane.normal[2] - cur.normal[2]) < 1e-4;
    const samePlaneDist =
      Math.abs(
        (facePlane.origin[0] - cur.origin[0]) * cur.normal[0] +
        (facePlane.origin[1] - cur.origin[1]) * cur.normal[1] +
        (facePlane.origin[2] - cur.origin[2]) * cur.normal[2],
      ) < 1e-3;
    if (sameNormal && samePlaneDist) return null;
    propsRef.current.onAutoSnapSketchPlane(facePlane);
    return facePlane;
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current; if (d.mode === 'gizmo' && d.pointerId !== e.pointerId) return;
    const { x, y, w, h } = local(e);
    if (holdSelect.current && holdSelect.current.pointerId === e.pointerId) {
      if (e.buttons !== 1 || Math.hypot(x - holdSelect.current.x, y - holdSelect.current.y) > 5) clearHoldSelect();
    }
    lastPointerRef.current = { x, y, w, h };
    if (direct3dPullOutRef.current && direct3dPullOutRef.current.pointerId === e.pointerId) {
      if (e.buttons === 1) {
        const nextPull3d = stepDirect3dPullOut(
          direct3dPullOutRef.current,
          [e.clientX, e.clientY],
          pt => camera.current.project(pt, w, h),
        );
        direct3dPullOutRef.current = nextPull3d;
        if (nextPull3d.moved) {
          d.moved = true;
          request();
        }
        return;
      }
      clearDirect3dPullOut();
      request();
    }
    if (d.mode === 'gesture-arm' || d.mode === 'gesture-ring') {
      if (d.pointerId !== undefined && d.pointerId !== e.pointerId) return;
      const gesturePrefs = propsRef.current.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES;
      const dx = x - d.x0!;
      const dy = y - d.y0!;
      if (d.mode === 'gesture-arm' && !shouldOpenGestureRing(dx, dy)) return;
      d.mode = 'gesture-ring';
      d.x = x;
      d.y = y;
      d.moved = true;
      const context: GestureContextMode = propsRef.current.sketch ? 'sketch' : 'model';
      const activeSector = computeGestureSectorIndex(dx, dy, gesturePrefs.sectorCount);
      setGestureRing({
        cx: d.x0!,
        cy: d.y0!,
        pointerX: x,
        pointerY: y,
        activeSector,
        context,
      });
      return;
    }
    const r = renderer.current; if (!r) return;
    const press = pointPress.current;
    if (press) {
      if (press.pointer === e.pointerId) {
        if (e.buttons === 1 && !e.altKey) updatePointPress(press, x, y, w, h, e.shiftKey);
        else endPointPress(true);
      }
      return;
    }
    sketchHoverPointer.current = propsRef.current.sketch && !e.buttons && !d.mode ? { clientX: e.clientX, clientY: e.clientY } : null;
    if (d.circleChord?.pointer === e.pointerId && (!(e.buttons & 1) || Math.hypot(x - d.x, y - d.y) > 5
      || d.circleChord.frame !== pointerFrame())) d.moved = true;
    if (trimStroke.owns(e.pointerId)) {
      const owner = e.buttons === 1 ? trimOwner(e) : null;
      const movePt = owner && sketchPoint(x, y, w, h, owner.sketch.plane);
      if (movePt) trimSwipePoints.current.push(movePt);
      if (trimStroke.advance(e.pointerId, owner, pointerFrame(), [x, y], movePt, trimRail(e.clientX - x, e.clientY - y))) {
        sketchDraft.current.trim = null;
        request();
        return;
      }
    }
    if (d.splineArm || d.mode === 'spline') {
      if ((d.splineArm?.pointerId ?? d.pointerId) !== e.pointerId) return;
      if (!(e.buttons & 1)) { splineDragCancel(); return; } // (released outside: hover never moves a drag)
      if (d.splineArm) {
        if (!splineDragStarted(x - d.x, y - d.y)) return;
        // Activate: the start is the current shape (after any blur-commit re-render), and must still hold the armed handle.
        const start = liveShape.current, def = closedSplineOf(start), hit = d.splineArm.hit;
        if (!start || !def || hit.i >= def.fit.length) { splineDragCancel(); return; }
        drag.current = { mode: 'spline', x: d.x, y: d.y, moved: true, splineHit: hit, splineStart: start, pointerId: e.pointerId };
        canvas.current!.style.cursor = 'grabbing';
      }
      splineDragTo(drag.current, x, y, w, h, e.shiftKey); return;
    }
    if (d.mode === 'orbit') {
      if (x === d.x && y === d.y) return;
      const nav = propsRef.current.navigationPreferences;
      const keepHorizon = nav?.keepHorizonLevel ?? true;
      camera.current.orbit(x - d.x, y - d.y, {
        pivot: d.pivot,
        freeOrbit: nav?.freeOrbit,
        lock: {
          yaw: Boolean(nav?.viewAngleLock?.yaw),
          pitch: Boolean(nav?.viewAngleLock?.pitch),
          roll: Boolean(nav?.viewAngleLock?.roll || keepHorizon),
        },
      });
      d.x = x; d.y = y; d.moved = true; moving.current(); request(); return;
    }
    if (d.mode === 'pan') {
      if (x === d.x && y === d.y) return;
      camera.current.pan(x - d.x, y - d.y, h); d.x = x; d.y = y; d.moved = true; moving.current(); request(); return;
    }
    if (d.mode === 'zoom') {
      const dy = y - d.y;
      if (dy === 0 && x === d.x) return;
      if (dy !== 0) {
        const dirSign = propsRef.current.reverseWheelZoom ? -1 : 1;
        const factor = Math.pow(1.01, dy * dirSign);
        applyGuardedZoom(factor, d.x0 ?? x, d.y0 ?? y, w, h);
      }
      d.x = x; d.y = y; d.moved = true; moving.current(); request(); return;
    }
    if (d.mode === 'gizmo') {
      if (d.worldAngleDrag && !(e.buttons & 1)) { cancelGizmo('lostpointercapture', e.pointerId); return; }
      if (d.handleSmart && !d.moved && d.from && Math.hypot(x - d.from[0], y - d.from[1]) <= 4) return;
      if (d.shiftPickHandle && !d.moved && Math.hypot(x - d.x, y - d.y) <= 5) return;
      if (d.shiftPickHandle && !d.moved) {
        const current = d.hit?.kind === 'handle' ? propsRef.current.handles?.[d.hit.index] : null;
        if (current?.id !== d.shiftPickHandle.id || current.owner !== d.shiftPickHandle.owner) { cancelGizmo('lostpointercapture', e.pointerId); return; }
      }
      if (hover.current.face || hover.current.edge || hover.current.vertex) {
        hover.current = { face: null, edge: null };
      }
      setGizmoInteracting?.(true);
      gizmoDrag(x, y, e.shiftKey, false); d.moved = true; request(); return;
    }
    if (d.mode === 'tool') { propsRef.current.tool?.move(x, y, toolView(), e); d.moved = true; request(); return; }
    if (focusPick.current && !d.mode) { if (e.buttons === 1 && Math.hypot(x - d.x, y - d.y) > 5) d.moved = true; canvas.current!.style.cursor = 'crosshair'; return; }
    if (!d.mode && propsRef.current.tool?.move(x, y, toolView(), e)) { request(); return; }
    if (!d.mode && propsRef.current.spacePan?.heldRef.current && (propsRef.current.navigationPreferences?.spaceToPan ?? true)) {
      if (canvas.current) canvas.current.style.cursor = 'grab';
      return;
    }
    if (!d.mode && !propsRef.current.sketch) {
      const hot = gizmoHit(x, y);
      if (!sameGizmoHit(hot, gizmoHot.current)) { gizmoHot.current = hot; request(); }
      if (hot) { canvas.current!.style.cursor = 'grab'; return; }
      canvas.current!.style.cursor = '';
    }
    const sk = propsRef.current.sketch;
    const sketchMarqueeAllowed = Boolean(sk && sk.tool === 'select');
    if ((!sk || sketchMarqueeAllowed) && e.buttons === 1 && d.x0 !== undefined && (d.mode === 'box' || d.mode === 'lasso' || Math.hypot(x - d.x0, y - d.y0!) > 5)) {
      clearHoldSelect();
      if (!sk && (d.mode === 'lasso' || propsRef.current.dragSelectMode === 'lasso')) {
        d.mode = 'lasso';
        d.lassoPoints ??= [[d.x0, d.y0!]];
        appendLassoPoint(d.lassoPoints, x, y, 4);
        d.lassoMode = e.altKey ? 'remove' : e.shiftKey ? 'add' : (d.lassoMode ?? 'replace');
      } else {
        d.mode = 'box';
      }
      d.x = x; d.y = y; d.moved = true; request(); return;
    }
    if (sk) {
      if (!drafting.current && !d.mode && !d.sketchDragDraw && e.buttons === 0) {
        tryAutoSnapSketchFacePlane(sk, x, y, 40);
      }
      const reference = propsRef.current.sketchSnaps?.twoPoint.read();
      if (reference) {
        twoPointHover.current = { points: reference.points, hit: reference.picking ? referenceSnap(reference.points, sk.plane, x, y) : null };
        request();
        return;
      }
      const precisionLocked = hasActivePrecisionInput(precisionDraft.current);
      const p = sketchPoint(x, y, w, h, sk.plane), at = p && !picking(sk) && !cutting(sk) && !banding(sk) ? sketchSnap(x, y, w, h, sk, p, { bypassAlignment: e.altKey || precisionLocked }) : null;
      if (p) rawSketchCursor.current = p;
      showSketchSnap(sk, precisionLocked ? null : at, p);
      if (propsRef.current.circleChord?.read(sk)) { request(); return; }
      if (shouldBeginSketchDragDraw(d.sketchDragDraw, sk.tool, drafting.current, e.buttons, d.x0, d.y0, x, y)) {
        if (propsRef.current.sketchAlignmentGuides !== false) {
          alignmentRegistry.current.register({
            at: d.sketchDragDraw!.start,
            kind: sk.tool === 'circle' ? 'centre' : 'end',
          });
        }
        startSketchPrimitiveAt(sk, d.sketchDragDraw!.start);
        d.sketchDragDraw!.started = true;
        d.moved = true;
      }
      const s = liveShape.current;
      const rawCursorForPrecision = sketchDraft.current.cursor;
      const c = rawCursorForPrecision ? applyPrecisionLivePreview(sk, rawCursorForPrecision) : null;
      if (sk.tool !== 'carc') carc.current = null;
      if (sk.tool !== 'spline') splineFit.current = null;
      else if (splineFit.current?.length && c) { const o = splineOutline([...splineFit.current, c], false); emit({ kind: 'polygon', points: o.points, bulges: o.bulges, closed: false, fromSpline: true, spline: { fit: [...splineFit.current, c], closed: false } }); }
      if (banding(sk)) sketchDraft.current.bandHover = pickShapeAt(bandShapes(sk), sketchProject(sk.plane), x, y);
      if (picking(sk)) {
        if (sk.tool === 'dimension' && dimPullOutRef.current && p) {
          const curPull = dimPullOutRef.current;
          if (curPull.clickMoveMode) {
            const nextPull: SketchPullOutDraft = {
              ...curPull,
              cursorWorld: p,
              cursorScreen: [x, y],
            };
            dimPullOutRef.current = nextPull;
            sketchDraft.current.dimPullOut = nextPull;
            request();
            return;
          }
          if (e.buttons === 1) {
            const crossed = curPull.dragged || hasCrossedPullOutDeadzone(curPull.startClient, [e.clientX, e.clientY]);
            if (crossed) {
              const nextPull: SketchPullOutDraft = {
                ...curPull,
                cursorWorld: p,
                cursorScreen: [x, y],
                dragged: true,
              };
              dimPullOutRef.current = nextPull;
              sketchDraft.current.dimPullOut = nextPull;
              d.moved = true;
              request();
              return;
            }
          }
        }
        const hit = sketchHit(sk, s, x, y);
        sketchDraft.current.hover = hit;
        if (sk.tool === 'dimension' && crossDimFirstAnchor.current) {
          const rawFirst = crossDimFirstAnchor.current;
          const first = resolveCrossShapeAnchor(sk, rawFirst.shapeIndex, rawFirst.kind, rawFirst.subIndex);
          if (!first) {
            clearCrossDim();
          } else {
            crossDimFirstAnchor.current = first;
            const hoverAnchor = pickCrossShapeAnchor(sk, sketchProject(sk.plane), x, y, undefined, undefined, { includeCircleRim: true });
            sketchDraft.current.crossDimAnchor = first;
            sketchDraft.current.crossDimHover = hoverAnchor && hoverAnchor.shapeIndex !== first.shapeIndex
              ? resolveCrossShapeMeasure(first, hoverAnchor, p)
              : null;
          }
        } else if (sketchDraft.current.crossDimHover || sketchDraft.current.crossDimAnchor) {
          clearCrossDim();
        }
        if (!d.mode && sk.tool === 'select' && e.buttons === 0) {
          const spline = closedSplineOf(s);
          const handle = spline && splineHandleHit(spline, sketchProject(sk.plane), x, y);
          const dragTarget = findSketchDragTarget(sk, sketchProject(sk.plane), x, y, hit);
          canvas.current!.style.cursor = handle || dragTarget ? 'grab' : '';
        }
      }
      else if (sk.tool === 'carc') {
        const d = carc.current;
        if (d && c && !hasActivePrecisionInput(precisionDraft.current)) {
          d.cursor = c;
          if (d.a) {
            // How far it has turned: the pointer's angle about the centre, followed step by step (either way round).
            const t = Math.atan2(c[1] - d.c[1], c[0] - d.c[0]); let dt = t - (d.last ?? t);
            if (dt > Math.PI) dt -= 2 * Math.PI; if (dt < -Math.PI) dt += 2 * Math.PI;
            d.sweep = Math.max(-2 * Math.PI + 1e-3, Math.min(2 * Math.PI - 1e-3, d.sweep + dt)); d.last = t;
          }
        }
      }
      else if (cutting(sk)) {
        const gap = propsRef.current.pathGap?.read(sk);
        if (gap) {
          const plan = p && pathGapAt(gap, sk, [p[0], p[1]], x, y);
          const currentGap = propsRef.current.pathGap?.preview(sk, gap, plan || null);
          sketchDraft.current.trim = plan && currentGap ? { kind: 'trim', points: plan.removed, owner: sk, gap: currentGap, ends: [plan.cutA, plan.cutB] } : null;
          request();
          return;
        }
        const { shapes, protectedShapes } = sketchCutInputs(sk);
        const q: [number, number] | null = p ? [p[0], p[1]] : null, tol = trimReach(x, y, w, h, sk), kind = sk.tool as 'trim' | 'extend' | 'split';
        const points = !q ? null : kind === 'trim' ? trimPreview(shapes, q, tol, protectedShapes, protectedShapes)
          : kind === 'extend' ? extendPreview(shapes, q, tol, protectedShapes) : (pt => pt ? [pt] : null)(splitPreview(shapes, q, tol, protectedShapes));
        sketchDraft.current.trim = points ? { kind, points, owner: sk } : null;
      }
      else if ((s || rectPendingAnchor.current || slotPendingAnchor.current) && c) {
        if (sk.tool === 'rectangle' && drafting.current && !hasActivePrecisionInput(precisionDraft.current)) {
          updateOrStartRectanglePreview(c);
        }
        if (s?.kind === 'circle' && drafting.current && !hasActivePrecisionInput(precisionDraft.current)) emit({ ...s, r: circleRadiusAt(s.c, c, !!(at?.snap || at?.alignment), effectiveSnapStep(sk.plane)) }, false, 'circle-preview');
        if (sk.tool === 'slot' && drafting.current) {
          if (slotStage.current === 1) {
            const pendingA = slotPendingAnchor.current;
            if (pendingA) {
              if (Math.hypot(c[0] - pendingA[0], c[1] - pendingA[1]) > 1e-4) {
                slotPendingAnchor.current = null;
                emit({ kind: 'slot', a: pendingA, b: c, r: defaultSlotRadius(pendingA, c) }, true, 'slot-start');
              }
            } else if (s?.kind === 'slot') {
              emit({ ...s, b: c, r: resolveSlotPreviewRadius(s.a, c, s.r) }, false, 'slot-preview');
            }
          } else if (s?.kind === 'slot') {
            emit({ ...s, r: slotRadiusAt(s.a, s.b, c, !!(at?.snap || at?.alignment), effectiveSnapStep(sk.plane)) }, false, 'slot-preview');
          }
        }
        if (s?.kind === 'polygon' && s.pending && p) {
          const n = s.points.length, i = s.closed ? n - 1 : n - 2;
          if (i >= 0) { const bulges = [...(s.bulges ?? s.points.map(() => 0))]; bulges[i] = bulgeThrough(s.points[i], s.points[(i + 1) % n], [p[0], p[1]]); emit({ ...s, bulges }, false, 'arc-preview'); }
        }
      }
      request(); return;
    }
    if (propsRef.current.placeOnFace?.active && !d.mode) {
      if (propsRef.current.placeOnFace.tracking) {
        const { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
        const hit = raycastPlaceOnFaceViewport({
          rayOrigin: origin,
          rayDir: dir,
          sourceBodies: propsRef.current.placeOnFace.sourceBodies,
          hiddenBodyKeys: propsRef.current.placeOnFace.hiddenBodyKeys,
          skipBodyKeys: propsRef.current.placeOnFace.skipBodyKeys,
          skipInstanceIds: propsRef.current.placeOnFace.skipInstanceIds,
          isolatedBodies: propsRef.current.placeOnFace.isolatedBodies,
          isolatedInstances: propsRef.current.placeOnFace.isolatedInstances,
          instances: rendererInstances.current?.instances,
        });
        propsRef.current.placeOnFace.onHover(hit);
        propsRef.current.onCursor(hit?.point ?? null);
      }
      return;
    }
    if (propsRef.current.placing && !d.mode) { propsRef.current.onSpot?.(spotAt(x, y, w, h), false); return; }
    if (propsRef.current.peekHiddenActive && !d.mode) {
      propsRef.current.onPeekHiddenHover?.(findHiddenAt(x, y, w, h));
    }
    const hit = pickAt(r, x, y), { face, edge } = hit;
    const prev = hover.current;
    const vertex = vertexAt(x, y, w, h, hit.front ?? hit);
    const next = { face: edge || vertex ? null : face, edge: vertex ? null : edge, vertex };
    if (!sameHover(prev, next)) { hover.current = next; r.setState(viewState()); request(); }
    if (!d.mode && !propsRef.current.sketch && canvas.current) {
      const selFaces = propsRef.current.selection?.faces ?? [];
      const canSurfacePushPull = Boolean(
        selFaces.length === 1
        && face
        && face.body === selFaces[0].body
        && face.face === selFaces[0].face
        && (propsRef.current.handles ?? []).some(h => h.smartDirect),
      );
      if (canSurfacePushPull) canvas.current.style.cursor = 'grab';
    }
    const point = surfacePoint(x, y, w, h, face) ?? planePoint(x, y, w, h, 0);
    propsRef.current.onCursor(point);
    // (G6: the map's value under the pointer, for its legend.)
    if (propsRef.current.onHoverScalar) propsRef.current.onHoverScalar(r.scalarAt?.(x, y, camera.current, propsRef.current.scalarMaps ?? null) ?? null);
  };

  /** The pointer left the canvas (for a panel or the toolbar, say): what it hovered is no longer hovered. */
  const onPointerLeave = () => {
    propsRef.current.onHoverScalar?.(null);
    sketchHoverPointer.current = null;
    clearSketchSnap();
    if (sketchDraft.current.trim?.gap) { sketchDraft.current.trim = null; request(); }
    if (twoPointHover.current) { twoPointHover.current = null; request(); }
    const r = renderer.current, prev = hover.current;
    if (!r || drag.current.mode || (!prev.face && !prev.edge && !prev.vertex)) return;
    hover.current = { face: null, edge: null, vertex: null }; r.setState(viewState()); request();
  };
  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    clearHoldSelect();
    const press = pointPress.current;
    if (press) {
      if (press.pointer !== e.pointerId) return;
      if (e.button !== 0 || e.altKey) { endPointPress(true); return; }
      const { x, y, w, h } = local(e);
      updatePointPress(press, x, y, w, h, e.shiftKey);
      if (!pointPress.current) return;
      endPointPress(false);
      if (press.active) {
        if (press.last) {
          if (press.doneIndex !== undefined) propsRef.current.onSketchDoneShape?.(press.doneIndex, press.last);
          else emit(press.last);
        }
        return;
      }
    }
    if (trimStroke.owns(e.pointerId)) {
      const { x, y, w, h } = local(e), owner = e.button === 0 ? trimOwner(e) : null;
      const upPt = owner && sketchPoint(x, y, w, h, owner.sketch.plane);
      if (upPt) trimSwipePoints.current.push(upPt);
      const swipeCopy = [...trimSwipePoints.current];
      trimSwipePoints.current = [];
      const result = trimStroke.release(e.pointerId, owner, pointerFrame(), [x, y], upPt, trimRail(e.clientX - x, e.clientY - y));
      if (result.kind !== 'click') {
        sketchDraft.current.trim = null;
        if (result.kind === 'plan') {
          if ('error' in result.plan && swipeCopy.length >= 2) {
            const { shapes: cutShapes, protectedShapes } = sketchCutInputs(result.owner.sketch);
            const fallback = scissorSwipeTrimSketchShapes(cutShapes, swipeCopy, protectedShapes);
            if (fallback.ok) {
              propsRef.current.dragTrim?.apply(result.owner, {
                shapes: fallback.shapes,
                intervals: fallback.intervals,
              });
              request();
              return;
            }
          }
          propsRef.current.dragTrim?.apply(result.owner, result.plan);
        }
        request();
        return;
      }
    }
    const d = drag.current; if (d.mode === 'gizmo' && d.pointerId !== e.pointerId) return;
    if ((d.mode === 'gesture-arm' || d.mode === 'gesture-ring') && ((d.pointerId !== undefined && d.pointerId !== e.pointerId) || e.button !== 2)) return;
    if ((d.splineArm || d.mode === 'spline') && (d.splineArm?.pointerId ?? d.pointerId) !== e.pointerId) return;
    if (d.circleChord && d.circleChord.pointer !== e.pointerId) return;
    drag.current = { mode: null, x: 0, y: 0, moved: false };
    if (d.splineArm) propsRef.current.onSketchDragChange?.(false);
    const { x, y, w, h } = local(e);
    if (d.circleChord) {
      const { circleChord, sketch } = propsRef.current;
      if (d.moved || e.button !== 0 || e.altKey || Math.hypot(x - d.x, y - d.y) > 5
        || d.circleChord.frame !== pointerFrame() || !sketch || circleChord?.read(sketch) !== d.circleChord.draft) return;
      const point = sketchPoint(x, y, w, h, sketch.plane);
      if (!point) return;
      const at = sketchSnap(x, y, w, h, sketch, point, { bypassAlignment: e.altKey })?.at ?? [snap(point[0]), snap(point[1])];
      circleChord.pick(sketch, d.circleChord.draft, at);
      request();
      return;
    }
    const smartDirectShiftClick = d.mode === 'gizmo' && !!d.handleSmart && !d.moved && (e.shiftKey || !!d.handleShiftStart) && Math.hypot(x - d.x, y - d.y) <= 5;
    const shiftPick = (d.mode === 'gizmo' && !!d.shiftPickHandle && !d.moved) || smartDirectShiftClick;
    if (d.mode === 'gizmo') setGizmoInteracting?.(false);
    if (d.mode === 'gizmo' && !shiftPick) {
      if (d.hit?.kind === 'move-along' && !d.moved && d.gizmo?.moveAlong?.onClick) {
        d.gizmo.moveAlong.onClick();
        request();
        return;
      }
      if (!(d.handleFromFaceSurface && !d.moved)) {
        gizmoDrag(x, y, e.shiftKey, true, d);
        request();
        return;
      }
    }
    if (shiftPick && Math.hypot(x - d.x, y - d.y) > 5) return;
    if (d.mode === 'tool') { propsRef.current.tool?.up(x, y, toolView(), e); request(); return; }
    if (d.mode === 'spline') {
      // One history step for the whole drag (only when the definition changed, and the sketch is still the one dragged), never also a pick click.
      canvas.current!.style.cursor = '';
      const now = propsRef.current.sketch, cur = now?.tool === 'select' ? now.shape : null, st = d.splineStart;
      const same = !!cur && !!st && (cur === st || JSON.stringify(cur) === JSON.stringify(st));
      const changed = d.splineLastDef && st?.kind === 'polygon' && !sameSplineDef(st.spline!, d.splineLastDef);
      if (same && changed && d.splineLast) emit(d.splineLast); else liveShape.current = cur ?? null;
      propsRef.current.onSketchDragChange?.(false);
      request(); return;
    }
    if (d.mode === 'orbit' || d.mode === 'pan' || d.mode === 'zoom') {
      if (canvas.current) {
        const spaceHeld = Boolean(propsRef.current.spacePan?.heldRef.current && (propsRef.current.navigationPreferences?.spaceToPan ?? true));
        canvas.current.style.cursor = spaceHeld ? 'grab' : '';
      }
    }
    if (d.mode === 'box') {
      const skNow = propsRef.current.sketch;
      if (skNow && skNow.tool === 'select') {
        const [lx, hx, ly, hy] = [Math.min(d.x0!, x), Math.max(d.x0!, x), Math.min(d.y0!, y), Math.max(d.y0!, y)];
        const crossing = x < d.x0!;
        const sNow = liveShape.current;
        const proj = sketchProject(skNow.plane);
        const scale = orthographicSketchScale(camera.current, w, h);
        const picks = collectSketchBoxPicks(
          skNow,
          sNow,
          proj,
          { left: lx, right: hx, top: ly, bottom: hy },
          crossing,
          sNow?.kind === 'polygon' ? index => projectSketchEdge(sNow, index, proj, scale) : undefined,
        );
        propsRef.current.onSketchBoxPick?.(picks, e.shiftKey);
        request();
        return;
      }
      boxSelect(d.x0!, d.y0!, x, y, e.shiftKey, e.pointerType === 'mouse');
      request();
      return;
    }
    if (d.mode === 'lasso' && d.lassoPoints) {
      appendLassoPoint(d.lassoPoints, x, y, 1);
      const mode: LassoSelectionMode = e.altKey ? 'remove' : e.shiftKey ? 'add' : (d.lassoMode ?? 'replace');
      lassoSelect(d.lassoPoints, mode);
      request(); return;
    }
    if (d.mode === 'gesture-ring') {
      const gesturePrefs = propsRef.current.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES;
      const context: GestureContextMode = propsRef.current.sketch ? 'sketch' : 'model';
      const sector = computeGestureSectorIndex(x - d.x0!, y - d.y0!, gesturePrefs.sectorCount);
      setGestureRing(null);
      if (sector !== null) {
        const slots = activeGestureSlots(gesturePrefs, context);
        const actionId = slots[sector];
        if (actionId) propsRef.current.onInvokeGestureCommand?.(actionId);
      }
      return;
    }
    if (e.button === 2 && !d.moved && !e.shiftKey && !e.altKey && !e.ctrlKey && propsRef.current.sketch) {
      const sk = propsRef.current.sketch;
      const p = sketchPoint(x, y, w, h, sk.plane);
      propsRef.current.onSketchContextMenu?.({ x: e.clientX, y: e.clientY }, p ? [snap(p[0]), snap(p[1])] : null);
      return;
    }
    if (e.button === 2 && !d.moved && !e.shiftKey && !e.altKey && !e.ctrlKey && !propsRef.current.sketch) {
      const r = renderer.current;
      if (!r) return;
      syncDirect(r);
      const at = { x: e.clientX, y: e.clientY };
      const props = propsRef.current;
      const selectOtherCandidates = collectSelectOtherNow(x, y, w, h);
      const instance = props.printDisplay || props.printActive ? null : r.pickInstanceFace?.(x, y, camera.current);
      if (instance && !r.pickDirect?.(x, y, camera.current)) {
        const packet = rendererInstances.current;
        const instanceMesh = packet?.renderer === r
          ? packet.instances.find(item => item.id === instance.id)?.bodies[instance.body]?.mesh : undefined;
        props.onContextMenu(at, { face: null, edge: null, point: null, ...instancePickFields(instance), instanceMesh, selectOtherCandidates });
        return;
      }
      const { face, edge } = pickAt(r, x, y);
      if (isBandRail(edge)) return;
      props.onContextMenu(at, { face, edge, point: surfacePoint(x, y, w, h, face), selectOtherCandidates }); return;
    }
    if (e.button === 0 && d.sketchDragDraw?.started && propsRef.current.sketch) {
      const sk = propsRef.current.sketch;
      const precisionState = precisionDraft.current;
      const precisionLocked = hasActivePrecisionInput(precisionState);
      const p = sketchPoint(x, y, w, h, sk.plane);
      const target = p ? sketchSnap(x, y, w, h, sk, p, { bypassAlignment: e.altKey || precisionLocked }) : null;
      const c: [number, number] | null = target?.at ?? (p ? [snap(p[0]), snap(p[1])] : null);
      const s = liveShape.current;
      const params = propsRef.current.sketchParameters ?? {};
      drafting.current = false;
      sketchDraft.current.alignment = null;
      clearPrecisionDraft();
      if (c) {
        if (propsRef.current.sketchAlignmentGuides !== false) {
          alignmentRegistry.current.register({ at: c, kind: sk.tool === 'circle' ? 'centre' : 'end' });
        }
        if (sk.tool === 'rectangle' && (rectPendingAnchor.current || s?.kind === 'rectangle')) {
          const wasPending = Boolean(rectPendingAnchor.current);
          const baseRect: Extract<SketchShape, { kind: 'rectangle' }> = s?.kind === 'rectangle' && !wasPending
            ? s
            : { kind: 'rectangle', a: rectPendingAnchor.current!.at, b: rectPendingAnchor.current!.at };
          const centerAnchor = rectCenterAnchor.current;
          rectPendingAnchor.current = null;
          rectCenterAnchor.current = null;
          const prec = precisionLocked
            ? resolvePrecisionClickCommit({ mode: 'rectangle', state: precisionState, rawCursor: c, shape: centerAnchor ? { ...baseRect, a: centerAnchor } : baseRect, parameters: params })
            : null;
          const committedRect = centerAnchor
            ? (() => {
                const centered = computeCenterRectangleFromAnchor(
                  centerAnchor,
                  c,
                  prec?.kind === 'rectangle'
                    ? {
                        width: Math.abs(prec.shape.b[0] - centerAnchor[0]),
                        height: Math.abs(prec.shape.b[1] - centerAnchor[1]),
                        expressions: prec.shape.expressions,
                      }
                    : undefined,
                );
                return { ...baseRect, a: centered.a, b: centered.b, ...(centered.expressions ? { expressions: centered.expressions } : {}) };
              })()
            : prec?.kind === 'rectangle'
              ? prec.shape
              : { ...baseRect, b: c };
          if (Math.abs(committedRect.b[0] - committedRect.a[0]) < 1e-4 || Math.abs(committedRect.b[1] - committedRect.a[1]) < 1e-4) {
            // Never commit a 0x0 or Wx0 / 0xH degenerate rectangle on drag release (#678, #1145): restore pre-drag draft cleanly.
            rectPendingAnchor.current = null;
            rectCenterAnchor.current = null;
            if (!wasPending) emit(null, false, 'placement-cancel');
            propsRef.current.onDegenerateSketchAttempt?.('rectangle');
          } else {
            if (wasPending) emit(committedRect, true, 'rectangle-start');
            emit(committedRect, false, 'rectangle-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('rectangle-finish', e.shiftKey);
          }
        } else if (sk.tool === 'circle' && s?.kind === 'circle') {
          const prec = precisionLocked
            ? resolvePrecisionClickCommit({ mode: 'circle', state: precisionState, rawCursor: c, shape: s, parameters: params })
            : null;
          emit(prec?.kind === 'circle' ? prec.shape : { ...s, r: circleRadiusAt(s.c, c, !!(target?.snap || target?.alignment), effectiveSnapStep(sk.plane)) }, false, 'circle-finish');
          propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('circle-finish', e.shiftKey);
        } else if (sk.tool === 'slot' && (slotPendingAnchor.current || s?.kind === 'slot')) {
          const pendingA = slotPendingAnchor.current;
          const baseSlot: Extract<SketchShape, { kind: 'slot' }> | null =
            !pendingA && s?.kind === 'slot'
              ? s
              : pendingA
                ? { kind: 'slot', a: pendingA, b: pendingA, r: 0 }
                : null;
          const prec = precisionLocked && baseSlot
            ? resolvePrecisionClickCommit({ mode: 'slot-length', state: precisionState, rawCursor: c, shape: baseSlot, parameters: params })
            : null;
          slotStage.current = 0;
          slotPendingAnchor.current = null;
          if (prec?.kind === 'slot-length') {
            if (pendingA) emit(prec.shape, true, 'slot-start');
            emit(prec.shape, false, 'slot-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('slot-finish', e.shiftKey);
          } else if (baseSlot && Math.hypot(c[0] - baseSlot.a[0], c[1] - baseSlot.a[1]) > 1e-4) {
            const committedSlot: Extract<SketchShape, { kind: 'slot' }> = { ...baseSlot, b: c, r: defaultSlotRadius(baseSlot.a, c) };
            if (pendingA) emit(committedSlot, true, 'slot-start');
            emit(committedSlot, false, 'slot-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('slot-finish', e.shiftKey);
          }
        }
      }
      request();
      return;
    }
    if (direct3dPullOutRef.current && direct3dPullOutRef.current.pointerId === e.pointerId && e.button === 0) {
      const pull3d = direct3dPullOutRef.current;
      clearDirect3dPullOut();
      const outcome = finishDirect3dPullOut(pull3d);
      if (outcome.kind === 'commit') {
        propsRef.current.onCommitDirect3dPullOut?.(outcome.session, outcome.offsetVec);
        request();
        return;
      }
      // Clean click within 3.5px deadzone: fall through to normal 3D measure pick.
    }
    const skPull = propsRef.current.sketch;
    if (skPull?.tool === 'dimension' && dimPullOutRef.current && e.button === 0) {
      const pull = dimPullOutRef.current;
      const pUp = sketchPoint(x, y, w, h, skPull.plane) ?? pull.cursorWorld;
      const finalPull: SketchPullOutDraft = {
        ...pull,
        cursorWorld: pUp,
        cursorScreen: [x, y],
      };
      if (finalPull.dragged || finalPull.clickMoveMode) {
        if (finalPull.clickMoveMode && finalPull.armAnchorOnClick) {
          const secondAnchor = pickCrossShapeAnchor(
            skPull,
            sketchProject(skPull.plane),
            x,
            y,
            undefined,
            undefined,
            { includeCircleRim: true },
          );
          if (secondAnchor && secondAnchor.shapeIndex !== finalPull.armAnchorOnClick.shapeIndex) {
            const crossMeasure = resolveCrossShapeMeasure(finalPull.armAnchorOnClick, secondAnchor, pUp);
            if (crossMeasure) {
              const crossKey = encodeCrossShapeDimKey(crossMeasure);
              const crossTarget = resolveSketchPullOutTarget(skPull, crossKey);
              const crossPreview = crossTarget ? computeSketchPullOutPreview(crossTarget, pUp, sketchProject(skPull.plane)) : null;
              clearDimPullOut();
              clearCrossDim();
              if (crossPreview && propsRef.current.onDimPullOutPlace) {
                propsRef.current.onDimPullOutPlace(crossPreview.resolvedDimKey, crossPreview.offsetPx, crossPreview.offsetMm, liveShape.current ?? undefined);
              } else {
                propsRef.current.onDimEdit?.(crossKey);
              }
              request();
              return;
            }
          }
        }
        const preview = computeSketchPullOutPreview(finalPull.target, finalPull.cursorWorld, sketchProject(skPull.plane));
        clearDimPullOut();
        clearCrossDim();
        if (propsRef.current.onDimPullOutPlace) {
          propsRef.current.onDimPullOutPlace(preview.resolvedDimKey, preview.offsetPx, preview.offsetMm, liveShape.current ?? undefined);
        } else {
          propsRef.current.onDimEdit?.(preview.resolvedDimKey);
        }
        request();
        return;
      }
      // Clean click within deadzone: enter click-move-click pull-out placement mode.
      const entered: SketchPullOutDraft = {
        ...finalPull,
        clickMoveMode: true,
      };
      dimPullOutRef.current = entered;
      sketchDraft.current.dimPullOut = entered;
      clearCrossDim();
      request();
      return;
    }
    if ((d.mode && !shiftPick) || d.moved || e.button !== 0) return;
    if (focusPick.current) {
      const point = propsRef.current.render && !propsRef.current.sketch ? renderer.current?.pickSurfacePoint?.(x, y, camera.current) ?? null : null;
      finishFocusPick(point ? renderFocusDistance(camera.current, point) : null);
      if (canvas.current) canvas.current.style.cursor = '';
      request(); return;
    }
    if (propsRef.current.placeOnFace?.active) {
      const { origin, dir } = camera.current.ray((x / w) * 2 - 1, 1 - (y / h) * 2);
      const hit = raycastPlaceOnFaceViewport({
        rayOrigin: origin,
        rayDir: dir,
        sourceBodies: propsRef.current.placeOnFace.sourceBodies,
        hiddenBodyKeys: propsRef.current.placeOnFace.hiddenBodyKeys,
        skipBodyKeys: propsRef.current.placeOnFace.skipBodyKeys,
        skipInstanceIds: propsRef.current.placeOnFace.skipInstanceIds,
        isolatedBodies: propsRef.current.placeOnFace.isolatedBodies,
        isolatedInstances: propsRef.current.placeOnFace.isolatedInstances,
        instances: rendererInstances.current?.instances,
      });
      propsRef.current.placeOnFace.onClick(hit);
      return;
    }
    if (propsRef.current.peekHiddenActive && propsRef.current.onRestorePeekedHidden) {
      const peekHit = findHiddenAt(x, y, w, h);
      if (peekHit) {
        propsRef.current.onRestorePeekedHidden(peekHit);
        return;
      }
    }
    if (propsRef.current.placing) { propsRef.current.onSpot?.(spotAt(x, y, w, h), true); return; }
    // A cage being edited takes the click (a miss clears its selection; the body under it is not picked).
    const cg = propsRef.current.cage;
    if (cg) { propsRef.current.onPickCage?.(pickCage(cg.cage, p => camera.current.project(p as Vec3, w, h), x, y, cg.mode, cg.pickDepth), e.shiftKey); request(); return; }
    // (G24: a click on an annotation's text or lines picks it, before the model under it.)
    const pm = propsRef.current.annotations;
    if (pm?.length && propsRef.current.onPickAnnotation) {
      const id = pmiPick(pm, p => { const q = camera.current.project(p, w, h); return Number.isFinite(q[0]) && Number.isFinite(q[1]) ? [q[0], q[1]] : null; }, x, y, 8, rendering.pmiTextBounds());
      if (id) { propsRef.current.onPickAnnotation(id); request(); return; }
    }
    const sk = propsRef.current.sketch;
    if (sk) {
      if (propsRef.current.circleChord?.read(sk)) return;
      const snaps = propsRef.current.sketchSnaps, input = snaps?.twoPoint, reference = input?.read();
      if (input && reference) { input.pick(referenceSnap(reference.points, sk.plane, x, y)); return; }
      const guide = snaps?.extension.read(sk);
      const p = sketchPoint(x, y, w, h, sk.plane); if (!p) return;
      const precisionState = precisionDraft.current;
      const precisionLocked = hasActivePrecisionInput(precisionState);
      const params = propsRef.current.sketchParameters ?? {};
      const target = picking(sk) ? null : sketchSnap(x, y, w, h, sk, p, { bypassAlignment: e.altKey || precisionLocked });
      if (guide?.stage === 'end') {
        if (target?.terminal) snaps?.extension.arm(sk);
        return;
      }
      const c: [number, number] = target?.at ?? [snap(p[0]), snap(p[1])];
      if (guide?.stage === 'guide') snaps?.extension.consume(sk);
      const s = liveShape.current;
      if (picking(sk)) {
        if (sk.tool === 'dimension') {
          const anchor = pickCrossShapeAnchor(
            sk,
            sketchProject(sk.plane),
            x,
            y,
            undefined,
            undefined,
            { includeCircleRim: crossDimFirstAnchor.current !== null },
          );
          const action = stepCrossShapeDimensionClick({
            sketch: sk,
            firstAnchor: crossDimFirstAnchor.current,
            clickedAnchor: anchor,
            cursorWorld: p,
          });
          if (action.kind === 'arm') {
            crossDimFirstAnchor.current = action.anchor;
            sketchDraft.current.crossDimAnchor = action.anchor;
            sketchDraft.current.crossDimHover = null;
            const targetShape = getSketchShapes(sk)[action.anchor.shapeIndex];
            if (targetShape && targetShape !== sk.shape) {
              propsRef.current.onSketchPick?.(
                { kind: 'parked-shape', shapeIndex: action.anchor.shapeIndex, shape: targetShape, anchor: action.anchor },
                false,
              );
            }
            request();
            return;
          }
          if (action.kind === 'open-cross-dim' || action.kind === 'open-single-dim') {
            clearCrossDim();
            propsRef.current.onDimEdit?.(action.dimKey);
            request();
            return;
          }
          if (action.kind === 'cancel') {
            clearCrossDim();
            request();
            return;
          }
          clearCrossDim();
        }
        propsRef.current.onSketchPick?.(sketchHit(sk, s, x, y), e.shiftKey);
        return;
      }
      if (banding(sk)) { propsRef.current.onSketchBandPick?.(pickShapeAt(bandShapes(sk), sketchProject(sk.plane), x, y)); return; }
      if (cutting(sk)) {
        const input = propsRef.current.pathGap, gap = input?.read(sk);
        if (input && gap) input.apply(sk, gap, pathGapAt(gap, sk, [p[0], p[1]], x, y));
        else propsRef.current.onSketchTrim?.(sk.tool as 'trim' | 'extend' | 'split', [p[0], p[1]], trimReach(x, y, w, h, sk));
        sketchDraft.current.trim = null;
        request();
        return;
      }
      if (propsRef.current.sketchAlignmentGuides !== false) {
        alignmentRegistry.current.register({
          at: c,
          kind: sk.tool === 'circle' || sk.tool === 'carc' || sk.tool === 'ellipse' || sk.tool === 'slot' ? 'centre' : 'end',
        });
      }
      if (sk.tool === 'text') {
        sketchDraft.current.alignment = null;
        propsRef.current.onSketchTextPlace?.(c);
        propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('text-place', e.shiftKey);
        request();
        return;
      }
      if (sk.tool === 'spline') {
        // Its points so far, the curve through them redrawn (closed when the first point is clicked again).
        const fit = splineFit.current ?? [], fresh = !fit.length;
        if (fit.length >= 3 && c[0] === fit[0][0] && c[1] === fit[0][1]) { const o = splineOutline(fit, true); sketchDraft.current.alignment = null; emit({ kind: 'polygon', points: o.points, bulges: o.bulges, closed: true, fromSpline: true, spline: { fit: [...fit], closed: true } }); splineFit.current = null; request(); return; }
        if (fit.length && c[0] === fit[fit.length - 1][0] && c[1] === fit[fit.length - 1][1]) return;
        splineFit.current = [...fit, c];
        const o = splineOutline(splineFit.current, false); emit({ kind: 'polygon', points: o.points, bulges: o.bulges, closed: false, fromSpline: true, spline: { fit: [...splineFit.current], closed: false } }, fresh); request(); return;
      }
      if (sk.tool === 'bezier') {
        // Control points: the third makes a quadratic (a shape), a fourth a cubic and ends it (the next click starts another curve).
        // (A click on the previous point is ignored; poles that make no curve are refused with the reason, and the draft stays.)
        const bd = bezierDraft.current, same = (q: [number, number] | undefined) => !!q && q[0] === c[0] && q[1] === c[1];
        if (bd.open && wellFormedBezier(s) && s.poles.length === 3) {
          if (same(s.poles[2])) return;
          const next: SketchShape = { ...s, poles: [...s.poles, c] };
          if (bezierError(next.poles)) { propsRef.current.onSketchShape(next); return; }
          sketchDraft.current.alignment = null;
          bezierDraft.current = { poles: [], open: false }; emit(next); request(); return;
        }
        if (same(bd.poles[bd.poles.length - 1])) return;
        const poles = [...bd.poles, c];
        if (poles.length < 3) { bezierDraft.current = { poles, open: false }; request(); return; }
        const made: SketchShape = { kind: 'bezier', poles };
        if (bezierError(poles)) { propsRef.current.onSketchShape(made, true); return; }
        bezierDraft.current = { poles: [], open: true }; emit(made, true); request(); return;
      }
      if (sk.tool === 'ellipse') {
        // Centre, end of the first axis, then a point whose distance from that axis is the other semi-axis (the draft is cleared when the ellipse is made; a refusal is then shown in the panel and the sketch keeps its shape).
        if (!ellipseDraft.current && startSketchPrimitiveAt(sk, c)) return;
        const r = ellipseClick(ellipseDraft.current, c); ellipseDraft.current = r.draft;
        if (r.def) { sketchDraft.current.alignment = null; ellipseDraft.current = null; propsRef.current.onSketchShape(ellipseShape(r.def), true, 'ellipse-finish'); propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('ellipse-finish', e.shiftKey); }
        request(); return;
      }
      if (sk.tool === 'carc') {
        const d = carc.current;
        if (!d) {
          clearPrecisionDraft();
          carc.current = { c, sweep: 0, cursor: c };
          if (sketchDraft.current.snap?.kind === 'crossing') clearSketchSnap();
        }
        else if (!d.a) {
          const prec = precisionLocked
            ? resolvePrecisionClickCommit({ mode: 'arc-radius', state: precisionState, rawCursor: c, shape: s, parameters: params, centreArc: d })
            : null;
          const startPt = prec?.kind === 'arc-radius' ? prec.startPoint : c;
          clearPrecisionDraft();
          if (startPt[0] !== d.c[0] || startPt[1] !== d.c[1]) {
            carc.current = { ...d, a: startPt, last: Math.atan2(startPt[1] - d.c[1], startPt[0] - d.c[0]), sweep: 0, cursor: startPt };
          }
        }
        else {
          const prec = precisionLocked
            ? resolvePrecisionClickCommit({ mode: 'arc-sweep', state: precisionState, rawCursor: c, shape: s, parameters: params, centreArc: d })
            : null;
          if (prec?.kind === 'arc-sweep') {
            const pointerShift = e.shiftKey;
            const arcStart = d.a;
            carc.current = null;
            sketchDraft.current.alignment = null;
            clearPrecisionDraft();
            emit({ kind: 'polygon', points: [arcStart, prec.endPoint], bulges: [prec.bulge, 0], closed: false, radii: { 0: prec.radius }, dimHints: { arcTool: 'carc' } }, true, 'centre-arc-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('centre-arc-finish', pointerShift);
          } else if (Math.abs(d.sweep) > 1e-3) {
            // The end where clicked (on the circle at its angle), turned the way the pointer went round.
            const a0 = Math.atan2(d.a[1] - d.c[1], d.a[0] - d.c[0]), t = Math.atan2(c[1] - d.c[1], c[0] - d.c[0]), sg = Math.sign(d.sweep);
            let sw = ((sg * (t - a0)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
            while (sw + 2 * Math.PI < Math.abs(d.sweep) + Math.PI) sw += 2 * Math.PI;
            if (sw < 1e-3 || sw > 2 * Math.PI - 1e-3) { request(); return; }
            d.sweep = sg * sw;
            const pointerShift = e.shiftKey;
            const arcEnd = carcEnd(d); carc.current = null;
            sketchDraft.current.alignment = null;
            clearPrecisionDraft();
            // Keep the quarter-turn coefficient so Make curves can retain the exact circular arc.
            const bulge = Math.tan(d.sweep / 4);
            const storedBulge = sw === Math.PI / 2 ? bulge : Math.round(bulge * 1e9) / 1e9;
            emit({ kind: 'polygon', points: [d.a, arcEnd], bulges: [storedBulge, 0], closed: false, dimHints: { arcTool: 'carc' } }, true, 'centre-arc-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('centre-arc-finish', pointerShift);
          }
        }
        request(); return;
      }
      if (sk.tool === 'rectangle') {
        if (!drafting.current) { clearPrecisionDraft(); startSketchPrimitiveAt(sk, c); }
        else {
          const wasPending = Boolean(rectPendingAnchor.current);
          const baseRect: Extract<SketchShape, { kind: 'rectangle' }> | null = s?.kind === 'rectangle' && !wasPending
            ? s
            : rectPendingAnchor.current
              ? { kind: 'rectangle', a: rectPendingAnchor.current.at, b: rectPendingAnchor.current.at }
              : null;
          const centerAnchor = rectCenterAnchor.current;
          const prec = precisionLocked && baseRect
            ? resolvePrecisionClickCommit({ mode: 'rectangle', state: precisionState, rawCursor: c, shape: centerAnchor ? { ...baseRect, a: centerAnchor } : baseRect, parameters: params })
            : null;
          const nextRect = baseRect
            ? (centerAnchor
                ? (() => {
                    const centered = computeCenterRectangleFromAnchor(
                      centerAnchor,
                      c,
                      prec?.kind === 'rectangle'
                        ? {
                            width: Math.abs(prec.shape.b[0] - centerAnchor[0]),
                            height: Math.abs(prec.shape.b[1] - centerAnchor[1]),
                            expressions: prec.shape.expressions,
                          }
                        : undefined,
                    );
                    return { ...baseRect, a: centered.a, b: centered.b, ...(centered.expressions ? { expressions: centered.expressions } : {}) };
                  })()
                : prec?.kind === 'rectangle'
                  ? prec.shape
                  : { ...baseRect, b: c })
            : null;
          // Never commit a degenerate 0x0 or Wx0/0xH rectangle on a duplicate/collinear second click (#468, #678, #1145),
          // and reset drafting/pending anchors so moving the pointer afterward never stretches an existing shape.
          if (nextRect && (Math.abs(nextRect.b[0] - nextRect.a[0]) < 1e-4 || Math.abs(nextRect.b[1] - nextRect.a[1]) < 1e-4)) {
            drafting.current = false;
            rectPendingAnchor.current = null;
            rectCenterAnchor.current = null;
            sketchDraft.current.alignment = null;
            clearPrecisionDraft();
            if (!wasPending) emit(null, false, 'placement-cancel');
            propsRef.current.onDegenerateSketchAttempt?.('rectangle');
            request();
            return;
          }
          drafting.current = false;
          rectPendingAnchor.current = null;
          rectCenterAnchor.current = null;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          if (nextRect) {
            if (wasPending) emit(nextRect, true, 'rectangle-start');
            emit(nextRect, false, 'rectangle-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('rectangle-finish', e.shiftKey);
          }
        }
      } else if (sk.tool === 'circle') {
        if (!drafting.current) { clearPrecisionDraft(); startSketchPrimitiveAt(sk, c); }
        else {
          const prec = precisionLocked && s?.kind === 'circle'
            ? resolvePrecisionClickCommit({ mode: 'circle', state: precisionState, rawCursor: c, shape: s, parameters: params })
            : null;
          drafting.current = false;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          if (s?.kind === 'circle') {
            const nextCircle = prec?.kind === 'circle'
              ? prec.shape
              : { ...s, r: circleRadiusAt(s.c, c, !!(target?.snap || target?.alignment), effectiveSnapStep(sk.plane)) };
            emit(nextCircle, false, 'circle-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('circle-finish', e.shiftKey);
          }
        }
      } else if (sk.tool === 'slot') {
        if (!drafting.current) { clearPrecisionDraft(); startSketchPrimitiveAt(sk, c); }
        else if (slotStage.current === 1) {
          const pendingA = slotPendingAnchor.current;
          const baseSlot: Extract<SketchShape, { kind: 'slot' }> | null =
            !pendingA && s?.kind === 'slot'
              ? s
              : pendingA
                ? { kind: 'slot', a: pendingA, b: pendingA, r: 0 }
                : null;
          const prec = precisionLocked && baseSlot
            ? resolvePrecisionClickCommit({ mode: 'slot-length', state: precisionState, rawCursor: c, shape: baseSlot, parameters: params })
            : null;
          clearPrecisionDraft();
          if (prec?.kind === 'slot-length') {
            slotPendingAnchor.current = null;
            slotStage.current = 2;
            clearSketchSnap();
            emit(prec.shape, Boolean(pendingA), pendingA ? 'slot-start' : 'slot-preview');
          } else if (baseSlot && Math.hypot(c[0] - baseSlot.a[0], c[1] - baseSlot.a[1]) > 1e-4) {
            slotPendingAnchor.current = null;
            slotStage.current = 2;
            clearSketchSnap();
            emit({ ...baseSlot, b: c, r: defaultSlotRadius(baseSlot.a, c) }, Boolean(pendingA), pendingA ? 'slot-start' : 'slot-preview');
          }
        } else {
          const prec = precisionLocked
            ? resolvePrecisionClickCommit({ mode: 'slot-width', state: precisionState, rawCursor: c, shape: s, parameters: params })
            : null;
          drafting.current = false;
          slotStage.current = 0;
          sketchDraft.current.alignment = null;
          clearPrecisionDraft();
          if (s?.kind === 'slot') {
            const nextSlot = prec?.kind === 'slot-width'
              ? prec.shape
              : { ...s, r: slotRadiusAt(s.a, s.b, c, !!(target?.snap || target?.alignment), effectiveSnapStep(sk.plane)) };
            emit(nextSlot, false, 'slot-finish');
            propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('slot-finish', e.shiftKey);
          }
        }
      } else {
        // Line (polygon) and arc tools share one open chain; an arc's bulge follows the cursor until the next click.
        if (sk.tool === 'polygon' && !s && startSketchPrimitiveAt(sk, c)) { clearPrecisionDraft(); return; }
        const open = s && s.kind === 'polygon' && !s.closed ? s : null;
        if (s?.kind === 'polygon' && s.pending) { sketchDraft.current.alignment = null; clearPrecisionDraft(); emit({ ...s, pending: false }, false, 'arc-finish'); propsRef.current.canvasVectorNetwork?.onPrimitiveFinished?.('arc-finish', e.shiftKey); return; }
        if (open && precisionLocked) {
          const prec = resolvePrecisionClickCommit({ mode: 'line', state: precisionState, rawCursor: c, shape: open, parameters: params });
          if (prec?.kind === 'line') {
            sketchDraft.current.alignment = null;
            clearPrecisionDraft();
            sketchDraft.current.cursor = prec.cursor;
            emit(prec.shape, false, 'line-point');
            request();
            return;
          }
        }
        clearPrecisionDraft();
        const pts = open ? open.points : [], bulges = open?.bulges ?? pts.map(() => 0);
        // Clicking the last placed vertex again (e.g. double-click) finishes the open chain cleanly while keeping Line armed.
        if (open && pts.length >= 2 && Math.hypot(pts[pts.length - 1][0] - c[0], pts[pts.length - 1][1] - c[1]) < 1e-4) {
          sketchDraft.current.alignment = null;
          emit(null, true, 'line-point');
          request();
          return;
        }
        const arc = sk.tool === 'arc' && pts.length > 0;
        const closing = pts.length >= 2 && pts[0][0] === c[0] && pts[0][1] === c[1];
        const origin = arc ? 'arc-start' : 'line-point';
        if (arc && sketchDraft.current.snap?.kind === 'crossing') clearSketchSnap();
        if (closing && (pts.length >= 3 || arc || bulges.some(Boolean))) { sketchDraft.current.alignment = null; emit({ kind: 'polygon', points: pts, closed: true, bulges, pending: arc }, false, origin); }
        else if (!closing) emit({ kind: 'polygon', points: [...pts, c], closed: false, bulges: [...bulges, 0], pending: arc }, !open, origin);
      }
      return;
    }
    // Finished sketch outlines and filled areas come before the bodies behind them.
    const filter = propsRef.current.sectionVertexPicking ? 'all' : propsRef.current.pickFilter ?? 'all';
    const allowSketchProfiles = filter === 'all' || (filter === 'face' && propsRef.current.bodies.length === 0);
    const prof = allowSketchProfiles && !propsRef.current.sectionVertexPicking ? profileAt(x, y, w, h) : null;
    const profileAdditivePick = e.shiftKey || e.metaKey || e.ctrlKey || !!shiftPick || !!d.shiftDown;
    if (prof && !prof.retained && filter !== 'face') { propsRef.current.onPickProfile?.(prof.id, profileAdditivePick, prof.region); return; }
    const poles = propsRef.current.poles;
    if (poles?.length) {
      let best: string | null = null, d0 = 8;
      for (const p of poles) { const q = camera.current.project(p.at, w, h), d = Math.hypot(q[0] - x, q[1] - y); if (d < d0) { d0 = d; best = p.key; } }
      if (best !== null) { propsRef.current.onPickPole?.(best); return; }
    }
    const r = renderer.current;
    if (!r) return;
    const nearEnd = (a: Vec3, b: Vec3) => {
      const d = (p: Vec3) => { const q = camera.current.project(p, w, h); return Math.hypot(q[0] - x, q[1] - y); };
      return d(a) <= d(b) ? a : b;
    };
    const additivePick = e.shiftKey || !!shiftPick || !!d.shiftDown;
    // #1172: Construction planes take hit priority over behind solids so clicking a visible
    // construction plane selects/targets it directly instead of punching through to a solid face.
    if (!propsRef.current.sketch && propsRef.current.constructionPlanes?.length && propsRef.current.onPickConstructionPlane) {
      const hitPlane = hitTestConstructionPlanes(propsRef.current.constructionPlanes, camera.current, w, h, x, y);
      if (hitPlane && propsRef.current.onPickConstructionPlane(hitPlane, additivePick)) {
        return;
      }
    }
    syncDirect(r);
    const direct = r.pickDirect?.(x, y, camera.current) ?? null;
    let prefetchedFrontFace: FaceRef | null | undefined;
    if (direct) {
      const directItem = propsRef.current.direct?.find(item => item.id === direct);
      // #690: In face-picking modes (e.g. Draft / Shell / Face filter), prioritize solid body faces over sketch/direct curves.
      if (filter === 'face' && directItem?.kind === 'curve') {
        prefetchedFrontFace = r.pickFace(x, y, camera.current, viewState());
      }
      if (!prefetchedFrontFace) {
        const points = directItem?.kind === 'curve' ? directItem.positions : undefined;
        const n = points?.length ?? 0;
        const endpointHint = points && n >= 6 ? nearEnd([points[0], points[1], points[2]], [points[n - 3], points[n - 2], points[n - 1]]) : undefined;
        propsRef.current.onPick({ face: null, edge: null, point: null, direct, endpointHint }, additivePick);
        return;
      }
    }
    const instance = (filter === 'edge' || filter === 'vertex') ? null : (r.pickInstanceFace?.(x, y, camera.current) ?? null);
    if (instance) { propsRef.current.onPick({ face: null, edge: null, point: null, ...instancePickFields(instance) }, additivePick); return; }
    const frontFace = prefetchedFrontFace !== undefined ? prefetchedFrontFace : (prof ? r.pickFace(x, y, camera.current, viewState()) : undefined);
    if (prof && !frontFace) { propsRef.current.onPickProfile?.(prof.id, profileAdditivePick, prof.region); return; }
    const hit = pickAt(r, x, y, frontFace), { face, edge } = hit, vertex = vertexAt(x, y, w, h, hit.front ?? hit);
    if (selectBandRail(edge)) return;
    if (vertex && !(propsRef.current.edgePickPriority && (edge || face))) {
      propsRef.current.onPick({ face: null, edge: null, point: vertex.at, vertex }, additivePick);
      return;
    }
    const edgeMesh = edge ? rendererBodies.current[edge.body]?.mesh : undefined;
    const faceMesh = face ? rendererBodies.current[face.body]?.mesh : undefined;
    const picked = edge && edgeMesh?.edges[edge.edge];
    const endpointHint = picked?.straight ? nearEnd(picked.a, picked.b) : undefined;
    propsRef.current.onPick({ face, edge, edgeMesh, faceMesh, point: surfacePoint(x, y, w, h, face), endpointHint }, additivePick);
  };

  /** Window selection left→right (fully inside), crossing right→left (touching). */
  const boxSelect = (x0: number, y0: number, x1: number, y1: number, additive: boolean, mouse: boolean) => {
    const c = canvas.current!; const w = c.clientWidth, h = c.clientHeight;
    const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    const crossing = x1 < x0; const picked: number[] = [];
    const p = propsRef.current, cam = camera.current;
    cam.aspect = w / Math.max(1, h);
    const ordinaryModel = !p.printActive && !p.camActive && !p.clip && !p.render;
    const activeFilter = p.sectionVertexPicking ? 'all' : (p.pickFilter ?? 'all');
    if (ordinaryModel && p.onLassoSelect && (activeFilter === 'face' || activeFilter === 'edge' || activeFilter === 'vertex')) {
      lassoSelect([[lx, ly], [hx, ly], [hx, hy], [lx, hy]], additive ? 'add' : 'replace');
      return;
    }
    const basis = ordinaryModel && !cam.ortho ? cam.basis() : null;
    const useMeshCrossing = crossing && mouse && ordinaryModel && !!p.meshBoxCrossing;
    const box = { left: lx, right: hx, top: ly, bottom: hy };
    if (renderer.current) syncDisplayedBodies(renderer.current);
    const view = viewState();
    const skipBodies = excludedBodies();
    const placePoint = (pt: Vec3, bodyIndex: number): Vec3 => {
      const m = view.transforms?.get(bodyIndex);
      if (m) {
        return [
          m[0] * pt[0] + m[4] * pt[1] + m[8] * pt[2] + m[12],
          m[1] * pt[0] + m[5] * pt[1] + m[9] * pt[2] + m[13],
          m[2] * pt[0] + m[6] * pt[1] + m[10] * pt[2] + m[14],
        ];
      }
      const o = view.offsets.get(bodyIndex);
      return o ? [pt[0] + o[0], pt[1] + o[1], pt[2] + o[2]] : pt;
    };
    const projectPoint = (pt: Vec3, bodyIndex: number): Vec3 => {
      const world = placePoint(pt, bodyIndex);
      if (basis) {
        const depth = (world[0] - basis.eye[0]) * basis.forward[0]
          + (world[1] - basis.eye[1]) * basis.forward[1]
          + (world[2] - basis.eye[2]) * basis.forward[2];
        if (depth <= 1e-4) return [Number.NaN, Number.NaN, -1];
      }
      return cam.project(world, w, h);
    };
    bodiesForMeshPicking().forEach((b, i) => {
      if ((ordinaryModel || p.printActive) && (p.hiddenBodies?.has(i) || skipBodies?.has(i))) return;
      const P = b.pointCloud?.positions ?? b.mesh.positions; let inside = 0, total = 0;
      if (p.printActive) {
        // G19 can retain unused original vertices; only the displayed triangles can enter this box.
        for (const index of new Set(b.mesh.indices)) {
          const k = index * 3, q = cam.project([P[k], P[k + 1], P[k + 2]], w, h); total++;
          if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) inside++;
        }
        if (crossing ? inside > 0 : inside === total && total > 0) picked.push(i);
        return;
      }
      if (basis && !view.offsets.has(i) && !view.transforms?.has(i)
        && bodyEntirelyBehindEye({ bounds: b.mesh.bounds, positions: P }, basis.eye, basis.forward)) return;
      if (useMeshCrossing && !b.pointCloud && b.mesh.indices.length >= 3) {
        if (meshCrossesBox(b.mesh, box, point => projectPoint(point, i))) picked.push(i);
        return;
      }
      if (!b.pointCloud && b.mesh.indices.length > 0 && P.length / 3 <= 400) {
        for (const index of new Set(b.mesh.indices)) {
          const k = index * 3;
          if (k + 2 >= P.length) continue;
          const q = projectPoint([P[k], P[k + 1], P[k + 2]], i); total++;
          if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) inside++;
        }
      } else {
        const step = Math.max(3, Math.floor(P.length / 3 / 400) * 3);
        for (let k = 0; k < P.length; k += step) {
          const q = projectPoint([P[k], P[k + 1], P[k + 2]], i); total++;
          if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) inside++;
        }
      }
      if (crossing ? inside > 0 : inside === total && total > 0) picked.push(i);
    });
    const pickedSketches: number[] = [];
    if (ordinaryModel && p.profiles?.length) {
      const segTouchesBox = (ax: number, ay: number, bx: number, by: number): boolean => {
        if ((ax < lx && bx < lx) || (ax > hx && bx > hx) || (ay < ly && by < ly) || (ay > hy && by > hy)) return false;
        if ((ax >= lx && ax <= hx && ay >= ly && ay <= hy) || (bx >= lx && bx <= hx && by >= ly && by <= hy)) return true;
        const dx = bx - ax, dy = by - ay;
        let t0 = 0, t1 = 1;
        for (const [pVal, qVal] of [[-dx, ax - lx], [dx, hx - ax], [-dy, ay - ly], [dy, hy - ay]] as const) {
          if (Math.abs(pVal) < 1e-9) { if (qVal < 0) return false; }
          else {
            const r = qVal / pVal;
            if (pVal < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
          }
        }
        return t0 <= t1;
      };
      for (const prof of p.profiles) {
        if (prof.retained) continue;
        let totalPts = 0, insidePts = 0, touched = false;
        for (let ri = 0; ri < prof.rings.length; ri++) {
          const ring = prof.rings[ri];
          const closed = prof.ringClosed?.[ri] ?? true;
          let prevProj: Vec3 | null = null;
          let firstProj: Vec3 | null = null;
          for (const worldPt of ring) {
            if (basis) {
              const depth = (worldPt[0] - basis.eye[0]) * basis.forward[0]
                + (worldPt[1] - basis.eye[1]) * basis.forward[1]
                + (worldPt[2] - basis.eye[2]) * basis.forward[2];
              if (depth <= 1e-4) continue;
            }
            const q = cam.project(worldPt, w, h);
            totalPts++;
            if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) {
              insidePts++;
              touched = true;
            }
            if (crossing && prevProj && segTouchesBox(prevProj[0], prevProj[1], q[0], q[1])) touched = true;
            if (!firstProj) firstProj = q;
            prevProj = q;
          }
          if (crossing && closed && prevProj && firstProj && segTouchesBox(prevProj[0], prevProj[1], firstProj[0], firstProj[1])) {
            touched = true;
          }
        }
        if (crossing ? touched : insidePts === totalPts && totalPts > 0) {
          if (!pickedSketches.includes(prof.id)) pickedSketches.push(prof.id);
        }
      }
    }
    const pickedDirect: string[] = [];
    if (ordinaryModel && p.direct?.length) {
      const segTouchesBoxDirect = (ax: number, ay: number, bx: number, by: number): boolean => {
        if ((ax < lx && bx < lx) || (ax > hx && bx > hx) || (ay < ly && by < ly) || (ay > hy && by > hy)) return false;
        if ((ax >= lx && ax <= hx && ay >= ly && ay <= hy) || (bx >= lx && bx <= hx && by >= ly && by <= hy)) return true;
        const dx = bx - ax, dy = by - ay;
        let t0 = 0, t1 = 1;
        for (const [pVal, qVal] of [[-dx, ax - lx], [dx, hx - ax], [-dy, ay - ly], [dy, hy - ay]] as const) {
          if (Math.abs(pVal) < 1e-9) { if (qVal < 0) return false; }
          else {
            const r = qVal / pVal;
            if (pVal < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
          }
        }
        return t0 <= t1;
      };
      const projectDirectPt = (world: Vec3): Vec3 => {
        if (basis) {
          const depth = (world[0] - basis.eye[0]) * basis.forward[0]
            + (world[1] - basis.eye[1]) * basis.forward[1]
            + (world[2] - basis.eye[2]) * basis.forward[2];
          if (depth <= 1e-4) return [Number.NaN, Number.NaN, -1];
        }
        return cam.project(world, w, h);
      };
      for (const item of p.direct) {
        const P = item.positions;
        if (!P || P.length < 3) continue;
        let total = 0, inside = 0, touched = false;
        if (item.kind === 'surface' && item.indices && item.indices.length >= 3 && P.length / 3 <= 400) {
          const uniqueIdx = new Set(item.indices);
          for (const idx of uniqueIdx) {
            const k = idx * 3;
            if (k + 2 >= P.length) continue;
            const q = projectDirectPt([P[k], P[k + 1], P[k + 2]]);
            total++;
            if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) { inside++; touched = true; }
          }
          if (crossing && !touched) {
            for (let t = 0; t + 2 < item.indices.length && !touched; t += 3) {
              const i0 = item.indices[t] * 3, i1 = item.indices[t + 1] * 3, i2 = item.indices[t + 2] * 3;
              if (i0 + 2 >= P.length || i1 + 2 >= P.length || i2 + 2 >= P.length) continue;
              const q0 = projectDirectPt([P[i0], P[i0 + 1], P[i0 + 2]]);
              const q1 = projectDirectPt([P[i1], P[i1 + 1], P[i1 + 2]]);
              const q2 = projectDirectPt([P[i2], P[i2 + 1], P[i2 + 2]]);
              if (Number.isFinite(q0[0]) && Number.isFinite(q1[0]) && segTouchesBoxDirect(q0[0], q0[1], q1[0], q1[1])) touched = true;
              else if (Number.isFinite(q1[0]) && Number.isFinite(q2[0]) && segTouchesBoxDirect(q1[0], q1[1], q2[0], q2[1])) touched = true;
              else if (Number.isFinite(q2[0]) && Number.isFinite(q0[0]) && segTouchesBoxDirect(q2[0], q2[1], q0[0], q0[1])) touched = true;
            }
          }
        } else {
          const step = Math.max(3, Math.floor(P.length / 3 / 400) * 3);
          let prevQ: Vec3 | null = null;
          for (let k = 0; k + 2 < P.length; k += step) {
            const q = projectDirectPt([P[k], P[k + 1], P[k + 2]]);
            total++;
            if (q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) { inside++; touched = true; }
            if (crossing && item.kind === 'curve' && prevQ && Number.isFinite(prevQ[0]) && Number.isFinite(q[0]) && segTouchesBoxDirect(prevQ[0], prevQ[1], q[0], q[1])) {
              touched = true;
            }
            prevQ = q;
          }
        }
        if (crossing ? (touched || inside > 0) : (inside === total && total > 0)) {
          pickedDirect.push(item.id);
        }
      }
    }
    p.onBoxSelect(picked, additive, pickedSketches, pickedDirect);
  };

  /** Freehand polygon lasso selection (replace / Shift-add / Alt-remove). */
  const lassoSelect = (polygon: readonly (readonly [number, number])[], mode: LassoSelectionMode) => {
    const c = canvas.current!; const w = c.clientWidth, h = c.clientHeight;
    const p = propsRef.current, cam = camera.current;
    cam.aspect = w / Math.max(1, h);
    const ordinaryModel = !p.printActive && !p.camActive && !p.clip && !p.render;
    const basis = ordinaryModel && !cam.ortho ? cam.basis() : null;
    if (renderer.current) syncDisplayedBodies(renderer.current);
    const view = viewState();
    const skipBodies = excludedBodies();
    const bodies = bodiesForMeshPicking();
    const project = (pt: Vec3) => cam.project(pt, w, h);
    const instances = p.printActive ? [] : cursorInstanceCandidates().map(it => ({
      id: it.id,
      hidden: it.hidden,
      ghost: it.ghost,
      bodies: it.bodies,
    }));
    const hit = findLassoEnclosedEntities({
      polygon,
      bodies,
      pickFilter: p.sectionVertexPicking ? 'all' : p.pickFilter ?? 'all',
      hiddenBodies: (ordinaryModel || p.printActive) ? p.hiddenBodies : undefined,
      skipBodies: (ordinaryModel || p.printActive) ? skipBodies : undefined,
      bodyOffsets: view.offsets,
      bodyTransforms: view.transforms,
      eye: basis?.eye,
      forward: basis?.forward,
      project,
      instances,
      instanceTransforms: p.instanceTransforms,
    });
    const subHits = mode === 'remove' && p.selection && (p.pickFilter ?? 'all') === 'all'
      ? enclosedSelectedSubEntities({
          polygon,
          selection: p.selection,
          bodies,
          bodyOffsets: view.offsets,
          bodyTransforms: view.transforms,
          eye: basis?.eye,
          forward: basis?.forward,
          project,
        })
      : { faces: [], edges: [], vertices: [] };
    p.onLassoSelect?.(hit, mode, subHits);
  };

  const onWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    clearHoldSelect();
    if (propsRef.current.placeOnFace?.active && (e.altKey || e.shiftKey)) {
      e.preventDefault();
      propsRef.current.placeOnFace.onSpinWheel(e.deltaY > 0 ? -15 : 15);
      return;
    }
    propsRef.current.onHoverScalar?.(null);
    cancelDragTrim();
    pointCancelRef.current();
    if (drag.current.hit?.kind === 'turn-along' || drag.current.worldAngleDrag) cancelGizmo('invalid-projection');
    if (drag.current.circleChord) drag.current.moved = true;
    const { x, y, w, h } = local(e);
    applyGuardedZoom(wheelZoomFactor(e, propsRef.current.reverseWheelZoom), x, y, w, h); moving.current(); request();
  };

  const endDragTrim = (pointer: number) => {
    if (!trimStroke.terminate(pointer)) return;
    sketchDraft.current.trim = null;
    request();
  };
  const cancelSketchPress = (pointer: number) => {
    endDragTrim(pointer);
    if (pointPress.current?.pointer === pointer) pointCancelRef.current();
    if (drag.current.circleChord?.pointer === pointer) drag.current.moved = true;
  };
  const cancelCameraDrag = () => {
    if (drag.current.mode === 'orbit' || drag.current.mode === 'pan' || drag.current.mode === 'zoom') {
      drag.current = { mode: null, x: 0, y: 0, moved: false };
      if (canvas.current) {
        const spaceHeld = Boolean(propsRef.current.spacePan?.heldRef.current && (propsRef.current.navigationPreferences?.spaceToPan ?? true));
        canvas.current.style.cursor = spaceHeld ? 'grab' : '';
      }
    }
  };
  const onPointerCancel = (e: PointerEvent<HTMLCanvasElement>) => { clearHoldSelect(); cancelGestureRing(); cancelCameraDrag(); cancelSketchPress(e.pointerId); splineCancelOf(e.pointerId); cancelGizmo('pointercancel', e.pointerId); if (direct3dPullOutRef.current?.pointerId === e.pointerId) { clearDirect3dPullOut(); request(); } };
  const onLostPointerCapture = (e: PointerEvent<HTMLCanvasElement>) => { clearHoldSelect(); cancelGestureRing(); cancelCameraDrag(); cancelSketchPress(e.pointerId); splineCancelOf(e.pointerId); cancelGizmo('lostpointercapture', e.pointerId); if (direct3dPullOutRef.current?.pointerId === e.pointerId) { clearDirect3dPullOut(); request(); } };
  const onDoubleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const p = propsRef.current, r = renderer.current;
    if (p.sketch && (p.sketch.tool === 'polygon' || p.sketch.tool === 'arc')) {
      const s = liveShape.current;
      if (s?.kind === 'polygon' && !s.closed && s.points.length >= 2) {
        sketchDraft.current.alignment = null;
        clearPrecisionDraft();
        emit(null, true, 'line-point');
        request();
        return;
      }
    }
    if (p.sketch && p.sketch.tool === 'select' && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('barocss:sketch-canvas-dblclick', {
          detail: { clientX: e.clientX, clientY: e.clientY },
        }),
      );
      return;
    }
    if (!r || p.sketch || p.placing) return;
    if (p.cage) {
      const { x, y, w, h } = local(e), hit = pickCage(p.cage.cage, q => camera.current.project(q as Vec3, w, h), x, y, 'edge', p.cage.pickDepth);
      if (hit) p.onPickCage?.(hit, e.shiftKey, e.altKey ? 'ring' : 'loop');
      return;
    }
    const { x, y, w, h } = local(e);
    if (p.constructionPlanes?.length && p.onDoubleClickConstructionPlane) {
      const hitPlane = hitTestConstructionPlanes(p.constructionPlanes, camera.current, w, h, x, y);
      if (hitPlane) {
        p.onDoubleClickConstructionPlane(hitPlane);
        return;
      }
    }
    const instance = r.pickInstanceFace?.(x, y, camera.current) ?? null;
    if (instance && p.onDoubleClickInstance) {
      p.onDoubleClickInstance(instance.id, instance.body);
      return;
    }
    const { face, edge } = pickAt(r, x, y);
    if (isBandRail(edge)) return;
    if (edge && p.onPickChain) p.onPickChain(edge.body, edge.edge);
    else if (face) (p.onDoubleClickFace ?? (f => p.onPickBody?.(f.body)))(face);
  };
  const onContextMenu = (e: MouseEvent<HTMLCanvasElement>) => e.preventDefault();

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const isCommandDrag = e.dataTransfer.types.includes(DRAG_TYPE);
    const hasFiles = e.dataTransfer.types.includes('Files') && !!propsRef.current.onDropFiles;
    if (!isCommandDrag && !hasFiles) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    if (isCommandDrag) {
      const l = local(e); propsRef.current.onSpot?.(spotAt(l.x, l.y, l.w, l.h), false);
    }
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const isCommandDrag = e.dataTransfer.types.includes(DRAG_TYPE);
    const files = e.dataTransfer.files?.length ? Array.from(e.dataTransfer.files) : [];
    if (!isCommandDrag && (!files.length || !propsRef.current.onDropFiles)) return;
    e.preventDefault();
    const l = local(e);
    const spot = spotAt(l.x, l.y, l.w, l.h);
    if (isCommandDrag) {
      propsRef.current.onSpot?.(spot, true);
    } else if (files.length) {
      propsRef.current.onDropFiles?.(files, spot);
    }
  };

  return {
    canvasHandlers: { onPointerDown, onPointerMove, onPointerLeave, onPointerUp, onPointerCancel, onLostPointerCapture, onDoubleClick, onWheel, onContextMenu },
    placementHandlers: { onDragOver, onDrop },
    overlay: { drag, gizmoHot, valueBox, sketchDraft, direct3dPullOut: direct3dPullOutRef, twoPointHover, bezierDraft, ellipseDraft, carc, liveShape, toolView, projector },
    gestureRing, cancelGestureRing, cancelGizmo, checkWorldAngleSource, listenForSketchKeys, resetSketchTool, startSketchPrimitiveAt,
    sketchPointFromClient: (event: { clientX: number; clientY: number }, plane: SketchPlane) => {
      const { x, y, w, h } = local(event);
      return sketchPoint(x, y, w, h, plane);
    },
    pointDragPreview: (sketch: SketchState | null) => {
      const press = pointPress.current;
      return press?.active && press.owner === sketch && press.doneIndex === undefined ? press.last ?? press.outline : null;
    },
    pointDragDonePreview: (sketch: SketchState | null) => {
      const press = pointPress.current;
      return press?.active && press.owner === sketch && press.doneIndex !== undefined
        ? { doneIndex: press.doneIndex, shape: press.last ?? press.outline }
        : null;
    },
    dragTrimPreview: () => canvas.current ? trimStroke.preview(trimOwner(), pointerFrame) : null,
    findHiddenUnderCursor: () => {
      const c = canvas.current;
      if (!c) return null;
      const w = Math.max(1, c.clientWidth), h = Math.max(1, c.clientHeight);
      const p = lastPointerRef.current ?? { x: w / 2, y: h / 2, w, h };
      return findHiddenAt(p.x, p.y, w, h);
    },
  };
}
