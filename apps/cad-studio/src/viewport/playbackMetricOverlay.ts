import type { JointTree } from '@barocss/cad-model/robot';
import type { Canvas2DWatermarkContext } from './playbackTimeScale';

/**
 * Pure simulation & render playback derived metric overlay engine (`#1082`).
 *
 * Guarantees:
 * - Resolves live numeric metrics strictly from the single document/runtime source
 *   (`parameters`, `jointValues`, or `measurements`).
 * - Safe-range `[min, max]` violations emit `status: 'warning'` without ever throwing
 *   or halting playback.
 * - Renders crisp dark-frosted pill cards onto both the live viewport HUD and exported
 *   WebM video frames (`drawPlaybackMetricOverlay`), highlighting out-of-range values
 *   in amber (`#f59e0b`).
 */

export type PlaybackMetricSource =
  | { kind: 'parameter'; name: string }
  | { kind: 'joint'; jointId: string }
  | { kind: 'measurement'; measurementId: string };

export type PlaybackMetricStatus = 'ok' | 'warning' | 'missing';

export interface PlaybackMetricBinding {
  id: string;
  label: string;
  source: PlaybackMetricSource;
  unit: string;
  decimals: number;
  min?: number;
  max?: number;
  enabled: boolean;
}

export interface PlaybackMetricEvaluationContext {
  parameters?: Record<string, number>;
  jointValues?: Record<string, number>;
  measurements?: Record<string, number>;
}

export interface EvaluatedPlaybackMetric {
  id: string;
  label: string;
  source: PlaybackMetricSource;
  value: number | null;
  unit: string;
  decimals: number;
  min?: number;
  max?: number;
  status: PlaybackMetricStatus;
  formattedValue: string;
  formattedRange: string | null;
}

export interface PlaybackMetricSourceCatalog {
  parameters: readonly { name: string; label: string; unit: string }[];
  joints: readonly { jointId: string; label: string; unit: string; min?: number; max?: number }[];
  measurements: readonly { measurementId: string; label: string; unit: string }[];
}

const DEG = 180 / Math.PI;
const DEFAULT_METRIC_DECIMALS = 2;
const MIN_METRIC_DECIMALS = 0;
const MAX_METRIC_DECIMALS = 6;

/** Clamp decimal precision to `[0, 6]` (default `2` for non-finite inputs). */
export function clampMetricDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return DEFAULT_METRIC_DECIMALS;
  const rounded = Math.round(decimals);
  return Math.max(MIN_METRIC_DECIMALS, Math.min(MAX_METRIC_DECIMALS, rounded));
}

/**
 * Pure range status classifier:
 * - `'missing'` when `value` is null, undefined, or non-finite.
 * - `'warning'` iff `min` is finite and `value < min`, OR `max` is finite and `value > max`.
 * - `'ok'` otherwise.
 */
export function classifyMetricRangeStatus(
  value: number | null | undefined,
  min?: number,
  max?: number,
): PlaybackMetricStatus {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'missing';
  }
  if (typeof min === 'number' && Number.isFinite(min) && value < min) {
    return 'warning';
  }
  if (typeof max === 'number' && Number.isFinite(max) && value > max) {
    return 'warning';
  }
  return 'ok';
}

/** Format a numeric metric value with clamped decimals (`0..6`) and unit string. */
export function formatMetricValue(value: number | null, decimals: number, unit: string): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  const d = clampMetricDecimals(decimals);
  const raw = value.toFixed(d);
  const clean = /^-(?:0(?:\.0+)?)$/.test(raw) ? raw.slice(1) : raw;
  const trimmedUnit = unit.trim();
  if (!trimmedUnit) return clean;
  return trimmedUnit === '°' || trimmedUnit === '%'
    ? `${clean}${trimmedUnit}`
    : `${clean} ${trimmedUnit}`;
}

/** Format optional `[min, max]` safe-range text for display on HUD cards. */
export function formatMetricRange(
  min: number | undefined,
  max: number | undefined,
  decimals: number,
  unit: string,
): string | null {
  const hasMin = typeof min === 'number' && Number.isFinite(min);
  const hasMax = typeof max === 'number' && Number.isFinite(max);
  const d = clampMetricDecimals(decimals);
  if (hasMin && hasMax) {
    return `${formatMetricValue(min, d, '')}..${formatMetricValue(max, d, unit)}`;
  }
  if (hasMin) {
    return `≥ ${formatMetricValue(min, d, unit)}`;
  }
  if (hasMax) {
    return `≤ ${formatMetricValue(max, d, unit)}`;
  }
  return null;
}

/**
 * Convert raw kernel joint values (radians for revolute/continuous, mm for prismatic)
 * into user-facing display units (`°` for turning joints, `mm` for sliding joints).
 */
export function buildUserJointMetricValues(
  tree: JointTree | null | undefined,
  rawValues: Record<string, number> | null | undefined,
): Record<string, number> {
  if (!rawValues) return {};
  if (!tree) return { ...rawValues };
  const out: Record<string, number> = {};
  for (const joint of tree.joints) {
    const raw = rawValues[joint.key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    out[joint.key] = joint.type === 'prismatic' ? raw : raw * DEG;
  }
  for (const [key, raw] of Object.entries(rawValues)) {
    if (!(key in out) && typeof raw === 'number' && Number.isFinite(raw)) {
      out[key] = raw;
    }
  }
  return out;
}

function resolveMetricRawValue(
  source: PlaybackMetricSource,
  ctx: PlaybackMetricEvaluationContext,
): number | null {
  let candidate: number | undefined;
  if (source.kind === 'parameter') {
    candidate = ctx.parameters?.[source.name];
  } else if (source.kind === 'joint') {
    candidate = ctx.jointValues?.[source.jointId];
  } else {
    candidate = ctx.measurements?.[source.measurementId];
  }
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
}

/**
 * Evaluate all enabled `PlaybackMetricBinding` entries against the single live runtime context.
 * Out-of-range values produce `status: 'warning'` and NEVER halt playback.
 */
export function evaluatePlaybackMetrics(
  bindings: readonly PlaybackMetricBinding[],
  ctx: PlaybackMetricEvaluationContext,
): EvaluatedPlaybackMetric[] {
  const results: EvaluatedPlaybackMetric[] = [];
  for (const binding of bindings) {
    if (!binding.enabled) continue;
    const decimals = clampMetricDecimals(binding.decimals);
    const min = typeof binding.min === 'number' && Number.isFinite(binding.min) ? binding.min : undefined;
    const max = typeof binding.max === 'number' && Number.isFinite(binding.max) ? binding.max : undefined;
    const value = resolveMetricRawValue(binding.source, ctx);
    const status = classifyMetricRangeStatus(value, min, max);
    const label = binding.label.trim() || defaultBindingLabel(binding.source);
    const unit = binding.unit.trim();
    results.push({
      id: binding.id,
      label,
      source: binding.source,
      value,
      unit,
      decimals,
      min,
      max,
      status,
      formattedValue: formatMetricValue(value, decimals, unit),
      formattedRange: formatMetricRange(min, max, decimals, unit),
    });
  }
  return results;
}

function defaultBindingLabel(source: PlaybackMetricSource): string {
  if (source.kind === 'parameter') return source.name;
  if (source.kind === 'joint') return source.jointId;
  return source.measurementId;
}

export interface DrawPlaybackMetricOverlayOptions {
  /** Optional top offset (px) to avoid colliding with another top-left overlay. */
  topOffsetPx?: number;
}

/**
 * Draw crisp dark-frosted metric pill cards in the top-left corner of an exported video frame.
 * Out-of-range (`status === 'warning'`) cards are highlighted with an amber (`#f59e0b`) border,
 * dot, and warning indicator.
 */
export function drawPlaybackMetricOverlay(
  ctx: Canvas2DWatermarkContext,
  width: number,
  height: number,
  evaluatedMetrics: readonly EvaluatedPlaybackMetric[],
  options?: DrawPlaybackMetricOverlayOptions,
): void {
  if (!evaluatedMetrics.length || !(width > 0) || !(height > 0)) return;

  const minDim = Math.min(width, height);
  const fontSize = Math.max(12, Math.min(20, Math.round(minDim * 0.02)));
  const margin = Math.max(12, Math.round(minDim * 0.024));
  const padX = Math.round(fontSize * 0.75);
  const padY = Math.round(fontSize * 0.42);
  const dotRadius = Math.max(3, Math.round(fontSize * 0.22));
  const dotGap = Math.round(fontSize * 0.45);
  const rowGap = Math.max(6, Math.round(fontSize * 0.4));
  const maxPillWidth = Math.max(120, Math.round(width * 0.48) - margin);

  ctx.save();
  try {
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    let y = margin + (options?.topOffsetPx && Number.isFinite(options.topOffsetPx) ? Math.max(0, options.topOffsetPx) : 0);

    for (const metric of evaluatedMetrics) {
      const isWarning = metric.status === 'warning';
      const isMissing = metric.status === 'missing';
      const prefix = isWarning ? '⚠ ' : '';
      const text = `${prefix}${metric.label}: ${metric.formattedValue}`;
      const measured = ctx.measureText(text);
      const textWidth = Number.isFinite(measured?.width) ? measured.width : text.length * fontSize * 0.6;
      const pillW = Math.min(maxPillWidth, Math.ceil(textWidth + padX * 2 + dotRadius * 2 + dotGap));
      const pillH = Math.ceil(fontSize + padY * 2);
      if (y + pillH > height - margin) break;

      const x = margin;
      const r = Math.min(pillH / 2, 10);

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

      ctx.fillStyle = isWarning ? 'rgba(45, 28, 6, 0.90)' : 'rgba(15, 20, 29, 0.84)';
      ctx.fill();
      ctx.strokeStyle = isWarning
        ? '#f59e0b'
        : isMissing
          ? 'rgba(148, 163, 184, 0.45)'
          : 'rgba(125, 180, 255, 0.55)';
      ctx.lineWidth = isWarning ? 2 : 1.5;
      ctx.stroke();

      if (typeof ctx.arc === 'function') {
        ctx.beginPath();
        ctx.arc(x + padX + dotRadius, y + pillH / 2, dotRadius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.fillStyle = isWarning ? '#f59e0b' : isMissing ? '#94a3b8' : '#34d399';
        ctx.fill();
      }

      ctx.fillStyle = isWarning ? '#fde68a' : isMissing ? '#cbd5e1' : '#f4f7fb';
      ctx.fillText(text, x + padX + dotRadius * 2 + dotGap, y + pillH / 2);

      y += pillH + rowGap;
    }
  } finally {
    ctx.restore();
  }
}
