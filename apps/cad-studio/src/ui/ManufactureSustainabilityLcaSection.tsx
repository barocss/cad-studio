import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { ManufacturingProcessKind } from '@barocss/cad-cae';
import type {
  LcaManufacturingRegion,
  LcaMaterialId,
} from '@barocss/cad-cae/manufacturing';
import { Badge } from '@/components/ui/badge';
import {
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
  LCA_MATERIAL_OPTIONS,
  LCA_PROCESS_OPTIONS,
  LCA_REGION_OPTIONS,
  evaluateStudioSustainabilityLca,
  formatLcaPctDelta,
} from './manufactureLcaPanelModel';

export interface ManufactureSustainabilityLcaSectionProps {
  readonly doc: StudioDoc;
  readonly initialMaterial?: LcaMaterialId;
  readonly material?: LcaMaterialId;
  readonly onMaterialChange?: (next: LcaMaterialId) => void;
  readonly process?: ManufacturingProcessKind;
  readonly onProcessChange?: (next: ManufacturingProcessKind) => void;
  readonly region?: LcaManufacturingRegion;
  readonly onRegionChange?: (next: LcaManufacturingRegion) => void;
  readonly costMaterial?: string;
  readonly quantity: number;
  readonly canonicalUnitCostByProcess?: Readonly<Partial<Record<ManufacturingProcessKind, number>>>;
}

export function ManufactureSustainabilityLcaSection({
  doc,
  initialMaterial = 'aluminum-6061',
  material: controlledMaterial,
  onMaterialChange,
  process: controlledProcess,
  onProcessChange,
  region: controlledRegion,
  onRegionChange,
  costMaterial,
  quantity,
  canonicalUnitCostByProcess,
}: ManufactureSustainabilityLcaSectionProps) {
  const t = useStudioT();
  const [localMaterial, setLocalMaterial] = useState<LcaMaterialId>(initialMaterial);
  const [localProcess, setLocalProcess] = useState<ManufacturingProcessKind>('cnc-milling');
  const [localRegion, setLocalRegion] = useState<LcaManufacturingRegion>('north-america');
  const material = controlledMaterial ?? localMaterial;
  const process = controlledProcess ?? localProcess;
  const region = controlledRegion ?? localRegion;
  const setMaterial = onMaterialChange ?? setLocalMaterial;
  const setProcess = onProcessChange ?? setLocalProcess;
  const setRegion = onRegionChange ?? setLocalRegion;
  const useCanonicalBaselineCost = (!costMaterial || costMaterial === material)
    && canonicalUnitCostByProcess?.[process] != null;

  const report = useMemo(
    () => evaluateStudioSustainabilityLca(doc, { material, process, region, quantity }),
    [doc, material, process, region, quantity],
  );

  if (!report) {
    return (
      <div className="p-2 text-[11.5px] text-muted-foreground" data-mfg-lca-panel="true">
        {t('mfg.lca.empty')}
      </div>
    );
  }

  const { lca, phases, ecoComparison } = report;

  return (
    <div className="flex flex-col gap-2.5" data-mfg-lca-panel="true">
      <InspectorSection
        title={t('mfg.lca.inputsTitle')}
        meta={
          <Badge variant="outline" className="font-mono text-[10px]">
            {t('mfg.lca.batchBadge', { qty: lca.quantity })}
          </Badge>
        }
      >
        <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
          <span>{t('mfg.lca.materialFeedstock')}</span>
          <Select value={material} onValueChange={(v) => setMaterial(v as LcaMaterialId)}>
            <SelectTrigger className="h-7 text-[11px]" data-cad-field="lca-material">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LCA_MATERIAL_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {t(`mfg.lca.mat.${opt.value}` as 'mfg.lca.mat.aluminum-6061')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('mfg.lca.process')}</span>
            <Select value={process} onValueChange={(v) => setProcess(v as ManufacturingProcessKind)}>
              <SelectTrigger className="h-7 text-[11px]" data-cad-field="lca-process">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LCA_PROCESS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {t(`mfg.cost.proc.${opt.value}` as 'mfg.cost.proc.cnc-milling')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('mfg.lca.electricityGrid')}</span>
            <Select value={region} onValueChange={(v) => setRegion(v as LcaManufacturingRegion)}>
              <SelectTrigger className="h-7 text-[11px]" data-cad-field="lca-region">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LCA_REGION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {t(`mfg.lca.region.${opt.value}` as 'mfg.lca.region.global-avg')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>
      </InspectorSection>

      <InspectorSection
        title={t('mfg.lca.impactTitle')}
        meta={
          <Badge variant="secondary" className="font-mono text-[10px]">
            {t('mfg.lca.batchCo2Badge', { kg: lca.batchTotal.carbonFootprintKgCO2e.toFixed(1) })}
          </Badge>
        }
      >
        <MetricGrid>
          <MetricCard
            label={t('mfg.lca.carbonFootprint')}
            value={`${lca.perUnit.carbonFootprintKgCO2e.toFixed(3)} kg CO₂e`}
          />
          <MetricCard
            label={t('mfg.lca.totalEnergy')}
            value={`${lca.perUnit.totalEnergyMJ.toFixed(2)} MJ`}
          />
          <MetricCard
            label={t('mfg.lca.partStockMass')}
            value={`${(lca.partMassKg * 1000).toFixed(1)} g / ${(lca.feedstockMassKg * 1000).toFixed(1)} g`}
            wide
          />
          <MetricCard
            label={t('mfg.lca.airAcidification')}
            value={`${(lca.perUnit.airAcidificationKgSO2e * 1000).toFixed(2)} g SO₂e`}
          />
          <MetricCard
            label={t('mfg.lca.waterEutrophication')}
            value={`${(lca.perUnit.waterEutrophicationKgPO4e * 1000).toFixed(2)} g PO₄e`}
          />
        </MetricGrid>
      </InspectorSection>

      <InspectorSection title={t('mfg.lca.phaseTitle')}>
        <div className="flex flex-col gap-1.5">
          {phases.map((p) => {
            const isCredit = p.kgCo2e < 0;
            const shareText = isCredit
              ? `-${Math.round(p.sharePct)}% · ${t('mfg.lca.creditBadge')}`
              : `${Math.round(p.sharePct)}%`;
            return (
              <div key={p.id} className="flex flex-col gap-0.5" data-lca-phase={p.id} data-lca-credit={isCredit ? 'true' : 'false'}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-foreground/90">{t(`mfg.lca.phase.${p.id}` as 'mfg.lca.phase.material')}</span>
                  <span className={`font-mono text-[10.5px] tabular-nums ${isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                    {p.kgCo2e.toFixed(3)} kg ({shareText})
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className={`h-full rounded-full ${isCredit ? 'ml-auto bg-emerald-500' : 'bg-primary'}`}
                    style={{ width: `${Math.min(100, Math.max(2, p.sharePct)).toFixed(1)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </InspectorSection>

      <InspectorSection
        title={t('mfg.lca.paretoTitle')}
        meta={
          <Badge variant="outline" className="font-mono text-[10px]">
            {t('mfg.lca.paretoCount', { count: ecoComparison.paretoFrontierIds.length })}
          </Badge>
        }
      >
        <div className="flex flex-col gap-1.5">
          {ecoComparison.alternatives.map((alt) => {
            const isRec = alt.id === ecoComparison.recommendedId;
            const altLabelKey = `mfg.lca.alt.${alt.id}` as 'mfg.lca.alt.baseline';
            const altDisplayLabel =
              alt.id === 'baseline'
              || alt.id === 'recycled-al-nordic'
              || alt.id === 'bio-pa11-sls'
              || alt.id === 'steel-1018-cnc'
                ? t(altLabelKey)
                : alt.label;
            return (
              <div
                key={alt.id}
                data-cad-lca-alt={alt.id}
                className="flex flex-col gap-1 rounded-md border border-border/60 bg-[var(--studio-field)] px-2 py-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-medium text-foreground">
                    {altDisplayLabel}
                  </span>
                  <div className="flex items-center gap-1">
                    {isRec && (
                      <Badge variant="default" className="px-1 py-0 text-[9px]">
                        {t('mfg.lca.badgeBest')}
                      </Badge>
                    )}
                    {alt.isParetoOptimal && (
                      <Badge variant="secondary" className="px-1 py-0 text-[9px]">
                        {t('mfg.lca.badgePareto')}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
                  <span>
                    {alt.result.perUnit.carbonFootprintKgCO2e.toFixed(3)} kg CO₂e (
                    {formatLcaPctDelta(alt.deltaVsBaseline.carbonPercent)})
                  </span>
                  <span
                    data-lca-baseline-cost={alt.id === 'baseline' ? 'true' : undefined}
                    data-lca-canonical-cost={alt.id === 'baseline' && useCanonicalBaselineCost ? 'true' : undefined}
                  >
                    ${(alt.id === 'baseline' && useCanonicalBaselineCost
                      ? canonicalUnitCostByProcess![process]!
                      : alt.result.cost.unitCostUSD
                    ).toFixed(2)} (
                    {formatLcaPctDelta(alt.deltaVsBaseline.unitCostPercent)})
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </InspectorSection>
    </div>
  );
}
