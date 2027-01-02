import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import type {
  BarocadFaceDirection,
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadStudyMaterial,
  BarocadStudySpec,
} from './barocadCompiler';
import {
  getArticulatedMates,
  getMateLimits,
  type MateCollisionClampEntry,
} from './barocadRuntimeWiring';
import type { BuildRecommendedLoadCase } from './buildArchitectPrompt';
import type { BuildPartMaterialPresetId } from './buildLookPresets';
import {
  BUILD_PRINTER_BED_PRESETS,
  type BuildCameraPreset,
  type BuildLookPreset,
  type BuildPlateSummary,
  type BuildPrinterBedPresetId,
  type BuildStabilitySummary,
  type BuildTab,
} from './buildModeTypes';
import {
  BuildPartsPopover,
  type BuildPartSummaryItem,
} from './BuildPartsAndVersionsPopover';
import type { BuildPhysicsMode } from './controller/buildPhysicsSandbox';

const CAMERA_PRESET_OPTIONS: readonly {
  readonly id: BuildCameraPreset;
  readonly labelKey:
    | 'buildMode.view.cameraIso'
    | 'buildMode.view.cameraFront'
    | 'buildMode.view.cameraRight'
    | 'buildMode.view.cameraTop';
}[] = [
  { id: 'iso', labelKey: 'buildMode.view.cameraIso' },
  { id: 'front', labelKey: 'buildMode.view.cameraFront' },
  { id: 'right', labelKey: 'buildMode.view.cameraRight' },
  { id: 'top', labelKey: 'buildMode.view.cameraTop' },
];

const LOOK_PRESET_OPTIONS: readonly {
  readonly id: BuildLookPreset;
  readonly labelKey:
    | 'buildMode.look.darkRim'
    | 'buildMode.look.studioWhite'
    | 'buildMode.look.matteBlack'
    | 'buildMode.look.cadClay';
}[] = [
  { id: 'dark-rim', labelKey: 'buildMode.look.darkRim' },
  { id: 'studio-white', labelKey: 'buildMode.look.studioWhite' },
  { id: 'matte-black', labelKey: 'buildMode.look.matteBlack' },
  { id: 'cad-clay', labelKey: 'buildMode.look.cadClay' },
];

export interface BuildStagePillsProps {
  readonly activeTab: BuildTab;
  readonly lookPreset: BuildLookPreset;
  readonly onSelectLookPreset: (preset: BuildLookPreset) => void;
  readonly explodePct: number;
  readonly onExplodeChange: (pct: number) => void;
  readonly sectionActive: boolean;
  readonly onToggleSection: () => void;
  readonly pinDropArmed: boolean;
  readonly onTogglePinDrop: () => void;
  readonly splitCompareOpen: boolean;
  readonly onToggleSplitCompare: () => void;
  readonly turntableActive?: boolean;
  readonly onToggleTurntable?: () => void;
  readonly pathTraceOpen?: boolean;
  readonly onTogglePathTrace?: () => void;
  readonly measureActive?: boolean;
  readonly measureReadoutLabel?: string | null;
  readonly onToggleMeasure?: () => void;
  readonly partItems?: readonly BuildPartSummaryItem[];
  readonly compiledInstances?: readonly BarocadInstanceSpec[];
  readonly partsOpen?: boolean;
  readonly hasActivePartFilter?: boolean;
  readonly onToggleParts?: () => void;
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
  readonly stepsOpen: boolean;
  readonly onToggleSteps: () => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly onExportBarocad?: () => void;
  readonly canExportBarocad?: boolean;
}

export function BuildStagePills({
  activeTab,
  lookPreset,
  onSelectLookPreset,
  explodePct,
  onExplodeChange,
  sectionActive,
  onToggleSection,
  pinDropArmed,
  onTogglePinDrop,
  splitCompareOpen,
  onToggleSplitCompare,
  turntableActive = false,
  onToggleTurntable,
  pathTraceOpen = false,
  onTogglePathTrace,
  measureActive = false,
  measureReadoutLabel = null,
  onToggleMeasure,
  partItems = [],
  compiledInstances = [],
  partsOpen = false,
  hasActivePartFilter = false,
  onToggleParts,
  onTogglePartIsolate,
  onTogglePartHidden,
  onTogglePartGroupIsolate,
  onTogglePartGroupHidden,
  onChangePartMaterial,
  onChangePartGroupMaterial,
  onShowAllParts,
  activeCameraPreset = null,
  onSetCameraView,
  onResetView,
  canReplay = false,
  replayOpen = false,
  replayPlaying = false,
  blueprintShowreel = true,
  replayStepNumber = 1,
  replayTotalSteps = 0,
  replayStepLabel = '',
  onToggleViewReplay,
  onToggleReplayPlay,
  onToggleBlueprintShowreel,
  onScrubReplayStep,
  onCloseReplay,
  stability,
  tryStatusNote,
  pushLoadKg = 1.5,
  physicsMode = 'idle',
  physicsTipped = false,
  onPushLoadChange,
  onPlayGravity,
  onPushTest,
  onResetPhysics,
  mates = [],
  mateValues = {},
  clampedMates = {},
  matePlaying = false,
  onMateValueChange,
  onToggleMatePlaying,
  studies = [],
  recommendedLoadCases = [],
  activeLoadCaseId = null,
  stressIsStale = false,
  onSelectLoadCase,
  simulationOutcome,
  feaRunning,
  onRunStressTest,
  onApplyReinforceFillet,
  buildPlate,
  printerBedPreset = 'standard-256',
  onSelectPrinterBedPreset,
  bedPreviewActive = false,
  onToggleBedPreview,
  assemblySteps,
  stepsOpen,
  onToggleSteps,
  onExportStep,
  onExportThreeMf,
  onExportStl,
  onExportDxf,
  onExportBarocad,
  canExportBarocad,
}: BuildStagePillsProps) {
  const t = useStudioT();
  const feaOk = simulationOutcome?.ok ? simulationOutcome : null;
  const articulatedMates = getArticulatedMates(mates);
  const primaryStudy = studies[0] ?? null;

  const formatStudyMaterial = (mat?: BarocadStudyMaterial) => {
    const key = mat ?? 'steel';
    return t(`buildMode.stress.studyMaterial.${key}`);
  };
  const formatFaceDir = (dir: BarocadFaceDirection) => t(`buildMode.stress.faceDir.${dir}`);

  const bedDimsLabel = `${buildPlate.bedDims.widthMm}×${buildPlate.bedDims.depthMm}×${buildPlate.bedDims.heightMm} mm`;
  const modelSpanLabel = `${buildPlate.modelSpanMm[0]}×${buildPlate.modelSpanMm[1]}×${buildPlate.modelSpanMm[2]} mm`;
  const fitText = buildPlate.fitsBed
    ? t('buildMode.build.bedFitOk', { bed: bedDimsLabel })
    : t('buildMode.build.bedFitOverflow', { span: modelSpanLabel, bed: bedDimsLabel });

  return (
    <>
      {/* Tab-Specific Top Status Badges */}
      {activeTab === 'view' && measureActive && !pinDropArmed && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
          <div
            className="rounded-full border border-primary/50 bg-[#131926]/92 px-3.5 py-1.5 text-[12px] font-medium text-[#7db4ff] shadow-lg backdrop-blur-md"
            data-build-measure-status="true"
          >
            {measureReadoutLabel
              ? t('buildMode.view.measureReadout', { label: measureReadoutLabel })
              : t('buildMode.view.measureHint')}
          </div>
        </div>
      )}

      {activeTab === 'try' && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
          <div
            className={
              !stability.hasBodies
                ? 'rounded-full border border-[#2a3142] bg-[#151821]/92 px-3.5 py-1.5 text-[12px] font-medium text-[#94a3b8] backdrop-blur-md'
                : stability.stable && !physicsTipped
                  ? 'rounded-full border border-emerald-500/40 bg-emerald-950/80 px-3.5 py-1.5 text-[12px] font-medium text-emerald-200 backdrop-blur-md'
                  : 'rounded-full border border-amber-500/45 bg-amber-950/80 px-3.5 py-1.5 text-[12px] font-medium text-amber-200 backdrop-blur-md'
            }
            data-build-stability-badge="true"
          >
            {stability.hasBodies
              ? t('buildMode.try.comBadge', {
                  status:
                    stability.stable && !physicsTipped
                      ? t('buildMode.try.stable')
                      : t('buildMode.try.tipRisk'),
                  comZ: stability.comZMm,
                  massG: stability.massGrams,
                })
              : t('buildMode.try.empty')}
          </div>
          {tryStatusNote && (
            <div
              className={
                physicsTipped
                  ? 'rounded-lg border border-amber-500/50 bg-amber-950/85 px-3 py-1 text-[12px] font-medium text-amber-100 backdrop-blur-md'
                  : 'rounded-lg border border-[#2a3142] bg-[#151821]/92 px-3 py-1 text-[12px] text-[#cbd5e1] backdrop-blur-md'
              }
              data-build-try-status-note="true"
            >
              {tryStatusNote}
            </div>
          )}
        </div>
      )}

      {activeTab === 'stress' && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
          <div
            className={
              feaOk
                ? feaOk.passesTargetSf
                  ? 'rounded-full border border-emerald-500/40 bg-emerald-950/85 px-4 py-1.5 font-mono text-[12px] font-semibold text-emerald-200 backdrop-blur-md'
                  : 'rounded-full border border-amber-500/45 bg-amber-950/85 px-4 py-1.5 font-mono text-[12px] font-semibold text-amber-200 backdrop-blur-md'
                : 'rounded-full border border-[#2a3142] bg-[#151821]/92 px-4 py-1.5 text-[12px] font-medium text-[#cbd5e1] backdrop-blur-md'
            }
            data-build-fea-badge="true"
          >
            {feaRunning
              ? t('buildMode.stress.running')
              : feaOk
                ? `${feaOk.passesTargetSf ? t('buildMode.stress.pass') : t('buildMode.stress.warn')} · ${t('buildMode.stress.badge', {
                    sf: feaOk.fea.minSafetyFactor.toFixed(2),
                    stress: feaOk.fea.maxVonMisesMPa.toFixed(1),
                  })}`
                : t('buildMode.stress.ready')}
          </div>
          {stressIsStale && (
            <div
              role="alert"
              data-build-stress-stale-banner="true"
              className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-500/60 bg-amber-950/92 px-3 py-1.5 text-[12px] font-medium text-amber-100 shadow-lg backdrop-blur-md"
            >
              <Icon name="warning" small />
              <span>{t('buildMode.stress.staleBanner')}</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={feaRunning}
                onClick={() => onRunStressTest()}
                data-build-stress-stale-rerun="true"
                className="h-6 border-amber-400/70 bg-amber-500/25 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-500/40 disabled:opacity-50"
              >
                {t('buildMode.stress.staleRerunBtn')}
              </Button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'build' && (
        <>
          <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
            <div
              className={
                buildPlate.fitsBed
                  ? 'rounded-full border border-emerald-500/40 bg-[#151821]/92 px-4 py-1.5 text-[12px] font-medium text-[#e2e8f0] backdrop-blur-md'
                  : 'rounded-full border border-amber-500/50 bg-amber-950/85 px-4 py-1.5 text-[12px] font-medium text-amber-200 backdrop-blur-md'
              }
              data-build-plate-badge="true"
              data-build-plate-fits={buildPlate.fitsBed ? 'true' : 'false'}
            >
              {t('buildMode.build.summaryWithFitBadge', {
                fit: fitText,
                parts: buildPlate.partCount,
                massG: buildPlate.estMassGrams,
                minutes: buildPlate.estMinutes,
                overhang: buildPlate.hasOverhangRisk
                  ? t('buildMode.build.overhangWarn')
                  : t('buildMode.build.overhangOk'),
              })}
            </div>
          </div>

          {stepsOpen && (
            <div
              className="absolute right-4 top-28 z-20 w-72 rounded-xl border border-[#2a3142] bg-[#151821]/95 p-3 shadow-xl backdrop-blur-md"
              data-build-assembly-steps="true"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#f1f5f9]">
                  {t('buildMode.build.stepsTitle')}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-6 w-6 p-0 text-[#94a3b8] hover:text-white"
                  onClick={onToggleSteps}
                >
                  <Icon name="close" small />
                </Button>
              </div>
              {assemblySteps.length === 0 ? (
                <p className="text-[12px] text-[#94a3b8]">{t('buildMode.build.emptySteps')}</p>
              ) : (
                <ol className="max-h-56 space-y-1.5 overflow-y-auto text-[12px] text-[#cbd5e1]">
                  {assemblySteps.map((step, idx) => (
                    <li
                      key={`${step}-${idx}`}
                      className="rounded-lg border border-[#232836] bg-[#1b202d] px-2.5 py-1.5"
                    >
                      {t('buildMode.build.stepFeature', { index: idx + 1, label: step })}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </>
      )}

      {/* Parts Glass Popover above the View Pill */}
      {activeTab === 'view' && partsOpen && onToggleParts && onTogglePartIsolate && onTogglePartHidden && onShowAllParts && (
        <BuildPartsPopover
          items={partItems}
          instances={compiledInstances}
          hasActiveFilter={hasActivePartFilter}
          onToggleIsolate={onTogglePartIsolate}
          onToggleHidden={onTogglePartHidden}
          onToggleGroupIsolate={onTogglePartGroupIsolate}
          onToggleGroupHidden={onTogglePartGroupHidden}
          onChangePartMaterial={onChangePartMaterial}
          onChangePartGroupMaterial={onChangePartGroupMaterial}
          onShowAll={onShowAllParts}
          onClose={onToggleParts}
        />
      )}

      {/* Compact Camera View Presets & Reset below the top-right ViewCube (frees bottom toolbar width) */}
      {activeTab === 'view' && (
        <div
          className="pointer-events-auto absolute right-3 top-[148px] z-20 flex items-center gap-0.5 rounded-xl border border-[#2a3142] bg-[#151821]/92 p-1 text-[11px] text-[#e2e8f0] shadow-lg backdrop-blur-md"
          data-build-camera-pill="true"
        >
          {onSetCameraView && (
            <div
              className="inline-flex items-center gap-0.5"
              data-build-camera-presets="true"
            >
              {CAMERA_PRESET_OPTIONS.map(preset => {
                const isActive = activeCameraPreset === preset.id;
                return (
                  <Button
                    key={preset.id}
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onSetCameraView(preset.id)}
                    aria-pressed={isActive}
                    data-build-camera-preset={preset.id}
                    className={
                      isActive
                        ? 'h-6 rounded-md border border-primary bg-primary/20 px-1.5 text-[11px] font-semibold text-white hover:bg-primary/25'
                        : 'h-6 rounded-md border border-transparent px-1.5 text-[11px] font-medium text-[#cbd5e1] hover:bg-[#1b202d] hover:text-white'
                    }
                  >
                    {t(preset.labelKey)}
                  </Button>
                );
              })}
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onResetView}
            title={t('buildMode.view.resetView')}
            aria-label={t('buildMode.view.resetView')}
            data-build-reset-view-btn="true"
            className="h-6 rounded-md border border-transparent px-1.5 text-[11px] font-medium text-[#cbd5e1] hover:bg-[#1b202d] hover:text-white"
          >
            <Icon name="restart_alt" small />
          </Button>
        </div>
      )}

      {/* Floating Bottom Glass Pill per Tab */}
      <div className="pointer-events-none absolute inset-x-4 bottom-4 z-30 flex flex-col items-center gap-2">
        {replayOpen && replayTotalSteps >= 2 && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-primary/45 bg-[#131826]/95 px-3.5 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-replay-bar="true"
          >
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={onToggleReplayPlay}
              aria-label={
                replayPlaying
                  ? t('buildMode.replay.pauseAria')
                  : t('buildMode.replay.playAria')
              }
              className="h-7 w-7 bg-[#3b82f6] p-0 text-white hover:bg-[#2563eb]"
              data-build-replay-play="true"
            >
              <Icon name={replayPlaying ? 'pause' : 'play_arrow'} small />
            </Button>

            <span
              className="max-w-[260px] truncate rounded-lg border border-primary/35 bg-primary/15 px-2.5 py-1 font-mono text-[12px] font-medium text-[#7db4ff]"
              title={t('buildMode.replay.stepBadge', {
                current: replayStepNumber,
                total: replayTotalSteps,
                label: replayStepLabel,
              })}
              data-build-replay-step-badge="true"
            >
              {t('buildMode.replay.stepBadge', {
                current: replayStepNumber,
                total: replayTotalSteps,
                label: replayStepLabel,
              })}
            </span>

            <Slider
              min={1}
              max={replayTotalSteps}
              step={1}
              value={replayStepNumber}
              aria-label={t('buildMode.replay.sliderAria')}
              onChange={event => onScrubReplayStep?.(Number(event.target.value))}
              className="w-36"
              data-build-replay-slider="true"
            />

            {onToggleBlueprintShowreel && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-pressed={blueprintShowreel}
                title={t('buildMode.replay.blueprintToggleTip')}
                onClick={onToggleBlueprintShowreel}
                data-build-replay-blueprint-toggle="true"
                className={
                  blueprintShowreel
                    ? 'h-7 gap-1 rounded-lg border border-primary bg-primary/20 px-2.5 text-[12px] font-semibold text-[#7db4ff] hover:bg-primary/25'
                    : 'h-7 gap-1 rounded-lg border border-[#2a3142] bg-[#1b202d] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                <Icon name="grid_on" small className="size-[18px]" />
                <span>{t('buildMode.view.replayBlueprint')}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onCloseReplay}
              aria-label={t('buildMode.replay.closeAria')}
              className="h-7 w-7 p-0 text-[#94a3b8] hover:bg-[#1e2638] hover:text-white"
              data-build-replay-close="true"
            >
              <Icon name="close" small />
            </Button>
          </div>
        )}

        {activeTab === 'view' && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-2.5 py-1.5 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md [&>*]:shrink-0 [&>*]:whitespace-nowrap"
            data-build-view-pill="true"
          >
            <label className="flex items-center gap-1.5 pr-0.5">
              <span className="text-[#94a3b8]">{t('buildMode.view.explode')}</span>
              <Slider
                min={0}
                max={100}
                value={explodePct}
                aria-label={t('buildMode.view.explode')}
                onChange={event => onExplodeChange(Number(event.target.value))}
                className="w-16"
                data-build-explode-slider="true"
              />
              <span className="w-7 font-mono text-[11px] text-[#cbd5e1]">{explodePct}%</span>
            </label>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onToggleSection}
              data-build-section-btn="true"
              className={
                sectionActive
                  ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                  : 'h-7 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.section')}
            </Button>

            {onToggleMeasure && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-pressed={measureActive}
                onClick={onToggleMeasure}
                data-build-measure-btn="true"
                className={
                  measureActive
                    ? 'h-7 gap-1 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                    : 'h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                <Icon name="straighten" small />
                <span>{t('buildMode.view.measure')}</span>
              </Button>
            )}

            {onToggleParts && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-expanded={partsOpen}
                onClick={onToggleParts}
                data-build-parts-btn="true"
                className={
                  partsOpen || hasActivePartFilter
                    ? 'h-7 gap-1 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                    : 'h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                <Icon name="widgets" small />
                <span>{t('buildMode.parts.button', { count: partItems.length })}</span>
              </Button>
            )}

            <label
              className="flex items-center gap-1 rounded-lg border border-[#23293a] bg-[#111520]/80 py-0.5 pl-1.5 pr-0.5"
              data-build-stage-look-control="true"
              title={t('buildMode.view.stageLabel')}
            >
              <span className="sr-only">{t('buildMode.view.stageLabel')}</span>
              <span className="inline-flex shrink-0 text-[#94a3b8]" aria-hidden="true">
                <Icon name="light_mode" small />
              </span>
              <Select
                value={lookPreset}
                onValueChange={v => onSelectLookPreset(v as BuildLookPreset)}
              >
                <SelectTrigger
                  aria-label={t('buildMode.view.studioLook')}
                  data-build-look-select="true"
                  className="h-6 w-[116px] rounded-md border-[#2a3142] bg-[#1b202d] pl-2 pr-2 text-[12px] text-[#e2e8f0]"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LOOK_PRESET_OPTIONS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id} className="text-[12px]">
                      {t(opt.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onTogglePinDrop}
              data-build-pin-btn="true"
              className={
                pinDropArmed
                  ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-medium text-[#7db4ff]'
                  : 'h-7 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.dropPin')}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onToggleSplitCompare}
              data-build-compare-btn="true"
              className={
                splitCompareOpen
                  ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-medium text-[#7db4ff]'
                  : 'h-7 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.splitCompare')}
            </Button>

            {onToggleTurntable && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={onToggleTurntable}
                aria-pressed={turntableActive}
                data-build-turntable-btn="true"
                className={
                  turntableActive
                    ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                    : 'h-7 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                {t('buildMode.view.turntable')}
              </Button>
            )}

            {onTogglePathTrace && (
              <Button
                type="button"
                variant={pathTraceOpen ? 'default' : 'outline'}
                size="xs"
                onClick={onTogglePathTrace}
                aria-pressed={pathTraceOpen}
                title={t('buildMode.pathTrace.tip')}
                data-build-pathtrace-btn="true"
                className={
                  pathTraceOpen
                    ? 'h-7 gap-1 border border-primary bg-[#2563eb] px-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]'
                    : 'h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                <Icon name="light_mode" small className="size-[18px]" />
                <span>{t('buildMode.pathTrace.toggle')}</span>
              </Button>
            )}

            {onToggleViewReplay && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!canReplay && !replayOpen}
                aria-pressed={replayOpen}
                onClick={onToggleViewReplay}
                data-build-view-replay-btn="true"
                className={
                  replayOpen
                    ? 'h-7 gap-1 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                    : 'h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white disabled:opacity-40'
                }
              >
                <Icon name="play_arrow" small />
                <span>{t('buildMode.replay.viewBtn')}</span>
              </Button>
            )}
          </div>
        )}

        {activeTab === 'try' && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-try-pill="true"
          >
            {articulatedMates.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={onToggleMatePlaying}
                  className="h-7 bg-[#3b82f6] px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb]"
                  data-build-mate-play="true"
                >
                  {matePlaying ? t('buildMode.try.pauseMotion') : t('buildMode.try.playMotion')}
                </Button>
                {articulatedMates.map(mate => {
                  const [min, max] = getMateLimits(mate);
                  const rawVal = mateValues[mate.id] ?? Math.max(min, Math.min(max, 0));
                  const clampInfo = clampedMates[mate.id];
                  const appliedVal = clampInfo ? clampInfo.applied : rawVal;
                  const isCollided = Boolean(clampInfo?.collided);
                  const isSlider = mate.kind === 'slider';
                  const step = isSlider ? 0.5 : 1;
                  const readout = isSlider
                    ? `${appliedVal.toFixed(1)} mm`
                    : `${Math.round(appliedVal)}°`;
                  return (
                    <label
                      key={mate.id}
                      className={
                        isCollided
                          ? 'flex items-center gap-2 rounded-lg border border-amber-500/45 bg-[#1b202d]/95 px-2.5 py-1'
                          : 'flex items-center gap-2 rounded-lg border border-[#23293a] bg-[#1b202d]/90 px-2.5 py-1'
                      }
                      data-build-mate-control={mate.id}
                    >
                      <span className="font-medium text-[#e2e8f0]">{mate.id}</span>
                      <span className="rounded bg-[#262e42] px-1.5 py-0.5 text-[11px] font-medium text-[#7db4ff]">
                        {t(`buildMode.try.mateKind.${mate.kind}`)}
                      </span>
                      <Slider
                        min={min}
                        max={max}
                        step={step}
                        value={rawVal}
                        aria-label={mate.id}
                        onChange={event => onMateValueChange?.(mate.id, Number(event.target.value))}
                        className="w-24"
                        data-build-mate-slider={mate.id}
                      />
                      <span className="w-14 text-right font-mono text-[12px] text-[#cbd5e1]">
                        {readout}
                      </span>
                      {isCollided && (
                        <span
                          className="rounded border border-amber-500/40 bg-amber-950/80 px-1.5 py-0.5 text-[11px] font-medium text-amber-200"
                          data-build-mate-contact-badge={mate.id}
                        >
                          {t('buildMode.try.contactLimit')}
                        </span>
                      )}
                    </label>
                  );
                })}
                <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />
              </>
            )}

            <Button
              type="button"
              variant={physicsMode === 'gravity' ? 'default' : 'outline'}
              size="xs"
              onClick={onPlayGravity}
              className={
                physicsMode === 'gravity'
                  ? 'h-7 bg-[#3b82f6] px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb]'
                  : articulatedMates.length === 0
                    ? 'h-7 bg-[#3b82f6] border-transparent px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb]'
                    : 'h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50 hover:text-white'
              }
              data-build-play-gravity="true"
            >
              {t('buildMode.try.playGravity')}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onPushTest}
              className={
                physicsMode === 'push'
                  ? 'h-7 border-primary bg-primary/20 px-3 text-[12px] font-semibold text-white hover:bg-primary/25'
                  : 'h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50 hover:text-white'
              }
              data-build-push-test="true"
            >
              {t('buildMode.try.pushTest')}
            </Button>

            <label
              className="flex items-center gap-2 rounded-lg border border-[#23293a] bg-[#1b202d]/90 px-2.5 py-1"
              data-build-push-load-control="true"
            >
              <span className="text-[12px] font-medium text-[#cbd5e1]">
                {t('buildMode.try.pushLoadLabel')}
              </span>
              <Slider
                min={0.5}
                max={10}
                step={0.5}
                value={pushLoadKg}
                aria-label={t('buildMode.try.pushLoadAria')}
                onChange={event => onPushLoadChange?.(Number(event.target.value))}
                className="w-20"
                data-build-push-load-slider="true"
              />
              <span className="w-12 text-right font-mono text-[12px] text-[#7db4ff]">
                {t('buildMode.try.pushLoadReadout', { kg: pushLoadKg.toFixed(1) })}
              </span>
            </label>

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onResetPhysics}
              className="h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#cbd5e1] hover:text-white"
              data-build-physics-reset="true"
              data-build-mate-reset={articulatedMates.length > 0 ? 'true' : undefined}
            >
              {t('buildMode.try.reset')}
            </Button>
          </div>
        )}

        {activeTab === 'stress' && recommendedLoadCases.length > 0 && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[#2a3142] bg-[#131826]/92 px-3 py-1.5 text-[12px] text-[#e2e8f0] shadow-xl backdrop-blur-md"
            data-build-stress-load-presets="true"
          >
            <span className="mr-0.5 text-[11px] font-medium text-[#94a3b8]">
              {t('buildMode.stress.recommendedPresetsLabel')}
            </span>
            {recommendedLoadCases.map(lc => {
              const active = activeLoadCaseId === lc.id;
              const isPreload = lc.kind === 'preload';
              return (
                <Button
                  key={lc.id}
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={feaRunning}
                  aria-pressed={active}
                  onClick={() => onSelectLoadCase?.(lc)}
                  data-build-stress-load-chip={lc.id}
                  data-build-stress-load-kind={lc.kind}
                  className={
                    active
                      ? 'h-7 gap-1.5 border-primary bg-primary/25 px-2.5 text-[11px] font-semibold text-white hover:bg-primary/30'
                      : 'h-7 gap-1.5 border-[#2a3142] bg-[#1a2030] px-2.5 text-[11px] text-[#cbd5e1] hover:border-primary/60 hover:text-white'
                  }
                >
                  <span
                    className={
                      isPreload
                        ? 'rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[10px] font-semibold text-amber-200'
                        : 'rounded border border-sky-400/40 bg-sky-500/15 px-1 py-0.5 text-[10px] font-semibold text-sky-200'
                    }
                  >
                    {t(`buildMode.stress.loadKind.${lc.kind}`)}
                  </span>
                  <span className="max-w-[180px] truncate">{lc.label}</span>
                  <span className="font-mono text-[10px] text-[#94a3b8]">
                    {lc.forceN} N · {lc.axis.toUpperCase()}
                  </span>
                </Button>
              );
            })}
          </div>
        )}

        {activeTab === 'stress' && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3.5 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-stress-pill="true"
          >
            {primaryStudy && (
              <>
                <span
                  className="rounded-lg border border-[#3b82f6]/40 bg-[#3b82f6]/15 px-2.5 py-1 font-mono text-[11px] font-medium text-[#7db4ff]"
                  data-build-barocad-study-chip="true"
                >
                  {t('buildMode.stress.barocadStudyChip', {
                    material: formatStudyMaterial(primaryStudy.material),
                    fix: primaryStudy.fixes.length > 0
                      ? primaryStudy.fixes.map(formatFaceDir).join('/')
                      : formatFaceDir('bottom'),
                    load: primaryStudy.loads.length > 0
                      ? Math.round(primaryStudy.loads.reduce((acc, ld) => acc + Math.abs(ld.forceN), 0))
                      : 250,
                  })}
                </span>
                <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />
              </>
            )}
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={() => onRunStressTest()}
              disabled={feaRunning}
              className="h-7 bg-[#3b82f6] px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb] disabled:opacity-50"
              data-build-run-fea="true"
            >
              {feaRunning ? t('buildMode.stress.running') : t('buildMode.stress.runTest')}
            </Button>
            <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />
            <span className="text-[#cbd5e1]">{t('buildMode.stress.reinforceTip')}</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onApplyReinforceFillet}
              className="h-7 border-[#3b82f6]/50 bg-[#3b82f6]/15 px-2.5 text-[12px] font-semibold text-[#7db4ff] hover:bg-[#3b82f6]/25"
              data-build-apply-reinforce="true"
            >
              {t('buildMode.stress.apply')}
            </Button>
          </div>
        )}

        {activeTab === 'build' && (
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-export-pill="true"
          >
            {onSelectPrinterBedPreset && (
              <Select
                value={printerBedPreset}
                onValueChange={v =>
                  onSelectPrinterBedPreset(v as BuildPrinterBedPresetId)
                }
              >
                <SelectTrigger
                  aria-label={t('buildMode.build.bedSelectAria')}
                  data-build-bed-preset-select="true"
                  className="h-7 rounded-lg border-[#2a3142] bg-[#1b202d] px-2 text-[12px] text-[#e2e8f0]"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BUILD_PRINTER_BED_PRESETS.map(preset => (
                    <SelectItem key={preset.id} value={preset.id} className="text-[12px]">
                      {t(preset.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {onToggleBedPreview && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-pressed={bedPreviewActive}
                onClick={onToggleBedPreview}
                data-build-bed-preview-btn="true"
                className={
                  bedPreviewActive
                    ? 'h-7 gap-1 border-primary bg-primary/20 px-2.5 text-[12px] font-semibold text-white'
                    : 'h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                }
              >
                <Icon name="grid_on" small />
                <span>{t('buildMode.build.bedPreview')}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onToggleSteps}
              className={
                stepsOpen
                  ? 'h-7 border-primary bg-primary/20 px-3 text-[12px] font-semibold text-white'
                  : 'h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.build.assemblySteps')}
            </Button>

            <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />

            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={onExportThreeMf}
              className="h-7 bg-[#3b82f6] px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb]"
              data-build-export-3mf="true"
            >
              {t('buildMode.exportThreeMf')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onExportStep}
              className="h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
              data-build-export-step="true"
            >
              {t('buildMode.exportStep')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onExportStl}
              className="h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
              data-build-export-stl="true"
            >
              {t('buildMode.exportStl')}
            </Button>
            {onExportDxf && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={onExportDxf}
                className="h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
                data-build-export-dxf="true"
                title={t('buildMode.exportDxf')}
              >
                {t('buildMode.exportDxfShort')}
              </Button>
            )}
            {onExportBarocad && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!canExportBarocad}
                onClick={onExportBarocad}
                className="h-7 border-[#2a3142] bg-[#1b202d] px-3 text-[12px] font-medium text-[#7db4ff] hover:border-[#3b82f6]/50 hover:text-white disabled:opacity-40"
                data-build-export-barocad="true"
              >
                {t('buildMode.exportBarocad')}
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
