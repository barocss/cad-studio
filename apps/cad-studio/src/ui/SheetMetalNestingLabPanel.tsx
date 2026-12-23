import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { SheetFormingMaterialId } from '@barocss/cad-cae/manufacturing';
import {
  SHEET_ENCLOSURE_PRESETS,
  buildSheetEnclosureStudioDoc,
  evaluateSheetEnclosureLive,
  runSheetMetalNestingStressSuite,
  type SheetEnclosurePreset,
  type SheetMetalNestingStressReport,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DockTab,
  DockTabs,
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import { NativeSelect } from '@/components/ui/native-select';
import {
  SHEET_FORMING_MATERIAL_OPTIONS,
  runSheetDeepDrawCalculation,
  runSheetSpringbackCalculation,
} from './sheetFormingPanelModel';
import { LiveSheetNestSection } from './LiveSheetNestSection';
import { PressBrakeSeqSection } from './PressBrakeSeqSection';
import { SheetBendTreeSection } from './SheetBendTreeSection';
import { SheetCornerReliefSection } from './SheetCornerReliefSection';

export interface SheetMetalNestingLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type SheetLabTab = 'nesting' | 'springback' | 'deep-draw' | 'press-brake';
type NestSubMode = 'enclosure' | 'live-nest' | 'corner-relief';

export function SheetMetalNestingLabPanel({ onCommit }: SheetMetalNestingLabPanelProps) {
  const t = useStudioT();
  const [tab, setTab] = useState<SheetLabTab>('nesting');
  const [nestSubMode, setNestSubMode] = useState<NestSubMode>('enclosure');
  const [brakeSubMode, setBrakeSubMode] = useState<'press-brake' | 'bend-tree'>('press-brake');
  const [preset, setPreset] = useState<SheetEnclosurePreset>(SHEET_ENCLOSURE_PRESETS[0]);
  const [report, setReport] = useState<SheetMetalNestingStressReport | null>(null);

  // Bend Springback & V-Die Press Brake inputs
  const [sbMaterial, setSbMaterial] = useState<SheetFormingMaterialId>('ss304-stainless');
  const [sbThicknessMM, setSbThicknessMM] = useState<number>(2.0);
  const [sbRadiusMM, setSbRadiusMM] = useState<number>(3.0);
  const [sbAngleDeg, setSbAngleDeg] = useState<number>(90);
  const [sbLengthMM, setSbLengthMM] = useState<number>(250);
  const [sbVDieFactor, setSbVDieFactor] = useState<number>(8);

  // Deep-Drawing Cup & LDR Multi-Stage Redraw inputs
  const [ddMaterial, setDdMaterial] = useState<SheetFormingMaterialId>('dc04-mild-steel');
  const [ddCupDiaMM, setDdCupDiaMM] = useState<number>(60);
  const [ddCupHeightMM, setDdCupHeightMM] = useState<number>(55);
  const [ddThicknessMM, setDdThicknessMM] = useState<number>(1.2);
  const [ddCornerRMM, setDdCornerRMM] = useState<number>(5.0);
  const [ddFlangeDiaMM, setDdFlangeDiaMM] = useState<number>(72);

  const live = useMemo(() => evaluateSheetEnclosureLive(preset), [preset]);
  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.nestSvg)}`,
    [live.nestSvg],
  );

  const springbackResult = useMemo(() => {
    try {
      return runSheetSpringbackCalculation({
        material: sbMaterial,
        thicknessMM: sbThicknessMM,
        insideRadiusMM: sbRadiusMM,
        targetBendAngleDeg: sbAngleDeg,
        bendLengthMM: sbLengthMM,
        vDieFactor: sbVDieFactor,
      });
    } catch {
      return null;
    }
  }, [sbMaterial, sbThicknessMM, sbRadiusMM, sbAngleDeg, sbLengthMM, sbVDieFactor]);

  const deepDrawResult = useMemo(() => {
    try {
      return runSheetDeepDrawCalculation({
        material: ddMaterial,
        cupDiameterMM: ddCupDiaMM,
        cupHeightMM: ddCupHeightMM,
        thicknessMM: ddThicknessMM,
        bottomCornerRadiusMM: ddCornerRMM,
        flangeDiameterMM: ddFlangeDiaMM,
      });
    } catch {
      return null;
    }
  }, [ddMaterial, ddCupDiaMM, ddCupHeightMM, ddThicknessMM, ddCornerRMM, ddFlangeDiaMM]);

  const loadPreset = (next: SheetEnclosurePreset) => {
    setPreset(next);
    onCommit(buildSheetEnclosureStudioDoc(next), true);
  };

  const runSuite = () => {
    onCommit(buildSheetEnclosureStudioDoc(preset), true);
    setReport(runSheetMetalNestingStressSuite());
  };

  return (
    <div className="flex flex-col gap-2.5" data-sheet-nesting-lab-panel="true">
      <DockTabs>
        <DockTab
          active={tab === 'nesting'}
          onClick={() => setTab('nesting')}
          cadTabId="sheet-nesting"
        >
          {t('sheetLab.tab.nest')}
        </DockTab>
        <DockTab
          active={tab === 'springback'}
          onClick={() => setTab('springback')}
          cadTabId="sheet-springback"
        >
          {t('sheetLab.tab.spring')}
        </DockTab>
        <DockTab
          active={tab === 'deep-draw'}
          onClick={() => setTab('deep-draw')}
          cadTabId="sheet-deep-draw"
        >
          {t('sheetLab.tab.draw')}
        </DockTab>
        <DockTab
          active={tab === 'press-brake'}
          onClick={() => setTab('press-brake')}
          cadTabId="sheet-press-brake"
        >
          {t('sheetLab.tab.brake')}
        </DockTab>
      </DockTabs>

      {tab === 'nesting' ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-1">
            <Button
              type="button"
              size="xs"
              variant={nestSubMode === 'enclosure' ? 'secondary' : 'outline'}
              onClick={() => setNestSubMode('enclosure')}
              data-cad-tab="sheet-nest-enclosure"
            >
              {t('sheetLab.sub.enclosure')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={nestSubMode === 'live-nest' ? 'secondary' : 'outline'}
              onClick={() => setNestSubMode('live-nest')}
              data-cad-tab="sheet-nest-live"
            >
              {t('sheetLab.sub.liveNest')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={nestSubMode === 'corner-relief' ? 'secondary' : 'outline'}
              onClick={() => setNestSubMode('corner-relief')}
              data-cad-tab="sheet-nest-relief"
            >
              {t('sheetLab.sub.relief')}
            </Button>
          </div>
          {nestSubMode === 'live-nest' ? (
            <LiveSheetNestSection />
          ) : nestSubMode === 'corner-relief' ? (
            <SheetCornerReliefSection />
          ) : (
        <div className="flex flex-col gap-2">
          <div className="block-title">{t('sheetLab.enclosure.heading')}</div>
          <div className="kv">
            <span>{t('sheetLab.enclosure.alloyKFactor')}</span>
            <span className="mono">
              {live.preset.material} · t={live.preset.thicknessMM} R={live.preset.bendRadiusMM} · K={live.kLookup.kFactor.toFixed(3)}
            </span>
          </div>
          <div className="kv">
            <span>{t('sheetLab.enclosure.flatPattern')}</span>
            <span className="mono">
              {t('sheetLab.enclosure.flatPatternValue', {
                w: live.flatWidthMM.toFixed(1),
                h: live.flatHeightMM.toFixed(1),
                bends: live.bendCount,
                err: live.maxBendDimErrorMM.toFixed(4),
              })}
            </span>
          </div>
          <div className="kv">
            <span>{t('sheetLab.enclosure.ventReliefs')}</span>
            <span className="mono">
              {t('sheetLab.enclosure.ventReliefsValue', {
                count: live.perforationHoleCount,
                style: live.preset.reliefStyle,
                len: live.reliefCutLengthMM,
              })}
            </span>
          </div>
          <div className="kv">
            <span>{t('sheetLab.enclosure.pressBrake')}</span>
            <span className="mono">
              {t('sheetLab.enclosure.pressBrakeValue', {
                order: live.recommendedSequence.recommendedOrder.join('→'),
                clearance: live.recommendedSequence.minClearanceMM,
              })}
            </span>
          </div>
          <div className="kv">
            <span>{t('sheetLab.enclosure.laserSheet')}</span>
            <span className="mono">
              {t('sheetLab.enclosure.laserSheetValue', {
                util: live.nestUtilizationPct,
                parts: live.nestResult.totalPlaced,
                kb: (live.nestDxfBytes / 1024).toFixed(1),
              })}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap gap-1">
            {SHEET_ENCLOSURE_PRESETS.map(p => (
              <Button
                key={p.id}
                type="button"
                size="xs"
                variant={preset.id === p.id ? 'secondary' : 'outline'}
                onClick={() => loadPreset(p)}
              >
                {p.label}
              </Button>
            ))}
            <Button type="button" size="xs" variant="default" onClick={runSuite}>
              {t('sheetLab.enclosure.runSuite')}
            </Button>
          </div>

          <div className="mt-1 rounded border border-[var(--line-soft)] bg-[#0f172a] p-1">
            <img
              src={svgDataUri}
              alt={t('sheetLab.enclosure.nestImgAlt', { util: live.nestUtilizationPct })}
              className="block h-auto w-full"
            />
          </div>

          {report && (
            <div className="kv mt-1" data-sheet-nesting-lab-report="true">
              <span>{t('sheetLab.enclosure.sheetAudit')}</span>
              <span className="mono">
                {report.qualified ? t('sheetLab.enclosure.qualified') : t('sheetLab.enclosure.failed')} · {report.summary}
              </span>
            </div>
          )}
        </div>
          )}
        </div>
      ) : tab === 'springback' ? (
        <div className="flex flex-col gap-2.5" data-sheet-springback-panel="true">
          <InspectorSection title={t('sheetLab.springback.title')}>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.springback.alloy')}</span>
              <NativeSelect
                value={sbMaterial}
                onChange={e => setSbMaterial(e.target.value as SheetFormingMaterialId)}
                className="h-7 text-[11px]"
              >
                {SHEET_FORMING_MATERIAL_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.field.thickT')}</span>
                <Input
                  type="number"
                  min="0.3"
                  step="0.5"
                  value={sbThicknessMM}
                  onChange={e => setSbThicknessMM(Math.max(0.3, Number(e.target.value) || 1))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.insideRi')}</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.5"
                  value={sbRadiusMM}
                  onChange={e => setSbRadiusMM(Math.max(0.2, Number(e.target.value) || 1))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.targetAngle')}</span>
                <Input
                  type="number"
                  min="10"
                  max="180"
                  step="5"
                  value={sbAngleDeg}
                  onChange={e => setSbAngleDeg(Math.min(180, Math.max(10, Number(e.target.value) || 90)))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.bendLength')}</span>
                <Input
                  type="number"
                  min="10"
                  step="25"
                  value={sbLengthMM}
                  onChange={e => setSbLengthMM(Math.max(10, Number(e.target.value) || 100))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.vDieOpening')}</span>
                <Input
                  type="number"
                  min="5"
                  max="16"
                  step="1"
                  value={sbVDieFactor}
                  onChange={e => setSbVDieFactor(Math.max(5, Number(e.target.value) || 8))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>
          </InspectorSection>

          {springbackResult && (
            <InspectorSection
              title={t('sheetLab.springback.resultsTitle')}
              meta={
                <Badge
                  variant={
                    springbackResult.passesMinBendRadius && !springbackResult.purelyElasticWarning
                      ? 'secondary'
                      : 'destructive'
                  }
                  className="font-mono text-[10px]"
                >
                  {springbackResult.purelyElasticWarning
                    ? t('sheetLab.springback.badgeElastic')
                    : springbackResult.passesMinBendRadius
                      ? t('sheetLab.springback.badgeCrackSafe')
                      : t('sheetLab.springback.badgeBelowMinR')}
                </Badge>
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('sheetLab.springback.overbendAngle')}
                  value={`${springbackResult.requiredOverbendAngleDeg.toFixed(2)}°`}
                />
                <MetricCard
                  label={t('sheetLab.springback.deltaTheta')}
                  value={`+${springbackResult.springbackAngleDeg.toFixed(2)}°`}
                />
                <MetricCard
                  label={t('sheetLab.springback.pressTonnage')}
                  value={`${springbackResult.bendingTonnageMetricTonnes.toFixed(2)} t`}
                />
                <MetricCard
                  label={t('sheetLab.springback.ks')}
                  value={springbackResult.springbackFactorKs.toFixed(3)}
                />
                <MetricCard
                  label={t('sheetLab.springback.compPunchR')}
                  value={`${springbackResult.compensatedPunchRadiusMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('sheetLab.springback.minBendR')}
                  value={`${springbackResult.minBendRadiusMM.toFixed(2)} mm`}
                />
              </MetricGrid>
            </InspectorSection>
          )}
        </div>
      ) : tab === 'deep-draw' ? (
        <div className="flex flex-col gap-2.5" data-sheet-deep-draw-panel="true">
          <InspectorSection title={t('sheetLab.deepDraw.title')}>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.deepDraw.alloy')}</span>
              <NativeSelect
                value={ddMaterial}
                onChange={e => setDdMaterial(e.target.value as SheetFormingMaterialId)}
                className="h-7 text-[11px]"
              >
                {SHEET_FORMING_MATERIAL_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.cupDia')}</span>
                <Input
                  type="number"
                  min="10"
                  step="5"
                  value={ddCupDiaMM}
                  onChange={e => setDdCupDiaMM(Math.max(10, Number(e.target.value) || 40))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.heightH')}</span>
                <Input
                  type="number"
                  min="5"
                  step="5"
                  value={ddCupHeightMM}
                  onChange={e => setDdCupHeightMM(Math.max(5, Number(e.target.value) || 30))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.field.thickT')}</span>
                <Input
                  type="number"
                  min="0.3"
                  step="0.2"
                  value={ddThicknessMM}
                  onChange={e => setDdThicknessMM(Math.max(0.3, Number(e.target.value) || 1))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.bottomCorner')}</span>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={ddCornerRMM}
                  onChange={e => setDdCornerRMM(Math.max(1, Number(e.target.value) || 4))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.flangeDia')}</span>
                <Input
                  type="number"
                  min={ddCupDiaMM}
                  step="4"
                  value={ddFlangeDiaMM}
                  onChange={e => setDdFlangeDiaMM(Math.max(ddCupDiaMM, Number(e.target.value) || ddCupDiaMM))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>
          </InspectorSection>

          {deepDrawResult && (
            <InspectorSection
              title={t('sheetLab.deepDraw.resultsTitle')}
              meta={
                <Badge
                  variant={deepDrawResult.wallTearingSafetyFactor >= 1.2 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  {deepDrawResult.stages.length === 1
                    ? t('sheetLab.deepDraw.singleStageBadge', { count: deepDrawResult.stages.length })
                    : t('sheetLab.deepDraw.multiStageBadge', { count: deepDrawResult.stages.length })}
                </Badge>
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('sheetLab.deepDraw.blankDia')}
                  value={`${deepDrawResult.blankDiameterMM.toFixed(1)} mm`}
                />
                <MetricCard
                  label={t('sheetLab.deepDraw.totalDrawRatio')}
                  value={`${deepDrawResult.totalDrawRatio.toFixed(2)} (LDR ${deepDrawResult.allowableFirstDrawLdr.toFixed(2)})`}
                  wide
                />
                <MetricCard
                  label={t('sheetLab.springback.pressTonnage')}
                  value={`${deepDrawResult.totalPressTonnageMetricTonnes.toFixed(1)} t`}
                />
                <MetricCard
                  label={t('sheetLab.deepDraw.wallTearSf')}
                  value={`${deepDrawResult.wallTearingSafetyFactor.toFixed(2)}×`}
                />
                <MetricCard
                  label={t('sheetLab.deepDraw.blankHolder')}
                  value={`${(deepDrawResult.blankHolderForceN / 1000).toFixed(1)} kN`}
                />
                <MetricCard
                  label={t('sheetLab.deepDraw.singleDraw')}
                  value={
                    deepDrawResult.feasibleInSingleDraw
                      ? t('sheetLab.deepDraw.feasibleYes')
                      : t('sheetLab.deepDraw.feasibleNo', { count: deepDrawResult.stages.length })
                  }
                />
              </MetricGrid>

              <div className="mt-2 flex flex-col gap-1">
                {deepDrawResult.stages.map(st => (
                  <div
                    key={st.stage}
                    className="flex items-center justify-between rounded border border-[var(--line-soft)] bg-[var(--panel-2)] px-2 py-1 text-[10px]"
                  >
                    <span className="font-mono font-semibold text-[var(--ink)]">
                      {t('sheetLab.deepDraw.stageLabel', {
                        stage: st.stage,
                        inDia: st.inputDiameterMM.toFixed(1),
                        outDia: st.outputDiameterMM.toFixed(1),
                      })}
                    </span>
                    <span className="font-mono text-[var(--muted)]">
                      DR {st.drawRatio.toFixed(2)} · {(st.stageDrawForceN / 1000).toFixed(1)} kN
                      {st.annealRecommendedBeforeStage ? t('sheetLab.deepDraw.annealSuffix') : ''}
                    </span>
                  </div>
                ))}
              </div>
            </InspectorSection>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={brakeSubMode === 'press-brake' ? 'secondary' : 'outline'}
              onClick={() => setBrakeSubMode('press-brake')}
              data-cad-tab="brake-sub-seq"
            >
              {t('sheetLab.sub.pressBrake')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={brakeSubMode === 'bend-tree' ? 'secondary' : 'outline'}
              onClick={() => setBrakeSubMode('bend-tree')}
              data-cad-tab="brake-sub-bend-tree"
            >
              {t('sheetLab.sub.bendTree')}
            </Button>
          </div>
          {brakeSubMode === 'bend-tree' ? (
            <SheetBendTreeSection />
          ) : (
            <PressBrakeSeqSection />
          )}
        </div>
      )}
    </div>
  );
}
