import type { ReactNode } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import {
  computeRealScaleOverlayMetrics,
  REAL_SCALE_REFERENCE_PRESETS,
  type RealScaleCameraLike,
  type RealScaleReferenceId,
  type RealScaleReferencePreset,
  type RealScaleSilhouetteMetrics,
} from './realScaleOverlayModel';

export interface RealScaleOverlayProps {
  readonly camera: RealScaleCameraLike;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly visible: boolean;
  readonly referenceSilhouette: RealScaleReferenceId;
}

const SILHOUETTE_NAME_KEY: Readonly<Record<RealScaleReferencePreset, StudioMessageKey>> = Object.freeze({
  'credit-card': 'viewport.realScale.ref.creditCard',
  ruler: 'viewport.realScale.ref.ruler',
  'aa-battery': 'viewport.realScale.ref.aaBattery',
});

const SILHOUETTE_DIMS_LABEL: Readonly<Record<RealScaleReferencePreset, string>> = Object.freeze(
  Object.fromEntries(
    REAL_SCALE_REFERENCE_PRESETS.map(p => [p.id, `${p.widthMm} × ${p.heightMm} mm`]),
  ) as Record<RealScaleReferencePreset, string>,
);

function renderSilhouetteSvg(
  silhouette: RealScaleSilhouetteMetrics,
  pixelsPerMm: number,
  maxDrawWidthPx: number,
  maxDrawHeightPx: number,
) {
  const pad = 2;
  const drawW = Math.min(silhouette.widthPx, maxDrawWidthPx);
  const drawH = Math.min(silhouette.heightPx, maxDrawHeightPx);
  const svgW = Math.max(16, Math.ceil(drawW + pad * 2));
  const svgH = Math.max(10, Math.ceil(drawH + pad * 2));

  if (silhouette.id === 'credit-card') {
    const rx = Math.max(1, (silhouette.cornerRadiusMm ?? 3.18) * pixelsPerMm);
    const chipX = pad + 11 * pixelsPerMm;
    const chipY = pad + 19.5 * pixelsPerMm;
    const chipW = 11.5 * pixelsPerMm;
    const chipH = 9.5 * pixelsPerMm;
    const showChip = silhouette.widthPx >= 48;
    return (
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="pointer-events-none select-none block overflow-hidden"
        aria-hidden="true"
        data-real-scale-silhouette-svg="credit-card"
      >
        <rect
          x={pad}
          y={pad}
          width={silhouette.widthPx}
          height={silhouette.heightPx}
          rx={rx}
          className="fill-primary/12 stroke-primary"
          strokeWidth={1.5}
          strokeDasharray="4 2"
        />
        {showChip && (
          <rect
            x={chipX}
            y={chipY}
            width={chipW}
            height={chipH}
            rx={Math.max(1, 1.2 * pixelsPerMm)}
            className="fill-primary/20 stroke-primary/80"
            strokeWidth={1}
          />
        )}
      </svg>
    );
  }

  if (silhouette.id === 'ruler') {
    const tickStepMm = silhouette.tickStepMm ?? 10;
    const majorCount = Math.floor(silhouette.widthMm / tickStepMm);
    const ticks: ReactNode[] = [];
    for (let i = 0; i <= majorCount; i += 1) {
      const mm = i * tickStepMm;
      const x = pad + mm * pixelsPerMm;
      if (x > svgW + 1) break;
      const is50 = mm % 50 === 0;
      const tickH = Math.min(silhouette.heightPx * (is50 ? 0.45 : 0.28), is50 ? 14 : 9);
      ticks.push(
        <line
          key={`maj-${mm}`}
          x1={x}
          y1={pad}
          x2={x}
          y2={pad + tickH}
          className="stroke-primary"
          strokeWidth={is50 ? 1.5 : 1}
        />,
      );
      if (is50 && silhouette.widthPx >= 90 && silhouette.heightPx >= 18) {
        ticks.push(
          <text
            key={`lbl-${mm}`}
            x={mm === 0 ? x + 3 : mm === silhouette.widthMm ? x - 3 : x}
            y={pad + Math.min(silhouette.heightPx - 4, tickH + 10)}
            textAnchor={mm === 0 ? 'start' : mm === silhouette.widthMm ? 'end' : 'middle'}
            className="fill-[var(--studio-accent-text)] font-mono text-[9px]"
          >
            {mm}
          </text>,
        );
      }
      if (i < majorCount && tickStepMm * pixelsPerMm >= 14) {
        const midX = pad + (mm + tickStepMm / 2) * pixelsPerMm;
        if (midX <= svgW + 1) {
          ticks.push(
            <line
              key={`mid-${mm}`}
              x1={midX}
              y1={pad}
              x2={midX}
              y2={pad + Math.min(silhouette.heightPx * 0.18, 6)}
              className="stroke-primary/70"
              strokeWidth={1}
            />,
          );
        }
      }
    }
    return (
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="pointer-events-none select-none block overflow-hidden"
        aria-hidden="true"
        data-real-scale-silhouette-svg="ruler"
      >
        <rect
          x={pad}
          y={pad}
          width={silhouette.widthPx}
          height={silhouette.heightPx}
          rx={1.5}
          className="fill-primary/12 stroke-primary"
          strokeWidth={1.5}
        />
        {ticks}
      </svg>
    );
  }

  // IEC LR6 AA Battery: 50.5 mm total length (49.0 mm body + 1.5 mm positive terminal), 14.5 mm diameter
  const bodyW = 49.0 * pixelsPerMm;
  const capW = 1.5 * pixelsPerMm;
  const capH = 5.5 * pixelsPerMm;
  const capY = pad + (silhouette.heightPx - capH) / 2;
  const collarX = pad + 39.5 * pixelsPerMm;
  const showPolarity = silhouette.widthPx >= 54 && silhouette.heightPx >= 12;
  return (
    <svg
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      className="pointer-events-none select-none block overflow-hidden"
      aria-hidden="true"
      data-real-scale-silhouette-svg="aa-battery"
    >
      <rect
        x={pad}
        y={pad}
        width={bodyW}
        height={silhouette.heightPx}
        rx={Math.max(1.5, 1.8 * pixelsPerMm)}
        className="fill-primary/12 stroke-primary"
        strokeWidth={1.5}
      />
      <rect
        x={pad + bodyW}
        y={capY}
        width={capW}
        height={capH}
        rx={Math.max(0.5, 0.5 * pixelsPerMm)}
        className="fill-primary/35 stroke-primary"
        strokeWidth={1.25}
      />
      <line
        x1={collarX}
        y1={pad + 1}
        x2={collarX}
        y2={pad + silhouette.heightPx - 1}
        className="stroke-primary/65"
        strokeWidth={1}
        strokeDasharray="2 1.5"
      />
      {showPolarity && (
        <>
          <text
            x={pad + 6 * pixelsPerMm}
            y={pad + silhouette.heightPx / 2 + 3.5}
            textAnchor="middle"
            className="fill-[var(--studio-accent-text)] font-mono text-[10px] font-bold"
          >
            -
          </text>
          <text
            x={pad + 44 * pixelsPerMm}
            y={pad + silhouette.heightPx / 2 + 3.5}
            textAnchor="middle"
            className="fill-[var(--studio-accent-text)] font-mono text-[10px] font-bold"
          >
            +
          </text>
        </>
      )}
    </svg>
  );
}

/**
 * Non-interactive (`pointer-events-none select-none`) viewport physical-scale reference overlay
 * displaying a live 100 mm calibrated scale bar and optional familiar reference silhouettes.
 */
export function RealScaleOverlay({
  camera,
  viewportWidthPx,
  viewportHeightPx,
  visible,
  referenceSilhouette,
}: RealScaleOverlayProps) {
  const t = useStudioT();
  if (!visible) return null;

  const metrics = computeRealScaleOverlayMetrics(camera, viewportWidthPx, viewportHeightPx);
  if (!metrics) return null;

  const padX = 4;
  const barSvgWidth = Math.max(24, Math.ceil(metrics.barPx + padX * 2));
  const barSvgHeight = 18;
  const activeSilhouette = referenceSilhouette === 'none'
    ? null
    : metrics.silhouettes[referenceSilhouette];

  const maxDrawWidthPx = Math.max(120, viewportWidthPx - 120);
  const maxDrawHeightPx = Math.max(80, viewportHeightPx * 0.45);
  const projectionLabel = metrics.projection === 'ortho'
    ? t('viewport.realScale.projectionOrtho')
    : t('viewport.realScale.projectionPersp', { depth: Math.round(metrics.targetDepthMm) });

  const tickNodes: ReactNode[] = [];
  for (let i = 0; i <= metrics.tickCount; i += 1) {
    const x = padX + (metrics.barPx * i) / metrics.tickCount;
    const isEnd = i === 0 || i === metrics.tickCount;
    const isMid = metrics.tickCount % 2 === 0 && i === metrics.tickCount / 2;
    const yTop = isEnd ? 2 : isMid ? 5 : 8;
    tickNodes.push(
      <line
        key={`tick-${i}`}
        x1={x}
        y1={yTop}
        x2={x}
        y2={15}
        className={isEnd || isMid ? 'stroke-primary' : 'stroke-primary/70'}
        strokeWidth={isEnd ? 2 : 1.25}
      />,
    );
  }

  return (
    <div
      className="pointer-events-none select-none absolute inset-0 z-10 overflow-hidden"
      aria-hidden="true"
      data-real-scale-overlay="true"
      data-real-scale-bar-mm={String(metrics.barMm)}
      data-real-scale-bar-px={metrics.barPx.toFixed(2)}
      data-real-scale-px-per-mm={metrics.pixelsPerMm.toFixed(4)}
      data-real-scale-projection={metrics.projection}
      data-real-scale-silhouette={referenceSilhouette}
    >
      <div className="pointer-events-none select-none absolute bottom-[96px] left-20 flex max-w-[calc(100%-6rem)] flex-col items-start gap-2">
        {activeSilhouette && (
          <div
            className="pointer-events-none select-none flex flex-col items-start gap-1 rounded-lg border border-primary/40 bg-[var(--studio-panel-translucent)] px-2.5 py-2 shadow-md backdrop-blur-sm"
            data-real-scale-silhouette-card={activeSilhouette.id}
            data-silhouette-width-px={activeSilhouette.widthPx.toFixed(2)}
            data-silhouette-height-px={activeSilhouette.heightPx.toFixed(2)}
            data-silhouette-fits={activeSilhouette.fitsViewport ? 'true' : 'false'}
          >
            <div className="flex items-center gap-2 text-[12px] leading-none">
              <span className="font-semibold text-[var(--studio-accent-text)]">
                {t(SILHOUETTE_NAME_KEY[activeSilhouette.id])}
              </span>
              <span className="font-mono text-[var(--studio-ink-muted)]">
                {SILHOUETTE_DIMS_LABEL[activeSilhouette.id]}
              </span>
              {!activeSilhouette.fitsViewport && (
                <span className="rounded border border-primary/40 bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-[var(--studio-accent-text)]">
                  {t('viewport.realScale.clippedHint')}
                </span>
              )}
              {activeSilhouette.tooSmall && (
                <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-[var(--studio-ink-muted)]">
                  {t('viewport.realScale.tinyHint')}
                </span>
              )}
            </div>
            {renderSilhouetteSvg(activeSilhouette, metrics.pixelsPerMm, maxDrawWidthPx, maxDrawHeightPx)}
          </div>
        )}

        <div
          className="pointer-events-none select-none flex flex-col gap-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-panel-translucent)] px-2.5 py-1.5 shadow-md backdrop-blur-sm"
          data-real-scale-bar-card="true"
        >
          <div className="flex items-center justify-between gap-3 text-[12px] leading-none">
            <span className="font-mono font-semibold text-[var(--studio-ink)]" data-real-scale-bar-label="true">
              {t('viewport.realScale.barLabel', { mm: metrics.barMm })}
            </span>
            <span className="font-mono text-[12px] text-[var(--studio-accent-text)]">
              {projectionLabel}
            </span>
          </div>
          <svg
            width={barSvgWidth}
            height={barSvgHeight}
            viewBox={`0 0 ${barSvgWidth} ${barSvgHeight}`}
            className="pointer-events-none select-none block overflow-visible"
            aria-hidden="true"
            data-real-scale-bar-svg="true"
          >
            <rect
              x={padX}
              y={11}
              width={metrics.barPx}
              height={4}
              className="fill-primary/20"
            />
            <line
              x1={padX}
              y1={15}
              x2={padX + metrics.barPx}
              y2={15}
              className="stroke-primary"
              strokeWidth={2}
            />
            {tickNodes}
          </svg>
        </div>
      </div>
    </div>
  );
}
