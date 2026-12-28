import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdhesiveLapJointKind } from '@barocss/cad-cae/mechanical';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { ParametricToleranceReport, ToleranceDistributionKind } from '@barocss/cad-model/engine';
import {
  TOLERANCE_SCENARIOS,
  buildShaftBearingStackStudioDoc,
  evaluateToleranceScenarioLive,
  runToleranceStackUpStressSuite,
  type ToleranceScenarioSpec,
  type ToleranceStackUpStressReport,
} from '@barocss/cad-model/app';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  VSA_DISTRIBUTION_OPTIONS,
  VSA_METRIC_OPTIONS,
  VSA_QMC_SAMPLE_OPTIONS,
  buildParametricVsaDemoDoc,
  executeParametricVsa,
  seedVsaToleranceRows,
  suggestSpecLimits,
  vsaMetricUnit,
  type VsaParameterTolRow,
  type VsaStandardMetricKind,
} from './toleranceVsaPanelModel';
import {
  ADHESIVE_JOINT_KIND_OPTIONS,
  ADHESIVE_PRESETS,
  KEY_ENDS_OPTIONS,
  PARALLEL_KEY_PRESETS,
  buildVolkersenShearLagSvg,
  runAdhesiveLapJointCalc,
  runParallelKeyCalc,
} from './toleranceAdhesiveKeyModel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { IsoFitsSection } from './IsoFitsSection';
import { ToleranceAllocationSection } from './ToleranceAllocationSection';
import { Tolerance3dVectorSection } from './Tolerance3dVectorSection';
import { GdtPatternPinSection } from './GdtPatternPinSection';

export interface ToleranceStackUpLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type ToleranceLabTab = 'parametric-vsa' | 'assembly-stack' | 'adhesive-key' | 'iso-fits';

export function ToleranceStackUpLabPanel({ doc, onCommit }: ToleranceStackUpLabPanelProps) {
  const t = useStudioT();
  const paramKeysSig = useMemo(
    () => Object.entries(doc.parameters).map(([k, v]) => `${k}=${v}`).join('|'),
    [doc.parameters],
  );
  const hasParams = Object.keys(doc.parameters).length > 0;

  const [tab, setTab] = useState<ToleranceLabTab>('parametric-vsa');
  const [stackSubMode, setStackSubMode] = useState<'shaft-stack' | 'cost-alloc' | 'vector-3d'>('shaft-stack');
  const [jointSubMode, setJointSubMode] = useState<'adhesive-key' | 'gdt-pin'>('adhesive-key');
  const [rows, setRows] = useState<VsaParameterTolRow[]>(() => seedVsaToleranceRows(doc));
  const [metricKind, setMetricKind] = useState<VsaStandardMetricKind>('mass');
  const [qmcSamples, setQmcSamples] = useState<number>(32);
  const [lslText, setLslText] = useState('');
  const [uslText, setUslText] = useState('');
  const [vsaReport, setVsaReport] = useState<ParametricToleranceReport | null>(null);
  const [vsaError, setVsaError] = useState<string | null>(null);
  const skipNextResetRef = useRef(false);

  // Existing synthetic Assembly Stack benchmark state
  const [scenario, setScenario] = useState<ToleranceScenarioSpec>(TOLERANCE_SCENARIOS[1]);
  const [audit, setAudit] = useState<ToleranceStackUpStressReport | null>(null);

  // Adhesive Bonded Lap-Shear & DIN 6885 Parallel Key inputs
  const initAdh = ADHESIVE_PRESETS[0];
  const [adhPresetId, setAdhPresetId] = useState<string>(initAdh.id);
  const [adhKind, setAdhKind] = useState<AdhesiveLapJointKind>(initAdh.jointKind);
  const [adhModE, setAdhModE] = useState<number>(initAdh.adherendModulusMPa);
  const [adhThickT, setAdhThickT] = useState<number>(initAdh.adherendThicknessMM);
  const [adhYield, setAdhYield] = useState<number>(initAdh.adherendYieldMPa);
  const [glueE, setGlueE] = useState<number>(initAdh.adhesiveModulusMPa);
  const [glueG, setGlueG] = useState<number>(initAdh.adhesiveShearModulusMPa);
  const [glueTa, setGlueTa] = useState<number>(initAdh.bondlineThicknessMM);
  const [glueTau, setGlueTau] = useState<number>(initAdh.adhesiveShearStrengthMPa);
  const [gluePeel, setGluePeel] = useState<number>(initAdh.adhesivePeelStrengthMPa);
  const [overlapL, setOverlapL] = useState<number>(initAdh.overlapLengthMM);
  const [bondW, setBondW] = useState<number>(initAdh.bondWidthMM);
  const [bondLoadN, setBondLoadN] = useState<number>(initAdh.appliedLoadN);

  const initKey = PARALLEL_KEY_PRESETS[0];
  const [keyPresetId, setKeyPresetId] = useState<string>(initKey.id);
  const [keyShaftD, setKeyShaftD] = useState<number>(initKey.shaftDiameterMM);
  const [keyTorque, setKeyTorque] = useState<number>(initKey.torqueNm);
  const [keyLenL, setKeyLenL] = useState<number>(initKey.keyLengthMM);
  const [keyEnds, setKeyEnds] = useState<'round' | 'square'>(initKey.keyEnds);
  const [keyCount, setKeyCount] = useState<1 | 2>(initKey.keyCount);
  const [keySy, setKeySy] = useState<number>(initKey.keyYieldMPa);

  const applyAdhPreset = (id: string) => {
    setAdhPresetId(id);
    const p = ADHESIVE_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setAdhKind(p.jointKind);
    setAdhModE(p.adherendModulusMPa);
    setAdhThickT(p.adherendThicknessMM);
    setAdhYield(p.adherendYieldMPa);
    setGlueE(p.adhesiveModulusMPa);
    setGlueG(p.adhesiveShearModulusMPa);
    setGlueTa(p.bondlineThicknessMM);
    setGlueTau(p.adhesiveShearStrengthMPa);
    setGluePeel(p.adhesivePeelStrengthMPa);
    setOverlapL(p.overlapLengthMM);
    setBondW(p.bondWidthMM);
    setBondLoadN(p.appliedLoadN);
  };

  const applyKeyPreset = (id: string) => {
    setKeyPresetId(id);
    const p = PARALLEL_KEY_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setKeyShaftD(p.shaftDiameterMM);
    setKeyTorque(p.torqueNm);
    setKeyLenL(p.keyLengthMM);
    setKeyEnds(p.keyEnds);
    setKeyCount(p.keyCount);
    setKeySy(p.keyYieldMPa);
  };

  useEffect(() => {
    if (skipNextResetRef.current) {
      skipNextResetRef.current = false;
      return;
    }
    setRows(seedVsaToleranceRows(doc));
    setVsaReport(null);
    setVsaError(null);
    setLslText('');
    setUslText('');
  }, [paramKeysSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = useMemo(() => evaluateToleranceScenarioLive(scenario), [scenario]);
  const svgUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.histogramSvg)}`,
    [live.histogramSvg],
  );
  const mc = live.stackResult.monteCarlo;
  const cpk = live.stackResult.rss.capability.cpk ?? 0;

  const adhRes = useMemo(() => {
    try {
      return runAdhesiveLapJointCalc({
        jointKind: adhKind,
        adherendModulusMPa: adhModE,
        adherendThicknessMM: adhThickT,
        adherendYieldMPa: adhYield,
        adhesiveModulusMPa: glueE,
        adhesiveShearModulusMPa: glueG,
        bondlineThicknessMM: glueTa,
        adhesiveShearStrengthMPa: glueTau,
        adhesivePeelStrengthMPa: gluePeel,
        overlapLengthMM: overlapL,
        bondWidthMM: bondW,
        appliedLoadN: bondLoadN,
      });
    } catch {
      return null;
    }
  }, [adhKind, adhModE, adhThickT, adhYield, glueE, glueG, glueTa, glueTau, gluePeel, overlapL, bondW, bondLoadN]);

  const volkersenSvgUri = useMemo(() => {
    if (!adhRes) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildVolkersenShearLagSvg(adhRes))}`;
  }, [adhRes]);

  const keyRes = useMemo(() => {
    try {
      return runParallelKeyCalc({
        shaftDiameterMM: keyShaftD,
        torqueNm: keyTorque,
        keyLengthMM: keyLenL,
        keyEnds,
        keyCount,
        keyYieldMPa: keySy,
      });
    } catch {
      return null;
    }
  }, [keyShaftD, keyTorque, keyLenL, keyEnds, keyCount, keySy]);

  const unit = vsaMetricUnit(metricKind);

  const parseOptNum = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
  };

  const handleRunVsa = (targetDoc: StudioDoc = doc, targetRows: readonly VsaParameterTolRow[] = rows) => {
    setVsaError(null);
    try {
      const lsl = parseOptNum(lslText);
      const usl = parseOptNum(uslText);
      const report = executeParametricVsa(targetDoc, targetRows, metricKind, {
        lsl,
        usl,
        monteCarloSamples: qmcSamples,
      });
      if (lsl === undefined && usl === undefined) {
        const suggested = suggestSpecLimits(report.nominalResponse, report.rss3SigmaHalfBand);
        setLslText(String(suggested.lsl));
        setUslText(String(suggested.usl));
        const withLimits = executeParametricVsa(targetDoc, targetRows, metricKind, {
          lsl: suggested.lsl,
          usl: suggested.usl,
          monteCarloSamples: qmcSamples,
        });
        setVsaReport(withLimits);
      } else {
        setVsaReport(report);
      }
    } catch (err) {
      setVsaError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadDemoPart = () => {
    const demo = buildParametricVsaDemoDoc();
    skipNextResetRef.current = true;
    onCommit(demo, true);
    const seeded = seedVsaToleranceRows(demo);
    setRows(seeded);
    setVsaError(null);
    try {
      const initial = executeParametricVsa(demo, seeded, 'mass', { monteCarloSamples: qmcSamples });
      const suggested = suggestSpecLimits(initial.nominalResponse, initial.rss3SigmaHalfBand);
      setLslText(String(suggested.lsl));
      setUslText(String(suggested.usl));
      const withLimits = executeParametricVsa(demo, seeded, 'mass', {
        lsl: suggested.lsl,
        usl: suggested.usl,
        monteCarloSamples: qmcSamples,
      });
      setVsaReport(withLimits);
    } catch (err) {
      setVsaError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateRow = (index: number, patch: Partial<VsaParameterTolRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const selectScenario = (next: ToleranceScenarioSpec) => {
    setScenario(next);
    onCommit(buildShaftBearingStackStudioDoc(next), true);
  };

  const runSuite = () => {
    const res = runToleranceStackUpStressSuite();
    setAudit(res);
    onCommit(buildShaftBearingStackStudioDoc(scenario), true);
  };

  return (
    <div className="flex flex-col gap-2.5" data-cad-panel="tolerance-vsa">
      <DockTabs>
        <DockTab
          active={tab === 'parametric-vsa'}
          onClick={() => setTab('parametric-vsa')}
          cadTabId="vsa-parametric"
        >
          {t('tolLab.tab.vsa')}
        </DockTab>
        <DockTab
          active={tab === 'assembly-stack'}
          onClick={() => setTab('assembly-stack')}
          cadTabId="vsa-assembly"
        >
          {t('tolLab.tab.stack')}
        </DockTab>
        <DockTab
          active={tab === 'adhesive-key'}
          onClick={() => setTab('adhesive-key')}
          cadTabId="vsa-adhesive-key"
        >
          {t('tolLab.tab.joints')}
        </DockTab>
        <DockTab
          active={tab === 'iso-fits'}
          onClick={() => setTab('iso-fits')}
          cadTabId="vsa-iso-fits"
        >
          {t('tolLab.tab.isoFits')}
        </DockTab>
      </DockTabs>

      {tab === 'parametric-vsa' ? (
        <div className="flex flex-col gap-2.5">
          {!hasParams ? (
            <InspectorSection title={t('tolLab.vsa.title')}>
              <p className="m-0 text-[11.5px] leading-relaxed text-muted-foreground">
                {t('tolLab.vsa.emptyDescPrefix')} <b>{t('tolLab.vsa.emptySpecsTab')}</b>{' '}
                {t('tolLab.vsa.emptyDescSuffix')}
              </p>
              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={handleLoadDemoPart}
                data-cad-action="vsa-load-demo"
              >
                {t('tolLab.vsa.loadDemo')}
              </Button>
            </InspectorSection>
          ) : (
            <>
              <InspectorSection title={t('tolLab.vsa.responseSection')}>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                    <span>{t('tolLab.vsa.responseMetric')}</span>
                    <Select value={metricKind} onValueChange={(v) => setMetricKind(v as VsaStandardMetricKind)}>
                      <SelectTrigger className="h-7 text-[11px]" data-cad-field="vsa-metric">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VSA_METRIC_OPTIONS.map((opt) => (
                          <SelectItem key={opt.kind} value={opt.kind}>
                            {t(`tolLab.vsa.metric.${opt.kind}` as StudioMessageKey)} ({opt.unit})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                    <span>{t('tolLab.vsa.qmcSamples')}</span>
                    <Select value={String(qmcSamples)} onValueChange={(v) => setQmcSamples(Number(v))}>
                      <SelectTrigger className="h-7 text-[11px]" data-cad-field="vsa-qmc-samples">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VSA_QMC_SAMPLE_OPTIONS.map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n === 0 ? t('tolLab.vsa.qmcOff') : t('tolLab.vsa.qmcEvals', { count: n })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                    <span>{t('tolLab.vsa.lsl', { unit })}</span>
                    <Input
                      type="number"
                      step="0.1"
                      placeholder={t('tolLab.vsa.autoPlaceholder')}
                      value={lslText}
                      onChange={(e) => setLslText(e.target.value)}
                      className="h-6 px-2 font-mono text-[11px]"
                      data-cad-field="vsa-lsl"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                    <span>{t('tolLab.vsa.usl', { unit })}</span>
                    <Input
                      type="number"
                      step="0.1"
                      placeholder={t('tolLab.vsa.autoPlaceholder')}
                      value={uslText}
                      onChange={(e) => setUslText(e.target.value)}
                      className="h-6 px-2 font-mono text-[11px]"
                      data-cad-field="vsa-usl"
                    />
                  </label>
                </div>
              </InspectorSection>

              <InspectorSection
                title={t('tolLab.vsa.paramTolsTitle')}
                meta={
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {t('tolLab.vsa.activeCount', { active: rows.filter((r) => r.enabled).length, total: rows.length })}
                  </Badge>
                }
              >
                <div className="flex flex-col gap-1">
                  {rows.map((row, idx) => (
                    <div
                      key={row.parameter}
                      className="grid grid-cols-[auto_1fr_62px_84px] items-center gap-1.5 rounded-md border border-border/60 bg-[var(--studio-field)] px-2 py-1"
                    >
                      <Checkbox
                        checked={row.enabled}
                        onCheckedChange={checked => updateRow(idx, { enabled: checked })}
                        aria-label={t('tolLab.vsa.includeAria', { param: row.parameter })}
                      />
                      <div className="min-w-0">
                        <span className="block truncate font-mono text-[11px] font-semibold text-foreground">
                          {row.parameter}
                        </span>
                        <span className="block font-mono text-[10px] text-muted-foreground">
                          {row.nominal} mm
                        </span>
                      </div>
                      <Input
                        type="number"
                        step="0.05"
                        min="0"
                        value={String(row.plusTol)}
                        onChange={(e) => {
                          const normalized = e.target.value.replace(/^0+(?=\d)/, '');
                          const parsed = Number(normalized);
                          const v = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
                          updateRow(idx, { plusTol: v, minusTol: v });
                        }}
                        className="h-6 px-1.5 font-mono text-[10.5px]"
                        aria-label={t('tolLab.vsa.tolAria', { param: row.parameter })}
                        title={t('tolLab.vsa.tolTitle')}
                      />
                      <Select
                        value={row.distribution}
                        onValueChange={(v) =>
                          updateRow(idx, { distribution: v as ToleranceDistributionKind })
                        }
                      >
                        <SelectTrigger size="sm" className="h-6 text-[10.5px]" aria-label={t('tolLab.vsa.distAria', { param: row.parameter })}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {VSA_DISTRIBUTION_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {t(`tolLab.vsa.dist.${opt.value}` as StudioMessageKey)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => handleRunVsa()}
                  data-cad-action="vsa-run"
                >
                  {t('tolLab.vsa.runBtn')}
                </Button>
              </InspectorSection>

              {vsaError && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
                >
                  {vsaError}
                </div>
              )}

              {vsaReport && (
                <>
                  <InspectorSection
                    title={t('tolLab.vsa.resultsTitle')}
                    meta={
                      vsaReport.capability && (
                        <Badge
                          variant={
                            (vsaReport.capability.cpk ?? 0) >= 1.33
                              ? 'secondary'
                              : (vsaReport.capability.cpk ?? 0) >= 1.0
                                ? 'outline'
                                : 'destructive'
                          }
                          className="font-mono text-[10px]"
                        >
                          Cpk {vsaReport.capability.cpk?.toFixed(2) ?? '—'}
                        </Badge>
                      )
                    }
                  >
                    <MetricGrid>
                      <MetricCard
                        label={t('tolLab.vsa.nominal')}
                        value={`${vsaReport.nominalResponse.toFixed(3)} ${unit}`}
                      />
                      <MetricCard
                        label={t('tolLab.vsa.rss3Sigma')}
                        value={`±${vsaReport.rss3SigmaHalfBand.toFixed(3)} ${unit}`}
                      />
                      <MetricCard
                        label={t('tolLab.vsa.worstCaseBand')}
                        value={`[${vsaReport.worstCaseMin.toFixed(2)}, ${vsaReport.worstCaseMax.toFixed(2)}] ${unit}`}
                        wide
                      />
                      {vsaReport.capability && (
                        <>
                          <MetricCard
                            label={t('tolLab.vsa.yieldSigma')}
                            value={`${vsaReport.capability.yieldPct.toFixed(2)}% (${vsaReport.capability.sigmaLevel.toFixed(1)}σ)`}
                          />
                          <MetricCard
                            label={t('tolLab.vsa.defects')}
                            value={`${Math.round(vsaReport.capability.defectPpm).toLocaleString()} PPM`}
                          />
                        </>
                      )}
                      {vsaReport.monteCarlo && (
                        <MetricCard
                          label={t('tolLab.vsa.qmcLabel', { valid: vsaReport.monteCarlo.validCount, total: vsaReport.monteCarlo.sampleCount })}
                          value={`μ=${vsaReport.monteCarlo.mean.toFixed(2)} · σ=${vsaReport.monteCarlo.stdDev.toFixed(3)} ${unit}`}
                          wide
                        />
                      )}
                    </MetricGrid>
                  </InspectorSection>

                  <InspectorSection title={t('tolLab.vsa.paretoTitle')}>
                    <div className="flex flex-col gap-1.5">
                      {vsaReport.contributors.map((c) => {
                        const pct = Math.max(0, Math.min(100, c.varianceContributionPct));
                        return (
                          <div key={c.parameter} className="flex flex-col gap-0.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono font-semibold text-foreground">{c.parameter}</span>
                              <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                {pct.toFixed(1)}% · ∂Y/∂p={c.sensitivity.toFixed(3)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-[var(--studio-accent)]"
                                style={{ width: `${pct.toFixed(1)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </InspectorSection>
                </>
              )}
            </>
          )}
        </div>
      ) : tab === 'assembly-stack' ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-1">
            <Button
              type="button"
              size="xs"
              variant={stackSubMode === 'shaft-stack' ? 'secondary' : 'outline'}
              onClick={() => setStackSubMode('shaft-stack')}
              data-cad-tab="stack-sub-shaft"
            >
              {t('tolLab.stack.sub1d')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={stackSubMode === 'cost-alloc' ? 'secondary' : 'outline'}
              onClick={() => setStackSubMode('cost-alloc')}
              data-cad-tab="stack-sub-alloc"
            >
              {t('tolLab.stack.subCostAlloc')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={stackSubMode === 'vector-3d' ? 'secondary' : 'outline'}
              onClick={() => setStackSubMode('vector-3d')}
              data-cad-tab="stack-sub-3d"
            >
              {t('tolLab.stack.subVector3d')}
            </Button>
          </div>
          {stackSubMode === 'cost-alloc' ? (
            <ToleranceAllocationSection />
          ) : stackSubMode === 'vector-3d' ? (
            <Tolerance3dVectorSection />
          ) : (
            <InspectorSection title={t('tolLab.stack.title')}>
            <MetricGrid>
              <MetricCard
                label={t('tolLab.stack.criticalGap')}
                value={`${live.stackResult.nominal.toFixed(3)} mm`}
              />
              <MetricCard
                label={t('tolLab.stack.cpkYield')}
                value={`${cpk.toFixed(2)} · ${((mc?.empiricalYieldRate ?? 0) * 100).toFixed(2)}%`}
              />
              <MetricCard
                label={t('tolLab.stack.topDriver')}
                value={`${live.stackResult.contributors[0]?.name} (${live.stackResult.contributors[0]?.percentContribution.toFixed(1)}%)`}
                wide
              />
            </MetricGrid>

            <div className="flex flex-wrap gap-1">
              {TOLERANCE_SCENARIOS.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="xs"
                  variant={scenario.id === s.id ? 'secondary' : 'outline'}
                  onClick={() => selectScenario(s)}
                >
                  {s.label}
                </Button>
              ))}
              <Button type="button" size="xs" variant="default" onClick={runSuite}>
                {t('tolLab.stack.runSuite')}
              </Button>
            </div>

            <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)]">
              <img
                src={svgUri}
                alt={t('tolLab.stack.chartAlt', { label: scenario.label })}
                className="block w-full"
              />
            </div>

            {audit && (
              <MetricCard
                label={t('tolLab.stack.auditLabel')}
                value={`${audit.qualified ? t('tolLab.stack.qualified') : t('tolLab.stack.failed')} · ${audit.summary}`}
                wide
              />
            )}
          </InspectorSection>
          )}
        </div>
      ) : tab === 'adhesive-key' ? (
        <div className="flex flex-col gap-2.5" data-adhesive-key-panel="true">
          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={jointSubMode === 'adhesive-key' ? 'secondary' : 'outline'}
              onClick={() => setJointSubMode('adhesive-key')}
              data-cad-tab="tol-sub-adh-key"
            >
              {t('tolLab.joint.subAdhesiveKey')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={jointSubMode === 'gdt-pin' ? 'secondary' : 'outline'}
              onClick={() => setJointSubMode('gdt-pin')}
              data-cad-tab="tol-sub-gdt-pin"
            >
              {t('tolLab.joint.subGdtPin')}
            </Button>
          </div>
          {jointSubMode === 'gdt-pin' ? (
            <GdtPatternPinSection />
          ) : (
          <>
          <InspectorSection
            title={t('tolLab.adh.title')}
            meta={
              adhRes ? (
                <Badge
                  variant={adhRes.hartSmithSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  HS {adhRes.hartSmithSafetyFactor.toFixed(2)}× · {t(`tolLab.adh.mode.${adhRes.governingMode}` as StudioMessageKey)}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('tolLab.adh.preset')}
                <Select value={adhPresetId} onValueChange={applyAdhPreset}>
                  <SelectTrigger size="sm" aria-label={t('tolLab.adh.presetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ADHESIVE_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {t(`tolLab.adh.preset.${p.id}` as StudioMessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('tolLab.adh.lapConfig')}
                <Select value={adhKind} onValueChange={(v) => setAdhKind(v as AdhesiveLapJointKind)}>
                  <SelectTrigger size="sm" aria-label={t('tolLab.adh.lapConfigAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ADHESIVE_JOINT_KIND_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {t(`tolLab.adh.kind.${o.value}` as StudioMessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.adh.overlap')}
                  <Input
                    type="number"
                    min="5"
                    step="5"
                    value={overlapL}
                    onChange={(e) => setOverlapL(Math.max(5, Number(e.target.value) || 20))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.adh.width')}
                  <Input
                    type="number"
                    min="5"
                    step="5"
                    value={bondW}
                    onChange={(e) => setBondW(Math.max(5, Number(e.target.value) || 25))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.adh.load')}
                  <Input
                    type="number"
                    min="100"
                    step="500"
                    value={bondLoadN}
                    onChange={(e) => setBondLoadN(Math.max(100, Number(e.target.value) || 3000))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {adhRes && (
              <>
                <MetricGrid>
                  <MetricCard
                    label={t('tolLab.adh.hartSmithPult')}
                    value={`${(adhRes.hartSmithUltimateLoadN / 1000).toFixed(1)} kN`}
                  />
                  <MetricCard
                    label={t('tolLab.adh.shearScf')}
                    value={`${adhRes.shearConcentrationFactor.toFixed(2)}×`}
                  />
                  <MetricCard
                    label={t('tolLab.adh.peakShearPeel')}
                    value={`${adhRes.peakVolkersenShearMPa.toFixed(1)} / ${adhRes.peakPeelStressMPa.toFixed(1)} MPa`}
                    wide
                  />
                </MetricGrid>
                {volkersenSvgUri && (
                  <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)]">
                    <img
                      src={volkersenSvgUri}
                      alt={t('tolLab.adh.chartAlt')}
                      className="block w-full"
                    />
                  </div>
                )}
              </>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('tolLab.key.title')}
            meta={
              keyRes ? (
                <Badge
                  variant={keyRes.governingSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  SF {keyRes.governingSafetyFactor.toFixed(2)}× · {t(`tolLab.key.mode.${keyRes.governingMode}` as StudioMessageKey)}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('tolLab.key.preset')}
                <Select value={keyPresetId} onValueChange={applyKeyPreset}>
                  <SelectTrigger size="sm" aria-label={t('tolLab.key.presetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PARALLEL_KEY_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {t(`tolLab.key.preset.${p.id}` as StudioMessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('tolLab.key.endForm')}
                <Select value={keyEnds} onValueChange={(v) => setKeyEnds(v as 'round' | 'square')}>
                  <SelectTrigger size="sm" aria-label={t('tolLab.key.endFormAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KEY_ENDS_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {t(`tolLab.key.ends.${o.value}` as StudioMessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.key.shaftDia')}
                  <Input
                    type="number"
                    min="6"
                    max="150"
                    step="5"
                    value={keyShaftD}
                    onChange={(e) => setKeyShaftD(Math.max(6, Math.min(150, Number(e.target.value) || 35)))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.key.torque')}
                  <Input
                    type="number"
                    min="5"
                    step="20"
                    value={keyTorque}
                    onChange={(e) => setKeyTorque(Math.max(5, Number(e.target.value) || 100))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('tolLab.key.length')}
                  <Input
                    type="number"
                    min="10"
                    step="5"
                    value={keyLenL}
                    onChange={(e) => setKeyLenL(Math.max(10, Number(e.target.value) || 40))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {keyRes && (
              <MetricGrid>
                <MetricCard
                  label={t('tolLab.key.keySize')}
                  value={`${keyRes.widthMM} × ${keyRes.heightMM} mm`}
                />
                <MetricCard
                  label={t('tolLab.key.minReqLen')}
                  value={`${keyRes.minRequiredLengthMM.toFixed(1)} mm`}
                />
                <MetricCard
                  label={t('tolLab.key.shearHubBearing')}
                  value={`${keyRes.keyShearStressMPa.toFixed(1)} / ${keyRes.hubBearingStressMPa.toFixed(1)} MPa`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>
          </>
          )}
        </div>
      ) : (
        <IsoFitsSection />
      )}
    </div>
  );
}
