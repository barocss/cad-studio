import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { FiveAxisRtcpDialect } from '@barocss/cad-cae/five-axis-cam';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  FIVE_AXIS_CAM_DEFAULTS,
  FIVE_AXIS_DIALECT_OPTIONS,
  FIVE_AXIS_PRESETS,
  evaluateFiveAxisCam,
  getFiveAxisPreset,
  type FiveAxisPresetId,
} from './fiveAxisCamPanelModel';
import { StudioGcodeGateBar } from './StudioGcodeGateBar';

export function FiveAxisCamSection() {
  const t = useStudioT();
  const [presetId, setPresetId] = useState<FiveAxisPresetId>(
    FIVE_AXIS_CAM_DEFAULTS.presetId,
  );
  const [dialect, setDialect] = useState<FiveAxisRtcpDialect>(
    FIVE_AXIS_CAM_DEFAULTS.dialect,
  );
  const [feedMMPerMin, setFeedMMPerMin] = useState<number>(
    FIVE_AXIS_CAM_DEFAULTS.feedMMPerMin,
  );
  const [c2Smoothing, setC2Smoothing] = useState<boolean>(
    FIVE_AXIS_CAM_DEFAULTS.c2Smoothing,
  );

  const selectPreset = (nextId: FiveAxisPresetId) => {
    const p = getFiveAxisPreset(nextId);
    setPresetId(nextId);
    setFeedMMPerMin(p.defaultFeedMMPerMin);
  };

  const res = useMemo(
    () =>
      evaluateFiveAxisCam({
        presetId,
        dialect,
        feedMMPerMin,
        c2Smoothing,
        samplesPerBlade: FIVE_AXIS_CAM_DEFAULTS.samplesPerBlade,
      }),
    [presetId, dialect, feedMMPerMin, c2Smoothing],
  );

  const dyn = res.dynamics;
  const n = Math.max(2, res.waypoints.length);
  const maxAbsA = Math.max(
    10,
    ...res.waypoints.map((w) => Math.abs(w.aDeg)),
  );
  const minC = Math.min(0, ...res.waypoints.map((w) => w.cDeg));
  const maxC = Math.max(10, ...res.waypoints.map((w) => w.cDeg));
  const spanC = Math.max(1, maxC - minC);

  const aPoints = res.waypoints
    .map((w, i) => {
      const x = 14 + (i / (n - 1)) * 194;
      const y = 76 - (Math.abs(w.aDeg) / maxAbsA) * 58;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const cPoints = res.waypoints
    .map((w, i) => {
      const x = 14 + (i / (n - 1)) * 194;
      const y = 76 - ((w.cDeg - minC) / spanC) * 58;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="flex flex-col gap-2.5" data-five-axis-cam-section="true">
      <InspectorSection
        title={t('cam5axis.title')}
        meta={
          <Badge
            variant={res.collisionCount === 0 ? 'secondary' : 'destructive'}
            className="font-mono text-[10px]"
          >
            {res.collisionCount === 0
              ? t('cam5axis.badge.clear')
              : t('cam5axis.badge.clash', { count: res.collisionCount })}
          </Badge>
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('cam5axis.field.geometry')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => selectPreset(v as FiveAxisPresetId)}
            >
              <SelectTrigger aria-label={t('cam5axis.aria.preset')} className="h-7 w-full text-[11px]" data-cad-field="five-axis-preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FIVE_AXIS_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam5axis.field.controller')}</span>
              <Select
                value={dialect}
                onValueChange={(v) => setDialect(v as FiveAxisRtcpDialect)}
              >
                <SelectTrigger aria-label={t('cam5axis.aria.dialect')} className="h-7 w-full text-[11px]" data-cad-field="five-axis-dialect">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIVE_AXIS_DIALECT_OPTIONS.map((d) => (
                    <SelectItem key={d.value} value={d.value}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam5axis.field.feed')}</span>
              <Input
                type="number"
                min="200"
                max="4000"
                step="50"
                value={feedMMPerMin}
                onChange={(e) =>
                  setFeedMMPerMin(
                    Math.max(200, Math.min(4000, Number(e.target.value) || 950)),
                  )
                }
                className="h-7 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          <Button
            type="button"
            size="xs"
            variant={c2Smoothing ? 'secondary' : 'outline'}
            onClick={() => setC2Smoothing((v) => !v)}
            className="w-full"
          >
            {c2Smoothing ? t('cam5axis.c2SmoothingOn') : t('cam5axis.c2SmoothingOff')}
          </Button>

          <div className="rounded-md border border-[var(--line-soft)] bg-[var(--panel-2)] p-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>{t('cam5axis.trajectory.title')}</span>
              <span className="font-mono text-foreground">
                {t('cam5axis.trajectory.pts', { count: res.waypoints.length })}
              </span>
            </div>
            <svg
              viewBox="0 0 220 88"
              className="h-[88px] w-full rounded bg-[#0f172a]"
              role="img"
              aria-label={t('cam5axis.trajectory.svgAria')}
            >
              <polyline
                points={aPoints}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={1.6}
              />
              <polyline
                points={cPoints}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={1.4}
                strokeDasharray="3 2"
              />
              <text x={8} y={13} fill="#60a5fa" fontSize={7.5} fontFamily="ui-monospace, monospace">
                A-TILT
              </text>
              <text x={54} y={13} fill="#38bdf8" fontSize={7.5} fontFamily="ui-monospace, monospace">
                C-ROT
              </text>
              <text x={212} y={13} textAnchor="end" fill="#94a3b8" fontSize={7.5} fontFamily="ui-monospace, monospace">
                {res.materialLabel}
              </text>
            </svg>
          </div>

          <MetricGrid>
            <MetricCard
              label={t('cam5axis.metric.holderClear')}
              value={`${res.minHolderClearanceMM.toFixed(2)} mm`}
            />
            <MetricCard
              label={t('cam5axis.metric.maxAcStep')}
              value={
                dyn
                  ? `${dyn.maxStepADeg.toFixed(1)}° / ${dyn.maxStepCDeg.toFixed(1)}°`
                  : '—'
              }
            />
            <MetricCard
              label={t('cam5axis.metric.rotaryVel')}
              value={dyn ? `${dyn.maxAngularVelDegPerSec.toFixed(0)} °/s` : '—'}
            />
            <MetricCard
              label={t('cam5axis.metric.rtcpLines')}
              value={t('cam5axis.metric.linesValue', { count: res.rtcpLines.length })}
            />
          </MetricGrid>

          <StudioGcodeGateBar
            inputSignature={`impeller5:${presetId}:${dialect}:${feedMMPerMin}:${c2Smoothing}:${res.waypoints.length}`}
            filename={`impeller-5axis-${dialect}.nc`}
            previewArtifact={res.previewArtifact}
            buildReleaseArtifact={res.buildReleaseArtifact}
            buildBypassArtifact={res.buildBypassArtifact}
            downloadActionAttr="download-five-axis-rtcp"
          />

          {res.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10.5px] text-destructive"
            >
              {res.error}
            </div>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
