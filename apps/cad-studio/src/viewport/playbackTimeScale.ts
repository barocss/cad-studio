import { t as studioT, type StudioI18nKey, type StudioLocale } from '../i18n/studioI18n';

/**
 * Pure simulation & render playback time-scale utilities (`#1081`).
 *
 * Guarantees:
 * - Strictly monotonic wall-clock -> simulation-time mapping:
 *   `simTime' = simTime + max(0, wallDelta) * timeScale`.
 * - Pose evaluation depends ONLY on `simTime`, never on `timeScale`.
 * - Non-unit time scales (`|timeScale - 1| > 1e-6`) surface a persistent badge
 *   in the playback bar and optionally burn a crisp watermark pill into exported
 *   WebM video frames.
 */

export const PLAYBACK_TIME_SCALES = [0.1, 0.25, 0.5, 1, 2] as const;
export type PlaybackTimeScale = (typeof PLAYBACK_TIME_SCALES)[number];
export const DEFAULT_PLAYBACK_TIME_SCALE: PlaybackTimeScale = 1;

const UNIT_SCALE_EPSILON = 1e-6;

export type TimeScaleBadgeKey = 'playback.timeScale.badgeSlowMo' | 'playback.timeScale.badgeFast';
export type TimeScaleTranslator = (key: TimeScaleBadgeKey, params?: Record<string, string | number>) => string;

/** Return a valid finite positive playback time scale (default `1`). */
export function sanitizePlaybackTimeScale(value: unknown): number {
  const numeric = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_PLAYBACK_TIME_SCALE;
  }
  for (const preset of PLAYBACK_TIME_SCALES) {
    if (Math.abs(numeric - preset) <= 1e-9) {
      return preset;
    }
  }
  return numeric;
}

/** Resolve any input to the closest canonical `PlaybackTimeScale` preset (default `1`). */
export function resolvePlaybackTimeScalePreset(value: unknown): PlaybackTimeScale {
  const safe = sanitizePlaybackTimeScale(value);
  for (const preset of PLAYBACK_TIME_SCALES) {
    if (Math.abs(safe - preset) <= 1e-9) {
      return preset;
    }
  }
  return DEFAULT_PLAYBACK_TIME_SCALE;
}

/** Pure monotonic time advancement: `simTimeS + Math.max(0, wallDeltaS) * timeScale`. */
export function advanceSimulationTime(simTimeS: number, wallDeltaS: number, timeScale: number): number {
  const safeSim = Number.isFinite(simTimeS) ? simTimeS : 0;
  const safeWallDelta = Number.isFinite(wallDeltaS) && wallDeltaS > 0 ? wallDeltaS : 0;
  const safeScale = sanitizePlaybackTimeScale(timeScale);
  return safeSim + safeWallDelta * safeScale;
}

/** Returns `true` iff `timeScale` differs from real-time `×1` beyond floating-point epsilon. */
export function shouldShowTimeScaleBadge(timeScale: number): boolean {
  const safeScale = sanitizePlaybackTimeScale(timeScale);
  return Math.abs(safeScale - 1) > UNIT_SCALE_EPSILON;
}

/** Compact multiplier text such as `×0.1`, `×0.25`, `×0.5`, `×1`, `×2`. */
export function formatTimeScaleMultiplier(timeScale: number): string {
  const safeScale = sanitizePlaybackTimeScale(timeScale);
  return `×${Number(safeScale.toFixed(4)).toString()}`;
}

/**
 * Localized badge label for non-unit playback speed, or `"×1"` at real-time speed.
 * Accepts either a `StudioLocale` (`'en' | 'ko'`) or a translator function `t(key, params)`.
 */
export function formatTimeScaleBadge(
  timeScale: number,
  localeOrT: StudioLocale | TimeScaleTranslator = 'en',
): string {
  const safeScale = sanitizePlaybackTimeScale(timeScale);
  const scaleText = Number(safeScale.toFixed(4)).toString();
  if (!shouldShowTimeScaleBadge(safeScale)) {
    return '×1';
  }
  const translate: TimeScaleTranslator = typeof localeOrT === 'function'
    ? localeOrT
    : (key, params) => studioT(localeOrT, key as StudioI18nKey, params);
  const key: TimeScaleBadgeKey = safeScale < 1
    ? 'playback.timeScale.badgeSlowMo'
    : 'playback.timeScale.badgeFast';
  return translate(key, { scale: scaleText });
}

export interface VideoTimeScaleFramePlan {
  fps: number;
  frameCount: number;
  wallDurationS: number;
  simDurationS: number;
  timeScale: number;
  simTimeAtFrame(frameIndex: number): number;
}

/**
 * Compute deterministic video export frame count and per-frame simulation timestamp
 * so an exported video plays back at the selected `timeScale` while evaluating poses
 * strictly as a function of `simTime`.
 */
export function computeScaledVideoFramePlan(
  simDurationS: number,
  fps: number,
  timeScale: number,
): VideoTimeScaleFramePlan {
  const safeDuration = Number.isFinite(simDurationS) && simDurationS > 0 ? simDurationS : 0;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const safeScale = sanitizePlaybackTimeScale(timeScale);
  const wallDurationS = safeDuration > 0 ? safeDuration / safeScale : 0;
  const frameCount = safeDuration > 0 ? Math.max(1, Math.ceil(wallDurationS * safeFps) + 1) : 0;
  return {
    fps: safeFps,
    frameCount,
    wallDurationS,
    simDurationS: safeDuration,
    timeScale: safeScale,
    simTimeAtFrame(frameIndex: number): number {
      const idx = Number.isFinite(frameIndex) && frameIndex > 0 ? frameIndex : 0;
      const wallT = idx / safeFps;
      return Math.min(safeDuration, advanceSimulationTime(0, wallT, safeScale));
    },
  };
}

export interface Canvas2DWatermarkContext {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc?(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
}

/**
 * Draw a clean dark-frosted pill watermark in the top-right corner of an exported video frame.
 */
export function drawTimeScaleWatermark(
  ctx: Canvas2DWatermarkContext,
  width: number,
  height: number,
  label: string,
): void {
  const trimmed = label.trim();
  if (!trimmed || !(width > 0) || !(height > 0)) return;

  const minDim = Math.min(width, height);
  const fontSize = Math.max(12, Math.min(24, Math.round(minDim * 0.024)));
  const margin = Math.max(12, Math.round(minDim * 0.024));
  const padX = Math.round(fontSize * 0.85);
  const padY = Math.round(fontSize * 0.45);
  const dotRadius = Math.max(3, Math.round(fontSize * 0.22));
  const dotGap = Math.round(fontSize * 0.45);

  ctx.save();
  try {
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    const measured = ctx.measureText(trimmed);
    const textWidth = Number.isFinite(measured?.width) ? measured.width : trimmed.length * fontSize * 0.6;
    const pillW = Math.min(width - margin * 2, Math.ceil(textWidth + padX * 2 + dotRadius * 2 + dotGap));
    const pillH = Math.ceil(fontSize + padY * 2);
    const x = Math.max(margin, width - margin - pillW);
    const y = margin;
    const r = Math.min(pillH / 2, 12);

    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + pillW - r, y);
    ctx.quadraticCurveTo(x + pillW, y, x + pillW, y + r);
    ctx.lineTo(x + pillW, y + pillH - r);
    ctx.quadraticCurveTo(x + pillW, y + pillH, x + pillW - r, y + pillH);
    ctx.lineTo(x + r, y + pillH);
    ctx.quadraticCurveTo(x, y + pillH, x, y + pillH - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();

    ctx.fillStyle = 'rgba(15, 20, 29, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 180, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (typeof ctx.arc === 'function') {
      ctx.beginPath();
      ctx.arc(x + padX + dotRadius, y + pillH / 2, dotRadius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = '#7db4ff';
      ctx.fill();
    }

    ctx.fillStyle = '#f4f7fb';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(trimmed, x + padX + dotRadius * 2 + dotGap, y + pillH / 2);
  } finally {
    ctx.restore();
  }
}
