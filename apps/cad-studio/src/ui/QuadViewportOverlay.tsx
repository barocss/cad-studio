import { memo, useCallback, useMemo, useRef } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  clearPickedSplinePoints,
  describeSharedGpuPool,
  getVisiblePanes,
  pickSplinePointFromPane,
  projectWorldPointToPane,
  setPaneProjection,
  setQuadLayoutMode,
  updateCrosshairFromPane,
  type QuadLayoutMode,
  type QuadViewportPane,
  type QuadViewportState,
  type ViewportPaneProjection,
} from '../viewport/quadViewportLayout';

export interface PaneCameraGesture {
  readonly kind: 'orbit' | 'pan' | 'zoom';
  readonly dx: number;
  readonly dy: number;
  readonly height: number;
  readonly factor?: number;
  readonly ndcX?: number;
  readonly ndcY?: number;
}

export interface QuadViewportOverlayProps {
  state: QuadViewportState;
  geometryBufferCount: number;
  viewBackend: string | null;
  onChangeState: (next: QuadViewportState) => void;
  onRegisterPaneCanvas?: (paneId: string, canvas: HTMLCanvasElement | null) => void;
  onPaneCameraGesture?: (paneId: string, gesture: PaneCameraGesture) => void;
  onResetPaneCamera?: (paneId: string) => void;
  projectWorldInPane?: (
    paneId: string,
    worldPt: readonly [number, number, number],
    width: number,
    height: number,
  ) => readonly [number, number] | null;
}

const PROJECTION_CYCLE: readonly ViewportPaneProjection[] = [
  'top',
  'front',
  'right',
  'perspective',
  'left',
  'back',
  'bottom',
];

function nextProjection(current: ViewportPaneProjection): ViewportPaneProjection {
  const idx = PROJECTION_CYCLE.indexOf(current);
  return PROJECTION_CYCLE[(idx + 1) % PROJECTION_CYCLE.length];
}

export const QuadViewportOverlay = memo(function QuadViewportOverlay({
  state,
  geometryBufferCount,
  viewBackend,
  onChangeState,
  onRegisterPaneCanvas,
  onPaneCameraGesture,
  onResetPaneCamera,
  projectWorldInPane,
}: QuadViewportOverlayProps) {
  const t = useStudioT();
  const visiblePanes = useMemo(() => getVisiblePanes(state), [state]);
  const webgpuReady = viewBackend === 'webgpu';
  const gpuPool = useMemo(
    () =>
      describeSharedGpuPool(
        state,
        geometryBufferCount,
        webgpuReady ? 'webgpu-shared-device-0' : 'shared-fallback-device-0',
      ),
    [geometryBufferCount, state, webgpuReady],
  );

  const dragRef = useRef<{
    paneId: string;
    mode: 'orbit' | 'pan';
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const handleModeChange = useCallback(
    (mode: QuadLayoutMode) => {
      if (mode !== '1-up' && !webgpuReady) return;
      onChangeState(setQuadLayoutMode(state, mode));
    },
    [onChangeState, state, webgpuReady],
  );

  const handlePanePointerDown = useCallback(
    (pane: QuadViewportPane, event: React.PointerEvent<HTMLDivElement>) => {
      if (state.activePaneId !== pane.id) {
        onChangeState({ ...state, activePaneId: pane.id });
      }
      if (event.button === 1 || (event.button === 0 && event.shiftKey)) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = {
          paneId: pane.id,
          mode: 'pan',
          lastX: event.clientX,
          lastY: event.clientY,
          moved: false,
        };
        return;
      }
      if (event.button === 2 || (event.button === 0 && !pane.ortho)) {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = {
          paneId: pane.id,
          mode: 'orbit',
          lastX: event.clientX,
          lastY: event.clientY,
          moved: false,
        };
      }
    },
    [onChangeState, state],
  );

  const handlePanePointerMove = useCallback(
    (pane: QuadViewportPane, event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (drag && drag.paneId === pane.id) {
        const dx = event.clientX - drag.lastX;
        const dy = event.clientY - drag.lastY;
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
          drag.moved = true;
          onPaneCameraGesture?.(pane.id, {
            kind: drag.mode,
            dx,
            dy,
            height: rect.height,
          });
        }
        return;
      }

      const u = (event.clientX - rect.left) / rect.width;
      const v = (event.clientY - rect.top) / rect.height;
      onChangeState(updateCrosshairFromPane(state, pane.id, u, v, 1));
    },
    [onChangeState, onPaneCameraGesture, state],
  );

  const handlePanePointerUp = useCallback(
    (pane: QuadViewportPane, event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (drag && drag.paneId === pane.id) {
        dragRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (drag.moved) return;
      }
      if (event.button !== 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = (event.clientX - rect.left) / rect.width;
      const v = (event.clientY - rect.top) / rect.height;
      onChangeState(pickSplinePointFromPane(state, pane.id, u, v, 1));
    },
    [onChangeState, state],
  );

  const handlePaneWheel = useCallback(
    (pane: QuadViewportPane, event: React.WheelEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
      const factor = Math.exp(Math.sign(event.deltaY) * Math.min(0.25, Math.abs(event.deltaY) * 0.0018));
      onPaneCameraGesture?.(pane.id, {
        kind: 'zoom',
        dx: 0,
        dy: 0,
        height: rect.height,
        factor,
        ndcX,
        ndcY,
      });
    },
    [onPaneCameraGesture],
  );

  const isSplit = state.mode !== '1-up' && webgpuReady;

  return (
    <>
      <div
        className="quad-viewport-toolbar pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--line-soft)] bg-[var(--studio-surface)]/92 px-2 py-1 text-[11px] shadow-md backdrop-blur-md"
        data-quad-viewport-toolbar
        data-quad-mode={state.mode}
        role="toolbar"
        aria-label="Synchronized viewport split layout"
      >
        {(['1-up', '2-up', '4-up'] as const).map((mode) => {
          const disabled = mode !== '1-up' && !webgpuReady;
          return (
            <Button
              key={mode}
              size="xs"
              variant={state.mode === mode ? 'secondary' : 'ghost'}
              className="h-5 rounded-full px-2 text-[10px]"
              aria-pressed={state.mode === mode}
              disabled={disabled}
              title={
                disabled
                  ? t('viewport.layout.requiresWebgpu')
                  : undefined
              }
              onClick={() => handleModeChange(mode)}
            >
              {mode === '1-up' ? t('viewport.layout.oneUp') : mode === '2-up' ? t('viewport.layout.twoUp') : t('viewport.layout.fourUp')}
            </Button>
          );
        })}

        {isSplit && (
          <>
            <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
              WebGPU Shared · {gpuPool.drawPassesPerFrame} cams · 0 dup
            </Badge>
            <Button
              size="xs"
              variant={state.showHairlines ? 'secondary' : 'ghost'}
              className="h-5 rounded-full px-2 text-[10px]"
              aria-pressed={state.showHairlines}
              onClick={() => onChangeState({ ...state, showHairlines: !state.showHairlines })}
            >
              Guides
            </Button>
            {state.pickedSplinePoints.length > 0 && (
              <Button
                size="xs"
                variant="outline"
                className="h-5 rounded-full px-2 text-[10px]"
                onClick={() => onChangeState(clearPickedSplinePoints(state))}
              >
                Clear Spline ({state.pickedSplinePoints.length})
              </Button>
            )}
          </>
        )}
      </div>

      {isSplit && (
        <div
          className={
            'quad-viewport-grid pointer-events-auto grid gap-1.5 ' +
            (state.mode === '4-up' ? 'grid-cols-2 grid-rows-2' : 'grid-cols-2 grid-rows-1')
          }
          data-quad-viewport-grid={state.mode}
          data-quad-real-webgpu="true"
          aria-label="Synchronized multi-viewport panes"
        >
          {visiblePanes.map((pane) => {
            const hairline = projectWorldPointToPane(state.crosshairWorld, pane);
            const projectedCross = projectWorldInPane?.(pane.id, state.crosshairWorld, 100, 100) ?? null;
            const hx = projectedCross ? Math.max(0, Math.min(100, projectedCross[0])) : hairline.u * 100;
            const hy = projectedCross ? Math.max(0, Math.min(100, projectedCross[1])) : hairline.v * 100;
            const splinePoints = state.pickedSplinePoints.map((pt) => {
              const p = projectWorldInPane?.(pane.id, pt, 100, 100);
              if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) return p;
              const fallback = projectWorldPointToPane(pt, pane);
              return [fallback.u * 100, fallback.v * 100] as const;
            });
            const splinePolyline = splinePoints
              .map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`)
              .join(' ');
            const isActive = state.activePaneId === pane.id;

            return (
              <section
                key={pane.id}
                data-quad-pane={pane.id}
                data-quad-projection={pane.projection}
                className={
                  'pointer-events-auto relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-[var(--bg)] ' +
                  (isActive ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40' : 'border-[var(--line-soft)]')
                }
                aria-label={`${pane.label} viewport pane`}
              >
                <div className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--line-soft)] bg-[var(--studio-surface)]/92 px-2 py-1 text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[var(--fg)]">{pane.label}</span>
                    <span className="font-mono text-[var(--muted)]">
                      {pane.ortho ? 'Ortho' : 'Persp'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-5 px-1.5 text-[10px]"
                      onClick={() => {
                        onChangeState(setPaneProjection(state, pane.id, nextProjection(pane.projection)));
                        onResetPaneCamera?.(pane.id);
                      }}
                    >
                      Cycle View
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-5 px-1.5 text-[10px]"
                      onClick={() => onChangeState({ ...state, activePaneId: pane.id, mode: '1-up' })}
                    >
                      Max
                    </Button>
                  </div>
                </div>

                <div
                  className="relative min-h-0 flex-1 select-none"
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => handlePanePointerDown(pane, e)}
                  onPointerMove={(e) => handlePanePointerMove(pane, e)}
                  onPointerUp={(e) => handlePanePointerUp(pane, e)}
                  onWheel={(e) => handlePaneWheel(pane, e)}
                >
                  <canvas
                    ref={(el) => onRegisterPaneCanvas?.(pane.id, el)}
                    data-quad-pane-canvas={pane.id}
                    className="block h-full w-full"
                    aria-label={`${pane.label} 3D WebGPU view`}
                  />
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                    aria-hidden="true"
                  >
                    {state.showHairlines && (
                      <>
                        <line x1={hx} y1={0} x2={hx} y2={100} stroke="var(--accent, #38bdf8)" strokeOpacity="0.45" strokeWidth="0.3" strokeDasharray="1.5 1.5" />
                        <line x1={0} y1={hy} x2={100} y2={hy} stroke="var(--accent, #38bdf8)" strokeOpacity="0.45" strokeWidth="0.3" strokeDasharray="1.5 1.5" />
                        <circle cx={hx} cy={hy} r="1.0" fill="var(--accent, #38bdf8)" fillOpacity="0.85" />
                      </>
                    )}
                    {splinePoints.length > 1 && (
                      <polyline
                        points={splinePolyline}
                        fill="none"
                        stroke="var(--accent, #38bdf8)"
                        strokeWidth="0.6"
                      />
                    )}
                    {splinePoints.map(([px, py], idx) => (
                      <circle
                        key={`${pane.id}-pt-${idx}`}
                        cx={px}
                        cy={py}
                        r="1.25"
                        fill="var(--accent, #38bdf8)"
                      />
                    ))}
                  </svg>
                  <div className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-[var(--studio-surface)]/85 px-1.5 py-0.5 font-mono text-[9px] text-[var(--muted)]">
                    {hairline.horizontalAxisLabel}/{hairline.verticalAxisLabel} · ({state.crosshairWorld.join(', ')}) mm
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
});
