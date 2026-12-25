import { t as studioT, type StudioLocale, type StudioI18nKey } from '../../i18n/studioI18n.ts';

export type TextReliefLocale = StudioLocale;

export interface TextReliefLabels {
  title: string;
  text: string;
  fontFile: string;
  chooseFile: string;
  emSize: string;
  curveTolerance: string;
  tracking: string;
  baselineX: string;
  baselineY: string;
  emboss: string;
  deboss: string;
  depth: string;
  recoverableBadgePrefix: string;
}

export type TextReliefRefusalCode =
  | 'UNSUPPORTED_FACE_WITH_HOLES'
  | 'REQUIRES_PLAIN_UPRIGHT_SLAB'
  | 'INVALID_TEXT_INPUT'
  | 'MISSING_GLYPH'
  | 'GENERIC_REFUSAL';

const TEXT_RELIEF_REFUSAL_KEYS: Record<TextReliefRefusalCode, StudioI18nKey> = {
  UNSUPPORTED_FACE_WITH_HOLES: 'plastic.textRelief.refusal.holes',
  REQUIRES_PLAIN_UPRIGHT_SLAB: 'plastic.textRelief.refusal.uprightSlab',
  INVALID_TEXT_INPUT: 'plastic.textRelief.refusal.invalidInput',
  MISSING_GLYPH: 'plastic.textRelief.refusal.missingGlyph',
  GENERIC_REFUSAL: 'plastic.textRelief.refusal.generic',
};

export interface TextReliefEligibilityInput {
  hasInnerLoopsOrHoles: boolean;
  isPlanarUprightSlab: boolean;
  hasCurvedOuterEdge: boolean;
}

export interface TextReliefEligibilityResult {
  supported: boolean;
  code: TextReliefRefusalCode | null;
  message: string | null;
}

export interface OverlayBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveLocale(locale: string | undefined): TextReliefLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function getTextReliefLabels(localeInput?: string): TextReliefLabels {
  const locale = resolveLocale(localeInput);
  return {
    title: studioT(locale, 'plastic.textRelief.title'),
    text: studioT(locale, 'plastic.textRelief.text'),
    fontFile: studioT(locale, 'plastic.textRelief.fontFile'),
    chooseFile: studioT(locale, 'plastic.textRelief.chooseFile'),
    emSize: studioT(locale, 'plastic.textRelief.emSize'),
    curveTolerance: studioT(locale, 'plastic.textRelief.curveTolerance'),
    tracking: studioT(locale, 'plastic.textRelief.tracking'),
    baselineX: studioT(locale, 'plastic.textRelief.baselineX'),
    baselineY: studioT(locale, 'plastic.textRelief.baselineY'),
    emboss: studioT(locale, 'plastic.textRelief.emboss'),
    deboss: studioT(locale, 'plastic.textRelief.deboss'),
    depth: studioT(locale, 'plastic.textRelief.depth'),
    recoverableBadgePrefix: studioT(locale, 'plastic.textRelief.recoverableBadgePrefix'),
  };
}

export function evaluateTextReliefFaceEligibility(
  input: TextReliefEligibilityInput,
  localeInput?: string,
): TextReliefEligibilityResult {
  const locale = resolveLocale(localeInput);

  if (input.hasInnerLoopsOrHoles) {
    return {
      supported: false,
      code: 'UNSUPPORTED_FACE_WITH_HOLES',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.UNSUPPORTED_FACE_WITH_HOLES),
    };
  }
  if (!input.isPlanarUprightSlab || input.hasCurvedOuterEdge) {
    return {
      supported: false,
      code: 'REQUIRES_PLAIN_UPRIGHT_SLAB',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.REQUIRES_PLAIN_UPRIGHT_SLAB),
    };
  }
  return {
    supported: true,
    code: null,
    message: null,
  };
}

export function translateTextReliefKernelRefusal(
  rawReason: string | null | undefined,
  localeInput?: string,
  hasHolesHint = false,
): { code: TextReliefRefusalCode; message: string; requiresKernelDetails: boolean } {
  const locale = resolveLocale(localeInput);
  const normalized = (rawReason ?? '').toLowerCase();

  if (hasHolesHint || normalized.includes('hole') || normalized.includes('inner loop')) {
    return {
      code: 'UNSUPPORTED_FACE_WITH_HOLES',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.UNSUPPORTED_FACE_WITH_HOLES),
      requiresKernelDetails: false,
    };
  }
  if (
    normalized.includes('line-only upright slab') ||
    normalized.includes('profile relief requires')
  ) {
    return {
      code: 'REQUIRES_PLAIN_UPRIGHT_SLAB',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.REQUIRES_PLAIN_UPRIGHT_SLAB),
      requiresKernelDetails: false,
    };
  }
  if (
    normalized.includes('no glyph') ||
    normalized.includes('unicode scalar') ||
    normalized.includes('missing glyph')
  ) {
    return {
      code: 'MISSING_GLYPH',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.MISSING_GLYPH),
      requiresKernelDetails: false,
    };
  }
  if (normalized.includes('invalid') || normalized.includes('positive') || normalized.includes('empty')) {
    return {
      code: 'INVALID_TEXT_INPUT',
      message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.INVALID_TEXT_INPUT),
      requiresKernelDetails: false,
    };
  }
  return {
    code: 'GENERIC_REFUSAL',
    message: studioT(locale, TEXT_RELIEF_REFUSAL_KEYS.GENERIC_REFUSAL),
    requiresKernelDetails: false,
  };
}

export function formatTextReliefTargetDisplay(
  rawTarget: string,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const cleaned = rawTarget
    .replace(/\s*\(b\d+\)\s*/gi, ' ')
    .replace(/\bExtrude\s+(\d+)\b/gi, studioT(locale, 'plastic.extrudeLabel'))
    .replace(/\bTop\s+face\b/gi, studioT(locale, 'plastic.face.top'))
    .replace(/\bBottom\s+face\b/gi, studioT(locale, 'plastic.face.bottom'))
    .replace(/\bFront\s+face\b/gi, studioT(locale, 'plastic.face.front'))
    .replace(/\bBack\s+face\b/gi, studioT(locale, 'plastic.face.back'))
    .replace(/\bLeft\s+face\b/gi, studioT(locale, 'plastic.face.left'))
    .replace(/\bRight\s+face\b/gi, studioT(locale, 'plastic.face.right'))
    .replace(/\bSide\s+face\b/gi, studioT(locale, 'plastic.face.side'))
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

export function resolveRecoveryBadgeAndDepthInputLayout(
  badge: OverlayBox,
  depthInput: OverlayBox,
  minGapPx = 12,
): { badge: OverlayBox; depthInput: OverlayBox; shifted: boolean } {
  if (!Number.isFinite(minGapPx) || minGapPx < 0) {
    throw new RangeError('minGapPx must be a finite non-negative number.');
  }

  const horizontalOverlap =
    badge.x < depthInput.x + depthInput.width + minGapPx &&
    badge.x + badge.width + minGapPx > depthInput.x;
  const verticalOverlap =
    badge.y < depthInput.y + depthInput.height + minGapPx &&
    badge.y + badge.height + minGapPx > depthInput.y;

  if (!horizontalOverlap || !verticalOverlap) {
    return { badge, depthInput, shifted: false };
  }

  return {
    badge,
    depthInput: {
      ...depthInput,
      y: badge.y + badge.height + minGapPx,
    },
    shifted: true,
  };
}
