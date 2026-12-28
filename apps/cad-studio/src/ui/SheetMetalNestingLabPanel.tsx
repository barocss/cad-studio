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
import {
  DockTab,
  DockTabs,
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatusBanner } from '@/components/ui/panel';
import { NumericDraftInput } from './NumericDraftInput';
import {
  SHEET_FORMING_MATERIAL_OPTIONS,
  evaluateDeepDrawValidated,
  evaluateSpringbackValidated,
  extractActiveSheetMetalParams,
  type ActiveSheetMetalSyncParams,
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

export function SheetMetalNestingLabPanel({ doc, onCommit }: SheetMetalNestingLabPanelProps) {
  const t = useStudioT();
  const [tab, setTab] = useState<SheetLabTab>('nesting');
  const [nestSubMode, setNestSubMode] = useState<NestSubMode>('enclosure');
  const [brakeSubMode, setBrakeSubMode] = useState<'press-brake' | 'bend-tree'>('press-brake');
  const [preset, setPreset] = useState<SheetEnclosurePreset>(SHEET_ENCLOSURE_PRESETS[0]);
  const [report, setReport] = useState<SheetMetalNestingStressReport | null>(null);
  const [syncedModel, setSyncedModel] = useState<ActiveSheetMetalSyncParams | null>(null);
  const [syncNotice, setSyncNotice] = useState<'synced' | 'none' | null>(null);
  const [nestSheetW, setNestSheetW] = useState<number>(600);
  const [nestSheetH, setNestSheetH] = useState<number>(400);
  const [nestPartW, setNestPartW] = useState<number>(180);
  const [nestPartH, setNestPartH] = useState<number>(130);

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

  const springbackOutcome = useMemo(
    () =>
      evaluateSpringbackValidated({
        material: sbMaterial,
        thicknessMM: sbThicknessMM,
        insideRadiusMM: sbRadiusMM,
        targetBendAngleDeg: sbAngleDeg,
        bendLengthMM: sbLengthMM,
        vDieFactor: sbVDieFactor,
      }),
    [sbMaterial, sbThicknessMM, sbRadiusMM, sbAngleDeg, sbLengthMM, sbVDieFactor],
  );
  const springbackResult = springbackOutcome.ok ? springbackOutcome.result : null;

  const deepDrawOutcome = useMemo(
    () =>
      evaluateDeepDrawValidated({
        material: ddMaterial,
        cupDiameterMM: ddCupDiaMM,
        cupHeightMM: ddCupHeightMM,
        thicknessMM: ddThicknessMM,
        bottomCornerRadiusMM: ddCornerRMM,
        flangeDiameterMM: ddFlangeDiaMM,
      }),
    [ddMaterial, ddCupDiaMM, ddCupHeightMM, ddThicknessMM, ddCornerRMM, ddFlangeDiaMM],
  );
  const deepDrawResult = deepDrawOutcome.ok ? deepDrawOutcome.result : null;

  const syncFromActiveSheetBody = () => {
    const extracted = extractActiveSheetMetalParams(doc);
    if (!extracted) {
      setSyncNotice('none');
      return;
    }
    setSyncedModel(extracted);
    setSyncNotice('synced');
    setNestPartW(extracted.widthMM);
    setNestPartH(extracted.heightMM);
    setSbThicknessMM(extracted.thicknessMM);
    setSbRadiusMM(extracted.bendRadiusMM);
    setSbLengthMM(extracted.widthMM);
  };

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
            {([
              { id: 'enclosure', tabId: 'sheet-nest-enclosure', label: t('sheetLab.sub.enclosure') },
              { id: 'live-nest', tabId: 'sheet-nest-live', label: t('sheetLab.sub.liveNest') },
              { id: 'corner-relief', tabId: 'sheet-nest-relief', label: t('sheetLab.sub.relief') },
            ] as const).map((sub) => {
              const active = nestSubMode === sub.id;
              return (
                <Button
                  key={sub.id}
                  type="button"
                  size="xs"
                  variant="outline"
                  aria-pressed={active}
                  className={
                    active
                      ? 'border-primary bg-primary/15 font-medium text-foreground hover:bg-primary/20'
                      : 'border-border/60 text-muted-foreground hover:text-foreground'
                  }
                  onClick={() => setNestSubMode(sub.id)}
                  data-cad-tab={sub.tabId}
                >
                  {sub.label}
                </Button>
              );
            })}
          </div>
          {nestSubMode === 'live-nest' ? (
            <LiveSheetNestSection
              sheetWidthMM={nestSheetW}
              sheetHeightMM={nestSheetH}
              partWidthMM={nestPartW}
              partHeightMM={nestPartH}
              thicknessMM={syncedModel?.thicknessMM}
              bendRadiusMM={syncedModel?.bendRadiusMM}
              onSheetWidthChange={setNestSheetW}
              onSheetHeightChange={setNestSheetH}
              onPartWidthChange={setNestPartW}
              onPartHeightChange={setNestPartH}
              onSyncFromModel={syncFromActiveSheetBody}
              syncNotice={syncNotice}
              syncedModel={syncedModel}
            />
          ) : nestSubMode === 'corner-relief' ? (
            <SheetCornerReliefSection />
          ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <div className="block-title">{t('sheetLab.enclosure.heading')}</div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={syncFromActiveSheetBody}
              data-cad-action="sheet-sync-active-body"
            >
              {t('sheetLab.syncFromModelBtn')}
            </Button>
          </div>
          {syncNotice === 'synced' && syncedModel && (
            <StatusBanner tone="ok" className="text-[11px]" data-sheet-sync-status="synced">
              {t('sheetLab.syncSuccess', {
                name: syncedModel.sourceName,
                w: syncedModel.widthMM,
                h: syncedModel.heightMM,
                t: syncedModel.thicknessMM,
                r: syncedModel.bendRadiusMM,
                k: syncedModel.kFactor.toFixed(3),
              })}
            </StatusBanner>
          )}
          {syncNotice === 'none' && (
            <StatusBanner tone="warn" className="text-[11px]" data-sheet-sync-status="none">
              {t('sheetLab.syncNoSheetBody')}
            </StatusBanner>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.sheetWidth')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.sheetWidth')}
                rule={{ min: 50 }}
                value={nestSheetW}
                onCommit={setNestSheetW}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'enclosure-sheet-w' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.sheetHeight')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.sheetHeight')}
                rule={{ min: 50 }}
                value={nestSheetH}
                onCommit={setNestSheetH}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'enclosure-sheet-h' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.partWidth')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.partWidth')}
                rule={{ min: 10 }}
                value={nestPartW}
                onCommit={setNestPartW}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'enclosure-part-w' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.partHeight')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.partHeight')}
                rule={{ min: 10 }}
                value={nestPartH}
                onCommit={setNestPartH}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'enclosure-part-h' }}
              />
            </label>
          </div>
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
              <Select
                value={sbMaterial}
                onValueChange={v => setSbMaterial(v as SheetFormingMaterialId)}
              >
                <SelectTrigger className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SHEET_FORMING_MATERIAL_OPTIONS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.field.thickT')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.field.thickT')}
                  value={sbThicknessMM}
                  onCommit={setSbThicknessMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${sbThicknessMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'springback-thickness' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.insideRi')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.springback.insideRi')}
                  value={sbRadiusMM}
                  onCommit={setSbRadiusMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${sbRadiusMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'springback-radius' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.targetAngle')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.springback.targetAngle')}
                  value={sbAngleDeg}
                  onCommit={setSbAngleDeg}
                  className={`h-6 px-1.5 font-mono text-[11px] ${sbAngleDeg <= 0 || sbAngleDeg >= 180 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'springback-angle' }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.bendLength')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.springback.bendLength')}
                  value={sbLengthMM}
                  onCommit={setSbLengthMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${sbLengthMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'springback-length' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.springback.vDieOpening')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.springback.vDieOpening')}
                  value={sbVDieFactor}
                  onCommit={setSbVDieFactor}
                  className={`h-6 px-1.5 font-mono text-[11px] ${sbVDieFactor < 4 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'springback-vdie' }}
                />
              </label>
            </div>
          </InspectorSection>

          {!springbackOutcome.ok && springbackOutcome.errors.length > 0 && (
            <StatusBanner tone="danger" className="text-[11px]" data-sheet-springback-error="true">
              {springbackOutcome.errors.map((err) => t(err.key as Parameters<typeof t>[0], err.vars)).join(' ')}
            </StatusBanner>
          )}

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
              <Select
                value={ddMaterial}
                onValueChange={v => setDdMaterial(v as SheetFormingMaterialId)}
              >
                <SelectTrigger className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SHEET_FORMING_MATERIAL_OPTIONS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.cupDia')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.deepDraw.cupDia')}
                  value={ddCupDiaMM}
                  onCommit={setDdCupDiaMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${ddCupDiaMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'deep-draw-dia' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.heightH')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.deepDraw.heightH')}
                  value={ddCupHeightMM}
                  onCommit={setDdCupHeightMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${ddCupHeightMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'deep-draw-height' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.field.thickT')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.field.thickT')}
                  value={ddThicknessMM}
                  onCommit={setDdThicknessMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${ddThicknessMM <= 0 ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'deep-draw-thick' }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.bottomCorner')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.deepDraw.bottomCorner')}
                  value={ddCornerRMM}
                  onCommit={setDdCornerRMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${ddCornerRMM < 0 || (ddCupDiaMM > 0 && ddCornerRMM >= ddCupDiaMM / 2) ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'deep-draw-corner-r' }}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('sheetLab.deepDraw.flangeDia')}</span>
                <NumericDraftInput
                  commitOnChange
                  ariaLabel={t('sheetLab.deepDraw.flangeDia')}
                  value={ddFlangeDiaMM}
                  onCommit={setDdFlangeDiaMM}
                  className={`h-6 px-1.5 font-mono text-[11px] ${ddCupDiaMM > 0 && ddFlangeDiaMM < ddCupDiaMM ? 'border-destructive' : ''}`}
                  dataAttr={{ 'data-cad-field': 'deep-draw-flange-dia' }}
                />
              </label>
            </div>
          </InspectorSection>

          {!deepDrawOutcome.ok && deepDrawOutcome.errors.length > 0 && (
            <StatusBanner tone="danger" className="text-[11px]" data-sheet-deep-draw-error="true">
              {deepDrawOutcome.errors.map((err) => t(err.key as Parameters<typeof t>[0], err.vars)).join(' ')}
            </StatusBanner>
          )}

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
            <PressBrakeSeqSection
              syncedThicknessMM={syncedModel?.thicknessMM}
              syncedBendRadiusMM={syncedModel?.bendRadiusMM}
            />
          )}
        </div>
      )}
    </div>
  );
}
