import { useMemo, useState } from 'react';
import type { CamToolKind } from '@barocss/cad-cae/cam';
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
import { CAM_LACE_PARAM_LIMITS } from '../cam/camCutParamValidation';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CamBoundedNumberInput } from './CamBoundedNumberInput';
import {
  evaluateSurfaceLaceZMap,
  SURFACE_LACE_DEFAULTS,
  SURFACE_LACE_PRESETS,
  SURFACE_LACE_TOOL_OPTIONS,
  type SurfaceLacePresetId,
} from './surfaceLaceZMapPanelModel';
import { StudioGcodeGateBar } from './StudioGcodeGateBar';

export interface SurfaceLaceZMapSectionProps {
  readonly doc?: StudioDoc;
  readonly externalBlockReasons?: readonly string[];
}

export function SurfaceLaceZMapSection({
  doc,
  externalBlockReasons = [],
}: SurfaceLaceZMapSectionProps) {
  const t = useStudioT();
  const [presetId, setPresetId] = useState<SurfaceLacePresetId>(
    SURFACE_LACE_DEFAULTS.presetId,
  );
  const [toolKind, setToolKind] = useState<CamToolKind>(
    SURFACE_LACE_DEFAULTS.toolKind,
  );
  const [toolDiaMM, setToolDiaMM] = useState(SURFACE_LACE_DEFAULTS.toolDiaMM);
  const [stepoverPct, setStepoverPct] = useState(
    SURFACE_LACE_DEFAULTS.stepoverPct,
  );
  const [direction, setDirection] = useState<'x' | 'y'>(
    SURFACE_LACE_DEFAULTS.direction,
  );
  const [feedMMPerMin, setFeedMMPerMin] = useState(
    SURFACE_LACE_DEFAULTS.feedMMPerMin,
  );
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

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
      evaluateSurfaceLaceZMap(
        {
          presetId,
          toolKind,
          toolDiaMM,
          stepoverPct,
          direction,
          feedMMPerMin,
        },
        doc,
      ),
    [doc, presetId, toolKind, toolDiaMM, stepoverPct, direction, feedMMPerMin],
  );

  const svgUri = useMemo(
    () =>
      res.zMapSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.zMapSvg)}`
        : '',
    [res.zMapSvg],
  );

  const isClean =
    res.sim !== null &&
    res.sim.gougeCount === 0 &&
    res.sim.rapidCollisionCount === 0 &&
    (res.clearance?.ok ?? true);

  const toolLabel = (kind: CamToolKind): string => {
    if (kind === 'ball-nose') return t('camLace.tool.ball-nose');
    if (kind === 'bull-nose') return t('camLace.tool.bull-nose');
    return t('camLace.tool.flat-endmill');
  };

  return (
    <div className="flex flex-col gap-2.5 break-keep" data-surface-lace-zmap-section="true">
      <InspectorSection
        title={t('camLace.title')}
        meta={
          res.sim && (
            <Badge
              variant={isClean ? 'secondary' : 'destructive'}
              className="shrink-0 font-mono text-[10px]"
            >
              {isClean ? t('camLace.badge.clean') : t('camLace.badge.check')}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('camLace.field.target')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => {
                setPresetId(v as SurfaceLacePresetId);
                setLimitNotice(null);
              }}
            >
              <SelectTrigger aria-label={t('camLace.aria.target')} className="h-7 w-full text-[11px]" data-cad-field="cam-lace-preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SURFACE_LACE_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.id === 'active-doc-surface' ? t('camLace.preset.activeSolid') : p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('camLace.field.cutter')}</span>
            <Select
              value={toolKind}
              onValueChange={(v) => setToolKind(v as CamToolKind)}
            >
              <SelectTrigger aria-label={t('camLace.aria.cutter')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SURFACE_LACE_TOOL_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {toolLabel(opt.value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camLace.field.dia')}</span>
              <CamBoundedNumberInput
                value={toolDiaMM}
                range={CAM_LACE_PARAM_LIMITS.toolDiaMM}
                step={1}
                fallback={6}
                ariaLabel={t('camLace.field.dia')}
                onValueChange={setToolDiaMM}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camLace.field.dia'),
                    CAM_LACE_PARAM_LIMITS.toolDiaMM.min,
                    CAM_LACE_PARAM_LIMITS.toolDiaMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camLace.field.stepover')}</span>
              <CamBoundedNumberInput
                value={stepoverPct}
                range={CAM_LACE_PARAM_LIMITS.stepoverPct}
                step={5}
                fallback={35}
                ariaLabel={t('camLace.field.stepover')}
                onValueChange={setStepoverPct}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camLace.field.stepover'),
                    CAM_LACE_PARAM_LIMITS.stepoverPct.min,
                    CAM_LACE_PARAM_LIMITS.stepoverPct.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('camLace.field.feed')}</span>
              <CamBoundedNumberInput
                value={feedMMPerMin}
                range={CAM_LACE_PARAM_LIMITS.feedMMPerMin}
                step={100}
                fallback={1200}
                ariaLabel={t('camLace.field.feed')}
                onValueChange={setFeedMMPerMin}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('camLace.field.feed'),
                    CAM_LACE_PARAM_LIMITS.feedMMPerMin.min,
                    CAM_LACE_PARAM_LIMITS.feedMMPerMin.max,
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

          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={direction === 'x' ? 'secondary' : 'outline'}
              onClick={() => setDirection('x')}
            >
              {t('camLace.dir.x')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={direction === 'y' ? 'secondary' : 'outline'}
              onClick={() => setDirection('y')}
            >
              {t('camLace.dir.y')}
            </Button>
          </div>

          {res.valid && res.sim && res.toolpath ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('camLace.metric.removedVol')}
                  value={`${(res.sim.removedVolumeMM3 / 1000).toFixed(2)} cm³`}
                />
                <MetricCard
                  label={t('camLace.metric.cycleTime')}
                  value={`${res.toolpath.stats.estimatedTimeSec.toFixed(0)} s`}
                />
                <MetricCard
                  label={t('camLace.metric.maxDepth')}
                  value={`${res.sim.maxCutDepthMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('camLace.metric.gougesRapid')}
                  value={`${res.sim.gougeCount} / ${res.sim.rapidCollisionCount}`}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('camLace.imgAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}

              <StudioGcodeGateBar
                inputSignature={`lace:${presetId}:${toolKind}:${toolDiaMM}:${stepoverPct}:${direction}:${feedMMPerMin}`}
                filename={`surface-lace-${presetId}.nc`}
                previewArtifact={res.previewArtifact}
                buildReleaseArtifact={res.buildReleaseArtifact}
                buildBypassArtifact={res.buildBypassArtifact}
                downloadActionAttr="download-surface-lace-gcode"
                externalBlockReasons={externalBlockReasons}
              />
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error === 'NO_ACTIVE_SOLID'
                ? t('camLace.noSolidError')
                : (res.error ?? t('camLace.failedFallback'))}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
