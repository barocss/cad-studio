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
  buildCentreArcCommitFromPrecision,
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
import type { DirectInstanceDragTarget } from '../assembly/directInstanceDrag';
import type { InstanceDrag } from '@barocss/cad-model/assembly';
import { edgePickRadius } from './edgePickRadius';
import type { Analysis } from './analysis';
import type { CurvatureProbeSample } from './surfaceAnalysisMetrics';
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
  analysis?: Analysis | null;
  onCurvatureProbe?(sample: CurvatureProbeSample | null): void;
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
  canvasVectorNetwork?: {
    readonly onPrimitiveFinished?: (origin: string, shiftKey: boolean) => void;
    readonly centerRectangleMode?: boolean;
    readonly onUpdateSketch?: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  };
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
  /** Direct 3D viewport body drag for any non-grounded assembly instance (selected or unselected, #1625). */
  directInstanceDrag?: {
    resolveTarget(instanceId: string): DirectInstanceDragTarget | null;
    onStart(instanceId: string, pointerId: number): void;
    onDrag(instanceId: string, drag: InstanceDrag, done: boolean, pointerId: number): void;
    onCancel(instanceId: string, pointerId: number): void;
  } | null;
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
  onSketchShape(shape: SketchShape | null, fresh?: boolean, origin?: 'line-point' | 'spline-point' | 'rectangle-start' | 'rectangle-preview' | 'rectangle-finish' | 'circle-start' | 'circle-preview' | 'circle-finish' | 'slot-start' | 'slot-preview' | 'slot-finish' | 'ellipse-finish' | 'centre-arc-finish' | 'arc-start' | 'arc-preview' | 'arc-finish' | 'placement-cancel'): void;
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
  /** Plain Enter during fit-point spline drawing commits placed fit points (excluding live hover cursor). */
  onSketchFinishSpline?(settled: SketchShape): void;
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
  onPickCageMany?(hits: readonly CageHit[], additive: boolean): void;
}

export interface PointerInput {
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

export interface PointerDrag {
  mode: 'orbit' | 'pan' | 'zoom' | 'gizmo' | 'direct-instance' | 'box' | 'lasso' | 'tool' | 'spline' | 'gesture-arm' | 'gesture-ring' | null;
  x: number;
  y: number;
  moved: boolean;
  x0?: number;
  y0?: number;
  pointerId?: number;
  /** Armed direct body drag for an unselected or selected non-grounded assembly instance (#1625). */
  directInstanceTarget?: DirectInstanceDragTarget;
  directInstanceLastDrag?: InstanceDrag;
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
export function sameHover(a: ViewportHover, b: ViewportHover): boolean {
  if (!sameRef(a.face, b.face) || !sameRef(a.edge, b.edge)) return false;
  const p = a.vertex ?? null, q = b.vertex ?? null;
  return p === q || (!!p && !!q && p.body === q.body && p.at[0] === q.at[0] && p.at[1] === q.at[1] && p.at[2] === q.at[2]);
}
/** Whether two gizmo hits are the same part of the gizmo. */
export function sameGizmoHit(a: GizmoHit | null, b: GizmoHit | null): boolean {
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

export function circleRadiusAt(centre: readonly number[], point: readonly number[], snapped: boolean, step = 1): number {
  const radius = Math.hypot(point[0] - centre[0], point[1] - centre[1]);
  if (snapped) return radius;
  const grid = step > 0 ? step : 0.001;
  const minR = Math.max(0.01, Math.min(1, grid));
  return Math.max(minR, Math.round(Math.round(radius / grid) * grid * 10000) / 10000);
}

export const authoredSnapPoint = ([x, y]: [number, number]): [number, number] =>
  [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];

export function slotRadiusAt(a: readonly number[], b: readonly number[], point: readonly number[], snapped: boolean, step = 1): number {
  return computeSlotRadiusFromPoint(a, b, point, snapped, step);
}

