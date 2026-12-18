export type SheetSurfaceLocale = 'en' | 'ko';

const EDGE_NOT_SHEET_MESSAGES: Record<SheetSurfaceLocale, string> = {
  en: 'Select a sheet-metal bend corner edge to apply a corner relief.',
  ko: '코너 릴리프는 판금 굽힘 모서리에서만 적용할 수 있습니다.',
};

const SHEET_SURFACE_FALLBACK: Record<SheetSurfaceLocale, string> = {
  en: 'This operation is not supported on the selected edge or face.',
  ko: '선택한 모서리 또는 면에서는 이 작업을 수행할 수 없습니다.',
};

function resolveLocale(locale?: string): SheetSurfaceLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function sanitizeSheetSurfaceError(
  rawMessage: string | null | undefined,
  localeInput?: string,
): { code: 'EDGE_NOT_SHEET' | 'SANITIZED'; message: string } {
  const locale = resolveLocale(localeInput);
  const raw = (rawMessage ?? '').trim();

  if (/EDGE_NOT_SHEET/i.test(raw)) {
    return {
      code: 'EDGE_NOT_SHEET',
      message: EDGE_NOT_SHEET_MESSAGES[locale],
    };
  }

  const cleaned = raw
    .replace(/\b[nb]\d+(?:\.[a-z0-9]+)+\|[nb]\d+(?:\.[a-z0-9]+)+\b/gi, '')
    .replace(/\s*\(b\d+\)\s*/gi, ' ')
    .replace(/\bb\d+\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    code: 'SANITIZED',
    message: cleaned || SHEET_SURFACE_FALLBACK[locale],
  };
}

export function computePerforateDialogHeight(
  baseBodyHeightPx: number,
  reservedErrorSlotHeightPx = 56,
  errorVisible = false,
): { totalHeightPx: number; layoutShifted: false; errorVisible: boolean } {
  const safeBase = Math.max(120, baseBodyHeightPx);
  const safeSlot = Math.max(40, reservedErrorSlotHeightPx);
  return {
    totalHeightPx: safeBase + safeSlot,
    layoutShifted: false,
    errorVisible,
  };
}

export interface OverlayBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolveCpuBadgeClearOfOriginGizmo(
  cpuBadge: OverlayBoxRect,
  gizmo: OverlayBoxRect,
  marginPx = 12,
): { rect: OverlayBoxRect; adjusted: boolean } {
  const gap = Number.isFinite(marginPx) && marginPx >= 0 ? marginPx : 12;
  const overlapX =
    cpuBadge.x < gizmo.x + gizmo.width + gap &&
    cpuBadge.x + cpuBadge.width + gap > gizmo.x;
  const overlapY =
    cpuBadge.y < gizmo.y + gizmo.height + gap &&
    cpuBadge.y + cpuBadge.height + gap > gizmo.y;

  if (!overlapX || !overlapY) {
    return { rect: cpuBadge, adjusted: false };
  }

  return {
    rect: {
      ...cpuBadge,
      x: gizmo.x + gizmo.width + gap,
    },
    adjusted: true,
  };
}
