import { pmiGpuTextBounds, type PmiGpuCommit } from './pmiGpuBounds';
import { DEFAULT_SIX_DOF_PREFERENCES } from './navigationPreferences';
import {
  publishSixDofRuntimeStatus,
  registerSixDofWebHidRequester,
} from './sixDofStatusStore';
import type { StudioSixDofController } from './sixDofViewportController';
import { canvasPlaneToWorld, type DocPlane, type StudioDoc } from '@barocss/cad-model/doc';
import { hasActiveExpressionEditor, tryInsertDimensionReference, type StagedDimensionPromotion } from '../app/expressionReferenceBridge';
import { isDefaultPlane, type SketchShape } from '@barocss/cad-model/sketch';
import type { FilletEndpoints } from '../app/filletEndpoints';
import type { FilletPickedEdgeHighlight } from '../app/filletPickedEdgeHighlight';
import type { ExplodeTrailSegment } from './assemblyExplode';
import type { TnpGhostReattachAction, TnpGhostViewportTarget } from '../app/tnpGhostOverlay';
import { useViewportSketchFraming } from './useViewportSketchFraming';
import { ContinuityLocation } from './ContinuityLocation';
import {
  computeCalloutPosition,
  ErrorDiagnosticCallout,
  ErrorDiagnosticSvgOverlay,
  type ErrorDiagnosticActions,
} from './ErrorDiagnosticOverlay';
import { MeshDefectOverlay } from './MeshDefectOverlay';
import type { MeshDefectMarker } from '../ui/meshRepairDefectModel';
import type { ResolvedFeatureDiagnostic } from '../app/featureDiagnostic';
import type { EdgeCurvatureMeasurement } from '@barocss/cad-model/engine/edgeCurvature';
import { CurvatureComb } from './CurvatureComb';
import { ConstructionPlanesOverlay, type ConstructionPlaneVisual } from './constructionPlanes';
import { projectOverlaySegment } from './curvatureCombSegments';
import type { CurvatureOverlay } from '../app/useEdgeCurvature';
import type { MarkHandlers } from '../ui/SketchMarks';
import { viewportRecoveryHost, type ViewportRecoveryNotice } from './viewportRecovery';
import type { ClearanceDisplay } from './clearanceDisplay';
import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, forwardRef, memo } from 'react';
import { countRender } from '../devRenders';
import type { CamDisplay } from './camDisplay';
import type { OverlayDrawing } from './overlayDrawing';
import { camStockBounds } from './camOverlayGeometry';
import type { ModelAnnotation } from '@barocss/cad-model/drawing/annotations3d';
import { pmiDrawings, pmiFacingKey, pmiLabels } from './pmiGeometry';
import { pmiSvgAnchorVisible, pmiSvgCameraKey, pmiSvgTextBounds, type PmiSvgCommit } from './pmiSvgBounds';
import { printSceneBounds } from './printProjection';
import { mergeBounds } from '../skeleton/skeletonBounds';
import { boundsOfProfilesAndPlanes } from './viewportSceneShared';
import { usePrintViewport } from './usePrintViewport';
import type { BodyResult } from '@barocss/cad-model/engine';
import { composeArcSweepExterior } from '@barocss/cad-model/engine/arcSweepExteriorDetail';
import type { BoundedDisplayMesh, CylinderDisplayTier, Vec3 } from '@barocss/cad-model/engine';
import { OrbitCamera } from './camera';
import { resolvePickPixel } from './pickPixelCoords';
import { copyInspectionCamera } from '../app/namedInspection';
import { orthographicSketchScale } from './sketchOutlinePick';
import { sweepCylinderScale } from './cylinderProjection';
import { modelFitArea, stageVisibleBox } from './modelFitArea';
import type { FrameCost } from './frameCost';
import { PROPOSAL_ADDED, PROPOSAL_CHIP_STEP, PROPOSAL_REMOVED, Renderer, proposalChips, type DisplayMode, type DisplayModeStatus, type EdgeRef, type FaceRef, type InstanceItem, type MouldShown, type OverlayLabels, type OverlayLines, type OverlayPoints, type SectionHatch, type ThemeName, type ViewBackend, type ViewRenderer, type ViewState, type RenderPathTraceSession } from './renderer';
import type { CanvasVisual, ConnectionHighlights, IsolationContextMode, PeekHiddenTarget } from './viewportSceneShared';
import type { HiddenCursorHit } from './hiddenUnderCursor';
import type { ScalarMap } from './scalarMaps';
import { analysisKeyOf } from './analysis';
import { GpuRenderer } from './gpuRenderer';
import type { RenderCamera, SimulationStudyDoc } from '@barocss/cad-model/doc';
import { FeaBoundaryOverlay } from './FeaBoundaryOverlay';
import type { DirectDisplay } from '@barocss/cad-model/engine';
import { directBezierDisplay } from './directBezierDisplay';
import { regionMesh, type ToolRegion } from '@barocss/cad-model/app/holeRegion';
import { toWorld, type SketchPlane } from '@barocss/cad-model/sketch';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Info, Pencil, Pin, X } from 'lucide-react';
import type { CurvatureProbeSample } from './surfaceAnalysisMetrics';
import type { PinnedMeasureDimension } from '../app/pinnedMeasureDimensions';
import {
  projectMeasureAngleGeometry,
  projectMeasureDistanceGeometry,
  projectMeasureEdgeLengthGeometry,
  type MeasureOverlay,
} from './measureOverlayModel';
import {
  computeMeasure3dPullOutOffset,
  projectMeasure3dPulledGeometry,
} from './dimension3dPullOut';
import { handleLayout, type FeatureHandle } from './gizmo';
import { gizmoMarks } from './GizmoMarks';
import { buildInterferenceOverlaySegments, type InterferenceBox3D } from '../assembly/liveJointInterference';
import { contactStopMarks } from './ContactStopMarks';
import type { ContactStopFeedback } from './gizmoContactStop';
import { HandleValueBox } from './HandleValueBox';
import { projectBodyEdgeOverlay } from './edgeHighlightOverlay';
import {
  buildMateConnectorTriadFromFace,
  DEFAULT_MATE_TRIAD_ORIENTATION,
  type MateTriadOrientation,
} from '../assembly/mateConnectorTriad';
import { humanizeBrepFaceLabel } from '../ui/brepFaceLabel';
import { InlineModelDimension } from '../ui/InlineModelDimension';
import type { ModelSketchDimCallout } from './modelSketchDimensions';
import { SketchCornerSizeHandle } from './SketchCornerSizeHandle';
import { ViewCube } from './ViewCube';
import { CAGE_LINE_KEYS, CageMarks, cageLines, cagePoints } from './CageMarks';
import type { CageMode, CageSelection, StudioCage } from '@barocss/cad-model/subd/cageEdit';
import type { CageValidation } from '@barocss/cad';
import type { Analysis } from './analysis';
import { recordCanvas } from './recordVideo';
import type { SketchBandCache } from './sketchOverlay';
const fmtLen = (v: number) => String(Math.round(v * 10) / 10);
import { modelSketchSnaps, type ModelSketchSnaps } from './modelSketchSnaps';
import type { ModelSnapTarget2D } from '../sketch/sketch2dTransform';
import type { CanvasVectorTool, SymmetryAxis } from '../sketch/canvasVectorNetwork';
import type { SketchDiagnosticRepairAction, SketchDiagnosticsReport } from '../sketch/sketchDiagnostics';
import type { InSketchExtrudePreviewState } from '../sketch/sketchRegionShade';

const CanvasVectorNetworkOverlay = lazy(() =>
  import('../ui/CanvasVectorNetworkOverlay').then(m => ({ default: m.CanvasVectorNetworkOverlay })),
);
const QuadViewportOverlay = lazy(() =>
  import('../ui/QuadViewportOverlay').then(m => ({ default: m.QuadViewportOverlay })),
);
import {
  getVisiblePanes,
  type QuadViewportState,
  type ViewportPaneProjection,
} from './quadViewportLayout';
import type { PaneCameraGesture } from '../ui/QuadViewportOverlay';
import type { SpatialReviewPin } from '../collab/spatialReviewPins';
import { useSketchLengthLabelLayout } from './sketchLengthLabelLayout';
import { createConstraintInspection, type ConstraintInspectionStore } from '../sketch/constraintInspection';
import { useStoreValue } from '../state/valueStore';
import type { OverlaidLine } from '../sketch/overlaidLines';
import type { SketchOpenEnd } from '../sketch/openEnds';
import { banding, cutting, picking, useViewportPointerInput, type ViewportHover, type ViewportPointerProps } from './viewportPointerInput';
import { DEFAULT_MOUSE_GESTURE_PREFERENCES } from './mouseGestureRing';
import { MouseGestureRingOverlay } from './MouseGestureRingOverlay';
import type { PlaceOnFaceIndicator } from './placeOnFaceSurface';
import { projectSelectOtherPreview } from './selectOther';

import type { SketchState } from '@barocss/cad-model/sketch';
export type { SketchTool, SketchShape, SketchAnchor, SketchState, Make } from '@barocss/cad-model/sketch';
export type { FeatureHandle, TransformGizmo } from './gizmo';
export { DRAG_TYPE, instancePickFields } from './viewportPointerInput';

export interface ViewportHandle {
  /** Frames everything, or the box given (the picked bodies). */
  fit(box?: { min: Vec3; max: Vec3 }): void;
  /** Frames the scene only if `box` (or current scene bounds) lies completely outside the viewport (#574). */
  fitIfOffscreen?(box?: { min: Vec3; max: Vec3 }): boolean;
  setView(name: Parameters<OrbitCamera['setView']>[0]): void; toggleOrtho(): boolean; camera: OrbitCamera;
  startSketchPrimitiveAt(owner: SketchState, at: [number, number]): boolean;
  /** A straight view onto the sketch plane, framing its rectangle (plane coordinates) in the area not covered by `insets` (CSS px). */
  frameSketch(min: [number, number], max: [number, number], plane: SketchPlane): void;
  frameActiveSketch(min: [number, number], max: [number, number], plane: SketchPlane): boolean;
  faceActiveSketch(): void;
  setTheme(name: ThemeName): void; setAo(on: boolean): void;
  /** The frame as a PNG (WebGPU only). */
  capture(): Promise<Blob | null>;
  /** Start a progressive 640-pixel-wide WebGPU path-tracing session (with optional temporal reprojection). */
  createRenderPathTrace(options?: { temporalReprojection?: boolean }): Promise<RenderPathTraceSession>;
  /** Push the live viewport camera into an active path-tracing session without rebuilding the BVH. */
  syncRenderPathTraceCamera?(session: RenderPathTraceSession): Promise<void>;
  /** Read-only GPU-driven large-assembly batching & culling stats. */
  meshAssemblyGpuDrivenStats?(): import('./meshAssembly').MeshAssemblyGpuDrivenStats | null;
  /** A WebM of `count` frames at `fps`, frame i drawn by `draw(i)` first (RS2: a motion, the Render turntable). */
  recordVideo(
    count: number,
    fps: number,
    draw: (i: number) => void,
    postDraw?: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, frameIndex: number) => void,
  ): Promise<Blob>;
  /** The camera as render settings keep it, and back. */
  /** Pick one visible surface for Render focus. Null means background/cancel; the return value cancels the pick. */
  pickRenderFocus(done: (focus: number | null) => void): () => void;
  getCamera(): RenderCamera;
  setCamera(c: RenderCamera): void;
  /** Toggle fast interactive shading (skipping screen-space AO/contact shadows) during playback; false settles full quality. */
  setAnimating?(active: boolean): void;
  /** Which renderer draws: WebGPU, the WebGL2 fallback, or none yet. */
  readonly backend: ViewBackend | null;
  /** Display capability diagnosis; unsupported requests retain the prior mode and section state. */
  getDisplayModeStatus(): DisplayModeStatus | null;
  /** The engine's overlay lines shown, segments a key (G7; WebGPU; for the flow). */
  overlayLines(): Record<string, number>;
  /** The engine's overlay labels' texts, a key (G15; WebGPU; for the flow). */
  overlayTexts(): Record<string, string[]>;
  /** G25: the GPU device for the analyses' compute passes (WebGPU only), else null. */
  computeDevice(): object | null;
  /** O10: count each body's draws in the frames drawn (off by default; read-only — nothing drawn changes). */
  trackFrameCost(on: boolean): void;
  /** O10: the last frame tracked in each display mode, for the bodies shown now (work counts, not time; empty before a renderer). */
  frameCosts(): Partial<Record<DisplayMode, FrameCost>>;
  /** Raycast hidden and ghosted base bodies or instances under the latest pointer cursor. */
  findHiddenUnderCursor(): HiddenCursorHit | null;
}

/** Where a new shape stands: a point on the ground or on an upward face, and that surface's normal. */
/** `hole`: placed at a round hole's rim — its diameter, its depth along the axis, and whether it runs through the body. */
export interface Spot { point: Vec3; normal: Vec3; hole?: { d: number; depth: number; through: boolean } }
/**
 * A robot's tool or sensor frame as the viewport draws it (G13, O12): `o` its origin (mm, assembly coordinates), `R` row-major
 * with its columns the frame's X, Y and Z (Z = [R[2], R[5], R[8]]), `kind` its label's colour.
 */
export interface FrameTriad { name: string; kind?: 'tool' | 'sensor'; o: Vec3; R: readonly number[] }

const NO_CONSTRAINT_INSPECTION = createConstraintInspection();

interface Props extends ViewportPointerProps, MarkHandlers {
  /** Active Studio light/dark theme so viewport remounts (e.g. error-boundary recovery) preserve the user's theme (#1855). */
  theme?: ThemeName;
  modelUnavailable?: boolean;
  /** One session-owned camera/mask commit. Visibility is composed by App, never here. */
  inspectionTransaction?: { token: object; camera: RenderCamera } | null;
  onInspectionCamera?(camera: RenderCamera): void;
  /** Fires when user input or view controls explicitly change the viewport camera. */
  onUserCameraInteract?(): void;
  curvatureComb?: CurvatureOverlay | null;
  constructionPlanes?: readonly ConstructionPlaneVisual[];
  onPickConstructionPlane?(plane: ConstructionPlaneVisual, additive: boolean): boolean;
  onDoubleClickConstructionPlane?(plane: ConstructionPlaneVisual): void;
  filletEndpoints?: FilletEndpoints | null;
  filletPickedEdgeHighlight?: FilletPickedEdgeHighlight | null;
  filletBottleneckHighlight?: readonly [Vec3, Vec3][] | null;
  explodeTrails?: readonly ExplodeTrailSegment[] | null;
  continuityLocation?: EdgeCurvatureMeasurement | null;
  errorDiagnostic?: ResolvedFeatureDiagnostic | null;
  errorDiagnosticActions?: ErrorDiagnosticActions;
  meshDefectMarkers?: readonly MeshDefectMarker[];
  constraintInspection?: ConstraintInspectionStore;
  overlaidLine?: OverlaidLine;
  openEnds?: readonly SketchOpenEnd[];
  /** G23 CNC: the preview's stock, paths, remaining stock and tool (world coordinates), beside the native bodies. */
  camDisplay?: CamDisplay | null;
  pcbDrawings?: readonly OverlayDrawing[] | null;
  pcbFitLabels?: readonly { text: string; at: readonly [number, number, number] }[] | null;
  annotationSelected?: string | null;
  /** Appearance only, on ordinary modelling solids; no document or selection store is created. */
  displayMode?: DisplayMode;
  /** The application's session request, before an unsupported scope falls back to the default. */
  requestedDisplayMode?: DisplayMode;
  displayModeReason?: string;
  /** Overlay triangle wireframe + open boundary rims on faceted mesh bodies (default true). */
  showMeshWireframe?: boolean;
  /** Show the 3D ground reference grid (default true). */
  showGrid?: boolean;
  /** Active document display length unit ('mm' | 'inch') for 3D ground grid spacing (#580). */
  units?: 'mm' | 'inch';
  /** Deterministic set of body keys known to be faceted/imported mesh bodies. */
  meshBodyKeys?: ReadonlySet<string>;
  /** Session snapshot of placed instance IDs to keep opaque; undefined restores the ordinary view. */
  isolatedInstances?: readonly string[];
  /** Base bodies kept opaque/pickable when isolating. */
  isolatedBodies?: ReadonlySet<number>;
  /** How non-isolated parts render while isolating ('hide' | 'ghost' | 'wireframe'). */
  isolationContextMode?: IsolationContextMode;
  /** Temporary peek highlight target for a hidden/ghost body under cursor. */
  peekTarget?: PeekHiddenTarget | null;
  clearance?: ClearanceDisplay | null;
  /** Reports backend capability failures to the existing application controls. */
  onDisplayModeStatus?(status: DisplayModeStatus): void;
  onRecoveryNotice?(notice: ViewportRecoveryNotice): void;
  onProjectionChange?(orthographic: boolean): void;
  /** Which renderer draws, once one has started (G10: what WebGL2 does not draw is said in the app). */
  onBackend?(backend: ViewBackend): void;
  selection: { faces: FaceRef[]; edges: EdgeRef[]; bodies: number[] };
  /** Keep the Band rail within viewport selection while other tools own model picks. */
  bandRailPicking?: boolean;
  ghost: Set<number>;
  /** Bodies' own colours by index (StudioDoc.bodies). */
  bodyColors?: Map<number, [number, number, number]>;
  bodyMaterials?: Map<number, string>;
  bodyLookKeys?: Map<number, string>;
  /** Per-body surface opacity in [0.1, 1] by index (StudioDoc.bodies). */
  bodyOpacities?: Map<number, number>;
  faceColors?: Map<number, Map<number, [number, number, number]>>;
  hoverBody?: number | null;
  /** Enable Onshape-style hover Mate Connector Triad overlay (F flip Z, Q rotate 90°) in Assemble mode. */
  assembleMateConnectors?: boolean;
  /** Read-only accepted base-part COM; SVG display only, not a pick/snap target. */
  centreOfMass?: Vec3 | null;
  /** Live curvature analysis surface hover/click probe readout (#1755). */
  curvatureProbe?: CurvatureProbeSample | null;
  /** Callback invoked on pointer hover/leave during Curvature Analysis (#1755). */
  onCurvatureProbe?(sample: CurvatureProbeSample | null): void;
  /** Place on Face surface contact point + outward normal indicator (#1185). */
  placeOnFaceIndicator?: PlaceOnFaceIndicator | null;
  /** A measured distance: a dimension line between the closest points. */
  measureLine?: { a: Vec3; b: Vec3; label: string } | null;
  /** Structured 3D viewport measurement overlay (distance, angle, diameter) rendered on both WebGPU & WebGL2 (#292). */
  measureOverlay?: MeasureOverlay | null;
  /** Click-to-drive handler for active 3D distance pills (body-translate or parallel-face, numeric or parameter expression). */
  onDriveMeasureDistance?(targetInput: number | string): { ok: true } | { error: string };
  /** Multi-pinned 3D canvas dimensions kept visible simultaneously across picks. */
  pinnedMeasureDimensions?: readonly PinnedMeasureDimension[];
  /** ID of the pinned 3D dimension currently being inspected by the active Measure tool (to avoid duplicate overlapping pills). */
  activeMeasurePinId?: string | null;
  /** True when the active 3D measurement can be pinned onto the canvas. */
  canPinActiveMeasure?: boolean;
  /** Pin the active 3D measurement onto the canvas. */
  onPinActiveMeasure?(): void;
  /** Pin the active 3D measurement with an explicit 3D pull-out `offsetVec` and return the pinned item. */
  onPinActiveMeasureWithOffset?(offsetVec?: Vec3): PinnedMeasureDimension | null;
  /** Update the 3D world-space pull-out `offsetVec` of a pinned 3D canvas dimension by id. */
  onUpdatePinnedMeasureOffset?(id: string, offsetVec: Vec3): void;
  /** Remove a single pinned 3D canvas dimension by id. */
  onRemovePinnedMeasure?(id: string): void;
  /** Re-open MeasurementInspector for a pinned 3D canvas dimension by id. */
  onInspectPinnedMeasure?(id: string): void;
  /** Inline-edit driving distance handler for a pinned 3D canvas dimension (numeric or parameter expression). */
  onDrivePinnedMeasure?(id: string, targetInput: number | string): { ok: true } | { error: string };
  /** The robot's tool and sensor frames at the pose shown (G13): a triad each — X red, Y green, Z blue — and its name.
   *  `frameSize`: the axes' length (mm). */
  frames?: readonly FrameTriad[];
  frameSize?: number;
  /** Corners picked (shown as rings). */
  pickedVertices?: { body: number; at: Vec3 }[];
  /** True when Modeless Quick Draw is active on a 3D planar face (#198) so closed regions highlight immediately. */
  quickDrawActive?: boolean;
  /** CAD stability grade tone for active sketch entity color coding (#202). */
  sketchStabilityTone?: 'idle' | 'fully-defined' | 'under-defined' | 'over-constrained';
  /** Deletes a sketch constraint directly when clicking its on-canvas glyph (#202). */
  onRemoveConstraintGlyph?(constraintId: string): void;
  /** Auto-snaps an empty 3D-space sketch's active plane to the planar 3D face under the cursor (SketchUp/Shapr3D style). */
  onAutoSnapSketchPlane?(plane: SketchPlane): void;
  /** Camera-projected Vector Network overlay + bottom-center 2D Sketch Tool Dock (#83/#90/#93/#94/#95/#101). */
  canvasVectorNetwork?: {
    readonly activeMode: CanvasVectorTool | null;
    readonly snapStep: number;
    readonly symmetryAxis: SymmetryAxis;
    readonly selectedShapeIndices: readonly number[];
    readonly hoveredShapeIndex?: number | null;
    readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
    readonly onChangeMode: (next: CanvasVectorTool | null) => void;
    readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
    readonly onTriggerTraceImage: () => void;
    readonly onOpenParametricProfile?: (kind: import('@barocss/cad-model/sketch').ParametricSketchProfileKind) => void;
    readonly onSelectSketchTool: (tool: SketchState['tool']) => void;
    readonly onToggleConstruction: () => void;
    readonly onClearProfile: () => void;
    readonly onCycleSnapStep: () => void;
    readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
    readonly onCommitSketchHistory?: (before: SketchState, after: SketchState) => void;
    readonly onNotify?: (title: string, hint?: string) => void;
    readonly toolLocked?: boolean;
    readonly onToggleToolLocked?: () => void;
    readonly centerRectangleMode?: boolean;
    readonly onChangeCenterRectangleMode?: (next: boolean) => void;
    readonly instantSizingIndex?: number | null;
    readonly onClearInstantSizing?: () => void;
    readonly autoPathEditTarget?: number | null;
    readonly onConsumeAutoPathEdit?: () => void;
    readonly onPrimitiveFinished?: (origin: string, shiftKey: boolean) => void;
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
    readonly onDeclareParameter?: (name: string, value: number, rawExpr: string | null) => void;
    readonly fileName?: string;
  };
  /** A box drawn dashed round what is picked (or the part), with its size. */
  boundsBox?: { min: Vec3; max: Vec3; label: string } | null;
  /** Bodies moved by an offset (the Render workspace's animation), by body index. */
  offsets?: Map<number, Vec3>;
  /** Bodies shown moved while a gizmo drags them (by body index; see ViewState.transforms). */
  transforms?: Map<number, Float64Array> | null;
  /** The selected Direct curves and surfaces. */
  directSelection?: string[];
  /** Cosmetic thread rings (line segments). */
  threads?: Float32Array;
  /** A surface analysis look on the bodies (zebra stripes, curvature map), or none. */
  analysis?: Analysis | null;
  /** See-through regions of the tool being placed or edited (a hole's whole cylinder). */
  regions?: ToolRegion[];
  /** A workspace map's voxel centres (RM9b), each with its manipulability as a share of the best, 0…1: dots coloured by it. */
  cloud?: { at: Vec3; t: number }[] | null;
  /** Parametric Reference Canvases (PNG/JPEG/SVG images anchored on origin/construction/planar faces). */
  canvases?: readonly CanvasVisual[];
  /** Live Canvas-to-Sketch contour preview shapes drawn over the canvas plane. */
  tracePreview?: { plane: DocPlane; shapes: readonly SketchShape[] } | null;
  /** Drag-and-drop external files onto the viewport (for example PNG/JPEG/SVG Reference Canvas images). */
  onDropFiles?: (files: readonly File[], spot: Spot | null) => void;
  /** Drawings' reference underlays (O68), in the world: polylines and texts (each with its baseline and up directions), drawn thin and grey, not picked. */
  underlays?: { id: string; lines: Vec3[][]; texts: { at: Vec3; dir: Vec3; up: Vec3; text: string; height: number }[] }[];
  pickedPole?: string | null;
  /** Placed instances of other parts, and the selected ones. */
  instances?: InstanceItem[];
  meshAssembly?: readonly import('./meshAssembly').MeshAssemblyBatch[];
  /** Instances shown moved (posed by the joints, exploded) by a matrix each (column-major 4 × 4), the rest as placed (G1). */
  instanceTransforms?: ReadonlyMap<string, Float64Array>;
  /** The hatch on the cut as lines (G19.3): WebGL2's clipped caps, the exact section's cut faces. */
  sectionHatch?: SectionHatch | null;
  /** Analysis maps on the bodies (G6), and the value under the pointer as it moves over them (null off them). */
  scalarMaps?: readonly ScalarMap[] | null;
  /** Active FEA study for 3D load arrows & fixed support markers across CPU & WebGPU viewports (#1570). */
  feaBoundaryStudy?: SimulationStudyDoc | null;
  /** The mould's parting loops and halves (G6), or none. */
  mould?: MouldShown | null;
  /** Isoclines drawn with the draft map (G6), or none. */
  isoclines?: readonly { points: readonly Vec3[]; closed: boolean }[] | null;
  /** A shown proposal's added and removed material (G12; WebGPU), or none. */
  proposal?: import('../engine/client').ProposalOverlay | null;
  instanceSelection?: string[];
  /** RS2: the links in contact as a motion plays (instance ids; BASE, the part's own bodies), marked in the error colour. */
  contactLinks?: readonly string[];
  /** Assembly Steps: visible mate partner bodies and base highlighted in amber ACCENT (read-only). */
  connectionHighlights?: ConnectionHighlights | null;
  /** Assembly Steps: 3D connector segments (`6*k`) and endpoint dots (`3*m`) across mating interfaces. */
  stepConnectionOverlay?: { segments: readonly number[]; points: readonly number[] } | null;
  /** Faces of instances shown picked (mate faces). */
  instanceFaces?: { id: string; body: number; face: number }[];
  /** An instance shown moved while the gizmo drags it (see assembly/drag.ts previewMatrix). */
  instancePreview?: { id: string; matrix: Float64Array } | null;
  /** Live Contact Stop visual feedback while gizmo drag contacts a wall or body (#1186). */
  contactStopFeedback?: ContactStopFeedback | null;
  /** 3D red interference overlap boxes highlighted in both WebGPU & CPU renderers (#1625). */
  interferenceHighlights?: readonly InterferenceBox3D[] | null;
  /** Active document parameters for evaluating Equation Curve sketch overlays. */
  sketchParameters?: Readonly<Record<string, number>>;
  /** Resolved axis-aligned bounds of currently visible skeletons so standalone/extending skeletons frame on Fit-to-View. */
  skeletonBounds?: { min: Vec3; max: Vec3 } | null;
  /** True while Space-hold Pan is active for viewport cursor feedback. */
  spacePanActive?: boolean;
  /** Driving sketch dimensions projected into 3D model view for direct inline editing (#1329). */
  modelDims?: readonly ModelSketchDimCallout[];
  modelDimEdit?: { sketchIndex: number; key: string; error?: string | null } | null;
  modelDimParams?: Readonly<Record<string, number>>;
  modelDimDoc?: Pick<StudioDoc, 'parameters' | 'parameterExpressions' | 'drivenDimensions' | 'nodes'>;
  onOpenModelDim?(callout: ModelSketchDimCallout): void;
  onCommitModelDim?(callout: ModelSketchDimCallout, raw: string, promotions?: readonly StagedDimensionPromotion[]): boolean | void | Promise<boolean | void>;
  onCancelModelDim?(): void;
  /** Synchronized multi-camera viewport split state mounted strictly inside .viewport (#91). */
  quadViewport?: {
    state: QuadViewportState;
    geometryBufferCount: number;
    onChangeState(next: QuadViewportState): void;
  } | null;
  /** 3D spatial review pins projected onto the live viewport canvas (#87). */
  reviewPins?: readonly SpatialReviewPin[];
  onSelectReviewPin?(pin: SpatialReviewPin): void;
  /** 3D TNP broken/candidate topological reference dashed ghost highlights + 1-click Re-Attach anchor pills (#1122). */
  tnpGhostTargets?: readonly TnpGhostViewportTarget[];
  onRebindTnpGhost?(action: TnpGhostReattachAction): void;
}
export type ViewportProps = Props;

export function displayModeScope(props: Props): string | undefined {
  if (props.render) return 'CAD display modes are available in Model view.';
  if (props.analysis || props.scalarMaps?.length) return 'CAD display modes are not available with analysis.';
  if (props.mould) return 'CAD display modes are not available with mould displays.';
  if (props.proposal || props.direct?.length) return 'CAD display modes are not available with direct geometry or proposal previews.';
  if (props.instancePreview) return 'CAD display modes are not available while an instance is dragged.';
  if (props.sketch || props.cage || props.tool || props.regions?.length)
    return 'CAD display modes are not available while a sketch, cage or tool is being edited.';
}
/** Copy the current placed selection so later selection changes cannot change the isolated view. */
export function snapshotInstanceIsolation(selected: readonly string[], placed: readonly Pick<InstanceItem, 'id' | 'bodies'>[]): readonly string[] | undefined {
  const visible = new Set(placed.filter(item => item.bodies.length > 0).map(item => item.id));
  const snapshot = [...new Set(selected.filter(id => visible.has(id)))];
  return snapshot.length ? snapshot : undefined;
}
/** Diagnose the actual bridge, rather than rejecting a backend that now draws and picks instances. */
export function instanceDisplayStatus(status: DisplayModeStatus | null, renderer: Pick<ViewRenderer, 'setInstances' | 'pickInstanceFace'> | null, hasInstances: boolean): DisplayModeStatus | null {
  if (!status || !hasInstances) return status;
  if (typeof renderer?.setInstances !== 'function' || typeof renderer?.pickInstanceFace !== 'function')
    return { ...status, supported: false, reason: 'Instance rendering requires the renderer instance bridge.' };
  return status;
}
/**
 * The overlay lines' looks (G7), as styles.css drew them in SVG; depth-tested now, their hidden parts faint (SVG drew them
 * all alike) — a measure line between two faces runs through the body.
 */
const BBOX_LOOK = { color: '#7fb2f0', width: 1.2, opacity: 0.85, dash: [5, 4] as const, hidden: 0.6 };
const ACCENT_OF: Record<ThemeName, string> = { dark: '#3b82f6', light: '#2563eb' };
const UNDERLAY_LOOK = { color: '#8a93a3', width: 0.75, opacity: 0.7, hidden: 0.35 };
/** G15: the readout chips (styles.css .dim-chip and .dim-text a theme), and the underlays' texts (.underlay-text). */
const CHIP_LOOKS: Record<ThemeName, Pick<OverlayLabels, 'color' | 'chip'>> = {
  dark: { color: '#f1f4f9', chip: { fill: '#181b21', border: '#3b82f6', padding: 4 } },
  light: { color: '#111827', chip: { fill: '#ffffff', border: '#2563eb', padding: 4 } },
};
const chipLook = (theme: ThemeName) => CHIP_LOOKS[theme];
const UNDERLAY_TEXT_LOOK = { color: '#8a93a3', opacity: 0.8, hidden: 0.35 };
/** G13: a frame's axes (the view triad's red, green and blue) and its name's chip — a tool's the accent, a sensor's cyan. */
const FRAME_AXES = [['x', '#f05d56'], ['y', '#4dc470'], ['z', '#4f94ff']] as const;
const FRAME_CHIP: Record<'tool' | 'sensor', string> = { tool: '#3b82f6', sensor: '#38bdf8' };
/** A frame's axis ends: its origin and o + size · each column of R. */
export function frameAxisEnds(f: FrameTriad, size: number): { x: Vec3; y: Vec3; z: Vec3 } {
  const end = (k: number): Vec3 => [f.o[0] + size * f.R[k], f.o[1] + size * f.R[3 + k], f.o[2] + size * f.R[6 + k]];
  return { x: end(0), y: end(1), z: end(2) };
}
/** An underlay text as a plane label: its height the em, the anchor its first line's baseline-left (as the SVG text had it). */
function underlayLabel(t: { at: Vec3; dir: Vec3; up: Vec3; text: string; height: number }): OverlayLabels['labels'][number] {
  const lines = Math.max(1, t.text.split('\n').length), n = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  // (The first baseline sits 0.925 em below the box's top of 1.25 em a line — glyphs.ts' layout.)
  return { text: t.text, at: t.at, size: t.height, align: [0, 0.74 / lines], plane: { right: n(t.dir), up: n(t.up) } };
}
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
/** A box's 12 edges as segments, from min and max (six numbers). */
/** The workspace map's band colours (sRGB 0–1), as the SVG's hsl(240 − 34k, 80 %, 55 %). */
const CLOUD_BANDS = Array.from({ length: 8 }, (_, k) => hslRgb(240 - k * 34, 0.8, 0.55));
/** The viewport's frame counter (R1): the overlay subscribes to it, so a frame draws the overlay again, not the whole viewport. */
interface FrameTicker { n: number; listeners: Set<() => void>; subscribe(listener: () => void): () => void; get(): number }
function frameTicker(): FrameTicker {
  const t: FrameTicker = { n: 0, listeners: new Set(), subscribe: l => { t.listeners.add(l); return () => { t.listeners.delete(l); }; }, get: () => t.n };
  return t;
}
function bumpTicker(t: FrameTicker): void { t.n++; for (const l of t.listeners) l(); }
/** What the viewport draws over its canvas, again in each frame (R1: the frame's render is this component's alone). */
function FrameOverlay({ ticker, draw }: { ticker: FrameTicker; draw: () => React.ReactNode }) {
  useSyncExternalStore(ticker.subscribe, ticker.get);
  countRender('ViewportOverlay');
  return <>{draw()}</>;
}

function hslRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
/** A workspace map as overlay points (G8): a square of 3 a voxel, its band's colour, three quarters opaque. */
function cloudPoints(cloud: readonly { at: Vec3; t: number }[]): OverlayPoints {
  const P = new Float32Array(3 * cloud.length), C = new Float32Array(3 * cloud.length);
  for (let i = 0; i < cloud.length; i++) {
    const c = cloud[i], b = CLOUD_BANDS[Math.min(7, Math.floor(c.t * 8))];
    P[3 * i] = c.at[0]; P[3 * i + 1] = c.at[1]; P[3 * i + 2] = c.at[2]; C[3 * i] = b[0]; C[3 * i + 1] = b[1]; C[3 * i + 2] = b[2];
  }
  return { positions: P, colors: C, size: 3, shape: 'square', opacity: 0.75, hidden: 0.35 };
}
function boxSegments(b: readonly number[]): OverlayLines['segments'] {
  const out = new Float32Array(72);
  BOX_EDGES.forEach(([i, j], e) => { for (const [k, c] of [[0, i], [1, j]]) for (let a = 0; a < 3; a++) out[6 * e + 3 * k + a] = c & (1 << a) ? b[3 + a] : b[a]; });
  return out;
}
/** Polylines as segments. */
function polylineSegments(lines: readonly (readonly Vec3[])[]): OverlayLines['segments'] {
  let n = 0; for (const l of lines) n += Math.max(0, l.length - 1);
  const out = new Float32Array(6 * n); let o = 0;
  for (const l of lines) for (let i = 0; i + 1 < l.length; i++) { const p = l[i], q = l[i + 1]; out[o++] = p[0]; out[o++] = p[1]; out[o++] = p[2]; out[o++] = q[0]; out[o++] = q[1]; out[o++] = q[2]; }
  return out;
}

/** What a viewport tool sees of the view (G17): pixels of world points, the ray under a pixel, the bodies' corners. */
export interface ToolView {
  w: number; h: number; camera: OrbitCamera;
  project(p: Vec3): [number, number, number];
  ray(x: number, y: number): { origin: Vec3; dir: Vec3 };
  /** The shown bodies' corners (the ends of their edges). */
  vertices(): Vec3[];
  /** Midpoints of visible B-Rep solid edges for 3D sketch snapping (#1477). */
  edgeMidpoints?(): Vec3[];
  /** Nearest visible scan point on an imported point cloud within `px` CSS pixels. */
  scanPointAt?(x: number, y: number, px?: number): Vec3 | null;
  /** Exact 3D triangle surface hit point & outward normal on visible bodies for 3D Curve-on-Face sketching. */
  surfacePointAt?(x: number, y: number): { point: Vec3; normal: Vec3 } | null;
  request(): void;
}
/**
 * A tool that takes the left button before the viewport's own picking and draws its marks in the overlay (G17: the 3D
 * skeleton sketch); orbit (right, Alt-left), pan and wheel stay the viewport's. `down` true: the press is the tool's
 * (its moves and release go to it); `move` true with no press: the hover is the tool's (no face or edge hover).
 */
export interface ViewportTool {
  down(x: number, y: number, view: ToolView, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): boolean;
  move(x: number, y: number, view: ToolView, e: { buttons: number; shiftKey: boolean }): boolean;
  up(x: number, y: number, view: ToolView, e: { shiftKey: boolean }): void;
  marks(view: ToolView): React.ReactNode;
}

export interface CageOverlay {
  cage: StudioCage; mode: CageMode; pickDepth?: 'front' | 'back'; sel: CageSelection; validation: CageValidation;
  /** Frozen influence weights for the active proportional gesture. */
  influence?: readonly number[];
  /** The mirrored half (drawn faint), when the cage is one half. */
  mirrored?: StudioCage | null;
}


type InstanceFace = { id: string; body: number; face: number };
function sameInstanceFaces(a: readonly InstanceFace[], b: readonly InstanceFace[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].id !== b[i].id || a[i].body !== b[i].body || a[i].face !== b[i].face) return false;
  return true;
}

// (R1b: the print views' empty lists, one each — new ones in every App render ran the effects keyed on them again.)
const NO_BODIES: BodyResult[] = [];
const NO_DIRECT: DirectDisplay[] = [], NO_DIRECT_SELECTION: string[] = [];

export const Viewport = memo(forwardRef<ViewportHandle, Props>(function Viewport(sourceProps, ref) {
  countRender('Viewport');
  const constraintInspection = useStoreValue(sourceProps.constraintInspection ?? NO_CONSTRAINT_INSPECTION);
  const props = usePrintViewport(sourceProps);
  const studioT = useStudioT();
  const [measureDriveEdit, setMeasureDriveEdit] = useState<{ key: string; draft: string; error: string | null } | null>(null);
  const [activeMeasurePull, setActiveMeasurePull] = useState<{ key: string; offsetVec: Vec3 } | null>(null);
  const activeMeasurePullRef = useRef<{
    pointerId: number;
    key: string;
    a: Vec3;
    b: Vec3;
    defaultOffsetDir?: Vec3;
    startClient: readonly [number, number];
    initialOffsetVec?: Vec3;
    lastOffsetVec: Vec3;
    moved: boolean;
    pinnedId?: string;
    onCleanClick?: () => void;
  } | null>(null);
  const clearActiveMeasurePull = useCallback(() => {
    activeMeasurePullRef.current = null;
    setActiveMeasurePull(null);
  }, []);
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeMeasurePullRef.current) {
        clearActiveMeasurePull();
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [clearActiveMeasurePull]);
  const sketchOverlayMod = useRef<typeof import('./sketchOverlay') | null>(null);
  const [, setSketchOverlayReady] = useState(0);
  useEffect(() => {
    if (!props.sketch || sketchOverlayMod.current) return;
    let alive = true;
    void import('./sketchOverlay').then(mod => {
      sketchOverlayMod.current = mod;
      if (alive) setSketchOverlayReady(v => v + 1);
    });
    return () => { alive = false; };
  }, [props.sketch]);
  const measureDriveInputRef = useRef<HTMLInputElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ViewRenderer | null>(null);
  // (O10: tracking asked for before the renderer is made applies to it once it is.)
  const frameCostOn = useRef(false);
  const [backend, setBackend] = useState<ViewBackend | null>(null);
  const [startupBackend, setStartupBackend] = useState<ViewBackend>(() => {
    const asked = new URLSearchParams(location.search).get('renderer');
    return asked === 'cpu' ? 'cpu' : asked === 'webgl2' || !('gpu' in navigator) ? 'webgl2' : 'webgpu';
  });
  const [displayStatus, setDisplayStatus] = useState<DisplayModeStatus | null>(null);
  const resolveInitialTheme = (): ThemeName => {
    if (props.theme === 'light' || props.theme === 'dark') return props.theme;
    if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light') return 'light';
    return 'dark';
  };
  const theme = useRef<ThemeName>(resolveInitialTheme()), ao = useRef(true);
  /** The theme as state, for the overlay lines whose colour follows it (G7). */
  const [themeName, setThemeName] = useState<ThemeName>(resolveInitialTheme);
  const camera = useRef(new OrbitCamera());
  const printCamera = useRef<{ original: RenderCamera; summary: number | null } | null>(null);
  const frame = useRef(0);
  const rendererBodies = useRef<BodyResult[]>(NO_BODIES);
  const uploadedBodies = useRef<{ renderer: ViewRenderer; source: BodyResult[]; bodies: BodyResult[]; index: number; tier: number; showSmoothTurns: boolean; smoothDisplayKey: string } | null>(null);
  const uploadedDirect = useRef<{ renderer: ViewRenderer; items: DirectDisplay[]; selected: string[] } | null>(null);
  const selectedBandRail = useRef<{ hit: EdgeRef; mesh: BodyResult['mesh']; selection: Props['selection'] } | null>(null);
  const rendererInstances = useRef<{ renderer: ViewRenderer; instances: NonNullable<Props['instances']> } | null>(null);
  const hover = useRef<ViewportHover>({ face: null, edge: null });
  const [mateTriadOrient, setMateTriadOrient] = useState<MateTriadOrientation>(DEFAULT_MATE_TRIAD_ORIENTATION);
  useEffect(() => {
    if (!props.assembleMateConnectors || props.sketch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const lower = event.key.toLowerCase();
      if (lower === 'f') {
        event.preventDefault();
        setMateTriadOrient(prev => ({ ...prev, flipped: !prev.flipped }));
      } else if (lower === 'q') {
        event.preventDefault();
        setMateTriadOrient(prev => ({ ...prev, quarterTurns: ((prev.quarterTurns + 1) % 4) as 0 | 1 | 2 | 3 }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.assembleMateConnectors, props.sketch]);
  // While the camera moves (orbit, pan, zoom), frames leave out ambient occlusion; 180 ms after the last
  // move a full frame is drawn with it, the same as before. (One function, kept for the component's life.)
  const settle = useRef(0), animating = useRef(false), gizmoInteracting = useRef(false), requestRef = useRef<() => void>(() => undefined);
  const setGizmoInteracting = (active: boolean) => {
    if (gizmoInteracting.current === active) return;
    gizmoInteracting.current = active;
    if (renderer.current) {
      renderer.current.interacting = active || animating.current;
    }
  };
  const moving = useRef(() => {
    ++turning.current;
    propsRef.current.onUserCameraInteract?.();
    const r = renderer.current; if (!r) return;
    r.interacting = true; window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (renderer.current) {
        renderer.current.interacting = animating.current;
        if (!animating.current) requestRef.current();
      }
    }, 180);
  });
  /** The band's derived outline, recomputed only when the band or the shapes change. */
  const bandCache = useRef<SketchBandCache | null>(null);
  const overlayModelSnapCache = useRef<{ cache: ModelSketchSnaps | null; targets: readonly ModelSnapTarget2D[] }>({
    cache: null,
    targets: [],
  });
  const ticker = useMemo(frameTicker, []);
  const redrawOverlay = useCallback(() => bumpTicker(ticker), [ticker]);
  const lengthLabelLayout = useSketchLengthLabelLayout(props.sketch, redrawOverlay);
  const handleDimPullOutPlace = useCallback((dimKey: string, offsetPx: number, offsetMm: number, shape?: SketchShape) => {
    const bareKey = dimKey.startsWith('done:') ? dimKey.slice(dimKey.indexOf(':', 5) + 1) : dimKey;
    lengthLabelLayout.setKeyOffset?.(dimKey, offsetPx);
    if (bareKey !== dimKey) lengthLabelLayout.setKeyOffset?.(bareKey, offsetPx);
    if (shape?.kind === 'polygon' && /^len(\d+)$/.test(bareKey)) {
      const idx = Number(bareKey.slice(3));
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < shape.points.length) {
        lengthLabelLayout.setPolygonOffset?.(shape, idx, offsetMm);
      }
    }
    propsRef.current.onDimEdit?.(dimKey);
  }, [lengthLabelLayout]);
  const [error, setError] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const nonPickableBodies = useMemo(() => {
    const hasIso = !!(props.isolatedInstances?.length || props.isolatedBodies?.size);
    if (!props.docGhostBodies?.size && !hasIso) return props.hiddenBodies;
    const out = new Set<number>(props.hiddenBodies ?? []);
    if (props.docGhostBodies) for (const i of props.docGhostBodies) out.add(i);
    if (hasIso) {
      for (let i = 0; i < props.bodies.length; i++) if (!props.isolatedBodies?.has(i)) out.add(i);
    }
    return out;
  }, [props.hiddenBodies, props.docGhostBodies, props.isolatedInstances, props.isolatedBodies, props.bodies.length]);
  const rawOnCommitDirect3dPullOutRef = useRef(props.onCommitDirect3dPullOut);
  rawOnCommitDirect3dPullOutRef.current = props.onCommitDirect3dPullOut;
  const handleCommitDirect3dPullOut = useCallback((
    session: Parameters<NonNullable<Props['onCommitDirect3dPullOut']>>[0],
    offsetVec: Vec3,
  ) => {
    const pinned = rawOnCommitDirect3dPullOutRef.current?.(session, offsetVec) ?? null;
    if (pinned && pinned.canDriveDistance && propsRef.current.onDrivePinnedMeasure) {
      const initial = pinned.expression
        ? `=${pinned.expression}`
        : String(Math.round(pinned.valueMm * 1000) / 1000);
      setMeasureDriveEdit({ key: `pinned:${pinned.id}`, draft: initial, error: null });
    }
    return pinned;
  }, []);
  const propsRef = useRef({
    ...props,
    nonPickableBodies,
    onDimPullOutPlace: handleDimPullOutPlace,
    onCommitDirect3dPullOut: handleCommitDirect3dPullOut,
  });
  propsRef.current = {
    ...props,
    nonPickableBodies,
    onDimPullOutPlace: handleDimPullOutPlace,
    onCommitDirect3dPullOut: handleCommitDirect3dPullOut,
  };
  const setOrthographic = (orthographic: boolean) => {
    const c = camera.current;
    if (c.ortho === orthographic) return;
    propsRef.current.onHoverScalar?.(null);
    c.ortho = orthographic;
    propsRef.current.onProjectionChange?.(orthographic);
  };
  const focusPick = useRef<((focus: number | null) => void) | null>(null);
  const [pickingFocus, setPickingFocus] = useState(false);
  const finishFocusPick = (focus: number | null) => {
    const done = focusPick.current; focusPick.current = null; setPickingFocus(false);
    if (canvas.current) canvas.current.style.cursor = '';
    done?.(focus);
  };
  const fitted = useRef(false);
  const fitBounds = (bounds: { min: Vec3; max: Vec3 }) => {
    const p = propsRef.current;
    p.onHoverScalar?.(null);
    const view = canvas.current, c = camera.current;
    if (!view) return;
    c.aspect = view.clientWidth / Math.max(1, view.clientHeight);
    const area = p.sketch || p.render || sourceProps.printActive || sourceProps.camActive ? undefined : modelFitArea(view);
    c.fit(bounds.min, bounds.max, area);
  };

  // (R1b: the bodies' offsets made once for the transforms or offsets they come from — viewState runs in each frame and hover.)
  const offsetsMemo = useRef<{ from: unknown; map: ViewState['offsets'] } | null>(null);
  const offsetsOf = (p: Props): ViewState['offsets'] => {
    const from = p.transforms ?? p.offsets, had = offsetsMemo.current;
    if (had && had.from === from) return had.map;
    const map = p.transforms ? new Map([...p.transforms].map(([k, m]) => [k, [m[12], m[13], m[14]] as Vec3])) : p.offsets ?? new Map();
    offsetsMemo.current = { from, map };
    return map;
  };
  const bandRail = (hit: EdgeRef | null) => {
    const upload = uploadedBodies.current, props = propsRef.current;
    if (!hit || !props.bandRailPicking || props.modelUnavailable || props.pickFilter === 'face' || props.pickFilter === 'body' || upload?.source !== props.bodies
      || upload.index !== hit.body || upload.bodies === upload.source || props.hiddenBodies?.has(hit.body)) return undefined;
    return upload.source[hit.body]?.mesh.bandDetail?.rails[hit.edge];
  };
  const readSelectedBandRail = () => {
    const selected = selectedBandRail.current, p = propsRef.current;
    return selected && selected.selection === p.selection && p.bodies[selected.hit.body]?.mesh === selected.mesh && bandRail(selected.hit)
      ? selected.hit : null;
  };
  const renderedEdgeSelection = () => {
    const rail = readSelectedBandRail();
    return rail ? [rail] : propsRef.current.selection.edges;
  };
  const selectBandRail = (hit: EdgeRef | null) => {
    const rail = bandRail(hit), p = propsRef.current;
    if (!hit || !rail) {
      if (selectedBandRail.current) { selectedBandRail.current = null; requestRef.current(); }
      return false;
    }
    const mesh = p.bodies[hit.body]?.mesh;
    if (!mesh) {
      if (selectedBandRail.current) { selectedBandRail.current = null; requestRef.current(); }
      return false;
    }
    selectedBandRail.current = { hit, mesh, selection: p.selection };
    requestRef.current();
    return true;
  };
  const viewState = (): ViewState => {
    const p = propsRef.current;
    const so = p.modelUnavailable ? null : p.selectOtherPreview ?? null;
    const soPeek: PeekHiddenTarget | null | undefined = so && (so.hidden || so.ghost) && so.bodyIndex !== undefined && so.bodyKey
      ? (so.kind === 'instance-face' && so.instanceId
          ? { kind: 'instance-body', instanceId: so.instanceId, bodyIndex: so.bodyIndex, bodyKey: so.bodyKey, state: so.hidden ? 'hidden' : 'ghost' }
          : { kind: 'body', bodyIndex: so.bodyIndex, bodyKey: so.bodyKey, state: so.hidden ? 'hidden' : 'ghost' })
      : p.peekTarget;
    return {
      displayMode: p.displayMode,
      displayModeUnsupported: displayModeScope(p),
      showMeshWireframe: p.showMeshWireframe ?? true,
      // Suppress the 3D XY world floor grid when sketching on a non-default plane (XZ/YZ/face):
      // viewing the XY floor edge-on projects a dense horizontal band across the canvas center (#583).
      showGrid: (p.showGrid ?? true) && !(p.sketch && !isDefaultPlane(p.sketch.plane)),
      gridUnit: p.units === 'inch' ? 'inch' : 'mm',
      meshBodyKeys: p.meshBodyKeys,
      isolatedInstances: displayModeScope(p) ? undefined : p.isolatedInstances,
      isolatedBodies: displayModeScope(p) ? undefined : p.isolatedBodies,
      isolationContextMode: p.isolationContextMode,
      peekTarget: soPeek,
      hoverFace: p.modelUnavailable || gizmoInteracting.current ? null : so && !so.hidden && so.kind === 'face' && so.bodyIndex !== undefined && so.faceIndex !== undefined ? { body: so.bodyIndex, face: so.faceIndex } : hover.current.face,
      hoverEdge: p.modelUnavailable || gizmoInteracting.current ? null : so && !so.hidden && so.kind === 'edge' && so.bodyIndex !== undefined && so.edgeIndex !== undefined ? { body: so.bodyIndex, edge: so.edgeIndex } : hover.current.edge,
      selectedFaces: p.selection.faces, selectedEdges: renderedEdgeSelection(), selectedBodies: p.selection.bodies,
      // (Both renderers draw a dragged body by its matrix, its turn too — G16 for WebGL2; the offsets keep its move.)
      offsets: offsetsOf(p),
      transforms: p.transforms ?? undefined, ghostBodies: p.ghost, bodyOpacities: p.bodyOpacities, bodyColors: p.bodyColors, bodyMaterials: p.bodyMaterials, bodyLookKeys: p.bodyLookKeys, faceColors: p.faceColors, hiddenBodies: p.hiddenBodies,
      hoverBody: p.modelUnavailable ? undefined : (so && !so.hidden && so.kind === 'body' && so.bodyIndex !== undefined ? so.bodyIndex : p.hoverBody ?? undefined),
    };
  };
  const syncDisplayedBodies = (r: ViewRenderer, p = propsRef.current) => {
    const source = p.bodies, view = canvas.current, cam = camera.current;
    let tier = -1, index = -1, packet: CylinderDisplayTier | BoundedDisplayMesh | undefined;
    const loft = source.length === 1 ? source[0]?.mesh?.loftDetail : undefined;
    const refined = source.length === 1 ? (loft && 'error' in loft ? loft : source[0]?.mesh?.arcSweepDetail) : undefined;
    const exterior = source.length === 1 && !refined && !!source[0]?.mesh?.arcSweepExteriorDetail;
    const cylinder = source.length === 1 ? source[0]?.mesh?.cylinderDetail : undefined;
    const ordinarySurfaceView = !p.render && !p.analysis && !p.scalarMaps?.length && !p.mould && !p.proposal && !p.sketch && !p.cage && !p.tool
      && !p.clip && !p.ghost.size && !p.instances?.length && !p.offsets?.size && !p.transforms?.size && !p.printActive && !p.camActive;
    const showSmoothTurns = ordinarySurfaceView && source.some(({ mesh }) => mesh.loftDetail && 'kind' in mesh.loftDetail);
    const cylinderZoomBranch = Boolean(view && (cylinder?.sweep
      ? !p.render && !p.analysis && !p.scalarMaps?.length && !p.mould && !p.proposal && !p.sketch && !p.cage && !p.tool
      : cam.ortho && Math.PI / 2 - cam.pitch < 0.001)
      && (p.displayMode ?? 'shaded-with-edges') === 'shaded-with-edges'
      && !displayModeScope(p) && !p.clip && !p.offsets?.size && !p.transforms?.size
      && !p.instances?.length && !p.ghost.size && !p.printActive && !p.camActive);
    if ((refined || exterior) && ordinarySurfaceView) {
      index = 0;
      tier = 0;
      packet = refined;
    } else if (cylinderZoomBranch) {
      const scale = cylinder?.sweep ? sweepCylinderScale(cam, view!.clientWidth, view!.clientHeight, cylinder.sweep)
        : orthographicSketchScale(cam, view!.clientWidth, view!.clientHeight);
      const bandIndex = !cylinder?.sweep && p.bandRailPicking && !p.modelUnavailable
        ? source.findIndex((body, i) => body.mesh.bandDetail && !p.hiddenBodies?.has(i)) : -1;
      const detail = bandIndex >= 0 ? source[bandIndex].mesh.bandDetail : cylinder;
      if (scale !== undefined && detail && (!cylinder || cylinder.baseChordErrorMM * scale > 0.25)) {
        index = bandIndex >= 0 ? bandIndex : 0;
        const found = detail.tiers.findIndex(candidate => candidate.chordErrorMM * scale <= 0.25);
        tier = found >= 0 ? found : detail.tiers.length - 1;
        packet = detail.tiers[tier];
      }
    }
    const allowSmooth = !p.analysis && !p.scalarMaps?.length && !p.mould && !p.cage;
    const smoothFor = (body: BodyResult, i: number) => {
      if (!allowSmooth || i === index) return undefined;
      if (body.mesh.smoothDetail) return body.mesh.smoothDetail;
      // #1498: Keep 3-section Smooth Loft detail mesh active during live preview (when p.ghost.size > 0 or multi-body).
      if (body.mesh.loftDetail && !p.render && !p.sketch && !p.clip) return body.mesh.loftDetail;
      if (!cylinderZoomBranch && body.mesh.cylinderDetail?.tiers.length) {
        return body.mesh.cylinderDetail.tiers[body.mesh.cylinderDetail.tiers.length - 1];
      }
      return undefined;
    };
    const smoothDisplayKey = allowSmooth
      ? source.map((body, i) => (smoothFor(body, i) ? '1' : '0')).join('')
      : '';
    const hasSmoothDisplay = smoothDisplayKey.includes('1');
    const current = uploadedBodies.current;
    if (current?.renderer === r && current.source === source && current.index === index && current.tier === tier
      && current.showSmoothTurns === showSmoothTurns && current.smoothDisplayKey === smoothDisplayKey) {
      if (selectedBandRail.current && !readSelectedBandRail()) selectedBandRail.current = null;
      return;
    }
    const bodies = index < 0 && !showSmoothTurns && !hasSmoothDisplay ? source : source.map((body, i) => {
      const turn = body.mesh.loftDetail;
      if (showSmoothTurns && turn && 'kind' in turn) return { ...body, mesh: { ...body.mesh, ...turn } };
      if (i === index) {
        const mesh = packet ? { ...body.mesh, ...packet } : composeArcSweepExterior(body.mesh);
        return mesh === body.mesh ? body : { ...body, mesh };
      }
      const smooth = smoothFor(body, i);
      return smooth ? { ...body, mesh: { ...body.mesh, ...smooth } } : body;
    });
    const previousEdge = hover.current.edge;
    const priorRail = previousEdge && current?.index === previousEdge.body && current.bodies !== current.source
      && current.source[previousEdge.body]?.mesh.bandDetail?.rails[previousEdge.edge];
    r.setBodies(bodies);
    rendererBodies.current = source;
    uploadedBodies.current = { renderer: r, source, bodies, index, tier, showSmoothTurns, smoothDisplayKey };
    if (selectedBandRail.current && !readSelectedBandRail()) selectedBandRail.current = null;
    if (priorRail && !bandRail(hover.current.edge)) hover.current = { ...hover.current, edge: null };
    r.setState(viewState());
  };

  const syncDirect = (r: ViewRenderer, p = propsRef.current) => {
    const view = canvas.current;
    const scale = view && !p.sketch ? orthographicSketchScale(camera.current, view.clientWidth, view.clientHeight) : undefined;
    const items = directBezierDisplay(p.direct ?? NO_DIRECT, scale), selected = p.directSelection ?? NO_DIRECT_SELECTION;
    const previous = uploadedDirect.current;
    if (previous?.renderer === r && previous.items === items && previous.selected === selected) return;
    r.setDirect?.(items, selected);
    uploadedDirect.current = { renderer: r, items, selected };
  };

  /** Turns the camera (eased, about a quarter second, or instant under prefers-reduced-motion) to look at the target from direction `from`. */
  const turning = useRef(0);
  const lookFrom = (from: Vec3) => {
    propsRef.current.onUserCameraInteract?.();
    const c = camera.current, y0 = c.yaw, p0 = c.pitch;
    const { yaw: targetYaw, pitch } = OrbitCamera.resolveLookFromAngles(from);
    let dy = targetYaw - y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const t0 = performance.now(), id = ++turning.current, r0 = c.roll;
    const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reducedMotion()) {
      c.yaw = y0 + dy; c.pitch = pitch; c.roll = 0; request();
      return;
    }
    const step = () => {
      if (id !== turning.current) return;
      if (reducedMotion()) {
        c.yaw = y0 + dy; c.pitch = pitch; c.roll = 0; request();
        return;
      }
      const t = Math.min(1, (performance.now() - t0) / 260), e = 1 - (1 - t) ** 3;
      c.yaw = y0 + dy * e; c.pitch = p0 + (pitch - p0) * e; c.roll = r0 * (1 - e); request();
      if (t < 1) requestAnimationFrame(step);
    };
    step();
  };
  const paneCamerasRef = useRef<Map<string, {
    cam: OrbitCamera;
    projection: ViewportPaneProjection;
    ortho: boolean;
    boundsKey: string;
    userMoved: boolean;
  }>>(new Map());
  const paneCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const ensurePaneCamera = useCallback((
    paneId: string,
    projection: ViewportPaneProjection,
    ortho: boolean,
    cssW: number,
    cssH: number,
  ): OrbitCamera => {
    const bounds = renderer.current?.bounds();
    const boundsKey = bounds
      ? `${bounds.min.map(v => v.toFixed(1)).join(',')}|${bounds.max.map(v => v.toFixed(1)).join(',')}`
      : 'default';
    const existing = paneCamerasRef.current.get(paneId);
    if (
      existing &&
      existing.projection === projection &&
      existing.ortho === ortho &&
      (existing.userMoved || existing.boundsKey === boundsKey)
    ) {
      existing.cam.aspect = cssW / Math.max(1, cssH);
      return existing.cam;
    }
    const cam = new OrbitCamera();
    cam.aspect = cssW / Math.max(1, cssH);
    cam.ortho = ortho;
    cam.setView(projection === 'perspective' ? 'iso' : projection);
    if (bounds) {
      cam.fit(bounds.min, bounds.max);
    } else {
      cam.target = [...camera.current.target] as Vec3;
      cam.distance = camera.current.distance;
    }
    paneCamerasRef.current.set(paneId, {
      cam,
      projection,
      ortho,
      boundsKey,
      userMoved: false,
    });
    return cam;
  }, []);

  const handleRegisterPaneCanvas = useCallback((paneId: string, el: HTMLCanvasElement | null) => {
    if (el) {
      paneCanvasesRef.current.set(paneId, el);
      requestRef.current();
    } else {
      paneCanvasesRef.current.delete(paneId);
    }
  }, []);

  const handleResetPaneCamera = useCallback((paneId: string) => {
    paneCamerasRef.current.delete(paneId);
    requestRef.current();
  }, []);

  const handlePaneCameraGesture = useCallback((paneId: string, gesture: PaneCameraGesture) => {
    const entry = paneCamerasRef.current.get(paneId);
    if (!entry) return;
    entry.userMoved = true;
    if (gesture.kind === 'orbit') {
      entry.cam.orbit(gesture.dx, gesture.dy);
    } else if (gesture.kind === 'pan') {
      entry.cam.pan(gesture.dx, gesture.dy, Math.max(1, gesture.height));
    } else if (gesture.kind === 'zoom') {
      entry.cam.zoom(gesture.factor ?? 1, gesture.ndcX ?? 0, gesture.ndcY ?? 0);
    }
    requestRef.current();
  }, []);

  const projectWorldInPane = useCallback((
    paneId: string,
    worldPt: readonly [number, number, number],
    width: number,
    height: number,
  ): readonly [number, number] | null => {
    const entry = paneCamerasRef.current.get(paneId);
    if (!entry) return null;
    const [x, y] = entry.cam.project([worldPt[0], worldPt[1], worldPt[2]], width, height);
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] as const : null;
  }, []);

  const lastOrbitOverlayBump = useRef(0);
  const request = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const r = renderer.current; if (!r) return;
      // (The annotations' texts as facing the eye: set again in the frame which ones face it changes.)
      const p = propsRef.current;
      syncDisplayedBodies(r, p);
      syncDirect(r, p);
      if (p.annotations?.length && r.setOverlayLabels && pmiFacingKey(p.annotations, camera.current.basis().forward) !== pmiFacing.current) applyPmiLabels();
      const splitQuad = p.quadViewport && p.quadViewport.state.mode !== '1-up' && !p.sketch && !p.render && r.renderPaneToCanvas;
      if (splitQuad) {
        const vs = viewState();
        const visible = getVisiblePanes(p.quadViewport!.state);
        for (const pane of visible) {
          const targetCanvas = paneCanvasesRef.current.get(pane.id);
          if (!targetCanvas) continue;
          const pw = Math.max(1, targetCanvas.clientWidth);
          const ph = Math.max(1, targetCanvas.clientHeight);
          const paneCam = ensurePaneCamera(pane.id, pane.projection, pane.ortho, pw, ph);
          r.renderPaneToCanvas!(paneCam, vs, targetCanvas);
        }
      } else {
        r.render(camera.current, viewState());
      }
      if (p.onInspectionCamera) {
        const c = camera.current;
        p.onInspectionCamera({ target: [...c.target] as Vec3, distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho });
      }
      // During pure 3D camera Orbit/Pan/Zoom (no active sketch/gizmo/tool), keep WebGPU rendering at full
      // native rAF while throttling React SVG overlay reconciliation (triad + ViewCube) to ~30Hz (#168).
      const dragMode = drag.current.mode;
      const pureCameraMove =
        (dragMode === 'orbit' || dragMode === 'pan' || dragMode === 'zoom') &&
        !p.sketch &&
        !p.tool &&
        !p.handles?.length;
      if (pureCameraMove) {
        const now = performance.now();
        if (now - lastOrbitOverlayBump.current >= 32) {
          lastOrbitOverlayBump.current = now;
          bumpTicker(ticker);
        }
      } else {
        lastOrbitOverlayBump.current = 0;
        bumpTicker(ticker);
      }
    });
  };
  requestRef.current = request;

  const inspectionApplied = useRef<object | null>(null);
  useLayoutEffect(() => {
    const transaction = props.inspectionTransaction, r = renderer.current;
    if (!transaction) {
      if (inspectionApplied.current && r) { r.setState(viewState()); request(); }
      inspectionApplied.current = null; return;
    }
    if (!r || inspectionApplied.current === transaction.token) return;
    const next = copyInspectionCamera(transaction.camera);
    if (!next) return; // App admits only validated camera transactions.
    ++turning.current; // A pending ViewCube animation must not overwrite this explicit action.
    const c = camera.current;
    c.target = [...next.target] as Vec3; c.distance = next.distance;
    c.yaw = next.yaw; c.pitch = next.pitch; c.fovY = next.fovY;
    setOrthographic(next.ortho);
    // Fit and pointer consumers see the same committed mask before the next event/frame.
    r.setState(viewState());
    inspectionApplied.current = transaction.token;
    request();
  }, [props.inspectionTransaction, backend]);


  const pmiSvgCommit = useRef<PmiSvgCommit | null>(null);
  const pmiGpuCommit = useRef<PmiGpuCommit | null>(null);
  const input = useViewportPointerInput({
    canvas, camera, propsRef,
    rendering: { renderer, rendererBodies, rendererInstances, syncDisplayedBodies, syncDirect, isBandRail: hit => !!bandRail(hit), selectBandRail, request, requestRef, moving, setGizmoInteracting, viewState, hover,
      pmiTextBounds: () => {
        const r = renderer.current, c = canvas.current, items = propsRef.current.annotations;
        if (r?.setOverlayLabels) {
          if (!c || !items) return new Map();
          return pmiGpuTextBounds(pmiGpuCommit.current, { items, selected: propsRef.current.annotationSelected ?? null,
            renderer: r, canvas: c, facingKey: pmiFacingKey(items, camera.current.basis().forward) },
          key => r.overlayLabelBounds?.(key, camera.current) ?? null);
        }
        if (!r || !c || !items) return new Map();
        return pmiSvgTextBounds(pmiSvgCommit.current, { items, renderer: r, canvas: c, cameraKey: pmiSvgCameraKey(camera.current, c) }, camera.current);
      },
      bodiesForMeshPicking: () => {
        const uploaded = uploadedBodies.current, source = propsRef.current.bodies;
        // The surface packets retain canonical selection indices. The sheet-band packet has its own rails.
        const mesh = source[0]?.mesh;
        if (uploaded?.source === source && (uploaded.showSmoothTurns || uploaded.smoothDisplayKey.includes('1') || mesh?.loftDetail || mesh?.arcSweepDetail || mesh?.arcSweepExteriorDetail)) return uploaded.bodies;
        return source;
      },
    },
    focus: { focusPick, finishFocusPick },
  });
  const { cancelGizmo } = input;
  const { drag, gizmoHot, valueBox, sketchDraft, direct3dPullOut, twoPointHover, bezierDraft, ellipseDraft, carc, liveShape, toolView, projector } = input.overlay;
  const gizmoSessionKey = props.gizmo?.sessionKey, gizmoPresent = !!props.gizmo;
  useLayoutEffect(() => {
    const d = drag.current;
    if (d.mode === 'gizmo' && d.gizmo && (!gizmoPresent || !Object.is(gizmoSessionKey, d.sessionKey))) cancelGizmo('session-change');
    input.checkWorldAngleSource();
  }, [gizmoPresent, gizmoSessionKey, props.handles]);
  useEffect(() => () => cancelGizmo('unmount'), []);
  useEffect(() => {
    const cam = camera.current;
    const nav = props.navigationPreferences;
    const nextFree = Boolean(nav?.freeOrbit);
    const keepHorizon = nav?.keepHorizonLevel ?? true;
    const prevFree = cam.freeOrbit;
    cam.freeOrbit = nextFree;
    cam.viewAngleLock = {
      yaw: Boolean(nav?.viewAngleLock?.yaw),
      pitch: Boolean(nav?.viewAngleLock?.pitch),
      roll: Boolean(nav?.viewAngleLock?.roll || keepHorizon),
    };
    if (prevFree && !nextFree) {
      cam.roll = 0;
      cam.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, cam.pitch));
    }
    if (keepHorizon) {
      cam.levelHorizon();
    }
    request();
  }, [
    props.navigationPreferences?.freeOrbit,
    props.navigationPreferences?.viewAngleLock,
    props.navigationPreferences?.keepHorizonLevel,
  ]);

  // Lazy-mount live 6-DoF controller (WebHID / OpenAxis) ONLY when enabled (#3876, #385).
  const sixDofControllerRef = useRef<StudioSixDofController | null>(null);
  const sixDofEnabled = Boolean(props.navigationPreferences?.sixDof?.enabled);
  const sixDofTransport = props.navigationPreferences?.sixDof?.transport ?? DEFAULT_SIX_DOF_PREFERENCES.transport;
  const sixDofOpenAxisUrl = props.navigationPreferences?.sixDof?.openAxisUrl ?? DEFAULT_SIX_DOF_PREFERENCES.openAxisUrl;
  const sixDofTransSens = props.navigationPreferences?.sixDof?.translationSensitivity ?? DEFAULT_SIX_DOF_PREFERENCES.translationSensitivity;
  const sixDofRotSens = props.navigationPreferences?.sixDof?.rotationSensitivity ?? DEFAULT_SIX_DOF_PREFERENCES.rotationSensitivity;
  const sixDofDeadzone = props.navigationPreferences?.sixDof?.deadzone ?? DEFAULT_SIX_DOF_PREFERENCES.deadzone;
  const sixDofInvertZoom = props.navigationPreferences?.sixDof?.invertZoom ?? DEFAULT_SIX_DOF_PREFERENCES.invertZoom;
  const sixDofKeepHorizon = props.navigationPreferences?.keepHorizonLevel ?? true;
  const sixDofStopZoom = props.navigationPreferences?.stopZoomAtModel ?? true;
  const sixDofFreeOrbit = Boolean(props.navigationPreferences?.freeOrbit);
  const sixDofLockYaw = Boolean(props.navigationPreferences?.viewAngleLock?.yaw);
  const sixDofLockPitch = Boolean(props.navigationPreferences?.viewAngleLock?.pitch);
  const sixDofLockRoll = Boolean(props.navigationPreferences?.viewAngleLock?.roll);

  useEffect(() => {
    if (!sixDofEnabled) {
      const existing = sixDofControllerRef.current;
      sixDofControllerRef.current = null;
      registerSixDofWebHidRequester(null);
      if (existing) void existing.dispose();
      publishSixDofRuntimeStatus({
        active: false,
        connectionState: 'idle',
        activeTransport: null,
        deviceCount: 0,
        activeDeviceName: null,
      });
      return;
    }

    const runtimeConfig = {
      sixDof: {
        enabled: true,
        transport: sixDofTransport,
        openAxisUrl: sixDofOpenAxisUrl,
        translationSensitivity: sixDofTransSens,
        rotationSensitivity: sixDofRotSens,
        deadzone: sixDofDeadzone,
        invertZoom: sixDofInvertZoom,
      },
      keepHorizonLevel: sixDofKeepHorizon,
      stopZoomAtModel: sixDofStopZoom,
      freeOrbit: sixDofFreeOrbit,
      viewAngleLock: { yaw: sixDofLockYaw, pitch: sixDofLockPitch, roll: sixDofLockRoll },
    };

    if (sixDofControllerRef.current) {
      sixDofControllerRef.current.updateConfig(runtimeConfig);
      return;
    }

    let cancelled = false;
    void import('./sixDofViewportController').then(({ createStudioSixDofController }) => {
      if (cancelled) return;
      const ctrl = createStudioSixDofController({
        host: {
          getCamera: () => camera.current,
          getViewportHeight: () => Math.max(1, canvas.current?.clientHeight ?? 600),
          pickCenterSurfaceDistance: () => {
            const c = canvas.current;
            const r = renderer.current;
            if (!c || !r) return null;
            const hit = r.pickSurfacePoint?.(c.clientWidth / 2, c.clientHeight / 2, camera.current);
            if (!hit) return null;
            const eye = camera.current.eye();
            return Math.hypot(hit[0] - eye[0], hit[1] - eye[1], hit[2] - eye[2]);
          },
          isSketchMode: () => Boolean(propsRef.current.sketch),
          isWindowFocused: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
          onCameraMoved: () => {
            moving.current();
            request();
          },
        },
        config: runtimeConfig,
        onStatusChange: status => publishSixDofRuntimeStatus(status),
      });
      sixDofControllerRef.current = ctrl;
      registerSixDofWebHidRequester(() => ctrl.requestWebHidDevice());
      publishSixDofRuntimeStatus(ctrl.getStatus());
    });

    return () => {
      cancelled = true;
    };
  }, [
    sixDofEnabled,
    sixDofTransport,
    sixDofOpenAxisUrl,
    sixDofTransSens,
    sixDofRotSens,
    sixDofDeadzone,
    sixDofInvertZoom,
    sixDofKeepHorizon,
    sixDofStopZoom,
    sixDofFreeOrbit,
    sixDofLockYaw,
    sixDofLockPitch,
    sixDofLockRoll,
  ]);

  useEffect(() => () => {
    const existing = sixDofControllerRef.current;
    sixDofControllerRef.current = null;
    registerSixDofWebHidRequester(null);
    if (existing) void existing.dispose();
  }, []);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    if (props.spacePanActive) {
      if (drag.current.mode !== 'pan') c.style.cursor = 'grab';
    } else if (c.style.cursor === 'grab' || c.style.cursor === 'grabbing') {
      c.style.cursor = '';
    }
  }, [props.spacePanActive]);
  const renderActive = !!props.render && !props.sketch;
  useEffect(() => { if (!renderActive) { const done = focusPick.current; focusPick.current = null; setPickingFocus(false); if (canvas.current) canvas.current.style.cursor = ''; done?.(null); } }, [renderActive]);
  useEffect(() => () => { const done = focusPick.current; focusPick.current = null; done?.(null); }, []);
  useEffect(input.listenForSketchKeys, []);

  // WebGPU (the @barocss/gpu viewer) when the browser has it, else WebGL2, else the CPU software
  // renderer (#388); ?renderer=webgl2|cpu forces one of the fallbacks.
  useEffect(() => {
    const target = canvas.current!;
    let live = true, observer: ResizeObserver | null = null, recoveryOwner: object | null = null;
    let ownedRenderer: ViewRenderer | null = null;
    const start = (r: ViewRenderer, name: ViewBackend) => {
      if (!live) { r.dispose?.(); return; }
      const owner = recoveryOwner = {};
      ownedRenderer = renderer.current = r;
      r.setRecoveryHost?.(viewportRecoveryHost(() => live && recoveryOwner === owner, notice => propsRef.current.onRecoveryNotice?.(notice)));
      r.setTheme(theme.current); r.aoEnabled = ao.current; r.trackFrameCost(frameCostOn.current); r.setRequestHost?.(() => requestRef.current());
      observer = new ResizeObserver(request); observer.observe(target);
      setBackend(name);
    };
    if (startupBackend === 'webgpu') {
      void GpuRenderer.create(target).then(r => start(r, 'webgpu'), () => {
        // A canvas that has acquired a WebGPU context cannot acquire WebGL2.
        if (live) setStartupBackend('webgl2');
      });
    } else if (startupBackend === 'cpu') {
      void import('./cpuRenderer').then(({ CpuRenderer }) => {
        if (!live) return;
        try { start(new CpuRenderer(target), 'cpu'); } catch (e) { setError(String(e)); }
      }, e => { if (live) setError(String(e)); });
    } else {
      // A canvas that has acquired a WebGL2 context cannot acquire a 2D context, so the CPU
      // fallback needs a fresh canvas element swapped in for the failed one.
      try { start(new Renderer(target), 'webgl2'); } catch { if (live) setStartupBackend('cpu'); }
    }
    return () => {
      live = false; recoveryOwner = null; observer?.disconnect(); ownedRenderer?.dispose?.();
      if (renderer.current === ownedRenderer) renderer.current = null;
    };
  }, [startupBackend]);
  // A new pixel ratio (the window on another screen, the page zoomed) draws again at the new resolution.
  useEffect(() => {
    let query: MediaQueryList | null = null;
    const watch = () => { query?.removeEventListener('change', changed); query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); query.addEventListener('change', changed); };
    const changed = () => { watch(); request(); };
    watch(); addEventListener('resize', request);
    return () => { query?.removeEventListener('change', changed); removeEventListener('resize', request); };
  }, []);

  useEffect(() => {
    const r = renderer.current; if (!r) return;
    syncDisplayedBodies(r);
    if (!sourceProps.printActive && !fitted.current && (props.bodies.length || props.skeletonBounds)) {
      const b = boundsForFit();
      if (b) { fitBounds(b); fitted.current = true; }
    }
    r.setState(viewState()); request();
  }, [props.bodies, props.skeletonBounds, backend]);

  useEffect(() => {
    const c = camera.current;
    if (sourceProps.printActive) {
      if (!printCamera.current) printCamera.current = { original: { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }, summary: null };
      if (sourceProps.printDisplay && printCamera.current.summary !== sourceProps.printDisplay.summaryKey) {
        const box = printSceneBounds(sourceProps.bodies, sourceProps.printDisplay.summary.modelToBed, sourceProps.hiddenBodies);
        if (box) { c.aspect = canvas.current!.clientWidth / Math.max(1, canvas.current!.clientHeight); c.fit(box.min, box.max); printCamera.current.summary = sourceProps.printDisplay.summaryKey; }
      }
    } else if (printCamera.current) {
      const old = printCamera.current.original; c.target = [...old.target] as Vec3; c.distance = old.distance; c.yaw = old.yaw; c.pitch = old.pitch; c.fovY = old.fovY; setOrthographic(old.ortho); printCamera.current = null;
    }
    request();
  }, [sourceProps.printActive, sourceProps.printDisplay?.summaryKey, backend]);
  // (G23 CNC: the stock and the part framed once per package and setup; the camera as it was when the preview closes.)
  const camCamera = useRef<{ original: RenderCamera; key: string | null } | null>(null);
  const camKey = props.camDisplay ? `${props.camDisplay.packageKey}:${props.camDisplay.setupIndex}` : null;
  useEffect(() => {
    const c = camera.current;
    if (props.camActive) {
      if (!camCamera.current) camCamera.current = { original: { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }, key: null };
      const stock = props.camDisplay?.package.stock;
      if (camKey && camCamera.current.key !== camKey && stock && !('refused' in stock)) {
        const box = camStockBounds(stock), body = renderer.current?.bounds();
        if (body) for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], body.min[k]); box.max[k] = Math.max(box.max[k], body.max[k]); }
        c.aspect = canvas.current!.clientWidth / Math.max(1, canvas.current!.clientHeight); c.fit(box.min, box.max); camCamera.current.key = camKey;
      }
    } else if (camCamera.current) {
      const old = camCamera.current.original; c.target = [...old.target] as Vec3; c.distance = old.distance; c.yaw = old.yaw; c.pitch = old.pitch; c.fovY = old.fovY; setOrthographic(old.ortho); camCamera.current = null;
    }
    request();
  }, [props.camActive, camKey, backend]);

  const displayScope = displayModeScope(props), hasInstances = !!props.instances?.length;
  useEffect(() => { if (backend) props.onBackend?.(backend); }, [backend, props.onBackend]);
  useEffect(() => { renderer.current?.setState(viewState()); request(); }, [props.modelUnavailable, props.selection, props.ghost, props.bodyOpacities, props.offsets, props.transforms, props.bodyColors, props.bodyMaterials, props.bodyLookKeys, props.faceColors, props.hiddenBodies, props.hoverBody, props.displayMode, props.showMeshWireframe, props.showGrid, props.sketch?.plane, props.units, props.meshBodyKeys, props.isolatedInstances, props.isolatedBodies, props.isolationContextMode, props.peekTarget, props.selectOtherPreview, displayScope, hasInstances, backend]);
  // (Handles and gizmos are new objects on every render of the app: drawn again only when they move.)
  const shapeOf = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === 'function' ? undefined : x);
  const overlayKey = shapeOf([props.gizmo, props.handles]);
  useEffect(() => { request(); }, [props.sketch, overlayKey, props.tool, props.tracePreview, props.skeletonBounds, props.quadViewport?.state, props.reviewPins, props.feaBoundaryStudy]);
  useEffect(() => { renderer.current?.setRender?.(props.render ?? null); request(); }, [props.render, backend]);
  useEffect(() => { renderer.current?.setAnalysis?.(props.analysis ?? null); request(); }, [analysisKeyOf(props.analysis ?? null), backend]);
  useEffect(() => { renderer.current?.setThreads?.(props.threads ?? new Float32Array()); request(); }, [props.threads, backend]);
  useEffect(() => { renderer.current?.setRegions?.(props.regions?.length ? regionMesh(props.regions) : null); request(); }, [props.regions, backend]);
  useEffect(() => { const r = renderer.current; if (r) syncDirect(r); request(); }, [props.direct, props.directSelection, backend]);
  useEffect(() => { renderer.current?.setCanvases?.(props.canvases ?? null); request(); }, [props.canvases, backend]);
  useEffect(() => { renderer.current?.setClearanceDisplay?.(props.clearance ?? null); request(); }, [props.clearance, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r) return;
    try {
      if (props.printDisplay && !r.setPrintDisplay) throw new Error('This renderer does not support print layers.');
      r.setPrintDisplay?.(props.printDisplay ?? null); setPrintError(null);
    } catch (error) { setPrintError(`Print layers (${backend ?? 'renderer'}) unavailable: ${error instanceof Error ? error.message : String(error)}`); }
    request();
  }, [props.printDisplay, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r) return;
    try {
      if (props.camDisplay && !r.setCamDisplay) throw new Error('This renderer does not support the CNC preview.');
      r.setCamDisplay?.(props.camDisplay ?? null); setCamError(null);
    } catch (error) { setCamError(`CNC preview (${backend ?? 'renderer'}) unavailable: ${error instanceof Error ? error.message : String(error)}`); }
    request();
  }, [props.camDisplay, backend]);
  // (G24: the annotations' lines and heads on either renderer; their texts as WebGPU's planar labels, facing the eye when a
  // plane is nearly edge-on — rebuilt only when which ones face it changes. WebGL2 draws the texts in the SVG overlay.)
  useEffect(() => { renderer.current?.setAnnotationDrawings?.(props.annotations?.length ? pmiDrawings(props.annotations, props.annotationSelected ?? null) : null); request(); }, [props.annotations, props.annotationSelected, backend]);
  useEffect(() => { renderer.current?.setPcbDrawings?.(props.pcbDrawings?.length ? props.pcbDrawings : null); request(); }, [props.pcbDrawings, backend]);
  // (R1: which texts face the eye is checked in each frame — it was in each render, the viewport rendering every frame.)
  const pmiFacing = useRef('');
  const applyPmiLabels = () => {
    const r = renderer.current, p = propsRef.current; if (!r?.setOverlayLabels) return;
    const forward = camera.current.basis().forward;
    pmiFacing.current = p.annotations?.length ? pmiFacingKey(p.annotations, forward) : '';
    const l = p.annotations?.length ? pmiLabels(p.annotations, forward, p.annotationSelected ?? null) : null;
    r.setOverlayLabels('pmi:text', l?.plain.labels.length ? l.plain : null); r.setOverlayLabels('pmi:text:selected', l?.selected ?? null);
    pmiGpuCommit.current = l && p.annotations && canvas.current ? { items: p.annotations, selected: p.annotationSelected ?? null, renderer: r, canvas: canvas.current, facingKey: pmiFacing.current, owners: l.owners } : null;
  };
  useEffect(() => {
    const r = renderer.current;
    if (r instanceof GpuRenderer) { r.setMeshAssembly(props.meshAssembly ?? []); request(); }
  }, [props.meshAssembly, backend]);
  useEffect(() => { applyPmiLabels(); request(); }, [props.annotations, props.annotationSelected, backend]);
  useEffect(() => {
    const r = renderer.current, instances = props.instances ?? [];
    r?.setInstances?.(instances, props.instanceSelection ?? []);
    rendererInstances.current = r ? { renderer: r, instances } : null;
    request();
  }, [props.instances, props.instanceSelection, backend]);
  useEffect(() => { renderer.current?.setContactLinks?.(props.contactLinks ?? []); request(); }, [props.contactLinks, backend]);
  useEffect(() => {
    if (props.theme !== 'light' && props.theme !== 'dark') return;
    theme.current = props.theme;
    setThemeName(props.theme);
    renderer.current?.setTheme(props.theme);
    request();
  }, [props.theme, backend]);

  useEffect(() => { renderer.current?.setConnectionHighlights?.(props.connectionHighlights ?? null); request(); }, [props.connectionHighlights, backend]);
  useEffect(() => { request(); }, [props.contactStopFeedback, backend]);
  useEffect(() => { renderer.current?.setInstancePreview?.(props.instancePreview ?? null); request(); }, [props.instancePreview, backend]);
  useEffect(() => { renderer.current?.setInstanceTransforms?.(props.instanceTransforms ?? null); request(); }, [props.instanceTransforms, backend]);
  useEffect(() => {
    try {
      renderer.current?.setClip?.(props.clip ?? null);
    } catch (error) {
      // eslint-disable-next-line no-console -- diagnostic surface for invalid section clip rejection
      console.warn('Viewport setClip rejected invalid clip state:', error);
    }
    request();
  }, [props.clip, backend]);
  useEffect(() => { renderer.current?.setSectionHatch?.(props.sectionHatch ?? null); request(); }, [props.sectionHatch, backend]);
  useEffect(() => { renderer.current?.setScalarMaps?.(props.scalarMaps ?? null); request(); }, [props.scalarMaps, backend]);
  useEffect(() => { renderer.current?.setMould?.(props.mould ?? null); request(); }, [props.mould, backend]);
  useEffect(() => { renderer.current?.setIsoclines?.(props.isoclines ?? null); request(); }, [props.isoclines, backend]);
  useEffect(() => { renderer.current?.setProposalOverlay?.(props.proposal ?? null); request(); }, [props.proposal, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r || !props.onDisplayModeStatus) return;
    // Read after the render/analysis/clip setters above, before the requested frame.
    r.setState(viewState());
    const status = r.getDisplayModeStatus?.();
    if (status) {
      const next = instanceDisplayStatus(status, r, hasInstances)!;
      setDisplayStatus(previous => previous?.requested === next.requested && previous.effective === next.effective && previous.supported === next.supported && previous.reason === next.reason ? previous : next);
      props.onDisplayModeStatus(next);
    }
  }, [props.displayMode, displayScope, props.clip, hasInstances, props.onDisplayModeStatus, backend]);
  // (G16, for the flow: the same probes on either renderer — the frame's pixels at world points or over a grid, the edge and
  // the direct object a pick finds at a world point.)
  useEffect(() => {
    if (!import.meta.env?.DEV) return;
    const grab = async () => {
      const blob = await renderer.current?.capture?.(); if (!blob) return null;
      const bmp = await createImageBitmap(blob), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      return { data: g.getImageData(0, 0, bmp.width, bmp.height).data, width: bmp.width, height: bmp.height };
    };
    const at = (img: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) => {
      const i = (Math.min(img.height - 1, Math.max(0, Math.round(y))) * img.width + Math.min(img.width - 1, Math.max(0, Math.round(x)))) * 4;
      return [img.data[i], img.data[i + 1], img.data[i + 2]];
    };
    const screen = (p: Vec3) => camera.current.project(p, canvas.current!.clientWidth, canvas.current!.clientHeight);
    const w = window as unknown as Record<string, unknown>;
    w.__studioPixels = async (points: Vec3[]) => {
      const img = await grab(); if (!img) return null;
      const k = img.width / Math.max(1, canvas.current!.clientWidth);
      return points.map(p => { const q = screen(p); return at(img, q[0] * k, q[1] * k); });
    };
    w.__studioFrame = async (n: number) => {
      const img = await grab(); if (!img) return null;
      const out: number[] = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push(...at(img, ((i + 0.5) / n) * img.width, ((j + 0.5) / n) * img.height));
      return out;
    };
    w.__studioEdgeAt = (p: Vec3, radius = 6) => {
      const r = renderer.current; if (!r) return null;
      const q = screen(p), hit = r.pickEdge(q[0], q[1], camera.current, viewState(), radius);
      if (!hit) return null;
      const m = uploadedBodies.current?.bodies[hit.body]?.mesh, segs: number[][] = [];
      if (m) for (let s = 0; s < m.edgeLines.length; s += 6) if (m.edgeOfSegment[s / 3] === hit.edge) segs.push([...m.edgeLines.subarray(s, s + 6)]);
      return { ...hit, segments: segs, ...(bandRail(hit) ? { rail: bandRail(hit)!.name } : {}) };
    };
    w.__studioSelectedBandRail = () => bandRail(readSelectedBandRail())?.name ?? null;
    w.__studioCylinderDisplayBytes = () => propsRef.current.bodies[0]?.mesh.cylinderDetail?.tiers.map(packet =>
      packet.positions.byteLength + packet.normals.byteLength + packet.faceOfVertex.byteLength + packet.indices.byteLength + packet.edgeLines.byteLength + packet.edgeOfSegment.byteLength);
    w.__studioSweepCylinderMesh = () => {
      const mesh = uploadedBodies.current?.bodies[0]?.mesh;
      return mesh ? Array.from(mesh.positions) : null;
    };
    w.__studioLoftDisplay = (index = 0) => {
      const upload = uploadedBodies.current, original = upload?.source[index]?.mesh, current = upload?.bodies[index]?.mesh;
      const detail = original?.loftDetail;
      if (!detail || !original || current?.positions !== detail.positions) return null;
      return { ...('kind' in detail ? { kind: detail.kind } : { error: detail.error }),
        triangles: current.indices.length / 3, baseTriangles: original.indices.length / 3 };
    };
    w.__studioSurfacePoint = (point: Vec3) => {
      const q = screen(point);
      return renderer.current?.pickSurfacePoint?.(q[0], q[1], camera.current) ?? null;
    };
    w.__studioEye = () => camera.current.eye();
    w.__studioCamera = () => { const c = camera.current; return { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }; };
    w.__studioCameraBasis = () => { const c = camera.current, b = c.basis(); return { ...b, roll: c.roll, freeOrbit: c.freeOrbit, viewAngleLock: { ...c.viewAngleLock } }; };
    // (O10, for the flow: tracking on or off, and the last frame tracked in each display mode.)
    w.__studioFrameCost = (on?: boolean) => { if (on !== undefined) { frameCostOn.current = on; renderer.current?.trackFrameCost(on); requestRef.current(); } return renderer.current?.frameCosts() ?? {}; };
    w.__studioTechnicalSectionStats = () => renderer.current?.technicalSectionStats?.() ?? null;
    w.__studioDirectAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickDirect?.(q[0], q[1], camera.current) ?? null; };
    w.__studioDirectSegments = (id: string) => {
      const item = uploadedDirect.current?.items.find(candidate => candidate.id === id && candidate.kind === 'curve');
      return item ? Array.from(item.positions) : null;
    };
    w.__studioInstanceAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickInstanceFace?.(q[0], q[1], camera.current) ?? null; };
    w.__studioPickPixelAt = (p: Vec3) => { const q = screen(p); const c = canvas.current; return c ? resolvePickPixel(q[0], q[1], c.clientWidth, c.clientHeight, c.width, c.height) : null; };
    w.__studioInstanceEdgeAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickInstanceEdge?.(q[0], q[1], camera.current) ?? null; };
    w.__studioProject = (p: Vec3) => screen(p);
    // (RS2, for the flow: the links marked in contact as a motion plays.)
    w.__studioContactLinks = () => [...(propsRef.current.contactLinks ?? [])];
    w.__studioStepConnections = () => ({
      highlights: propsRef.current.connectionHighlights ?? null,
      overlay: propsRef.current.stepConnectionOverlay ?? null,
    });
  }, [backend]);
  // G7: the bounding box, the measure line, the underlays' polylines and the SubD cage's edges as engine lines on WebGPU —
  // made when they change (keyed by their content: the App hands new objects each render), not projected every frame;
  // WebGL2 keeps them SVG. Their looks as styles.css drew them.
  const isFarOverlay = (coords: readonly number[]) => coords.some((v) => Math.abs(v) >= 65536);
  const sketching = !!props.sketch, bb = props.boundsBox, bbKey = bb && !sketching ? [...bb.min, ...bb.max].join(',') : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    r.setOverlayLines('bbox', bbKey ? { segments: new Float64Array(boxSegments(bbKey.split(',').map(Number))), ...BBOX_LOOK } : null); request();
  }, [bbKey, backend]);
  const activeMeasureOverlay: MeasureOverlay | null = props.measureOverlay
    ?? (props.measureLine
      ? { kind: 'distance', a: props.measureLine.a, b: props.measureLine.b, valueMm: 0, label: props.measureLine.label }
      : null);
  const measureOverlayKey = activeMeasureOverlay
    ? activeMeasureOverlay.kind === 'angle'
      ? `angle:${activeMeasureOverlay.vertex.join(',')}:${activeMeasureOverlay.label}`
      : `${activeMeasureOverlay.kind}:${activeMeasureOverlay.a.join(',')}:${activeMeasureOverlay.b.join(',')}:${activeMeasureOverlay.label}`
    : '';
  useEffect(() => {
    setMeasureDriveEdit(prev => (prev && !prev.key.startsWith('pinned:') && prev.key !== measureOverlayKey ? null : prev));
  }, [measureOverlayKey]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    // Measurement arrows, witness ticks, angle arcs, diameter arrows & interactive click-to-drive pills
    // render uniformly in crisp SVG on both WebGPU & WebGL2 (#292), so keep GPU measure line clear.
    r.setOverlayLines('measure', null); request();
  }, [measureOverlayKey, themeName, backend]);
  // G15: the box's size as chips (the SVG's colours a theme), engine labels on WebGPU — over the
  // scene at full strength, as the SVG drew them.
  // Far-from-origin overlays (>= 65536 mm) keep label chips in SVG so GPU relative raster stays active for lines/points.
  const bbLabel = bb && !sketching ? bb.label : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    const b = bbKey ? bbKey.split(',').map(Number) : null;
    // (Above the box in the world — 0.4 of its diagonal over its top's centre, clear of its far corner — as the SVG chip sat above it on screen.)
    const lift = b ? 0.4 * Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) : 0;
    r.setOverlayLabels('bbox:label', b && !isFarOverlay(b) ? { labels: [{ text: bbLabel, at: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[5] + lift], size: 12, align: [0.5, 1], offset: [0, -4] }], ...chipLook(themeName), over: true } : null); request();
  }, [bbKey, bbLabel, themeName, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    r.setOverlayLabels('measure:label', null); request();
  }, [measureOverlayKey, themeName, backend]);
  const pcbFitLabelsKey = props.pcbFitLabels?.length && !sketching ? JSON.stringify(props.pcbFitLabels) : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    const list = pcbFitLabelsKey ? JSON.parse(pcbFitLabelsKey) as { text: string; at: [number, number, number] }[] : [];
    r.setOverlayLabels('pcb:fit', list.length
      ? { labels: list.map(item => ({ text: item.text, at: item.at, size: 11, align: [0.5, 1] as const, offset: [0, -6] as const })), ...chipLook(themeName), over: true }
      : null);
    request();
  }, [pcbFitLabelsKey, themeName, backend]);
  // G13: the frames' triads and names as engine lines and labels on WebGPU, over the scene; made when the pose moves them
  // (keyed by their content).
  const frames = props.frames, frameSize = props.frameSize ?? 25;
  const framesKey = frames?.length && !sketching ? JSON.stringify([frameSize, frames.map(f => [f.name, f.kind ?? '', ...f.o, ...f.R])]) : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines || !r.setOverlayLabels) return;
    const list = framesKey ? (JSON.parse(framesKey)[1] as (string | number)[][]).map(a => ({ name: a[0] as string, kind: (a[1] || undefined) as FrameTriad['kind'], o: a.slice(2, 5) as Vec3, R: a.slice(5) as number[] })) : [];
    // (The names first, the axes after them: drawn later, an axis that turns under its name stays seen over the chip.)
    for (const kind of ['tool', 'sensor'] as const) {
      const labels = list.filter(f => (f.kind ?? 'tool') === kind).map(f => ({ text: f.name, at: f.o, size: 11, align: [0, 1] as const, offset: [8, -6] as const }));
      r.setOverlayLabels('frames:' + kind, labels.length ? { labels, color: '#121315', chip: { fill: FRAME_CHIP[kind], padding: 3 }, over: true } : null);
    }
    for (const [axis, color] of FRAME_AXES) {
      const segments = list.flatMap(f => [...f.o, ...frameAxisEnds(f, frameSize)[axis]]);
      r.setOverlayLines('frames:' + axis, segments.length ? { segments, color, width: 2, over: true } : null);
    }
    request();
  }, [framesKey, frameSize, backend]);
  // (DEV, for the flow: the frames drawn, each's origin and axis ends in the world.)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __studioFrameTriads: () => unknown }).__studioFrameTriads = () => (framesKey ? props.frames ?? [] : []).map(f => ({ name: f.name, kind: f.kind ?? 'tool', o: f.o, ...frameAxisEnds(f, frameSize) }));
  });
  const underlayKeys = useRef<string[]>([]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const keys: string[] = [];
    if (!sketching) for (const u of props.underlays ?? []) {
      keys.push('underlay:' + u.id); r.setOverlayLines('underlay:' + u.id, { segments: polylineSegments(u.lines), ...UNDERLAY_LOOK });
      // (Its texts on the drawing's plane at their height, G15: anchored at the first line's baseline-left, as SVG set them.)
      if (r.setOverlayLabels && u.texts.length) { keys.push('underlay:text:' + u.id); r.setOverlayLabels('underlay:text:' + u.id, { labels: u.texts.map(underlayLabel), ...UNDERLAY_TEXT_LOOK }); }
    }
    for (const k of underlayKeys.current) if (!keys.includes(k)) { if (k.startsWith('underlay:text:')) r.setOverlayLabels?.(k, null); else r.setOverlayLines(k, null); }
    underlayKeys.current = keys; request();
  }, [props.underlays, sketching, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const lines = props.cage && !sketching ? cageLines(props.cage) : [], points = props.cage && !sketching && r.setOverlayPoints ? cagePoints(props.cage) : [];
    for (const k of CAGE_LINE_KEYS) {
      if (!lines.some(l => l[0] === k)) r.setOverlayLines(k, null);
      if (!points.some(p => p[0] === k)) r.setOverlayPoints?.(k, null);
    }
    for (const [k, l] of lines) r.setOverlayLines(k, l);
    for (const [k, p] of points) r.setOverlayPoints!(k, p);
    request();
  }, [props.cage, sketching, backend]);
  // G8: the workspace map's voxels as engine points (squares of 3, their band's colour), depth-tested with their hidden
  // ones faint, made when the map changes; SVG on WebGL2.
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayPoints) return;
    r.setOverlayPoints('cloud', props.cloud?.length && !sketching ? cloudPoints(props.cloud) : null); request();
  }, [props.cloud, sketching, backend]);
  const scOverlay = props.stepConnectionOverlay;
  const scSegKey = scOverlay && !sketching ? scOverlay.segments.map(v => +v.toFixed(4)).join(',') : '';
  const scPtKey = scOverlay && !sketching ? scOverlay.points.map(v => +v.toFixed(4)).join(',') : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const segs = scSegKey ? scSegKey.split(',').map(Number) : [];
    r.setOverlayLines('steps:connections:lines', segs.length && !isFarOverlay(segs)
      ? { segments: new Float64Array(segs), color: ACCENT_OF[themeName], width: 2.4, opacity: 0.95, over: true } : null);
    request();
  }, [scSegKey, themeName, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayPoints) return;
    const pts = scPtKey ? scPtKey.split(',').map(Number) : [];
    r.setOverlayPoints('steps:connections:points', pts.length && !isFarOverlay(pts)
      ? { positions: new Float32Array(pts), color: ACCENT_OF[themeName], size: 7, shape: 'circle', opacity: 0.95, over: true } : null);
    request();
  }, [scPtKey, themeName, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r) return;
    const boxes = !sketching && props.interferenceHighlights?.length ? props.interferenceHighlights : null;
    r.setInterferenceBoxes?.(boxes);
    if (r.setOverlayLines) {
      r.setOverlayLines(
        'interference:clash',
        boxes ? { segments: buildInterferenceOverlaySegments(boxes), color: '#ef4444', width: 2.8, opacity: 1, over: true } : null,
      );
    }
    request();
  }, [props.interferenceHighlights, sketching, backend]);
  // (By content: the list is rebuilt on every render; the last one is kept while its content is the same.)
  const instanceFacesRef = useRef<readonly InstanceFace[]>([]);
  if (!sameInstanceFaces(instanceFacesRef.current, props.instanceFaces ?? [])) instanceFacesRef.current = props.instanceFaces ?? [];
  const instanceFaces = instanceFacesRef.current;
  useEffect(() => { renderer.current?.setInstanceFaces?.([...instanceFaces]); request(); }, [instanceFaces, props.instances, backend]);

  const { sketchRail, frameSketch, frameActiveSketch, faceActiveSketch } = useViewportSketchFraming(
    canvas, camera, sketching, props.sketch?.plane, () => propsRef.current.sketch?.plane, requestRef,
  );

  const boundsForFit = () => {
    const p = propsRef.current;
    if (sourceProps.printActive) {
      return sourceProps.printDisplay && printSceneBounds(sourceProps.bodies, sourceProps.printDisplay.summary.modelToBed, sourceProps.hiddenBodies);
    }
    const bodyBounds = renderer.current?.bounds(!p.sketch && !p.render && !sourceProps.camActive) ?? null;
    const skelBounds = !p.sketch ? (p.skeletonBounds ?? null) : null;
    const sketchPlaneBounds = !p.sketch
      ? boundsOfProfilesAndPlanes(p.profiles, bodyBounds ? undefined : p.constructionPlanes)
      : null;
    return mergeBounds(mergeBounds(bodyBounds, skelBounds), sketchPlaneBounds);
  };

  useImperativeHandle(ref, () => ({
    camera: camera.current,
    startSketchPrimitiveAt: input.startSketchPrimitiveAt,
    fit(box) {
      propsRef.current.onUserCameraInteract?.();
      const r = renderer.current;
      if (r && !box && !sourceProps.printActive) {
        syncDisplayedBodies(r);
        const insts = propsRef.current.instances ?? [];
        if (rendererInstances.current?.renderer !== r || rendererInstances.current.instances !== insts) {
          r.setInstances?.(insts, propsRef.current.instanceSelection ?? []);
          rendererInstances.current = { renderer: r, instances: insts };
        }
        r.setInstanceTransforms?.(propsRef.current.instanceTransforms ?? null);
      }
      const b = sourceProps.printActive ? boundsForFit() : box ?? boundsForFit();
      if (b) fitBounds(b);
      request();
    },
    fitIfOffscreen(box) {
      const el = canvas.current;
      const checkBox = box ?? boundsForFit();
      if (!el || !checkBox) return false;
      const w = el.clientWidth, h = el.clientHeight;
      if (!(w > 0 && h > 0)) return false;
      camera.current.aspect = w / Math.max(1, h);
      if (camera.current.isBoundsInView(checkBox, w, h)) return false;
      const targetBounds = boundsForFit() ?? checkBox;
      propsRef.current.onUserCameraInteract?.();
      fitBounds(targetBounds);
      request();
      return true;
    },
    setView(name) {
      ++turning.current;
      propsRef.current.onUserCameraInteract?.();
      propsRef.current.onHoverScalar?.(null);
      camera.current.setView(name);
      const bounds = boundsForFit();
      if (bounds) fitBounds(bounds);
      request();
    },
    frameSketch,
    frameActiveSketch,
    faceActiveSketch,
    toggleOrtho() { propsRef.current.onUserCameraInteract?.(); setOrthographic(!camera.current.ortho); request(); return camera.current.ortho; },
    getDisplayModeStatus() {
      const status = renderer.current?.getDisplayModeStatus?.() ?? null;
      return instanceDisplayStatus(status, renderer.current, !!propsRef.current.instances?.length);
    },
    setTheme(name) { theme.current = name; setThemeName(name); renderer.current?.setTheme(name); request(); },
    setAo(on) { ao.current = on; if (renderer.current) renderer.current.aoEnabled = on; request(); },
    capture() {
      const r = renderer.current;
      if (!r?.capture) return Promise.resolve(null);
      r.render(camera.current, viewState());
      return r.capture();
    },
    async createRenderPathTrace(options) {
      const r = renderer.current, c = canvas.current;
      if (!propsRef.current.render || !r?.createPathTrace || !c) throw new Error('Path tracing needs the Render workspace and WebGPU.');
      r.render(camera.current, viewState());
      const width = 640, height = Math.max(1, Math.round(width * c.clientHeight / Math.max(1, c.clientWidth)));
      const session = await r.createPathTrace(camera.current, {
        width,
        height,
        temporalReprojection: options?.temporalReprojection ?? true,
      });
      if (renderer.current !== r || !propsRef.current.render) { session.dispose(); throw new Error('The Render workspace closed before the still was ready.'); }
      return session;
    },
    async syncRenderPathTraceCamera(session) {
      const r = renderer.current;
      if (!r?.syncPathTraceCamera) return;
      await r.syncPathTraceCamera(session, camera.current);
    },
    meshAssemblyGpuDrivenStats() {
      return renderer.current?.meshAssemblyGpuDrivenStats?.() ?? null;
    },
    recordVideo(count, fps, draw, postDraw) { return recordCanvas(canvas.current!, count, fps, draw, request, renderer.current?.drawNow ? () => renderer.current?.drawNow?.() : undefined, postDraw); },
    pickRenderFocus(done) {
      finishFocusPick(null);
      if (!propsRef.current.render || propsRef.current.sketch || !renderer.current?.pickSurfacePoint) { done(null); return () => undefined; }
      focusPick.current = done; setPickingFocus(true);
      return () => { if (focusPick.current === done) finishFocusPick(null); };
    },
    getCamera() { const c = camera.current; return { target: [...c.target] as [number, number, number], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }; },
    setCamera(v) { ++turning.current; const c = camera.current; c.target = [...v.target] as Vec3; c.distance = v.distance; c.yaw = v.yaw; c.pitch = v.pitch; c.roll = 0; c.fovY = v.fovY; setOrthographic(v.ortho); request(); },
    setAnimating(active) {
      animating.current = active;
      const r = renderer.current;
      if (!r) return;
      window.clearTimeout(settle.current);
      if (r.interacting !== active) {
        r.interacting = active;
        if (!active) request();
      }
    },
    get backend() { return backend; },
    overlayLines() { return renderer.current?.overlayLines?.() ?? {}; },
    overlayTexts() { return renderer.current?.overlayTexts?.() ?? {}; },
    computeDevice() { return renderer.current?.computeDevice?.() ?? null; },
    trackFrameCost(on) { frameCostOn.current = on; renderer.current?.trackFrameCost(on); request(); },
    frameCosts() { return renderer.current?.frameCosts() ?? {}; },
    findHiddenUnderCursor: input.findHiddenUnderCursor,
  }));

  const sketchTool = props.sketch?.tool;
  useEffect(input.resetSketchTool, [sketchTool, !!props.sketch]);

  // Overlay: sketch preview, dimension labels and the move gizmo, projected each frame.
  /** G24 on WebGL2 (no engine labels): each annotation text at its point, facing the eye, in the SVG overlay. */
  const pmiSvg = (items: readonly ModelAnnotation[], selected: string | null) => {
    const c = canvas.current; if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight, texts: React.ReactNode[] = [];
    const r = renderer.current; if (!r || r.setOverlayLabels) return null;
    const owner = { items, renderer: r, canvas: c, cameraKey: pmiSvgCameraKey(camera.current, c) };
    let committed: PmiSvgCommit | null = null;
    for (const [ai, a] of items.entries()) for (const [k, t] of a.texts.entries()) {
      if (!t.text.trim() || !pmiSvgAnchorVisible(t.at, camera.current)) continue;
      const q = camera.current.project(t.at as Vec3, w, h);
      if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) continue;
      texts.push(<text data-pmi-id={a.id} data-pmi-item={ai} data-pmi-text={k} key={a.id + ':' + k} x={q[0]} y={q[1]} textAnchor={t.align} className={'pmi-text' + (a.id === selected ? ' sel' : '')}>{t.text}</text>);
    }
    return <svg ref={element => {
      if (element) { committed = { ...owner, element }; pmiSvgCommit.current = committed; }
      else if (pmiSvgCommit.current === committed) pmiSvgCommit.current = null;
    }} className="vp-overlay pmi" width={w} height={h} aria-hidden="true">{texts}</svg>;
  };
  const overlay = () => {
    /** The overlay lines are the engine's (G7): only their labels, points and texts stay SVG. */
    const engineLines = !!renderer.current?.setOverlayLines;
    const c = canvas.current; if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight; const cam = camera.current;
    const items: React.ReactNode[] = [];
    if (props.centreOfMass) {
      const p = projectOverlaySegment(cam, props.centreOfMass, props.centreOfMass, w, h)?.[0];
      if (p) items.push(<g key="centre-of-mass" aria-label="Pinned centre of mass marker" data-position={props.centreOfMass.join(',')} pointerEvents="none">
        <circle cx={p[0]} cy={p[1]} r={7} fill="none" stroke="#ffc247" strokeWidth={2}/>
        <path d={`M${p[0]-10},${p[1]}h20M${p[0]},${p[1]-10}v20`} stroke="#ffc247" strokeWidth={2}/>
        <text x={p[0]+12} y={p[1]-10} fill="white" stroke="#191919" strokeWidth={3} paintOrder="stroke" fontSize={12}>COM · accepted</text>
      </g>);
    }
    if (props.placeOnFaceIndicator) {
      const ind = props.placeOnFaceIndicator;
      const tipLen = Math.max(8, Math.min(28, cam.distance * 0.08));
      const tip: Vec3 = [ind.point[0] + ind.normal[0] * tipLen, ind.point[1] + ind.normal[1] * tipLen, ind.point[2] + ind.normal[2] * tipLen];
      const tanTip: Vec3 = [ind.point[0] + ind.tangent[0] * (tipLen * 0.55), ind.point[1] + ind.tangent[1] * (tipLen * 0.55), ind.point[2] + ind.tangent[2] * (tipLen * 0.55)];
      const seg = projectOverlaySegment(cam, ind.point, tip, w, h);
      const tSeg = projectOverlaySegment(cam, ind.point, tanTip, w, h);
      if (seg) {
        const [p0, p1] = seg;
        const accent = ind.tracking ? '#38bdf8' : '#34d399';
        items.push(
          <g key="place-on-face-indicator" aria-label="Place on face target normal" data-place-on-face-target="true" pointerEvents="none">
            {tSeg && <line x1={tSeg[0][0]} y1={tSeg[0][1]} x2={tSeg[1][0]} y2={tSeg[1][1]} stroke="#f59e0b" strokeWidth={2} strokeDasharray="3 2" />}
            <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} stroke="#0f172a" strokeWidth={5} strokeLinecap="round" />
            <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} stroke={accent} strokeWidth={2.5} strokeLinecap="round" />
            <circle cx={p0[0]} cy={p0[1]} r={5} fill={accent} stroke="#0f172a" strokeWidth={2} />
            <circle cx={p1[0]} cy={p1[1]} r={3} fill={accent} stroke="#0f172a" strokeWidth={1.5} />
          </g>,
        );
      }
    }

    if (props.curvatureComb && !props.modelUnavailable)
      items.push(<CurvatureComb key="curvature-comb" overlay={props.curvatureComb} projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)} />);
    if (props.feaBoundaryStudy && !props.sketch && !props.render && !props.modelUnavailable) {
      items.push(
        <FeaBoundaryOverlay
          key="fea-boundary-overlay"
          bodies={props.bodies}
          study={props.feaBoundaryStudy}
          cameraDistance={cam.distance}
          projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)}
        />,
      );
    }
    if (props.constructionPlanes?.length && !props.sketch && !props.modelUnavailable)
      items.push(<ConstructionPlanesOverlay key="construction-planes" planes={props.constructionPlanes} cam={cam} w={w} h={h} />);
    if (props.filletEndpoints && 'start' in props.filletEndpoints && !props.modelUnavailable) {
      const ends = props.filletEndpoints;
      items.push(<g key="fillet-endpoints" aria-label="Fillet endpoints" pointerEvents="none">{[{label:'Start',at:ends.start},{label:'End',at:ends.end},...(ends.stations ?? [])].map(({label,at}) => {
        const p = projectOverlaySegment(cam, at, at, w, h)?.[0];
        const displayLabel = label === 'Start'
          ? studioT('entity.filletEndpoint.start')
          : label === 'End'
            ? studioT('entity.filletEndpoint.end')
            : label;
        return p ? <g key={label} data-fillet-endpoint={label === 'Start' || label === 'End' ? label : undefined} data-fillet-station={label.startsWith('Interior') ? label : undefined} data-position={at.join(',')} aria-label={`${label} endpoint`}><circle cx={p[0]} cy={p[1]} r={5} fill={label === 'Start' ? '#55d9ff' : '#ffc247'} stroke="#191919" strokeWidth={2}/><text x={p[0]+9} y={p[1]-9} fill="white" stroke="#191919" strokeWidth={3} paintOrder="stroke" fontSize={13}>{displayLabel}</text></g> : null;
      })}</g>);
    }
    // Issue #161: Crisp camera-projected SVG 3D edge hover & selection highlights (zero z-fighting,
    // overcomes WebGPU 1px physical line-list clamp on Retina displays; rendered below fillet/gizmo overlays).
    if (!props.sketch && !props.render && !props.modelUnavailable && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
      const overlayOffsets = offsetsOf(props);
      const selectedEdges = renderedEdgeSelection();
      const so = props.selectOtherPreview ?? null;
      const rawHoverEdge = gizmoInteracting.current
        ? null
        : so && !so.hidden && so.kind === 'edge' && so.bodyIndex !== undefined && so.edgeIndex !== undefined
          ? { body: so.bodyIndex, edge: so.edgeIndex }
          : hover.current.edge;
      const hoverEdge = rawHoverEdge && !selectedEdges.some(e => e.body === rawHoverEdge.body && e.edge === rawHoverEdge.edge)
        ? rawHoverEdge
        : null;
      const projectSeg = (a: Vec3, b: Vec3) => projectOverlaySegment(cam, a, b, w, h);

      if (hoverEdge) {
        const hoverOv = projectBodyEdgeOverlay({
          bodies: props.bodies,
          edgeRefs: [hoverEdge],
          projectSegment: projectSeg,
          hiddenBodies: props.hiddenBodies,
          offsets: overlayOffsets,
          transforms: props.transforms,
        });
        if (hoverOv.pathD) {
          items.push(
            <g key="viewport-edge-hover" data-viewport-edge-hover="true" aria-label="Hovered 3D edge" pointerEvents="none">
              <path d={hoverOv.pathD} fill="none" stroke="#38bdf8" strokeOpacity={0.35} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
              <path d={hoverOv.pathD} fill="none" stroke="#38bdf8" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              {hoverOv.endpoints.map(([ex, ey], idx) => (
                <circle key={idx} cx={ex} cy={ey} r={3} fill="#e0f2fe" stroke="#0284c7" strokeWidth={1.5} />
              ))}
            </g>,
          );
        }
      }

      if (selectedEdges.length > 0) {
        const selOv = projectBodyEdgeOverlay({
          bodies: props.bodies,
          edgeRefs: selectedEdges,
          projectSegment: projectSeg,
          hiddenBodies: props.hiddenBodies,
          offsets: overlayOffsets,
          transforms: props.transforms,
        });
        if (selOv.pathD) {
          items.push(
            <g key="viewport-edge-selected" data-viewport-edge-selected="true" aria-label="Selected 3D edge" pointerEvents="none">
              <path d={selOv.pathD} fill="none" stroke="#0f172a" strokeOpacity={0.82} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" />
              <path d={selOv.pathD} fill="none" stroke="#60a5fa" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
              {selOv.endpoints.map(([ex, ey], idx) => (
                <circle key={idx} cx={ex} cy={ey} r={3.5} fill="#ffffff" stroke="#2563eb" strokeWidth={1.75} />
              ))}
            </g>,
          );
        }
      }
    }
    if (props.filletPickedEdgeHighlight && !props.modelUnavailable) {
      const segments = props.filletPickedEdgeHighlight;
      items.push(<g key="fillet-picked-edge-location" aria-label="Picked fillet edge location" pointerEvents="none">
        {segments.map(([a, b], index) => {
          const segment = projectOverlaySegment(cam, a, b, w, h);
          return segment ? <g key={index}>
            <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#191919" strokeWidth={6} />
            <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#f472d0" strokeWidth={3} />
          </g> : null;
        })}
      </g>);
    }
    if (props.filletBottleneckHighlight && props.filletBottleneckHighlight.length > 0 && !props.modelUnavailable) {
      const segments = props.filletBottleneckHighlight;
      items.push(
        <g key="fillet-bottleneck-edges" data-fillet-bottleneck-edge="true" aria-label="Bottleneck fillet edge" pointerEvents="none">
          {segments.map(([a, b], index) => {
            const segment = projectOverlaySegment(cam, a, b, w, h);
            return segment ? (
              <g key={index}>
                <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#191919" strokeWidth={7} strokeLinecap="round" />
                <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#ef4444" strokeWidth={4} strokeLinecap="round" />
                <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#f59e0b" strokeWidth={1.75} strokeDasharray="5 4" strokeLinecap="round" />
              </g>
            ) : null;
          })}
        </g>,
      );
    }
    if (props.explodeTrails && props.explodeTrails.length > 0 && !props.modelUnavailable) {
      items.push(
        <g key="assembly-explode-trails" data-explode-trail="true" aria-label="Assembly explode guide lines" pointerEvents="none">
          {props.explodeTrails.map((trail, index) => {
            const segment = projectOverlaySegment(cam, trail.from, trail.to, w, h);
            return segment ? (
              <g key={`${trail.instanceId}-${index}`} data-explode-trail-id={trail.instanceId}>
                <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#0f172a" strokeOpacity={0.45} strokeWidth={2.75} strokeDasharray="6 4" strokeLinecap="round" />
                <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#38bdf8" strokeOpacity={0.92} strokeWidth={1.6} strokeDasharray="6 4" strokeLinecap="round" />
                <circle cx={segment[0][0]} cy={segment[0][1]} r={2.5} fill="#94a3b8" stroke="#0f172a" strokeWidth={0.8} />
                <circle cx={segment[1][0]} cy={segment[1][1]} r={3} fill="#38bdf8" stroke="#0f172a" strokeWidth={0.8} />
              </g>
            ) : null;
          })}
        </g>,
      );
    }
    if (props.continuityLocation && !props.modelUnavailable)
      items.push(<ContinuityLocation key="continuity-location" curve={props.continuityLocation} project={point => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null} />);
    let errorCallout: React.ReactNode = null;
    if (props.errorDiagnostic) {
      const diag = props.errorDiagnostic;
      const projectPt = (point: Vec3) => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null;
      const projectedAnchor = diag.anchorPoint
        ? projectPt([diag.anchorPoint[0], diag.anchorPoint[1], diag.anchorPoint[2]])
        : null;
      const studioEl = c.closest('.studio');
      const canvasRect = c.getBoundingClientRect();
      let safeTop = 56;
      let safeLeft = 16;
      let safeRight = w - 16;
      let safeBottom = h - 16;
      if (studioEl) {
        const chromeTop = parseFloat(getComputedStyle(studioEl).getPropertyValue('--chrome-top'));
        const topChrome = Array.from(studioEl.querySelectorAll('.topbar, nav.toolbar, .command-ribbon'), el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0 && r.bottom > canvasRect.top);
        const topLimit = Math.max(
          Number.isFinite(chromeTop) ? chromeTop : 0,
          ...topChrome.map(r => r.bottom - canvasRect.top),
        );
        if (topLimit > 0) safeTop = Math.max(safeTop, topLimit + 12);
        const leftChrome = Array.from(studioEl.querySelectorAll('.browser, .browser-dock'), el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0 && r.right > canvasRect.left && r.left < canvasRect.right);
        for (const r of leftChrome) safeLeft = Math.max(safeLeft, r.right - canvasRect.left + 12);
        const rightChrome = Array.from(studioEl.querySelectorAll('.dock, .dock-strip, .hud'), el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0 && r.left < canvasRect.right && r.right > canvasRect.left);
        for (const r of rightChrome) safeRight = Math.min(safeRight, r.left - canvasRect.left - 12);
        const bottomChrome = Array.from(studioEl.querySelectorAll('.history'), el => el.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0 && r.top < canvasRect.bottom);
        for (const r of bottomChrome) safeBottom = Math.min(safeBottom, r.top - canvasRect.top - 12);
      }
      const pos = computeCalloutPosition(projectedAnchor, w, h, {
        top: safeTop,
        left: safeLeft,
        right: safeRight,
        bottom: safeBottom,
      });
      items.push(
        <ErrorDiagnosticSvgOverlay
          key="error-diagnostic"
          resolved={diag}
          projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)}
          projectPoint={projectPt}
          calloutAnchor={diag.origin !== 'hud' && projectedAnchor ? pos.leaderTarget : null}
        />,
      );
      // When the active feature HUD card already displays this exact diagnostic (`origin === 'hud'`),
      // suppress the duplicate viewport callout so it never clips behind the right HUD card or covers
      // inline dimension inputs (#515).
      if (diag.origin !== 'hud') {
        errorCallout = (
          <ErrorDiagnosticCallout
            key="error-diagnostic-callout"
            resolved={diag}
            position={{ left: pos.left, top: pos.top }}
            {...props.errorDiagnosticActions}
          />
        );
      }
    }
    if (props.meshDefectMarkers && props.meshDefectMarkers.length > 0) {
      items.push(
        <MeshDefectOverlay
          key="mesh-defect-overlay"
          markers={props.meshDefectMarkers}
          projectPoint={point => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null}
        />,
      );
    }
    const sk = props.sketch;
    const workArea = sk?.editDim ? modelFitArea(c) : undefined;
    const dimensionArea = sk?.editDim ? workArea ? {
      x: workArea.left * w, y: workArea.top * h,
      width: (workArea.right - workArea.left) * w, height: (workArea.bottom - workArea.top) * h,
    } : { x: 4, y: 4, width: w - 8, height: h - 8 } : undefined;
    const pointDrag = input.pointDragPreview(sk);
    const pointDragDone = input.pointDragDonePreview(sk);
    const skForOverlay = sk && pointDragDone && sk.done
      ? { ...sk, done: sk.done.map((item, idx) => (idx === pointDragDone.doneIndex ? pointDragDone.shape : item)) }
      : sk;
    const inspection = constraintInspection?.owner === sk && drag.current.mode !== 'spline' && !pointDrag && !pointDragDone ? constraintInspection : null;
    const cornerHandle = sk?.tool === 'select' && !sk.editDim && sk.shape?.kind === 'polygon' &&
      inspection?.target === 'corner' && props.constraintInspection
      ? <SketchCornerSizeHandle draft={inspection} source={sk.shape} store={props.constraintInspection}
        project={point => {
          const [x, y] = cam.project(toWorld(sk.plane, point), w, h);
          return [x, y];
        }}
        pointUnderPointer={event => input.sketchPointFromClient(event, sk.plane)} /> : null;
    const reference = props.sketchSnaps?.twoPoint.read();
    const extension = props.sketchSnaps?.extension.read(sk);
    const referenceHit = reference?.preview ? { at: reference.preview, kind: 'calculated' as const }
      : reference?.picking && twoPointHover.current?.points === reference.points ? twoPointHover.current.hit : null;
    const editor = sk && skForOverlay && sketchOverlayMod.current ? sketchOverlayMod.current.drawSketchOverlay({
      sk: skForOverlay, shape: pointDrag ?? (drag.current.mode === 'spline' ? liveShape.current : skForOverlay.shape), cam, w, h, rail: sketchRail.current, dimensionArea,
      draft: reference ? { cursor: referenceHit?.at ?? null, snap: referenceHit } : sketchDraft.current, bezierPoles: bezierDraft.current.poles, ellipse: ellipseDraft.current, centreArc: carc.current,
      extensionGuide: extension?.stage === 'guide' ? extension.guide : undefined,
      pathGap: props.pathGap?.read(sk) ?? undefined,
      circleChord: props.circleChord?.read(sk) ?? undefined,
      overlaidLine: props.overlaidLine,
      openEnds: props.openEnds,
      dragTrim: input.dragTrimPreview(),
      inspected: inspection?.target === 'row' ? inspection.entry.involves
        : inspection?.target === 'mobility' ? [inspection.entity] : undefined,
      constraintComparison: inspection?.target === 'comparison' && inspection.result.ok ? inspection.result.display : undefined,
      cornerPreview: inspection?.target === 'corner' ? {
        corners: inspection.corners, shape: 'display' in inspection.result && inspection.result.display !== sk.shape
          ? inspection.result.display : undefined,
      } : undefined,
      bandCache, picking: picking(sk), cutting: cutting(sk), banding: banding(sk), pointDragging: Boolean(pointDrag || pointDragDone), parameters: props.sketchParameters,
      doc: props.modelDimDoc,
      ...(() => {
        const extraParameters: Record<string, number> = {};
        const extraExpressions: Record<string, string> = {};
        for (const item of [...(sk.done ?? []), ...(sk.shape ? [sk.shape] : [])]) {
          for (const [k, v] of Object.entries(item.pendingParams ?? {})) {
            extraParameters[k] = v.value;
            if (v.expr) extraExpressions[k] = v.expr;
          }
        }
        return { extraParameters, extraExpressions };
      })(),
      quickDrawActive: Boolean(props.quickDrawActive),
      stabilityTone: props.sketchStabilityTone,
      lengthLabelLayout, items,
      dimensions: { onDimClick: props.onDimClick, onDimEdit: props.onDimEdit, onDimCommit: props.onDimCommit, onRemoveConstraint: props.onRemoveConstraintGlyph },
    }) : null;
    const bb = props.boundsBox;
    if (bb && !sk) {
      const c = (i: number): Vec3 => [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]], q = Array.from({ length: 8 }, (_, i) => cam.project(c(i), w, h));
      const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      const top = q.reduce((b, p) => p[1] < b[1] ? p : b, q[0]), tw = Math.max(60, bb.label.length * 7 + 14);
      const showChip = !engineLines || isFarOverlay([...bb.min, ...bb.max]);
      items.push(<g key="bbox" data-engine-lines={engineLines ? 12 : undefined}>{!engineLines && edges.map(([a, b]) => <line key={a + '-' + b} x1={q[a][0]} y1={q[a][1]} x2={q[b][0]} y2={q[b][1]} className="bbox-line" />)}
        {showChip && <><rect x={top[0] - tw / 2} y={top[1] - 30} width={tw} height={20} rx={4} className="dim-chip" /><text x={top[0]} y={top[1] - 16} textAnchor="middle" className="dim-text">{bb.label}</text></>}</g>);
    }
    // The cage being edited: the mirrored half faint, faces picked (n-gons tinted), edges (creases heavier, open
    // and non-manifold ones marked), vertices (poles ringed), all over the body.
    if (!sk && props.cage) items.push(<CageMarks key="cage" overlay={props.cage} project={q => cam.project(q as Vec3, w, h)} lines={!engineLines} />);
    // Drawings' underlays (O68): their polylines one path each, their texts placed and turned as projected.
    if (!sk) for (const u of props.underlays ?? []) {
      const d: string[] = [];
      if (!engineLines) for (const l of u.lines) l.forEach((p, k) => { const q = cam.project(p, w, h); d.push(`${k ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`); });
      items.push(<g key={'ul' + u.id} aria-label={`Underlay drawing ${u.id}`} className="underlay" data-engine-lines={engineLines ? u.lines.length : undefined}>{!engineLines && <path d={d.join('')} className="underlay-line" fill="none" />}
        {!engineLines && u.texts.map((t, k) => { const a = cam.project(t.at, w, h), b = cam.project([t.at[0] + t.dir[0], t.at[1] + t.dir[1], t.at[2] + t.dir[2]], w, h), c = cam.project([t.at[0] + t.up[0] * t.height, t.at[1] + t.up[1] * t.height, t.at[2] + t.up[2] * t.height], w, h);
          const size = Math.hypot(c[0] - a[0], c[1] - a[1]); return size >= 2 ? <text key={k} x={a[0]} y={a[1]} fontSize={size} className="underlay-text" transform={`rotate(${(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI).toFixed(2)} ${a[0].toFixed(1)} ${a[1].toFixed(1)})`}>{t.text.split('\n').map((ln, i) => <tspan key={i} x={a[0]} dy={i ? size * 1.25 : 0}>{ln}</tspan>)}</text> : null; })}</g>);
    }
    // A workspace map (RM9b): its voxels as small squares, one path a band of manipulability (blue low, red high).
    if (!sk && props.cloud?.length && engineLines) items.push(<g key="cloud" aria-label="Workspace map" data-engine-points={props.cloud.length} />);
    else if (!sk && props.cloud?.length) {
      const bands = Array.from({ length: 8 }, () => [] as string[]);
      for (const c of props.cloud) { const q = cam.project(c.at, w, h); bands[Math.min(7, Math.floor(c.t * 8))].push(`M${(q[0] - 1.5).toFixed(1)} ${(q[1] - 1.5).toFixed(1)}h3v3h-3z`); }
      items.push(<g key="cloud" aria-label="Workspace map">{bands.map((d, k) => d.length ? <path key={k} d={d.join('')} fill={`hsl(${240 - k * 34} 80% 55%)`} fillOpacity={0.75} /> : null)}</g>);
    }
    // The selected curve's or surface's poles, the picked one ringed.
    if (!sk) (props.poles ?? []).forEach(p => {
      const q = cam.project(p.at, w, h), on = p.key === props.pickedPole;
      items.push(<circle key={'pole' + p.key} cx={q[0]} cy={q[1]} r={on ? 5.5 : 3.5} className={on ? 'pole-mark picked' : 'pole-mark'} />);
    });
    // The corner under the pointer, and the picked ones.
    for (const [k, vertex] of (props.pickedVertices ?? []).entries()) {
      const q = cam.project(vertex.at, w, h); items.push(<circle key={'vx' + k} cx={q[0]} cy={q[1]} r={6} className="vertex-mark selected" />);
    }
    const hoveredVertex = propsRef.current.modelUnavailable ? null : hover.current.vertex;
    let vertexSelected = false;
    if (hoveredVertex) for (const vertex of props.pickedVertices ?? []) {
      if (vertex.body === hoveredVertex.body && vertex.at[0] === hoveredVertex.at[0] && vertex.at[1] === hoveredVertex.at[1] && vertex.at[2] === hoveredVertex.at[2]) { vertexSelected = true; break; }
    }
    if (hoveredVertex && !sk && !vertexSelected) {
      const q = cam.project(hoveredVertex.at, w, h);
      const isScanPoint = props.bodies[hoveredVertex.body]?.family === 'point-cloud';
      if (isScanPoint) {
        const label = `${hoveredVertex.at[0].toFixed(1)}, ${hoveredVertex.at[1].toFixed(1)}, ${hoveredVertex.at[2].toFixed(1)} mm`;
        const tw = Math.max(76, label.length * 7.2 + 18);
        items.push(
          <g key="vertex-hover" className="scan-snap-mark" aria-label="Snapped scan point">
            <circle cx={q[0]} cy={q[1]} r={7} className="vertex-mark hover" />
            <line x1={q[0] - 11} y1={q[1]} x2={q[0] - 4} y2={q[1]} className="vertex-mark hover" />
            <line x1={q[0] + 4} y1={q[1]} x2={q[0] + 11} y2={q[1]} className="vertex-mark hover" />
            <line x1={q[0]} y1={q[1] - 11} x2={q[0]} y2={q[1] - 4} className="vertex-mark hover" />
            <line x1={q[0]} y1={q[1] + 4} x2={q[0]} y2={q[1] + 11} className="vertex-mark hover" />
            <rect x={q[0] + 12} y={q[1] - 24} width={tw} height={20} rx={4} className="dim-chip" />
            <text x={q[0] + 12 + tw / 2} y={q[1] - 10} textAnchor="middle" className="dim-text">{label}</text>
          </g>,
        );
      } else {
        items.push(<circle key="vertex-hover" cx={q[0]} cy={q[1]} r={4} className="vertex-mark hover" />);
      }
    }
    // Onshape-style Hover Mate Connector Triad in Assemble mode (F: Flip Z, Q: Rotate 90°).
    if (props.assembleMateConnectors && !sk && !propsRef.current.modelUnavailable) {
      const targetFaceRef = hover.current.face ?? props.selection.faces[0] ?? null;
      const targetFace = targetFaceRef ? props.bodies[targetFaceRef.body]?.mesh.faces[targetFaceRef.face] : undefined;
      const triad = targetFace ? buildMateConnectorTriadFromFace(targetFace, mateTriadOrient) : null;
      if (triad) {
        const axisLen = Math.max(8, cam.distance * 0.12);
        const o2 = cam.project(triad.origin, w, h);
        const x2 = cam.project([triad.origin[0] + triad.xAxis[0] * axisLen, triad.origin[1] + triad.xAxis[1] * axisLen, triad.origin[2] + triad.xAxis[2] * axisLen], w, h);
        const y2 = cam.project([triad.origin[0] + triad.yAxis[0] * axisLen, triad.origin[1] + triad.yAxis[1] * axisLen, triad.origin[2] + triad.yAxis[2] * axisLen], w, h);
        const z2 = cam.project([triad.origin[0] + triad.zAxis[0] * axisLen * 1.25, triad.origin[1] + triad.zAxis[1] * axisLen * 1.25, triad.origin[2] + triad.zAxis[2] * axisLen * 1.25], w, h);
        const faceLabel = humanizeBrepFaceLabel(triad.faceName, studioT);
        const rotLabel = triad.quarterTurns ? ` · ${triad.quarterTurns * 90}°` : '';
        const flipLabel = triad.flipped ? ` · ${studioT('mate.triad.zFlipped')}` : '';
        const hintText = studioT('mate.triad.hint', { face: `${faceLabel}${flipLabel}${rotLabel}` });
        const chipW = Math.max(240, Math.ceil(hintText.length * 7.4 + 24));
        const chipX = Math.min(Math.max(12, o2[0] + 22), Math.max(12, w - chipW - 12));
        const chipY = Math.min(Math.max(12, o2[1] + 22), Math.max(12, h - 36));
        items.push(
          <g
            key="mate-connector-triad"
            aria-label={`Mate Connector on ${faceLabel}`}
            data-mate-connector-triad="true"
            data-flipped={triad.flipped ? 'true' : 'false'}
            data-quarter-turns={String(triad.quarterTurns)}
            pointerEvents="none"
          >
            <line x1={o2[0]} y1={o2[1]} x2={x2[0]} y2={x2[1]} stroke="#ef4444" strokeWidth={2.5} strokeLinecap="round" />
            <line x1={o2[0]} y1={o2[1]} x2={y2[0]} y2={y2[1]} stroke="#22c55e" strokeWidth={2.5} strokeLinecap="round" />
            <line x1={o2[0]} y1={o2[1]} x2={z2[0]} y2={z2[1]} stroke="#38bdf8" strokeWidth={3.2} strokeLinecap="round" />
            <circle cx={z2[0]} cy={z2[1]} r={3.5} fill="#38bdf8" stroke="#0b1120" strokeWidth={1.2} />
            <circle cx={o2[0]} cy={o2[1]} r={7.5} fill="rgba(56,189,248,0.2)" stroke="#ffffff" strokeWidth={2} />
            <circle cx={o2[0]} cy={o2[1]} r={3} fill="#38bdf8" />
            <rect x={chipX} y={chipY} width={chipW} height={22} rx={5} className="dim-chip" />
            <text x={chipX + chipW / 2} y={chipY + 14.5} textAnchor="middle" className="dim-text">{hintText}</text>
          </g>,
        );
      }
    }
    const startMeasure3dPullDrag = (
      e: React.PointerEvent<HTMLElement>,
      opts: {
        key: string;
        a: Vec3;
        b: Vec3;
        defaultOffsetDir?: Vec3;
        initialOffsetVec?: Vec3;
        pinnedId?: string;
        onCleanClick?: () => void;
      },
    ) => {
      e.stopPropagation();
      if (e.button !== 0 || !e.isPrimary) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const initial: Vec3 = opts.initialOffsetVec
        ? [opts.initialOffsetVec[0], opts.initialOffsetVec[1], opts.initialOffsetVec[2]]
        : [0, 0, 0];
      activeMeasurePullRef.current = {
        pointerId: e.pointerId,
        key: opts.key,
        a: opts.a,
        b: opts.b,
        defaultOffsetDir: opts.defaultOffsetDir,
        startClient: [e.clientX, e.clientY],
        initialOffsetVec: initial,
        lastOffsetVec: initial,
        moved: false,
        pinnedId: opts.pinnedId,
        onCleanClick: opts.onCleanClick,
      };
    };
    const moveMeasure3dPullDrag = (e: React.PointerEvent<HTMLElement>) => {
      const pull = activeMeasurePullRef.current;
      if (!pull || pull.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const res = computeMeasure3dPullOutOffset({
        a: pull.a,
        b: pull.b,
        defaultOffsetDir: pull.defaultOffsetDir,
        startClient: pull.startClient,
        currentClient: [e.clientX, e.clientY],
        initialOffsetVec: pull.initialOffsetVec,
        project: pt => cam.project(pt, w, h),
      });
      if (!res.moved) return;
      pull.moved = true;
      pull.lastOffsetVec = res.offsetVec;
      if (pull.pinnedId) {
        props.onUpdatePinnedMeasureOffset?.(pull.pinnedId, res.offsetVec);
      }
      setActiveMeasurePull({ key: pull.key, offsetVec: res.offsetVec });
      redrawOverlay();
    };
    const endMeasure3dPullDrag = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
      const pull = activeMeasurePullRef.current;
      if (!pull || pull.pointerId !== e.pointerId) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      activeMeasurePullRef.current = null;
      if (cancelled) {
        setActiveMeasurePull(null);
        return;
      }
      if (pull.moved) {
        if (pull.pinnedId) {
          props.onUpdatePinnedMeasureOffset?.(pull.pinnedId, pull.lastOffsetVec);
          setActiveMeasurePull(null);
          redrawOverlay();
        } else {
          const pinned = props.onPinActiveMeasureWithOffset?.(pull.lastOffsetVec) ?? null;
          setActiveMeasurePull(null);
          redrawOverlay();
          if (pinned && pinned.canDriveDistance && props.onDrivePinnedMeasure) {
            const initial = pinned.expression
              ? `=${pinned.expression}`
              : String(Math.round(pinned.valueMm * 1000) / 1000);
            setMeasureDriveEdit({ key: `pinned:${pinned.id}`, draft: initial, error: null });
          }
        }
        return;
      }
      setActiveMeasurePull(null);
      redrawOverlay();
      pull.onCleanClick?.();
    };

    let measureDriveControl: React.ReactNode = null;
    const pinnedMeasureControls: React.ReactNode[] = [];
    const liveDirectPull = !sk && direct3dPullOut.current?.moved ? direct3dPullOut.current : null;
    if (liveDirectPull) {
      const ov = liveDirectPull.overlay;
      const vec = liveDirectPull.offsetVec;
      const a2 = cam.project(ov.a, w, h);
      const b2 = cam.project(ov.b, w, h);
      const da2 = cam.project([ov.a[0] + vec[0], ov.a[1] + vec[1], ov.a[2] + vec[2]], w, h);
      const db2 = cam.project([ov.b[0] + vec[0], ov.b[1] + vec[1], ov.b[2] + vec[2]], w, h);
      const directGeom = projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
      if (directGeom) {
        const pillW = Math.max(66, ov.label.length * 7.6 + 18);
        const center2 = ov.kind === 'diameter' ? cam.project(ov.center, w, h) : null;
        items.push(
          <g
            key="direct-3d-pullout-preview"
            className="measure"
            data-direct-3d-edge-pullout="true"
            data-measure-overlay-kind={ov.kind}
            data-measure-label={ov.label}
            data-measure-pullout-active="true"
          >
            <line x1={directGeom.extA[0]} y1={directGeom.extA[1]} x2={directGeom.extA[2]} y2={directGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={directGeom.extB[0]} y1={directGeom.extB[1]} x2={directGeom.extB[2]} y2={directGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={directGeom.dimA[0]} y1={directGeom.dimA[1]} x2={directGeom.dimB[0]} y2={directGeom.dimB[1]} className="measure-line" />
            <polygon points={directGeom.arrowA} className="measure-arrow" />
            <polygon points={directGeom.arrowB} className="measure-arrow" />
            <circle cx={directGeom.edgeA[0]} cy={directGeom.edgeA[1]} r={3} className="measure-point" />
            <circle cx={directGeom.edgeB[0]} cy={directGeom.edgeB[1]} r={3} className="measure-point" />
            {center2 && center2.every(Number.isFinite) && (
              <g data-measure-diameter-center="true">
                <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
              </g>
            )}
            <g data-measure-pill="true">
              <rect
                x={directGeom.pillX - pillW / 2}
                y={directGeom.pillY - 12}
                width={pillW}
                height={24}
                rx={6}
                className="measure-pill-bg"
              />
              <text x={directGeom.pillX} y={directGeom.pillY + 4} textAnchor="middle" className="measure-pill-text">
                {ov.label}
              </text>
            </g>
          </g>,
        );
      }
    }
    const activePinnedVisible = Boolean(
      props.activeMeasurePinId
      && props.pinnedMeasureDimensions?.some(item => !item.hidden && item.id === props.activeMeasurePinId),
    );
    if (activeMeasureOverlay && !sk && !liveDirectPull && !activePinnedVisible) {
      const livePullVec = activeMeasurePullRef.current?.moved && activeMeasurePullRef.current.key === measureOverlayKey
        ? activeMeasurePullRef.current.lastOffsetVec
        : activeMeasurePull && activeMeasurePull.key === measureOverlayKey
          ? activeMeasurePull.offsetVec
          : undefined;
      if (activeMeasureOverlay.kind === 'distance' || activeMeasureOverlay.kind === 'diameter') {
        const a2 = cam.project(activeMeasureOverlay.a, w, h);
        const b2 = cam.project(activeMeasureOverlay.b, w, h);
        const pulledGeom = livePullVec
          ? (() => {
              const da2 = cam.project([activeMeasureOverlay.a[0] + livePullVec[0], activeMeasureOverlay.a[1] + livePullVec[1], activeMeasureOverlay.a[2] + livePullVec[2]], w, h);
              const db2 = cam.project([activeMeasureOverlay.b[0] + livePullVec[0], activeMeasureOverlay.b[1] + livePullVec[1], activeMeasureOverlay.b[2] + livePullVec[2]], w, h);
              return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
            })()
          : null;
        const geom = projectMeasureDistanceGeometry([a2[0], a2[1]], [b2[0], b2[1]], w, h);
        if (geom) {
          const pillX = pulledGeom ? pulledGeom.pillX : geom.pillX;
          const pillY = pulledGeom ? pulledGeom.pillY : geom.pillY;
          const isDrivable = activeMeasureOverlay.kind === 'distance'
            && Boolean(activeMeasureOverlay.drivable)
            && Boolean(props.onDriveMeasureDistance);
          const canPinActive = (activeMeasureOverlay.kind === 'distance' || activeMeasureOverlay.kind === 'diameter')
            && Boolean(props.canPinActiveMeasure)
            && Boolean(props.onPinActiveMeasure);
          const useHtmlPill = isDrivable || canPinActive;
          const pillW = Math.max(66, activeMeasureOverlay.label.length * 7.6 + 18);
          const center2 = activeMeasureOverlay.kind === 'diameter'
            ? cam.project(activeMeasureOverlay.center, w, h)
            : null;
          items.push(
            <g
              key="measure"
              className="measure"
              data-measure-overlay-kind={activeMeasureOverlay.kind}
              data-measure-label={activeMeasureOverlay.label}
              data-measure-pullout-active={pulledGeom ? 'true' : undefined}
            >
              {pulledGeom ? (
                <>
                  <line x1={pulledGeom.extA[0]} y1={pulledGeom.extA[1]} x2={pulledGeom.extA[2]} y2={pulledGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
                  <line x1={pulledGeom.extB[0]} y1={pulledGeom.extB[1]} x2={pulledGeom.extB[2]} y2={pulledGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
                  <line x1={pulledGeom.dimA[0]} y1={pulledGeom.dimA[1]} x2={pulledGeom.dimB[0]} y2={pulledGeom.dimB[1]} className="measure-line" />
                  <polygon points={pulledGeom.arrowA} className="measure-arrow" />
                  <polygon points={pulledGeom.arrowB} className="measure-arrow" />
                  <circle cx={pulledGeom.edgeA[0]} cy={pulledGeom.edgeA[1]} r={3} className="measure-point" />
                  <circle cx={pulledGeom.edgeB[0]} cy={pulledGeom.edgeB[1]} r={3} className="measure-point" />
                </>
              ) : (
                <>
                  <line x1={geom.tickA[0]} y1={geom.tickA[1]} x2={geom.tickA[2]} y2={geom.tickA[3]} className="measure-witness" />
                  <line x1={geom.tickB[0]} y1={geom.tickB[1]} x2={geom.tickB[2]} y2={geom.tickB[3]} className="measure-witness" />
                  <line x1={geom.ax} y1={geom.ay} x2={geom.bx} y2={geom.by} className="measure-line" />
                  <polygon points={geom.arrowA} className="measure-arrow" />
                  <polygon points={geom.arrowB} className="measure-arrow" />
                  <circle cx={geom.ax} cy={geom.ay} r={3} className="measure-point" />
                  <circle cx={geom.bx} cy={geom.by} r={3} className="measure-point" />
                </>
              )}
              {center2 && center2.every(Number.isFinite) && (
                <g data-measure-diameter-center="true">
                  <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                  <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                  <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
                </g>
              )}
              {!useHtmlPill && (
                <g data-measure-pill="true">
                  <rect
                    x={pillX - pillW / 2}
                    y={pillY - 12}
                    width={pillW}
                    height={24}
                    rx={6}
                    className="measure-pill-bg"
                  />
                  <text x={pillX} y={pillY + 4} textAnchor="middle" className="measure-pill-text">
                    {activeMeasureOverlay.label}
                  </text>
                </g>
              )}
            </g>,
          );
          if (activeMeasureOverlay.kind === 'distance' && activeMeasureOverlay.secondaryAngle) {
            const sec = activeMeasureOverlay.secondaryAngle;
            const sv3 = sec.vertex;
            const sarm = sec.armLen;
            const sEndA3: Vec3 = [
              sv3[0] + sec.dirA[0] * sarm,
              sv3[1] + sec.dirA[1] * sarm,
              sv3[2] + sec.dirA[2] * sarm,
            ];
            const sEndB3: Vec3 = [
              sv3[0] + sec.dirB[0] * sarm,
              sv3[1] + sec.dirB[1] * sarm,
              sv3[2] + sec.dirB[2] * sarm,
            ];
            const sv2 = cam.project(sv3, w, h);
            const sa2 = cam.project(sEndA3, w, h);
            const sb2 = cam.project(sEndB3, w, h);
            const sag = projectMeasureAngleGeometry([sv2[0], sv2[1]], [sa2[0], sa2[1]], [sb2[0], sb2[1]], w, h);
            if (sag) {
              const secPillW = Math.max(52, sec.label.length * 8 + 18);
              items.push(
                <g
                  key="measure-secondary-angle"
                  className="measure"
                  data-measure-secondary-angle="true"
                  data-measure-label={sec.label}
                >
                  <line x1={sag.vx} y1={sag.vy} x2={sag.rayAEnd[0]} y2={sag.rayAEnd[1]} className="measure-witness" />
                  <line x1={sag.vx} y1={sag.vy} x2={sag.rayBEnd[0]} y2={sag.rayBEnd[1]} className="measure-witness" />
                  <path d={sag.arcPath} className="measure-arc" fill="none" />
                  <polygon points={sag.arrowA} className="measure-arrow" />
                  <polygon points={sag.arrowB} className="measure-arrow" />
                  <circle cx={sag.vx} cy={sag.vy} r={2.5} className="measure-point" />
                  <g data-measure-pill="true">
                    <rect
                      x={sag.pillX - secPillW / 2}
                      y={sag.pillY - 12}
                      width={secPillW}
                      height={24}
                      rx={6}
                      className="measure-pill-bg"
                    />
                    <text x={sag.pillX} y={sag.pillY + 4} textAnchor="middle" className="measure-pill-text">
                      {sec.label}
                    </text>
                  </g>
                </g>,
              );
            }
          }
          if (useHtmlPill) {
            const drivableInfo = activeMeasureOverlay.kind === 'distance' ? activeMeasureOverlay.drivable : undefined;
            const driveHandler = props.onDriveMeasureDistance;
            const allowZero = drivableInfo?.mode === 'body-translate';
            const editing = isDrivable && measureDriveEdit && measureDriveEdit.key === measureOverlayKey ? measureDriveEdit : null;
            const commitDrive = (rawDraft: string) => {
              if (!driveHandler) return;
              const trimmed = rawDraft.trim();
              if (!trimmed) {
                setMeasureDriveEdit({
                  key: measureOverlayKey,
                  draft: rawDraft,
                  error: studioT(allowZero ? 'measure.driveErrorNonNegative' : 'measure.driveErrorPositive'),
                });
                return;
              }
              const parsedNum = Number(trimmed);
              const isPlainNumber = Number.isFinite(parsedNum) && !trimmed.startsWith('=');
              if (isPlainNumber && (allowZero ? parsedNum < 0 : parsedNum <= 1e-3)) {
                setMeasureDriveEdit({
                  key: measureOverlayKey,
                  draft: rawDraft,
                  error: studioT(allowZero ? 'measure.driveErrorNonNegative' : 'measure.driveErrorPositive'),
                });
                return;
              }
              const res = driveHandler(isPlainNumber ? parsedNum : trimmed);
              if ('ok' in res && res.ok) {
                setMeasureDriveEdit(null);
              } else {
                setMeasureDriveEdit({ key: measureOverlayKey, draft: rawDraft, error: 'error' in res ? res.error : studioT('measure.driveErrorFailed') });
              }
            };
            measureDriveControl = editing ? (
              <div
                className="measure-drive-editor"
                data-measure-drive-editor="true"
                style={{ left: geom.pillX, top: geom.pillY }}
                onPointerDown={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
                onWheel={e => e.stopPropagation()}
                onClick={e => e.stopPropagation()}
              >
                <Input
                  ref={measureDriveInputRef}
                  autoFocus
                  type="text"
                  inputMode="text"
                  className="measure-drive-input"
                  data-measure-inline-input="true"
                  aria-label={studioT('measure.driveInputAria')}
                  placeholder={studioT('measure.expressionPlaceholder')}
                  value={editing.draft}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => setMeasureDriveEdit({ key: measureOverlayKey, draft: e.target.value, error: null })}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitDrive(editing.draft);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setMeasureDriveEdit(null);
                    }
                  }}
                  onKeyUp={e => e.stopPropagation()}
                  onBlur={() => setMeasureDriveEdit(null)}
                />
                <span className="measure-drive-unit">mm</span>
                {editing.error && <div className="measure-drive-error" role="alert">{editing.error}</div>}
              </div>
            ) : (
              <div
                className="measure-badge-group"
                style={{ left: pillX, top: pillY }}
                onPointerDown={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
                onWheel={e => e.stopPropagation()}
                onClick={e => e.stopPropagation()}
              >
                {isDrivable && drivableInfo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="measure-drive-pill"
                    data-measure-badge-edit="true"
                    data-measure-drive-pill="true"
                    data-measure-pill="true"
                    title={studioT('measure.pullOutOrEditHint')}
                    onPointerDown={e => startMeasure3dPullDrag(e, {
                      key: measureOverlayKey,
                      a: activeMeasureOverlay.a,
                      b: activeMeasureOverlay.b,
                      onCleanClick: () => {
                        const initial = String(Math.round(drivableInfo.currentMm * 1000) / 1000);
                        setMeasureDriveEdit({ key: measureOverlayKey, draft: initial, error: null });
                      },
                    })}
                    onPointerMove={moveMeasure3dPullDrag}
                    onPointerUp={e => endMeasure3dPullDrag(e, false)}
                    onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                    onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                  >
                    <span>{activeMeasureOverlay.label}</span>
                    <Pencil className="measure-drive-pencil size-3 shrink-0 opacity-80" aria-hidden="true" />
                  </Button>
                ) : (
                  <span
                    className="measure-static-pill"
                    data-measure-pill="true"
                    title={studioT('measure.pullOutPinHint')}
                    style={{ cursor: 'grab' }}
                    onPointerDown={e => startMeasure3dPullDrag(e, {
                      key: measureOverlayKey,
                      a: activeMeasureOverlay.a,
                      b: activeMeasureOverlay.b,
                    })}
                    onPointerMove={moveMeasure3dPullDrag}
                    onPointerUp={e => endMeasure3dPullDrag(e, false)}
                    onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                    onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                  >
                    {activeMeasureOverlay.label}
                  </span>
                )}
                {canPinActive && props.onPinActiveMeasure && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="measure-pin-btn"
                    data-measure-pin-btn="true"
                    title={studioT('measure.pinCanvasDimAria')}
                    aria-label={studioT('measure.pinCanvasDimAria')}
                    onClick={e => {
                      e.stopPropagation();
                      e.preventDefault();
                      props.onPinActiveMeasure?.();
                    }}
                  >
                    <Pin className="size-3.5" aria-hidden="true" />
                    <span>{studioT('measure.pinCanvasDim')}</span>
                  </Button>
                )}
              </div>
            );
          }
        }
      } else if (activeMeasureOverlay.kind === 'edge-length') {
        const a2 = cam.project(activeMeasureOverlay.a, w, h);
        const b2 = cam.project(activeMeasureOverlay.b, w, h);
        const mid3: Vec3 = [
          (activeMeasureOverlay.a[0] + activeMeasureOverlay.b[0]) * 0.5,
          (activeMeasureOverlay.a[1] + activeMeasureOverlay.b[1]) * 0.5,
          (activeMeasureOverlay.a[2] + activeMeasureOverlay.b[2]) * 0.5,
        ];
        const hintStep = Math.max(1, activeMeasureOverlay.lengthMm * 0.25);
        const hint3: Vec3 = [
          mid3[0] + activeMeasureOverlay.offsetDir[0] * hintStep,
          mid3[1] + activeMeasureOverlay.offsetDir[1] * hintStep,
          mid3[2] + activeMeasureOverlay.offsetDir[2] * hintStep,
        ];
        const hint2 = cam.project(hint3, w, h);
        const pulledElGeom = livePullVec
          ? (() => {
              const da2 = cam.project([activeMeasureOverlay.a[0] + livePullVec[0], activeMeasureOverlay.a[1] + livePullVec[1], activeMeasureOverlay.a[2] + livePullVec[2]], w, h);
              const db2 = cam.project([activeMeasureOverlay.b[0] + livePullVec[0], activeMeasureOverlay.b[1] + livePullVec[1], activeMeasureOverlay.b[2] + livePullVec[2]], w, h);
              return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
            })()
          : null;
        const elGeom = pulledElGeom ?? projectMeasureEdgeLengthGeometry(
          [a2[0], a2[1]],
          [b2[0], b2[1]],
          [hint2[0], hint2[1]],
          w,
          h,
        );
        if (elGeom) {
          const canPinActive = Boolean(props.canPinActiveMeasure) && Boolean(props.onPinActiveMeasure);
          const pillW = Math.max(66, activeMeasureOverlay.label.length * 7.6 + 18);
          items.push(
            <g
              key="measure"
              className="measure"
              data-measure-overlay-kind="edge-length"
              data-measure-label={activeMeasureOverlay.label}
              data-measure-pullout-active={pulledElGeom ? 'true' : undefined}
            >
              <line x1={elGeom.extA[0]} y1={elGeom.extA[1]} x2={elGeom.extA[2]} y2={elGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={elGeom.extB[0]} y1={elGeom.extB[1]} x2={elGeom.extB[2]} y2={elGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={elGeom.dimA[0]} y1={elGeom.dimA[1]} x2={elGeom.dimB[0]} y2={elGeom.dimB[1]} className="measure-line" />
              <polygon points={elGeom.arrowA} className="measure-arrow" />
              <polygon points={elGeom.arrowB} className="measure-arrow" />
              <circle cx={elGeom.edgeA[0]} cy={elGeom.edgeA[1]} r={3} className="measure-point" />
              <circle cx={elGeom.edgeB[0]} cy={elGeom.edgeB[1]} r={3} className="measure-point" />
              {!canPinActive && (
                <g data-measure-pill="true">
                  <rect
                    x={elGeom.pillX - pillW / 2}
                    y={elGeom.pillY - 12}
                    width={pillW}
                    height={24}
                    rx={6}
                    className="measure-pill-bg"
                  />
                  <text x={elGeom.pillX} y={elGeom.pillY + 4} textAnchor="middle" className="measure-pill-text">
                    {activeMeasureOverlay.label}
                  </text>
                </g>
              )}
            </g>,
          );
          if (canPinActive && props.onPinActiveMeasure) {
            measureDriveControl = (
              <div
                className="measure-badge-group"
                style={{ left: elGeom.pillX, top: elGeom.pillY }}
                onPointerDown={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
                onWheel={e => e.stopPropagation()}
                onClick={e => e.stopPropagation()}
              >
                <span
                  className="measure-static-pill"
                  data-measure-pill="true"
                  title={studioT('measure.pullOutPinHint')}
                  style={{ cursor: 'grab' }}
                  onPointerDown={e => startMeasure3dPullDrag(e, {
                    key: measureOverlayKey,
                    a: activeMeasureOverlay.a,
                    b: activeMeasureOverlay.b,
                    defaultOffsetDir: activeMeasureOverlay.offsetDir,
                  })}
                  onPointerMove={moveMeasure3dPullDrag}
                  onPointerUp={e => endMeasure3dPullDrag(e, false)}
                  onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                  onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                >
                  {activeMeasureOverlay.label}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-pin-btn"
                  data-measure-pin-btn="true"
                  title={studioT('measure.pinCanvasDimAria')}
                  aria-label={studioT('measure.pinCanvasDimAria')}
                  onClick={e => {
                    e.stopPropagation();
                    e.preventDefault();
                    props.onPinActiveMeasure?.();
                  }}
                >
                  <Pin className="size-3.5" aria-hidden="true" />
                  <span>{studioT('measure.pinCanvasDim')}</span>
                </Button>
              </div>
            );
          }
        }
      } else if (activeMeasureOverlay.kind === 'angle') {
        const v3 = activeMeasureOverlay.vertex;
        const arm = activeMeasureOverlay.armLen;
        const endA3: Vec3 = [
          v3[0] + activeMeasureOverlay.dirA[0] * arm,
          v3[1] + activeMeasureOverlay.dirA[1] * arm,
          v3[2] + activeMeasureOverlay.dirA[2] * arm,
        ];
        const endB3: Vec3 = [
          v3[0] + activeMeasureOverlay.dirB[0] * arm,
          v3[1] + activeMeasureOverlay.dirB[1] * arm,
          v3[2] + activeMeasureOverlay.dirB[2] * arm,
        ];
        const v2 = cam.project(v3, w, h);
        const a2 = cam.project(endA3, w, h);
        const b2 = cam.project(endB3, w, h);
        const ag = projectMeasureAngleGeometry([v2[0], v2[1]], [a2[0], a2[1]], [b2[0], b2[1]], w, h);
        if (ag) {
          const pillW = Math.max(48, activeMeasureOverlay.label.length * 8 + 18);
          items.push(
            <g
              key="measure"
              className="measure"
              data-measure-overlay-kind="angle"
              data-measure-label={activeMeasureOverlay.label}
            >
              <line x1={ag.vx} y1={ag.vy} x2={ag.rayAEnd[0]} y2={ag.rayAEnd[1]} className="measure-witness" />
              <line x1={ag.vx} y1={ag.vy} x2={ag.rayBEnd[0]} y2={ag.rayBEnd[1]} className="measure-witness" />
              <path d={ag.arcPath} className="measure-arc" fill="none" />
              <polygon points={ag.arrowA} className="measure-arrow" />
              <polygon points={ag.arrowB} className="measure-arrow" />
              <circle cx={ag.vx} cy={ag.vy} r={3} className="measure-point" />
              <g data-measure-pill="true">
                <rect
                  x={ag.pillX - pillW / 2}
                  y={ag.pillY - 12}
                  width={pillW}
                  height={24}
                  rx={6}
                  className="measure-pill-bg"
                />
                <text x={ag.pillX} y={ag.pillY + 4} textAnchor="middle" className="measure-pill-text">
                  {activeMeasureOverlay.label}
                </text>
              </g>
            </g>,
          );
        }
      }
    }
    if (!sk && props.pinnedMeasureDimensions?.length) {
      const samePt3 = (p: Vec3, q: Vec3) =>
        Math.abs(p[0] - q[0]) < 1e-3 && Math.abs(p[1] - q[1]) < 1e-3 && Math.abs(p[2] - q[2]) < 1e-3;
      const sameSegment3 = (a1: Vec3, b1: Vec3, a2: Vec3, b2: Vec3) =>
        (samePt3(a1, a2) && samePt3(b1, b2)) || (samePt3(a1, b2) && samePt3(b1, a2));
      for (const pinned of props.pinnedMeasureDimensions) {
        if (pinned.hidden) continue;
        // Hide the old pinned copy of the exact segment currently being re-pulled directly from a 3D edge.
        if (liveDirectPull && sameSegment3(pinned.points[0], pinned.points[1], liveDirectPull.overlay.a, liveDirectPull.overlay.b)) {
          continue;
        }
        // Avoid overlapping duplicate pills (`4040 mmmm`) while an unpinned activeMeasureOverlay inspects the same segment.
        if (activeMeasureOverlay && !liveDirectPull && !activePinnedVisible) {
          if (props.activeMeasurePinId && pinned.id === props.activeMeasurePinId) continue;
          if (
            activeMeasureOverlay.kind !== 'angle'
            && sameSegment3(pinned.points[0], pinned.points[1], activeMeasureOverlay.a, activeMeasureOverlay.b)
          ) {
            continue;
          }
        }
        const pinnedKind = pinned.kind ?? 'distance';
        const a2 = cam.project(pinned.points[0], w, h);
        const b2 = cam.project(pinned.points[1], w, h);
        const effectivePinnedOffset = activeMeasurePullRef.current?.moved && activeMeasurePullRef.current.pinnedId === pinned.id
          ? activeMeasurePullRef.current.lastOffsetVec
          : activeMeasurePull && activeMeasurePull.key === `pinned:${pinned.id}`
            ? activeMeasurePull.offsetVec
            : pinned.offsetVec;
        const pinnedPulledGeom = effectivePinnedOffset
          ? (() => {
              const ov = effectivePinnedOffset;
              const da2 = cam.project([pinned.points[0][0] + ov[0], pinned.points[0][1] + ov[1], pinned.points[0][2] + ov[2]], w, h);
              const db2 = cam.project([pinned.points[1][0] + ov[0], pinned.points[1][1] + ov[1], pinned.points[1][2] + ov[2]], w, h);
              return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
            })()
          : null;
        let pillX = 0;
        let pillY = 0;
        if (pinnedPulledGeom) {
          pillX = pinnedPulledGeom.pillX;
          pillY = pinnedPulledGeom.pillY;
          const center2 = pinnedKind === 'diameter' && pinned.center
            ? cam.project(pinned.center, w, h)
            : null;
          items.push(
            <g
              key={`pinned-measure-${pinned.id}`}
              className="measure measure-pinned"
              data-pinned-measure-id={pinned.id}
              data-measure-overlay-kind={pinnedKind}
              data-measure-label={pinned.label}
              data-measure-pulled="true"
            >
              <line x1={pinnedPulledGeom.extA[0]} y1={pinnedPulledGeom.extA[1]} x2={pinnedPulledGeom.extA[2]} y2={pinnedPulledGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={pinnedPulledGeom.extB[0]} y1={pinnedPulledGeom.extB[1]} x2={pinnedPulledGeom.extB[2]} y2={pinnedPulledGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={pinnedPulledGeom.dimA[0]} y1={pinnedPulledGeom.dimA[1]} x2={pinnedPulledGeom.dimB[0]} y2={pinnedPulledGeom.dimB[1]} className="measure-line" />
              <polygon points={pinnedPulledGeom.arrowA} className="measure-arrow" />
              <polygon points={pinnedPulledGeom.arrowB} className="measure-arrow" />
              <circle cx={pinnedPulledGeom.edgeA[0]} cy={pinnedPulledGeom.edgeA[1]} r={3} className="measure-point" />
              <circle cx={pinnedPulledGeom.edgeB[0]} cy={pinnedPulledGeom.edgeB[1]} r={3} className="measure-point" />
              {center2 && center2.every(Number.isFinite) && (
                <g data-measure-diameter-center="true">
                  <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                  <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                  <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
                </g>
              )}
            </g>,
          );
        } else if (pinnedKind === 'edge-length') {
          const mid3: Vec3 = [
            (pinned.points[0][0] + pinned.points[1][0]) * 0.5,
            (pinned.points[0][1] + pinned.points[1][1]) * 0.5,
            (pinned.points[0][2] + pinned.points[1][2]) * 0.5,
          ];
          const od = pinned.offsetDir;
          const hintStep = Math.max(1, pinned.valueMm * 0.25);
          const hint2 = od
            ? cam.project([mid3[0] + od[0] * hintStep, mid3[1] + od[1] * hintStep, mid3[2] + od[2] * hintStep], w, h)
            : null;
          const elGeom = projectMeasureEdgeLengthGeometry(
            [a2[0], a2[1]],
            [b2[0], b2[1]],
            hint2 ? [hint2[0], hint2[1]] : null,
            w,
            h,
          );
          if (!elGeom) continue;
          pillX = elGeom.pillX;
          pillY = elGeom.pillY;
          items.push(
            <g
              key={`pinned-measure-${pinned.id}`}
              className="measure measure-pinned"
              data-pinned-measure-id={pinned.id}
              data-measure-overlay-kind="edge-length"
              data-measure-label={pinned.label}
            >
              <line x1={elGeom.extA[0]} y1={elGeom.extA[1]} x2={elGeom.extA[2]} y2={elGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={elGeom.extB[0]} y1={elGeom.extB[1]} x2={elGeom.extB[2]} y2={elGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
              <line x1={elGeom.dimA[0]} y1={elGeom.dimA[1]} x2={elGeom.dimB[0]} y2={elGeom.dimB[1]} className="measure-line" />
              <polygon points={elGeom.arrowA} className="measure-arrow" />
              <polygon points={elGeom.arrowB} className="measure-arrow" />
              <circle cx={elGeom.edgeA[0]} cy={elGeom.edgeA[1]} r={3} className="measure-point" />
              <circle cx={elGeom.edgeB[0]} cy={elGeom.edgeB[1]} r={3} className="measure-point" />
            </g>,
          );
        } else {
          const geom = projectMeasureDistanceGeometry([a2[0], a2[1]], [b2[0], b2[1]], w, h);
          if (!geom) continue;
          pillX = geom.pillX;
          pillY = geom.pillY;
          const center2 = pinnedKind === 'diameter' && pinned.center
            ? cam.project(pinned.center, w, h)
            : null;
          items.push(
            <g
              key={`pinned-measure-${pinned.id}`}
              className="measure measure-pinned"
              data-pinned-measure-id={pinned.id}
              data-measure-overlay-kind={pinnedKind}
              data-measure-label={pinned.label}
            >
              <line x1={geom.tickA[0]} y1={geom.tickA[1]} x2={geom.tickA[2]} y2={geom.tickA[3]} className="measure-witness" />
              <line x1={geom.tickB[0]} y1={geom.tickB[1]} x2={geom.tickB[2]} y2={geom.tickB[3]} className="measure-witness" />
              <line x1={geom.ax} y1={geom.ay} x2={geom.bx} y2={geom.by} className="measure-line" />
              <polygon points={geom.arrowA} className="measure-arrow" />
              <polygon points={geom.arrowB} className="measure-arrow" />
              <circle cx={geom.ax} cy={geom.ay} r={3} className="measure-point" />
              <circle cx={geom.bx} cy={geom.by} r={3} className="measure-point" />
              {center2 && center2.every(Number.isFinite) && (
                <g data-measure-diameter-center="true">
                  <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                  <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                  <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
                </g>
              )}
            </g>,
          );
        }
        const editKey = `pinned:${pinned.id}`;
        const editing = measureDriveEdit && measureDriveEdit.key === editKey ? measureDriveEdit : null;
        const canDrivePinned = pinned.canDriveDistance && Boolean(props.onDrivePinnedMeasure);
        const commitPinnedDrive = (rawDraft: string) => {
          if (!props.onDrivePinnedMeasure) return;
          const trimmed = rawDraft.trim();
          if (!trimmed) {
            setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: studioT('measure.driveErrorNonNegative') });
            return;
          }
          const parsedNum = Number(trimmed);
          const isPlainNumber = Number.isFinite(parsedNum) && !trimmed.startsWith('=');
          if (isPlainNumber && parsedNum < 0) {
            setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: studioT('measure.driveErrorNonNegative') });
            return;
          }
          const res = props.onDrivePinnedMeasure(pinned.id, isPlainNumber ? parsedNum : trimmed);
          if ('ok' in res && res.ok) {
            setMeasureDriveEdit(null);
          } else {
            setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: 'error' in res ? res.error : studioT('measure.driveErrorFailed') });
          }
        };
        pinnedMeasureControls.push(
          editing ? (
            <div
              key={editKey}
              className="measure-drive-editor"
              data-measure-drive-editor="true"
              data-pinned-measure-id={pinned.id}
              style={{ left: pillX, top: pillY }}
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
            >
              <Input
                autoFocus
                type="text"
                inputMode="text"
                className="measure-drive-input"
                data-measure-inline-input="true"
                aria-label={studioT('measure.driveInputAria')}
                placeholder={studioT('measure.expressionPlaceholder')}
                value={editing.draft}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setMeasureDriveEdit({ key: editKey, draft: e.target.value, error: null })}
                onKeyDown={e => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitPinnedDrive(editing.draft);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setMeasureDriveEdit(null);
                  }
                }}
                onKeyUp={e => e.stopPropagation()}
                onBlur={() => setMeasureDriveEdit(null)}
              />
              <span className="measure-drive-unit">mm</span>
              {editing.error && <div className="measure-drive-error" role="alert">{editing.error}</div>}
            </div>
          ) : (
            <div
              key={editKey}
              className="measure-badge-group measure-pinned-group"
              data-pinned-measure-id={pinned.id}
              style={{ left: pillX, top: pillY }}
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
            >
              {canDrivePinned ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-drive-pill measure-pinned-pill"
                  data-measure-badge-edit="true"
                  data-measure-pill="true"
                  title={studioT('measure.pullOutOrEditHint')}
                  onPointerDown={e => startMeasure3dPullDrag(e, {
                    key: editKey,
                    a: pinned.points[0],
                    b: pinned.points[1],
                    defaultOffsetDir: pinned.offsetDir,
                    initialOffsetVec: pinned.offsetVec,
                    pinnedId: pinned.id,
                    onCleanClick: () => {
                      const initial = pinned.expression
                        ? `=${pinned.expression}`
                        : String(Math.round(pinned.valueMm * 1000) / 1000);
                      setMeasureDriveEdit({ key: editKey, draft: initial, error: null });
                    },
                  })}
                  onPointerMove={moveMeasure3dPullDrag}
                  onPointerUp={e => endMeasure3dPullDrag(e, false)}
                  onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                  onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                >
                  <span>{pinned.label}</span>
                  <Pencil className="measure-drive-pencil size-3 shrink-0 opacity-80" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-static-pill measure-pinned-pill"
                  data-measure-pill="true"
                  title={studioT('measure.pullOutRepositionHint')}
                  onPointerDown={e => startMeasure3dPullDrag(e, {
                    key: editKey,
                    a: pinned.points[0],
                    b: pinned.points[1],
                    defaultOffsetDir: pinned.offsetDir,
                    initialOffsetVec: pinned.offsetVec,
                    pinnedId: pinned.id,
                    onCleanClick: () => {
                      props.onInspectPinnedMeasure?.(pinned.id);
                    },
                  })}
                  onPointerMove={moveMeasure3dPullDrag}
                  onPointerUp={e => endMeasure3dPullDrag(e, false)}
                  onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                  onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                >
                  <span>{pinned.label}</span>
                </Button>
              )}
              {props.onInspectPinnedMeasure && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-pinned-remove"
                  data-pinned-measure-inspect={pinned.id}
                  aria-label={studioT('measure.inspectPinnedDimAria')}
                  title={studioT('measure.inspectPinnedDimAria')}
                  onClick={e => {
                    e.stopPropagation();
                    e.preventDefault();
                    props.onInspectPinnedMeasure?.(pinned.id);
                  }}
                >
                  <Info className="size-3" aria-hidden="true" />
                </Button>
              )}
              {props.onRemovePinnedMeasure && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-pinned-remove"
                  data-pinned-measure-remove={pinned.id}
                  aria-label={studioT('measure.removePinnedDimAria')}
                  onClick={e => {
                    e.stopPropagation();
                    e.preventDefault();
                    if (measureDriveEdit?.key === editKey) setMeasureDriveEdit(null);
                    props.onRemovePinnedMeasure?.(pinned.id);
                  }}
                >
                  <X className="size-3" aria-hidden="true" />
                </Button>
              )}
            </div>
          ),
        );
      }
    }
    // A proposal's volume chips (G12), where the renderer draws no labels (WebGL2, G16): at each material's box top, as the GPU's.
    const pr = props.proposal;
    // (Stacked over the two boxes' top, as the GPU's: they never meet.)
    if (pr && !sk && !renderer.current?.setOverlayLabels) for (const { side, at, stack, text } of proposalChips(pr)) {
      const q = cam.project(at, w, h), y = q[1] - 26 - stack * PROPOSAL_CHIP_STEP;
      const tw = text.length * 7 + 12, fill = side === 'added' ? PROPOSAL_ADDED : PROPOSAL_REMOVED;
      items.push(<g key={'proposal:' + side} aria-label={side === 'added' ? 'Material added' : 'Material removed'}><rect x={q[0] - tw / 2} y={y} width={tw} height={20} rx={4} style={{ fill }} />
        <text x={q[0]} y={y + 14} textAnchor="middle" className="dim-text" style={{ fill: '#ffffff' }}>{text}</text></g>);
    }
    // G13: frame axes stay at their projected origins; names occupy separate screen-space chips (WebGL2).
    if (props.frames?.length && !sk && !engineLines) {
      const placed: { x: number; y: number; width: number }[] = [], leaders: React.ReactNode[] = [], labels: React.ReactNode[] = [];
      const margin = 4, gap = 2, height = 16;
      for (const f of props.frames) {
        const q = cam.project(f.o, w, h), ends = frameAxisEnds(f, props.frameSize ?? 25), kind = f.kind ?? 'tool';
        const width = f.name.length * 7 + 8, preferredX = q[0] + 8, preferredY = q[1] - 22;
        const x = Math.max(margin, Math.min(Math.max(margin, w - margin - width), preferredX));
        const clampY = (y: number) => Math.max(margin, Math.min(Math.max(margin, h - margin - height), y));
        const overlappingX = placed.filter(b => x < b.x + b.width + gap && x + width + gap > b.x);
        const candidates = [...new Set([clampY(preferredY), ...overlappingX.flatMap(b => [clampY(b.y - height - gap), clampY(b.y + height + gap)])])];
        candidates.sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY) || a - b);
        // If the viewport cannot hold every chip, retain every name; no collision-free guarantee in that case.
        const y = candidates.find(y => overlappingX.every(b => y + height + gap <= b.y || y >= b.y + height + gap)) ?? clampY(preferredY);
        placed.push({ x, y, width });
        items.push(<g key={'frame:' + f.name} aria-label={`Frame triad ${f.name}`}>
          {FRAME_AXES.map(([axis, color]) => { const e = cam.project(ends[axis], w, h); return <line key={axis} x1={q[0]} y1={q[1]} x2={e[0]} y2={e[1]} style={{ stroke: color, strokeWidth: 2 }} />; })}</g>);
        if (x !== preferredX || y !== preferredY) leaders.push(<line key={'frame-label-leader:' + f.name} aria-label={`Frame label leader ${f.name}`} x1={q[0]} y1={q[1]} x2={Math.max(x, Math.min(x + width, q[0]))} y2={Math.max(y, Math.min(y + height, q[1]))} style={{ stroke: FRAME_CHIP[kind], strokeWidth: 1 }} />);
        labels.push(<g key={'frame-label:' + f.name} aria-label={`Frame label ${f.name}`}>
          <rect x={x} y={y} width={width} height={height} rx={3} style={{ fill: FRAME_CHIP[kind] }} />
          <text x={x + 4} y={y + 12} className="dim-text" style={{ fill: '#121315' }}>{f.name}</text>
        </g>);
      }
      // All axes and leaders precede every opaque chip and text, so no line can paint over a frame name.
      items.push(...leaders, ...labels);
    }
    if (props.tracePreview?.shapes.length) {
      const { plane, shapes } = props.tracePreview;
      const proj2d = (uv: readonly [number, number]): [number, number] | null => {
        const q = camera.current.project(canvasPlaneToWorld(plane, uv), w, h);
        return Number.isFinite(q[0]) && Number.isFinite(q[1]) ? [q[0], q[1]] : null;
      };
      const tracePaths: React.ReactNode[] = [];
      shapes.forEach((shape, idx) => {
        if (shape.kind !== 'polygon' || shape.points.length < 2) return;
        const pts: [number, number][] = [];
        for (let i = 0; i < shape.points.length; i++) {
          const p0 = shape.points[i];
          const p1 = shape.points[(i + 1) % shape.points.length];
          const q0 = proj2d(p0);
          if (q0) pts.push(q0);
          const bulge = shape.bulges?.[i] ?? 0;
          if (Math.abs(bulge) > 1e-6 && (shape.closed || i + 1 < shape.points.length)) {
            const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
            const chord = Math.hypot(dx, dy);
            if (chord > 1e-6) {
              const theta = 4 * Math.atan(bulge);
              const d = chord / (2 * Math.tan(theta / 2));
              const mx = (p0[0] + p1[0]) * 0.5 - (dy / chord) * d;
              const my = (p0[1] + p1[1]) * 0.5 + (dx / chord) * d;
              for (let s = 1; s < 8; s++) {
                const qb = proj2d([
                  mx + (p0[0] - mx) * Math.cos((theta * s) / 8) - (p0[1] - my) * Math.sin((theta * s) / 8),
                  my + (p0[0] - mx) * Math.sin((theta * s) / 8) + (p0[1] - my) * Math.cos((theta * s) / 8),
                ]);
                if (qb) pts.push(qb);
              }
            }
          }
        }
        if (pts.length >= 2) {
          const dStr = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + (shape.closed ? ' Z' : '');
          tracePaths.push(<path key={`trace:${idx}`} d={dStr} fill="rgba(34, 211, 238, 0.12)" stroke="#22d3ee" strokeWidth={2} />);
        }
      });
      if (tracePaths.length) items.push(<g key="canvas-trace-preview">{tracePaths}</g>);
    }
    if (!sk && scOverlay && (scOverlay.segments.length || scOverlay.points.length) && (!engineLines || isFarOverlay(scOverlay.segments) || isFarOverlay(scOverlay.points))) {
      const segs: React.ReactNode[] = [], pts: React.ReactNode[] = [];
      for (let i = 0; i + 5 < scOverlay.segments.length; i += 6) {
        const a = cam.project([scOverlay.segments[i], scOverlay.segments[i + 1], scOverlay.segments[i + 2]], w, h);
        const b = cam.project([scOverlay.segments[i + 3], scOverlay.segments[i + 4], scOverlay.segments[i + 5]], w, h);
        segs.push(<line key={'s' + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={ACCENT_OF[themeName]} strokeWidth={2.4} strokeLinecap="round" strokeOpacity={0.95} />);
      }
      for (let i = 0; i + 2 < scOverlay.points.length; i += 3) {
        const p = cam.project([scOverlay.points[i], scOverlay.points[i + 1], scOverlay.points[i + 2]], w, h);
        pts.push(<circle key={'p' + i} cx={p[0]} cy={p[1]} r={3.5} fill={ACCENT_OF[themeName]} fillOpacity={0.95} />);
      }
      items.push(<g key="steps-connections" aria-label="Assembly step connection links">{segs}{pts}</g>);
    }
    if (props.tool) items.push(<g key="tool" className="vp-tool">{props.tool.marks(toolView())}</g>);
    const dr = drag.current;
    if (dr.mode === 'box' && dr.x0 !== undefined) {
      const crossing = dr.x < dr.x0;
      const bx = Math.min(dr.x0, dr.x);
      const by = Math.min(dr.y0!, dr.y);
      const bw = Math.abs(dr.x - dr.x0);
      const bh = Math.abs(dr.y - dr.y0!);
      const hintLabel = crossing ? studioT('viewport.marquee.crossing') : studioT('viewport.marquee.window');
      const badgeW = Math.max(88, Math.round(hintLabel.length * 7.6 + 14));
      const badgeX = Math.max(6, Math.min(w - badgeW - 6, bx));
      const badgeY = by >= 24 ? by - 22 : by + 6;
      items.push(
        <g key="box" className="marquee-group" data-marquee-mode={crossing ? 'crossing' : 'window'}>
          <rect x={bx} y={by} width={bw} height={bh} className={crossing ? 'marquee crossing' : 'marquee'} />
          {(bw >= 12 || bh >= 12) && (
            <g className={crossing ? 'marquee-hint crossing' : 'marquee-hint'} transform={`translate(${badgeX}, ${badgeY})`}>
              <rect x={0} y={0} width={badgeW} height={18} rx={4} className="marquee-hint-bg" />
              <text x={7} y={12.5} className="marquee-hint-text">{hintLabel}</text>
            </g>
          )}
        </g>,
      );
    }
    if (dr.mode === 'lasso' && dr.lassoPoints && dr.lassoPoints.length >= 2) {
      const pts = [...dr.lassoPoints, [dr.x, dr.y] as const];
      const cls = dr.lassoMode === 'add' ? 'lasso add' : dr.lassoMode === 'remove' ? 'lasso remove' : 'lasso';
      items.push(<polygon key="lasso" points={pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} className={cls} />);
    }
    if (props.selectOtherPreview && !sk && !props.modelUnavailable) {
      const preview = projectSelectOtherPreview({
        candidate: props.selectOtherPreview,
        bodies: sourceProps.bodies,
        bodyOffsets: offsetsOf(sourceProps),
        bodyTransforms: sourceProps.transforms ?? undefined,
        instances: sourceProps.instances,
        instanceTransforms: sourceProps.instanceTransforms,
        project: q => cam.project(q, w, h),
      });
      if (preview) {
        items.push(
          <g key="select-other-preview" className="select-other-preview">
            {preview.trianglePaths && <path d={preview.trianglePaths} className="select-other-face" />}
            {preview.edges.map((seg, k) => (
              <line key={k} x1={seg[0]} y1={seg[1]} x2={seg[2]} y2={seg[3]} className="select-other-edge" />
            ))}
            {preview.point && <circle cx={preview.point[0]} cy={preview.point[1]} r={6} className="vertex-mark select-other-vertex" />}
          </g>
        );
      }
    }
    // Finished sketches waiting for a feature: their outlines, the picked closed ones filled (#445, #1191).
    if (!sk && props.profiles?.length) for (const p of props.profiles) {
      const rings = p.rings.map(r => r.map(v => cam.project(v, w, h)));
      const isRingClosed = (index: number) => p.ringClosed?.[index] !== false;
      const pickedRegionSet = p.pickedRegions?.length ? new Set(p.pickedRegions) : null;
      const fills = pickedRegionSet
        ? p.pickedRegions!.flatMap(index => rings[index] && isRingClosed(index) ? [rings[index]] : [])
        : rings.filter((_, index) => isRingClosed(index));
      items.push(<g key={'pf' + p.id} className={'profile' + (p.picked ? ' picked' : '') + (pickedRegionSet ? ' region-picked' : '')} data-profile={p.id} data-picked-regions={p.pickedRegions?.join(',')}>
        {p.picked && fills.length > 0 && <path d={fills.map(r => 'M' + r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('L') + 'Z').join('')} fillRule="evenodd" className="profile-fill" />}
        {rings.map((r, k) => isRingClosed(k)
          ? <polygon key={k} points={r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')} className={'profile-line' + (pickedRegionSet?.has(k) ? ' region-selected' : '')} data-region-index={k} data-region-selected={pickedRegionSet?.has(k) ? 'true' : undefined} />
          : <polyline key={k} points={r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')} fill="none" className="profile-line profile-line-open" data-open-path="true" />)}</g>);
    }
    // Selected feature / sketch driving dimensions projected in 3D model view (#1329).
    if (!sk && props.modelDims?.length) for (const d of props.modelDims) {
      const p0 = cam.project(d.line[0], w, h), p1 = cam.project(d.line[1], w, h), anchor = cam.project(d.anchor, w, h);
      if (![p0[0], p0[1], p1[0], p1[1], anchor[0], anchor[1]].every(Number.isFinite)) continue;
      const chipW = Math.max(40, d.text.length * 7.6 + 16), chipH = 22;
      // Keep 3D dimension chip clear of the bottom-left status bar + CPU badge (.corner-left, #500, #535).
      const chipX = anchor[0];
      let chipY = anchor[1];
      if (chipY + chipH / 2 > h - 136 && chipX - chipW / 2 < 360) {
        chipY = Math.max(chipH / 2 + 16, h - 142 - chipH / 2);
      }
      const editingThis = !!props.modelDimEdit && props.modelDimEdit.sketchIndex === d.sketchIndex && props.modelDimEdit.key === d.key;
      items.push(
        <g key={'mdl-' + d.id} style={{ pointerEvents: 'none' }}>
          {d.extensions.map(([ea, eb], k) => {
            const q0 = cam.project(ea, w, h), q1 = cam.project(eb, w, h);
            if (![q0[0], q0[1], q1[0], q1[1]].every(Number.isFinite)) return null;
            return <line key={k} x1={q0[0]} y1={q0[1]} x2={q1[0]} y2={q1[1]} className="dim-ext" />;
          })}
          {Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 4 && (
            <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} className="dim-line" />
          )}
        </g>,
      );
      items.push(
        <g
          key={'md-' + d.id}
          className={'dim driving model-dim' + (editingThis ? ' editing' : '')}
          data-model-dim={d.id}
          data-model-dim-key={d.key}
          data-model-dim-sketch={String(d.sketchIndex)}
          data-model-dim-label={d.label}
          data-model-dim-param={d.boundParameter ?? undefined}
          data-model-dim-expr={d.expr ?? undefined}
          data-dim-ref-source={`model:${d.id}`}
          onPointerDown={e => {
            e.stopPropagation();
            if (hasActiveExpressionEditor(`model:${d.id}`)) e.preventDefault();
          }}
          onMouseDown={e => {
            e.stopPropagation();
            if (hasActiveExpressionEditor(`model:${d.id}`)) e.preventDefault();
          }}
          onClick={e => {
            e.stopPropagation();
            e.preventDefault();
            if (tryInsertDimensionReference({
              sourceId: `model:${d.id}`,
              symbol: d.boundParameter ?? null,
              value: d.value,
              unitKind: d.kind,
              dependsOnParameters: d.dependsOn,
              payload: { sketchIndex: d.sketchIndex, key: d.key },
            })) {
              return;
            }
            props.onOpenModelDim?.(d);
          }}
          onDoubleClick={e => {
            e.stopPropagation();
            e.preventDefault();
            if (hasActiveExpressionEditor(`model:${d.id}`)) return;
            props.onOpenModelDim?.(d);
          }}
        >
          <rect
            className="dim-chip"
            x={chipX - chipW / 2}
            y={chipY - chipH / 2}
            width={chipW}
            height={chipH}
            rx={5}
            strokeWidth={1.3}
          />
          <text
            className="dim-text"
            x={chipX}
            y={chipY + 4}
            fontSize={12}
            textAnchor="middle"
          >
            {d.text}
          </text>
        </g>,
      );
    }
    // Collision-aware Contact Stop highlight and `0.00 mm Contact` badge (#1186).
    if (props.contactStopFeedback && !sk) {
      items.push(...contactStopMarks(props.contactStopFeedback, projector(), w, h));
    }
    // The gizmo and feature handles, and while one is dragged what the drag means.
    // Cursor-anchored inline gizmo numeric input (#160, #432):
    // Hidden while actively dragging (live drag readout pill next to arrow shows the value) and parked
    // cleanly at the handle tip on click/release so users can type exact mm/deg values with Enter/Esc.
    // When parked with HandleValueBox visible, suppress the redundant hover dim-chip for that handle (#432).
    const vb = valueBox.current;
    const isSmartTransition = !!vb && vb.id.startsWith('smart-');
    const sameOwner = (hd: FeatureHandle) =>
      !!vb && ((hd.id === vb.id && hd.owner === vb.owner) || (isSmartTransition && !!hd.editing && !!hd.onType && !hd.plane));
    const mine = (hd: FeatureHandle) => sameOwner(hd) && !!hd.editing;
    const draggingHandle = drag.current.mode === 'gizmo' && drag.current.hit?.kind === 'handle'
      ? props.handles?.[drag.current.hit.index]
      : undefined;
    const liveDragBox = draggingHandle && draggingHandle.onType && !draggingHandle.plane ? draggingHandle : undefined;
    const settledBox = !drag.current.mode && vb ? props.handles?.find(hd => mine(hd) && hd.onType && !hd.plane) : undefined;
    const activeEditingHandle = !drag.current.mode
      ? props.handles?.find(hd => !!hd.editing && !!hd.onType && !hd.plane && !/:p[xyz]$/.test(hd.id))
      : undefined;
    if (isSmartTransition && settledBox) {
      valueBox.current = { id: settledBox.id, owner: settledBox.owner, focus: true };
    }
    const boxed = liveDragBox ?? settledBox ?? activeEditingHandle;
    if (vb && !boxed && !isSmartTransition && !props.handles?.some(sameOwner)) valueBox.current = null;
    const boxedAt: [number, number] | null = boxed
      ? (liveDragBox ? [drag.current.x, drag.current.y] : handleLayout(boxed, projector()).to)
      : null;
    const boxedVal = liveDragBox ? (drag.current.value ?? liveDragBox.value) : (boxed?.value ?? 0);
    const shouldFocus = !liveDragBox && (Boolean(vb?.focus) || Boolean(activeEditingHandle));
    const hudAvoidRect = (() => {
      if (!c) return null;
      const hudEl = c.closest('.stage')?.querySelector<HTMLElement>('.hud');
      if (!hudEl) return null;
      const hr = hudEl.getBoundingClientRect();
      if (hr.width <= 0 || hr.height <= 0) return null;
      const cr = c.getBoundingClientRect();
      return {
        left: hr.left - cr.left,
        top: hr.top - cr.top,
        right: hr.right - cr.left,
        bottom: hr.bottom - cr.top,
      };
    })();
    const valueEditor = boxed && boxedAt
      ? <HandleValueBox key={boxed.id} label={boxed.label} value={boxedVal} unit={boxed.unit ?? ''} at={boxedAt} width={w} height={h} bounds={stageVisibleBox(c)} avoidRect={hudAvoidRect} autoFocus={shouldFocus} dragging={!!liveDragBox} onType={boxed.onType!} />
      : null;
    if (props.gizmo || props.handles?.length) {
      const g = drag.current.mode === 'gizmo' ? drag.current : null, hit = g?.hit;
      const readout = !g || !hit ? null : { at: [g.x, g.y] as [number, number], text: hit.kind === 'handle' ? (props.handles?.[hit.index] ? (() => {
        const hd = props.handles![hit.index];
        // Sync live drag readout pill with exact clamped Dock/preview value (`hd.value`), while preserving signed negative-flip labels (`Cut X mm`) (#168).
        const rawVal = g.value ?? g.start ?? 0;
        const shownVal =
          hd.editing && Number.isFinite(hd.value) && !(rawVal < 0 && hd.value > 0)
            ? hd.value
            : rawVal;
        return `${hd.label} ${hd.format(shownVal)}${hd.plane ? ', ' + hd.format(g.value2 ?? g.start2 ?? 0) : ''}`;
      })() : '')
        : hit.kind === 'move' ? `Δ${'XYZ'[hit.axis]} ${fmtLen(g.delta?.[hit.axis] ?? 0)} mm`
        : hit.kind === 'move-along' ? `Δ${g.gizmo?.moveAlong?.label ?? ''} ${fmtLen(g.value ?? 0)} mm`
        : hit.kind === 'turn-along' ? `${g.gizmo?.turnAlong?.label ?? ''} ${fmtLen(g.degrees ?? 0)}°`
        : hit.kind === 'turn-ring' ? (() => {
          const ring = props.gizmo?.turnRings?.[hit.index] ?? g.gizmo?.turnRings?.[hit.index];
          const deg = ring?.style === 'draft-knob' && ring.valueDeg !== undefined ? ring.valueDeg : (g.degrees ?? 0);
          return `${ring?.label ?? ''} ${fmtLen(deg)}°`;
        })()
        : hit.kind === 'plane' ? hit.axes.map(a => `Δ${'XYZ'[a]} ${fmtLen(g.delta?.[a] ?? 0)}`).join('  ') + ' mm'
        : hit.kind === 'scale'
          ? (props.gizmo?.scaleMode === 'non-uniform' && hit.axis !== null
              ? `${'XYZ'[hit.axis]} × ${String(Math.round((g.factor ?? 1) * 100) / 100)}`
              : `relative × ${String(Math.round((g.factor ?? 1) * 100) / 100)}`)
          : `${'XYZ'[hit.axis]} ${fmtLen(g.degrees ?? 0)}°` };
      // Suppress redundant hover dim-chip when HandleValueBox is already open beside that parked handle (#432).
      const hotForMarks = !g && !liveDragBox && boxed && gizmoHot.current?.kind === 'handle'
        && props.handles?.[gizmoHot.current.index]?.id === boxed.id
        ? null
        : (g ? hit ?? null : gizmoHot.current);
      // (The readout chip stays inside the part of the canvas not under the docked panel.)
      const shows = !!readout || !!hotForMarks || Boolean(props.gizmo?.patternGuide || props.gizmo?.linearPatternGuide || props.gizmo?.curvePatternGuide);
      items.push(...gizmoMarks(props.gizmo, props.handles ?? [], projector(), hotForMarks, readout, g?.hit ? { hit: g.hit, degrees: g.degrees } : null, shows ? stageVisibleBox(c) : null));
    }
    // 3D TNP broken/candidate topological reference ghost highlight & 1-click Re-Attach overlay (#1122)
    if (!sk && props.tnpGhostTargets?.length && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
      for (const ghostTarget of props.tnpGhostTargets) {
        const strokeColor =
          ghostTarget.tone === 'candidate-active'
            ? '#38bdf8'
            : ghostTarget.tone === 'auto-healed'
              ? '#2dd4bf'
              : '#f59e0b';
        const haloColor =
          ghostTarget.tone === 'candidate-active'
            ? 'rgba(56, 189, 248, 0.32)'
            : ghostTarget.tone === 'auto-healed'
              ? 'rgba(45, 212, 191, 0.28)'
              : 'rgba(245, 158, 11, 0.34)';
        const projectedLines: React.ReactNode[] = [];
        for (let sIdx = 0; sIdx < ghostTarget.segments.length; sIdx++) {
          const [p0, p1] = ghostTarget.segments[sIdx]!;
          const c0 = cam.project([p0[0], p0[1], p0[2]], w, h);
          const c1 = cam.project([p1[0], p1[1], p1[2]], w, h);
          if (!Number.isFinite(c0[0]) || !Number.isFinite(c0[1]) || !Number.isFinite(c1[0]) || !Number.isFinite(c1[1])) {
            continue;
          }
          projectedLines.push(
            <line
              key={`halo-${sIdx}`}
              x1={c0[0]}
              y1={c0[1]}
              x2={c1[0]}
              y2={c1[1]}
              stroke={haloColor}
              strokeWidth={ghostTarget.isPrimary ? 7 : 5}
              strokeLinecap="round"
            />,
            <line
              key={`dash-${sIdx}`}
              x1={c0[0]}
              y1={c0[1]}
              x2={c1[0]}
              y2={c1[1]}
              stroke={strokeColor}
              strokeWidth={ghostTarget.isPrimary ? 2.6 : 1.9}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />,
          );
        }
        const anchorProj = cam.project(
          [ghostTarget.anchor[0], ghostTarget.anchor[1], ghostTarget.anchor[2]],
          w,
          h,
        );
        const anchorOnScreen =
          Number.isFinite(anchorProj[0]) &&
          Number.isFinite(anchorProj[1]) &&
          anchorProj[0] >= -32 &&
          anchorProj[0] <= w + 32 &&
          anchorProj[1] >= -32 &&
          anchorProj[1] <= h + 32;
        const badgeText = `${ghostTarget.featureLabel} → ${ghostTarget.candidateLabel}`;
        const badgeWidth = Math.min(260, Math.max(108, badgeText.length * 6.8 + 24));
        const bx = anchorOnScreen ? Math.max(12, Math.min(w - badgeWidth - 12, anchorProj[0] + 12)) : 0;
        const by = anchorOnScreen ? Math.max(12, Math.min(h - 36, anchorProj[1] - 26)) : 0;
        items.push(
          <g
            key={`tnp-ghost-${ghostTarget.id}`}
            className="vp-tnp-ghost"
            data-tnp-ghost-highlight={ghostTarget.id}
            data-tnp-ghost-tone={ghostTarget.tone}
          >
            <g style={{ pointerEvents: 'none' }}>{projectedLines}</g>
            {anchorOnScreen && (
              <>
                <circle
                  cx={anchorProj[0]}
                  cy={anchorProj[1]}
                  r={ghostTarget.isPrimary ? 8 : 6}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={1.8}
                  strokeDasharray="3 2"
                  style={{ pointerEvents: 'none' }}
                />
                <circle
                  cx={anchorProj[0]}
                  cy={anchorProj[1]}
                  r={3.2}
                  fill={strokeColor}
                  style={{ pointerEvents: 'none' }}
                />
                {ghostTarget.isPrimary && ghostTarget.reattachAction && props.onRebindTnpGhost && (
                  <g
                    data-tnp-ghost-reattach={ghostTarget.candidateRef}
                    style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => {
                      e.stopPropagation();
                      props.onRebindTnpGhost?.(ghostTarget.reattachAction!);
                    }}
                  >
                    <title>{badgeText}</title>
                    <rect
                      x={bx}
                      y={by}
                      width={badgeWidth}
                      height={22}
                      rx={6}
                      fill="#181b22"
                      fillOpacity={0.94}
                      stroke={strokeColor}
                      strokeWidth={1.3}
                    />
                    <text
                      x={bx + 9}
                      y={by + 14.5}
                      fill="#f1f5f9"
                      fontSize={11}
                      fontWeight={600}
                      fontFamily="system-ui, -apple-system, sans-serif"
                    >
                      {badgeText.length > 34 ? `${badgeText.slice(0, 33)}…` : badgeText}
                    </text>
                  </g>
                )}
              </>
            )}
          </g>,
        );
      }
    }
    // 3D Spatial Review Pin markers projected onto the live viewport canvas (#87)
    if (!sk && props.reviewPins?.length && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
      for (const pin of props.reviewPins) {
        const pt = pin.anchor.point;
        const projected = cam.project([pt[0], pt[1], pt[2]], w, h);
        if (!Number.isFinite(projected[0]) || !Number.isFinite(projected[1])) continue;
        if (projected[0] < -24 || projected[0] > w + 24 || projected[1] < -24 || projected[1] > h + 24) continue;
        items.push(
          <g
            key={`review-pin-${pin.id}`}
            className={'vp-review-pin' + (pin.status === 'resolved' ? ' resolved' : '')}
            data-viewport-review-pin={String(pin.number)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              props.onSelectReviewPin?.(pin);
            }}
          >
            <title>{`#${pin.number} (${pin.status}): ${pin.body}`}</title>
            <circle cx={projected[0]} cy={projected[1]} r={11} className="vp-review-pin-badge" />
            <text x={projected[0]} y={projected[1]} className="vp-review-pin-num">
              {pin.number}
            </text>
          </g>,
        );
      }
    }
    const isQuadSplit = Boolean(props.quadViewport && props.quadViewport.state.mode !== '1-up' && !sk && !props.render);
    // Axis triad, bottom-left, cleanly offset above the history bar, coordinate readout, and bottom-left status bar + CPU badge (#168, #964).
    // Hidden in Render workspace and Split Quad mode so views stay unobstructed.
    const basis = cam.basis();
    const { right, up } = basis;
    let triadBottomOffset = 184;
    const triadStage = c?.closest<HTMLElement>('.stage');
    const cornerLeftEl = triadStage?.querySelector<HTMLElement>('.corner-left');
    if (triadStage && cornerLeftEl) {
      const sr = triadStage.getBoundingClientRect();
      const cr = cornerLeftEl.getBoundingClientRect();
      if (cr.height > 0 && sr.height > 0) {
        const cornerOccupiedFromBottom = Math.max(0, sr.bottom - cr.top);
        triadBottomOffset = Math.max(triadBottomOffset, Math.ceil(cornerOccupiedFromBottom) + 40);
      }
    }
    const tx = 40, ty = Math.max(40, h - triadBottomOffset);
    if (!propsRef.current.render && !isQuadSplit) {
      ['#e5534b', '#57b26b', '#4f8ff7'].forEach((color, k) => {
        const a: Vec3 = [0, 0, 0]; a[k] = 1;
        const x = a[0] * right[0] + a[1] * right[1] + a[2] * right[2], y = -(a[0] * up[0] + a[1] * up[1] + a[2] * up[2]);
        items.push(<g key={'t' + k} className="vp-axis-triad" data-axis-triad={'XYZ'[k]}><line x1={tx} y1={ty} x2={tx + x * 20} y2={ty + y * 20} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
          <text x={tx + x * 27} y={ty + y * 27 + 3} fontSize={9} textAnchor="middle" fill={color} fontFamily="IBM Plex Mono">{'XYZ'[k]}</text></g>);
      });
    }
    const editingModelDim = !sk && props.modelDimEdit && props.modelDims
      ? props.modelDims.find(d => d.sketchIndex === props.modelDimEdit!.sketchIndex && d.key === props.modelDimEdit!.key)
      : undefined;
    const rawModelDimPoint = editingModelDim ? cam.project(editingModelDim.anchor, w, h) : null;
    const modelDimPoint: [number, number] | null = (() => {
      if (!editingModelDim || !rawModelDimPoint || !rawModelDimPoint.every(Number.isFinite)) return null;
      const chipW = Math.max(40, editingModelDim.text.length * 7.6 + 16), chipH = 22;
      const chipX = rawModelDimPoint[0];
      let chipY = rawModelDimPoint[1];
      if (chipY + chipH / 2 > h - 136 && chipX - chipW / 2 < 360) {
        chipY = Math.max(chipH / 2 + 16, h - 142 - chipH / 2);
      }
      return [chipX, chipY];
    })();
    const modelFitBox = editingModelDim ? modelFitArea(c) : null;
    const modelDimArea = modelFitBox
      ? {
          x: Math.max(8, modelFitBox.left * w),
          y: Math.max(8, modelFitBox.top * h),
          width: Math.max(120, (modelFitBox.right - modelFitBox.left) * w),
          height: Math.max(80, (modelFitBox.bottom - modelFitBox.top) * h),
        }
      : { x: 8, y: 8, width: Math.max(120, w - 16), height: Math.max(80, h - 16) };
    const modelDimEditor = editingModelDim && modelDimPoint && modelDimPoint.every(Number.isFinite) ? (
      <InlineModelDimension
        key={editingModelDim.id}
        callout={editingModelDim}
        at={[modelDimPoint[0], modelDimPoint[1]]}
        area={modelDimArea}
        parameters={props.modelDimParams}
        doc={props.modelDimDoc}
        error={props.modelDimEdit?.error ?? null}
        onCommit={(raw, promotions) => props.onCommitModelDim?.(editingModelDim, raw, promotions)}
        onCancel={() => props.onCancelModelDim?.()}
      />
    ) : null;
    const modelSnapTargets: readonly ModelSnapTarget2D[] = (() => {
      if (!sk || !props.canvasVectorNetwork) return [];
      const prevCache = overlayModelSnapCache.current.cache;
      const nextCache = modelSketchSnaps(
        prevCache,
        props.bodies,
        nonPickableBodies ?? props.hiddenBodies,
        sk.plane,
        props.sketchSnaps?.crossingBodies,
      );
      if (nextCache === prevCache) {
        return overlayModelSnapCache.current.targets;
      }
      const nextTargets: ModelSnapTarget2D[] = [
        ...nextCache.points.map(sp => ({ point: [sp.at[0], sp.at[1]] as [number, number], kind: sp.kind })),
        ...nextCache.crossings.map(sp => ({ point: [sp.at[0], sp.at[1]] as [number, number], kind: sp.kind })),
      ];
      overlayModelSnapCache.current = { cache: nextCache, targets: nextTargets };
      return nextTargets;
    })();
    const canvasVnOverlay = sk && props.canvasVectorNetwork ? (
      <Suspense key="canvas-vn-suspense" fallback={null}>
        <CanvasVectorNetworkOverlay
          key="canvas-vn"
          sketch={sk}
          activeMode={props.canvasVectorNetwork.activeMode}
          snapStep={props.canvasVectorNetwork.snapStep}
          symmetryAxis={props.canvasVectorNetwork.symmetryAxis}
          selectedShapeIndices={props.canvasVectorNetwork.selectedShapeIndices}
          hoveredShapeIndex={props.canvasVectorNetwork.hoveredShapeIndex}
          onChangeSelectedShapes={props.canvasVectorNetwork.onChangeSelectedShapes}
          toolLocked={props.canvasVectorNetwork.toolLocked}
          onToggleToolLocked={props.canvasVectorNetwork.onToggleToolLocked}
          centerRectangleMode={props.canvasVectorNetwork.centerRectangleMode}
          onChangeCenterRectangleMode={props.canvasVectorNetwork.onChangeCenterRectangleMode}
          instantSizingIndex={props.canvasVectorNetwork.instantSizingIndex}
          onClearInstantSizing={props.canvasVectorNetwork.onClearInstantSizing}
          autoPathEditTarget={props.canvasVectorNetwork.autoPathEditTarget}
          onConsumeAutoPathEdit={props.canvasVectorNetwork.onConsumeAutoPathEdit}
          diagnostics={props.canvasVectorNetwork.diagnostics}
          focusedDiagnosticId={props.canvasVectorNetwork.focusedDiagnosticId}
          onApplyDiagnosticRepair={props.canvasVectorNetwork.onApplyDiagnosticRepair}
          regionShadeEnabled={props.canvasVectorNetwork.regionShadeEnabled}
          onToggleRegionShade={props.canvasVectorNetwork.onToggleRegionShade}
          extrudePreview={props.canvasVectorNetwork.extrudePreview}
          onToggleExtrudePreview={props.canvasVectorNetwork.onToggleExtrudePreview}
          onFinishSketch={props.canvasVectorNetwork.onFinishSketch}
          onFinishAndExtrude={props.canvasVectorNetwork.onFinishAndExtrude}
          onChangeExtrudePreview={props.canvasVectorNetwork.onChangeExtrudePreview}
          onApplyExtrudePreview={props.canvasVectorNetwork.onApplyExtrudePreview}
          onCloseExtrudePreview={props.canvasVectorNetwork.onCloseExtrudePreview}
          spacePanActive={props.spacePanActive}
          parameters={props.sketchParameters}
          bodies={props.bodies}
          hiddenBodies={nonPickableBodies ?? props.hiddenBodies}
          selection3D={props.selection}
          onDeclareParameter={props.canvasVectorNetwork.onDeclareParameter}
          fileName={props.canvasVectorNetwork.fileName}
          modelSnapTargets={modelSnapTargets}
          onChangeMode={props.canvasVectorNetwork.onChangeMode}
          onChangeSymmetryAxis={props.canvasVectorNetwork.onChangeSymmetryAxis}
          onTriggerTraceImage={props.canvasVectorNetwork.onTriggerTraceImage}
          onOpenParametricProfile={props.canvasVectorNetwork.onOpenParametricProfile}
          onSelectSketchTool={props.canvasVectorNetwork.onSelectSketchTool}
          onToggleConstruction={props.canvasVectorNetwork.onToggleConstruction}
          onClearProfile={props.canvasVectorNetwork.onClearProfile}
          onCycleSnapStep={props.canvasVectorNetwork.onCycleSnapStep}
          onUpdateSketch={props.canvasVectorNetwork.onUpdateSketch}
          onCommitSketchHistory={props.canvasVectorNetwork.onCommitSketchHistory}
          onNotify={props.canvasVectorNetwork.onNotify}
          width={w}
          height={h}
          project={pt => {
            const [x, y] = cam.project(toWorld(sk.plane, pt), w, h);
            return [x, y] as const;
          }}
          unproject={(clientX, clientY) => input.sketchPointFromClient({ clientX, clientY }, sk.plane)}
          onWheelPassthrough={event => input.canvasHandlers.onWheel(event as unknown as React.WheelEvent<HTMLCanvasElement>)}
          onPointerPassthrough={{
            onPointerDown: event => input.canvasHandlers.onPointerDown(event as unknown as React.PointerEvent<HTMLCanvasElement>),
            onPointerMove: event => input.canvasHandlers.onPointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>),
            onPointerUp: event => input.canvasHandlers.onPointerUp(event as unknown as React.PointerEvent<HTMLCanvasElement>),
          }}
        />
      </Suspense>
    ) : null;
    const splitAxisBar = !sk && props.gizmo?.axisBar ? (() => {
      const axisBar = props.gizmo!.axisBar!;
      const [ox, oy] = cam.project(props.gizmo!.origin, w, h);
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
      const box = stageVisibleBox(c);
      const pillW = 164;
      const pillH = 30;
      const visLeft = Math.max(0, box?.left ?? 0) + 12;
      const visRight = Math.min(w, box?.right ?? w) - 12;
      const visTop = Math.max(0, box?.top ?? 0) + 12;
      const visBottom = Math.min(h, box?.bottom ?? h) - 12;
      const left = Math.min(Math.max(visLeft, ox - pillW / 2), Math.max(visLeft, visRight - pillW));
      const top = Math.min(Math.max(visTop, oy + 32), Math.max(visTop, visBottom - pillH));
      const options = [
        { axis: 'x' as const, label: 'X' },
        { axis: 'y' as const, label: 'Y' },
        { axis: 'z' as const, label: 'Z' },
        { axis: 'n' as const, label: studioT('viewport.splitGizmo.any') },
      ];
      return (
        <div
          key="split-gizmo-axis-bar"
          data-split-gizmo-axis-bar="true"
          role="group"
          aria-label={studioT('viewport.splitGizmo.axisGroup')}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          style={{ left: `${left}px`, top: `${top}px` }}
          className="pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-popover/95 p-0.5 shadow-md backdrop-blur-sm"
        >
          {options.map(opt => {
            const isActive = axisBar.activeAxis === opt.axis;
            return (
              <Button
                key={opt.axis}
                type="button"
                variant="ghost"
                size="xs"
                data-split-gizmo-axis={opt.axis}
                aria-pressed={isActive}
                onClick={() => axisBar.onSelectAxis(opt.axis)}
                className={
                  isActive
                    ? 'h-6 min-w-[30px] rounded-full border border-primary bg-primary/15 px-2 text-xs font-semibold text-foreground hover:bg-primary/20'
                    : 'h-6 min-w-[30px] rounded-full border border-transparent px-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      );
    })() : null;
    const mirrorPlaneBar = !sk && props.gizmo?.mirrorPlaneBar ? (() => {
      const planeBar = props.gizmo!.mirrorPlaneBar!;
      const [ox, oy] = cam.project(props.gizmo!.origin, w, h);
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
      const box = stageVisibleBox(c);
      const pillW = 136;
      const pillH = 30;
      const visLeft = Math.max(0, box?.left ?? 0) + 12;
      const visRight = Math.min(w, box?.right ?? w) - 12;
      const visTop = Math.max(0, box?.top ?? 0) + 12;
      const visBottom = Math.min(h, box?.bottom ?? h) - 12;
      const left = Math.min(Math.max(visLeft, ox - pillW / 2), Math.max(visLeft, visRight - pillW));
      const anchorTopY = boxed && boxedAt ? Math.min(oy, boxedAt[1]) : oy;
      const top = Math.min(Math.max(visTop, anchorTopY - pillH - 24), Math.max(visTop, visBottom - pillH));
      const options = [
        { plane: 'yz' as const, label: 'YZ' },
        { plane: 'xz' as const, label: 'XZ' },
        { plane: 'xy' as const, label: 'XY' },
      ];
      return (
        <div
          key="mirror-gizmo-plane-bar"
          data-mirror-plane-bar="true"
          role="group"
          aria-label={studioT('viewport.mirrorGizmo.planeGroup')}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          style={{ left: `${left}px`, top: `${top}px` }}
          className="pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-popover/95 p-0.5 shadow-md backdrop-blur-sm"
        >
          {options.map(opt => {
            const isActive = planeBar.activePlane === opt.plane;
            return (
              <Button
                key={opt.plane}
                type="button"
                variant="ghost"
                size="xs"
                data-mirror-plane={opt.plane}
                aria-pressed={isActive}
                onClick={() => planeBar.onSelectPlane(opt.plane)}
                className={
                  isActive
                    ? 'h-6 min-w-[34px] rounded-full border border-primary bg-primary/15 px-2 text-xs font-semibold text-foreground hover:bg-primary/20'
                    : 'h-6 min-w-[34px] rounded-full border border-transparent px-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      );
    })() : null;
    return <><svg className="vp-overlay" width={w} height={h} aria-hidden="true">{items}</svg>{canvasVnOverlay}{editor}{valueEditor}{splitAxisBar}{mirrorPlaneBar}{modelDimEditor}{measureDriveControl}{pinnedMeasureControls}{cornerHandle}{errorCallout}
      {!propsRef.current.sketch && !isQuadSplit && <ViewCube right={basis.right} up={basis.up} forward={basis.forward} onLook={lookFrom} onOrbit={(dx, dy) => { ++turning.current; camera.current.orbit(dx, dy); propsRef.current.onUserCameraInteract?.(); request(); }} />}</>;
  };

  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  // Prevent macOS trackpad pinch (`ctrlKey` / `metaKey` wheel) from triggering browser page zoom (#128 / #378).
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el) return;
    const preventPinchBrowserZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    el.addEventListener('wheel', preventPinchBrowserZoom, { passive: false });
    return () => el.removeEventListener('wheel', preventPinchBrowserZoom);
  }, []);

  const drawOverlay = () => <>{overlay()}{!renderer.current?.setOverlayLabels && !!props.annotations?.length && pmiSvg(props.annotations, props.annotationSelected ?? null)}</>;
  return (
    <div ref={viewportContainerRef} className="viewport" data-focus-scope="viewport" tabIndex={-1} data-renderer={backend ?? undefined} data-focus-picking={pickingFocus || undefined}
      data-drag-select-mode={props.dragSelectMode ?? 'box'}
      data-display-mode-requested={props.requestedDisplayMode ?? props.displayMode ?? 'shaded-with-edges'}
      data-display-mode-effective={displayStatus?.effective ?? props.displayMode ?? 'shaded-with-edges'}
      data-display-mode-supported={props.displayModeReason ? false : displayStatus?.supported}
      data-display-mode-reason={props.displayModeReason ?? displayStatus?.reason}
      {...input.placementHandlers}>
      <canvas key={startupBackend} ref={canvas} className="vp-canvas" {...input.canvasHandlers} aria-label="3D viewport. Right-drag to orbit, middle-drag to pan, wheel to zoom." />
      <FrameOverlay ticker={ticker} draw={drawOverlay} />
      {props.quadViewport && !props.sketch && !props.render && (
        <Suspense fallback={null}>
          <QuadViewportOverlay
            state={props.quadViewport.state}
            geometryBufferCount={props.quadViewport.geometryBufferCount}
            viewBackend={backend}
            onChangeState={props.quadViewport.onChangeState}
            onRegisterPaneCanvas={handleRegisterPaneCanvas}
            onPaneCameraGesture={handlePaneCameraGesture}
            onResetPaneCamera={handleResetPaneCamera}
            projectWorldInPane={projectWorldInPane}
          />
        </Suspense>
      )}
      {input.gestureRing && (
        <MouseGestureRingOverlay
          state={input.gestureRing}
          preferences={props.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES}
          availability={props.gestureSlotAvailability}
          lastCommandLabel={props.gestureLastCommandLabel}
        />
      )}
      {props.curvatureProbe && props.curvatureProbe.screenX !== undefined && props.curvatureProbe.screenY !== undefined && !props.sketch && (
        <div
          data-curvature-probe="true"
          className="pointer-events-none absolute z-30 rounded-md border border-border/80 bg-popover/95 px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-md backdrop-blur-sm"
          style={{
            left: `${Math.min(Math.max(12, props.curvatureProbe.screenX + 16), Math.max(12, (canvas.current?.clientWidth ?? 800) - 210))}px`,
            top: `${Math.min(Math.max(12, props.curvatureProbe.screenY + 16), Math.max(12, (canvas.current?.clientHeight ?? 600) - 96))}px`,
          }}
        >
          <div className="mb-0.5 flex items-center justify-between gap-3 font-semibold">
            <span>{studioT('analysis.curvature.minRadius')}</span>
            <span className="mono text-primary">
              {props.curvatureProbe.minRadiusMm !== null
                ? `${props.curvatureProbe.minRadiusMm.toFixed(2)} mm`
                : studioT('analysis.curvature.flatRadius')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mono text-[10.5px] text-muted-foreground">
            <span>κ₁ {props.curvatureProbe.k1.toFixed(4)} mm⁻¹</span>
            <span>κ₂ {props.curvatureProbe.k2.toFixed(4)} mm⁻¹</span>
            <span>H {props.curvatureProbe.meanH.toFixed(4)} mm⁻¹</span>
            <span>K {props.curvatureProbe.gaussianK.toFixed(4)} mm⁻²</span>
          </div>
        </div>
      )}
      {error && <div className="vp-error" role="alert">{error}</div>}
      {printError && <div className="vp-error" role="alert">{printError}</div>}
      {camError && <div className="vp-error" role="alert">{camError}</div>}
    </div>
  );
}));
