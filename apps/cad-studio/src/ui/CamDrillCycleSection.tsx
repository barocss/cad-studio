import { useEffect, useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { extractCamDocFeatures } from '../cam/camDocFeatures';
import { CAM_DRILL_PARAM_LIMITS } from '../cam/camCutParamValidation';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { CamBoundedNumberInput } from './CamBoundedNumberInput';
import {
  CAM_DRILL_DEFAULTS,
  DRILL_PATTERN_PRESETS,
  evaluateCamDrillCycle,
  type DrillPatternPresetId,
} from './camDrillCyclePanelModel';
import { StudioGcodeGateBar } from './StudioGcodeGateBar';

export interface CamDrillCycleSectionProps {
  readonly doc?: StudioDoc;
  readonly stockHeightMm?: number | null;
  readonly externalBlockReasons?: readonly string[];
}

export function CamDrillCycleSection({
  doc,
  stockHeightMm = null,
  externalBlockReasons = [],
}: CamDrillCycleSectionProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [presetId, setPresetId] = useState<DrillPatternPresetId>(
    CAM_DRILL_DEFAULTS.presetId,
  );
  const [drillDiaMM, setDrillDiaMM] = useState(CAM_DRILL_DEFAULTS.drillDiaMM);
  const [holeDepthMM, setHoleDepthMM] = useState(
    CAM_DRILL_DEFAULTS.holeDepthMM,
  );
  const [peckDepthMM, setPeckDepthMM] = useState(
    CAM_DRILL_DEFAULTS.peckDepthMM,
  );
  const [optimizeOrder, setOptimizeOrder] = useState(
    CAM_DRILL_DEFAULTS.optimizeOrder,
  );
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  const selectPreset = (id: DrillPatternPresetId) => {
    setPresetId(id);
    setLimitNotice(null);
    if (id === 'active-doc-holes') {
      const features = extractCamDocFeatures(doc);
      const firstHole = features.holes[0];
      if (firstHole) {
        setDrillDiaMM(Number(firstHole.diameterMM.toFixed(2)));
        setHoleDepthMM(Number(firstHole.depthMM.toFixed(2)));
        return;
      }
    }
    const p = DRILL_PATTERN_PRESETS.find((x) => x.id === id);
    if (p) {
      setDrillDiaMM(p.defaultDiaMM);
      setHoleDepthMM(p.defaultDepthMM);
    }
  };

  useEffect(() => {
    if (presetId !== 'active-doc-holes') return;
    const firstHole = extractCamDocFeatures(doc).holes[0];
    if (!firstHole) return;
    setDrillDiaMM(Number(firstHole.diameterMM.toFixed(2)));
    setHoleDepthMM(Number(firstHole.depthMM.toFixed(2)));
  }, [presetId, doc]);

  const handleLimitClamp = (fieldLabel: string, min: number, max: number, edge: 'min' | 'max' | null) => {
    if (edge === 'min') {
      setLimitNotice(t('cam.limit.clampedMin', { field: fieldLabel, min }));
    } else if (edge === 'max') {
      setLimitNotice(t('cam.limit.clampedMax', { field: fieldLabel, max }));
    } else {
      setLimitNotice(null);
    }
  };

  const res = useMemo(
    () =>
      evaluateCamDrillCycle(
        {
          presetId,
          drillDiaMM,
          holeDepthMM,
          peckDepthMM,
          optimizeOrder,
          spindleRpm: CAM_DRILL_DEFAULTS.spindleRpm,
          plungeFeedMMPerMin: CAM_DRILL_DEFAULTS.plungeFeedMMPerMin,
        },
        locale,
        doc,
        stockHeightMm,
      ),
    [doc, locale, presetId, drillDiaMM, holeDepthMM, peckDepthMM, optimizeOrder, stockHeightMm],
  );

  const svgUri = useMemo(
    () =>
      res.pathSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.pathSvg)}`
        : '',
    [res.pathSvg],
  );

  const drillBlockReasons = useMemo(() => {
    const reasons = [...externalBlockReasons];
    if (
      stockHeightMm !== null &&
      stockHeightMm !== undefined &&
      Number.isFinite(stockHeightMm) &&
      stockHeightMm > 0 &&
      holeDepthMM > stockHeightMm + 1e-6
    ) {
      reasons.push(
        t('cam.limit.throughCutWarning', {
          op: t('cam25d.tab.drill'),
          depth: holeDepthMM.toFixed(1),
          stock: stockHeightMm.toFixed(1),
          excess: (holeDepthMM - stockHeightMm).toFixed(1),
        }),
      );
    }
    return reasons;
  }, [externalBlockReasons, holeDepthMM, stockHeightMm, t]);

  return (
    <div className="flex flex-col gap-2.5 break-keep" data-cam-drill-cycle-section="true">
      <InspectorSection
        title={t('camDrill.title')}
        meta={
          res.valid && (
            <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
              {res.cycleLabel}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('camDrill.field.preset')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => selectPreset(v as DrillPatternPresetId)}
            >
              <SelectTrigger aria-label={t('camDrill.aria.preset')} className="h-7 w-full text-[11px]" data-cad-field="cam-drill-preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRILL_PATTERN_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.id === 'active-doc-holes' ? t('camDrill.preset.activeHoles') : p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camDrill.field.drillDia')}</span>
              <CamBoundedNumberInput
                value={drillDiaMM}
                range={CAM_DRILL_PARAM_LIMITS.drillDiaMM}
                step={0.5}
                fallback={6.5}
                ariaLabel={t('camDrill.field.drillDia')}
                onValueChange={setDrillDiaMM}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camDrill.field.drillDia'),
                    CAM_DRILL_PARAM_LIMITS.drillDiaMM.min,
                    CAM_DRILL_PARAM_LIMITS.drillDiaMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camDrill.field.depthZ')}</span>
              <CamBoundedNumberInput
                value={holeDepthMM}
                range={CAM_DRILL_PARAM_LIMITS.holeDepthMM}
                step={2}
                fallback={18}
                ariaLabel={t('camDrill.field.depthZ')}
                onValueChange={setHoleDepthMM}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camDrill.field.depthZ'),
                    CAM_DRILL_PARAM_LIMITS.holeDepthMM.min,
                    CAM_DRILL_PARAM_LIMITS.holeDepthMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camDrill.field.peckQ')}</span>
              <CamBoundedNumberInput
                value={peckDepthMM}
                range={CAM_DRILL_PARAM_LIMITS.peckDepthMM}
                step={1.5}
                fallback={0}
                ariaLabel={t('camDrill.field.peckQ')}
                onValueChange={setPeckDepthMM}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camDrill.field.peckQ'),
                    CAM_DRILL_PARAM_LIMITS.peckDepthMM.min,
                    CAM_DRILL_PARAM_LIMITS.peckDepthMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {limitNotice && (
            <div
              role="status"
              data-cam-limit-notice="true"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-300"
            >
              {limitNotice}
            </div>
          )}

          <Button
            type="button"
            size="xs"
            variant={optimizeOrder ? 'secondary' : 'outline'}
            onClick={() => setOptimizeOrder((v) => !v)}
            className="w-full"
          >
            {optimizeOrder ? t('camDrill.optOn') : t('camDrill.optOff')}
          </Button>

          {res.valid && res.toolpath ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('camDrill.metric.holesPecks')}
                  value={`${res.holeCount} × ${res.pecksPerHole}`}
                />
                <MetricCard
                  label={t('camDrill.metric.rapidSaved')}
                  value={`−${res.rapidSavedPct.toFixed(1)}%`}
                />
                <MetricCard
                  label={t('camDrill.metric.cycleTime')}
                  value={`${res.toolpath.stats.estimatedTimeSec.toFixed(0)} s`}
                />
                <MetricCard
                  label={t('camDrill.metric.rapidTravel')}
                  value={`${res.toolpath.stats.rapidLengthMM.toFixed(0)} mm`}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('camDrill.imgAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}

              {res.detectedHoles.length > 0 && (
                <div className="rounded border border-border/60 bg-background/60 px-2 py-1 font-mono text-[10px] text-muted-foreground" data-cam-drill-detected-holes="true">
                  {res.detectedHoles.map((h) => (
                    <div key={h.id}>
                      {t('camDrill.detectedHoleRow', {
                        dia: h.diameterMM.toFixed(1),
                        depth: h.depthMM.toFixed(1),
                        x: h.relX.toFixed(1),
                        y: h.relY.toFixed(1),
                      })}
                    </div>
                  ))}
                </div>
              )}

              {res.cannedCycleGcode && (
                <pre
                  data-cam-drill-canned-gcode="true"
                  className="max-h-28 overflow-auto rounded border border-border/60 bg-[#0f172a] p-2 font-mono text-[10px] leading-snug text-slate-200"
                >
                  {res.cannedCycleGcode}
                </pre>
              )}

              <StudioGcodeGateBar
                inputSignature={`drill:${presetId}:${drillDiaMM}:${holeDepthMM}:${peckDepthMM}:${optimizeOrder}`}
                filename={`drill-${presetId}.nc`}
                previewArtifact={res.previewArtifact}
                buildReleaseArtifact={res.buildReleaseArtifact}
                buildBypassArtifact={res.buildBypassArtifact}
                downloadActionAttr="download-drill-gcode"
                externalBlockReasons={drillBlockReasons}
              />
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error === 'NO_ACTIVE_HOLES'
                ? t('camDrill.noHolesError')
                : (res.error ?? t('camDrill.failedFallback'))}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
