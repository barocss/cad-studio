import type { JointTree } from '@barocss/cad-model/robot';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { useStoreValue, type ValueStore } from '../state/valueStore';
import {
  buildUserJointMetricValues,
  evaluatePlaybackMetrics,
  type EvaluatedPlaybackMetric,
  type PlaybackMetricBinding,
} from '../viewport/playbackMetricOverlay';

export interface PlaybackMetricOverlayHudProps {
  metrics: readonly EvaluatedPlaybackMetric[];
  className?: string;
}

/**
 * Compact, non-overlapping viewport HUD displaying live playback metric overlays
 * with non-halting amber safe-range warning highlights (`#1082`).
 */
export function PlaybackMetricOverlayHud({ metrics, className }: PlaybackMetricOverlayHudProps) {
  const t = useStudioT();
  if (metrics.length === 0) return null;

  return (
    <div
      className={
        className ??
        'pointer-events-none absolute top-14 left-3 z-20 flex max-w-[280px] flex-col gap-1.5'
      }
      role="status"
      aria-live="polite"
      aria-label={t('playback.metrics.hudAria')}
      data-playback-metric-hud="true"
    >
      {metrics.map(metric => {
        const isWarning = metric.status === 'warning';
        const isMissing = metric.status === 'missing';
        const statusLabel = isWarning
          ? t('playback.metrics.statusWarning')
          : isMissing
            ? t('playback.metrics.statusMissing')
            : t('playback.metrics.statusOk');

        return (
          <div
            key={metric.id}
            data-playback-metric-id={metric.id}
            data-metric-status={metric.status}
            className={
              isWarning
                ? 'flex items-center justify-between gap-2.5 rounded-lg border border-amber-500/85 bg-amber-950/90 px-2.5 py-1.5 text-[12px] text-amber-100 shadow-md backdrop-blur-sm'
                : isMissing
                  ? 'flex items-center justify-between gap-2.5 rounded-lg border border-border/70 bg-background/85 px-2.5 py-1.5 text-[12px] text-muted-foreground shadow-sm backdrop-blur-sm'
                  : 'flex items-center justify-between gap-2.5 rounded-lg border border-primary/45 bg-background/88 px-2.5 py-1.5 text-[12px] text-foreground shadow-sm backdrop-blur-sm'
            }
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className={
                  isWarning
                    ? 'size-2 shrink-0 rounded-full bg-amber-400'
                    : isMissing
                      ? 'size-2 shrink-0 rounded-full bg-muted-foreground/60'
                      : 'size-2 shrink-0 rounded-full bg-emerald-400'
                }
              />
              <span className="truncate font-medium">{metric.label}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
              {isWarning && (
                <span className="text-[11px] font-semibold text-amber-300" aria-label={statusLabel}>
                  ⚠
                </span>
              )}
              <span className={isWarning ? 'font-semibold text-amber-200' : 'font-semibold'}>
                {metric.formattedValue}
              </span>
              {metric.formattedRange && (
                <span className="text-[10.5px] opacity-75">[{metric.formattedRange}]</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface PlaybackMetricOverlayHudLiveProps {
  bindings: readonly PlaybackMetricBinding[];
  parameters?: Record<string, number>;
  measurements?: Record<string, number>;
  poseStore?: ValueStore<Record<string, number>> | null;
  jointTree?: JointTree | null;
  className?: string;
}

/**
 * Live-subscribed wrapper that follows `poseStore` directly so 60 Hz joint/motion playback
 * updates the metric HUD without re-rendering the full Studio app tree.
 */
export function PlaybackMetricOverlayHudLive({
  bindings,
  parameters,
  measurements,
  poseStore,
  jointTree,
  className,
}: PlaybackMetricOverlayHudLiveProps) {
  const hasEnabled = bindings.some(b => b.enabled);
  const rawPose = useStoreValue(poseStore ?? EMPTY_POSE_STORE, hasEnabled && Boolean(poseStore));
  if (!hasEnabled) return null;

  const jointValues = buildUserJointMetricValues(jointTree, rawPose);
  const evaluated = evaluatePlaybackMetrics(bindings, {
    parameters,
    jointValues,
    measurements,
  });
  return <PlaybackMetricOverlayHud metrics={evaluated} className={className} />;
}

const EMPTY_POSE_STORE: ValueStore<Record<string, number>> = {
  get: () => ({}),
  set: () => undefined,
  subscribe: () => () => undefined,
};
