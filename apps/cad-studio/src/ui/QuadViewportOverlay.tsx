import { memo, useCallback, useMemo } from 'react';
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

export interface QuadViewportOverlayProps {
  state: QuadViewportState;
  geometryBufferCount: number;
  viewBackend: string | null;
  onChangeState: (next: QuadViewportState) => void;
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
}: QuadViewportOverlayProps) {
  const visiblePanes = useMemo(() => getVisiblePanes(state), [state]);
  const gpuPool = useMemo(
    () =>
      describeSharedGpuPool(
        state,
        geometryBufferCount,
        viewBackend === 'webgpu' ? 'webgpu-shared-device-0' : 'shared-fallback-device-0',
      ),
    [geometryBufferCount, state, viewBackend],
  );

  const handleModeChange = useCallback(
    (mode: QuadLayoutMode) => {
      onChangeState(setQuadLayoutMode(state, mode));
    },
    [onChangeState, state],
  );

  const handlePanePointerMove = useCallback(
    (pane: QuadViewportPane, event: React.PointerEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = (event.clientX - rect.left) / rect.width;
      const v = (event.clientY - rect.top) / rect.height;
      onChangeState(updateCrosshairFromPane(state, pane.id, u, v, 1));
    },
    [onChangeState, state],
  );

  const handlePaneClick = useCallback(
    (pane: QuadViewportPane, event: React.MouseEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const u = (event.clientX - rect.left) / rect.width;
      const v = (event.clientY - rect.top) / rect.height;
      onChangeState(pickSplinePointFromPane(state, pane.id, u, v, 1));
    },
    [onChangeState, state],
  );

  const isSplit = state.mode !== '1-up';

  return (
    <>
      <div
        className="pointer-events-auto fixed top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--line-soft)] bg-[var(--studio-surface)]/92 px-2 py-1 text-[11px] shadow-md backdrop-blur-md"
        data-quad-viewport-toolbar
        role="toolbar"
        aria-label="Synchronized viewport split layout"
      >
        {(['1-up', '2-up', '4-up'] as const).map((mode) => (
          <Button
            key={mode}
            size="xs"
            variant={state.mode === mode ? 'secondary' : 'ghost'}
            className="h-5 rounded-full px-2 text-[10px]"
            aria-pressed={state.mode === mode}
            onClick={() => handleModeChange(mode)}
          >
            {mode === '1-up' ? '1-Up' : mode === '2-up' ? '2-Up' : '4-Up Quad'}
          </Button>
        ))}

        {isSplit && (
          <>
            <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
              Shared GPU · {gpuPool.drawPassesPerFrame} passes · 0 dup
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
            'pointer-events-none fixed inset-14 z-10 grid gap-1.5 ' +
            (state.mode === '4-up' ? 'grid-cols-2 grid-rows-2' : 'grid-cols-2 grid-rows-1')
          }
          data-quad-viewport-grid={state.mode}
          aria-label="Synchronized multi-viewport panes"
        >
          {visiblePanes.map((pane) => {
            const hairline = projectWorldPointToPane(state.crosshairWorld, pane);
            const hx = hairline.u * 100;
            const hy = hairline.v * 100;
            const splinePolyline = state.pickedSplinePoints
              .map((pt) => {
                const proj = projectWorldPointToPane(pt, pane);
                return `${(proj.u * 100).toFixed(2)},${(proj.v * 100).toFixed(2)}`;
              })
              .join(' ');
            const isActive = state.activePaneId === pane.id;

            return (
              <section
                key={pane.id}
                className={
                  'pointer-events-auto relative flex flex-col overflow-hidden rounded-lg border bg-[var(--studio-surface)]/25 backdrop-blur-[1px] ' +
                  (isActive ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40' : 'border-[var(--line-soft)]')
                }
                aria-label={`${pane.label} viewport pane`}
              >
                <div className="flex items-center justify-between gap-1 border-b border-[var(--line-soft)] bg-[var(--studio-surface)]/85 px-2 py-1 text-[10px]">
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
                      onClick={() => onChangeState(setPaneProjection(state, pane.id, nextProjection(pane.projection)))}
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

                <div className="relative flex-1">
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="h-full w-full cursor-crosshair"
                    onPointerMove={(e) => handlePanePointerMove(pane, e)}
                    onClick={(e) => handlePaneClick(pane, e)}
                  >
                    {state.showHairlines && (
                      <>
                        <line x1={hx} y1={0} x2={hx} y2={100} stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.35" strokeDasharray="1.5 1.5" />
                        <line x1={0} y1={hy} x2={100} y2={hy} stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.35" strokeDasharray="1.5 1.5" />
                        <circle cx={hx} cy={hy} r="1.1" fill="currentColor" fillOpacity="0.85" />
                      </>
                    )}
                    {state.pickedSplinePoints.length > 1 && (
                      <polyline
                        points={splinePolyline}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="0.65"
                      />
                    )}
                    {state.pickedSplinePoints.map((pt, idx) => {
                      const proj = projectWorldPointToPane(pt, pane);
                      return (
                        <circle
                          key={`${pane.id}-pt-${idx}`}
                          cx={proj.u * 100}
                          cy={proj.v * 100}
                          r="1.35"
                          fill="currentColor"
                        />
                      );
                    })}
                  </svg>
                  <div className="pointer-events-none absolute right-2 bottom-1.5 rounded bg-[var(--studio-surface)]/80 px-1.5 py-0.5 font-mono text-[9px] text-[var(--muted)]">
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
