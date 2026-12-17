import enJson from './locales/en.json';
import koJson from './locales/ko.json';

export type StudioLocale = 'en' | 'ko';

const RECOVERY_RETURN_EN = {
  'recovery.savedTitle': 'Last saved document ({time})',
  'recovery.savedHint': 'Return to your last saved working document ({fileName}).',
  'recovery.reopen': 'Return to document',
} as const;

const RECOVERY_RETURN_KO: Record<keyof typeof RECOVERY_RETURN_EN, string> = {
  'recovery.savedTitle': '최근 저장 문서 ({time})',
  'recovery.savedHint': '직전에 저장한 작업 문서({fileName})로 바로 복귀할 수 있습니다.',
  'recovery.reopen': '문서로 복귀',
};

const EN_EXTRA_MESSAGES = {
  'diagnostic.shellRegionsSharp.title': 'Shell cannot cross a sharp transition edge',
  'diagnostic.shellRegionsSharp.hint': 'Apply Shell before Fillet or Chamfer, choose a different face to open, reduce wall thickness, or select the whole body for a closed Shell.',
  'diagnostic.shellRegionsSharp.badge': 'Sharp edge limit',
  'diagnostic.shellOpeningLimit.title': 'This opening reaches a Shell limit',
  'diagnostic.shellOpeningLimit.hint': 'Cancel Shell, then select another face to open or select the body to try a closed Shell.',
  'diagnostic.shellNotClosed.title': 'Shell could not close the offset cavity',
  'diagnostic.shellNotClosed.hint': 'Reduce the wall thickness, apply Shell before Fillet or Chamfer, or select another opening face.',
  'diagnostic.shellNotClosed.badge': 'Shell offset limit',
  'params.drivenStaleBadge': 'Stale',
  'params.drivenFreshBadge': 'Driven',
  'params.drivenStalePendingHint': 'Model changed — pending re-evaluation.',
  'clearance.promoteVariable': 'Promote',
  'clearance.promoteNamePlaceholder': 'gap_mm',
  'clearance.promoteAria': 'Promote gap to parameter',
  'fillet.rejectedEdgesHint': 'Picked edges stay selected so you can lower the radius, or clear them below.',
  'fillet.clearPickedEdges': 'Clear picked edges ({count})',
  'direct.selectAllSurfaces': 'Select all surfaces ({count})',
  'numberRange.screwWinding': 'Nonzero turn from −{limit}° to +{limit}° within the model range',
  'numberRange.screwTurns': 'Positive pitch within the model range, with an axial advance above {tolerance} mm',
  'numberRange.signedAngleNonzero': 'Nonzero turn from −{limit}° to +{limit}°',
  'numberRange.signedAngle': 'From −{limit}° to +{limit}°',
  'numberRange.pipeAngle': 'Greater than 0° and at most 180°',
  'numberRange.scaleFactor': 'Unitless factor · greater than 0 and at most 1000',
  'numberRange.draftAngle': 'Greater than −45° and less than 45°, excluding 0°',
  'numberRange.chamferAngle': 'Greater than 0° and less than 90°',
  'numberRange.threadLength': '0 mm or greater · use 0 for the whole face',
  'numberRange.nonnegativeMm': '0 mm or greater',
  'numberRange.nonnegative': '0 mm or greater · use 0 for the same radius',
  'numberRange.openUnit': 'Unitless section shape · greater than 0 and less than 1',
  'numberRange.smoothTurnWidth': 'Greater than {min} mm and at most {max} mm',
  'numberRange.alignGap': 'From −{limit} to {limit} mm',
  'numberRange.alignSpin': 'From −360° to 360°',
  'numberRange.positive': 'Greater than 0 mm',
  'numberRange.nonzero': 'Any number except 0 mm',
  'sketch.equationCurve.finiteBounds': 'Enter finite bounds and non-empty formulas for the equation curve.',
  'sketch.equationCurve.unknownIdentifier': 'Unknown identifier: {name}',
  'sketch.equationCurve.unexpectedEnd': 'Unexpected end of expression.',
  'sketch.equationCurve.unclosedParen': 'Unclosed parenthesis in expression.',
  'sketch.equationCurve.invalidBounds': 'Start bound must be less than end bound.',
  'sketch.equationCurve.nonFiniteResult': 'Expression result is not a finite number.',
  'diagnostic.badge.selection': 'Selection',
  'diagnostic.validation.unknownParameter': 'Unknown parameter: {name}',
  'diagnostic.validation.holeMissesBody': 'The hole misses the body',
  'diagnostic.validation.holeMoveOntoFace': 'Move the hole onto the face.',
  'diagnostic.validation.pickFace': 'Select a face',
  'diagnostic.validation.enterFiniteNumber': 'Enter a finite number.',
  'diagnostic.field.radius': 'Radius',
  'diagnostic.field.endRadius': 'End radius',
  'diagnostic.field.distance': 'Distance',
  'diagnostic.field.distance2': 'Distance 2',
  'diagnostic.field.diameter': 'Diameter',
  'diagnostic.field.length': 'Length',
  'diagnostic.field.thickness': 'Thickness',
  'diagnostic.field.wallThickness': 'Wall thickness',
  'diagnostic.field.angle': 'Angle',
  'diagnostic.field.depth': 'Depth',
  'diagnostic.field.width': 'Width',
  'diagnostic.field.height': 'Height',
  'diagnostic.field.pitch': 'Pitch',
  'diagnostic.field.scaleFactor': 'Scale factor',
  'diagnostic.field.factor': 'Factor',
  'diagnostic.field.offset': 'Offset',
  'diagnostic.field.count': 'Count',
  'diagnostic.field.clearance': 'Clearance',
  'diagnostic.field.draftAngle': 'Draft angle',
  'diagnostic.field.bendRadius': 'Bend radius',
  'diagnostic.field.legSize': 'Leg size',
  'diagnostic.field.holeDiameter': 'Hole diameter',
  'diagnostic.field.drillDepth': 'Drill depth',
} as const;

const KO_EXTRA_MESSAGES: Record<keyof typeof EN_EXTRA_MESSAGES, string> = {
  'diagnostic.shellRegionsSharp.title': '날카로운 경계 모서리가 있어 쉘을 적용할 수 없습니다',
  'diagnostic.shellRegionsSharp.hint': '필렛·모따기를 적용하기 전에 먼저 쉘을 실행하거나, 다른 면을 개구면으로 선택하고 벽 두께를 줄이거나 바디 전체를 선택해 닫힌 쉘을 시도하세요.',
  'diagnostic.shellRegionsSharp.badge': '경계 모서리 제한',
  'diagnostic.shellOpeningLimit.title': '선택한 개구면이 쉘 생성 한계에 도달했습니다',
  'diagnostic.shellOpeningLimit.hint': '쉘을 취소한 뒤 다른 면을 개구면으로 선택하거나, 바디 전체를 선택해 닫힌 쉘을 시도하세요.',
  'diagnostic.shellNotClosed.title': '쉘 내부 오프셋 면을 닫을 수 없습니다',
  'diagnostic.shellNotClosed.hint': '벽 두께를 줄이거나 필렛·모따기 전에 쉘을 먼저 적용하고, 다른 개구면을 선택해 다시 시도하세요.',
  'diagnostic.shellNotClosed.badge': '오프셋 제한',
  'params.drivenStaleBadge': '낡음',
  'params.drivenFreshBadge': '측정됨',
  'params.drivenStalePendingHint': '모델이 변경되어 재계산 대기 중입니다.',
  'clearance.promoteVariable': '변수화',
  'clearance.promoteNamePlaceholder': '틈새 변수명',
  'clearance.promoteAria': '틈새 측정값을 파라미터로 승격',
  'fillet.rejectedEdgesHint': '반지름을 낮춰 재시도할 수 있도록 선택한 모서리를 유지했습니다. 아래에서 한 번에 해제할 수 있습니다.',
  'fillet.clearPickedEdges': '선택 모서리 모두 해제 ({count})',
  'direct.selectAllSurfaces': '곡면 전체 선택 ({count})',
  'numberRange.screwWinding': '모델 범위 내 −{limit}° ~ +{limit}° (0° 제외)',
  'numberRange.screwTurns': '모델 범위 내 양수 피치 (축 방향 전진 {tolerance} mm 초과)',
  'numberRange.signedAngleNonzero': '0° 제외 −{limit}° ~ +{limit}°',
  'numberRange.signedAngle': '−{limit}° ~ +{limit}°',
  'numberRange.pipeAngle': '0° 초과 180° 이하',
  'numberRange.scaleFactor': '단위 없는 배율 · 0 초과 1000 이하',
  'numberRange.draftAngle': '−45° 초과 45° 미만 (0° 제외)',
  'numberRange.chamferAngle': '0° 초과 90° 미만',
  'numberRange.threadLength': '0 mm 이상 · 0 입력 시 전체 면 적용',
  'numberRange.nonnegativeMm': '0 mm 이상',
  'numberRange.nonnegative': '0 mm 이상 · 0 입력 시 동일 반지름',
  'numberRange.openUnit': '단위 없는 단면 형상 · 0 초과 1 미만',
  'numberRange.smoothTurnWidth': '{min} mm 초과 {max} mm 이하',
  'numberRange.alignGap': '−{limit} ~ {limit} mm',
  'numberRange.alignSpin': '−360° ~ 360°',
  'numberRange.positive': '0 mm보다 큰 값',
  'numberRange.nonzero': '0 mm를 제외한 숫자',
  'sketch.equationCurve.finiteBounds': '수식 곡선에 유한한 범위와 비어 있지 않은 수식을 입력하세요.',
  'sketch.equationCurve.unknownIdentifier': '알 수 없는 식별자: {name}',
  'sketch.equationCurve.unexpectedEnd': '수식이 완전하지 않습니다.',
  'sketch.equationCurve.unclosedParen': '닫히지 않은 괄호가 있습니다.',
  'sketch.equationCurve.invalidBounds': '시작 값은 끝 값보다 작아야 합니다.',
  'sketch.equationCurve.nonFiniteResult': '수식 계산 결과가 유한한 숫자가 아닙니다.',
  'diagnostic.badge.selection': '선택',
  'diagnostic.validation.unknownParameter': '알 수 없는 파라미터: {name}',
  'diagnostic.validation.holeMissesBody': '구멍이 바디를 벗어났습니다',
  'diagnostic.validation.holeMoveOntoFace': '구멍 위치를 바디 면 안쪽으로 옮겨 주세요.',
  'diagnostic.validation.pickFace': '면을 선택하세요',
  'diagnostic.validation.enterFiniteNumber': '유한한 숫자를 입력하세요.',
  'diagnostic.field.radius': '반지름',
  'diagnostic.field.endRadius': '끝 반지름',
  'diagnostic.field.distance': '거리',
  'diagnostic.field.distance2': '거리 2',
  'diagnostic.field.diameter': '지름',
  'diagnostic.field.length': '길이',
  'diagnostic.field.thickness': '두께',
  'diagnostic.field.wallThickness': '벽 두께',
  'diagnostic.field.angle': '각도',
  'diagnostic.field.depth': '깊이',
  'diagnostic.field.width': '너비',
  'diagnostic.field.height': '높이',
  'diagnostic.field.pitch': '피치',
  'diagnostic.field.scaleFactor': '배율',
  'diagnostic.field.factor': '배율',
  'diagnostic.field.offset': '오프셋',
  'diagnostic.field.count': '개수',
  'diagnostic.field.clearance': '틈새',
  'diagnostic.field.draftAngle': '구배 각도',
  'diagnostic.field.bendRadius': '굽힘 반지름',
  'diagnostic.field.legSize': '다리 크기',
  'diagnostic.field.holeDiameter': '구멍 지름',
  'diagnostic.field.drillDepth': '드릴 깊이',
};

export type StudioMessageKey =
  | keyof typeof enJson
  | keyof typeof RECOVERY_RETURN_EN
  | keyof typeof EN_EXTRA_MESSAGES;
export type StudioI18nKey = StudioMessageKey;

const EN_MESSAGES: Record<StudioMessageKey, string> = {
  ...enJson,
  ...RECOVERY_RETURN_EN,
  ...EN_EXTRA_MESSAGES,
};
const KO_MESSAGE_OVERRIDES: Partial<Record<StudioMessageKey, string>> = {
  'viewport.pickAll': '필터: 전체',
  'measure.pickHintChangeFilter': ' 면·모서리·정점을 모두 선택하려면 선택 필터를 필터: 전체로 바꾸세요.',
};

const KO_MESSAGES: Record<StudioMessageKey, string> = {
  ...koJson,
  ...RECOVERY_RETURN_KO,
  ...KO_EXTRA_MESSAGES,
  ...KO_MESSAGE_OVERRIDES,
};

export const STUDIO_I18N_DICTIONARY: Record<StudioLocale, Record<StudioMessageKey, string>> = Object.freeze({
  en: EN_MESSAGES,
  ko: KO_MESSAGES,
});

export const STUDIO_LOCALE_STORAGE_KEY = 'barocss.studio.locale.v1';

const localeListeners = new Set<(locale: StudioLocale) => void>();

export function isMacRuntimePlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const plat = (navigator as { userAgentData?: { platform?: string }; platform?: string }).userAgentData?.platform
    ?? navigator.platform
    ?? navigator.userAgent
    ?? '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

/**
 * Replaces macOS modifier glyphs (`⌘`, `⌥`, `⇧`, `⌃`, `↵`, `⌫`) with crisp ASCII key labels
 * on Linux / Windows so fonts without Apple-glyph coverage never show tofu (`⊠`) (#538).
 */
export function adaptShortcutGlyphsForPlatform(text: string, isMac: boolean = isMacRuntimePlatform()): string {
  if (isMac || !/[⌘⌥⇧⌃↵⌫]/.test(text)) return text;
  return text
    .replace(/⇧⌘([A-Za-z0-9])/g, 'Ctrl+Shift+$1')
    .replace(/⌥⌘([A-Za-z0-9])/g, 'Ctrl+Alt+$1')
    .replace(/⌥\+⌘\+/g, 'Ctrl+Alt+')
    .replace(/⌘↵/g, 'Ctrl+Enter')
    .replace(/⇧⌫/g, 'Shift+Del')
    .replace(/⌘([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌥([A-Za-z0-9])/g, 'Alt+$1')
    .replace(/⇧([A-Za-z0-9])/g, 'Shift+$1')
    .replace(/⌃([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌘/g, 'Ctrl')
    .replace(/⌥/g, 'Alt')
    .replace(/⇧/g, 'Shift')
    .replace(/⌃/g, 'Ctrl')
    .replace(/↵/g, 'Enter')
    .replace(/⌫/g, 'Del');
}

export function t(
  locale: StudioLocale,
  key: StudioMessageKey,
  params?: Record<string, string | number>,
): string {
  const dict = STUDIO_I18N_DICTIONARY[locale] ?? STUDIO_I18N_DICTIONARY.en;
  let template = dict[key] ?? STUDIO_I18N_DICTIONARY.en[key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
    }
  }
  return adaptShortcutGlyphsForPlatform(template);
}

const DIAGNOSTIC_CODE_MAP: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  NON_MANIFOLD: 'diag.nonManifold',
  SELF_INTERSECTION: 'diag.selfIntersection',
  ZERO_THICKNESS: 'diag.zeroThickness',
  OPEN_PROFILE: 'diag.openProfile',
  OVER_CONSTRAINED: 'diag.overConstrained',
  UNDER_CONSTRAINED: 'diag.underConstrained',
  FILLET_RADIUS_TOO_LARGE: 'diag.filletRadiusTooLarge',
  SHELL_FAILED: 'diag.shellFailed',
  BOOLEAN_FAILED: 'diag.booleanFailed',
  MATE_CONFLICT: 'diag.mateConflict',
  MISSING_REFERENCE: 'diag.missingReference',
  REBUILD_FAILED: 'diag.rebuildFailed',
});

export function formatKernelDiagnostic(
  locale: StudioLocale,
  code: string,
  params?: Record<string, string | number>,
  fallbackMessage?: string,
): string {
  const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const key = DIAGNOSTIC_CODE_MAP[normalized];
  if (key) {
    return t(locale, key, params);
  }
  if (fallbackMessage) return fallbackMessage;
  return t(locale, 'diag.rebuildFailed', { detail: code });
}

export interface I18nParityReport {
  readonly baseLocale: StudioLocale;
  readonly targetLocale: StudioLocale;
  readonly missingInTarget: readonly string[];
  readonly extraInTarget: readonly string[];
  readonly emptyInTarget: readonly string[];
  readonly ok: boolean;
}

export function findMissingI18nKeys(
  baseLocale: StudioLocale = 'en',
  targetLocale: StudioLocale = 'ko',
): I18nParityReport {
  const baseDict = STUDIO_I18N_DICTIONARY[baseLocale];
  const targetDict = STUDIO_I18N_DICTIONARY[targetLocale];
  const baseKeys = Object.keys(baseDict);
  const targetKeys = Object.keys(targetDict);
  const baseSet = new Set(baseKeys);
  const targetSet = new Set(targetKeys);

  const missingInTarget = baseKeys.filter((k) => !targetSet.has(k));
  const extraInTarget = targetKeys.filter((k) => !baseSet.has(k));
  const emptyInTarget = targetKeys.filter(
    (k) => String((targetDict as Record<string, string>)[k] ?? '').trim().length === 0,
  );

  return {
    baseLocale,
    targetLocale,
    missingInTarget,
    extraInTarget,
    emptyInTarget,
    ok: missingInTarget.length === 0 && extraInTarget.length === 0 && emptyInTarget.length === 0,
  };
}

export function loadStudioLocale(): StudioLocale {
  if (typeof window === 'undefined' || !window.localStorage) return 'en';
  try {
    const saved = window.localStorage.getItem(STUDIO_LOCALE_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function saveStudioLocale(locale: StudioLocale): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STUDIO_LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of localeListeners) {
    listener(locale);
  }
}

export function subscribeStudioLocale(listener: (locale: StudioLocale) => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}
