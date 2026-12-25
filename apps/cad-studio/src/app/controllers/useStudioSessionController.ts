import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { applyBeforeUnloadDirtyGuard, formatDocumentWindowTitle } from '../documentDirtyGuard';
import { coilHistoryEditCommand, isParametricCoilNode } from '../coilHistoryEdit';
import { createPatternHistoryEditCommand } from '../mcadAxisUnconstrainedCommands';
import { editCommand } from '@barocss/cad-model/app';
import { withOffsetPlaneEditHandles, withSurfaceEmbossEditHandles, withSurfaceExtrudeEditHandles, withTrimSurfaceEditCommand } from '../../viewport/gizmos/historyEditGizmo';
import { resetSimulateAdvancedResults } from '../workspacePanelSession';
import { WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from '../workspacePaletteCommands';
import {
  buildAutoEnclosureDocForPcb,
  runPcbEnclosureFitCheckForDoc,
  summarizeFitReportClearanceMM,
} from '../pcbEnclosureActions';
import { classifyCommandPrereq } from '../commandPrereq';
import { shouldAutoFitLoadedDocument } from '../projectOpenFit';
import {
  buildOpenPathSweepDocument,
  buildPathPreservingSweepDocument,
  detachSweepToEmbeddedPath,
  findDependentOpenPathSweeps,
  isOpenPathSketchNode,
  readOpenPathSweepMeta,
  shouldAllowOpenSketchForCommand,
  updateEmbeddedPathSweep,
  updateOpenPathSweepSection,
  type OpenPathSweepOptions,
  type OpenPathSweepSectionPatch,
} from '../../sketch/openPathSweepBridge';
import { getSketchShapes } from '../../sketch/sketch2dTransform';
import { translateNoticeText } from '../../i18n/fieldsRibbonI18n';
import { patchCommandFromConstructionPlane, type ConstructionPlaneVisual } from '../../viewport/constructionPlanes';
import { prepareSketchLaunch } from '../../sketch/sketchLaunch';
import type { CadOperationProgress } from '@barocss/cad';
import { resolveOccurrence } from '@barocss/cad-model/assembly';
import {
  type PcbEnclosureFitSpec,
  pcbPopulationManifestProblem,
  type PcbStepManifest,
} from '@barocss/cad-model/assembly';
import { usePcbRevisionController } from './usePcbRevisionController';
import { carrySelection, commands, DRAFT_EDIT, featureOfPick, isExtrudeToFace, isReferencePlaneEdit, patchValues, refOf, selectedBodies, subdNodeOf, withLook, type Command, type Ctx, type Selection, type Values } from '@barocss/cad-model/app';
import { nextUniqueMeshBodyName } from '../../ui/meshToBrepFlowModel';
import { explodeTextNodeInDoc } from '@barocss/cad-model/app';
import { isRefusal } from '@barocss/cad-model/engine';
import { bodyName, lookOf } from '@barocss/cad-model/app';
import {
  allPrinterProfiles,
  assessDocumentPrintBedPlacement,
  assessDocumentPrintFacePlacement,
  bodyPrintFace,
  formatPrintMm,
  isPlanarPrintFaceCandidate,
  printerProfile,
  resetPrintFace,
  setBodyPrintFace,
  type CustomPrinterInput,
  type PrinterProfile,
} from '@barocss/cad-model/mfg';
import type { PrintPrinterControls } from '../../viewport/PrintPanel';
import { planHiddenTargetRestore } from '../hiddenTargetRestore';
import { createMirrorHistoryEditCommand, isMirrorHistoryNode } from '../mirrorHistoryEditEnhance';
import type { HiddenCursorCandidateInstance, HiddenCursorHit } from '../../viewport/hiddenUnderCursor';
import type { SelectOtherCandidate } from '../../viewport/selectOther';
import type { SelectOtherMenuState } from '../../ui/SelectOtherMenu';
import { resolveFaceSourceFeature } from '@barocss/cad-model/app';
import type { StagedDimensionPromotion } from '../expressionReferenceBridge';
import { applyModelSketchDimensionEdit, extractModelSketchDimensions, type ModelSketchDimCallout } from '../../viewport/modelSketchDimensions';
import { placeReference, readReferences } from '@barocss/cad-model/chat/references';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { blobStats, evictBlobs, saveRecoveryBlobs } from '@barocss/cad-model/doc';
import { directNow, loadDirect } from '@barocss/cad-model/engine/directModule';
import { emptyDoc, isEarlierFeaturePatternSource, isFeaturePatternTargetKind, prefixDoc, withNode, type DrivenDimensionSpec, type InspectionView, type ModelNode, type PartInstance, type RenderCamera, type StudioDoc } from '@barocss/cad-model/doc';
import { earlierRectangularCutSource } from '../cutPatternSource';
import { withSectionViews, type SectionView } from '@barocss/cad-model/doc';
import { withInspectionViews } from '@barocss/cad-model/engine';
import { withParameters, type ParameterReader, type ParameterUsageReport } from '@barocss/cad-model/engine';
import { evaluateDrivenDimensionsFromBodies, type ParameterUsage } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { contentKey } from '@barocss/cad-model/engine/evalMemo';
import { evaluationKey } from '@barocss/cad-model/engine';
import type { BodyResult, ProjectedCurveResult } from '@barocss/cad-model/engine';
import { nextSerial } from '@barocss/cad-model/doc';
import { defaultRender, type RenderSettings } from '@barocss/cad-model/doc';
import { resolveShopRows } from '@barocss/cad-model/engine/shopRows';
import { loadUserLibraries, setLibraryStore } from '@barocss/cad-model/library/libraries';
import { processProfile } from '@barocss/cad-model/mfg';
import { resolveSketchDims, startPicking, xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { sketchDxf } from '@barocss/cad-model/sketch/dxf';
import { isCadOpenableFile } from '../../files/importedFilePredicates';
import { finishActiveOpenSketchChain } from '../../sketch/sketchUxV2';
import type { SketchTool } from '@barocss/cad-model/sketch';
import type { Vec3 } from '@barocss/cad-model/engine';
import { pickPlacedPart } from '../../assembly/groundSelection';
import { hostsOf, singleTop, viewportInstanceSelection } from '../../assembly/nestedSelection';
import { useAssembly } from '../../assembly/useAssembly';
import { useInstanceGizmo } from '../../assembly/useInstanceGizmo';
import { buildDistanceMateHandle, distanceMatePreviewTransforms } from '../../assembly/distanceMateHandle';
import { useContactStopController } from '../../viewport/useContactStopController';
import { avoidPlanarCutCylinderTangencyOnDrag } from '../../viewport/holeDragTangentGuard';
import { patternAutoFrameBounds } from '../../viewport/patternAutoFrame';
import { isLocalTaskRunHost, retiresTaskRunReview } from '../../chat/taskRunOffer';
import { useAiRuntime } from '../../chat/useAiRuntime';
import { useApprovalEvidenceAttachment } from '../../chat/useApprovalEvidenceAttachment';
import {
  buildPointAttachment,
  buildSelectionAttachments,
  clearChatAttachments,
  removeChatAttachment,
  upsertChatAttachments,
  type ChatContextAttachment,
} from '../../chat/viewportHandoff';
import { EngineClient, type ProposalOverlay } from '../../engine/client';
import { Lanes } from '../../engine/lanes';
import { useModelExports } from '../../files/useModelExports';
import { useStudioDocumentFiles } from '../../files/useStudioDocumentFiles';
import { columnShown } from '../../layout/ChatColumn';
import { type PreviewMode } from '../../layout/PreviewSection';
import {
  CHAT_DEFAULT,
  computeEffectiveLeftPanelWidth,
  computeMaxLeftPanelWidth,
  LEFT_STRIP,
  shouldAutoCloseChatOnWorkspaceChange,
  useLayout,
} from '../../layout/useLayout';
import { useSkeletonEditor } from '../../skeleton/useSkeletonEditor';
import { createSkeletonSurfacePatchCommand, extractClosed3DSkeletonLoopCurves } from '../../skeleton/skeletonPlanarLoop';
import { build3DSkeletonSweepDocument, lift2DSweepPathTo3D } from '../../skeleton/skeletonCurveBridge';
import { buildSweepFromSelectedEdges, resolveEdgeSourceSketch } from '../selectionFirstEdgeActions';
import {
  build3DLineFromTwoVertices,
  build3DPipeFromTwoVertices,
  buildThreePointPlaneFromVertices,
  measureTwoVertices,
  resolveVertexPlanarFace,
} from '../selectionFirstVertexActions';
import { listSkeletonItems, skeletonBoundsOf } from '../../skeleton/skeletonBounds';
import { clearConstraintInspection, createConstraintInspection } from '../../sketch/constraintInspection';
import { capturePreSketchCamera, planSketchExitCamera } from '../../sketch/sketchCameraLifecycle';
import { createInsetSourceReview } from '../../sketch/insetSourceReview';
import { useInsetRelink } from '../../sketch/useInsetRelink';
import { useMidpointSketch } from '../../sketch/useMidpointSketch';
import { heldDraftFacePreviewClear, heldDraftFaceWorkCurrent } from '../../state/heldDraftFaceSession';
import type { OpenScope } from '../../state/openOwnership';
import { adoptStudioDocument, canChangeStudioDocument } from '../../state/studioDocumentAdoption';
import { createStudioHistoryControls } from '../../state/studioHistoryControls';
import { commitStudioModel } from '../../state/studioModelCommit';
import { useBoxDimensionEntry } from '../../state/useBoxDimensionEntry';
import { useCommandPreview } from '../../state/useCommandPreview';
import { useDirectPoleEditor } from '../../state/useDirectPoleEditor';
import { useDocumentHistoryActions } from '../../state/useDocumentHistoryActions';
import { useFeatureHistory } from '../../state/useFeatureHistory';
import { useFilletEndpointDisplay } from '../../state/useFilletEndpointDisplay';
import { useFitTableCommit } from '../../state/useFitTableCommit';
import { useHeldDraftFace } from '../../state/useHeldDraftFace';
import { createHistoryFeatureNavigation, useHistoryEditorSession } from '../../state/useHistoryEditorSession';
import { useInstanceLooks } from '../../state/useInstanceLooks';
import { useInterferenceCheck } from '../../state/useInterferenceCheck';
import { useLiveMeasurement } from '../../state/useLiveMeasurement';
import { useModelChecks } from '../../state/useModelChecks';
import { useProposalPreview } from '../../state/useProposalPreview';
import { useRenderShots } from '../../state/useRenderShots';
import { useReferenceCanvases } from '../../state/useReferenceCanvases';
import { useRouteBundleEditor } from '../../state/useRouteBundleEditor';
import { useScenePoses } from '../../state/useScenePoses';
import { useSpecificationActions } from '../../state/useSpecificationActions';
import { useStudioCommandApply, type PendingAddedBodyPostApply } from '../../state/useStudioCommandApply';
import { useStudioCommandSession } from '../../state/useStudioCommandSession';
import { useStudioDirectCommit } from '../../state/useStudioDirectCommit';
import { useStudioEvaluatedSource, useStudioModelEvaluation } from '../../state/useStudioModelEvaluation';
import { useStudioWorkerRecovery } from '../../state/useStudioWorkerRecovery';
import { useVariants } from '../../state/useVariants';
import { useVertexExtrudeEntry } from '../../state/useVertexExtrudeEntry';
import { useViewportBodyDetails } from '../../state/useViewportBodyDetails';
import { finishWork, invalidateWork, settleWorkReservation, workEditRefusal, type WorkHistory } from '../../state/workOwnership';
import { createValueStore } from '../../state/valueStore';
import { useStudioDomainSlices } from '../../state/store/useStudioSliceAdapters';
import { useProject } from '../../storage/useProject';
import { useWorkingVersionComparison } from '../../storage/useWorkingVersionComparison';
import { sanitizeSelectionForBodies } from '../tabSwitchSafety';
import { useEditChangeDiff, type EditChangeDiffSource } from '../useEditChangeDiff';
import { useCageEditor } from '../../subd/useCageEditor';
import { validateRenderMeshBuffer } from '../../mesh/solidToMeshCommitGuard';
import { bomHasLinkedHousing } from '../../ui/bomLinkedHousing';
import { browserStore } from '../../ui/browserStore';
import { downloadBytes } from '../../ui/files';
import { rebuildStoreOf } from '../../ui/RebuildPanel';
import { HISTORY_LEFT_RAIL } from '../../ui/useBottomRow';
import { useFeatureHistoryLayout } from '../../ui/useFeatureHistoryLayout';
import { createWorkspaceNavigation, useWorkspaceModeExit } from '../../ui/useWorkspaceModeExit';
import type { Analysis } from '../../viewport/analysis';
import { mapSourceScope } from '../../viewport/mapSourceScope';
import { acceptedPlacedSketchSnaps } from '../../viewport/placedSketchSnaps';
import { withPrintPreviewSettings, type PrintPreviewPatch } from '../../viewport/printSettings';
import { sceneSelection } from '../../viewport/sceneSelection';
import { sewPreviewDirect } from '../../viewport/sewPreviewDirect';
import { useAnalysisMaps } from '../../viewport/useAnalysisMaps';
import { inputFreshnessOf } from '@barocss/cad-model/app';
import { stampStudioFeaResult } from '../resultFreshnessUi';
import type { StudioSimulationOutcome } from '../../viewport/simulationFea';
import { applyScalarMapDeformationAndLegend, type LegendRange } from '../../fea/resultProbe';
import type { buildDigitalTwinReplaySession } from '../../viewport/simulationDigitalTwin';
import type { ScalarMap } from '../../viewport/scalarMaps';
type DigitalTwinReplaySession = ReturnType<typeof buildDigitalTwinReplaySession>;
import type { SimulationStudyDoc } from '@barocss/cad-model/doc';
import { useModelAppearance } from '../../viewport/useModelAppearance';
import { useOwnedScalarHoverStore } from '../../viewport/useOwnedScalarHoverStore';
import { usePlacedCandidatePreview } from '../../viewport/usePlacedCandidatePreview';
import {
  applyCameraPoseToRenderCamera,
  createDefaultAssemblyTimeline,
  readAssemblyTimelineFromDoc,
  writeAssemblyTimelineToDoc,
  type AnimationTimeline,
  type AssemblyTimelineSample,
} from '../../viewport/assemblyTimelineController';
import { axisSection } from '../../viewport/sectionView';
import { useRenderPlayback } from '../../viewport/useRenderPlayback';
import {
  buildUserJointMetricValues,
  evaluatePlaybackMetrics,
  type EvaluatedPlaybackMetric,
  type PlaybackMetricBinding,
  type PlaybackMetricSourceCatalog,
} from '../../viewport/playbackMetricOverlay';
import { useSceneDisplayMode } from '../../viewport/useSceneDisplayMode';
import { useSectionEvaluation } from '../../viewport/useSectionEvaluation';
import { useSectionExclusion } from '../../viewport/useSectionExclusion';
import type { SectionPick } from '../../viewport/useSectionSelection';
import { useSectionState } from '../../viewport/useSectionState';
import { useStudioHistoryHandles } from '../../viewport/useStudioHistoryHandles';
import {
  formatSmartDirectDragLabel,
  V02_DIRECT_MANIPULATION_DRIVER,
  type SmartDirectHandleSpec,
  type SmartEdgePrimaryMode,
  type SmartFacePrimaryMode,
} from '../../viewport/smartDirectManipulator';
import { useStudioLocale } from '../../i18n/StudioLocaleContext';
import { snapHandleValue } from '../../viewport/useCommandGizmos';
import type { FeatureHandle } from '../../viewport/gizmo';
import { useStudioSectionDisplay, useStudioSectionVertex } from '../../viewport/useStudioSectionViewport';
import { useStudioSectionOverlayDevHooks, useStudioViewportDevHooks } from '../../viewport/useStudioViewportDevHooks';
import { useViewportHoleRegions } from '../../viewport/useViewportHoleRegions';
import { useViewportPicking } from '../../viewport/useViewportPicking';
import { useViewportSelectionPresentation } from '../../viewport/useViewportSelectionPresentation';
import { useClearancePreview, useManufacturingPreviews, usePmiPreview } from '../../viewport/useWorkspacePreviews';
import { currentSolidMoveVertices, currentSolidVertexPick } from '../../viewport/vertexPick';
import { snapshotInstanceIsolation, type ViewportHandle } from '../../viewport/Viewport';
import { modelWheelZoomAvailable, useWheelZoomPreference } from '../../viewport/wheelZoomPreference';
import { useNavigationPreferences } from '../../viewport/navigationPreferences';
import {
  useMouseGesturePreferences,
  type GestureActionId,
} from '../../viewport/mouseGestureRing';
import { commandIconName } from '../../ui/commandIcons';
import type { PreferencesDialogTab } from '../../ui/NavigationPreferencesDialog';
import { shownSelection as litSelection } from '../assemblySteps';
import { stepConnectionVisuals } from '../stepConnectionHighlight';
import { bearingFaceInput } from '../bearingEdit';
import { sameMeshes, samePlacement, withMasses } from '../bodyResults';
import { createCommandHudActions } from '../commandHudActions';
import { createCommandReferencePicking } from '../commandReferencePicking';
import type { Active } from '../commandState';
import {
  probeClass1ParametricInverse,
  type StudioDirectInverseState,
} from '../directEditInverseBridge';
import {
  acceptAutoHealedItem,
  applyTnpCandidateRebind,
  extractPendingAutoHealedItemsFromDoc,
  rebindAllNeedsReviewItems,
  resolveTnpCandidateViewportHit,
  revertAutoHealedItem,
  type TnpReviewQueueItem,
} from '../tnpReviewQueue';
import {
  buildTnpGhostTargets,
  resolveActiveTnpViewportSelection,
  type TnpGhostReattachAction,
} from '../tnpGhostOverlay';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../../ui/commandI18n';
import { featureLabel } from '@barocss/cad-model/doc';
import {
  analyzeQuickDrawRegions,
  buildAtomicQuickDrawSolidDoc,
  canQuickDrawOnSelection,
  launchModelessQuickDraw,
  mapKeyToQuickDrawTool,
  promoteQuickDrawToFullSketch,
  type QuickDrawSolidAction,
  type QuickDrawTool,
} from '../../sketch/modelessQuickDraw';
import { curvePatternInputKey, directCommandDocument } from '../directCurveCandidate';
import { createDocumentReplacement } from '../documentReplacement';
import { openAccepted } from '../editInPlace';
import { editInPlaceActions } from '../editInPlaceActions';
import { parseEmbedUrl } from '../embedMode';
import { filletLaunchAvailability, filletType } from '../filletFamily';
import { readFilletPickedEdgeHighlight } from '../filletPickedEdgeHighlight';
import { diagnoseFilletBottleneck, shouldDiagnoseFilletBottleneck } from '../filletTangentAndBottleneck';
import type { PlacedMeasureSource } from '../measureTargets';
import { moveRenderAppearance } from '../moveRenderAppearance';
import { loadRecoveryBlobs } from '@barocss/cad-model/doc';
import { hasRecoverableContent, keepRecovery, settleRecovery, writeRecovery, type Recovery, type RecoveryMeta } from '../recovery';
import { clearSeamlessReloadHandoff, peekSeamlessReloadHandoff, writeSeamlessReloadHandoff } from '../seamlessReloadHandoff';
import { promoteMeasuredVariable, reconcileMeasuredVariables, type PromotedMeasuredVariable } from '../measuredVariablePromotion';
import type { DocumentTabDocTransition, TabSlotSaveIdentity } from '../documentTabDocs';
import {
  REPEAT_LAST_COMMAND_ID,
  isTrackableModelCommandId,
  isTrackableSketchTool,
  useRepeatShortcutPreference,
  type RepeatFeedback,
  type RepeatableModelCommand,
  type RepeatableSketchAction,
  type RepeatableTarget,
} from '../repeatCommand';
import { useKeymapPreferences } from '../commands/useKeymapPreferences';
import { createRoundedInsetHistoryEdit } from '../roundedInsetCommand';
import { sectionSketchAction } from '../sectionSketch';
import { TOOLS, sketchRegion, switchTool } from '../sketchControls';
import { countPickedSketchEdges, type SketchEdgeExtrudeKind } from '../../sketch/sketchEdgeExtrude';
import { createStudioAssemblyCommits, createStudioAssemblyFeatureActions } from '../studioAssemblyChanges';
import { launchStudioCommand, preferredPickFilterForPrereq } from '../studioCommandLaunch';
import { swapCombineTargetAndTool } from '../combineCommand';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { loadStarterCatalogKind, STARTER_CATALOG_LABELS, studioCommandAvailability } from '../starterCatalogs';
import { BROWSER_PLACEMENT, PALETTE_EXTRA, emptySel } from '../studioConstants';
import { createStudioDocumentEntryActions, studioDocHasAuthoredContent } from '../studioDocumentEntryActions';
import { createStudioFilletPicking } from '../studioFilletPicking';
import { retireDocumentOpenNotice, retireStudioNotice, type StudioNotice } from '../studioNotice';
import { createStudioParameterActions } from '../studioParameterActions';
import { useStudioPartInsertion } from '../studioPartInsertion';
import { createStudioProjectCallbacks } from '../studioProjectCallbacks';
import {
  computeVersionRestoreProvenance,
  type VersionChatRestoreMode,
  type VersionChatRestoreProvenance,
  type VersionChatRestoreReceipt,
} from '../../storage/versionChatContext';
import type { StudioMessage } from '../../chat/transport';
import { createStudioRecoveryActions, useStudioRecoveryOffer } from '../studioRecoveryActions';
import { createStudioVersionActions } from '../studioVersionActions';
import { useAssemblyCutEditor } from '../useAssemblyCutEditor';
import { useAssemblyStepReview } from '../useAssemblyStepReview';
import { useBridgeCurve } from '../useBridgeCurve';
import { useNamedSectionViews } from '../../state/useNamedSectionViews';
import { useBrowserActions } from '../useBrowserActions';
import { useDirectCurveCurvature } from '../useDirectCurveCurvature';
import { useDirectFill } from '../useDirectFill';
import { useHistoryReferenceActions } from '../useHistoryReferenceActions';
import { useNativeEdgeInspection } from '../useNativeEdgeInspection';
import { usePlacedBearingEditor } from '../usePlacedBearingEditor';
import { usePlacedBodyEvaluation } from '../usePlacedBodyEvaluation';
import { useStudioCommandEntry } from '../useStudioCommandEntry';
import { useStudioHeldReferences } from '../useStudioHeldReferences';
import { useStudioHistoryPreviews } from '../useStudioHistoryPreviews';
import { useStudioInspectionViews } from '../useStudioInspectionViews';
import { useStudioKeyboard } from '../useStudioKeyboard';
import { useStudioMeasurementReadouts, useStudioMeasurementSession } from '../useStudioMeasurementReadouts';
import { useStudioNestedPartInspector } from '../useStudioNestedPartInspector';
import { createTransientPreviewGate } from '../transientPreviewGate';
import { useStudioPreferences } from '../useStudioPreferences';
import { useQuickMeasurementPreference } from '../quickMeasurementPreference';
import { useStudioProfilePresentation } from '../useStudioProfilePresentation';
import { restoreMultiRegionSelectionForNode } from '../commandFirstProfile';
import { useStudioReferenceReview } from '../useStudioReferenceReview';
import { useStudioShapePlacement } from '../useStudioShapePlacement';
import { usePlaceOnFaceController } from '../usePlaceOnFaceController';
import { useStudioSheetPatterns } from '../useStudioSheetPatterns';
import {
  isInitialStarterWorkspace,
  nema17BracketDoc,
  sensorEnclosureDoc,
  type QuickstartCardId,
} from '../quickstartTemplates';
import {
  applyQuickFitOverrides,
  buildQuickFitShareUrl,
  parseQuickFitUrl,
  quickFitPresetById,
  type QuickFitPresetId,
} from '../quickFitMode';
import {
  domainPackForCommand,
  resolveActiveDomainPacks,
  resolvePreviewModeForWorkspace,
  shouldAutoExpandDockForInspect,
  shouldAutoExpandDockForWorkspace,
  type DomainPackId,
  type LeftPanelTab,
  type ManufactureTab,
  type StudioWorkspace,
} from '../workspaceIa';
import { useFeatureDiagnostic } from '../useFeatureDiagnostic';
import { useSpatialPinPrompt } from '../useSpatialPinPrompt';
import { useStudioChatAndHealth } from './useStudioChatAndHealth';
import { useStudioRobotMotion } from './useStudioRobotMotion';
import { useStudioSketchSession } from './useStudioSketchSession';

/**
 * Primary CAD Studio orchestration hook backed by the unified 5-slice `StudioStore` (#915).
 * Replaces the 2,200-line `App.tsx` hook/ref monolith while keeping every invariant intact.
 */
export function useStudioSessionController(options?: {
  readonly onActivateSketchShapeIndex?: (shapeIndex: number) => void;
  readonly selectedSketchShapeIndices?: readonly number[];
  readonly onClearSelectedSketchShapes?: () => void;
}) {
  const studioLocale = useStudioLocale();
  const { store, docState, selState, viewState, cmdState, aiState, actions, setSketch: setSketchRaw } = useStudioDomainSlices();
  const tokens = store.document.tokens;
  const cmdRefs = store.command.refs;
  const viewRefs = store.viewport.refs;
  const aiRefs = store.ai.refs;

  const {
    doc, fileName, dirty, docGeneration, marker, undo, redo, bodies, bodiesFor, busy,
    lastMs, workerSession, importWorkerRecovery, workerFailure, inPlace, askDiscard,
    parameterEdit, candidateReview, checkpointReview, instanceBodies,
  } = docState;
  const { selection, pick, instanceSel, directSel, skeletonSel, renaming, expanded } = selState;
  const {
    workspace, leftPanelTab, manufactureTab, domainPackOverrides, invokedDomainPacks, quickFitMode, quickFitPreset,
    rendering, drawing, time, playing, ortho, fov, ao, viewBackend, previewMode,
    clearanceNear, camOptions, pmiEnabled, isolatedInstances, isolatedBodyKeys, hiddenSkeletonKeys, isolationContextMode, peekHiddenActive, analysis, surfaceAnalysisSettings, mapKind,
    mouldResult, mouldSpread, inertiaAt, showBox, menu, benchCloud,
    paramsOpen, libraryOpen, bomOpen, rebuildOpen, variantsOpen, versionsOpen,
    cutListView, help, palette, historyOpen, failingOnly, decidedShown,
  } = viewState;
  const { sketch, previewBodies, bodyDrag, cutDraft, restart, historyMenu, objectSnapKinds, notice } = cmdState;
  const [projectedCurves, setProjectedCurves] = useState<ProjectedCurveResult[]>([]);
  const [previewProjectedCurves, setPreviewProjectedCurves] = useState<ProjectedCurveResult[] | null>(null);
  const [previewNodes, setPreviewNodes] = useState<readonly ModelNode[] | null>(null);
  const [selectedOriginPlane, setSelectedOriginPlane] = useState<PlaneKind | null>(null);
  const [dragOverlay, setDragOverlay] = useState<ProposalOverlay | null>(null);
  const { chatRunning, chatOutbox, reopenedTaskRun, decidedTaskRun } = aiState;

  const {
    setDocStateRaw, setFileName, setDirty, setDocGeneration, setMarker, setUndo, setRedo,
    setBodies, setBodiesFor, setBusy, setLastMs, setWorkerSession, setImportWorkerRecovery,
    setWorkerFailure, setInPlace, setAskDiscard, setParameterEdit, setCandidateReview,
    setCheckpointReview, setInstanceBodies, bumpWorkCompletionVersion,
    refs: { docNow, fileNameNow, dirtyNow, markerNow, undoNow: undoStackNow, redoNow: redoStackNow, bodiesRef, inPlaceNow, workerSessionNow, parameterEditNow },
    setSelection, setPick, setInstanceSel, setDirectSel, setSkeletonSel, setRenaming, setExpanded,
    setWorkspace, setLeftPanelTab, setManufactureTab, setDomainPackOverrides, setInvokedDomainPacks,
    setQuickFitMode, setQuickFitPreset,
    setRendering, setDrawing, setTime, setPlaying, setOrtho, setFov, setAo, setViewBackend,
    setPreviewMode, setClearanceNear, setCamOptions, setPmiEnabled, setIsolatedInstances, setIsolatedBodyKeys, setHiddenSkeletonKeys, setIsolationContextMode, setPeekHiddenActive,
    setAnalysis, setSurfaceAnalysisSettings, setMapKind, setMouldResult, setMouldSpread, setInertiaAt, setShowBox,
    setMenu, setBenchCloud, setParamsOpen, setLibraryOpen, setBomOpen, setRebuildOpen,
    setVariantsOpen, setVersionsOpen, setCutListView, setHelp, setPalette, setHistoryOpen,
    setFailingOnly, setDecidedShown,
    setPreviewBodies, setBodyDrag, setCutDraft, setRestart, setHistoryMenu, setObjectSnapKinds, setToast,
    setChatRunning, setChatOutbox, setReopenedTaskRun, setDecidedTaskRun,
  } = actions;

  const {
    saveDocumentToken, openIntent, workOwnership, replacement, workCompletion, shownVariant,
    undoFor, clipboard, referenceProblems, claimBodies, routeAcceptedHandoff, parameterRequest,
    revision, lastEvalMs, recoveryOff, evaluationEvidence,
  } = tokens;
  const { sketchGeneration, projectionRequest, previewFor, cutSourceIntent, footprintState, commandPickScope } = cmdRefs;
  const { turnFrom, halvesShownRef } = viewRefs;
  const { chatRowFiles, chatSelection } = aiRefs;

  const engine = useMemo(() => new EngineClient(), []);
  const [pendingSketchLaunch, setPendingSketchLaunch] = useState<{
    cmd: Command;
    initial?: Values;
    empty: boolean;
    expectedDoc: StudioDoc;
    sketchIndex?: number;
  } | null>(null);
  const [pendingBlankSketchDoc, setPendingBlankSketchDoc] = useState<StudioDoc | null>(null);
  const pendingAfterSketchCommandRef = useRef<Command | null>(null);
  const autoBodyPickFilterRef = useRef(false);
  const workerFailureHandler = useRef<((error: FriendlyError) => void) | null>(null);
  useEffect(() => {
    const unsubscribe = engine.onFailure(error => workerFailureHandler.current?.(error));
    return () => { unsubscribe(); engine.dispose(); };
  }, [engine]);

  const viewport = useRef<ViewportHandle>(null);
  const preSketchCameraRef = useRef<RenderCamera | null>(null);
  const sketchNowRef = useRef(sketch);
  sketchNowRef.current = sketch;
  const autoLookAtSketchRef = useRef(false);
  const setSketch = useCallback<typeof setSketchRaw>(update => {
    setSketchRaw(prev => {
      const next = typeof update === 'function' ? update(prev) : update;
      if (!prev && next) {
        preSketchCameraRef.current = capturePreSketchCamera(viewport.current?.getCamera());
      } else if (prev && !next) {
        const restore = planSketchExitCamera(preSketchCameraRef.current, autoLookAtSketchRef.current);
        preSketchCameraRef.current = null;
        if (restore) {
          queueMicrotask(() => {
            if (!sketchNowRef.current) viewport.current?.setCamera(restore);
          });
        }
      }
      sketchNowRef.current = next;
      return next;
    });
  }, [setSketchRaw]);
  const localCandidateView = useRef<(occurrence?: string) => boolean>(() => false);
  const midpointSketch = useMidpointSketch();
  const insetRelink = useInsetRelink();
  const cancelNativeReview = useCallback((restoreInsetFocus = false) => {
    const midpoint = midpointSketch.cancel();
    return insetRelink.cancel(restoreInsetFocus) || midpoint;
  }, [midpointSketch.cancel, insetRelink.cancel]);
  const discardDirectCandidateRef = useRef<() => void>(() => {});
  const cancelStepExportRef = useRef<() => void>(() => {});
  const cancelStlExportRef = useRef<() => void>(() => {});
  const beginOpenIntent = useCallback((): OpenScope => {
    cancelNativeReview();
    discardDirectCandidateRef.current();
    cancelStepExportRef.current();
    const scope = {};
    openIntent.current = scope;
    return scope;
  }, [cancelNativeReview, openIntent]);
  const currentOpenScope = useCallback(() => openIntent.current, [openIntent]);
  const isOpenCurrent = useCallback((scope: OpenScope) => openIntent.current === scope, [openIntent]);
  useEffect(() => () => { openIntent.current = {}; }, [openIntent]);

  const saveAcceptanceScope = saveDocumentToken.current;
  const setDocState = useCallback((update: StudioDoc | ((previous: StudioDoc) => StudioDoc)) => {
    cancelNativeReview();
    saveDocumentToken.current = {};
    openIntent.current = {};
    cancelStepExportRef.current();
    setCandidateReview(null);
    setDocStateRaw(update);
  }, [cancelNativeReview, openIntent, saveDocumentToken, setCandidateReview, setDocStateRaw]);

  const discardRouteRef = useRef<() => void>(() => {});
  const acceptanceScope = workOwnership.current.scope;
  const clearBodyClipboard = useCallback(() => {
    clipboard.current = null;
    setToast(current => (current?.bodyCopy ? null : current));
  }, [clipboard, setToast]);
  const clearDocumentOpenNotice = useCallback(() => {
    setToast(retireDocumentOpenNotice);
  }, [setToast]);
  const clearOwnedNotice = useCallback((owned: FriendlyError) => setToast(current => retireStudioNotice(current, owned)), [setToast]);

  const documentOwner = {
    doc, docNow, acceptanceScope, replacement, workOwnership, workCompletion, undoFor,
    setToast: (next: StudioNotice) => setToast(next),
  };
  const canChangeDocument = () => canChangeStudioDocument(documentOwner);
  const setDoc = (next: StudioDoc, whole = false) => adoptStudioDocument(documentOwner, {
    edit: { shownVariant, discardRoute: discardRouteRef, routeAcceptedHandoff },
    history: { clipboard, clearBodyClipboard, setUndo, setRedo },
    install: { referenceProblems, setDocState },
  }, next, whole);

  const { active, activeStore, setActive, commandApply, fontUpload, hudValues,
    filletPickedEdgeRequest, setFilletPickedEdgeRequest } = useStudioCommandSession();
  const [constraintInspection] = useState(createConstraintInspection);
  const { editNode, editNodeNow, setEditNode, nodeEditorDraft, reportNodeEditorDraft, openFromHistory,
    closeHistoryEditor, restoreEditorFocusAfterClose } = useHistoryEditorSession(doc, openIntent, activeStore.get);
  const commandDraft = () => activeStore.get()?.ctx ?? null;
  const workspaceModeExit = useWorkspaceModeExit(sketch, sketchGeneration, docNow, () => commandDraft() ?? nodeEditorDraft.current);
  const sketchModeButton = useRef<HTMLButtonElement>(null);

  const routeContext = useRef({ blocked: true });
  const commitRef = useRef<(next: StudioDoc, capture?: boolean, whole?: boolean, authored?: boolean) => boolean>(() => false);
  const sweepEditSeqRef = useRef(0);
  const routeEditor = useRouteBundleEditor({
    owner: { docNow, blocked: routeContext, commandActive: () => !!activeStore.get() },
    worker: { engine, nextRevision: () => revision.current++ },
    onNotice: n => setToast(n),
    acceptValidated: ready => {
      const candidate = ready.candidate;
      if (!canChangeDocument()) return false;
      discardRouteRef.current();
      routeAcceptedHandoff.current = { doc: candidate, identity: ready.identity, evaluatedIdentity: ready.evaluatedIdentity, revision: ready.result.revision, result: ready.result };
      return commit(candidate, false, false);
    },
  });
  const { routePanelOpen, setRoutePanelOpen, routeCreate, setRouteCreate, routeMove, routeSelected, routePhase, setRoutePhase, routeError, routeViewDoc, routeVisualDoc, routePreviewBodies,
    discardRoute, selectRouteBundle, createRoute, previewRoute, changeRouteMove, applyRoute, detachRoute } = routeEditor;
  discardRouteRef.current = discardRoute;

  useEffect(() => engine.onMasses(masses => {
    const got = new Map(masses.map(m => [m.ref, m.fields]));
    evaluationEvidence.patchMasses(got);
    routeEditor.patchMasses(got);
    if (routeAcceptedHandoff.current) routeAcceptedHandoff.current.result.bodies = withMasses(routeAcceptedHandoff.current.result.bodies, got);
    setBodies(bs => withMasses(bs, got));
    setInstanceBodies(map => {
      let next: typeof map | null = null;
      for (const [id, e] of map) {
        const bs = withMasses(e.bodies, got);
        if (bs !== e.bodies) (next ??= new Map(map)).set(id, { ...e, bodies: bs });
      }
      return next ?? map;
    });
  }), [engine]);
  const massReady = useMemo(() => !bodies.some(b => b.massRef !== undefined) && ![...instanceBodies.values()].some(e => e.bodies.some(b => b.massRef !== undefined)), [bodies, instanceBodies]);

  const layout = useLayout(), chat = layout.chatOpen, setChat = layout.setChatOpen;
  const cursorSink = useRef<((p: Vec3 | null) => void) | null>(null);
  const onCursor = useCallback((p: Vec3 | null) => cursorSink.current?.(p), []);
  const refProblems = referenceProblems.current.get(doc) ?? [];
  const currentDocumentIdentity = useCallback(() => ({ fileName: fileNameNow.current, dirty: dirtyNow.current }), [fileNameNow, dirtyNow]);
  const { offer: recovery, pending: recoveryRequest, dismiss: dismissRecovery } = useStudioRecoveryOffer();

  const liveChatMirrorRef = useRef<{
    messages: readonly StudioMessage[];
    turns: readonly string[];
    sessionId?: string;
  }>({ messages: [], turns: [] });
  const chatAttachmentsRef = useRef<readonly ChatContextAttachment[]>([]);
  const pendingRestoredAttachmentsRef = useRef<readonly ChatContextAttachment[] | null>(null);
  const stagedVersionRestoreMapRef = useRef<WeakMap<StudioDoc, VersionChatRestoreReceipt>>(new WeakMap());
  const [versionChatSyncState, setVersionChatSyncState] = useState<{
    readonly revision: number;
    readonly messages: readonly StudioMessage[];
    readonly turns: readonly string[];
    readonly provenance: VersionChatRestoreProvenance | null;
  }>({
    revision: 0,
    messages: [],
    turns: [],
    provenance: null,
  });

  const resetVersionChatSession = useCallback(() => {
    liveChatMirrorRef.current = { messages: [], turns: [] };
    pendingRestoredAttachmentsRef.current = null;
    setVersionChatSyncState(prev => ({
      revision: prev.revision + 1,
      messages: [],
      turns: [],
      provenance: null,
    }));
  }, []);

  const project = useProject(createStudioProjectCallbacks({
    owner: { onOpenIntent: beginOpenIntent, currentOpenScope, isOpenCurrent },
    evaluation: { part: (next, mode) => engine.part(next, revision.current++, mode), insets: next => engine.verifyStoredInsets(next) },
    document: {
      canReplace: () => openAccepted(inPlaceNow.current), replace: next => replaceDoc(next, 'project-open'),
      recordProblems: (next, problems) => referenceProblems.current.set(next, problems),
      clearReferenceChoices: () => clearReferenceChoices(), clearComparison: () => setCompareBase(null),
      setFileName, setDirty, commitLinkedParts: next => commitParts(next),
    },
    switchWhenReady: workspaceModeExit.switchWhenReady, fit: () => viewport.current?.fit(), notice: setToast,
    versionChat: {
      captureChatContext: () => ({
        messages: liveChatMirrorRef.current.messages,
        turns: liveChatMirrorRef.current.turns,
        attachments: chatAttachmentsRef.current,
        sessionId: liveChatMirrorRef.current.sessionId,
      }),
      onChatContextSaveFailed: (_versionLabel, reason) => {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'versionChat.saveFailedTitle'),
          hint: studioT(locale, 'versionChat.saveFailedHint', { reason }),
          detail: '',
        });
      },
      onStageVersionChatRestore: (restoredDoc, receipt) => {
        stagedVersionRestoreMapRef.current.set(restoredDoc, receipt);
      },
    },
  }));
  const approvalAttachmentsEnabled = !inPlace && isLocalTaskRunHost(window.location.hostname);
  const approvalAttachments = useApprovalEvidenceAttachment(approvalAttachmentsEnabled,
    () => (project.opening() ? undefined : project.taskSourceKey()));
  const embedConfig = useMemo(() => parseEmbedUrl(typeof window !== 'undefined' ? window.location.search : ''), []);
  useEffect(() => { if (!embedConfig.embed) void project.loadRecent(); }, [embedConfig.embed]);
  const [activeSlotTitleOverride, setActiveSlotTitleOverride] = useState<{
    readonly slotId: string;
    readonly title: string;
  } | null>(null);
  const [labsDemoOrigin, setLabsDemoOrigin] = useState<{
    readonly fileName: string;
    readonly doc: StudioDoc;
    readonly dirty: boolean;
    readonly projectBinding: ReturnType<typeof project.documentBinding>;
    readonly undo: typeof undo;
    readonly redo: typeof redo;
    readonly activeSlotTitleOverride: { readonly slotId: string; readonly title: string } | null;
  } | null>(null);
  const labsDemoOriginNow = useRef(labsDemoOrigin);
  labsDemoOriginNow.current = labsDemoOrigin;
  const undoStackNowRef = undoStackNow;
  const redoStackNowRef = redoStackNow;
  const effectiveTopBarFileName = activeSlotTitleOverride ? activeSlotTitleOverride.title : fileName;

  const tabSessionBridgeRef = useRef<{
    getActiveIdentity(rootFileName: string): TabSlotSaveIdentity;
    buildRecoveryMeta(rootFileName: string, currentDoc: StudioDoc): RecoveryMeta | undefined;
    renameActiveTab?(nextTitle: string): boolean;
    listWorkspacePartTabs?(currentDoc: StudioDoc): readonly { readonly tabId: string; readonly title: string; readonly doc: StudioDoc; readonly isActive: boolean }[];
    onActiveSlotSaved(
      identity: TabSlotSaveIdentity,
      rootFileName: string,
      savedDoc: StudioDoc,
      projectBinding: ReturnType<typeof project.documentBinding>,
    ): { readonly fileName: string; readonly doc: StudioDoc; readonly meta?: RecoveryMeta } | null;
    restoreFromRecovery(
      offer: Recovery,
      options?: {
        readonly preserveWorkspace?: boolean;
        readonly undoStack?: readonly WorkHistory<StudioDoc>[];
        readonly redoStack?: readonly WorkHistory<StudioDoc>[];
      },
    ): void;
  } | null>(null);
  const seamlessChunkReloadInFlightRef = useRef(false);

  const persistLocalRecovery = useCallback((targetFileName: string, targetDoc: StudioDoc, wanted: () => boolean, explicitMeta?: RecoveryMeta) => {
    const meta = explicitMeta ?? tabSessionBridgeRef.current?.buildRecoveryMeta(targetFileName, targetDoc);
    void keepRecovery(targetFileName, targetDoc, saveRecoveryBlobs, wanted, meta).then(kept => {
      if (kept === 'overtaken') return;
      if (kept === 'ok') { recoveryOff.current = null; return; }
      if (recoveryOff.current === targetFileName) return;
      recoveryOff.current = targetFileName;
      const locale = loadStudioLocale();
      setToast(kept === 'too-large'
        ? { title: studioT(locale, 'sessionToast.recoveryTooLargeTitle'), hint: studioT(locale, 'sessionToast.recoveryTooLargeHint'), detail: '' }
        : { title: studioT(locale, 'sessionToast.noRecoveryTitle'), hint: studioT(locale, 'sessionToast.noRecoveryHint'), detail: '' });
    });
  }, [recoveryOff, setToast]);
  useEffect(() => {
    const flushSyncRecovery = () => {
      if (!dirtyNow.current || inPlaceNow.current || embedConfig.embed || labsDemoOriginNow.current) return;
      if (hasRecoverableContent(docNow.current)) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        writeRecovery(fileNameNow.current, docNow.current, meta);
      }
      persistLocalRecovery(fileNameNow.current, docNow.current, () => true);
    };
    let reloadBypassResetTimer: ReturnType<typeof setTimeout> | null = null;
    const handleBeforeChunkReload = () => {
      if (!embedConfig.embed) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        const handoffStatus = writeSeamlessReloadHandoff({
          fileName: fileNameNow.current,
          doc: docNow.current,
          dirty: dirtyNow.current || Boolean(inPlaceNow.current),
          workspace: workspaceNowRef.current,
          meta,
          undoStack: undoStackNowRef.current,
          redoStack: redoStackNowRef.current,
        });
        // Bypass the browser's native `beforeunload` ("Reload site?") prompt ONLY when the active
        // session was synchronously persisted to sessionStorage for seamless reload restoration (#1345).
        if (handoffStatus === 'ok') {
          seamlessChunkReloadInFlightRef.current = true;
          if (reloadBypassResetTimer !== null) clearTimeout(reloadBypassResetTimer);
          reloadBypassResetTimer = setTimeout(() => {
            seamlessChunkReloadInFlightRef.current = false;
            reloadBypassResetTimer = null;
          }, 5_000);
        }
      }
      if (!embedConfig.embed && !inPlaceNow.current && !labsDemoOriginNow.current && hasRecoverableContent(docNow.current)) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        writeRecovery(fileNameNow.current, docNow.current, meta);
      }
      flushSyncRecovery();
    };
    window.addEventListener('barocss:before-chunk-reload', handleBeforeChunkReload);
    window.addEventListener('pagehide', flushSyncRecovery);
    return () => {
      if (reloadBypassResetTimer !== null) clearTimeout(reloadBypassResetTimer);
      window.removeEventListener('barocss:before-chunk-reload', handleBeforeChunkReload);
      window.removeEventListener('pagehide', flushSyncRecovery);
    };
  }, [docNow, dirtyNow, fileNameNow, inPlaceNow, embedConfig.embed, persistLocalRecovery]);

  const workspaceNowRef = useRef(workspace);
  workspaceNowRef.current = workspace;
  useEffect(() => {
    if (!dirty || inPlace || embedConfig.embed || labsDemoOrigin) return;
    if (project.view.part) {
      const current = () => docNow.current === doc && dirtyNow.current && !inPlaceNow.current && !labsDemoOriginNow.current;
      const t = setTimeout(() => { if (current()) void project.autosave(doc, current); }, 800);
      return () => clearTimeout(t);
    }
    if (!hasRecoverableContent(doc)) return;
    let live = true;
    const t = setTimeout(() => persistLocalRecovery(fileName, doc, () => live && !labsDemoOriginNow.current), 800);
    return () => { live = false; clearTimeout(t); };
  }, [doc, fileName, dirty, project.view.part, inPlace, embedConfig.embed, labsDemoOrigin, persistLocalRecovery]);
  useEffect(() => {
    if (embedConfig.embed || typeof document === 'undefined') return;
    const rawName = effectiveTopBarFileName.trim();
    const partMatch = /^Part Studio\s+(\d+)$/.exec(rawName);
    const asmMatch = /^Assembly\s+(\d+)$/.exec(rawName);
    const dwgMatch = /^Drawing\s+(\d+)$/.exec(rawName);
    const localizedName = partMatch
      ? studioT(studioLocale, 'tabs.default.partStudio', { n: partMatch[1]! })
      : asmMatch
        ? studioT(studioLocale, 'tabs.default.assembly', { n: asmMatch[1]! })
        : dwgMatch
          ? studioT(studioLocale, 'tabs.default.drawing', { n: dwgMatch[1]! })
          : rawName === 'Variables & BOM'
            ? studioT(studioLocale, 'tabs.default.variablesBom')
            : !rawName || rawName === 'Untitled'
              ? studioT(studioLocale, 'file.untitled')
              : rawName;
    document.title = formatDocumentWindowTitle(localizedName, dirty || Boolean(inPlace));
  }, [dirty, effectiveTopBarFileName, embedConfig.embed, inPlace, studioLocale]);
  useEffect(() => {
    if (embedConfig.embed) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (seamlessChunkReloadInFlightRef.current) return;
      applyBeforeUnloadDirtyGuard(e, dirty || Boolean(inPlaceNow.current));
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, embedConfig.embed]);

  const clearanceEnabled = previewMode === 'clearance';
  const printEnabled = previewMode === 'print';
  const camEnabled = previewMode === 'cnc';
  const {
    theme, setTheme,
    pickFilter, setPickFilter, pickFilterRef, cyclePickFilter,
    dragSelectMode, setDragSelectMode,
    sharpEdgeAngle, setSharpEdgeAngle,
    snapStep, cycleSnapStep, browserOpen,
    setBrowserOpen, toggleBrowser, material, setMaterial,
    showDeveloperLabs, setShowDeveloperLabs,
    quickstartHiddenOnStartup, setQuickstartHiddenOnStartup,
    customPrinters, addCustomPrinter,
  } = useStudioPreferences(viewport);
  useEffect(() => { if (analysis || mapKind) setPreviewMode('analysis'); else setPreviewMode(m => (m === 'analysis' ? 'none' : m)); }, [analysis, mapKind, setPreviewMode]);
  useEffect(() => { if (previewMode !== 'analysis') { setAnalysis(null); setMapKind(null); } }, [previewMode, setAnalysis, setMapKind]);
  const choosePreview = useCallback((m: PreviewMode) => { setPreviewMode(m); if (m === 'analysis' && !mapKind) setAnalysis(a => a ?? 'zebra'); }, [setPreviewMode, setAnalysis, mapKind]);
  const lanes = useMemo(() => new Lanes(), []);
  const rebuildStore = useMemo(rebuildStoreOf, []);
  const printing = processProfile(doc.process)?.additive ? processProfile(doc.process)! : null;
  const viewAnalysis: Analysis | null = analysis === 'overhang'
    ? (printing ? { kind: 'overhang', sinLimit: Math.sin(printing.thresholds.maxOverhangDeg.value * Math.PI / 180), bedZ: bodies.reduce((m, b) => (b?.mesh?.bounds ? Math.min(m, b.mesh.bounds.min[2]) : m), Infinity) } : null)
    : analysis === 'zebra'
    ? { kind: 'zebra', axis: surfaceAnalysisSettings.zebraAxis, stripeCount: surfaceAnalysisSettings.zebraStripes }
    : analysis === 'draft'
    ? { kind: 'draft', pullAxis: surfaceAnalysisSettings.draftPullAxis, draftAngle: surfaceAnalysisSettings.draftAngle }
    : analysis === 'curvature'
    ? { kind: 'curvature', curvatureScale: surfaceAnalysisSettings.curvatureScale, curvatureMetric: surfaceAnalysisSettings.curvatureMetric }
    : null;
  useEffect(() => { setLibraryStore(browserStore()); loadUserLibraries(); }, []);
  const sectionState = useSectionState(viewBackend);
  const { sectionDragFrom, sectionDebug, sectionLive, section, setSection, dragSection, sectionFacePick, setSectionFacePick,
    sectionFacePickRef, cancelSectionFacePick, sectionExact, setSectionExact, sectionRef } = sectionState;
  const resetDocumentSection = useCallback(() => {
    lanes.cancel('section');
    setSection(null);
    setSectionFacePick(null);
  }, [lanes, setSection, setSectionFacePick]);
  const activeRef = useRef<Active | null>(null);
  const measurementSession = useStudioMeasurementSession(docGeneration, workerSession, project.view.store);
  const { measure, setMeasure, meshCirclePick, measurementFocus, setMeasurementFocus,
    measureNativeReady, pinnedFaces, clearPinnedFaces } = measurementSession;
  const cageEdRef = useRef<ReturnType<typeof useCageEditor>>(null!);
  const cageEd = useCageEditor(doc, useCallback((d: StudioDoc) => engine.preview(d, revision.current++), [engine]), useCallback((next: StudioDoc) => commitRef.current(next), []), useCallback((title: string, hint: string) => setToast({ title, hint, detail: '' }), [setToast]));
  const modelEditorInput = !rendering && !drawing && !sketch && !active;
  const cageInputActive = modelEditorInput && !!cageEd.session;
  const sketch3dInputActive = modelEditorInput && !cageInputActive;
  const hiddenSkeletonKeySet = useMemo(() => new Set(hiddenSkeletonKeys), [hiddenSkeletonKeys]);
  const validSkeletonSel = useMemo(
    () => skeletonSel.filter(i => { const n = doc.nodes[i]; return n?.kind === 'skeleton' && !n.suppressed; }),
    [skeletonSel, doc.nodes],
  );
  const pickSkeletonRef = useRef<(index: number, additive: boolean) => void>(() => {});
  const onPickSkeletonStable = useCallback((index: number, additive: boolean) => {
    pickSkeletonRef.current(index, additive);
  }, []);
  const skel = useSkeletonEditor(doc, useCallback((next: StudioDoc) => commitRef.current(next), []), useCallback((title: string, hint: string) => setToast({ title, hint, detail: '' }), [setToast]), snapStep, sketch3dInputActive, { hiddenKeys: hiddenSkeletonKeySet, selectedIndices: validSkeletonSel, onPickSkeleton: onPickSkeletonStable });

  const { compareBase, setCompareBase, workingComparison, compareOverlay } = useWorkingVersionComparison(doc, project.view, engine, lanes, revision);
  const editChangeDiff = useEditChangeDiff({
    doc,
    docGeneration,
    engine,
    lanes,
    revision,
    suppressed: Boolean(sketch || drawing || rendering || active || workingComparison),
  });
  const recordEditDiffRef = useRef<(beforeDoc: StudioDoc, afterDoc: StudioDoc, source: EditChangeDiffSource) => void>(() => {});
  recordEditDiffRef.current = editChangeDiff.record;
  const bearingEditor = usePlacedBearingEditor({ doc, instanceSel, editNode, engine, lanes, revision, onNotice: setToast });
  const { instanceEdit, setInstanceEdit, scope: bearingEditScope } = bearingEditor;
  const evaluateVersion = useCallback((input: StudioDoc) => engine.part(input, revision.current++, 'read'), [engine]);
  const requestNativeOpen = useRef<(accept: () => void, focus: HTMLElement | null) => void>(() => {});
  requestNativeOpen.current = (accept, focus) => workspaceModeExit.switchWhenReady(accept, { originFocus: focus });
  useEffect(() => { viewport.current?.setAo(ao); }, [ao]);

  const evalDoc = useMemo(() => (inPlace ? resolveShopRows(doc, inPlace.assembly).doc : doc), [doc, inPlace?.assembly]);
  const variants = useVariants(evalDoc), shownDoc = variants.shown; shownVariant.current = variants.showing;
  const { resetDocumentDraft } = variants;
  const shownDocNow = useRef(shownDoc); shownDocNow.current = shownDoc;
  const followsParts = shownDoc.nodes.some(n => n.kind === 'frame' && !!n.follows && 'part' in n.follows);
  const rootContextKey = useMemo(() => { try { return contentKey(shownDoc); } catch { return shownDoc; } }, [shownDoc]);
  const curvePathKey = useMemo(() => { try { return curvePatternInputKey(shownDoc, marker ?? shownDoc.nodes.length); } catch { return shownDoc; } }, [shownDoc.nodes, shownDoc.direct, marker]);
  const evaluated = useMemo(() => prefixDoc(shownDoc, marker ?? shownDoc.nodes.length), [shownDoc.nodes, shownDoc.parameters, shownDoc.drivenDimensions, shownDoc.frames?.sections, rootContextKey, curvePathKey, followsParts ? shownDoc.instances : null, marker]);

  const noticeSource = notice?.documentSource, placedNotice = noticeSource?.placed;
  const sketchNoticeExpired = notice?.sketchGeneration !== undefined && (!sketch || sketchGeneration.current !== notice.sketchGeneration);
  const noticeExpired = sketchNoticeExpired || (!!noticeSource && (noticeSource.doc !== doc
    || (noticeSource.name !== undefined && noticeSource.name !== fileName)
    || (noticeSource.evaluated !== undefined && noticeSource.evaluated !== evaluated)
    || (!!placedNotice && (placedNotice.view !== shownDoc || placedNotice.workerSession !== workerSession))));
  useEffect(() => { if (noticeExpired) setToast(current => (current === notice ? null : current)); }, [noticeExpired, notice, setToast]);
  useEffect(() => {
    const delay = notice?.autoDismissMs;
    if (!notice || !delay || delay <= 0) return;
    const timer = window.setTimeout(() => {
      setToast(current => (current === notice ? null : current));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [notice, setToast]);
  useEffect(() => {
    if (editNode !== null) {
      setToast(current => (current?.autoDismissMs ? null : current));
    }
  }, [editNode, setToast]);

  const commandDoc = useMemo(() => directCommandDocument(evaluated, shownDoc), [evaluated, shownDoc.direct]);
  const { gpuSection, sectionExactShown, sectionBodies } = useSectionEvaluation({ section, sectionDragFrom, sectionDebug, sectionExact,
    setSectionExact, doc, evaluated, bodies, viewport, engine, revision, lanes });
  const render = useMemo(() => doc.render ?? defaultRender(), [doc.render]);

  const [evalProgress, setEvalProgressState] = useState<CadOperationProgress | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const pendingAddedBodyRef = useRef<PendingAddedBodyPostApply | null>(null);
  const setEvalProgress = useCallback((next: CadOperationProgress | null) => {
    setEvalProgressState(prev => {
      if (next === null) return prev === null ? prev : null;
      if (prev && prev.stage === next.stage && prev.completed === next.completed && prev.total === next.total && prev.detail === next.detail) return prev;
      return next;
    });
  }, []);
  const clearEvalProgress = useCallback(() => setEvalProgressState(null), []);

  useStudioModelEvaluation({
    model: { doc, evaluated, marker, variantShown: !!variants.showing },
    owner: { docNow, readEvaluated: () => evaluatedRef.current, readBodies: () => bodiesRef.current, shownVariant },
    work: { workOwnership, workCompletion, acceptanceScope, workFinished: bumpWorkCompletionVersion },
    params: { parameterEdit, parameterEditNow, parameterRequest, setParameterEdit },
    worker: { engine, revision, importWorkerRecovery, abortRef: evalAbortRef },
    evidence: { evaluationEvidence, routeAcceptedHandoff, claimBodies },
    install: {
      setBusy, onProgress: setEvalProgress, reportDuration: ms => setLastMs(lastEvalMs.current = ms), rebuildStore, setBodies, setProjectedCurves, setBodiesFor, chatSelection, pendingAddedBodyRef, onFitAddedBody: () => viewport.current?.fit(), onFitAddedBodyIfOffscreen: box => { viewport.current?.fitIfOffscreen?.(box); }, setSelection,
      repeatCommand: () => { const repeat = commandApply.takeRepeat(); if (repeat) setRestart(repeat); },
      clearFailedInspection: () => { setSelection(emptySel); setPick(null); setMeasure(null); setMenu(null); },
      setToast,
    },
  });
  const evaluatedKey = useMemo(() => {
    try { return evaluationKey(evaluated); } catch { return ''; }
  }, [evaluated]);
  const hasReadyHandoff = !variants.showing && marker === null && evaluatedKey !== '' && evaluationEvidence.matchesHandoff(doc, evaluatedKey);
  const fresh = bodiesFor === evaluated || hasReadyHandoff;
  const modelUnavailable = !fresh && !busy;
  const sectionExclusionControls = useSectionExclusion(doc, section, {
    selected: instanceSel, ready: fresh && !busy, onNotice: setToast,
    isCurrent: () => docNow.current === doc && sectionRef.current === section,
  });
  const excludedSectionInstances = sectionExclusionControls.ids;
  useEffect(() => { evaluationEvidence.settle(doc, evaluated, bodiesFor, bodies); }, [doc, evaluated, bodiesFor, bodies]);
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __studioFresh: boolean }).__studioFresh = fresh && !busy; }, [fresh, busy]);
  const namesDoc = fresh || !bodiesFor ? doc : bodiesFor;

  const nativeVertexReady = fresh && !busy && marker === null && !inPlace && !doc.instances?.length &&
    !active && !rendering && !drawing && !section && previewMode === 'none';
  const nativePicks = nativeVertexReady && shownDoc === doc ? selection.vertices : undefined;
  const solidVertex = currentSolidVertexPick(doc, bodies, nativePicks);
  const solidVertexPair = currentSolidMoveVertices(doc, bodies, nativePicks);
  const ctxInstanceBodies = useMemo(
    () => new Map(Array.from(instanceBodies, ([id, entry]) => [id, entry.bodies] as const)),
    [instanceBodies],
  );
  const selectedPlaceInstanceId = singleTop(instanceSel);
  const selectedPlaceInstance = selectedPlaceInstanceId
    ? (() => {
      const inst = doc.instances?.find(item => item.id === selectedPlaceInstanceId && !item.hidden);
      const entry = instanceBodies.get(selectedPlaceInstanceId);
      return inst && entry?.bodies.length ? { id: inst.id, name: inst.name, bodies: entry.bodies } : undefined;
    })()
    : undefined;
  const placedInstanceTargets = (doc.instances ?? [])
    .filter(item => !item.hidden)
    .flatMap(item => {
      const entry = instanceBodies.get(item.id);
      return entry?.bodies.length ? [{ id: item.id, bodies: entry.bodies }] : [];
    });
  const baseCtx: Ctx = { doc: commandDoc, placedPartCount: doc.instances?.length ?? 0, bodies, projectedCurves, selection, instanceSelection: instanceSel, instanceBodies: ctxInstanceBodies, pick: pick ?? undefined, direct: directSel, printers: customPrinters,
    rotateVertex: solidVertex, moveVertices: solidVertexPair, bearingAssembly: { root: doc, owner: 'base' },
    ...(skeletonSel.length ? { skeletonSelection: skeletonSel } : {}),
    ...(selectedPlaceInstance ? { selectedInstance: selectedPlaceInstance } : {}),
    ...(placedInstanceTargets.length ? { placedInstances: placedInstanceTargets } : {}) } as Ctx;
  const activeCutIntent = cutSourceIntent.current;
  const intentFeatureSource = activeCutIntent
    && activeCutIntent.doc === doc
    && activeCutIntent.selection === selection
    && marker === null
    && !inPlace
    && fresh
    && !busy
    ? earlierRectangularCutSource(baseCtx, 'linear-feature-pattern', activeCutIntent.index)
    : undefined;
  const ctx: Ctx = intentFeatureSource
    ? { ...baseCtx, rectangularCutSource: intentFeatureSource }
    : baseCtx;
  const { evaluatedRef, source: evaluatedSource, ownsEvaluatedSource } = useStudioEvaluatedSource(
    { doc, evaluated, workerSession, marker }, { docNow, workOwnership, workerSessionNow, markerNow });
  const interference = useInterferenceCheck(evaluatedSource, ownsEvaluatedSource, engine,
    { ready: fresh && !busy, selection, bodies, setEditNode, setToast });
  const checkInterference = interference.checkSelection;
  discardDirectCandidateRef.current = () => {
    const pending = parameterEditNow.current;
    if (pending?.kind !== 'direct') return;
    parameterRequest.current++; parameterEditNow.current = null;
    evaluationEvidence.restoreAccepted(docNow.current, bodiesRef.current);
    evaluationEvidence.discardUninstalled();
    const run = workOwnership.current.run;
    if (run?.candidate) workOwnership.current = finishWork(workOwnership.current, run.token);
    setParameterEdit(null); setBusy(false);
  };

  const [keepLaterOnRollback, setKeepLaterOnRollback] = useState(true);
  const pushUndo = () => { undoFor.current = { entry: { doc: docNow.current, marker: markerNow.current }, scope: replacement.current?.scope ?? acceptanceScope, base: doc, beforeInput: evaluatedRef.current }; };
  const commit = useCallback((next: StudioDoc, capture = true, whole = false, authored = false) => commitStudioModel({
    next, mode: { capture, whole, authored, keepLater: keepLaterOnRollback },
    source: { doc, marker, bodies, evaluated: () => evaluatedRef.current },
    changes: { canChangeDocument, pushUndo, setDoc, setMarker, setDirty, setEditNode, setSelection, setToast,
      retireBodies: () => { setBodies([]); claimBodies.current = true; } },
  }), [doc, marker, bodies, acceptanceScope, keepLaterOnRollback]);
  commitRef.current = commit; cageEdRef.current = cageEd;
  const commitFitTables = useFitTableCommit({
    model: { doc, evaluated, workerSession, assembly: inPlace?.assembly },
    current: { doc: docNow, evaluated: evaluatedRef, workerSession: workerSessionNow, workOwnership, openIntent, variant: shownVariant },
    worker: { engine, revision }, opening: project.opening, canChangeDocument, commit, setToast,
  });
  const commitRender = useCallback((next: RenderSettings) => {
    if (!canChangeDocument()) return;
    pushUndo();
    const updatedDoc: StudioDoc = { ...docNow.current, render: next };
    if (!setDoc(updatedDoc)) return;
    // Render-only commits do not trigger a geometry worker evaluation; settle the reservation immediately
    // so rapid back-to-back material + lighting clicks (#633) are never blocked as pending.
    workOwnership.current = settleWorkReservation(workOwnership.current, updatedDoc, evaluatedRef.current);
    setDirty(true);
    // Immediately flush synchronous localStorage recovery on Render edits so crashes/reloads within < 800ms never lose materials/lighting/animation (#1118).
    if (!project.view.part && !inPlaceNow.current && !embedConfig.embed && hasRecoverableContent(updatedDoc)) {
      const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, updatedDoc);
      writeRecovery(fileNameNow.current, updatedDoc, meta);
    }
  }, [doc, marker, acceptanceScope, project.view.part, embedConfig.embed]);
  const commitPrintPreview = useCallback((patch: PrintPreviewPatch) => {
    if (!canChangeDocument()) return;
    try { const next = withPrintPreviewSettings(doc, patch); pushUndo(); if (!setDoc(next)) return; setDirty(true); }
    catch (error) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.printSettingsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' }); }
  }, [doc, marker, acceptanceScope]);
  const commitInspectionViews = useCallback((nextViews: readonly InspectionView[]): boolean => {
    if (!canChangeDocument()) return false;
    try {
      const next = withInspectionViews(doc, nextViews);
      pushUndo();
      if (!setDoc(next)) return false;
      setDirty(true);
      return true;
    } catch (error) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.inspectionViewsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
  }, [doc, marker, acceptanceScope]);
  const commitSectionViews = useCallback((nextViews: readonly SectionView[]): boolean => {
    if (!canChangeDocument()) return false;
    try {
      const next = withSectionViews(doc, nextViews);
      pushUndo();
      if (!setDoc(next)) return false;
      setDirty(true);
      return true;
    } catch (error) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sectionViewsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
  }, [doc, marker, acceptanceScope]);
  const inspectionCameraClaimedGen = useRef(-1);
  const docGenerationNow = useRef(docGeneration);
  docGenerationNow.current = docGeneration;
  const commitPrintDirection = useCallback((direction: Vec3 | undefined) => {
    if (!canChangeDocument()) return;
    const next = { ...doc }; if (direction) next.print = { direction }; else delete next.print;
    pushUndo(); if (!setDoc(next)) return; setDirty(true);
  }, [doc, marker, acceptanceScope]);
  const commitDrawing = useCallback((next: DrawingSettings): boolean => {
    if (!canChangeDocument()) return false;
    pushUndo();
    const updatedDoc: StudioDoc = { ...doc, drawing: next };
    if (!setDoc(updatedDoc)) return false;
    setDirty(true);
    // Flush synchronous recovery on Drawing edits so workspace switches or reloads within < 800ms keep drawing dimensions (#621).
    if (!project.view.part && !inPlaceNow.current && !embedConfig.embed && hasRecoverableContent(updatedDoc)) {
      const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, updatedDoc);
      writeRecovery(fileNameNow.current, updatedDoc, meta);
    }
    return true;
  }, [doc, marker, acceptanceScope, project.view.part, embedConfig.embed]);

  const { stageFeatureCandidate, commitDirect: commitDirectRaw } = useStudioDirectCommit({
    model: { doc, marker, acceptanceScope, bodiesFor, fresh, busy, massReady, workerFailure },
    current: { doc: docNow, evaluated: evaluatedRef, shown: shownDocNow, marker: markerNow, variant: shownVariant,
      inPlace: inPlaceNow, active: activeStore.get, opening: project.opening, ownsEvaluatedSource, referenceProblems: referenceProblems.current },
    work: { ownership: workOwnership, request: parameterRequest, edit: parameterEditNow, setEdit: setParameterEdit, setBusy },
    changes: { canChangeDocument, commit, pushUndo, setDoc, setDirty, setDirectSel, setToast },
  });
  const commitDirect = useCallback((next: Parameters<typeof commitDirectRaw>[0], opts?: Parameters<typeof commitDirectRaw>[1]) => {
    const prevDoc = docNow.current;
    const ok = commitDirectRaw(next, opts);
    if (ok && next) {
      recordEditDiffRef.current(prevDoc, { ...prevDoc, direct: next }, 'gizmo');
    }
    return ok;
  }, [commitDirectRaw]);
  const applyRoundedInsetEdit = createRoundedInsetHistoryEdit({
    doc, index: editNode, canChangeDocument, ready: () => markerNow.current === null && !shownVariant.current && fresh && !busy,
    stage: stageFeatureCandidate, notice: setToast,
  });
  const [directReady, setDirectReady] = useState(() => !!directNow());
  useEffect(() => { if (doc.direct?.objects.length && !directReady) void loadDirect().then(() => setDirectReady(true)); }, [doc.direct, directReady]);
  const D = directReady ? directNow() : null;
  const { commitInstances, commitParts, commitAssembly } = useMemo(() => createStudioAssemblyCommits(doc, {
    canChangeDocument, pushUndo, setDoc, markDirty: () => setDirty(true), selectInstances: setInstanceSel,
  }), [doc, marker, acceptanceScope]);
  const { patternEdit, deleteCut } = createStudioAssemblyFeatureActions(doc, commit, setToast);
  const { meshAssembly, instanceSources, sceneInstanceBodies, renderGeometryReady, placedBusy, beginPlacedOpen, cancelOpenFit } = usePlacedBodyEvaluation({
    model: { doc, shown: shownDoc, current: docNow, currentShown: shownDocNow },
    worker: { client: engine, lanes, revision, session: workerSession, currentSession: workerSessionNow },
    accepted: { bodies: instanceBodies, update: setInstanceBodies },
    draft: cutDraft, rendering, meshDisplay: viewBackend === 'webgpu' && !section && !rendering && !drawing && !cutDraft && !isolatedInstances && !sketch, onNotice: setToast,
  });
  const cutEditor = useAssemblyCutEditor({
    doc, draft: cutDraft, setDraft: setCutDraft, instanceSelection: instanceSel, instanceBodies,
    setInstanceEdit, commit, onNotice: setToast,
  });
  const { open: openCut } = cutEditor;
  const readLinkedFaces = useCallback(async (owner: string, input: StudioDoc) => {
    const result = await engine.part(bearingFaceInput(doc, owner, input), revision.current++, 'read');
    return result.ok ? result.faceTable ?? null : null;
  }, [doc, engine]);
  const assembly = useAssembly({ doc, evaluated, bodies, instanceBodies, setDoc: setDocState, commit: commitAssembly, variantPreview: variants.showing !== null, readFaces: bomHasLinkedHousing(doc) ? readLinkedFaces : undefined, documentKey: docGeneration });
  const poleEditor = useDirectPoleEditor({
    doc, generation: docGeneration, selectedObjects: directSel, tools: D, routePreview: routeVisualDoc,
    enabled: !routePanelOpen && !active && !sketch && !rendering && !drawing && !measure && !assembly.draft,
    currentDocument: () => docNow.current, currentWorker: () => workerSessionNow.current === workerSession,
    commit: commitDirect, onNotice: setToast,
  });
  const directShown = poleEditor.shown;

  const posesInApp = clearanceEnabled || (!!section && !sketch && !gpuSection);
  const robotMotion = useStudioRobotMotion({
    doc, docGeneration, bodies, instanceBodies, instanceSources, fresh, busy, massReady, assembly,
    fileName, posesInApp, engine, lanes, onNotice: setToast,
  });
  const { jointTree, joints, poseStore, jointFk, motion, underlaysShown, workspaceCloud, explodeStore, explode, exploded } = robotMotion;

  const pickInstanceRow = useCallback((id: string, additive = false) => {
    setSelection(prev => sanitizeSelectionForBodies(prev, [])); setDirectSel([]);
    setInstanceSel(previous => pickPlacedPart(
      previous.filter(value => value.includes('/') ? !!resolveOccurrence(doc, value) : doc.instances?.some(i => i.id === value)),
      id, additive,
    ));
    setInstanceEdit(null);
  }, [doc, setDirectSel, setInstanceEdit, setInstanceSel, setSelection]);

  const expandBrowserAncestorsRef = useRef<(path: string) => void>(() => {});
  const { shown: stepsShown, openPanel: openSteps, display: stepsDisp, connections: stepConnections, onUserCameraInteract: onStepCameraInteract, keyboardActions: stepKeyboardActions, panelProps: stepsPanel } = useAssemblyStepReview({
    doc, docGeneration, viewport, explodeStore, commit, onNotice: setToast,
    assembly: { problems: assembly.problems, tables: assembly.tables, tableFor: assembly.tableFor },
    selection: {
      selectedParts: instanceSel,
      bodies,
      selectedBodyIndices: selectedBodies(selection),
      editor: instanceEdit,
      editorPending: bearingEditor.pending,
      pickPart: pickInstanceRow,
      onConvertedInstancesSelected: ids => {
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        setDirectSel([]);
        setInstanceSel([...ids]);
      },
      revealPart: path => expandBrowserAncestorsRef.current(path),
    },
    source: { docNow, openIntent, workerSessionNow, workerSession, opening: () => project.opening() },
    available: !bomOpen && !libraryOpen && !paramsOpen && !variantsOpen && !rebuildOpen && !rendering && !drawing && !sketch && !active,
  });
  const contactStop = useContactStopController();
  const selectedTopId = singleTop(instanceSel);
  const instanceGizmoSession = useMemo(() => ({}), [docGeneration, workerSession]);
  const instanceGizmoOpen = openIntent.current;
  const { instDrag, instancePreview: dragPreview, coupledTransforms: coupledInstanceTransforms, gizmo: instGizmo } = useInstanceGizmo({
    doc, selectedId: selectedTopId, bodies, instanceBodies, freedom: assembly.freedom, freedomAxes: assembly.freedomAxes, tableFor: assembly.tableFor,
    enabled: !active && !sketch && !rendering && !drawing && !measure && !assembly.draft && !exploded
      && (!selectedTopId || !stepsDisp?.hidden.has(selectedTopId)),
    documentSession: instanceGizmoSession, open: instanceGizmoOpen,
    sourceCurrent: () => docNow.current === doc && openIntent.current === instanceGizmoOpen
      && workerSessionNow.current === workerSession && !project.opening(),
    commit: commitInstances,
    commitAssembly,
    contactStop,
  });
  const [previewInstances, setPreviewInstances] = useState<readonly PartInstance[] | null>(null);
  const { instancesPlaced, instancePoseMap, cpuInstanceSection, instancesShown } = useScenePoses(doc, sceneInstanceBodies, bodies, jointFk, explode, section, sketch, gpuSection, instDrag, excludedSectionInstances, previewInstances);
  const instancePreview = cpuInstanceSection ? null : dragPreview;
  const stepConnVisuals = useMemo(() => {
    if (!stepsDisp || !stepConnections.length || sketch || section || rendering || drawing) return null;
    return stepConnectionVisuals(stepConnections, doc, bodies, instanceBodies, assembly.tableFor, instancePoseMap);
  }, [stepsDisp, stepConnections, sketch, section, rendering, drawing, doc, bodies, instanceBodies, assembly.tableFor, instancePoseMap]);
  const insertPart = useStudioPartInsertion({
    doc, owner: { docNow, openIntent, workerSessionNow, inPlaceNow }, bodies, instanceBodies, commitInstances, setNotice: setToast,
    clearSelection: () => { setSelection(emptySel); setDirectSel([]); }, fit: () => viewport.current?.fit(),
  });
  const [playbackMetricBindings, setPlaybackMetricBindings] = useState<PlaybackMetricBinding[]>([]);
  const evaluatePlaybackMetricsRef = useRef<() => readonly EvaluatedPlaybackMetric[]>(() => []);
  const evaluateRenderPlaybackMetrics = useCallback(() => evaluatePlaybackMetricsRef.current(), []);
  const assemblyTimeline = useMemo(
    () => readAssemblyTimelineFromDoc(doc) ?? createDefaultAssemblyTimeline(render.animation.duration),
    [doc, render.animation.duration],
  );
  const commitAssemblyTimeline = useCallback((next: AnimationTimeline) => {
    commit(writeAssemblyTimelineToDoc(docNow.current, next));
  }, [commit, docNow]);
  const assemblyTimelineCameraBaseRef = useRef<RenderCamera | null>(null);
  const applyAssemblyTimelineSample = useCallback((sample: AssemblyTimelineSample) => {
    if (sample.hasExplodeTrack) {
      explodeStore.set(sample.explodeFactor);
    }
    const mateEntries = Object.entries(sample.mateValues);
    if (mateEntries.length > 0) {
      const prev = poseStore.get();
      const nextPose: Record<string, number> = { ...prev };
      for (const [k, v] of mateEntries) nextPose[k] = v;
      poseStore.set(nextPose);
    }
    if (sample.cameraPose && viewport.current) {
      if (!assemblyTimelineCameraBaseRef.current) {
        assemblyTimelineCameraBaseRef.current = viewport.current.getCamera();
      }
      viewport.current.setCamera(
        applyCameraPoseToRenderCamera(assemblyTimelineCameraBaseRef.current, sample.cameraPose),
      );
    } else if (!sample.cameraPose) {
      assemblyTimelineCameraBaseRef.current = null;
    }
    if (sample.sectionOffset !== null) {
      const targetOffset = sample.sectionOffset;
      setSection(prev => {
        if (!prev || prev.planes.length === 0) {
          return axisSection({ axis: 'z', at: targetOffset, keep: 'negative' });
        }
        const [first, ...rest] = prev.planes;
        return {
          ...prev,
          planes: [{ ...first, offset: targetOffset }, ...rest],
        };
      });
    }
  }, [explodeStore, poseStore, setSection, viewport]);
  const {
    play,
    animatedAt,
    videoBusy,
    recordVideo,
    exportRenderVideo,
    exportImage,
    timeScale: renderTimeScale,
    setTimeScale: setRenderTimeScale,
    includeTimeScaleOverlay: includeRenderTimeScaleOverlay,
    setIncludeTimeScaleOverlay: setIncludeRenderTimeScaleOverlay,
  } = useRenderPlayback({
    render,
    rendering,
    state: { time, setTime, playing, setPlaying, turnFrom },
    viewport,
    fileName,
    onNotice: setToast,
    evaluateMetrics: evaluateRenderPlaybackMetrics,
    assemblyTimeline,
    onAssemblyTimelineSample: applyAssemblyTimelineSample,
  });
  const renderShots = useRenderShots({ docGeneration, rendering, render, viewport, fileName, setFov, onNotice: setToast });
  const { rememberOpener, restoreOpener, holeCloseFocus } = useStudioCommandEntry(openIntent, activeStore.get, restoreEditorFocusAfterClose);

  const [smartEdgeMode, setSmartEdgeMode] = useState<SmartEdgePrimaryMode>('fillet');
  const [smartFaceMode, setSmartFaceMode] = useState<SmartFacePrimaryMode>('extrude');
  const [pendingSketchPlanePick, setPendingSketchPlanePick] = useState(false);
  const smartAutoCommitRef = useRef<{
    cmdId: string;
    valueKey: string;
    value: number;
    initialValue: number;
    allowWallClamp?: boolean;
  } | null>(null);

  const clearSweepDraftRef = useRef<() => void>(() => {});
  const cancel = useCallback(() => {
    smartAutoCommitRef.current = null;
    pendingAfterSketchCommandRef.current = null;
    setPendingSketchPlanePick(false);
    clearSweepDraftRef.current();
    const running = activeStore.get();
    const command = running?.cmd;
    if (running?.independentExtrude) commandApply.clear();
    restoreOpener(running);
    if (command) setToast(current => (current?.inputPick ? null : current));
    discardDirectCandidateRef.current(); discardRouteRef.current(); setActive(null); setPreviewBodies(null); setPreviewNodes(null); setPreviewProjectedCurves(null); setPreviewInstances(null); setSketch(null);
    setSelection(prev => sanitizeSelectionForBodies(prev, bodiesRef.current));
  }, [activeStore, bodiesRef, commandApply, restoreOpener, setActive, setPreviewBodies, setPreviewInstances, setPreviewNodes, setPreviewProjectedCurves, setSelection, setSketch, setToast]);
  const openRoute = () => { cancel(); poleEditor.clear(); routeEditor.open(directSel); };
  useEffect(() => routeEditor.cancelIfChanged(doc), [doc]);
  useEffect(() => () => routeEditor.dispose(), []);

  const bearingRootCurrent = active?.cmd.id !== 'bearing' || active.ctx.bearingAssembly?.root === doc;
  const joinViewAvailable = fresh && !busy && !workerFailure && !project.opening() && marker === null
    && shownDoc === doc && !inPlace && !isolatedInstances && !section && !rendering && !drawing
    && !exploded && !stepsDisp && previewMode === 'none';
  const joinView = useMemo(() => (joinViewAvailable ? {} : null), [joinViewAvailable, doc, evaluated, bodies, workerSession]);
  const joinViewNow = useRef(joinView); joinViewNow.current = joinView;
  const commandPreview = useCommandPreview({
    command: { activeStore, bearingRootCurrent },
    worker: { engine, nextRevision: () => revision.current++, currentBearingDoc: () => bearingEditScope.current.doc, wholeMs: () => lastEvalMs.current },
    result: { setPreviewBodies, setPreviewNodes, setDragOverlay, setPreviewInstances, setPreviewProjectedCurves, previewFor },
  });
  const { handleDrag, lastTyped } = commandPreview;
  const activeJoinView = active?.independentExtrude ? joinView : undefined;
  const activeJoinSource = active?.independentExtrude ? doc : undefined;
  useEffect(() => commandPreview.watch(), [active?.cmd, engine, bearingRootCurrent, activeStore, activeJoinView, activeJoinSource]);

  const commitApply = useCallback((id: string, next: StudioDoc) => {
    const prevDoc = docNow.current;
    const finalDoc = id === 'move' || id === 'align' || id === 'distribute' || id === 'center-between-faces' || id === 'snap-move'
      ? moveRenderAppearance(doc, next)
      : next;
    const ok = commit(finalDoc);
    if (ok) recordEditDiffRef.current(prevDoc, finalDoc, 'gizmo');
    return ok;
  }, [commit, doc]);
  const [tnpReviewState, setTnpReviewState] = useState<{
    readonly items: readonly TnpReviewQueueItem[];
    readonly baseDoc: StudioDoc | null;
    readonly open: boolean;
  }>({ items: [], baseDoc: null, open: false });
  const [tnpHoverSelection, setTnpHoverSelection] = useState<Selection | null>(null);
  const [tnpHoveredCandidate, setTnpHoveredCandidate] = useState<{
    readonly itemId: string;
    readonly candidateRef: string;
  } | null>(null);
  // Reconcile pending unaccepted `node.rematched` receipts in `doc` so auto-healed items remain
  // inspectable/revertible across re-evaluations, Undo/Redo, and saved `.bcad` reopen (#199).
  useEffect(() => {
    const fromDoc = extractPendingAutoHealedItemsFromDoc(doc);
    setTnpReviewState(prev => {
      const needsItems = prev.items.filter(item => item.status !== 'auto-healed');
      if (fromDoc.length === 0) {
        if (prev.items.length === needsItems.length) return prev;
        return {
          items: needsItems,
          baseDoc: needsItems.length ? prev.baseDoc : null,
          open: needsItems.length > 0 ? prev.open : false,
        };
      }
      const existingById = new Map(prev.items.map(item => [item.id, item]));
      const mergedAuto = fromDoc.map(docItem => {
        const cached = existingById.get(docItem.id);
        return cached && cached.resolvedRef === docItem.resolvedRef ? cached : docItem;
      });
      const nextItems = [...needsItems, ...mergedAuto];
      const same =
        nextItems.length === prev.items.length
        && nextItems.every((item, i) => item.id === prev.items[i]?.id && item.resolvedRef === prev.items[i]?.resolvedRef);
      if (same) return prev;
      return {
        items: nextItems,
        baseDoc: doc,
        open: prev.open || (prev.items.length === 0 && mergedAuto.length > 0),
      };
    });
  }, [doc]);
  const setTnpReviewFromRematch = useCallback((
    items: readonly TnpReviewQueueItem[],
    candidateDoc: StudioDoc,
    opts?: { readonly openPopover?: boolean },
  ) => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState({
      items,
      baseDoc: candidateDoc,
      open: opts?.openPopover ?? items.length > 0,
    });
  }, []);
  const reopenTnpReview = useCallback(() => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState(prev => {
      if (prev.items.length > 0) {
        return { ...prev, open: true };
      }
      const fromDoc = extractPendingAutoHealedItemsFromDoc(docNow.current);
      if (fromDoc.length > 0) {
        return { items: fromDoc, baseDoc: docNow.current, open: true };
      }
      return prev;
    });
  }, []);
  const dismissTnpReview = useCallback(() => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState(prev => ({
      // Keep unaccepted auto-healed and needs-review items in memory so the top pill & 3D ghost highlight remain accessible (#199, #1122).
      items: prev.items,
      baseDoc: prev.items.length > 0 ? prev.baseDoc : null,
      open: false,
    }));
  }, []);
  const hoverTnpCandidate = useCallback((item: TnpReviewQueueItem, candidateRef: string | null) => {
    if (!candidateRef) {
      setTnpHoverSelection(null);
      setTnpHoveredCandidate(null);
      return;
    }
    setTnpHoveredCandidate({ itemId: item.id, candidateRef });
    const hit = resolveTnpCandidateViewportHit(bodiesRef.current, item.kind, candidateRef);
    if (!hit) {
      setTnpHoverSelection(null);
      return;
    }
    setTnpHoverSelection(
      hit.kind === 'face'
        ? { ...emptySel, faces: [{ body: hit.body, face: hit.face }] }
        : { ...emptySel, edges: [{ body: hit.body, edge: hit.edge }] },
    );
  }, []);
  const rebindTnpCandidate = useCallback((item: TnpReviewQueueItem, candidateRef: string) => {
    const sourceDoc = item.status === 'auto-healed'
      ? docNow.current
      : (tnpReviewState.baseDoc ?? docNow.current);
    const rebound = applyTnpCandidateRebind(sourceDoc, item, candidateRef);
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    if (rebound === sourceDoc) return;
    if (!commit(rebound)) return;
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? rebound : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = rebound.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, rebound.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.reboundToast', { feature: featName, ref: candidateRef }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const autoReattachAllTnpNeedsReview = useCallback(() => {
    const sourceDoc = tnpReviewState.baseDoc ?? docNow.current;
    const { doc: reboundDoc, reboundIds } = rebindAllNeedsReviewItems(sourceDoc, tnpReviewState.items);
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    if (!reboundIds.length || reboundDoc === sourceDoc) return;
    if (!commit(reboundDoc)) return;
    const reboundSet = new Set(reboundIds);
    const remaining = tnpReviewState.items.filter(entry => !reboundSet.has(entry.id));
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? reboundDoc : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'tnpReview.autoReattachedAllToast', { count: reboundIds.length }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const acceptTnpAutoHealed = useCallback((item: TnpReviewQueueItem) => {
    const sourceDoc = docNow.current;
    const accepted = acceptAutoHealedItem(sourceDoc, item);
    setTnpHoverSelection(null);
    if (accepted !== sourceDoc) {
      commit(accepted);
    }
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? accepted : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = accepted.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, accepted.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.acceptedToast', { feature: featName, ref: item.resolvedRef ?? item.originalRef }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const acceptAllTnpAutoHealed = useCallback(() => {
    const autoItems = tnpReviewState.items.filter(entry => entry.status === 'auto-healed');
    if (!autoItems.length) return;
    let nextDoc = docNow.current;
    for (const item of autoItems) {
      nextDoc = acceptAutoHealedItem(nextDoc, item);
    }
    setTnpHoverSelection(null);
    if (nextDoc !== docNow.current) {
      commit(nextDoc);
    }
    const remaining = tnpReviewState.items.filter(entry => entry.status !== 'auto-healed');
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? nextDoc : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'tnpReview.acceptedAllToast', { count: autoItems.length }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const revertTnpAutoHealed = useCallback((item: TnpReviewQueueItem) => {
    const sourceDoc = docNow.current;
    const reverted = revertAutoHealedItem(sourceDoc, item);
    setTnpHoverSelection(null);
    if (reverted === sourceDoc) return;
    if (!commit(reverted)) return;
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? reverted : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = reverted.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, reverted.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.revertedToast', { feature: featName, ref: item.originalRef }),
      hint: studioT(locale, 'tnpReview.revertedHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const onDirectInverseApplied = useCallback((inverse: StudioDirectInverseState) => {
    if (inverse.activeMode !== 'parametric') return;
    const locale = loadStudioLocale();
    const directAlt = inverse.directCandidate;
    setToast({
      title: studioT(locale, 'directEdit.inverse.badgeParametric', { target: inverse.targetLabel }),
      hint: studioT(locale, 'directEdit.inverse.toastHint'),
      detail: '',
      ...(directAlt ? {
        action: {
          label: studioT(locale, 'directEdit.inverse.switchToDirect'),
          run: () => {
            setToast(null);
            commitRef.current(directAlt.doc);
          },
        },
      } : {}),
    });
  }, [setToast]);
  const { discardFeatureDraft, apply, uploadFont } = useStudioCommandApply({
    command: { activeStore, activeCommand: active?.cmd, commandApply, bearingRootCurrent, commandDoc },
    model: { doc, evaluated, docNow, evaluatedRef, markerNow, acceptanceScope, fresh, busy, massReady, canChangeDocument, commitApply, onDirectInverseApplied, stageFeatureCandidate },
    view: { commandPreview, bodies, previewBodies, claimBodies, setBodies, setPreviewBodies, setPreviewInstances, setSelection, setDirectSel, setSketch, setToast, holeCloseFocus, onFirstBodyCreated: () => viewport.current?.fit(), onFitBodyIfOffscreen: box => { viewport.current?.fitIfOffscreen?.(box); }, pendingAddedBodyRef },
    draft: { fontUpload, hudValues, setRestart },
  });

  const activateDomainPack = useCallback((id: DomainPackId) => {
    setInvokedDomainPacks(prev => (prev.includes(id) ? prev : [...prev, id]));
    setDomainPackOverrides(prev => (prev[id] === false ? { ...prev, [id]: true } : prev));
  }, [setDomainPackOverrides, setInvokedDomainPacks]);

  const toggleDomainPack = useCallback((id: DomainPackId) => {
    const currentlyActive = resolveActiveDomainPacks(docNow.current, {
      hasJointTree: !!jointTree,
      manualOverrides: domainPackOverrides,
      invokedPacks: invokedDomainPacks,
    }).has(id);
    setDomainPackOverrides(prev => ({ ...prev, [id]: !currentlyActive }));
  }, [docNow, domainPackOverrides, invokedDomainPacks, jointTree, setDomainPackOverrides]);

  const activeDomainPacks = useMemo(
    () => resolveActiveDomainPacks(doc, { hasJointTree: !!jointTree, manualOverrides: domainPackOverrides, invokedPacks: invokedDomainPacks }),
    [doc, jointTree, domainPackOverrides, invokedDomainPacks],
  );

  const autoFinishSketchForLaunchRef = useRef<((cmd: Command, initial?: Values) => boolean) | null>(null);
  const startStandaloneSweepPathEditorRef = useRef<((defaultProfileKind: 'circle' | 'rectangle') => boolean) | null>(null);
  const createOpenPathSweepFromDocSketchRef = useRef<((pathSketchIndex: number, opts: OpenPathSweepOptions) => boolean) | null>(null);
  const createSweepFrom3DSkeletonRef = useRef<((skeletonIndex: number, opts: OpenPathSweepOptions) => boolean) | null>(null);
  const createSweepFromSelectedEdgesRef = useRef<((opts: OpenPathSweepOptions) => boolean) | null>(null);
  const [lastModelCommand, setLastModelCommand] = useState<RepeatableModelCommand | null>(null);
  const [lastSketchAction, setLastSketchAction] = useState<RepeatableSketchAction | null>(null);
  const [repeatFeedback, setRepeatFeedback] = useState<RepeatFeedback | null>(null);
  const repeatFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (repeatFeedbackTimerRef.current) clearTimeout(repeatFeedbackTimerRef.current);
  }, []);
  const repeatLastCommandRef = useRef<() => boolean>(() => false);
  const editRepairRef = useRef<((index: number, evaluatedMesh?: { positions: ArrayLike<number>; indices: ArrayLike<number>; sourceNodeIndex?: number }) => Promise<void>) | null>(null);

  const start = useCallback((cmd: Command, initial?: Values, selectionOverride?: Selection): boolean => {
    const activeSelection = selectionOverride ?? selection;
    const activeCtx: Ctx = selectionOverride ? { ...ctx, selection: selectionOverride } : ctx;
    if (cmd.id === REPEAT_LAST_COMMAND_ID) {
      return repeatLastCommandRef.current();
    }
    const ownerPack = domainPackForCommand(cmd.id);
    if (ownerPack) activateDomainPack(ownerPack);
    if (sketch && cmd.id === 'explode-text') {
      setPalette(false);
      return sketchSession.sketchActions.explodeSketchText();
    }
    if (autoFinishSketchForLaunchRef.current?.(cmd, initial)) return true;
    // Scope 1 (#153) & Wave A (#174): Direct Ribbon `Sweep` / `Pipe` works on selected 3D skeleton, 3D edge(s), open sketch, or empty doc!
    if (!sketch && (cmd.id === 'sweep-curve' || cmd.id === 'pipe')) {
      const pickedSkeletonIdx = evaluatedSkeletonSel.length === 1 ? evaluatedSkeletonSel[0] : undefined;
      if (pickedSkeletonIdx !== undefined && !selection.faces.length && !selection.bodies.length && !selection.edges.length) {
        const pickedProfileSketch = selection.sketches?.length === 1 && !isOpenPathSketchNode(doc.nodes[selection.sketches[0]])
          ? selection.sketches[0]
          : undefined;
        setPalette(false);
        return createSweepFrom3DSkeletonRef.current?.(pickedSkeletonIdx, {
          profileKind: pickedProfileSketch !== undefined ? 'existing-sketch' : cmd.id === 'pipe' ? 'circle' : 'rectangle',
          ...(pickedProfileSketch !== undefined ? { existingSketchIndex: pickedProfileSketch } : {}),
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      if (selection.edges.length > 0 && !selection.faces.length && !selection.bodies.length) {
        setPalette(false);
        return createSweepFromSelectedEdgesRef.current?.({
          profileKind: cmd.id === 'pipe' ? 'circle' : 'rectangle',
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      const liveDoc = docNow.current;
      const pickedSketches = selection.sketches ?? [];
      const pickedOpenSketch = pickedSketches.find(idx => isOpenPathSketchNode(liveDoc.nodes[idx]))
        ?? (selection.sketchEdges && isOpenPathSketchNode(liveDoc.nodes[selection.sketchEdges.sketch])
          ? selection.sketchEdges.sketch
          : undefined);
      const pickedClosedSketch = pickedSketches.find(
        idx => idx !== pickedOpenSketch && liveDoc.nodes[idx]?.kind === 'sketch' && !liveDoc.nodes[idx]?.suppressed && !isOpenPathSketchNode(liveDoc.nodes[idx]),
      );
      const singleSketchIdx = pickedOpenSketch ?? (() => {
        const freeOpen = liveDoc.nodes.flatMap((node, idx) =>
          isOpenPathSketchNode(node) && findDependentOpenPathSweeps(liveDoc, idx).length === 0 ? [idx] : [],
        );
        return freeOpen.length === 1 ? freeOpen[0] : undefined;
      })();
      if (singleSketchIdx !== undefined && isOpenPathSketchNode(liveDoc.nodes[singleSketchIdx])) {
        setPalette(false);
        return createOpenPathSweepFromDocSketchRef.current?.(singleSketchIdx, {
          profileKind: pickedClosedSketch !== undefined ? 'existing-sketch' : cmd.id === 'pipe' ? 'circle' : 'rectangle',
          ...(pickedClosedSketch !== undefined ? { existingProfileSketchIndex: pickedClosedSketch } : {}),
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      if (!cmd.available(ctx).ok) {
        setPalette(false);
        return startStandaloneSweepPathEditorRef.current?.(cmd.id === 'pipe' ? 'circle' : 'rectangle') ?? false;
      }
    }
    let effectiveCmd = cmd;
    // #1587: When a Hole / cut feature is selected in the timeline or tree, auto-route
    // Ribbon Linear/Circular Pattern to Linear/Circular Feature Pattern instead of duplicating the whole solid body.
    if (
      (cmd.id === 'circular-pattern' || cmd.id === 'linear-pattern')
      && (cutSourceIntent.current !== null || (editNode !== null && isFeaturePatternTargetKind(doc.nodes[editNode]?.kind)))
    ) {
      const featurePatternId = cmd.id === 'circular-pattern' ? 'circular-feature-pattern' : 'linear-feature-pattern';
      const featurePatternCmd = commands.find(item => item.id === featurePatternId);
      if (featurePatternCmd) {
        if (!cutSourceIntent.current && editNode !== null && isFeaturePatternTargetKind(doc.nodes[editNode]?.kind)) {
          cutSourceIntent.current = { doc, selection: activeSelection, index: editNode };
        }
        effectiveCmd = featurePatternCmd;
      }
    }
    if (cmd.id === 'surface-patch' && validSkeletonSel.length > 0 && activeSelection.edges.length === 0) {
      const skelIdx = validSkeletonSel[0]!;
      const loopCurves = extractClosed3DSkeletonLoopCurves(doc.nodes[skelIdx], doc.parameters);
      if (loopCurves) {
        effectiveCmd = createSkeletonSurfacePatchCommand(cmd, loopCurves);
      }
    }
    const launched = launchStudioCommand(effectiveCmd, initial, {
      model: {
        doc, evaluated, ctx: activeCtx, selection: activeSelection, bodies, unavailable: modelUnavailable, fresh, busy, nativeVertexReady,
        hasPlacedSelection: instanceSel.length > 0, activeConstructionPlane: editNode, activeDatumPlane: selectedOriginPlane, variant: variants.showing,
      },
      owner: {
        begin: () => { const request = ++projectionRequest.current; cancelNativeReview(); return request; },
        canChangeDocument, cutIntent: () => cutSourceIntent.current,
        canUseEarlierCut: () => marker === null && !inPlaceNow.current && fresh && !busy,
        canStartLinkedInset: () => markerNow.current === null && !inPlaceNow.current && fresh && !busy,
      },
      view: {
        closePalette: () => setPalette(false), notice: setToast,
        sharpEdgeAngle,
        closeWorkspaceDrafts: c => {
          setPendingSketchPlanePick(false);
          setToast(current => (current?.autoDismissMs ? null : current));
          discardRouteRef.current(); setRoutePanelOpen(false);
          if (c.action !== 'assembly-cut') setCutDraft(null);
          setPalette(false); setRendering(false); setPlaying(false); setDrawing(false);
        },
        clearInputNotice: () => setToast(null),
        clearActiveCommand: () => {
          cancel();
          setEditNode(null);
        },
        onStartSketch: resumeCommand => {
          pendingAfterSketchCommandRef.current = resumeCommand ?? null;
          setToast(null);
          setEditNode(null);
          setWorkspace('Design');
          setRendering(false);
          setDrawing(false);
          const sketchCmd = commands.find(command => command.id === 'sketch');
          if (sketchCmd) startRef.current(sketchCmd);
        },
        onOpenLibrary: () => {
          setToast(null);
          setLibraryOpen(true);
        },
        onLoadStarterCatalog: (kind, retryCommand) => {
          const res = loadStarterCatalogKind(docNow.current, kind);
          const locale = loadStudioLocale();
          if ('error' in res) {
            setToast({ title: studioT(locale, 'sessionToast.starterRowsFailed'), hint: res.error, detail: '' });
            return;
          }
          commit(res.doc);
          setToast({
            title: studioT(locale, 'sessionToast.starterLoadedTitle', { label: STARTER_CATALOG_LABELS[kind] }),
            hint: studioT(locale, 'sessionToast.starterLoadedHint', {
              cmd: localizedCommandTooltipLabel(retryCommand, (k, vars) => studioT(locale, k, vars)),
            }),
            detail: '',
            inputPick: retryCommand,
          });
        },
        onStartCommandId: commandId => {
          setToast(null);
          const nextCmd = commands.find(command => command.id === commandId);
          if (nextCmd) startRef.current(nextCmd);
        },
        onSelectPickFilter: filter => {
          autoBodyPickFilterRef.current = filter === 'body';
          setPickFilter(filter);
        },
      },
      entry: {
        derived: request => ({
          readOwner: () => ({
            doc: docNow.current, evaluated: evaluatedRef.current, selection: footprintState.current.selection,
            open: openIntent.current, worker: workerSessionNow.current, scope: workOwnership.current.scope,
            generation: workOwnership.current.generation, sketchRevision: sketchGeneration.current, commandActive: !!activeStore.get(),
          }),
          projection: { request, currentRequest: () => projectionRequest.current, ready: () => footprintState.current.ready },
          midpoint: { ready: () => footprintState.current.midpointReady, review: midpointSketch.start },
          engine, canChangeDocument, notice: setToast, clearNotice: () => setToast(null),
          editor: {
            discardFeatureDraft, setSketch, clearPreview: () => setPreviewBodies(null),
            clearHistoryEditor: () => setEditNode(null),
            frame: (min, max, plane) => {
              if (autoLookAtSketchRef.current) viewport.current?.frameSketch(min, max, plane);
            },
          },
        }),
        switchHeldCage: () => {
          const editor = cageEdRef.current;
          if (!editor.session) return false;
          const owner = docNow.current, n = subdNodeOf(ctx);
          if (n === null) return true;
          const target = owner.nodes[n];
          setPalette(false);
          if (editor.session.node === n) editor.begin(n);
          else workspaceModeExit.switchWhenReady(() => {
            if (docNow.current !== owner || docNow.current.nodes[n] !== target) return;
            if (!cageEdRef.current.begin(n, true)) return;
            discardRouteRef.current(); setRoutePanelOpen(false); setCutDraft(null);
            setRendering(false); setPlaying(false); setDrawing(false);
            setSelection(prev => sanitizeSelectionForBodies(prev, [])); setEditNode(null);
          }, { readFeature: () => cageEdRef.current.session, title: 'Discard cage draft and edit another cage?' });
          return true;
        },
        sketch: next => {
          setPendingSketchPlanePick(false);
          setSelectedOriginPlane(null);
          discardFeatureDraft();
          setSketch(next.sketch);
          setPreviewBodies(null);
          if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...next.bounds, next.sketch.plane);
        },
        pickSketchPlane: () => {
          setPendingSketchPlanePick(false);
          const launch = prepareSketchLaunch({
            command: 'sketch',
            doc: docNow.current,
            ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
            hasPlacedSelection: false,
            datumPlane: 'xy',
          });
          if (!launch.ok) {
            setToast(launch.notice);
            return;
          }
          discardFeatureDraft();
          setSketch(launch.sketch);
          setPreviewBodies(null);
          if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
        },
        sketch3D: () => { cancel(); skel.begin(null); setSelection(emptySel); setEditNode(null); },
        steps: () => { cancel(); interference.close(); setBomOpen(false); setRebuildOpen(false); setVariantsOpen(false); setLibraryOpen(false); setParamsOpen(false); openSteps(); },
        showHiddenUnderCursor: () => viewActionsRef.current.restoreHiddenUnderCursor(),
        peekHiddenUnderCursor: () => viewActionsRef.current.togglePeekHidden(),
        isolateSelection: () => viewActionsRef.current.toggleIsolateSelection(),
        openFlatPattern: () => {
          const isVisible = (b: BodyResult | undefined): b is BodyResult => Boolean(b?.flat && !doc.bodies?.[b.key]?.hidden);
          const pickedSheet = selectedBodies(selection).map(idx => bodies[idx]).find(isVisible)
            ?? selectedBodies(selection).map(idx => bodies[idx]).find(b => Boolean(b?.flat));
          const target = pickedSheet ?? bodies.find(isVisible) ?? bodies.find(b => Boolean(b.flat));
          if (target) setFlatView(target.key);
        },
        toggleSheetUnfold3D: () => {
          const isVisible = (b: BodyResult | undefined): b is BodyResult => Boolean(b?.flat && !doc.bodies?.[b.key]?.hidden);
          const pickedSheet = selectedBodies(selection).map(idx => bodies[idx]).find(isVisible)
            ?? selectedBodies(selection).map(idx => bodies[idx]).find(b => Boolean(b?.flat));
          const target = pickedSheet ?? bodies.find(isVisible) ?? bodies.find(b => Boolean(b.flat));
          if (target) toggleSheetUnfold3D(target.key);
        },
        openCutList: () => {
          setCutListView(true);
        },
        convertSolidToMesh: () => {
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const pickedSolid = selectedBodies(activeSelection)
            .map(idx => liveBodies[idx])
            .find(b => Boolean(b && b.family !== 'faceted' && b.mesh.indices.length > 0));
          const target = pickedSolid ?? liveBodies.find(b => b.family !== 'faceted' && b.mesh.indices.length > 0);
          if (!target) return;
          const locale = loadStudioLocale();
          if (!validateRenderMeshBuffer(target.mesh)) {
            setToast({
              title: studioT(locale, 'toast.solidToMeshTitle'),
              hint: studioT(locale, 'toast.solidToMeshInvalid'),
              detail: '',
            });
            return;
          }
          const meshName = nextUniqueMeshBodyName(liveDoc, bodyName(liveDoc, target));
          const hiddenOriginDoc = withLook(liveDoc, target, { hidden: true });
          const nextDoc: StudioDoc = withNode(hiddenOriginDoc, {
            kind: 'mesh',
            name: meshName,
            unit: 'mm',
            positions: Array.from(target.mesh.positions),
            indices: Array.from(target.mesh.indices),
            representation: 'facets',
          });
          commit(nextDoc);
          // Clear selection rather than selecting out-of-bounds `bodies.length` before async evaluation finishes (#576).
          setSelection(prev => sanitizeSelectionForBodies(prev, []));
          setToast({
            title: studioT(locale, 'toast.solidToMeshTitle'),
            hint: studioT(locale, 'toast.solidToMeshHint', {
              name: meshName,
              triangles: String(Math.floor(target.mesh.indices.length / 3)),
            }),
            detail: '',
          });
        },
        repairMesh: () => {
          cancel();
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const pickedMesh = selectedBodies(activeSelection)
            .map(idx => liveBodies[idx])
            .find(b => Boolean(b && b.family === 'faceted'))
            ?? liveBodies.find(b => b.family === 'faceted');
          const selectedNodeIdx = pickedMesh ? refOf(pickedMesh).node : -1;
          let nodeIdx = selectedNodeIdx;
          if (nodeIdx >= 0 && liveDoc.nodes[nodeIdx]?.kind !== 'mesh') {
            // Walk up parent links if a derived mesh feature (e.g. decimate) is selected.
            const visited = new Set<number>();
            let cur: number | undefined = nodeIdx;
            while (cur !== undefined && !visited.has(cur)) {
              visited.add(cur);
              const node: ModelNode | undefined = liveDoc.nodes[cur];
              if (node?.kind === 'mesh') { nodeIdx = cur; break; }
              const parentRef: unknown = node && 'parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent
                ? (node.parent as { node?: number }).node
                : undefined;
              cur = typeof parentRef === 'number' ? parentRef : undefined;
            }
          }
          if (nodeIdx < 0 || liveDoc.nodes[nodeIdx]?.kind !== 'mesh') {
            for (let i = liveDoc.nodes.length - 1; i >= 0; i--) {
              if (liveDoc.nodes[i]?.kind === 'mesh') { nodeIdx = i; break; }
            }
          }
          if (nodeIdx >= 0) {
            const evaluatedMesh = pickedMesh && pickedMesh.mesh.positions.length > 0 && pickedMesh.mesh.indices.length > 0
              ? {
                  positions: pickedMesh.mesh.positions,
                  indices: pickedMesh.mesh.indices,
                  sourceNodeIndex: selectedNodeIdx >= 0 ? selectedNodeIdx : undefined,
                }
              : undefined;
            void editRepairRef.current?.(nodeIdx, evaluatedMesh);
          }
        },
        openConvergentMesh: () => {
          cancel();
          setPalette(false);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('barocss:open-design-plugin', { detail: { tab: 'convergent' } }));
          }
        },
        convertSubdToNurbs: () => {
          cancel();
          setPalette(false);
          if (cageEdRef.current.session) cageEdRef.current.done();
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const subdBodyIdx = liveBodies.findIndex(b => liveDoc.nodes[refOf(b).node]?.kind === 'subd');
          const locale = loadStudioLocale();
          if (subdBodyIdx >= 0) {
            setSelection({ faces: [], edges: [], bodies: [subdBodyIdx] });
            setToast({
              title: studioT(locale, 'subd.nurbsReadyTitle'),
              hint: studioT(locale, 'subd.nurbsReadyHint', { name: bodyName(liveDoc, liveBodies[subdBodyIdx]) }),
              detail: '',
            });
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('barocss:switch-design-domain', { detail: { domain: 'solid' } }));
          }
        },
        cut: () => {
          cancel();
          interference.close();
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setMeasure(null);
          if (assembly.draft) assembly.cancel();
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          openCut(null);
        },
        interference: () => {
          const pickedBaseBodies = selectedBodies(selection);
          const hasPlacedInstances = (doc.instances?.length ?? 0) > 0;
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setMeasure(null);
          setCutDraft(null);
          if (chat) setChat(false);
          if (assembly.draft) assembly.cancel();
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          if (hasPlacedInstances && pickedBaseBodies.length < 2 && (bodies.length < 2 || workspace === 'Assemble')) {
            interference.close();
            if (instanceSel.length > 0) setInstanceSel([]);
            setEditNode(null);
            setDomainPackOverrides(prev => (prev.robotics === false ? prev : { ...prev, robotics: false }));
            if (workspace !== 'Assemble') setWorkspace('Assemble');
            layout.setDockCollapsed(false);
            if (!dockDocked) layout.setDockSheet(true);
            return;
          }
          checkInterference();
        },
        cage: n => { if (cageEdRef.current.begin(n)) { setSelection(emptySel); setEditNode(null); } },
        measureReady: () => measureNativeReady.current,
        measure: targets => {
          interference.close();
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setCutDraft(null);
          if (assembly.draft) assembly.cancel();
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          if (pickFilterRef.current !== 'all') setPickFilter('all');
          setMeasure(targets);
          setSelection(prev => sanitizeSelectionForBodies(prev, []));
          setEditNode(null);
        },
        immediate: candidate => {
          const open = openIntent.current, ownerDoc = docNow.current;
          const prevNodes = new Set(ownerDoc.nodes);
          const newBaseIdx = candidate.nodes.findIndex(n => n.kind === 'base-feature' && !prevNodes.has(n));
          engine.evaluate(candidate, revision.current++).then(result => {
            if (!result || openIntent.current !== open || docNow.current !== ownerDoc) return;
            if (result.ok) {
              if (!commit(candidate)) return;
              if (newBaseIdx >= 0) {
                const bodyIdx = result.bodies.findIndex(b => b.ref?.node === newBaseIdx);
                setSelection(bodyIdx >= 0 ? { faces: [], edges: [], bodies: [bodyIdx] } : emptySel);
                setEditNode(null);
              }
            } else setToast(result.error);
          });
        },
        feature: ({ command, cutSource }) => ({
          launch: { command, ctx, doc, shownDoc, selection, cutSource, hasDirectSelection: directSel.length > 0, nativePlaneReady: footprintState.current.midpointReady || footprintState.current.insetReady, snapStep },
          evaluated, viewport, rememberOpener,
          prepareFillet: () => { commandPreview.retire(); commandApply.clearApply(); },
          join: {
            available: marker === null && shownDoc === doc, readScope: () => joinViewNow.current,
            captureOwner: () => {
              const open = openIntent.current;
              return () => openIntent.current === open && !project.opening() && ownsEvaluatedSource()
                && shownDocNow.current === doc && bodiesRef.current === bodies;
            },
          },
        }),
        select: (nextSelection, nextInstances) => { setSelection(nextSelection); if (nextInstances !== undefined) setInstanceSel(nextInstances); },
        activate: setActive,
      },
    });
    if (launched && isTrackableModelCommandId(cmd.id)) {
      setLastModelCommand({
        kind: 'command',
        commandId: cmd.id,
        label: cmd.label,
        icon: commandIconName(cmd.id, cmd.icon),
      });
    }
    return launched;
  }, [activateDomainPack, ctx, doc, selection, instanceSel, bodies, engine, commit, evaluated, shownDoc, variants.showing, setSketch, acceptanceScope, openCut, commandApply, commandPreview.retire, discardFeatureDraft, fresh, busy, modelUnavailable, nativeVertexReady, checkInterference, midpointSketch.start, cancelNativeReview, snapStep, sharpEdgeAngle, directSel, marker, ownsEvaluatedSource, project.opening, openSteps, rememberOpener, editNode, selectedOriginPlane]);

  const sheetRuleSource = {
    doc, evaluated, bodies, open: openIntent.current, worker: workerSession,
    generation: workOwnership.current.generation,
    available: fresh && !busy && marker === null && !variants.showing && !inPlace && !project.opening()
      && !rendering && !drawing && !sketch && !previewBodies && !active && !assembly.draft,
  };
  const readFeatureTransitionDraft = () => assembly.currentDraft() ?? commandDraft() ?? nodeEditorDraft.current;
  const dockDockedRef = useRef(true);
  const { openHistoryFeature, openHistoryFeatureAt } = createHistoryFeatureNavigation({
    doc, editNode, hasEditorDraft: () => !!nodeEditorDraft.current, readFeatureTransitionDraft,
    switchWhenReady: workspaceModeExit.switchWhenReady,
    changes: {
      prepare: (index, node) => {
        projectionRequest.current++; cancelNativeReview();
        setInstanceSel([]); setDirectSel([]); assembly.cancel();
        setBomOpen(false);
        setLibraryOpen(false);
        setParamsOpen(false);
        setRebuildOpen(false);
        setVariantsOpen(false);
        setActive(null);
        if (workspace !== 'Design') {
          setWorkspace('Design');
          setPreviewMode(current => resolvePreviewModeForWorkspace(current, 'Design', manufactureTab));
        }
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDockedRef.current) layout.setDockSheet(true);
        let nextSelection = selection;
        if (node.kind !== 'sketch' && (selection.sketches?.length ?? 0) > 0) {
          nextSelection = { ...selection, sketches: [] };
          setSelection(nextSelection);
        }
        if (isFeaturePatternTargetKind(node.kind) && !selectedBodies(nextSelection).length) {
          const ownerIdx = bodiesRef.current.findIndex(b => {
            const ref = refOf(b);
            return ref.side === 'solid' && (ref.node === index || isEarlierFeaturePatternSource({ node: index, side: 'solid' }, ref, doc.nodes));
          });
          if (ownerIdx >= 0) {
            nextSelection = { faces: [], edges: [], bodies: [ownerIdx] };
            setSelection(nextSelection);
          }
        }
        cutSourceIntent.current = isFeaturePatternTargetKind(node.kind) ? { doc, selection: nextSelection, index } : null;
      },
      openCommand: command => { setMarker(null); setEditNode(null); setActive(null); setPreviewBodies(null); setRestart(command); },
      openFromHistory, setEditNode,
    },
  });
  const vertexExtrude = useVertexExtrudeEntry({ doc, bodies, vertex: solidVertex, editNode, open: openHistoryFeatureAt,
    canOpen: () => ownsEvaluatedSource() && !project.opening() && editNodeNow.current === null });
  const matchBoxDimensions = useBoxDimensionEntry({ doc, bodies, start,
    picks: editNode === null && !sketch && !measure && !variants.showing && !assembly.draft ? solidVertexPair : undefined,
    canOpen: () => ownsEvaluatedSource() && !project.opening() && editNodeNow.current === null && !activeStore.get() });
  useEffect(() => { if (restart && !active) { setRestart(null); start(commands.find(c => c.id === restart.id) ?? restart); } }, [restart, active, start, setRestart]);

  const { dragCmd, toolDragStart, toolDragEnd, onSpot } = useStudioShapePlacement(ctx, setActive, setPreviewBodies);
  const editInstanceRow = useCallback((id: string, index: number) => {
    setBomOpen(false); setLibraryOpen(false); setParamsOpen(false); setSelection(emptySel); setDirectSel([]); setEditNode(null); setInstanceSel([id]); setInstanceEdit({ owner: id, index });
  }, [setBomOpen, setDirectSel, setEditNode, setInstanceEdit, setInstanceSel, setLibraryOpen, setParamsOpen, setSelection]);

  const wheelZoom = useWheelZoomPreference();
  const modelWheelZoom = modelWheelZoomAvailable(rendering, !!printing, printEnabled, camEnabled) ? wheelZoom : undefined;
  const navigationPreferences = useNavigationPreferences();
  autoLookAtSketchRef.current = navigationPreferences.preferences.autoLookAtSketch;
  const mouseGesturePreferences = useMouseGesturePreferences();
  const repeatShortcutPref = useRepeatShortcutPreference();
  const keymapPreferences = useKeymapPreferences();
  const [navPrefsOpen, setNavPrefsOpen] = useState(false);
  const [navPrefsTab, setNavPrefsTab] = useState<PreferencesDialogTab>('navigation');
  const openPreferencesDialog = useCallback((tab: PreferencesDialogTab = 'navigation') => {
    setNavPrefsTab(tab);
    setNavPrefsOpen(true);
  }, []);
  const [spacePanActive, setSpacePanActive] = useState(false);
  const spaceHeldRef = useRef(false);
  const spaceUsedRef = useRef(false);
  const spaceDownAtRef = useRef(0);
  useEffect(() => {
    if (!navigationPreferences.preferences.spaceToPan || navPrefsOpen) {
      spaceHeldRef.current = false;
      spaceUsedRef.current = false;
      setSpacePanActive(false);
    }
  }, [navigationPreferences.preferences.spaceToPan, navPrefsOpen]);
  const quickMeasurement = useQuickMeasurementPreference();
  const [pendingAutoPathEditTarget, setPendingAutoPathEditTarget] = useState<number | null>(null);
  const consumeAutoPathEditTarget = useCallback(() => setPendingAutoPathEditTarget(null), []);
  const [embeddedSweepSession, setEmbeddedSweepSession] = useState<
    | { readonly kind: 'create'; readonly defaultProfileKind: 'circle' | 'rectangle'; readonly existingProfileSketchIndex?: number }
    | { readonly kind: 'edit'; readonly sweepIndex: number }
    | null
  >(null);
  const embeddedSweepSessionRef = useRef(embeddedSweepSession);
  embeddedSweepSessionRef.current = embeddedSweepSession;
  const finishEmbeddedSweepRef = useRef<((activeSketch: SketchState) => boolean) | null>(null);
  useEffect(() => {
    if (!sketch) setEmbeddedSweepSession(null);
  }, [sketch]);
  const sketchSession = useStudioSketchSession({
    doc, docNow, evaluated, fresh, busy, bodies, selection, marker,
    sketch, setSketch, sketchGeneration, acceptanceScope, constraintInspection, referenceProblems,
    engine, nextRevision: () => revision.current++, viewport,
    autoLookAtSketch: navigationPreferences.preferences.autoLookAtSketch,
    canChangeDocument, commit, commitDirect, setSelection, setEditNode, setActive, setPreviewBodies, setToast,
    onAutoEnterPathEdit: setPendingAutoPathEditTarget,
    onActivateShapeIndex: options?.onActivateSketchShapeIndex,
    selectedShapeIndices: options?.selectedSketchShapeIndices,
    onClearSelectedShapes: options?.onClearSelectedSketchShapes,
    onFinishEmbeddedSweep: activeSketch => finishEmbeddedSweepRef.current?.(activeSketch) ?? false,
    transformFinishOptions: options => {
      if (options?.onFinished) {
        pendingAfterSketchCommandRef.current = null;
        return options;
      }
      const resumeCmd = pendingAfterSketchCommandRef.current;
      if (!resumeCmd) return options;
      return {
        ...options,
        ...(options?.allowOpen === undefined ? { allowOpen: shouldAllowOpenSketchForCommand(resumeCmd.id) } : {}),
        onFinished: outcome => {
          pendingAfterSketchCommandRef.current = null;
          if (!outcome.empty) {
            setPendingSketchLaunch({
              cmd: resumeCmd,
              empty: false,
              expectedDoc: outcome.nextDoc,
              sketchIndex: outcome.sketchIndex,
            });
          }
        },
      };
    },
  });
  const lookAtSketchPlane = useCallback(() => {
    if (!sketchNowRef.current) return;
    sketchSession.sketchActions.fitActiveSketch();
  }, [sketchSession.sketchActions]);

  // Wave 4 S3 (#186): Modeless On-Plane Ephemeral Sketch state + live 3D extrusion preview + 1-step Undo commit
  const [quickDrawSession, setQuickDrawSession] = useState<{
    readonly faceLabel: string;
    readonly heightMm: number;
  } | null>(null);
  useEffect(() => {
    if (!sketch && quickDrawSession) {
      setQuickDrawSession(null);
      setPreviewBodies(null);
    }
  }, [sketch, quickDrawSession]);
  const quickDrawRegionSummary = useMemo(
    () => (quickDrawSession && sketch ? analyzeQuickDrawRegions(sketch) : null),
    [quickDrawSession, sketch],
  );
  const quickDrawHasClosedProfile = Boolean(quickDrawRegionSummary?.hasClosedProfile);
  const canStartQuickDraw = useMemo(
    () => workspace === 'Design' && !sketch && !active && !rendering && !drawing && !section && fresh && !busy && canQuickDrawOnSelection(ctx),
    [workspace, sketch, active, rendering, drawing, section, fresh, busy, ctx],
  );
  const previewGateRef = useRef<ReturnType<typeof createTransientPreviewGate> | null>(null);
  if (!previewGateRef.current) {
    previewGateRef.current = createTransientPreviewGate();
  }

  const clearPreviewBodies = useCallback(() => {
    previewGateRef.current?.invalidate();
    setPreviewBodies(null);
  }, [setPreviewBodies]);

  const previewTransientDoc = useCallback((nextDoc: StudioDoc) => {
    const gate = previewGateRef.current;
    if (!gate) return;
    const seq = gate.nextSeq();
    const rev = revision.current++;
    void engine.preview(nextDoc, rev).then(reply => {
      if (!gate.isCurrent(seq) || !reply?.ok) return;
      setPreviewBodies(reply.bodies);
    }).catch(() => {});
  }, [engine, setPreviewBodies]);

  const quickDrawPreviewActiveRef = useRef(false);

  const startQuickDrawOnFace = useCallback((tool: QuickDrawTool = 'rectangle'): boolean => {
    if (!canStartQuickDraw) return false;
    const launched = launchModelessQuickDraw(docNow.current, ctx, tool);
    if (!launched.ok) {
      setToast({
        title: studioT(loadStudioLocale(), 'quickDraw.unavailableTitle'),
        hint: launched.reason,
        detail: '',
      });
      return false;
    }
    discardFeatureDraft();
    setEditNode(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    // Deliberately keep 3D perspective camera (no forced frameSketch); user can press N to snap normal-to-plane.
    setSketch(launched.sketch);
    setQuickDrawSession({ faceLabel: launched.faceLabel, heightMm: 10 });
    return true;
  }, [canStartQuickDraw, clearPreviewBodies, ctx, discardFeatureDraft, setEditNode, setSketch, setToast]);

  // Live 3D translucent extrusion preview while a closed profile is ready in Modeless Quick Draw (#275)
  useEffect(() => {
    if (!quickDrawSession || !sketch || !quickDrawHasClosedProfile) {
      if (quickDrawPreviewActiveRef.current) {
        quickDrawPreviewActiveRef.current = false;
        clearPreviewBodies();
      }
      return;
    }
    let cancelled = false;
    const built = buildAtomicQuickDrawSolidDoc(docNow.current, bodiesRef.current, sketch, {
      kind: 'extrude',
      op: sketch.base ? 'join' : 'new',
      height: quickDrawSession.heightMm,
    });
    if (!built.ok) {
      if (quickDrawPreviewActiveRef.current) {
        quickDrawPreviewActiveRef.current = false;
        clearPreviewBodies();
      }
      return;
    }
    const gate = previewGateRef.current;
    if (!gate) return;
    quickDrawPreviewActiveRef.current = true;
    const seq = gate.nextSeq();
    const rev = revision.current++;
    void engine.preview(built.doc, rev).then(reply => {
      if (cancelled || !gate.isCurrent(seq) || !reply?.ok) return;
      setPreviewBodies(reply.bodies);
    }).catch(() => {});
    return () => {
      cancelled = true;
      gate.invalidate();
    };
  }, [quickDrawSession, sketch, quickDrawHasClosedProfile, engine, clearPreviewBodies]);

  const commitQuickDrawSolid = useCallback((action: QuickDrawSolidAction): boolean => {
    const activeSketch = sketchNowRef.current;
    if (!activeSketch || !canChangeDocument()) return false;
    const built = buildAtomicQuickDrawSolidDoc(docNow.current, bodiesRef.current, activeSketch, action);
    if (!built.ok) {
      setToast({
        title: studioT(loadStudioLocale(), 'quickDraw.solidFailedTitle'),
        hint: built.error,
        detail: '',
      });
      return false;
    }
    commitRef.current(built.doc);
    setSketch(null);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    return true;
  }, [canChangeDocument, clearPreviewBodies, setSelection, setSketch, setToast]);

  const launchQuickDrawDragHandle = useCallback(() => {
    const extrudeCmd = commands.find(cmd => cmd.id === 'extrude');
    if (!extrudeCmd) return;
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    sketchSession.sketchActions.finishSketch({
      onFinished: outcome => {
        if (!outcome.empty && outcome.sketchIndex !== undefined) {
          setPendingSketchLaunch({
            cmd: extrudeCmd,
            empty: false,
            expectedDoc: outcome.nextDoc,
            sketchIndex: outcome.sketchIndex,
          });
        }
      },
    });
  }, [clearPreviewBodies, sketchSession.sketchActions]);

  const promoteQuickDrawToFull2D = useCallback(() => {
    const activeSketch = sketchNowRef.current;
    if (!activeSketch) return;
    const promoted = promoteQuickDrawToFullSketch(activeSketch);
    setSketch(promoted.sketch);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    lookAtSketchPlane();
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'quickDraw.promotedToastTitle'),
      hint: studioT(locale, 'quickDraw.promotedToastHint', { count: String(promoted.shapeCount) }),
      detail: '',
    });
  }, [clearPreviewBodies, lookAtSketchPlane, setSketch, setToast]);

  const cancelQuickDraw = useCallback(() => {
    pendingAfterSketchCommandRef.current = null;
    setSketch(null);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
  }, [clearPreviewBodies, setSketch]);

  const selectSketchTool = useCallback((tool: SketchTool) => {
    setSketch(s => (s ? switchTool(s, tool) : s));
    if (isTrackableSketchTool(tool)) {
      const meta = TOOLS.find(item => item.tool === tool);
      if (meta) {
        setLastSketchAction({
          kind: 'sketch-tool',
          tool,
          label: meta.label,
          icon: meta.icon,
        });
      }
    }
  }, [setSketch]);

  const toggleSketchConstruction = useCallback(() => {
    setSketch(s => (s ? { ...s, construct: !s.construct } : s));
    setLastSketchAction({
      kind: 'sketch-construct',
      label: 'Construction',
      icon: 'cad-sk-construction',
    });
  }, [setSketch]);

  const findStudioCommandById = useCallback((id: string): Command | undefined => (
    commands.find(candidate => candidate.id === id)
    ?? PALETTE_EXTRA.find(candidate => candidate.id === id)
  ), []);

  const showRepeatFeedback = useCallback((label: string, empty = false) => {
    if (repeatFeedbackTimerRef.current) clearTimeout(repeatFeedbackTimerRef.current);
    setRepeatFeedback({ id: Date.now(), label, shortcut: repeatShortcutPref.shortcut, empty });
    repeatFeedbackTimerRef.current = setTimeout(() => {
      setRepeatFeedback(null);
      repeatFeedbackTimerRef.current = null;
    }, 1800);
  }, [repeatShortcutPref.shortcut]);

  const repeatLastCommand = useCallback((): boolean => {
    const locale = loadStudioLocale();
    const tr = (k: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT(locale, k, vars);
    if (sketch) {
      if (!lastSketchAction) {
        showRepeatFeedback(tr('statusBar.repeatNoSketchCmd'), true);
        return false;
      }
      if (lastSketchAction.kind === 'sketch-tool') {
        selectSketchTool(lastSketchAction.tool);
        const toolKey = `ribbon.sketchTool.${lastSketchAction.tool === 'equation-curve' ? 'equationCurve' : lastSketchAction.tool}` as Parameters<typeof studioT>[1];
        const localizedTool = studioT(locale, toolKey);
        showRepeatFeedback(localizedTool && localizedTool !== toolKey ? localizedTool : lastSketchAction.label);
        return true;
      }
      toggleSketchConstruction();
      showRepeatFeedback(tr('ribbon.sketchTool.const'));
      return true;
    }
    if (!lastModelCommand) {
      showRepeatFeedback(tr('statusBar.repeatNoCmd'), true);
      return false;
    }
    const cmd = findStudioCommandById(lastModelCommand.commandId);
    if (!cmd) {
      showRepeatFeedback(tr('statusBar.repeatUnavailable'), true);
      return false;
    }
    const launched = start(cmd);
    if (launched) showRepeatFeedback(localizedCommandTooltipLabel(cmd, tr));
    return launched;
  }, [sketch, lastSketchAction, lastModelCommand, selectSketchTool, toggleSketchConstruction, findStudioCommandById, start, showRepeatFeedback]);
  repeatLastCommandRef.current = repeatLastCommand;

  const lastRepeatableTarget: RepeatableTarget | null = sketch ? lastSketchAction : lastModelCommand;

  const invokeGestureCommand = useCallback((actionId: GestureActionId) => {
    switch (actionId) {
      case 'repeat-last-command':
        repeatLastCommand();
        return;
      case 'view-fit':
        viewport.current?.fit();
        return;
      case 'view-iso':
        viewport.current?.setView('iso');
        return;
      case 'view-top':
        viewport.current?.setView('top');
        return;
      case 'view-front':
        viewport.current?.setView('front');
        return;
      case 'view-right':
        viewport.current?.setView('right');
        return;
      case 'sketch-fit':
        sketchSession.sketchActions.fitActiveSketch();
        return;
      case 'sketch-finish':
        sketchSession.finishSketch();
        return;
      case 'sketch-construction':
        toggleSketchConstruction();
        return;
      case 'sketch-line':
        selectSketchTool('polygon');
        return;
      case 'sketch-rectangle':
        selectSketchTool('rectangle');
        return;
      case 'sketch-circle':
        selectSketchTool('circle');
        return;
      case 'sketch-arc':
        selectSketchTool('arc');
        return;
      case 'sketch-carc':
        selectSketchTool('carc');
        return;
      case 'sketch-slot':
        selectSketchTool('slot');
        return;
      case 'sketch-ellipse':
        selectSketchTool('ellipse');
        return;
      case 'sketch-spline':
        selectSketchTool('spline');
        return;
      case 'sketch-bezier':
        selectSketchTool('bezier');
        return;
      case 'sketch-dimension':
        selectSketchTool('dimension');
        return;
      case 'sketch-trim':
        selectSketchTool('trim');
        return;
      case 'sketch-extend':
        selectSketchTool('extend');
        return;
      case 'sketch-split':
        selectSketchTool('split');
        return;
      case 'sketch-select':
        selectSketchTool('select');
        return;
      default: {
        const cmd = findStudioCommandById(actionId);
        if (cmd) start(cmd);
      }
    }
  }, [repeatLastCommand, viewport, sketchSession, toggleSketchConstruction, selectSketchTool, findStudioCommandById, start]);

  const gestureSlotAvailability = useCallback((actionId: GestureActionId): { ok: boolean; reason?: string } => {
    if (actionId === 'repeat-last-command') {
      return lastRepeatableTarget ? { ok: true } : { ok: false, reason: 'No previous command' };
    }
    if (
      actionId.startsWith('view-')
      || actionId.startsWith('sketch-')
    ) {
      return { ok: true };
    }
    if (sketch && actionId === 'extrude') return { ok: true };
    const cmd = findStudioCommandById(actionId);
    if (!cmd) return { ok: true };
    if (modelUnavailable) return { ok: false, reason: 'Model unavailable' };
    const family = filletType(cmd.id);
    return family ? filletLaunchAvailability(ctx, family) : studioCommandAvailability(cmd, ctx);
  }, [lastRepeatableTarget, findStudioCommandById, modelUnavailable, ctx, sketch]);

  const referenceCanvases = useReferenceCanvases({
    doc,
    docNow,
    bodies,
    selection,
    sketch,
    setSketch,
    recordSketchDraft: sketchSession.recordSketchDraft,
    openExistingSketch: sketchSession.sketchActions.editSketch,
    canChangeDocument,
    commit,
    setSelection,
    setEditNode,
    setToast,
    dismissQuickstart: () => setQuickstartDismissed(true),
    onCalibrated: bounds => {
      window.requestAnimationFrame(() => viewport.current?.fit(bounds));
    },
  });

  const viewBodiesRef = useRef<BodyResult[]>(null!);
  const sectionPickRef = useRef<SectionPick>(() => ({ face: null, edge: null, cap: false }));
  const sectionVertexActions = useRef<Pick<ReturnType<typeof useStudioSectionVertex>, 'pick' | 'escape'>>({ pick: () => false, escape: () => false });
  const { pickCommandReferenceFace, pickTransformFace, pickRevolveAxis, retargetActiveSweep } = createCommandReferencePicking({
    model: { doc, commandDoc, isCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated, ownsEvaluatedSource },
    command: { activeStore, scope: commandPickScope, previewFor, retire: commandPreview.retire, clearQueuedApply: commandApply.clear },
    selection: { setSelection, setDirectSel }, onNotice: setToast,
  });
  const { readAlignHistoryTargets, replaceRevolveAxis, startRevolveAxisReplacement, editPivotFace } = useHistoryReferenceActions({
    model: { doc, commandDoc, editNode, marker, fresh, busy, bodies, ctx },
    owner: { scope: bearingEditScope, openIntent, markerNow, shownVariant, ownsEvaluatedSource, canChangeDocument, hasDraft: () => !!activeStore.get() || !!nodeEditorDraft.current },
    worker: { engine, revision },
    command: { discardDraft: discardFeatureDraft, closeEditor: () => setEditNode(null), activate: setActive },
    notice: setToast,
  });
  const { historyEndpointLocations, filletEndpointLocations, publishFilletStations } = useFilletEndpointDisplay({
    model: { doc, evaluated, commandDoc, editNode, workerSession, marker, variantShown: variants.showing, fresh, busy, instanceSel, inPlace, active },
    owner: { docNow, evaluatedRef, workerSessionNow, markerNow, shownVariant, ownsEvaluatedSource },
    worker: { engine, nextRevision: () => revision.current++ },
  });
  const sectionBoxRef = useRef<{ min: Vec3; max: Vec3 }>(null!);
  const { changeFillet, pickFillet, removeFilletEdge, selectAllBodyEdges, toggleTangentPropagation, locateFilletEdge } = createStudioFilletPicking({
    doc, evaluated, context: ctx, sourceIsCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated,
    ownsEvaluatedSource, shownBodies: () => viewBodiesRef.current, current: activeStore.get,
    retire: commandPreview.retire, clearApply: commandApply.clearApply, set: setActive,
    select: setSelection, notice: setToast, setRequest: setFilletPickedEdgeRequest,
  });
  const { finishEdgeEditor, shellFaceEditor, edgeReplacement, shellFaceReplacement } = useStudioHeldReferences({
    model: { doc, index: editNode, problems: refProblems, bodies },
    owner: {
      open: openIntent, problemsByDoc: referenceProblems,
      enabled: fresh && !busy && marker === null && !shownVariant.current && !inPlace && !active && !section &&
        !sketch && !rendering && !drawing && !measure && !directSel.length && !instanceSel.length &&
        !previewBodies && !assembly.draft && !cageEd.session && !skel.session,
      shellEnabled: !workerFailure && !bodyDrag && !instDrag && !exploded && !routePanelOpen &&
        !routePreviewBodies && !parameterEdit && previewMode === 'none',
      current: () => ownsEvaluatedSource() && shownDocNow.current === doc && editNodeNow.current === editNode && bodiesRef.current === bodies,
      shellCurrent: () => !shownVariant.current && !inPlaceNow.current && !activeStore.get() && !sectionRef.current
        && !nodeEditorDraft.current && !parameterEditNow.current && !project.opening(),
    },
    worker: { engine, nextRevision: () => revision.current++ },
    changes: { commit: next => commit(next, false, false, true), notice: setToast, retireNotice: clearOwnedNotice },
  });
  const replacementEndpointLocations = finishEdgeEditor.current?.endpoints;
  const displayedFilletEndpoints = replacementEndpointLocations ?? filletEndpointLocations;
  const measureInstances = useRef<ReadonlyMap<string, PlacedMeasureSource>>(new Map());
  const placedMeasureContext = !rendering && !drawing && !sketch && !assembly.draft && !active && !routePanelOpen
    && marker === null && !inPlace && !cageEd.session && !skel.session && previewMode === 'none';
  const placedMeasureContextReady = () => placedMeasureContext && docNow.current === doc
    && workerSessionNow.current === workerSession && explodeStore.get() === 0 && !sectionRef.current
    && !activeStore.get() && !halvesShownRef.current;
  const [selectOther, setSelectOther] = useState<SelectOtherMenuState | null>(null);
  const [selectOtherHover, setSelectOtherHover] = useState<SelectOtherCandidate | null>(null);
  useEffect(() => { setSelectOther(null); setSelectOtherHover(null); }, [doc, marker]);
  const openSelectOther = useCallback((at: { x: number; y: number }, candidates: SelectOtherCandidate[], additive = false) => {
    setMenu(null);
    setSelectOtherHover(null);
    setSelectOther({ at, candidates, additive });
  }, [setMenu]);

  const startInPlaceRef = useRef<(owner: string) => void>(() => undefined);
  const startInPlace = useCallback((owner: string) => startInPlaceRef.current(owner), []);
  const doubleClickFaceEdit = (face: { body: number; face: number }) => {
    if (variants.showing || inPlace || notice?.inputPick) return;
    const resolved = resolveFaceSourceFeature(face, bodies, doc, marker ?? undefined);
    if (!resolved) return;
    openHistoryFeatureAt(resolved.nodeIndex);
    if (!dockDockedRef.current) layout.setDockSheet(true);
  };
  const confirmSketchPlanePick = useCallback((datumPlane: PlaneKind) => {
    setPendingSketchPlanePick(false);
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
      hasPlacedSelection: false,
      datumPlane,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return;
    }
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
  }, [discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const confirmSketchConstructionPlanePick = useCallback((constructionPlaneRef: number) => {
    setPendingSketchPlanePick(false);
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
      hasPlacedSelection: false,
      constructionPlaneRef,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return;
    }
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
  }, [discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const pickConstructionPlane = useCallback((plane: ConstructionPlaneVisual): boolean => {
    if (pendingSketchPlanePick) {
      confirmSketchConstructionPlanePick(plane.index);
      return true;
    }
    const current = activeStore.get();
    if (current && (current.cmd.id === 'split' || current.cmd.id === 'mirror')) {
      const patched = patchCommandFromConstructionPlane(current.cmd.id, current.values, plane);
      if (patched) {
        setToast(notice => notice?.inputPick === current.cmd ? null : notice);
        setActive({ ...current, values: patched, preview: 'busy', error: undefined });
        return true;
      }
      return false;
    }
    if (current || sketch || drawing || rendering) return false;
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setEditNode(plane.index);
    return true;
  }, [activeStore, confirmSketchConstructionPlanePick, drawing, pendingSketchPlanePick, rendering, setActive, setEditNode, setSelection, setToast, sketch]);

  const doubleClickConstructionPlane = useCallback((plane: ConstructionPlaneVisual) => {
    if (sketch || drawing || rendering) return;
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setEditNode(plane.index);
  }, [drawing, rendering, setEditNode, setSelection, sketch]);

  const cancelSketchPlanePick = useCallback(() => {
    pendingAfterSketchCommandRef.current = null;
    setPendingSketchPlanePick(false);
  }, []);
  const pickSketchPlaneFace = useCallback((face: { body: number; face: number }) => {
    if (!pendingSketchPlanePick) return false;
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: { ...emptySel, faces: [face] } },
      hasPlacedSelection: false,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return true;
    }
    setPendingSketchPlanePick(false);
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
    return true;
  }, [pendingSketchPlanePick, discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const swapCombineBodies = useCallback((owner: Active) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx) return;
    commandApply.clearApply();
    commandPreview.retire();
    const nextValues = swapCombineTargetAndTool(current.values);
    setActive({ ...current, values: nextValues, preview: 'busy', error: undefined });
  }, [activeStore, commandApply, commandPreview, setActive]);
  const removeShellOpenFace = useCallback((owner: Active, faceListIndex: number) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx || current.cmd.id !== 'shell') return;
    const prevFaces = current.ctx.selection.faces;
    if (faceListIndex < 0 || faceListIndex >= prevFaces.length) return;
    const nextFaces = prevFaces.filter((_, i) => i !== faceListIndex);
    const bodyIdx = current.ctx.selection.bodies[0] ?? prevFaces[0]?.body;
    const nextSelection: Selection = {
      ...current.ctx.selection,
      faces: nextFaces,
      bodies: nextFaces.length > 0 ? [] : (bodyIdx !== undefined ? [bodyIdx] : current.ctx.selection.bodies),
    };
    const nextCtx = { ...current.ctx, selection: nextSelection };
    const nextDefaults = current.cmd.defaults ? current.cmd.defaults(nextCtx) : {};
    const nextValues = { ...nextDefaults, ...current.values };
    commandApply.clearApply();
    commandPreview.retire();
    setSelection(nextSelection);
    setActive({ ...current, ctx: nextCtx, values: nextValues, preview: 'busy', error: undefined });
  }, [activeStore, commandApply, commandPreview, setActive, setSelection]);
  const pendingInputPickIdRef = useRef<string | null>(null);
  const pendingInputPickMultiRef = useRef<boolean>(false);
  pendingInputPickIdRef.current = notice?.inputPick?.id ?? null;
  pendingInputPickMultiRef.current = Boolean(notice?.inputPickMulti);
  const { onPick, picking } = useViewportPicking({
    meshCirclePick, doc, modelUnavailable, nativeVertexReady, nativePlanePickState: footprintState, sectionPickRef, sectionVertexPick: sectionVertexActions, activeStore, pendingInputPickIdRef, pendingInputPickMultiRef, setActive, onFilletPick: pickFillet, onReferenceFacePick: pickCommandReferenceFace, onRevolveAxisPick: pickRevolveAxis, onTransformFacePick: pickTransformFace, onPickSketchPlaneFace: pickSketchPlaneFace,
    onDoubleClickInstance: (id, bodyIndex) => {
      if (rendering && bodyIndex !== undefined) {
        setInstanceSel([`${id}#${bodyIndex}`]);
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        setDirectSel([]);
        return;
      }
      startInPlace(id);
    },
    onDoubleClickFaceEdit: doubleClickFaceEdit, retargetSweep: retargetActiveSweep, measure, assembly, sectionRef, sectionFacePickRef, viewBodiesRef,
    sectionBoxRef, setSection, setSectionFacePick, setToast, activeRef, halvesShownRef, setPick, setInstanceSel, setSelection, directSel, setDirectSel, setMeasure, measureNativeReady, measureInstances, placedMeasureContextReady, pickFilterRef,
    scene: { active, section, sketch: !!sketch, rendering, bodies, commandDoc, selection, instanceSelection: instanceSel, setMenu, openSelectOther },
  });
  const finishEdgePick = finishEdgeEditor.current ? finishEdgeEditor.pick : undefined;
  const pickProfile = picking.onPickProfile;
  const { freeSketches, innerSteps, profiles } = useStudioProfilePresentation(doc.nodes, evaluated, shownDoc.parameters, active?.ctx.selection ?? selection, sketch);
  const skeletonItems = useMemo(() => listSkeletonItems(evaluated, hiddenSkeletonKeySet), [evaluated, hiddenSkeletonKeySet]);
  const skeletonBounds = useMemo(() => skeletonBoundsOf(evaluated, { hiddenKeys: hiddenSkeletonKeySet }), [evaluated, hiddenSkeletonKeySet]);
  const evaluatedSkeletonSel = useMemo(
    () => skeletonSel.filter(i => { const n = evaluated.nodes[i]; return n?.kind === 'skeleton' && !n.suppressed; }),
    [skeletonSel, evaluated.nodes],
  );
  const pickSkeleton = useCallback((index: number, additive: boolean) => {
    setDirectSel([]);
    setInstanceSel([]);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setSkeletonSel(prev => additive
      ? (prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index])
      : [index]);
  }, [setDirectSel, setInstanceSel, setSelection, setSkeletonSel]);
  pickSkeletonRef.current = pickSkeleton;
  const toggleSkeletonHidden = useCallback((key: string) => {
    setHiddenSkeletonKeys(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  }, [setHiddenSkeletonKeys]);
  const hasOtherSelection = selection.bodies.length > 0
    || selection.faces.length > 0
    || selection.edges.length > 0
    || (selection.sketches?.length ?? 0) > 0
    || (selection.vertices?.length ?? 0) > 0
    || instanceSel.length > 0
    || directSel.length > 0;
  useEffect(() => {
    if (hasOtherSelection && skeletonSel.length > 0) setSkeletonSel([]);
  }, [hasOtherSelection, skeletonSel.length, setSkeletonSel]);

  const { slow, invalidateDocumentWork, retryWorker, stopImport, stopDocumentWork } = useStudioWorkerRecovery({
    busy, setBusy, work: { ownership: workOwnership, undoFor, completion: workCompletion, evidence: evaluationEvidence },
    parameters: { request: parameterRequest, edit: parameterEditNow, setEdit: setParameterEdit },
    worker: { engine, session: workerSessionNow, setSession: setWorkerSession, failureHandler: workerFailureHandler, setFailure: setWorkerFailure, setImportRecovery: setImportWorkerRecovery },
    view: { setCandidateReview, routeHandoff: routeAcceptedHandoff, claimBodies, setBodiesFor, discardRoute: discardRouteRef, clearInstances: () => setInstanceBodies(new Map()), setPreviewBodies },
    beginOpenIntent, cancelStepExport: cancelStepExportRef, setNotice: setToast,
    evalAbort: evalAbortRef, clearProgress: clearEvalProgress,
  });
  const activeNotice = noticeExpired ? null : notice;
  const toast = workerFailure ? { ...workerFailure, action: { label: 'Retry engine', run: retryWorker } } : activeNotice;

  const clearHistoryBoundaryDraft = useCallback(() => {
    setCheckpointReview(null); clearBodyClipboard(); clearDocumentOpenNotice(); resetDocumentDraft();
  }, [clearBodyClipboard, clearDocumentOpenNotice, resetDocumentDraft, setCheckpointReview]);
  const resetHistoryBoundaryView = useCallback(() => {
    cancelStlExportRef.current(); resetDocumentSection(); clearPinnedFaces();
  }, [clearPinnedFaces, resetDocumentSection]);
  const restoreHistoryIdentity = useCallback((identity: NonNullable<WorkHistory<StudioDoc>['documentIdentity']>) => {
    setCompareBase(null); setDocGeneration(generation => generation + 1); setFileName(identity.fileName); setDirty(identity.dirty);
  }, [setCompareBase, setDirty, setDocGeneration, setFileName]);
  const { doUndo, doRedo, cancelWork } = useDocumentHistoryActions({
    history: { undo, redo, currentUndo: undoStackNow, currentRedo: redoStackNow, setUndo, setRedo },
    document: { doc, current: docNow, marker, currentMarker: markerNow, setDoc: setDocState, setMarker, setSelection },
    boundary: { clearDraft: clearHistoryBoundaryDraft, resetView: resetHistoryBoundaryView, identity: currentDocumentIdentity,
      captureBinding: project.documentBinding, restoreBinding: project.restoreDocument, restoreIdentity: restoreHistoryIdentity },
    stop: { evaluated: evaluatedRef, take: stopDocumentWork, markDirty: () => setDirty(true), notice: setToast },
    invalidateWork: invalidateDocumentWork, cancelReview: cancelNativeReview, cancel,
    onReplayNotice: notice => setToast(prev => (prev?.documentOpen ? prev : notice)),
  });
  const undoNow = useRef(doUndo); undoNow.current = doUndo;

  const featureHistory = useFeatureHistory({
    model: { doc, marker, bodies, selection, skeletonSelection: skeletonSel }, worker: { engine, nextRevision: () => revision.current++ },
    suppression: {
      commit: next => commit(next, false),
      evaluate: next => {
        const candidate = inPlace ? resolveShopRows(next, inPlace.assembly).doc : next;
        return engine.part(prefixDoc(candidate, candidate.nodes.length), revision.current++, 'read');
      },
    },
    changes: {
      canChangeDocument, commit, setSelection, setSkeletonSelection: setSkeletonSel, setEditNode, captureOwner: () => {
        const open = openIntent.current;
        return () => openIntent.current === open && ownsEvaluatedSource() && shownDocNow.current === shownDoc;
      },
    },
    onNotice: (message, options) => setToast(options?.acceptedDocument ? { ...message, documentSource: { doc: docNow.current } } : message),
  });
  const { deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, cascade, setCascade, deleteCascade, deleteSelection } = featureHistory;
  const sketchSection = sectionSketchAction({
    section: { current: sectionRef, live: sectionLive, value: section, exact: sectionExact, exactShown: sectionExactShown, hasExclusions: !!excludedSectionInstances.length },
    model: { doc, evaluated, bodies, ready: fresh && !busy, ownsEvaluation: ownsEvaluatedSource, canChangeDocument },
    opening: { intent: openIntent, pending: () => project.opening() },
    view: {
      viewport,
      autoLookAtSketch: navigationPreferences.preferences.autoLookAtSketch,
      setNotice: setToast,
      setSection,
      clearSelection: () => setSelection(emptySel),
      setSketch,
    },
  });
  const replaceDoc = createDocumentReplacement({
    intent: replacement, currentScope: () => workOwnership.current.scope, documentIdentity: currentDocumentIdentity, project,
    invalidateDocumentWork, commit: next => commit(next, false, true),
    cancelStepExport: () => cancelStepExportRef.current(),
    clearAcceptedDrafts: () => { cageEdRef.current?.cancel(); cancelStlExportRef.current(); resetDocumentSection(); clearBodyClipboard(); clearDocumentOpenNotice(); resetDocumentDraft(); },
    clearCheckpointReview: () => setCheckpointReview(null), clearCompareBase: () => setCompareBase(null), setFileName,
    resetAcceptedView: () => {
      setBodies([]);
      setProjectedCurves([]);
      setBodiesFor(null);
      setInstanceBodies(new Map());
      cancel(); setCutDraft(null); setToast(null); setDocGeneration(g => g + 1); setSelection(emptySel); setPick(null); setInstanceSel([]);
      setIsolatedInstances(undefined); setIsolatedBodyKeys(undefined); setHiddenSkeletonKeys([]); setPeekHiddenActive(false); setDirectSel([]); setSkeletonSel([]); setMeasure(null); clearPinnedFaces(); setEditNode(null);
    },
    resetChatOnFileBoundary: () => { setLabsDemoOrigin(null); resetVersionChatSession(); },
    onNotice: setToast,
  });
  const inPlacePrevWorkspaceRef = useRef<typeof workspace | null>(null);
  const { sessionBlocked, startInPlace: startInPlaceNow, finishInPlaceSession, cancelInPlaceSession } = editInPlaceActions({
    model: { doc, bodies, instanceBodies, instanceSources: shownDoc === doc ? instanceSources : undefined, fresh },
    document: { read: () => docNow.current, beginOpen: beginOpenIntent, replace: next => replaceDoc(next, 'in-place') },
    session: { current: inPlace, read: () => inPlaceNow.current, set: setInPlace, askDiscard, setAskDiscard },
    history: { current: { undo, redo, marker, dirty }, setStacks: stacks => { setUndo(stacks.undo); setRedo(stacks.redo); }, setStatus: (m, d) => { setMarker(m); setDirty(d); } },
    work: {
      busy,
      toolOpen: () => !!active || !!sketch || rendering || drawing || !!measure || !!assembly.draft || !!cageEd.session || !!skel.session || !!parameterEdit || !!shownVariant.current || !!ghost,
      elsewhere: () => ({ chat: chatRunning, importing: stage !== null || !!meshAsk || !!repairAsk, projectOpening: project.opening() }),
    },
    ui: {
      notice: setToast,
      entered: () => {
        inPlacePrevWorkspaceRef.current = workspace;
        setCompareBase(null);
        setVersionsOpen(false);
        setBomOpen(false);
        setLibraryOpen(false);
        if (stepsShown) stepsPanel.onClose();
        if (workspace !== 'Design') setWorkspace('Design');
        setTimeout(() => viewport.current?.fit(), 300);
      },
      returned: owner => {
        const prevWs = inPlacePrevWorkspaceRef.current;
        inPlacePrevWorkspaceRef.current = null;
        if (prevWs && prevWs !== 'Design') setWorkspace(prevWs);
        setInstanceSel([owner]);
      },
      workspaceExit: workspaceModeExit,
    },
  });
  startInPlaceRef.current = startInPlaceNow;
  const [unfoldedSheetKeys, setUnfoldedSheetKeys] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    setUnfoldedSheetKeys(prev => (prev.size === 0 ? prev : new Set()));
  }, [docGeneration]);
  const toggleSheetUnfold3D = useCallback((bodyKey: string) => {
    setUnfoldedSheetKeys(prev => {
      const next = new Set(prev);
      if (next.has(bodyKey)) next.delete(bodyKey);
      else next.add(bodyKey);
      return next;
    });
  }, []);
  const { flatPatternOpen, setFlatView, loadBendTable, dialog: flatPattern } = useStudioSheetPatterns({
    source: sheetRuleSource,
    readCurrent: source => ({
      ...source, doc: docNow.current, evaluated: evaluatedRef.current, bodies: bodiesRef.current,
      open: openIntent.current, worker: workerSessionNow.current, generation: workOwnership.current.generation,
      available: source.available && !project.opening() && markerNow.current === null && !shownVariant.current && !inPlaceNow.current && !activeStore.get(),
    }),
    fileName, engine, nextRevision: () => revision.current++, canChangeDocument, ownsEvaluatedSource, isOpenCurrent,
    openHistory: (index, owns, onOpen) => openHistoryFeatureAt(index, undefined, owns, onOpen),
    commit, onNotice: setToast,
  });

  const { open, save, makeVersion, saveShared, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun, rebuildTaskRun, observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval, checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, reviewTaskRun, decideTaskRunCandidate, cancelLocalCandidateReview, meshImport, editRepair, dxfAsk, setDxfAsk, confirmDxfImport } = useStudioDocumentFiles({
    document: { doc, docNow, fileName, fileNameNow, recoveryDoc: recovery?.doc ?? null, project },
    ownership: {
      saveAcceptanceScope, saveDocumentToken, beginOpenIntent, currentOpenScope, isOpenCurrent, sessionBlocked,
      canOpenImport: () => openAccepted(inPlaceNow.current),
      requestNativeOpen: (accept, focus) => requestNativeOpen.current(accept, focus),
      canReviewLocalCandidate: occurrence => localCandidateView.current(occurrence),
    },
    worker: { engine, workerSessionNow, nextRevision: () => revision.current++, stopImport },
    changes: {
      replaceDoc, setDocState, setFileName, setDirty,
      onTaskRunReopened: run => { setReopenedTaskRun(run); setChat(true); },
      onTaskRunDecided: setDecidedTaskRun,
      onCheckpointOpened: review => { setCheckpointReview(review); setVersionsOpen(true); setLeftPanelTab('versions'); setBrowserOpen(true); if (review.localRun) layout.setDockSheet(true); },
      onCandidateOpened: review => { setCandidateReview({ review, shown: !!review.localRun }); setVersionsOpen(true); setLeftPanelTab('versions'); setBrowserOpen(true); if (review.localRun) layout.setDockSheet(true); },
      onLocalCandidateReviewIntent: () => setCandidateReview(value => (value?.review.localRun ? null : value)),
      onTaskRunStatus: status => setCandidateReview(value => {
        return [value?.review.localRun, value?.review.companion?.localRun].some(local =>
          local && retiresTaskRunReview(status, local.request, local.revision)) ? null : value;
      }),
      rememberRefProblems: (source, problems) => { referenceProblems.current.set(source, problems); clearReferenceChoices(); },
      commit, commitDirect,
    },
    validateSave: () => {
      if (fresh && !busy && markerNow.current === null && shownDocNow.current === doc) return;
      return engine.part(prefixDoc(doc, doc.nodes.length), revision.current++, 'read');
    },
    getCachedBodies: () => (
      (fresh && !busy && markerNow.current === null && shownDocNow.current === doc)
      || (bodiesRef.current.length > 0 && shownDocNow.current === doc)
        ? bodiesRef.current
        : undefined
    ),
    getInstanceBodies: () => instanceBodies,
    beginPlacedOpen,
    fit: () => { if (inspectionCameraClaimedGen.current !== docGenerationNow.current) viewport.current?.fit(); },
    getUnappliedSaveHint: () => (cageEdRef.current?.session ? 'The cage draft is not included. Use Done, then save to include it.' : null),
    resolveSaveIdentity: rootName =>
      tabSessionBridgeRef.current?.getActiveIdentity(rootName) ?? {
        slotId: 'root',
        isRootSlot: true,
        effectiveSaveName: rootName,
        displayLabel: rootName,
      },
    buildSaveRecoveryMeta: (rootName, savedDoc) =>
      tabSessionBridgeRef.current?.buildRecoveryMeta(rootName, savedDoc),
    onSlotSaveCompleted: (identity, savedDoc) => {
      const otherDirty = tabSessionBridgeRef.current?.onActiveSlotSaved(
        identity,
        fileNameNow.current,
        savedDoc,
        project.documentBinding(),
      ) ?? null;
      if (!otherDirty || !hasRecoverableContent(otherDirty.doc)) return false;
      writeRecovery(otherDirty.fileName, otherDirty.doc, otherDirty.meta);
      persistLocalRecovery(otherDirty.fileName, otherDirty.doc, () => true, otherDirty.meta);
      return true;
    },
    onUnconfirmedSave: () => {
      if (!dirtyNow.current || inPlaceNow.current || embedConfig.embed || project.view.part) return;
      const targetDoc = docNow.current;
      persistLocalRecovery(fileNameNow.current, targetDoc, () => docNow.current === targetDoc && dirtyNow.current && !inPlaceNow.current);
    },
    onNotice: setToast,
  });
  editRepairRef.current = editRepair;
  const { meshAsk, setMeshAsk, stage, stageProgress, repairAsk, setRepairAsk, stopStage } = meshImport;

  useEffect(() => {
    if (repairAsk) return;
    const t = setTimeout(() => {
      const s = evictBlobs([doc, ...undo.map(u => u.doc), ...redo.map(r => r.doc), ...(evaluatedRef.current ? [evaluatedRef.current] : []), ...(inPlace ? [inPlace.assembly, ...inPlace.saved.undo.map(u => u.doc), ...inPlace.saved.redo.map(r => r.doc)] : [])]);
      if (s && import.meta.env.DEV) (window as unknown as { __studioBlobs: unknown }).__studioBlobs = { ...blobStats, kept: s.kept, graced: s.graced.length };
    }, 2000);
    return () => clearTimeout(t);
  }, [doc, undo, redo, repairAsk, inPlace]);

  const { refLocal, refErrors, refPending, keepoutBodies, keepoutVerdicts, spec, specRunning, specStale } = useModelChecks({
    model: { doc, evaluated, bodies, fresh, busy, active, sketch, previewBodies },
    worker: { engine, nextRevision: () => revision.current++ }, onNotice: setToast,
  });
  const proposals = useProposalPreview({
    model: { doc, bodies, instances: instanceBodies, marker, active: !!active, sketch: !!sketch },
    worker: { engine, lanes, session: workerSession, currentSession: () => workerSessionNow.current, nextRevision: () => revision.current++ },
    changes: { commit: next => commit(next, false, false, true), currentDoc: () => docNow.current, undo, setPreviewBodies },
    chatRowFiles, displayDirect: D?.directDisplay, onNotice: setToast,
  });
  const { ghost, proposalOverlay, proposalBusy, isStale, partEval, acceptIt, rejectIt } = proposals;
  const heldDraftPreviewClear = heldDraftFacePreviewClear({ proposal: ghost, proposalBusy, comparison: workingComparison, comparisonOverlay: compareOverlay, candidateShown: candidateReview?.shown });
  const heldDraftOpen = openIntent.current;
  const heldDraftWork = { scope: workOwnership.current.scope, generation: workOwnership.current.generation };
  const heldDraftFace = useHeldDraftFace({
    doc, evaluated, index: editNode, problems: refProblems, bodies, worker: workerSession, open: heldDraftOpen, work: heldDraftWork,
    enabled: doc.nodes[editNode ?? -1]?.kind === 'draft' && fresh && !busy && !workerFailure && marker === null
      && !shownVariant.current && !inPlace && !active && !section && !sketch && !rendering && !drawing && !measure
      && !directSel.length && !instanceSel.length && !previewBodies && !assembly.draft && !cageEd.session && !skel.session
      && heldDraftPreviewClear && !routePanelOpen && !routePreviewBodies && !bodyDrag && !instDrag && !exploded
      && !parameterEdit && previewMode === 'none',
    ownsSource: () => heldDraftPreviewClear && heldDraftFaceWorkCurrent(heldDraftWork, workOwnership.current) && heldDraftOpen === openIntent.current && ownsEvaluatedSource() && shownDocNow.current === doc
      && editNodeNow.current === editNode && bodiesRef.current === bodies && referenceProblems.current.get(doc) === refProblems
      && !shownVariant.current && !inPlaceNow.current && !activeStore.get() && !sectionRef.current
      && !nodeEditorDraft.current && !parameterEditNow.current && !project.opening()
      && !workEditRefusal(workOwnership.current, heldDraftWork.scope),
    revision: () => revision.current++,
    evaluate: (next, rev) => engine.part(next, rev, 'refs'),
    accept: (next, problem) => {
      if (!commit(next, false, false, true)) return false;
      referenceProblems.current.set(next, refProblems.filter(value => value !== problem));
      return true;
    },
  });
  const proposalReviewRecovery = proposals.reviewBlocked
    ? active ? `Apply or cancel ${active.cmd.label} to review the proposal.`
      : sketch ? 'Finish or cancel the sketch to review the proposal.'
        : 'Move the rollback bar to the end to review the proposal.'
    : undefined;
  routeContext.current = { blocked: busy || !fresh || !!parameterEdit || marker !== null || !!shownVariant.current || !!active || !!sketch || rendering || drawing || !!measure || !!assembly.draft || !!cageEd.session || !!skel.session || !!ghost };
  const footprintReady = nativeVertexReady && !routeContext.current.blocked && !routePanelOpen && !bodyDrag;
  useEffect(() => routeEditor.discardBlocked(), [busy, fresh, parameterEdit, marker, active, sketch, rendering, drawing, measure, assembly.draft, cageEd.session, skel.session, ghost, doc]);

  const { setRequirement, answerQuestions, acceptAll, refTool, addDrawingFile, addReferenceFile, placeRef, removeRef, confirmBrief } =
    useSpecificationActions({ doc, bodies, commit, engine, revision, setToast, setChat, setChatOutbox });
  const startRef = useRef(start); startRef.current = start;
  const startTool = useCallback((c: Command) => startRef.current(c), []);
  activeRef.current = active;

  // Pick-to-Start: when an unavailable tool armed an input-pick notice, auto-launch it as soon as
  // the user selects a matching target in the viewport.
  const armedPickNoticeRef = useRef<{ notice: StudioNotice; selection: Selection } | null>(null);
  useEffect(() => {
    const pending = notice?.inputPick;
    if (!pending) {
      armedPickNoticeRef.current = null;
      if (autoBodyPickFilterRef.current) {
        autoBodyPickFilterRef.current = false;
        setPickFilter('all');
      }
      return;
    }
    if (armedPickNoticeRef.current?.notice !== notice) {
      armedPickNoticeRef.current = { notice, selection };
      return;
    }
    if (selection === armedPickNoticeRef.current.selection) {
      // Allow picking a closed 3D Skeleton loop (in tree or viewport) to satisfy pending Surface Patch (#1477).
      if (
        pending.id === 'surface-patch'
        && evaluatedSkeletonSel.length > 0
        && !active && !sketch && !busy && fresh && !modelUnavailable && !variants.showing
        && extractClosed3DSkeletonLoopCurves(doc.nodes[evaluatedSkeletonSel[0]!], doc.parameters)
      ) {
        armedPickNoticeRef.current = null;
        if (autoBodyPickFilterRef.current) {
          autoBodyPickFilterRef.current = false;
          setPickFilter('all');
        }
        startRef.current(pending);
      }
      return;
    }
    if (active || sketch || busy || !fresh || modelUnavailable || variants.showing) return;
    const family = filletType(pending.id);
    const avail = family ? filletLaunchAvailability(ctx, family) : studioCommandAvailability(pending, ctx);
    if (!avail.ok) {
      const hasPick = selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || (selection.sketches?.length ?? 0) > 0 || (selection.vertices?.length ?? 0) > 0;
      if (hasPick) {
        const locale = loadStudioLocale();
        const prereq = classifyCommandPrereq(avail.reason, locale);
        // Update dual face+edge pick filter (e.g. Pivot Face #1572) as soon as step 1 (face or edge) is picked.
        const nextAutoFilter = preferredPickFilterForPrereq(prereq, avail.reason, selection);
        if (nextAutoFilter && nextAutoFilter !== pickFilterRef.current) {
          autoBodyPickFilterRef.current = true;
          setPickFilter(nextAutoFilter);
        }
        const nextHint = pending.id === 'delete-face' && selection.faces.length > 0
          ? studioT(locale, 'prereq.reason.deleteFaceUnsupported')
          : `${prereq.reason} ${studioT(locale, 'prereq.hint.pick')}`;
        armedPickNoticeRef.current = { notice, selection };
        if (nextHint !== notice.hint) {
          setToast(current => (current === notice ? { ...current, hint: nextHint } : current));
        }
      }
      return;
    }
    armedPickNoticeRef.current = null;
    if (autoBodyPickFilterRef.current) {
      autoBodyPickFilterRef.current = false;
      setPickFilter('all');
    }
    startRef.current(pending);
  }, [notice, selection, evaluatedSkeletonSel, doc, ctx, active, sketch, busy, fresh, modelUnavailable, variants.showing, setToast]);
  const selectManufactureTab = useCallback((nextTab: ManufactureTab) => {
    setManufactureTab(nextTab);
    if (nextTab === 'print') setPreviewMode('print');
    else if (nextTab === 'cam') setPreviewMode('cnc');
    else if (nextTab === 'mould') {
      if (docNow.current.mould?.pull) {
        setMapKind('draft');
        setPreviewMode('analysis');
      } else {
        setPreviewMode('none');
      }
    } else {
      setPreviewMode('none');
    }
  }, [docNow, setManufactureTab, setMapKind, setPreviewMode]);

  const stashedDesignSelectionRef = useRef<{ doc: StudioDoc; selection: Selection } | null>(null);
  const handleWorkspaceChanged = useCallback((nextWorkspace: StudioWorkspace) => {
    setToast(null);
    setPreviewMode(current => resolvePreviewModeForWorkspace(current, nextWorkspace, manufactureTab));
    if (nextWorkspace !== 'Assemble') setBomOpen(false);
    // #1022: Prevent Design planar-face/edge/vertex inspector from leaking into Assemble, and restore on Design return.
    if (nextWorkspace === 'Assemble') {
      setSelection(prev => {
        const hasSubEntity =
          prev.faces.length > 0 || prev.edges.length > 0 || (prev.vertices?.length ?? 0) > 0;
        if (!hasSubEntity) return prev;
        stashedDesignSelectionRef.current = { doc: docNow.current, selection: prev };
        return { ...emptySel, bodies: prev.bodies };
      });
    } else if (nextWorkspace === 'Design') {
      const stashed = stashedDesignSelectionRef.current;
      if (stashed && stashed.doc === docNow.current) {
        stashedDesignSelectionRef.current = null;
        setSelection(prev => {
          const isEmpty =
            prev.faces.length === 0 &&
            prev.edges.length === 0 &&
            prev.bodies.length === 0 &&
            (prev.vertices?.length ?? 0) === 0 &&
            (prev.sketches?.length ?? 0) === 0;
          return isEmpty ? stashed.selection : prev;
        });
      }
    }
    // #672: Returning to Design clears Assemble's exploded preview so bodies stay assembled for modeling.
    if (nextWorkspace === 'Design' && explodeStore.get() !== 0) explodeStore.set(0);
    if (nextWorkspace === 'Simulate') setPickFilter('face');
    const openProposalCount = docNow.current.proposals?.filter(p => p.status === 'open').length ?? 0;
    if (shouldAutoCloseChatOnWorkspaceChange(nextWorkspace, layout.windowWidth, openProposalCount)) {
      if (chat) setChat(false);
      if (nextWorkspace !== 'Draw') {
        layout.setDockCollapsed(false);
        if (!dockDockedRef.current) layout.setDockSheet(true);
      }
    }
    if (drawing && nextWorkspace !== 'Draw') {
      requestAnimationFrame(() => viewport.current?.fit());
    }
  }, [chat, docNow, drawing, explodeStore, layout, manufactureTab, setBomOpen, setChat, setPickFilter, setPreviewMode, setSelection, setToast]);

  const { showWorkspace, requestWorkspace, requestSketchWorkspace } = createWorkspaceNavigation({
    switchWhenReady: workspaceModeExit.switchWhenReady, readCommandDraft: commandDraft,
    hasEditorDraft: () => !!nodeEditorDraft.current, hasSketch: !!sketch, sketchButton: sketchModeButton,
    showSketch: () => startRef.current(commands.find(command => command.id === 'sketch')!),
    changes: { clearSketch: () => setSketch(null), discardFeatureDraft, clearMeasurement: () => setMeasure(null),
      closeFeatureEditor: () => setEditNode(null), stopPlayback: () => setPlaying(false), setWorkspace, setRendering, setDrawing, onWorkspaceChanged: handleWorkspaceChanged },
  });

  useEffect(() => {
    const onWorkspacePaletteCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail) return;
      if (detail.subAction === 'assembly-bom') {
        showWorkspace('Assemble');
        setBomOpen(true);
      } else if (
        detail.subAction === 'assembly-motion'
        || detail.subAction === 'robot-tcp-ik'
        || detail.subAction === 'robot-export-urdf'
        || detail.subAction === 'robot-workspace'
        || detail.subAction === 'robot-sensor-frames'
        || detail.subAction === 'robot-actuator-inertia'
      ) {
        showWorkspace('Assemble');
        setBomOpen(false);
        activateDomainPack('robotics');
        setDomainPackOverrides(prev => ({ ...prev, robotics: true }));
      } else if (detail.subAction === 'manufacture-toolpath') {
        showWorkspace('Manufacture');
        selectManufactureTab('cam');
      } else if (detail.subAction === 'ecad-auto-enclosure' || detail.subAction === 'ecad-fit-check') {
        const curDoc = docNow.current;
        const pcbInst = !curDoc.pcb ? (curDoc.instances ?? []).find(i => !!i.doc.pcb) : undefined;
        const targetDoc = pcbInst ? pcbInst.doc : curDoc;
        const targetPcb = targetDoc.pcb;
        const locale = loadStudioLocale();
        if (!targetPcb) {
          setToast({
            title: studioT(locale, detail.subAction === 'ecad-auto-enclosure' ? 'ecad.enclosure.noPcbTitle' : 'ecad.fitCheck.noPcbTitle'),
            hint: studioT(locale, 'ecad.noPcbHint'),
            detail: '',
          });
          return;
        }
        try {
          const draft = buildAutoEnclosureDocForPcb(targetDoc);
          if (detail.subAction === 'ecad-auto-enclosure') {
            const report = runPcbEnclosureFitCheckForDoc(draft.doc, draft.fitSpec);
            const minClr = summarizeFitReportClearanceMM(report);
            const nextDoc: StudioDoc = pcbInst
              ? {
                  ...curDoc,
                  instances: (curDoc.instances ?? []).map(i =>
                    i.id === pcbInst.id ? { ...i, doc: draft.doc } : i,
                  ),
                }
              : draft.doc;
            // Use live commitRef.current (never stale closure) so Undo reverts ONLY this enclosure step back to the loaded 3D PCB (#1525).
            commitRef.current(nextDoc, true, false, false);
            const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
            setToast({
              title: studioT(locale, 'ecad.enclosure.generatedTitle'),
              hint: studioT(locale, 'ecad.enclosure.generatedHint', {
                standoffs: draft.standoffs.length,
                cutouts: draft.cutouts.length,
                status: `${report.fitStatus.toUpperCase()}${clrText}`,
              }),
              detail: '',
            });
          } else {
            const report = runPcbEnclosureFitCheckForDoc(targetDoc, draft.fitSpec);
            const minClr = summarizeFitReportClearanceMM(report);
            const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
            setToast({
              title: studioT(locale, 'ecad.fitCheck.title'),
              hint: studioT(locale, 'ecad.fitCheck.summaryHint', {
                status: `${report.fitStatus.toUpperCase()}${clrText}`,
                holes: report.mountingHoles.length,
                ports: report.connectorPorts.length,
              }),
              detail: '',
            });
          }
        } catch (err) {
          setToast({
            title: studioT(locale, detail.subAction === 'ecad-auto-enclosure' ? 'ecad.enclosure.failedTitle' : 'ecad.fitCheck.failedTitle'),
            hint: err instanceof Error ? err.message : String(err),
            detail: '',
          });
        }
      }
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspacePaletteCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspacePaletteCmd);
  }, [activateDomainPack, selectManufactureTab, setBomOpen, setDomainPackOverrides, showWorkspace]);

  const historyPreviewEnabled = fresh && !busy && marker === null
    && !variants.showing && !active && !sketch && !section && !ghost && !compareOverlay && !rendering && !drawing
    && !measure && !routePanelOpen && !inPlace && !cageEd.session && !skel.session && !assembly.draft && !exploded && !bodyDrag
    && previewMode === 'none';
  const { historyAlign, nodeEditorPreview, oppositeRadiusPreview, historyPreviewBodies, alignPreviewBodies } = useStudioHistoryPreviews({
    model: { doc, evaluated, index: editNode, workerSession }, worker: { engine, revision },
    live: { doc: docNow, evaluated: evaluatedRef, workerSession: workerSessionNow, open: openIntent, marker: markerNow, variant: shownVariant },
    enabled: historyPreviewEnabled, heldBodies: heldDraftFace.view?.kind === 'ready' ? heldDraftFace.view.bodies : null,
  });
  const shownPreviewBodies = previewBodies ?? historyPreviewBodies;
  const inspection = useStudioInspectionViews({
    model: { doc, evaluated, bodies, selected: selection.bodies },
    session: { generation: docGeneration, worker: workerSession, project: project.view.store },
    availability: {
      pending: !!(!viewBackend || !fresh || busy || workerFailure || shownDoc !== doc),
      blocked: !!(rendering || drawing || sketch || active || measure || section || marker !== null || variants.showing
        || previewMode !== 'none' || shownPreviewBodies || routePreviewBodies || ghost || compareOverlay
        || workingComparison || candidateReview?.shown || parameterEdit || stepsDisp
        || inPlace || cageEd.session || skel.session || assembly.draft || exploded || bodyDrag || instDrag
        || isolatedInstances || directShown.length || viewAnalysis || mapKind || editNode !== null || routePanelOpen || routeVisualDoc || animatedAt),
    },
    live: { doc: docNow, worker: workerSessionNow, open: openIntent, opening: () => project.opening() },
    getCamera: () => viewport.current?.getCamera() ?? null,
    commitViews: commitInspectionViews,
    onClaimCamera: () => { inspectionCameraClaimedGen.current = docGenerationNow.current; },
  });
  const mateFaces = !!assembly.draft || (!!assembly.selected && !!singleTop(instanceSel));
  const { referenceBrowser, refMarks, refChoices, referenceLabels, previewReference, settleRef, showRefChoices,
    referencePreview, clearReferencePreview, clearReferenceChoices, receiveReferenceLabels } = useStudioReferenceReview({
    source: {
      doc, evaluated, bodies, problems: refProblems, ready: fresh && !busy, drawing,
      edgeBlocked: () => !!(section || previewBodies || sketch || mateFaces),
      faceReady: () => ownsEvaluatedSource() && shownDocNow.current === doc && bodiesRef.current === bodies && marker === null
        && !active && !sketch && !section && !previewBodies && !mateFaces && !ghost && !workingComparison && !bodyDrag && !instDrag
        && !assembly.draft && !cageEd.session && !skel.session && !inPlace && !measure && !workerFailure
        && !routePanelOpen && !routePreviewBodies && !candidateReview?.shown && !inspection.visibleKeys && !pmiEnabled
        && previewMode === 'none',
    },
    owner: { document: docNow, open: openIntent, dispatch: saveDocumentToken, canSettle: () => ownsEvaluatedSource() && canChangeDocument() },
    confirmation: { pushUndo, setDoc, remember: (next, problems) => referenceProblems.current.set(next, problems), setDirty },
    navigation: {
      switchDrawing: ready => workspaceModeExit.switchWhenReady(ready, { readFeature: commandDraft }),
      showDrawing: () => { showWorkspace('Drawing'); setBrowserOpen(true); },
      showModel: (edges, faces = []) => { setDrawing(false); setRendering(false); setMeasure(null); setInstanceSel([]); setDirectSel([]); setSelection({ faces, edges, bodies: [] }); },
    },
    readPart: source => engine.part(source, revision.current++, 'refs'), onNotice: setToast,
  });

  const exportSketchDxf = (index: number) => {
    const n = doc.nodes[index];
    if (n?.kind === 'driven-sketch') {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.dxfFailedTitle'), hint: studioT(locale, 'sessionToast.dxfUnbindHint'), detail: '' });
      return;
    }
    if (n?.kind !== 'sketch') return;
    try { downloadBytes(sketchDxf(n, doc.parameters).bytes, `${fileName}-sketch-${index + 1}.dxf`, 'image/vnd.dxf'); }
    catch (e) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.dxfFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' }); }
  };
  const explodeTextNode = (index: number) => {
    if (!canChangeDocument()) return;
    try {
      const result = explodeTextNodeInDoc(doc, index);
      if (!commit(result.doc)) return;
      setSelection({ ...emptySel, sketches: [result.sketchIndex] });
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.textExplodedTitle'),
        hint: result.explodedShapesCount === 1
          ? studioT(locale, 'sessionToast.textExplodedHintOne')
          : studioT(locale, 'sessionToast.textExplodedHintMany', { count: result.explodedShapesCount }),
        detail: '',
      });
    } catch (e) {
      setToast({
        title: studioT(loadStudioLocale(), 'sketchToast.cannotExplodeText'),
        hint: isRefusal(e) ? e.message : e instanceof Error ? e.message : String(e),
        detail: '',
      });
    }
  };
  const modelExports = useModelExports({
    model: { doc, evaluated, shown: shownDoc, bodies, fresh, busy, massReady, instanceBodies, instancesFresh: (shownDoc.instances ?? []).filter(i => !i.hidden).every(i => { const source = instanceSources.get(i.id), have = instanceBodies.get(i.id); return source?.ok && have?.sourceKey === source.key && samePlacement(have.inst, i); }) },
    engine, fileName: inPlace ? inPlace.name : fileName, current: { doc: docNow, evaluated: evaluatedRef, shown: shownDocNow, name: inPlace ? undefined : fileNameNow }, onNotice: setToast, customPrinters,
    selectedBodyIndices: selectedBodies(selection),
    captureThumbnail: async () => {
      try {
        const blob = await viewport.current?.capture?.();
        if (!blob) return null;
        return new Uint8Array(await blob.arrayBuffer());
      } catch {
        return null;
      }
    },
  });
  cancelStepExportRef.current = modelExports.clearStepAsk;
  cancelStlExportRef.current = modelExports.cancelStlExport;
  const { stepAsk, stlAsk, askStlExport, exportStepFile, exportQuote, exportThreeMf, clearStepAsk } = modelExports;
  const nativePlaneReady = footprintReady && !workingComparison && !instanceSel.length && !previewBodies && !routePreviewBodies
    && !stepAsk && !stlAsk && !meshAsk && !repairAsk && !cascade && !workerFailure && stage === null;
  footprintState.current = {
    ready: footprintReady && editNode === null, selection, editor: editNode,
    midpointReady: nativePlaneReady && editNode === null, insetReady: nativePlaneReady && editNode !== null,
  };

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __studioLayoutReset: () => void }).__studioLayoutReset = () => {
      layout.setChatOpen(false); layout.setChatWidth(CHAT_DEFAULT); layout.setDockSheet(false);
      setToast(null); dismissRecovery(); setCascade(null); setMeshAsk(null); setRepairAsk(null); clearStepAsk();
    };
  }, [layout.setChatOpen, layout.setChatWidth, layout.setDockSheet, dismissRecovery, clearStepAsk, setCascade, setMeshAsk, setRepairAsk, setToast]);

  const historyControls = createStudioHistoryControls({
    document: { current: doc, undo, redo, currentUndo: undoStackNow, currentRedo: redoStackNow, replay: (forward, event) => workspaceModeExit.switchWhenReady(() => { setEditNode(null); if (forward) doRedo(); else doUndo(); }, { event }) },
    sketch: {
      editing: !!sketch, availability: sketchSession.sketchHistoryAvailable, replay: forward => sketchSession.replaySketchHistory(forward, () => {
        setToast(null);
        clearConstraintInspection(constraintInspection, sketch);
        sketchSession.twoPointSnap.cancel();
        sketchSession.arcExtensionSnap.cancel();
        sketchSession.pathGap.cancel();
        sketchSession.circleChord.cancel();
      }, plane => {
        if (!autoLookAtSketchRef.current) return;
        const [min, max] = sketchRegion(bodies, plane);
        viewport.current?.frameSketch(min, max, plane);
      }),
    },
    cage: cageInputActive && cageEd.session ? { availability: { undo: cageEd.loopDraft?.kind !== 'slide' && cageEd.session.undo.length > 0, redo: cageEd.loopDraft?.kind !== 'slide' && cageEd.session.redo.length > 0 }, undo: cageEd.undo, redo: cageEd.redo } : null,
    skeleton: sketch3dInputActive && skel.session ? { availability: skel.historyAvailable, undo: skel.undo, redo: skel.redo } : null,
  });

  const [chatAttachments, setChatAttachments] = useState<readonly ChatContextAttachment[]>(() => clearChatAttachments());
  chatAttachmentsRef.current = chatAttachments;
  const [chatComposerFocusToken, setChatComposerFocusToken] = useState(0);
  useEffect(() => {
    const restored = pendingRestoredAttachmentsRef.current;
    pendingRestoredAttachmentsRef.current = null;
    setChatAttachments(restored ? [...restored] : clearChatAttachments());
  }, [docGeneration]);

  const attachChatAttachments = useCallback((incoming: readonly ChatContextAttachment[]) => {
    if (!incoming.length) return;
    setChatAttachments(prev => upsertChatAttachments(prev, incoming));
    setChat(true);
    setChatComposerFocusToken(n => n + 1);
  }, [setChat]);

  const removeChatAttachmentById = useCallback((id: string) => {
    setChatAttachments(prev => removeChatAttachment(prev, id));
  }, []);

  const clearAllChatAttachments = useCallback(() => {
    setChatAttachments(clearChatAttachments());
  }, []);

  const activeMeasurementAttachmentRef = useRef<ChatContextAttachment | null>(null);

  const attachSelectionToAi = useCallback((overrideSelection?: Selection, clickedPoint?: Vec3 | null) => {
    const targetSel = overrideSelection ?? selection;
    const selectionAttachments = fresh ? buildSelectionAttachments(targetSel, doc, bodies) : [];
    if (selectionAttachments.length) {
      attachChatAttachments(selectionAttachments);
      return;
    }
    const pointTarget = clickedPoint ?? pick;
    if (pointTarget) {
      attachChatAttachments([buildPointAttachment({ point: pointTarget })]);
      return;
    }
    if (activeMeasurementAttachmentRef.current) {
      attachChatAttachments([activeMeasurementAttachmentRef.current]);
      return;
    }
    setChat(true);
    setChatComposerFocusToken(n => n + 1);
  }, [attachChatAttachments, bodies, doc, fresh, pick, selection, setChat]);

  const spatialPinPrompt = useSpatialPinPrompt({
    bodies,
    fresh,
    selection,
    pick,
    docGeneration,
    disabled: drawing || rendering || Boolean(active) || Boolean(sketch),
    projectPoint: point => {
      const canvas = document.querySelector<HTMLCanvasElement>('.vp-canvas');
      const stage = document.querySelector<HTMLElement>('.stage');
      const camera = viewport.current?.camera;
      if (!canvas || !stage || !camera) return null;
      const cRect = canvas.getBoundingClientRect();
      const sRect = stage.getBoundingClientRect();
      const [x, y] = camera.project(point, cRect.width, cRect.height);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x: cRect.left - sRect.left + x, y: cRect.top - sRect.top + y };
    },
    onOpenChat: () => setChat(true),
    onSendOutbox: setChatOutbox,
    onAttachToComposer: attachChatAttachments,
  });

  const placeOnFaceKeyRef = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const viewActionsRef = useRef<{
    restoreHiddenUnderCursor(): void;
    peekFromKeyboard(on: boolean): void;
    togglePeekHidden(): void;
    toggleIsolateSelection(): void;
  }>({
    restoreHiddenUnderCursor: () => {},
    peekFromKeyboard: () => {},
    togglePeekHidden: () => {},
    toggleIsolateSelection: () => {},
  });
  const applyPrintFace = useCallback((body: BodyResult, faceIndex: number): boolean => {
    if (!canChangeDocument()) return false;
    const face = body.mesh.faces[faceIndex];
    if (!face) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.printFaceTitle'), hint: studioT(locale, 'sessionToast.printFaceSelectPlanarHint'), detail: '' });
      return false;
    }
    const result = setBodyPrintFace(doc, body, face);
    if ('error' in result) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.printFaceRequiresPlanarTitle'), hint: result.error, detail: '' });
      return false;
    }
    pushUndo();
    if (!setDoc(result.doc)) return false;
    setDirty(true);
    if (!active && !sketch && !drawing && !rendering && !inPlace) {
      setWorkspace('Manufacture');
      setManufactureTab('print');
      setPreviewMode('print');
    }
    const placement = assessDocumentPrintFacePlacement(result.doc, bodies, { objects: modelExports.threeMfObjectsMode });
    if (placement.status === 'obstructed') {
      const gap = formatPrintMm(placement.clearanceGapMm);
      const blockerText = placement.obstructions
        .map(o => `${o.selfObstruction ? `${o.bodyName} (self)` : o.bodyName} (+${formatPrintMm(o.protrusionMm)} mm)`)
        .join(', ');
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceObstructedTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceObstructedHint', { face: face.name, gap, blockers: blockerText }),
        detail: placement.message ?? '',
      });
    } else if (placement.status === 'conflict') {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceConflictTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceConflictHint'),
        detail: placement.message ?? '',
      });
    } else if (placement.status === 'invalid') {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceWarningTitle', { body: bodyName(result.doc, body) }),
        hint: placement.message ?? studioT(locale, 'sessionToast.printFaceWarningHint'),
        detail: '',
      });
    } else {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceSetTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceSetHint', { face: face.name }),
        detail: '',
      });
    }
    return true;
  }, [active, bodies, canChangeDocument, doc, drawing, inPlace, modelExports.threeMfObjectsMode, pushUndo, rendering, setDirty, setDoc, setManufactureTab, setPreviewMode, setToast, setWorkspace, sketch]);

  const applyPrintFaceSelection = useCallback((): boolean => {
    const picked = selection.faces[0];
    const body = picked ? bodies[picked.body] : undefined;
    if (!picked || !body) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.printFaceShortcutTitle'), hint: studioT(locale, 'sessionToast.printFacePickPlanarHint'), detail: '' });
      return false;
    }
    return applyPrintFace(body, picked.face);
  }, [applyPrintFace, bodies, selection.faces, setToast]);

  const resetBodyPrintFace = useCallback((body?: BodyResult): boolean => {
    if (!canChangeDocument()) return false;
    const next = resetPrintFace(doc, body);
    pushUndo();
    if (!setDoc(next)) return false;
    setDirty(true);
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'sessionToast.printFaceResetTitle'),
      hint: body ? studioT(locale, 'sessionToast.printFaceResetBodyHint', { body: bodyName(doc, body) }) : studioT(locale, 'sessionToast.printFaceResetDefaultHint'),
      detail: '',
    });
    return true;
  }, [canChangeDocument, doc, pushUndo, setDirty, setDoc, setToast]);

  const selectPrinter = useCallback((printerId: string | null): boolean => {
    if (!canChangeDocument()) return false;
    const next: StudioDoc = { ...doc };
    if (printerId) {
      const profile = printerProfile(printerId, customPrinters);
      next.printer = printerId;
      if (profile?.process) next.process = profile.process;
    } else {
      delete next.printer;
    }
    pushUndo();
    if (!setDoc(next)) return false;
    setDirty(true);
    return true;
  }, [canChangeDocument, customPrinters, doc, pushUndo, setDirty, setDoc]);

  const addAndSelectPrinter = useCallback((input: CustomPrinterInput): PrinterProfile => {
    const created = addCustomPrinter(input);
    if (canChangeDocument()) {
      const next: StudioDoc = { ...doc, printer: created.id, process: created.process };
      pushUndo();
      if (setDoc(next)) setDirty(true);
    }
    return created;
  }, [addCustomPrinter, canChangeDocument, doc, pushUndo, setDirty, setDoc]);

  const printPlacement = useMemo(
    () => assessDocumentPrintBedPlacement(doc, bodies, {
      objects: modelExports.threeMfObjectsMode,
      printers: customPrinters,
      fresh,
      busy,
    }),
    [bodies, busy, customPrinters, doc, fresh, modelExports.threeMfObjectsMode],
  );
  const allPrinters = useMemo(() => allPrinterProfiles(customPrinters), [customPrinters]);
  const printPrinterControls = useMemo<PrintPrinterControls>(() => ({
    process: doc.process,
    printerId: doc.printer,
    printers: allPrinters,
    objectsMode: modelExports.threeMfObjectsMode,
    onSelectPrinter: id => { void selectPrinter(id); },
    onAddPrinter: addAndSelectPrinter,
    onObjectsMode: modelExports.setThreeMfObjectsMode,
  }), [addAndSelectPrinter, allPrinters, doc.printer, doc.process, modelExports.setThreeMfObjectsMode, modelExports.threeMfObjectsMode, selectPrinter]);

  const printFaceControls = useMemo(() => {
    const facePlacement = printPlacement.facePlacement;
    const activeFaces = bodies.flatMap(b => {
      const pf = bodyPrintFace(doc, b);
      if (!pf) return [];
      const entry = facePlacement?.faces.find(f => f.bodyKey === b.key);
      return [{
        bodyKey: b.key,
        bodyName: bodyName(doc, b),
        face: pf.face,
        normal: pf.normal,
        ...(entry ? {
          seated: entry.seated,
          faceBedZ: entry.faceBedZ,
          obstructedBy: entry.obstructions.map(o => `${o.selfObstruction ? `${o.bodyName} (self)` : o.bodyName} (+${formatPrintMm(o.protrusionMm)} mm)`),
        } : {}),
      }];
    });
    const picked = selection.faces[0];
    const pickedBody = picked ? bodies[picked.body] : undefined;
    const pickedFace = pickedBody && picked ? pickedBody.mesh.faces[picked.face] : undefined;
    return {
      activeFaces,
      placementStatus: printPlacement.validity === 'pending' ? ('pending' as const) : (facePlacement?.status ?? 'none'),
      placementMessage: facePlacement?.message,
      canApplySelection: Boolean(fresh && !busy && pickedBody && pickedFace && isPlanarPrintFaceCandidate(pickedFace)),
      selectedFaceLabel: pickedFace?.name,
      onApplySelection: () => { void applyPrintFaceSelection(); },
      onReset: (bodyKey?: string) => {
        const target = bodyKey ? bodies.find(b => b.key === bodyKey) : undefined;
        void resetBodyPrintFace(target);
      },
    };
  }, [applyPrintFaceSelection, bodies, busy, doc, fresh, printPlacement, resetBodyPrintFace, selection.faces]);

  const finishAndExtrudeRef = useRef<(() => void) | null>(null);
  const applyHudRef = useRef<((owner: Active) => void) | null>(null);

  useStudioKeyboard({
    dialog: {
      blocked: help || navPrefsOpen || workspaceModeExit.pending || !!cascade, paletteOpen: palette,
      openPalette: () => setPalette(true), closePalette: () => setPalette(false), openHelp: () => setHelp(true),
      dismissInspection: () => !help && !navPrefsOpen && !palette && !stepAsk && !workspaceModeExit.pending && (cancelNativeReview(true) || clearConstraintInspection(constraintInspection, sketch)),
      heldDraftFace: heldDraftFace.view ? heldDraftFace.cancel : undefined,
      heldShellFace: shellFaceEditor.current ? shellFaceEditor.cancel : undefined,
      finishEdge: finishEdgeEditor.current ? finishEdgeEditor.cancel : undefined,
      stepExport: stepAsk ? clearStepAsk : undefined,
    },
    spatialPin: !drawing && !rendering ? {
      open: spatialPinPrompt.open,
      openPrompt: spatialPinPrompt.openFromKeyboard,
      closePrompt: spatialPinPrompt.close,
    } : undefined,
    spacePan: {
      enabled: navigationPreferences.preferences.spaceToPan,
      heldRef: spaceHeldRef,
      usedRef: spaceUsedRef,
      downAtRef: spaceDownAtRef,
      onHoldChange: setSpacePanActive,
    },
    toggleAiCopilot: () => setChat(v => !v),
    attachSelectionToAi: () => attachSelectionToAi(),
    keymap: keymapPreferences.preferences,
    model: {
      doc, evaluated, bodiesFor, bodies, marker, clipboard, chatSelection, selection, directSelection: directSel, skeletonSelection: evaluatedSkeletonSel,
      canChange: canChangeDocument, commit, commitDirect, deleteSelection,
      clearSelection: () => { setSelection(emptySel); setInstanceSel([]); setDirectSel([]); setSkeletonSel([]); },
      fit: bounds => viewport.current?.fit(bounds), notice: setToast,
    },
    drawing, save, replayHistory: historyControls.replay,
    command: {
      active,
      start,
      apply: () => {
        const cur = activeStore.get();
        if (cur && applyHudRef.current) {
          applyHudRef.current(cur);
          return;
        }
        apply();
      },
      cancel,
      repeat: commandApply.requestRepeat,
    },
    repeatCommand: { shortcut: repeatShortcutPref.shortcut, run: repeatLastCommand },
    sketch: {
      current: sketch, update: setSketch, switchTool: selectSketchTool, toggleConstruct: toggleSketchConstruction, lookAtPlane: lookAtSketchPlane, deleteSelection: sketchSession.deleteSketchSelection, hasInspectedConstraint: sketchSession.hasInspectedConstraint, finish: sketchSession.finishSketch,
      finishAndExtrude: () => finishAndExtrudeRef.current?.(),
      finishOpenChain: () => {
        const current = sketch;
        const next = finishActiveOpenSketchChain(current);
        if (!current || !next) return false;
        sketchSession.recordSketchDraft(current, next);
        setSketch(next);
        return true;
      },
      cancelAction: repeat => !!(sketchSession.circleChord.escape(repeat) || sketchSession.overlaidLines.close() || sketchSession.openEnds.hide() || sketchSession.twoPointSnap.cancel() || sketchSession.arcExtensionSnap.cancel() || sketchSession.pathGap.cancel()),
      applyAction: () => !!(sketchSession.circleChord.input.read(sketch) || sketchSession.twoPointSnap.input.read() || sketchSession.arcExtensionSnap.input.read(sketch) || sketchSession.pathGap.input.read(sketch)),
    },
    cageKey: cageInputActive ? event => cageEd.onKey(event, keymapPreferences.preferences) : undefined,
    skeletonKey: sketch3dInputActive ? event => skel.onKey(event, (readFeature, close) => workspaceModeExit.switchWhenReady(close, { readFeature }), keymapPreferences.preferences) : undefined,
    hasSkeletonTypedLength: sketch3dInputActive ? skel.hasTypedLength : undefined,
    quickDrawKey: canStartQuickDraw ? event => {
      const tool = mapKeyToQuickDrawTool(event.code, event.key);
      if (!tool) return false;
      event.preventDefault();
      return startQuickDrawOnFace(tool);
    } : undefined,
    quickDraw: quickDrawSession ? {
      active: true,
      hasClosedProfile: quickDrawHasClosedProfile,
      cancel: cancelQuickDraw,
      commitDefaultSolid: () => commitQuickDrawSolid({
        kind: 'extrude',
        op: sketchNowRef.current?.base ? 'join' : 'new',
        height: quickDrawSession.heightMm,
      }),
    } : undefined,
    placeOnFaceKey: event => placeOnFaceKeyRef.current?.(event) ?? false,
    hiddenUnderCursor: {
      peek: on => viewActionsRef.current.peekFromKeyboard(on),
      restore: () => viewActionsRef.current.restoreHiddenUnderCursor(),
    },
    assemblySteps: {
      ...stepKeyboardActions,
      active: stepKeyboardActions.active && !cageEd.session && !skel.session && !skel.tool,
    },
    printFace: () => { void applyPrintFaceSelection(); },
    measurement: {
      active: !!measure, canFocus: !rendering && !drawing && !sketch && !active && !!(measure || pinnedFaces.pair),
      focus: () => { layout.setDockSheet(true); setMeasurementFocus(true); }, clear: () => setMeasure(null),
    },
    escape: {
      hasDirectCandidate: () => parameterEditNow.current?.kind === 'direct',
      discardDirectCandidate: () => discardDirectCandidateRef.current(),
      discardRoute: routePanelOpen && !active && !sketch && !assembly.draft && !measure && !cageEd.session && !skel.session ? () => discardRouteRef.current() : undefined,
      invalidateProjection: () => { projectionRequest.current++; },
      cancelAssembly: (
        assembly.draft
          ? assembly.cancel
          : cutDraft
            ? () => setCutDraft(null)
            : libraryOpen
              ? () => setLibraryOpen(false)
              : bomOpen
                ? () => setBomOpen(false)
                : stepsShown
                  ? () => stepsPanel.onClose()
                  : interference.result
                    ? interference.close
                    : previewMode === 'clearance'
                      ? () => choosePreview('none')
                      : undefined
      ),
      cancelSectionFacePick: repeat => sectionVertexActions.current.escape(repeat) || cancelSectionFacePick(repeat),
      cancelArmedCommand: () => {
        if (!notice?.inputPick) return false;
        armedPickNoticeRef.current = null;
        setToast(null);
        setPickFilter('all');
        return true;
      },
      dismissNotice: () => {
        if (!notice) return false;
        armedPickNoticeRef.current = null;
        setToast(null);
        setPickFilter('all');
        return true;
      },
    },
  });

  const effectiveCompareOverlay = compareOverlay ?? (ghost ? null : editChangeDiff.overlay);
  const appearance = useModelAppearance({
    model: { doc, evaluated, bodies }, preview: { active, previewBodies: shownPreviewBodies, previewNodes, routePreviewBodies, ghost, proposalOverlay, compareOverlay: effectiveCompareOverlay },
    display: { inspectionVisibleKeys: inspection.visibleKeys, bodyDrag: !!bodyDrag, section: !!section, sketch: !!sketch, sectionBodies, sectionExactShown, sectionExact, animatedAt },
  });
  const { drawnBodies, shownBodies, animatedOffsets, bodyColors, bodyMaterials, bodyLookKeys, hiddenBodies, docGhostBodies, bodyOpacities, faceColors, proposalTint, placeSkip } = appearance;
  const isolatedBodies = useMemo(() => {
    if (!isolatedBodyKeys?.length) return undefined;
    const keys = new Set(isolatedBodyKeys);
    const out = new Set<number>();
    shownBodies.forEach((b, i) => { if (keys.has(b.key)) out.add(i); });
    return out.size ? out : undefined;
  }, [isolatedBodyKeys, shownBodies]);
  const placeOnFace = usePlaceOnFaceController({ activeStore, bodies, hiddenBodies, docGhostBodies, isolatedBodies, isolatedInstances, shownBodies });
  placeOnFaceKeyRef.current = placeOnFace.handleKey;
  useStudioViewportDevHooks({
    model: { doc, bodies, fresh: bodiesFor === evaluated, massReady },
    view: { bodies: shownBodies, colors: bodyColors, viewport },
    input: { selection, active: active?.cmd.id ?? null, sketch: !!sketch, measure: !!measure, setSelection, setInstanceSel, setDirectSel, onPick },
    cage: cageEdRef,
  });

  const { scalarMaps: analysisScalarMaps, isoclines, mouldShown, mapLegend: analysisMapLegend, mapUnavailableReason, mapNote, dfmSummary } = useAnalysisMaps({ doc, evaluated, shownBodies, mapKind, rendering, sketch,
    previewBodies, viewport, engine, revision, lanes, mouldResult, setMouldResult, mouldSpread, halvesShownRef, viewBackend });

  const [simulationMode, setSimulationMode] = useState<'fea' | 'dynamics' | 'forming' | 'twin'>('fea');
  const [dynamicsTransforms, setDynamicsTransforms] = useState<Map<number, Float64Array> | null>(null);
  const [simulationOutcome, setSimulationOutcome] = useState<StudioSimulationOutcome | null>(null);
  const [simulationOverlayEnabled, setSimulationOverlayEnabled] = useState(true);
  const [feaDeformScale, setFeaDeformScale] = useState<number>(10);
  const [feaCustomLegendRange, setFeaCustomLegendRange] = useState<LegendRange | null>(null);
  const [feaProbePoint, setFeaProbePoint] = useState<readonly [number, number, number] | null>(null);
  const [twinReplayIndex, setTwinReplayIndex] = useState(12);
  useEffect(() => {
    setSimulationOutcome(null);
    setDynamicsTransforms(null);
    setFeaProbePoint(null);
    setFeaCustomLegendRange(null);
    resetSimulateAdvancedResults(docGeneration);
  }, [docGeneration]);
  useEffect(() => {
    if (workspace !== 'Simulate' || (simulationMode !== 'dynamics' && simulationMode !== 'forming')) {
      setDynamicsTransforms(null);
    }
  }, [workspace, simulationMode]);
  const commitSimulationStudy = useCallback((nextStudy: SimulationStudyDoc) => {
    const current = docNow.current;
    const prevStudy = current.simulation;
    // Display-field-only toggles (Von Mises / Displacement / Safety Factor) should not pollute the
    // CAD geometry Undo/Redo stack (#1511).
    const displayOnlyChange = Boolean(
      prevStudy
      && prevStudy.material === nextStudy.material
      && prevStudy.gravity === nextStudy.gravity
      && prevStudy.meshDivisions === nextStudy.meshDivisions
      && prevStudy.targetSafetyFactor === nextStudy.targetSafetyFactor
      && prevStudy.fixedFaces === nextStudy.fixedFaces
      && prevStudy.loads === nextStudy.loads
      && prevStudy.telemetryBindings === nextStudy.telemetryBindings
      && prevStudy.displayField !== nextStudy.displayField,
    );
    if (displayOnlyChange) {
      const updatedDoc: StudioDoc = { ...current, simulation: nextStudy };
      docNow.current = updatedDoc;
      setDocState(updatedDoc);
      return;
    }
    commit({ ...current, simulation: nextStudy });
  }, [commit, docNow, setDocState]);
  const runSimulationSolve = useCallback((studyOverride?: SimulationStudyDoc) => {
    const currentDoc = docNow.current;
    const study = studyOverride ?? currentDoc.simulation;
    if (!study) {
      setSimulationOutcome({
        ok: false,
        message: 'Configure at least one Fixed Support and Force Load first.',
        errorKey: 'simulate.error.configureFirst',
      });
      return;
    }
    if (study.loads.some(l => !Number.isFinite(l.magnitudeN) || l.magnitudeN <= 0)) {
      setSimulationOutcome({
        ok: false,
        message: 'Force magnitude must be a positive number (> 0 N).',
        errorKey: 'simulate.error.invalidForce',
      });
      return;
    }
    const solvedDoc = studyOverride ? { ...currentDoc, simulation: studyOverride } : currentDoc;
    void import('../../viewport/simulationFea').then(({ solveStudioSimulation }) => {
      const result = solveStudioSimulation(shownBodies, study);
      if (result.ok) {
        const stampedResult = stampStudioFeaResult(solvedDoc, {
          passesTargetSf: result.passesTargetSf,
          maxVonMisesMPa: result.fea.maxVonMisesMPa,
          minSafetyFactor: result.fea.minSafetyFactor,
        });
        setSimulationOutcome({ ...result, stampedResult });
        setSimulationOverlayEnabled(true);
      } else {
        setSimulationOutcome(result);
      }
    });
  }, [docNow, shownBodies]);
  const clearSimulationResults = useCallback(() => {
    setSimulationOutcome(null);
  }, []);

  const [digitalTwinSession, setDigitalTwinSession] = useState<DigitalTwinReplaySession | null>(null);
  const [digitalTwinScalarMaps, setDigitalTwinScalarMaps] = useState<ScalarMap[] | null>(null);
  useEffect(() => {
    if (workspace !== 'Simulate' || simulationMode !== 'twin') {
      setDigitalTwinSession(null);
      setDigitalTwinScalarMaps(null);
      return;
    }
    let cancelled = false;
    void import('../../viewport/simulationDigitalTwin').then(
      ({ buildDigitalTwinReplaySession, buildDigitalTwinThermalScalarMap }) => {
        if (cancelled) return;
        const session = buildDigitalTwinReplaySession(shownBodies, doc.simulation?.telemetryBindings ?? []);
        setDigitalTwinSession(session);
        setDigitalTwinScalarMaps(
          session && simulationOverlayEnabled
            ? [buildDigitalTwinThermalScalarMap(session, twinReplayIndex)]
            : null,
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, simulationMode, shownBodies, doc.simulation?.telemetryBindings, simulationOverlayEnabled, twinReplayIndex]);

  const activeFeaScalarMaps = useMemo(() => {
    if (!simulationOutcome?.ok) return null;
    return applyScalarMapDeformationAndLegend(
      simulationOutcome.scalarMaps,
      simulationOutcome.refinedDisplacements,
      feaDeformScale,
      feaCustomLegendRange,
    );
  }, [simulationOutcome, feaDeformScale, feaCustomLegendRange]);
  const feaOutcomeFresh = simulationOutcome?.ok && simulationOutcome.stampedResult
    ? inputFreshnessOf(simulationOutcome.stampedResult, doc).state === 'current'
    : true;
  const feaMapActive = workspace === 'Simulate' && simulationMode === 'fea' && simulationOverlayEnabled && !!simulationOutcome?.ok && feaOutcomeFresh && !rendering && !drawing && !sketch;
  const twinMapActive = workspace === 'Simulate' && simulationMode === 'twin' && simulationOverlayEnabled && !!digitalTwinScalarMaps?.length && !rendering && !drawing && !sketch;
  const simulationMapActive = feaMapActive || twinMapActive;
  const scalarMaps = twinMapActive && digitalTwinScalarMaps
    ? digitalTwinScalarMaps
    : feaMapActive && activeFeaScalarMaps
      ? activeFeaScalarMaps
      : analysisScalarMaps;
  const mapLegend = twinMapActive && digitalTwinScalarMaps && (viewBackend === 'webgpu' || viewBackend === 'cpu')
    ? digitalTwinScalarMaps[0] ?? null
    : feaMapActive && activeFeaScalarMaps && (viewBackend === 'webgpu' || viewBackend === 'cpu')
      ? activeFeaScalarMaps[0] ?? null
      : analysisMapLegend;
  const mapScope = mapSourceScope({ shownBodies, sectionBodies, sectionExactShown, gpuSection });
  const instanceLooks = useInstanceLooks(doc, instanceBodies);
  const sectionDisplay = useStudioSectionDisplay({
    bodies, instancesPlaced, section, sketch, gpuSection, shownBodies, sectionBodies, sectionExactShown, sectionLive, active, dragSection,
    excludedInstances: excludedSectionInstances,
    units: doc.drawing?.units,
    placed: {
      isolated: isolatedInstances, looks: instanceLooks, open: openIntent, currentModel: fresh && !busy && !workerFailure,
      ready: () => renderGeometryReady && !rendering && !drawing && !cutDraft && !instDrag && !stepsDisp && !assembly.draft,
      ownsModel: () => ownsEvaluatedSource() && shownDocNow.current === doc && markerNow.current === null
        && !shownVariant.current && !inPlaceNow.current && !project.opening() && !explodeStore.get(),
    },
  });
  const { sectionBox, sectionHatchOn, setSectionHatchOn, hatchStep, sectionClip, sectionLiveView, sectionHatchLines, sectionDrag } = sectionDisplay;
  const sectionViews = useNamedSectionViews({
    doc,
    docGeneration,
    section,
    sectionHatchOn,
    sectionBox,
    setSection,
    setSectionHatchOn,
    setSectionFacePick,
    commitViews: commitSectionViews,
    disabledReason: (!fresh || busy || marker !== null || variants.showing || rendering || drawing || sketch || inPlace)
      ? 'Wait until active edits or preview finish before editing section views.'
      : undefined,
  });
  useStudioSectionOverlayDevHooks({
    section: { state: sectionState, display: sectionDisplay, gpu: gpuSection, exactShown: sectionExactShown, bodies: sectionBodies, excludedInstances: excludedSectionInstances },
    view: { viewport, shownBodies, alignPreviewBodies, editNode, offsets: animatedOffsets },
    overlays: { proposal: proposalOverlay, comparison: compareOverlay, tint: !!proposalTint }, setBenchCloud,
  });

  const filletPickedEdgeHighlight = readFilletPickedEdgeHighlight(filletPickedEdgeRequest, {
    active, doc, evaluated, commandDoc, bodies,
    available: fresh && !busy && ownsEvaluatedSource() && marker === null && !shownVariant.current && !inPlace
      && !section && !sketch && !ghost && !rendering && !drawing && !bodyDrag && !exploded && !jointTree && !instDrag
      && !cageEd.session && !routePreviewBodies && previewMode === 'none' && !workingComparison && !candidateReview?.shown
      && (shownBodies === drawnBodies || shownBodies === previewBodies)
      && !!filletPickedEdgeRequest && !!bodies[filletPickedEdgeRequest.edge.body] && !lookOf(doc, bodies[filletPickedEdgeRequest.edge.body]).hidden,
  });
  const filletBottleneckHighlight = useMemo(() => {
    if (!active || active.preview !== 'error' || !active.ctx.selection.edges.length) return null;
    if (active.fillet?.type !== 'edge' && active.cmd.id !== 'chamfer') return null;
    if (!shouldDiagnoseFilletBottleneck(active.error)) return null;
    const fieldKey = active.cmd.id === 'chamfer' ? 'distance' : 'radius';
    const requested = Number(active.values[fieldKey]);
    if (!Number.isFinite(requested) || requested <= 0) return null;
    const diag = diagnoseFilletBottleneck(active.ctx.bodies, active.ctx.selection.edges, requested);
    return diag && diag.segments.length > 0 ? diag.segments : null;
  }, [active]);
  const liveMeasurement = useLiveMeasurement({
    doc, bodies, targets: measure, current: fresh && !busy,
    placed: {
      available: (measure !== null || placedMeasureContext) && fresh && !busy && shownDoc === doc
        && !section && !exploded && !jointFk && !instDrag && !cutDraft && !stepsDisp && !isolatedInstances
        && !ghost && !candidateReview?.shown && !workingComparison && !previewBodies && !routePreviewBodies,
      evaluated: instanceBodies, sources: instanceSources, looks: instanceLooks,
    },
  });
  const activeTnpViewportSelection = useMemo(
    () =>
      resolveActiveTnpViewportSelection({
        bodies,
        tnpItems: tnpReviewState.items,
        tnpOpen: tnpReviewState.open,
        hoveredSelection: tnpHoverSelection,
      }),
    [bodies, tnpReviewState.items, tnpReviewState.open, tnpHoverSelection],
  );
  const tnpGhostTargets = useMemo(
    () =>
      buildTnpGhostTargets({
        doc: tnpReviewState.baseDoc ?? doc,
        bodies,
        tnpItems: tnpReviewState.items,
        tnpOpen: tnpReviewState.open,
        hoveredCandidate: tnpHoveredCandidate,
        refProblems,
      }),
    [tnpReviewState.baseDoc, doc, bodies, tnpReviewState.items, tnpReviewState.open, tnpHoveredCandidate, refProblems],
  );
  const rebindTnpGhost = useCallback(
    (action: TnpGhostReattachAction) => {
      if (action.kind === 'tnp-item') {
        rebindTnpCandidate(action.item, action.candidateRef);
      } else {
        void settleRef(action.problemIndex, action.candidateRef);
      }
    },
    [rebindTnpCandidate, settleRef],
  );

  measureInstances.current = liveMeasurement.placedSources;
  const viewportSelection = useViewportSelectionPresentation({
    scene: { current: fresh && !busy, unavailable: modelUnavailable, shown: shownBodies, drawn: drawnBodies, preview: previewBodies, hidden: hiddenBodies },
    command: { active, doc: commandDoc, canPick: !section && !sketch && !inPlace && !cageEd.session && !routePreviewBodies && !ghost && !rendering && !drawing && !bodyDrag && previewMode === 'none' },
    section: { doc, section, cutFrom: nextSerial(evaluated), sourceBodies: bodies, sourceKeys: sectionExact?.from, exactView: sectionExactShown && shownBodies === sectionBodies, showSelection: !!(section && sectionBodies && !sketch && !previewBodies), sourceEdges: liveMeasurement.picks ?? selection.edges },
    highlights: {
      replacement: finishEdgeEditor.previewEdges,
      hideSource: !!(routePreviewBodies || routePanelOpen || shownPreviewBodies || sketch),
      mateFaces: mateFaces ? assembly.highlight.faces : !active && !measure && !sketch && !section && stepConnVisuals?.baseFaces.length ? stepConnVisuals.baseFaces : null,
      source: activeTnpViewportSelection ?? shellFaceEditor.previewSelection ?? liveMeasurement.selection ?? selection,
    },
  });
  commandPickScope.current = viewportSelection.commandScope;

  const refShown = useMemo(() => { const set = readReferences(doc.references); return [...set.references.flatMap(r => placeReference(refLocal.get(r.id) ?? [], r.at)), ...keepoutBodies]; }, [doc.references, refLocal, keepoutBodies]);
  const ghostExtra = useMemo(() => (inPlace ? [...refShown, ...inPlace.context] : refShown), [refShown, inPlace?.context]);
  const viewBodies = useMemo(() => (ghostExtra.length ? [...shownBodies, ...ghostExtra] : shownBodies), [shownBodies, ghostExtra]);
  const sewCandidateShown = !!previewBodies?.length && shownBodies === previewBodies && !cageEd.session;
  const directDraftReady = placedMeasureContext && !section && !measure && !bodyDrag && !exploded && !jointTree && editNode === null
    && !instanceSel.length && !workingComparison && !candidateReview?.shown
    && !ghost && !previewBodies && !variants.showing && shownDoc === doc && fresh && !busy && !workerFailure
    && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies);
  const ownsDirectDraft = () => placedMeasureContextReady() && ownsEvaluatedSource() && !parameterEditNow.current && !project.opening();
  const bridge = useBridgeCurve({ model: { doc, evaluated, bodies, selection, directSelection: directSel, ready: directDraftReady }, engine, current: ownsDirectDraft, commit: (next, id) => { if (!commitDirect(next, [id])) return false; setSelection(emptySel); return true; } });
  const directFill = useDirectFill({ doc, selected: directSel, ready: directDraftReady && directReady, current: ownsDirectDraft, commit: (next, id) => commitDirect(next, [id]) });
  const viewportDirect = useMemo(() => {
    const items = sewPreviewDirect(directShown, active?.cmd.id, active?.ctx, sewCandidateShown);
    const projected = (previewProjectedCurves ?? projectedCurves).flatMap(c => c.display);
    return projected.length || bridge.preview.length || directFill.preview.length
      ? [...items, ...projected, ...bridge.preview, ...directFill.preview]
      : items;
  }, [directShown, projectedCurves, previewProjectedCurves, active?.cmd.id, active?.ctx, sewCandidateShown, bridge.preview, directFill.preview]);
  viewBodiesRef.current = viewBodies;
  sectionPickRef.current = viewportSelection.sectionPick;

  const sectionVertex = useStudioSectionVertex({
    model: { doc, evaluated, worker: workerSession }, state: sectionState, selection: viewportSelection, open: openIntent,
    view: { exactShown: sectionExactShown, shownBodies, sectionBodies, backend: viewBackend },
    available: () => fresh && !busy && !modelUnavailable && !workerFailure && !active && !measure && sectionFacePick === null && !sketch && !rendering && !drawing
      && marker === null && shownDoc === doc && !variants.showing && !inPlace && !doc.instances?.length && !doc.direct
      && !ghost && !workingComparison && !bodyDrag && !exploded && !cageEd.session && !routePreviewBodies,
    box: sectionBox, engine, nextRevision: () => revision.current++, projectOpening: () => project.opening(),
    live: owner => docNow.current === owner.doc && evaluatedRef.current === owner.evaluated && ownsEvaluatedSource()
      && sectionRef.current === owner.section && !sectionLive.get() && !activeStore.get() && !project.opening()
      && openIntent.current === owner.open && workerSessionNow.current === owner.worker,
  });
  sectionVertexActions.current = sectionVertex;

  const pinView = !rendering && !drawing && !sketch;
  const massPinView = pinView && previewMode === 'none';
  const pinReady = pinView && nativeVertexReady && shownDoc === doc && !workerFailure
    && !bodyDrag && !ghost && !workingComparison && !cageEd.session && !skel.session
    && !routePanelOpen && !previewBodies && !routePreviewBodies && !halvesShownRef.current
    && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies);
  const massPinIdle = !active && !measure && !directSel.length && !instanceSel.length;
  const [promotedVariables, setPromotedVariables] = useState<Record<string, PromotedMeasuredVariable>>({});
  useEffect(() => {
    setPromotedVariables(prev => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      const reconciled = reconcileMeasuredVariables({ doc, records: prev });
      const nextKeys = Object.keys(reconciled.records);
      if (
        nextKeys.length === keys.length &&
        nextKeys.every(k => prev[k]?.status === reconciled.records[k]?.status && prev[k]?.value === reconciled.records[k]?.value && prev[k]?.docRevision === reconciled.records[k]?.docRevision)
      ) {
        return prev;
      }
      return reconciled.records;
    });
  }, [doc]);

  const historyHandleOpen = openIntent.current, historyScope = workOwnership.current.scope;
  const currentHistorySource = () => docNow.current === doc && evaluatedRef.current === evaluated && ownsEvaluatedSource()
    && workerSessionNow.current === workerSession && openIntent.current === historyHandleOpen
    && markerNow.current === null && !shownVariant.current && !inPlaceNow.current;
  const { gizmo, handles: baseHandles, dragTransforms } = useStudioHistoryHandles({
    model: { doc, evaluated, bodies, selection, marker, editNode },
    source: { commandDoc, engine, worker: workerSession, open: historyHandleOpen, scope: historyScope, variant: variants.showing, fresh, busy, instances: !!doc.instances?.length || !!instanceSel.length, inPlace: !!inPlace, nextRevision: () => revision.current++ },
    context: {
      sketch,
      rendering,
      drawing,
      measure,
      assemblyDraft: assembly.draft,
      instanceCount: instanceSel.length,
      snapStep,
      idleEditDisabled: workspace === 'Simulate' || workspace === 'Manufacture' || Boolean(toast?.inputPick),
    },
    enabled: {
      viewport: !cageEd.session && !skel.session && !section && previewMode === 'none',
      fillet: fresh && !busy && !workerFailure && marker === null && !variants.showing && !inPlace && !doc.instances?.length
        && !instanceSel.length && !directSel.length && !bodyDrag && !exploded && !ghost && !workingComparison
        && !candidateReview?.shown && !parameterEdit && !routePanelOpen && !routePreviewBodies,
    },
    ownership: {
      split: currentHistorySource, editor: () => editNodeNow.current === editNode && !nodeEditorDraft.current,
      idle: () => !activeStore.get() && !nodeEditorDraft.current, canChangeDocument,
      fillet: () => currentHistorySource() && shownDocNow.current === doc && bodiesRef.current === bodies
        && workOwnership.current.scope === historyScope && !workEditRefusal(workOwnership.current, historyScope)
        && editNodeNow.current === editNode && !sectionRef.current && !nodeEditorDraft.current
        && !parameterEditNow.current && !project.opening() && !referenceProblems.current.get(doc)?.length,
    },
    command: { active, ctx, setActive, handleDrag, previewFor, readActive: activeStore.get },
    drag: { bodyDrag, setBodyDrag },
    contactStop,
    lifecycle: { previewBodies, retirePreview: commandPreview.retire, clearApply: commandApply.clearApply },
  });

  const measurementReadouts = useStudioMeasurementReadouts({
    session: measurementSession,
    model: {
      doc,
      bodies,
      liveBodies: shownBodies,
      dragTransforms,
      isCurrent: () => docNow.current === doc && workerSessionNow.current === workerSession,
    },
    live: liveMeasurement,
    view: { showActive: fresh && !rendering && !sketch, showPin: pinView, nativeReady: pinReady, meshCircleReady: pinReady && !exploded && !assembly.draft && !stepsDisp && !isolatedInstances, pickFilter },
    mass: { show: massPinView, idle: massPinIdle, material, selected: selection.bodies, current: fresh && shownDoc === doc && marker === null && !inPlace && !doc.instances?.length && !workerFailure, canPin: massPinView && massPinIdle && !busy && !selection.faces.length && !selection.edges.length && !selection.vertices?.length },
    onSaveDrivenDimension: (name, spec: DrivenDimensionSpec) => {
      if (!canChangeDocument()) return;
      const nextDoc: StudioDoc = { ...doc, drivenDimensions: { ...(doc.drivenDimensions ?? {}), [name]: spec } };
      if (commit(nextDoc, false)) {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.drivenDimSavedTitle', { name }), hint: studioT(locale, 'sessionToast.drivenDimSavedHint'), detail: '' });
      }
    },
    onPromoteMeasuredVariable: (rawName, value, label) => {
      if (!canChangeDocument()) {
        return { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
      const res = promoteMeasuredVariable(doc, {
        name: rawName,
        value,
        source: { kind: 'measurement', label },
      });
      if (!res.ok) return { error: res.error };
      if (!commit(res.doc, false)) {
        return { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
      setPromotedVariables(prev => ({ ...prev, [res.record.name]: res.record }));
      showLeftTab('specs');
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.measuredPromotedTitle', { name: res.record.name, value: String(res.record.value) }),
        hint: studioT(locale, 'sessionToast.measuredPromotedHint'),
        detail: '',
      });
      return { ok: true };
    },
    onSendMeasurementToAi: attachment => attachChatAttachments([attachment]),
    onDriveParallelFace: (nextDoc, targetMm) => {
      if (!canChangeDocument()) return false;
      const ok = commit(nextDoc, false);
      if (ok) {
        const rounded = Math.round(targetMm * 1000) / 1000;
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'measure.driveToastTitle', { value: String(rounded) }),
          hint: studioT(locale, 'measure.driveToastHint'),
          detail: '',
        });
      }
      return ok;
    },
    onApplyDrivingDistance: (nextDoc, targetMm, bodyLabel) => {
      if (!canChangeDocument()) return false;
      const ok = commit(nextDoc, false);
      if (ok) {
        const rounded = Math.round(targetMm * 1000) / 1000;
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'dim3d.appliedToastTitle', { body: bodyLabel || 'Body', value: String(rounded) }),
          hint: studioT(locale, 'dim3d.appliedToastHint'),
          detail: '',
        });
      }
      return ok;
    },
  });
  activeMeasurementAttachmentRef.current = measurementReadouts.activeMeasurementAttachment;
  const sketchTool = sketch?.tool;
  const usesNativeCrossings = sketchTool === 'rectangle' || sketchTool === 'polygon' || sketchTool === 'arc' || sketchTool === 'circle' || sketchTool === 'carc';
  const crossingEligible = usesNativeCrossings && fresh && !busy && shownDoc === doc && marker === null && !doc.instances?.length
    && !active && !rendering && !drawing && !section && previewMode === 'none' && !cageEd.session && !skel.session
    && !bodyDrag && !ghost && !workingComparison && shownBodies === drawnBodies;
  const crossingBodies = useMemo(() => {
    if (!crossingEligible) return undefined;
    if (!inPlace) return drawnBodies;
    // Include ghosted parent assembly bodies at their viewBodies offsets as sketch crossing/snap references during Edit in Place.
    return [...drawnBodies, ...refShown.map(() => undefined), ...inPlace.context];
  }, [crossingEligible, inPlace, drawnBodies, refShown]);
  // Keep active 3D solids crisp and opaque during sketching (only ghost extra in-place/reference context bodies).
  const sketchGhost = useMemo(() => new Set(ghostExtra.map((_, i) => shownBodies.length + i)), [shownBodies.length, ghostExtra]);
  const viewportGhost = useMemo(() => {
    if (!docGhostBodies.size) return sketchGhost;
    const next = new Set(sketchGhost);
    for (const i of docGhostBodies) next.add(i);
    return next;
  }, [sketchGhost, docGhostBodies]);

  const [mateDistancePreview, setMateDistancePreview] = useState<{ id: string; distance: number; transforms: ReadonlyMap<string, Float64Array> | null } | null>(null);
  useEffect(() => { setMateDistancePreview(null); }, [doc, assembly.selected]);
  const distanceMateHandle = useMemo(() => {
    if (
      active || sketch || section || rendering || drawing || assembly.draft || instDrag
      || baseHandles.length || !assembly.selected || previewMode !== 'none'
      || cageEd.session || skel.session || inPlace
    ) return null;
    return buildDistanceMateHandle({
      doc,
      mateId: assembly.selected,
      tableFor: assembly.tableFor,
      previewDistance: mateDistancePreview?.id === assembly.selected ? mateDistancePreview.distance : null,
      onDrag: (id, value, done) => {
        if (!done) {
          const transforms = distanceMatePreviewTransforms(doc, id, value, assembly.tableFor);
          setMateDistancePreview({ id, distance: value, transforms });
          return;
        }
        setMateDistancePreview(null);
        const why = assembly.edit(id, { distance: value });
        if (why) setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' });
      },
      onType: (id, value) => {
        setMateDistancePreview(null);
        const why = assembly.edit(id, { distance: value });
        if (why) setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' });
      },
    });
  }, [
    active, sketch, section, rendering, drawing, assembly, instDrag,
    baseHandles.length, previewMode, cageEd.session, skel.session, inPlace,
    doc, mateDistancePreview, setToast,
  ]);
  const smartDirectSpecs: readonly SmartDirectHandleSpec[] = useMemo(() => {
    void studioLocale;
    if (
      active || sketch || section || rendering || drawing || assembly.draft || instDrag
      || previewMode !== 'none' || cageEd.session || skel.session || inPlace
      || !fresh || busy || editNode !== null || workspace !== 'Design'
      || marker !== null || variants.showing || measure
      || Boolean(notice?.inputPick)
    ) {
      return [];
    }
    // When clicking an existing Hole's face, yield to `idleEdit` (`holeHandles`) so the Hole's real
    // 2D center move puck (`c0+c1`) and diameter arrow (`dia`) appear instead of a sideways face-offset arrow.
    if (selection.faces.length === 1 && !selection.edges.length) {
      const pickedFeatureIdx = featureOfPick(selection, bodies, evaluated.nodes);
      if (pickedFeatureIdx !== null && evaluated.nodes[pickedFeatureIdx]?.kind === 'hole') {
        return [];
      }
    }
    return V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(ctx, smartEdgeMode, smartFaceMode);
  }, [
    active, sketch, section, rendering, drawing, assembly.draft, instDrag,
    previewMode, cageEd.session, skel.session, inPlace, fresh, busy, editNode,
    workspace, marker, variants.showing, measure, notice?.inputPick, ctx, smartEdgeMode, smartFaceMode, studioLocale,
  ]);

  const smartDirectHandles: FeatureHandle[] = useMemo(() => {
    if (!smartDirectSpecs.length) return [];
    const stepBase = snapStep > 0 ? Math.min(0.5, snapStep) : 0.5;
    return smartDirectSpecs.flatMap<FeatureHandle>(spec => {
      const baseCmd = commands.find(item => item.id === spec.commandId);
      if (!baseCmd) return [];
      const baseTargetCtx: Ctx = { ...ctx, selection: spec.targetSelection };
      const inverseQualified = spec.commandId === 'offset-face' && Boolean(probeClass1ParametricInverse(baseTargetCtx));
      if (!baseCmd.available(baseTargetCtx).ok && !inverseQualified) return [];
      const handleStep = spec.step || stepBase;
      const toValue = (start: number, mm: number) => snapHandleValue(
        start,
        mm,
        handleStep,
        spec.scale ?? 1,
        spec.min ?? -Infinity,
        spec.max ?? Infinity,
      );
      return [{
        id: spec.id,
        at: spec.at,
        dir: spec.dir,
        label: spec.label,
        value: spec.initialValue,
        unit: spec.unit,
        owner: baseCmd,
        editing: false,
        smartDirect: true,
        accent: spec.accent,
        hint: spec.hint,
        toValue,
        format: (v: number) => formatSmartDirectDragLabel(spec, v, studioLocale),
        onCancelDrag: () => {
          smartAutoCommitRef.current = null;
          cancel();
        },
        onDrag: (v: number, done: boolean, _v2?: number, draftMode?: unknown, shiftKey?: boolean) => {
          const resolved = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(spec, v, { shiftKey, done });
          const cmd = commands.find(item => item.id === resolved.commandId);
          if (!cmd) return;
          const targetCtx: Ctx = { ...ctx, selection: resolved.targetSelection };
          const canRunInverse = cmd.id === 'offset-face' && Boolean(probeClass1ParametricInverse(targetCtx));
          if (!cmd.available(targetCtx).ok && !canRunInverse) return;

          if (resolved.isNoOp) {
            commandPreview.retire();
            smartAutoCommitRef.current = null;
            if (done) {
              setActive(null);
            } else if (draftMode === 'click-open') {
              const defaults = cmd.defaults?.(targetCtx) ?? {};
              const clickPatch: Values = Object.fromEntries(
                Object.entries(resolved.valuesPatch).map(([k, val]) => [
                  k,
                  typeof val === 'boolean' ? (val ? 'yes' : 'no') : val,
                ]),
              );
              setActive({
                cmd,
                ctx: targetCtx,
                values: patchValues(cmd, targetCtx, defaults, { ...clickPatch, [resolved.valueKey]: resolved.value }),
                preview: 'input',
                error: undefined,
                clampedPreview: undefined,
              });
            } else {
              setActive(a =>
                a && a.cmd.id === cmd.id
                  ? {
                      ...a,
                      values: patchValues(a.cmd, a.ctx, a.values, { [resolved.valueKey]: resolved.value }),
                      preview: 'input',
                      error: undefined,
                      clampedPreview: undefined,
                    }
                  : null,
              );
            }
            return;
          }

          const defaults = cmd.defaults?.(targetCtx) ?? {};
          const patch: Values = Object.fromEntries(
            Object.entries(resolved.valuesPatch).map(([k, val]) => [
              k,
              typeof val === 'boolean' ? (val ? 'yes' : 'no') : val,
            ]),
          );
          let committedVal = resolved.value;
          const curActive = activeStore.get();

          if (cmd.id === 'extrude' && patch.op === 'cut' && Number.isFinite(Number(patch.h))) {
            const prevDepth =
              curActive && curActive.cmd.id === 'extrude' && curActive.values.op === 'cut'
                ? Number(curActive.values.h)
                : 0;
            const safe = avoidPlanarCutCylinderTangencyOnDrag({
              cmd,
              ctx: targetCtx,
              prevDepth,
              nextDepth: Number(patch.h),
            });
            patch.h = safe.depth;
            if (resolved.valueKey === 'h') {
              committedVal = safe.depth;
            }
          }

          // Keep the Active Command HUD open on Smart Direct drag release (no surprise auto-commit on mouse-up
          // and no silent drag wall) so the user can adjust Draft (`기울기`), Join/Cut/New body, or exact values
          // and confirm explicitly with Enter / Apply.
          setActive(prev => {
            if (prev && prev.cmd.id === cmd.id) {
              const unchanged = Object.entries(patch).every(([k, val]) => prev.values[k] === val);
              if (unchanged) return prev;
              return { ...prev, values: patchValues(prev.cmd, prev.ctx, prev.values, patch), preview: 'busy' };
            }
            return {
              cmd,
              ctx: targetCtx,
              values: patchValues(cmd, targetCtx, defaults, patch),
              preview: 'busy',
            };
          });
          smartAutoCommitRef.current = null;
        },
      }];
    });
  }, [smartDirectSpecs, snapStep, ctx, cancel, setActive, studioLocale]);

  const handles = useMemo(
    () => (smartDirectHandles.length
      ? smartDirectHandles
      : baseHandles.length
        ? baseHandles
        : distanceMateHandle
          ? [distanceMateHandle]
          : baseHandles),
    [smartDirectHandles, baseHandles, distanceMateHandle],
  );
  const effectiveCoupledTransforms = useMemo(() => {
    const mateTransforms = mateDistancePreview?.transforms ?? null;
    if (coupledInstanceTransforms?.size && mateTransforms?.size) {
      return new Map([...coupledInstanceTransforms, ...mateTransforms]);
    }
    return mateTransforms ?? coupledInstanceTransforms;
  }, [coupledInstanceTransforms, mateDistancePreview]);
  sectionBoxRef.current = sectionBox;
  const framedPatternSession = useRef<object | null>(null);
  useEffect(() => {
    if (!active) { framedPatternSession.current = null; return; }
    if (framedPatternSession.current === active.ctx || !previewBodies?.length) return;
    const box = patternAutoFrameBounds(
      active.cmd.id,
      bodies.flatMap(b => (b?.mesh?.bounds ? [b.mesh.bounds] : [])),
      previewBodies.flatMap(b => (b?.mesh?.bounds ? [b.mesh.bounds] : [])),
      handles.map(h => h.at),
    );
    if (!box) return;
    framedPatternSession.current = active.ctx;
    viewport.current?.fit(box);
  }, [active, bodies, previewBodies, handles]);
  const cameraEye = (): Vec3 | null => {
    const c = viewport.current?.getCamera(); if (!c) return null;
    const cp = Math.cos(c.pitch);
    return [c.target[0] + c.distance * cp * Math.cos(c.yaw), c.target[1] + c.distance * cp * Math.sin(c.yaw), c.target[2] + c.distance * Math.sin(c.pitch)];
  };
  const mapHoverOwner = useMemo(() => (fresh && (previewMode === 'analysis' || simulationMapActive) && mapLegend && scalarMaps?.length ? {} : null),
    [doc, evaluated, fresh, previewMode, simulationMapActive, mapKind, scalarMaps, mapLegend, shownBodies, hiddenBodies, viewBackend, animatedOffsets, dragTransforms, sectionClip, mapScope]);
  const { store: mapHoverStore, setHover: setMapHover } = useOwnedScalarHoverStore(mapHoverOwner);
  const rowHoverStore = useMemo(() => createValueStore<number | null>(null), []);
  const setRowHover = rowHoverStore.set;

  const groupMoveBlocked = !fresh || busy || !renderGeometryReady || project.opening()
    || (doc.instances ?? []).some(i => !assembly.tableFor(i.id)) || assembly.problems.length
    ? 'Wait for the current assembly evaluation and resolve its mate errors.'
    : shownDoc !== doc || marker !== null || inPlace || jointTree || exploded || stepsDisp || cutDraft || workingComparison
      || section || previewMode !== 'none' || routePanelOpen || isolatedInstances
      ? 'Return to the current master Model without a pose, section, isolation or step preview to move parts.' : null;
  const { panel: nestedPartPanel, diagnosis: faceDiagnosis } = useStudioNestedPartInspector({
    model: { doc, shown: shownDoc, evaluate: evaluateVersion, workerSession },
    instances: { selection: instanceSel, bodies: instanceBodies, sources: instanceSources },
    view: { rendering, drawing, sketching: !!sketch, measuring: !!measure, cutting: !!cutDraft },
    approval: { enabled: approvalAttachmentsEnabled, working: marker === null, chatRunning, project: project.view.store, owner: () => (project.opening() ? undefined : openIntent.current), openChat: () => setChat(true) },
    placementEdit: meshAssembly.plan && shownDoc === doc && marker === null && !inPlace && !workingComparison
      ? { hosts: meshAssembly.plan.hosts, commit: commitInstances } : undefined,
    onEditHostInPlace: !inPlace ? startInPlace : undefined,
  });
  const viewportInstanceSel = useMemo(() => meshAssembly.plan
    ? [...viewportInstanceSelection(instanceSel.filter(id => !meshAssembly.plan?.hosts.has(id.split('/')[0])), host => instanceBodies.get(host)),
      ...instanceSel.filter(id => meshAssembly.plan?.hosts.has(id.split('/')[0]))]
    : viewportInstanceSelection(instanceSel, host => instanceBodies.get(host)), [instanceSel, instanceBodies, meshAssembly.plan]) as string[];
  const { threads, instancesStepped, hasInstances } = useViewportBodyDetails({
    doc, nodes: evaluated.nodes, bodies, instances: instancesShown, instanceBodies, looks: instanceLooks,
    display: { rendering, previewBodies, steps: stepsDisp },
    section: { view: section, cpu: cpuInstanceSection, showHatch: sectionHatchOn, spacing: hatchStep, excludedInstances: excludedSectionInstances },
  });

  const distanceMatePreview = ghost?.placed?.kind === 'ready' && !!ghost.placed.distanceMate;
  const jointPosePreview = useSyncExternalStore(poseStore.subscribe, () => distanceMatePreview && Object.values(poseStore.get()).some(value => value !== 0));
  const placedPreviewEnabled = !section && !rendering && !drawing && !cutDraft && !instDrag && !assembly.draft && !stepsDisp && !cageEd.session && !sketch && !active
    && (!distanceMatePreview || (!exploded && !jointPosePreview && !joints.jointPlaying && !motion));
  const versionsVisible = !inPlace && !rendering && !drawing && !sketch && !active;
  const openProposals = doc.proposals?.filter(p => p.status === 'open').length ?? 0, decidedProposals = (doc.proposals?.length ?? 0) - openProposals;
  const chatColumnShown = columnShown(chat, openProposals, decidedProposals, decidedShown);
  const chatShownWidth = chatColumnShown ? layout.chatShown : 0;
  const leftPanelHidden = drawing;
  const leftPanelMaxWidth = computeMaxLeftPanelWidth({ windowWidth: layout.windowWidth, chatShownWidth });
  const leftPanelEffectiveWidth = computeEffectiveLeftPanelWidth({
    desiredWidth: layout.leftPanelWidth,
    windowWidth: layout.windowWidth,
    chatShownWidth,
  });
  const leftPanelWidth = leftPanelHidden ? 0 : (browserOpen ? leftPanelEffectiveWidth : LEFT_STRIP);
  const dockHidden = drawing && !stepAsk && !routePanelOpen;
  const dockDocked = !dockHidden && layout.dockDocked(chatShownWidth, leftPanelWidth);
  dockDockedRef.current = dockDocked;
  useEffect(() => {
    if (!measurementFocus) return;
    const panel = document.querySelector<HTMLElement>('aside[aria-label="Measurement"], aside[aria-label="Pinned measurement"]');
    const target = panel?.querySelector<HTMLElement>('[data-measure-focus]') ?? panel;
    target?.focus(); target?.scrollIntoView({ block: 'nearest' });
    setMeasurementFocus(false);
  }, [measurementFocus, layout.dockSheet, setMeasurementFocus]);

  const candidateView = placedPreviewEnabled && fresh && marker === null && !ghost && !workingComparison;
  const reviewView = candidateView && !inPlace && !variantsOpen && !bomOpen && !libraryOpen && !paramsOpen && !stepAsk && !routePanelOpen;
  const { candidateAvailable, hideCandidatePreview, toggleCandidatePreview, placedProposal, viewportInstances, viewportPlacements } = usePlacedCandidatePreview({
    candidate: candidateReview, setCandidate: setCandidateReview, reviewView, showInVersions: versionsVisible && candidateView,
    dockVisible: (dockDocked && !layout.dockCollapsed) || layout.dockSheet, localCandidateView,
    instances: instancesStepped, placements: instancesPlaced, isolatedInstances,
    proposal: placedPreviewEnabled && ghost?.after && ghost.placed?.kind === 'ready' ? ghost.placed : undefined,
    reviewTaskRun, setToast,
  });
  const placedSnapsEligible = sketch?.tool === 'rectangle' && sketch.editNode === undefined && !sketch.base
    && fresh && !busy && shownDoc === doc && marker === null && !inPlace && !active && !rendering && !drawing
    && !section && previewMode === 'none' && !cageEd.session && !skel.session && !bodyDrag && !ghost && !workingComparison
    && !cutDraft && !doc.assemblyCuts?.length && !assembly.draft && !instDrag && !stepsDisp && !isolatedInstances && !placedProposal;
  const placedSketchSnaps = useMemo(() => (placedSnapsEligible && viewportInstances.length ? {
    sources: acceptedPlacedSketchSnaps(doc, instanceBodies, instanceSources, viewportInstances),
    current: () => docNow.current === doc && workerSessionNow.current === workerSession,
  } : undefined), [placedSnapsEligible, viewportInstances, doc, instanceBodies, instanceSources, workerSession]);

  // Auto-fit newly loaded templates/files/projects strictly after async body & placed-instance evaluation settles (#475).
  const prevDocGenForAutoFitRef = useRef(docGeneration);
  const pendingAutoFitGenRef = useRef<number | null>(null);
  if (prevDocGenForAutoFitRef.current !== docGeneration) {
    prevDocGenForAutoFitRef.current = docGeneration;
    pendingAutoFitGenRef.current = docGeneration;
  }
  useEffect(() => {
    const hasGeometry = bodies.length > 0
      || viewportInstances.length > 0
      || doc.nodes.some(node => node.kind === 'sketch' || node.kind === 'driven-sketch' || node.kind === 'skeleton');
    if (pendingAutoFitGenRef.current === docGeneration && fresh && !busy && !placedBusy && !hasGeometry) {
      pendingAutoFitGenRef.current = null;
      return;
    }
    if (!shouldAutoFitLoadedDocument({
      pendingGeneration: pendingAutoFitGenRef.current,
      currentGeneration: docGeneration,
      fresh,
      busy,
      placedBusy,
      hasGeometry,
      cameraClaimedByInspection: inspectionCameraClaimedGen.current === docGeneration,
      suppressedByMode: !!sketch || rendering || drawing || previewMode === 'print' || previewMode === 'cnc',
    })) {
      return;
    }
    const targetGen = docGeneration;
    const raf = window.requestAnimationFrame(() => {
      if (pendingAutoFitGenRef.current !== targetGen || docGenerationNow.current !== targetGen) return;
      pendingAutoFitGenRef.current = null;
      if (inspectionCameraClaimedGen.current === targetGen) return;
      viewport.current?.fit();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [docGeneration, fresh, busy, placedBusy, bodies, viewportInstances, doc, sketch, rendering, drawing, previewMode, viewport]);

  const meshBoxCrossing = !modelUnavailable && viewBodies === drawnBodies && viewportInstances.length === 0 && previewMode === 'none'
    && !active && !sketch && !drawing && !section && !measure && !inPlace && !assembly.draft
    && !cageEd.session && !skel.session && !ghost && !compareOverlay && !bodyDrag && !animatedOffsets?.size;
  const steppedSelection = useMemo<string[]>(() => {
    if (!stepsDisp) return viewportInstanceSel;
    const filtered = litSelection(instanceSel, stepsDisp.hidden, stepsDisp.hiddenNested);
    const own = viewportInstanceSelection(filtered, host => instanceBodies.get(host));
    const lit = stepsDisp.highlight.length
      ? viewportInstanceSelection(stepsDisp.highlight, host => instanceBodies.get(host))
      : [];
    return lit.length ? [...new Set([...own, ...lit])] : [...own];
  }, [stepsDisp, instanceSel, viewportInstanceSel, instanceBodies]);
  const routeModelPick = useCallback<typeof onPick>((hit, additive) => {
    if (hit === null && !additive) setSkeletonSel([]);
    if (feaMapActive && hit?.point) {
      setFeaProbePoint([hit.point[0], hit.point[1], hit.point[2]]);
    }
    bridge.rememberPick(hit, additive);
    onPick(hit, additive);
  }, [setSkeletonSel, feaMapActive, bridge, onPick]);
  const modelSelection = useMemo(() => sceneSelection({
    display: {
      selection: cageInputActive ? emptySel : viewportSelection.selection,
      pickedVertices: modelUnavailable || historyPreviewBodies ? undefined : selection.vertices,
      hoverBody: null,
      instanceSelection: assembly.draft ? assembly.highlight.instances : steppedSelection,
      instanceFaces: mateFaces ? assembly.highlight.instanceFaces : stepConnVisuals?.instanceFaces.length ? stepConnVisuals.instanceFaces : liveMeasurement.instanceFaces,
      selectOtherPreview: shownPreviewBodies || modelUnavailable ? null : selectOtherHover,
    },
    actions: { ...picking, onPick: routeModelPick },
    historyPreview: !!historyPreviewBodies,
    draftFace: !heldDraftFace.view ? null : heldDraftFace.view.kind === 'ready' ? { kind: 'ready' } : { kind: 'picking', pick: heldDraftFace.pick },
    shellFace: shellFaceEditor.current ? shellFaceEditor.pick : undefined,
    finishEdge: finishEdgePick, proposedInstances: placedProposal,
    filter: assembly.draft ? 'face' : pickFilter, command: { active: !!active, edgeFillet: active?.fillet?.type === 'edge', chamfer: active?.cmd.id === 'chamfer', facePick: active?.cmd.id === 'draft' || active?.cmd.id === DRAFT_EDIT || (active ? (isReferencePlaneEdit(active.cmd.id, active.values) || isExtrudeToFace(active.cmd.id, active.values)) : false) },
    bandRailsAvailable: !section && !measure && !assembly.draft, meshBoxCrossing,
  }), [
    cageInputActive, viewportSelection.selection, modelUnavailable, historyPreviewBodies, selection.vertices,
    assembly.draft, assembly.highlight.instances, assembly.highlight.instanceFaces, steppedSelection,
    mateFaces, stepConnVisuals, liveMeasurement.instanceFaces, shownPreviewBodies, selectOtherHover,
    picking, routeModelPick, heldDraftFace.view, heldDraftFace.pick, shellFaceEditor.current, shellFaceEditor.pick,
    finishEdgePick, placedProposal, pickFilter, active, section, measure, meshBoxCrossing,
  ]);
  const hoverBodyStore = shownPreviewBodies ? null : rowHoverStore;

  const regions = useViewportHoleRegions({ active, editNode, nodes: doc.nodes, bodies, selectedBodies: selection.bodies, rendering, drawing, sketch });
  const routeGizmo = routeEditor.makeGizmo();
  const routeGuideUnderlays = useMemo(() => routeEditor.makeGuides(D, underlaysShown), [routePanelOpen, routeVisualDoc, routeViewDoc, routePhase, routeMove, doc, D, underlaysShown, busy, fresh, marker, active, sketch, rendering, drawing, measure, assembly.draft, cageEd.session, skel.session, ghost]);
  const viewportUnderlays = useMemo(() => (routeGuideUnderlays.length ? [...underlaysShown, ...routeGuideUnderlays] : underlaysShown), [underlaysShown, routeGuideUnderlays]);
  const selBodies = useMemo(() => selectedBodies(selection).map(i => bodies[i]).filter(Boolean), [selection, bodies]);

  const edgeInspection = useNativeEdgeInspection({
    source: { doc, evaluated, docGeneration, workerSession, bodies, selection },
    enabled: fresh && !busy && shownDoc === doc && marker === null && !workerFailure
      && !drawing && !rendering && !section && !inPlace && !active && !bodyDrag && !ghost && !workingComparison
      && !routePanelOpen && !halvesShownRef.current && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies),
    overlaysEnabled: !printEnabled && !camEnabled && !measure && !directSel.length && !instanceSel.length && !isolatedInstances && !stepsDisp?.opaque
      && !assembly.draft && !sketch && !cageEd.session && !skel.session && !inPlace && editNode === null,
    engine, openIntent, shownDocNow, ownsEvaluatedSource,
  });
  const directCurveId = poleEditor.objectId;
  const directCurveVisible = !!directCurveId && !workerFailure && !printEnabled && !camEnabled &&
    !drawing && !rendering && !section && !inPlace && !active && !ghost && !workingComparison &&
    !routePanelOpen && !routeVisualDoc && !measure && !instanceSel.length && !isolatedInstances && !stepsDisp?.opaque &&
    !assembly.draft && !sketch && !cageEd.session && !skel.session && marker === null && shownDoc === doc && !poleEditor.dragging &&
    viewportDirect.some(item => item.id === directCurveId && item.kind === 'curve');
  const directCurvature = useDirectCurveCurvature(docGeneration, directCurveId, directCurveVisible, doc.direct, D?.measureDirectCurveCurvature);

  const { clearanceReason, clearanceDisplay, clearanceLabels, clearanceDoc, clearanceMotions, clearanceStampedResult } = useClearancePreview({
    model: { doc, bodies, marker, fresh, instanceBodies, instanceSources }, editing: { rendering, drawing, sketch, active, previewBodies, ghost, assembly, cageEd, skel },
    display: { viewAnalysis, scalarMaps, mouldShown, directShown, section, instancePreview },
    pose: { instancePoseMap, instDrag, dragTransforms, animatedOffsets, shownBodies, instancesPlaced }, settings: { clearanceEnabled, clearanceNear, isolatedInstances },
  });
  const { printOptions, printReason, printWarnings, printScopeHint, printState, printDisplay, camReason, camState, camDisplay, patchCam } = useManufacturingPreviews({
    model: { doc, bodies, fresh, refShown }, editing: { rendering, drawing, sketch, active, previewBodies, ghost, assembly, cageEd, skel, bodyDrag },
    display: { viewAnalysis, scalarMaps, mouldShown, directShown, section }, print: { printEnabled, printing }, cam: { camEnabled, camOptions, setCamOptions },
  });
  const { pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, pmiItems, pmiSelected, pickAnnotation } = usePmiPreview({
    model: { doc, evaluated, bodies, engine, fileName, generation: docGeneration },
    editing: { rendering, drawing, sketch, active, cageEd, skel }, settings: { printEnabled, camEnabled, pmiEnabled },
    selection: { setInstanceSel, setDirectSel, setSelection },
  });
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __studioCam: () => unknown }).__studioCam = () => ({ reason: camReason, stage: camState.stage, error: camState.error, display: camDisplay }); }, [camReason, camState.stage, camState.error, camDisplay]);

  const viewDisplay = useSceneDisplayMode({
    draggingInstance: !!instancePreview, assemblyEdit: !!assembly.draft, outsideModel: rendering || drawing,
    analysisOverlay: !!(viewAnalysis || scalarMaps?.length || mouldShown),
    directOverlay: !!(viewportDirect.length || (ghost && proposalOverlay)),
    editorActive: !!(sketch || cageInputActive || skel.tool || active || regions.length),
    sectionClipped: !!sectionClip, hasInstances,
  });
  const clearAnalysisOverlayForDisplayMode = useCallback(() => {
    setAnalysis(null);
    setMapKind(null);
    setMapHover(null);
    setMouldSpread(0);
    setSimulationOverlayEnabled(false);
    setPreviewMode(current => (current === 'analysis' ? 'none' : current));
  }, [setAnalysis, setMapKind, setMapHover, setMouldSpread, setPreviewMode]);
  const { displayScopeReason, effectiveDisplayMode } = viewDisplay.controls;
  const isolationSelection = snapshotInstanceIsolation(hostsOf(instanceSel), instancesPlaced);
  const isolationBodySelection = useMemo(() => {
    if (displayScopeReason) return undefined;
    const keys = [...new Set(
      selectedBodies(selection)
        .filter(i => shownBodies[i] && !hiddenBodies.has(i) && !docGhostBodies.has(i))
        .map(i => shownBodies[i].key),
    )];
    return keys.length ? keys : undefined;
  }, [displayScopeReason, selection, shownBodies, hiddenBodies, docGhostBodies]);
  const isolationReason = displayScopeReason ? 'Isolate selection is available with ordinary solids in Model view.'
    : !isolationSelection && !isolationBodySelection ? 'Select a visible body or placed instance to isolate.' : undefined;

  const toggleIsolateSelection = useCallback(() => {
    if (isolatedInstances?.length || isolatedBodyKeys?.length) {
      setIsolatedInstances(undefined);
      setIsolatedBodyKeys(undefined);
      return;
    }
    if (displayScopeReason || (!isolationSelection?.length && !isolationBodySelection?.length)) return;
    setIsolatedInstances(isolationSelection);
    setIsolatedBodyKeys(isolationBodySelection);
  }, [isolatedInstances, isolatedBodyKeys, displayScopeReason, isolationSelection, isolationBodySelection, setIsolatedInstances, setIsolatedBodyKeys]);

  const lastHiddenInstBodiesRef = useRef(new Map<string, BodyResult[]>());
  useEffect(() => {
    for (const [id, entry] of instanceBodies) {
      if (entry.bodies.length) lastHiddenInstBodiesRef.current.set(id, entry.bodies);
    }
  }, [instanceBodies]);

  const hiddenCursorInstances = useMemo<HiddenCursorCandidateInstance[]>(() => {
    const out: HiddenCursorCandidateInstance[] = [];
    for (const inst of doc.instances ?? []) {
      const effectiveLooks = instanceLooks.get(inst.id);
      const anyRawLookHiddenOrGhost = Object.values(inst.looks ?? {}).some(l => l.hidden || l.ghost);
      const anyEffectiveLookHiddenOrGhost = effectiveLooks
        ? Array.from(effectiveLooks.values()).some(l => l.hidden || l.ghost)
        : false;
      if (!inst.hidden && !inst.ghost && !anyRawLookHiddenOrGhost && !anyEffectiveLookHiddenOrGhost) continue;
      const candidateBodies = instanceBodies.get(inst.id)?.bodies ?? lastHiddenInstBodiesRef.current.get(inst.id);
      if (!candidateBodies?.length) continue;
      out.push({
        id: inst.id,
        name: inst.name,
        bodies: candidateBodies,
        looks: effectiveLooks,
        hidden: inst.hidden,
        ghost: inst.ghost,
      });
    }
    return out;
  }, [doc.instances, instanceBodies, instanceLooks]);

  const peekHitStore = useMemo(() => createValueStore<HiddenCursorHit | null>(null), []);
  const setPeekHit = peekHitStore.set;
  useEffect(() => { setPeekHit(null); }, [doc, marker, setPeekHit]);
  useEffect(() => { if (!peekHiddenActive) setPeekHit(null); }, [peekHiddenActive, setPeekHit]);

  const restoreHiddenTarget = useCallback((hit: HiddenCursorHit) => {
    const current = docNow.current;
    const candidateInstanceBodies = hit.kind === 'instance-body'
      ? (instanceBodies.get(hit.instanceId)?.bodies ?? lastHiddenInstBodiesRef.current.get(hit.instanceId))
      : undefined;
    const plan = planHiddenTargetRestore({
      doc: current,
      hit,
      shownBodies,
      candidateInstanceBodies,
    });
    if (plan.kind === 'unavailable') {
      setToast({ title: plan.title, hint: plan.hint, detail: '' });
      setPeekHit(null);
      return;
    }
    if (plan.kind === 'body') {
      if (sketchSession.commitBodyVisibility(plan.doc)) {
        setToast({ title: plan.title, hint: plan.hint, detail: '' });
      }
      setPeekHit(null);
      return;
    }
    if (commitInstances(plan.doc.instances ?? [])) {
      setToast({ title: plan.title, hint: plan.hint, detail: '' });
    }
    setPeekHit(null);
  }, [docNow, shownBodies, instanceBodies, sketchSession, commitInstances, setToast, setPeekHit]);

  const restoreHiddenUnderCursor = useCallback(() => {
    const hit = viewport.current?.findHiddenUnderCursor() ?? null;
    if (!hit) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.noHiddenUnderCursorTitle'), hint: studioT(locale, 'sessionToast.noHiddenUnderCursorHint'), detail: '' });
      return;
    }
    restoreHiddenTarget(hit);
  }, [restoreHiddenTarget, setToast]);

  const togglePeekHidden = useCallback(() => {
    setPeekHiddenActive(prev => {
      const next = !prev;
      setPeekHit(next ? (viewport.current?.findHiddenUnderCursor() ?? null) : null);
      return next;
    });
  }, [setPeekHiddenActive]);

  const keyboardPeekHeldRef = useRef(false);
  const peekFromKeyboard = useCallback((on: boolean) => {
    if (on) {
      keyboardPeekHeldRef.current = true;
      setPeekHiddenActive(true);
      setPeekHit(viewport.current?.findHiddenUnderCursor() ?? null);
    } else if (keyboardPeekHeldRef.current) {
      keyboardPeekHeldRef.current = false;
      setPeekHiddenActive(false);
      setPeekHit(null);
    }
  }, [setPeekHiddenActive]);

  viewActionsRef.current = { restoreHiddenUnderCursor, peekFromKeyboard, togglePeekHidden, toggleIsolateSelection };

  const bodyNames = useMemo(
    () => (cageInputActive ? cageEd.shown(shownBodies) : viewBodies).map(b => bodyName(namesDoc, b)),
    [cageInputActive, cageEd, shownBodies, viewBodies, namesDoc],
  );

  const pickSelectOtherCandidate = useCallback((candidate: SelectOtherCandidate, additive: boolean) => {
    setSelectOther(null);
    setSelectOtherHover(null);
    if (candidate.hidden && candidate.bodyIndex !== undefined && candidate.bodyKey) {
      restoreHiddenTarget(
        candidate.kind === 'instance-face' && candidate.instanceId
          ? {
              kind: 'instance-body',
              instanceId: candidate.instanceId,
              bodyIndex: candidate.bodyIndex,
              bodyKey: candidate.bodyKey,
              state: 'hidden',
              distance: candidate.depth,
              point: candidate.worldPoint,
              name: candidate.instanceName,
            }
          : {
              kind: 'body',
              bodyIndex: candidate.bodyIndex,
              bodyKey: candidate.bodyKey,
              state: 'hidden',
              distance: candidate.depth,
              point: candidate.worldPoint,
            },
      );
    }
    if (candidate.kind === 'body' && candidate.bodyIndex !== undefined) {
      setDirectSel([]);
      setInstanceSel([]);
      setPick(candidate.worldPoint);
      setSelection(prev => {
        const bi = candidate.bodyIndex!;
        if (!additive) return { faces: [], edges: [], bodies: [bi] };
        const list = selectedBodies(prev);
        return { faces: [], edges: [], bodies: list.includes(bi) ? list.filter(x => x !== bi) : [...list, bi] };
      });
      return;
    }
    if (candidate.kind === 'face' && candidate.bodyIndex !== undefined && candidate.faceIndex !== undefined) {
      const body = viewBodiesRef.current[candidate.bodyIndex] ?? bodiesRef.current[candidate.bodyIndex];
      if (candidate.hidden) {
        setDirectSel([]);
        setInstanceSel([]);
        setPick(candidate.worldPoint);
        setSelection(prev => {
          const hit = { body: candidate.bodyIndex!, face: candidate.faceIndex! };
          if (!additive) return { faces: [hit], edges: [], bodies: [] };
          const has = prev.faces.some(f => f.body === hit.body && f.face === hit.face);
          return { ...emptySel, faces: has ? prev.faces.filter(f => f.body !== hit.body || f.face !== hit.face) : [...prev.faces, hit], edges: prev.edges };
        });
      } else {
        onPick({ face: { body: candidate.bodyIndex, face: candidate.faceIndex }, edge: null, faceMesh: body?.mesh, point: candidate.worldPoint }, additive);
      }
      return;
    }
    if (candidate.kind === 'edge' && candidate.bodyIndex !== undefined && candidate.edgeIndex !== undefined) {
      const body = viewBodiesRef.current[candidate.bodyIndex] ?? bodiesRef.current[candidate.bodyIndex];
      if (candidate.hidden) {
        setDirectSel([]);
        setInstanceSel([]);
        setPick(candidate.worldPoint);
        setSelection(prev => {
          const hit = { body: candidate.bodyIndex!, edge: candidate.edgeIndex! };
          if (!additive) return { faces: [], edges: [hit], bodies: [] };
          const has = prev.edges.some(e => e.body === hit.body && e.edge === hit.edge);
          return { ...emptySel, faces: prev.faces, edges: has ? prev.edges.filter(e => e.body !== hit.body || e.edge !== hit.edge) : [...prev.edges, hit] };
        });
      } else {
        onPick({ face: null, edge: { body: candidate.bodyIndex, edge: candidate.edgeIndex }, edgeMesh: body?.mesh, point: candidate.worldPoint }, additive);
      }
      return;
    }
    if (candidate.kind === 'vertex' && candidate.bodyIndex !== undefined && candidate.vertexAt) {
      onPick({ face: null, edge: null, vertex: { body: candidate.bodyIndex, at: candidate.vertexAt }, point: candidate.worldPoint }, additive);
      return;
    }
    if (candidate.kind === 'instance-face' && candidate.instanceId && candidate.bodyIndex !== undefined && candidate.faceIndex !== undefined) {
      const inst = viewportInstances.find(it => it.id === candidate.instanceId) ?? hiddenCursorInstances.find(it => it.id === candidate.instanceId);
      onPick({
        face: null,
        edge: null,
        point: candidate.worldPoint,
        instance: candidate.instanceId,
        instanceFace: { body: candidate.bodyIndex, face: candidate.faceIndex },
        instanceMesh: inst?.bodies[candidate.bodyIndex]?.mesh,
      }, additive);
    }
  }, [bodiesRef, hiddenCursorInstances, onPick, restoreHiddenTarget, setDirectSel, setInstanceSel, setPick, setSelection, viewBodiesRef, viewportInstances]);

  const browserPlacement = BROWSER_PLACEMENT;
  const dockEdge = dockHidden || dockDocked ? 0 : (layout.dockSheet ? layout.dockWidth : 0);
  const historyLeft = HISTORY_LEFT_RAIL;
  const historyLayout = useFeatureHistoryLayout({
    nodes: doc.nodes, marker, sketching: !!sketch, commandActive: !!active, rendering: rendering || drawing,
    hidden: workspace === 'Assemble' || workspace === 'Draw',
    left: historyLeft, strip: dockEdge,
  });
  const midpointReview = midpointSketch.currentReview();
  const insetReview = insetRelink.currentReview();
  useEffect(() => {
    if (!(bomOpen || libraryOpen || paramsOpen || routePanelOpen || stepAsk || midpointReview || insetReview)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [dockDocked, bomOpen, libraryOpen, paramsOpen, routePanelOpen, stepAsk, midpointReview, insetReview, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const prevWorkspaceForDockRef = useRef<StudioWorkspace>(workspace);
  useEffect(() => {
    const prev = prevWorkspaceForDockRef.current;
    prevWorkspaceForDockRef.current = workspace;
    if (!shouldAutoExpandDockForWorkspace(prev, workspace)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [workspace, dockDocked, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const inspectActive = measure !== null || interference.result !== null;
  const prevInspectForDockRef = useRef<boolean>(inspectActive);
  useEffect(() => {
    const prev = prevInspectForDockRef.current;
    prevInspectForDockRef.current = inspectActive;
    if (!shouldAutoExpandDockForInspect(prev, inspectActive)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [inspectActive, dockDocked, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const cageActive = cageEd.session !== null;
  const prevCageForDockRef = useRef<boolean>(cageActive);
  useEffect(() => {
    const prev = prevCageForDockRef.current;
    prevCageForDockRef.current = cageActive;
    if (!shouldAutoExpandDockForInspect(prev, cageActive)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [cageActive, dockDocked, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const openFeatureEditor = useCallback((index: number) => {
    // Unified feature-edit preparation shared by Left Tree click, right-click Context Menu "Edit",
    // and Dependency Inspector (#511, #551): clears conflicting overlays/panels, ensures Design workspace,
    // selects the owning body if none is selected, and opens HistoryFeatureEditor in the right dock.
    projectionRequest.current++;
    cancelNativeReview();
    setInstanceSel([]);
    setDirectSel([]);
    assembly.cancel();
    setBomOpen(false);
    setLibraryOpen(false);
    setParamsOpen(false);
    setRebuildOpen(false);
    setVariantsOpen(false);
    setMarker(null);
    setChat(false);
    setActive(null);
    if (workspace !== 'Design') {
      setWorkspace('Design');
      setPreviewMode(current => resolvePreviewModeForWorkspace(current, 'Design', manufactureTab));
    }
    const directOwnerIdx = bodiesRef.current.findIndex(b => refOf(b).node === index);
    const ownerBodyIdx = directOwnerIdx >= 0
      ? directOwnerIdx
      : bodiesRef.current.findIndex(b => {
          const ref = refOf(b);
          return ref.side === 'solid' && isEarlierFeaturePatternSource({ node: index, side: 'solid' }, ref, docNow.current.nodes);
        });
    const targetNode = docNow.current.nodes[index];
    if (isParametricCoilNode(targetNode)) {
      const coilCmd = coilHistoryEditCommand(index, docNow.current.nodes);
      if (coilCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        setRestart(coilCmd);
        return;
      }
    }
    if (
      targetNode?.kind === 'linear-pattern'
      || targetNode?.kind === 'circular-pattern'
      || (targetNode?.kind === 'union' && targetNode.made?.command === 'linear-pattern')
    ) {
      const patternCmd = createPatternHistoryEditCommand(index, docNow.current);
      if (patternCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(patternCmd);
        return;
      }
    }
    if (
      targetNode?.kind === 'surface-emboss'
      || targetNode?.kind === 'offset-plane'
      || targetNode?.kind === 'surface-extrude'
      || targetNode?.kind === 'trim-surface'
      || targetNode?.kind === 'band-surface'
      || targetNode?.kind === 'blend-surface'
      || targetNode?.kind === 'text'
      || targetNode?.kind === 'text-relief'
      || targetNode?.kind === 'cylindrical-wrap'
      || targetNode?.kind === 'project-curve'
    ) {
      const rawCmd = editCommand(index, docNow.current.nodes, docNow.current);
      if (rawCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        const wrapped = targetNode.kind === 'surface-emboss'
          ? withSurfaceEmbossEditHandles(rawCmd, index, docNow.current.nodes)
          : targetNode.kind === 'offset-plane'
            ? withOffsetPlaneEditHandles(rawCmd, index, docNow.current.nodes)
            : targetNode.kind === 'surface-extrude'
              ? withSurfaceExtrudeEditHandles(rawCmd, index, docNow.current.nodes)
              : targetNode.kind === 'trim-surface'
                ? withTrimSurfaceEditCommand(rawCmd, index, docNow.current.nodes)
                : rawCmd;
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(wrapped);
        return;
      }
    }
    if (isMirrorHistoryNode(docNow.current, index)) {
      const mirrorCmd = createMirrorHistoryEditCommand(docNow.current, index);
      if (mirrorCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(mirrorCmd);
        return;
      }
    }
    const restoredRegions = restoreMultiRegionSelectionForNode(targetNode, ownerBodyIdx);
    if (restoredRegions) {
      setSelection(restoredRegions);
    } else if (ownerBodyIdx >= 0) {
      setSelection(sel => (sel.bodies.length > 0 ? { ...sel, sketches: targetNode?.kind === 'sketch' ? sel.sketches : [] } : { faces: [], edges: [], bodies: [ownerBodyIdx] }));
    } else if (targetNode?.kind !== 'sketch') {
      setSelection(sel => ((sel.sketches?.length ?? 0) > 0 ? { ...sel, sketches: [] } : sel));
    }
    if (layout.dockCollapsed) layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
    setEditNode(index);
  }, [assembly, bodiesRef, cancelNativeReview, dockDocked, layout, manufactureTab, setActive, setBomOpen, setDirectSel, setEditNode, setInstanceSel, setLibraryOpen, setParamsOpen, setPreviewMode, setRebuildOpen, setSelection, setVariantsOpen, setWorkspace, workspace]);

  const bodyRevealOpenIntent = openIntent.current;
  const browserActions = useBrowserActions({
    model: { doc, evaluated, bodies, generation: docGeneration, workerSession, openIntent: bodyRevealOpenIntent },
    instances: { entries: instanceBodies, sources: instanceSources },
    selection: {
      model: selection,
      instances: instanceSel,
      direct: directSel,
      selectBodies: indices => { setDirectSel([]); setInstanceSel([]); setSelection({ faces: [], edges: [], bodies: indices }); },
      pendingInputPickIdRef,
      onPickProfile: pickProfile,
    },
    browser: { open: browserOpen, setOpen: setBrowserOpen },
    history: {
      switchWhenReady: workspaceModeExit.switchWhenReady,
      readFeatureDraft: readFeatureTransitionDraft,
      cutIntent: cutSourceIntent,
      select: setSelection,
      openEditor: openFeatureEditor,
    },
    conditions: {
      currentModel: fresh && !busy && !workerFailure && shownDoc === doc && marker === null,
      editing: !!(active || sketch || editNode !== null || instanceEdit || renaming || parameterEdit || assembly.draft || cutDraft),
      editingRevealOnly: !!(cageEd.session || skel.session),
      limitedModelView: !!(inPlace || section || measure || previewMode !== 'none' || pmiEnabled || routePanelOpen || stepsDisp || ghost || workingComparison),
      limitedRevealView: !!(rendering || drawing || printEnabled || camEnabled || isolatedInstances),
      limitedIsolationView: !!displayScopeReason, showingVariant: !!variants.showing,
      dragging: !!(bodyDrag || instDrag || poleEditor.dragging || sectionDragFrom || dragCmd.current),
      dialogPending: () => !!(project.opening() || workspaceModeExit.pending || askDiscard || palette || cascade || flatPatternOpen || cutListView || stepAsk || stlAsk),
    },
    isolation: {
      ids: isolatedInstances, setIds: setIsolatedInstances, hasActiveMode: () => !!(activeStore.get() || shownVariant.current),
      onInputBlocked: () => {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.isolationUnchangedTitle'), hint: studioT(locale, 'sessionToast.isolationUnchangedHint'), detail: '' });
      },
    },
    isCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated && openIntent.current === bodyRevealOpenIntent &&
      workerSessionNow.current === workerSession && !project.opening() && !dragCmd.current,
  });
  expandBrowserAncestorsRef.current = browserActions.reveal.openAncestors;

  const insetSource = createInsetSourceReview({
    model: { doc, evaluated, ctx, editNode },
    owner: { doc: docNow, evaluated: evaluatedRef, open: openIntent, worker: workerSessionNow, work: workOwnership, footprint: footprintState, commandRunning: () => !!activeStore.get() },
    preview: { engine, nextRevision: () => revision.current++, start: insetRelink.start, cancelNativeReview },
    changes: { canChangeDocument, commit: next => commit(next, false, false, true), onNotice: setToast, focusHistory: historyLayout.focusStep },
  });
  const parameterActions = createStudioParameterActions({
    model: { doc, evaluated, bodies, fresh, massReady, hasReferenceProblems: refProblems.length > 0 },
    owner: { scope: acceptanceScope, document: () => docNow.current, work: () => workOwnership.current, showingVariant: () => !!shownVariant.current },
    edit: { current: parameterEdit, nextRequest: () => ++parameterRequest.current, stage: setParameterEdit },
    evidence: evaluationEvidence, canChangeDocument, commit: next => { const prevDoc = docNow.current; const ok = commit(next, false); if (ok) recordEditDiffRef.current(prevDoc, next, 'parameter'); }, notice: setToast,
  });
  const drivenState = useMemo(() => evaluateDrivenDimensionsFromBodies(doc, bodies, resolveSketchDims), [doc, bodies]);
  const effectiveParameters = useMemo(() => Object.keys(drivenState.values).length ? { ...doc.parameters, ...drivenState.values } : doc.parameters, [doc.parameters, drivenState.values]);
  const playbackMetricMeasurements = useMemo(() => {
    const out: Record<string, number> = {};
    for (const item of measurementReadouts.pinnedMeasureDimensions) {
      if (Number.isFinite(item.valueMm)) {
        out[item.id] = item.valueMm;
      }
    }
    return out;
  }, [measurementReadouts.pinnedMeasureDimensions]);
  const playbackMetricSources = useMemo<PlaybackMetricSourceCatalog>(() => ({
    parameters: Object.keys(effectiveParameters).map(name => ({
      name,
      label: name,
      unit: 'mm',
    })),
    joints: (jointTree?.joints ?? [])
      .filter(j => j.type !== 'fixed')
      .map(j => ({
        jointId: j.key,
        label: j.key,
        unit: j.type === 'prismatic' ? 'mm' : '°',
        min: j.limit?.lower !== undefined ? (j.type === 'prismatic' ? j.limit.lower : j.limit.lower * (180 / Math.PI)) : undefined,
        max: j.limit?.upper !== undefined ? (j.type === 'prismatic' ? j.limit.upper : j.limit.upper * (180 / Math.PI)) : undefined,
      })),
    measurements: measurementReadouts.pinnedMeasureDimensions.map(m => ({
      measurementId: m.id,
      label: m.label || m.id,
      unit: 'mm',
    })),
  }), [effectiveParameters, jointTree, measurementReadouts.pinnedMeasureDimensions]);
  evaluatePlaybackMetricsRef.current = () =>
    evaluatePlaybackMetrics(playbackMetricBindings, {
      parameters: effectiveParameters,
      jointValues: buildUserJointMetricValues(jointTree, poseStore.get()),
      measurements: playbackMetricMeasurements,
    });
  const [highlightedUsage, setHighlightedUsage] = useState<{ parameter: string; nodeIndex: number } | null>(null);
  const [highlightedReaders, setHighlightedReaders] = useState<{
    parameter: string;
    nodeIndices: readonly number[];
    instanceIds: readonly string[];
    bodyKeys: readonly string[];
  } | null>(null);
  const submitDriven = useCallback((next: Pick<StudioDoc, 'drivenDimensions' | 'nodes'>) => {
    if (!canChangeDocument()) return;
    const nextDoc: StudioDoc = { ...doc, nodes: next.nodes };
    if (next.drivenDimensions && Object.keys(next.drivenDimensions).length) nextDoc.drivenDimensions = next.drivenDimensions;
    else delete nextDoc.drivenDimensions;
    commit(nextDoc, false);
  }, [doc, canChangeDocument, commit]);
  const selectParameterUsage = useCallback((usage: ParameterUsage | ParameterReader, parameterName: string) => {
    const readerNodeIndex = usage.nodeIndex;
    const bodyKeys = 'affectedBodyKeys' in usage && usage.affectedBodyKeys?.length
      ? usage.affectedBodyKeys
      : (usage.bodyKey ? [usage.bodyKey] : []);
    const bodyIndices = bodyKeys
      .map(key => bodies.findIndex(b => b.key === key))
      .filter(i => i >= 0);
    const instIds = 'affectedInstanceIds' in usage && usage.affectedInstanceIds?.length
      ? usage.affectedInstanceIds
      : ('instanceId' in usage && usage.instanceId ? [usage.instanceId] : []);

    setHighlightedUsage(readerNodeIndex !== undefined ? { parameter: parameterName, nodeIndex: readerNodeIndex } : null);
    setHighlightedReaders({
      parameter: parameterName,
      nodeIndices: readerNodeIndex !== undefined ? [readerNodeIndex] : [],
      instanceIds: instIds,
      bodyKeys,
    });
    if (bodyKeys.length) {
      setExpanded(prev => [...new Set([...prev, ...bodyKeys])]);
    }
    const isFreeSketch = readerNodeIndex !== undefined
      && (doc.nodes[readerNodeIndex]?.kind === 'sketch' || doc.nodes[readerNodeIndex]?.kind === 'driven-sketch')
      && !bodyIndices.length;

    if (bodyIndices.length || isFreeSketch) {
      setDirectSel([]);
      setInstanceSel([...instIds]);
      setSelection({
        ...emptySel,
        bodies: bodyIndices,
        ...(isFreeSketch && readerNodeIndex !== undefined ? { sketches: [readerNodeIndex] } : {}),
      });
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
      return;
    }
    if (instIds.length) {
      setDirectSel([]);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setInstanceSel([...instIds]);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
      return;
    }
    if (readerNodeIndex !== undefined) {
      setEditNode(readerNodeIndex);
    } else {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
    }
  }, [bodies, doc.nodes, setDirectSel, setEditNode, setExpanded, setInstanceSel, setSelection, setToast]);
  const selectAllParameterUsages = useCallback((report: ParameterUsageReport) => {
    const bodyIndices = report.affectedBodyKeys
      .map(key => bodies.findIndex(b => b.key === key))
      .filter(i => i >= 0);
    const freeSketchIndices = report.affectedSketchIndices.filter(idx => freeSketches.includes(idx));
    setHighlightedUsage(report.affectedNodeIndices.length ? { parameter: report.parameter, nodeIndex: report.affectedNodeIndices[0] } : null);
    setHighlightedReaders({
      parameter: report.parameter,
      nodeIndices: report.affectedNodeIndices,
      instanceIds: report.affectedInstanceIds,
      bodyKeys: report.affectedBodyKeys,
    });
    if (report.affectedBodyKeys.length) {
      setExpanded(prev => [...new Set([...prev, ...report.affectedBodyKeys])]);
    }
    setDirectSel([]);
    setInstanceSel([...report.affectedInstanceIds]);
    setSelection({
      ...emptySel,
      bodies: bodyIndices,
      sketches: freeSketchIndices,
    });
    const summaryParts = [
      bodyIndices.length ? `${bodyIndices.length} bod${bodyIndices.length === 1 ? 'y' : 'ies'}` : '',
      freeSketchIndices.length ? `${freeSketchIndices.length} sketch${freeSketchIndices.length === 1 ? '' : 'es'}` : '',
      report.affectedInstanceIds.length ? `${report.affectedInstanceIds.length} instance${report.affectedInstanceIds.length === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, report.all.length === 1 ? 'sessionToast.paramReadersOne' : 'sessionToast.paramReadersMany', { param: report.parameter, count: report.all.length }),
      hint: summaryParts.join(', ') || studioT(locale, report.affectedNodeIndices.length === 1 ? 'sessionToast.featuresHighlightedOne' : 'sessionToast.featuresHighlightedMany', { count: report.affectedNodeIndices.length }),
      detail: '',
    });
  }, [bodies, freeSketches, setDirectSel, setExpanded, setInstanceSel, setSelection, setToast]);

  autoFinishSketchForLaunchRef.current = (cmd, initial) => {
    if (!sketch) return false;
    if (cmd.id === 'sketch' || cmd.action === 'sketch' || cmd.id === 'sketch3d' || cmd.id === 'sketch-at-midpoint' || cmd.id === 'project-to-sketch') {
      return false;
    }
    setPalette(false);
    sketchSession.finishSketch({
      allowOpen: shouldAllowOpenSketchForCommand(cmd.id),
      ...(cmd.id === 'extrude' || cmd.id === 'revolve' ? { filterToSelectedRegions: true } : {}),
      onFinished: outcome => {
        setPendingSketchLaunch({
          cmd,
          initial,
          empty: outcome.empty,
          expectedDoc: outcome.nextDoc,
          sketchIndex: outcome.sketchIndex,
        });
      },
    });
    return true;
  };

  const selectedSketchEdgeCount = countPickedSketchEdges(sketch);
  const extrudePickedSketchEdges = useCallback((kind: SketchEdgeExtrudeKind) => {
    const cmd = commands.find(item => item.id === kind);
    if (!cmd) return;
    setPalette(false);
    sketchSession.sketchActions.extrudeSelectedEdges(kind, outcome => {
      setPendingSketchLaunch({
        cmd,
        empty: false,
        expectedDoc: outcome.nextDoc,
        sketchIndex: outcome.sketchIndex,
      });
    });
  }, [sketchSession.sketchActions, setPalette]);

  const openEmbeddedSweepPathEditor = useCallback(
    (sweepIndex: number) => {
      const currentDoc = docNow.current;
      const meta = readOpenPathSweepMeta(currentDoc.nodes[sweepIndex]);
      if (!meta) return;
      if (meta.pathSkeleton !== null && meta.pathSkeleton !== undefined && currentDoc.nodes[meta.pathSkeleton]?.kind === 'skeleton') {
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        skel.begin(meta.pathSkeleton);
        return;
      }
      if (meta.pathSketch !== null && currentDoc.nodes[meta.pathSketch]?.kind === 'sketch') {
        sketchSession.sketchActions.editSketch(meta.pathSketch, currentDoc, { enterPathEdit: true });
        return;
      }
      if (!meta.embeddedPath) return;
      const plane = {
        origin: [...meta.embeddedPath.plane.origin] as [number, number, number],
        normal: [...meta.embeddedPath.plane.normal] as [number, number, number],
        xAxis: [...meta.embeddedPath.plane.xAxis] as [number, number, number],
      };
      const clonedShapes = JSON.parse(JSON.stringify(meta.embeddedPath.shapes)) as ReturnType<typeof getSketchShapes>[number][];
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEmbeddedSweepSession({ kind: 'edit', sweepIndex });
      const draft = startPicking(
        {
          plane,
          tool: 'select',
          shape: clonedShapes[0] ?? null,
          done: clonedShapes.slice(1),
          base: null,
        },
        'select',
      );
      setSketch(draft);
      setPendingAutoPathEditTarget(0);
      if (navigationPreferences.preferences.autoLookAtSketch) {
        const [min, max] = sketchRegion(bodiesRef.current, plane);
        viewport.current?.frameSketch(min, max, plane);
      }
    },
    [bodiesRef, docNow, navigationPreferences.preferences.autoLookAtSketch, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, skel, sketchSession.sketchActions, viewport],
  );

  const [pendingSkeletonEdit, setPendingSkeletonEdit] = useState<{
    readonly expectedDoc: StudioDoc;
    readonly skeletonIndex: number;
    readonly sweepIndex?: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingSkeletonEdit) return;
    if (doc !== pendingSkeletonEdit.expectedDoc) return;
    const { skeletonIndex: targetIdx, sweepIndex: targetSweepIdx } = pendingSkeletonEdit;
    setPendingSkeletonEdit(null);
    if (targetSweepIdx !== undefined) {
      const sweepBodyIdx = bodiesRef.current.findIndex(b => b.ref?.node === targetSweepIdx);
      if (sweepBodyIdx >= 0) {
        setSelection({ faces: [], edges: [], bodies: [sweepBodyIdx] });
      }
      return;
    }
    if (doc.nodes[targetIdx]?.kind === 'skeleton') {
      skel.begin(targetIdx);
    }
  }, [bodiesRef, doc, pendingSkeletonEdit, setSelection, skel]);

  const liftSweepPathTo3D = useCallback(
    (sweepIndex: number) => {
      if (!canChangeDocument()) return false;
      const locale = loadStudioLocale();
      const res = lift2DSweepPathTo3D(docNow.current, sweepIndex);
      if (!res.ok) {
        setToast({ title: studioT(locale, 'sessionToast.cannotLiftPath3D'), hint: res.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      const keepBodyIdx = bodiesRef.current.findIndex(b => b.ref?.node === res.sweepIndex);
      if (keepBodyIdx >= 0) {
        setSelection({ faces: [], edges: [], bodies: [keepBodyIdx] });
      }
      if (res.nextDoc !== docNow.current) {
        setPendingSkeletonEdit({ expectedDoc: res.nextDoc, skeletonIndex: res.skeletonIndex, sweepIndex: res.sweepIndex });
        commit(res.nextDoc);
      }
      setToast({
        title: studioT(locale, 'sketch.sweepBridge.liftedTitle'),
        hint: studioT(locale, 'sketch.sweepBridge.liftedHint'),
        detail: '',
        autoDismissMs: 3600,
      });
      return true;
    },
    [bodiesRef, canChangeDocument, commit, docNow, setActive, setEditNode, setPreviewBodies, setSelection, setToast],
  );

  const createSweepFromSelectedEdges = useCallback(
    (opts: OpenPathSweepOptions): boolean => {
      if (!canChangeDocument()) return false;
      const locale = loadStudioLocale();
      const built = buildSweepFromSelectedEdges(docNow.current, bodiesRef.current, selection.edges, opts);
      if (!built.ok) {
        setToast({ title: studioT(locale, 'edgeAction.pipeFailedTitle'), hint: built.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      commit(built.nextDoc);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setToast({
        title: studioT(locale, 'edgeAction.pipeCreatedTitle'),
        hint: studioT(locale, 'edgeAction.pipeCreatedHint'),
        detail: '',
        action: built.is3DPath && built.skeletonNodeIndex !== null
          ? {
              label: studioT(locale, 'pill.action.edit3DPath'),
              run: () => {
                setToast(null);
                skel.begin(built.skeletonNodeIndex!);
              },
            }
          : undefined,
      });
      return true;
    },
    [bodiesRef, canChangeDocument, commit, docNow, selection.edges, setActive, setEditNode, setPreviewBodies, setSelection, setToast, skel],
  );
  createSweepFromSelectedEdgesRef.current = createSweepFromSelectedEdges;

  const edgeSourceSketch = useMemo(() => {
    if (selection.edges.length !== 1 || selection.faces.length > 0 || selection.bodies.length > 0) return null;
    return resolveEdgeSourceSketch(doc, bodies, selection.edges[0], marker ?? undefined);
  }, [bodies, doc, marker, selection.bodies.length, selection.edges, selection.faces.length]);

  const editSelectedEdgeSourceSketch = useCallback((): boolean => {
    if (!edgeSourceSketch || !canChangeDocument()) return false;
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    sketchSession.sketchActions.editSketch(edgeSourceSketch.sketchIndex, docNow.current, { enterPathEdit: true });
    return true;
  }, [canChangeDocument, docNow, edgeSourceSketch, setActive, setEditNode, setPreviewBodies, sketchSession.sketchActions]);

  // Wave B (#175): Direct 1 / 2 / 3 Vertex spatial actions
  const vertexPlanarFace = useMemo(() => {
    if (selection.vertices?.length !== 1 || selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0) {
      return null;
    }
    return resolveVertexPlanarFace(bodies, selection.vertices[0]);
  }, [bodies, selection.bodies.length, selection.edges.length, selection.faces.length, selection.vertices]);

  const start3DSketchAtSelectedVertex = useCallback((): boolean => {
    const v = selection.vertices?.[0];
    if (!v || !canChangeDocument()) return false;
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    skel.begin(null, [v.at[0], v.at[1], v.at[2]]);
    return true;
  }, [canChangeDocument, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, skel]);

  const startHoleAtSelectedVertex = useCallback((): boolean => {
    if (!vertexPlanarFace || !canChangeDocument()) return false;
    const holeCmd = commands.find(c => c.id === 'hole');
    if (!holeCmd) return false;
    const faceSel: Selection = { faces: [vertexPlanarFace], edges: [], bodies: [] };
    const faceCtx: Ctx = { ...ctx, doc: docNow.current, bodies: bodiesRef.current, selection: faceSel };
    const avail = holeCmd.available(faceCtx);
    if (!avail.ok) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.holeNotStarted'), hint: avail.reason, detail: '' });
      return false;
    }
    setSelection(faceSel);
    setEditNode(null);
    setPreviewBodies(null);
    const values = holeCmd.defaults ? holeCmd.defaults(faceCtx) : {};
    setActive({ cmd: holeCmd, ctx: faceCtx, values, preview: 'busy' });
    return true;
  }, [bodiesRef, canChangeDocument, ctx, docNow, setActive, setEditNode, setPreviewBodies, setSelection, setToast, vertexPlanarFace]);

  const create3DLineFromSelectedVertices = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2 || !canChangeDocument()) return false;
    const built = build3DLineFromTwoVertices(docNow.current, verts[0].at, verts[1].at);
    const locale = loadStudioLocale();
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.lineFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    commit(built.nextDoc);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setToast({
      title: studioT(locale, 'inspector.vertex.lineCreated', { length: built.lengthMm }),
      hint: studioT(locale, 'inspector.vertex.lineCreatedHint'),
      detail: '',
      action: {
        label: studioT(locale, 'inspector.vertex.edit3DPath'),
        run: () => {
          setToast(null);
          skel.begin(built.skeletonNodeIndex);
        },
      },
    });
    return true;
  }, [canChangeDocument, commit, docNow, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setToast, skel]);

  const create3DPipeFromSelectedVertices = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2 || !canChangeDocument()) return false;
    const locale = loadStudioLocale();
    const built = build3DPipeFromTwoVertices(docNow.current, verts[0].at, verts[1].at, {
      profileKind: 'circle',
      diameterMm: 8,
      wallMm: 0,
    });
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.pipeFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    commit(built.nextDoc);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setToast({
      title: studioT(locale, 'inspector.vertex.pipeCreated', { length: built.lengthMm }),
      hint: studioT(locale, 'inspector.vertex.pipeCreatedHint'),
      detail: '',
    });
    return true;
  }, [canChangeDocument, commit, docNow, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setToast]);

  const measureSelectedVerticesDistance = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2) return false;
    const locale = loadStudioLocale();
    const m = measureTwoVertices(verts[0].at, verts[1].at);
    setToast({
      title: `${studioT(locale, 'measure.distance')}: ${m.distanceMm} mm`,
      hint: `ΔX ${m.dx} mm · ΔY ${m.dy} mm · ΔZ ${m.dz} mm`,
      detail: '',
    });
    return true;
  }, [selection.vertices, setToast]);

  const createThreePointPlaneAndSketch = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 3 || !canChangeDocument()) return false;
    const locale = loadStudioLocale();
    const built = buildThreePointPlaneFromVertices(docNow.current, verts[0].at, verts[1].at, verts[2].at);
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.planeFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    if (!commit(built.nextDoc)) return false;
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setSketch({
      plane: built.sketchPlane,
      anchor: { kind: 'construction', offset: 0, planeRef: built.planeNodeIndex, constructionPlane: built.sketchPlane },
      tool: 'rectangle',
      shape: null,
      done: [],
      picked: [],
      editDim: null,
      base: null,
    });
    if (navigationPreferences.preferences.autoLookAtSketch) {
      const [min, max] = sketchRegion(bodiesRef.current, built.sketchPlane);
      viewport.current?.frameSketch(min, max, built.sketchPlane);
    }
    return true;
  }, [bodiesRef, canChangeDocument, commit, docNow, navigationPreferences.preferences.autoLookAtSketch, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, setToast, viewport]);

  const createSweepFrom3DSkeleton = useCallback(
    (skeletonIndex: number, opts: OpenPathSweepOptions) => {
      if (!canChangeDocument()) return false;
      const built = build3DSkeletonSweepDocument(docNow.current, skeletonIndex, opts);
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotCreateSweep3D'), hint: built.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      commit(built.nextDoc);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.sweep3DCreated'),
        hint: studioT(locale, 'sessionToast.sweep3DRebuildHint'),
        detail: '',
        action: {
          label: studioT(locale, 'pill.action.edit3DPath'),
          run: () => {
            setToast(null);
            skel.begin(skeletonIndex);
          },
        },
      });
      return true;
    },
    [canChangeDocument, commit, docNow, setEditNode, setSelection, setToast, skel],
  );
  createSweepFrom3DSkeletonRef.current = createSweepFrom3DSkeleton;

  const startStandaloneSweepPathEditor = useCallback(
    (defaultProfileKind: 'circle' | 'rectangle'): boolean => {
      if (!canChangeDocument()) return false;
      const launch = prepareSketchLaunch({
        command: 'sketch',
        doc: docNow.current,
        ctx,
        hasPlacedSelection: instanceSel.length > 0,
        constructionPlaneRef: editNode,
      });
      const plane = launch.ok ? launch.sketch.plane : xyPlane();
      const existingProfileSketchIndex = (() => {
        const pickedSk = selection.sketches?.length === 1 ? selection.sketches[0] : undefined;
        if (pickedSk !== undefined && docNow.current.nodes[pickedSk]?.kind === 'sketch' && !isOpenPathSketchNode(docNow.current.nodes[pickedSk])) {
          return pickedSk;
        }
        const freeClosed = docNow.current.nodes.flatMap((node, idx) =>
          node.kind === 'sketch' && !node.suppressed && !isOpenPathSketchNode(node) ? [idx] : [],
        );
        return freeClosed.length === 1 ? freeClosed[0] : undefined;
      })();
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEmbeddedSweepSession({
        kind: 'create',
        defaultProfileKind,
        ...(existingProfileSketchIndex !== undefined ? { existingProfileSketchIndex } : {}),
      });
      setSketch({
        plane,
        ...(launch.ok && launch.sketch.anchor
          ? { anchor: launch.sketch.anchor }
          : { anchor: { kind: 'xy', offset: 0 } }),
        tool: 'arc',
        shape: null,
        done: [],
        picked: [],
        editDim: null,
        base: launch.ok ? launch.sketch.base : null,
      });
      if (navigationPreferences.preferences.autoLookAtSketch) {
        const [min, max] = sketchRegion(bodiesRef.current, plane);
        viewport.current?.frameSketch(min, max, plane);
      }
      return true;
    },
    [bodiesRef, canChangeDocument, ctx, docNow, editNode, instanceSel.length, navigationPreferences.preferences.autoLookAtSketch, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, viewport],
  );
  startStandaloneSweepPathEditorRef.current = startStandaloneSweepPathEditor;

  const commitEmbeddedSweepFromSketch = useCallback(
    (activeSketch: SketchState, optsOverride?: OpenPathSweepOptions): boolean => {
      const session = embeddedSweepSessionRef.current;
      if (!session) return false;
      const shapes = getSketchShapes(activeSketch).filter(sh => !sh.construction);
      if (shapes.length === 0) {
        setEmbeddedSweepSession(null);
        setSketch(null);
        if (session.kind === 'create') {
          const locale = loadStudioLocale();
          setToast({ title: studioT(locale, 'sessionToast.emptySweepPathTitle'), hint: studioT(locale, 'sessionToast.emptySweepPathHint'), detail: '' });
        }
        return true;
      }
      const currentDoc = docNow.current;
      let built:
        | { readonly ok: true; readonly pathDoc: StudioDoc | null; readonly nextDoc: StudioDoc; readonly sweepIndex: number }
        | { readonly ok: false; readonly reason: string };
      if (session.kind === 'create') {
        const opts: OpenPathSweepOptions = optsOverride ?? (
          session.existingProfileSketchIndex !== undefined
            ? {
                profileKind: 'existing-sketch',
                existingProfileSketchIndex: session.existingProfileSketchIndex,
                diameterMm: 8,
                wallMm: 0,
                widthMm: 8,
                heightMm: 6,
              }
            : {
                profileKind: session.defaultProfileKind,
                diameterMm: 8,
                wallMm: 0,
                widthMm: 8,
                heightMm: 6,
              }
        );
        const res = buildPathPreservingSweepDocument(currentDoc, activeSketch.plane, shapes, opts);
        built = res.ok ? { ok: true, pathDoc: res.pathDoc, nextDoc: res.nextDoc, sweepIndex: res.sweepNodeIndex } : res;
      } else {
        const res = updateEmbeddedPathSweep(currentDoc, session.sweepIndex, activeSketch.plane, shapes);
        built = res.ok ? { ok: true, pathDoc: null, nextDoc: res.nextDoc, sweepIndex: session.sweepIndex } : res;
        if (built.ok && optsOverride) {
          const secUpdated = updateOpenPathSweepSection(built.nextDoc, session.sweepIndex, {
            profileKind: optsOverride.profileKind,
            diameterMm: optsOverride.diameterMm,
            wallMm: optsOverride.wallMm,
            widthMm: optsOverride.widthMm,
            heightMm: optsOverride.heightMm,
            existingProfileSketchIndex: optsOverride.existingProfileSketchIndex,
            twistDeg: optsOverride.twistDeg,
            scaleFactor: optsOverride.scaleFactor,
            frameLawMode: optsOverride.frameLawMode,
          });
          if (!secUpdated.ok) {
            built = secUpdated;
          } else {
            built = { ok: true, pathDoc: null, nextDoc: secUpdated.nextDoc, sweepIndex: session.sweepIndex };
          }
        }
      }
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'), hint: built.reason, detail: '' });
        return true;
      }
      const targetDoc = built.nextDoc;
      const intermediatePathDoc = built.pathDoc;
      const targetSweepIndex = built.sweepIndex;
      const expectedGen = sketchGeneration.current;
      const evalRev = revision.current++;
      void engine.part(targetDoc, evalRev, 'read').then(
        reply => {
          if (docNow.current !== currentDoc || sketchGeneration.current !== expectedGen) return;
          if (!reply.ok) {
            const locale = loadStudioLocale();
            setToast({
              ...reply.error,
              title: translateNoticeText(locale, reply.error.title),
              hint: translateNoticeText(locale, reply.error.hint),
            });
            return;
          }
          if (!commitRef.current(targetDoc, true, false, true)) return;
          // Preserve the original open path sketch as the immediate Undo target so Undo removes
          // ONLY the 3D Pipe and keeps the drawn path intact while Redo restores the Pipe (#410).
          if (intermediatePathDoc) {
            setUndo(u => [...u.slice(-49), { doc: intermediatePathDoc, marker: null }]);
          }
          setBodies(reply.bodies);
          setProjectedCurves(reply.projectedCurves ?? []);
          claimBodies.current = false;
          setEmbeddedSweepSession(null);
          setSketch(null);
          const createdBodyIdx = reply.bodies.findIndex(b => refOf(b).node === targetSweepIndex);
          setSelection(createdBodyIdx >= 0 ? { faces: [], edges: [], bodies: [createdBodyIdx] } : emptySel);
          if (layout.dockCollapsed) layout.setDockCollapsed(false);
          if (!dockDocked) layout.setDockSheet(true);
          setEditNode(targetSweepIndex);
          const locale = loadStudioLocale();
          setToast({
            title: studioT(locale, session.kind === 'create' ? 'sessionToast.sweep3DCreated' : 'sessionToast.sweep3DRebuilt'),
            hint: studioT(locale, 'sessionToast.sweep3DPathSectionHint'),
            detail: '',
            action: {
              label: studioT(locale, 'sessionToast.editPathAction'),
              run: () => {
                setToast(null);
                openEmbeddedSweepPathEditor(targetSweepIndex);
              },
            },
          });
        },
        err => {
          setToast({
            title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'),
            hint: err instanceof Error ? err.message : String(err ?? ''),
            detail: '',
          });
        },
      );
      return true;
    },
    [claimBodies, docNow, engine, openEmbeddedSweepPathEditor, revision, setBodies, setEditNode, setProjectedCurves, setSelection, setSketch, setToast, setUndo, sketchGeneration],
  );
  finishEmbeddedSweepRef.current = commitEmbeddedSweepFromSketch;

  const createOpenPathSweepFromDocSketch = useCallback(
    (pathSketchIndex: number, opts: OpenPathSweepOptions) => {
      if (!canChangeDocument()) return false;
      const currentDoc = docNow.current;
      const built = buildOpenPathSweepDocument(currentDoc, pathSketchIndex, opts);
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'), hint: built.reason, detail: '' });
        return false;
      }
      if (!commit(built.nextDoc, true, false, true)) return false;
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEditNode(built.sweepNodeIndex);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.sweep3DCreated'),
        hint: studioT(locale, 'sessionToast.sweep3DPathSectionHint'),
        detail: '',
        action: {
          label: studioT(locale, 'sessionToast.editPathAction'),
          run: () => {
            setToast(null);
            openEmbeddedSweepPathEditor(built.sweepNodeIndex);
          },
        },
      });
      return true;
    },
    [canChangeDocument, commit, docNow, openEmbeddedSweepPathEditor, setEditNode, setSelection, setToast],
  );
  createOpenPathSweepFromDocSketchRef.current = createOpenPathSweepFromDocSketch;

  const [pendingOpenPathSweep, setPendingOpenPathSweep] = useState<{
    readonly expectedDoc: StudioDoc;
    readonly sketchIndex: number;
    readonly opts: OpenPathSweepOptions;
    readonly existingSweepIndex?: number;
  } | null>(null);
  clearSweepDraftRef.current = () => {
    setEmbeddedSweepSession(null);
    setPendingOpenPathSweep(null);
    setPendingSketchLaunch(null);
  };

  const launchOpenPathSweepFromSketch = useCallback(
    (opts: OpenPathSweepOptions) => {
      if (!sketch) return;
      setPalette(false);
      // Standalone embedded-path session -> commit directly into sweep-curve with ZERO Sketch clutter (#153)
      if (embeddedSweepSessionRef.current) {
        commitEmbeddedSweepFromSketch(sketch, opts);
        return;
      }
      const existingDep =
        sketch.editNode !== undefined
          ? findDependentOpenPathSweeps(docNow.current, sketch.editNode)[0]
          : undefined;
      sketchSession.finishSketch({
        allowOpen: true,
        onFinished: outcome => {
          if (outcome.empty || outcome.sketchIndex === undefined) return;
          setPendingOpenPathSweep({
            expectedDoc: outcome.nextDoc,
            sketchIndex: outcome.sketchIndex,
            opts,
            existingSweepIndex: existingDep?.sweepIndex,
          });
        },
      });
    },
    [commitEmbeddedSweepFromSketch, docNow, setPalette, sketch, sketchSession],
  );

  const editOpenPathSweepSection = useCallback(
    (sweepIndex: number, patch: OpenPathSweepSectionPatch) => {
      if (!canChangeDocument()) return false;
      const currentDoc = docNow.current;
      const res = updateOpenPathSweepSection(currentDoc, sweepIndex, patch);
      if (!res.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotUpdateSweepProps'), hint: res.reason, detail: '' });
        return false;
      }
      if (res.unchanged) {
        return false;
      }
      const seq = ++sweepEditSeqRef.current;
      const evalRev = revision.current++;
      // Pre-validate candidate on the dedicated `part:read` lane so concurrent `engine.evaluate`
      // calls never supersede the user's `Apply Sweep` click (#472) AND exact mass/volume are computed
      // immediately rather than returning `preview`'s null mass/volume (`---`, #516).
      void engine.part(res.nextDoc, evalRev, 'read').then(
        reply => {
          if (seq !== sweepEditSeqRef.current || docNow.current !== currentDoc) return;
          if (!reply.ok) {
            const locale = loadStudioLocale();
            setToast({
              ...reply.error,
              title: translateNoticeText(locale, reply.error.title),
              hint: translateNoticeText(locale, reply.error.hint),
            });
            return;
          }
          const wasEditingSweep = editNodeNow.current === sweepIndex;
          const prevBodies = bodiesRef.current;
          if (!commitRef.current(res.nextDoc, true, false, true)) return;
          if (wasEditingSweep) setEditNode(sweepIndex);
          setBodies(reply.bodies);
          setProjectedCurves(reply.projectedCurves ?? []);
          claimBodies.current = false;
          setSelection(sel => {
            const carried = carrySelection(sel, prevBodies, reply.bodies);
            return sel.sketchEdges && !carried.sketchEdges ? { ...carried, sketchEdges: sel.sketchEdges } : carried;
          });
          setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweepPropsUpdated'), hint: '', detail: '' });
        },
        err => {
          if (seq !== sweepEditSeqRef.current) return;
          setToast({
            title: studioT(loadStudioLocale(), 'sessionToast.cannotUpdateSweepProps'),
            hint: err instanceof Error ? err.message : String(err ?? ''),
            detail: '',
          });
        },
      );
      return true;
    },
    [bodiesRef, canChangeDocument, claimBodies, docNow, editNodeNow, engine, revision, setBodies, setEditNode, setProjectedCurves, setSelection, setToast],
  );

  const detachOpenPathSweep = useCallback(
    (sweepIndex: number) => {
      if (!canChangeDocument()) return false;
      const res = detachSweepToEmbeddedPath(docNow.current, sweepIndex);
      if (!res.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotDetachSweepPath'), hint: res.reason, detail: '' });
        return false;
      }
      const wasEditingSweep = editNodeNow.current === sweepIndex;
      if (!commit(res.nextDoc, true, false, true)) return false;
      if (wasEditingSweep) setEditNode(sweepIndex);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.detachedSweepPathTitle'),
        hint: studioT(locale, 'sessionToast.detachedSweepPathHint'),
        detail: '',
      });
      return true;
    },
    [canChangeDocument, commit, docNow, editNodeNow, setEditNode, setToast],
  );

  useEffect(() => {
    if (!pendingOpenPathSweep || sketch || doc !== pendingOpenPathSweep.expectedDoc || doc !== docNow.current) return;
    if (!fresh || busy) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    const pending = pendingOpenPathSweep;
    setPendingOpenPathSweep(null);
    if (pending.existingSweepIndex !== undefined) {
      editOpenPathSweepSection(pending.existingSweepIndex, {
        profileKind: pending.opts.profileKind === 'rectangle' ? 'rectangle' : 'circle',
        diameterMm: pending.opts.diameterMm,
        wallMm: pending.opts.wallMm,
        widthMm: pending.opts.widthMm,
        heightMm: pending.opts.heightMm,
      });
      return;
    }
    createOpenPathSweepFromDocSketch(pending.sketchIndex, pending.opts);
  }, [pendingOpenPathSweep, sketch, doc, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, docNow, createOpenPathSweepFromDocSketch, editOpenPathSweepSection]);

  useEffect(() => {
    if (!pendingSketchLaunch || sketch || doc !== pendingSketchLaunch.expectedDoc || doc !== docNow.current) return;
    if (!pendingSketchLaunch.empty && (!fresh || busy || evaluated !== doc)) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    const pending = pendingSketchLaunch;
    setPendingSketchLaunch(null);
    if (
      !pending.empty &&
      pending.sketchIndex !== undefined &&
      (pending.cmd.id === 'sweep-curve' || pending.cmd.id === 'pipe') &&
      isOpenPathSketchNode(doc.nodes[pending.sketchIndex])
    ) {
      createOpenPathSweepFromDocSketch(pending.sketchIndex, {
        profileKind: 'circle',
        diameterMm: 8,
        wallMm: 0,
      });
      return;
    }
    const launched = startRef.current(pending.cmd, pending.initial);
    const locale = loadStudioLocale();
    const pendingCmdLabel = localizedCommandTooltipLabel(pending.cmd, (k, vars) => studioT(locale, k, vars));
    if (pending.empty) {
      setToast({
        title: studioT(locale, 'sessionToast.emptySketchDiscardedTitle'),
        hint: studioT(locale, launched ? 'sessionToast.cmdStartedHint' : 'sessionToast.cmdNotStartedNoProfileHint', { label: pendingCmdLabel }),
        detail: '',
      });
      return;
    }
    if (pending.sketchIndex !== undefined) {
      const idx = pending.sketchIndex;
      setToast({
        title: launched
          ? studioT(locale, 'sessionToast.sketchAutoFinishedWithCmd', { index: idx + 1, label: pendingCmdLabel })
          : studioT(locale, 'sessionToast.sketchAutoFinished', { index: idx + 1 }),
        hint: launched
          ? studioT(locale, 'sessionToast.sketchAutoFinishedHint')
          : studioT(locale, 'sessionToast.sketchNeedsMoreHint', { label: pendingCmdLabel }),
        detail: '',
        action: {
          label: studioT(locale, 'sessionToast.editSketchAction'),
          run: () => {
            setToast(null);
            cancel();
            sketchSession.sketchActions.editSketch(idx, docNow.current);
          },
        },
      });
    }
  }, [pendingSketchLaunch, sketch, doc, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, cancel, docNow, sketchSession.sketchActions, setToast, createOpenPathSweepFromDocSketch]);
  useEffect(() => {
    if (!pendingBlankSketchDoc) return;
    if (sketch || doc !== pendingBlankSketchDoc) {
      setPendingBlankSketchDoc(null);
      return;
    }
    if (doc !== docNow.current || !fresh || busy) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    setPendingBlankSketchDoc(null);
    const sketchCmd = commands.find(command => command.id === 'sketch');
    if (sketchCmd) startRef.current(sketchCmd);
  }, [pendingBlankSketchDoc, sketch, doc, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, docNow]);
  const applyAcceptedVersionChatRestore = useCallback((beforeDoc: StudioDoc, restoredDoc: StudioDoc) => {
    const receipt = stagedVersionRestoreMapRef.current.get(restoredDoc);
    if (!receipt) return;
    stagedVersionRestoreMapRef.current.delete(restoredDoc);
    const resolved = computeVersionRestoreProvenance({
      receipt,
      beforeDoc,
      restoredDoc,
      beforeTurnsCount: liveChatMirrorRef.current.turns.length,
    });
    liveChatMirrorRef.current = {
      messages: resolved.nextMessages,
      turns: resolved.nextTurns,
      sessionId: undefined,
    };
    pendingRestoredAttachmentsRef.current = resolved.nextAttachments;
    setChatAttachments([...resolved.nextAttachments]);
    setVersionChatSyncState(prev => ({
      revision: prev.revision + 1,
      messages: resolved.nextMessages,
      turns: resolved.nextTurns,
      provenance: resolved.provenance,
    }));
  }, []);

  const switchRestoredChatMode = useCallback((nextMode: VersionChatRestoreMode) => {
    setVersionChatSyncState(prev => {
      const prov = prev.provenance;
      if (!prov) return prev;
      if (nextMode === 'branch') {
        liveChatMirrorRef.current = { messages: [], turns: [], sessionId: undefined };
        setChatAttachments(clearChatAttachments());
        return {
          revision: prev.revision + 1,
          messages: [],
          turns: [],
          provenance: {
            ...prov,
            chatMode: 'branched-fresh',
            firstTurnPending: true,
          },
        };
      }
      if (!prov.savedSnapshot) return prev;
      liveChatMirrorRef.current = {
        messages: prov.savedSnapshot.messages,
        turns: prov.savedSnapshot.turns,
        sessionId: undefined,
      };
      setChatAttachments([...prov.savedSnapshot.attachments]);
      return {
        revision: prev.revision + 1,
        messages: prov.savedSnapshot.messages,
        turns: prov.savedSnapshot.turns,
        provenance: {
          ...prov,
          chatMode: 'restored-context',
          firstTurnPending: true,
        },
      };
    });
  }, []);

  const versionChatSync = useMemo(() => ({
    revision: versionChatSyncState.revision,
    messages: versionChatSyncState.messages,
    turns: versionChatSyncState.turns,
    provenance: versionChatSyncState.provenance,
    onSync: (state: { readonly messages: readonly StudioMessage[]; readonly turns: readonly string[]; readonly sessionId?: string }) => {
      liveChatMirrorRef.current = state;
    },
    onReset: () => {
      liveChatMirrorRef.current = { messages: [], turns: [], sessionId: undefined };
      setVersionChatSyncState(prev => (prev.provenance ? { ...prev, provenance: null } : prev));
    },
    onSwitchRestoreChatMode: switchRestoredChatMode,
    onDismissProvenance: () => {
      setVersionChatSyncState(prev => (prev.provenance ? { ...prev, provenance: null } : prev));
    },
    onConsumeFirstTurnProvenance: () => {
      setVersionChatSyncState(prev =>
        prev.provenance?.firstTurnPending
          ? { ...prev, provenance: { ...prev.provenance, firstTurnPending: false } }
          : prev,
      );
    },
  }), [versionChatSyncState, switchRestoredChatMode]);

  const versionActions = createStudioVersionActions({
    bodies, owner: { doc: docNow, open: openIntent, projectOpening: project.opening },
    review: { canPrepareFace: marker === null && shownDoc === doc && !cutDraft, attach: approvalAttachmentsEnabled ? approvalAttachments.attach : undefined, openChat: () => setChat(true), evaluate: evaluateVersion },
    restore: { replace: replaceDoc, clearComparison: () => setCompareBase(null), setDirty, fit: () => viewport.current?.fit(), onVersionAccepted: applyAcceptedVersionChatRestore },
    commit,
  });
  const {
    applyHoleOptions,
    applyBoxPreset,
    changeHudValue: rawChangeHudValue,
    patchHudValues: rawPatchHudValues,
    dragHudSlider: rawDragHudSlider,
    setHudExpressionDraft,
    applyHud,
  } = createCommandHudActions({
    commandDoc, activeStore, canChangeDocument, apply,
    preview: {
      retire: commandPreview.retire,
      typed: () => { lastTyped.current = Date.now(); handleDrag.current = null; },
      sliderDrag: (key, nextValue, step, done) => {
        lastTyped.current = 0;
        const cur = activeStore.get();
        const curVal = Number(cur?.values[key]);
        let hd = handleDrag.current;
        if (!hd || hd.key !== key || !hd.dragging) {
          const knownLastOk = cur ? commandPreview.lastGoodValue(cur.cmd, cur.ctx, key) : null;
          const curIsOk = Boolean(cur && cur.preview === 'ok' && Number.isFinite(curVal));
          const startOk = curIsOk || knownLastOk !== null;
          hd = handleDrag.current = {
            key,
            lastOk: curIsOk ? curVal : (knownLastOk ?? nextValue),
            hasOk: startOk,
            wall: 0,
            bad: null,
            want: nextValue,
            step: Math.max(0.01, step),
            dragging: true,
          };
        }
        hd.want = nextValue;
        let clamped = nextValue;
        if (hd.hasOk !== false && hd.bad !== null && (nextValue - hd.bad) * hd.wall >= 0) {
          clamped =
            Number.isFinite(curVal) && (curVal - hd.lastOk) * hd.wall > 0 && (hd.bad - curVal) * hd.wall > 0
              ? curVal
              : hd.lastOk;
        }
        if (done) hd.dragging = false;
        return clamped;
      },
      publishValues: values => { hudValues.current = values; },
    },
    pending: commandApply, onNotice: setToast,
  });
  applyHudRef.current = applyHud;
  const changeHudValue: typeof rawChangeHudValue = (...args) => {
    smartAutoCommitRef.current = null;
    rawChangeHudValue(...args);
  };
  const patchHudValues: typeof rawPatchHudValues = (...args) => {
    smartAutoCommitRef.current = null;
    rawPatchHudValues(...args);
  };
  const dragHudSlider: typeof rawDragHudSlider = (...args) => {
    smartAutoCommitRef.current = null;
    rawDragHudSlider(...args);
  };

  useEffect(() => {
    const checkAutoCommit = () => {
      const pending = smartAutoCommitRef.current;
      const cur = activeStore.get();
      if (!pending || !cur) return;
      if (cur.cmd.id !== pending.cmdId) {
        smartAutoCommitRef.current = null;
        return;
      }
      const hd = handleDrag.current;
      const bisectSettled =
        !hd ||
        hd.key !== pending.valueKey ||
        (!hd.dragging && (hd.bad === null || Math.abs(hd.bad - hd.lastOk) <= hd.step * (1 + 1e-6)));
      const curVal = Number(cur.values[pending.valueKey]);
      const matchesTarget =
        curVal === pending.value ||
        Boolean(
          pending.allowWallClamp &&
            hd?.key === pending.valueKey &&
            hd.hasOk === true &&
            curVal === hd.lastOk &&
            Math.abs(curVal - pending.initialValue) >= 1e-4,
        );
      if (cur.preview === 'ok' && bisectSettled && matchesTarget) {
        smartAutoCommitRef.current = null;
        applyHud(cur);
      } else if (cur.preview !== 'busy' && cur.preview !== 'ok') {
        smartAutoCommitRef.current = null;
      }
    };
    checkAutoCommit();
    return activeStore.subscribe(checkAutoCommit);
  }, [activeStore, applyHud]);

  const loadHoleFastenerSizes = (owner: Active) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx || current.cmd.id !== 'hole' || !canChangeDocument()) return;
    const res = loadStarterCatalogKind(docNow.current, 'fastener-sizes');
    if ('error' in res) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.starterRowsFailed'), hint: res.error, detail: '' });
      return;
    }
    commandApply.clearApply();
    commandPreview.retire();
    commit(res.doc);
    const nextCtx = { ...current.ctx, doc: res.doc };
    const nextValues = patchValues(current.cmd, nextCtx, current.values, { type: 'tapped' });
    hudValues.current = nextValues;
    setActive({ ...current, ctx: nextCtx, values: nextValues, preview: 'busy', error: undefined });
  };

  const featureDiagnostic = useFeatureDiagnostic({
    activeStore,
    doc,
    bodies,
    disabled: drawing || rendering,
    onChangeHudValue: changeHudValue,
    onSelect: setSelection,
    onOpenChat: () => setChat(true),
    onSendOutbox: setChatOutbox,
    onNotice: message => setToast({ title: message, hint: '', detail: '' }),
  });

  const aiRuntime = useAiRuntime();
  const [quickstartDismissed, setQuickstartDismissed] = useState<boolean>(() => quickstartHiddenOnStartup);
  const [surfacedParams, setSurfacedParams] = useState<string[]>([]);
  const [chatPreviewDoc, setChatPreviewDoc] = useState<StudioDoc | null>(null);

  const chatAndHealth = useStudioChatAndHealth({
    doc, evaluated, bodies, instanceBodies, fresh, busy, modelUnavailable,
    sketch, drawing, rendering, active, readActive: activeStore.get, editNode,
    sketchIssue: sketchSession.sketchIssue, inPlace: !!inPlace, marker,
    viewport, viewBackend, effectiveDisplayMode, section, sectionLive, sectionExactShown,
    excludedSectionInstances, selection, instanceSel, directSel, workerFailure,
    rebuildStore, assemblyProblems: assembly.problems, refProblems,
    spec, specRunning, specStale, interferenceResult: interference.result, printWarnings,
    chatSelectionRef: chatSelection, undoNowRef: undoNow,
    commit, setSelection, setInstanceSel, setDirectSel, setChat, setChatOutbox, setToast,
    fileName, setFileName,
    versionRestore: versionChatSyncState.provenance?.firstTurnPending
      ? {
          versionId: versionChatSyncState.provenance.versionId,
          versionLabel: versionChatSyncState.provenance.versionLabel,
          chatMode: versionChatSyncState.provenance.chatMode,
          discardedTurns: versionChatSyncState.provenance.discardedTurns,
          discardedSummary: versionChatSyncState.provenance.discardedSummary,
        }
      : null,
    onParametersSurfaced: (added, nextParameters) => {
      setSurfacedParams(prev => [...new Set([...added, ...prev])].filter(name => name in nextParameters));
    },
  });

  const documentEntry = createStudioDocumentEntryActions({
    sessionBlocked, switchWhenReady: workspaceModeExit.switchWhenReady, replace: replaceDoc,
    drafts: { cage: () => cageEdRef.current?.session ?? null, feature: () => commandDraft() ?? nodeEditorDraft.current },
    template: { setFileName, fit: () => viewport.current?.fit() },
    versions: { open: versionsOpen, toggle: () => setVersionsOpen(v => !v), cancelCandidateReview: cancelLocalCandidateReview },
    beforeNewPart: () => {
      const currentNotice = store.command.store.get().notice;
      const preserveNotice = currentNotice && !currentNotice.bodyCopy && !currentNotice.documentOpen ? currentNotice : null;
      return {
        hadContent: studioDocHasAuthoredContent(docNow.current),
        fileName: fileNameNow.current || 'Untitled',
        preserveNotice,
      };
    },
    onNewPartReplaced: prev => {
      // Dismiss any lingering crash-recovery offer once the user explicitly starts a New Part (#583).
      dismissRecovery();
      if (prev.preserveNotice) {
        setToast(prev.preserveNotice);
        return;
      }
      if (!prev.hadContent) return;
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'doc.newPartRecovery.title'),
        hint: studioT(locale, 'doc.newPartRecovery.hint', { name: prev.fileName }),
        detail: '',
        documentOpen: true,
        action: {
          label: studioT(locale, 'doc.newPartRecovery.restore'),
          run: () => {
            setToast(retireDocumentOpenNotice);
            undoNow.current();
          },
        },
      });
    },
  });

  const openLeftTab = useCallback((nextTab: LeftPanelTab) => {
    if (browserOpen && leftPanelTab === nextTab) {
      toggleBrowser();
      return;
    }
    setLeftPanelTab(nextTab);
    if (!browserOpen) setBrowserOpen(true);
  }, [browserOpen, leftPanelTab, setBrowserOpen, setLeftPanelTab, toggleBrowser]);

  const showLeftTab = useCallback((nextTab: LeftPanelTab) => {
    setLeftPanelTab(nextTab);
    if (!browserOpen) setBrowserOpen(true);
  }, [browserOpen, setBrowserOpen, setLeftPanelTab]);

  const selectQuickFitPreset = useCallback((presetId: Exclude<QuickFitPresetId, 'current'>, overrides?: Readonly<Record<string, number>>) => {
    const preset = quickFitPresetById(presetId);
    const built = overrides ? applyQuickFitOverrides(preset.build(), overrides) : preset.build();
    setQuickstartDismissed(true);
    setQuickFitPreset(presetId);
    documentEntry.chooseTemplate(built, null);
    setFileName(preset.fileName);
    setSurfacedParams(Object.keys(built.parameters));
  }, [documentEntry, setFileName, setQuickFitPreset]);

  const enterQuickFit = useCallback((presetId?: Exclude<QuickFitPresetId, 'current'>) => {
    setQuickstartDismissed(true);
    setWorkspace('Design');
    setQuickFitMode(true);
    if (presetId) {
      selectQuickFitPreset(presetId);
      return;
    }
    if (isInitialStarterWorkspace(docNow.current) || !Object.keys(docNow.current.parameters).length) {
      selectQuickFitPreset('enclosure');
    } else {
      setQuickFitPreset('current');
    }
  }, [docNow, selectQuickFitPreset, setQuickFitMode, setQuickFitPreset, setWorkspace]);

  const exitQuickFit = useCallback(() => {
    setQuickFitMode(false);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('mode')) {
        url.searchParams.delete('mode');
        url.searchParams.delete('preset');
        for (const key of [...url.searchParams.keys()]) {
          if (key.startsWith('p.')) url.searchParams.delete(key);
        }
        window.history.replaceState({}, '', url.toString());
      }
    } catch { /* ignore history restrictions */ }
  }, [setQuickFitMode]);

  const resetQuickFit = useCallback(() => {
    if (quickFitPreset && quickFitPreset !== 'current') {
      selectQuickFitPreset(quickFitPreset);
    }
  }, [quickFitPreset, selectQuickFitPreset]);

  const copyQuickFitShareLink = useCallback((): boolean => {
    const shareUrl = buildQuickFitShareUrl(window.location.href, quickFitPreset, docNow.current.parameters);
    if (!shareUrl) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.shareUnavailableTitle'),
        hint: studioT(locale, 'sessionToast.shareUnavailableHint'),
        detail: '',
      });
      return false;
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(shareUrl).then(() => {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.shareCopiedTitle'), hint: studioT(locale, 'sessionToast.shareCopiedHint'), detail: '' });
      }).catch(() => {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.quickFitUrlTitle'), hint: shareUrl, detail: '' });
      });
    } else {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.quickFitUrlTitle'), hint: shareUrl, detail: '' });
    }
    return true;
  }, [docNow, quickFitPreset, setToast]);

  const quickFitBooted = useRef(false);
  useEffect(() => {
    if (quickFitBooted.current) return;
    quickFitBooted.current = true;
    const parsed = parseQuickFitUrl(window.location.search);
    if (!parsed.active && !embedConfig.embed) return;
    setQuickstartDismissed(true);
    setQuickFitMode(true);
    const chosen = parsed.preset ?? (embedConfig.embed ? 'nema17' : 'enclosure');
    selectQuickFitPreset(chosen, parsed.paramOverrides);
  }, [embedConfig.embed, selectQuickFitPreset, setQuickFitMode]);

  const hasViewportSelection =
    selection.bodies.length > 0
    || selection.faces.length > 0
    || selection.edges.length > 0
    || (selection.vertices?.length ?? 0) > 0
    || (selection.sketches?.length ?? 0) > 0
    || instanceSel.length > 0
    || directSel.length > 0
    || skeletonSel.length > 0;
  const showQuickstart = !quickFitMode && !quickstartDismissed && workspace === 'Design' && isInitialStarterWorkspace(doc)
    && !hasViewportSelection
    && !sketch && !skel.session && !cageEd.session && !drawing && !rendering && !active && !palette && !help && !chat && !project.opening();
  const handleQuickstartPrompt = (prompt: string) => {
    setQuickstartDismissed(true);
    setChat(true);
    setChatOutbox({ id: Date.now(), text: prompt });
  };
  const handleQuickstartCard = (cardId: QuickstartCardId) => {
    setQuickstartDismissed(true);
    if (cardId === 'nema17') {
      const next = nema17BracketDoc();
      documentEntry.chooseTemplate(next, null);
      setFileName('NEMA-17 Bracket');
      setSurfacedParams(Object.keys(next.parameters));
      showLeftTab('specs');
      return;
    }
    if (cardId === 'enclosure') {
      const next = sensorEnclosureDoc();
      documentEntry.chooseTemplate(next, null);
      setFileName('Sensor Enclosure');
      setSurfacedParams(Object.keys(next.parameters));
      showLeftTab('specs');
      return;
    }
    if (cardId === 'blank-sketch') {
      const next = emptyDoc();
      if (replaceDoc(next, 'new-part')) {
        setSurfacedParams([]);
        setToast(null);
        setPendingBlankSketchDoc(next);
      }
    }
  };
  const handleQuickstartDrop = (files: FileList) => {
    const file = files[0];
    if (!file) return;
    setQuickstartDismissed(true);
    if (file.type.startsWith('image/') || /\.(png|jpe?g|svg)$/i.test(file.name)) {
      referenceCanvases.dropFilesOnViewport([file]);
      return;
    }
    void open(file);
  };
  const handleViewportDropFiles = (files: readonly File[]) => {
    const cadFile = files.find(file => isCadOpenableFile(file.name));
    if (cadFile) {
      setQuickstartDismissed(true);
      void open(cadFile);
      return;
    }
    referenceCanvases.dropFilesOnViewport(files);
  };
  const activeSurfacedParams = surfacedParams.filter(name => name in doc.parameters);
  const handleQuickParameterChange = (name: string, value: number) => {
    if (doc.parameters[name] === value) return;
    parameterActions.submit({
      parameters: withParameters(doc, { [name]: value }).parameters,
      nodes: doc.nodes,
      configurations: doc.configurations,
    });
  };
  const restoredTabActiveRef = useRef<{ readonly doc: StudioDoc; readonly cmd: Active['cmd'] } | null>(null);
  useEffect(() => {
    const pending = restoredTabActiveRef.current;
    if (!pending) return;
    if (doc !== pending.doc || !fresh) return;
    restoredTabActiveRef.current = null;
    const cur = activeStore.get();
    if (!cur || cur.cmd !== pending.cmd) return;
    if (cur.ctx.doc === commandDoc && cur.ctx.bodies === bodies) return;
    setActive({
      ...cur,
      ctx: {
        ...cur.ctx,
        doc: commandDoc,
        bodies,
      },
      preview: 'busy',
    });
  }, [activeStore, bodies, commandDoc, doc, fresh, setActive]);

  const switchDocumentTabSlot = useCallback((
    transition: DocumentTabDocTransition,
    outgoingMetaSaver: (
      dirty: boolean,
      binding: ReturnType<typeof project.documentBinding>,
      undoStack: readonly (typeof undo)[number][],
      redoStack: readonly (typeof redo)[number][],
      savedActive: Active | null,
      savedSelection: Selection | null,
      savedActiveDoc?: StudioDoc | null,
    ) => void,
    incomingMetaReader: () => {
      readonly dirty: boolean;
      readonly projectBinding: ReturnType<typeof project.documentBinding>;
      readonly undoStack?: readonly (typeof undo)[number][];
      readonly redoStack?: readonly (typeof redo)[number][];
      readonly savedActive?: Active | null;
      readonly savedActiveDoc?: StudioDoc | null;
      readonly savedSelection?: Selection | null;
    },
  ) => {
    if (!transition.changed || !transition.nextDoc) return true;
    const prevDoc = docNow.current;
    const prevBinding = project.documentBinding();
    const prevDirty = dirtyNow.current;
    const prevUndo = undoStackNowRef.current;
    const prevRedo = redoStackNowRef.current;
    const prevActive = activeStore.get();
    const prevSavedSelection = prevActive ? prevActive.ctx.selection : null;
    const incoming = incomingMetaReader();
    undoFor.current = null;
    restoredTabActiveRef.current = null;
    // Issue #1187 / #1366: Atomically clear stale tab-scoped selection, active command, measure,
    // BOM, and assembly draft/selection/solve-seed state before replacing the document so no
    // component indexes stale body ordinals or edits same-named mates in the incoming tab.
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setDirectSel([]);
    setInstanceSel([]);
    setPick(null);
    setMeasure(null);
    setActive(null);
    setBomOpen(false);
    hoverBodyStore?.set(null);
    const { discardedDraft } = assembly.resetSession();
    project.restoreDocument(incoming.projectBinding);
    if (!replaceDoc(transition.nextDoc, 'in-place')) {
      project.restoreDocument(prevBinding);
      return false;
    }
    undoFor.current = null;
    // Ensure workOwnership never retains a cross-tab reservation pointing back at the previous tab's doc (#1335).
    workOwnership.current = invalidateWork(workOwnership.current);
    outgoingMetaSaver(prevDirty, prevBinding, prevUndo, prevRedo, prevActive, prevSavedSelection, prevDoc);
    setDirty(incoming.dirty);
    setUndo([...(incoming.undoStack ?? [])]);
    setRedo([...(incoming.redoStack ?? [])]);
    // #1479 / #1521: Restore in-progress command draft state when returning to a tab whose doc matches
    // the saved tab doc (`savedActiveDoc` handles `ctx.doc === evaluated !== docNow.current`).
    const restoredActive = incoming.savedActive
      && (incoming.savedActiveDoc === transition.nextDoc || incoming.savedActive.ctx.doc === transition.nextDoc)
      ? incoming.savedActive
      : null;
    if (restoredActive) {
      restoredTabActiveRef.current = { doc: transition.nextDoc, cmd: restoredActive.cmd };
      setSelection(incoming.savedSelection ?? restoredActive.ctx.selection);
      setActive({ ...restoredActive, preview: 'busy' });
    }
    if (discardedDraft) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'assemble.toast.draftDiscardedTitle'),
        hint: studioT(locale, 'assemble.toast.draftDiscardedHint'),
        detail: '',
      });
    }
    return true;
  }, [activeStore, assembly, dirtyNow, docNow, project, replaceDoc, setActive, setToast]);

  const commitFromLabs = useCallback((next: StudioDoc, reset = false): boolean => {
    if (!reset) return commit(next);
    const existingOrigin = labsDemoOriginNow.current;
    const capturedOrigin = existingOrigin ?? {
      fileName: fileNameNow.current,
      doc: docNow.current,
      dirty: dirtyNow.current,
      projectBinding: project.documentBinding(),
      undo: undoStackNowRef.current,
      redo: redoStackNowRef.current,
      activeSlotTitleOverride,
    };
    undoFor.current = null;
    project.detach();
    if (!replaceDoc(next, 'in-place')) {
      if (!existingOrigin) {
        project.restoreDocument(capturedOrigin.projectBinding);
      }
      return false;
    }
    undoFor.current = null;
    setLabsDemoOrigin(capturedOrigin);
    setActiveSlotTitleOverride(null);
    setFileName('Labs Demo');
    setDirty(false);
    setUndo([]);
    setRedo([]);
    return true;
  }, [activeSlotTitleOverride, commit, dirtyNow, docNow, fileNameNow, project, replaceDoc]);

  const restoreFromLabsDemo = useCallback((): boolean => {
    const origin = labsDemoOriginNow.current;
    if (!origin) return false;
    undoFor.current = null;
    project.restoreDocument(origin.projectBinding);
    if (!replaceDoc(origin.doc, 'in-place')) return false;
    undoFor.current = null;
    setLabsDemoOrigin(null);
    setFileName(origin.fileName);
    setActiveSlotTitleOverride(origin.activeSlotTitleOverride);
    setDirty(origin.dirty);
    setUndo([...origin.undo]);
    setRedo([...origin.redo]);
    viewport.current?.fit();
    return true;
  }, [project, replaceDoc]);

  const recoveryActions = createStudioRecoveryActions({
    offer: recovery, pending: recoveryRequest, owner: { onOpenIntent: beginOpenIntent, currentOpenScope, isOpenCurrent },
    blocked: sessionBlocked, replace: (next, restoredOffer) => {
      if (!(replaceDoc(next, 'project') && docNow.current === next)) return false;
      setFileName(restoredOffer.fileName);
      tabSessionBridgeRef.current?.restoreFromRecovery(restoredOffer);
      // #658: Crash-recovery restore must never leave the boot starter doc (Bracket-01) on the Undo stack.
      setUndo([]);
      setRedo([]);
      return true;
    },
    dirtyDocument: () => (dirtyNow.current ? docNow.current : null), dismiss: dismissRecovery,
    setFileName, fit: () => viewport.current?.fit(), notice: setToast,
  });

  const replaceDocRef = useRef(replaceDoc);
  replaceDocRef.current = replaceDoc;
  const dismissRecoveryRef = useRef(dismissRecovery);
  dismissRecoveryRef.current = dismissRecovery;
  const seamlessReloadHandledRef = useRef(false);
  useEffect(() => {
    if (seamlessReloadHandledRef.current || embedConfig.embed) return;
    const handoff = peekSeamlessReloadHandoff();
    if (!handoff) {
      seamlessReloadHandledRef.current = true;
      return;
    }
    if (!(replaceDocRef.current(handoff.doc, 'project') && docNow.current === handoff.doc)) {
      return;
    }
    seamlessReloadHandledRef.current = true;
    clearSeamlessReloadHandoff();
    const restoredUndo = [...(handoff.undoStack ?? [])];
    const restoredRedo = [...(handoff.redoStack ?? [])];
    setFileName(handoff.fileName);
    setDirty(handoff.dirty);
    setWorkspace(handoff.workspace);
    tabSessionBridgeRef.current?.restoreFromRecovery(handoff, {
      preserveWorkspace: true,
      undoStack: restoredUndo,
      redoStack: restoredRedo,
    });
    setUndo(restoredUndo);
    setRedo(restoredRedo);
    settleRecovery();
    dismissRecoveryRef.current();
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'sessionToast.seamlessReloadTitle'),
      hint: studioT(locale, 'sessionToast.seamlessReloadHint', { name: handoff.fileName }),
      detail: '',
    });
    void loadRecoveryBlobs(handoff.doc).catch(() => []);
  }, [embedConfig.embed, docNow, setFileName, setDirty, setWorkspace, setUndo, setRedo, setToast]);
  const canExportIges = !!doc.direct?.objects.some(object => !object.hidden);
  const exportIges = async () => {
    try {
      const { iges, report } = (await loadDirect()).directIGESReport(doc.direct!, fileName);
      downloadBytes(new TextEncoder().encode(iges), `${fileName}.igs`, 'model/iges');
      const curves = report.objects.filter(object => object.entity === 126).length;
      const surfaces = report.objects.filter(object => object.entity === 128).length;
      const truncated = report.objects.filter(object => object.directoryLabel !== object.id).length;
      const hints = [
        `${curves} curve${curves === 1 ? '' : 's'} (126) and ${surfaces} surface${surfaces === 1 ? '' : 's'} (128) in ${report.lengthUnit} (embedded in IGES 5.3).`,
        `Scope: ${report.geometryLossScope}.`,
        truncated ? `${truncated} object ID${truncated === 1 ? '' : 's'} truncated to 8-character IGES directory labels.` : null,
        `Unsupported / omitted: ${report.unsupported.join(', ')}, feature history and B-rep solids.`,
      ];
      const locale = loadStudioLocale();
      setToast({
        title: report.objects.length === 1
          ? studioT(locale, 'sessionToast.igesWrittenOne')
          : studioT(locale, 'sessionToast.igesWrittenMany', { count: report.objects.length }),
        hint: hints.filter(Boolean).join(' '),
        detail: '',
      });
    }
    catch (e) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.igesFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' }); }
  };
  const routeAvailable = !!doc.routeBundles?.length || (doc.direct?.objects.filter(object => {
    try { return !!D && D.geometryOf(doc.direct!, object).kind === 'curve'; } catch { return false; }
  }).length ?? 0) >= 2;
  const browserSummaryOpen = openIntent.current;
  const browserSummaryReady = fresh && !busy && !workerFailure && marker === null && shownDoc === doc
    && !inPlace && !doc.instances?.length && !doc.direct && !sketch && !active && !section && !chatRunning
    && !previewBodies && !workingComparison && !ghost && !project.opening();
  const browserProposalIdle = () => openIntent.current === browserSummaryOpen && ownsEvaluatedSource() &&
    !project.opening() && !inPlaceNow.current && !shownVariant.current && !nodeEditorDraft.current &&
    !activeStore.get() && !sectionRef.current && !parameterEditNow.current && !cageEdRef.current?.session &&
    !workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current);

  const openSkeletonEditor = useCallback((index: number) => {
    workspaceModeExit.switchWhenReady(() => {
      cancel();
      skel.begin(index);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setInstanceSel([]);
      setDirectSel([]);
      setSkeletonSel([]);
      setEditNode(null);
    });
  }, [workspaceModeExit, cancel, skel, setSelection, setInstanceSel, setDirectSel, setSkeletonSel, setEditNode]);

  const [editingModelDim, setEditingModelDim] = useState<{ sketchIndex: number; key: string; error?: string | null } | null>(null);
  const modelDims = useMemo(() => {
    if (sketch || active || pendingSketchLaunch || drawing || rendering || (printEnabled && !printReason) || (camEnabled && !camReason)
      || cageInputActive || section || measure || skel.tool || modelUnavailable || variants.showing || inPlace) {
      return [] as ModelSketchDimCallout[];
    }
    return extractModelSketchDimensions(shownDoc, bodies, selection, editNode, marker, evaluated.nodes);
  }, [sketch, active, pendingSketchLaunch, drawing, rendering, printEnabled, printReason, camEnabled, camReason, cageInputActive, section, measure, skel.tool, modelUnavailable, variants.showing, inPlace, shownDoc, bodies, selection, editNode, marker, evaluated.nodes]);
  useEffect(() => {
    if (!editingModelDim) return;
    if (!modelDims.some(d => d.sketchIndex === editingModelDim.sketchIndex && d.key === editingModelDim.key)) {
      setEditingModelDim(null);
    }
  }, [editingModelDim, modelDims]);
  const openModelDim = useCallback((callout: ModelSketchDimCallout) => {
    setEditingModelDim({ sketchIndex: callout.sketchIndex, key: callout.key, error: null });
  }, []);
  const cancelModelDim = useCallback(() => {
    setEditingModelDim(null);
  }, []);
  const commitModelDim = useCallback((
    callout: ModelSketchDimCallout,
    raw: string,
    promotions?: readonly StagedDimensionPromotion[],
  ) => {
    const res = applyModelSketchDimensionEdit({
      doc,
      bodies,
      sketchIndex: callout.sketchIndex,
      dimKey: callout.key,
      rawInput: raw,
      extraParameters: effectiveParameters,
      promotions,
    });
    if (!res.ok) {
      setEditingModelDim({ sketchIndex: callout.sketchIndex, key: callout.key, error: res.error });
      return false;
    }
    commit(res.doc);
    setEditingModelDim(null);
    return true;
  }, [doc, bodies, effectiveParameters, commit]);

  const [pcbStepManifestState, setPcbStepManifestState] = useState<{ gen: number; manifest: PcbStepManifest | null }>({
    gen: docGeneration,
    manifest: null,
  });
  const [pcbFitSpecState, setPcbFitSpecState] = useState<{ gen: number; spec: PcbEnclosureFitSpec | null }>({
    gen: docGeneration,
    spec: null,
  });
  const [pcbFitOverlayEnabled, setPcbFitOverlayEnabled] = useState(true);
  const pcbStepManifest = doc.pcbFitBinding ? doc.pcbFitBinding.manifest : pcbStepManifestState.gen === docGeneration ? pcbStepManifestState.manifest : null;
  const pcbFitSpec = pcbFitSpecState.gen === docGeneration ? pcbFitSpecState.spec : null;
  const setPcbStepManifest = useCallback(
    (manifest: PcbStepManifest | null) => {
      if (docNow.current !== doc) throw new Error('The board changed while reading its manifest. Select the file again.');
      const binding = doc.pcbFitBinding;
      if (!binding) {
        setPcbStepManifestState({ gen: docGeneration, manifest });
        return;
      }
      const error = manifest && pcbPopulationManifestProblem(manifest, binding.revision, binding.boardProduct, binding.previousManifestId);
      if (error) throw new Error(error);
      if (!commit({ ...doc, pcbFitBinding: { ...binding, manifest } }, false, true, true)) {
        throw new Error('The current board cannot be edited.');
      }
    },
    [doc, docNow, docGeneration, commit],
  );
  const setPcbFitSpec = useCallback(
    (spec: PcbEnclosureFitSpec | null) => setPcbFitSpecState({ gen: docGeneration, spec }),
    [docGeneration],
  );
  const pcbRevision = usePcbRevisionController({
    doc,
    docGeneration,
    bodies,
    instanceBodies,
    placedBusy,
    manifest: pcbStepManifest,
    fitSpec: pcbFitSpec,
    engine,
    commit,
    onNotice: setToast,
  });

  const hud = null as ReactNode; // Constructed in App.tsx shell and passed into overlays/dock.

  const handleStepCameraInteract = useCallback(() => {
    cancelOpenFit();
    onStepCameraInteract();
  }, [cancelOpenFit, onStepCameraInteract]);
  const spacePanProps = useMemo(() => ({ heldRef: spaceHeldRef, usedRef: spaceUsedRef }), []);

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
    canChangeDocument, pushUndo, setDoc, replaceDoc, commit, commitRender, commitPrintPreview, commitPrintDirection,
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
    labsDemoOrigin, commitFromLabs, restoreFromLabsDemo,
    activeSlotTitleOverride, setActiveSlotTitleOverride, effectiveTopBarFileName,
    startInPlace, finishInPlaceSession, cancelInPlaceSession,
    flatPattern, loadBendTable, setFlatView, unfoldedSheetKeys, toggleSheetUnfold3D,
    variants, rebuildStore, parameterActions, drivenState, promotedVariables, effectiveParameters, highlightedUsage, highlightedReaders, selectParameterUsage, selectAllParameterUsages, submitDriven,
    assembly, instanceBodies, sceneInstanceBodies, placedBusy, bearingEditor, instanceEdit, setInstanceEdit, cutEditor, deleteCut, patternEdit,
    insertPart, pickInstanceRow, editInstanceRow, stepsShown, openSteps, stepsPanel, stepsDisp, stepConnVisuals, onStepCameraInteract: handleStepCameraInteract,
    nestedPartPanel, faceDiagnosis, groupMoveBlocked, instDrag, instancePreview, coupledInstanceTransforms: effectiveCoupledTransforms, cpuInstanceSection, instGizmo,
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
    simulationMode, setSimulationMode, simulationOutcome, simulationOverlayEnabled, setSimulationOverlayEnabled,
    feaDeformScale, setFeaDeformScale, feaCustomLegendRange, setFeaCustomLegendRange, feaProbePoint, setFeaProbePoint,
    dynamicsTransforms, setDynamicsTransforms,
    digitalTwinSession, twinReplayIndex, setTwinReplayIndex,
    commitSimulationStudy, runSimulationSolve, clearSimulationResults,
    section, sectionViews, setSection, sectionHatchOn, setSectionHatchOn, sectionBox, sectionFacePick, setSectionFacePick,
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
