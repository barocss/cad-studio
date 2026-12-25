import { t as studioT, type StudioLocale, type StudioMessageKey } from './studioI18n';

/**
 * Conflict-free i18n module for #719 comment 1 (drawing panel companion files, excluding DrawingWorkspace.tsx):
 * - DrawingInspectorTabs (`Sheet` / `Inspect` / `Checks` / `Export`)
 * - SheetSettings (`Trimetric view`, `Centre lines`, `Bend table`, view/table toggles, projection/standard labels)
 * - DrawingMetadata (`Title block`, revision history, sheet/zone override fields)
 * - ExportActions (`EXPORT`, quick export labels, notices, vector sheet controls)
 */

const EN_DRAWING = Object.freeze({
  // Inspector tabs
  'tab.sheet': 'Sheet',
  'tab.inspect': 'Inspect',
  'tab.checks': 'Checks',
  'tab.export': 'Export',
  'tabs.aria': 'Drawing inspector',
  'tabs.activeSelection': 'Active selection',
  'tabs.issueOne': '{count} issue',
  'tabs.issueMany': '{count} issues',

  // SheetSettings
  'sheet.heading': 'SHEET',
  'sheet.updating': 'updating…',
  'sheet.scope': 'Scope',
  'sheet.scopeBase': 'Part: base',
  'sheet.scopeBodyItem': 'Body: {key} ({feature})',
  'sheet.scopePartItem': 'Part: {id}',
  'sheet.scopeAssembly': 'Assembly',
  'canvas.projectingViews': 'Projecting views…',
  'canvas.noBodyToDraw': 'There is no body to draw.',
  'canvas.nothingToDraw': 'Nothing to draw.',
  'bodyScope.whole': 'Scope: Whole base part',
  'bodyScope.selected': 'Body: {key} ({feature}, {kind})',
  'bodyScope.updating': ' · Updating…',
  'bodyScope.helpTitle': 'Single-body scope',
  'bodyScope.helpDesc': 'Single-sheet Extrude/Revolve solid only; other bodies and viewport hide are excluded.',
  'bodyScope.useWhole': 'Use whole base part',
  'bodyScope.nativeBody': 'Native body',
  'bodyScope.chooseOutput': 'Choose a current output…',
  'bodyScope.useBody': 'Use body for drawing',
  'sheet.size': 'Size',
  'sheet.sizeA4': 'A4 landscape',
  'sheet.sizeA3': 'A3 landscape',
  'sheet.dimText': 'Dim text',
  'sheet.frontFrom': 'Front from',
  'sheet.projection': 'Projection',
  'sheet.projThird': 'Third angle',
  'sheet.projFirst': 'First angle',
  'sheet.standard': 'Standard',
  'sheet.standardUnset': 'Not set',
  'sheet.units': 'Units',
  'sheet.dualUnits': 'Dual units',
  'sheet.details': 'Details',
  'sheet.hiddenLines': 'Hidden lines',
  'sheet.sectionAA': 'Section A–A',
  'sheet.cutAtY': 'Cut at Y',
  'sheet.addSection': 'Add section',
  'sheet.view.front': 'Front view',
  'sheet.view.top': 'Top view',
  'sheet.view.right': 'Right view',
  'sheet.view.iso': 'Isometric view',
  'sheet.view.dimetric': 'Dimetric view',
  'sheet.view.trimetric': 'Trimetric view',
  'sheet.tangentEdges': 'Tangent edges',
  'sheet.centreLines': 'Centre lines',
  'sheet.bendTable': 'Bend table',
  'sheet.flatPatternView': 'Flat pattern view',
  'sheet.cutList': 'Cut list',
  'sheet.weldList': 'Weld list',
  'sheet.weldSymbols': 'Weld symbols',
  'sheet.elementList': 'Element list',
  'sheet.springData': 'Spring data',
  'sheet.glandTable': 'Gland table',
  'sheet.bomTable': 'BOM table',
  'sheet.balloons': 'Balloons',
  'sheet.title': 'Title',
  'sheet.revision': 'Revision',
  'sheet.next': 'Next',
  'sheet.laterNotice': 'Tables, the revision table and the title block fields are on sheet 1.',

  // DrawingMetadata (Title block & Revisions)
  'meta.titleBlock': 'Title block',
  'meta.templateBasic': 'Basic',
  'meta.templateExtended': 'Extended',
  'meta.titleBlockFields': 'Title Block Fields',
  'meta.massPrefix': 'Mass:',
  'meta.moreFields': 'More title block fields',
  'meta.revisionHistory': 'Revision history ({count})',
  'meta.revisionTable': 'Revision table',
  'meta.remove': 'Remove',
  'meta.reset': 'Reset',
  'meta.autoSheets': 'Auto sheets',
  'meta.autoZones': 'Auto zones',
  'meta.manualSheets': 'Manual sheets',
  'meta.manualZones': 'Manual zones',
  'meta.date': 'Date',
  'meta.change': 'Change',
  'meta.by': 'By',
  'meta.recordRevision': 'Record revision',

  // ExportActions
  'export.heading': 'EXPORT',
  'export.exportedNotice': 'Exported {label}',
  'export.dimensionCsv': 'Dimension CSV',
  'export.inspectionCsv': 'Inspection CSV',
  'export.pdfText': 'PDF: Text',
  'export.pdfOutline': 'PDF: Outline',
  'export.vectorSheet': 'ISO / ANSI Vector Sheet',
  'export.sheet': 'Sheet',
  'export.dxfMode': 'DXF mode',
  'export.dxfUnits': 'DXF units',
  'export.dimText': 'Dim text',
  'export.autoCenterlinesOn': 'Auto-centerlines: On',
  'export.autoCenterlinesOff': 'Auto-centerlines: Off',
  'export.vectorPdf': 'Vector PDF',
  'export.layeredDxf': 'Layered DXF',
  'prod.heading': 'Production Sheet (ISO 128)',
  'prod.detailView': 'Detail View (DETAIL {id})',
  'prod.detailAction': 'Detail {id}',
  'prod.hatch': 'ISO 128 Hatch',
  'prod.bomAndBalloons': 'BOM Table & Balloons',
  'prod.balloons': 'Balloons',
  'prod.bomOn': 'BOM On',
  'prod.addBom': 'Add BOM',
  'prod.bomRollup': 'BOM Rollup',
  'prod.semanticPmi': 'Semantic PMI (AP242)',
  'prod.includeSemanticPmi': 'Include Semantic PMI',
  'prod.includePmi': 'Include PMI',
  'prod.modeNotice': 'ISO 128 preview active. Switch tabs above the sheet to inspect Standard Sheet dimensions & sections without losing ISO 128 options.',
  'prod.standardSheet': 'Standard Sheet',
  'prod.iso128Sheet': 'ISO 128 Sheet',
  'prod.resetIso128': 'Reset ISO 128',
});

export type DrawingI18nKey = keyof typeof EN_DRAWING;

const KO_DRAWING: Readonly<Record<DrawingI18nKey, string>> = Object.freeze({
  // Inspector tabs
  'tab.sheet': '시트',
  'tab.inspect': '검사',
  'tab.checks': '점검',
  'tab.export': '내보내기',
  'tabs.aria': '도면 속성',
  'tabs.activeSelection': '활성 선택',
  'tabs.issueOne': '문제 {count}건',
  'tabs.issueMany': '문제 {count}건',

  // SheetSettings
  'sheet.heading': '시트',
  'sheet.updating': '업데이트 중…',
  'sheet.scope': '범위',
  'sheet.scopeBase': '파트: 기본',
  'sheet.scopeBodyItem': '바디: {key} ({feature})',
  'sheet.scopePartItem': '파트: {id}',
  'sheet.scopeAssembly': '어셈블리',
  'canvas.projectingViews': '뷰 투영 중…',
  'canvas.noBodyToDraw': '도면에 투영할 바디가 없습니다.',
  'canvas.nothingToDraw': '도면에 투영할 바디가 없습니다.',
  'bodyScope.whole': '범위: 전체 기본 파트',
  'bodyScope.selected': '바디: {key} ({feature}, {kind})',
  'bodyScope.updating': ' · 업데이트 중…',
  'bodyScope.helpTitle': '단일 바디 범위',
  'bodyScope.helpDesc': '단일 시트 돌출/회전 솔리드만 투영하며, 다른 바디와 뷰포트 숨김 상태는 제외됩니다.',
  'bodyScope.useWhole': '전체 기본 파트 사용',
  'bodyScope.nativeBody': '대상 바디',
  'bodyScope.chooseOutput': '현재 출력 바디 선택…',
  'bodyScope.useBody': '이 바디만 도면에 사용',
  'sheet.size': '크기',
  'sheet.sizeA4': 'A4 가로',
  'sheet.sizeA3': 'A3 가로',
  'sheet.dimText': '치수 문자',
  'sheet.frontFrom': '정면 방향',
  'sheet.projection': '투영법',
  'sheet.projThird': '3각법',
  'sheet.projFirst': '1각법',
  'sheet.standard': '규격',
  'sheet.standardUnset': '미지정',
  'sheet.units': '단위',
  'sheet.dualUnits': '이중 단위',
  'sheet.details': '세부 설정',
  'sheet.hiddenLines': '숨은선',
  'sheet.sectionAA': '단면 A–A',
  'sheet.cutAtY': 'Y 절단 위치',
  'sheet.addSection': '단면 추가',
  'sheet.view.front': '정면도',
  'sheet.view.top': '평면도',
  'sheet.view.right': '우측면도',
  'sheet.view.iso': '등각 투영도',
  'sheet.view.dimetric': '이등각 투영도',
  'sheet.view.trimetric': '부등각 투영도',
  'sheet.tangentEdges': '접선 모서리',
  'sheet.centreLines': '중심선',
  'sheet.bendTable': '굽힘 표',
  'sheet.flatPatternView': '전개도 뷰',
  'sheet.cutList': '절단 목록',
  'sheet.weldList': '용접 목록',
  'sheet.weldSymbols': '용접 기호',
  'sheet.elementList': '부품 요소 목록',
  'sheet.springData': '스프링 데이터',
  'sheet.glandTable': '그랜드 표',
  'sheet.bomTable': 'BOM 표',
  'sheet.balloons': '풍선 번호',
  'sheet.title': '제목',
  'sheet.revision': '개정',
  'sheet.next': '다음',
  'sheet.laterNotice': '표, 개정 표 및 표제란 필드는 시트 1에 표시됩니다.',

  // DrawingMetadata (Title block & Revisions)
  'meta.titleBlock': '표제란',
  'meta.templateBasic': '기본',
  'meta.templateExtended': '확장',
  'meta.titleBlockFields': '표제란 필드',
  'meta.massPrefix': '질량:',
  'meta.moreFields': '추가 표제란 필드',
  'meta.revisionHistory': '개정 이력 ({count})',
  'meta.revisionTable': '개정 표',
  'meta.remove': '제거',
  'meta.reset': '재설정',
  'meta.autoSheets': '자동 시트',
  'meta.autoZones': '자동 구역',
  'meta.manualSheets': '수동 시트',
  'meta.manualZones': '수동 구역',
  'meta.date': '날짜',
  'meta.change': '변경 내용',
  'meta.by': '작성자',
  'meta.recordRevision': '개정 기록',

  // ExportActions
  'export.heading': '내보내기',
  'export.exportedNotice': '{label} 내보내기 완료',
  'export.dimensionCsv': '치수 CSV',
  'export.inspectionCsv': '검사 CSV',
  'export.pdfText': 'PDF: 텍스트',
  'export.pdfOutline': 'PDF: 윤곽선',
  'export.vectorSheet': 'ISO / ANSI 벡터 시트',
  'export.sheet': '시트',
  'export.dxfMode': 'DXF 모드',
  'export.dxfUnits': 'DXF 단위',
  'export.dimText': '치수 문자',
  'export.autoCenterlinesOn': '자동 중심선: 켜짐',
  'export.autoCenterlinesOff': '자동 중심선: 꺼짐',
  'export.vectorPdf': '벡터 PDF',
  'export.layeredDxf': '레이어 DXF',
  'prod.heading': '제작 시트 (ISO 128)',
  'prod.detailView': '상세 뷰 (DETAIL {id})',
  'prod.detailAction': '상세 {id}',
  'prod.hatch': 'ISO 128 해칭',
  'prod.bomAndBalloons': 'BOM 표 및 풍선 번호',
  'prod.balloons': '풍선 번호',
  'prod.bomOn': 'BOM 켜짐',
  'prod.addBom': 'BOM 추가',
  'prod.bomRollup': 'BOM 집계 방식',
  'prod.semanticPmi': '시맨틱 PMI (AP242)',
  'prod.includeSemanticPmi': '시맨틱 PMI 포함',
  'prod.includePmi': 'PMI 포함',
  'prod.modeNotice': 'ISO 128 미리보기가 활성화되었습니다. 도면 상단 시트 탭에서 ISO 128 옵션을 유지한 채 표준 시트(치수·단면)와 자유롭게 전환할 수 있습니다.',
  'prod.standardSheet': '표준 시트',
  'prod.iso128Sheet': 'ISO 128 제작 시트',
  'prod.resetIso128': 'ISO 128 초기화',
});

export const DRAWING_I18N_DICTIONARY = Object.freeze({
  en: EN_DRAWING,
  ko: KO_DRAWING,
});

const TAB_KEY_BY_ID: Readonly<Record<'sheet' | 'inspect' | 'checks' | 'export', DrawingI18nKey>> = Object.freeze({
  sheet: 'tab.sheet',
  inspect: 'tab.inspect',
  checks: 'tab.checks',
  export: 'tab.export',
});

const VIEW_KEY_BY_ID: Readonly<Record<'front' | 'top' | 'right' | 'iso' | 'dimetric' | 'trimetric', DrawingI18nKey>> = Object.freeze({
  front: 'sheet.view.front',
  top: 'sheet.view.top',
  right: 'sheet.view.right',
  iso: 'sheet.view.iso',
  dimetric: 'sheet.view.dimetric',
  trimetric: 'sheet.view.trimetric',
});

export function translateDrawing(
  locale: StudioLocale,
  key: DrawingI18nKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  let text: string = DRAWING_I18N_DICTIONARY[locale][key] ?? DRAWING_I18N_DICTIONARY.en[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function translateDrawingTabLabel(
  locale: StudioLocale,
  tabId: 'sheet' | 'inspect' | 'checks' | 'export',
): string {
  return translateDrawing(locale, TAB_KEY_BY_ID[tabId]);
}

export function translateDrawingViewLabel(
  locale: StudioLocale,
  viewId: 'front' | 'top' | 'right' | 'iso' | 'dimetric' | 'trimetric',
): string {
  return translateDrawing(locale, VIEW_KEY_BY_ID[viewId]);
}

/** Localize drawing section-cut failure messages so right-panel warnings read naturally in Korean (#674). */
export function translateDrawingSectionError(locale: StudioLocale, rawError: string): string {
  const trimmed = rawError.trim();
  if (!trimmed) return trimmed;
  const liesBehind = /^(?:None|Nothing) of the part lies (behind|beyond|in front of|above|below)\s+(.+?)\.?$/i.exec(trimmed);
  if (liesBehind) {
    const dirKeyMap: Record<string, StudioMessageKey> = {
      behind: 'drawing.section.dir.behind',
      beyond: 'drawing.section.dir.beyond',
      'in front of': 'drawing.section.dir.inFront',
      above: 'drawing.section.dir.above',
      below: 'drawing.section.dir.below',
    };
    const dir = studioT(locale, dirKeyMap[liesBehind[1].toLowerCase()] ?? 'drawing.section.dir.default');
    return studioT(locale, 'drawing.section.err.liesBehind', { target: liesBehind[2].trim(), dir });
  }
  const misses = /^(?:The )?(?:cut|section) plane (?:misses|does not intersect) the (?:part|model|assembly)\.?$/i.exec(trimmed);
  if (misses) {
    return studioT(locale, 'drawing.section.err.misses');
  }
  const noSection = /^No section (?:geometry|cut|contours?)\b.*$/i.exec(trimmed);
  if (noSection) {
    return studioT(locale, 'drawing.section.err.noSection');
  }
  return trimmed;
}

export function checkDrawingI18nParity(): { ok: boolean; missingInKo: string[]; extraInKo: string[] } {
  const enKeys = Object.keys(EN_DRAWING);
  const koKeys = Object.keys(KO_DRAWING);
  const enSet = new Set(enKeys);
  const koSet = new Set(koKeys);
  const missingInKo = enKeys.filter(k => !koSet.has(k));
  const extraInKo = koKeys.filter(k => !enSet.has(k));
  return { ok: missingInKo.length === 0 && extraInKo.length === 0, missingInKo, extraInKo };
}
