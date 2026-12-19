import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../i18n/studioI18n';

export type RenderPolicyLocale = StudioLocale;

export type RenderShotShortcutAction = 'exit-compare' | 'capture-shot';

export interface RenderKeyEventLike {
  readonly code?: string;
  readonly key?: string;
  readonly keyCode?: number;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
  readonly isComposing?: boolean;
  readonly nativeEvent?: { readonly isComposing?: boolean };
}

export interface RenderExportPolicy {
  readonly captureShotDisabled: boolean;
  readonly compareShotsDisabled: boolean;
  readonly exportImageDisabled: boolean;
  readonly exportVideoDisabled: boolean;
  readonly disabledReason: string | null;
}

export interface RenderViewportOverlayOffset {
  readonly reservedSubToolbarHeightPx: number;
  readonly recoveryBannerTopPx: number;
  readonly avoidsCaptureShot: boolean;
}

export const RENDER_SUB_TOOLBAR_HEIGHT_PX = 48;

export const RENDER_DEDUPED_SECTIONS = {
  studioLighting: 'lights',
  shotCaptureAndCompare: 'shot-strip',
} as const;

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

export function getRenderFallbackNotice(
  key: 'webGpuRequired' | 'lightingPreviewLimited' | 'gridEdgesManagedByScene',
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  return studioT(locale, `render.fallback.${key}`);
}

export function resolveRenderExportPolicies(
  hasWebGpu: boolean,
  localeInput?: string,
): RenderExportPolicy {
  if (hasWebGpu) {
    return {
      captureShotDisabled: false,
      compareShotsDisabled: false,
      exportImageDisabled: false,
      exportVideoDisabled: false,
      disabledReason: null,
    };
  }
  const reason = getRenderFallbackNotice('webGpuRequired', localeInput);
  return {
    captureShotDisabled: true,
    compareShotsDisabled: true,
    exportImageDisabled: true,
    exportVideoDisabled: true,
    disabledReason: reason,
  };
}

export function resolveRenderHeaderAndBannerLayout(
  hasShotStrip: boolean,
  reservedSubToolbarHeightPx: number = RENDER_SUB_TOOLBAR_HEIGHT_PX,
): RenderViewportOverlayOffset {
  if (
    !Number.isFinite(reservedSubToolbarHeightPx) ||
    reservedSubToolbarHeightPx < RENDER_SUB_TOOLBAR_HEIGHT_PX
  ) {
    throw new RangeError(
      `reservedSubToolbarHeightPx must be finite and at least ${RENDER_SUB_TOOLBAR_HEIGHT_PX}px (received ${String(reservedSubToolbarHeightPx)}).`,
    );
  }
  return {
    reservedSubToolbarHeightPx: Math.round(reservedSubToolbarHeightPx),
    recoveryBannerTopPx: hasShotStrip ? Math.round(reservedSubToolbarHeightPx) + 8 : 12,
    avoidsCaptureShot: true,
  };
}

export function getCpuFallbackLightingNotice(
  hasWebGpu: boolean,
  localeInput?: string,
): string | null {
  if (hasWebGpu) return null;
  return getRenderFallbackNotice('lightingPreviewLimited', localeInput);
}

export function matchRenderShotShortcut(
  event: RenderKeyEventLike,
): RenderShotShortcutAction | null {
  if (event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229) {
    return null;
  }
  const code = event.code;
  if (code === 'Escape' || (!code && event.key === 'Escape')) {
    return 'exit-compare';
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    (code === 'KeyS' || (!code && event.key?.toLowerCase() === 's'))
  ) {
    return 'capture-shot';
  }
  return null;
}
