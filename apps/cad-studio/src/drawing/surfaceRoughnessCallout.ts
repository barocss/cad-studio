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
  readonly errors: readonly string[];
}

export const STANDARD_RA_VALUES_UM: readonly number[] = Object.freeze([
  0.1, 0.2, 0.4, 0.8, 1.6, 3.2, 6.3, 12.5, 25,
]);

/** Validates a surface roughness callout payload before placing it on a drawing view or setup. */
export function validateSurfaceRoughnessCallout(callout: SurfaceRoughnessCallout): SurfaceRoughnessValidationResult {
  const errors: string[] = [];
  if (!callout.id.trim()) errors.push('Callout id is required.');
  if (!callout.targetRef.trim()) errors.push('Target face or edge reference is required.');
  if (!Number.isFinite(callout.valueUm) || callout.valueUm <= 0) {
    errors.push('Roughness value (µm) must be a positive finite number.');
  }
  return { ok: errors.length === 0, errors };
}

/** Formats a concise engineering label for a surface roughness callout (e.g., "Ra 1.6 µm"). */
export function formatSurfaceRoughnessLabel(callout: Pick<SurfaceRoughnessCallout, 'metric' | 'valueUm' | 'process'>): string {
  const formatted = Number.isInteger(callout.valueUm) ? String(callout.valueUm) : callout.valueUm.toFixed(1).replace(/\.0$/, '');
  const processSuffix = callout.process !== 'unspecified' ? ` (${callout.process})` : '';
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
