export type RenderPolicyLocale = 'en' | 'ko';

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

export const RENDER_DEDUPED_SECTIONS = {
  studioLighting: 'lights',
  shotCaptureAndCompare: 'shot-strip',
} as const;

export const RENDER_FALLBACK_NOTICES: Record<
  RenderPolicyLocale,
  {
    readonly webGpuRequired: string;
    readonly lightingPreviewLimited: string;
    readonly gridEdgesManagedByScene: string;
  }
> = {
  en: {
    webGpuRequired: 'WebGPU is required for shot capture and image/video export.',
    lightingPreviewLimited: 'Lighting presets preview fully when WebGPU is active.',
    gridEdgesManagedByScene: 'Grid and edge toggles reflect in the WebGPU viewport.',
  },
  ko: {
    webGpuRequired: '샷 캡처 및 이미지/동영상 내보내기에는 WebGPU가 필요합니다.',
    lightingPreviewLimited: '조명 프리셋은 WebGPU 활성화 시 뷰포트에 완전히 반영됩니다.',
    gridEdgesManagedByScene: '그리드·모서리 토글은 WebGPU 뷰포트에 반영됩니다.',
  },
};

export function resolveRenderExportPolicies(
  hasWebGpu: boolean,
  locale: RenderPolicyLocale = 'en',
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
  const reason = RENDER_FALLBACK_NOTICES[locale].webGpuRequired;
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
): RenderViewportOverlayOffset {
  return {
    reservedSubToolbarHeightPx: 48,
    recoveryBannerTopPx: hasShotStrip ? 56 : 12,
    avoidsCaptureShot: true,
  };
}

export function getCpuFallbackLightingNotice(
  hasWebGpu: boolean,
  locale: RenderPolicyLocale = 'en',
): string | null {
  if (hasWebGpu) return null;
  return RENDER_FALLBACK_NOTICES[locale].lightingPreviewLimited;
}
