import { t, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

export type SurfaceRoughnessProcess = 'machined' | 'ground' | 'cast' | 'unspecified';

export type SurfaceRoughnessMetric = 'Ra' | 'Rz';

export interface SurfaceRoughnessCallout {
  readonly id: string;
  readonly targetRef: string;
  readonly metric: SurfaceRoughnessMetric;
  /** Roughness value in micrometers (µm). */
  readonly valueUm: number;
  readonly process: SurfaceRoughnessProcess;
  readonly setupId?: string;
  readonly note?: string;
}

export interface SurfaceRoughnessValidationResult {
  readonly ok: boolean;
  readonly errorKeys: readonly StudioMessageKey[];
  readonly errors: readonly string[];
}

export const STANDARD_RA_VALUES_UM: readonly number[] = Object.freeze([
  0.1, 0.2, 0.4, 0.8, 1.6, 3.2, 6.3, 12.5, 25,
]);

const PROCESS_LABEL_KEYS: Readonly<Record<SurfaceRoughnessProcess, StudioMessageKey>> = Object.freeze({
  machined: 'surfaceRoughness.process.machined',
  ground: 'surfaceRoughness.process.ground',
  cast: 'surfaceRoughness.process.cast',
  unspecified: 'surfaceRoughness.process.unspecified',
});

/** Validates a surface roughness callout payload before placing it on a drawing view or setup. */
export function validateSurfaceRoughnessCallout(
  callout: SurfaceRoughnessCallout,
  locale: StudioLocale = 'en',
): SurfaceRoughnessValidationResult {
  const errorKeys: StudioMessageKey[] = [];
  if (!callout.id.trim()) errorKeys.push('surfaceRoughness.error.idRequired');
  if (!callout.targetRef.trim()) errorKeys.push('surfaceRoughness.error.targetRequired');
  if (!Number.isFinite(callout.valueUm) || callout.valueUm <= 0) {
    errorKeys.push('surfaceRoughness.error.valueInvalid');
  }
  return {
    ok: errorKeys.length === 0,
    errorKeys,
    errors: errorKeys.map(key => t(locale, key)),
  };
}

/** Formats a concise localized engineering label for a surface roughness callout (e.g., "Ra 1.6 µm"). */
export function formatSurfaceRoughnessLabel(
  callout: Pick<SurfaceRoughnessCallout, 'metric' | 'valueUm' | 'process'>,
  locale: StudioLocale = 'en',
): string {
  const safeVal = Number.isFinite(callout.valueUm) && callout.valueUm > 0 ? callout.valueUm : 0;
  const formatted = Number.isInteger(safeVal)
    ? String(safeVal)
    : safeVal.toFixed(1).replace(/\.0$/, '');
  const processSuffix = callout.process !== 'unspecified'
    ? ` (${t(locale, PROCESS_LABEL_KEYS[callout.process])})`
    : '';
  return `${callout.metric} ${formatted} µm${processSuffix}`;
}

/** Links a surface roughness callout to a manufacturing setup identifier. */
export function bindCalloutToSetup(
  callout: SurfaceRoughnessCallout,
  setupId: string,
): SurfaceRoughnessCallout {
  const trimmed = setupId.trim();
  if (!trimmed) return callout;
  return { ...callout, setupId: trimmed };
}

/** Filters callouts linked to a specific manufacturing setup. */
export function calloutsForSetup(
  callouts: readonly SurfaceRoughnessCallout[],
  setupId: string,
): SurfaceRoughnessCallout[] {
  return callouts.filter(c => c.setupId === setupId);
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface RoughnessOverlayAnchorBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Renders ISO 1302 surface roughness tick symbols (`Ra 1.6 µm`, machining bar / open circle,
 * leader line targeting top/side/bottom edge of the front view) as SVG markup so added callouts
 * appear directly on both Standard and ISO 128 drawing sheets (#1768).
 */
export function renderSurfaceRoughnessCalloutsSvg(
  callouts: readonly SurfaceRoughnessCallout[] | undefined,
  anchorBox: RoughnessOverlayAnchorBox | null | undefined,
  locale: StudioLocale = 'en',
  unitScale = 1,
): string {
  if (!callouts?.length || !anchorBox) return '';
  const { minX, minY, maxX, maxY } = anchorBox;
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX <= minX || maxY <= minY) return '';
  const s = Math.max(0.5, unitScale);
  const strokeW = (0.3 * s).toFixed(2);
  const fontSize = (2.5 * s).toFixed(2);
  const smallFont = (2.0 * s).toFixed(2);
  const tickH = 3.2 * s;
  const tickShort = 1.6 * s;
  const tickLong = 3.4 * s;
  const parts: string[] = [];

  for (let i = 0; i < callouts.length; i++) {
    const c = callouts[i]!;
    const refLower = c.targetRef.toLowerCase();
    const isBottom = /bottom|아랫|하단/.test(refLower);
    const isSide = /side|left|right|측면|옆면|좌|우/.test(refLower);
    const frac = callouts.length === 1 ? 0.5 : 0.25 + (0.5 * i) / Math.max(1, callouts.length - 1);
    const tx = isSide ? maxX : minX + (maxX - minX) * frac;
    const ty = isSide ? minY + (maxY - minY) * frac : isBottom ? maxY : minY;
    const liftY = isSide ? ty - 6 * s : isBottom ? ty + 9 * s + i * 7 * s : ty - 8 * s - i * 7 * s;
    const elbowX = isSide ? maxX + 6 * s + i * 10 * s : tx;
    const baseY = liftY;
    // Tip of ISO 1302 V-tick sits on the horizontal shelf meeting the leader line.
    const tipX = elbowX + (isSide ? 3 * s : 0);
    const leftTopX = tipX - tickShort;
    const leftTopY = baseY - tickShort * 1.15;
    const rightTopX = tipX + tickLong * 0.58;
    const rightTopY = baseY - tickH;
    const shelfEndX = rightTopX + 11 * s;
    const formatted = Number.isInteger(c.valueUm)
      ? String(c.valueUm)
      : c.valueUm.toFixed(1).replace(/\.0$/, '');
    const metricValue = `${c.metric} ${formatted}`;
    const processShort = c.process !== 'unspecified' ? t(locale, PROCESS_LABEL_KEYS[c.process]) : '';
    const refLabel = c.targetRef.trim();

    parts.push(
      `<g data-surface-roughness-id="${escapeXmlText(c.id)}" data-target-ref="${escapeXmlText(refLabel)}">`
      + `<line x1="${tx.toFixed(2)}" y1="${ty.toFixed(2)}" x2="${elbowX.toFixed(2)}" y2="${baseY.toFixed(2)}" stroke="#0f172a" stroke-width="${strokeW}" fill="none"/>`
      + `<circle cx="${tx.toFixed(2)}" cy="${ty.toFixed(2)}" r="${(0.55 * s).toFixed(2)}" fill="#0f172a"/>`
      + (Math.abs(tipX - elbowX) > 0.01
        ? `<line x1="${elbowX.toFixed(2)}" y1="${baseY.toFixed(2)}" x2="${tipX.toFixed(2)}" y2="${baseY.toFixed(2)}" stroke="#0f172a" stroke-width="${strokeW}" fill="none"/>`
        : '')
      + `<polyline points="${leftTopX.toFixed(2)},${leftTopY.toFixed(2)} ${tipX.toFixed(2)},${baseY.toFixed(2)} ${rightTopX.toFixed(2)},${rightTopY.toFixed(2)} ${shelfEndX.toFixed(2)},${rightTopY.toFixed(2)}" stroke="#0f172a" stroke-width="${strokeW}" fill="none"/>`
      + (c.process === 'machined' || c.process === 'ground'
        ? `<line x1="${leftTopX.toFixed(2)}" y1="${leftTopY.toFixed(2)}" x2="${(tipX + tickLong * 0.29).toFixed(2)}" y2="${leftTopY.toFixed(2)}" stroke="#0f172a" stroke-width="${strokeW}"/>`
        : c.process === 'cast'
          ? `<circle cx="${(tipX + 0.05 * s).toFixed(2)}" cy="${(baseY - 0.95 * s).toFixed(2)}" r="${(0.75 * s).toFixed(2)}" stroke="#0f172a" stroke-width="${strokeW}" fill="none"/>`
          : '')
      + `<text x="${(rightTopX + 0.8 * s).toFixed(2)}" y="${(rightTopY - 0.7 * s).toFixed(2)}" font-size="${fontSize}" font-family="Helvetica, Arial, sans-serif" font-weight="600" fill="#0f172a">${escapeXmlText(metricValue)}</text>`
      + `<text x="${(rightTopX + 0.8 * s).toFixed(2)}" y="${(baseY - 0.4 * s).toFixed(2)}" font-size="${smallFont}" font-family="Helvetica, Arial, sans-serif" fill="#334155">${escapeXmlText(processShort ? `${processShort} · ${refLabel}` : refLabel)}</text>`
      + `</g>`,
    );
  }
  return `<g data-role="surface-roughness-callouts" pointer-events="none">${parts.join('')}</g>`;
}
