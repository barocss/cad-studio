import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolShape } from '@barocss/cad-model/mfg';
import type { StockRow } from '@barocss/cad-model/doc';
import {
  CAM_PLAYBACK_SPEEDS,
  createCamPlaybackSnapshot,
  jumpCamPlayback,
  stepCamPlayback,
  tickCamPlayback,
  type CamPlaybackSpeed,
} from '../cam/camPlayback';
import {
  buildCamTelemetryScheduleFromPackage,
  evaluateCamTelemetryAtProgress,
} from '../cam/camPlaybackTelemetry';
import { CamPlaybackTelemetryBar } from './CamPlaybackTelemetryBar';
import type { CamOptions } from './camDisplay';
import { camOmissionsOf, camStatusOmissionSuffix, formatCamRefusal } from './camOmissions';
import type { CamState } from './camPreview';
import {
  computeCamPlaybackReadout,
  formatCamCode,
  formatCamCoord,
  formatCamSignedDelta,
} from './camReadout';
import { CAM_TOOL_NOSE_RINGS, CAM_TOOL_SECTORS } from './camToolGeometry';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';

import { NativeSelect } from '@/components/ui/native-select';

import { Button } from '@/components/ui/button';
// G23 CNC (G-R3): the material-removal preview's controls. Session only: nothing here is saved; the program comes from
// the document's machining stock and geometry, so Save and Open give the same preview. NOT FOR PRODUCTION stays shown.

const KINDS: ToolShape['kind'][] = ['flat', 'ball', 'bull'];
const MAX_INLINE_OMISSIONS = 3;
const mm = (v: number, d = 3) => `${+v.toFixed(d)} mm`;

export interface CamStockControls {
  readonly rows: readonly StockRow[];
  readonly allowance?: number;
  readonly partSize: readonly [number, number, number] | null;
  onAutoSet(paddingMm?: number): void;
  onSetBlock(size: [number, number, number], allowanceMm?: number): void;
  onClear(): void;
}

/** Humanizes raw kernel CAM refusal codes (e.g. STOCK_NONE_LOADED / set_stock, CAM_BURIED) for UI display. */
export function humanizeCamStatusMessage(raw: string | undefined, t: StudioTranslateFn): string | undefined {
  if (!raw) return raw;
  if (/STOCK_NONE_LOADED|\bset_stock\b/i.test(raw)) {
    return t('cam.error.noStock');
  }
  if (/CAM_BURIED|\bsealed void\b/i.test(raw)) {
    return t('cam.warn.buriedGeneric');
  }
  return raw;
}

/** Returns true when CNC material-removal playback must be blocked (e.g. missing stock or worker refusal, #1072). */
export function isCamPlaybackBlocked(state: CamState, reason?: string): boolean {
  const count = state.count ?? 0;
  const pkg = reason ? undefined : state.package;
  const hasValidStock = Boolean(pkg && !('refused' in pkg.stock));
  return count <= 0 || Boolean(reason) || Boolean(state.error) || !hasValidStock;
}

export function CamPanel({ options, onOptions, state, reason, stock }: {
  options: CamOptions; onOptions(patch: Partial<CamOptions>): void; state: CamState; reason?: string; stock?: CamStockControls;
}) {
  const t = useStudioT();
  const pkg = reason ? undefined : state.package, d = reason ? null : state.display, count = state.count ?? 0, setups = pkg?.setups ?? [];
  const hasValidStock = Boolean(pkg && !('refused' in pkg.stock));
  const stockRefusalRaw = !reason && pkg && 'refused' in pkg.stock
    ? `${pkg.stock.refused.code}: ${pkg.stock.refused.message}`
    : undefined;
  const playbackBlocked = isCamPlaybackBlocked(state, reason);
  const activeSetup = d?.setup ?? (setups.length > 0 ? setups[Math.min(options.setup, setups.length - 1)] : undefined);
  const omissions = camOmissionsOf(pkg, activeSetup);
  const statusSuffix = camStatusOmissionSuffix(omissions, activeSetup?.setup);
  const move = d && d.setup.moves[Math.min(Math.floor(d.progress), d.setup.moves.length - 1)];
  const tool = options.tool;
  const setTool = (patch: Partial<NonNullable<CamOptions['tool']>> | null) => {
    onOptions({ tool: patch ? { ...(tool ?? {}), ...patch } : undefined });
  };
  const statusMessage = humanizeCamStatusMessage(reason ?? state.error ?? stockRefusalRaw, t);
  const firstBlock = stock?.rows.find((row): row is Extract<StockRow, { kind: 'block' }> => row.kind === 'block');
  const defaultBlock: [number, number, number] = firstBlock
    ? [...firstBlock.size]
    : stock?.partSize
      ? [Math.ceil(stock.partSize[0] + 10), Math.ceil(stock.partSize[1] + 10), Math.ceil(stock.partSize[2] + 6)]
      : [80, 48, 16];
  const [blockDims, setBlockDims] = useState<[number, number, number]>(defaultBlock);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<CamPlaybackSpeed>(1);
  const [loop, setLoop] = useState(false);
  const progressRef = useRef(options.progress);
  progressRef.current = options.progress;
  const onOptionsRef = useRef(onOptions);
  onOptionsRef.current = onOptions;
  const playingRef = useRef(false);
  const rafIdRef = useRef(0);

  const stopPlayback = () => {
    playingRef.current = false;
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    setPlaying(false);
  };

  useEffect(() => {
    stopPlayback();
  }, [options.setup, count, reason, playbackBlocked]);

  useEffect(() => {
    if (!playing || playbackBlocked) {
      playingRef.current = false;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      return;
    }
    playingRef.current = true;
    let lastTs = 0;
    const frame = (ts: number) => {
      if (!playingRef.current) return;
      const dtMs = lastTs === 0 ? 16.67 : Math.min(100, Math.max(0, ts - lastTs));
      lastTs = ts;
      const next = tickCamPlayback(
        { totalMoves: count, currentIndex: progressRef.current, playing: true, speed, loop },
        dtMs,
      );
      if (!playingRef.current) return;
      progressRef.current = next.currentIndex;
      onOptionsRef.current({ progress: next.currentIndex });
      if (!next.playing) {
        playingRef.current = false;
        rafIdRef.current = 0;
        setPlaying(false);
        return;
      }
      rafIdRef.current = requestAnimationFrame(frame);
    };
    rafIdRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [playing, count, playbackBlocked, speed, loop]);

  const playbackState = { totalMoves: count, currentIndex: options.progress, playing: playing && !playbackBlocked, speed, loop };
  const playbackSnapshot = createCamPlaybackSnapshot(playbackState);
  const totalStockVolume = d?.removal.totalStockVolume ?? 0;
  const removedVolume = d?.removal.removedVolume ?? 0;
  const cutPct = totalStockVolume > 0 ? Math.min(100, Math.max(0, (removedVolume / totalStockVolume) * 100)) : 0;
  const remainingPct = Math.max(0, 100 - cutPct);
  const pkgForReadout = !d && pkg && activeSetup && pkg.setups[0] !== activeSetup
    ? { ...pkg, setups: [activeSetup] }
    : pkg;
  const readout = computeCamPlaybackReadout(pkgForReadout, d, d ? undefined : options.progress);
  const telemetrySchedule = useMemo(
    () => buildCamTelemetryScheduleFromPackage(pkg, activeSetup, tool?.diameter ? { toolDiameterMM: tool.diameter } : undefined),
    [pkg, activeSetup, tool?.diameter],
  );
  const telemetryProgress01 = count > 0
    ? Math.max(0, Math.min(1, (d ? d.progress : options.progress) / count))
    : 0;
  const telemetry = telemetrySchedule
    ? evaluateCamTelemetryAtProgress(telemetrySchedule, telemetryProgress01)
    : null;
  const hCode = readout ? formatCamCode('H', readout.machine.lengthOffsetNumber) : null;
  const dCode = readout ? formatCamCode('D', readout.machine.diameterOffsetNumber) : null;
  const offsetLabel = hCode && dCode ? `${hCode} / ${dCode}` : (hCode ?? dCode);
  const toolCode = readout ? formatCamCode('T', readout.machine.toolNumber) : null;

  useEffect(() => {
    if (firstBlock) setBlockDims([...firstBlock.size]);
    else if (stock?.partSize) {
      setBlockDims([Math.ceil(stock.partSize[0] + 10), Math.ceil(stock.partSize[1] + 10), Math.ceil(stock.partSize[2] + 6)]);
    }
  }, [firstBlock?.size[0], firstBlock?.size[1], firstBlock?.size[2], stock?.partSize?.[0], stock?.partSize?.[1], stock?.partSize?.[2]]);

  return <div className="card flex flex-col gap-2" aria-label="CNC preview" style={{ padding: '8px 10px', maxWidth: 420 }}>
    {/* (G12d / #63: state the production limit and material legend once; keep metrics, path colors, omissions, and additional limits in Details.) */}
    <div role="note"><span className="nfp-chip">{t('cam.notForProduction')}</span> {t('cam.displayEstimate')}</div>
    <div role="status" className="text-[12px] leading-snug" data-cam-status-stage={statusMessage ? 'blocked' : state.stage}>{statusMessage ?? (state.stage !== 'ready' || !d ? t('cam.pending') : t('cam.status.moveProgress', { current: Math.min(count, Math.floor(d.progress) + 1), total: count, kind: move?.kind ?? '', suffix: statusSuffix }))}</div>
    {stock && (
      <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2" data-cam-stock-card="true">
        <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold">
          <span>{t('cam.stock.title')}</span>
          {firstBlock && (
            <span className="font-mono text-[11px] font-normal text-muted-foreground">
              {firstBlock.size[0]} × {firstBlock.size[1]} × {firstBlock.size[2]} mm
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={firstBlock ? 'outline' : 'default'}
            size="xs"
            data-cam-auto-stock="true"
            disabled={!stock.partSize}
            onClick={() => stock.onAutoSet(5)}
          >
            {t('cam.stock.autoSet')}
          </Button>
          {firstBlock && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-cam-clear-stock="true"
              onClick={() => stock.onClear()}
            >
              {t('cam.stock.clear')}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
            <label key={axis} className="flex flex-col gap-0.5 text-muted-foreground">
              <span>{axis} (mm)</span>
              <input
                type="number"
                min={1}
                step={1}
                aria-label={`Stock ${axis} (mm)`}
                className="h-7 w-full rounded border border-border bg-background px-1.5 font-mono text-[12px] text-foreground"
                value={blockDims[idx]}
                onChange={e => {
                  const n = e.target.valueAsNumber;
                  if (!Number.isFinite(n) || n <= 0) return;
                  setBlockDims(prev => {
                    const next: [number, number, number] = [...prev];
                    next[idx] = n;
                    return next;
                  });
                }}
              />
            </label>
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-cam-apply-stock="true"
          onClick={() => stock.onSetBlock(blockDims, stock.allowance ?? 2)}
        >
          {t('cam.stock.applyBlock')}
        </Button>
      </div>
    )}
    {omissions.hasActiveOmissions && <div className="cam-omissions" role="alert" data-cam-omissions>
      {omissions.activeRefusals.length > 0 && <>
        <div className="cam-omissions-title">
          {omissions.activeRefusals.length} operation{omissions.activeRefusals.length === 1 ? '' : 's'}{' '}
          {activeSetup ? `skipped in ${activeSetup.setup}` : 'refused'}
        </div>
        <ul className="cam-omissions-list">
          {omissions.activeRefusals.slice(0, MAX_INLINE_OMISSIONS).map((r, i) => (
            <li key={`${r.setup}:${r.feature}:${r.code}:${i}`}>{formatCamRefusal(r)}</li>
          ))}
        </ul>
        {omissions.activeRefusals.length > MAX_INLINE_OMISSIONS && (
          <div className="cam-omissions-more">+{omissions.activeRefusals.length - MAX_INLINE_OMISSIONS} more in Details</div>
        )}
      </>}
      {omissions.skipped.length > 0 && <>
        <div className="cam-omissions-title">
          {omissions.skipped.length} feature{omissions.skipped.length === 1 ? '' : 's'} not machined
        </div>
        <ul className="cam-omissions-list">
          {omissions.skipped.slice(0, MAX_INLINE_OMISSIONS).map((s, i) => (
            <li key={`${s.feature}:${i}`}>{s.feature}: {s.why}</li>
          ))}
        </ul>
        {omissions.skipped.length > MAX_INLINE_OMISSIONS && (
          <div className="cam-omissions-more">+{omissions.skipped.length - MAX_INLINE_OMISSIONS} more in Details</div>
        )}
      </>}
    </div>}
    {setups.length > 0 && <label>{t('cam.setup')} <NativeSelect aria-label="CNC setup" value={Math.min(options.setup, setups.length - 1)} onChange={e => onOptions({ setup: Number(e.target.value), progress: 0 })}>
      {setups.map((s, i) => <option key={s.setup} value={i}>{s.setup} · {s.moves.length} moves</option>)}</NativeSelect></label>}
    <div className="flex flex-col gap-1.5" data-cam-playback-controls="true">
      <div className="flex items-center gap-1.5"><label className="flex flex-1 items-center gap-1.5 text-[12px]">{t('cam.progress')} <input className="flex-1 min-w-0" aria-label="CNC progress" type="range" min={0} max={count} step={0.05} value={Math.min(options.progress, count)} disabled={playbackBlocked}
        onChange={e => { stopPlayback(); progressRef.current = e.target.valueAsNumber; onOptions({ progress: e.target.valueAsNumber }); }} /></label>
        <Button variant="outline" size="xs" aria-label="CNC progress to the end" disabled={playbackBlocked} onClick={() => { stopPlayback(); const next = jumpCamPlayback(playbackState, 'end'); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>{t('cam.end')}</Button></div>
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        <Button type="button" variant="outline" size="xs" data-cam-jump-start="true" aria-label={t('cam.playback.start')} disabled={playbackBlocked || playbackSnapshot.atStart}
          onClick={() => { stopPlayback(); const next = jumpCamPlayback(playbackState, 'start'); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>|&lt;</Button>
        <Button type="button" variant="outline" size="xs" data-cam-step-prev="true" aria-label={t('cam.playback.prevStep')} disabled={playbackBlocked || playbackSnapshot.atStart}
          onClick={() => { stopPlayback(); const next = stepCamPlayback(playbackState, -1); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>-1</Button>
        <Button type="button" variant={playbackSnapshot.playing ? 'default' : 'outline'} size="xs" data-cam-play-toggle="true" aria-pressed={playbackSnapshot.playing} disabled={playbackBlocked}
          onClick={() => {
            if (playbackSnapshot.playing) {
              stopPlayback();
              return;
            }
            if (playbackSnapshot.atEnd) {
              const reset = jumpCamPlayback(playbackState, 'start');
              progressRef.current = reset.currentIndex;
              onOptions({ progress: reset.currentIndex });
            }
            playingRef.current = true;
            setPlaying(true);
          }}>{playbackSnapshot.playing ? t('cam.playback.pause') : t('cam.playback.play')}</Button>
        <Button type="button" variant="outline" size="xs" data-cam-step-next="true" aria-label={t('cam.playback.nextStep')} disabled={playbackBlocked || playbackSnapshot.atEnd}
          onClick={() => { stopPlayback(); const next = stepCamPlayback(playbackState, 1); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>+1</Button>
        <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground ml-1">
          <span className="shrink-0 whitespace-nowrap">{t('cam.playback.speed')}</span>
          <NativeSelect aria-label={t('cam.playback.speed')} value={speed} disabled={playbackBlocked}
            onChange={e => setSpeed(Number(e.target.value) as CamPlaybackSpeed)}>
            {CAM_PLAYBACK_SPEEDS.map(s => <option key={s} value={s}>{s}×</option>)}
          </NativeSelect>
        </label>
        <label className="flex items-center gap-1 text-[11px] text-muted-foreground ml-1 cursor-pointer select-none">
          <input type="checkbox" className="size-3 cursor-pointer" checked={loop} disabled={playbackBlocked}
            onChange={e => setLoop(e.target.checked)} />
          <span>{t('cam.playback.loop')}</span>
        </label>
      </div>
      {!reason && pkg && !hasValidStock && (
        <div
          className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
          data-cam-playback-blocked="no-stock"
        >
          {t('cam.playback.blockedNoStock')}
        </div>
      )}
      {d && hasValidStock && (
        <div
          className="flex flex-col gap-1 rounded border border-border/70 bg-background/50 px-2 py-1.5 text-[11.5px]"
          data-cam-removal-metrics="true"
          data-cam-removed-mm3={removedVolume.toFixed(1)}
          data-cam-remaining-pct={remainingPct.toFixed(1)}
        >
          <span className="font-mono text-[11px] text-foreground">
            {t('cam.removal.liveMetrics', {
              vol: removedVolume.toFixed(1),
              cutPct: cutPct.toFixed(1),
              remPct: remainingPct.toFixed(1),
            })}
          </span>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-amber-500/35" aria-hidden="true">
            <div
              className="h-full bg-cyan-400 transition-[width] duration-75"
              style={{ width: `${cutPct.toFixed(2)}%` }}
            />
          </div>
        </div>
      )}
      {telemetry && <CamPlaybackTelemetryBar telemetry={telemetry} />}
      {readout && (
        <div
          className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2 text-[11px]"
          data-cam-readout="true"
          data-cam-readout-block={`${readout.moveNumber}/${readout.totalMoves}`}
          data-cam-readout-kind={readout.moveKind}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">{t('cam.readout.title')}</span>
            <span className="font-mono text-[11px] text-primary" data-cam-readout-block-label="true">
              {t('cam.readout.blockValue', { current: readout.moveNumber, total: readout.totalMoves })} · {t(`cam.readout.kind.${readout.moveKind}`)}
            </span>
          </div>
          {readout.blockLabel && (
            <div
              className="truncate rounded border border-border/50 bg-background/80 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground"
              data-cam-readout-gcode="true"
            >
              {readout.blockLabel}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex flex-col gap-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1" data-cam-readout-position="true">
              <span className="text-[10px] text-muted-foreground">{t('cam.readout.position')}</span>
              <span className="font-mono text-[11px] text-foreground">X {formatCamCoord(readout.position.x)}</span>
              <span className="font-mono text-[11px] text-foreground">Y {formatCamCoord(readout.position.y)}</span>
              <span className="font-mono text-[11px] text-foreground">Z {formatCamCoord(readout.position.z)}</span>
            </div>
            <div className="flex flex-col gap-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1" data-cam-readout-dtg="true">
              <span className="text-[10px] text-muted-foreground">{t('cam.readout.dtg')}</span>
              <span className="font-mono text-[11px] text-foreground">ΔX {formatCamSignedDelta(readout.dtg.dx)}</span>
              <span className="font-mono text-[11px] text-foreground">ΔY {formatCamSignedDelta(readout.dtg.dy)}</span>
              <span className="font-mono text-[11px] text-foreground">ΔZ {formatCamSignedDelta(readout.dtg.dz)}</span>
              <span className="font-mono text-[10.5px] text-muted-foreground">DTG {formatCamCoord(readout.dtg.total)} mm</span>
            </div>
          </div>
          {readout.rotaryPose && (
            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1 font-mono text-[10.5px] text-foreground"
              data-cam-readout-rotary="true"
            >
              <span className="font-sans text-[10px] text-muted-foreground">{t('cam.readout.rotary')}</span>
              {readout.rotaryPose.a !== null && <span>A {formatCamCoord(readout.rotaryPose.a, 2)}°</span>}
              {readout.rotaryPose.b !== null && <span>B {formatCamCoord(readout.rotaryPose.b, 2)}°</span>}
              {readout.rotaryPose.c !== null && <span>C {formatCamCoord(readout.rotaryPose.c, 2)}°</span>}
              {readout.rotaryPose.i !== null && <span>I {formatCamCoord(readout.rotaryPose.i, 4)}</span>}
              {readout.rotaryPose.j !== null && <span>J {formatCamCoord(readout.rotaryPose.j, 4)}</span>}
              {readout.rotaryPose.k !== null && <span>K {formatCamCoord(readout.rotaryPose.k, 4)}</span>}
            </div>
          )}
          <div className="flex flex-col gap-1" data-cam-readout-modal="true">
            <span className="text-[10px] font-medium text-muted-foreground">{t('cam.readout.modal')}</span>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['motion', t('cam.readout.motion'), readout.modal.motionMode],
                ['plane', t('cam.readout.plane'), readout.modal.plane],
                ['distance', t('cam.readout.distance'), readout.modal.distanceMode],
                ['wcs', t('cam.readout.wcs'), readout.modal.wcs],
                ['lengthComp', t('cam.readout.lengthComp'), readout.modal.lengthComp],
                ['diameterComp', t('cam.readout.diameterComp'), readout.modal.diameterComp],
              ] as const).map(([key, label, val]) => (
                <div
                  key={key}
                  className="flex flex-col rounded border border-border/40 bg-background/40 px-1.5 py-0.5"
                  data-cam-readout-modal-field={key}
                >
                  <span className="text-[9.5px] text-muted-foreground">{label}</span>
                  <span className={val ? 'font-mono text-[11px] font-medium text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                    {val ?? t('cam.readout.undeclared')}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1" data-cam-readout-machine="true">
            <span className="text-[10px] font-medium text-muted-foreground">{t('cam.readout.machine')}</span>
            <div className="grid grid-cols-2 gap-1">
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="feed">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.feed')}</span>
                <span className={readout.machine.feedRate !== null ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {readout.machine.feedRate !== null ? `${+readout.machine.feedRate.toFixed(1)} mm/min` : t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="spindle">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.spindle')}</span>
                <span className={readout.machine.spindleRpm !== null ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {readout.machine.spindleRpm !== null ? `${Math.round(readout.machine.spindleRpm)} RPM` : t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="tool">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.tool')}</span>
                <span className={toolCode ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {toolCode ?? t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="offsets">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.offsets')}</span>
                <span className={offsetLabel ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {offsetLabel ?? t('cam.readout.none')}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    <label className="flex items-center gap-1.5 text-[12px]">{t('cam.grid')} <input aria-label="CNC grid pitch (mm)" type="number" min="0.05" step="0.1" value={options.cellPitch} style={{ width: 64 }}
      onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) onOptions({ cellPitch: n }); }} /> mm</label>
    <div className="flex flex-col gap-1.5">
      <label htmlFor="cam-set-tool-checkbox" className="flex items-center gap-2 cursor-pointer select-none text-[12px]">
        <input
          id="cam-set-tool-checkbox"
          data-cam-set-tool="true"
          type="checkbox"
          className="size-3.5 cursor-pointer accent-primary"
          aria-label="Set the CNC tool"
          checked={!!tool}
          onChange={e => setTool(e.target.checked ? { kind: pkg?.tool.kind ?? 'flat', diameter: pkg?.tool.diameter ?? 6 } : null)}
        />
        <span>{t('cam.setTool')}</span>
      </label>
      {tool && <div className="flex flex-wrap items-center gap-1.5 pl-5 text-[12px]" data-cam-tool-controls="true">
        <NativeSelect aria-label="CNC tool shape" value={tool.kind ?? 'flat'} onChange={e => setTool({ kind: e.target.value as ToolShape['kind'], cornerRadius: undefined })}>{KINDS.map(k => <option key={k} value={k}>{k}</option>)}</NativeSelect>
        <input aria-label="CNC tool diameter (mm)" type="number" min="0.1" step="0.5" value={tool.diameter ?? pkg?.tool.diameter ?? 6} style={{ width: 56 }}
          onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) setTool({ diameter: n }); }} /> Ø mm
        {tool.kind === 'bull' && <><input aria-label="CNC tool corner radius (mm)" type="number" min="0.05" step="0.25" value={tool.cornerRadius ?? (tool.diameter ?? 6) / 4} style={{ width: 56 }}
          onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) setTool({ cornerRadius: n }); }} /> r mm</>}
      </div>}
    </div>
    {d && <div role={d.removal.overcutCells ? 'alert' : undefined}>{d.removal.overcutCells
      ? `Overcut on computed paths: ${d.removal.overcutCells} cells, ${d.removal.overcutVolume.toFixed(1)} mm³ cut from the part (red)`
      : omissions.hasActiveOmissions
        ? 'No overcut on computed paths (skipped operations not machined; to the field\'s resolution)'
        : 'No overcut on computed paths (to the field\'s resolution)'}</div>}
    {d && (d.removal.buriedCells ?? 0) > 0 && (
      <div
        role="alert"
        data-cam-buried-warning="true"
        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
      >
        {t(d.removal.limitWarningKey ?? (d.removal.buriedCells === 1 ? 'cam.warn.buriedCellOne' : 'cam.warn.buriedCellsMany'), { count: d.removal.buriedCells ?? 0 })}
      </div>
    )}
    {/* (G12c: compact — the colours as chips; the tool, the removal's terms and the limits behind Details.) */}
    <div className="legend-chips"><span className="legend-chip"><i style={{ background: '#e0a030' }} />{t('cam.legend.stockLeft')}</span><span className="legend-chip"><i style={{ background: '#22c7e0' }} />{t('cam.legend.machined')}</span><span className="legend-chip"><i style={{ background: '#f02120' }} />{t('cam.legend.overcut')}</span><span className="legend-chip"><i style={{ background: '#9aa0a8' }} />{t('cam.legend.part')}</span></div>
    <details className="panel-details"><summary>{t('cam.details')}</summary>
    {pkg && <div>Tool {pkg.tool.kind} Ø{+pkg.tool.diameter.toFixed(3)} · corner {+pkg.tool.cornerRadius.toFixed(3)} · flute {+pkg.tool.fluteLength.toFixed(3)} · shank Ø{+pkg.tool.shankDiameter.toFixed(3)} ({pkg.tool.basis.shape === 'given' ? 'given' : 'estimated'}; shank shown as one diameter, estimated; no holder)</div>}
    {d && <div>Removed {d.removal.removedVolume.toFixed(1)} mm³ (grid estimate) · grid {d.removal.nx} × {d.removal.ny} at {mm(d.removal.cellPitch)} · samples every {mm(d.removal.sampleSpacing)} · ±{mm(d.removal.lateralUncertainty)} across
      {'kind' in pkg!.stock && <> · stock {pkg!.stock.kind}</>} · safe Z {mm(d.setup.safeZ.value, 2)} (estimated)</div>}
    {omissions.allRefusals.length > 0 && <div className="cam-details-list" data-cam-refusals-detail>
      <div>Refused operations ({omissions.allRefusals.length})</div>
      <ul>{omissions.allRefusals.map((r, i) => <li key={`${r.setup}:${r.feature}:${r.code}:${i}`}>{formatCamRefusal(r)}</li>)}</ul>
    </div>}
    {omissions.skipped.length > 0 && <div className="cam-details-list" data-cam-skipped-detail>
      <div>Features not machined ({omissions.skipped.length})</div>
      <ul>{omissions.skipped.map((s, i) => <li key={`${s.feature}:${i}`}>{s.feature}: {s.why}</li>)}</ul>
    </div>}
    {d && (d.removal.buriedCells ?? 0) > 0 && <div className="cam-details-list" data-cam-limit-detail><div>{t('cam.detail.displayLimit')}</div><div>{t(d.removal.limitWarningKey ?? (d.removal.buriedCells === 1 ? 'cam.warn.buriedCellOne' : 'cam.warn.buriedCellsMany'), { count: d.removal.buriedCells ?? 0 })}</div></div>}
    {omissions.setupNotes.length > 0 && <div className="cam-details-list" data-cam-notes-detail>
      <div>Setup notes ({omissions.setupNotes.length})</div>
      <ul>{omissions.setupNotes.map((note, i) => <li key={i}>{note}</li>)}</ul>
    </div>}
    <div className="muted" style={{ fontSize: 11 }}>Cells cut where the tool reaches them whole; overcut flagged &gt;0.01 mm below the part. Paths: rapid blue, feed green, plunge red, ramp yellow, retract violet (done bright). Tool mesh {CAM_TOOL_SECTORS} sectors, {CAM_TOOL_NOSE_RINGS} nose rings. One setup at a time from the whole stock; no undercuts, holder collision, speeds, or feeds.</div>
    </details>
  </div>;
}
