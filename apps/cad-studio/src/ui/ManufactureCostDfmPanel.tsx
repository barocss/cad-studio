import { useEffect, useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { DfmAnalysisReport, DfmMaterialId, DfmProcess, ManufacturingProcessKind, VolumePriceCurvePoint } from '@barocss/cad-cae';
import type { LcaManufacturingRegion, LcaMaterialId } from '@barocss/cad-cae/manufacturing';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  evaluateStudioDfmCost,
  type StudioToleranceTier,
} from '../viewport/manufactureLiveEngine';
import { Button } from '@/components/ui/button';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DfmUnifiedSection } from './DfmUnifiedSection';
import { buildCanonicalCostSnapshot, type ProcessQuoteItem } from '../manufacturing/costQuoteSingleSource';
import {
  DFM_TO_COMPARISON_PROCESS,
  extractCanonicalQuoteBreakdown,
  reconcileProcessEstimatesWithUnifiedQuotes,
  type CanonicalProcessQuoteBreakdown,
} from '../manufacturing/manufactureQuoteSync';
import { DFM_UNIFIED_PROCESSES, evaluateStudioUnifiedDfm } from './dfmUnifiedPanelModel';
import { CONTROL, FIELD } from './panelStyles';
import { ManufactureSustainabilityLcaSection } from './ManufactureSustainabilityLcaSection';
import {
  formatWorkspaceReportCsv,
  WorkspaceKpiGrid,
  WorkspaceReportExportBar,
} from './WorkspaceKpiCard';

export interface ManufactureCostQuoteState {
  material: DfmMaterialId;
  quantity: number;
  toleranceTier: StudioToleranceTier;
}

export const DEFAULT_MANUFACTURE_COST_QUOTE: ManufactureCostQuoteState = {
  material: 'aluminum-6061',
  quantity: 50,
  toleranceTier: 'precision',
};

export interface ManufactureCostDfmPanelProps {
  doc?: StudioDoc;
  bodies: readonly BodyResult[];
  quote?: ManufactureCostQuoteState;
  onQuoteChange?(patch: Partial<ManufactureCostQuoteState>): void;
  onFocusFinding?: (
    selection: Selection,
    bounds?: { readonly min: [number, number, number]; readonly max: [number, number, number] },
  ) => void;
}

const MATERIALS: readonly { id: DfmMaterialId; label: string }[] = [
  { id: 'aluminum-6061', label: 'Aluminum 6061-T6' },
  { id: 'steel-1018', label: 'Mild Steel 1018' },
  { id: 'stainless-304', label: 'Stainless Steel 304' },
  { id: 'titanium-ti6al4v', label: 'Titanium Ti-6Al-4V' },
  { id: 'abs', label: 'ABS Thermoplastic' },
  { id: 'nylon-pa12', label: 'Nylon PA12' },
];

const QUANTITIES = [1, 10, 50, 250, 1000, 5000] as const;

const PROCESS_LABELS: Record<ManufacturingProcessKind, string> = {
  'cnc-milling': 'CNC Milling',
  'sheet-metal': 'Sheet Metal',
  'injection-molding': 'Injection Mold',
  'additive-fdm': '3D Print FDM',
  'additive-sla': '3D Print SLA',
  'additive-sls': '3D Print SLS',
  'additive-dmls': 'Metal DMLS',
};

export function ManufactureCostDfmPanel({ doc, bodies, quote, onQuoteChange, onFocusFinding }: ManufactureCostDfmPanelProps) {
  const t = useStudioT();
  const [subTab, setSubTab] = useState<'cost-dfm' | 'lca'>('cost-dfm');
  const [activeDfmProcess, setActiveDfmProcess] = useState<DfmProcess>('cnc-3axis');
  const [localQuote, setLocalQuote] = useState<ManufactureCostQuoteState>(DEFAULT_MANUFACTURE_COST_QUOTE);
  const current = quote ?? localQuote;
  const { material, quantity, toleranceTier } = current;
  const [qtyDraft, setQtyDraft] = useState<string>(() => String(quantity));
  useEffect(() => {
    setQtyDraft(String(quantity));
  }, [quantity]);
  const [lcaMaterial, setLcaMaterial] = useState<LcaMaterialId>(material);
  const [lcaProcess, setLcaProcess] = useState<ManufacturingProcessKind>('cnc-milling');
  const [lcaRegion, setLcaRegion] = useState<LcaManufacturingRegion>('north-america');
  const updateQuote = (patch: Partial<ManufactureCostQuoteState>) => {
    if (patch.material) setLcaMaterial(patch.material);
    if (onQuoteChange) onQuoteChange(patch);
    else setLocalQuote(prev => ({ ...prev, ...patch }));
  };
  const handleLcaMaterialChange = (nextMat: LcaMaterialId) => {
    setLcaMaterial(nextMat);
    if (MATERIALS.some(m => m.id === nextMat)) {
      if (onQuoteChange) onQuoteChange({ material: nextMat as DfmMaterialId });
      else setLocalQuote(prev => ({ ...prev, material: nextMat as DfmMaterialId }));
    }
  };

  const report = useMemo(
    () => evaluateStudioDfmCost(bodies, { material, quantity, toleranceTier }),
    [bodies, material, quantity, toleranceTier],
  );

  const { unifiedQuotesByProcess, unifiedDfmByComparisonProcess, activeDfmReport } = useMemo(() => {
    if (!doc) {
      return {
        unifiedQuotesByProcess: {} as Partial<Record<ManufacturingProcessKind, CanonicalProcessQuoteBreakdown>>,
        unifiedDfmByComparisonProcess: {} as Partial<Record<ManufacturingProcessKind, DfmAnalysisReport>>,
        activeDfmReport: null as DfmAnalysisReport | null,
      };
    }
    const quotesMap: Partial<Record<ManufacturingProcessKind, CanonicalProcessQuoteBreakdown>> = {};
    const dfmMap: Partial<Record<ManufacturingProcessKind, DfmAnalysisReport>> = {};
    let selectedReport: DfmAnalysisReport | null = null;
    for (const proc of DFM_UNIFIED_PROCESSES) {
      const dfm = evaluateStudioUnifiedDfm(doc, { process: proc.id, material, quantity });
      if (proc.id === activeDfmProcess) selectedReport = dfm;
      const mappedKind = DFM_TO_COMPARISON_PROCESS[proc.id];
      if (!mappedKind || !dfm) continue;
      if (!quotesMap[mappedKind]) {
        quotesMap[mappedKind] = extractCanonicalQuoteBreakdown(dfm.quote, quantity);
      }
      if (!dfmMap[mappedKind]) {
        dfmMap[mappedKind] = dfm;
      }
    }
    return {
      unifiedQuotesByProcess: quotesMap,
      unifiedDfmByComparisonProcess: dfmMap,
      activeDfmReport: selectedReport,
    };
  }, [doc, material, quantity, activeDfmProcess]);

  if (!report) {
    return (
      <div className="mfg-section" role="tabpanel" aria-label={t('mfg.cost.panelAria')} data-mfg-cost-panel="true">
        <div className="empty">{t('mfg.cost.empty')}</div>
      </div>
    );
  }

  const reconciledEstimates = reconcileProcessEstimatesWithUnifiedQuotes(
    report.comparison.estimates,
    unifiedQuotesByProcess,
  );
  const canonicalUnitCostByProcess: Partial<Record<ManufacturingProcessKind, number>> = {};
  for (const est of reconciledEstimates) {
    canonicalUnitCostByProcess[est.process] = est.unitCostUSD;
  }
  const viableEstimates = reconciledEstimates.filter(est => {
    const dfm = unifiedDfmByComparisonProcess[est.process];
    return !dfm || (dfm.pass && !dfm.findings.some(f => f.severity === 'error'));
  });
  const best = viableEstimates[0] ?? reconciledEstimates[0];
  const kpiDfmReport = activeDfmReport ?? (best ? unifiedDfmByComparisonProcess[best.process] : undefined) ?? null;
  const kpiDfmErrorCount = kpiDfmReport
    ? kpiDfmReport.findings.filter(f => f.severity === 'error').length
    : 0;
  const kpiDfmWarnCount = kpiDfmReport
    ? kpiDfmReport.findings.filter(f => f.severity === 'warning').length
    : 0;
  const canonicalCnc = (() => {
    const items: ProcessQuoteItem[] = [];
    for (const est of reconciledEstimates) {
      const processId: ProcessQuoteItem['processId'] | null =
        est.process === 'cnc-milling' ? 'cnc'
        : est.process === 'sheet-metal' ? 'sheet-metal'
        : est.process === 'injection-molding' ? 'injection'
        : est.process.startsWith('additive-') ? 'printing'
        : null;
      if (processId && !items.some(i => i.processId === processId)) {
        items.push({ processId, totalUsd: est.unitCostUSD * quantity, quantity });
      }
    }
    try {
      return items.some(i => i.processId === 'cnc') ? buildCanonicalCostSnapshot(items) : null;
    } catch {
      return null;
    }
  })();
  const allCurveVals = report.volumeCurve.flatMap(pt => [pt.cncUnitUSD, pt.injectionUnitUSD, pt.additiveUnitUSD]).filter(v => v > 0);
  const logYMin = Math.log10(Math.max(1, Math.min(...allCurveVals) * 0.8));
  const logYMax = Math.log10(Math.max(10, Math.max(...allCurveVals) * 1.15));
  const logYSpan = Math.max(0.5, logYMax - logYMin);
  const logMin = Math.log10(1);
  const logMax = Math.log10(5000);
  const curvePolyline = (pick: (pt: VolumePriceCurvePoint) => number) =>
    report.volumeCurve
      .map(pt => {
        const tx = (Math.log10(Math.max(1, pt.quantity)) - logMin) / (logMax - logMin);
        const ty = (Math.log10(Math.max(1, pick(pt))) - logYMin) / logYSpan;
        const x = 16 + tx * 268;
        const y = 74 - Math.max(0, Math.min(1, ty)) * 54;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="mfg-section" role="tabpanel" aria-label={t('mfg.cost.panelAria')} data-mfg-cost-panel="true">
      {doc && (
        <div className="mb-2">
          <DockTabs>
            <DockTab
              active={subTab === 'cost-dfm'}
              onClick={() => setSubTab('cost-dfm')}
              cadTabId="mfg-cost-dfm"
            >
              {t('mfg.cost.subTabCostDfm')}
            </DockTab>
            <DockTab
              active={subTab === 'lca'}
              onClick={() => setSubTab('lca')}
              cadTabId="mfg-sustainability-lca"
            >
              {t('mfg.cost.subTabLca')}
            </DockTab>
          </DockTabs>
        </div>
      )}
      {doc && subTab === 'lca' ? (
        <ManufactureSustainabilityLcaSection
          doc={doc}
          initialMaterial={material}
          material={lcaMaterial}
          onMaterialChange={handleLcaMaterialChange}
          process={lcaProcess}
          onProcessChange={setLcaProcess}
          region={lcaRegion}
          onRegionChange={setLcaRegion}
          costMaterial={material}
          quantity={quantity}
          canonicalUnitCostByProcess={canonicalUnitCostByProcess}
        />
      ) : (
      <>
      {doc && (
        <DfmUnifiedSection
          doc={doc}
          bodies={bodies}
          material={material}
          quantity={quantity}
          boundingBoxMM={report.boundingBoxMM}
          process={activeDfmProcess}
          onProcessChange={setActiveDfmProcess}
          onFocusFinding={onFocusFinding}
        />
      )}
      <div className="block">
        <div className="block-title">{t('mfg.cost.inputsTitle')}</div>
        <div className="kv">
          <span>{t('mfg.cost.envelope')}</span>
          <span className="mono">
            {report.boundingBoxMM[0]} × {report.boundingBoxMM[1]} × {report.boundingBoxMM[2]} mm
          </span>
        </div>
        <div className="kv">
          <span>{t('mfg.cost.solidMetrics')}</span>
          <span className="mono">
            {t('mfg.cost.solidMetricsVal', { vol: report.volumeCM3, faces: report.faceCount, bores: report.boreCount })}
          </span>
        </div>
        <label className={FIELD} style={{ marginTop: 4 }}>
          <span>{t('mfg.cost.material')}</span>
          <Select
            value={material}
            onValueChange={v => updateQuote({ material: v as DfmMaterialId })}
          >
            <SelectTrigger className={CONTROL} aria-label={t('mfg.cost.material')} size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MATERIALS.map(m => (
                <SelectItem key={m.id} value={m.id}>
                  {t(`mfg.cost.mat.${m.id}` as 'mfg.cost.mat.aluminum-6061')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className={FIELD}>
          <span>{t('mfg.cost.tolerance')}</span>
          <Select
            value={toleranceTier}
            onValueChange={v => updateQuote({ toleranceTier: v as StudioToleranceTier })}
          >
            <SelectTrigger className={CONTROL} aria-label={t('mfg.cost.tolerance')} size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="standard">{t('mfg.cost.toleranceStandard')}</SelectItem>
              <SelectItem value="precision">{t('mfg.cost.tolerancePrecision')}</SelectItem>
              <SelectItem value="tight">{t('mfg.cost.toleranceTight')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {QUANTITIES.map(q => (
            <Button
              key={q}
              type="button"
              size="xs"
              variant={quantity === q ? 'secondary' : 'outline'}
              data-mfg-cost-qty={q}
              onClick={() => updateQuote({ quantity: q })}
            >
              {q >= 1000 ? `${q / 1000}k` : String(q)} u
            </Button>
          ))}
        </div>
        <label className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span>{t('mfg.cost.customQty')}</span>
          <input
            type="number"
            min={1}
            max={100000}
            step={1}
            aria-label={t('mfg.cost.customQtyAria')}
            data-mfg-cost-qty-input="true"
            className="h-7 w-24 rounded border border-border bg-background px-2 text-right font-mono text-[12px] text-foreground"
            value={qtyDraft}
            onChange={e => {
              const raw = e.target.value;
              setQtyDraft(raw);
              const parsed = Number(raw);
              if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 1) {
                updateQuote({ quantity: Math.max(1, Math.min(100000, Math.round(parsed))) });
              }
            }}
            onBlur={() => {
              const parsed = Number(qtyDraft);
              if (qtyDraft.trim() === '' || !Number.isFinite(parsed) || parsed < 1) {
                setQtyDraft(String(quantity));
              } else {
                const clamped = Math.max(1, Math.min(100000, Math.round(parsed)));
                setQtyDraft(String(clamped));
                if (clamped !== quantity) updateQuote({ quantity: clamped });
              }
            }}
          />
        </label>
      </div>

      {best && (
        <div style={{ marginTop: 8 }} data-mfg-cost-best="true">
          <WorkspaceKpiGrid
            workspace="manufacture"
            metrics={[
              {
                id: 'unit-cost',
                label: t('mfg.cost.kpiUnitCost'),
                value: `$${best.unitCostUSD.toFixed(2)}`,
                sub: t(`mfg.cost.proc.${best.process}` as 'mfg.cost.proc.cnc-milling'),
                badge: t('mfg.cost.kpiBestBadge'),
                tone: 'ok',
              },
              (() => {
                if (kpiDfmErrorCount > 0 || (kpiDfmReport && !kpiDfmReport.pass)) {
                  return {
                    id: 'dfm-status',
                    label: t('mfg.cost.kpiDfmCheck'),
                    value: t('mfg.cost.kpiDfmFail', { count: Math.max(1, kpiDfmErrorCount) }),
                    sub: t('mfg.cost.kpiFacesBores', { faces: report.faceCount, bores: report.boreCount }),
                    badge: t('mfg.cost.kpiFailBadge'),
                    tone: 'warn' as const,
                  };
                }
                if (kpiDfmWarnCount > 0) {
                  return {
                    id: 'dfm-status',
                    label: t('mfg.cost.kpiDfmCheck'),
                    value: t('mfg.cost.kpiDfmWarn', { count: kpiDfmWarnCount }),
                    sub: t('mfg.cost.kpiFacesBores', { faces: report.faceCount, bores: report.boreCount }),
                    badge: t('mfg.cost.kpiWarnBadge'),
                    tone: 'warn' as const,
                  };
                }
                return {
                  id: 'dfm-status',
                  label: t('mfg.cost.kpiDfmCheck'),
                  value: report.whatIfSavings.length === 0 ? t('mfg.cost.kpiPass') : t('mfg.cost.kpiTips', { count: report.whatIfSavings.length }),
                  sub: t('mfg.cost.kpiFacesBores', { faces: report.faceCount, bores: report.boreCount }),
                  badge: report.whatIfSavings.length === 0 ? 'OK' : 'OPT',
                  tone: (report.whatIfSavings.length === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                };
              })(),
              {
                id: 'cycle-cost',
                label: t('mfg.cost.kpiBatch'),
                value: `$${(best.unitCostUSD * quantity).toFixed(0)}`,
                sub: `${quantity.toLocaleString()}u · $${best.machiningOrCycleCostPerUnitUSD.toFixed(2)}`,
                tone: 'neutral',
              },
            ]}
          />
          <div className="muted small" style={{ marginTop: 4 }}>
            {t('mfg.cost.bestBreakdown', {
              process: t(`mfg.cost.proc.${best.process}` as 'mfg.cost.proc.cnc-milling'),
              stock: best.materialCostPerUnitUSD.toFixed(2),
              setup: best.setupCostPerUnitUSD.toFixed(2),
              cycle: best.machiningOrCycleCostPerUnitUSD.toFixed(2),
            })}
          </div>
        </div>
      )}

      <div className="block" style={{ marginTop: 8 }}>
        <div className="block-title">{t('mfg.cost.processComparison', { qty: quantity.toLocaleString() })}</div>
        {canonicalCnc && (
          <div className="kv" data-canonical-cnc-cost="true">
            <span>{t('mfg.cost.cncCanonicalTotal')}</span>
            <span className="mono">{canonicalCnc.formattedCncTotal} ({t('mfg.dfm.unitPrice', { price: canonicalCnc.cncUnitUsd.toFixed(2) })})</span>
          </div>
        )}
        {Object.keys(unifiedQuotesByProcess).length > 0 && (
          <div className="muted small" data-mfg-cost-synced="true" style={{ marginBottom: 4 }}>
            {t('mfg.cost.unifiedSourceNote')}
          </div>
        )}
        {reconciledEstimates.map(est => (
          <div className="kv" key={est.process}>
            <span>{t(`mfg.cost.proc.${est.process}` as 'mfg.cost.proc.cnc-milling')}</span>
            <span className="mono">
              {t('mfg.dfm.unitPrice', { price: est.unitCostUSD.toFixed(2) })}
              {est.toolingCostTotalUSD > 0 ? t('mfg.cost.toolingAddon', { amount: Math.round(est.toolingCostTotalUSD).toLocaleString() }) : ''}
            </span>
          </div>
        ))}
        <div style={{ marginTop: 6, background: '#0f172a', borderRadius: 4, padding: 6, border: '1px solid rgba(255,255,255,0.14)' }}>
          <svg viewBox="0 0 300 90" width="100%" height="90" aria-label={t('mfg.cost.curveAria')}>
            <text x="10" y="12" fill="#cbd5e1" fontFamily="ui-monospace, monospace" fontSize="8.5">
              {t('mfg.cost.curveTitle')}
            </text>
            <line x1="16" y1="74" x2="284" y2="74" stroke="rgba(148,163,184,0.35)" strokeWidth="1" />
            <polyline fill="none" stroke="#38bdf8" strokeWidth="1.8" points={curvePolyline(p => p.cncUnitUSD)} />
            <polyline fill="none" stroke="#f97316" strokeWidth="1.8" points={curvePolyline(p => p.additiveUnitUSD)} />
            <polyline fill="none" stroke="#22c55e" strokeWidth="1.8" points={curvePolyline(p => p.injectionUnitUSD)} />
            <text x="16" y="86" fill="#94a3b8" fontFamily="ui-monospace, monospace" fontSize="7.8">
              {t('mfg.cost.curveLegend')}
            </text>
          </svg>
        </div>
      </div>

      {report.whatIfSavings.length > 0 && (
        <div className="block" style={{ marginTop: 8 }} data-mfg-cost-whatif="true">
          <div className="block-title">{t('mfg.cost.whatIfSavings')}</div>
          {report.whatIfSavings.slice(0, 3).map(rec => (
            <div key={rec.id} className="kv" style={{ alignItems: 'baseline', gap: 6, marginTop: 3 }}>
              <span style={{ fontSize: 11 }}>{rec.title}</span>
              <span className="mono" style={{ fontSize: 11, color: '#4ade80', whiteSpace: 'nowrap' }}>
                -${rec.unitSavingsUSD.toFixed(2)}/u (-{rec.savingsPct.toFixed(0)}%)
              </span>
            </div>
          ))}
        </div>
      )}

      <WorkspaceReportExportBar
        workspace="manufacture"
        jsonFilename="barocss-dfm-quote.json"
        csvFilename="barocss-dfm-quote.csv"
        buildJson={() => ({
          workspace: 'manufacture',
          material,
          quantity,
          toleranceTier,
          boundingBoxMM: report.boundingBoxMM,
          volumeCM3: report.volumeCM3,
          recommendedProcess: report.comparison.recommendedProcess,
          estimates: reconciledEstimates,
          whatIfSavings: report.whatIfSavings,
        })}
        buildCsv={() => formatWorkspaceReportCsv(
          reconciledEstimates.map(est => ({
            process: PROCESS_LABELS[est.process],
            material,
            quantity,
            toleranceTier,
            unitCostUSD: est.unitCostUSD.toFixed(2),
            batchTotalUSD: (est.unitCostUSD * quantity).toFixed(2),
            materialCostUSD: est.materialCostPerUnitUSD.toFixed(2),
            setupCostUSD: est.setupCostPerUnitUSD.toFixed(2),
            cycleCostUSD: est.machiningOrCycleCostPerUnitUSD.toFixed(2),
            toolingCostUSD: est.toolingCostTotalUSD.toFixed(2),
          })),
        )}
      />
      </>
      )}
    </div>
  );
}
