import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { StatusPill } from '@/components/ui/status-pill';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  ASSEMBLY_TIMELINE_EASINGS,
  ASSEMBLY_TIMELINE_MIN_DURATION_S,
  ASSEMBLY_TIMELINE_TRACK_KINDS,
  CAMERA_AZIMUTH_TARGET,
  CAMERA_ELEVATION_TARGET,
  CAMERA_ZOOM_TARGET,
  addTrackKeyframe,
  clampTimelineTime,
  defaultTargetIdForTrackKind,
  removeTrack,
  removeTrackKeyframe,
  sampleAssemblyTimelineAt,
  setTimelineDuration,
  type AnimationTimeline,
  type EasingKind,
  type TrackKind,
} from '../viewport/assemblyTimelineController';
import { Icon } from './atoms';

export interface AssemblyTimelineMateTarget {
  readonly id: string;
  readonly label: string;
}

export interface AssemblyTimelinePanelProps {
  timeline: AnimationTimeline;
  timeS: number;
  playing: boolean;
  onChange(next: AnimationTimeline): void;
  onTimeChange(timeS: number): void;
  onPlayToggle(playing: boolean): void;
  onExportVideo?(): void;
  exporting?: boolean;
  available?: boolean;
  geometryReady?: boolean;
  mateTargets?: readonly AssemblyTimelineMateTarget[];
  /** Render the timeline editor body directly instead of wrapping it inside a Popover trigger. */
  inline?: boolean;
}

function defaultValueForKind(kind: TrackKind, targetId: string): string {
  switch (kind) {
    case 'explode':
      return '1';
    case 'mate':
      return '45';
    case 'camera':
      if (targetId === CAMERA_ELEVATION_TARGET) return '30';
      if (targetId === CAMERA_ZOOM_TARGET) return '1.2';
      return '90';
    case 'section':
      return '0';
  }
}

function trackTone(kind: TrackKind): 'accent' | 'ok' | 'warn' | 'neutral' {
  switch (kind) {
    case 'explode':
      return 'accent';
    case 'mate':
      return 'ok';
    case 'camera':
      return 'warn';
    case 'section':
      return 'neutral';
  }
}

/**
 * Compact assembly animation timeline panel for `explode`, `mate`, `camera`, and `section`
 * tracks (`#1080`). Uses `@barocss/studio-ui` primitives exclusively.
 */
export function AssemblyTimelinePanel({
  timeline,
  timeS,
  playing,
  onChange,
  onTimeChange,
  onPlayToggle,
  onExportVideo,
  exporting = false,
  available = true,
  geometryReady = true,
  mateTargets = [],
  inline = false,
}: AssemblyTimelinePanelProps) {
  const t = useStudioT();
  const clampedTime = clampTimelineTime(timeS, timeline.durationS);
  const sample = useMemo(
    () => sampleAssemblyTimelineAt(timeline, clampedTime),
    [timeline, clampedTime],
  );

  const [kind, setKind] = useState<TrackKind>('explode');
  const [targetId, setTargetId] = useState<string>(() => defaultTargetIdForTrackKind('explode'));
  const [valueText, setValueText] = useState<string>('1');
  const [easing, setEasing] = useState<EasingKind>('ease-in-out');

  const handleKindChange = (nextKind: TrackKind) => {
    setKind(nextKind);
    const nextTarget =
      nextKind === 'mate' && mateTargets.length > 0
        ? mateTargets[0].id
        : defaultTargetIdForTrackKind(nextKind);
    setTargetId(nextTarget);
    setValueText(defaultValueForKind(nextKind, nextTarget));
  };

  const handleCameraChannelChange = (nextChannel: string) => {
    setTargetId(nextChannel);
    setValueText(defaultValueForKind('camera', nextChannel));
  };

  const handleStampKeyframe = () => {
    const parsed = Number(valueText);
    const numericValue = Number.isFinite(parsed) ? parsed : 0;
    const resolvedTarget = targetId.trim() || defaultTargetIdForTrackKind(kind);
    onChange(addTrackKeyframe(timeline, kind, clampedTime, numericValue, easing, resolvedTarget));
  };

  const handleDurationChange = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= ASSEMBLY_TIMELINE_MIN_DURATION_S) {
      onChange(setTimelineDuration(timeline, parsed));
    }
  };

  const mateCount = Object.keys(sample.mateValues).length;
  const trackCount = timeline.tracks.length;

  const body = (
    <div
      className="w-[344px] space-y-2.5 text-[12px] text-foreground"
      data-assembly-timeline-panel="true"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">
          {t('playback.assemblyTimeline.title')}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground" data-assembly-timeline-clock="true">
          {clampedTime.toFixed(2)}s / {timeline.durationS.toFixed(2)}s
        </span>
      </div>

      {/* Transport + Scrub + Duration */}
      <div className="flex items-center gap-2">
        <ToolIconButton
          aria-label={playing ? t('playback.assemblyTimeline.pauseAria') : t('playback.assemblyTimeline.playAria')}
          data-assembly-timeline-play="true"
          onClick={() => onPlayToggle(!playing)}
        >
          <Icon name={playing ? 'pause' : 'play_arrow'} />
        </ToolIconButton>
        <Slider
          aria-label={t('playback.assemblyTimeline.scrubAria')}
          data-assembly-timeline-scrub="true"
          min={0}
          max={timeline.durationS}
          step={0.01}
          value={clampedTime}
          onValueChange={nextTime => onTimeChange(clampTimelineTime(nextTime, timeline.durationS))}
        />
        <Input
          type="number"
          aria-label={t('playback.assemblyTimeline.durationAria')}
          data-assembly-timeline-duration="true"
          className="h-6! w-14 font-mono text-[11px]"
          min={ASSEMBLY_TIMELINE_MIN_DURATION_S}
          step={0.5}
          value={timeline.durationS}
          onChange={e => handleDurationChange(e.target.value)}
        />
      </div>

      {/* Live Sampled Readouts */}
      <div className="flex flex-wrap items-center gap-1.5" data-assembly-timeline-readout="true">
        {sample.hasExplodeTrack && (
          <StatusPill tone="accent" dot>
            {t('playback.assemblyTimeline.readoutExplode', { pct: Math.round(sample.explodeFactor * 100) })}
          </StatusPill>
        )}
        {sample.cameraPose && (
          <StatusPill tone="warn" dot>
            {t('playback.assemblyTimeline.readoutCamera', {
              az: Math.round(sample.cameraPose.azimuthDeg),
              el: Math.round(sample.cameraPose.elevationDeg),
            })}
          </StatusPill>
        )}
        {sample.sectionOffset !== null && (
          <StatusPill tone="neutral" dot>
            {t('playback.assemblyTimeline.readoutSection', { offset: sample.sectionOffset.toFixed(1) })}
          </StatusPill>
        )}
        {mateCount > 0 && (
          <StatusPill tone="ok" dot>
            {t('playback.assemblyTimeline.readoutMates', { count: mateCount })}
          </StatusPill>
        )}
      </div>

      {/* Keyframe Composer */}
      <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2">
        <div className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">
            {t('playback.assemblyTimeline.trackKindLabel')}
          </span>
          <Select value={kind} onValueChange={v => handleKindChange(v as TrackKind)}>
            <SelectTrigger
              className="h-7! w-full text-[12px]"
              aria-label={t('playback.assemblyTimeline.trackKindAria')}
              data-assembly-timeline-kind="true"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSEMBLY_TIMELINE_TRACK_KINDS.map(k => (
                <SelectItem key={k} value={k}>
                  {t(`playback.assemblyTimeline.kind.${k}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">
            {t('playback.assemblyTimeline.targetLabel')}
          </span>
          {kind === 'camera' ? (
            <Select value={targetId} onValueChange={handleCameraChannelChange}>
              <SelectTrigger
                className="h-7! w-full text-[12px]"
                aria-label={t('playback.assemblyTimeline.targetAria')}
                data-assembly-timeline-target="true"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={CAMERA_AZIMUTH_TARGET}>{t('playback.assemblyTimeline.cameraAzimuth')}</SelectItem>
                <SelectItem value={CAMERA_ELEVATION_TARGET}>{t('playback.assemblyTimeline.cameraElevation')}</SelectItem>
                <SelectItem value={CAMERA_ZOOM_TARGET}>{t('playback.assemblyTimeline.cameraZoom')}</SelectItem>
              </SelectContent>
            </Select>
          ) : kind === 'mate' && mateTargets.length > 0 ? (
            <Select value={targetId} onValueChange={setTargetId}>
              <SelectTrigger
                className="h-7! w-full text-[12px]"
                aria-label={t('playback.assemblyTimeline.targetAria')}
                data-assembly-timeline-target="true"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {mateTargets.map(m => (
                  <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              className="h-7! text-[12px]"
              aria-label={t('playback.assemblyTimeline.targetAria')}
              data-assembly-timeline-target="true"
              value={targetId}
              onChange={e => setTargetId(e.target.value)}
            />
          )}
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">
            {t('playback.assemblyTimeline.valueLabel')}
          </span>
          <Input
            type="number"
            step={kind === 'explode' ? 0.05 : 1}
            min={kind === 'explode' ? 0 : undefined}
            max={kind === 'explode' ? 1 : undefined}
            className="h-7! font-mono text-[12px]"
            aria-label={t('playback.assemblyTimeline.valueAria')}
            data-assembly-timeline-value="true"
            value={valueText}
            onChange={e => setValueText(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-muted-foreground">
            {t('playback.assemblyTimeline.easingLabel')}
          </span>
          <Select value={easing} onValueChange={v => setEasing(v as EasingKind)}>
            <SelectTrigger
              className="h-7! w-full text-[12px]"
              aria-label={t('playback.assemblyTimeline.easingAria')}
              data-assembly-timeline-easing="true"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSEMBLY_TIMELINE_EASINGS.map(item => (
                <SelectItem key={item} value={item}>
                  {t(`playback.assemblyTimeline.easing.${item}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="col-span-2 flex items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="flex-1"
            aria-label={t('playback.assemblyTimeline.stampKeyAria', { time: clampedTime.toFixed(2) })}
            data-assembly-timeline-stamp="true"
            onClick={handleStampKeyframe}
          >
            {t('playback.assemblyTimeline.stampKey')}
          </Button>
          {onExportVideo && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label={t('playback.assemblyTimeline.exportWebmAria')}
              data-assembly-timeline-export="true"
              disabled={exporting || !available || !geometryReady}
              onClick={onExportVideo}
            >
              {exporting ? t('playback.assemblyTimeline.exporting') : t('playback.assemblyTimeline.exportWebm')}
            </Button>
          )}
        </div>
      </div>

      {/* Track List */}
      {trackCount === 0 ? (
        <p className="text-[12px] text-muted-foreground" data-assembly-timeline-empty="true">
          {t('playback.assemblyTimeline.empty')}
        </p>
      ) : (
        <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5" data-assembly-timeline-tracks="true">
          {timeline.tracks.map(track => {
            const currentVal = sample.rawValues[track.id];
            return (
              <div
                key={track.id}
                className="space-y-1 rounded-md border border-border/60 bg-background/60 p-1.5"
                data-assembly-timeline-track={track.id}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <StatusPill tone={trackTone(track.kind)}>
                      {t(`playback.assemblyTimeline.kind.${track.kind}`)}
                    </StatusPill>
                    <span className="truncate font-mono text-[11px] text-foreground">
                      {track.targetId}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {Number.isFinite(currentVal) && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {currentVal.toFixed(2)}
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={t('playback.assemblyTimeline.removeTrackAria', { track: track.id })}
                      onClick={() => onChange(removeTrack(timeline, track.id))}
                    >
                      ×
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {track.keyframes.map(kf => (
                    <div
                      key={`${track.id}:${kf.timeS}`}
                      className="inline-flex items-center gap-0.5 rounded border border-border/70 bg-muted/40 px-1 py-0.5 font-mono text-[11px]"
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-4! px-1! font-mono text-[11px]"
                        aria-label={t('playback.assemblyTimeline.jumpKeyAria', { time: kf.timeS.toFixed(2) })}
                        onClick={() => onTimeChange(kf.timeS)}
                      >
                        {kf.timeS.toFixed(2)}s:{kf.value}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-4! px-1! text-[11px]"
                        aria-label={t('playback.assemblyTimeline.removeKeyAria', { time: kf.timeS.toFixed(2) })}
                        onClick={() => onChange(removeTrackKeyframe(timeline, track.id, kf.timeS))}
                      >
                        ×
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (inline) {
    return body;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={trackCount > 0 ? 'secondary' : 'outline'}
          size="xs"
          aria-label={t('playback.assemblyTimeline.buttonAria')}
          title={t('playback.assemblyTimeline.buttonTitle')}
          data-assembly-timeline-trigger="true"
        >
          {trackCount > 0
            ? t('playback.assemblyTimeline.buttonCount', { count: trackCount })
            : t('playback.assemblyTimeline.button')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto p-3"
        data-assembly-timeline-popover="true"
        onKeyDown={event => event.stopPropagation()}
        onKeyUp={event => event.stopPropagation()}
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}
