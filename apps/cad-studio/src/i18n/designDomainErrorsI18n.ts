import type { StudioLocale } from './studioI18n';

const DESIGN_DOMAIN_EN_MESSAGES = {
  'cage.readiness.notEditing': 'Start editing a cage before applying.',
  'cage.readiness.gizmoDragging': 'Finish moving the gizmo before applying.',
  'cage.readiness.pendingEval': 'Checking this cage before applying. Wait for evaluation to finish.',
  'cage.readiness.evalErrorFallback': 'This cage could not be evaluated. Adjust it or undo the last step before applying.',
  'cage.readiness.ready': 'This cage has finished evaluation and can be applied.',

  'cage.loop.invalidRatio': 'Enter a ratio greater than 0 and less than 1.',
  'cage.loop.zeroLengthEdge': 'The loop crosses a zero-length or invalid edge.',
  'cage.slide.invalidRatio': 'Enter a ratio greater than −1 and less than 1.',

  'meshCircle.resetFirst': 'Reset before choosing another set of three points.',
  'meshCircle.sameBaseBody': 'Choose three vertices on the same current base body.',
  'meshCircle.differentVertex': 'Choose a different welded vertex.',
  'meshCircle.baseMeshUnavailable': 'Current unmodified base mesh is unavailable. Close section or preview and wait for evaluation.',
  'meshCircle.selectEvaluatedVertex': 'Select a visible evaluated welded mesh vertex.',
  'meshCircle.noVertexAuthority': 'This endpoint has no current welded mesh vertex authority.',
  'meshCircle.stlCornersUnavailable': 'Original STL corners are unavailable for this endpoint.',

  'subd.error.insetFailed': 'Could not preview cage inset with the entered distance.',
  'subd.error.bevelFailed': 'Could not preview cage bevel with the entered ratio.',
  'subd.error.thickenFailed': 'Could not preview cage thicken with the entered thickness.',
  'subd.error.flattenFailed': 'Could not flatten the selected cage vertices.',
  'subd.error.loopFailed': 'Could not insert an edge loop at the entered ratio.',
  'subd.error.slideFailed': 'Could not slide the selected cage elements.',
  'subd.error.gizmoFailed': 'Could not update the SubD cage transform.',
  'mesh.error.repairFailed': 'Could not complete mesh repair or decimation.',
  'mesh.error.importFailed': 'Could not import the selected mesh file.',
  'sheet.error.bendTreeFailed': 'Could not evaluate the sheet-metal bend tree.',
  'sheet.error.cornerReliefFailed': 'Could not compute the sheet-metal corner relief.',
  'sheet.error.nestFailed': 'Could not compute sheet-metal nesting layout.',
  'surface.error.laceZMapFailed': 'Could not compute surface lace Z-map preview.',
  'drawing.error.projectionFailed': 'Could not generate the 2D drawing sheet projection.',
} as const;

export type DesignDomainI18nKey = keyof typeof DESIGN_DOMAIN_EN_MESSAGES;

const DESIGN_DOMAIN_KO_MESSAGES: Record<DesignDomainI18nKey, string> = {
  'cage.readiness.notEditing': '적용하기 전에 케이지 편집을 시작하세요.',
  'cage.readiness.gizmoDragging': '적용하기 전에 기즈모 이동을 완료하세요.',
  'cage.readiness.pendingEval': '적용 전 케이지를 검사 중입니다. 평가가 끝날 때까지 기다려 주세요.',
  'cage.readiness.evalErrorFallback': '이 케이지를 평가할 수 없습니다. 적용하기 전에 형상을 조정하거나 마지막 단계를 되돌리세요.',
  'cage.readiness.ready': '케이지 평가가 완료되어 적용할 수 있습니다.',

  'cage.loop.invalidRatio': '0보다 크고 1보다 작은 비율을 입력하세요.',
  'cage.loop.zeroLengthEdge': '루프가 길이가 0이거나 유효하지 않은 모서리를 지납니다.',
  'cage.slide.invalidRatio': '−1보다 크고 1보다 작은 비율을 입력하세요.',

  'meshCircle.resetFirst': '새 3점을 선택하기 전에 먼저 초기화하세요.',
  'meshCircle.sameBaseBody': '현재 기준 바디와 동일한 바디에서 정점 3개를 선택하세요.',
  'meshCircle.differentVertex': '서로 다른 결합 정점을 선택하세요.',
  'meshCircle.baseMeshUnavailable': '현재 원본 기준 메쉬를 사용할 수 없습니다. 단면이나 미리보기를 닫고 평가를 기다려 주세요.',
  'meshCircle.selectEvaluatedVertex': '표시 중인 평가된 결합 메쉬 정점을 선택하세요.',
  'meshCircle.noVertexAuthority': '이 끝점에는 유효한 결합 메쉬 정점 정보가 없습니다.',
  'meshCircle.stlCornersUnavailable': '이 끝점에서는 원본 STL 모서리 정보를 사용할 수 없습니다.',

  'subd.error.insetFailed': '입력한 거리로 케이지 인셋 미리보기를 생성할 수 없습니다.',
  'subd.error.bevelFailed': '입력한 비율로 케이지 베벨 미리보기를 생성할 수 없습니다.',
  'subd.error.thickenFailed': '입력한 두께로 케이지 두께 주기 미리보기를 생성할 수 없습니다.',
  'subd.error.flattenFailed': '선택한 케이지 정점을 평탄화할 수 없습니다.',
  'subd.error.loopFailed': '입력한 비율로 엣지 루프를 삽입할 수 없습니다.',
  'subd.error.slideFailed': '선택한 케이지 요소를 슬라이드할 수 없습니다.',
  'subd.error.gizmoFailed': 'SubD 케이지 변환을 적용할 수 없습니다.',
  'mesh.error.repairFailed': '메쉬 복구 또는 단순화를 완료할 수 없습니다.',
  'mesh.error.importFailed': '선택한 메쉬 파일을 가져올 수 없습니다.',
  'sheet.error.bendTreeFailed': '판금 굽힘 트리를 평가할 수 없습니다.',
  'sheet.error.cornerReliefFailed': '판금 코너 릴리프를 계산할 수 없습니다.',
  'sheet.error.nestFailed': '판금 네스팅 배치를 계산할 수 없습니다.',
  'surface.error.laceZMapFailed': '곡면 레이스 Z-맵 미리보기를 계산할 수 없습니다.',
  'drawing.error.projectionFailed': '2D 도면 시트 투영을 생성할 수 없습니다.',
};

export const DESIGN_DOMAIN_I18N_DICTIONARY: Readonly<
  Record<StudioLocale, Readonly<Record<DesignDomainI18nKey, string>>>
> = Object.freeze({
  en: DESIGN_DOMAIN_EN_MESSAGES,
  ko: DESIGN_DOMAIN_KO_MESSAGES,
});

const ALLOWS_CLEAN_EN_PASSTHROUGH: Readonly<Record<StudioLocale, boolean>> = Object.freeze({
  en: true,
  ko: false,
});

export function designDomainT(locale: StudioLocale, key: DesignDomainI18nKey): string {
  const dict = DESIGN_DOMAIN_I18N_DICTIONARY[locale] ?? DESIGN_DOMAIN_EN_MESSAGES;
  return dict[key] ?? DESIGN_DOMAIN_EN_MESSAGES[key];
}

const RAW_ERROR_LEAK_RE = /(?:TypeError|ReferenceError|RangeError|SyntaxError|BarocssError|at\s+\S+\s*\(|stack|NaN|undefined|null|\b[bn]\d+\.[a-z0-9_.]+\b|\[[A-Z0-9_]+\])/i;

/**
 * Maps caught exceptions from SubD/Mesh/Sheet/Surface helpers to user-safe localized strings
 * without leaking raw `err.message`, stack frames, or internal kernel identifiers (#1046).
 */
export function formatDesignDomainError(
  locale: StudioLocale,
  fallbackKey: DesignDomainI18nKey,
  error: unknown,
): string {
  const fallback = designDomainT(locale, fallbackKey);
  if (!ALLOWS_CLEAN_EN_PASSTHROUGH[locale]) {
    return fallback;
  }
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const cleaned = raw
    .replace(/^(?:SubD|BarocssError|Error)\s*:\s*/i, '')
    .replace(/^\[[A-Z0-9_]+\]\s*/, '')
    .trim();
  if (!cleaned || cleaned.length > 160 || RAW_ERROR_LEAK_RE.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function checkDesignDomainI18nParity(): {
  readonly ok: boolean;
  readonly missingInKo: readonly string[];
  readonly extraInKo: readonly string[];
  readonly emptyValues: readonly string[];
} {
  const enKeys = Object.keys(DESIGN_DOMAIN_EN_MESSAGES);
  const koKeys = Object.keys(DESIGN_DOMAIN_KO_MESSAGES);
  const enSet = new Set(enKeys);
  const koSet = new Set(koKeys);
  const missingInKo = enKeys.filter(k => !koSet.has(k));
  const extraInKo = koKeys.filter(k => !enSet.has(k));
  const emptyValues = [
    ...enKeys.filter(k => DESIGN_DOMAIN_EN_MESSAGES[k as DesignDomainI18nKey].trim().length === 0),
    ...koKeys.filter(k => DESIGN_DOMAIN_KO_MESSAGES[k as DesignDomainI18nKey].trim().length === 0),
  ];
  return {
    ok: missingInKo.length === 0 && extraInKo.length === 0 && emptyValues.length === 0,
    missingInKo,
    extraInKo,
    emptyValues,
  };
}
