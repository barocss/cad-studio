import type { StudioLocale } from './studioI18n';

/**
 * Conflict-free EN/KO i18n dictionary and error sanitizer for Design
 * SubD cage, mesh circle measurement, sheet metal, and surface helpers.
 */
const EN_SUBD_MESH_SHEET = {
  'cage.notEditing': 'Start editing a cage before applying.',
  'cage.gizmoDragging': 'Finish moving the gizmo before applying.',
  'cage.pendingEval': 'Checking this cage before applying. Wait for evaluation to finish.',
  'cage.evalErrorFallback': 'This cage could not be evaluated. Adjust it or undo the last step before applying.',
  'cage.ready': 'This cage has finished evaluation and can be applied.',
  'cage.loopRatioRange': 'Enter a ratio greater than 0 and less than 1.',
  'cage.loopZeroLengthEdge': 'The loop crosses a zero-length or invalid edge.',
  'cage.slideRatioRange': 'Enter a ratio greater than −1 and less than 1.',
  'cage.errorFallback': 'This cage operation could not be completed. Adjust the selection or parameters and try again.',
  'cage.pickEdge': 'Select an edge first (pick an edge before inserting a loop).',
  'cage.pickFace': 'Select at least one cage face first.',
  'cage.invalidDistance': 'Enter a valid positive distance or ratio.',
  'cage.invalidThickness': 'Enter a valid finite thickness value.',
  'cage.invalidCoordinate': 'Enter a valid coordinate value.',
  'mesh.circleResetRequired': 'Reset before choosing another set of three points.',
  'mesh.circleSameBody': 'Choose three vertices on the same current base body.',
  'mesh.circleDifferentVertex': 'Choose a different welded vertex.',
  'mesh.circleBaseUnavailable': 'Current unmodified base mesh is unavailable. Close section or preview and wait for evaluation.',
  'mesh.circleSelectVisible': 'Select a visible evaluated welded mesh vertex.',
  'mesh.circleNoAuthority': 'This endpoint has no current welded mesh vertex authority.',
  'mesh.circleNoStlCorners': 'Original STL corners are unavailable for this endpoint.',
  'mesh.errorFallback': 'The mesh operation could not be completed. Check the input geometry and try again.',
  'sheet.errorFallback': 'The sheet metal operation could not be completed. Check bends and thickness and try again.',
  'surface.errorFallback': 'The surface operation could not be completed. Check the selected faces and try again.',
} as const;

export type SubdMeshSheetMessageKey = keyof typeof EN_SUBD_MESH_SHEET;

const KO_SUBD_MESH_SHEET: Record<SubdMeshSheetMessageKey, string> = {
  'cage.notEditing': '적용하기 전에 먼저 케이지 편집을 시작하세요.',
  'cage.gizmoDragging': '적용하기 전에 기즈모 이동을 완료하세요.',
  'cage.pendingEval': '적용 전 케이지를 검증하는 중입니다. 평가가 끝날 때까지 기다려 주세요.',
  'cage.evalErrorFallback': '이 케이지를 평가할 수 없습니다. 값을 조정하거나 마지막 단계를 실행 취소한 뒤 다시 시도하세요.',
  'cage.ready': '케이지 평가가 완료되어 적용할 수 있습니다.',
  'cage.loopRatioRange': '0보다 크고 1보다 작은 비율을 입력하세요.',
  'cage.loopZeroLengthEdge': '루프가 길이가 0이거나 유효하지 않은 모서리를 지납니다.',
  'cage.slideRatioRange': '−1보다 크고 1보다 작은 비율을 입력하세요.',
  'cage.errorFallback': '케이지 작업을 완료할 수 없습니다. 선택 항목이나 값을 조정한 뒤 다시 시도하세요.',
  'cage.pickEdge': '먼저 모서리를 선택하세요.',
  'cage.pickFace': '먼저 하나 이상의 케이지 면을 선택하세요.',
  'cage.invalidDistance': '유효한 양수 거리 또는 비율을 입력하세요.',
  'cage.invalidThickness': '유효한 두께 값을 입력하세요.',
  'cage.invalidCoordinate': '유효한 좌표 값을 입력하세요.',
  'mesh.circleResetRequired': '다른 세 점을 선택하기 전에 초기화하세요.',
  'mesh.circleSameBody': '현재 동일한 기본 바디 위의 꼭짓점 세 개를 선택하세요.',
  'mesh.circleDifferentVertex': '서로 다른 용접된 꼭짓점을 선택하세요.',
  'mesh.circleBaseUnavailable': '현재 원본 기본 메쉬를 사용할 수 없습니다. 단면이나 미리보기를 닫고 평가 완료를 기다려 주세요.',
  'mesh.circleSelectVisible': '표시된 평가 완료 용접 메쉬 꼭짓점을 선택하세요.',
  'mesh.circleNoAuthority': '이 끝점은 현재 용접된 메쉬 꼭짓점 권한이 없습니다.',
  'mesh.circleNoStlCorners': '이 끝점에 대한 원본 STL 코너 정보를 사용할 수 없습니다.',
  'mesh.errorFallback': '메쉬 작업을 완료할 수 없습니다. 입력 형상을 확인한 뒤 다시 시도하세요.',
  'sheet.errorFallback': '판금 작업을 완료할 수 없습니다. 굽힘과 두께 값을 확인한 뒤 다시 시도하세요.',
  'surface.errorFallback': '곡면 작업을 완료할 수 없습니다. 선택한 면을 확인한 뒤 다시 시도하세요.',
};

export function subdMeshSheetT(
  key: SubdMeshSheetMessageKey,
  locale: StudioLocale = 'en',
): string {
  return locale === 'ko' ? KO_SUBD_MESH_SHEET[key] : EN_SUBD_MESH_SHEET[key];
}

export type SubdMeshSheetDomain = 'cage' | 'mesh' | 'sheet' | 'surface';

const DOMAIN_FALLBACK_KEY: Record<SubdMeshSheetDomain, SubdMeshSheetMessageKey> = {
  cage: 'cage.errorFallback',
  mesh: 'mesh.errorFallback',
  sheet: 'sheet.errorFallback',
  surface: 'surface.errorFallback',
};

/**
 * Formats an unknown failure without leaking raw stack traces or internal engine strings.
 * Preserves known actionable SubD validation messages in English for compatibility.
 */
export function formatSubdMeshSheetError(
  error: unknown,
  domain: SubdMeshSheetDomain = 'cage',
  locale: StudioLocale = 'en',
): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const cleaned = raw.replace(/^SubD:\s*/, '').trim();
  const lower = cleaned.toLowerCase();

  if (domain === 'cage') {
    if (lower.includes('pick an edge')) return subdMeshSheetT('cage.pickEdge', locale);
    if (lower.includes('pick a face') || lower.includes('select a face')) {
      return subdMeshSheetT('cage.pickFace', locale);
    }
    if (lower.includes('thickness')) return subdMeshSheetT('cage.invalidThickness', locale);
    if (lower.includes('coordinate')) return subdMeshSheetT('cage.invalidCoordinate', locale);
    if (lower.includes('distance') || lower.includes('ratio') || lower.includes('collapse')) {
      return locale === 'ko' ? subdMeshSheetT('cage.invalidDistance', locale) : cleaned || subdMeshSheetT('cage.invalidDistance', locale);
    }
    if (cleaned && cleaned.length <= 160 && !cleaned.includes('\n') && !/\bat\s+\S+\s*\(/.test(cleaned)) {
      return locale === 'ko' ? subdMeshSheetT('cage.errorFallback', locale) : cleaned;
    }
  }

  return subdMeshSheetT(DOMAIN_FALLBACK_KEY[domain], locale);
}
