import { useMemo, useState } from 'react';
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
import type { StudioMessageKey } from '../i18n/studioI18n';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  evaluateRainflowFatiguePanel,
  getRainflowSpectrumPreset,
  RAINFLOW_FATIGUE_DEFAULTS,
  RAINFLOW_SPECTRUM_PRESETS,
  type RainflowSpectrumPresetId,
} from './rainflowFatiguePanelModel';

const RAINFLOW_PRESET_KEY: Readonly<Record<RainflowSpectrumPresetId, StudioMessageKey>> = {
  'automotive-suspension': 'rainflowFea.preset.automotiveSuspension',
  'aerospace-gust': 'rainflowFea.preset.aerospaceGust',
  'wind-turbine-blade': 'rainflowFea.preset.windTurbineBlade',
};

export function RainflowFatigueSection() {
  const t = useStudioT();
  const [presetId, setPresetId] = useState<RainflowSpectrumPresetId>(
    RAINFLOW_FATIGUE_DEFAULTS.presetId,
  );
  const [loadScale, setLoadScale] = useState<number>(
    RAINFLOW_FATIGUE_DEFAULTS.loadScale,
  );
  const [meanOffsetMPa, setMeanOffsetMPa] = useState<number>(
    RAINFLOW_FATIGUE_DEFAULTS.meanOffsetMPa,
  );
  const [enduranceMPa, setEnduranceMPa] = useState<number>(
    RAINFLOW_FATIGUE_DEFAULTS.enduranceLimitMPa,
  );

  const selectPreset = (id: RainflowSpectrumPresetId) => {
    const p = getRainflowSpectrumPreset(id);
    setPresetId(p.id);
    setLoadScale(1.0);
    setMeanOffsetMPa(0);
    setEnduranceMPa(p.enduranceLimitMPa);
  };

  const res = useMemo(
    () =>
      evaluateRainflowFatiguePanel({
        presetId,
        loadScale,
        meanOffsetMPa,
        enduranceLimitMPa: enduranceMPa,
      }),
    [presetId, loadScale, meanOffsetMPa, enduranceMPa],
  );

  const svgUri = useMemo(
    () =>
      res.spectrumSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.spectrumSvg)}`
        : '',
    [res.spectrumSvg],
  );

  return (
    <div className="flex flex-col gap-2.5" data-rainflow-fatigue-section="true">
      <InspectorSection
        title={t('rainflowFea.title')}
        meta={
          res.valid && res.rainflow ? (
            <Badge
              variant={res.minerDamagePerBlock < 0.01 ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {t('rainflowFea.cyclesBadge', {
                full: res.rainflow.fullCycleCount,
                half: res.rainflow.halfCycleCount,
              })}
            </Badge>
          ) : null
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('rainflowFea.loadSpectrum')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => selectPreset(v as RainflowSpectrumPresetId)}
            >
              <SelectTrigger aria-label={t('rainflowFea.loadSpectrumAria')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RAINFLOW_SPECTRUM_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {t(RAINFLOW_PRESET_KEY[p.id])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('rainflowFea.scale')}</span>
              <Input
                type="number"
                aria-label={t('rainflowFea.scaleAria')}
                min="0.2"
                max="3"
                step="0.1"
                value={loadScale}
                onChange={(e) =>
                  setLoadScale(Math.max(0.2, Number(e.target.value) || 1))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('rainflowFea.meanOffset')}</span>
              <Input
                type="number"
                aria-label={t('rainflowFea.meanOffsetAria')}
                min="-150"
                max="150"
                step="10"
                value={meanOffsetMPa}
                onChange={(e) => setMeanOffsetMPa(Number(e.target.value) || 0)}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('rainflowFea.endurance')}</span>
              <Input
                type="number"
                aria-label={t('rainflowFea.enduranceAria')}
                min="10"
                step="10"
                value={enduranceMPa}
                onChange={(e) =>
                  setEnduranceMPa(Math.max(10, Number(e.target.value) || 65))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid && res.rainflow ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('rainflowFea.metric.fullCycles')}
                  value={`${res.rainflow.fullCycleCount}`}
                />
                <MetricCard
                  label={t('rainflowFea.metric.halfCycles')}
                  value={`${res.rainflow.halfCycleCount}`}
                />
                <MetricCard
                  label={t('rainflowFea.metric.maxRange')}
                  value={`${res.rainflow.maxRange.toFixed(0)} MPa`}
                />
                <MetricCard
                  label={t('rainflowFea.metric.turningPts')}
                  value={t('rainflowFea.metric.turningPtsValue', {
                    count: res.rainflow.turningPoints.length,
                  })}
                />
                <MetricCard
                  label={t('rainflowFea.metric.minerDamage')}
                  value={res.minerDamagePerBlock.toExponential(2)}
                />
                <MetricCard
                  label={t('rainflowFea.metric.lifeBlocks')}
                  value={
                    Number.isFinite(res.blocksToFailure)
                      ? res.blocksToFailure >= 1e5
                        ? res.blocksToFailure.toExponential(1)
                        : Math.round(res.blocksToFailure).toLocaleString()
                      : t('rainflowFea.metric.infinite')
                  }
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('rainflowFea.diagramAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('rainflowFea.errorFallback')}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
