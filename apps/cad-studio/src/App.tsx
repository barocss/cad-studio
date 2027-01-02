import { Button } from '@/components/ui/button';
import { Icon } from './ui/atoms';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Profiler, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { bodyName, commands, lookKeyChain, lookOf, rgbOf } from '@barocss/cad-model/app';
import { featureLabel, setBlobStore, type StudioDoc } from '@barocss/cad-model/doc';
import { boundsOf, type BodyResult } from '@barocss/cad-model/engine';
import { fmt, prefixDoc } from '@barocss/cad-model/doc';
import { isPersonRowFiles, revokePersonRowFiles } from '@barocss/cad-model/doc';
import { detectSketchRegions, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { planeLabel } from '@barocss/cad-model/sketch';
import { canAutoSnapSketchFacePlane } from './sketch/sketchLaunch';
import {
  createDefaultParametricProfileDraft,
  draftFromParametricProfileMeta,
  insertParametricProfileIntoSketch,
  parseParametricProfileDraft,
  replaceParametricProfileInSketch,
  type ParametricProfileDraftState,
  type ParametricSketchProfileKind,
  type SketchParametricProfileMeta,
} from './sketch/sketchParametricProfiles';
import { parametricProfileKindLabelKey } from './ui/SketchParametricProfilePanel';
import { SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT } from './app/sketchPaletteCommands';
import { isSelectionOnlySketchChange } from './sketch/draftHistory';
import { EMBED_CHANNEL, isAllowedEmbedOrigin, parseHostMessage, type EmbedChildToHost } from './app/embedMode';
import { filletType } from './app/filletFamily';
import { emptySel } from './app/studioConstants';
import { axisPlane, middlePlane } from './viewport/sectionView';
import {
  computeCurvatureProbeSample,
  computeDraftAreaSummary,
  type CurvatureProbeSample,
} from './viewport/surfaceAnalysisMetrics';
import { computeClearancePairGuideLine } from './viewport/clearanceDisplay';
import { shouldKeepProfilesVisibleForActiveCommand } from './app/commandFirstProfile';
import { PALETTE_EXTRA } from './app/studioConstants';
import { computeSketchWorldCenter, rotateSketchInDoc, scaleSketchInDoc, translateSketchInDoc } from './app/sketchSpatialTransform';
import { classifySketchPlanePreset } from './app/splitToolPicker';
import { freeSketchProfile } from './app/freeSketchProfile';
import type { TransformGizmo } from './viewport/gizmo';
import { StudioInspectorColumn } from './app/controllers/StudioInspectorColumn';
import { StudioLeftPanel } from './app/controllers/StudioLeftPanel';
import { KeymapProvider } from './app/commands/useKeymapPreferences';
import { StudioStageOverlays } from './app/controllers/StudioStageOverlays';
import { StudioLocaleProvider, useStudioLocale, useStudioT } from './i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from './i18n/fieldsRibbonI18n';
import { replaceInternalBodyIds } from './ui/FeatureFailureNotice';
import {
  loadQuadViewportState,
  saveQuadViewportState,
  type QuadViewportState,
} from './viewport/quadViewportLayout';
import {
  loadSpatialReviewPins,
  parseCollabRoomFromUrl,
  saveSpatialReviewPins,
  type CollaboratorCameraState,
  type SpatialReviewPin,
} from './collab/spatialReviewPins';
import { useStudioSessionController } from './app/controllers/useStudioSessionController';
import { countRender, onBlockRender } from './devRenders';
import { ChatColumn } from './layout/ChatColumn';
import { Dock } from './layout/Dock';
import { computeEffectiveDockWidth, computeMaxDockWidth } from './layout/useLayout';
import { PreviewSection } from './layout/PreviewSection';
import { buildMakerStarterDoc } from './app/quickstartTemplates';
import { extractCamDocFeatures } from './cam/camDocFeatures';
import { readDocCamCustomTools, readDocCamOperations, withDocCamSetup, withDocCamStock } from './cam/camDocSetup';
import { DockTab, DockTabs, InspectorDrawerHeader, InspectorStickyFooter } from '@/components/ui/inspector';
import { createStudioStore, StudioStoreProvider } from './state/store';
import { useVariantExplorer } from './state/useVariantExplorer';
import { indexedDbBlobStore } from './ui/blobStore';
import { parseDevPluginQueryParam, parseInstallPluginQueryParam } from './plugins/studioPluginHost';
import { ModelTools } from './ui/ModelTools';
import { StudioNoticeStack } from './ui/StudioNoticeStack';
import { ViewportNoticeSlot } from './ui/ViewportNoticeSlot';
import { applyUnfoldedSheet3DOverride } from './sheet/sheetUnfold3d';
import { extractMeshDefectMarkers } from './ui/meshRepairDefectModel';
import { isMeshFacetedBody } from './ui/meshToBrepFlowModel';
import { StudioTopBar } from './ui/StudioTopBar';
import { sketchProfileSummary } from './ui/sketchSettledStatus';
import { computeRibbonSketchDofSummary } from './sketch/sketchRibbonDof';
import { computeSketchDofReport } from './sketch/sketchDofReport';
import { getSketchGeometricConstraints, withSketchGeometricConstraints } from './sketch/sketch2dTransformCore';
import type { CanvasVectorTool, SymmetryAxis } from './sketch/canvasVectorNetwork';
import { syncSketchAssociativePatterns } from './sketch/sketchPattern2d';
import { computeSketchTreeAutoCollapseTransition } from './sketch/sketchToolDockModel';
import { TooltipLayer } from './ui/Tooltip';
import './ui/workspace-ia.css';
import { SceneViewport } from './viewport/SceneViewport';
import {
  buildPcbEnclosureFitOverlayDrawings,
  buildPcbEnclosureFitOverlayLabels,
  buildPcbRevisionDiffOverlayDrawings,
  buildPcbRevisionDiffOverlayLabels,
} from './viewport/pcbFitOverlay';
import { buildKicadPcbOverlayDrawings } from './viewport/pcbOverlay';
import type { Vec3 } from '@barocss/cad-model/engine';
import { singleTop } from './assembly/nestedSelection';
import { useStoreValue } from './state/valueStore';
import { buildRobotIkTransformGizmo, robotIkTargetStore } from './robot/robotIkTargetStore';
import { resolveInstanceGizmoOrigin } from './assembly/useInstanceGizmo';
import type { InterferenceBox3D } from './assembly/liveJointInterference';
import {
  buildRobotComOverlayDrawings,
  buildRobotComOverlayLabels,
} from './viewport/robotComOverlay';
import { WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from './app/workspacePaletteCommands';
import type { VerificationLabId } from './ui/verificationLabsSearchModel';
import { ViewportErrorBoundary } from './viewport/ViewportErrorBoundary';
import { buildConstructionPlaneVisuals } from './viewport/constructionPlanes';
import { useMcpLiveBridge } from './app/useMcpLiveBridge';
import { useDesktopNativeIntegration } from './desktop/useDesktopNativeIntegration';
import { shouldShowCompactPreview } from './app/workspaceIa';
import { appendSymmetryMirrorShape, getSketchShapes } from './sketch/sketch2dTransform';
import { getSketchDerivedOps, MIN_REGION_AREA_MM2, syncSketchDerivedOps } from './sketch/vectorNetworkSketch';
import {
  DEFAULT_SKETCH_TOOL_LOCKED,
  expandSketchShapesForRegions,
  resolvePostDrawSketchTransition,
} from './sketch/sketchUxV2';
import {
  computeSketchHealthSummary,
  evaluateUnderConstrainedExtrudeGate,
  loadRequireFullyDefinedSetting,
  removeConstraintGlyphFromSketch,
  saveRequireFullyDefinedSetting,
  type SketchHealthJumpItem,
} from './sketch/constraintContextBar';
import {
  analyzeSketchDiagnostics,
  applySketchDiagnosticRepair,
  type SketchDiagnosticIssue,
  type SketchDiagnosticRepairAction,
} from './sketch/sketchDiagnostics';
import {
  buildInSketchExtrudeDoc,
  loadRegionShadeEnabled,
  saveRegionShadeEnabled,
  SKETCH_REGION_SHADE_DEFAULTS,
  type InSketchExtrudePreviewState,
} from './sketch/sketchRegionShade';
import {
  autoMatchCarveSlots,
  reconcileCarveSlots,
  CARVE_SLOT_META,
  sketchPlaneFromNode,
  type CarveSlotConfig,
  type CarveViewSlotId,
} from './app/carveSolidModel';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import { viewportRecoveryToast, type ViewportRecoveryNotice } from './viewport/viewportRecovery';
import { SilentLazyBoundary, lazyNamed } from './app/resilientLazy';
import { formatStudioBodyName } from './app/humanizeEntityIds';
import { loadExportRuntime } from './files/exportRuntimeLoader';
import { summarizeStudioInstancesBatching } from './viewport/assemblyInstanceBatcher';

import type { DesignPluginTab } from './ui/designPluginsModel';
import { applySketchWorkPlanePreset } from './app/sketchWorkPlane';
import { useAppCarveWorkflow } from './app/useAppCarveWorkflow';
import { useAppQuadAndReviewPins } from './app/useAppQuadAndReviewPins';
import { useAppSketchTransformGizmo } from './app/useAppSketchTransformGizmo';
import { useAppEmbedBridge } from './app/useAppEmbedBridge';
import {
  AgentMcpSetupDialog,
  BarocssBuildWorkspace,
  CarveViewsPanel,
  ChatPanel,
  DesignPluginsPanel,
  EMPTY_MODEL_DIMS,
  EMPTY_PROFILES,
  Hud,
  loadHud,
  loadModelExportDialogs,
  loadStepExportPanel,
  ModelExportDialogs,
  NamedSectionViews,
  PluginMarketplaceDialog,
  PmiSheetBridge,
  ProposalBrowser,
  QuickFitModeView,
  RouteBundlePanel,
  StepExportPanel,
  TpmsLatticePanel,
  VariantExplorerOverlay,
  VariantParameterScrubber,
  VerificationLabsDrawer,
} from './app/appLazyViews';

import { BUILD_MODE_STORAGE_KEY, persistBuildModePreference, resolveInitialBuildMode } from './buildMode/buildModeTypes';
import { resolveViewportBodyFilterIndices } from './buildMode/BuildPartsAndVersionsPopover';

registerDefaultCadExtensions();

// (The recovery copy's blobs kept in this browser's IndexedDB: the store set before the studio reads or writes one — PKG-g2.)
setBlobStore(indexedDbBlobStore());

function StudioShell() {
  countRender('App');
  const t = useStudioT();
  const studioLocale = useStudioLocale();
  const [buildMode, setBuildModeState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(BUILD_MODE_STORAGE_KEY);
    } catch {
      stored = null;
    }
    return resolveInitialBuildMode(window.location.search, stored);
  });
  const [buildMateTransforms, setBuildMateTransforms] = useState<Map<number, Float64Array> | null>(null);
  const [buildFlexPipeBodies, setBuildFlexPipeBodies] = useState<Map<number, BodyResult> | null>(null);
  const [buildTurntableActive, setBuildTurntableActive] = useState(false);
  const [buildHiddenBodyKeys, setBuildHiddenBodyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [buildIsolatedBodyKeys, setBuildIsolatedBodyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [buildPreviewOverride, setBuildPreviewOverride] = useState<{
    readonly doc: StudioDoc;
    readonly bodies: BodyResult[];
  } | null>(null);
  const buildPreviewSeqRef = useRef(0);
  const buildCommitHandoffDocRef = useRef<StudioDoc | null>(null);
  const pendingBuildCommitDocRef = useRef<StudioDoc | null>(null);
  const setBuildMode = useCallback((next: boolean) => {
    setBuildModeState(next);
    persistBuildModePreference(next);
  }, []);
  const [selectedSketchShapeIndices, setSelectedSketchShapeIndices] = useState<readonly number[]>([]);
  const [selectedClearancePairKey, setSelectedClearancePairKey] = useState<string | null>(null);
  const handleActivateSketchShapeIndex = useCallback((shapeIndex: number) => {
    setSelectedSketchShapeIndices([shapeIndex]);
  }, []);
  useEffect(() => {
    const preload = () => {
      void loadHud().catch(() => {});
      void loadStepExportPanel().catch(() => {});
      void loadModelExportDialogs().catch(() => {});
      void loadExportRuntime().catch(() => {});
    };
    const win = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(preload);
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preload, 800);
    return () => window.clearTimeout(timer);
  }, []);

  const handleClearSelectedSketchShapes = useCallback(() => {
    setSelectedSketchShapeIndices([]);
  }, []);
  const c = useStudioSessionController({
    onActivateSketchShapeIndex: handleActivateSketchShapeIndex,
    selectedSketchShapeIndices,
    onClearSelectedSketchShapes: handleClearSelectedSketchShapes,
  });
  const {
    doc, evaluated, bodies, shownBodies, drawnBodies, viewBodies,
    fresh, busy, massReady, modelUnavailable, fileName, setFileName, dirty,
    marker, inPlace, engine, revision, viewport, editNode,
    instanceSel, directSel, selBodies, workspace, rendering, drawing, sketch, setSketch, sketchModeButton,
    leftPanelTab, openLeftTab, showLeftTab, activeDomainPacks, toggleDomainPack,
    quickFitMode, quickFitPreset, enterQuickFit, exitQuickFit, selectQuickFitPreset, resetQuickFit, copyQuickFitShareLink, embedConfig,
    active, activeStore, layout, chat, setChat, chatColumnShown, dockHidden, dockDocked, historyLeft, historyLayout, drivenState,
    open, save, saveShared, insertPart, documentEntry, historyControls, requestWorkspace, requestSketchWorkspace,
    sketchSession, referenceCanvases, workspaceModeExit, libraryOpen, setLibraryOpen,
    routeAvailable, routePanelOpen, setRoutePanelOpen, routeContext, openRoute,
    bomOpen, setBomOpen, rebuildOpen, setRebuildOpen, variantsOpen, setVariantsOpen,
    askStlExport, exportThreeMf, exportStepFile, modelExports, canExportIges, exportIges,
    robotMotion, chatAndHealth, featureDiagnostic, aiRuntime, inspection, modelWheelZoom, navigationPreferences, mouseGesturePreferences, spacePanActive, spacePanProps, setOrtho, setToast,
    selectSketchTool, toggleSketchConstruction, lastRepeatableTarget, invokeGestureCommand, gestureSlotAvailability,
    sectionLiveView, viewDisplay, setViewBackend, modelSelection,
    directCurvature, edgeInspection, displayedFilletEndpoints, filletPickedEdgeHighlight, filletBottleneckHighlight,
    constraintInspection, regions, threads, profiles,
    modelDims, editingModelDim, openModelDim, commitModelDim, cancelModelDim, effectiveParameters, shownDoc,
    cageInputActive, cageEd,
    routeGizmo, gizmo, distanceMatePreview, ghost, placedPreviewEnabled, instGizmo,
    poleEditor, skel, skeletonBounds, sectionDrag, handles, instancePreview, render, viewAnalysis,
    printDisplay, printEnabled, printReason, camDisplay, camEnabled, camReason,
    pmiItems, pmiSelected, pickAnnotation, viewportDirect, benchCloud, workspaceCloud,
    viewportUnderlays, animatedOffsets, dragTransforms, meshAssembly, viewportInstances, viewportPlacements,
    clearanceDisplay, displayScopeReason, stepsDisp, stepConnVisuals, onStepCameraInteract, openSteps, isolatedInstances, isolatedBodies, isolationContextMode,
    peekHiddenActive, peekHitStore, setPeekHit, hiddenCursorInstances, restoreHiddenTarget, docGhostBodies, bodyOpacities, viewportGhost,
    sectionClip, sectionVertex, viewportSelection, sectionHatchLines, scalarMaps, mapHoverOwner, setMapHover, hoverBodyStore,
    mouldShown, isoclines, proposalOverlay, dragOverlay, compareOverlay, editChangeDiff, placeSkip, onSpot, placeOnFace,
    bodyColors, bodyMaterials, bodyLookKeys, faceColors, hiddenBodies, snapStep, cycleSnapStep, contactStop, crossingBodies, placedSketchSnaps,
    objectSnapKinds, onCursor, showBox, measurementReadouts,
    ctx, variants, startTool, toolDragStart, toolDragEnd, browserOpen, setBrowserOpen, toggleBrowser, commit,
    filletEndpointLocations, changeHudValue, setHudExpressionDraft, changeFillet, removeFilletEdge, selectAllBodyEdges, locateFilletEdge,
    uploadFont, applyHoleOptions, loadHoleFastenerSizes, applyBoxPreset, applyHud, cancel,
    cancelLocalCandidateReview, cancelNativeReview, stepAsk, routeViewDoc, routePhase,
    routeCreate, setRouteCreate, routeMove, routeSelected, routeError, discardRouteRef,
    setRoutePhase, changeRouteMove, selectRouteBundle, createRoute, previewRoute, applyRoute,
    discardRoute, detachRoute, previewMode, choosePreview,
    printOptions, commitPrintPreview, commitPrintDirection, printState, printWarnings, printScopeHint, printFaceControls, printPlacement, printPrinterControls,
    camOptions, patchCam, camState, clearanceNear, setClearanceNear, clearanceReason, clearanceLabels,
    analysis, setAnalysis, surfaceAnalysisSettings, setSurfaceAnalysisSettings, mapKind, setMapKind, dfmSummary, printing, viewBackend, pmiEnabled, setPmiEnabled,
    pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, setMouldSpread,
    openProposals, decidedProposals, decidedShown, setDecidedShown, proposals, proposalReviewRecovery,
    project, parameterActions, handleQuickParameterChange, setPalette,
    browserSummaryOpen, browserSummaryReady, ownsEvaluatedSource, proposalBusy,
    browserProposalIdle, partEval, approvalAttachments, faceDiagnosis, reopenedTaskRun,
    decidedTaskRun, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun, rebuildTaskRun,
    observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval,
    checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, saveAcceptanceScope,
    reviewTaskRun, reviewView, setChatRunning, chatRowFiles, setPreviewBodies, setChatPreviewDoc,
    chatOutbox, setChatOutbox, isStale, acceptIt, rejectIt, toast, recoveryActions, workerFailure,
  } = c;
  const [hoverCurvatureProbe, setHoverCurvatureProbe] = useState<CurvatureProbeSample | null>(null);
  useEffect(() => {
    if (analysis !== 'curvature') setHoverCurvatureProbe(null);
  }, [analysis]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStudioNotice = (event: Event) => {
      const detail = (event as CustomEvent<import('./app/studioNotice').StudioNotice>).detail;
      if (detail && typeof detail.title === 'string') {
        setToast(detail);
      }
    };
    window.addEventListener('barocss:studio-notice', onStudioNotice);
    return () => window.removeEventListener('barocss:studio-notice', onStudioNotice);
  }, [setToast]);
  const selectedCurvatureProbe = useMemo(() => {
    if (analysis !== 'curvature') return null;
    const faceRef = c.selection.faces[0];
    return faceRef ? computeCurvatureProbeSample(shownBodies, faceRef) : null;
  }, [analysis, shownBodies, c.selection.faces]);
  const effectiveCurvatureProbe = hoverCurvatureProbe ?? selectedCurvatureProbe;
  const draftSummary = useMemo(
    () => (analysis === 'draft'
      ? computeDraftAreaSummary(shownBodies, surfaceAnalysisSettings.draftPullAxis, surfaceAnalysisSettings.draftAngle)
      : null),
    [analysis, shownBodies, surfaceAnalysisSettings.draftPullAxis, surfaceAnalysisSettings.draftAngle],
  );
  const mcpSelection = useMemo(() => ({
    fileName,
    bodies: c.selection.bodies,
    faces: c.selection.faces,
    edges: c.selection.edges,
    instances: instanceSel,
    direct: directSel,
  }), [fileName, c.selection.bodies, c.selection.faces, c.selection.edges, instanceSel, directSel]);
  const mcpLive = useMcpLiveBridge(open, setToast, { selection: mcpSelection });

  const variantExplorer = useVariantExplorer({
    doc,
    bodies,
    disabled: Boolean(quickFitMode || sketch || drawing || rendering || active || marker !== null || variants.showing),
    evaluatePart: partEval,
    commit,
    setPreviewBodies,
    showProposal: proposals.showProposal,
    onNotice: setToast,
  });

  const [hiddenConstructionPlanes, setHiddenConstructionPlanes] = useState<ReadonlySet<number>>(() => new Set());
  const toggleConstructionPlaneHidden = useCallback((index: number) => {
    setHiddenConstructionPlanes(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  const constructionPlanes = useMemo(
    () => buildConstructionPlaneVisuals(evaluated, active, editNode, hiddenConstructionPlanes),
    [evaluated, active, editNode, hiddenConstructionPlanes],
  );

  const [robotComOverlayEnabled, setRobotComOverlayEnabled] = useState(false);
  const [interferenceHighlights, setInterferenceHighlights] = useState<readonly InterferenceBox3D[] | null>(null);
  // Clear transient robotics collision AABB & CoM overlays on New Document / document switch (#1718).
  useEffect(() => {
    setInterferenceHighlights(null);
    setRobotComOverlayEnabled(false);
    setHiddenConstructionPlanes(new Set());
  }, [c.docGeneration]);
  const toggleRobotComOverlay = useCallback(() => setRobotComOverlayEnabled(v => !v), []);
  const robotLinkInertias = c.robotMotion.robotExports.linkInertias;
  const robotLinkNameOf = useCallback((linkId: string) => {
    if (linkId === 'base') return t('jointsPanel.basePart');
    return doc.instances?.find(i => i.id === linkId)?.name ?? linkId;
  }, [doc.instances, t]);

  const activeFitReport = c.pcbFitOverlayEnabled && !c.pcbFitValidity?.stale ? c.pcbEnclosureFitReport : null;
  const activeRevisionDiff = c.pcbFitOverlayEnabled ? c.pcbRevisionDiff : null;
  const pcbDrawings = useMemo(
    () => [
      ...buildKicadPcbOverlayDrawings(doc),
      ...buildPcbEnclosureFitOverlayDrawings(activeFitReport),
      ...buildPcbRevisionDiffOverlayDrawings(activeRevisionDiff),
      ...buildRobotComOverlayDrawings(robotLinkInertias, robotComOverlayEnabled),
    ],
    [doc, activeFitReport, activeRevisionDiff, robotLinkInertias, robotComOverlayEnabled],
  );
  const pcbFitLabels = useMemo(
    () => [
      ...buildPcbEnclosureFitOverlayLabels(activeFitReport),
      ...buildPcbRevisionDiffOverlayLabels(activeRevisionDiff),
      ...buildRobotComOverlayLabels(robotLinkInertias, robotComOverlayEnabled, robotLinkNameOf),
    ],
    [activeFitReport, activeRevisionDiff, robotLinkInertias, robotComOverlayEnabled, robotLinkNameOf],
  );
  const handleRecoveryNotice = useCallback(
    (next: ViewportRecoveryNotice) => setToast(current => viewportRecoveryToast(current, next)),
    [setToast],
  );
  const extraInstanceTransforms = useMemo(() => (
    c.coupledInstanceTransforms?.size && placeOnFace.instanceTransforms?.size
      ? new Map([...c.coupledInstanceTransforms, ...placeOnFace.instanceTransforms])
      : (c.coupledInstanceTransforms ?? placeOnFace.instanceTransforms ?? null)
  ), [c.coupledInstanceTransforms, placeOnFace.instanceTransforms]);
  const viewportBodies = useMemo(
    () => {
      const base = cageInputActive ? cageEd.shown(shownBodies) : viewBodies;
      return applyUnfoldedSheet3DOverride(base, c.unfoldedSheetKeys, doc.nodes);
    },
    [cageInputActive, cageEd, shownBodies, viewBodies, c.unfoldedSheetKeys, doc.nodes],
  );
  const scenePoses = useMemo(() => ({
    poseStore: robotMotion.poseStore,
    explodeStore: robotMotion.explodeStore,
    manualExplodeStore: robotMotion.manualExplodeStore,
    jointTree: robotMotion.jointTree,
    bodies: applyUnfoldedSheet3DOverride(drawnBodies, c.unfoldedSheetKeys, doc.nodes),
    instancesPlaced: viewportPlacements,
    cpuInstanceSection: c.cpuInstanceSection,
    extraInstanceTransforms,
  }), [robotMotion.poseStore, robotMotion.explodeStore, robotMotion.manualExplodeStore, robotMotion.jointTree, drawnBodies, c.unfoldedSheetKeys, doc.nodes, viewportPlacements, c.cpuInstanceSection, extraInstanceTransforms]);
  const manualExplodeOffsetsLive = useStoreValue(robotMotion.manualExplodeStore, robotMotion.manualExplodeGizmoActive);
  const robotIkTarget = useStoreValue(robotIkTargetStore);
  const robotIkGizmo = useMemo(
    () => (workspace === 'Assemble' ? buildRobotIkTransformGizmo(robotIkTarget) : null),
    [workspace, robotIkTarget],
  );
  const manualExplodeDragStartRef = useRef<Vec3>([0, 0, 0]);
  const manualExplodeGizmo = useMemo(() => {
    if (!robotMotion.manualExplodeGizmoActive || active || sketch || rendering || drawing) return null;
    const targetId = singleTop(instanceSel) ?? doc.instances?.[0]?.id;
    if (!targetId) return null;
    const inst = doc.instances?.find(i => i.id === targetId);
    const entry = c.instanceBodies.get(targetId);
    if (!inst || !entry?.bodies.length) return null;
    const factor = Math.max(1e-3, robotMotion.explodeStore.get() || 1);
    const currentOffset = manualExplodeOffsetsLive.get(targetId) ?? [0, 0, 0];
    const origin = resolveInstanceGizmoOrigin(entry.bodies, inst.position, [
      currentOffset[0] * factor,
      currentOffset[1] * factor,
      currentOffset[2] * factor,
    ]);
    return {
      sessionKey: `manual-explode:${targetId}`,
      origin,
      move: [0, 1, 2] as const,
      turn: [] as const,
      onStart: () => {
        if (robotMotion.explodeStore.get() <= 0) robotMotion.explodeStore.set(1);
        const cur = robotMotion.manualExplodeStore.get().get(targetId) ?? [0, 0, 0];
        manualExplodeDragStartRef.current = [cur[0], cur[1], cur[2]];
      },
      onMove: (delta: Vec3) => {
        const f = Math.max(1e-3, robotMotion.explodeStore.get() || 1);
        const base = manualExplodeDragStartRef.current;
        robotMotion.setManualExplodeOffset(targetId, [
          base[0] + delta[0] / f,
          base[1] + delta[1] / f,
          base[2] + delta[2] / f,
        ]);
        return delta;
      },
      onTurn: () => {},
    };
  }, [robotMotion.manualExplodeGizmoActive, active, sketch, rendering, drawing, instanceSel, doc.instances, c.instanceBodies, manualExplodeOffsetsLive, robotMotion.explodeStore, robotMotion.manualExplodeStore, robotMotion.setManualExplodeOffset]);
  const connectionHighlights = useMemo(
    () => (stepConnVisuals && !displayScopeReason ? { instances: stepConnVisuals.partnerInstances, base: stepConnVisuals.partnerBase } : null),
    [stepConnVisuals, displayScopeReason],
  );
  const stepConnectionOverlay = useMemo(
    () => (stepConnVisuals && !displayScopeReason ? { segments: stepConnVisuals.segments, points: stepConnVisuals.points } : null),
    [stepConnVisuals, displayScopeReason],
  );
  const meshDefectMarkers = useMemo(
    () => (
      c.repairAsk
        ? extractMeshDefectMarkers(
            c.repairAsk.diagnosis,
            c.meshImport.highlightedDefectCategory,
            c.repairAsk.steps,
            c.repairAsk.result?.report ?? null,
            { holeIndex: c.meshImport.highlightedHoleIndex },
          )
        : []
    ),
    [c.repairAsk, c.meshImport.highlightedDefectCategory, c.meshImport.highlightedHoleIndex],
  );
  const sketchSnaps = useMemo(() => ({
    twoPoint: sketchSession.twoPointSnap.input,
    extension: sketchSession.arcExtensionSnap.input,
    crossingBodies,
    placed: placedSketchSnaps,
    objectKinds: objectSnapKinds,
  }), [sketchSession.twoPointSnap.input, sketchSession.arcExtensionSnap.input, crossingBodies, placedSketchSnaps, objectSnapKinds]);
  const [canvasVectorMode, setCanvasVectorMode] = useState<CanvasVectorTool | null>(null);
  const [sketchSymmetryAxis, setSketchSymmetryAxis] = useState<SymmetryAxis>('off');
  const [sketchToolLocked, setSketchToolLocked] = useState(DEFAULT_SKETCH_TOOL_LOCKED);
  const [sketchCenterRectangleMode, setSketchCenterRectangleMode] = useState(false);
  const [requireFullyDefinedForExtrude, setRequireFullyDefinedForExtrude] = useState<boolean>(() =>
    loadRequireFullyDefinedSetting(),
  );
  const underConstrainedExtrudeWarnedRef = useRef(false);
  const [instantSizingShapeIndex, setInstantSizingShapeIndex] = useState<number | null>(null);
  const [hoveredSketchShapeIndex, setHoveredSketchShapeIndex] = useState<number | null>(null);
  // Sync `selectedSketchShapeIndices` whenever `sketch.activeOutlineIndex` switches to a different settled shape
  // via any activation path (arc-center handle, parked-shape pick, dimension chip, or SketchPanel outline switcher).
  const prevActiveOutlineIndexRef = useRef<number | undefined>(sketch?.activeOutlineIndex);
  useEffect(() => {
    const nextIdx = sketch?.activeOutlineIndex;
    const prevIdx = prevActiveOutlineIndexRef.current;
    prevActiveOutlineIndexRef.current = nextIdx;
    if (!sketch || nextIdx === undefined || nextIdx === prevIdx) return;
    const allShapes = getSketchShapes(sketch);
    if (nextIdx < 0 || nextIdx >= allShapes.length) return;
    setSelectedSketchShapeIndices(prev => (prev.length <= 1 && prev[0] !== nextIdx ? [nextIdx] : prev));
  }, [sketch]);
  const {
    carvePanelOpen,
    setCarvePanelOpen,
    tpmsLatticePanelOpen,
    setTpmsLatticePanelOpen,
    designPluginTab,
    setDesignPluginTab,
    carveSlots,
    setCarveSlots,
    handleOpenCarveSolid,
    handleOpenTpmsLattice,
    handleOpenDesignPlugin,
    handleStartCarveSketchOnPlane,
    handleEditCarveSketch,
  } = useAppCarveWorkflow({
    doc,
    sketch,
    setSketch,
    routePanelOpen,
    setRoutePanelOpen,
    discardRouteRef,
    dockDocked,
    setDockCollapsed: layout.setDockCollapsed,
    setDockSheet: layout.setDockSheet,
    cancel,
    onClearToast: () => setToast(null),
    setEditNode: c.setEditNode,
    editSketch: sketchSession.sketchActions.editSketch,
    viewport,
  });
  const vnToastTimerRef = useRef<number | null>(null);
  const clearCanvasVnToast = useCallback(() => {
    if (vnToastTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(vnToastTimerRef.current);
      vnToastTimerRef.current = null;
    }
    setToast(cur => (cur && (cur.title.startsWith('Region ') || cur.title.startsWith('Flattened ') || cur.title === 'Flatten unavailable') ? null : cur));
  }, [setToast]);

  useEffect(() => {
    if (!sketch) {
      setCanvasVectorMode(null);
      setSketchSymmetryAxis('off');
      setSketchCenterRectangleMode(false);
      setSelectedSketchShapeIndices([]);
      setHoveredSketchShapeIndex(null);
      c.consumeAutoPathEditTarget();
      clearCanvasVnToast();
    }
  }, [sketch, clearCanvasVnToast]);

  const triggerSketchTraceImage = useCallback(() => {
    if (typeof document === 'undefined') return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (file) void referenceCanvases.addFromFile(file);
    };
    picker.click();
  }, [referenceCanvases]);

  // Listen for Inspector 1-click Trace CTA + ⌘V / Ctrl+V clipboard image paste inside Sketch Mode (#101)
  useEffect(() => {
    if (!sketch || typeof window === 'undefined') return;
    const onCustomTrigger = () => triggerSketchTraceImage();
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void referenceCanvases.addFromFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('barocss:sketch-trace-image', onCustomTrigger);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('barocss:sketch-trace-image', onCustomTrigger);
      window.removeEventListener('paste', onPaste);
    };
  }, [referenceCanvases, sketch, triggerSketchTraceImage]);

  const prevSketchToolRef = useRef(sketch?.tool ?? null);
  useEffect(() => {
    const nextTool = sketch?.tool ?? null;
    // Never clear canvasVectorMode when transitioning sketch.tool to 'select' — modes like
    // 'fillet', 'scale', 'pen', 'pencil', 'paint-bucket' rely on sketch.tool === 'select' (#1425, #1436).
    if (prevSketchToolRef.current !== null && nextTool !== null && nextTool !== 'select' && prevSketchToolRef.current !== nextTool) {
      setCanvasVectorMode(null);
    }
    prevSketchToolRef.current = nextTool;
  }, [sketch?.tool]);

  useEffect(() => () => {
    if (vnToastTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(vnToastTimerRef.current);
    }
  }, []);

  const notifyCanvasVectorNetwork = useCallback((title: string, hint?: string) => {
    const nextNotice = { title, hint: hint ?? '', detail: '' };
    setToast(nextNotice);
    if (typeof window !== 'undefined') {
      if (vnToastTimerRef.current !== null) window.clearTimeout(vnToastTimerRef.current);
      vnToastTimerRef.current = window.setTimeout(() => {
        vnToastTimerRef.current = null;
        setToast(cur => (cur === nextNotice ? null : cur));
      }, 3000);
    }
  }, [setToast]);

  const handleClearSketchProfile = useCallback(() => {
    clearCanvasVnToast();
    sketchSession.sketchActions.clearSketchProfile();
  }, [clearCanvasVnToast, sketchSession.sketchActions]);

  const [inspectRailMode, setInspectRailMode] = useState(false);
  const [pointerSelectMode, setPointerSelectMode] = useState(false);
  useEffect(() => { if (sketch || (workspace !== 'Design' && workspace !== 'Assemble')) setInspectRailMode(false); }, [sketch, workspace]);
  useEffect(() => { if (active || sketch || workspace !== 'Design') setPointerSelectMode(false); }, [active, sketch, workspace]);
  const wasSketchingRef = useRef(Boolean(sketch));
  const savedBrowserOpenBeforeSketchRef = useRef<boolean | null>(null);
  useEffect(() => {
    const isSketching = Boolean(sketch);
    const transition = computeSketchTreeAutoCollapseTransition({
      wasSketching: wasSketchingRef.current,
      isSketching,
      currentBrowserOpen: browserOpen,
      savedBrowserOpen: savedBrowserOpenBeforeSketchRef.current,
    });
    wasSketchingRef.current = isSketching;
    savedBrowserOpenBeforeSketchRef.current = transition.nextSavedBrowserOpen;
    const isWideDesktop = typeof window === 'undefined' || window.innerWidth >= 1280;
    if (!isWideDesktop && transition.nextBrowserOpen !== null && transition.nextBrowserOpen !== browserOpen) {
      setBrowserOpen(transition.nextBrowserOpen);
    }
  }, [sketch, browserOpen, setBrowserOpen]);

  const sketchLiveRef = useRef<SketchState | null>(sketch);
  sketchLiveRef.current = sketch;

  const commitSketchHistory = useCallback((before: SketchState, after: SketchState) => {
    if (!before || !after || before === after) return;
    if (isSelectionOnlySketchChange(before, after)) return;
    sketchSession.recordSketchDraft(before, after);
  }, [sketchSession]);

  const updateSketchWithHistory = useCallback(
    (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => {
      const prev = sketchLiveRef.current;
      const rawNext = updater(prev);
      if (!rawNext || rawNext === prev) {
        if (rawNext !== prev) {
          sketchLiveRef.current = rawNext;
          setSketch(rawNext);
        }
        return;
      }
      const prevOps = prev ? getSketchDerivedOps(prev) : [];
      const nextOps = getSketchDerivedOps(rawNext);
      const shouldSyncDerived = Boolean(
        prev &&
        prevOps.length > 0 &&
        prevOps === nextOps &&
        (rawNext.shape !== prev.shape || rawNext.done !== prev.done),
      );
      const afterDerived = shouldSyncDerived ? syncSketchDerivedOps(rawNext, prev ?? undefined) : rawNext;
      const shouldSyncPatterns = Boolean(
        prev &&
        afterDerived.patterns?.length &&
        prev.patterns === afterDerived.patterns &&
        (afterDerived.shape !== prev.shape || afterDerived.done !== prev.done),
      );
      const next = shouldSyncPatterns ? syncSketchAssociativePatterns(afterDerived) : afterDerived;
      sketchLiveRef.current = next;
      sketchSession.liveShape.current = next.shape;
      setSketch(next);
      if (prev && !opts?.transient && !isSelectionOnlySketchChange(prev, next)) {
        sketchSession.recordSketchDraft(prev, next);
      }
    },
    [setSketch, sketchSession],
  );

  const pendingPostDrawRef = useRef<{
    readonly selectNewest: boolean;
    readonly allowInstantSizing: boolean;
    readonly drawnShape: SketchShape | null;
    readonly symmetryAxis: SymmetryAxis;
  } | null>(null);

  // Resolve the newly drawn shape index AFTER React commits the finalized sketch.
  // Note: `startPicking(..., 'select')` moves `sketch.shape` into `sketch.done` when multiple
  // shapes exist, so we match the captured `drawnShape` object reference rather than assuming
  // `allShapes.length - 1` (#366).
  useEffect(() => {
    const pending = pendingPostDrawRef.current;
    if (!pending || !sketch) return;
    const allShapes = getSketchShapes(sketch);
    if (allShapes.length === 0) return;
    pendingPostDrawRef.current = null;
    const matchedIdx = pending.drawnShape ? allShapes.indexOf(pending.drawnShape) : -1;
    const newestIdx = matchedIdx >= 0 ? matchedIdx : allShapes.length - 1;
    // Live 2D Sketch symmetry mirroring (`Sym Y` / `Sym X`) for all primitive tools (#530).
    // Synchronize `sketchLiveRef`, `liveShape`, and `draftHistory` immediately so the mirrored
    // copy renders on the same frame and ⌘Z Undo removes it cleanly without stale refs.
    const mirrored = pending.symmetryAxis !== 'off'
      ? appendSymmetryMirrorShape(sketch, newestIdx, pending.symmetryAxis)
      : null;
    if (mirrored) {
      sketchLiveRef.current = mirrored.sketch;
      sketchSession.liveShape.current = mirrored.sketch.shape;
      setSketch(mirrored.sketch);
      sketchSession.recordSketchDraft(sketch, mirrored.sketch);
    }
    if (pending.selectNewest) {
      setSelectedSketchShapeIndices(mirrored ? [newestIdx, mirrored.addedIndex] : [newestIdx]);
    }
    if (pending.allowInstantSizing) {
      setInstantSizingShapeIndex(newestIdx);
    } else {
      setInstantSizingShapeIndex(null);
    }
  }, [setSketch, sketch, sketchSession]);

  // Auto-open Right Inspector Dock when entering a Face Sketch so Face Outline / Linked Inset tools are immediately visible.
  const wasFaceSketchRef = useRef(false);
  useEffect(() => {
    const isFaceSketch = Boolean(sketch && (sketch.base || sketch.anchor?.kind === 'face'));
    if (isFaceSketch && !wasFaceSketchRef.current) {
      layout.setDockCollapsed(false);
    }
    wasFaceSketchRef.current = isFaceSketch;
  }, [layout, sketch]);

  // Sync canvasVectorMode + selection immediately when Sweep "Edit Path Sketch" requests auto Path Edit Mode (#151)
  useEffect(() => {
    if (sketch && c.pendingAutoPathEditTarget !== null) {
      setCanvasVectorMode('select');
      setSelectedSketchShapeIndices([c.pendingAutoPathEditTarget]);
    }
  }, [c.pendingAutoPathEditTarget, sketch]);

  // Clear any active `canvasVectorMode` and stale shape selection whenever `sketch.tool`
  // switches to a draw/modify tool (like Line or Trim) so two tools are never active at once (#118, #366, #1369).
  const activeSketchTool = sketch?.tool ?? null;
  const prevActiveSketchToolRef = useRef<typeof activeSketchTool>(activeSketchTool);
  useEffect(() => {
    const toolChanged = prevActiveSketchToolRef.current !== activeSketchTool;
    prevActiveSketchToolRef.current = activeSketchTool;
    if (activeSketchTool && activeSketchTool !== 'select') {
      setInstantSizingShapeIndex(null);
      if (activeSketchTool !== 'dimension') {
        setSelectedSketchShapeIndices([]);
      }
      if (canvasVectorMode !== null && (toolChanged || canvasVectorMode === 'select' || canvasVectorMode === 'scale')) {
        setCanvasVectorMode(null);
      }
    } else if (canvasVectorMode === 'pen' || canvasVectorMode === 'pencil') {
      setSelectedSketchShapeIndices([]);
    }
  }, [activeSketchTool, canvasVectorMode]);

  const handleSketchPrimitiveFinished = useCallback(
    (origin: string, shiftKey: boolean) => {
      const curSketch = sketchLiveRef.current;
      if (!curSketch) return;
      const transition = resolvePostDrawSketchTransition({
        origin,
        tool: curSketch.tool,
        canvasVectorMode,
        shiftKey,
        toolLocked: sketchToolLocked,
      });
      pendingPostDrawRef.current = {
        selectNewest: transition.shouldReturnToSelect,
        allowInstantSizing: transition.allowInstantSizing,
        drawnShape: sketchSession.liveShape.current,
        symmetryAxis: sketchSymmetryAxis,
      };
      if (transition.shouldReturnToSelect) {
        selectSketchTool('select');
        setCanvasVectorMode('select');
      }
    },
    [canvasVectorMode, selectSketchTool, sketchSession.liveShape, sketchSymmetryAxis, sketchToolLocked],
  );

  const handleToggleSketchToolLocked = useCallback(() => {
    setSketchToolLocked(prev => !prev);
  }, []);

  const handleClearInstantSizing = useCallback(() => {
    setInstantSizingShapeIndex(null);
  }, []);

  const [requestedPathEditTarget, setRequestedPathEditTarget] = useState<number | null>(null);
  const handleConsumeAutoPathEdit = useCallback(() => {
    setRequestedPathEditTarget(null);
    c.consumeAutoPathEditTarget();
  }, [c.consumeAutoPathEditTarget]);

  const handleRequestSketchPathEdit = useCallback((index: number) => {
    setInstantSizingShapeIndex(null);
    setSelectedSketchShapeIndices([index]);
    selectSketchTool('select');
    setCanvasVectorMode('select');
    setRequestedPathEditTarget(index);
    window.dispatchEvent(new CustomEvent('barocss:sketch-enter-path-edit', { detail: { index } }));
  }, [selectSketchTool]);

  // Unified memoized 2D sketch analysis (#242):
  // Keyed strictly on geometry/region/constraint fields (NOT sketch.tool / sketch.picked / hover),
  // computing DOF solver + enclosed region detection ONCE and sharing across Health, Diagnostics, and Ribbon DOF.
  const sketchPresent = Boolean(sketch);
  const sketchPlane = sketch?.plane;
  const sketchShape = sketch?.shape ?? null;
  const sketchDone = sketch?.done;
  const sketchActiveOutlineIndex = sketch?.activeOutlineIndex;
  const sketchSelectedRegionIds = sketch?.selectedRegionIds;
  const sketchEditNode = sketch?.editNode;
  const sketchMainIds = sketch?.mainIds;
  const sketchBand = sketch?.band;
  const sketchHideConstruction = sketch?.hideConstruction;
  const sketchGeometricConstraints = sketch ? getSketchGeometricConstraints(sketch) : undefined;
  const sketchAnalysis = useMemo(() => {
    if (!sketchPresent || !sketchPlane) {
      return {
        health: null,
        diagnostics: null,
        ribbonDof: null,
      };
    }
    const baseGeometrySketch: SketchState = {
      plane: sketchPlane,
      tool: 'select',
      shape: sketchShape,
      done: sketchDone,
      activeOutlineIndex: sketchActiveOutlineIndex,
      selectedRegionIds: sketchSelectedRegionIds,
      editNode: sketchEditNode,
      mainIds: sketchMainIds,
      band: sketchBand,
      hideConstruction: sketchHideConstruction,
    };
    const geometrySketch = sketchGeometricConstraints?.length
      ? withSketchGeometricConstraints(baseGeometrySketch, sketchGeometricConstraints)
      : baseGeometrySketch;
    const shapes = getSketchShapes(geometrySketch);
    const dofReport = shapes.length > 0 ? computeSketchDofReport(geometrySketch) : null;
    const eligible = expandSketchShapesForRegions(shapes);
    const regions = eligible.length > 0
      ? detectSketchRegions(eligible).filter(r => Math.abs(r.area) >= MIN_REGION_AREA_MM2)
      : [];
    const shared = { dofReport, regions };
    void t;
    return {
      health: computeSketchHealthSummary(geometrySketch, shared),
      diagnostics: analyzeSketchDiagnostics(geometrySketch, shared),
      ribbonDof: computeRibbonSketchDofSummary(geometrySketch, shared),
    };
  }, [
    sketchPresent,
    sketchPlane,
    sketchShape,
    sketchDone,
    sketchActiveOutlineIndex,
    sketchSelectedRegionIds,
    sketchEditNode,
    sketchMainIds,
    sketchBand,
    sketchHideConstruction,
    sketchGeometricConstraints,
    t,
  ]);
  const sketchHealth = sketchAnalysis.health;
  const sketchDiagnostics = sketchAnalysis.diagnostics;
  const sketchRibbonDof = sketchAnalysis.ribbonDof;
  const [focusedSketchDiagnosticId, setFocusedSketchDiagnosticId] = useState<string | null>(null);
  const focusDiagTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [regionShadeEnabled, setRegionShadeEnabled] = useState<boolean>(() => loadRegionShadeEnabled());
  const [extrudePreview, setExtrudePreview] = useState<InSketchExtrudePreviewState>(() => ({
    open: false,
    depthMm: SKETCH_REGION_SHADE_DEFAULTS.extrudeDepthMm,
    op: SKETCH_REGION_SHADE_DEFAULTS.extrudeOp,
    symmetric: SKETCH_REGION_SHADE_DEFAULTS.extrudeSymmetric,
  }));
  const wasExtrudePreviewActiveRef = useRef(false);

  const handleToggleRegionShade = useCallback(() => {
    setRegionShadeEnabled(prev => {
      const next = !prev;
      saveRegionShadeEnabled(next);
      return next;
    });
  }, []);

  const handleCloseExtrudePreview = useCallback(() => {
    wasExtrudePreviewActiveRef.current = false;
    setExtrudePreview(prev => (prev.open ? { ...prev, open: false } : prev));
    c.clearPreviewBodies();
  }, [c]);

  const handleToggleExtrudePreview = useCallback(() => {
    setExtrudePreview(prev => {
      const nextOpen = !prev.open;
      if (!nextOpen) {
        wasExtrudePreviewActiveRef.current = false;
        c.clearPreviewBodies();
        return { ...prev, open: false };
      }
      const activeSketch = sketchLiveRef.current;
      if (!activeSketch || sketchSession.circleChord.visible || !sketchProfileSummary(activeSketch, null, doc.parameters).readyToExtrude) {
        return prev;
      }
      const defaultOp = activeSketch.base ? 'join' : 'new';
      return { ...prev, open: true, op: prev.op === 'cut' ? 'cut' : defaultOp };
    });
  }, [c, doc.parameters, sketchSession.circleChord.visible]);

  const handleFinishAndExtrude = useCallback(() => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch || sketchSession.circleChord.visible) return;
    if (!sketchProfileSummary(activeSketch, null, doc.parameters).readyToExtrude) return;
    if (sketchHealth) {
      const gate = evaluateUnderConstrainedExtrudeGate(sketchHealth, {
        requireFullyDefined: requireFullyDefinedForExtrude,
        alreadyWarnedThisSession: underConstrainedExtrudeWarnedRef.current,
      });
      if (!gate.allow) {
        setToast({
          title: t('sketch.dof.underDefined', { count: sketchHealth.dof }),
          hint: gate.blockedReasonKey
            ? t(gate.blockedReasonKey, { count: sketchHealth.dof })
            : '',
          detail: '',
        });
        return;
      }
      if (gate.showOneTimeWarning) {
        underConstrainedExtrudeWarnedRef.current = true;
        setToast({
          title: t('sketch.dof.underConstrainedExtrudeWarnTitle', { count: sketchHealth.dof }),
          hint: t('sketch.dof.underConstrainedExtrudeWarnHint'),
          detail: '',
        });
      }
    }
    const extrude = commands.find(item => item.id === 'extrude');
    if (extrude) startTool(extrude);
  }, [doc.parameters, requireFullyDefinedForExtrude, setToast, sketchHealth, sketchSession.circleChord.visible, startTool, t]);
  c.finishAndExtrudeRef.current = handleFinishAndExtrude;

  const handleChangeExtrudePreview = useCallback((patch: Partial<InSketchExtrudePreviewState>) => {
    setExtrudePreview(prev => ({ ...prev, ...patch }));
  }, []);

  const handleApplyExtrudePreview = useCallback(() => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch || !c.canChangeDocument()) return;
    const built = buildInSketchExtrudeDoc(doc, bodies, activeSketch, {
      depthMm: extrudePreview.depthMm,
      op: extrudePreview.op,
      symmetric: extrudePreview.symmetric,
    });
    if (!built.ok) {
      setToast({
        title: t('sketch.extrudePreview.title'),
        hint: built.errorKey ? t(built.errorKey) : built.error,
        detail: '',
      });
      return;
    }
    wasExtrudePreviewActiveRef.current = false;
    c.commit(built.doc);
    setSketch(null);
    setExtrudePreview(prev => ({ ...prev, open: false }));
    c.clearPreviewBodies();
    c.setSelection({ bodies: [], faces: [], edges: [], sketches: [] });
    setToast({
      title: t('sketch.extrudePreview.appliedToast', { depth: extrudePreview.depthMm }),
      hint: t('sketch.extrudePreview.appliedHint'),
      detail: '',
    });
  }, [bodies, c, doc, extrudePreview.depthMm, extrudePreview.op, extrudePreview.symmetric, setSketch, setToast, t]);

  // Auto-close In-Sketch Extrude Preview when leaving 2D Sketch (#240)
  useEffect(() => {
    if (!sketch && extrudePreview.open) {
      wasExtrudePreviewActiveRef.current = false;
      setExtrudePreview(prev => ({ ...prev, open: false }));
      c.clearPreviewBodies();
    }
  }, [c, extrudePreview.open, sketch]);

  // Live semi-transparent 3D WebGPU extrusion preview while In-Sketch Extrude Preview is open (#98, #240)
  useEffect(() => {
    if (!extrudePreview.open || !sketch) {
      if (wasExtrudePreviewActiveRef.current) {
        wasExtrudePreviewActiveRef.current = false;
        c.clearPreviewBodies();
      }
      return;
    }
    wasExtrudePreviewActiveRef.current = true;
    const built = buildInSketchExtrudeDoc(doc, bodies, sketch, {
      depthMm: extrudePreview.depthMm,
      op: extrudePreview.op,
      symmetric: extrudePreview.symmetric,
    });
    if (!built.ok) {
      c.clearPreviewBodies();
      return;
    }
    c.previewTransientDoc(built.doc);
  }, [bodies, c, doc, extrudePreview.depthMm, extrudePreview.op, extrudePreview.open, extrudePreview.symmetric, sketch]);

  useEffect(() => () => {
    if (wasExtrudePreviewActiveRef.current) {
      wasExtrudePreviewActiveRef.current = false;
      c.clearPreviewBodies();
    }
  }, [c]);

  useEffect(() => {
    setFocusedSketchDiagnosticId(null);
  }, [sketch]);

  useEffect(() => () => {
    if (focusDiagTimerRef.current) clearTimeout(focusDiagTimerRef.current);
  }, []);

  const handleToggleRequireFullyDefined = useCallback((enabled: boolean) => {
    setRequireFullyDefinedForExtrude(enabled);
    saveRequireFullyDefinedSetting(enabled);
  }, []);

  const handleFocusSketchHealthTarget = useCallback((item: SketchHealthJumpItem) => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch) return;
    viewport.current?.frameSketch([item.bounds[0][0], item.bounds[0][1]], [item.bounds[1][0], item.bounds[1][1]], activeSketch.plane);
    if (item.pick) {
      setSketch(prev => (prev ? { ...prev, picked: [item.pick!] } : prev));
    }
  }, [setSketch, viewport]);

  const handleFocusSketchDiagnostic = useCallback((issue: SketchDiagnosticIssue) => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch) return;
    viewport.current?.frameSketch(
      [issue.bounds[0][0], issue.bounds[0][1]],
      [issue.bounds[1][0], issue.bounds[1][1]],
      activeSketch.plane,
    );
    setFocusedSketchDiagnosticId(issue.id);
    if (focusDiagTimerRef.current) clearTimeout(focusDiagTimerRef.current);
    focusDiagTimerRef.current = setTimeout(() => {
      focusDiagTimerRef.current = null;
      setFocusedSketchDiagnosticId(null);
    }, 2400);
  }, [viewport]);

  const handleApplySketchDiagnosticRepair = useCallback((repair: SketchDiagnosticRepairAction) => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch) return;
    const res = applySketchDiagnosticRepair(activeSketch, repair);
    if (!res.ok) {
      setToast({ title: t('sketch.diag.sectionTitle'), hint: res.reason, detail: '' });
      return;
    }
    setFocusedSketchDiagnosticId(null);
    updateSketchWithHistory(() => res.next);
    setToast({
      title: t(res.summaryKey as Parameters<typeof t>[0], res.summaryVars),
      hint: t('sketch.diag.undoHint'),
      detail: '',
    });
  }, [setToast, t, updateSketchWithHistory]);

  const handleRemoveConstraintGlyph = useCallback((constraintId: string) => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch) return;
    const removed = removeConstraintGlyphFromSketch(activeSketch, constraintId);
    if (!removed.ok) return;
    updateSketchWithHistory(() => removed.next);
    setToast({ title: 'Constraint removed', hint: removed.removedLabel, detail: '' });
  }, [setToast, updateSketchWithHistory]);

  const handleDeclareInlineParameter = useCallback((name: string, value: number, rawExpr: string | null) => {
    if (!name || !Number.isFinite(value)) return;
    const nextParams = { ...doc.parameters, [name]: value };
    const nextExprs = { ...(doc.parameterExpressions ?? {}) };
    if (rawExpr && rawExpr.trim().length > 0) nextExprs[name] = rawExpr.trim();
    else delete nextExprs[name];
    parameterActions.submit({
      parameters: nextParams,
      ...(Object.keys(nextExprs).length > 0 ? { parameterExpressions: nextExprs } : {}),
      nodes: doc.nodes,
      configurations: doc.configurations,
    });
  }, [doc.configurations, doc.nodes, doc.parameterExpressions, doc.parameters, parameterActions]);

  const sketchElementCount = useMemo(
    () => (sketch ? getSketchShapes(sketch).length + referenceCanvases.canvases.length : 0),
    [referenceCanvases.canvases.length, sketch],
  );

  const sketchLayersProps = useMemo(() => ({
    selectedShapeIndices: selectedSketchShapeIndices,
    hoveredShapeIndex: hoveredSketchShapeIndex,
    onChangeSelectedShapes: setSelectedSketchShapeIndices,
    onHoverShape: setHoveredSketchShapeIndex,
    onRequestPathEdit: handleRequestSketchPathEdit,
    onUpdateSketch: updateSketchWithHistory,
    onSelectSketchTool: (tool: 'select') => {
      selectSketchTool(tool);
      if (dockDocked && layout.dockCollapsed) layout.setDockCollapsed(false);
    },
    onNotify: notifyCanvasVectorNetwork,
  }), [dockDocked, handleRequestSketchPathEdit, hoveredSketchShapeIndex, layout, notifyCanvasVectorNetwork, selectSketchTool, selectedSketchShapeIndices, updateSketchWithHistory]);

  const [parametricProfileDraft, setParametricProfileDraft] = useState<ParametricProfileDraftState | null>(null);
  useEffect(() => {
    if (!sketch) setParametricProfileDraft(null);
  }, [sketch]);

  const handleOpenParametricProfile = useCallback((kind: ParametricSketchProfileKind) => {
    setParametricProfileDraft(createDefaultParametricProfileDraft(kind));
    setDesignPluginTab(null);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [dockDocked, layout]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenProfile = (event: Event) => {
      const kind = (event as CustomEvent<ParametricSketchProfileKind>).detail;
      if (!kind || !sketchLiveRef.current) return;
      handleOpenParametricProfile(kind);
    };
    window.addEventListener(SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT, onOpenProfile);
    return () => window.removeEventListener(SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT, onOpenProfile);
  }, [handleOpenParametricProfile]);

  const handleOpenEditParametricProfile = useCallback((meta: SketchParametricProfileMeta) => {
    setParametricProfileDraft(draftFromParametricProfileMeta(meta));
    setDesignPluginTab(null);
    setDockTab('inspect');
  }, []);

  const handleCancelParametricProfile = useCallback(() => {
    setParametricProfileDraft(null);
  }, []);

  const handleApplyParametricProfile = useCallback((draft: ParametricProfileDraftState) => {
    const activeSketch = sketchLiveRef.current;
    if (!activeSketch) return;
    const parsed = parseParametricProfileDraft(draft);
    if (!parsed.ok) {
      notifyCanvasVectorNetwork(t(parametricProfileKindLabelKey(draft.kind)), parsed.error);
      return;
    }
    if (draft.mode === 'edit' && draft.editingMeta) {
      const replaced = replaceParametricProfileInSketch(activeSketch, draft.editingMeta, parsed.spec);
      if (!replaced.ok) {
        notifyCanvasVectorNetwork(t(parametricProfileKindLabelKey(draft.kind)), replaced.error);
        return;
      }
      updateSketchWithHistory(() => replaced.nextSketch);
      setSelectedSketchShapeIndices([...replaced.replacedIndices]);
      setParametricProfileDraft(null);
      notifyCanvasVectorNetwork(
        t('sketch.parametricProfile.updatedTitle', { kind: t(parametricProfileKindLabelKey(draft.kind)) }),
        t('sketch.parametricProfile.updatedHint', { count: replaced.result.shapes.length }),
      );
      return;
    }
    const inserted = insertParametricProfileIntoSketch(activeSketch, parsed.spec);
    if (!inserted.ok) {
      notifyCanvasVectorNetwork(t(parametricProfileKindLabelKey(draft.kind)), inserted.error);
      return;
    }
    updateSketchWithHistory(() => inserted.nextSketch);
    setSelectedSketchShapeIndices([...inserted.insertedIndices]);
    setParametricProfileDraft(null);
    notifyCanvasVectorNetwork(
      t('sketch.parametricProfile.createdTitle', { kind: t(parametricProfileKindLabelKey(draft.kind)) }),
      t('sketch.parametricProfile.createdHint', { count: inserted.result.shapes.length }),
    );
  }, [notifyCanvasVectorNetwork, t, updateSketchWithHistory]);

  const sketchParametricProfileProp = useMemo(() => ({
    draft: parametricProfileDraft,
    onChangeDraft: setParametricProfileDraft,
    onOpenEdit: handleOpenEditParametricProfile,
    onApply: handleApplyParametricProfile,
    onCancel: handleCancelParametricProfile,
  }), [handleApplyParametricProfile, handleCancelParametricProfile, handleOpenEditParametricProfile, parametricProfileDraft]);

  const canvasVectorNetworkProps = useMemo(() => ({
    activeMode: canvasVectorMode,
    snapStep,
    symmetryAxis: sketchSymmetryAxis,
    selectedShapeIndices: selectedSketchShapeIndices,
    hoveredShapeIndex: hoveredSketchShapeIndex,
    onChangeSelectedShapes: setSelectedSketchShapeIndices,
    onChangeMode: setCanvasVectorMode,
    onChangeSymmetryAxis: setSketchSymmetryAxis,
    onTriggerTraceImage: triggerSketchTraceImage,
    onOpenParametricProfile: handleOpenParametricProfile,
    onSelectSketchTool: selectSketchTool,
    onToggleConstruction: toggleSketchConstruction,
    onClearProfile: handleClearSketchProfile,
    onCycleSnapStep: cycleSnapStep,
    onUpdateSketch: updateSketchWithHistory,
    onCommitSketchHistory: commitSketchHistory,
    onNotify: notifyCanvasVectorNetwork,
    toolLocked: sketchToolLocked,
    onToggleToolLocked: handleToggleSketchToolLocked,
    centerRectangleMode: sketchCenterRectangleMode,
    onChangeCenterRectangleMode: setSketchCenterRectangleMode,
    instantSizingIndex: instantSizingShapeIndex,
    onClearInstantSizing: handleClearInstantSizing,
    autoPathEditTarget: requestedPathEditTarget ?? c.pendingAutoPathEditTarget,
    onConsumeAutoPathEdit: handleConsumeAutoPathEdit,
    onPrimitiveFinished: handleSketchPrimitiveFinished,
    diagnostics: sketchDiagnostics,
    focusedDiagnosticId: focusedSketchDiagnosticId,
    onApplyDiagnosticRepair: handleApplySketchDiagnosticRepair,
    regionShadeEnabled,
    onToggleRegionShade: handleToggleRegionShade,
    extrudePreview,
    onToggleExtrudePreview: handleToggleExtrudePreview,
    onFinishSketch: sketchSession.finishSketch,
    onFinishAndExtrude: handleFinishAndExtrude,
    onChangeExtrudePreview: handleChangeExtrudePreview,
    onApplyExtrudePreview: handleApplyExtrudePreview,
    onCloseExtrudePreview: handleCloseExtrudePreview,
    onDeclareParameter: handleDeclareInlineParameter,
    fileName,
  }), [c.pendingAutoPathEditTarget, canvasVectorMode, commitSketchHistory, cycleSnapStep, extrudePreview, fileName, focusedSketchDiagnosticId, handleApplyExtrudePreview, handleApplySketchDiagnosticRepair, handleChangeExtrudePreview, handleCloseExtrudePreview, handleConsumeAutoPathEdit, handleDeclareInlineParameter, handleFinishAndExtrude, handleOpenParametricProfile, handleToggleExtrudePreview, handleToggleRegionShade, hoveredSketchShapeIndex, regionShadeEnabled, requestedPathEditTarget, selectedSketchShapeIndices, handleClearInstantSizing, handleClearSketchProfile, handleSketchPrimitiveFinished, handleToggleSketchToolLocked, instantSizingShapeIndex, notifyCanvasVectorNetwork, selectSketchTool, sketchCenterRectangleMode, sketchDiagnostics, sketchSession.finishSketch, sketchSymmetryAxis, sketchToolLocked, snapStep, toggleSketchConstruction, triggerSketchTraceImage, updateSketchWithHistory]);

  const {
    quadViewportProp,
    reviewPins,
    handleChangeReviewPins,
    handleJumpToPinCamera,
    handleSelectViewportReviewPin,
  } = useAppQuadAndReviewPins({
    fileName,
    sketchActive: Boolean(sketch),
    drawingActive: Boolean(drawing),
    renderingActive: Boolean(rendering),
    bodiesCount: bodies.length,
    viewport,
    setToast,
  });

  const boundsBox = useMemo(() => {
    if (!fresh || !showBox) return null;
    const shown = selBodies.length
      ? selBodies.map(sb => viewportBodies.find(vb => vb.key === sb.key) ?? sb)
      : viewportBodies;
    const box = shown.length ? boundsOf(shown) : null;
    return box ? { ...box, label: [0, 1, 2].map(k => fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100)).join(' × ') } : null;
  }, [fresh, showBox, selBodies, viewportBodies]);
  const meshBodyKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const b of viewportBodies) {
      if (isMeshFacetedBody(doc, b)) keys.add(b.key);
    }
    return keys;
  }, [doc, viewportBodies]);
  const { displayedProfiles, sketchTransformGizmo } = useAppSketchTransformGizmo({
    active: Boolean(active),
    sketch,
    gizmo,
    routeGizmo,
    cageInputActive,
    rendering,
    drawing,
    editNode,
    selection: c.selection,
    doc,
    shownDoc,
    profiles,
    canChangeDocument: c.canChangeDocument,
    commit,
  });

  const activeBuildPreview = buildMode ? buildPreviewOverride : null;
  const handleBuildPreviewStreamingDoc = useCallback(
    (previewDoc: StudioDoc | null) => {
      const seq = ++buildPreviewSeqRef.current;
      if (!previewDoc) {
        if (!buildCommitHandoffDocRef.current && !pendingBuildCommitDocRef.current) {
          setBuildPreviewOverride(null);
        }
        return;
      }
      buildCommitHandoffDocRef.current = null;
      void engine
        .preview(previewDoc, revision.current++)
        .then(reply => {
          if (buildPreviewSeqRef.current !== seq || !reply?.ok) return;
          setBuildPreviewOverride({ doc: previewDoc, bodies: reply.bodies });
        })
        .catch(() => {});
    },
    [engine, revision],
  );
  useEffect(() => {
    if (!buildMode) {
      buildCommitHandoffDocRef.current = null;
      pendingBuildCommitDocRef.current = null;
      if (buildPreviewOverride !== null) setBuildPreviewOverride(null);
      return;
    }
    if (buildCommitHandoffDocRef.current && evaluated === buildCommitHandoffDocRef.current) {
      buildCommitHandoffDocRef.current = null;
      setBuildPreviewOverride(null);
    }
  }, [buildMode, buildPreviewOverride, evaluated]);

  useEffect(() => {
    if (!buildMode || busy || !pendingBuildCommitDocRef.current) return;
    const queued = pendingBuildCommitDocRef.current;
    pendingBuildCommitDocRef.current = null;
    buildCommitHandoffDocRef.current = buildPreviewOverride ? queued : null;
    commit(queued);
  }, [buildMode, buildPreviewOverride, busy, commit]);

  const effectiveViewportBodies = useMemo(() => {
    const base = activeBuildPreview ? activeBuildPreview.bodies : viewportBodies;
    if (!buildMode || !buildFlexPipeBodies || buildFlexPipeBodies.size === 0) return base;
    return base.map((b, i) => buildFlexPipeBodies.get(i) ?? b);
  }, [activeBuildPreview, buildFlexPipeBodies, buildMode, viewportBodies]);
  const buildPreviewAppearance = useMemo(() => {
    if (!activeBuildPreview) return null;
    const pDoc = activeBuildPreview.doc;
    const pBodies = activeBuildPreview.bodies;
    const colors = new Map<number, [number, number, number]>();
    const materials = new Map<number, string>();
    const lookKeys = new Map<number, string>();
    pBodies.forEach((b, i) => {
      const look = lookOf(pDoc, b);
      if (look.color) colors.set(i, rgbOf(look.color));
      if (look.material) materials.set(i, look.material);
      const chain = lookKeyChain(pDoc.nodes, b);
      const matched = chain.find(k => Boolean(pDoc.render?.appearances?.[k]));
      lookKeys.set(i, matched ?? chain[0]!);
    });
    return { colors, materials, lookKeys };
  }, [activeBuildPreview]);

  const buildBodyFilter = useMemo(
    () =>
      buildMode && (buildHiddenBodyKeys.size > 0 || buildIsolatedBodyKeys.size > 0)
        ? resolveViewportBodyFilterIndices(effectiveViewportBodies, buildHiddenBodyKeys, buildIsolatedBodyKeys)
        : null,
    [buildMode, effectiveViewportBodies, buildHiddenBodyKeys, buildIsolatedBodyKeys],
  );
  const effectiveViewportHiddenBodies = useMemo(
    () =>
      buildBodyFilter && buildBodyFilter.hiddenIndices.size > 0
        ? new Set<number>([...hiddenBodies, ...buildBodyFilter.hiddenIndices])
        : hiddenBodies,
    [buildBodyFilter, hiddenBodies],
  );
  const effectiveViewportIsolatedBodies =
    buildBodyFilter?.isolatedIndices
    ?? (displayScopeReason || stepsDisp?.opaque ? undefined : isolatedBodies);

  const viewportElement = (
    <ViewportErrorBoundary>
      <SceneViewport
      theme={c.theme}
      inspectionTransaction={inspection.transaction}
      onInspectionCamera={inspection.observeCamera}
      onUserCameraInteract={onStepCameraInteract}
      reverseWheelZoom={modelWheelZoom?.enabled}
      navigationPreferences={navigationPreferences.preferences}
      mouseGesturePreferences={mouseGesturePreferences.preferences}
      onInvokeGestureCommand={invokeGestureCommand}
      gestureSlotAvailability={gestureSlotAvailability}
      gestureLastCommandLabel={lastRepeatableTarget?.label ?? null}
      spacePan={spacePanProps}
      spacePanActive={spacePanActive}
      ref={viewport}
      onProjectionChange={setOrtho}
      onRecoveryNotice={handleRecoveryNotice}
      poses={scenePoses}
      liveSection={sectionLiveView}
      display={viewDisplay.viewport}
      units={doc.drawing?.units}
      meshBodyKeys={meshBodyKeys}
      onBackend={setViewBackend}
      modelUnavailable={modelUnavailable}
      bodies={effectiveViewportBodies}
      bodyNames={c.bodyNames}
      dragSelectMode={c.dragSelectMode}
      modelSelection={modelSelection}
      hoverBodyStore={hoverBodyStore}
      assembleMateConnectors={workspace === 'Assemble'}
      ghost={viewportGhost}
      docGhostBodies={docGhostBodies}
      bodyOpacities={bodyOpacities}
      sketch={sketch}
      sketchParameters={doc.parameters}
      quickDrawActive={Boolean(c.quickDraw.session)}
      sketchStabilityTone={sketchHealth?.tone}
      onRemoveConstraintGlyph={handleRemoveConstraintGlyph}
      onAutoSnapSketchPlane={plane => {
        setSketch(prev => {
          if (!canAutoSnapSketchFacePlane(prev)) return prev;
          return { ...prev!, plane };
        });
      }}
      canvasVectorNetwork={canvasVectorNetworkProps}
      quadViewport={quadViewportProp}
      reviewPins={reviewPins}
      onSelectReviewPin={handleSelectViewportReviewPin}
      tnpGhostTargets={c.tnpReview.ghostTargets}
      onRebindTnpGhost={c.tnpReview.rebindGhost}
      curvatureComb={directCurvature.overlay ?? edgeInspection.comb}
      constructionPlanes={constructionPlanes}
      onPickConstructionPlane={c.pickConstructionPlane}
      onDoubleClickConstructionPlane={c.doubleClickConstructionPlane}
      continuityLocation={edgeInspection.location}
      errorDiagnostic={featureDiagnostic.viewportDiagnostic}
      errorDiagnosticActions={featureDiagnostic.viewportActions}
      meshDefectMarkers={meshDefectMarkers}
      filletEndpoints={displayedFilletEndpoints}
      filletPickedEdgeHighlight={filletPickedEdgeHighlight}
      filletBottleneckHighlight={filletBottleneckHighlight}
      constraintInspection={constraintInspection}
      regions={regions}
      threads={threads}
      profiles={active && !shouldKeepProfilesVisibleForActiveCommand(active.cmd.id) ? EMPTY_PROFILES : displayedProfiles}
      modelDims={active ? EMPTY_MODEL_DIMS : modelDims}
      modelDimEdit={editingModelDim}
      modelDimParams={effectiveParameters}
      modelDimDoc={shownDoc}
      onOpenModelDim={openModelDim}
      onCommitModelDim={commitModelDim}
      onCancelModelDim={cancelModelDim}
      gizmo={cageInputActive ? cageEd.gizmo : manualExplodeGizmo ?? routeGizmo ?? gizmo ?? sketchTransformGizmo ?? (distanceMatePreview && ghost?.after && placedPreviewEnabled ? null : instGizmo) ?? poleEditor.gizmo ?? robotIkGizmo}
      cage={cageInputActive ? cageEd.overlay : null}
      onPickCage={cageInputActive ? cageEd.onPick : undefined}
      onPickCageMany={cageInputActive ? cageEd.onPickMany : undefined}
      tool={referenceCanvases.tool ?? skel.tool}
      canvases={referenceCanvases.viewportCanvases}
      tracePreview={referenceCanvases.tracePreview}
      onDropFiles={c.handleViewportDropFiles}
      skeletonBounds={skeletonBounds}
      handles={sectionDrag.length ? sectionDrag : handles}
      instancePreview={instancePreview}
      contactStopFeedback={contactStop.feedback}
      interferenceHighlights={interferenceHighlights}
      contactLinks={robotMotion.contactShown && robotMotion.motionContact ? robotMotion.motionContact.links : undefined}
      connectionHighlights={connectionHighlights}
      stepConnectionOverlay={stepConnectionOverlay}
      render={rendering || (buildMode && !printEnabled) ? (activeBuildPreview?.doc.render ?? render) : null}
      analysis={rendering ? null : viewAnalysis}
      curvatureProbe={analysis === 'curvature' ? hoverCurvatureProbe : null}
      onCurvatureProbe={setHoverCurvatureProbe}
      printDisplay={printDisplay}
      printActive={printEnabled && !printReason}
      camDisplay={camDisplay}
      camActive={camEnabled && !camReason}
      pcbDrawings={pcbDrawings}
      pcbFitLabels={pcbFitLabels}
      annotations={pmiItems}
      annotationSelected={pmiSelected}
      onPickAnnotation={pickAnnotation}
      direct={viewportDirect}
      directSelection={directSel}
      poles={poleEditor.poles}
      cloud={benchCloud ?? workspaceCloud}
      underlays={viewportUnderlays}
      pickedPole={poleEditor.controls.selected}
      onPickPole={poleEditor.pick}
      offsets={animatedOffsets}
      transforms={
        dragTransforms
        ?? (buildMateTransforms && c.dynamicsTransforms
          ? new Map<number, Float64Array>([...c.dynamicsTransforms, ...buildMateTransforms])
          : (buildMateTransforms ?? c.dynamicsTransforms))
      }
      instances={viewportInstances}
      meshAssembly={meshAssembly.batches}
      clearance={clearanceDisplay}
      isolatedInstances={displayScopeReason ? undefined : stepsDisp?.opaque ?? isolatedInstances}
      isolatedBodies={effectiveViewportIsolatedBodies}
      isolationContextMode={stepsDisp?.opaque ? 'ghost' : isolationContextMode}
      peekTargetStore={peekHitStore}
      peekHiddenActive={peekHiddenActive}
      hiddenCursorInstances={hiddenCursorInstances}
      onPeekHiddenHover={setPeekHit}
      onRestorePeekedHidden={restoreHiddenTarget}
      clip={sectionClip}
      sectionVertexPicking={sectionVertex.controls.active ? viewportSelection.sectionCornerMeshes : undefined}
      sectionHatch={sectionHatchLines}
      scalarMaps={scalarMaps}
      feaBoundaryStudy={workspace === 'Simulate' && c.simulationMode === 'fea' && c.advancedStudy === 'static' && !rendering && !drawing && !sketch ? (doc.simulation ?? null) : null}
      onHoverScalar={mapHoverOwner ? setMapHover : undefined}
      mould={mouldShown}
      isoclines={isoclines}
      proposal={ghost ? proposalOverlay : (compareOverlay ?? dragOverlay ?? editChangeDiff.overlay)}
      placing={!!active?.placing && active.cmd.id !== 'place-on-face'}
      placeSkip={placeSkip}
      onSpot={onSpot}
      placeOnFace={placeOnFace.viewport}
      directInstanceDrag={c.directInstanceDrag}
      placeOnFaceIndicator={placeOnFace.indicator}
      bodyColors={buildPreviewAppearance ? buildPreviewAppearance.colors : bodyColors}
      bodyMaterials={buildPreviewAppearance ? buildPreviewAppearance.materials : bodyMaterials}
      bodyLookKeys={buildPreviewAppearance ? buildPreviewAppearance.lookKeys : bodyLookKeys}
      faceColors={faceColors}
      hiddenBodies={effectiveViewportHiddenBodies}
      snapStep={snapStep}
      sketchAlignmentGuides={sketchSession.sketchAlignmentGuides.enabled}
      sketchActions={sketchSession.sketchViewportActions}
      sketchSnaps={sketchSnaps}
      onCursor={onCursor}
      boundsBox={boundsBox}
      centreOfMass={measurementReadouts.centreOfMass}
      measureActive={measurementReadouts.hasActiveMeasurement}
      measureLine={
        measurementReadouts.measurementLine
        ?? (previewMode === 'clearance'
          ? computeClearancePairGuideLine(clearanceDisplay, selectedClearancePairKey)
          : null)
      }
      measureOverlay={measurementReadouts.measureOverlay}
      onDriveMeasureDistance={measurementReadouts.driveMeasureDistance}
      pinnedMeasureDimensions={measurementReadouts.pinnedMeasureDimensions}
      activeMeasurePinId={measurementReadouts.activeMeasurePinId}
      canPinActiveMeasure={measurementReadouts.canPinActiveMeasure}
      onPinActiveMeasure={measurementReadouts.pinActiveMeasureDimension}
      onPinActiveMeasureWithOffset={measurementReadouts.pinActiveMeasureWithOffset}
      onPreviewDirect3dPullOut={measurementReadouts.previewDirect3dPullOut}
      onCommitDirect3dPullOut={measurementReadouts.commitDirect3dPullOut}
      onUpdatePinnedMeasureOffset={measurementReadouts.updatePinnedMeasureOffsetById}
      onRemovePinnedMeasure={measurementReadouts.removePinnedMeasureById}
      onInspectPinnedMeasure={measurementReadouts.inspectPinnedMeasureById}
      onDrivePinnedMeasure={measurementReadouts.drivePinnedMeasureDistance}
      />
    </ViewportErrorBoundary>
  );

  useAppEmbedBridge({
    embed: embedConfig.embed,
    renderer: embedConfig.renderer,
    quickFitPreset,
    doc,
    bodies,
    fresh,
    modelUnavailable,
    viewport,
    handleQuickParameterChange,
    selectQuickFitPreset,
  });

  const proposalsForceChatSlot = openProposals > 0 || (decidedProposals > 0 && decidedShown);
  const hudInInspector = Boolean(active) && !dockHidden && !stepAsk && !routePanelOpen && !proposalsForceChatSlot;

  const showCompactPreview = shouldShowCompactPreview(workspace, {
    hasActiveCommand: hudInInspector,
    stepAsk: !!stepAsk,
    routePanelOpen,
    sketching: !!sketch,
  });

  const [dockTab, setDockTab] = useState<'inspect' | 'display' | 'labs'>('inspect');
  // Auto-open and switch right dock to Properties whenever a history feature editor is opened (#448, #1703).
  useEffect(() => {
    if (editNode === null) return;
    setDesignPluginTab(null);
    setTpmsLatticePanelOpen(false);
    setCarvePanelOpen(false);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [editNode, dockDocked, layout]);
  const [agentMcpSetupOpen, setAgentMcpSetupOpen] = useState(false);
  const openAgentMcpSetup = useCallback(() => setAgentMcpSetupOpen(true), []);
  const [deepLinkPluginId, setDeepLinkPluginId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? parseInstallPluginQueryParam(window.location.search) : null,
  );
  const [devPluginQuery, setDevPluginQuery] = useState(() =>
    typeof window !== 'undefined' ? parseDevPluginQueryParam(window.location.search) : null,
  );
  const [pluginsOpen, setPluginsOpen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? parseInstallPluginQueryParam(window.location.search) !== null || parseDevPluginQueryParam(window.location.search) !== null
      : false,
  );
  const consumeDeepLinkPlugin = useCallback(() => {
    setDeepLinkPluginId(null);
    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      if (nextUrl.searchParams.has('installPlugin')) {
        nextUrl.searchParams.delete('installPlugin');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      }
    }
  }, []);
  const consumeDevPlugin = useCallback(() => {
    setDevPluginQuery(null);
    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      if (nextUrl.searchParams.has('devPlugin')) {
        nextUrl.searchParams.delete('devPlugin');
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      }
    }
  }, []);
  const [requestedLab, setRequestedLab] = useState<{ readonly id: VerificationLabId; readonly seq: number } | null>(null);
  const openVerificationLabs = useCallback((labId?: VerificationLabId | unknown) => {
    c.setShowDeveloperLabs(true);
    if (workspace !== 'Design') {
      requestWorkspace('Design');
    }
    layout.setDockCollapsed(false);
    if (!dockDocked) {
      layout.setDockSheet(true);
    }
    setDockTab('labs');
    setPluginsOpen(false);
    setPalette(false);
    if (typeof labId === 'string' && labId.length > 0) {
      setRequestedLab(prev => ({ id: labId as VerificationLabId, seq: (prev?.seq ?? 0) + 1 }));
    }
    void import('./plugins/studioPluginHostV3').then(({ getStudioPluginChannels, setStudioPluginChannels }) => {
      const current = getStudioPluginChannels();
      if (!current.includes('lab')) {
        setStudioPluginChannels([...current, 'lab']);
      }
    });
  }, [c, dockDocked, layout, requestWorkspace, setPalette, workspace]);

  useEffect(() => {
    const onWorkspaceLabCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail) return;
      if (detail.subAction === 'labs-ecad-harness') {
        openVerificationLabs('ecad-mcad-harness');
      } else if (detail.subAction === 'labs-robotics') {
        openVerificationLabs('robotics-urdf-ik');
      } else if (detail.subAction === 'ecad-auto-enclosure') {
        // Focus the Inspector tab so the user immediately sees the editable Auto-Enclosure parameter panel (#1718),
        // and blur any stale focused element from the unmounting Labs drawer so immediate Ctrl+Z works cleanly (#1742).
        if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setDesignPluginTab(null);
        setDockTab('inspect');
        if (!dockDocked) layout.setDockCollapsed(false);
      }
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceLabCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceLabCmd);
  }, [openVerificationLabs]);
  const prevPreviewMode = useRef(previewMode);
  useEffect(() => {
    if (prevPreviewMode.current === 'none' && previewMode !== 'none' && showCompactPreview) {
      if (workspace === 'Assemble' && previewMode === 'clearance') {
        setDockTab('inspect');
      } else {
        setDockTab('display');
      }
    }
    prevPreviewMode.current = previewMode;
  }, [previewMode, showCompactPreview, workspace]);

  const dismissExclusiveInspectors = useCallback((opts?: { keepSelection?: boolean }) => {
    c.interference.close();
    setCarvePanelOpen(false);
    setDesignPluginTab(null);
    setLibraryOpen(false);
    setBomOpen(false);
    setRebuildOpen(false);
    setVariantsOpen(false);
    c.setMeasure(null);
    c.setCutDraft(null);
    if (c.assembly.draft) c.assembly.cancel();
    if (c.stepsShown) c.stepsPanel.onClose();
    if (previewMode === 'clearance') choosePreview('none');
    if (!opts?.keepSelection && instanceSel.length > 0) c.setInstanceSel([]);
    if (chat && !proposalsForceChatSlot) setChat(false);
    setToast(null);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [c, chat, choosePreview, dockDocked, instanceSel.length, layout, previewMode, proposalsForceChatSlot, setBomOpen, setChat, setLibraryOpen, setRebuildOpen, setToast, setVariantsOpen]);

  useDesktopNativeIntegration({
    openFile: async file => { await open(file); },
    newPart: () => { documentEntry.newPart(); },
    save: async () => { await save(); },
    saveAs: saveShared,
    exportStep: exportStepFile,
    exportStl: askStlExport,
    undo: () => {
      if (!historyControls.undo.disabled) historyControls.replay(false);
    },
    redo: () => {
      if (!historyControls.redo.disabled) historyControls.replay(true);
    },
    fitView: () => viewport.current?.fit(),
    openCommandPalette: () => setPalette(true),
    toggleInspector: () => {
      if (dockHidden) return;
      if (dockDocked) {
        if (!layout.dockCollapsed) {
          cancelLocalCandidateReview();
          cancelNativeReview();
        }
        layout.setDockCollapsed(v => !v);
      } else {
        if (layout.dockSheet) {
          cancelLocalCandidateReview();
          cancelNativeReview();
        }
        layout.setDockSheet(v => !v);
      }
    },
    toggleChat: () => {
      setChat(open => {
        const next = !open;
        if (next) layout.setDockSheet(false);
        return next;
      });
    },
    openPlugins: () => setPluginsOpen(true),
    openMcpSetup: openAgentMcpSetup,
    documentDirty: { dirty: dirty || Boolean(inPlace), fileName },
    onError: message => setToast({ title: 'Desktop action failed', hint: message, detail: '' }),
  });

  const hasDedicatedInspectorSurface =
    hudInInspector ||
    !!stepAsk ||
    routePanelOpen ||
    !!sketch ||
    bomOpen ||
    rebuildOpen ||
    variantsOpen ||
    libraryOpen ||
    c.stepsShown ||
    !!c.cutDraft ||
    !!c.assembly.draft ||
    (workspace === 'Assemble' && previewMode === 'clearance') ||
    (workspace === 'Assemble' && c.activeDomainPacks.has('robotics')) ||
    !!c.nestedPartPanel ||
    !!c.insetReview ||
    !!c.midpointReview ||
    c.measurementReadouts.hasActiveMeasurement ||
    Boolean(c.measure) ||
    !!c.bridge.shown ||
    !!c.directFill.shown ||
    (c.directSel.length > 0 && !!doc.direct) ||
    !!(c.interference.result && fresh);
  const prevDedicatedSurfaceRef = useRef(hasDedicatedInspectorSurface);
  useEffect(() => {
    if (prevDedicatedSurfaceRef.current && !hasDedicatedInspectorSurface && dockTab === 'display' && !inspectRailMode && !analysis) {
      setDockTab('inspect');
    }
    prevDedicatedSurfaceRef.current = hasDedicatedInspectorSurface;
  }, [analysis, dockTab, hasDedicatedInspectorSurface, inspectRailMode]);

  const developerMode = c.showDeveloperLabs || c.activeDomainPacks.has('developer');
  const hasInspectorSelection =
    c.selection.faces.length > 0
    || c.selection.edges.length > 0
    || c.selection.bodies.length > 0
    || (c.selection.sketches?.length ?? 0) > 0
    || (c.selection.vertices?.length ?? 0) > 0
    || instanceSel.length > 0
    || directSel.length > 0;
  // Auto-switch right drawer to the Analysis & Notes ('display') tab and expand it whenever a
  // Kernel Design Plugin (Mold Split / Convergent / V-Carve) is opened from the ribbon (#1404).
  const prevDesignPluginTabRef = useRef<DesignPluginTab | null>(null);
  useEffect(() => {
    const prev = prevDesignPluginTabRef.current;
    prevDesignPluginTabRef.current = designPluginTab;
    if (designPluginTab === null || designPluginTab === prev) return;
    c.interference.close();
    setCarvePanelOpen(false);
    setTpmsLatticePanelOpen(false);
    setLibraryOpen(false);
    setBomOpen(false);
    setRebuildOpen(false);
    setVariantsOpen(false);
    c.setMeasure(null);
    c.setCutDraft(null);
    if (chat && !proposalsForceChatSlot) setChat(false);
    setDockTab('display');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [c, chat, designPluginTab, dockDocked, layout, proposalsForceChatSlot, setBomOpen, setChat, setLibraryOpen, setRebuildOpen, setVariantsOpen]);

  const hasBlockingInspectorTask =
    Boolean(active) || Boolean(sketch) || editNode !== null || stepAsk || routePanelOpen || carvePanelOpen || tpmsLatticePanelOpen || designPluginTab !== null || hasDedicatedInspectorSurface;
  const activeCommandOrCut =
    hudInInspector
    || Boolean(c.cutDraft)
    || editNode !== null
    || c.measurementReadouts.hasActiveMeasurement
    || Boolean(c.measure)
    || Boolean(c.interference.result && fresh);
  const activeInspectorTask = activeCommandOrCut || Boolean(sketch) || stepAsk || routePanelOpen || carvePanelOpen || tpmsLatticePanelOpen || hasDedicatedInspectorSurface;
  const prevActiveCommandOrCutRef = useRef(false);
  useEffect(() => {
    const wasActive = prevActiveCommandOrCutRef.current;
    prevActiveCommandOrCutRef.current = activeInspectorTask;
    if (!activeInspectorTask || wasActive) return;
    if (chat && !proposalsForceChatSlot) {
      setChat(false);
    }
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [activeInspectorTask, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);
  // Guarantee Measure always opens the Inspect dock tab & dedicated MeasurementInspector panel
  // even if another inspector task was already active before entering Measure (#1973).
  const prevMeasureActiveRef = useRef(false);
  useEffect(() => {
    const activeNow = Boolean(c.measurementReadouts.hasActiveMeasurement || c.measure);
    const wasActive = prevMeasureActiveRef.current;
    prevMeasureActiveRef.current = activeNow;
    if (!activeNow || wasActive) return;
    if (chat && !proposalsForceChatSlot) setChat(false);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [c.measurementReadouts.hasActiveMeasurement, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);
  // #1488: Opening any feature editor from the bottom timeline or browser must switch back to Inspect,
  // dismiss Labs / Design Plugin drawers, and uncollapse the right dock so NodeEditor is immediately visible.
  // Only react on editNode transitions so clicking AI Copilot while a feature editor is open never gets immediately reverted.
  const prevEditNodeRef = useRef<number | null>(null);
  useEffect(() => {
    const prevEditNode = prevEditNodeRef.current;
    prevEditNodeRef.current = editNode;
    if (editNode === null || editNode === prevEditNode) return;
    if (chat && !proposalsForceChatSlot) {
      setChat(false);
    }
    setDesignPluginTab(null);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [editNode, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);
  // #1480, #1528, #1891: Ensure Emboss, Thread & Frame right inspector panels open/expand automatically
  // when launching the command or picking a target face/path so presets & guidance are visible immediately.
  const inspectorAutoOpenCmdId =
    active?.cmd.id === 'surface-emboss'
    || active?.cmd.id === 'face-thread'
    || active?.cmd.id === 'frame'
    || active?.cmd.id === 'frame-member'
      ? active.cmd.id
      : null;
  const inspectorAutoOpenFaceCount = inspectorAutoOpenCmdId
    ? active!.ctx.selection.faces.length
    : -1;
  const inspectorAutoOpenKey = inspectorAutoOpenCmdId
    ? `${inspectorAutoOpenCmdId}:${inspectorAutoOpenFaceCount}`
    : null;
  const prevInspectorAutoOpenKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prevKey = prevInspectorAutoOpenKeyRef.current;
    prevInspectorAutoOpenKeyRef.current = inspectorAutoOpenKey;
    if (!inspectorAutoOpenKey || inspectorAutoOpenKey === prevKey) return;
    if (chat && !proposalsForceChatSlot) {
      setChat(false);
    }
    setDesignPluginTab(null);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [inspectorAutoOpenKey, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);
  const prevActiveCmdKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const nextCmdKey = active ? active.cmd.id : null;
    const prevCmdKey = prevActiveCmdKeyRef.current;
    prevActiveCmdKeyRef.current = nextCmdKey;
    // #2014: Launching any command (e.g. `gear` via Ctrl+K) must always expand a collapsed right
    // inspector dock and switch back to Inspect, even when another inspector task was previously active
    // or AI chat / Display tab was open.
    if (!nextCmdKey || nextCmdKey === prevCmdKey) return;
    if (chat && !proposalsForceChatSlot) {
      setChat(false);
    }
    setDesignPluginTab(null);
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [active, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);
  const prevRestoredAnalysisRef = useRef<typeof analysis>(null);
  useEffect(() => {
    const prev = prevRestoredAnalysisRef.current;
    prevRestoredAnalysisRef.current = analysis;
    // #2015: When surface analysis (e.g. Zebra) is restored across a seamless update reload,
    // switch the right dock to Display so inspection controls stay visible immediately.
    if (analysis && !prev && !hasBlockingInspectorTask) {
      setDockTab('display');
    }
  }, [analysis, hasBlockingInspectorTask]);
  const prevStepAskRef = useRef(false);
  useEffect(() => {
    const isOpen = Boolean(stepAsk);
    const wasOpen = prevStepAskRef.current;
    prevStepAskRef.current = isOpen;
    if (!isOpen || wasOpen) return;
    if (chat && !proposalsForceChatSlot) {
      setChat(false);
    }
    setDockTab('inspect');
    layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
  }, [stepAsk, chat, dockDocked, layout, proposalsForceChatSlot, setChat]);

  const prevSelectionActiveRef = useRef<boolean | null>(null);
  const prevBlockingTaskRef = useRef<boolean>(hasBlockingInspectorTask);
  const hasDocumentContent = bodies.length > 0 || (doc.instances?.length ?? 0) > 0;
  useEffect(() => {
    const prev = prevSelectionActiveRef.current;
    const wasBlocking = prevBlockingTaskRef.current;
    prevSelectionActiveRef.current = hasInspectorSelection;
    prevBlockingTaskRef.current = hasBlockingInspectorTask;
    if (workspace !== 'Design' || hasBlockingInspectorTask || dockTab !== 'inspect' || Boolean(analysis)) return;
    if (!hasInspectorSelection && !hasDocumentContent && (prev === null || prev === true || wasBlocking)) {
      layout.setDockCollapsed(true);
      if (!dockDocked) layout.setDockSheet(false);
    } else if ((hasInspectorSelection || hasDocumentContent) && prev === null) {
      layout.setDockCollapsed(false);
    } else if (hasInspectorSelection && prev === false) {
      layout.setDockCollapsed(false);
    }
  }, [analysis, hasInspectorSelection, hasBlockingInspectorTask, hasDocumentContent, workspace, dockTab, dockDocked, layout]);

  if (quickFitMode) {
    return (
      <>
        <Suspense fallback={null}>
          <QuickFitModeView
            fileName={fileName}
            doc={doc}
            bodies={bodies}
            fresh={fresh}
            busy={busy}
            preset={quickFitPreset}
            viewport={viewportElement}
            embed={embedConfig.embed}
            embedChrome={embedConfig.chrome}
            onSelectPreset={id => selectQuickFitPreset(id)}
            onChangeParameter={handleQuickParameterChange}
            onApplyConfiguration={name => {
              const values = doc.configurations?.[name];
              if (values) parameterActions.submit({ parameters: { ...doc.parameters, ...values }, nodes: doc.nodes, configurations: doc.configurations });
            }}
            onReset={resetQuickFit}
            onCopyShareLink={copyQuickFitShareLink}
            onExportStep={() => void exportStepFile()}
            onExportStl={askStlExport}
            onExportThreeMf={() => void exportThreeMf()}
            onExportBcad={saveShared}
            onAskAi={prompt => { exitQuickFit(); setChat(true); setChatOutbox({ id: Date.now(), text: prompt }); }}
            onExitQuickFit={exitQuickFit}
          />
          {(modelExports.stlAsk || modelExports.dxfAsk) && (
            <Suspense fallback={null}>
              <ModelExportDialogs controller={modelExports} />
            </Suspense>
          )}
        </Suspense>
        <ViewportNoticeSlot>
          <StudioNoticeStack
            recovery={null}
            notice={toast}
            restoreRecovery={recoveryActions.restore}
            discardRecovery={recoveryActions.discard}
            dismissNotice={workerFailure ? undefined : () => setToast(null)}
          >{null}</StudioNoticeStack>
        </ViewportNoticeSlot>
      </>
    );
  }

  const hud = active && (
    <SilentLazyBoundary
      key={`hud-boundary-${active.cmd.id}`}
      onError={err => {
        cancel();
        setToast({
          title: t('hud.commandLaunchFailedTitle'),
          hint: err.message,
          detail: '',
        });
      }}
    >
      <Suspense fallback={null}>
        <Hud
        filletEndpoints={filletEndpointLocations}
        extraParameters={drivenState.values}
        store={activeStore}
        onChange={changeHudValue}
        onPatchValues={c.patchHudValues}
        onSliderDrag={c.dragHudSlider}
        onExpressionDraft={setHudExpressionDraft}
        onFilletType={changeFillet}
        onRemoveFilletEdge={removeFilletEdge}
        onRemovePathFlangeEdge={(owner, edge) => {
          if (activeStore.get() !== owner) return;
          const nextEdges = owner.ctx.selection.edges.filter(e => !(e.body === edge.body && e.edge === edge.edge));
          const nextSelection = { ...owner.ctx.selection, edges: nextEdges };
          const nextCtx = { ...owner.ctx, selection: nextSelection };
          const avail = owner.cmd.available(nextCtx);
          c.setSelection(nextSelection);
          c.setActive(cur => cur === owner ? {
            ...cur,
            ctx: nextCtx,
            preview: avail.ok ? 'busy' : 'input',
            error: undefined,
          } : cur);
        }}
        onRepickStepEdge={owner => {
          if (activeStore.get() !== owner) return;
          c.setSelection(prev => ({ ...prev, edges: [] }));
          c.setActive(cur => cur === owner ? {
            ...cur,
            ctx: { ...cur.ctx, selection: { ...cur.ctx.selection, edges: [] } },
            preview: 'input',
            error: undefined,
          } : cur);
        }}
        onSelectAllBodyEdges={selectAllBodyEdges}
        onToggleTangentPropagation={c.toggleTangentPropagation}
        onLocateFilletEdge={locateFilletEdge}
        onRadiusMode={mode => { const a = activeStore.get(); if (a?.fillet) changeFillet(a.fillet.type, mode); }}
        onFramePreview={owner => { if (activeStore.get() === owner && owner.preview === 'ok') viewport.current?.fit(); }}
        onFile={uploadFont}
        onHoleOptions={applyHoleOptions} onLoadFastenerSizes={loadHoleFastenerSizes} onBoxPreset={applyBoxPreset}
        placeOnFaceActions={placeOnFace.hudActions}
        onApply={applyHud}
        onCancel={cancel}
        errorDiagnostic={featureDiagnostic.inlineDiagnostic}
        onApplySafeRepair={featureDiagnostic.applySafeRepair}
        onApplyOverflowRepair={featureDiagnostic.applyOverflowRepair}
        onAskAiRepair={featureDiagnostic.askAi}
        onFocusDiagnosticEntity={featureDiagnostic.focusEntity}
        onSwapCombineBodies={c.swapCombineBodies}
        onRemoveShellOpenFace={c.removeShellOpenFace}
        onSwitchTransformMode={mode => {
          const nextCmd = commands.find(item => item.id === mode);
          if (nextCmd) startTool(nextCmd);
        }}
        onEditGuideSketch={sketchIdx => {
          cancel();
          c.sketchSession.sketchActions.editSketch(sketchIdx, doc, { enterPathEdit: true });
        }}
        onEditGuideSkeleton={skeletonIdx => {
          cancel();
          c.openSkeletonEditor(skeletonIdx);
        }}
        onCreateGuideSketch={() => {
          cancel();
          const sketchCmd = commands.find(item => item.id === 'sketch');
          if (sketchCmd) startTool(sketchCmd);
        }}
        onCreate3DGuideSketch={() => {
          cancel();
          const sketch3dCmd = commands.find(item => item.id === 'sketch3d') ?? PALETTE_EXTRA.find(item => item.id === 'sketch3d');
          if (sketch3dCmd) startTool(sketch3dCmd);
        }}
        contactStop={contactStop}
        onHelp={() => c.setHelp(true)}
      />
      </Suspense>
    </SilentLazyBoundary>
  );

  const stageController = useMemo(() => ({ ...c, hud, hudInInspector }), [c, hud, hudInInspector]);

  const showDockTabs = showCompactPreview && !hasDedicatedInspectorSurface;
  const activeDockTab = !showDockTabs
    ? 'inspect'
    : dockTab === 'labs' && (workspace !== 'Design' || !developerMode)
      ? 'inspect'
      : dockTab;
  const dockHiddenByChatSlot = chatColumnShown;
  const effectiveDockHidden = (dockHidden || dockHiddenByChatSlot) && !stepAsk;
  const desiredDockWidth = activeDockTab === 'labs'
    ? layout.labsDockWidth
    : (layout.windowWidth <= 1280 ? Math.min(layout.dockWidth, 268) : layout.dockWidth);
  const chatShownWidth = chatColumnShown ? layout.chatShown : 0;
  const maxAllowedDockWidth = computeMaxDockWidth({
    windowWidth: layout.windowWidth,
    leftPanelShownWidth: c.leftPanelWidth,
    chatShownWidth,
    docked: dockDocked,
  });
  const effectiveDockWidth = computeEffectiveDockWidth({
    desiredWidth: desiredDockWidth,
    windowWidth: layout.windowWidth,
    leftPanelShownWidth: c.leftPanelWidth,
    chatShownWidth,
    docked: dockDocked,
  });
  const effectiveDockEdge = effectiveDockHidden || dockDocked ? 0 : (layout.dockSheet ? effectiveDockWidth : 0);
  const displayActiveCount =
    (previewMode !== 'none' ? 1 : 0) +
    (pmiEnabled ? 1 : 0) +
    c.sectionViews.activeIds.length;

  const fullSketchChrome = Boolean(sketch && !c.quickDraw.session);

  useEffect(() => {
    if (!buildMode || !buildTurntableActive) return;
    let rafId = 0;
    let lastMs = performance.now();
    viewport.current?.setAnimating?.(true);
    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const vp = viewport.current;
      if (vp && dtSec > 0) {
        const cam = vp.getCamera();
        vp.setCamera({ ...cam, yaw: cam.yaw + dtSec * 0.45 });
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      viewport.current?.setAnimating?.(false);
    };
  }, [buildMode, buildTurntableActive, viewport]);

  if (buildMode) {
    return (
      <>
        <Suspense fallback={null}>
          <BarocssBuildWorkspace
            fileName={c.effectiveTopBarFileName}
            doc={doc}
            bodies={activeBuildPreview ? activeBuildPreview.bodies : shownBodies}
            fullBodies={shownBodies}
            viewportRef={viewport}
            render={render}
            viewport={viewportElement}
            canUndo={!historyControls.undo.disabled}
            canRedo={!historyControls.redo.disabled}
            sectionActive={Boolean(c.section)}
            measureActive={Boolean(c.measure)}
            measureReadoutLabel={
              measurementReadouts.activeMeasurementAttachment?.label
              ?? measurementReadouts.measureOverlay?.label
              ?? measurementReadouts.measurementLine?.label
              ?? null
            }
            onToggleMeasure={() => {
              if (c.measure) {
                c.setMeasure(null);
              } else {
                if (printEnabled) choosePreview('none');
                if (c.pickFilter !== 'all') c.setPickFilter('all');
                c.setSelection(emptySel);
                c.setMeasure([]);
              }
            }}
            onClearMeasure={() => {
              if (c.measure) c.setMeasure(null);
            }}
            hiddenBodyKeys={buildHiddenBodyKeys}
            isolatedBodyKeys={buildIsolatedBodyKeys}
            onChangePartFilters={({ hiddenKeys, isolatedKeys }) => {
              setBuildHiddenBodyKeys(hiddenKeys);
              setBuildIsolatedBodyKeys(isolatedKeys);
            }}
            bedPreviewActive={printEnabled}
            onToggleBedPreview={() => {
              if (printEnabled) {
                choosePreview('none');
                return;
              }
              if (c.section) {
                c.setSectionFacePick(null);
                c.setSection(null);
              }
              if (c.measure) {
                c.setMeasure(null);
              }
              choosePreview('print');
            }}
            onClearBedPreview={() => {
              if (printEnabled) choosePreview('none');
            }}
            simulationOutcome={c.simulationOutcome}
            onCommitDoc={nextDoc => {
              ++buildPreviewSeqRef.current;
              if (busy) {
                pendingBuildCommitDocRef.current = nextDoc;
                return;
              }
              pendingBuildCommitDocRef.current = null;
              buildCommitHandoffDocRef.current = buildPreviewOverride ? nextDoc : null;
              commit(nextDoc);
            }}
            onCommitRender={nextRender => { c.commitRender(nextRender); }}
            onPreviewStreamingDoc={handleBuildPreviewStreamingDoc}
            onNewBuild={() => {
              ++buildPreviewSeqRef.current;
              pendingBuildCommitDocRef.current = null;
              buildCommitHandoffDocRef.current = null;
              setBuildPreviewOverride(null);
              documentEntry.newPart({ currentTarget: null } as unknown as React.MouseEvent<HTMLButtonElement>);
            }}
            onUndo={() => {
              ++buildPreviewSeqRef.current;
              pendingBuildCommitDocRef.current = null;
              buildCommitHandoffDocRef.current = null;
              setBuildPreviewOverride(null);
              setBuildFlexPipeBodies(null);
              historyControls.replay(false);
            }}
            onRedo={() => {
              ++buildPreviewSeqRef.current;
              pendingBuildCommitDocRef.current = null;
              buildCommitHandoffDocRef.current = null;
              setBuildPreviewOverride(null);
              setBuildFlexPipeBodies(null);
              historyControls.replay(true);
            }}
            onExplodeFactor={factor => { robotMotion.explodeStore.set(factor); }}
            onToggleSection={() => {
              if (c.section) {
                c.setSectionFacePick(null);
                c.setSection(null);
                return;
              }
              const plane = middlePlane('y', c.sectionBox);
              if (!plane) return;
              c.setSelection(emptySel);
              c.setSectionFacePick(null);
              c.setSection({ mode: 'plane', planes: [plane] });
            }}
            onApplySectionPlane={sec => {
              c.setSectionFacePick(null);
              if (!sec) {
                c.setSection(null);
                return;
              }
              c.setSelection(emptySel);
              c.setSection({ mode: 'plane', planes: [axisPlane(sec.axis, sec.offset, 'positive')] });
            }}
            onApplyBodyTransforms={setBuildMateTransforms}
            onApplyFlexPipeBodies={setBuildFlexPipeBodies}
            onRunFea={barocadStudy => {
              void Promise.all([
                import('./viewport/simulationFea'),
                import('./buildMode/barocadRuntimeWiring'),
              ]).then(([{ buildAutoCantileverStudy }, { buildSimulationStudyFromBarocad }]) => {
                const study = barocadStudy
                  ? buildSimulationStudyFromBarocad(shownBodies, barocadStudy)
                  : (doc.simulation ?? buildAutoCantileverStudy(shownBodies));
                if (study) {
                  c.commitSimulationStudy(study);
                  c.runSimulationSolve(study);
                } else {
                  c.runSimulationSolve();
                }
              });
            }}
            onExportStep={() => { void exportStepFile(); }}
            onExportThreeMf={() => { void exportThreeMf(); }}
            onExportStl={askStlExport}
            onExportDxf={modelExports.askDxfExport}
            onImportFile={file => { void open(file); }}
            onResetView={() => { viewport.current?.fit(); }}
            onSetCameraView={view => { viewport.current?.setView(view); }}
            onTurntableChange={setBuildTurntableActive}
            onCaptureViewportPng={async () => {
              const blob = await viewport.current?.capture?.();
              return blob ? URL.createObjectURL(blob) : null;
            }}
            onCaptureViewportSnapshot={async () => {
              const snap = await chatAndHealth.captureLiveViewport();
              return snap.ok ? snap.snapshot : null;
            }}
            onExitToCad={() => {
              ++buildPreviewSeqRef.current;
              buildCommitHandoffDocRef.current = null;
              setBuildPreviewOverride(null);
              setBuildFlexPipeBodies(null);
              setBuildTurntableActive(false);
              setBuildMateTransforms(null);
              setBuildHiddenBodyKeys(new Set());
              setBuildIsolatedBodyKeys(new Set());
              if (c.measure) c.setMeasure(null);
              if (printEnabled) choosePreview('none');
              setBuildMode(false);
            }}
            onNotify={(title, hint) => setToast({ title, hint, detail: '' })}
          />
          {(modelExports.stlAsk || modelExports.dxfAsk) && (
            <Suspense fallback={null}>
              <ModelExportDialogs controller={modelExports} />
            </Suspense>
          )}
        </Suspense>
        <ViewportNoticeSlot>
          <StudioNoticeStack
            recovery={null}
            notice={toast}
            restoreRecovery={recoveryActions.restore}
            discardRecovery={recoveryActions.discard}
            dismissNotice={workerFailure ? undefined : () => setToast(null)}
          >{null}</StudioNoticeStack>
        </ViewportNoticeSlot>
      </>
    );
  }

  return (
    <div
      className={'studio ia-3panel has-command-ribbon' + (fullSketchChrome ? ' sketching-ui3' : '') + (historyLayout.visible ? ' has-history' : '') + (!fullSketchChrome ? ' has-doc-tabs' : '') + (historyLayout.row.stacked ? ' history-stacked' : '') + (historyLayout.row.cramped ? ' stage-cramped' : '')}
      data-cad-workspace={workspace}
      data-cad-dock-tab={activeDockTab}
      style={{
        '--history-left': historyLeft + 'px',
        '--strip-w': '0px',
        '--dock-strip-w': effectiveDockEdge + 'px',
        '--chat-col-w': '0px',
        '--topbar-h': '38px',
        '--ribbon-h': '0px',
        '--chrome-top': '38px',
        '--left-floating-end': (c.leftPanelHidden ? 68 : (browserOpen ? 84 + c.leftPanelEffectiveWidth : 114)) + 'px',
        '--inspector-open-w': (!effectiveDockHidden && (dockDocked ? !layout.dockCollapsed || activeInspectorTask : layout.dockSheet || activeInspectorTask))
          ? (effectiveDockWidth + 24) + 'px'
          : chatColumnShown
            ? (layout.chatShown + 24) + 'px'
            : '16px',
        '--rail-w': '0px',
      } as CSSProperties}
    >
      <KeymapProvider value={c.keymapPreferences.preferences}>
      <Profiler id="topbar" onRender={onBlockRender}>
        <StudioTopBar
          file={{
            name: c.effectiveTopBarFileName,
            dirty,
            rename: nextName => {
              if (!c.tabSessionBridgeRef.current?.renameActiveTab?.(nextName)) {
                setFileName(nextName);
              }
            },
            open,
            save,
            insertPart,
            newPart: documentEntry.newPart,
            saveHint: cageEd.session ? 'Saves the applied part only. Cage draft is excluded until Done.' : project.view.store ? `Into ${project.view.store.name}` : undefined,
          }}
          workspace={{
            active: workspace,
            sketchPlane: fullSketchChrome && sketch
              ? (sketch.anchor?.kind === 'construction' && sketch.anchor.planeRef !== undefined && doc.nodes[sketch.anchor.planeRef]
                ? formatTreeFeatureLabel(featureLabel(doc.nodes[sketch.anchor.planeRef], sketch.anchor.planeRef, doc.nodes), studioLocale)
                : planeLabel(sketch.plane))
              : undefined,
            sketchDof: sketchRibbonDof,
            sketchHealth,
            sketchDiagnostics,
            onFocusSketchHealthTarget: handleFocusSketchHealthTarget,
            onFocusSketchDiagnostic: handleFocusSketchDiagnostic,
            onApplySketchDiagnosticRepair: handleApplySketchDiagnosticRepair,
            requireFullyDefined: requireFullyDefinedForExtrude,
            onToggleRequireFullyDefined: handleToggleRequireFullyDefined,
            sketchElementCount,
            treePeekOpen: browserOpen,
            onToggleTreePeek: toggleBrowser,
            rendering,
            drawing,
            sketchButton: sketchModeButton,
            requestMode: requestWorkspace,
            requestSketch: requestSketchWorkspace,
            lookAtSketch: c.lookAtSketchPlane,
            sketchWorkPlane: sketch ? classifySketchPlanePreset(sketch.plane) : undefined,
            onChangeSketchWorkPlane: sketch ? preset => {
              updateSketchWithHistory(prev => (prev ? applySketchWorkPlanePreset(prev, preset) : prev));
            } : undefined,
            finishSketch: sketchSession.finishSketch,
            extrudePreviewOpen: extrudePreview.open,
            onToggleExtrudePreview: handleToggleExtrudePreview,
            closedProfileReady: sketch ? sketchProfileSummary(sketch, null, doc.parameters).readyToExtrude : false,
            selectedEdgeCount: c.selectedSketchEdgeCount,
            extrudeSelectedEdges: c.extrudePickedSketchEdges,
            finishAndExtrude: handleFinishAndExtrude,
            cancelSketch: cancel,
            finishBlocked: !!sketchSession.circleChord.visible,
            focus: { remember: workspaceModeExit.rememberFocus, take: workspaceModeExit.takeFocus, dialog: workspaceModeExit.dialog },
          }}
          history={historyControls}
          panels={{
            chat: {
              open: chat,
              toggle: () => {
                setChat(open => {
                  const next = !open;
                  if (next) layout.setDockSheet(false);
                  return next;
                });
              },
            },
            inspector: !dockHidden
              ? {
                  open: dockDocked ? !layout.dockCollapsed : layout.dockSheet,
                  toggle: () => {
                    if (dockDocked) {
                      if (!layout.dockCollapsed) {
                        cancelLocalCandidateReview();
                        cancelNativeReview();
                      }
                      layout.setDockCollapsed(v => !v);
                    } else {
                      if (layout.dockSheet) {
                        cancelLocalCandidateReview();
                        cancelNativeReview();
                      }
                      layout.setDockSheet(v => !v);
                    }
                  },
                }
              : undefined,
            library: {
              open: libraryOpen,
              toggle: () => {
                if (libraryOpen) {
                  setLibraryOpen(false);
                } else {
                  setPluginsOpen(false);
                  dismissExclusiveInspectors({ keepSelection: true });
                  setLibraryOpen(true);
                }
              },
            },
            plugins: {
              open: pluginsOpen,
              toggle: () => {
                setPluginsOpen(v => {
                  const next = !v;
                  if (next) setLibraryOpen(false);
                  return next;
                });
              },
            },
            parameters: { open: browserOpen && leftPanelTab === 'specs', toggle: () => openLeftTab('specs') },
            versions: { open: browserOpen && leftPanelTab === 'versions', toggle: () => openLeftTab('versions') },
            quickFit: { active: quickFitMode, enter: () => enterQuickFit() },
            buildMode: { active: buildMode, toggle: () => setBuildMode(!buildMode) },
            route: routeAvailable ? { open: routePanelOpen, disabled: routeContext.current.blocked, show: openRoute } : undefined,
          }}
          template={{
            doc,
            onTemplate: (next, focus, title) => {
              documentEntry.chooseTemplate(next, focus, title);
              if (Object.keys(next.parameters).length > 0) showLeftTab('specs');
            },
            onNotice: setToast,
          }}
          exchange={{
            fileStem: modelExports.exportFileStem,
            onFileStemChange: modelExports.changeExportFileStem,
            onOpenPreload: () => { void loadModelExportDialogs().catch(() => {}); },
            stl: askStlExport,
            obj: modelExports.exportObj,
            glb: modelExports.exportGlb,
            threeMf: exportThreeMf,
            sendToSlicer: {
              run: async () => { await modelExports.sendToSlicer(); },
              disabled: modelExports.slicerBusy,
            },
            step: exportStepFile,
            dxf: modelExports.askDxfExport,
            packAndGo: { run: () => modelExports.exportPackAndGo(), disabled: modelExports.packAndGoBusy },
            releaseBundle: { run: () => modelExports.exportReleaseBundle(), disabled: modelExports.releaseBundleBusy },
            editableCopy: modelExports.editableCopy,
            iges: canExportIges ? exportIges : undefined,
            urdf: robotMotion.jointTree && (activeDomainPacks.has('robotics') || workspace === 'Assemble') ? { run: robotMotion.robotExports.exportUrdfFile, disabled: !robotMotion.robotReady } : undefined,
            mjcf: robotMotion.jointTree && (activeDomainPacks.has('robotics') || workspace === 'Assemble') ? { run: robotMotion.robotExports.exportMjcfFile, disabled: !robotMotion.robotReady } : undefined,
            sdf: robotMotion.jointTree && (activeDomainPacks.has('robotics') || workspace === 'Assemble') ? { run: robotMotion.robotExports.exportSdfFile, disabled: !robotMotion.robotReady } : undefined,
            usd: robotMotion.jointTree && (activeDomainPacks.has('robotics') || workspace === 'Assemble') ? { run: robotMotion.robotExports.exportUsdFile, disabled: !robotMotion.robotReady } : undefined,
          }}
          health={{
            report: chatAndHealth.designHealth,
            onSelectEntities: chatAndHealth.selectHealthEntities,
            onApplyQuickFix: chatAndHealth.applyHealthQuickFix,
            onFixWithAi: chatAndHealth.fixHealthWithAi,
          }}
          mcpLive={{ ...mcpLive, onOpenSetup: openAgentMcpSetup }}
        />
      </Profiler>

      <StudioLeftPanel
        c={c}
        hiddenConstructionPlanes={hiddenConstructionPlanes}
        onToggleConstructionPlaneHidden={toggleConstructionPlaneHidden}
        inspectRailMode={inspectRailMode}
        onChangeInspectRailMode={next => {
          setInspectRailMode(next);
          if (next) {
            dismissExclusiveInspectors({ keepSelection: true });
            setDesignPluginTab(null);
            setDockTab('display');
            if (chat && !proposalsForceChatSlot) setChat(false);
            layout.setDockCollapsed(false);
            if (!dockDocked) layout.setDockSheet(true);
          }
        }}
        pointerSelectMode={pointerSelectMode}
        onChangePointerSelectMode={setPointerSelectMode}
        sketchLayers={sketchLayersProps}
      />

      <div className="stage">
        {viewportElement}
        <TooltipLayer />
        <Profiler id="toolbar" onRender={onBlockRender}>
          <nav className={'card toolbar command-ribbon floating-pill-toolbar' + (fullSketchChrome ? ' sketch-toolbar' : ' model-toolbar')} data-floating-pill-toolbar="true" aria-label="Tools" hidden={rendering || drawing || fullSketchChrome}>
            <ModelTools
              workspace={workspace}
          inspectMode={inspectRailMode}
              sketch={fullSketchChrome ? sketch : null}
              setSketch={setSketch}
              canvasVectorMode={canvasVectorMode}
              onClearCanvasVectorMode={() => setCanvasVectorMode(null)}
              onSelectSketchTool={selectSketchTool}
              onToggleConstruction={toggleSketchConstruction}
              clearSketchProfile={handleClearSketchProfile}
              onFinishSketch={sketchSession.finishSketch}
              finishSketchDisabled={!!sketchSession.circleChord.visible}
              sketchWorkspace={{ request: requestSketchWorkspace, rememberFocus: workspaceModeExit.rememberFocus }}
              command={{
                ctx,
                current: fresh && !busy && !variants.showing && !instanceSel.length,
                activeId: active && filletType(active.cmd.id) ? 'fillet' : active?.cmd.id ?? null,
                startTool,
                toolDragStart,
                toolDragEnd,
                onClearPickNotice: () => setToast(current => (current?.inputPick ? null : current)),
                sheetUnfolded3D: c.unfoldedSheetKeys.size > 0,
              }}
              panels={{
                bomOpen,
                setBomOpen: next => {
                  const willOpen = typeof next === 'function' ? next(bomOpen) : next;
                  if (willOpen) {
                    dismissExclusiveInspectors({ keepSelection: true });
                  } else {
                    setToast(null);
                  }
                  setBomOpen(next);
                },
                rebuildOpen,
                setRebuildOpen,
                variantsOpen,
                setVariantsOpen,
                parametersOpen: browserOpen && leftPanelTab === 'specs',
                onToggleParameters: () => openLeftTab('specs'),
              }}
              domainPacks={{
                active: activeDomainPacks,
                toggle: id => {
                  if (id === 'robotics') {
                    const occluded = libraryOpen || bomOpen || rebuildOpen || variantsOpen
                      || c.stepsShown || !!c.cutDraft || !!c.assembly.draft
                      || c.measurementReadouts.hasActiveMeasurement
                      || Boolean(c.measure)
                      || previewMode === 'clearance' || instanceSel.length > 0
                      || Boolean(c.interference.result && fresh);
                    const willShow = !activeDomainPacks.has('robotics') || occluded;
                    if (willShow) {
                      dismissExclusiveInspectors();
                      if (activeDomainPacks.has('robotics')) return;
                    }
                  }
                  toggleDomainPack(id);
                },
              }}
              openPalette={() => setPalette(true)}
              referenceCanvases={{
                count: referenceCanvases.canvases.length,
                hasSelection: !!referenceCanvases.selected,
                addFromFile: file => void referenceCanvases.addFromFile(file),
              }}
              surfaceAnalysis={{
                active: analysis,
                onSelect: mode => {
                  if (mode) {
                    setMapHover(null);
                    setMouldSpread(0);
                    dismissExclusiveInspectors({ keepSelection: true });
                    setDesignPluginTab(null);
                    setDockTab('display');
                    if (chat && !proposalsForceChatSlot) setChat(false);
                    layout.setDockCollapsed(false);
                    if (!dockDocked) layout.setDockSheet(true);
                  }
                  setAnalysis(mode);
                },
              }}
              sectionAnalysis={{
                active: Boolean(c.section),
                available: bodies.length > 0 || (doc.instances?.length ?? 0) > 0,
                onToggle: () => {
                  if (c.section) {
                    c.setSectionFacePick(null);
                    c.setSection(null);
                    return;
                  }
                  const plane = middlePlane('y', c.sectionBox);
                  if (!plane) return;
                  c.setSelection(emptySel);
                  c.setSectionFacePick(null);
                  c.setSection({ mode: 'plane', planes: [plane] });
                },
              }}
              carveAction={{
                active: carvePanelOpen && !sketch && !active,
                onOpen: handleOpenCarveSolid,
              }}
              tpmsLatticeAction={{
                active: tpmsLatticePanelOpen && !sketch && !active,
                onOpen: () => {
                  if (!tpmsLatticePanelOpen) {
                    dismissExclusiveInspectors({ keepSelection: true });
                    c.interference.close();
                    c.setMeasure(null);
                    c.setCutDraft(null);
                    if (chat && !proposalsForceChatSlot) setChat(false);
                    setDockTab('display');
                    layout.setDockCollapsed(false);
                    if (!dockDocked) layout.setDockSheet(true);
                  }
                  handleOpenTpmsLattice();
                },
              }}
              designPluginsAction={{
                activeTab: !sketch && !active ? designPluginTab : null,
                onOpen: tab => {
                  // Atomically clear conflicting inspector surfaces & switch dock tab on the very
                  // first click so V-Carving / Mold / Convergent mounts immediately without a blank
                  // Analysis & Notes panel (#1559).
                  if (designPluginTab !== tab) {
                    dismissExclusiveInspectors({ keepSelection: true });
                    c.interference.close();
                    c.setMeasure(null);
                    c.setCutDraft(null);
                    if (chat && !proposalsForceChatSlot) setChat(false);
                    setDockTab('display');
                    layout.setDockCollapsed(false);
                    if (!dockDocked) layout.setDockSheet(true);
                  }
                  handleOpenDesignPlugin(tab);
                },
              }}
              assembleActions={{
                insertPartActive: libraryOpen,
                openInsertPart: () => {
                  if (libraryOpen) {
                    setLibraryOpen(false);
                  } else {
                    dismissExclusiveInspectors({ keepSelection: true });
                    setLibraryOpen(true);
                  }
                },
                mateActive: !!c.assembly.draft,
                openMate: () => {
                  if (c.assembly.draft) {
                    c.assembly.cancel();
                    return;
                  }
                  if ((doc.instances?.length ?? 0) === 0) {
                    dismissExclusiveInspectors({ keepSelection: true });
                    setLibraryOpen(true);
                    setToast({
                      title: t('assemble.toolbar.mateEmptyTitle'),
                      hint: t('assemble.toolbar.mateEmptyHint'),
                      detail: '',
                    });
                    return;
                  }
                  dismissExclusiveInspectors({ keepSelection: true });
                  c.assembly.start();
                },
                stepsActive: c.stepsShown,
                openSteps: () => {
                  if (c.stepsShown) {
                    c.stepsPanel.onClose();
                    setDockTab('inspect');
                    return;
                  }
                  dismissExclusiveInspectors({ keepSelection: true });
                  openSteps();
                },
                clearanceActive: previewMode === 'clearance',
                toggleClearance: () => {
                  const nextClearance = previewMode !== 'clearance';
                  if (nextClearance) {
                    dismissExclusiveInspectors();
                  }
                  choosePreview(nextClearance ? 'clearance' : 'none');
                },
              }}
              manufactureControls={{
                tab: c.manufactureTab,
                onTab: c.selectManufactureTab,
                onExport3mf: () => { void c.exportThreeMf(); },
                onExportStl: c.askStlExport,
              }}
              simulateControls={{
                mode: c.simulationMode,
                onMode: c.setSimulationMode,
                onSolve: () => { c.runSimulationSolve(); },
              }}
              variantsLauncher={{
                open: variantExplorer.open,
                visible: !sketch && !drawing && !rendering && !c.showQuickstart && !ghost && doc.nodes.length > 0,
                disabled: !!active,
                onOpen: () => variantExplorer.openExplorer(),
              }}
            />
          </nav>
        </Profiler>
        <StudioStageOverlays
          c={stageController}
          variantExplorerOpen={variantExplorer.open}
          onOpenAgentMcpSetup={openAgentMcpSetup}
          onOpenVerificationLabs={openVerificationLabs}
          onOpenPlugins={() => setPluginsOpen(true)}
          reviewPins={reviewPins}
          onChangeReviewPins={handleChangeReviewPins}
          onJumpToPinCamera={handleJumpToPinCamera}
        />
        {(variantExplorer.open || variantExplorer.scrubberOpen) && (
          <Suspense fallback={null}>
            <VariantExplorerOverlay
              controller={variantExplorer}
              showLauncher={false}
            />
            {variantExplorer.scrubberOpen && <VariantParameterScrubber controller={variantExplorer} />}
          </Suspense>
        )}
      </div>

      {!effectiveDockHidden && !(dockDocked && layout.dockCollapsed && !activeCommandOrCut && !stepAsk) && (
      <Dock
        width={effectiveDockWidth}
        maxWidth={maxAllowedDockWidth}
        onWidth={activeDockTab === 'labs' ? layout.setLabsDockWidth : layout.setDockWidth}
        onResetWidth={activeDockTab === 'labs' ? layout.resetLabsDockWidth : layout.resetDockWidth}
        docked={dockDocked}
        collapsed={layout.dockCollapsed && !activeCommandOrCut && !stepAsk}
        sheet={layout.dockSheet || (!dockDocked && (activeCommandOrCut || Boolean(stepAsk)))}
        sheetRightOffset={chatColumnShown ? layout.chatShown : 0}
        hideStrip
        surface={hudInInspector ? 'command-hud' : c.cutDraft ? 'assembly-cut' : sketch ? 'sketch' : activeDockTab}
        onSheet={isOpen => { if (!isOpen) { cancelLocalCandidateReview(); cancelNativeReview(); } layout.setDockSheet(isOpen); }}
        footer={sketch ? (
          <InspectorStickyFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-3 text-[12px]"
              data-sketch-inspector-cancel="true"
              onClick={cancel}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              className="h-8 bg-[#2563EB] px-3.5 text-[12px] font-semibold text-white hover:opacity-92 dark:bg-[#2DD4BF] dark:text-[#0F172A]"
              data-sketch-inspector-finish="true"
              disabled={!!sketchSession.circleChord.visible}
              onClick={() => sketchSession.finishSketch()}
            >
              {t('topbar.finish')}
            </Button>
          </InspectorStickyFooter>
        ) : undefined}
        header={sketch ? (
          <InspectorDrawerHeader
            data-inspector-drawer-header="true"
            title={t('hud.activeEditPrefix', {
              title: sketch.editNode !== undefined && doc.nodes[sketch.editNode]
                ? formatTreeFeatureLabel(featureLabel(doc.nodes[sketch.editNode], sketch.editNode, doc.nodes), studioLocale)
                : `${t('cmd.sketch')} ${doc.nodes.slice(0, c.marker ?? doc.nodes.length).filter(n => n.kind === 'sketch').length + 1}`,
            })}
            subtitle={planeLabel(sketch.plane)}
            helpLabel={t('inspector.helpAria')}
            closeLabel={t('inspector.closeAria')}
            onHelp={() => c.setHelp(true)}
            onClose={() => {
              if (dockDocked) layout.setDockCollapsed(true);
              else layout.setDockSheet(false);
            }}
          />
        ) : showDockTabs ? (
          <div className="dock-head" data-inspector-drawer-header="true">
            <DockTabs aria-label="Inspector sections">
              <DockTab active={activeDockTab === 'inspect'} cadTabId="inspect" onClick={() => { setDesignPluginTab(null); setDockTab('inspect'); }}>
                {t('inspector.properties')}
              </DockTab>
              <DockTab
                active={activeDockTab === 'display'}
                cadTabId="display"
                badge={displayActiveCount > 0 ? displayActiveCount : undefined}
                onClick={() => setDockTab('display')}
              >
                {t('display.tabLabel')}
              </DockTab>
              {workspace === 'Design' && developerMode && (
                <DockTab active={activeDockTab === 'labs'} cadTabId="labs" onClick={() => { setDesignPluginTab(null); setDockTab('labs'); }}>
                  {t('display.labsTab')}
                </DockTab>
              )}
            </DockTabs>
            <div className="dock-head-actions">
              <ToolIconButton
                size="tiny"
                aria-label={t('inspector.helpAria')}
                title={t('inspector.helpAria')}
                onClick={() => c.setHelp(true)}
              >
                <Icon name="help" small />
              </ToolIconButton>
              <ToolIconButton
                size="tiny"
                aria-label={t('inspector.closeAria')}
                title={t('inspector.closeAria')}
                onClick={() => {
                  cancelLocalCandidateReview();
                  cancelNativeReview();
                  if (dockDocked) layout.setDockCollapsed(true);
                  else layout.setDockSheet(false);
                }}
              >
                <Icon name="close" small />
              </ToolIconButton>
            </div>
          </div>
        ) : undefined}
      >
        {stepAsk ? (
          <SilentLazyBoundary
            key="step-export"
            fallback={
              <section className="card box-border min-w-0 max-w-full overflow-x-hidden" data-step-export-recovery-card="true">
                <div className="card-title flex min-w-0 items-center justify-between gap-2">
                  <span>{t('inspector.panelErrorTitle')}</span>
                  <Button type="button" variant="outline" size="xs" onClick={modelExports.clearStepAsk}>
                    {t('stepExport.close')}
                  </Button>
                </div>
                <p className="text-[12px] leading-snug text-muted-foreground">{t('inspector.panelErrorDesc')}</p>
              </section>
            }
          >
            <Suspense fallback={null}><StepExportPanel controller={modelExports} explodePct={Math.round(robotMotion.explodeStore.get() * 100)} /></Suspense>
          </SilentLazyBoundary>
        ) : routePanelOpen ? (
          <Suspense fallback={null}>
            <RouteBundlePanel
              doc={routeViewDoc ?? doc}
              directSelection={directSel}
              busy={routeContext.current.blocked || routePhase === 'preview' || routePhase === 'validating'}
              phase={routePhase}
              createDraft={routeCreate}
              moveDraft={routeMove}
              selectedBundleId={routeSelected}
              error={routeError}
              onCreateDraftChange={next => { discardRouteRef.current(); setRouteCreate(next); setRoutePhase('draft'); }}
              onMoveDraftChange={changeRouteMove}
              onBundleChange={selectRouteBundle}
              onCreate={createRoute}
              onPreview={previewRoute}
              onApply={applyRoute}
              onCancel={discardRoute}
              onDetach={detachRoute}
              onClose={() => { discardRouteRef.current(); setRoutePanelOpen(false); }}
            />
          </Suspense>
        ) : carvePanelOpen && workspace === 'Design' && !sketch && !active && !hasDedicatedInspectorSurface ? (
          <Suspense fallback={null}>
            <CarveViewsPanel
              doc={doc}
              slots={carveSlots}
              onChangeSlots={setCarveSlots}
              onStartSketchOnPlane={handleStartCarveSketchOnPlane}
              onEditSketchNode={handleEditCarveSketch}
              onCommitDoc={nextDoc => commit(nextDoc)}
              onNotify={notifyCanvasVectorNetwork}
              onClose={() => setCarvePanelOpen(false)}
            />
          </Suspense>
        ) : tpmsLatticePanelOpen && workspace === 'Design' && !sketch && !active && !hasDedicatedInspectorSurface ? (
          <Suspense fallback={null}>
            {(() => {
              const visibleTpmsBodies = bodies.filter(b => !lookOf(doc, b).hidden);
              const tpmsBody = selBodies[0]
                ?? (visibleTpmsBodies.length === 1 ? visibleTpmsBodies[0] : (bodies.length === 1 ? bodies[0] : null));
              const tpmsBodyName = tpmsBody
                ? replaceInternalBodyIds(
                    formatStudioBodyName(doc, tpmsBody, bodies, studioLocale).replace(/^(?:mesh\s+)+/i, '').trim(),
                    studioLocale,
                  )
                : null;
              return (
                <TpmsLatticePanel
                  doc={doc}
                  selectedBodyBounds={tpmsBody?.mesh?.bounds ?? null}
                  selectedBodyName={tpmsBodyName || null}
                  onCommitDoc={nextDoc => commit(nextDoc)}
                  onNotify={notifyCanvasVectorNetwork}
                  onClose={() => setTpmsLatticePanelOpen(false)}
                />
              );
            })()}
          </Suspense>
        ) : designPluginTab !== null && workspace === 'Design' && !sketch && !active && editNode === null && !hasDedicatedInspectorSurface ? (
          <Suspense fallback={null}>
            {(() => {
              const visiblePluginBodies = bodies.filter(b => !lookOf(doc, b).hidden);
              const pluginBody = selBodies[0]
                ?? (visiblePluginBodies.length === 1 ? visiblePluginBodies[0] : (bodies.length === 1 ? bodies[0] : null));
              const pluginBodyName = pluginBody
                ? formatTreeFeatureLabel(bodyName(doc, pluginBody), studioLocale)
                : null;
              return (
                <DesignPluginsPanel
                  doc={doc}
                  activeTab={designPluginTab}
                  onChangeTab={setDesignPluginTab}
                  selectedBody={pluginBody}
                  selectedBodyName={pluginBodyName}
                  onCommitDoc={nextDoc => commit(nextDoc)}
                  onNotify={notifyCanvasVectorNetwork}
                  onClose={() => setDesignPluginTab(null)}
                />
              );
            })()}
          </Suspense>
        ) : activeDockTab === 'inspect' ? (
          <StudioInspectorColumn
            c={stageController}
            showSecondaryTools={!showDockTabs}
            selectedSketchShapeIndices={selectedSketchShapeIndices}
            onChangeSelectedSketchShapes={setSelectedSketchShapeIndices}
            onUpdateSketchTransform={updateSketchWithHistory}
            onSketchTransformNotify={notifyCanvasVectorNetwork}
            onRequestSketchPathEdit={handleRequestSketchPathEdit}
            canvasVectorMode={canvasVectorMode}
            onChangeCanvasVectorMode={setCanvasVectorMode}
            sketchParametricProfile={sketchParametricProfileProp}
            selectedClearancePairKey={selectedClearancePairKey}
            onSelectClearancePair={setSelectedClearancePairKey}
            robotComOverlay={{ enabled: robotComOverlayEnabled, onToggle: toggleRobotComOverlay }}
            onHighlightInterference={setInterferenceHighlights}
          />
        ) : activeDockTab === 'display' ? (
          <>
            {showCompactPreview && (
              <PreviewSection
                mode={previewMode}
                onMode={choosePreview}
                print={{
                  resetKey: doc,
                  options: printOptions,
                  onOptions: commitPrintPreview,
                  onDirection: commitPrintDirection,
                  state: printState,
                  reason: printReason,
                  warnings: printWarnings,
                  scopeHint: printScopeHint,
                  printFace: printFaceControls,
                  placement: printPlacement,
                  printerControls: printPrinterControls,
                  packageExport: {
                    busy: modelExports.printPackageBusy,
                    onExport: mode => {
                      const selectedPrinter = printPrinterControls.printers.find(p => p.id === printPrinterControls.printerId);
                      void modelExports.exportPrintPackage({
                        toleranceMode: mode,
                        supportsEnabled: printOptions.supports,
                        printerLabel: selectedPrinter?.label,
                      });
                    },
                  },
                  starterTemplates: {
                    onLoadTemplate: templateId => {
                      const built = buildMakerStarterDoc(templateId);
                      c.setMaterial('pla');
                      commit(built.doc);
                      const modeKey = built.recommendedMode === 'precision-fit'
                        ? 'mfg.print.tolerance.precisionLabel'
                        : built.recommendedMode === 'kid-safe-durability'
                          ? 'mfg.print.tolerance.durabilityLabel'
                          : 'mfg.print.tolerance.standardLabel';
                      setToast({
                        title: t('mfg.print.starter.loadedTitle', { name: built.fileName }),
                        hint: t('mfg.print.starter.loadedHint', { mode: t(modeKey) }),
                        detail: '',
                      });
                    },
                  },
                }}
                cam={{
                  options: camOptions,
                  onOptions: patchCam,
                  state: camState,
                  reason: camReason,
                  cpuRenderer: viewBackend === 'webgl2',
                  operations: readDocCamOperations(doc),
                  onOperationsChange: nextOps => { commit(withDocCamSetup(doc, { operations: nextOps })); },
                  customTools: readDocCamCustomTools(doc),
                  onCustomToolsChange: nextTools => { commit(withDocCamSetup(doc, { customTools: nextTools })); },
                  onSaveCustomToolAndAssign: (nextTools, nextOps) => { commit(withDocCamSetup(doc, { customTools: nextTools, operations: nextOps })); },
                  detectedHoleDiametersMm: extractCamDocFeatures(doc).holes.map(h => h.diameterMM),
                  stock: (() => {
                    const visible = bodies.filter(b => (b?.mesh?.indices?.length ?? 0) > 0 && !lookOf(doc, b).hidden);
                    const partSize: [number, number, number] | null = visible.length > 0
                      ? (() => {
                          let minX = Infinity, minY = Infinity, minZ = Infinity;
                          let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
                          for (const b of visible) {
                            const bb = b.mesh.bounds;
                            if (bb.min[0] < minX) minX = bb.min[0];
                            if (bb.min[1] < minY) minY = bb.min[1];
                            if (bb.min[2] < minZ) minZ = bb.min[2];
                            if (bb.max[0] > maxX) maxX = bb.max[0];
                            if (bb.max[1] > maxY) maxY = bb.max[1];
                            if (bb.max[2] > maxZ) maxZ = bb.max[2];
                          }
                          return Number.isFinite(minX)
                            ? [Math.max(1, maxX - minX), Math.max(1, maxY - minY), Math.max(1, maxZ - minZ)]
                            : null;
                        })()
                      : null;
                    return {
                      rows: doc.machining?.stock ?? [],
                      allowance: doc.machining?.allowance,
                      partSize,
                      onAutoSet: (paddingMm = 5) => {
                        if (!partSize) return;
                        const xyPad = paddingMm * 2;
                        const zPad = Math.max(4, Math.round(paddingMm * 1.2));
                        const size: [number, number, number] = [
                          Math.ceil(partSize[0] + xyPad),
                          Math.ceil(partSize[1] + xyPad),
                          Math.ceil(partSize[2] + zPad),
                        ];
                        commit(withDocCamStock(doc, {
                          allowance: 2,
                          stock: [{ id: 'studio-auto-block', kind: 'block', size, source: 'Studio Auto Stock' }],
                        }));
                      },
                      onSetBlock: (size, allowanceMm = 2) => {
                        commit(withDocCamStock(doc, {
                          allowance: allowanceMm,
                          stock: [{ id: 'studio-custom-block', kind: 'block', size, source: 'Studio Block Stock' }],
                        }));
                      },
                      onClear: () => {
                        commit(withDocCamStock(doc, null));
                      },
                    };
                  })(),
                }}
                clearance={{ resetKey: doc, near: clearanceNear, onNear: setClearanceNear, display: clearanceDisplay, reason: clearanceReason, labels: clearanceLabels }}
                analysis={{
                  analysis,
                  bodies,
                  targetName: bodies.length === 1 ? bodyName(doc, bodies[0]!) : undefined,
                  onAnalysis: a => { if (a) { setMapHover(null); setMouldSpread(0); setToast(null); } setAnalysis(a); },
                  settings: surfaceAnalysisSettings,
                  onSettings: patch => setSurfaceAnalysisSettings(prev => ({ ...prev, ...patch })),
                  map: mapKind,
                  onMap: k => { setMapHover(null); setMouldSpread(0); setToast(null); setMapKind(k); },
                  printing: !!printing,
                  pull: !!doc.mould?.pull,
                  dfmSummary,
                  draftSummary,
                  curvatureProbe: effectiveCurvatureProbe,
                  instancingSummary: summarizeStudioInstancesBatching(doc),
                  mapsReason: viewBackend === 'webgl2'
                    ? t('view.analysisMapWebglDesc')
                    : undefined,
                }}
                annotations={{ enabled: pmiEnabled, onEnabledChange: setPmiEnabled, reason: pmiReason, error: pmiSheet.error, busy: pmiSheet.busy, items: pmiItems, sheetOnly: pmiSheet.annotations?.left.length, selected: pmiSelected }}
              />
            )}
            <Suspense fallback={null}>
              <NamedSectionViews sectionViews={c.sectionViews} />
            </Suspense>
            {c.measurementReadouts.pinnedPanel}
          </>
        ) : (
          <Suspense fallback={<div className="muted small" style={{ padding: 12 }}>{t('display.loadingLabs')}</div>}>
            <VerificationLabsDrawer
              doc={doc}
              onCommit={c.commitFromLabs}
              sandboxOriginName={c.labsDemoOrigin?.fileName ?? null}
              onRestoreFromSandbox={c.restoreFromLabsDemo}
              onVerifyOriginIntact={c.isLabsDemoOriginIntact}
              defaultOpen
              requestedLab={requestedLab}
            />
          </Suspense>
        )}
      </Dock>
      )}

      {pmiActive && (
        <Suspense fallback={null}>
          <PmiSheetBridge engine={engine} doc={pmiDoc} bodies={bodies} fileName={fileName} onSnapshot={setPmiSheet} />
        </Suspense>
      )}

      <ChatColumn
        side="right"
        hideCollapsedStrip
        open={chat}
        width={layout.chatShown}
        onOpen={setChat}
        onWidth={layout.setChatWidth}
        openProposals={openProposals}
        decided={decidedProposals}
        decidedShown={decidedShown}
        onShowDecided={() => setDecidedShown(true)}
        proposals={(openProposals > 0 || (decidedProposals > 0 && decidedShown)) ? (
          <Suspense fallback={null}>
            <ProposalBrowser controller={proposals} reviewRecovery={proposalReviewRecovery} doc={doc} bodies={bodies} fresh={fresh} massReady={massReady} placedPreviewEnabled={placedPreviewEnabled} decidedShown={decidedShown} setDecidedShown={setDecidedShown} />
          </Suspense>
        ) : null}
        content={
          <Suspense fallback={
            <div className="flex h-full flex-col gap-3 bg-[var(--panel)] p-4 text-xs text-muted-foreground" role="status" aria-busy="true">
              <div className="h-5 w-32 animate-pulse rounded bg-muted/60" />
              <div className="h-20 w-full animate-pulse rounded-lg bg-muted/40" />
              <div className="mt-auto h-16 w-full animate-pulse rounded-lg bg-muted/40" />
            </div>
          }>
            <ChatPanel
              versions={inPlace ? undefined : project.chat}
              scope={inPlace}
              browserSummary={{ doc, bodies, scope: browserSummaryOpen, ready: browserSummaryReady, isCurrent: () => ownsEvaluatedSource() && c.openIntent.current === browserSummaryOpen && !project.opening() }}
              browserProposal={proposalBusy ? undefined : { isIdle: browserProposalIdle, evaluate: partEval, stage: next => browserProposalIdle() && commit(next, false, false, true) }}
              approvalAttachment={approvalAttachments.selected}
              onClearApprovalAttachment={approvalAttachments.clear}
              faceDiagnosis={faceDiagnosis.selected}
              onClearFaceDiagnosis={faceDiagnosis.clear}
              taskRun={inPlace ? undefined : { reopened: reopenedTaskRun, decided: decidedTaskRun, sourceKey: project.taskSourceKey, export: exportTaskRun, start: startTaskRun, stop: stopTaskRun, refresh: refreshTaskRun, rebuild: rebuildTaskRun, observe: observeTaskRunStatus, openCheckpoint: openTaskRunCheckpoint, openBaseline: openTaskRunBaseline, readApproval: readTaskRunApproval, checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, workingVersion: saveAcceptanceScope, review: reviewTaskRun, modelViewBlocked: !reviewView }}
              onRunning={setChatRunning}
              onRowFiles={files => { if (files === chatRowFiles.current || (files && !isPersonRowFiles(files))) return; revokePersonRowFiles(chatRowFiles.current); chatRowFiles.current = files; }}
              base={() => prefixDoc(doc, marker ?? doc.nodes.length)}
              evaluate={d => engine.part(d, revision.current++, 'agent').then(r => (r.ok ? r.bodies : null))}
              check={partEval}
              blocked={null}
              modeGuidance={chatAndHealth.chatModeGuidance}
              studioContext={chatAndHealth.readStudioTurnContext}
              captureViewport={chatAndHealth.captureLiveViewport}
              onPreview={sketch || active ? () => {} : (nextBodies, nextDoc) => {
                setPreviewBodies(nextBodies);
                setChatPreviewDoc(nextBodies ? (nextDoc ?? null) : null);
              }}
              {...chatAndHealth.chatTurnActions}
              runtime={aiRuntime}
              onClose={() => setChat(false)}
              context={chatAndHealth.chatContext}
              attachments={c.chatAttachments}
              onRemoveAttachment={c.removeChatAttachmentById}
              onClearAttachments={c.clearAllChatAttachments}
              composerFocusToken={c.chatComposerFocusToken}
              outbox={chatOutbox}
              onOutboxSent={id => setChatOutbox(o => (o?.id === id ? null : o))}
              proposals={doc.proposals}
              proposalStale={isStale}
              proposalBusy={proposalBusy}
              onAcceptProposal={p => void acceptIt(p)}
              onRejectProposal={rejectIt}
              canUndo={!historyControls.undo.disabled}
              onUndo={() => historyControls.replay(false)}
              onExploreVariants={prompt => variantExplorer.openExplorer(prompt)}
              versionChatSync={c.versionChatSync}
              onOpenAgentMcpSetup={openAgentMcpSetup}
              developerMode={developerMode}
              onSwitchToInspector={() => {
                setChat(false);
                layout.setDockCollapsed(false);
                if (!dockDocked) layout.setDockSheet(true);
              }}
            />
          </Suspense>
        }
      />
      {agentMcpSetupOpen && (
        <Suspense fallback={null}>
          <AgentMcpSetupDialog
            open={agentMcpSetupOpen}
            onClose={() => setAgentMcpSetupOpen(false)}
            projectName={fileName}
            liveBridgeFileName={mcpLive.fileName}
          />
        </Suspense>
      )}
      {pluginsOpen && (
        <Suspense fallback={null}>
          <PluginMarketplaceDialog
            open={pluginsOpen}
            onClose={() => setPluginsOpen(false)}
            doc={doc}
            onCommitDoc={next => {
              commit(next);
              return true;
            }}
            onFrameViewport={() => {
              window.setTimeout(() => viewport.current?.fit(), 180);
            }}
            deepLinkPluginId={deepLinkPluginId}
            onConsumeDeepLink={consumeDeepLinkPlugin}
            devPluginUrl={devPluginQuery?.ok ? devPluginQuery.url : null}
            devPluginError={devPluginQuery && !devPluginQuery.ok ? devPluginQuery.reason : null}
            onConsumeDevPlugin={consumeDevPlugin}
            developerMode={developerMode}
            onOpenLabsDrawer={openVerificationLabs}
            onNotice={notice => setToast(notice)}
          />
        </Suspense>
      )}
      </KeymapProvider>
    </div>
  );
}

export function App() {
  const store = useMemo(() => createStudioStore(), []);
  return (
    <StudioLocaleProvider>
      <StudioStoreProvider store={store}>
        <Suspense
          fallback={(
            <div
              className="studio ia-3panel"
              data-studio-boot-shell="true"
              style={{ width: '100vw', height: '100vh', background: 'var(--studio-canvas, #1a1d21)' }}
            />
          )}
        >
          <StudioShell />
        </Suspense>
      </StudioStoreProvider>
    </StudioLocaleProvider>
  );
}
