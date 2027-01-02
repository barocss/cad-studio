import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { captureTracePng } from '../ui/renderPanelPresets';
import type { ViewportHandle } from '../viewport/view/viewportTypes';
import type { RenderPathTraceSession } from '../viewport/viewportSceneShared';
import { extractBodyErrorInfo } from '../viewport/unifiedMaterialSchema';

export interface BuildPathTraceOverlayProps {
  readonly viewportRef?: RefObject<ViewportHandle | null>;
  readonly fileName?: string;
  readonly onClose: () => void;
  readonly onNotify?: (title: string, hint: string) => void;
}

const MAX_DISPLAY_WIDTH = 960;
const TRACE_BOUNCES = 6;

/**
 * Progressive WebGPU hardware path-tracing preview overlay inside 3D Build View tab.
 * Enables true physical dielectric refraction (ior/transmission), Fresnel TIR, and soft GI shadows
 * without mutating the document or undo stack.
 */
export function BuildPathTraceOverlay({
  viewportRef,
  fileName = 'barocad',
  onClose,
  onNotify,
}: BuildPathTraceOverlayProps) {
  const t = useStudioT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<RenderPathTraceSession | null>(null);
  const epochRef = useRef(0);
  const lastPreviewMsRef = useRef(0);
  const captureInFlightRef = useRef<RenderPathTraceSession | null>(null);
  const queuedCaptureRef = useRef<RenderPathTraceSession | null>(null);

  const [samples, setSamples] = useState(0);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorState, setErrorState] = useState<{
    readonly bodyId: string | null;
    readonly code: string | null;
    readonly reason: string;
  } | null>(null);

  const reportError = useCallback((err: unknown) => {
    const info = extractBodyErrorInfo(err);
    const reason = info.reason.trim().length > 0 ? info.reason : t('buildMode.pathTrace.unavailable');
    setErrorState({ bodyId: info.bodyId, code: info.code, reason });
  }, [t]);

  const disposeSession = useCallback(() => {
    epochRef.current += 1;
    const active = sessionRef.current;
    sessionRef.current = null;
    captureInFlightRef.current = null;
    queuedCaptureRef.current = null;
    if (active) {
      active.stop();
      active.dispose();
    }
  }, []);

  const drawFrame = useCallback(async (session: RenderPathTraceSession, epoch: number) => {
    if (captureInFlightRef.current === session) {
      queuedCaptureRef.current = session;
      return;
    }
    captureInFlightRef.current = session;
    try {
      const frame = await session.capture(true);
      if (epochRef.current !== epoch || sessionRef.current !== session || !canvasRef.current) return;
      const el = canvasRef.current;
      el.width = frame.width;
      el.height = frame.height;
      const ctx = el.getContext('2d');
      if (ctx) {
        ctx.putImageData(
          new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height),
          0,
          0,
        );
      }
      el.dataset.samples = String(frame.samples);
    } catch (err) {
      if (epochRef.current === epoch && sessionRef.current === session) {
        reportError(err);
      }
    } finally {
      if (captureInFlightRef.current === session) captureInFlightRef.current = null;
      if (queuedCaptureRef.current === session) {
        queuedCaptureRef.current = null;
        if (epochRef.current === epoch && sessionRef.current === session) {
          void drawFrame(session, epoch);
        }
      }
    }
  }, [reportError]);

  const startSession = useCallback(async () => {
    disposeSession();
    const epoch = epochRef.current;
    setSamples(0);
    setErrorState(null);
    setBusy(true);
    setRunning(false);
    const handle = viewportRef?.current;
    if (!handle?.createRenderPathTrace) {
      setBusy(false);
      setErrorState({ bodyId: null, code: null, reason: t('buildMode.pathTrace.unavailable') });
      return;
    }
    try {
      const session = await handle.createRenderPathTrace({
        allowOutsideRenderWorkspace: true,
        temporalReprojection: true,
        width: MAX_DISPLAY_WIDTH,
        bounces: TRACE_BOUNCES,
      });
      if (epochRef.current !== epoch) {
        session.stop();
        session.dispose();
        return;
      }
      sessionRef.current = session;
      setBusy(false);
      setRunning(true);
      lastPreviewMsRef.current = 0;
      await session.start(count => {
        if (epochRef.current !== epoch || sessionRef.current !== session) return;
        setSamples(count);
        const now = performance.now();
        if (now - lastPreviewMsRef.current > 450 || count === 1) {
          lastPreviewMsRef.current = now;
          void drawFrame(session, epoch);
        }
      });
      if (epochRef.current === epoch && sessionRef.current === session) {
        setRunning(false);
        setSamples(session.samples);
        if (session.samples > 0) void drawFrame(session, epoch);
      }
    } catch (err) {
      if (epochRef.current === epoch) {
        setBusy(false);
        setRunning(false);
        reportError(err);
      }
    }
  }, [disposeSession, drawFrame, reportError, t, viewportRef]);

  useEffect(() => {
    void startSession();
    return () => {
      disposeSession();
    };
  }, [disposeSession, startSession]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.code === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleStop = () => {
    sessionRef.current?.stop();
    setRunning(false);
  };

  const handleSavePng = async () => {
    const session = sessionRef.current;
    if (!session || session.samples <= 0 || saving) return;
    setSaving(true);
    try {
      const captured = await captureTracePng(session, true);
      const url = URL.createObjectURL(captured.blob);
      const link = document.createElement('a');
      const base = (fileName || 'barocad').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'barocad';
      link.href = url;
      link.download = `${base}-pathtrace-${captured.samples}spp.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify?.(
        t('buildMode.pathTrace.savedTitle'),
        t('buildMode.pathTrace.savedHint', { samples: captured.samples }),
      );
    } catch (err) {
      reportError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#090d14]"
      data-build-pathtrace-overlay="true"
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full object-contain"
        data-build-pathtrace-canvas="true"
      />

      {/* Top status & action bar */}
      <div className="pointer-events-auto absolute left-1/2 top-16 flex -translate-x-1/2 flex-nowrap items-center gap-2 rounded-full border border-primary/40 bg-[#131926]/92 px-3 py-1.5 text-[12px] text-[#e2e8f0] shadow-2xl backdrop-blur-md">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#7db4ff]">
          <Icon name="light_mode" small className="size-[18px]" />
          <span>{t('buildMode.pathTrace.title')}</span>
        </span>

        <span
          className="rounded-md border border-[#2a3142] bg-[#0f141e] px-2 py-0.5 font-mono text-[12px] text-[#cbd5e1]"
          data-build-pathtrace-samples={samples}
        >
          {busy
            ? t('buildMode.pathTrace.starting')
            : errorState
              ? t('buildMode.pathTrace.errorBadge')
              : running
                ? t('buildMode.pathTrace.sampling', { samples })
                : t('buildMode.pathTrace.done', { samples })}
        </span>

        {running && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleStop}
            className="h-7 border-[#2a3142] bg-[#1b202d] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:text-white"
            data-build-pathtrace-stop="true"
          >
            {t('buildMode.pathTrace.stop')}
          </Button>
        )}

        {!running && !busy && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void startSession()}
            className="h-7 border-[#2a3142] bg-[#1b202d] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:text-white"
            data-build-pathtrace-restart="true"
          >
            {t('buildMode.pathTrace.restart')}
          </Button>
        )}

        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={samples <= 0 || saving}
          onClick={() => void handleSavePng()}
          className="h-7 gap-1 border-primary/50 bg-primary/15 px-2.5 text-[12px] font-medium text-[#7db4ff] hover:bg-primary/25 disabled:opacity-40"
          data-build-pathtrace-save="true"
        >
          <Icon name="download" small className="size-[18px]" />
          <span>{t('buildMode.pathTrace.savePng')}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onClose}
          aria-label={t('buildMode.pathTrace.close')}
          className="h-7 w-7 p-0 text-[#94a3b8] hover:bg-[#1e2638] hover:text-white"
          data-build-pathtrace-close="true"
        >
          <Icon name="close" small className="size-[18px]" />
        </Button>
      </div>

      {errorState && (
        <div
          role="alert"
          className="pointer-events-auto absolute bottom-20 max-w-md rounded-xl border border-amber-500/45 bg-[#1b1610]/95 px-4 py-3 text-center text-[12.5px] leading-snug text-amber-100 shadow-2xl"
          data-build-pathtrace-error="true"
          data-build-pathtrace-error-body={errorState.bodyId ?? undefined}
          data-build-pathtrace-error-code={errorState.code ?? undefined}
        >
          {errorState.bodyId && (
            <div className="mb-1 flex items-center justify-center gap-1.5 font-mono text-[12px] font-semibold text-amber-300">
              <span>{errorState.bodyId}</span>
              {errorState.code && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-200">
                  {errorState.code}
                </span>
              )}
            </div>
          )}
          <div>{errorState.reason}</div>
        </div>
      )}
    </div>
  );
}
