import { useEffect, useState } from 'react';
import { offsetsAt, withKey, type RenderAnimation } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FloatingBar } from '@/components/ui/floating-bar';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { StatusPill } from '@/components/ui/status-pill';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Vec3Input } from '@/components/ui/vec3-input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  DEFAULT_PLAYBACK_TIME_SCALE,
  formatTimeScaleBadge,
  formatTimeScaleMultiplier,
  PLAYBACK_TIME_SCALES,
  resolvePlaybackTimeScalePreset,
  shouldShowTimeScaleBadge,
  type PlaybackTimeScale,
} from '../viewport/playbackTimeScale';
import type {
  PlaybackMetricBinding,
  PlaybackMetricSourceCatalog,
} from '../viewport/playbackMetricOverlay';
import { PlaybackMetricBindingsPopover } from './PlaybackMetricBindingsPopover';
import {
  AssemblyTimelinePanel,
  type AssemblyTimelineMateTarget,
} from './AssemblyTimelinePanel';
import type { AnimationTimeline } from '../viewport/assemblyTimelineController';
import { Icon } from './atoms';

/**
 * The Render workspace's timeline: play, scrub, the duration and a turntable; for the selected body, its
 * offset at the current time and its keys (set one, jump to one, remove one). (G12f: its button, fields and Set key
 * shadcn's.)
 */
const NUM = 'w-14 h-6! [font-family:var(--mono)] bg-[var(--bg)]';
export function Timeline({
  animation,
  time,
  playing,
  bodyKey,
  bodyLabel,
  onTime,
  onPlay,
  onChange,
  onExportVideo,
  exporting,
  available = true,
  geometryReady = true,
  timeScale = DEFAULT_PLAYBACK_TIME_SCALE,
  onTimeScale,
  includeTimeScaleOverlay = true,
  onIncludeTimeScaleOverlay,
  metricBindings,
  onMetricBindingsChange,
  metricSources,
  assemblyTimeline,
  onAssemblyTimelineChange,
  assemblyMateTargets,
}: {
  animation: RenderAnimation; time: number; playing: boolean;
  bodyKey: string | null; bodyLabel: string;
  onTime(t: number): void; onPlay(on: boolean): void; onChange(next: RenderAnimation): void;
  /** A WebM of the animation over its duration — the turntable, the keyed bodies (RS2's recorder). */
  onExportVideo?(): void; exporting?: boolean;
  /** False when the viewport draws without WebGPU (matches Capture shot / Export image policy, #978). */
  available?: boolean;
  geometryReady?: boolean;
  /** Simulation & render playback time-scale multiplier (`#1081`). */
  timeScale?: PlaybackTimeScale;
  onTimeScale?(scale: PlaybackTimeScale): void;
  includeTimeScaleOverlay?: boolean;
  onIncludeTimeScaleOverlay?(include: boolean): void;
  /** Playback derived metric overlays (`#1082`). */
  metricBindings?: readonly PlaybackMetricBinding[];
  onMetricBindingsChange?(next: PlaybackMetricBinding[]): void;
  metricSources?: PlaybackMetricSourceCatalog;
  /** Assembly animation timeline (`explode`, `mate`, `camera`, `section`, `#1080`). */
  assemblyTimeline?: AnimationTimeline;
  onAssemblyTimelineChange?(next: AnimationTimeline): void;
  assemblyMateTargets?: readonly AssemblyTimelineMateTarget[];
}) {
  const keys = bodyKey ? animation.tracks[bodyKey] ?? [] : [];
  const now = bodyKey ? offsetsAt(animation, time).get(bodyKey) ?? [0, 0, 0] : [0, 0, 0];
  const [offset, setOffset] = useState<[number, number, number]>(now as [number, number, number]);
  useEffect(() => setOffset(now as [number, number, number]), [bodyKey, time, animation]);
  const setKey = () => { if (bodyKey) onChange({ ...animation, tracks: { ...animation.tracks, [bodyKey]: withKey(keys, { t: round(time), offset }) } }); };
  const removeKey = (t: number) => {
    if (!bodyKey) return;
    const rest = keys.filter(k => k.t !== t), tracks = { ...animation.tracks };
    if (rest.length) tracks[bodyKey] = rest; else delete tracks[bodyKey];
    onChange({ ...animation, tracks });
  };
  const [collapsed, setCollapsed] = useState(false);
  const t = useStudioT();
  const animated = Object.keys(animation.tracks).length;
  const resolvedScale = resolvePlaybackTimeScalePreset(timeScale);
  const showSpeedBadge = shouldShowTimeScaleBadge(resolvedScale);
  const speedBadgeText = formatTimeScaleBadge(resolvedScale, t);
  const handlePlayToggle = () => {
    const nextPlaying = !playing;
    if (nextPlaying && animated === 0 && !animation.turntable) {
      onChange({ ...animation, turntable: true });
    }
    onPlay(nextPlaying);
  };
  if (collapsed) {
    return (
      <FloatingBar density="compact" className="card timeline timeline-collapsed" aria-label={t('tl.aria')}>
        <ToolIconButton aria-label={t('tl.expandAria')} title={t('tl.expandTip')} onClick={() => setCollapsed(false)}>
          <Icon name="expand_less" />
        </ToolIconButton>
        <button type="button" className="link" aria-label={t('a11y.timeline.expand')} onClick={() => setCollapsed(false)}>
          {animation.turntable ? 'Turntable' : 'Animate'}{animated ? ` · ${animated}` : ''}
        </button>
        {showSpeedBadge && (
          <StatusPill
            tone={resolvedScale < 1 ? 'accent' : 'warn'}
            dot
            data-playback-timescale-badge={formatTimeScaleMultiplier(resolvedScale)}
          >
            {speedBadgeText}
          </StatusPill>
        )}
        <ToolIconButton aria-label={playing ? 'Pause' : 'Play'} onClick={handlePlayToggle}>
          <Icon name={playing ? 'pause' : 'play_arrow'} />
        </ToolIconButton>
      </FloatingBar>
    );
  }
  return (
    <FloatingBar density="compact" className={'card timeline' + (!bodyKey ? ' timeline-compact' : '')} aria-label={t('tl.aria')}>
      <ToolIconButton aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause animation' : animated === 0 && !animation.turntable ? 'Play 360° turntable' : 'Play animation'} onClick={handlePlayToggle}><Icon name={playing ? 'pause' : 'play_arrow'} /></ToolIconButton>
      <Slider className="scrub flex-1 min-w-[80px]" aria-label={t('tl.timeAria')} min={0} max={animation.duration} step={0.01} value={time} onValueChange={onTime} />
      <span className="mono">{time.toFixed(2)} / </span>
      <Input className={'dur ' + NUM} type="number" aria-label={t('tl.durationAria')} min={0.1} step={0.5} value={animation.duration}
        onChange={e => { const v = Number(e.target.value); if (v >= 0.1) onChange({ ...animation, duration: v }); }} /><span className="mono">s</span>
      {onTimeScale && (
        <Select
          value={String(resolvedScale)}
          onValueChange={v => onTimeScale(resolvePlaybackTimeScalePreset(Number(v)))}
        >
          <SelectTrigger
            className="h-6! w-[70px] font-mono text-[11px]"
            aria-label={t('playback.timeScale.aria')}
            title={t('playback.timeScale.title')}
            data-playback-timescale-select="render"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PLAYBACK_TIME_SCALES.map(scale => (
              <SelectItem key={scale} value={String(scale)}>{formatTimeScaleMultiplier(scale)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {showSpeedBadge && (
        <StatusPill
          tone={resolvedScale < 1 ? 'accent' : 'warn'}
          dot
          data-playback-timescale-badge={formatTimeScaleMultiplier(resolvedScale)}
        >
          {speedBadgeText}
        </StatusPill>
      )}
      <label className="check-inline"><Checkbox aria-label={t('tl.turntableAria')} checked={animation.turntable} onCheckedChange={checked => onChange({ ...animation, turntable: checked })} />{t('render.timeline.turntable')}</label>
      {onExportVideo && onIncludeTimeScaleOverlay && (
        <label className="check-inline text-[11px]" title={t('playback.timeScale.exportOverlayTitle')}>
          <Checkbox
            aria-label={t('playback.timeScale.exportOverlayAria')}
            data-playback-timescale-overlay-toggle="render"
            checked={includeTimeScaleOverlay}
            onCheckedChange={onIncludeTimeScaleOverlay}
          />
          {t('playback.timeScale.exportOverlay')}
        </label>
      )}
      {onMetricBindingsChange && metricSources && (
        <PlaybackMetricBindingsPopover
          surface="render"
          bindings={metricBindings ?? []}
          onChange={onMetricBindingsChange}
          sources={metricSources}
        />
      )}
      {assemblyTimeline && onAssemblyTimelineChange && (
        <AssemblyTimelinePanel
          timeline={assemblyTimeline}
          timeS={time}
          playing={playing}
          onChange={onAssemblyTimelineChange}
          onTimeChange={onTime}
          onPlayToggle={onPlay}
          onExportVideo={onExportVideo}
          exporting={exporting}
          available={available}
          geometryReady={geometryReady}
          mateTargets={assemblyMateTargets}
        />
      )}
      {onExportVideo && (
        <Button
          variant="outline"
          size="xs"
          aria-label={t('render.timeline.exportVideoAria')}
          disabled={Boolean(exporting) || !available || !geometryReady}
          title={!available ? t('render.unavailable') : t('render.timeline.exportVideoTitle')}
          onClick={onExportVideo}
        >
          {exporting ? t('render.timeline.recording') : t('render.timeline.exportVideo')}
        </Button>
      )}
      {(bodyKey || animated > 0) && <div className="sep" />}
      {bodyKey ? <>
        <span className="muted small">{bodyLabel}</span>
        <Vec3Input
          compact
          ariaLabelPrefix="Offset"
          unit="mm"
          value={offset}
          onChange={setOffset}
          className="w-[186px]"
        />
        <Button variant="outline" size="xs" onClick={setKey}>{t('render.timeline.setKey')}</Button>
        {keys.map(k => <span key={k.t} className="key-chip"><button className="link" title="Go to this key" onClick={() => onTime(k.t)}>{k.t}s</button>
          <button className="link" aria-label={`Remove key at ${k.t}s`} onClick={() => removeKey(k.t)}>×</button></span>)}
      </> : animated > 0 ? <span className="muted small">{animated} animated bod{animated > 1 ? 'ies' : 'y'}</span> : null}
      <ToolIconButton aria-label={t('render.timeline.collapseAria')} title={t('render.timeline.collapseTitle')} onClick={() => setCollapsed(true)}>
        <Icon name="expand_more" />
      </ToolIconButton>
    </FloatingBar>
  );
}

const round = (t: number) => Math.round(t * 100) / 100;
