import { useRef } from 'react';
import type { QuickDrawTool } from '../../sketch/modelessQuickDraw';
import type { StudioLateBridgeRefs, StudioSessionOptions } from './session/studioSessionTypes';
import { useStudioCoreBootstrap } from './session/useStudioCoreBootstrap';
import { useStudioDocumentLifecycle } from './session/useStudioDocumentLifecycle';
import { useStudioEvaluationAndCommits } from './session/useStudioEvaluationAndCommits';
import { useStudioTnpAndCommands } from './session/useStudioTnpAndCommands';
import { useStudioSketchAndGestures } from './session/useStudioSketchAndGestures';
import { useStudioPickingAndDocuments } from './session/useStudioPickingAndDocuments';
import { useStudioWorkspaceAndExport } from './session/useStudioWorkspaceAndExport';
import { useStudioPrintAndKeyboard } from './session/useStudioPrintAndKeyboard';
import { useStudioSimulationAndHandles } from './session/useStudioSimulationAndHandles';
import { useStudioViewportAndBrowser } from './session/useStudioViewportAndBrowser';
import { useStudioSweepAndEdgeActions } from './session/useStudioSweepAndEdgeActions';
import { useStudioVersionAndHud } from './session/useStudioVersionAndHud';
import { useStudioTabsAndLabs } from './session/useStudioTabsAndLabs';

/**
 * Primary CAD Studio orchestration hook backed by the unified 5-slice `StudioStore` (#915).
 * Delegates domain responsibilities to cohesive session sub-hooks under `./session/`
 * while preserving identical hook call order, runtime behavior, and public API.
 */
export function useStudioSessionController(options?: StudioSessionOptions) {
  const lateRefs = useRef<StudioLateBridgeRefs>({
    replaceDoc: () => false,
    clearReferenceChoices: () => {},
    setCompareBase: () => {},
    commitParts: () => false,
    explodeSketchText: () => false,
    getEvaluatedSkeletonSel: () => [],
    start: () => false,
    viewActions: {
      restoreHiddenUnderCursor: () => {},
      peekFromKeyboard: () => {},
      togglePeekHidden: () => {},
      toggleIsolateSelection: () => {},
    },
    setFlatView: () => {},
    toggleSheetUnfold3D: () => {},
    setQuickstartDismissed: () => {},
    showLeftTab: () => {},
  });

  const core = useStudioCoreBootstrap({  });
  const lifecycle = useStudioDocumentLifecycle({ options, core, lateRefs });
  const evalAndCommits = useStudioEvaluationAndCommits({ core, lifecycle });
  lateRefs.current.setCompareBase = evalAndCommits.setCompareBase;
  lateRefs.current.commitParts = evalAndCommits.commitParts;
  const tnpAndCommands = useStudioTnpAndCommands({ core, lifecycle, evalAndCommits, lateRefs });
  lateRefs.current.start = tnpAndCommands.start;
  const sketchAndGestures = useStudioSketchAndGestures({ options, core, evalAndCommits, tnpAndCommands, lateRefs });
  lateRefs.current.explodeSketchText = () => sketchAndGestures.sketchSession.sketchActions.explodeSketchText();
  const pickingAndDocuments = useStudioPickingAndDocuments({ options, core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, lateRefs });
  lateRefs.current.replaceDoc = pickingAndDocuments.replaceDoc;
  lateRefs.current.getEvaluatedSkeletonSel = () => pickingAndDocuments.evaluatedSkeletonSel;
  lateRefs.current.setFlatView = pickingAndDocuments.setFlatView;
  lateRefs.current.toggleSheetUnfold3D = pickingAndDocuments.toggleSheetUnfold3D;
  const workspaceAndExport = useStudioWorkspaceAndExport({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments });
  lateRefs.current.clearReferenceChoices = workspaceAndExport.clearReferenceChoices;
  const printAndKeyboard = useStudioPrintAndKeyboard({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, workspaceAndExport });
  lateRefs.current.viewActions = printAndKeyboard.viewActionsRef.current;
  const simulationAndHandles = useStudioSimulationAndHandles({ core, lifecycle, evalAndCommits, tnpAndCommands, pickingAndDocuments, workspaceAndExport, printAndKeyboard, lateRefs });
  const viewportAndBrowser = useStudioViewportAndBrowser({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, workspaceAndExport, printAndKeyboard, simulationAndHandles });
  lateRefs.current.viewActions = printAndKeyboard.viewActionsRef.current;
  const sweepAndEdgeActions = useStudioSweepAndEdgeActions({ core, evalAndCommits, tnpAndCommands, sketchAndGestures, simulationAndHandles });
  const versionAndHud = useStudioVersionAndHud({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, printAndKeyboard, viewportAndBrowser, sweepAndEdgeActions });
  lateRefs.current.setQuickstartDismissed = versionAndHud.setQuickstartDismissed;
  const tabsAndLabs = useStudioTabsAndLabs({ core, lifecycle, evalAndCommits, sketchAndGestures, pickingAndDocuments, viewportAndBrowser, versionAndHud });
  lateRefs.current.showLeftTab = tabsAndLabs.showLeftTab;

  const {
    doc, fileName, dirty, docGeneration, marker, bodies, busy, lastMs, workerSession, workerFailure, inPlace, askDiscard, parameterEdit, candidateReview, checkpointReview, instanceBodies, selection, instanceSel, directSel, renaming, expanded, workspace, leftPanelTab, manufactureTab, quickFitMode, quickFitPreset, rendering, drawing, time, playing, ortho, fov, ao, viewBackend, previewMode, clearanceNear, camOptions, pmiEnabled, isolatedInstances, isolatedBodyKeys, isolationContextMode, peekHiddenActive, analysis, surfaceAnalysisSettings, mapKind, mouldResult, mouldSpread, inertiaAt, showBox, menu, benchCloud, paramsOpen, libraryOpen, bomOpen, rebuildOpen, variantsOpen, versionsOpen, cutListView, help, palette, historyOpen, failingOnly, decidedShown, sketch, previewBodies, cutDraft, historyMenu, objectSnapKinds, selectedOriginPlane, setSelectedOriginPlane, dragOverlay, chatRunning, chatOutbox, reopenedTaskRun, decidedTaskRun, setFileName, setDirty, setMarker, setAskDiscard, docNow, markerNow, bodiesRef, inPlaceNow, workerSessionNow, setSelection, setInstanceSel, setDirectSel, setSkeletonSel, setRenaming, setExpanded, setWorkspace, setLeftPanelTab, setTime, setPlaying, setOrtho, setFov, setAo, setViewBackend, setClearanceNear, setPmiEnabled, setIsolatedInstances, setIsolatedBodyKeys, setIsolationContextMode, setPeekHiddenActive, setAnalysis, setSurfaceAnalysisSettings, setMapKind, setMouldSpread, setInertiaAt, setShowBox, setMenu, setParamsOpen, setLibraryOpen, setBomOpen, setRebuildOpen, setVariantsOpen, setCutListView, setHelp, setPalette, setHistoryOpen, setFailingOnly, setDecidedShown, setPreviewBodies, setCutDraft, setHistoryMenu, setObjectSnapKinds, setToast, setChatRunning, setChatOutbox, openIntent, shownVariant, revision, sketchGeneration, turnFrom, chatRowFiles, engine, viewport, setSketch, midpointSketch, insetRelink, cancelNativeReview, discardDirectCandidateRef, saveAcceptanceScope, discardRouteRef, clearOwnedNotice, canChangeDocument, setDoc, setRedo, active, activeStore, setActive, constraintInspection, editNode, setEditNode, nodeEditorDraft, reportNodeEditorDraft, openFromHistory, closeHistoryEditor, workspaceModeExit, sketchModeButton, routeContext, routePanelOpen, setRoutePanelOpen, routeCreate, setRouteCreate, routeMove, routeSelected, routePhase, setRoutePhase, routeError, routeViewDoc, discardRoute, selectRouteBundle, createRoute, previewRoute, changeRouteMove, applyRoute, detachRoute, massReady, layout, chat, setChat, cursorSink, onCursor,
  } = core;
  const {
    refProblems, recovery, project, approvalAttachments, embedConfig, activeSlotTitleOverride, setActiveSlotTitleOverride, labsDemoOrigin, effectiveTopBarFileName, tabSessionBridgeRef,
  } = lifecycle;
  const {
    printEnabled, camEnabled, theme, setTheme, pickFilter, setPickFilter, cyclePickFilter, dragSelectMode, setDragSelectMode, sharpEdgeAngle, setSharpEdgeAngle, snapStep, cycleSnapStep, browserOpen, setBrowserOpen, toggleBrowser, material, setMaterial, showDeveloperLabs, setShowDeveloperLabs, quickstartHiddenOnStartup, setQuickstartHiddenOnStartup, customPrinters, choosePreview, rebuildStore, printing, viewAnalysis, section, setSection, sectionFacePick, setSectionFacePick, measure, setMeasure, cageEd, cageInputActive, sketch3dInputActive, skel, compareBase, setCompareBase, compareOverlay, editChangeDiff, bearingEditor, instanceEdit, setInstanceEdit, bearingEditScope, evaluateVersion, variants, shownDoc, evaluated, commandDoc, render, evalProgress, fresh, modelUnavailable, sectionExclusionControls, namesDoc, nativeVertexReady, ctx, evaluatedRef, ownsEvaluatedSource, interference, keepLaterOnRollback, setKeepLaterOnRollback, pushUndo, commit, commitFitTables, commitRender, commitPrintPreview, commitPrintDirection, commitDrawing, stageFeatureCandidate, commitDirect, applyRoundedInsetEdit, commitInstances, commitParts, commitAssembly, patternEdit, deleteCut, meshAssembly, sceneInstanceBodies, renderGeometryReady, placedBusy, cutEditor, assembly, poleEditor, robotMotion, workspaceCloud, pickInstanceRow, stepsShown, openSteps, stepsDisp, stepsPanel, contactStop, instDrag, instGizmo, directInstanceDrag, cpuInstanceSection, instancePreview, stepConnVisuals, insertPart, playbackMetricBindings, setPlaybackMetricBindings, assemblyTimeline, commitAssemblyTimeline, play, videoBusy, recordVideo, exportRenderVideo, exportImage, renderTimeScale, setRenderTimeScale, includeRenderTimeScaleOverlay, setIncludeRenderTimeScaleOverlay, renderShots, smartEdgeMode, setSmartEdgeMode, smartFaceMode, setSmartFaceMode, pendingSketchPlanePick, cancel, openRoute,
  } = evalAndCommits;
  const {
    tnpReviewState, setTnpReviewFromRematch, reopenTnpReview, dismissTnpReview, hoverTnpCandidate, rebindTnpCandidate, autoReattachAllTnpNeedsReview, acceptTnpAutoHealed, acceptAllTnpAutoHealed, revertTnpAutoHealed, discardFeatureDraft, apply, uploadFont, activateDomainPack, toggleDomainPack, activeDomainPacks, repeatFeedback, start, readFeatureTransitionDraft, openHistoryFeature, vertexExtrude, matchBoxDimensions, toolDragStart, toolDragEnd, onSpot, editInstanceRow,
  } = tnpAndCommands;
  const {
    modelWheelZoom, navigationPreferences, mouseGesturePreferences, repeatShortcutPref, keymapPreferences, navPrefsOpen, setNavPrefsOpen, navPrefsTab, setNavPrefsTab, openPreferencesDialog, spacePanActive, quickMeasurement, pendingAutoPathEditTarget, consumeAutoPathEditTarget, embeddedSweepSession, sketchSession, lookAtSketchPlane, quickDrawSession, setQuickDrawSession, quickDrawRegionSummary, quickDrawHasClosedProfile, canStartQuickDraw, clearPreviewBodies, previewTransientDoc, startQuickDrawOnFace, commitQuickDrawSolid, launchQuickDrawDragHandle, promoteQuickDrawToFull2D, cancelQuickDraw, selectSketchTool, toggleSketchConstruction, repeatLastCommand, lastRepeatableTarget, invokeGestureCommand, gestureSlotAvailability, referenceCanvases,
  } = sketchAndGestures;
  const {
    retargetActiveSweep, readAlignHistoryTargets, replaceRevolveAxis, startRevolveAxisReplacement, editPivotFace, historyEndpointLocations, filletEndpointLocations, publishFilletStations, changeFillet, removeFilletEdge, selectAllBodyEdges, toggleTangentPropagation, locateFilletEdge, finishEdgeEditor, shellFaceEditor, edgeReplacement, shellFaceReplacement, replacementEndpointLocations, displayedFilletEndpoints, placedMeasureContext, placedMeasureContextReady, selectOther, setSelectOther, selectOtherHover, setSelectOtherHover, openSelectOther, startInPlace, confirmSketchPlanePick, confirmSketchConstructionPlanePick, pickConstructionPlane, doubleClickConstructionPlane, cancelSketchPlanePick, swapCombineBodies, removeShellOpenFace, pickProfile, freeSketches, innerSteps, profiles, skeletonItems, skeletonBounds, evaluatedSkeletonSel, pickSkeleton, toggleSkeletonHidden, slow, toast, cancelWork, deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, cascade, setCascade, deleteCascade, deleteSelection, sketchSection, replaceDoc, finishInPlaceSession, cancelInPlaceSession, unfoldedSheetKeys, toggleSheetUnfold3D, setFlatView, loadBendTable, flatPattern, open, save, makeVersion, saveShared, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun, rebuildTaskRun, observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval, checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, reviewTaskRun, decideTaskRunCandidate, cancelLocalCandidateReview, meshImport, editRepair, dxfAsk, setDxfAsk, confirmDxfImport, meshAsk, stage, stageProgress, repairAsk, stopStage, refLocal, refErrors, refPending, keepoutVerdicts, spec, specRunning, specStale, proposals, ghost, proposalOverlay, proposalBusy, isStale, partEval, acceptIt, rejectIt, heldDraftFace, proposalReviewRecovery, setRequirement, answerQuestions, acceptAll, refTool, addDrawingFile, addReferenceFile, placeRef, removeRef, confirmBrief, startTool,
  } = pickingAndDocuments;
  const {
    selectManufactureTab, requestWorkspace, requestSketchWorkspace, historyAlign, nodeEditorPreview, oppositeRadiusPreview, inspection, referenceBrowser, refMarks, refChoices, referenceLabels, previewReference, settleRef, showRefChoices, referencePreview, clearReferencePreview, receiveReferenceLabels, exportSketchDxf, explodeTextNode, modelExports, stepAsk, stlAsk, askStlExport, exportStepFile, exportQuote, exportThreeMf, historyControls,
  } = workspaceAndExport;
  const {
    chatAttachments, chatComposerFocusToken, attachChatAttachments, removeChatAttachmentById, clearAllChatAttachments, attachSelectionToAi, spatialPinPrompt, applyPrintFace, applyPrintFaceSelection, resetBodyPrintFace, printPlacement, printPrinterControls, printFaceControls, finishAndExtrudeRef,
  } = printAndKeyboard;
  const {
    drawnBodies, shownBodies, animatedOffsets, bodyColors, bodyMaterials, bodyLookKeys, hiddenBodies, docGhostBodies, bodyOpacities, faceColors, placeSkip, isolatedBodies, placeOnFace, isoclines, mouldShown, mapUnavailableReason, mapNote, dfmSummary, simulationMode, setSimulationMode, advancedStudy, dynamicsTransforms, setDynamicsTransforms, simulationOutcome, simulationOverlayEnabled, setSimulationOverlayEnabled, feaDeformScale, setFeaDeformScale, feaCustomLegendRange, setFeaCustomLegendRange, feaProbePoint, setFeaProbePoint, twinReplayIndex, setTwinReplayIndex, commitSimulationStudy, runSimulationSolve, clearSimulationResults, digitalTwinSession, scalarMaps, mapLegend, mapScope, sectionBox, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, sectionClip, sectionLiveView, sectionHatchLines, sectionDrag, sectionViews, filletPickedEdgeHighlight, filletBottleneckHighlight, liveMeasurement, tnpGhostTargets, rebindTnpGhost, viewportSelection, viewBodies, bridge, directFill, viewportDirect, sectionVertex, promotedVariables, gizmo, dragTransforms, measurementReadouts, usesNativeCrossings, crossingBodies, sketchGhost, viewportGhost, smartDirectSpecs, handles, effectiveCoupledTransforms, cameraEye, mapHoverOwner, mapHoverStore, setMapHover, rowHoverStore, setRowHover, groupMoveBlocked, nestedPartPanel, faceDiagnosis, threads, distanceMatePreview, placedPreviewEnabled, versionsVisible, openProposals, decidedProposals, chatColumnShown, leftPanelHidden, leftPanelMaxWidth, leftPanelEffectiveWidth, leftPanelWidth, dockHidden, dockDocked, reviewView, candidateAvailable, hideCandidatePreview, toggleCandidatePreview, viewportInstances, viewportPlacements, placedSketchSnaps,
  } = simulationAndHandles;
  const {
    modelSelection, hoverBodyStore, regions, routeGizmo, viewportUnderlays, selBodies, edgeInspection, directCurveVisible, directCurvature, clearanceReason, clearanceDisplay, clearanceLabels, clearanceDoc, clearanceMotions, clearanceStampedResult, printOptions, printReason, printWarnings, printScopeHint, printState, printDisplay, camReason, camState, camDisplay, patchCam, pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, pmiItems, pmiSelected, pickAnnotation, viewDisplay, clearAnalysisOverlayForDisplayMode, displayScopeReason, effectiveDisplayMode, isolationSelection, isolationBodySelection, isolationReason, toggleIsolateSelection, hiddenCursorInstances, peekHitStore, setPeekHit, restoreHiddenTarget, restoreHiddenUnderCursor, togglePeekHidden, bodyNames, pickSelectOtherCandidate, browserPlacement, dockEdge, historyLeft, historyLayout, midpointReview, insetReview, openFeatureEditor, browserActions, insetSource, parameterActions, drivenState, effectiveParameters, playbackMetricMeasurements, playbackMetricSources, highlightedUsage, highlightedReaders, submitDriven, selectParameterUsage, selectAllParameterUsages,
  } = viewportAndBrowser;
  const {
    selectedSketchEdgeCount, extrudePickedSketchEdges, openEmbeddedSweepPathEditor, liftSweepPathTo3D, createSweepFromSelectedEdges, edgeSourceSketch, editSelectedEdgeSourceSketch, vertexPlanarFace, start3DSketchAtSelectedVertex, startHoleAtSelectedVertex, create3DLineFromSelectedVertices, create3DPipeFromSelectedVertices, measureSelectedVerticesDistance, createThreePointPlaneAndSketch, createSweepFrom3DSkeleton, createOpenPathSweepFromDocSketch, launchOpenPathSweepFromSketch, editOpenPathSweepSection, detachOpenPathSweep,
  } = sweepAndEdgeActions;
  const {
    versionChatSync, versionActions, applyHoleOptions, applyBoxPreset, setHudExpressionDraft, applyHud, changeHudValue, patchHudValues, dragHudSlider, loadHoleFastenerSizes, featureDiagnostic, aiRuntime, setQuickstartDismissed, setSurfacedParams, chatPreviewDoc, setChatPreviewDoc, chatAndHealth, documentEntry,
  } = versionAndHud;
  const {
    openLeftTab, showLeftTab, selectQuickFitPreset, enterQuickFit, exitQuickFit, resetQuickFit, copyQuickFitShareLink, showQuickstart, handleQuickstartPrompt, handleQuickstartCard, handleQuickstartDrop, handleViewportDropFiles, activeSurfacedParams, handleQuickParameterChange, switchDocumentTabSlot, commitFromLabs, restoreFromLabsDemo, isLabsDemoOriginIntact, recoveryActions, canExportIges, exportIges, routeAvailable, browserSummaryOpen, browserSummaryReady, browserProposalIdle, openSkeletonEditor, editingModelDim, modelDims, openModelDim, cancelModelDim, commitModelDim, pcbFitOverlayEnabled, setPcbFitOverlayEnabled, pcbStepManifest, pcbFitSpec, setPcbStepManifest, setPcbFitSpec, pcbRevision, hud, handleStepCameraInteract, spacePanProps,
  } = tabsAndLabs;

  return {
    // Store & engine
    engine, viewport, revision, openIntent, layout, chat, setChat,
    // Document state
    doc, docNow, evaluated, evaluatedRef, shownDoc, namesDoc, bodies, bodiesRef, drawnBodies, shownBodies, viewBodies,
    fresh, busy, slow, lastMs, massReady, modelUnavailable, workerFailure, workerSession, workerSessionNow,
    fileName, setFileName, dirty, setDirty, docGeneration, marker, setMarker, markerNow, keepLaterOnRollback, setKeepLaterOnRollback, inPlace, inPlaceNow,
    askDiscard, setAskDiscard, parameterEdit, shownVariant, refProblems,
    // Selection & UI state
    selection, setSelection, instanceSel, setInstanceSel, directSel, setDirectSel,
    skeletonSel: evaluatedSkeletonSel, setSkeletonSel, skeletonItems, skeletonBounds, pickSkeleton, toggleSkeletonHidden, openSkeletonEditor,
    rowHoverStore, hoverBodyStore, setRowHover,
    renaming, setRenaming, expanded, setExpanded, selBodies,
    rendering, drawing, workspace, setWorkspace, leftPanelTab, setLeftPanelTab, openLeftTab, showLeftTab,
    leftPanelWidth, leftPanelEffectiveWidth, leftPanelMaxWidth, leftPanelHidden, manufactureTab, selectManufactureTab,
    activeDomainPacks, toggleDomainPack, activateDomainPack,
    quickFitMode, quickFitPreset, enterQuickFit, exitQuickFit, selectQuickFitPreset, resetQuickFit, copyQuickFitShareLink,
    time, setTime, playing, setPlaying, turnFrom, ortho, setOrtho, fov, setFov, ao, setAo,
    viewBackend, setViewBackend, previewMode, choosePreview, clearanceNear, setClearanceNear,
    camOptions, pmiEnabled, setPmiEnabled, isolatedInstances, setIsolatedInstances,
    isolatedBodies, isolatedBodyKeys, setIsolatedBodyKeys, isolationBodySelection, isolationContextMode, setIsolationContextMode,
    peekHiddenActive, setPeekHiddenActive, peekHitStore, setPeekHit, hiddenCursorInstances, restoreHiddenTarget,
    restoreHiddenUnderCursor, togglePeekHidden, toggleIsolateSelection,
    docGhostBodies, bodyOpacities, viewportGhost,
    analysis, setAnalysis, surfaceAnalysisSettings, setSurfaceAnalysisSettings, viewAnalysis, mapKind, setMapKind, mouldResult, mouldSpread, setMouldSpread,
    inertiaAt, setInertiaAt, showBox, setShowBox, menu, setMenu, benchCloud,
    selectOther, setSelectOther, selectOtherHover, setSelectOtherHover, openSelectOther, pickSelectOtherCandidate, bodyNames,
    paramsOpen, setParamsOpen, libraryOpen, setLibraryOpen, bomOpen, setBomOpen,
    rebuildOpen, setRebuildOpen, variantsOpen, setVariantsOpen, versionsOpen, cutListView, setCutListView,
    help, setHelp, palette, setPalette, historyOpen, setHistoryOpen, failingOnly, setFailingOnly,
    decidedShown, setDecidedShown, browserOpen, setBrowserOpen, toggleBrowser, theme, setTheme,
    pickFilter, setPickFilter, cyclePickFilter, dragSelectMode, setDragSelectMode, sharpEdgeAngle, setSharpEdgeAngle,
    snapStep, cycleSnapStep, contactStop, material, setMaterial,
    // Command, sketch, notices
    active, activeStore, setActive, sketch, setSketch, sketchGeneration, sketchModeButton,
    previewBodies, setPreviewBodies, clearPreviewBodies, previewTransientDoc, chatPreviewDoc, setChatPreviewDoc, cutDraft, setCutDraft, historyMenu, setHistoryMenu,
    objectSnapKinds, setObjectSnapKinds, toast, setToast, clearOwnedNotice,
    // Actions & controllers
    canChangeDocument, pushUndo, clearRedo: () => setRedo([]), setDoc, replaceDoc, commit, commitRender, commitPrintPreview, commitPrintDirection,
    commitDrawing, commitDirect, commitFitTables, commitInstances, commitParts, commitAssembly,
    stageFeatureCandidate, applyRoundedInsetEdit,
    start, startTool, cancel, apply, uploadFont, applyHoleOptions, loadHoleFastenerSizes, applyBoxPreset, changeHudValue, patchHudValues, dragHudSlider, setHudExpressionDraft, applyHud,
    smartEdgeMode, setSmartEdgeMode, smartFaceMode, setSmartFaceMode, smartDirectSpecs,
    selectedSketchEdgeCount, extrudePickedSketchEdges,
    changeFillet, removeFilletEdge, selectAllBodyEdges, toggleTangentPropagation, locateFilletEdge, filletEndpointLocations, displayedFilletEndpoints,
    filletPickedEdgeHighlight, filletBottleneckHighlight, replacementEndpointLocations, historyEndpointLocations, publishFilletStations,
    toolDragStart, toolDragEnd, onSpot, placeOnFace,
    sketchSession, referenceCanvases, constraintInspection, usesNativeCrossings, crossingBodies, placedSketchSnaps, sketchGhost,
    editNode, setEditNode, selectedOriginPlane, setSelectedOriginPlane, openFeatureEditor, nodeEditorDraft, reportNodeEditorDraft, openFromHistory, closeHistoryEditor,
    openHistoryFeature, readFeatureTransitionDraft, historyControls, historyLayout,
    deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, cascade, setCascade, deleteCascade, deleteSelection,
    workspaceModeExit, requestWorkspace, requestSketchWorkspace,
    project, versionsVisible, compareBase, setCompareBase, compareOverlay, editChangeDiff, evaluateVersion, checkpointReview,
    versionActions, candidateReview, candidateAvailable, hideCandidatePreview, toggleCandidatePreview,
    cancelLocalCandidateReview, decideTaskRunCandidate,
    open, save, makeVersion, saveShared, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun,
    rebuildTaskRun, observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval,
    checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, reviewTaskRun,
    meshImport, editRepair, meshAsk, repairAsk, dxfAsk, setDxfAsk, confirmDxfImport, stage, stageProgress, evalProgress, stopStage, cancelWork,
    modelExports, stepAsk, stlAsk, askStlExport, exportStepFile, exportQuote, exportThreeMf,
    canExportIges, exportIges, exportSketchDxf, explodeTextNode,
    documentEntry, recovery, recoveryActions, tabSessionBridgeRef, switchDocumentTabSlot,
    labsDemoOrigin, commitFromLabs, restoreFromLabsDemo, isLabsDemoOriginIntact,
    activeSlotTitleOverride, setActiveSlotTitleOverride, effectiveTopBarFileName,
    startInPlace, finishInPlaceSession, cancelInPlaceSession,
    flatPattern, loadBendTable, setFlatView, unfoldedSheetKeys, toggleSheetUnfold3D,
    variants, rebuildStore, parameterActions, drivenState, promotedVariables, effectiveParameters, highlightedUsage, highlightedReaders, selectParameterUsage, selectAllParameterUsages, submitDriven,
    assembly, instanceBodies, sceneInstanceBodies, placedBusy, bearingEditor, instanceEdit, setInstanceEdit, cutEditor, deleteCut, patternEdit,
    insertPart, pickInstanceRow, editInstanceRow, stepsShown, openSteps, stepsPanel, stepsDisp, stepConnVisuals, onStepCameraInteract: handleStepCameraInteract,
    nestedPartPanel, faceDiagnosis, groupMoveBlocked, instDrag, instancePreview, coupledInstanceTransforms: effectiveCoupledTransforms, cpuInstanceSection, instGizmo, directInstanceDrag,
    robotMotion, workspaceCloud,
    render, renderGeometryReady, renderShots, play, videoBusy, recordVideo, exportRenderVideo, exportImage,
    renderTimeScale, setRenderTimeScale, includeRenderTimeScaleOverlay, setIncludeRenderTimeScaleOverlay,
    assemblyTimeline, commitAssemblyTimeline,
    playbackMetricBindings, setPlaybackMetricBindings, playbackMetricMeasurements, playbackMetricSources,
    routePanelOpen, setRoutePanelOpen, routeAvailable, routeContext, routeViewDoc, routePhase,
    routeCreate, setRouteCreate, routeMove, routeSelected, routeError, routeGizmo,
    openRoute, discardRoute, discardRouteRef, setRoutePhase, changeRouteMove, selectRouteBundle,
    createRoute, previewRoute, applyRoute, detachRoute,
    poleEditor, directCurveVisible, directCurvature, bridge, directFill, viewportDirect, viewportUnderlays,
    cageInputActive, cageEd, sketch3dInputActive, skel,
    interference, measure, setMeasure, liveMeasurement, measurementReadouts, placedMeasureContext, placedMeasureContextReady,
    edgeInspection, vertexExtrude, matchBoxDimensions,
    commandDoc, ctx, discardFeatureDraft, retargetActiveSweep, replaceRevolveAxis, startRevolveAxisReplacement, editPivotFace,
    insetSource, insetRelink, insetReview, midpointSketch, midpointReview, cancelNativeReview,
    historyAlign, nodeEditorPreview, oppositeRadiusPreview, readAlignHistoryTargets,
    heldDraftFace, shellFaceEditor, shellFaceReplacement, finishEdgeEditor, edgeReplacement,
    tnpReview: {
      items: tnpReviewState.items,
      open: tnpReviewState.open,
      setFromRematch: setTnpReviewFromRematch,
      reopen: reopenTnpReview,
      hoverCandidate: hoverTnpCandidate,
      rebindCandidate: rebindTnpCandidate,
      autoReattachAllNeedsReview: autoReattachAllTnpNeedsReview,
      acceptAutoHealed: acceptTnpAutoHealed,
      acceptAllAutoHealed: acceptAllTnpAutoHealed,
      revertAutoHealed: revertTnpAutoHealed,
      dismiss: dismissTnpReview,
      ghostTargets: tnpGhostTargets,
      rebindGhost: rebindTnpGhost,
    },
    quickDraw: {
      session: quickDrawSession,
      canStart: canStartQuickDraw,
      hasClosedProfile: quickDrawHasClosedProfile,
      regionCount: quickDrawRegionSummary?.regionCount ?? 0,
      totalAreaMm2: quickDrawRegionSummary?.totalAreaMm2 ?? 0,
      start: startQuickDrawOnFace,
      setHeight: (heightMm: number) => setQuickDrawSession(prev => (prev ? { ...prev, heightMm } : prev)),
      selectTool: (tool: QuickDrawTool) => selectSketchTool(tool),
      lookNormal: lookAtSketchPlane,
      promoteToFullSketch: promoteQuickDrawToFull2D,
      commitSolid: commitQuickDrawSolid,
      launchDragHandle: launchQuickDrawDragHandle,
      cancel: cancelQuickDraw,
    },
    discardDirectCandidateRef, bearingEditScope, ownsEvaluatedSource, nativeVertexReady,
    inspection, viewDisplay, clearAnalysisOverlayForDisplayMode, effectiveDisplayMode, displayScopeReason, isolationSelection, isolationReason,
    animatedOffsets, bodyColors, bodyMaterials, bodyLookKeys, hiddenBodies, faceColors, placeSkip,
    scalarMaps, isoclines, mouldShown, mapLegend, mapUnavailableReason, mapNote, dfmSummary, mapScope, mapHoverOwner, mapHoverStore, setMapHover,
    simulationMode, advancedStudy, setSimulationMode, simulationOutcome, simulationOverlayEnabled, setSimulationOverlayEnabled,
    feaDeformScale, setFeaDeformScale, feaCustomLegendRange, setFeaCustomLegendRange, feaProbePoint, setFeaProbePoint,
    dynamicsTransforms, setDynamicsTransforms,
    digitalTwinSession, twinReplayIndex, setTwinReplayIndex,
    commitSimulationStudy, runSimulationSolve, clearSimulationResults,
    section, sectionViews, setSection, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, sectionBox, sectionFacePick, setSectionFacePick,
    sectionClip, sectionLiveView, sectionHatchLines, sectionDrag, sketchSection, cameraEye,
    sectionExclusionControls, sectionVertex,
    viewportSelection, modelSelection, regions, threads, profiles,
    pendingSketchPlanePick, confirmSketchPlanePick, confirmSketchConstructionPlanePick, cancelSketchPlanePick, swapCombineBodies, removeShellOpenFace,
    pickConstructionPlane, doubleClickConstructionPlane,
    modelDims, editingModelDim, openModelDim, commitModelDim, cancelModelDim,
    gizmo, handles, dragTransforms,
    meshAssembly, viewportInstances, viewportPlacements, distanceMatePreview, placedPreviewEnabled,
    clearanceReason, clearanceDisplay, clearanceLabels, clearanceDoc, clearanceMotions, clearanceStampedResult,
    printEnabled, printing, printOptions, printReason, printWarnings, printScopeHint, printState, printDisplay,
    applyPrintFace, applyPrintFaceSelection, resetBodyPrintFace, printFaceControls, printPlacement, printPrinterControls, customPrinters,
    camEnabled, camReason, camState, camDisplay, patchCam,
    pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, pmiItems, pmiSelected, pickAnnotation,
    modelWheelZoom, quickMeasurement, navigationPreferences, mouseGesturePreferences, repeatShortcutPref, keymapPreferences,
    navPrefsOpen, setNavPrefsOpen, navPrefsTab, setNavPrefsTab, openPreferencesDialog, spacePanActive,
    spacePanProps,
    selectSketchTool, toggleSketchConstruction, lookAtSketchPlane, repeatLastCommand, lastRepeatableTarget, repeatFeedback,
    invokeGestureCommand, gestureSlotAvailability,
    cursorSink, onCursor, freeSketches, innerSteps, pickProfile,
    browserPlacement, browserActions, referenceBrowser,
    refLocal, refErrors, refPending, keepoutVerdicts, spec, specRunning, specStale,
    setRequirement, answerQuestions, acceptAll, refTool, addDrawingFile, addReferenceFile,
    placeRef, removeRef, confirmBrief, refMarks, refChoices, referenceLabels,
    previewReference, settleRef, showRefChoices, referencePreview, clearReferencePreview, receiveReferenceLabels,
    proposals, ghost, proposalOverlay, dragOverlay, proposalBusy, isStale, partEval, acceptIt, rejectIt,
    openProposals, decidedProposals, proposalReviewRecovery,
    chatColumnShown, dockHidden, dockDocked, dockEdge, historyLeft,
    chatRunning, setChatRunning, chatOutbox, setChatOutbox, chatRowFiles,
    reopenedTaskRun, decidedTaskRun, approvalAttachments, saveAcceptanceScope, reviewView,
    browserSummaryOpen, browserSummaryReady, browserProposalIdle,
    chatAndHealth,
    chatAttachments,
    versionChatSync,
    chatComposerFocusToken,
    attachChatAttachments,
    attachSelectionToAi,
    removeChatAttachmentById,
    clearAllChatAttachments,
    spatialPinPrompt,
    featureDiagnostic,
    aiRuntime,
    showDeveloperLabs,
    setShowDeveloperLabs,
    quickstartHiddenOnStartup,
    setQuickstartHiddenOnStartup,
    showQuickstart,
    setQuickstartDismissed,
    handleQuickstartPrompt,
    handleQuickstartCard,
    handleQuickstartDrop, handleViewportDropFiles,
    activeSurfacedParams,
    setSurfacedParams,
    handleQuickParameterChange,
    pcbStepManifest,
    setPcbStepManifest,
    pcbFitSpec,
    setPcbFitSpec,
    pcbFitOverlayEnabled,
    setPcbFitOverlayEnabled,
    pcbEnclosureFitReport: pcbRevision.pcbEnclosureFitReport,
    pcbFitValidity: pcbRevision.pcbFitValidity,
    pcbRevisionCandidate: pcbRevision.pcbRevisionCandidate,
    pcbRevisionBusy: pcbRevision.pcbRevisionBusy,
    pcbRevisionError: pcbRevision.pcbRevisionError,
    pcbRevisionResolution: pcbRevision.pcbRevisionResolution,
    pcbRevisionDiff: pcbRevision.pcbRevisionDiff,
    loadPcbRevisionFile: pcbRevision.loadPcbRevisionFile,
    loadPcbRevisionManifest: pcbRevision.loadPcbRevisionManifest,
    clearPcbRevisionCandidate: pcbRevision.clearPcbRevisionCandidate,
    setPcbRevisionTarget: pcbRevision.setPcbRevisionTarget,
    confirmPcbRevisionOriginOffset: pcbRevision.confirmPcbRevisionOriginOffset,
    setPcbRevisionComponentIdentity: pcbRevision.setPcbRevisionComponentIdentity,
    clearPcbRevisionResolution: pcbRevision.clearPcbRevisionResolution,
    applyPcbRevision: pcbRevision.applyPcbRevision,
    rerunPcbFitInspection: pcbRevision.rerunPcbFitInspection,
    embedConfig,
    hud,
    launchOpenPathSweepFromSketch,
    createOpenPathSweepFromDocSketch,
    editOpenPathSweepSection,
    openEmbeddedSweepPathEditor,
    detachOpenPathSweep,
    liftSweepPathTo3D,
    createSweepFrom3DSkeleton,
    createSweepFromSelectedEdges,
    edgeSourceSketch,
    editSelectedEdgeSourceSketch,
    vertexPlanarFace,
    start3DSketchAtSelectedVertex,
    startHoleAtSelectedVertex,
    create3DLineFromSelectedVertices,
    create3DPipeFromSelectedVertices,
    measureSelectedVerticesDistance,
    createThreePointPlaneAndSketch,
    embeddedSweepSession,
    pendingAutoPathEditTarget,
    consumeAutoPathEditTarget,
    finishAndExtrudeRef,
  };
}

export type StudioSessionController = ReturnType<typeof useStudioSessionController>;
