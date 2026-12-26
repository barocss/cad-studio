import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import type {
  BuildLookPreset,
  BuildPlateSummary,
  BuildStabilitySummary,
  BuildTab,
} from './buildModeTypes';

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
  readonly onResetView: () => void;
  readonly stability: BuildStabilitySummary;
  readonly tryStatusNote: string | null;
  readonly onPlayGravity: () => void;
  readonly onPushTest: () => void;
  readonly onResetPhysics: () => void;
  readonly simulationOutcome: StudioSimulationOutcome | null;
  readonly feaRunning: boolean;
  readonly onRunStressTest: () => void;
  readonly onApplyReinforceFillet: () => void;
  readonly buildPlate: BuildPlateSummary;
  readonly assemblySteps: readonly string[];
  readonly stepsOpen: boolean;
  readonly onToggleSteps: () => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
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
  onResetView,
  stability,
  tryStatusNote,
  onPlayGravity,
  onPushTest,
  onResetPhysics,
  simulationOutcome,
  feaRunning,
  onRunStressTest,
  onApplyReinforceFillet,
  buildPlate,
  assemblySteps,
  stepsOpen,
  onToggleSteps,
  onExportStep,
  onExportThreeMf,
  onExportStl,
}: BuildStagePillsProps) {
  const t = useStudioT();
  const feaOk = simulationOutcome?.ok ? simulationOutcome : null;

  return (
    <>
      {/* Tab-Specific Top Status Badges */}
      {activeTab === 'try' && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
          <div
            className={
              !stability.hasBodies
                ? 'rounded-full border border-[#2a3142] bg-[#151821]/92 px-3.5 py-1.5 text-[12px] font-medium text-[#94a3b8] backdrop-blur-md'
                : stability.stable
                  ? 'rounded-full border border-emerald-500/40 bg-emerald-950/80 px-3.5 py-1.5 text-[12px] font-medium text-emerald-200 backdrop-blur-md'
                  : 'rounded-full border border-amber-500/45 bg-amber-950/80 px-3.5 py-1.5 text-[12px] font-medium text-amber-200 backdrop-blur-md'
            }
            data-build-stability-badge="true"
          >
            {stability.hasBodies
              ? t('buildMode.try.comBadge', {
                  status: stability.stable ? t('buildMode.try.stable') : t('buildMode.try.tipRisk'),
                  comZ: stability.comZMm,
                  massG: stability.massGrams,
                })
              : t('buildMode.try.empty')}
          </div>
          {tryStatusNote && (
            <div className="rounded-lg border border-[#2a3142] bg-[#151821]/92 px-3 py-1 text-[12px] text-[#cbd5e1] backdrop-blur-md">
              {tryStatusNote}
            </div>
          )}
        </div>
      )}

      {activeTab === 'stress' && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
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
        </div>
      )}

      {activeTab === 'build' && (
        <>
          <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
            <div
              className="rounded-full border border-[#2a3142] bg-[#151821]/92 px-4 py-1.5 text-[12px] font-medium text-[#e2e8f0] backdrop-blur-md"
              data-build-plate-badge="true"
            >
              {t('buildMode.build.summaryBadge', {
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
                <button
                  type="button"
                  className="text-[#94a3b8] hover:text-white"
                  onClick={onToggleSteps}
                >
                  <Icon name="close" small />
                </button>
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

      {/* Floating Bottom Glass Pill per Tab */}
      <div className="pointer-events-none absolute inset-x-4 bottom-4 z-30 flex justify-center">
        {activeTab === 'view' && (
          <div
            className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-view-pill="true"
          >
            <label className="flex items-center gap-2 pr-1">
              <span className="text-[#94a3b8]">{t('buildMode.view.explode')}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={explodePct}
                onChange={event => onExplodeChange(Number(event.target.value))}
                className="w-20 accent-[#3b82f6]"
                data-build-explode-slider="true"
              />
              <span className="w-8 font-mono text-[11px] text-[#cbd5e1]">{explodePct}%</span>
            </label>

            <button
              type="button"
              onClick={onToggleSection}
              data-build-section-btn="true"
              className={
                sectionActive
                  ? 'rounded-lg border border-[#3b82f6] bg-[#3b82f6]/20 px-2.5 py-1 font-medium text-white'
                  : 'rounded-lg border border-[#2a3142] bg-[#1b202d] px-2.5 py-1 font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.section')}
            </button>

            <select
              aria-label={t('buildMode.view.studioLook')}
              value={lookPreset}
              onChange={event => onSelectLookPreset(event.target.value as BuildLookPreset)}
              data-build-look-select="true"
              className="h-7 rounded-lg border border-[#2a3142] bg-[#1b202d] px-2 text-[12px] text-[#e2e8f0] focus:border-[#3b82f6] focus:outline-none"
            >
              {LOOK_PRESET_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {t(opt.labelKey)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onTogglePinDrop}
              data-build-pin-btn="true"
              className={
                pinDropArmed
                  ? 'rounded-lg border border-[#3b82f6] bg-[#3b82f6]/20 px-2.5 py-1 font-medium text-[#7db4ff]'
                  : 'rounded-lg border border-[#2a3142] bg-[#1b202d] px-2.5 py-1 font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.dropPin')}
            </button>

            <button
              type="button"
              onClick={onToggleSplitCompare}
              data-build-compare-btn="true"
              className={
                splitCompareOpen
                  ? 'rounded-lg border border-[#3b82f6] bg-[#3b82f6]/20 px-2.5 py-1 font-medium text-[#7db4ff]'
                  : 'rounded-lg border border-[#2a3142] bg-[#1b202d] px-2.5 py-1 font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.view.splitCompare')}
            </button>

            <button
              type="button"
              onClick={onResetView}
              data-build-reset-view-btn="true"
              className="rounded-lg border border-[#2a3142] bg-[#1b202d] px-2.5 py-1 font-medium text-[#cbd5e1] hover:text-white"
            >
              {t('buildMode.view.resetView')}
            </button>
          </div>
        )}

        {activeTab === 'try' && (
          <div
            className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-try-pill="true"
          >
            <button
              type="button"
              onClick={onPlayGravity}
              className="rounded-lg bg-[#3b82f6] px-3 py-1.5 font-semibold text-white hover:bg-[#2563eb]"
              data-build-play-gravity="true"
            >
              {t('buildMode.try.playGravity')}
            </button>
            <button
              type="button"
              onClick={onPushTest}
              className="rounded-lg border border-[#2a3142] bg-[#1b202d] px-3 py-1.5 font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
              data-build-push-test="true"
            >
              {t('buildMode.try.pushTest')}
            </button>
            <button
              type="button"
              onClick={onResetPhysics}
              className="rounded-lg border border-[#2a3142] bg-[#1b202d] px-3 py-1.5 font-medium text-[#cbd5e1] hover:text-white"
            >
              {t('buildMode.try.reset')}
            </button>
          </div>
        )}

        {activeTab === 'stress' && (
          <div
            className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3.5 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-stress-pill="true"
          >
            <button
              type="button"
              onClick={onRunStressTest}
              disabled={feaRunning}
              className="rounded-lg bg-[#3b82f6] px-3 py-1.5 font-semibold text-white hover:bg-[#2563eb] disabled:opacity-50"
              data-build-run-fea="true"
            >
              {feaRunning ? t('buildMode.stress.running') : t('buildMode.stress.runTest')}
            </button>
            <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />
            <span className="text-[#cbd5e1]">{t('buildMode.stress.reinforceTip')}</span>
            <button
              type="button"
              onClick={onApplyReinforceFillet}
              className="rounded-lg border border-[#3b82f6]/50 bg-[#3b82f6]/15 px-2.5 py-1 font-semibold text-[#7db4ff] hover:bg-[#3b82f6]/25"
              data-build-apply-reinforce="true"
            >
              {t('buildMode.stress.apply')}
            </button>
          </div>
        )}

        {activeTab === 'build' && (
          <div
            className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[#2a3142] bg-[#151821]/92 px-3 py-2 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
            data-build-export-pill="true"
          >
            <button
              type="button"
              onClick={onToggleSteps}
              className={
                stepsOpen
                  ? 'rounded-lg border border-[#3b82f6] bg-[#3b82f6]/20 px-3 py-1.5 font-medium text-white'
                  : 'rounded-lg border border-[#2a3142] bg-[#1b202d] px-3 py-1.5 font-medium text-[#cbd5e1] hover:text-white'
              }
            >
              {t('buildMode.build.assemblySteps')}
            </button>
            <span className="h-4 w-px bg-[#2a3142]" aria-hidden="true" />
            <button
              type="button"
              onClick={onExportThreeMf}
              className="rounded-lg bg-[#3b82f6] px-3 py-1.5 font-semibold text-white hover:bg-[#2563eb]"
              data-build-export-3mf="true"
            >
              {t('buildMode.exportThreeMf')}
            </button>
            <button
              type="button"
              onClick={onExportStep}
              className="rounded-lg border border-[#2a3142] bg-[#1b202d] px-3 py-1.5 font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
              data-build-export-step="true"
            >
              {t('buildMode.exportStep')}
            </button>
            <button
              type="button"
              onClick={onExportStl}
              className="rounded-lg border border-[#2a3142] bg-[#1b202d] px-3 py-1.5 font-medium text-[#e2e8f0] hover:border-[#3b82f6]/50"
              data-build-export-stl="true"
            >
              {t('buildMode.exportStl')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
