import { memo, Profiler, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { bodyName, commands, lookOf, withLook } from '@barocss/cad-model/app';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { constructionPlaneIndices } from '@barocss/cad-model/engine';
import { buildExtrudeFromPlanarSkeletonLoop } from '../../skeleton/skeletonPlanarLoop';
import { useStoreValue, type ValueStore } from '../../state/valueStore';
import type { HiddenCursorHit } from '../../viewport/hiddenUnderCursor';
import { refOf, selectedBodies } from '@barocss/cad-model/app';
import { featureLabel } from '@barocss/cad-model/doc';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import type { SmartDirectHandleSpec, SmartEdgePrimaryMode, SmartFacePrimaryMode } from '../../viewport/smartDirectManipulator';
import { onBlockRender } from '../../devRenders';
import { ContextualActionChips } from '../../ui/ContextualActionChips';
import { ViewportStatusBar } from '../../ui/ViewportStatusBar';
const ContextMenu = lazy(() => import('../../ui/ContextMenu').then(m => ({ default: m.ContextMenu })));
import { switchTool } from '../sketchControls';
import { FeatureHistoryBar } from '../../ui/FeatureHistoryBar';
const FloatingProposalBar = lazy(() => import('../../ui/FloatingProposalBar').then(m => ({ default: m.FloatingProposalBar })));
import { InPlaceEditStatus } from '../../ui/InPlaceEditStatus';
import { summarizeEditDiffOverlay } from '../editChangeDiffHelpers';
import { Icon, Kbd } from '../../ui/atoms';
import { describeActiveGestureTrigger } from '../../viewport/mouseGestureRing';
import { presetDefinitionOf } from '../../viewport/navigationPreferences';
import { createRepeatLastCommandEntry, formatShortcutKbd } from '../repeatCommand';
import {
  createFluentSelectorPaletteCommands,
  createSelectionFilterPaletteCommands,
  isFluentSelectorCommandId,
  resolveFluentTopologySelection,
  selectionFilterForCommandId,
} from '../fluentTopologySelectors';
import { StudioNoticeStack } from '../../ui/StudioNoticeStack';
import { ViewportNoticeSlot } from '../../ui/ViewportNoticeSlot';
import { convertMeshBodyToEditableBrepDoc, isMeshFacetedBody } from '../../ui/meshToBrepFlowModel';
import { PluginReadOnlyBanner } from '../../ui/PluginReadOnlyBanner';
const Timeline = lazy(() => import('../../ui/Timeline').then(m => ({ default: m.Timeline })));
import { PlaybackMetricOverlayHudLive } from '../../ui/PlaybackMetricOverlayHud';
import { ViewDisplayControls } from '../../ui/ViewDisplayControls';
import { readDrawing } from '@barocss/cad-model/drawing';
import { ADD_ASSEMBLY_MATE_COMMAND, emptySel, OPEN_VERIFICATION_LABS_COMMAND, PALETTE_EXTRA, TOGGLE_DOC_UNITS_COMMAND, TOGGLE_SECTION_VIEW_COMMAND } from '../studioConstants';
import { middlePlane } from '../../viewport/sectionView';
import { shouldShow3dStageChrome, shouldShowContextualActionChips } from '../workspaceIa';
import { resolveSKeyContextMode, shouldToggleSKeyShortcutBar, type SKeyActionItem } from '../sKeyShortcutBar';
import {
  createDisplayState,
  createNamedSelectionSet,
  deleteDisplayState,
  deleteNamedSelectionSet,
  loadDisplayStates,
  loadSelectionSets,
  saveDisplayStates,
  saveSelectionSets,
  type DisplayStatePreset,
  type DisplayStateRenderMode,
  type NamedSelectionSet,
} from '../selectionSetsAndDisplayStates';
import {
  evaluateGuidedTutorialProgress,
  saveGuidedTutorialDismissed,
  type GuidedTutorialStepId,
} from '../guidedTutorial';
import {
  addDocumentTab,
  deleteDocumentTab,
  duplicateDocumentTab,
  loadDocumentTabs,
  renameDocumentTab,
  reorderDocumentTab,
  saveDocumentTabs,
  selectDocumentTab,
  type DocumentTab,
  type DocumentTabKind,
  type DocumentTabWorkspaceState,
} from '../documentTabs';
import {
  createDocumentTabDocStore,
  documentSlotForTab,
  isDocOwningTabKind,
  resolveTabSlotSaveIdentity,
  ROOT_DOC_SLOT_ID,
  type DocumentTabDocStore,
  type DocumentTabDocTransition,
} from '../documentTabDocs';
import {
  loadStudioLocale,
  saveStudioLocale,
  subscribeStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../../i18n/studioI18n';
import {
  addPinReply,
  createSpatialReviewPin,
  deleteSpatialReviewPin,
  parseCollabRoomFromUrl,
  setPinStatus,
  type CollabAccessMode,
  type CollaboratorCameraState,
  type RoomCollaborator,
  type SpatialReviewPin,
} from '../../collab/spatialReviewPins';
import type { DisplayMode } from '../../viewport/viewportSceneShared';
import type { StudioSessionController } from './useStudioSessionController';

import { SilentLazyBoundary, lazyNamed } from '../resilientLazy';
import { Button } from '@/components/ui/button';
const DrawingWorkspace = lazy(() => import('../../ui/DrawingWorkspace').then(m => ({ default: m.DrawingWorkspace })));
const CutListModal = lazy(() => import('../../ui/CutListDialog').then(m => ({ default: m.CutListModal })));
const DeleteDependentsDialog = lazy(() => import('../../ui/DeleteDependentsDialog').then(m => ({ default: m.DeleteDependentsDialog })));
const FeatureDependencyInspector = lazy(() => import('../../ui/FeatureDependencyInspector').then(m => ({ default: m.FeatureDependencyInspector })));
const FeatureHistoryMenu = lazy(() => import('../../ui/FeatureHistoryMenu').then(m => ({ default: m.FeatureHistoryMenu })));
const loadFlatPatternDialog = () => import('../../ui/FlatPatternDialog');
const FlatPatternDialog = lazyNamed(loadFlatPatternDialog, 'FlatPatternDialog');
const MeshFileDialogs = lazy(() => import('../../files/MeshFileDialogs').then(m => ({ default: m.MeshFileDialogs })));
const DxfImportDialog = lazy(() => import('../../files/DxfImportDialog').then(m => ({ default: m.DxfImportDialog })));
const ModelExportDialogs = lazy(() => import('../../files/ModelExportDialogs').then(m => ({ default: m.ModelExportDialogs })));
const NavigationPreferencesDialog = lazy(() => import('../../ui/NavigationPreferencesDialog').then(m => ({ default: m.NavigationPreferencesDialog })));
const Palette = lazy(() => import('../../ui/Palette').then(m => ({ default: m.Palette })));
const QuickstartOverlay = lazy(() => import('../../ui/QuickstartOverlay').then(m => ({ default: m.QuickstartOverlay })));
const RenderCompareOverlay = lazy(() => import('../../ui/RenderCompareOverlay').then(m => ({ default: m.RenderCompareOverlay })));
const RenderShotsStrip = lazy(() => import('../../ui/RenderShotsStrip').then(m => ({ default: m.RenderShotsStrip })));
const SelectOtherMenu = lazy(() => import('../../ui/SelectOtherMenu').then(m => ({ default: m.SelectOtherMenu })));
const SpatialPinPrompt = lazy(() => import('../../ui/SpatialPinPrompt').then(m => ({ default: m.SpatialPinPrompt })));
const ViewContextMenu = lazy(() => import('../../ui/ViewContextMenu').then(m => ({ default: m.ViewContextMenu })));
const SKeyShortcutBar = lazy(() => import('../../ui/SKeyShortcutBar').then(m => ({ default: m.SKeyShortcutBar })));
const GuidedTutorialOverlay = lazy(() => import('../../ui/GuidedTutorialOverlay').then(m => ({ default: m.GuidedTutorialOverlay })));
const DocumentTabStrip = lazy(() => import('../../ui/DocumentTabStrip').then(m => ({ default: m.DocumentTabStrip })));
const CollabRoomBar = lazy(() => import('../../ui/CollabRoomBar').then(m => ({ default: m.CollabRoomBar })));
import { SkeletonFloatingDock } from '../../ui/SkeletonFloatingDock';
const TnpReviewPopover = lazy(() => import('../../ui/TnpReviewPopover').then(m => ({ default: m.TnpReviewPopover })));
const ModelessQuickDrawBar = lazy(() => import('../../ui/ModelessQuickDrawBar').then(m => ({ default: m.ModelessQuickDrawBar })));
import { SketchPlanePickerOverlay } from '../../ui/SketchPlanePickerOverlay';
import { ShortcutHelp } from '../../ui/ShortcutHelp';
import {
  DEFAULT_TARGET_CLEARANCE_MM,
  evaluateReferenceClearance,
  listLockedGhostReferences,
  unpinGhostReference,
} from '../../assembly/ghostReferenceWorkflow';
const GhostReferenceClearanceCard = lazy(() =>
  import('../../ui/GhostReferenceClearanceCard').then(m => ({ default: m.GhostReferenceClearanceCard })),
);

const PeekHiddenBanner = memo(function PeekHiddenBanner({
  store,
  active,
  doc,
  bodies,
}: {
  store: ValueStore<HiddenCursorHit | null>;
  active: boolean;
  doc: StudioDoc;
  bodies: StudioSessionController['bodies'];
}) {
  const peekHit = useStoreValue(store);
  if (!peekHit && !active) return null;
  const targetName = peekHit
    ? (peekHit.kind === 'body'
        ? (bodies[peekHit.bodyIndex] ? bodyName(doc, bodies[peekHit.bodyIndex]) : peekHit.bodyKey)
        : (peekHit.name ?? doc.instances?.find(it => it.id === peekHit.instanceId)?.name ?? peekHit.bodyKey))
    : null;
  return (
    <div
      className="peek-banner"
      role="status"
      data-peek-hidden={peekHit ? peekHit.state : 'idle'}
      aria-label={peekHit ? 'Peek hidden target' : 'Peek hidden mode'}
    >
      {peekHit ? `Peek (${peekHit.state}): ${targetName} — Click or Alt+H to restore` : 'Peek hidden active — hover a hidden or ghost body'}
    </div>
  );
});

export function StudioStageOverlays({
  c,
  variantExplorerOpen = false,
  onOpenAgentMcpSetup,
  onOpenVerificationLabs,
  onOpenPlugins,
  reviewPins,
  onChangeReviewPins,
  onJumpToPinCamera,
}: {
  c: StudioSessionController & { hudInInspector?: boolean };
  variantExplorerOpen?: boolean;
  onOpenAgentMcpSetup?: () => void;
  onOpenVerificationLabs?: () => void;
  onOpenPlugins?: () => void;
  reviewPins: readonly SpatialReviewPin[];
  onChangeReviewPins: (updater: (prev: SpatialReviewPin[]) => SpatialReviewPin[]) => void;
  onJumpToPinCamera: (camera: CollaboratorCameraState) => void;
}) {
  const t = useStudioT();
  const {
    doc, evaluated, bodies, shownBodies, fresh, busy, slow, modelUnavailable, workerFailure,
    meshAssembly, viewportInstances, sceneInstanceBodies, placedBusy,
    workerSession, marker, setMarker, keepLaterOnRollback, setKeepLaterOnRollback, docGeneration, fileName, variants, engine,
    drawing, rendering, sketch, setSketch, activeStore, selection, setSelection,
    instanceSel, setInstanceSel, setDirectSel, setEditNode, setMeasure, setToast, clearOwnedNotice,
    commit, commitDrawing, commitRender,
    referencePreview, clearReferencePreview, receiveReferenceLabels,
    hud, render, renderGeometryReady, renderShots, time, setTime, playing, setPlaying, play, videoBusy,
    renderTimeScale, setRenderTimeScale, includeRenderTimeScaleOverlay, setIncludeRenderTimeScaleOverlay,
    assemblyTimeline, commitAssemblyTimeline,
    playbackMetricBindings, setPlaybackMetricBindings, playbackMetricMeasurements, playbackMetricSources, effectiveParameters,
    exportRenderVideo, viewport, historyLayout, editNode, highlightedReaders, innerSteps, freeSketches, setRowHover,
    pickProfile, openFromHistory, setHistoryMenu, openHistoryFeature, workspaceModeExit,
    inPlace, askDiscard, setAskDiscard, startInPlace, finishInPlaceSession, cancelInPlaceSession,
    stage, stageProgress, evalProgress, stopStage, cancelWork, ortho, lastMs, cursorSink,
    inspection, viewDisplay, clearAnalysisOverlayForDisplayMode, isolatedInstances, setIsolatedInstances, isolationReason,
    isolationSelection, isolatedBodyKeys, setIsolatedBodyKeys, isolationBodySelection,
    isolationContextMode, setIsolationContextMode, peekHiddenActive, peekHitStore,
    togglePeekHidden, toggleIsolateSelection, restoreHiddenUnderCursor,
    modelWheelZoom, quickMeasurement, sketchSession, ao, setAo, theme, setTheme,
    printing, viewBackend, section, setSection, sectionHatchOn, setSectionHatchOn,
    sectionBox, sectionFacePick, setSectionFacePick, sketchSection, cameraEye,
    sectionExclusionControls, sectionVertex, analysis, setAnalysis, mapKind, setMapKind,
    mapLegend, mapUnavailableReason, mapNote, mapScope, mapHoverStore, setMapHover, mouldResult, mouldSpread, setMouldSpread,
    pickFilter, setPickFilter, cyclePickFilter, dragSelectMode, setDragSelectMode, sharpEdgeAngle, setSharpEdgeAngle,
    snapStep, cycleSnapStep, contactStop, robotMotion,
    palette, setPalette, ctx, start, help, setHelp,
    navigationPreferences, mouseGesturePreferences, repeatShortcutPref, keymapPreferences,
    navPrefsOpen, setNavPrefsOpen, navPrefsTab, openPreferencesDialog, spacePanActive,
    lastRepeatableTarget, repeatLastCommand, repeatFeedback,
    historyMenu, readFeatureTransitionDraft, exportSketchDxf, explodeTextNode, cancel, skel,
    toggleSuppress, reorder, deleteNode, removeHistory,
    placedMeasureContext, liveMeasurement, placedMeasureContextReady, nativeVertexReady,
    shownDoc, previewMode, measure, ownsEvaluatedSource, menu, setMenu, deleteSelection, applyPrintFaceSelection,
    selectOther, setSelectOther, setSelectOtherHover, openSelectOther, pickSelectOtherCandidate,
    cutListView, setCutListView, material, flatPattern, meshImport, modelExports,
    recovery, recoveryActions, toast, cascade, setCascade, deleteCascade, meshAsk, repairAsk, dxfAsk, setDxfAsk, confirmDxfImport,
    stepAsk, stlAsk,
    active, chatRunning, previewBodies, chatAndHealth, aiRuntime,
    showDeveloperLabs, setShowDeveloperLabs,
    quickstartHiddenOnStartup, setQuickstartHiddenOnStartup,
    showQuickstart, setQuickstartDismissed, handleQuickstartPrompt, handleQuickstartCard,
    handleQuickstartDrop,
    proposals, massReady, placedPreviewEnabled, proposalReviewRecovery, editChangeDiff, compareOverlay,
    spatialPinPrompt, attachSelectionToAi, workspace, activeDomainPacks, activateDomainPack,
    requestSketchWorkspace, smartEdgeMode, setSmartEdgeMode, smartFaceMode, setSmartFaceMode, smartDirectSpecs,
  } = c;
  const readGpuDrivenStats = useCallback(
    () => viewport.current?.meshAssemblyGpuDrivenStats?.() ?? null,
    [viewport],
  );

  const [shotsStripCollapsed, setShotsStripCollapsed] = useState(false);
  const [ghostTargetClearanceMm, setGhostTargetClearanceMm] = useState(DEFAULT_TARGET_CLEARANCE_MM);
  const lockedGhostReferences = useMemo(() => listLockedGhostReferences(doc), [doc]);
  const ghostReferenceClearance = useMemo(() => {
    if (lockedGhostReferences.length === 0) return null;
    const refBodies = lockedGhostReferences.flatMap(ref => sceneInstanceBodies.get(ref.id)?.bodies ?? []);
    return evaluateReferenceClearance(bodies, refBodies, ghostTargetClearanceMm);
  }, [bodies, ghostTargetClearanceMm, lockedGhostReferences, sceneInstanceBodies]);
  const [shotsStripBottom, setShotsStripBottom] = useState(156);
  const [dependencyNode, setDependencyNode] = useState<number | null>(null);
  const [dependencyHoverNode, setDependencyHoverNode] = useState<number | null>(null);
  const [sKeyBarOpen, setSKeyBarOpen] = useState(false);
  const [sKeyCursor, setSKeyCursor] = useState({ x: 360, y: 240 });
  const pointerPosRef = useRef({ x: 360, y: 240 });
  const [lastSmartDirectSpecs, setLastSmartDirectSpecs] = useState<readonly SmartDirectHandleSpec[]>([]);
  useEffect(() => {
    if (smartDirectSpecs.length > 0) setLastSmartDirectSpecs(smartDirectSpecs);
    else if (!active) setLastSmartDirectSpecs([]);
  }, [smartDirectSpecs, active]);
  const docStorageKey = fileName || 'untitled';
  const [selectionSets, setSelectionSets] = useState<NamedSelectionSet[]>(() => loadSelectionSets(docStorageKey));
  const [displayStates, setDisplayStates] = useState<DisplayStatePreset[]>(() => loadDisplayStates(docStorageKey));
  const [activeDisplayStateId, setActiveDisplayStateId] = useState<string | null>(null);

  useEffect(() => {
    setSelectionSets(loadSelectionSets(docStorageKey));
    setDisplayStates(loadDisplayStates(docStorageKey));
    setActiveDisplayStateId(null);
  }, [docStorageKey]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      pointerPosRef.current = { x: event.clientX, y: event.clientY };
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!shouldToggleSKeyShortcutBar(event, { help, palette, drawing, rendering })) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSKeyCursor({ ...pointerPosRef.current });
      setSKeyBarOpen((open) => !open);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [drawing, help, palette, rendering]);

  const sKeyContextMode = useMemo(
    () => resolveSKeyContextMode({
      sketching: Boolean(sketch),
      faceCount: selection.faces.length,
      edgeCount: selection.edges.length,
      bodyCount: selection.bodies.length,
      instanceCount: instanceSel.length,
    }),
    [instanceSel.length, selection.bodies.length, selection.edges.length, selection.faces.length, sketch],
  );

  const hasAnySelection = selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || instanceSel.length > 0;

  const handleRunSKeyAction = useCallback((action: SKeyActionItem) => {
    if (action.sketchTool && sketch) {
      setSketch((current) => (current ? switchTool(current, action.sketchTool!) : current));
      return;
    }
    if (action.commandId === 'finish-sketch' && sketch) {
      sketchSession.finishSketch();
      return;
    }
    if ((action.commandId === 'sketch-offset' || action.commandId === 'sketch-mirror') && sketch && typeof window !== 'undefined') {
      const key = action.commandId === 'sketch-offset' ? 'o' : 'm';
      const code = action.commandId === 'sketch-offset' ? 'KeyO' : 'KeyM';
      window.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
      return;
    }
    if (action.commandId === 'isolate') {
      toggleIsolateSelection();
      return;
    }
    if (action.commandId === 'section') {
      if (section) {
        setSectionFacePick(null);
        setSection(null);
      } else {
        const plane = middlePlane('y', sectionBox);
        if (plane) {
          setSelection(emptySel);
          setSectionFacePick(null);
          setSection({ mode: 'plane', planes: [plane] });
        }
      }
      return;
    }
    if (action.commandId === 'mate') {
      c.setWorkspace('Assemble');
      if ((doc.instances?.length ?? 0) > 0) {
        c.assembly.start();
      } else {
        c.activateDomainPack('robotics');
      }
      return;
    }
    if (action.commandId === 'explode') {
      const currentFactor = robotMotion.explodeStore.get();
      robotMotion.explodeStore.set(currentFactor > 0.01 ? 0 : 0.45);
      return;
    }
    if (action.commandId === 'interference') {
      const cmd = commands.find((item) => item.id === 'interference');
      if (cmd) {
        start(cmd);
      } else {
        c.interference.checkSelection();
      }
      return;
    }
    if (action.commandId) {
      const cmd = commands.find((item) => item.id === action.commandId);
      if (cmd) start(cmd);
    }
  }, [c, doc.instances?.length, robotMotion.explodeStore, section, sectionBox, setSection, setSectionFacePick, setSelection, setSketch, sketch, sketchSession, start, toggleIsolateSelection]);

  const handleSaveSelectionSet = useCallback((name: string) => {
    const nextSet = createNamedSelectionSet(name, {
      faces: selection.faces.map((f) => ({ body: f.body, face: f.face })),
      edges: selection.edges.map((e) => ({ body: e.body, edge: e.edge })),
      bodies: [...selection.bodies],
      instances: [...instanceSel],
    });
    setSelectionSets((prev) => {
      const next = [nextSet, ...prev];
      saveSelectionSets(docStorageKey, next);
      return next;
    });
  }, [docStorageKey, instanceSel, selection.bodies, selection.edges, selection.faces]);

  const handleRecallSelectionSet = useCallback((set: NamedSelectionSet) => {
    setSelection({
      ...emptySel,
      faces: set.faces.map((f) => ({ body: f.body, face: f.face })) as typeof selection.faces,
      edges: set.edges.map((e) => ({ body: e.body, edge: e.edge })) as typeof selection.edges,
      bodies: [...set.bodies],
    });
    setInstanceSel([...set.instances]);
  }, [setInstanceSel, setSelection]);

  const handleDeleteSelectionSet = useCallback((id: string) => {
    setSelectionSets((prev) => {
      const next = deleteNamedSelectionSet(prev, id);
      saveSelectionSets(docStorageKey, next);
      return next;
    });
  }, [docStorageKey]);

  const handleSaveDisplayState = useCallback((name: string, renderMode: DisplayStateRenderMode) => {
    const overrides = bodies.map((b) => {
      const look = lookOf(doc, b);
      return {
        bodyKey: b.key,
        hidden: look.hidden || undefined,
        ghost: look.ghost || undefined,
        color: typeof look.color === 'string' ? look.color : undefined,
      };
    }).filter((ov) => ov.hidden || ov.ghost || ov.color);
    const nextState = createDisplayState({
      name,
      renderMode,
      showEdges: renderMode !== 'shaded',
      isolatedBodyKeys: isolatedBodyKeys ?? [],
      bodyOverrides: overrides,
    });
    setDisplayStates((prev) => {
      const next = [nextState, ...prev];
      saveDisplayStates(docStorageKey, next);
      return next;
    });
    setActiveDisplayStateId(nextState.id);
  }, [bodies, doc, docStorageKey, isolatedBodyKeys]);

  const handleApplyDisplayState = useCallback((state: DisplayStatePreset) => {
    const modeMap: Record<DisplayStateRenderMode, DisplayMode> = {
      shaded: 'matcap-clay',
      'shaded-edges': 'shaded-with-edges',
      wireframe: 'wireframe',
      'hidden-removed': 'hidden-lines-removed',
      xray: 'x-ray',
    };
    if (viewDisplay.controls.onlyAnalysisOverlayBlocked) {
      clearAnalysisOverlayForDisplayMode();
    }
    viewDisplay.controls.setDisplayMode(modeMap[state.renderMode]);
    const overrideMap = new Map(state.bodyOverrides.map((ov) => [ov.bodyKey, ov]));
    const nextDoc = bodies.reduce((acc, b) => {
      const ov = overrideMap.get(b.key);
      const ghost = state.renderMode === 'xray' ? true : Boolean(ov?.ghost);
      return withLook(acc, b, {
        hidden: Boolean(ov?.hidden),
        ghost,
        ...(ov?.color ? { color: ov.color } : {}),
      });
    }, doc);
    commit(nextDoc);
    setIsolatedBodyKeys([...state.isolatedBodyKeys]);
    setActiveDisplayStateId(state.id);
  }, [bodies, clearAnalysisOverlayForDisplayMode, commit, doc, setIsolatedBodyKeys, viewDisplay]);

  const handleDeleteDisplayState = useCallback((id: string) => {
    setDisplayStates((prev) => {
      const next = deleteDisplayState(prev, id);
      saveDisplayStates(docStorageKey, next);
      return next;
    });
    setActiveDisplayStateId((cur) => (cur === id ? null : cur));
  }, [docStorageKey]);
  const [guidedTutorialOpen, setGuidedTutorialOpen] = useState(false);
  const [selectedTutorialStep, setSelectedTutorialStep] = useState<GuidedTutorialStepId | null>(null);
  const [manualTutorialSteps, setManualTutorialSteps] = useState<ReadonlySet<GuidedTutorialStepId>>(() => new Set());
  const [tutorialExportCount, setTutorialExportCount] = useState(0);
  const [collabRoomId, setCollabRoomId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseCollabRoomFromUrl(window.location.search)?.roomId ?? null;
  });
  const [collabAccessMode, setCollabAccessMode] = useState<CollabAccessMode>(() => {
    if (typeof window === 'undefined') return 'edit';
    return parseCollabRoomFromUrl(window.location.search)?.access ?? 'edit';
  });
  const [collaborators, setCollaborators] = useState<RoomCollaborator[]>([]);
  const [followingActorId, setFollowingActorId] = useState<string | null>(null);

  const handleCreateOrJoinRoom = useCallback((rawInput?: string, access: CollabAccessMode = 'edit') => {
    const parsed = rawInput ? parseCollabRoomFromUrl(rawInput) : null;
    const nextRoomId = parsed?.roomId || rawInput?.trim() || `room-${Date.now().toString(36)}`;
    const nextAccess = parsed?.access ?? access;
    setCollabRoomId(nextRoomId);
    setCollabAccessMode(nextAccess);
    setCollaborators((prev) => {
      if (prev.length > 0) return prev;
      return [
        {
          actorId: 'local-user',
          displayName: 'You',
          color: '#38bdf8',
          cursor: [0, 0, 0],
          selectedIds: [],
          activeWorkspace: workspace,
          clock: 1,
          updatedAtMs: Date.now(),
          role: nextAccess === 'view' ? 'viewer' : 'owner',
          camera: Array.isArray(cameraEye) ? { eye: [cameraEye[0], cameraEye[1], cameraEye[2]], target: [0, 0, 0] } : null,
        },
      ];
    });
  }, [cameraEye, workspace]);

  const handleLeaveRoom = useCallback(() => {
    setCollabRoomId(null);
    setFollowingActorId(null);
    setCollaborators([]);
  }, []);

  const handleToggleFollowUser = useCallback((actorId: string) => {
    setFollowingActorId((cur) => (cur === actorId ? null : actorId));
  }, []);

  const handleDropReviewPin = useCallback((body: string) => {
    const firstFace = selection.faces[0];
    const firstEdge = selection.edges[0];
    const targetBodyIdx = firstFace?.body ?? firstEdge?.body ?? selection.bodies[0] ?? 0;
    const targetBody = bodies[targetBodyIdx];
    const bounds = targetBody?.mesh?.bounds;
    const centerPoint: readonly [number, number, number] = bounds
      ? [
          Number(((bounds.min[0] + bounds.max[0]) * 0.5).toFixed(2)),
          Number(((bounds.min[1] + bounds.max[1]) * 0.5).toFixed(2)),
          Number(bounds.max[2].toFixed(2)),
        ]
      : [0, 0, 0];
    const anchor = firstFace
      ? { kind: 'face' as const, bodyKey: targetBody?.key, faceIndex: firstFace.face, point: centerPoint }
      : firstEdge
        ? { kind: 'edge' as const, bodyKey: targetBody?.key, edgeIndex: firstEdge.edge, point: centerPoint }
        : { kind: 'point' as const, point: centerPoint };
    const liveCam = viewport.current?.getCamera();
    const savedCam: CollaboratorCameraState | null = liveCam
      ? {
          eye: [
            Number((liveCam.target[0] + liveCam.distance * Math.cos(liveCam.pitch) * Math.cos(liveCam.yaw)).toFixed(2)),
            Number((liveCam.target[1] + liveCam.distance * Math.cos(liveCam.pitch) * Math.sin(liveCam.yaw)).toFixed(2)),
            Number((liveCam.target[2] + liveCam.distance * Math.sin(liveCam.pitch)).toFixed(2)),
          ],
          target: [liveCam.target[0], liveCam.target[1], liveCam.target[2]],
          ortho: liveCam.ortho,
        }
      : Array.isArray(cameraEye)
        ? { eye: [cameraEye[0], cameraEye[1], cameraEye[2]], target: [0, 0, 0], ortho }
        : null;
    onChangeReviewPins((prev) => {
      const pin = createSpatialReviewPin(prev, {
        body,
        anchor,
        cameraView: savedCam,
        authorId: 'local-user',
        authorName: 'You',
      });
      return [pin, ...prev];
    });
  }, [bodies, cameraEye, onChangeReviewPins, ortho, selection.bodies, selection.edges, selection.faces, viewport]);

  const handleReplyReviewPin = useCallback((pinId: string, body: string) => {
    onChangeReviewPins((prev) => addPinReply(prev, pinId, { authorId: 'local-user', authorName: 'You', body }));
  }, [onChangeReviewPins]);

  const handleToggleReviewPinStatus = useCallback((pinId: string, nextStatus: 'open' | 'resolved') => {
    onChangeReviewPins((prev) => setPinStatus(prev, pinId, nextStatus, 'You'));
  }, [onChangeReviewPins]);

  const handleDeleteReviewPin = useCallback((pinId: string) => {
    onChangeReviewPins((prev) => deleteSpatialReviewPin(prev, pinId));
  }, [onChangeReviewPins]);
  const docTabKey = fileName || 'untitled';
  const [documentTabs, setDocumentTabs] = useState<DocumentTabWorkspaceState>(() => loadDocumentTabs(docTabKey));
  const [studioLocale, setStudioLocale] = useState<StudioLocale>(() => loadStudioLocale());
  const documentTabsRef = useRef(documentTabs);
  documentTabsRef.current = documentTabs;
  type ProjectBinding = ReturnType<typeof c.project.documentBinding>;
  const tabDocsRef = useRef<DocumentTabDocStore<ProjectBinding> | null>(null);
  if (!tabDocsRef.current) {
    tabDocsRef.current = createDocumentTabDocStore<ProjectBinding>(documentTabs);
  }
  const restoringTabStateRef = useRef(false);
  const restoredDocTabKeyRef = useRef<string | null>(null);
  const lastDrawableSlotIdRef = useRef<string | null>(null);

  c.tabSessionBridgeRef.current = {
    getActiveIdentity(rootName: string) {
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      const savedName = tabDocsRef.current?.getSlotMeta(slotId).savedFileName ?? null;
      return resolveTabSlotSaveIdentity(rootName, activeTab, savedName);
    },
    buildRecoveryMeta(rootName: string, currentDoc) {
      const store = tabDocsRef.current;
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      const savedName = store?.getSlotMeta(slotId).savedFileName ?? null;
      const identity = resolveTabSlotSaveIdentity(rootName, activeTab, savedName);
      return {
        slotId: identity.slotId,
        tabId: identity.tabId,
        tabTitle: identity.tabTitle,
        displayLabel: identity.displayLabel,
        tabState: tabsState,
        tabSlots: store?.snapshotAllDocs(currentDoc),
      };
    },
    renameActiveTab(nextTitle: string) {
      const trimmed = nextTitle.trim();
      if (!trimmed) return false;
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      if (!activeTab || slotId === ROOT_DOC_SLOT_ID) return false;
      tabDocsRef.current?.setSlotMeta(slotId, { savedFileName: trimmed });
      setDocumentTabs(prev => {
        const next = renameDocumentTab(prev, activeTab.id, trimmed);
        saveDocumentTabs(docTabKey, next);
        return next;
      });
      c.setActiveSlotTitleOverride({ slotId, title: trimmed });
      return true;
    },
    onActiveSlotSaved(identity, rootName, savedDoc, projectBinding) {
      const store = tabDocsRef.current;
      if (!store) return null;
      store.setSlotMeta(identity.slotId, {
        dirty: false,
        projectBinding,
        savedFileName: identity.effectiveSaveName,
      });
      if (!identity.isRootSlot) {
        c.setActiveSlotTitleOverride({ slotId: identity.slotId, title: identity.effectiveSaveName });
      }
      const otherDirty = store.findOtherDirtySlot(identity.slotId, savedDoc);
      if (!otherDirty) return null;
      const tabsState = documentTabsRef.current;
      const dirtyTab = tabsState.tabs.find(t => documentSlotForTab(t) === otherDirty.slotId);
      const dirtyIdentity = resolveTabSlotSaveIdentity(rootName, dirtyTab, otherDirty.meta.savedFileName);
      return {
        fileName: rootName,
        doc: otherDirty.doc,
        meta: {
          slotId: dirtyIdentity.slotId,
          tabId: dirtyIdentity.tabId,
          tabTitle: dirtyIdentity.tabTitle,
          displayLabel: dirtyIdentity.displayLabel,
          tabState: tabsState,
          tabSlots: store.snapshotAllDocs(savedDoc),
        },
      };
    },
    restoreFromRecovery(offer, options) {
      const store = tabDocsRef.current;
      if (!store) return;
      const restoredKey = offer.fileName || 'untitled';
      restoringTabStateRef.current = true;
      restoredDocTabKeyRef.current = restoredKey;
      const nextTabs = offer.tabState ?? loadDocumentTabs(restoredKey);
      documentTabsRef.current = nextTabs;
      const activeTab = nextTabs.tabs.find(t => t.id === nextTabs.activeTabId);
      if (activeTab) {
        lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      }
      setDocumentTabs(nextTabs);
      saveDocumentTabs(restoredKey, nextTabs);
      const activeSlot = documentSlotForTab(activeTab) ?? offer.slotId ?? ROOT_DOC_SLOT_ID;
      if (offer.tabSlots) {
        store.hydrateAllDocs({ ...offer.tabSlots, [activeSlot]: offer.doc }, activeSlot);
      } else {
        store.reset(nextTabs);
        store.hydrateAllDocs({ [activeSlot]: offer.doc }, activeSlot);
      }
      store.setSlotMeta(activeSlot, {
        dirty: offer.kind !== 'saved',
        projectBinding: null,
        undoStack: [...(options?.undoStack ?? [])],
        redoStack: [...(options?.redoStack ?? [])],
      });
      if (!options?.preserveWorkspace && activeTab && activeTab.workspaceTarget !== workspace) {
        c.requestWorkspace(activeTab.workspaceTarget);
      }
    },
  };

  const applyTabDocTransition = useCallback((transition: DocumentTabDocTransition): boolean => {
    const store = tabDocsRef.current;
    if (!transition.changed || !transition.nextDoc || !store) return true;
    const accepted = c.switchDocumentTabSlot(
      transition,
      (dirty, binding, undoStack, redoStack) =>
        store.setSlotMeta(transition.previousSlotId, {
          dirty,
          projectBinding: binding,
          undoStack,
          redoStack,
        }),
      () => store.getSlotMeta(transition.activeSlotId),
    );
    if (!accepted) return false;
    viewport.current?.fit();
    return true;
  }, [c, viewport]);
  const applyTabDocTransitionRef = useRef(applyTabDocTransition);
  applyTabDocTransitionRef.current = applyTabDocTransition;

  const lastTabIdByKindRef = useRef<Partial<Record<DocumentTabKind, string>>>({});
  useEffect(() => {
    const activeTab = documentTabs.tabs.find((t) => t.id === documentTabs.activeTabId);
    if (activeTab) {
      lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      const ownedSlot = documentSlotForTab(activeTab);
      if (
        ownedSlot &&
        (c.doc.nodes.length > 0 || (c.doc.instances?.length ?? 0) > 0 || c.bodies.length > 0 || Boolean(c.doc.drawing))
      ) {
        lastDrawableSlotIdRef.current = ownedSlot;
      }
    }
    const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
    if (!activeTab || slotId === ROOT_DOC_SLOT_ID) {
      c.setActiveSlotTitleOverride(null);
    } else {
      const savedName = tabDocsRef.current?.getSlotMeta(slotId).savedFileName ?? null;
      c.setActiveSlotTitleOverride({
        slotId,
        title: savedName || activeTab.title || slotId,
      });
    }
  }, [c.bodies.length, c.doc.drawing, c.doc.instances?.length, c.doc.nodes.length, c.setActiveSlotTitleOverride, documentTabs.activeTabId, documentTabs.tabs]);

  useEffect(() => {
    if (restoringTabStateRef.current || restoredDocTabKeyRef.current === docTabKey) {
      restoringTabStateRef.current = false;
      if (restoredDocTabKeyRef.current === docTabKey) {
        restoredDocTabKeyRef.current = null;
      }
      return;
    }
    const loaded = loadDocumentTabs(docTabKey);
    documentTabsRef.current = loaded;
    lastTabIdByKindRef.current = {};
    const initialActive = loaded.tabs.find((t) => t.id === loaded.activeTabId);
    if (initialActive) lastTabIdByKindRef.current[initialActive.kind] = initialActive.id;
    setDocumentTabs(loaded);
    tabDocsRef.current?.reset(loaded);
  }, [docTabKey]);

  // Keep bottom DocumentTabStrip active tab synchronized when top workspace mode changes (#452, #747, #996, #1022).
  useEffect(() => {
    const prev = documentTabsRef.current;
    const current = prev.tabs.find((tab) => tab.id === prev.activeTabId);
    if (current?.kind === 'bom' && (workspace === 'Assemble' || workspace === 'Design')) return;
    // #996: Downstream workspaces (Render, Manufacture, Simulate) operate directly on an active Assembly tab
    // without ejecting the user back to an empty Part Studio or wiping the Undo stack.
    if (
      current?.kind === 'assembly' &&
      (workspace === 'Render' || workspace === 'Manufacture' || workspace === 'Simulate')
    ) {
      return;
    }
    if (current?.workspaceTarget === workspace) return;
    const targetKind: DocumentTabKind | null =
      workspace === 'Draw'
        ? 'drawing'
        : workspace === 'Assemble'
          ? 'assembly'
          : workspace === 'Design' || workspace === 'Render' || workspace === 'Manufacture' || workspace === 'Simulate'
            ? 'part'
            : null;
    if (!targetKind) return;
    const rememberedId = lastTabIdByKindRef.current[targetKind];
    const rememberedMatch = rememberedId
      ? prev.tabs.find((tab) => tab.id === rememberedId && tab.kind === targetKind)
      : undefined;
    const match =
      rememberedMatch
      ?? prev.tabs.find((tab) => tab.kind === targetKind)
      ?? prev.tabs.find((tab) => tab.workspaceTarget === workspace);
    if (!match || match.id === prev.activeTabId) return;
    if (isDocOwningTabKind(match.kind) && tabDocsRef.current) {
      if (!applyTabDocTransitionRef.current(tabDocsRef.current.switchToTab(match, c.docNow.current))) {
        return;
      }
    } else if (match.kind === 'drawing' && tabDocsRef.current) {
      const curDoc = c.docNow.current;
      const curIsEmpty = curDoc.nodes.length === 0 && !(curDoc.instances?.length) && !curDoc.drawing;
      if (curIsEmpty) {
        const candidates = tabDocsRef.current.findDrawingCapableSlots(prev.tabs, curDoc, lastDrawableSlotIdRef.current);
        if (candidates.length > 0) {
          applyTabDocTransitionRef.current(tabDocsRef.current.switchToTab(candidates[0].tab, curDoc));
        }
      }
    }
    lastTabIdByKindRef.current[match.kind] = match.id;
    const next = selectDocumentTab(prev, match.id);
    documentTabsRef.current = next;
    saveDocumentTabs(docTabKey, next);
    setDocumentTabs(next);
  }, [c.docNow, docTabKey, workspace]);

  const hasSheetFlatBody = bodies.some(b => Boolean(b.flat));
  useEffect(() => {
    if (!hasSheetFlatBody) return;
    void loadFlatPatternDialog().catch(() => {});
  }, [hasSheetFlatBody]);

  useEffect(() => subscribeStudioLocale(setStudioLocale), []);

  const updateDocumentTabs = useCallback((updater: (prev: DocumentTabWorkspaceState) => DocumentTabWorkspaceState) => {
    setDocumentTabs((prev) => {
      const next = updater(prev);
      documentTabsRef.current = next;
      const activeTab = next.tabs.find((t) => t.id === next.activeTabId);
      if (activeTab) lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      saveDocumentTabs(docTabKey, next);
      return next;
    });
  }, [docTabKey]);

  const bomOpenedSpecsRef = useRef(false);
  const openBomTabSurface = useCallback(() => {
    c.setToast(null);
    if (c.leftPanelTab !== 'specs') {
      bomOpenedSpecsRef.current = true;
    }
    c.showLeftTab('specs');
    c.interference.close();
    c.setLibraryOpen(false);
    c.setRebuildOpen(false);
    c.setVariantsOpen(false);
    c.setMeasure(null);
    c.setCutDraft(null);
    if (c.assembly.draft) c.assembly.cancel();
    if (c.stepsShown) c.stepsPanel.onClose();
    if (c.previewMode === 'clearance') c.choosePreview('none');
    if (workspace !== 'Assemble' && workspace !== 'Design') {
      c.requestWorkspace('Assemble');
    }
    c.setBomOpen(true);
    c.layout.setDockCollapsed(false);
    if (!c.dockDocked) c.layout.setDockSheet(true);
  }, [c, workspace]);

  const handleSelectDocumentTab = useCallback((tab: DocumentTab) => {
    const prevActiveTab = documentTabs.tabs.find((t) => t.id === documentTabs.activeTabId);
    if (isDocOwningTabKind(tab.kind) && tabDocsRef.current) {
      if (!applyTabDocTransition(tabDocsRef.current.switchToTab(tab, c.docNow.current))) return;
    } else if (tab.kind === 'drawing' && tabDocsRef.current) {
      const curDoc = c.docNow.current;
      const curIsEmpty = curDoc.nodes.length === 0 && !(curDoc.instances?.length) && !curDoc.drawing;
      if (curIsEmpty) {
        const candidates = tabDocsRef.current.findDrawingCapableSlots(
          documentTabsRef.current.tabs,
          curDoc,
          lastDrawableSlotIdRef.current,
        );
        if (candidates.length > 0) {
          if (!applyTabDocTransition(tabDocsRef.current.switchToTab(candidates[0].tab, curDoc))) return;
        }
      }
    }
    lastTabIdByKindRef.current[tab.kind] = tab.id;
    updateDocumentTabs((prev) => selectDocumentTab(prev, tab.id));
    if (tab.kind === 'bom') {
      openBomTabSurface();
      return;
    }
    if (prevActiveTab?.kind === 'bom' || bomOpenedSpecsRef.current || c.bomOpen) {
      bomOpenedSpecsRef.current = false;
      c.setBomOpen(false);
      c.setToast(null);
      if (c.leftPanelTab === 'specs') {
        c.setLeftPanelTab('tree');
      }
    }
    if (tab.workspaceTarget !== workspace) {
      c.requestWorkspace(tab.workspaceTarget);
    }
  }, [applyTabDocTransition, c, documentTabs.activeTabId, documentTabs.tabs, openBomTabSurface, updateDocumentTabs, workspace]);

  const handleAddDocumentTab = useCallback((kind: DocumentTabKind) => {
    const next = addDocumentTab(documentTabs, kind);
    const added = next.tabs.find((t) => t.id === next.activeTabId);
    if (added && isDocOwningTabKind(kind) && tabDocsRef.current) {
      if (!applyTabDocTransition(tabDocsRef.current.addTab(added, c.docNow.current, emptyDoc()))) return;
      documentTabsRef.current = next;
      lastTabIdByKindRef.current[added.kind] = added.id;
      setDocumentTabs(next);
      saveDocumentTabs(docTabKey, next);
      if (added.workspaceTarget !== workspace) c.requestWorkspace(added.workspaceTarget);
      return;
    }
    documentTabsRef.current = next;
    if (added) lastTabIdByKindRef.current[added.kind] = added.id;
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (kind === 'bom') {
      openBomTabSurface();
    } else if (added && added.workspaceTarget !== workspace) {
      c.requestWorkspace(added.workspaceTarget);
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, openBomTabSurface, workspace]);

  const handleRenameDocumentTab = useCallback((tabId: string, nextTitle: string) => {
    updateDocumentTabs((prev) => renameDocumentTab(prev, tabId, nextTitle));
  }, [updateDocumentTabs]);

  const handleDuplicateDocumentTab = useCallback((tabId: string) => {
    const sourceTab = documentTabs.tabs.find((t) => t.id === tabId);
    const next = duplicateDocumentTab(documentTabs, tabId);
    const copyTab = next.tabs.find((t) => t.id === next.activeTabId);
    documentTabsRef.current = next;
    if (copyTab) lastTabIdByKindRef.current[copyTab.kind] = copyTab.id;
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (sourceTab && copyTab && isDocOwningTabKind(sourceTab.kind) && tabDocsRef.current) {
      applyTabDocTransition(tabDocsRef.current.duplicateTab(sourceTab, copyTab, c.docNow.current));
      if (copyTab.workspaceTarget !== workspace) c.requestWorkspace(copyTab.workspaceTarget);
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, workspace]);

  const handleReorderDocumentTab = useCallback((fromIndex: number, toIndex: number) => {
    updateDocumentTabs((prev) => reorderDocumentTab(prev, fromIndex, toIndex));
  }, [updateDocumentTabs]);

  const handleDeleteDocumentTab = useCallback((tabId: string) => {
    const deletedTab = documentTabs.tabs.find((t) => t.id === tabId);
    const next = deleteDocumentTab(documentTabs, tabId);
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (deletedTab && tabDocsRef.current) {
      applyTabDocTransition(tabDocsRef.current.deleteTab(deletedTab, next, c.docNow.current));
      const nextActive = next.tabs.find((t) => t.id === next.activeTabId);
      if (nextActive && isDocOwningTabKind(nextActive.kind) && nextActive.workspaceTarget !== workspace) {
        c.requestWorkspace(nextActive.workspaceTarget);
      }
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, workspace]);

  const handleChangeStudioLocale = useCallback((next: StudioLocale) => {
    saveStudioLocale(next);
    setStudioLocale(next);
  }, []);

  const openGuidedTutorial = useCallback(() => {
    saveGuidedTutorialDismissed(false);
    setGuidedTutorialOpen(true);
  }, []);

  const dismissGuidedTutorial = useCallback((remember: boolean) => {
    if (remember) saveGuidedTutorialDismissed(true);
    setGuidedTutorialOpen(false);
  }, []);

  const toggleManualTutorialStep = useCallback((stepId: GuidedTutorialStepId) => {
    setManualTutorialSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  }, []);

  const resetGuidedTutorial = useCallback(() => {
    setManualTutorialSteps(new Set());
    setSelectedTutorialStep(null);
    setTutorialExportCount(0);
  }, []);

  const guidedTutorialProgress = useMemo(() => {
    const sketchRecord = sketch as unknown as { done?: unknown[]; shape?: unknown; constraints?: unknown[]; dimensions?: unknown[] } | null;
    const sketchEntityCount =
      (sketchRecord?.done?.length ?? 0) +
      (sketchRecord?.shape ? 1 : 0);
    const sketchConstraintCount =
      (sketchRecord?.constraints?.length ?? 0) +
      (sketchRecord?.dimensions?.length ?? 0);
    return evaluateGuidedTutorialProgress(
      {
        sketchEntityCount,
        sketchConstraintCount,
        sketchActive: Boolean(sketch),
        featureKinds: doc.nodes.map((node) => node.kind),
        exportCount: tutorialExportCount,
      },
      manualTutorialSteps,
      selectedTutorialStep,
    );
  }, [doc.nodes, manualTutorialSteps, selectedTutorialStep, sketch, tutorialExportCount]);

  const runGuidedTutorialStepAction = useCallback((stepId: GuidedTutorialStepId) => {
    if (stepId === 'sketch' || (stepId === 'constrain' && !sketch)) {
      const sketchCmd = commands.find((item) => item.id === 'sketch');
      if (sketchCmd) start(sketchCmd);
      return;
    }
    if (stepId === 'constrain') {
      return;
    }
    if (stepId === 'extrude' || stepId === 'fillet' || stepId === 'shell') {
      const cmd = commands.find((item) => item.id === stepId);
      if (cmd) start(cmd);
      return;
    }
    if (stepId === 'export') {
      if (bodies.length > 0) {
        setTutorialExportCount((count) => count + 1);
        void modelExports.exportSelectedBodiesStep(bodies.map((_, idx) => idx));
      } else {
        setPalette(true);
      }
    }
  }, [bodies, modelExports, setPalette, sketch, start]);

  const highlightNodeInViewport = useCallback((nodeIndex: number | null) => {
    if (nodeIndex === null) { setRowHover(null); return; }
    const directIdx = bodies.findIndex(b => refOf(b)?.node === nodeIndex);
    if (directIdx >= 0) { setRowHover(directIdx); return; }
    const fallbackIdx = bodies.length === 1 && nodeIndex < (marker ?? doc.nodes.length) ? 0 : -1;
    setRowHover(fallbackIdx >= 0 ? fallbackIdx : null);
  }, [bodies, doc.nodes.length, marker, setRowHover]);

  const handleDependencyHover = useCallback((nodeIndex: number | null) => {
    setDependencyHoverNode(nodeIndex);
    highlightNodeInViewport(nodeIndex);
  }, [highlightNodeInViewport]);

  const mergedHighlightedNodes = useMemo(() => {
    const base = highlightedReaders?.nodeIndices ?? [];
    const cascadeAll = cascade?.all ?? [];
    if (dependencyHoverNode === null && dependencyNode === null && cascadeAll.length === 0) {
      return highlightedReaders?.nodeIndices;
    }
    const set = new Set<number>(base);
    for (const idx of cascadeAll) set.add(idx);
    if (dependencyNode !== null) set.add(dependencyNode);
    if (dependencyHoverNode !== null) set.add(dependencyHoverNode);
    return [...set];
  }, [cascade?.all, dependencyHoverNode, dependencyNode, highlightedReaders?.nodeIndices]);
  const paletteExtra = useMemo(
    () => [
      ...PALETTE_EXTRA,
      ...createFluentSelectorPaletteCommands(),
      ...createSelectionFilterPaletteCommands(studioLocale),
      createRepeatLastCommandEntry(lastRepeatableTarget, repeatShortcutPref.shortcut),
    ],
    [lastRepeatableTarget, repeatShortcutPref.shortcut, studioLocale],
  );
  const gestureTriggerSummary = useMemo(
    () => describeActiveGestureTrigger(mouseGesturePreferences.preferences, navigationPreferences.preferences),
    [mouseGesturePreferences.preferences, navigationPreferences.preferences],
  );

  return (
    <>
      {rendering && !sketch && renderShots.compare.active && (
        <Suspense fallback={null}>
          <RenderCompareOverlay
            compare={renderShots.compare}
            shots={renderShots.shots}
            stripCollapsed={shotsStripCollapsed}
            labelsTop={shotsStripBottom + 10}
            onSplitChange={renderShots.setCompareSplit}
            onExit={() => renderShots.toggleCompare(false)}
          />
        </Suspense>
      )}

      {drawing && (
        <Suspense
          fallback={(
            <div
              className="fixed inset-0 z-[18] flex items-center justify-center bg-background/95 text-sm text-muted-foreground"
              role="status"
              data-drawing-loading-skeleton="true"
            >
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border/70 bg-card/90 px-6 py-5 shadow-lg">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
                <span>{t('drawWs.loading')}</span>
              </div>
            </div>
          )}
        >
          <DrawingWorkspace
            key={docGeneration}
            engine={engine}
            doc={{ ...evaluated, instances: doc.instances, assemblyCuts: doc.assemblyCuts }}
            bodies={bodies}
            settings={doc.drawing}
            modelInput={evaluated}
            workerSession={workerSession}
            sourceCurrent={fresh && !busy && marker === null && !variants.showing}
            fileName={fileName}
            onChange={commitDrawing}
            onToast={setToast}
            onClearToast={clearOwnedNotice}
            referencePreview={referencePreview?.owner === doc && fresh && !busy ? referencePreview : null}
            onClearReferencePreview={clearReferencePreview}
            onReferenceLabels={receiveReferenceLabels}
            onAskDrawingAi={chatAndHealth.askDrawingAi}
            emptyRecoveryTargets={
              (tabDocsRef.current?.findDrawingCapableSlots(
                documentTabs.tabs,
                c.docNow.current,
                lastDrawableSlotIdRef.current,
              ) ?? []).map(item => ({
                tabId: item.tab.id,
                slotId: item.slotId,
                title: item.tab.title,
              }))
            }
            onSelectRecoveryTarget={tabId => {
              const targetTab = documentTabsRef.current.tabs.find(t => t.id === tabId);
              if (targetTab && isDocOwningTabKind(targetTab.kind) && tabDocsRef.current) {
                lastTabIdByKindRef.current[targetTab.kind] = targetTab.id;
                applyTabDocTransition(tabDocsRef.current.switchToTab(targetTab, c.docNow.current));
              }
            }}
          />
        </Suspense>
      )}

      {!c.hudInInspector && hud}

      {rendering && !sketch && (
        <Suspense fallback={null}>
          <RenderShotsStrip
            controller={renderShots}
            available={viewBackend === 'webgpu'}
            geometryReady={renderGeometryReady}
            collapsed={shotsStripCollapsed}
            onCollapsedChange={setShotsStripCollapsed}
            onBottomChange={setShotsStripBottom}
          />
        </Suspense>
      )}

      {!sketch && !drawing && playbackMetricBindings.length > 0 && (
        <PlaybackMetricOverlayHudLive
          bindings={playbackMetricBindings}
          parameters={effectiveParameters}
          measurements={playbackMetricMeasurements}
          poseStore={robotMotion.poseStore}
          jointTree={robotMotion.jointTree}
        />
      )}

      {rendering && !sketch && (() => {
        const i = selectedBodies(selection)[0], b = i !== undefined ? bodies[i] : undefined;
        const ref = b ? refOf(b) : null, node = ref ? evaluated.nodes[ref.node] : null;
        return (
          <Suspense fallback={null}>
            <Timeline
              animation={render.animation}
              time={time}
              playing={playing}
              bodyKey={b?.key ?? null}
              bodyLabel={node && ref ? featureLabel(node, ref.node, evaluated.nodes) : b?.key ?? ''}
              onTime={t => { setPlaying(false); setTime(t); }}
              onPlay={play}
              onChange={a => commitRender({ ...render, animation: a })}
              exporting={videoBusy}
              available={viewBackend === 'webgpu'}
              geometryReady={renderGeometryReady}
              onExportVideo={exportRenderVideo}
              timeScale={renderTimeScale}
              onTimeScale={setRenderTimeScale}
              includeTimeScaleOverlay={includeRenderTimeScaleOverlay}
              onIncludeTimeScaleOverlay={setIncludeRenderTimeScaleOverlay}
              metricBindings={playbackMetricBindings}
              onMetricBindingsChange={setPlaybackMetricBindings}
              metricSources={playbackMetricSources}
              assemblyTimeline={assemblyTimeline}
              onAssemblyTimelineChange={commitAssemblyTimeline}
              assemblyMateTargets={playbackMetricSources.joints.map(j => ({ id: j.jointId, label: j.label }))}
            />
          </Suspense>
        );
      })()}

      <Profiler id="history" onRender={onBlockRender}>
        {historyLayout.visible && (
          <FeatureHistoryBar
            busy={historyLayout.busy}
            doc={doc}
            selection={selection}
            editNode={editNode}
            highlightedNodeIndices={mergedHighlightedNodes}
            marker={marker}
            keepLater={keepLaterOnRollback}
            source={{ innerSteps, freeSketches }}
            layout={historyLayout.bar}
            actions={{
              pickProfile,
              openHistorySketch: openFromHistory,
              setMarker,
              setKeepLater: setKeepLaterOnRollback,
              setHistoryMenu,
              openHistoryFeature,
              rememberFocus: workspaceModeExit.rememberFocus,
              takeFocus: workspaceModeExit.takeFocus,
              onHoverNode: highlightNodeInViewport,
            }}
          />
        )}
      </Profiler>

      {inPlace && (
        <InPlaceEditStatus
          session={inPlace}
          askDiscard={askDiscard}
          onFinish={finishInPlaceSession}
          onCancel={cancelInPlaceSession}
          onKeepEditing={() => setAskDiscard(false)}
          rememberFocus={workspaceModeExit.rememberFocus}
        />
      )}

      {stage !== null ? (() => {
        const pct = stageProgress && stageProgress.total > 0 ? Math.min(100, Math.max(0, Math.round(stageProgress.fraction * 100))) : null;
        return (
          <div className="card work-bar" role="status" aria-label="Working">
            <span className="mono">Working… {stage}{pct !== null ? ` (${pct}%)` : ''}</span>
            <progress className="work-progress" max={100} value={pct ?? undefined} aria-label="Operation progress" />
            <Button variant="outline" size="xs" aria-label="Cancel the computation" title="Stop it: nothing changes" onClick={stopStage}>Cancel</Button>
          </div>
        );
      })() : busy && slow && (() => {
        const pct = evalProgress && evalProgress.total > 0 ? Math.min(100, Math.max(0, Math.round(evalProgress.fraction * 100))) : null;
        return (
          <div className="card work-bar" role="status" aria-label="Working">
            <span className="mono">Working…{evalProgress?.stage ? ` ${evalProgress.stage}` : ''}{pct !== null ? ` (${pct}%)` : ''}</span>
            <progress className="work-progress" max={100} value={pct ?? undefined} aria-label="Operation progress" />
            <Button variant="outline" size="xs" aria-label="Cancel the computation" title="Stop this computation and take the change back" onClick={cancelWork}>Cancel</Button>
          </div>
        );
      })()}

      {chatRunning && previewBodies && (
        <div className="ai-preview-pill" role="status" aria-live="polite">
          <span className="ai-runtime-dot tone-accent" aria-hidden="true" />
          <span>Streaming live 3D preview…</span>
        </div>
      )}
      {showQuickstart && (
        <Suspense fallback={null}>
          <QuickstartOverlay
            runtimeSettings={aiRuntime.settings}
            resolvedRuntime={aiRuntime.resolved}
            probingLocal={aiRuntime.probingLocal}
            hideOnStartup={quickstartHiddenOnStartup}
            onHideOnStartupChange={hidden => {
              setQuickstartHiddenOnStartup(hidden);
              if (hidden) setQuickstartDismissed(true);
            }}
            recentBrowserProjects={c.project.browserProjects}
            recentFolderName={c.project.recent}
            onOpenBrowserProject={name => {
              setQuickstartDismissed(true);
              c.showLeftTab('versions');
              void c.project.openInBrowser(name);
            }}
            onReopenFolder={() => {
              setQuickstartDismissed(true);
              c.showLeftTab('versions');
              void c.project.reopen();
            }}
            onUpdateRuntime={aiRuntime.updateSettings}
            onRefreshLocal={() => { void aiRuntime.refreshLocalStatus(); }}
            onSubmitPrompt={handleQuickstartPrompt}
            onSelectCard={handleQuickstartCard}
            onDropFiles={handleQuickstartDrop}
            onStartGuidedTutorial={openGuidedTutorial}
            onDismiss={() => setQuickstartDismissed(true)}
          />
        </Suspense>
      )}
      {!showQuickstart && !proposals.ghost && !compareOverlay && editChangeDiff.overlay && (() => {
        const summary = summarizeEditDiffOverlay(editChangeDiff.overlay);
        if (!summary) return null;
        return (
          <div className="edit-diff-pill" role="status" aria-label="Geometry change diff">
            <span className="edit-diff-title">{t(editChangeDiff.source === 'gizmo' ? 'hud.diff.gizmo' : 'hud.diff.param')}</span>
            {summary.addedText && (
              <span className="edit-diff-chip is-add mono tabular-nums">
                <span className="edit-diff-dot" />
                {summary.addedText}
              </span>
            )}
            {summary.removedText && (
              <span className="edit-diff-chip is-remove mono tabular-nums">
                <span className="edit-diff-dot" />
                {summary.removedText}
              </span>
            )}
            <button
              type="button"
              className={'edit-diff-btn' + (editChangeDiff.pinned ? ' is-pinned' : '')}
              aria-label="Pin change diff"
              aria-pressed={editChangeDiff.pinned}
              title={editChangeDiff.pinned ? 'Unpin diff overlay' : 'Keep diff overlay visible'}
              onClick={editChangeDiff.togglePin}
            >
              {t(editChangeDiff.pinned ? 'hud.diff.pinned' : 'hud.diff.pin')}
            </button>
            <button
              type="button"
              className="edit-diff-btn"
              aria-label="Dismiss change diff"
              title="Clear diff overlay"
              onClick={editChangeDiff.clear}
            >
              <Icon name="close" small />
            </button>
          </div>
        );
      })()}

      {shouldShowContextualActionChips({
        workspace,
        rendering,
        drawing,
        sketching: !!sketch,
        hasActiveCommand: false,
        proposalsGhost: !!proposals.ghost,
        variantExplorerOpen,
        sectionActive: !!section,
      }) && (
        <div className="ctx-chips-fade" data-hidden={active ? 'true' : 'false'} aria-hidden={active ? true : undefined}>
        <ContextualActionChips
          ctx={ctx}
          current={fresh && !busy && !variants.showing && !instanceSel.length && !active}
          skeletonSelection={c.skeletonSel}
          onStart={cmd => start(cmd)}
          onStartSketch={requestSketchWorkspace}
          canQuickDrawOnFace={c.quickDraw.canStart}
          onQuickDrawOnFace={() => { c.quickDraw.start('rectangle'); }}
          onAskAi={() => attachSelectionToAi()}
          onEdgePipe={() => {
            c.createSweepFromSelectedEdges({ profileKind: 'circle', diameterMm: 8, wallMm: 0 });
          }}
          onEdgeSweep={() => {
            c.createSweepFromSelectedEdges({ profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
          }}
          canEditSourceEdgeSketch={Boolean(c.edgeSourceSketch)}
          onEditSourceEdgeSketch={() => {
            c.editSelectedEdgeSourceSketch();
          }}
          canCopyEdgeCurve={Boolean(
            selection.edges.length > 0 &&
            selection.edges.every(e => {
              const ed = bodies[e.body]?.mesh.edges[e.edge];
              return Boolean(ed && (ed.nativeJoint || ed.straight || ed.nativeCircle));
            }),
          )}
          onCopyEdgeCurve={() => {
            void c.sketchSession.sketchActions.edgesToCurves();
          }}
          onCurvePipe={target => {
            if (target.kind === 'skeleton') {
              c.createSweepFrom3DSkeleton(target.index, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
            } else {
              c.createOpenPathSweepFromDocSketch(target.index, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
            }
          }}
          onCurveSweep={target => {
            if (target.kind === 'skeleton') {
              c.createSweepFrom3DSkeleton(target.index, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
            } else {
              c.createOpenPathSweepFromDocSketch(target.index, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
            }
          }}
          onEditCurvePath={target => {
            if (target.kind === 'skeleton') {
              c.openSkeletonEditor(target.index);
            } else {
              c.sketchSession.sketchActions.editSketch(target.index, doc, { enterPathEdit: true });
            }
          }}
          onVertexStart3DSketch={() => { c.start3DSketchAtSelectedVertex(); }}
          canVertexHole={Boolean(c.vertexPlanarFace)}
          onVertexHole={() => { c.startHoleAtSelectedVertex(); }}
          onVertex3DLine={() => { c.create3DLineFromSelectedVertices(); }}
          onVertex3DPipe={() => { c.create3DPipeFromSelectedVertices(); }}
          onVertexMeasureDistance={() => { c.measureSelectedVerticesDistance(); }}
          onVertexThreePointPlaneSketch={() => { c.createThreePointPlaneAndSketch(); }}
          isolation={{
            canIsolate: !!(isolationSelection?.length || isolationBodySelection?.length),
            active: !!(isolatedInstances?.length || isolatedBodyKeys?.length),
            toggle: toggleIsolateSelection,
          }}
          onHideBodies={() => {
            const picked = selectedBodies(ctx.selection).filter(i => bodies[i]);
            if (!picked.length) return;
            const keep = (i: number) => !picked.includes(i) && !lookOf(doc, bodies[i]).hidden;
            commit(bodies.reduce((d, b, i) => withLook(d, b, { hidden: !keep(i) }), doc));
            setSelection(emptySel);
          }}
        />
        </div>
      )}

      <PeekHiddenBanner store={peekHitStore} active={peekHiddenActive} doc={doc} bodies={bodies} />

      {repeatFeedback && (
        <div
          className="repeat-command-pill"
          role="status"
          aria-live="polite"
          data-repeat-feedback={repeatFeedback.empty ? 'empty' : 'invoked'}
        >
          <Icon name="restart_alt" small />
          <span>
            {repeatFeedback.empty ? repeatFeedback.label : t('statusBar.repeatedCommand', { label: repeatFeedback.label })}
          </span>
          <Kbd>{formatShortcutKbd(repeatFeedback.shortcut)}</Kbd>
        </div>
      )}

      {shouldShow3dStageChrome(drawing) && (
      <ViewportStatusBar
        compactNav
        viewBackend={viewBackend}
        ortho={ortho}
        busy={busy}
        slow={slow}
        modelUnavailable={modelUnavailable}
        fresh={fresh}
        doc={doc}
        bodies={bodies}
        shownBodies={shownBodies}
        previewing={Boolean(previewBodies)}
        freeSketchCount={freeSketches.length}
        selection={selection}
        lastMs={lastMs}
        hasInstances={(doc.instances?.length ?? 0) > 0}
        viewportInstances={viewportInstances}
        instanceEntries={sceneInstanceBodies}
        placedBusy={placedBusy}
        meshOccurrences={meshAssembly.count}
        getGpuDrivenStats={readGpuDrivenStats}
        quickMeasurementEnabled={quickMeasurement.enabled}
        hideQuickMeasurement={Boolean(sketch || rendering || drawing)}
        cursorSink={cursorSink}
        navigationControls={{
          navigation: navigationPreferences,
          spacePanActive,
          onOpenPreferences: () => openPreferencesDialog('navigation'),
          onOpenGesturePreferences: () => openPreferencesDialog('gestures'),
          mouseGesturesEnabled: mouseGesturePreferences.preferences.enabled,
        }}
        repeatCommand={{
          target: workspace === 'Design' && !sketch ? lastRepeatableTarget : null,
          shortcut: repeatShortcutPref.shortcut,
          onRepeat: () => { repeatLastCommand(); },
        }}
      />
      )}

      {shouldShow3dStageChrome(drawing) && (
      <ViewDisplayControls
        inspection={inspection}
        doc={doc}
        onCommitDoc={commit}
        viewport={viewport}
        cornerRight={historyLayout.cornerRight}
        display={{
          ...viewDisplay.controls,
          onClearAnalysisOverlay: viewDisplay.controls.onlyAnalysisOverlayBlocked
            ? clearAnalysisOverlayForDisplayMode
            : undefined,
          isolatedInstances,
          setIsolatedInstances,
          isolationReason,
          isolationSelection,
          isolatedBodyKeys,
          setIsolatedBodyKeys,
          isolationBodySelection,
          isolationContextMode,
          setIsolationContextMode,
          peekHiddenActive,
          onTogglePeekHidden: togglePeekHidden,
        }}
        view={{
          ortho,
          sketching: !!sketch,
          wheelZoom: modelWheelZoom,
          sketchReopenCamera: sketchSession.sketchReopenCamera,
          autoScaleSketchOnFirstDimension: sketchSession.autoScaleSketchOnFirstDimension,
          sketchAlignmentGuides: sketchSession.sketchAlignmentGuides,
          quickMeasurement,
          navigationPreferences: {
            presetLabel: presetDefinitionOf(navigationPreferences.preferences.preset).label,
            open: () => openPreferencesDialog('navigation'),
          },
          mouseGesturePreferences: {
            label: mouseGesturePreferences.preferences.enabled ? `${mouseGesturePreferences.preferences.sectorCount}-slot` : 'Off',
            open: () => openPreferencesDialog('gestures'),
          },
          developerLabs: {
            enabled: showDeveloperLabs,
            set: setShowDeveloperLabs,
          },
          quickstartOnStartup: {
            enabled: !quickstartHiddenOnStartup,
            set: enabled => {
              setQuickstartHiddenOnStartup(!enabled);
              if (enabled) setQuickstartDismissed(false);
            },
          },
          fitActiveSketch: sketchSession.sketchActions.fitActiveSketch,
          ao,
          setAo,
          theme,
          setTheme,
          rendering,
          printing: !!printing,
          viewBackend,
        }}
        section={{
          section,
          documentSession: docGeneration,
          setSection,
          sectionHatchOn,
          setSectionHatchOn,
          sectionBox,
          sectionFacePick,
          setSectionFacePick,
          sketchSection,
          cameraEye,
          sectionExclusion: sectionExclusionControls,
          vertexMove: sectionVertex.controls,
        }}
        analysis={{ analysis, setAnalysis, mapKind, setMapKind, mapLegend, mapUnavailableReason, mapNote, mapScope, mapHoverStore, setMapHover, mouldResult, mouldSpread, setMouldSpread }}
        picking={{
          pickFilter,
          setPickFilter,
          cyclePickFilter,
          dragSelectMode,
          setDragSelectMode,
          sharpEdgeAngle,
          setSharpEdgeAngle,
          selectionCtx: ctx,
          hasSelection: selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || instanceSel.length > 0,
          onRunCommand: start,
          snapStep,
          cycleSnapStep,
          contactStop,
          setSelection,
        }}
        explodeStore={robotMotion.explodeStore}
      />
      )}

      {!rendering && !drawing && !sketch && (
        <Suspense fallback={null}>
          <FloatingProposalBar
            controller={proposals}
            doc={doc}
            bodies={bodies}
            fresh={fresh}
            massReady={massReady}
            placedPreviewEnabled={placedPreviewEnabled}
            reviewRecovery={proposalReviewRecovery}
            shortcutsDisabled={help || palette || spatialPinPrompt.open || !!active || !!sketch || rendering || drawing}
          />
        </Suspense>
      )}
      {(() => {
        const bannerSpecs = smartDirectSpecs.length > 0
          ? smartDirectSpecs
          : (active ? lastSmartDirectSpecs : []);
        return !rendering && !drawing && !sketch && bannerSpecs.length > 0 ? (
          <SmartDirectBanner
            specs={bannerSpecs}
            smartEdgeMode={smartEdgeMode}
            setSmartEdgeMode={setSmartEdgeMode}
            smartFaceMode={smartFaceMode}
            setSmartFaceMode={setSmartFaceMode}
            inactive={!!active}
          />
        ) : null;
      })()}
      {!rendering && !drawing && !active && !sketch && (spatialPinPrompt.open || spatialPinPrompt.pins.length > 0) && (
        <Suspense fallback={null}>
          <SpatialPinPrompt
            open={spatialPinPrompt.open}
            pins={spatialPinPrompt.pins}
            activePin={spatialPinPrompt.activePin}
            canPinSelection={spatialPinPrompt.canPinSelection}
            captureViewportAvailable={!!viewport.current || viewBackend !== null}
            onPinSelection={spatialPinPrompt.pinCurrentSelection}
            onSelectPin={spatialPinPrompt.selectPin}
            onRemovePin={spatialPinPrompt.removePin}
            onClearPins={spatialPinPrompt.clearPins}
            onAttachToChat={spatialPinPrompt.attachPinsToComposer}
            onSubmit={spatialPinPrompt.submit}
            onClose={spatialPinPrompt.close}
          />
        </Suspense>
      )}

      {palette && (
        <Suspense
          fallback={(
            <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 pt-[18vh]" role="dialog" aria-label={studioT(studioLocale, 'palette.title')}>
              <div className="card palette px-4 py-3 text-xs text-muted-foreground">{studioT(studioLocale, 'palette.title')}…</div>
            </div>
          )}
        >
          <Palette
            ctx={ctx}
            execution={{ showingVariant: variants.showing, fresh, busy }}
            onRun={cmd => {
              if (cmd.id === OPEN_VERIFICATION_LABS_COMMAND.id) {
                setPalette(false);
                onOpenVerificationLabs?.();
                return;
              }
              if (cmd.id === TOGGLE_SECTION_VIEW_COMMAND.id) {
                setPalette(false);
                if (section) {
                  setSectionFacePick(null);
                  setSection(null);
                  return;
                }
                const plane = middlePlane('y', sectionBox);
                if (!plane) return;
                setSelection(emptySel);
                setSectionFacePick(null);
                setSection({ mode: 'plane', planes: [plane] });
                return;
              }
              if (cmd.id === TOGGLE_DOC_UNITS_COMMAND.id) {
                setPalette(false);
                const nextUnits = doc.drawing?.units === 'inch' ? 'mm' : 'inch';
                commit({ ...doc, drawing: { ...readDrawing(doc.drawing), units: nextUnits } }, true, false, true);
                setToast({
                  title: studioT(studioLocale, 'units.switchedTitle', { unit: nextUnits === 'inch' ? 'in' : 'mm' }),
                  hint: studioT(studioLocale, 'units.switchedHint'),
                  detail: '',
                });
                return;
              }
              if (cmd.id === ADD_ASSEMBLY_MATE_COMMAND.id) {
                setPalette(false);
                c.setWorkspace('Assemble');
                if ((doc.instances?.length ?? 0) > 0) {
                  c.assembly.start();
                } else {
                  c.activateDomainPack('robotics');
                }
                return;
              }
              const targetFilter = selectionFilterForCommandId(cmd.id);
              if (targetFilter) {
                setPalette(false);
                setPickFilter(targetFilter);
                const filterLabelKey = ({
                  all: 'selectMenu.filter.all',
                  face: 'selectMenu.filter.faces',
                  edge: 'selectMenu.filter.edges',
                  vertex: 'selectMenu.filter.vertices',
                  body: 'selectMenu.filter.bodies',
                } as const)[targetFilter];
                const filterLabel = studioT(studioLocale, filterLabelKey);
                setToast({
                  title: studioT(studioLocale, 'selectFilter.switchedTitle', { filter: filterLabel }),
                  hint: targetFilter === 'vertex'
                    ? studioT(studioLocale, 'selectFilter.switchedVerticesHint')
                    : studioT(studioLocale, 'selectFilter.switchedGenericHint', { filter: filterLabel }),
                  detail: '',
                });
                return;
              }
              if (isFluentSelectorCommandId(cmd.id)) {
                setPalette(false);
                const res = resolveFluentTopologySelection(cmd.id, doc, bodies, selection);
                if (res.count > 0) {
                  setSelection(res.selection);
                } else {
                  setToast({
                    title: `${res.label}: no matches`,
                    hint: 'No matching topology entities were found on the active solid.',
                    detail: '',
                  });
                }
                return;
              }
              setPalette(false);
              start(cmd);
            }}
            onClose={() => setPalette(false)}
            extra={paletteExtra}
            activeDomainPacks={activeDomainPacks}
            onActivateDomainPack={activateDomainPack}
            autoFinishSketch={sketch ? {
              hasGeometry: Boolean(sketch.shape || sketch.done?.length),
              hasText: sketch.shape?.kind === 'text' || Boolean(sketch.done?.some(item => item.kind === 'text')),
            } : undefined}
            workspace={workspace}
            keymap={keymapPreferences.preferences}
          />
        </Suspense>
      )}
      {help && (
        <Suspense fallback={null}>
          <ShortcutHelp
            onClose={() => setHelp(false)}
            repeatShortcut={repeatShortcutPref.shortcut}
            gestureTriggerLabel={gestureTriggerSummary.activeLabel}
            keymap={keymapPreferences.preferences}
            onCustomizeKeymap={() => {
              setHelp(false);
              openPreferencesDialog('keymap');
            }}
            onOpenGuidedTutorial={openGuidedTutorial}
            onOpenAgentMcpSetup={onOpenAgentMcpSetup ? () => {
              setHelp(false);
              onOpenAgentMcpSetup();
            } : undefined}
          />
        </Suspense>
      )}
      {navPrefsOpen && (
        <Suspense fallback={null}>
          <NavigationPreferencesDialog
            open={navPrefsOpen}
            onClose={() => setNavPrefsOpen(false)}
            navigation={navigationPreferences}
            reverseWheelZoom={modelWheelZoom?.enabled}
            onReverseWheelZoomChange={modelWheelZoom ? (next => modelWheelZoom.set(next)) : undefined}
            mouseGestures={mouseGesturePreferences}
            repeatShortcut={repeatShortcutPref}
            keymap={keymapPreferences}
            initialTab={navPrefsTab}
          />
        </Suspense>
      )}
      {historyMenu && (
        <Suspense fallback={null}>
          <FeatureHistoryMenu
            doc={doc}
            ctx={ctx}
            marker={marker}
            historyMenu={historyMenu}
            close={() => setHistoryMenu(null)}
            beforeEdit={action => workspaceModeExit.switchWhenReady(action, { originFocus: historyMenu?.focus, readFeature: readFeatureTransitionDraft })}
            editors={{
              setEditNode: index => {
                if (index === null) setEditNode(null);
                else c.openFeatureEditor(index);
              },
              setInstanceSel,
              setDirectSel,
              editSketch: sketchSession.sketchActions.editSketch,
              exportSketchDxf,
              explodeText: explodeTextNode,
              cancel,
              beginSkeleton: skel.begin,
              setSelection,
            }}
            history={{
              toggleSuppress,
              reorder,
              setMarker,
              deleteNode,
              removeHistory,
              commit,
              onNotify: notice => setToast({ title: notice.title, hint: notice.hint ?? '', detail: '' }),
              inspectDependencies: index => setDependencyNode(index),
            }}
          />
        </Suspense>
      )}
      {dependencyNode !== null && (
        <Suspense fallback={null}>
          <FeatureDependencyInspector
            doc={doc}
            nodeIndex={dependencyNode}
            onClose={() => setDependencyNode(null)}
            onSelectNode={index => setDependencyNode(index)}
            onHoverNode={handleDependencyHover}
            onEditNode={index => {
              c.openFeatureEditor(index);
            }}
            onDeleteNode={index => deleteNode(index, null)}
          />
        </Suspense>
      )}
      {sketch && sketchSession.sketchMenu && (
        <Suspense fallback={null}>
        <ContextMenu
          at={sketchSession.sketchMenu.at}
          title="SKETCH"
          ctx={ctx}
          commands={false}
          onClose={() => sketchSession.setSketchMenu(null)}
          onRun={() => {}}
          actions={[
            ...((sketch.shape?.kind === 'text' || (sketch.done ?? []).some(item => item.kind === 'text')) ? [{
              label: 'Explode text',
              icon: 'cad-explode-text',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.sketchActions.explodeSketchText();
              },
            }] : []),
            ...(sketchSession.sketchMenu.point ? [{
              label: 'Place text here',
              icon: 'cad-sk-text',
              run: () => {
                const pt = sketchSession.sketchMenu!.point!;
                sketchSession.setSketchMenu(null);
                sketchSession.placeTextAt(pt);
              },
            }] : []),
            ...(sketchSession.canDeleteSelection() ? [{
              label: 'Delete selected',
              icon: 'delete',
              shortcut: 'Del',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.deleteSketchSelection();
              },
            }] : []),
            {
              label: 'Select',
              icon: 'cad-sk-select',
              shortcut: 'S',
              run: () => {
                sketchSession.setSketchMenu(null);
                setSketch(current => (current ? switchTool(current, 'select') : current));
              },
            },
            {
              label: 'Finish sketch',
              icon: 'check',
              shortcut: 'Enter',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.finishSketch();
              },
            },
          ]}
        />
        </Suspense>
      )}
      {!modelUnavailable && menu && (
        <Suspense fallback={null}>
          <ViewContextMenu
            model={{
              doc,
              bodies,
              ctx,
              placed: placedMeasureContext ? liveMeasurement.placedSources : undefined,
              placedMeasureContextReady,
              canRotateAtEdge: () => nativeVertexReady && shownDoc === doc && previewMode === 'none' && !section && !measure &&
                !rendering && !drawing && !sketch && !activeStore.get() && ownsEvaluatedSource(),
            }}
            menu={menu}
            setMenu={setMenu}
            viewport={viewport}
            onAskAi={spatialPinPrompt.openFromContextMenu}
            onAttachSelectionToAi={current => attachSelectionToAi(current.selection)}
            onShowHiddenUnderCursor={restoreHiddenUnderCursor}
            onOpenSelectOther={(at, candidates) => openSelectOther(at, candidates, false)}
            onEditInPlace={!inPlace ? startInPlace : undefined}
            onPrintFace={() => { void applyPrintFaceSelection(); }}
            isolation={{
              canIsolate: !!(isolationSelection?.length || isolationBodySelection?.length),
              active: !!(isolatedInstances?.length || isolatedBodyKeys?.length),
              toggle: toggleIsolateSelection,
            }}
            changes={{
              commit,
              start,
              deleteSelection,
              toggleSuppress,
              exportSelectedStep: indices => { void modelExports.exportSelectedBodiesStep(indices); },
              exportSelectedStl: () => modelExports.askSelectedStlExport(),
              setSelection,
              setMeasure,
              setEditNode,
            }}
          />
        </Suspense>
      )}
      {!modelUnavailable && selectOther && (
        <Suspense fallback={null}>
          <SelectOtherMenu
            menu={selectOther}
            onPick={pickSelectOtherCandidate}
            onHover={setSelectOtherHover}
            onClose={() => { setSelectOther(null); setSelectOtherHover(null); }}
          />
        </Suspense>
      )}

      {cutListView && (
        <Suspense fallback={null}>
          <CutListModal doc={doc} bodies={bodies} material={material} name={fileName.replace(/[^\w.-]+/g, '_')} onClose={() => setCutListView(false)} />
        </Suspense>
      )}
      {flatPattern && (() => {
        const flatPatternOverlay = (
          <SilentLazyBoundary
            key={flatPattern.name}
            fallback={
              <div className="toast card recovery flat-pattern" role="alert" data-flat-pattern-recovery-card="true">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="toast-title">{studioT(studioLocale, 'inspector.panelErrorTitle')}</div>
                  <div className="toast-hint">{studioT(studioLocale, 'inspector.panelErrorDesc')}</div>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={flatPattern.onClose}>
                  {studioT(studioLocale, 'stepExport.close')}
                </Button>
              </div>
            }
          >
            <Suspense fallback={<div className="toast card recovery flat-pattern muted small" role="status">{studioT(studioLocale, 'flatPattern.loading')}</div>}>
              <FlatPatternDialog {...flatPattern} />
            </Suspense>
          </SilentLazyBoundary>
        );
        return typeof document !== 'undefined' && document.body
          ? createPortal(flatPatternOverlay, document.body)
          : flatPatternOverlay;
      })()}
      {!workerFailure && dxfAsk && (
        <Suspense fallback={null}>
          <DxfImportDialog
            ask={dxfAsk}
            onConfirm={confirmDxfImport}
            onCancel={() => setDxfAsk(null)}
          />
        </Suspense>
      )}
      {!workerFailure && (meshAsk || repairAsk || stlAsk) && (
        <Suspense fallback={null}>
          <MeshFileDialogs controller={meshImport}>
            {stlAsk ? <ModelExportDialogs controller={modelExports} /> : null}
          </MeshFileDialogs>
        </Suspense>
      )}
      {sKeyBarOpen && (
        <Suspense fallback={null}>
          <SKeyShortcutBar
            open={sKeyBarOpen}
            cursor={sKeyCursor}
            contextMode={sKeyContextMode}
            hasActiveSelection={hasAnySelection}
            selectionSets={selectionSets}
            displayStates={displayStates}
            activeDisplayStateId={activeDisplayStateId}
            onRunAction={handleRunSKeyAction}
            onSaveSelectionSet={handleSaveSelectionSet}
            onRecallSelectionSet={handleRecallSelectionSet}
            onDeleteSelectionSet={handleDeleteSelectionSet}
            onSaveDisplayState={handleSaveDisplayState}
            onApplyDisplayState={handleApplyDisplayState}
            onDeleteDisplayState={handleDeleteDisplayState}
            onClose={() => setSKeyBarOpen(false)}
          />
        </Suspense>
      )}
      {guidedTutorialOpen && (
        <Suspense fallback={null}>
          <GuidedTutorialOverlay
            open={guidedTutorialOpen}
            progress={guidedTutorialProgress}
            onSelectStep={setSelectedTutorialStep}
            onToggleManualComplete={toggleManualTutorialStep}
            onRunStepAction={runGuidedTutorialStepAction}
            onReset={resetGuidedTutorial}
            onDismiss={dismissGuidedTutorial}
          />
        </Suspense>
      )}
      {!sketch && (
        <Suspense fallback={null}>
          <DocumentTabStrip
            state={documentTabs}
            locale={studioLocale}
            onSelectTab={handleSelectDocumentTab}
            onAddTab={handleAddDocumentTab}
            onRenameTab={handleRenameDocumentTab}
            onDuplicateTab={handleDuplicateDocumentTab}
            onReorderTab={handleReorderDocumentTab}
            onDeleteTab={handleDeleteDocumentTab}
            onChangeLocale={handleChangeStudioLocale}
          />
        </Suspense>
      )}
      {!sketch && !drawing && lockedGhostReferences.length > 0 && ghostReferenceClearance && (
        <div className="pointer-events-auto fixed bottom-16 right-4 z-30">
          <Suspense fallback={null}>
            <GhostReferenceClearanceCard
              ghostReferences={lockedGhostReferences}
              clearance={ghostReferenceClearance}
              targetClearanceMm={ghostTargetClearanceMm}
              onTargetClearanceChange={setGhostTargetClearanceMm}
              onSketchOnReferencePlane={requestSketchWorkspace}
              onExportReplacementPartOnly={() => void modelExports.exportStepFile('auto', 'all')}
              onUnpinReference={id => {
                commit(unpinGhostReference(doc, id));
              }}
            />
          </Suspense>
        </div>
      )}
      {!sketch && !drawing && (
        <Suspense fallback={null}>
          <CollabRoomBar
            roomId={collabRoomId}
            accessMode={collabAccessMode}
            collaborators={collaborators}
            followingActorId={followingActorId}
            pins={reviewPins}
            canDropAtSelection={selection.faces.length > 0 || selection.edges.length > 0}
            onCreateOrJoinRoom={handleCreateOrJoinRoom}
            onLeaveRoom={handleLeaveRoom}
            onToggleFollowUser={handleToggleFollowUser}
            onDropPin={handleDropReviewPin}
            onReplyPin={handleReplyReviewPin}
            onTogglePinStatus={handleToggleReviewPinStatus}
            onDeletePin={handleDeleteReviewPin}
            onJumpToPinCamera={onJumpToPinCamera}
          />
        </Suspense>
      )}
      {skel.session && (
        <SkeletonFloatingDock
          editor={skel}
          onExtrudePlanarLoop={loop => {
            const built = buildExtrudeFromPlanarSkeletonLoop(doc, loop, 10);
            skel.cancel();
            c.commit(built.doc);
          }}
        />
      )}
      {c.pendingSketchPlanePick && !sketch && !active && !drawing && (
        <SketchPlanePickerOverlay
          open={c.pendingSketchPlanePick}
          onPickPlane={c.confirmSketchPlanePick}
          constructionPlanes={constructionPlaneIndices(doc.nodes)
            .filter(idx => !doc.nodes[idx]?.suppressed)
            .map(idx => ({
              nodeIndex: idx,
              label: featureLabel(doc.nodes[idx], idx, doc.nodes),
            }))}
          onPickConstructionPlane={c.confirmSketchConstructionPlanePick}
          onCancel={c.cancelSketchPlanePick}
        />
      )}
      {c.tnpReview.open && c.tnpReview.items.length > 0 && (
        <Suspense fallback={null}>
          <TnpReviewPopover
            doc={doc}
            items={c.tnpReview.items}
            onHoverCandidate={c.tnpReview.hoverCandidate}
            onRebindCandidate={c.tnpReview.rebindCandidate}
            onAcceptAutoHealed={c.tnpReview.acceptAutoHealed}
            onRevertAutoHealed={c.tnpReview.revertAutoHealed}
            onAcceptAllAutoHealed={c.tnpReview.acceptAllAutoHealed}
            onAutoReattachAllNeedsReview={c.tnpReview.autoReattachAllNeedsReview}
            onOpenFeatureForRepick={nodeIndex => {
              c.tnpReview.dismiss();
              setEditNode(nodeIndex);
            }}
            onDismiss={c.tnpReview.dismiss}
          />
        </Suspense>
      )}
      {!c.tnpReview.open && c.tnpReview.items.length > 0 && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-tnp-reopen-pill="true"
          className="pointer-events-auto absolute top-[calc(var(--chrome-top,166px)+10px)] right-[118px] z-30 h-7 gap-1.5 border border-primary/60 bg-[var(--studio-surface)]/95 px-2.5 text-[12px] font-medium text-[var(--studio-accent-text)] shadow-lg backdrop-blur-md hover:bg-primary/20"
          onClick={c.tnpReview.reopen}
        >
          <span>TopoKey v2 ({c.tnpReview.items.length})</span>
        </Button>
      )}
      {c.quickDraw.session && sketch && (
        <Suspense fallback={null}>
          <ModelessQuickDrawBar
            faceLabel={c.quickDraw.session.faceLabel}
            activeTool={
              sketch.tool === 'rectangle' || sketch.tool === 'circle' || sketch.tool === 'polygon' || sketch.tool === 'arc' || sketch.tool === 'carc'
                ? sketch.tool
                : null
            }
            hasClosedProfile={c.quickDraw.hasClosedProfile}
            regionCount={c.quickDraw.regionCount}
            totalAreaMm2={c.quickDraw.totalAreaMm2}
            heightMm={c.quickDraw.session.heightMm}
            onChangeHeight={c.quickDraw.setHeight}
            onSelectTool={c.quickDraw.selectTool}
            onLookNormal={c.quickDraw.lookNormal}
            onPromoteToFullSketch={c.quickDraw.promoteToFullSketch}
            onExtrudeJoin={() => {
              c.quickDraw.commitSolid({
                kind: 'extrude',
                op: sketch.base ? 'join' : 'new',
                height: c.quickDraw.session!.heightMm,
              });
            }}
            onExtrudeCut={() => {
              c.quickDraw.commitSolid({
                kind: 'extrude',
                op: 'cut',
                height: c.quickDraw.session!.heightMm,
              });
            }}
            onRevolve={() => {
              c.quickDraw.commitSolid({
                kind: 'revolve',
                op: sketch.base ? 'join' : 'new',
                angleDeg: 90,
              });
            }}
            onLaunchFullExtrudeHandle={c.quickDraw.launchDragHandle}
            onCancel={c.quickDraw.cancel}
          />
        </Suspense>
      )}
      <ViewportNoticeSlot
        banner={<PluginReadOnlyBanner rebuildStore={c.rebuildStore} onOpenPlugins={onOpenPlugins} />}
      >
        <StudioNoticeStack
          doc={doc}
          recovery={recovery}
          notice={workerFailure || (!cascade && !meshAsk && !repairAsk && !dxfAsk && !stepAsk && !stlAsk) ? toast : null}
          restoreRecovery={recoveryActions.restore}
          discardRecovery={recoveryActions.discard}
          dismissNotice={workerFailure ? undefined : () => setToast(null)}
          onConvertMeshToCad={() => {
            const meshBodies = c.bodies.filter(b => isMeshFacetedBody(doc, b));
            if (meshBodies.length === 1) {
              const outcome = convertMeshBodyToEditableBrepDoc(doc, meshBodies[0]);
              if (!outcome.ok) {
                setToast({
                  title: studioT(studioLocale, 'meshFlow.sectionTitle'),
                  hint: studioT(studioLocale, outcome.failureReasonKey, outcome.failureVars),
                  detail: outcome.detail ?? '',
                });
                return;
              }
              if (commit(outcome.doc)) {
                setSelection({ faces: [], edges: [], bodies: [outcome.convertedBodyIndex] });
                setToast({
                  title: studioT(studioLocale, 'meshFlow.convertedTitle'),
                  hint: studioT(studioLocale, 'meshFlow.convertedHint', {
                    analytic: outcome.assessment.analyticFaces,
                    error: String(Math.round(outcome.assessment.maxFittingErrorMm * 1000) / 1000),
                  }),
                  detail: '',
                });
              }
              return;
            }
            const convertCmd = commands.find(cmd => cmd.id === 'convert-mesh-to-cad');
            if (convertCmd) start(convertCmd);
          }}
        >
          {cascade ? <Suspense fallback={null}><DeleteDependentsDialog request={cascade} doc={doc} onHoverNode={handleDependencyHover} onCancel={() => setCascade(null)} onDelete={deleteCascade} /></Suspense> : null}
        </StudioNoticeStack>
      </ViewportNoticeSlot>
    </>
  );
}

export interface SmartDirectBannerProps {
  readonly specs: readonly SmartDirectHandleSpec[];
  readonly smartEdgeMode: SmartEdgePrimaryMode;
  readonly setSmartEdgeMode: (mode: SmartEdgePrimaryMode) => void;
  readonly smartFaceMode: SmartFacePrimaryMode;
  readonly setSmartFaceMode: (mode: SmartFacePrimaryMode) => void;
  readonly inactive?: boolean;
}

export function SmartDirectBanner({
  specs,
  smartEdgeMode,
  setSmartEdgeMode,
  smartFaceMode,
  setSmartFaceMode,
  inactive = false,
}: SmartDirectBannerProps) {
  const t = useStudioT();
  const primary = specs[0];
  if (!primary) return null;
  const hasEdgeBisector = specs.some(s => s.kind === 'edge-fillet' || s.kind === 'edge-chamfer');
  const hasEdgeSlide = specs.some(s => s.kind === 'edge-slide-face');
  const hasFaceModeToggle = Boolean((primary.kind === 'face-extrude' || primary.kind === 'face-push-pull') && primary.shiftCommandId);
  const hasModeToggle = hasEdgeBisector || hasFaceModeToggle;
  return (
    <div
      className={'smart-direct-pill z-20 flex items-center gap-1.5 rounded-full border border-[var(--line-soft)] bg-[var(--studio-surface)]/92 px-2.5 py-1 text-[12px] shadow-md backdrop-blur-md ' + (inactive ? 'pointer-events-none' : 'pointer-events-auto')}
      data-smart-direct-pill
      data-smart-direct-kind={primary.kind}
      data-has-mode-toggle={hasModeToggle ? 'true' : 'false'}
      data-inactive={inactive ? 'true' : 'false'}
      aria-hidden={inactive ? true : undefined}
      role="toolbar"
      aria-label="Smart Direct Manipulation"
    >
      {hasEdgeBisector ? (
        <>
          <span className="font-semibold text-[var(--fg)]">{t('smartDirect.banner.smartEdge')}</span>
          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-soft)] p-0.5" role="group" aria-label="Edge drag mode">
            <Button
              type="button"
              size="xs"
              variant={smartEdgeMode === 'fillet' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartEdgeMode === 'fillet' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-edge-mode="fillet"
              aria-pressed={smartEdgeMode === 'fillet'}
              onClick={() => setSmartEdgeMode('fillet')}
            >
              {t('smartDirect.banner.fillet')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={smartEdgeMode === 'chamfer' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartEdgeMode === 'chamfer' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-edge-mode="chamfer"
              aria-pressed={smartEdgeMode === 'chamfer'}
              onClick={() => setSmartEdgeMode('chamfer')}
            >
              {t('smartDirect.banner.chamfer')}
            </Button>
          </span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">
            {hasEdgeSlide ? t('smartDirect.banner.dragGreenArrowWithSlide') : t('smartDirect.banner.dragGreenArrow')}
          </span>
        </>
      ) : primary.kind === 'cylinder-resize' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.resizeDiameter')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{primary.hint}</span>
        </>
      ) : primary.kind === 'fillet-radius' || primary.kind === 'revolve-angle' || primary.kind === 'sweep-resize' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{primary.label}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{primary.hint}</span>
        </>
      ) : (primary.kind === 'face-extrude' || primary.kind === 'face-push-pull') && primary.shiftCommandId ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.smartFace')}</span>
          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-soft)] p-0.5" role="group" aria-label="Face drag mode">
            <Button
              type="button"
              size="xs"
              variant={smartFaceMode === 'extrude' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartFaceMode === 'extrude' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-face-mode="extrude"
              aria-pressed={smartFaceMode === 'extrude'}
              onClick={() => setSmartFaceMode('extrude')}
            >
              {t('smartDirect.banner.extrude')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={smartFaceMode === 'offset' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartFaceMode === 'offset' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-face-mode="offset"
              aria-pressed={smartFaceMode === 'offset'}
              onClick={() => setSmartFaceMode('offset')}
            >
              {t('smartDirect.banner.offset')}
            </Button>
          </span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">
            {smartFaceMode === 'extrude'
              ? t('smartDirect.banner.faceExtrudeHint')
              : t('smartDirect.banner.faceOffsetHint')}
          </span>
        </>
      ) : primary.kind === 'face-extrude' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.extrudeCutTitle')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{t('smartDirect.banner.extrudeCutHint')}</span>
        </>
      ) : (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.offsetFaceTitle')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{t('smartDirect.banner.offsetFaceHint')}</span>
        </>
      )}
    </div>
  );
}
