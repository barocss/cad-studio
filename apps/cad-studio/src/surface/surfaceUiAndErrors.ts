export type SurfaceLocale = 'en' | 'ko';

export interface SurfaceDropdownState {
  activeSplitMenuId: string | null;
  activeToolId: string | null;
}

const EXTEND_ERROR_MESSAGES: Record<SurfaceLocale, string> = {
  en: 'Extend distance must be greater than 0 mm.',
  ko: '연장 거리는 0 mm보다 커야 합니다.',
};

const SURFACE_LABELS: Record<SurfaceLocale, Record<string, string>> = {
  en: {
    'surface-patch': 'Surface Patch',
    'extend-surface': 'Extend Surface',
    'reverse-normal': 'Reverse Normal',
    'surface-emboss': 'Surface Emboss',
  },
  ko: {
    'surface-patch': '곡면 패치',
    'extend-surface': '곡면 연장',
    'reverse-normal': '법선 반전',
    'surface-emboss': '곡면 엠보스',
  },
};

export function selectSurfaceToolCloseDropdown(
  toolId: string,
): SurfaceDropdownState {
  return {
    activeSplitMenuId: null,
    activeToolId: toolId,
  };
}

export function sanitizeSurfaceErrorMessage(rawMessage: string, locale: SurfaceLocale): string {
  const cleaned = rawMessage.replace(/\[VALUE\]/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (/extend surface/i.test(cleaned) && /positive/i.test(cleaned)) {
    return EXTEND_ERROR_MESSAGES[locale];
  }
  return cleaned;
}

export function getSurfaceToolLabel(locale: SurfaceLocale, toolId: string): string {
  return SURFACE_LABELS[locale][toolId] ?? toolId;
}
