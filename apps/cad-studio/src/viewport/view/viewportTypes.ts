import type React from 'react';
import type { BodyResult, DirectDisplay, Vec3 } from '@barocss/cad-model/engine';
import type { DocPlane, RenderCamera, SimulationStudyDoc, StudioDoc } from '@barocss/cad-model/doc';
import type { SketchPlane, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import type { computeHoleToolRegions } from '../useViewportHoleRegions';
import type { ContinuityLocation } from '../ContinuityLocation';
import type { OrbitCamera } from '../camera';
import type { FrameCost } from '../frameCost';
import type {
  DisplayMode,
  DisplayModeStatus,
  EdgeRef,
  FaceRef,
  InstanceItem,
  MouldShown,
  RenderPathTraceSession,
  SectionHatch,
  ThemeName,
  ViewBackend,
  ViewRenderer,
} from '../renderer';
import type { CanvasVisual, ConnectionHighlights, IsolationContextMode, PeekHiddenTarget } from '../viewportSceneShared';
import type { HiddenCursorHit } from '../hiddenUnderCursor';
import type { ScalarMap } from '../scalarMaps';
import type { Analysis } from '../analysis';
import type { CamDisplay } from '../camDisplay';
import type { OverlayDrawing } from '../overlayDrawing';
import type { ClearanceDisplay } from '../clearanceDisplay';
import type { ConstructionPlaneVisual } from '../constructionPlanes';
import type { ErrorDiagnosticActions } from '../ErrorDiagnosticOverlay';
import type { ViewportRecoveryNotice } from '../viewportRecovery';
import type { CurvatureProbeSample } from '../surfaceAnalysisMetrics';
import type { MeasureOverlay } from '../measureOverlayModel';
import type { RealScaleReferenceId } from '../realScaleOverlayModel';
import type { ContactStopFeedback } from '../gizmoContactStop';
import type { ModelSketchDimCallout } from '../modelSketchDimensions';
import type { QuadViewportState } from '../quadViewportLayout';
import type { PlaceOnFaceIndicator } from '../placeOnFaceSurface';
import type { ViewportPointerProps } from '../viewportPointerInput';
import type { StagedDimensionPromotion } from '../../app/expressionReferenceBridge';
import type { FilletEndpoints } from '../../app/filletEndpoints';
import type { FilletPickedEdgeHighlight } from '../../app/filletPickedEdgeHighlight';
import type { ExplodeTrailSegment } from '../assemblyExplode';
import type { TnpGhostReattachAction, TnpGhostViewportTarget } from '../../app/tnpGhostOverlay';
import type { MeshDefectMarker } from '../../ui/meshRepairDefectModel';
import type { ResolvedFeatureDiagnostic } from '../../app/featureDiagnostic';
import type { CurvatureOverlay } from '../../app/useEdgeCurvature';
import type { MarkHandlers } from '../../ui/SketchMarks';
import type { PinnedMeasureDimension } from '../../app/pinnedMeasureDimensions';
import type { InterferenceBox3D } from '../../assembly/liveJointInterference';
import type { CanvasVectorTool, SymmetryAxis } from '../../sketch/canvasVectorNetwork';
import type { SketchDiagnosticRepairAction, SketchDiagnosticsReport } from '../../sketch/sketchDiagnostics';
import type { InSketchExtrudePreviewState } from '../../sketch/sketchRegionShade';
import type { SpatialReviewPin } from '../../collab/spatialReviewPins';
import type { ConstraintInspectionStore } from '../../sketch/constraintInspection';
import type { OverlaidLine } from '../../sketch/overlaidLines';
import type { SketchOpenEnd } from '../../sketch/openEnds';

type ToolRegion = ReturnType<typeof computeHoleToolRegions>[number];
type EdgeCurvatureMeasurement = Parameters<typeof ContinuityLocation>[0]['curve'];

export interface ViewportHandle {
  /** Frames everything, or the box given (the picked bodies). */
  fit(box?: { min: Vec3; max: Vec3 }): void;
  /** Frames the scene only if `box` (or current scene bounds) lies outside the unobstructed viewport (#574, #1532). */
  fitIfOffscreen?(box?: { min: Vec3; max: Vec3 }, options?: { rightInsetPx?: number }): boolean;
  setView(name: Parameters<OrbitCamera['setView']>[0]): void; toggleOrtho(): boolean; camera: OrbitCamera;
  startSketchPrimitiveAt(owner: SketchState, at: [number, number]): boolean;
  /** A straight view onto the sketch plane, framing its rectangle (plane coordinates) in the area not covered by `insets` (CSS px). */
  frameSketch(min: [number, number], max: [number, number], plane: SketchPlane): void;
  frameActiveSketch(min: [number, number], max: [number, number], plane: SketchPlane): boolean;
  faceActiveSketch(): void;
  setTheme(name: ThemeName): void; setAo(on: boolean): void;
  setRenderStyle?(style: 'cad' | 'product'): void;
  getRenderStyle?(): 'cad' | 'product';
  /** The frame as a PNG (WebGPU only). */
  capture(): Promise<Blob | null>;
  /** Start a progressive WebGPU path-tracing session (with optional temporal reprojection, width, and bounce limit). */
  createRenderPathTrace(options?: {
    temporalReprojection?: boolean;
    width?: number;
    bounces?: number;
    allowOutsideRenderWorkspace?: boolean;
  }): Promise<RenderPathTraceSession>;
  /** Push the live viewport camera into an active path-tracing session without rebuilding the BVH. */
  syncRenderPathTraceCamera?(session: RenderPathTraceSession): Promise<void>;
  /** Read-only GPU-driven large-assembly batching & culling stats. */
  meshAssemblyGpuDrivenStats?(): import('../meshAssembly').MeshAssemblyGpuDrivenStats | null;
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

export interface ViewportProps extends ViewportPointerProps, MarkHandlers {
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
  /** Show live 100 mm real-scale reference bar overlay (default false). */
  showRealScaleOverlay?: boolean;
  /** Active physical reference silhouette drawn alongside the real-scale bar. */
  realScaleReference?: RealScaleReferenceId;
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
  meshAssembly?: readonly import('../meshAssembly').MeshAssemblyBatch[];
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
  proposal?: import('../../engine/client').ProposalOverlay | null;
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

export type InstanceFace = { id: string; body: number; face: number };

export interface FrameTicker {
  n: number;
  listeners: Set<() => void>;
  subscribe(listener: () => void): () => void;
  get(): number;
}

export interface UploadedBodiesState {
  renderer: ViewRenderer;
  source: BodyResult[];
  bodies: BodyResult[];
  index: number;
  tier: number;
  showSmoothTurns: boolean;
  smoothDisplayKey: string;
}

export interface UploadedDirectState {
  renderer: ViewRenderer;
  items: DirectDisplay[];
  selected: string[];
}

export interface SelectedBandRailState {
  hit: EdgeRef;
  mesh: BodyResult['mesh'];
  selection: ViewportProps['selection'];
}

export interface RendererInstancesState {
  renderer: ViewRenderer;
  instances: NonNullable<ViewportProps['instances']>;
}

export interface MeasureDriveEditState {
  key: string;
  draft: string;
  error: string | null;
}

export interface MeasurePullState {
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
}

export type ViewportLiveProps = ViewportProps & {
  nonPickableBodies: ReadonlySet<number> | undefined;
};
