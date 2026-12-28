import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import type { ViewportHandle } from '../viewport/view/viewportTypes';
import type { BarocadRenderSectionSpec, BarocadStudySpec } from './barocadCompiler';
import type { BuildCameraPreset } from './buildModeTypes';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { BuildChatPane } from './BuildChatPane';
import { BuildArtifactStage } from './BuildArtifactStage';
import { useBuildModeController } from './useBuildModeController';

export interface BarocssBuildWorkspaceProps {
  readonly fileName: string;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly fullBodies?: readonly BodyResult[];
  readonly viewportRef?: RefObject<ViewportHandle | null>;
  readonly render: RenderSettings;
  readonly viewport: ReactNode;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly sectionActive: boolean;
  readonly measureActive?: boolean;
  readonly measureReadoutLabel?: string | null;
  readonly onToggleMeasure?: () => void;
  readonly onClearMeasure?: () => void;
  readonly hiddenBodyKeys?: ReadonlySet<string>;
  readonly isolatedBodyKeys?: ReadonlySet<string>;
  readonly onChangePartFilters?: (next: {
    readonly hiddenKeys: ReadonlySet<string>;
    readonly isolatedKeys: ReadonlySet<string>;
  }) => void;
  readonly bedPreviewActive?: boolean;
  readonly onToggleBedPreview?: () => void;
  readonly onClearBedPreview?: () => void;
  readonly simulationOutcome: StudioSimulationOutcome | null;
  readonly onCommitDoc: (nextDoc: StudioDoc) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
  readonly onNewBuild: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onExplodeFactor: (factor: number) => void;
  readonly onToggleSection: () => void;
  readonly onApplySectionPlane?: (section: BarocadRenderSectionSpec | null) => void;
  readonly onApplyBodyTransforms?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onApplyFlexPipeBodies?: (overrides: Map<number, BodyResult> | null) => void;
  readonly onRunFea: (study?: BarocadStudySpec) => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly onImportFile: (file: File) => void;
  readonly onResetView: () => void;
  readonly onSetCameraView?: (preset: BuildCameraPreset) => void;
  readonly onTurntableChange?: (active: boolean) => void;
  readonly onCaptureViewportPng: () => Promise<string | null>;
  readonly onCaptureViewportSnapshot?: () => Promise<ViewportSnapshot | null>;
  readonly onExitToCad: () => void;
  readonly onNotify: (title: string, hint: string) => void;
}

export function BarocssBuildWorkspace({
  fileName,
  doc,
  bodies,
  fullBodies,
  viewportRef,
  render,
  viewport,
  canUndo,
  canRedo,
  sectionActive,
  measureActive = false,
  measureReadoutLabel = null,
  onToggleMeasure,
  onClearMeasure,
  hiddenBodyKeys,
  isolatedBodyKeys,
  onChangePartFilters,
  bedPreviewActive = false,
  onToggleBedPreview,
  onClearBedPreview,
  simulationOutcome,
  onCommitDoc,
  onCommitRender,
  onPreviewStreamingDoc,
  onNewBuild,
  onUndo,
  onRedo,
  onExplodeFactor,
  onToggleSection,
  onApplySectionPlane,
  onApplyBodyTransforms,
  onApplyFlexPipeBodies,
  onRunFea,
  onExportStep,
  onExportThreeMf,
  onExportStl,
  onExportDxf,
  onImportFile,
  onResetView,
  onSetCameraView,
  onTurntableChange,
  onCaptureViewportPng,
  onCaptureViewportSnapshot,
  onExitToCad,
  onNotify,
}: BarocssBuildWorkspaceProps) {
  const t = useStudioT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chatPct, setChatPct] = useState(24);

  // Activate studio Product PBR (5-panel softbox IBL, 16-tap AO, contact shadow, ACES Filmic) in 3D Build Mode
  useEffect(() => {
    const vp = viewportRef?.current;
    if (!vp?.setRenderStyle) return;
    const prev = vp.getRenderStyle?.() ?? 'cad';
    vp.setRenderStyle('product');
    return () => {
      viewportRef?.current?.setRenderStyle?.(prev);
    };
  }, [viewportRef]);

  const ctrl = useBuildModeController({
    fileName,
    doc,
    bodies,
    fullBodies: fullBodies ?? bodies,
    viewportRef,
    render,
    canUndo,
    canRedo,
    simulationOutcome,
    onCommitDoc,
    onCommitRender,
    onPreviewStreamingDoc,
    onNewBuild,
    onUndo,
    onRedo,
    onExplodeFactor,
    onApplySectionPlane,
    onApplyBodyTransforms,
    onApplyFlexPipeBodies,
    onRunFea,
    onExportStep,
    onExportThreeMf,
    onExportStl,
    onExportDxf,
    hiddenBodyKeys,
    isolatedBodyKeys,
    onChangePartFilters,
    onClearMeasure,
    onClearBedPreview,
    onResetView,
    onSetCameraView,
    onTurntableChange,
    onCaptureViewportPng,
    onCaptureViewportSnapshot,
    onNotify,
  });

  const handleDividerPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const onMove = (e: globalThis.PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = Math.max(20, Math.min(44, ((e.clientX - rect.left) / rect.width) * 100));
      setChatPct(pct);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const latestFailedBarocadSource =
    [...ctrl.messages].reverse().find(m => m.failedBarocad)?.failedBarocad?.source ?? null;

  return (
    <div
      ref={containerRef}
      className="flex h-screen w-screen overflow-hidden bg-[#0f1116] text-[#e6eaf2]"
      data-barocss-build-workspace="true"
    >
      <div
        className="h-full min-w-[280px] max-w-[520px] shrink-0 overflow-hidden"
        style={{ width: `${chatPct}%` }}
      >
        <BuildChatPane
          fileName={fileName}
          versionNumber={ctrl.activeVersionNumber}
          versionSnapshots={ctrl.versionSnapshots}
          activeVersionId={ctrl.activeVersionId}
          onRestoreVersion={ctrl.handleRestoreVersion}
          featureCount={doc.nodes.length}
          canUndo={canUndo}
          connection={ctrl.connection}
          reconnecting={ctrl.reconnecting}
          onReconnectChat={() => void ctrl.handleReconnectChat()}
          streaming={ctrl.streaming}
          onStopStreaming={ctrl.handleStopStreaming}
          autoRefineEnabled={ctrl.autoRefineEnabled}
          onToggleAutoRefine={ctrl.handleToggleAutoRefine}
          activeToolLabel={ctrl.activeToolLabel}
          streamingStageLabel={ctrl.streamingStageLabel}
          intentMode={ctrl.intentMode}
          onIntentModeChange={ctrl.setIntentMode}
          streamingSculptLabel={ctrl.streamingSculptLabel}
          samplesOpenRequestNonce={ctrl.samplesOpenRequestNonce}
          onOpenCodeTab={() => ctrl.handleChangeTab('code')}
          messages={ctrl.messages}
          activePin={ctrl.activePin}
          draftPrompt={ctrl.draftPrompt}
          onDraftPromptChange={ctrl.setDraftPrompt}
          onSendPrompt={ctrl.handleSendPrompt}
          onNewBuild={ctrl.handleNewBuild}
          onUndo={onUndo}
          onClearActivePin={() => ctrl.setActivePinId(null)}
          onImportFile={file => {
            if (/\.barocad$/i.test(file.name)) {
              ctrl.handleImportBarocadFile(file);
            } else {
              onImportFile(file);
            }
          }}
          onNotify={onNotify}
          onSelectVariant={ctrl.handleSelectVariant}
          onRefineVariant={variant => ctrl.setDraftPrompt(`${variant.title}: `)}
          onToggleCritiqueItem={ctrl.handleToggleCritiqueItem}
          onApplyCritique={ctrl.handleApplyCritique}
          onUpdateBarocadParam={ctrl.handleUpdateBarocadParam}
          onEditBarocadSource={ctrl.handleEditBarocadSource}
          onSelfImproveBarocad={ctrl.handleSelfImproveBarocad}
          onDecompileCurrentDoc={ctrl.handleDecompileCurrentDoc}
          onDownloadBarocad={ctrl.handleDownloadBarocad}
          onLoadBarocadSample={ctrl.handleLoadBarocadSample}
          canReplay={ctrl.canReplay}
          onReplayBarocad={ctrl.handleStartReplay}
        />
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        onPointerDown={handleDividerPointerDown}
        className="w-1 shrink-0 cursor-col-resize bg-[#1c212e] transition-colors hover:bg-[#3b82f6]/60"
      />

      <BuildArtifactStage
        activeTab={ctrl.activeTab}
        onChangeTab={ctrl.handleChangeTab}
        viewport={viewport}
        fileName={fileName}
        activeBodies={bodies}
        fullBodies={fullBodies ?? bodies}
        viewportRef={viewportRef}
        lookPreset={ctrl.lookPreset}
        onSelectLookPreset={ctrl.handleSelectLookPreset}
        explodePct={ctrl.explodePct}
        onExplodeChange={pct => {
          ctrl.setExplodePct(pct);
          onExplodeFactor(pct / 100);
        }}
        sectionActive={sectionActive}
        onToggleSection={onToggleSection}
        pinDropArmed={ctrl.pinDropArmed}
        onTogglePinDrop={() => {
          if (!ctrl.pinDropArmed) onClearMeasure?.();
          ctrl.setPinDropArmed(v => !v);
        }}
        pins={ctrl.pins}
        activePinId={ctrl.activePinId}
        onPlacePin={ctrl.handlePlacePin}
        onSelectPin={pin => ctrl.setActivePinId(pin.id)}
        beforeSnapshotUrl={ctrl.beforeSnapshotUrl}
        splitCompareOpen={ctrl.splitCompareOpen}
        onToggleSplitCompare={ctrl.handleToggleSplitCompare}
        turntableActive={ctrl.turntableActive}
        onToggleTurntable={ctrl.handleToggleTurntable}
        measureActive={measureActive}
        measureReadoutLabel={measureReadoutLabel}
        onToggleMeasure={() => {
          if (!measureActive) ctrl.setPinDropArmed(false);
          onToggleMeasure?.();
        }}
        partItems={ctrl.partItems}
        compiledInstances={ctrl.compiledInstances}
        hasActivePartFilter={ctrl.hasActivePartFilter}
        onTogglePartIsolate={ctrl.handleTogglePartIsolate}
        onTogglePartHidden={ctrl.handleTogglePartHidden}
        onTogglePartGroupIsolate={ctrl.handleTogglePartGroupIsolate}
        onTogglePartGroupHidden={ctrl.handleTogglePartGroupHidden}
        onChangePartMaterial={ctrl.handleChangePartMaterial}
        onChangePartGroupMaterial={ctrl.handleChangePartGroupMaterial}
        onShowAllParts={ctrl.handleShowAllParts}
        activeCameraPreset={ctrl.activeCameraPreset}
        onSetCameraView={ctrl.handleSetCameraView}
        onResetView={onResetView}
        canReplay={ctrl.canReplay}
        replayOpen={ctrl.replayOpen}
        replayPlaying={ctrl.replayPlaying}
        blueprintShowreel={ctrl.blueprintShowreel}
        replayStepNumber={ctrl.replayStepNumber}
        replayTotalSteps={ctrl.replayTotalSteps}
        replayStepLabel={ctrl.replayStepLabel}
        onToggleViewReplay={ctrl.handleToggleViewReplay}
        onToggleReplayPlay={ctrl.handleToggleReplayPlay}
        onToggleBlueprintShowreel={ctrl.handleToggleBlueprintShowreel}
        onViewportUserCameraInteract={ctrl.handleNotifyUserCameraInteract}
        onScrubReplayStep={ctrl.handleScrubReplayStep}
        onCloseReplay={ctrl.handleCloseReplay}
        stability={ctrl.stability}
        tryStatusNote={ctrl.tryStatusNote}
        pushLoadKg={ctrl.pushLoadKg}
        physicsMode={ctrl.physicsMode}
        physicsTipped={ctrl.physicsTipped}
        onPushLoadChange={ctrl.handleSetPushLoadKg}
        onPlayGravity={ctrl.handlePlayGravity}
        onPushTest={ctrl.handlePushTest}
        onResetPhysics={ctrl.handleResetPhysics}
        mates={ctrl.compiledMates}
        mateValues={ctrl.mateValues}
        clampedMates={ctrl.clampedMates}
        matePlaying={ctrl.matePlaying}
        onMateValueChange={ctrl.handleSetMateValue}
        onToggleMatePlaying={ctrl.handleToggleMatePlaying}
        studies={ctrl.compiledStudies}
        recommendedLoadCases={ctrl.recommendedLoadCases}
        activeLoadCaseId={ctrl.activeLoadCaseId}
        stressIsStale={ctrl.stressIsStale}
        onSelectLoadCase={ctrl.handleSelectLoadCase}
        simulationOutcome={simulationOutcome}
        feaRunning={ctrl.feaRunning}
        onRunStressTest={ctrl.handleRunStressTest}
        onApplyReinforceFillet={ctrl.handleApplyReinforceFillet}
        buildPlate={ctrl.buildPlate}
        printerBedPreset={ctrl.printerBedPreset}
        onSelectPrinterBedPreset={ctrl.setPrinterBedPreset}
        bedPreviewActive={bedPreviewActive}
        onToggleBedPreview={onToggleBedPreview}
        assemblySteps={ctrl.assemblySteps}
        onExportStep={onExportStep}
        onExportThreeMf={onExportThreeMf}
        onExportStl={onExportStl}
        onExportDxf={onExportDxf}
        onExportBarocad={() => ctrl.handleDownloadBarocad()}
        canExportBarocad={Boolean(ctrl.currentBarocadSource) || doc.nodes.length > 0}
        currentBarocadSource={ctrl.currentBarocadSource ?? latestFailedBarocadSource}
        hasDocNodes={doc.nodes.length > 0}
        renderSettings={render}
        liveAiConnected={ctrl.connection.mode === 'gemini-live'}
        streaming={ctrl.streaming}
        onApplyBarocadSource={nextSource => {
          const targetId = [...ctrl.messages].reverse().find(m => m.barocad)?.id ?? '';
          return ctrl.handleEditBarocadSource(targetId, nextSource);
        }}
        onPreviewStreamingDoc={onPreviewStreamingDoc}
        onDecompileCurrentDoc={ctrl.handleDecompileCurrentDoc}
        onDownloadBarocad={ctrl.handleDownloadBarocad}
        onImportBarocadFile={ctrl.handleImportBarocadFile}
        onOpenSamples={ctrl.handleOpenSamplesDrawer}
        onFixCodeWithAi={(source, err) => {
          ctrl.handleSendPrompt(
            `${t('buildMode.code.fixWithAiPrompt', { error: err })}\n\n\`\`\`barocad\n${source}\n\`\`\``,
          );
        }}
        onNotify={onNotify}
        onExitToCad={onExitToCad}
      />
    </div>
  );
}
