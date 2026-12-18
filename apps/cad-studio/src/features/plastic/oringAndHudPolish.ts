export type OringHudLocale = 'en' | 'ko';

const ORING_GROOVE_TITLE: Record<OringHudLocale, string> = {
  en: 'O-ring groove',
  ko: 'O-링 홈',
};

const ORING_WIDTH_ERROR: Record<OringHudLocale, string> = {
  en: 'O-ring groove width must be greater than 0 mm.',
  ko: 'O-링 홈 너비는 0 mm보다 커야 합니다.',
};

const ORING_FALLBACK_ERROR: Record<OringHudLocale, string> = {
  en: 'Invalid O-ring groove parameter.',
  ko: 'O-링 홈 파라미터가 올바르지 않습니다.',
};

function resolveLocale(locale?: string): OringHudLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function formatOringBodyTitle(
  rawTitle: string,
  localeInput?: string,
  hostDisplayName?: string,
): string {
  const locale = resolveLocale(localeInput);
  const base = ORING_GROOVE_TITLE[locale];
  const cleanedHost = hostDisplayName?.trim();
  if (/o-?ring\s+in\s+[nb]\d+/i.test(rawTitle)) {
    return cleanedHost ? `${base} (${cleanedHost})` : base;
  }
  return rawTitle
    .replace(/\s*\([nb]\d+\)\s*/gi, ' ')
    .replace(/\b[nb]\d+\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatOringKernelError(
  rawError: string | null | undefined,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const raw = (rawError ?? '').trim();
  if (/groove\.width\s+must\s+be\s+positive/i.test(raw)) {
    return ORING_WIDTH_ERROR[locale];
  }
  return raw ? formatOringBodyTitle(raw, locale) : ORING_FALLBACK_ERROR[locale];
}

export interface HudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HudAnchorSide = 'topLeftBadge' | 'topRightViewCube';

function intersects(a: HudRect, b: HudRect, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

export function resolvePlasticSheetHudPosition(
  hud: HudRect,
  obstacle: HudRect,
  side: HudAnchorSide,
  gapPx = 12,
): { rect: HudRect; adjusted: boolean } {
  const gap = Number.isFinite(gapPx) && gapPx >= 0 ? gapPx : 12;
  if (!intersects(hud, obstacle, gap)) {
    return { rect: hud, adjusted: false };
  }

  if (side === 'topLeftBadge') {
    return {
      rect: {
        ...hud,
        y: obstacle.y + obstacle.height + gap,
      },
      adjusted: true,
    };
  }

  return {
    rect: {
      ...hud,
      x: Math.max(0, obstacle.x - hud.width - gap),
    },
    adjusted: true,
  };
}
