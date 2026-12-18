const EXTRUDE_REPLACEMENT: Record<'en' | 'ko', string> = { en: 'Extrude $1', ko: '돌출 $1' };
export type TextReliefLocale = 'en' | 'ko';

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

export const TEXT_RELIEF_LABELS: Record<TextReliefLocale, TextReliefLabels> = {
  en: {
    title: 'Text Relief',
    text: 'Text',
    fontFile: 'Font file',
    chooseFile: 'Choose File',
    emSize: 'Em size',
    curveTolerance: 'Curve tolerance',
    tracking: 'Tracking',
    baselineX: 'Baseline X',
    baselineY: 'Baseline Y',
    emboss: 'Emboss',
    deboss: 'Deboss',
    depth: 'Depth',
    recoverableBadgePrefix: 'Recoverable',
  },
  ko: {
    title: '텍스트 양각/음각',
    text: '텍스트',
    fontFile: '글꼴 파일',
    chooseFile: '파일 선택',
    emSize: '글자 크기(Em)',
    curveTolerance: '곡선 허용 오차',
    tracking: '자간',
    baselineX: '기준선 X',
    baselineY: '기준선 Y',
    emboss: '양각',
    deboss: '음각',
    depth: '깊이',
    recoverableBadgePrefix: '복구 가능',
  },
};

export type TextReliefRefusalCode =
  | 'UNSUPPORTED_FACE_WITH_HOLES'
  | 'REQUIRES_PLAIN_UPRIGHT_SLAB'
  | 'INVALID_TEXT_INPUT'
  | 'GENERIC_REFUSAL';

const TEXT_RELIEF_REFUSAL_MESSAGES: Record<
  TextReliefLocale,
  Record<TextReliefRefusalCode, string>
> = {
  en: {
    UNSUPPORTED_FACE_WITH_HOLES:
      'Text relief is currently supported only on plain planar slabs without holes.',
    REQUIRES_PLAIN_UPRIGHT_SLAB:
      'Text relief requires a single upright planar slab with line-only outer edges.',
    INVALID_TEXT_INPUT: 'Enter non-empty text and a positive depth/em size.',
    GENERIC_REFUSAL: 'Text relief could not be applied to the selected face.',
  },
  ko: {
    UNSUPPORTED_FACE_WITH_HOLES:
      '구멍이 없는 평면 슬래브에서만 텍스트 양각/음각을 지원합니다.',
    REQUIRES_PLAIN_UPRIGHT_SLAB:
      '텍스트 양각/음각은 직선 외곽의 단일 수직 평면 슬래브에서만 지원됩니다.',
    INVALID_TEXT_INPUT: '비어 있지 않은 텍스트와 양수의 깊이·글자 크기를 입력하세요.',
    GENERIC_REFUSAL: '선택한 면에 텍스트 양각/음각을 적용할 수 없습니다.',
  },
};

const FACE_ROLE_LABELS: Record<TextReliefLocale, Record<string, string>> = {
  en: {
    top: 'Top face',
    bottom: 'Bottom face',
    front: 'Front face',
    back: 'Back face',
    left: 'Left face',
    right: 'Right face',
    side: 'Side face',
  },
  ko: {
    top: '윗면',
    bottom: '아랫면',
    front: '앞면',
    back: '뒷면',
    left: '왼쪽 면',
    right: '오른쪽 면',
    side: '측면',
  },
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
  return TEXT_RELIEF_LABELS[resolveLocale(localeInput)];
}

export function evaluateTextReliefFaceEligibility(
  input: TextReliefEligibilityInput,
  localeInput?: string,
): TextReliefEligibilityResult {
  const locale = resolveLocale(localeInput);
  const messages = TEXT_RELIEF_REFUSAL_MESSAGES[locale];

  if (input.hasInnerLoopsOrHoles) {
    return {
      supported: false,
      code: 'UNSUPPORTED_FACE_WITH_HOLES',
      message: messages.UNSUPPORTED_FACE_WITH_HOLES,
    };
  }
  if (!input.isPlanarUprightSlab || input.hasCurvedOuterEdge) {
    return {
      supported: false,
      code: 'REQUIRES_PLAIN_UPRIGHT_SLAB',
      message: messages.REQUIRES_PLAIN_UPRIGHT_SLAB,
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
  const messages = TEXT_RELIEF_REFUSAL_MESSAGES[locale];
  const normalized = (rawReason ?? '').toLowerCase();

  if (hasHolesHint || normalized.includes('hole') || normalized.includes('inner loop')) {
    return {
      code: 'UNSUPPORTED_FACE_WITH_HOLES',
      message: messages.UNSUPPORTED_FACE_WITH_HOLES,
      requiresKernelDetails: false,
    };
  }
  if (
    normalized.includes('line-only upright slab') ||
    normalized.includes('profile relief requires')
  ) {
    return {
      code: 'REQUIRES_PLAIN_UPRIGHT_SLAB',
      message: messages.REQUIRES_PLAIN_UPRIGHT_SLAB,
      requiresKernelDetails: false,
    };
  }
  if (normalized.includes('invalid') || normalized.includes('positive') || normalized.includes('empty')) {
    return {
      code: 'INVALID_TEXT_INPUT',
      message: messages.INVALID_TEXT_INPUT,
      requiresKernelDetails: false,
    };
  }
  return {
    code: 'GENERIC_REFUSAL',
    message: messages.GENERIC_REFUSAL,
    requiresKernelDetails: false,
  };
}

export function formatTextReliefTargetDisplay(
  rawTarget: string,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const faceMap = FACE_ROLE_LABELS[locale];
  const cleaned = rawTarget
    .replace(/\s*\(b\d+\)\s*/gi, ' ')
    .replace(/\bExtrude\s+(\d+)\b/gi, EXTRUDE_REPLACEMENT[locale])
    .replace(/\bTop\s+face\b/gi, faceMap.top)
    .replace(/\bBottom\s+face\b/gi, faceMap.bottom)
    .replace(/\bFront\s+face\b/gi, faceMap.front)
    .replace(/\bBack\s+face\b/gi, faceMap.back)
    .replace(/\bLeft\s+face\b/gi, faceMap.left)
    .replace(/\bRight\s+face\b/gi, faceMap.right)
    .replace(/\bSide\s+face\b/gi, faceMap.side)
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

export function resolveRecoveryBadgeAndDepthInputLayout(
  badge: OverlayBox,
  depthInput: OverlayBox,
  minGapPx = 12,
): { badge: OverlayBox; depthInput: OverlayBox; shifted: boolean } {
  const gap = Number.isFinite(minGapPx) && minGapPx >= 0 ? minGapPx : 12;
  const horizontalOverlap =
    badge.x < depthInput.x + depthInput.width + gap &&
    badge.x + badge.width + gap > depthInput.x;
  const verticalOverlap =
    badge.y < depthInput.y + depthInput.height + gap &&
    badge.y + badge.height + gap > depthInput.y;

  if (!horizontalOverlap || !verticalOverlap) {
    return { badge, depthInput, shifted: false };
  }

  return {
    badge,
    depthInput: {
      ...depthInput,
      y: badge.y + badge.height + gap,
    },
    shifted: true,
  };
}
