/**
 * Pure helpers for the floating `Parameters` HUD (`QuickParameterSliders`):
 * direct numeric parsing, bounds validation, initial-snapshot modification detection,
 * and fast-part Live preview gating.
 */

export const FAST_LIVE_PREVIEW_THRESHOLD_MS = 40;
export const MAX_SAFE_DIRECT_PARAMETER_VALUE = 10000;

const POSITIVE_DIMENSION_PARAM_RE =
  /(?:^|_|-)(?:radius|rad|diameter|dia|bore|width|height|depth|length|thickness|wall|pitch|spacing|clearance|gap|fillet|chamfer|margin|count|teeth|ribs|holes|fins|steps|flange|hub|outer|inner|size|span)(?:$|_|-|\d)/i;

export function parseDirectParameterValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isPositiveDimensionParameter(name: string): boolean {
  return POSITIVE_DIMENSION_PARAM_RE.test(name.trim());
}

export type DirectParameterValidationResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: string };

/**
 * Validates direct numeric edits in `QuickParameterSliders` so non-positive dimensions
 * (e.g. `-5` or `0` on `flange_radius`) and extreme magnitudes (`99999`) are rejected
 * with clear feedback instead of silently widening the slider range (#671).
 */
export function validateDirectParameterValue(
  name: string,
  value: number,
  bounds?: { readonly min: number; readonly max: number },
): DirectParameterValidationResult {
  if (!Number.isFinite(value)) {
    return { ok: false, reason: `${name}: enter a valid finite number.` };
  }
  const mustBePositive = isPositiveDimensionParameter(name) || Boolean(bounds && bounds.min > 0);
  if (mustBePositive && value <= 0) {
    return { ok: false, reason: `${name} must be greater than 0.` };
  }
  const upperCap = Math.max(
    MAX_SAFE_DIRECT_PARAMETER_VALUE,
    bounds ? Math.abs(bounds.max) * 20 : MAX_SAFE_DIRECT_PARAMETER_VALUE,
  );
  if (Math.abs(value) > upperCap) {
    return { ok: false, reason: `${name} must be within ±${upperCap}.` };
  }
  return { ok: true, value };
}

export function isParameterModified(current: number, initial: number | undefined): boolean {
  if (typeof initial !== 'number' || !Number.isFinite(initial)) return false;
  return Math.abs(current - initial) > 1e-6;
}

export function collectModifiedParameters(
  visibleNames: readonly string[],
  current: Readonly<Record<string, number>>,
  initial: Readonly<Record<string, number>>,
): string[] {
  return visibleNames.filter(name => {
    const cur = current[name];
    return typeof cur === 'number' && Number.isFinite(cur) && isParameterModified(cur, initial[name]);
  });
}

export function canUseSmartLivePreview(
  liveEnabled: boolean,
  lastMs: number | null | undefined,
  busy: boolean,
): boolean {
  if (!liveEnabled || busy) return false;
  if (typeof lastMs !== 'number' || !Number.isFinite(lastMs)) return false;
  return lastMs < FAST_LIVE_PREVIEW_THRESHOLD_MS;
}
