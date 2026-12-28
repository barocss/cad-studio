import { useMemo, useState } from 'react';
import type { MoldResinId } from '@barocss/cad-cae/mold';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  evaluateMoldPullCooling,
  MOLD_PULL_COOLING_DEFAULTS,
  MOLD_PULL_SOURCES,
  MOLD_RESIN_OPTIONS,
  type MoldPullSourceId,
} from './moldPullCoolingPanelModel';

export interface MoldPullCoolingSectionProps {
  readonly doc: StudioDoc;
}

export function MoldPullCoolingSection({ doc }: MoldPullCoolingSectionProps) {
  const t = useStudioT();
  const [sourceId, setSourceId] = useState<MoldPullSourceId>(
    MOLD_PULL_COOLING_DEFAULTS.sourceId,
  );
  const [resin, setResin] = useState<MoldResinId>(
    MOLD_PULL_COOLING_DEFAULTS.resin,
  );
  const [minDraftDeg, setMinDraftDeg] = useState(
    MOLD_PULL_COOLING_DEFAULTS.minDraftDeg,
  );
  const [wallThicknessMM, setWallThicknessMM] = useState(
    MOLD_PULL_COOLING_DEFAULTS.wallThicknessMM,
  );
  const [channelDiaMM, setChannelDiaMM] = useState(
    MOLD_PULL_COOLING_DEFAULTS.channelDiaMM,
  );
  const [flowRateLPerMin, setFlowRateLPerMin] = useState(
    MOLD_PULL_COOLING_DEFAULTS.flowRateLPerMin,
  );

  const res = useMemo(
    () =>
      evaluateMoldPullCooling(doc, {
        sourceId,
        resin,
        minDraftDeg,
        wallThicknessMM,
        channelDiaMM,
        flowRateLPerMin,
      }),
    [doc, sourceId, resin, minDraftDeg, wallThicknessMM, channelDiaMM, flowRateLPerMin],
  );

  const svgUri = useMemo(
    () =>
      res.diagramSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.diagramSvg)}`
        : '',
    [res.diagramSvg],
  );

  const pull = res.pullResult;
  const cool = res.coolingResult;

  return (
    <div className="flex flex-col gap-2.5" data-mold-pull-cooling-section="true">
      <InspectorSection
        title={t('labs.mold.pull.title')}
        meta={
          cool && (
            <Badge
              variant={cool.isTurbulentFlow ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {res.bestAxisLabel} · {cool.isTurbulentFlow ? t('labs.mold.demo.turbulent') : t('labs.mold.demo.laminar')}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('labs.mold.pull.targetGeometry')}</span>
            <Select
              value={sourceId}
              onValueChange={(v) => setSourceId(v as MoldPullSourceId)}
            >
              <SelectTrigger aria-label={t('labs.mold.pull.targetGeometry')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOLD_PULL_SOURCES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('labs.mold.pull.injectionResin')}</span>
            <Select
              value={resin}
              onValueChange={(v) => setResin(v as MoldResinId)}
            >
              <SelectTrigger aria-label={t('labs.mold.pull.injectionResin')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOLD_RESIN_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('labs.mold.pull.minDraft')}</span>
              <Input
                type="number"
                min="0.2"
                max="10"
                step="0.5"
                value={minDraftDeg}
                onChange={(e) =>
                  setMinDraftDeg(
                    Math.max(0.2, Math.min(10, Number(e.target.value) || 1.5)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('labs.mold.pull.wallThickness')}</span>
              <Input
                type="number"
                min="0.6"
                max="12"
                step="0.5"
                value={wallThicknessMM}
                onChange={(e) =>
                  setWallThicknessMM(
                    Math.max(0.6, Math.min(12, Number(e.target.value) || 2.5)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('labs.mold.pull.channelDia')}</span>
              <Input
                type="number"
                min="4"
                max="16"
                step="1"
                value={channelDiaMM}
                onChange={(e) =>
                  setChannelDiaMM(
                    Math.max(4, Math.min(16, Number(e.target.value) || 8)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('labs.mold.pull.flowRate')}</span>
              <Input
                type="number"
                min="0.5"
                max="25"
                step="0.5"
                value={flowRateLPerMin}
                onChange={(e) =>
                  setFlowRateLPerMin(
                    Math.max(0.5, Math.min(25, Number(e.target.value) || 5.0)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid && pull && cool ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('labs.mold.pull.bestPull')}
                  value={`${res.bestAxisLabel} (${res.sourceUsed === 'active-doc' ? t('labs.mold.core.liveBrep') : t('labs.mold.core.demo')})`}
                />
                <MetricCard
                  label={t('labs.mold.pull.clampForce')}
                  value={`${pull.bestAnalysis.recommendedClampingForceKN.toFixed(0)} kN`}
                />
                <MetricCard
                  label={t('labs.mold.pull.coolCycle')}
                  value={`${cool.estimatedCoolingTimeSec.toFixed(1)} s`}
                />
                <MetricCard
                  label={t('labs.mold.pull.coolantDp')}
                  value={`${(cool.estimatedPressureDropBar * 100).toFixed(1)} kPa`}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt="Optimal mold pull direction score and cooling circuit telemetry"
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? 'Mold pull/cooling analysis failed.'}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
