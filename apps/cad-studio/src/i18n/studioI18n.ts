export type StudioLocale = 'en' | 'ko';

const EN_MESSAGES = {
  // Workspaces
  'workspace.design': 'Design',
  'workspace.assemble': 'Assemble',
  'workspace.draw': 'Draw',
  'workspace.manufacture': 'Manufacture',
  'workspace.simulate': 'Simulate',
  'workspace.render': 'Render',

  // Document Tabs
  'tabs.part': 'Part Studio',
  'tabs.assembly': 'Assembly',
  'tabs.drawing': 'Drawing',
  'tabs.bom': 'Variables & BOM',
  'tabs.add': 'Add Tab',
  'tabs.rename': 'Rename',
  'tabs.duplicate': 'Duplicate',
  'tabs.moveLeft': 'Move Left',
  'tabs.moveRight': 'Move Right',
  'tabs.delete': 'Delete Tab',

  // Ribbon & Modeling Commands
  'cmd.sketch': 'Sketch',
  'cmd.extrude': 'Extrude',
  'cmd.revolve': 'Revolve',
  'cmd.sweep': 'Sweep',
  'cmd.loft': 'Loft',
  'cmd.carve': 'Carve',
  'cmd.fillet': 'Fillet',
  'cmd.chamfer': 'Chamfer',
  'cmd.shell': 'Shell',
  'cmd.hole': 'Hole',
  'cmd.mirror': 'Mirror',
  'cmd.pattern': 'Pattern',
  'cmd.draft': 'Draft',
  'cmd.boolean': 'Combine / Boolean',
  'cmd.offset': 'Offset',
  'cmd.rib': 'Rib',
  'cmd.section': 'Section View',
  'cmd.measure': 'Measure',
  'cmd.mate': 'Mate',
  'cmd.explode': 'Explode',
  'cmd.interference': 'Interference Check',

  // Inspector & File Actions
  'inspector.parameters': 'Parameters',
  'inspector.materials': 'Materials',
  'inspector.history': 'Feature History',
  'inspector.properties': 'Properties',
  'inspector.selectionSets': 'Selection Sets',
  'inspector.displayStates': 'Display States',
  'inspector.library': 'LIBRARY',
  'inspector.measure': 'MEASURE',
  'nav.tree': 'Tree',
  'nav.specs': 'Specs',
  'nav.versions': 'Versions',
  'topbar.new': 'New part',
  'topbar.library': 'Library',
  'topbar.plugins': 'Plugins',
  'topbar.parameters': 'Parameters',
  'topbar.versions': 'Versions',
  'topbar.inspector': 'Inspector',
  'topbar.ai': 'AI',
  'topbar.finish': 'Finish',
  'topbar.lookAt': 'Look At',
  'ribbon.solid': 'Solid',
  'ribbon.surface': 'Surface',
  'ribbon.sheet': 'Sheet',
  'ribbon.mesh': 'Mesh',
  'ribbon.parts': 'Parts',
  'ribbon.inspect': 'Inspect',
  'viewport.ortho': 'Ortho',
  'viewport.persp': 'Persp',
  'viewport.bodies': 'bodies',
  'file.save': 'Save (.bcad)',
  'file.open': 'Open',
  'file.import': 'Import',
  'file.exportStep': 'Export STEP',
  'file.exportDxf': 'Export DXF',
  'file.exportStl': 'Export STL',
  'file.packAndGo': 'Pack & Go (.bcad-pkg.zip)',
  'common.undo': 'Undo',
  'common.redo': 'Redo',
  'common.apply': 'Apply',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.close': 'Close',
  'common.language': 'Language',

  // Tooltips
  'tooltip.sketch': 'Create or edit a 2D parametric sketch on a planar face or datum plane.',
  'tooltip.extrude': 'Add or remove solid volume by extruding a closed sketch profile.',
  'tooltip.carve': 'Carve a 3D solid by intersecting 2 or 3 orthogonal directional sketches (Front XZ ∩ Side YZ ∩ Top XY).',
  'tooltip.fillet': 'Round sharp edges with a constant or variable tangent radius.',
  'tooltip.shell': 'Hollow a solid body by removing selected faces and offsetting walls.',
  'tooltip.export': 'Export the active part or assembly as STEP, DXF, STL, or 3MF.',

  // Kernel Diagnostics
  'diag.nonManifold': 'Non-manifold geometry detected: edges share more than two faces.',
  'diag.selfIntersection': 'Self-intersecting curve or surface detected. Adjust dimensions or radius.',
  'diag.zeroThickness': 'Zero-thickness geometry is not allowed. Increase offset or overlap.',
  'diag.openProfile': 'Sketch profile is open. Close the contour before extruding.',
  'diag.overConstrained': 'Sketch is over-constrained. Remove a conflicting constraint or dimension.',
  'diag.underConstrained': 'Sketch is under-constrained ({count} degrees of freedom remaining).',
  'diag.filletRadiusTooLarge': 'Fillet radius is too large for the selected edges. Try a smaller value.',
  'diag.shellFailed': 'Shell operation failed at the requested wall thickness.',
  'diag.booleanFailed': 'Boolean operation failed. Check for coincident faces or tangent contacts.',
  'diag.mateConflict': 'Assembly mate conflicts with existing constraints.',
  'diag.missingReference': 'Upstream face or edge reference was lost after a feature edit.',
  'diag.rebuildFailed': 'Feature rebuild failed: {detail}',
} as const;

export type StudioI18nKey = keyof typeof EN_MESSAGES;

const KO_MESSAGES: Record<StudioI18nKey, string> = {
  // Workspaces
  'workspace.design': '설계',
  'workspace.assemble': '어셈블리',
  'workspace.draw': '도면',
  'workspace.manufacture': '제조',
  'workspace.simulate': '해석',
  'workspace.render': '렌더',

  // Document Tabs
  'tabs.part': '파트 스튜디오',
  'tabs.assembly': '어셈블리',
  'tabs.drawing': '2D 도면',
  'tabs.bom': '변수 · BOM',
  'tabs.add': '탭 추가',
  'tabs.rename': '이름 변경',
  'tabs.duplicate': '복제',
  'tabs.moveLeft': '왼쪽으로 이동',
  'tabs.moveRight': '오른쪽으로 이동',
  'tabs.delete': '탭 삭제',

  // Ribbon & Modeling Commands
  'cmd.sketch': '스케치',
  'cmd.extrude': '돌출',
  'cmd.revolve': '회전',
  'cmd.sweep': '스윕',
  'cmd.loft': '로프트',
  'cmd.carve': '조각',
  'cmd.fillet': '필렛',
  'cmd.chamfer': '모따기',
  'cmd.shell': '쉘',
  'cmd.hole': '구멍',
  'cmd.mirror': '대칭 복사',
  'cmd.pattern': '패턴',
  'cmd.draft': '구배',
  'cmd.boolean': '결합 / 불리언',
  'cmd.offset': '오프셋',
  'cmd.rib': '리브',
  'cmd.section': '단면 보기',
  'cmd.measure': '측정',
  'cmd.mate': '메이트',
  'cmd.explode': '분해도',
  'cmd.interference': '간섭 검사',

  // Inspector & File Actions
  'inspector.parameters': '매개변수',
  'inspector.materials': '재질',
  'inspector.history': '피처 히스토리',
  'inspector.properties': '속성',
  'inspector.selectionSets': '선택 세트',
  'inspector.displayStates': '표시 상태',
  'inspector.library': '라이브러리',
  'inspector.measure': '측정',
  'nav.tree': '트리',
  'nav.specs': '스펙',
  'nav.versions': '버전',
  'topbar.new': '새 파트',
  'topbar.library': '라이브러리',
  'topbar.plugins': '플러그인',
  'topbar.parameters': '매개변수',
  'topbar.versions': '버전',
  'topbar.inspector': '속성 창',
  'topbar.ai': 'AI',
  'topbar.finish': '완료',
  'topbar.lookAt': '정면 보기',
  'ribbon.solid': '솔리드',
  'ribbon.surface': '곡면',
  'ribbon.sheet': '판금',
  'ribbon.mesh': '메시',
  'ribbon.parts': '부품',
  'ribbon.inspect': '검사',
  'viewport.ortho': '직교',
  'viewport.persp': '원근',
  'viewport.bodies': '바디',
  'file.save': '저장 (.bcad)',
  'file.open': '열기',
  'file.import': '가져오기',
  'file.exportStep': 'STEP 내보내기',
  'file.exportDxf': 'DXF 내보내기',
  'file.exportStl': 'STL 내보내기',
  'file.packAndGo': 'Pack & Go (.bcad-pkg.zip)',
  'common.undo': '실행 취소',
  'common.redo': '다시 실행',
  'common.apply': '적용',
  'common.cancel': '취소',
  'common.delete': '삭제',
  'common.close': '닫기',
  'common.language': '언어',

  // Tooltips
  'tooltip.sketch': '평면 또는 기준면 위에 2D 파라메트릭 스케치를 생성하거나 편집합니다.',
  'tooltip.extrude': '닫힌 스케치 프로파일을 돌출하여 솔리드 형상을 추가하거나 절단합니다.',
  'tooltip.carve': '정면(XZ)·측면(YZ)·평면(XY) 2~3방향 실루엣 스케치를 교차해 하나의 3D 솔리드를 조각합니다.',
  'tooltip.fillet': '선택한 모서리에 일정 또는 가변 반경의 둥근 필렛을 적용합니다.',
  'tooltip.shell': '선택한 면을 제거하고 균일한 벽 두께로 솔리드 내부를 비웁니다.',
  'tooltip.export': '현재 파트 또는 어셈블리를 STEP, DXF, STL, 3MF 형식으로 내보냅니다.',

  // Kernel Diagnostics
  'diag.nonManifold': '비다양체(Non-manifold) 형상이 감지되었습니다. 하나의 모서리에 3개 이상의 면이 연결되었습니다.',
  'diag.selfIntersection': '자기 교차(Self-intersection) 곡선 또는 곡면이 감지되었습니다. 치수나 반경을 조정하세요.',
  'diag.zeroThickness': '두께가 0인 형상은 생성할 수 없습니다. 오프셋이나 겹침을 늘려주세요.',
  'diag.openProfile': '스케치 프로파일이 열려 있습니다. 돌출하기 전에 폐곡선으로 닫아주세요.',
  'diag.overConstrained': '스케치가 과구속 상태입니다. 충돌하는 구속조건이나 치수를 제거하세요.',
  'diag.underConstrained': '스케치가 미구속 상태입니다 (남은 자유도: {count}).',
  'diag.filletRadiusTooLarge': '선택한 모서리에 비해 필렛 반경이 너무 큽니다. 더 작은 값을 입력하세요.',
  'diag.shellFailed': '지정한 벽 두께로 쉘 작업을 수행할 수 없습니다.',
  'diag.booleanFailed': '불리언 연산에 실패했습니다. 공면(coincident) 또는 접선 접촉을 확인하세요.',
  'diag.mateConflict': '어셈블리 메이트가 기존 구속조건과 충돌합니다.',
  'diag.missingReference': '상위 피처 편집으로 인해 참조하던 면 또는 모서리를 찾을 수 없습니다.',
  'diag.rebuildFailed': '피처 재생성에 실패했습니다: {detail}',
};

export const STUDIO_I18N_DICTIONARY: Record<StudioLocale, Record<StudioI18nKey, string>> = {
  en: EN_MESSAGES,
  ko: KO_MESSAGES,
};

export const STUDIO_LOCALE_STORAGE_KEY = 'barocss.studio.locale.v1';

const localeListeners = new Set<(locale: StudioLocale) => void>();

export function t(
  locale: StudioLocale,
  key: StudioI18nKey,
  params?: Record<string, string | number>,
): string {
  const dict = STUDIO_I18N_DICTIONARY[locale] ?? STUDIO_I18N_DICTIONARY.en;
  let template = dict[key] ?? STUDIO_I18N_DICTIONARY.en[key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
    }
  }
  return template;
}

const DIAGNOSTIC_CODE_MAP: Record<string, StudioI18nKey> = {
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
};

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
