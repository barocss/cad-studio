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
  const formatted = Number.isInteger(callout.valueUm)
    ? String(callout.valueUm)
    : callout.valueUm.toFixed(1).replace(/\.0$/, '');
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
