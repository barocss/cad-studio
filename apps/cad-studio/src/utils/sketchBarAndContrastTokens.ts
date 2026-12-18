export type SketchThemeLocale = 'en' | 'ko';

export type StudioThemeMode = 'light' | 'dark';

export interface SketchTopBarLabels {
  readonly cancelLabel: string;
  readonly extrudeNowTooltip: string;
  readonly extrudeOptionsTooltip: string;
}

export interface ThemeContrastTokens {
  readonly disabledButtonClass: string;
  readonly activeToggleClass: string;
  readonly statusPillClass: string;
}

export const SKETCH_TOP_BAR_LABELS: Record<SketchThemeLocale, SketchTopBarLabels> = {
  en: {
    cancelLabel: 'Cancel Esc',
    extrudeNowTooltip: 'Extrude immediately with default depth (Ctrl+Shift+E)',
    extrudeOptionsTooltip: 'Open Extrude options panel (Shift+E)',
  },
  ko: {
    cancelLabel: '취소 Esc',
    extrudeNowTooltip: '기본 깊이로 바로 돌출 (Ctrl+Shift+E)',
    extrudeOptionsTooltip: '돌출 옵션 패널 열기 (Shift+E)',
  },
};

export const THEME_CONTRAST_TOKENS: Record<StudioThemeMode, ThemeContrastTokens> = {
  light: {
    disabledButtonClass: 'text-slate-500 bg-slate-100 border border-slate-300',
    activeToggleClass: 'text-white bg-blue-600 border border-blue-700',
    statusPillClass: 'bg-white/85 text-slate-800 backdrop-blur-sm border border-slate-200 rounded-full px-2.5 py-0.5',
  },
  dark: {
    disabledButtonClass: 'text-slate-300/75 bg-slate-800/80 border border-slate-600',
    activeToggleClass: 'text-white bg-sky-500 border border-sky-300',
    statusPillClass: 'bg-slate-900/85 text-slate-100 backdrop-blur-sm border border-slate-700 rounded-full px-2.5 py-0.5',
  },
};

export function formatSingleSnapBadge(
  snapStepMm: number,
  locale: SketchThemeLocale = 'en',
): string {
  const safeStep = Number.isFinite(snapStepMm) && snapStepMm > 0 ? snapStepMm : 0.5;
  const formatted = Number.isInteger(safeStep) ? String(safeStep) : String(safeStep);
  const prefix: Record<SketchThemeLocale, string> = {
    en: 'Snap',
    ko: '스냅',
  };
  return `${prefix[locale]} ${formatted} mm`;
}

export function resolvePlanePickerTopOffsetPx(
  hasRecoveryBanner: boolean,
): number {
  return hasRecoveryBanner ? 56 : 16;
}
