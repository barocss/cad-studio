import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { featureLabel, type RenderSettings, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { getOrEvaluateStudioDoc } from './barocadRuntimeWiring';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import { tryApplyIncrementalDocModification } from '../chat/localParametricTransport';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import type { ViewportHandle } from '../viewport/view/viewportTypes';
import type { BarocadRenderSectionSpec, BarocadStudySpec } from './barocadCompiler';
import { buildStudySpecFromRecommendedLoadCase, parseArchitectLoadCases, type BuildRecommendedLoadCase } from './buildArchitectPrompt';
import {
  computeBuildPlateSummary,
  computeBuildVerificationPills,
  computeStabilitySummary,
} from './buildChatEngine';
import {
  probeBuildChatConnection,
  type BuildChatConnectionState,
} from './buildChatSseBridge';
import {
  findBuildPrinterBedPreset,
  type BuildCameraPreset,
  type BuildChatMessage,
  type BuildLookPreset,
  type BuildPrinterBedPresetId,
  type BuildTab,
} from './buildModeTypes';
import { useBuildBarocadActions } from './controller/useBuildBarocadActions';
import { useBuildMatesAndPhysics } from './controller/useBuildMatesAndPhysics';
import { useBuildPartFilters } from './controller/useBuildPartFilters';
import { useBuildProgressiveReplay } from './controller/useBuildProgressiveReplay';
import { useBuildStageControls } from './controller/useBuildStageControls';
import { useBuildVersionHistory } from './controller/useBuildVersionHistory';

export interface UseBuildModeControllerOptions {
  readonly fileName: string;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly fullBodies?: readonly BodyResult[];
  readonly viewportRef?: RefObject<ViewportHandle | null>;
  readonly render: RenderSettings;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly simulationOutcome: StudioSimulationOutcome | null;
  readonly onCommitDoc: (nextDoc: StudioDoc) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
  readonly onNewBuild: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onExplodeFactor: (factor: number) => void;
  readonly onApplySectionPlane?: (section: BarocadRenderSectionSpec | null) => void;
  readonly onApplyBodyTransforms?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onApplyFlexPipeBodies?: (overrides: Map<number, BodyResult> | null) => void;
  readonly onRunFea: (study?: BarocadStudySpec) => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly hiddenBodyKeys?: ReadonlySet<string>;
  readonly isolatedBodyKeys?: ReadonlySet<string>;
  readonly onChangePartFilters?: (next: {
    readonly hiddenKeys: ReadonlySet<string>;
    readonly isolatedKeys: ReadonlySet<string>;
  }) => void;
  readonly onClearMeasure?: () => void;
  readonly onClearBedPreview?: () => void;
  readonly onResetView: () => void;
  readonly onSetCameraView?: (preset: BuildCameraPreset) => void;
  readonly onTurntableChange?: (active: boolean) => void;
  readonly onCaptureViewportPng: () => Promise<string | null>;
  readonly onCaptureViewportSnapshot?: () => Promise<ViewportSnapshot | null>;
  readonly onNotify: (title: string, hint: string) => void;
}

export function useBuildModeController(opts: UseBuildModeControllerOptions) {
  const {
    fileName, doc, bodies, fullBodies, viewportRef, render, canUndo, canRedo,
    simulationOutcome, onCommitDoc, onCommitRender, onPreviewStreamingDoc,
    onNewBuild, onUndo, onRedo, onExplodeFactor, onApplySectionPlane,
    onApplyBodyTransforms, onApplyFlexPipeBodies, onRunFea, onExportStep, onExportThreeMf, onExportStl,
    onExportDxf, hiddenBodyKeys, isolatedBodyKeys, onChangePartFilters,
    onClearMeasure, onClearBedPreview, onResetView, onSetCameraView,
    onTurntableChange, onCaptureViewportPng, onCaptureViewportSnapshot, onNotify,
  } = opts;

  const t = useStudioT();
  const locale = useStudioLocale();
  const [connection, setConnection] = useState<BuildChatConnectionState>({ mode: 'local-instant' });
  const [reconnecting, setReconnecting] = useState(false);
  const [activeTab, setActiveTab] = useState<BuildTab>('view');
  const [samplesOpenRequestNonce, setSamplesOpenRequestNonce] = useState(0);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [messages, setMessages] = useState<readonly BuildChatMessage[]>([]);
  const [feaRunning, setFeaRunning] = useState(false);
  const [currentBarocadSource, setCurrentBarocadSource] = useState<string | null>(null);
  const [printerBedPreset, setPrinterBedPreset] =
    useState<BuildPrinterBedPresetId>('standard-256');
  const lookPresetSetterRef = useRef<(preset: BuildLookPreset) => void>(() => {});
  const pendingAutoFrameBridgeRef = useRef(false);
  const onResetViewBridgeRef = useRef(onResetView);
  onResetViewBridgeRef.current = onResetView;

  const stability = useMemo(() => computeStabilitySummary(bodies), [bodies]);
  const buildPlate = useMemo(
    () => computeBuildPlateSummary(bodies, findBuildPrinterBedPreset(printerBedPreset).dims),
    [bodies, printerBedPreset],
  );
  const assemblySteps = useMemo(
    () => doc.nodes.map((node, idx) => formatTreeFeatureLabel(featureLabel(node, idx, doc.nodes), locale)),
    [doc.nodes, locale],
  );

  const {
    partItems,
    hasActivePartFilter,
    handleTogglePartHidden,
    handleTogglePartIsolate,
    handleTogglePartGroupHidden,
    handleTogglePartGroupIsolate,
    handleShowAllParts,
  } = useBuildPartFilters({
    bodies,
    doc,
    render,
    hiddenBodyKeys,
    isolatedBodyKeys,
    onChangePartFilters,
    t,
  });

  const activeStressSource = currentBarocadSource ?? (doc.nodes.length > 0 ? `doc:${doc.nodes.length}` : null);
  const recommendedLoadCases = useMemo(() => {
    const spec = [...messages].reverse().find(m => m.architectSpec)?.architectSpec;
    return parseArchitectLoadCases(spec);
  }, [messages]);
  const {
    compiledMates, compiledGears, compiledFlexPipes, compiledInstances,
    mateValues, clampedMates, matePlaying,
    compiledStudies, stressEvaluatedSource, stressIsStale, activeLoadCaseId, recordStressEvaluated, markStressStale,
    tryStatusNote, pushLoadKg, physicsMode, physicsTipped,
    syncCompiledMatesAndStudies, handleSetPushLoadKg, handlePlayGravity,
    handlePushTest, handleResetPhysics, handleSetMateValue, handleToggleMatePlaying, resetMatesAndPhysics,
  } = useBuildMatesAndPhysics({
    doc,
    bodies, activeStressSource, hasStressResult: Boolean(simulationOutcome?.ok),
    onApplyBodyTransforms,
    onApplyFlexPipeBodies,
    onResetView,
    t,
  });

  const {
    historyVersion,
    setHistoryVersion,
    versionSnapshots,
    activeVersionId,
    activeVersionNumber,
    recordVersionSnapshot,
    handleRestoreVersion,
    resetVersionHistory,
  } = useBuildVersionHistory({
    doc,
    render,
    bodyCount: bodies.length,
    compiledGears,
    compiledFlexPipes,
    compiledInstances,
    pendingAutoFrameRef: pendingAutoFrameBridgeRef,
    onResetViewRef: onResetViewBridgeRef,
    onCommitDoc,
    onCommitRender,
    onSetLookPreset: preset => lookPresetSetterRef.current(preset),
    onSetCurrentBarocadSource: setCurrentBarocadSource,
    onSyncCompiledMatesAndStudies: syncCompiledMatesAndStudies,
    onShowAllParts: handleShowAllParts,
    onNotify,
    t,
  });

  const stage = useBuildStageControls({
    doc,
    bodies,
    render,
    canUndo,
    canRedo,
    currentBarocadSource,
    compiledMates,
    compiledStudies,
    setMessages,
    recordVersionSnapshot,
    onCommitRender,
    onUndo,
    onRedo,
    onResetView,
    onSetCameraView,
    onTurntableChange,
    onCaptureViewportPng,
    t,
  });
  lookPresetSetterRef.current = stage.setLookPreset;

  // Keep auto-frame flag synchronized when version restore sets the bridge ref
  useEffect(() => {
    if (pendingAutoFrameBridgeRef.current) {
      stage.pendingAutoFrameRef.current = true;
      pendingAutoFrameBridgeRef.current = false;
    }
  });

  useEffect(() => {
    let alive = true;
    void probeBuildChatConnection().then(state => {
      if (alive) setConnection(state);
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleRunStressTest = useCallback((studyOverride?: BarocadStudySpec, loadCaseId?: string | null) => {
    if (bodies.length === 0) {
      onNotify(t('buildMode.tab.stress'), t('buildMode.stress.noBody'));
      return;
    }
    const activeLc = loadCaseId === undefined && activeLoadCaseId ? recommendedLoadCases.find(c => c.id === activeLoadCaseId) : undefined;
    const study = studyOverride ?? (activeLc ? buildStudySpecFromRecommendedLoadCase(activeLc, compiledStudies[0]) : compiledStudies[0]);
    setFeaRunning(true);
    onRunFea(study);
    recordStressEvaluated(activeStressSource, loadCaseId === undefined ? activeLoadCaseId : loadCaseId);
    window.setTimeout(() => setFeaRunning(false), 320);
  }, [activeLoadCaseId, activeStressSource, bodies.length, compiledStudies, onNotify, onRunFea, recommendedLoadCases, recordStressEvaluated, t]);
  const handleSelectLoadCase = useCallback((lc: BuildRecommendedLoadCase) => {
    handleRunStressTest(buildStudySpecFromRecommendedLoadCase(lc, compiledStudies[0]), lc.id);
    onNotify(t('buildMode.tab.stress'), t('buildMode.stress.appliedLoadCaseToast', { kind: t(`buildMode.stress.loadKind.${lc.kind}`), force: lc.forceN, axis: lc.axis.toUpperCase() }));
  }, [compiledStudies, handleRunStressTest, onNotify, t]);

  const handleReconnectChat = useCallback(async (): Promise<BuildChatConnectionState> => {
    setReconnecting(true);
    try {
      const nextState = await probeBuildChatConnection();
      setConnection(nextState);
      if (nextState.mode === 'gemini-live') {
        onNotify(t('buildMode.offline.reconnect'), t('buildMode.offline.reconnectedToast'));
      } else {
        onNotify(t('buildMode.offline.title'), t('buildMode.offline.stillOfflineToast'));
      }
      return nextState;
    } finally {
      setReconnecting(false);
    }
  }, [onNotify, t]);

  const handleOpenSamplesDrawer = useCallback(() => {
    setSamplesOpenRequestNonce(n => n + 1);
  }, []);

  const {
    streaming,
    activeToolLabel, streamingStageLabel, intentMode, setIntentMode,
    streamingSculptLabel, autoRefineEnabled, handleToggleAutoRefine,
    handleSendPrompt,
    handleStopStreaming,
    handleSelfImproveBarocad,
    handleUpdateBarocadParam,
    handleEditBarocadSource,
    handleDecompileCurrentDoc,
    handleDownloadBarocad,
    handleImportBarocadFile,
    handleLoadBarocadSample,
    resetBarocadSession,
  } = useBuildBarocadActions({
    fileName,
    doc,
    bodies,
    render,
    connection,
    currentBarocadSource,
    setCurrentBarocadSource,
    lookPreset: stage.lookPreset,
    setLookPreset: stage.setLookPreset,
    setActiveTab,
    setTurntableActive: stage.setTurntableActive,
    setDraftPrompt,
    activePin: stage.activePin,
    setActivePinId: stage.setActivePinId,
    messages,
    setMessages,
    compiledMates,
    compiledStudies,
    syncCompiledMatesAndStudies,
    recordVersionSnapshot,
    setHistoryVersion,
    handleShowAllParts,
    handlePlayGravity,
    handleRunStressTest,
    captureBefore: stage.captureBefore,
    pendingAutoFrameRef: stage.pendingAutoFrameRef,
    onResetViewRef: stage.onResetViewRef,
    onCommitDoc,
    onCommitRender,
    onPreviewStreamingDoc,
    onApplySectionPlane,
    viewportRef,
    onCaptureViewportSnapshot,
    onExportStep,
    onExportThreeMf,
    onExportStl,
    onExportDxf,
    onNotify,
    locale,
    t,
  });

  const replay = useBuildProgressiveReplay({
    doc,
    fileName,
    fullBodies: fullBodies ?? bodies,
    viewportRef,
    locale,
    streaming,
    setActiveTab,
    onSuspendTurntable: () => stage.setTurntableActive(false),
    onPreviewStreamingDoc,
  });

  const handleChangeTab = useCallback(
    (nextTab: BuildTab) => {
      setActiveTab(nextTab);
      stage.setPinDropArmed(false);
      if (nextTab === 'stress' && !simulationOutcome && bodies.length > 0) {
        handleRunStressTest();
      }
    },
    [bodies.length, handleRunStressTest, simulationOutcome, stage],
  );

  const handleApplyReinforceFillet = useCallback(() => {
    const result = tryApplyIncrementalDocModification(doc, bodies, 'fillet 1.5mm');
    if (!result) {
      onNotify(t('buildMode.tab.stress'), t('buildMode.reply.modifyFailed', { op: 'fillet' }));
      return;
    }
    onCommitDoc(result.doc);
    markStressStale();
    const evalNext = getOrEvaluateStudioDoc(result.doc);
    const nextBodies = evalNext.ok ? evalNext.bodies : bodies;
    recordVersionSnapshot({
      label: `fillet ${result.valueMm} mm`,
      doc: result.doc,
      render,
      bodyCount: nextBodies.length,
      barocadSource: currentBarocadSource,
      lookPreset: stage.lookPreset,
      mates: compiledMates,
      studies: compiledStudies,
    });
    onNotify(t('buildMode.tab.stress'), t('buildMode.stress.applied'));
    setMessages(prev => [
      ...prev,
      {
        id: `reinforce-${Date.now()}`,
        role: 'assistant',
        text: t('buildMode.stress.applied'),
        specDiffs: [{ param: 'fillet', from: '0', to: String(result.valueMm), unit: 'mm' }],
        verificationPills: computeBuildVerificationPills(nextBodies, t),
        timestamp: Date.now(),
      },
    ]);
  }, [
    bodies,
    compiledMates,
    compiledStudies,
    currentBarocadSource,
    doc,
    onCommitDoc,
    onNotify,
    recordVersionSnapshot,
    render,
    stage.lookPreset,
    t,
  ]);

  const handleNewBuild = useCallback(() => {
    replay.handleCloseReplay();
    onNewBuild();
    handleShowAllParts();
    onClearMeasure?.();
    onClearBedPreview?.();
    setMessages([]);
    stage.resetStageControls();
    onExplodeFactor(0);
    resetVersionHistory();
    resetBarocadSession();
    resetMatesAndPhysics();
  }, [
    handleShowAllParts,
    onClearBedPreview,
    onClearMeasure,
    onExplodeFactor,
    onNewBuild,
    replay,
    resetBarocadSession,
    resetMatesAndPhysics,
    resetVersionHistory,
    stage,
  ]);

  return {
    connection,
    reconnecting,
    samplesOpenRequestNonce,
    handleReconnectChat,
    handleOpenSamplesDrawer,
    streaming,
    activeToolLabel, streamingStageLabel, intentMode, setIntentMode,
    streamingSculptLabel, autoRefineEnabled, handleToggleAutoRefine,
    handleStopStreaming,
    canReplay: replay.canReplay,
    replayOpen: replay.replayOpen,
    replayPlaying: replay.replayPlaying,
    blueprintShowreel: replay.blueprintShowreel,
    replayStepIdx: replay.replayStepIdx,
    replayStepNumber: replay.replayStepNumber,
    replayTotalSteps: replay.replayTotalSteps,
    replayStepLabel: replay.replayStepLabel,
    handleStartReplay: replay.handleStartReplay,
    handleToggleViewReplay: replay.handleToggleViewReplay,
    handleToggleReplayPlay: replay.handleToggleReplayPlay,
    handleToggleBlueprintShowreel: replay.handleToggleBlueprintShowreel,
    handleNotifyUserCameraInteract: replay.handleNotifyUserCameraInteract,
    handleScrubReplayStep: replay.handleScrubReplayStep,
    handleCloseReplay: replay.handleCloseReplay,
    activeTab,
    lookPreset: stage.lookPreset,
    explodePct: stage.explodePct,
    pinDropArmed: stage.pinDropArmed,
    pins: stage.pins,
    activePin: stage.activePin,
    activePinId: stage.activePinId,
    beforeSnapshotUrl: stage.beforeSnapshotUrl,
    splitCompareOpen: stage.splitCompareOpen,
    turntableActive: stage.turntableActive,
    activeCameraPreset: stage.activeCameraPreset,
    printerBedPreset,
    setPrinterBedPreset,
    partItems,
    compiledInstances,
    hasActivePartFilter,
    handleTogglePartHidden, handleTogglePartIsolate,
    handleTogglePartGroupHidden, handleTogglePartGroupIsolate,
    handleShowAllParts,
    versionSnapshots,
    activeVersionId,
    activeVersionNumber,
    handleRestoreVersion,
    draftPrompt,
    messages,
    tryStatusNote,
    feaRunning,
    historyVersion,
    currentBarocadSource,
    compiledMates,
    mateValues,
    clampedMates,
    matePlaying,
    compiledStudies, stressEvaluatedSource, stressIsStale, activeLoadCaseId, recommendedLoadCases, handleSelectLoadCase,
    pushLoadKg,
    physicsMode,
    physicsTipped,
    handleSetPushLoadKg,
    stability,
    buildPlate,
    assemblySteps,
    setDraftPrompt,
    setActivePinId: stage.setActivePinId,
    setPinDropArmed: stage.setPinDropArmed,
    setExplodePct: stage.setExplodePct,
    handleChangeTab,
    handleSendPrompt,
    handleNewBuild,
    handleSelectLookPreset: stage.handleSelectLookPreset,
    handleChangePartMaterial: stage.handleChangePartMaterial,
    handleChangePartGroupMaterial: stage.handleChangePartGroupMaterial,
    handleSelectVariant: stage.handleSelectVariant,
    handleToggleCritiqueItem: stage.handleToggleCritiqueItem,
    handleApplyCritique: stage.handleApplyCritique,
    handlePlacePin: stage.handlePlacePin,
    handleToggleSplitCompare: stage.handleToggleSplitCompare,
    handleToggleTurntable: stage.handleToggleTurntable,
    handleSetCameraView: stage.handleSetCameraView,
    handlePlayGravity,
    handlePushTest,
    handleResetPhysics,
    handleSetMateValue,
    handleToggleMatePlaying,
    handleRunStressTest,
    handleApplyReinforceFillet,
    handleUpdateBarocadParam,
    handleEditBarocadSource,
    handleSelfImproveBarocad,
    handleDecompileCurrentDoc,
    handleDownloadBarocad,
    handleImportBarocadFile,
    handleLoadBarocadSample,
  };
}
