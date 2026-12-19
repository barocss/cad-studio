export type SketchReasonLocale = 'en' | 'ko';

export type SketchReasonCode =
  | 'offset_collapsed_contour'
  | 'boolean_min_two_closed_shapes'
  | 'invalid_sweep_path'
  | 'rectangle_zero_area_sweep'
  | 'weld_vertex_self'
  | 'rectangle_min_side'
  | 'corner_radius_non_negative'
  | 'pencil_min_two_points'
  | 'constraint_target_missing'
  | 'topology_invalid_loop'
  | 'edge_extrude_open_profile';

const SKETCH_REASON_MESSAGES: Readonly<
  Record<SketchReasonLocale, Readonly<Record<SketchReasonCode, string>>>
> = {
  en: {
    offset_collapsed_contour: 'Offset distance collapsed the region contour.',
    boolean_min_two_closed_shapes: 'Select at least 2 closed sketch shapes for a 2D Boolean operation.',
    invalid_sweep_path: 'Select a valid 2D sketch path before running sweep.',
    rectangle_zero_area_sweep: 'Rectangle sketch has zero area and cannot be used as a sweep path.',
    weld_vertex_self: 'Cannot weld a vertex to itself.',
    rectangle_min_side: 'Rectangle side must stay at least 0.5 mm.',
    corner_radius_non_negative: 'Corner radius must be >= 0 mm.',
    pencil_min_two_points: 'Pencil stroke needs at least 2 points.',
    constraint_target_missing: 'Select a valid sketch entity for this constraint.',
    topology_invalid_loop: 'Sketch profile loop could not be resolved.',
    edge_extrude_open_profile: 'Select a closed edge loop to extrude.',
  },
  ko: {
    offset_collapsed_contour: '오프셋 거리가 커서 영역 윤곽이 붕괴되었습니다.',
    boolean_min_two_closed_shapes: '2D 불린 연산에는 닫힌 스케치 도형을 2개 이상 선택하세요.',
    invalid_sweep_path: '스윕을 실행하기 전에 유효한 2D 스케치 경로를 선택하세요.',
    rectangle_zero_area_sweep: '면적이 0인 사각형 스케치는 스윕 경로로 사용할 수 없습니다.',
    weld_vertex_self: '정점을 자기 자신과 병합할 수 없습니다.',
    rectangle_min_side: '사각형 변 길이는 최소 0.5 mm 이상이어야 합니다.',
    corner_radius_non_negative: '모서리 반지름은 0 mm 이상이어야 합니다.',
    pencil_min_two_points: '연필 스트로크는 최소 2개 이상의 점이 필요합니다.',
    constraint_target_missing: '이 구속조건에 적용할 유효한 스케치 요소를 선택하세요.',
    topology_invalid_loop: '스케치 프로파일 루프를 해석할 수 없습니다.',
    edge_extrude_open_profile: '돌출하려면 닫힌 엣지 루프를 선택하세요.',
  },
};

const FALLBACK_SWEEP_ERROR: Readonly<Record<SketchReasonLocale, string>> = {
  en: 'Sweep operation could not be completed. Adjust the path or profile and try again.',
  ko: '스윕 작업을 완료할 수 없습니다. 경로 또는 프로파일을 조정한 뒤 다시 시도하세요.',
};

export function formatSketchReason(
  code: SketchReasonCode,
  locale: SketchReasonLocale = 'en',
): string {
  return SKETCH_REASON_MESSAGES[locale][code];
}

export function sanitizeSweepBridgeError(
  rawError: unknown,
  locale: SketchReasonLocale = 'en',
): string {
  const message =
    rawError instanceof Error ? rawError.message : typeof rawError === 'string' ? rawError : '';
  const normalized = message.toLowerCase();

  if (normalized.includes('zero area')) {
    return SKETCH_REASON_MESSAGES[locale].rectangle_zero_area_sweep;
  }
  if (normalized.includes('valid 2d sketch path') || normalized.includes('invalid path')) {
    return SKETCH_REASON_MESSAGES[locale].invalid_sweep_path;
  }
  return FALLBACK_SWEEP_ERROR[locale];
}
