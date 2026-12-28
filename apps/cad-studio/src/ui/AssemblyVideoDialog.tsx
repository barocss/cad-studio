import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssemblyMotionMode } from '@barocss/cad-model/assembly';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SliderField } from '@/components/ui/fields';
import { StatusBanner } from '@/components/ui/panel';
import { CONTROL, FIELD } from './panelStyles';
import type { StudioTranslateFn } from '../i18n/StudioLocaleContext';
import {
  ASSEMBLY_VIDEO_DEFAULTS,
  ASSEMBLY_VIDEO_DURATION_BOUNDS,
  ASSEMBLY_VIDEO_FPS_OPTIONS,
  buildAssemblyVideoPlan,
  cameraPoseToRenderCamera,
  computeAssemblyVideoFrameCount,
  exportAssemblyVideo,
  sampleAssemblyVideoFrame,
  type AssemblyVideoBodySource,
  type AssemblyVideoFrame,
} from '../viewport/assemblyVideo';
import type { RenderCamera } from '@barocss/cad-model/doc';

export interface AssemblyVideoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bodies: readonly AssemblyVideoBodySource[];
  fovYRad: number;
  videoFileName: string;
  canRecord: boolean;
  onPreviewFrame: (frame: AssemblyVideoFrame, camera: RenderCamera) => void;
  onResetPreview: () => void;
  onRecordVideo: (
    count: number,
    fps: number,
    drawFrame: (frameIndex: number) => void,
    postDraw?: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, frameIndex: number) => void,
  ) => Promise<Blob>;
  onDownloadBlob?: (blob: Blob, filename: string) => void;
  t: StudioTranslateFn;
}

export function AssemblyVideoDialog(props: AssemblyVideoDialogProps) {
  const {
    open,
    onOpenChange,
    bodies,
    fovYRad,
    videoFileName,
    canRecord,
    onPreviewFrame,
    onResetPreview,
    onRecordVideo,
    onDownloadBlob,
    t,
  } = props;

  const [durationSec, setDurationSec] = useState<number>(ASSEMBLY_VIDEO_DEFAULTS.durationSec);
  const [fps, setFps] = useState<number>(ASSEMBLY_VIDEO_DEFAULTS.fps);
  const [motionMode, setMotionMode] = useState<AssemblyMotionMode>(ASSEMBLY_VIDEO_DEFAULTS.motionMode);
  const [previewT, setPreviewT] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const plan = useMemo(
    () => buildAssemblyVideoPlan(bodies, { sequence: { motionMode } }),
    [bodies, motionMode],
  );
  const totalFrames = useMemo(
    () => computeAssemblyVideoFrameCount(durationSec, fps),
    [durationSec, fps],
  );

  // Stop playback & reset error/progress whenever the dialog closes.
  useEffect(() => {
    if (!open) {
      setPlaying(false);
      abortRef.current?.abort();
      abortRef.current = null;
      setExporting(false);
      setProgress(0);
      setError(null);
      setStatusMessage(null);
    }
  }, [open]);

  // Apply preview frame while scrubbing or playing.
  useEffect(() => {
    if (!open || !plan || exporting) return;
    const frame = sampleAssemblyVideoFrame(plan.sequence, previewT);
    onPreviewFrame(frame, cameraPoseToRenderCamera(frame.camera, fovYRad));
  }, [exporting, fovYRad, onPreviewFrame, open, plan, previewT]);

  // Preview playback rAF loop.
  useEffect(() => {
    if (!open || !playing || !plan || exporting) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      setPreviewT(prev => {
        const next = prev + dt / Math.max(1, durationSec);
        return next >= 1 ? 0 : next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [durationSec, exporting, open, plan, playing]);

  const handleClose = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPlaying(false);
    setExporting(false);
    onResetPreview();
    onOpenChange(false);
  };

  const handleExport = async () => {
    if (!plan || !canRecord || exporting) return;
    setPlaying(false);
    setError(null);
    setStatusMessage(null);
    setProgress(0);
    setExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const blob = await exportAssemblyVideo({
        durationSec,
        fps,
        sequence: plan.sequence,
        fovYRad,
        recordFrameLoop: onRecordVideo,
        onApplyFrame: onPreviewFrame,
        onProgress: value => setProgress(value),
        signal: controller.signal,
      });
      if (onDownloadBlob) {
        onDownloadBlob(blob, videoFileName);
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = videoFileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setStatusMessage(t('assemblyVideo.exported', { name: videoFileName }));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMessage(t('assemblyVideo.cancelled'));
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setExporting(false);
      onResetPreview();
    }
  };

  const empty = !plan;

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) handleClose(); else onOpenChange(true); }}>
      <DialogContent className="max-w-md" data-assembly-video-dialog="true">
        <div className="flex flex-col gap-1.5">
          <DialogTitle>{t('assemblyVideo.title')}</DialogTitle>
          <DialogDescription>{t('assemblyVideo.description')}</DialogDescription>
        </div>

        {empty ? (
          <StatusBanner tone="warn" data-assembly-video-empty="true">
            {t('assemblyVideo.emptyState')}
          </StatusBanner>
        ) : (
          <div className="flex flex-col gap-3">
            {!canRecord && (
              <StatusBanner tone="warn" data-assembly-video-unsupported="true">
                {t('assemblyVideo.unsupportedEncoder')}
              </StatusBanner>
            )}

            <SliderField
              label={t('assemblyVideo.duration')}
              value={durationSec}
              onValueChange={setDurationSec}
              min={ASSEMBLY_VIDEO_DURATION_BOUNDS.min}
              max={ASSEMBLY_VIDEO_DURATION_BOUNDS.max}
              step={1}
              unit="s"
            />

            <label className={FIELD}>
              <span>{t('assemblyVideo.fps')}</span>
              <Select value={String(fps)} onValueChange={v => setFps(Number(v))}>
                <SelectTrigger className={CONTROL} aria-label={t('assemblyVideo.fps')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ASSEMBLY_VIDEO_FPS_OPTIONS.map(option => (
                    <SelectItem key={option} value={String(option)}>
                      {option} fps
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className={FIELD}>
              <span>{t('assemblyVideo.motionMode')}</span>
              <Select value={motionMode} onValueChange={v => setMotionMode(v as AssemblyMotionMode)}>
                <SelectTrigger className={CONTROL} aria-label={t('assemblyVideo.motionMode')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linear-insert">{t('assemblyVideo.motionLinearInsert')}</SelectItem>
                  <SelectItem value="arc">{t('assemblyVideo.motionArc')}</SelectItem>
                </SelectContent>
              </Select>
            </label>

            <SliderField
              label={t('assemblyVideo.preview')}
              value={Math.round(previewT * 100)}
              onValueChange={(v: number) => { setPlaying(false); setPreviewT(Math.min(1, Math.max(0, v / 100))); }}
              min={0}
              max={100}
              step={1}
              unit="%"
            />

            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{t('assemblyVideo.summary', { parts: plan.bodyCount, frames: totalFrames })}</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={exporting}
                onClick={() => setPlaying(prev => !prev)}
              >
                {playing ? t('assemblyVideo.pausePreview') : t('assemblyVideo.playPreview')}
              </Button>
            </div>

            {exporting && (
              <div className="flex flex-col gap-1" role="status" data-assembly-video-progress="true">
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-[width] duration-150"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('assemblyVideo.exporting', { percent: Math.round(progress * 100) })}
                </span>
              </div>
            )}

            {statusMessage && <StatusBanner tone="ok">{statusMessage}</StatusBanner>}
            {error && <StatusBanner tone="danger" role="alert">{error}</StatusBanner>}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={handleClose}>
            {t('assemblyVideo.cancel')}
          </Button>
          <Button
            type="button"
            disabled={empty || !canRecord || exporting}
            onClick={() => { void handleExport(); }}
            data-assembly-video-export="true"
          >
            {exporting ? t('assemblyVideo.exportingButton') : t('assemblyVideo.export')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
