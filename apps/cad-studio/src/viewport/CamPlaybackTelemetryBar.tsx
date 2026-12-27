import { Badge } from '@/components/ui/badge';
import {
  formatCamDurationMmSs,
  type CamPlaybackTelemetrySample,
} from '../cam/camPlaybackTelemetry';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface CamPlaybackTelemetryBarProps {
  readonly telemetry: CamPlaybackTelemetrySample | null;
}

/**
 * Compact position-linked CAM playback telemetry bar (#1073).
 * Displays live cutting force, power, feed rate, spindle RPM, tool deflection,
 * estimated/elapsed/remaining machining time, assumption basis, and overload warnings.
 */
export function CamPlaybackTelemetryBar({ telemetry }: CamPlaybackTelemetryBarProps) {
  const t = useStudioT();
  if (!telemetry || telemetry.totalMoves === 0) return null;

  const hasWarning = telemetry.powerWarning || telemetry.deflectionWarning;
  const warningReasons: string[] = [];
  if (telemetry.powerWarning) {
    warningReasons.push(
      t('cam.telemetry.warnPower', {
        actual: telemetry.cuttingPowerKw.toFixed(2),
        limit: telemetry.maxPowerKw.toFixed(1),
      }),
    );
  }
  if (telemetry.deflectionWarning) {
    warningReasons.push(
      t('cam.telemetry.warnDeflection', {
        actual: telemetry.toolDeflectionMm.toFixed(3),
        limit: telemetry.maxDeflectionMm.toFixed(3),
      }),
    );
  }

  return (
    <div
      className={
        hasWarning
          ? 'flex flex-col gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-[11px] break-keep'
          : 'flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2 text-[11px] break-keep'
      }
      data-cam-telemetry-bar="true"
      data-cam-telemetry-kind={telemetry.currentMoveKind}
      data-cam-telemetry-warning={hasWarning ? 'true' : 'false'}
      data-cam-telemetry-power-warning={telemetry.powerWarning ? 'true' : 'false'}
      data-cam-telemetry-deflection-warning={telemetry.deflectionWarning ? 'true' : 'false'}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">{t('cam.telemetry.title')}</span>
        <div className="flex items-center gap-1">
          <Badge variant="outline" className="px-1.5 py-0 font-mono text-[10px]">
            {t(`cam.telemetry.kind.${telemetry.currentMoveKind}`)}
          </Badge>
          {hasWarning && (
            <Badge
              variant="warn"
              className="px-1.5 py-0 text-[10px]"
              data-cam-telemetry-warning-badge="true"
            >
              {t('cam.telemetry.overloadBadge')}
            </Badge>
          )}
        </div>
      </div>

      <div
        className="grid grid-cols-3 gap-1 rounded border border-border/50 bg-background/50 px-1.5 py-1"
        data-cam-telemetry-time="true"
      >
        <div className="flex flex-col">
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.elapsed')}</span>
          <span className="font-mono text-[11px] text-foreground" data-cam-telemetry-elapsed="true">
            {formatCamDurationMmSs(telemetry.elapsedTimeS)}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.remaining')}</span>
          <span className="font-mono text-[11px] text-foreground" data-cam-telemetry-remaining="true">
            {formatCamDurationMmSs(telemetry.remainingTimeS)}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.total')}</span>
          <span className="font-mono text-[11px] text-foreground" data-cam-telemetry-total="true">
            {formatCamDurationMmSs(telemetry.totalEstimatedTimeS)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1" data-cam-telemetry-metrics="true">
        <div className="flex flex-col rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-telemetry-metric="force">
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.force')}</span>
          <span className="font-mono text-[11px] text-foreground">{telemetry.cuttingForceN.toFixed(1)} N</span>
        </div>
        <div
          className={
            telemetry.powerWarning
              ? 'flex flex-col rounded border border-amber-500/60 bg-amber-500/15 px-1.5 py-0.5'
              : 'flex flex-col rounded border border-border/40 bg-background/40 px-1.5 py-0.5'
          }
          data-cam-telemetry-metric="power"
        >
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.power')}</span>
          <span className="font-mono text-[11px] text-foreground">{telemetry.cuttingPowerKw.toFixed(2)} kW</span>
        </div>
        <div
          className={
            telemetry.deflectionWarning
              ? 'flex flex-col rounded border border-amber-500/60 bg-amber-500/15 px-1.5 py-0.5'
              : 'flex flex-col rounded border border-border/40 bg-background/40 px-1.5 py-0.5'
          }
          data-cam-telemetry-metric="deflection"
        >
          <span className="text-[9.5px] text-muted-foreground">{t('cam.telemetry.deflection')}</span>
          <span className="font-mono text-[11px] text-foreground">{telemetry.toolDeflectionMm.toFixed(3)} mm</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-telemetry-metric="feed">
          <span className="whitespace-nowrap text-[9.5px] text-muted-foreground">{t('cam.telemetry.feed')}</span>
          <span className="font-mono text-[11px] text-foreground">{Math.round(telemetry.feedMmPerMin)} mm/min</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-telemetry-metric="spindle">
          <span className="whitespace-nowrap text-[9.5px] text-muted-foreground">{t('cam.telemetry.spindle')}</span>
          <span className="font-mono text-[11px] text-foreground">{Math.round(telemetry.spindleRpm)} RPM</span>
        </div>
      </div>

      {hasWarning && (
        <div
          role="alert"
          className="rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-1 text-[10.5px] leading-snug text-foreground"
          data-cam-telemetry-warning-banner="true"
        >
          {warningReasons.join(' · ')}
        </div>
      )}

      <div
        className="break-words rounded border border-border/40 bg-background/40 px-1.5 py-0.5 text-[10px] leading-snug text-muted-foreground"
        title={telemetry.assumptionSummary}
        data-cam-telemetry-assumptions="true"
      >
        {t('cam.telemetry.basisPrefix', { summary: telemetry.assumptionSummary })}
      </div>
    </div>
  );
}
