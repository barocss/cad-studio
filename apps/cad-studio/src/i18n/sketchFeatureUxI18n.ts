import type { StudioLocale } from './studioI18n';

export type NodeEditorApplyDisabledReason =
  | 'unchanged'
  | 'locked'
  | 'preview-pending'
  | 'preview-error'
  | 'incomplete'
  | 'invalid'
  | 'draft-error';

const CONSTRAINT_REFUSAL_REASON_KO: Readonly<Record<string, string>> = Object.freeze({
  'Select one or more points': '점(꼭짓점)을 하나 이상 선택하세요.',
  'Select one point': '점(꼭짓점)을 하나 선택하세요.',
  'Select two points': '점(꼭짓점)을 두 개 선택하세요.',
  'Select an edge': '선분(모서리)을 하나 선택하세요.',
  'Select two edges': '선분(모서리)을 두 개 선택하세요.',
  'Select a point and an edge': '점 하나와 선분 하나를 선택하세요.',
  'Select two entities': '대상을 두 개 선택하세요.',
  'Select two points and a line': '점 두 개와 대칭축 선분 하나를 선택하세요.',
  'Select an arc or circle': '호 또는 원을 선택하세요.',
  'No active sketch outline.': '활성화된 스케치 윤곽이 없습니다.',
  'Constraint could not be applied.': '구속조건을 적용할 수 없습니다.',
  'Point 1 is the sketch anchor: it is already fixed': '점 1은 스케치 기준점(앵커)이므로 이미 고정되어 있습니다.',
});

const CONSTRAINT_REFUSAL_TABLES: Readonly<Record<StudioLocale, Readonly<Record<string, string>> | null>> = Object.freeze({
  en: null,
  ko: CONSTRAINT_REFUSAL_REASON_KO,
});

export function localizeConstraintRefusalReason(reason: string, locale: StudioLocale): string {
  const trimmed = reason.trim();
  const table = CONSTRAINT_REFUSAL_TABLES[locale];
  if (!table || !trimmed) return trimmed;
  const direct = table[trimmed];
  if (direct) return direct;
  const normalized = trimmed.replace(/\.$/, '');
  return table[normalized] ?? trimmed;
}

const CONSTRAINT_FAILED_HINT_PREFIX: Readonly<Record<StudioLocale, string>> = Object.freeze({
  en: 'Constraint not applied',
  ko: '구속 적용 실패',
});

export function formatConstraintFailedHint(
  constraintLabel: string | null | undefined,
  reason: string,
  locale: StudioLocale,
): string {
  const localizedReason = localizeConstraintRefusalReason(reason, locale);
  const prefix = CONSTRAINT_FAILED_HINT_PREFIX[locale];
  if (constraintLabel && constraintLabel.trim()) {
    return `${constraintLabel.trim()} · ${prefix}: ${localizedReason}`;
  }
  return `${prefix}: ${localizedReason}`;
}

const NODE_EDITOR_EXTRA_FIELD_KO: Readonly<Record<string, string>> = Object.freeze({
  'Start Z': '시작 오프셋',
  'End Z': '끝 오프셋',
  'Start offset': '시작 오프셋',
  'End offset': '끝 오프셋',
  'Start Offset': '시작 오프셋',
  'End Offset': '끝 오프셋',
  Distance: '거리',
  Draft: '기울기',
  'Draft angle': '기울기 각도',
  Offset: '오프셋',
  Length: '길이',
  Spacing: '간격',
  Span: '전체 길이',
  Count: '개수',
  Fillet: '필렛',
  Chamfer: '모따기',
  Depth: '깊이',
  Width: '너비',
  Height: '높이',
  Radius: '반지름',
  Diameter: '지름',
  Angle: '각도',
  Thickness: '두께',
  'Outer Ø': '외경 Ø',
  'Radial ribs': '방사형 리브 수',
  'Base thickness': '밑면 두께',
  'Retention angle': '걸림 각도',
  'Rim width': '테두리 너비',
  'Spar width': '살대 너비',
  'Slot width': '슬롯 너비',
  'Cut depth (0: through)': '절삭 깊이 (0: 관통)',
  'Lip height': '립 높이',
  'Lip thickness': '립 두께',
  'Boundary shape': '경계 형상',
  'Centre U': '중심 U',
  'Centre V': '중심 V',
  'Region snapshot': '영역 스냅샷',
  'Border margin': '테두리 여백',
  Path: '경로',
  Along: '방향',
  'Profile along rail': '레일 기준 프로파일',
  Rail: '레일',
  Output: '출력 형식',
  Chain: '체인',
  'Re-pick': '다시 선택',
});

const NODE_EDITOR_EXTRA_FIELD_TABLES: Readonly<Record<StudioLocale, Readonly<Record<string, string>> | null>> = Object.freeze({
  en: null,
  ko: NODE_EDITOR_EXTRA_FIELD_KO,
});

export function translateNodeEditorFieldLabel(label: string, locale: StudioLocale): string | null {
  const table = NODE_EDITOR_EXTRA_FIELD_TABLES[locale];
  if (!table) return null;
  return table[label] ?? null;
}

const NODE_EDITOR_APPLY_REASON_LABELS: Readonly<Record<StudioLocale, Readonly<Record<NodeEditorApplyDisabledReason, string>>>> = Object.freeze({
  en: Object.freeze({
    unchanged: 'No changes to apply yet.',
    locked: 'Finish the active operation before applying.',
    'preview-pending': 'Waiting for preview verification.',
    'preview-error': 'Fix the feature error before applying.',
    incomplete: 'Complete all required numeric inputs.',
    invalid: 'Fix invalid values before applying.',
    'draft-error': 'Adjust the draft value to resolve the error.',
  }),
  ko: Object.freeze({
    unchanged: '변경된 값이 없어 적용할 수 없습니다.',
    locked: '진행 중인 작업이 완료된 뒤 적용할 수 있습니다.',
    'preview-pending': '미리보기 검증이 완료될 때까지 기다려 주세요.',
    'preview-error': '피처 생성 오류를 수정한 뒤 적용해 주세요.',
    incomplete: '필수 치수 값을 모두 입력해 주세요.',
    invalid: '유효하지 않은 입력값을 수정해 주세요.',
    'draft-error': '기울기 오류를 수정한 뒤 다시 적용해 주세요.',
  }),
});

export function formatNodeEditorApplyDisabledReason(
  reason: NodeEditorApplyDisabledReason,
  locale: StudioLocale,
): string {
  return NODE_EDITOR_APPLY_REASON_LABELS[locale][reason];
}

const MATE_FACE_LABELS_KO: Readonly<Record<string, string>> = Object.freeze({
  'Top Face': '윗면',
  'Top face': '윗면',
  'Bottom Face': '아랫면',
  'Bottom face': '아랫면',
  'Front Face': '앞면',
  'Front face': '앞면',
  'Back Face': '뒷면',
  'Back face': '뒷면',
  'Left Face': '왼쪽 면',
  'Left face': '왼쪽 면',
  'Right Face': '오른쪽 면',
  'Right face': '오른쪽 면',
  Face: '면',
  'Planar face': '평면',
  'Curved face': '곡면',
  'Cylindrical face': '원통면',
});

const MATE_TOOLTIP_COPY: Readonly<Record<StudioLocale, {
  readonly mate: string;
  readonly flipZ: string;
  readonly rotate90: string;
  readonly faceMap: Readonly<Record<string, string>> | null;
}>> = Object.freeze({
  en: Object.freeze({
    mate: 'Mate',
    flipZ: 'F Flip Z',
    rotate90: 'Q 90°',
    faceMap: null,
  }),
  ko: Object.freeze({
    mate: '메이트',
    flipZ: 'F Z반전',
    rotate90: 'Q 90°',
    faceMap: MATE_FACE_LABELS_KO,
  }),
});

export function formatLocalizedMateTriadTooltip(
  faceName: string,
  locale: StudioLocale,
): string {
  const copy = MATE_TOOLTIP_COPY[locale];
  const rawFace = faceName.trim() || 'Face';
  const localizedFace = copy.faceMap?.[rawFace] ?? rawFace;
  return `${copy.mate} · ${localizedFace} · ${copy.flipZ} · ${copy.rotate90}`;
}

const INSERT_NOTICE_COPY: Readonly<Record<StudioLocale, {
  readonly title: string;
  readonly autoPlacedHint: (name: string, x: number, y: number, z: number) => string;
}>> = Object.freeze({
  en: Object.freeze({
    title: 'Part placed without overlap',
    autoPlacedHint: (name: string, x: number, y: number, z: number) => `${name} placed at (${x}, ${y}, ${z}) mm to avoid overlapping existing parts.`,
  }),
  ko: Object.freeze({
    title: '겹침 없이 부품 배치됨',
    autoPlacedHint: (name: string, x: number, y: number, z: number) => `${name} 부품을 기존 부품과 겹치지 않도록 (${x}, ${y}, ${z}) mm 위치에 배치했습니다.`,
  }),
});

export function formatNonOverlappingInsertNotice(
  partName: string,
  position: readonly [number, number, number],
  locale: StudioLocale,
): { readonly title: string; readonly hint: string } {
  const copy = INSERT_NOTICE_COPY[locale];
  return {
    title: copy.title,
    hint: copy.autoPlacedHint(partName, position[0], position[1], position[2]),
  };
}
