import { EXTEND_SURFACE_MAX_SAFE_MM } from '../app/gizmoSafeLimits';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type SurfaceLocale = StudioLocale;

export interface SurfaceDropdownState {
  activeSplitMenuId: string | null;
  activeToolId: string | null;
}

const SURFACE_LABEL_KEYS: Readonly<Record<string, 'surface.tool.surfacePatch' | 'surface.tool.extendSurface' | 'surface.tool.reverseNormal' | 'surface.tool.surfaceEmboss'>> = Object.freeze({
  'surface-patch': 'surface.tool.surfacePatch',
  'extend-surface': 'surface.tool.extendSurface',
  'reverse-normal': 'surface.tool.reverseNormal',
  'surface-emboss': 'surface.tool.surfaceEmboss',
});

export function assertValidExtendDistanceMm(distanceMm: number): number {
  if (!Number.isFinite(distanceMm) || distanceMm <= 0) {
    throw new RangeError(
      `Extend surface distance must be a finite number greater than 0 mm (received ${String(distanceMm)}).`,
    );
  }
  if (distanceMm > EXTEND_SURFACE_MAX_SAFE_MM) {
    throw new RangeError(
      `Extend surface distance (${String(distanceMm)} mm) exceeds the safe upper limit (${EXTEND_SURFACE_MAX_SAFE_MM} mm).`,
    );
  }
  return distanceMm;
}

export function selectSurfaceToolCloseDropdown(
  toolId: string,
): SurfaceDropdownState {
  const normalized = toolId.trim();
  if (!normalized) {
    throw new RangeError('Surface tool id must be a non-empty string.');
  }
  return {
    activeSplitMenuId: null,
    activeToolId: normalized,
  };
}

export function sanitizeSurfaceErrorMessage(rawMessage: string, locale: SurfaceLocale): string {
  const cleaned = rawMessage.replace(/\[VALUE\]/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (/extend surface/i.test(cleaned) && /upper limit|exceeds/i.test(cleaned)) {
    const numMatch = cleaned.match(/\(([\d.]+)\s*mm\)/);
    return studioT(locale, 'surface.error.extendDistanceTooLarge', {
      value: numMatch?.[1] ?? '?',
      max: String(EXTEND_SURFACE_MAX_SAFE_MM),
    });
  }
  if (/extend surface/i.test(cleaned) && /positive/i.test(cleaned)) {
    return studioT(locale, 'surface.error.extendDistancePositive');
  }
  return cleaned;
}

export function getSurfaceToolLabel(locale: SurfaceLocale, toolId: string): string {
  const key = SURFACE_LABEL_KEYS[toolId];
  return key ? studioT(locale, key) : toolId;
}
