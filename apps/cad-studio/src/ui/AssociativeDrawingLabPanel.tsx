import { useMemo, useState } from 'react';
import type { GdtFeatureKind, GdtMaterialModifier } from '@barocss/cad-cae/mechanical';
import {
  FLANGE_DRAWING_VARIANTS,
  buildAssociativeFlangeSheet,
  buildFlangeDrawingStudioDoc,
  runAssociativeDrawingStressSuite,
  type AssociativeDrawingStressReport,
  type FlangeDrawingVariant,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  GDT_FASTENER_TYPE_OPTIONS,
  GDT_FEATURE_KIND_OPTIONS,
  GDT_MODIFIER_OPTIONS,
  runGdtFastenerAllocationCalc,
  runGdtVirtualConditionCalc,
} from './gdtY145PanelModel';
import { LiveDrawingInterchangeSection } from './LiveDrawingInterchangeSection';
import { BrepRevisionDiffSection } from './BrepRevisionDiffSection';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export interface AssociativeDrawingLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type DrawingLabTab = 'live-sheet' | 'drawing' | 'gdt-y145' | 'rev-diff';

export function AssociativeDrawingLabPanel({ doc, onCommit }: AssociativeDrawingLabPanelProps) {
  const t = useStudioT();
  const [tab, setTab] = useState<DrawingLabTab>('live-sheet');
  const [variant, setVariant] = useState<FlangeDrawingVariant>(FLANGE_DRAWING_VARIANTS[1]);
  const [report, setReport] = useState<AssociativeDrawingStressReport | null>(null);

  // ASME Y14.5 Virtual Condition inputs
  const [featureKind, setFeatureKind] = useState<GdtFeatureKind>('internal');
  const [modifier, setModifier] = useState<GdtMaterialModifier>('MMC');
  const [nominalSizeMM, setNominalSizeMM] = useState<number>(10.0);
  const [upperDevMM, setUpperDevMM] = useState<number>(0.2);
  const [lowerDevMM, setLowerDevMM] = useState<number>(-0.05);
  const [geoTolMM, setGeoTolMM] = useState<number>(0.25);

  // ASME Y14.5 Floating / Fixed Fastener inputs
  const [fastenerType, setFastenerType] = useState<'floating' | 'fixed'>('fixed');
  const [clearanceHoleMM, setClearanceHoleMM] = useState<number>(9.0);
  const [fastenerMmcMM, setFastenerMmcMM] = useState<number>(8.0);
  const [clearanceSharePct, setClearanceSharePct] = useState<number>(40);

  const liveSheet = useMemo(() => buildAssociativeFlangeSheet(variant), [variant]);
  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(liveSheet.svg)}`,
    [liveSheet.svg],
  );

  const vcResult = useMemo(() => {
    try {
      return runGdtVirtualConditionCalc({
        featureKind,
        nominalSizeMM,
        upperDevMM,
        lowerDevMM,
        geometricToleranceMM: geoTolMM,
        modifier,
      });
    } catch {
      return null;
    }
  }, [featureKind, nominalSizeMM, upperDevMM, lowerDevMM, geoTolMM, modifier]);

  const fastenerResult = useMemo(() => {
    try {
      return runGdtFastenerAllocationCalc({
        fastenerType,
        clearanceHoleMmcMM: clearanceHoleMM,
        fastenerMmcMM,
        clearanceSharePct,
      });
    } catch {
      return null;
    }
  }, [fastenerType, clearanceHoleMM, fastenerMmcMM, clearanceSharePct]);

  const loadVariant = (next: FlangeDrawingVariant) => {
    setVariant(next);
    onCommit(buildFlangeDrawingStudioDoc(next), true);
  };

  const runSuite = () => {
    onCommit(buildFlangeDrawingStudioDoc(variant), true);
    setReport(runAssociativeDrawingStressSuite());
  };

  return (
    <div className="flex flex-col gap-2.5" data-assoc-drawing-lab-panel="true">
      <DockTabs>
        <DockTab
          active={tab === 'live-sheet'}
          onClick={() => setTab('live-sheet')}
          cadTabId="drawing-live-sheet"
        >
          {t('assocDraw.tab.live')}
        </DockTab>
        <DockTab
          active={tab === 'drawing'}
          onClick={() => setTab('drawing')}
          cadTabId="drawing-sheet"
        >
          {t('assocDraw.tab.flange')}
        </DockTab>
        <DockTab
          active={tab === 'gdt-y145'}
          onClick={() => setTab('gdt-y145')}
          cadTabId="drawing-gdt-y145"
        >
          {t('assocDraw.tab.gdt')}
        </DockTab>
        <DockTab
          active={tab === 'rev-diff'}
          onClick={() => setTab('rev-diff')}
          cadTabId="drawing-rev-diff"
        >
          {t('assocDraw.tab.diff')}
        </DockTab>
      </DockTabs>

      {tab === 'live-sheet' ? (
        <LiveDrawingInterchangeSection doc={doc} />
      ) : tab === 'drawing' ? (
        <div className="flex flex-col gap-1.5">
          <div className="block-title">{t('assocDraw.sheet.heading')}</div>
          <div className="kv">
            <span>{t('assocDraw.sheet.activeFlange')}</span>
            <span className="mono">
              Rev {liveSheet.rev} · {liveSheet.measuredWidthMM}×{liveSheet.measuredHeightMM} mm (Ø{liveSheet.pilotDiamMM})
            </span>
          </div>
          <div className="kv">
            <span>{t('assocDraw.sheet.sectionAA')}</span>
            <span className="mono">
              {t('assocDraw.sheet.sectionSummary', { area: liveSheet.sectionAreaMM2, hatches: liveSheet.sectionHatchLineCount })}
            </span>
          </div>
          <div className="kv">
            <span>{t('assocDraw.sheet.viewsGdt')}</span>
            <span className="mono">
              {t('assocDraw.sheet.viewsSummary', {
                views: liveSheet.viewCount,
                dims: liveSheet.resolvedDimensionCount,
                fcf: liveSheet.gdtFrameCount,
                datums: liveSheet.datumCount,
              })}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap gap-1">
            {FLANGE_DRAWING_VARIANTS.slice(0, 3).map(v => (
              <Button
                key={v.rev}
                type="button"
                size="xs"
                variant={variant.rev === v.rev ? 'secondary' : 'outline'}
                onClick={() => loadVariant(v)}
              >
                {v.label}
              </Button>
            ))}
            <Button type="button" size="xs" variant="default" onClick={runSuite}>
              {t('assocDraw.sheet.runSuite')}
            </Button>
          </div>

          <div className="mt-1 rounded border border-[var(--line-soft)] bg-white p-1">
            <img
              src={svgDataUri}
              alt={t('assocDraw.sheet.svgAlt', { rev: liveSheet.rev })}
              className="block h-auto w-full"
            />
          </div>

          {report && (
            <div className="kv mt-1" data-assoc-drawing-lab-report="true">
              <span>{t('assocDraw.sheet.audit')}</span>
              <span className="mono">
                {report.qualified ? t('tolLab.stack.qualified') : t('tolLab.stack.failed')} ·{' '}
                {t('assocDraw.sheet.auditSummary', {
                  pct: '100',
                  hatches: liveSheet.sectionHatchLineCount,
                  area: liveSheet.sectionAreaMM2,
                })}
              </span>
            </div>
          )}
        </div>
      ) : tab === 'rev-diff' ? (
        <BrepRevisionDiffSection doc={doc} onCommit={onCommit} />
      ) : (
        <div className="flex flex-col gap-2.5" data-gdt-y145-panel="true">
          <InspectorSection title={t('assocDraw.gdt.vcTitle')}>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('assocDraw.gdt.featureKind')}</span>
              <Select
                value={featureKind}
                onValueChange={v => setFeatureKind(v as GdtFeatureKind)}
              >
                <SelectTrigger aria-label={t('assocDraw.gdt.featureKindAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GDT_FEATURE_KIND_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value} className="text-[11px]">
                      {t(`assocDraw.gdt.featureKind.${opt.value}` as StudioMessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('assocDraw.gdt.modifier')}</span>
              <Select
                value={modifier}
                onValueChange={v => setModifier(v as GdtMaterialModifier)}
              >
                <SelectTrigger aria-label={t('assocDraw.gdt.modifierAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GDT_MODIFIER_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value} className="text-[11px]">
                      {t(`assocDraw.gdt.modifier.${opt.value}` as StudioMessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.nominalDia')}</span>
                <Input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={nominalSizeMM}
                  onChange={e => setNominalSizeMM(Math.max(0.5, Number(e.target.value) || 10))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.geoTol')}</span>
                <Input
                  type="number"
                  min="0"
                  step="0.05"
                  value={geoTolMM}
                  onChange={e => setGeoTolMM(Math.max(0, Number(e.target.value) || 0))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.upperDev')}</span>
                <Input
                  type="number"
                  step="0.05"
                  value={upperDevMM}
                  onChange={e => setUpperDevMM(Number(e.target.value) || 0)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.lowerDev')}</span>
                <Input
                  type="number"
                  step="0.05"
                  value={lowerDevMM}
                  onChange={e => setLowerDevMM(Number(e.target.value) || 0)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            {vcResult && (
              <MetricGrid>
                <MetricCard
                  label={t('assocDraw.gdt.vcLabel')}
                  value={`Ø ${vcResult.virtualConditionMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('assocDraw.gdt.rcLabel')}
                  value={`Ø ${vcResult.resultantConditionMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('assocDraw.gdt.mmcLmcSize')}
                  value={`${vcResult.mmcSizeMM.toFixed(2)} / ${vcResult.lmcSizeMM.toFixed(2)} mm`}
                  wide
                />
                <MetricCard
                  label={t('assocDraw.gdt.maxBonusTol')}
                  value={`+${vcResult.maxBonusToleranceMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('assocDraw.gdt.innerOuterEnv')}
                  value={`${vcResult.innerBoundaryMM.toFixed(2)}–${vcResult.outerBoundaryMM.toFixed(2)}`}
                />
              </MetricGrid>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('assocDraw.gdt.fastenerTitle')}
            meta={
              fastenerResult && (
                <Badge
                  variant={fastenerResult.guaranteedNoInterference ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  {fastenerResult.guaranteedNoInterference ? t('assocDraw.gdt.interchangeable') : t('assocDraw.gdt.interference')}
                </Badge>
              )
            }
          >
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('assocDraw.gdt.fastenerType')}</span>
              <Select
                value={fastenerType}
                onValueChange={v => setFastenerType(v as 'floating' | 'fixed')}
              >
                <SelectTrigger aria-label={t('assocDraw.gdt.fastenerTypeAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GDT_FASTENER_TYPE_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value} className="text-[11px]">
                      {t(`assocDraw.gdt.fastenerType.${opt.value}` as StudioMessageKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.holeMmc')}</span>
                <Input
                  type="number"
                  min="1"
                  step="0.2"
                  value={clearanceHoleMM}
                  onChange={e => setClearanceHoleMM(Math.max(1, Number(e.target.value) || 9))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('assocDraw.gdt.boltMmc')}</span>
                <Input
                  type="number"
                  min="1"
                  step="0.2"
                  value={fastenerMmcMM}
                  onChange={e => setFastenerMmcMM(Math.max(1, Number(e.target.value) || 8))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              {fastenerType === 'fixed' && (
                <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                  <span>{t('assocDraw.gdt.clearPct')}</span>
                  <Input
                    type="number"
                    min="10"
                    max="90"
                    step="5"
                    value={clearanceSharePct}
                    onChange={e => setClearanceSharePct(Math.max(10, Math.min(90, Number(e.target.value) || 40)))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              )}
            </div>

            {fastenerResult && (
              <MetricGrid>
                <MetricCard
                  label={t('assocDraw.gdt.clearanceHoleTol')}
                  value={`Ø ${fastenerResult.clearanceHolePositionTolAtMmcMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={fastenerType === 'fixed' ? t('assocDraw.gdt.tappedHoleTol') : t('assocDraw.gdt.matingHoleTol')}
                  value={`Ø ${fastenerResult.matingHolePositionTolAtMmcMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('assocDraw.gdt.worstClearance')}
                  value={`${fastenerResult.worstCaseClearanceMM.toFixed(3)} mm`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>
        </div>
      )}
    </div>
  );
}
