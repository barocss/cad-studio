import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import type { ViewportHandle } from '../viewport/view/viewportTypes';
import type {
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadStudySpec,
} from './barocadCompiler';
import type { MateCollisionClampEntry } from './barocadRuntimeWiring';
import type { BuildRecommendedLoadCase } from './buildArchitectPrompt';
import { BuildBlueprintShowreelOverlay } from './BuildBlueprintShowreelOverlay';
import { BuildCodeWorkbench } from './BuildCodeWorkbench';
import type { BuildPartMaterialPresetId } from './buildLookPresets';
import type {
  BuildBarocadEditResult,
  BuildCameraPreset,
  BuildLookPreset,
  BuildPin,
  BuildPlateSummary,
  BuildPrinterBedPresetId,
  BuildStabilitySummary,
  BuildTab,
} from './buildModeTypes';
import type { BuildPartSummaryItem } from './BuildPartsAndVersionsPopover';
import { BuildPathTraceOverlay } from './BuildPathTraceOverlay';
import { BuildStagePills } from './BuildStagePills';
import type { BuildPhysicsMode } from './controller/buildPhysicsSandbox';

export interface BuildArtifactStageProps {
  readonly activeTab: BuildTab;
  readonly onChangeTab: (tab: BuildTab) => void;
  readonly viewport: ReactNode;
  readonly fileName?: string;
  readonly activeBodies?: readonly BodyResult[];
  readonly fullBodies?: readonly BodyResult[];
  readonly viewportRef?: RefObject<ViewportHandle | null>;
  readonly lookPreset: BuildLookPreset;
  readonly onSelectLookPreset: (preset: BuildLookPreset) => void;
  readonly explodePct: number;
  readonly onExplodeChange: (pct: number) => void;
  readonly sectionActive: boolean;
  readonly onToggleSection: () => void;
  readonly pinDropArmed: boolean;
  readonly onTogglePinDrop: () => void;
  readonly pins: readonly BuildPin[];
  readonly activePinId: string | null;
  readonly onPlacePin: (screenX: number, screenY: number) => void;
  readonly onSelectPin: (pin: BuildPin) => void;
  readonly beforeSnapshotUrl: string | null;
  readonly splitCompareOpen: boolean;
  readonly onToggleSplitCompare: () => void;
  readonly turntableActive?: boolean;
  readonly onToggleTurntable?: () => void;
  readonly measureActive?: boolean;
  readonly measureReadoutLabel?: string | null;
  readonly onToggleMeasure?: () => void;
  readonly partItems?: readonly BuildPartSummaryItem[];
  readonly compiledInstances?: readonly BarocadInstanceSpec[];
  readonly hasActivePartFilter?: boolean;
  readonly onTogglePartIsolate?: (bodyKey: string) => void;
  readonly onTogglePartHidden?: (bodyKey: string) => void;
  readonly onTogglePartGroupIsolate?: (bodyKeys: readonly string[]) => void;
  readonly onTogglePartGroupHidden?: (bodyKeys: readonly string[]) => void;
  readonly onChangePartMaterial?: (
    bodyKey: string,
    presetId: BuildPartMaterialPresetId,
  ) => void;
  readonly onChangePartGroupMaterial?: (
    bodyKeys: readonly string[],
    presetId: BuildPartMaterialPresetId,
    groupLabel: string,
  ) => void;
  readonly onShowAllParts?: () => void;
  readonly activeCameraPreset?: BuildCameraPreset | null;
  readonly onSetCameraView?: (preset: BuildCameraPreset) => void;
  readonly onResetView: () => void;
  readonly canReplay?: boolean;
  readonly replayOpen?: boolean;
  readonly replayPlaying?: boolean;
  readonly blueprintShowreel?: boolean;
  readonly replayStepNumber?: number;
  readonly replayTotalSteps?: number;
  readonly replayStepLabel?: string;
  readonly onToggleViewReplay?: () => void;
  readonly onToggleReplayPlay?: () => void;
  readonly onToggleBlueprintShowreel?: () => void;
  readonly onViewportUserCameraInteract?: () => void;
  readonly onScrubReplayStep?: (stepNumber: number) => void;
  readonly onCloseReplay?: () => void;
  readonly stability: BuildStabilitySummary;
  readonly tryStatusNote: string | null;
  readonly pushLoadKg?: number;
  readonly physicsMode?: BuildPhysicsMode;
  readonly physicsTipped?: boolean;
  readonly onPushLoadChange?: (kg: number) => void;
  readonly onPlayGravity: () => void;
  readonly onPushTest: () => void;
  readonly onResetPhysics: () => void;
  readonly mates?: readonly BarocadMateSpec[];
  readonly mateValues?: Readonly<Record<string, number>>;
  readonly clampedMates?: Readonly<Record<string, MateCollisionClampEntry>>;
  readonly matePlaying?: boolean;
  readonly onMateValueChange?: (mateId: string, value: number) => void;
  readonly onToggleMatePlaying?: () => void;
  readonly studies?: readonly BarocadStudySpec[];
  readonly recommendedLoadCases?: readonly BuildRecommendedLoadCase[];
  readonly activeLoadCaseId?: string | null;
  readonly stressIsStale?: boolean;
  readonly onSelectLoadCase?: (loadCase: BuildRecommendedLoadCase) => void;
  readonly simulationOutcome: StudioSimulationOutcome | null;
  readonly feaRunning: boolean;
  readonly onRunStressTest: () => void;
  readonly onApplyReinforceFillet: () => void;
  readonly buildPlate: BuildPlateSummary;
  readonly printerBedPreset?: BuildPrinterBedPresetId;
  readonly onSelectPrinterBedPreset?: (presetId: BuildPrinterBedPresetId) => void;
  readonly bedPreviewActive?: boolean;
  readonly onToggleBedPreview?: () => void;
  readonly assemblySteps: readonly string[];
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly onExportBarocad?: () => void;
  readonly canExportBarocad?: boolean;
  readonly currentBarocadSource?: string | null;
  readonly hasDocNodes?: boolean;
  readonly renderSettings?: RenderSettings;
  readonly liveAiConnected?: boolean;
  readonly streaming?: boolean;
  readonly onApplyBarocadSource?: (nextSource: string) => BuildBarocadEditResult;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
  readonly onDecompileCurrentDoc?: () => void;
  readonly onDownloadBarocad?: (source: string) => void;
  readonly onImportBarocadFile?: (file: File) => void;
  readonly onOpenSamples?: () => void;
  readonly onFixCodeWithAi?: (source: string, errorMessage: string) => void;
  readonly onNotify?: (title: string, hint: string) => void;
  readonly onExitToCad: () => void;
}

export function BuildArtifactStage({
  activeTab,
  onChangeTab,
  viewport,
  fileName = '',
  activeBodies = [],
  fullBodies = [],
  viewportRef,
  lookPreset,
  onSelectLookPreset,
  explodePct,
  onExplodeChange,
  sectionActive,
  onToggleSection,
  pinDropArmed,
  onTogglePinDrop,
  pins,
  activePinId,
  onPlacePin,
  onSelectPin,
  beforeSnapshotUrl,
  splitCompareOpen,
  onToggleSplitCompare,
  turntableActive,
  onToggleTurntable,
  measureActive,
  measureReadoutLabel,
  onToggleMeasure,
  partItems,
  compiledInstances,
  hasActivePartFilter,
  onTogglePartIsolate,
  onTogglePartHidden,
  onTogglePartGroupIsolate,
  onTogglePartGroupHidden,
  onChangePartMaterial,
  onChangePartGroupMaterial,
  onShowAllParts,
  activeCameraPreset,
  onSetCameraView,
  onResetView,
  canReplay,
  replayOpen,
  replayPlaying,
  blueprintShowreel = true,
  replayStepNumber,
  replayTotalSteps,
  replayStepLabel,
  onToggleViewReplay,
  onToggleReplayPlay,
  onToggleBlueprintShowreel,
  onViewportUserCameraInteract,
  onScrubReplayStep,
  onCloseReplay,
  stability,
  tryStatusNote,
  pushLoadKg,
  physicsMode,
  physicsTipped,
  onPushLoadChange,
  onPlayGravity,
  onPushTest,
  onResetPhysics,
  mates,
  mateValues,
  clampedMates,
  matePlaying,
  onMateValueChange,
  onToggleMatePlaying,
  studies,
  recommendedLoadCases,
  activeLoadCaseId,
  stressIsStale,
  onSelectLoadCase,
  simulationOutcome,
  feaRunning,
  onRunStressTest,
  onApplyReinforceFillet,
  buildPlate,
  printerBedPreset,
  onSelectPrinterBedPreset,
  bedPreviewActive,
  onToggleBedPreview,
  assemblySteps,
  onExportStep,
  onExportThreeMf,
  onExportStl,
  onExportDxf,
  onExportBarocad,
  canExportBarocad,
  currentBarocadSource = null,
  hasDocNodes = false,
  renderSettings,
  liveAiConnected = false,
  streaming = false,
  onApplyBarocadSource,
  onPreviewStreamingDoc,
  onDecompileCurrentDoc,
  onDownloadBarocad,
  onImportBarocadFile,
  onOpenSamples,
  onFixCodeWithAi,
  onNotify,
  onExitToCad,
}: BuildArtifactStageProps) {
  const t = useStudioT();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  const [pathTraceOpen, setPathTraceOpen] = useState(false);
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const prevReplayOpenRef = useRef(Boolean(replayOpen));

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = () => setExportMenuOpen(false);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [exportMenuOpen]);

  // Only close the Parts popover when leaving View tab or when replay transitions closed -> open.
  useEffect(() => {
    const justOpenedReplay = Boolean(replayOpen) && !prevReplayOpenRef.current;
    prevReplayOpenRef.current = Boolean(replayOpen);
    if (activeTab !== 'view' || justOpenedReplay) {
      setPartsOpen(false);
      setPathTraceOpen(false);
    }
  }, [activeTab, replayOpen]);

  const handleTogglePathTrace = () => {
    setPathTraceOpen(prev => {
      const next = !prev;
      if (next) {
        setPartsOpen(false);
        if (replayOpen) onCloseReplay?.();
        if (splitCompareOpen) onToggleSplitCompare();
      }
      return next;
    });
  };

  const handleToggleParts = () => {
    const next = !partsOpen;
    if (next && replayOpen) {
      onCloseReplay?.();
    }
    setPartsOpen(next);
  };

  const handleStageOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!pinDropArmed || !stageRef.current) return;
    event.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0.05, Math.min(0.95, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0.08, Math.min(0.92, (event.clientY - rect.top) / rect.height));
    onPlacePin(x, y);
  };

  const handleSplitPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDraggingSplit(true);
    const updateFromClientX = (clientX: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = Math.max(5, Math.min(95, ((clientX - rect.left) / rect.width) * 100));
      setSplitPct(pct);
    };
    updateFromClientX(event.clientX);
    const onMove = (e: globalThis.PointerEvent) => updateFromClientX(e.clientX);
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const tabs: readonly { readonly id: BuildTab; readonly label: string }[] = [
    { id: 'view', label: t('buildMode.tab.view') },
    { id: 'try', label: t('buildMode.tab.try') },
    { id: 'stress', label: t('buildMode.tab.stress') },
    { id: 'build', label: t('buildMode.tab.build') },
    { id: 'code', label: t('buildMode.tab.code') },
  ];

  const effectiveReplayActiveBodies =
    replayOpen
    && (replayStepNumber ?? 1) < (replayTotalSteps ?? 0)
    && activeBodies === fullBodies
    && fullBodies.length > 1
      ? fullBodies.slice(0, 1)
      : activeBodies;

  const showCodeSplit = Boolean(activeTab === 'code' && onApplyBarocadSource && renderSettings);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raf = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      onResetView();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [showCodeSplit, onResetView]);

  const topBarContent = (
    <>
      <div className="pointer-events-auto inline-flex items-center rounded-xl border border-[#262c3d] bg-[#151821]/92 p-1 shadow-sm backdrop-blur-md">
        {tabs.map(tab => {
          const active = activeTab === tab.id;
          return (
            <Button
              key={tab.id}
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onChangeTab(tab.id)}
              data-build-tab={tab.id}
              className={
                active
                  ? 'h-7 rounded-lg border border-primary bg-primary/20 px-3 text-[12px] font-semibold text-white hover:bg-primary/25'
                  : 'h-7 rounded-lg border border-transparent px-3 text-[12px] font-medium text-[#94a3b8] hover:bg-transparent hover:text-white'
              }
            >
              {tab.label}
            </Button>
          );
        })}
      </div>

      <div className="pointer-events-auto flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExitToCad}
          title={t('buildMode.cadEditTip')}
          data-build-cad-edit-btn="true"
          className="h-8 gap-1.5 rounded-lg border-[#2a3142] bg-[#1a1f2c] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-primary/60 hover:text-white"
        >
          <Icon name="tune" small />
          <span>{t('buildMode.cadEdit')}</span>
        </Button>

        <div className="relative">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={event => {
              event.stopPropagation();
              setExportMenuOpen(prev => !prev);
            }}
            data-build-export-primary="true"
            className="h-8 gap-1.5 rounded-lg bg-primary px-3.5 text-[12px] font-semibold text-white hover:bg-primary/90"
          >
            <Icon name="download" small />
            <span>{t('buildMode.exportPrimary')}</span>
          </Button>
          {exportMenuOpen && (
            <div
              className="absolute right-0 top-full z-50 mt-1.5 w-44 rounded-xl border border-[#2a3142] bg-[#151821] p-1 shadow-xl"
              onClick={event => event.stopPropagation()}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex h-8 w-full justify-start rounded-lg px-2.5 text-left text-[12px] text-[#e2e8f0] hover:bg-[#202636]"
                onClick={() => { setExportMenuOpen(false); onExportStep(); }}
              >
                {t('buildMode.exportStep')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex h-8 w-full justify-start rounded-lg px-2.5 text-left text-[12px] text-[#e2e8f0] hover:bg-[#202636]"
                onClick={() => { setExportMenuOpen(false); onExportThreeMf(); }}
              >
                {t('buildMode.exportThreeMf')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex h-8 w-full justify-start rounded-lg px-2.5 text-left text-[12px] text-[#e2e8f0] hover:bg-[#202636]"
                onClick={() => { setExportMenuOpen(false); onExportStl(); }}
              >
                {t('buildMode.exportStl')}
              </Button>
              {onExportDxf && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="flex h-8 w-full justify-start rounded-lg px-2.5 text-left text-[12px] text-[#e2e8f0] hover:bg-[#202636]"
                  onClick={() => { setExportMenuOpen(false); onExportDxf(); }}
                >
                  {t('buildMode.exportDxf')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <section
      ref={stageRef}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#11151d]"
      data-build-artifact-stage="true"
      data-build-active-tab={activeTab}
    >
      {/* Docked header on Code split mode; floating bar on View/Try/Stress/Build */}
      {showCodeSplit && (
        <div className="z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#232836] bg-[#141821] px-3">
          {topBarContent}
        </div>
      )}

      {/* Split body: side-by-side Code | 3D Viewport in Code tab, full-bleed otherwise */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
        {showCodeSplit && onApplyBarocadSource && renderSettings && (
          <BuildCodeWorkbench
            fileName={fileName || 'Untitled'}
            currentBarocadSource={currentBarocadSource}
            hasDocNodes={hasDocNodes}
            render={renderSettings}
            liveAiConnected={liveAiConnected}
            streaming={streaming}
            onApplySource={onApplyBarocadSource}
            onPreviewDoc={onPreviewStreamingDoc}
            onDecompileCurrentDoc={onDecompileCurrentDoc}
            onDownloadBarocad={onDownloadBarocad}
            onImportBarocadFile={onImportBarocadFile}
            onOpenSamples={onOpenSamples}
            onFixWithAi={onFixCodeWithAi}
            onNotify={onNotify}
          />
        )}

        {/* Real Live Viewport Slot (Zero Duplicate WebGL Contexts) */}
        <div
          className="relative h-full min-w-0 flex-1"
          onPointerDownCapture={onViewportUserCameraInteract}
          onWheelCapture={onViewportUserCameraInteract}
        >
          {viewport}
        </div>
      </div>

      {/* Cinematic 2D Blueprint-to-3D Rising Showreel Overlay */}
      <BuildBlueprintShowreelOverlay
        visible={Boolean(replayOpen && blueprintShowreel && (replayTotalSteps ?? 0) >= 2)}
        fileName={fileName}
        fullBodies={fullBodies}
        activeBodies={effectiveReplayActiveBodies}
        stepNumber={replayStepNumber ?? 1}
        totalSteps={replayTotalSteps ?? 0}
        stepLabel={replayStepLabel ?? ''}
        stageRef={stageRef}
        viewportRef={viewportRef}
      />

      {/* Pin Drop Click Capture Layer */}
      {pinDropArmed && (
        <div
          className="absolute inset-0 z-20 cursor-crosshair bg-[#3b82f6]/[0.04]"
          onClick={handleStageOverlayClick}
          data-build-pin-capture="true"
        >
          <div className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2 rounded-full border border-[#3b82f6]/50 bg-[#131926]/90 px-3.5 py-1.5 text-[12px] font-medium text-[#7db4ff] shadow-lg backdrop-blur-md">
            {t('buildMode.view.dropPinArmed')}
          </div>
        </div>
      )}

      {/* Glowing Placed Pin Badges */}
      {activeTab === 'view' && pins.map(pin => {
        const isSelected = pin.id === activePinId;
        return (
          <Button
            key={pin.id}
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onSelectPin(pin)}
            style={{ left: `${pin.screenX * 100}%`, top: `${pin.screenY * 100}%` }}
            className={
              isSelected
                ? 'absolute z-20 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#3b82f6] p-0 font-mono text-[12px] font-bold text-white shadow-[0_0_18px_rgba(59,130,246,0.85)] hover:bg-[#2563eb]'
                : 'absolute z-20 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#7db4ff] bg-[#162136]/90 p-0 font-mono text-[12px] font-bold text-[#7db4ff] shadow-md hover:bg-[#3b82f6] hover:text-white'
            }
            title={t('buildMode.chat.pinTag', { number: pin.number, label: pin.label })}
            aria-pressed={isSelected}
            data-build-pin-marker={pin.number}
          >
            {pin.number}
          </Button>
        );
      })}

      {/* Split Compare Overlay (Before Snapshot vs Live Canvas) */}
      {activeTab === 'view' && splitCompareOpen && beforeSnapshotUrl && (
        <div className="pointer-events-none absolute inset-0 z-20" data-build-split-compare="true">
          <div
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <img
              src={beforeSnapshotUrl}
              alt={t('buildMode.view.beforeLabel')}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="absolute left-4 top-16 rounded-md border border-white/15 bg-[#0f1116]/85 px-2.5 py-1 text-[12px] font-medium text-[#e2e8f0] backdrop-blur-md">
            {t('buildMode.view.beforeLabel')}
          </div>
          <div className="absolute right-4 top-16 rounded-md border border-[#3b82f6]/40 bg-[#0f1116]/85 px-2.5 py-1 text-[12px] font-medium text-[#7db4ff] backdrop-blur-md">
            {t('buildMode.view.afterLabel')}
          </div>
          <div
            role="slider"
            aria-label={t('buildMode.view.compareAria')}
            aria-valuemin={5}
            aria-valuemax={95}
            aria-valuenow={Math.round(splitPct)}
            tabIndex={0}
            onPointerDown={handleSplitPointerDown}
            style={{ left: `${splitPct}%` }}
            className={
              draggingSplit
                ? 'pointer-events-auto absolute inset-y-0 w-1 -translate-x-1/2 cursor-ew-resize bg-[#3b82f6]'
                : 'pointer-events-auto absolute inset-y-0 w-0.5 -translate-x-1/2 cursor-ew-resize bg-white/80 hover:bg-[#3b82f6]'
            }
          >
            <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#151821]/95 text-[12px] font-bold text-white shadow-lg">
              ‹ ›
            </div>
          </div>
        </div>
      )}

      {/* Hardware WebGPU Path Trace Preview Overlay (View tab) */}
      {activeTab === 'view' && pathTraceOpen && (
        <BuildPathTraceOverlay
          viewportRef={viewportRef}
          fileName={fileName}
          onClose={() => setPathTraceOpen(false)}
          onNotify={onNotify}
        />
      )}

      {/* Floating Top Bar (non-code tabs) */}
      {!showCodeSplit && (
        <div className="pointer-events-none absolute inset-x-4 top-3 z-30 flex items-center justify-between gap-3">
          {topBarContent}
        </div>
      )}

      <BuildStagePills
        activeTab={activeTab}
        lookPreset={lookPreset}
        onSelectLookPreset={onSelectLookPreset}
        explodePct={explodePct}
        onExplodeChange={onExplodeChange}
        sectionActive={sectionActive}
        onToggleSection={onToggleSection}
        pinDropArmed={pinDropArmed}
        onTogglePinDrop={onTogglePinDrop}
        splitCompareOpen={splitCompareOpen}
        onToggleSplitCompare={onToggleSplitCompare}
        turntableActive={turntableActive}
        onToggleTurntable={onToggleTurntable}
        pathTraceOpen={pathTraceOpen}
        onTogglePathTrace={handleTogglePathTrace}
        measureActive={measureActive}
        measureReadoutLabel={measureReadoutLabel}
        onToggleMeasure={onToggleMeasure}
        partItems={partItems}
        compiledInstances={compiledInstances}
        partsOpen={partsOpen}
        hasActivePartFilter={hasActivePartFilter}
        onToggleParts={handleToggleParts}
        onTogglePartIsolate={onTogglePartIsolate}
        onTogglePartHidden={onTogglePartHidden}
        onTogglePartGroupIsolate={onTogglePartGroupIsolate}
        onTogglePartGroupHidden={onTogglePartGroupHidden}
        onChangePartMaterial={onChangePartMaterial}
        onChangePartGroupMaterial={onChangePartGroupMaterial}
        onShowAllParts={onShowAllParts}
        activeCameraPreset={activeCameraPreset}
        onSetCameraView={onSetCameraView}
        onResetView={onResetView}
        canReplay={canReplay}
        replayOpen={replayOpen}
        replayPlaying={replayPlaying}
        blueprintShowreel={blueprintShowreel}
        replayStepNumber={replayStepNumber}
        replayTotalSteps={replayTotalSteps}
        replayStepLabel={replayStepLabel}
        onToggleViewReplay={onToggleViewReplay}
        onToggleReplayPlay={onToggleReplayPlay}
        onToggleBlueprintShowreel={onToggleBlueprintShowreel}
        onScrubReplayStep={onScrubReplayStep}
        onCloseReplay={onCloseReplay}
        stability={stability}
        tryStatusNote={tryStatusNote}
        pushLoadKg={pushLoadKg}
        physicsMode={physicsMode}
        physicsTipped={physicsTipped}
        onPushLoadChange={onPushLoadChange}
        onPlayGravity={onPlayGravity}
        onPushTest={onPushTest}
        onResetPhysics={onResetPhysics}
        mates={mates}
        mateValues={mateValues}
        clampedMates={clampedMates}
        matePlaying={matePlaying}
        onMateValueChange={onMateValueChange}
        onToggleMatePlaying={onToggleMatePlaying}
        studies={studies}
        recommendedLoadCases={recommendedLoadCases}
        activeLoadCaseId={activeLoadCaseId}
        stressIsStale={stressIsStale}
        onSelectLoadCase={onSelectLoadCase}
        simulationOutcome={simulationOutcome}
        feaRunning={feaRunning}
        onRunStressTest={onRunStressTest}
        onApplyReinforceFillet={onApplyReinforceFillet}
        buildPlate={buildPlate}
        printerBedPreset={printerBedPreset}
        onSelectPrinterBedPreset={onSelectPrinterBedPreset}
        bedPreviewActive={bedPreviewActive}
        onToggleBedPreview={onToggleBedPreview}
        assemblySteps={assemblySteps}
        stepsOpen={stepsOpen}
        onToggleSteps={() => setStepsOpen(v => !v)}
        onExportStep={onExportStep}
        onExportThreeMf={onExportThreeMf}
        onExportStl={onExportStl}
        onExportDxf={onExportDxf}
        onExportBarocad={onExportBarocad}
        canExportBarocad={canExportBarocad}
      />
    </section>
  );
}
