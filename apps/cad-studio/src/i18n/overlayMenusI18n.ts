import type { StudioLocale } from './studioI18n';

const OVERLAY_EN_MESSAGES = {
  'cutList.ariaLabel': 'Cut list',
  'cutList.rowsAria': 'Cut list rows',
  'cutList.exportCsvAria': 'Export cut list CSV',
  'cutList.exportNestingAria': 'Export nesting CSV',
  'cutList.closeAria': 'Close the cut list',
  'cutList.close': 'Close',
  'cutList.summary': '{pieces} pieces in {rows} rows · {length} mm · {mass} g',
  'cutList.col.qty': 'Qty',
  'cutList.col.section': 'Section',
  'cutList.col.material': 'Material',
  'cutList.col.length': 'Length',
  'cutList.col.longPoint': 'Long point',
  'cutList.col.start': 'Start',
  'cutList.col.end': 'End',
  'cutList.col.massEach': 'Mass each',
  'cutList.cut.square': 'square',
  'cutList.cut.mitre': 'mitre',
  'cutList.cut.bevel': 'bevel',
  'cutList.densityDisclaimer': "Masses use the materials library's densities, estimates — not your stock's.",
  'cutList.noStockLengths': "No stock lengths loaded — none is built in: configure via features.frame_stock or cad-cli nest --list.",
  'cutList.nestingCsv': 'Nesting CSV',

  'history.menu.dependencies': 'Parent/Child Dependencies',
  'history.menu.exportSketchDxf': 'Export sketch DXF',
  'history.menu.explodeText': 'Explode text',
  'history.menu.edit3dSketch': 'Edit in 3D sketch',
  'history.menu.removeHistory': 'Remove History',
  'history.menu.unfreezeHistory': 'Unfreeze History',
  'history.status.unfrozen': 'Restored {count} frozen history steps.',
  'history.confirm.removeHistory': 'Remove all parametric history for this body? This permanently flattens the feature tree into a single base feature.',
  'history.menu.moveEarlier': 'Move earlier',
  'history.menu.moveLater': 'Move later',
  'history.menu.rollbackHere': 'Roll back to here',
  'history.menu.rollToEnd': 'Roll to the end',

  'selectOther.title': 'Select Other',
  'selectOther.underCursor': '{count} under cursor',
  'selectOther.hoverPreview': 'Hover to preview',
  'selectOther.badge.hidden': 'hidden',
  'selectOther.badge.ghost': 'ghost',
  'selectOther.badge.occluded': 'occluded',

  'integrations.title': 'Integrations',
  'integrations.titleActive': 'Integrations (browser tools active)',
  'integrations.dialogAria': 'Chat integrations',
  'integrations.heading': 'INTEGRATIONS',
  'integrations.closeAria': 'Close integrations',
  'integrations.empty': 'No browser tool integrations (WebMCP) are available in this browser.',
  'integrations.webMcpTitle': 'Browser tools (WebMCP)',
  'integrations.webMcpDesc': 'Share read-only part summary and plane measurements',
  'integrations.webMcpAria': 'Share part summary and plane measurements with browser tools',
  'integrations.externalAgentTitle': 'External AI Agent (MCP)',
  'integrations.externalAgentDesc': 'Connect external AI agents or stdio MCP',
  'integrations.setupBtn': 'Setup…',
  'integrations.proposalsHeading': 'Browser proposals',
  'integrations.allowProposalAria': 'Allow one browser {kind} proposal',
  'integrations.cancelProposalTitle': 'Cancel this browser proposal evaluation',
  'integrations.evaluating': 'Evaluating…',
  'integrations.propose': 'Propose',

  'aiRuntime.title': 'AI Runtime',
  'aiRuntime.settingsAria': 'AI Runtime settings',
  'aiRuntime.closeAria': 'Close AI runtime settings',
  'aiRuntime.modeGroupAria': 'AI Runtime mode',
  'aiRuntime.pillAria': 'AI Runtime: {label}',
  'aiRuntime.pillTitle': 'AI Runtime: {label} — click to switch Trial, BYOK, or Local MCP',
  'aiRuntime.localMcpConnected': 'Local MCP Connected',
  'aiRuntime.mode.auto': 'Auto',
  'aiRuntime.mode.autoHint': 'Local MCP → BYOK → Cloud Trial',
  'aiRuntime.mode.trial': 'Trial',
  'aiRuntime.mode.trialHint': 'Hosted zero-setup turns',
  'aiRuntime.mode.byok': 'BYOK',
  'aiRuntime.mode.byokHint': 'Your browser API key',
  'aiRuntime.mode.localMcp': 'Local MCP',
  'aiRuntime.mode.localMcpHint': 'Local chat server / CLI',
  'aiRuntime.mode.offline': 'Offline',
  'aiRuntime.mode.offlineHint': 'Manual CAD only',
  'aiRuntime.byokHeading': 'Bring Your Own Key (BYOK)',
  'aiRuntime.byokSub': 'Browser-direct · zero CLI',
  'aiRuntime.providerLabel': 'Provider',
  'aiRuntime.providerAria': 'BYOK provider',
  'aiRuntime.apiKeyAria': 'BYOK API key',
  'aiRuntime.hideKeyAria': 'Hide API key',
  'aiRuntime.showKeyAria': 'Show API key',
  'aiRuntime.clearKeyAria': 'Clear API key',
  'aiRuntime.clear': 'Clear',
  'aiRuntime.modelOverrideAria': 'BYOK model override',
  'aiRuntime.modelPlaceholder': 'Model ({model})',
  'aiRuntime.endpointUrlAria': 'BYOK endpoint URL',
  'aiRuntime.localStorageNote': 'Stored locally in this browser only; never uploaded to BaroCSS servers.',
  'aiRuntime.trialHeading': 'Instant Cloud Trial',
  'aiRuntime.trialTurnsLeft': '{remaining}/{max} turns left',
  'aiRuntime.trialOptionalProxy': 'Optional proxy',
  'aiRuntime.trialProxyUrlAria': 'Cloud Trial proxy URL',
  'aiRuntime.localCliHeading': 'Local CLI / MCP',
  'aiRuntime.statusChecking': 'Checking…',
  'aiRuntime.statusConnected': 'Connected',
  'aiRuntime.statusNotDetected': 'Not detected',
  'aiRuntime.recheckAria': 'Recheck local MCP server',
} as const;

export type OverlayI18nKey = keyof typeof OVERLAY_EN_MESSAGES;

const OVERLAY_KO_MESSAGES: Record<OverlayI18nKey, string> = {
  'cutList.ariaLabel': '절단 목록',
  'cutList.rowsAria': '절단 목록 행',
  'cutList.exportCsvAria': '절단 목록 CSV 내보내기',
  'cutList.exportNestingAria': '네스팅 CSV 내보내기',
  'cutList.closeAria': '절단 목록 닫기',
  'cutList.close': '닫기',
  'cutList.summary': '총 {pieces}개 부재 ({rows}행) · {length} mm · {mass} g',
  'cutList.col.qty': '수량',
  'cutList.col.section': '단면',
  'cutList.col.material': '재질',
  'cutList.col.length': '길이',
  'cutList.col.longPoint': '최대 길이',
  'cutList.col.start': '시작 절단',
  'cutList.col.end': '끝 절단',
  'cutList.col.massEach': '개당 질량',
  'cutList.cut.square': '직각',
  'cutList.cut.mitre': '연귀',
  'cutList.cut.bevel': '베벨',
  'cutList.densityDisclaimer': '질량은 재질 라이브러리 밀도 기반 추정치이며 실제 자재와 차이가 있을 수 있습니다.',
  'cutList.noStockLengths': '로드된 원소재 길이가 없습니다 — 내장 기본값이 없으므로 features.frame_stock 또는 cad-cli nest --list로 설정하세요.',
  'cutList.nestingCsv': '네스팅 CSV',

  'history.menu.dependencies': '부모/자식 종속성',
  'history.menu.exportSketchDxf': '스케치 DXF 내보내기',
  'history.menu.explodeText': '텍스트 분해',
  'history.menu.edit3dSketch': '3D 스케치에서 편집',
  'history.menu.removeHistory': '히스토리 제거',
  'history.menu.unfreezeHistory': '동결 해제',
  'history.status.unfrozen': '동결된 히스토리 {count}개 단계를 복원했습니다.',
  'history.confirm.removeHistory': '이 바디의 파라메트릭 히스토리를 모두 제거할까요? 피처 트리가 단일 기본 피처로 영구 평탄화됩니다.',
  'history.menu.moveEarlier': '앞으로 이동',
  'history.menu.moveLater': '뒤로 이동',
  'history.menu.rollbackHere': '여기까지 롤백',
  'history.menu.rollToEnd': '끝으로 이동',

  'selectOther.title': '다른 요소 선택',
  'selectOther.underCursor': '커서 아래 {count}개',
  'selectOther.hoverPreview': '마우스를 올려 미리보기',
  'selectOther.badge.hidden': '숨김',
  'selectOther.badge.ghost': '고스트',
  'selectOther.badge.occluded': '가려짐',

  'integrations.title': '연동 설정',
  'integrations.titleActive': '연동 설정 (브라우저 도구 활성)',
  'integrations.dialogAria': '채팅 연동 설정',
  'integrations.heading': '연동 설정',
  'integrations.closeAria': '연동 설정 닫기',
  'integrations.empty': '이 브라우저에서는 WebMCP 브라우저 도구 연동을 사용할 수 없습니다.',
  'integrations.webMcpTitle': '브라우저 도구 (WebMCP)',
  'integrations.webMcpDesc': '읽기 전용 파트 요약과 평면 측정을 공유합니다',
  'integrations.webMcpAria': '브라우저 도구와 파트 요약 및 평면 측정 공유',
  'integrations.externalAgentTitle': '외부 AI 에이전트 (MCP)',
  'integrations.externalAgentDesc': '외부 AI 에이전트 또는 stdio MCP 연결',
  'integrations.setupBtn': '설정…',
  'integrations.proposalsHeading': '브라우저 제안',
  'integrations.allowProposalAria': '브라우저 {kind} 제안 1회 허용',
  'integrations.cancelProposalTitle': '이 브라우저 제안 평가 취소',
  'integrations.evaluating': '평가 중…',
  'integrations.propose': '제안',

  'aiRuntime.title': 'AI 런타임',
  'aiRuntime.settingsAria': 'AI 런타임 설정',
  'aiRuntime.closeAria': 'AI 런타임 설정 닫기',
  'aiRuntime.modeGroupAria': 'AI 런타임 모드',
  'aiRuntime.pillAria': 'AI 런타임: {label}',
  'aiRuntime.pillTitle': 'AI 런타임: {label} — 클릭하여 체험, BYOK 또는 로컬 MCP 전환',
  'aiRuntime.localMcpConnected': '로컬 MCP 연결됨',
  'aiRuntime.mode.auto': '자동',
  'aiRuntime.mode.autoHint': '로컬 MCP → BYOK → 클라우드 체험',
  'aiRuntime.mode.trial': '체험',
  'aiRuntime.mode.trialHint': '설정 없이 바로 사용',
  'aiRuntime.mode.byok': 'BYOK',
  'aiRuntime.mode.byokHint': '브라우저 개인 API 키 사용',
  'aiRuntime.mode.localMcp': '로컬 MCP',
  'aiRuntime.mode.localMcpHint': '로컬 채팅 서버 / CLI',
  'aiRuntime.mode.offline': '오프라인',
  'aiRuntime.mode.offlineHint': '수동 CAD 전용',
  'aiRuntime.byokHeading': '직접 키 입력 (BYOK)',
  'aiRuntime.byokSub': '브라우저 직접 연결 · CLI 불필요',
  'aiRuntime.providerLabel': '공급자',
  'aiRuntime.providerAria': 'BYOK 공급자',
  'aiRuntime.apiKeyAria': 'BYOK API 키',
  'aiRuntime.hideKeyAria': 'API 키 숨기기',
  'aiRuntime.showKeyAria': 'API 키 표시',
  'aiRuntime.clearKeyAria': 'API 키 지우기',
  'aiRuntime.clear': '지우기',
  'aiRuntime.modelOverrideAria': 'BYOK 모델 재정의',
  'aiRuntime.modelPlaceholder': '모델 ({model})',
  'aiRuntime.endpointUrlAria': 'BYOK 엔드포인트 URL',
  'aiRuntime.localStorageNote': '이 브라우저 로컬에만 저장되며 BaroCSS 서버로 전송되지 않습니다.',
  'aiRuntime.trialHeading': '즉시 클라우드 체험',
  'aiRuntime.trialTurnsLeft': '{remaining}/{max}회 남음',
  'aiRuntime.trialOptionalProxy': '선택 프록시',
  'aiRuntime.trialProxyUrlAria': '클라우드 체험 프록시 URL',
  'aiRuntime.localCliHeading': '로컬 CLI / MCP',
  'aiRuntime.statusChecking': '확인 중…',
  'aiRuntime.statusConnected': '연결됨',
  'aiRuntime.statusNotDetected': '감지되지 않음',
  'aiRuntime.recheckAria': '로컬 MCP 서버 다시 확인',
};

export const OVERLAY_I18N_DICTIONARY: Readonly<Record<StudioLocale, Readonly<Record<OverlayI18nKey, string>>>> = Object.freeze({
  en: OVERLAY_EN_MESSAGES,
  ko: OVERLAY_KO_MESSAGES,
});

export function overlayT(
  locale: StudioLocale,
  key: OverlayI18nKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const dict = OVERLAY_I18N_DICTIONARY[locale] ?? OVERLAY_EN_MESSAGES;
  let template = dict[key] ?? OVERLAY_EN_MESSAGES[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

export function checkOverlayI18nParity(): {
  readonly ok: boolean;
  readonly missingInKo: readonly string[];
  readonly extraInKo: readonly string[];
  readonly emptyValues: readonly string[];
} {
  const enKeys = Object.keys(OVERLAY_EN_MESSAGES);
  const koKeys = Object.keys(OVERLAY_KO_MESSAGES);
  const enSet = new Set(enKeys);
  const koSet = new Set(koKeys);
  const missingInKo = enKeys.filter(k => !koSet.has(k));
  const extraInKo = koKeys.filter(k => !enSet.has(k));
  const emptyValues = [
    ...enKeys.filter(k => OVERLAY_EN_MESSAGES[k as OverlayI18nKey].trim().length === 0),
    ...koKeys.filter(k => OVERLAY_KO_MESSAGES[k as OverlayI18nKey].trim().length === 0),
  ];
  return {
    ok: missingInKo.length === 0 && extraInKo.length === 0 && emptyValues.length === 0,
    missingInKo,
    extraInKo,
    emptyValues,
  };
}
