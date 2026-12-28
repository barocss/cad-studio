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
import {
  evaluateGdtPinPanel,
  GDT_PIN_DEFAULTS,
  GDT_PIN_PRESETS,
  getGdtPinPreset,
  type GdtPinPresetId,
} from './gdtPatternPinPanelModel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export function GdtPatternPinSection() {
  const t = useStudioT();
  const [presetId, setPresetId] = useState<GdtPinPresetId>(
    GDT_PIN_DEFAULTS.presetId,
  );
  const [upperTolMM, setUpperTolMM] = useState<number>(
    GDT_PIN_DEFAULTS.upperToleranceMM,
  );
  const [driftScale, setDriftScale] = useState<number>(
    GDT_PIN_DEFAULTS.driftScale,
  );
  const [pinDiaMM, setPinDiaMM] = useState<number>(
    GDT_PIN_DEFAULTS.pinDiameterMM,
  );
  const [torqueNm, setTorqueNm] = useState<number>(GDT_PIN_DEFAULTS.torqueNm);

  const selectPreset = (id: GdtPinPresetId) => {
    const p = getGdtPinPreset(id);
    setPresetId(p.id);
    setUpperTolMM(p.upperToleranceMM);
    setDriftScale(1.0);
    setPinDiaMM(p.pinDiameterMM);
    setTorqueNm(p.torqueNm);
  };

  const res = useMemo(
    () =>
      evaluateGdtPinPanel({
        presetId,
        upperToleranceMM: upperTolMM,
        driftScale,
        pinDiameterMM: pinDiaMM,
        torqueNm,
      }),
    [presetId, upperTolMM, driftScale, pinDiaMM, torqueNm],
  );

  const svgUri = useMemo(
    () =>
      res.patternSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.patternSvg)}`
        : '',
    [res.patternSvg],
  );

  const passesAll =
    res.valid &&
    res.pattern !== null &&
    res.crossPin !== null &&
    res.pattern.overallPasses &&
    res.crossPin.governingSafetyFactor >= 1.25;

  return (
    <div className="flex flex-col gap-2.5" data-gdt-pattern-pin-section="true">
      <InspectorSection
        title={t('gdtPin.title')}
        meta={
          res.valid && res.pattern ? (
            <Badge
              variant={passesAll ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {passesAll ? t('gdtPin.badgeOk') : t('gdtPin.badgeCheck')}
            </Badge>
          ) : null
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('gdtPin.presetLabel')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => selectPreset(v as GdtPinPresetId)}
            >
              <SelectTrigger aria-label={t('gdtPin.presetAria')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GDT_PIN_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {t(`gdtPin.preset.${p.id}` as StudioMessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('gdtPin.posTol')}</span>
              <Input
                type="number"
                min="0.02"
                step="0.05"
                value={upperTolMM}
                onChange={(e) =>
                  setUpperTolMM(Math.max(0.02, Number(e.target.value) || 0.2))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('gdtPin.driftScale')}</span>
              <Input
                type="number"
                min="0.2"
                max="4"
                step="0.2"
                value={driftScale}
                onChange={(e) =>
                  setDriftScale(Math.max(0.2, Number(e.target.value) || 1))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('gdtPin.pinDia')}</span>
              <Input
                type="number"
                min="2"
                step="1"
                value={pinDiaMM}
                onChange={(e) =>
                  setPinDiaMM(Math.max(2, Number(e.target.value) || 8))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('gdtPin.torque')}</span>
              <Input
                type="number"
                min="10"
                step="25"
                value={torqueNm}
                onChange={(e) =>
                  setTorqueNm(Math.max(10, Number(e.target.value) || 200))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid && res.pattern && res.crossPin ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('gdtPin.virtualCond')}
                  value={`Ø${res.pattern.upperVirtualCondition.virtualConditionMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('gdtPin.worstMargin')}
                  value={`${res.pattern.worstUpperMarginMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('gdtPin.pltzfFrtzf')}
                  value={`${res.pattern.upperPltzfPasses ? t('gdtPin.pass') : t('gdtPin.fail')} · ${res.pattern.lowerFrtzfPasses === false ? t('gdtPin.fail') : t('gdtPin.ok')}`}
                />
                <MetricCard
                  label={t('gdtPin.pinShearSf')}
                  value={`${res.crossPin.governingSafetyFactor.toFixed(2)}×`}
                />
                <MetricCard
                  label={t('gdtPin.breakawayT')}
                  value={`${res.crossPin.breakawayShearTorqueNm.toFixed(0)} N·m`}
                />
                <MetricCard
                  label={t('gdtPin.pinMode')}
                  value={res.crossPin.governingMode}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('gdtPin.chartAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('gdtPin.failed')}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
