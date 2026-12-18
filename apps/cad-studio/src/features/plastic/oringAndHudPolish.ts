import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../../i18n/studioI18n';

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

export function formatOringBodyTitle(
  rawTitle: string,
  localeInput?: string,
  hostDisplayName?: string,
): string {
  const locale = resolveLocale(localeInput);
  const base = studioT(locale, 'plastic.oring.grooveTitle');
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
    return studioT(locale, 'plastic.oring.widthPositive');
  }
  return raw
    ? formatOringBodyTitle(raw, locale)
    : studioT(locale, 'plastic.oring.invalidParam');
}

export interface HudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HudAnchorSide = 'topLeftBadge' | 'topRightViewCube';

function assertFiniteRect(rect: HudRect, label: string): void {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height)
  ) {
    throw new RangeError(`${label} coordinates and dimensions must be finite numbers.`);
  }
  if (rect.width < 0 || rect.height < 0) {
    throw new RangeError(`${label} width and height must be non-negative.`);
  }
}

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
  assertFiniteRect(hud, 'hud');
  assertFiniteRect(obstacle, 'obstacle');
  if (!Number.isFinite(gapPx) || gapPx < 0) {
    throw new RangeError(`HUD gapPx must be a finite non-negative number (received ${String(gapPx)}).`);
  }

  if (!intersects(hud, obstacle, gapPx)) {
    return { rect: hud, adjusted: false };
  }

  if (side === 'topLeftBadge') {
    return {
      rect: {
        ...hud,
        y: obstacle.y + obstacle.height + gapPx,
      },
      adjusted: true,
    };
  }

  const nextX = obstacle.x - hud.width - gapPx;
  return {
    rect: {
      ...hud,
      x: nextX < 0 ? 0 : nextX,
    },
    adjusted: true,
  };
}
