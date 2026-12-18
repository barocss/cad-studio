export type SolidReasonLocale = 'en' | 'ko';

export type SolidReasonCode =
  | 'shell_face_replacement_unavailable'
  | 'shell_face_replacement_invalid_target'
  | 'fillet_endpoint_requires_single_edge'
  | 'fillet_endpoint_unsupported_curve'
  | 'fillet_endpoint_loading'
  | 'fillet_endpoint_unavailable'
  | 'fillet_family_requires_solid'
  | 'shared_hole_layout_source_changed';

const SOLID_REASON_MESSAGES: Readonly<
  Record<SolidReasonLocale, Readonly<Record<SolidReasonCode, string>>>
> = {
  en: {
    shell_face_replacement_unavailable: 'Shell opening face replacement is unavailable for this feature.',
    shell_face_replacement_invalid_target: 'Select a valid planar face on the shelled body to replace.',
    fillet_endpoint_requires_single_edge: 'Endpoint locations require one original straight or open circular edge.',
    fillet_endpoint_unsupported_curve: 'Endpoint locations are not available for this curve type.',
    fillet_endpoint_loading: 'Reading original edge endpoint locations…',
    fillet_endpoint_unavailable: 'Original edge endpoint locations could not be read.',
    fillet_family_requires_solid: 'A current solid body is needed to choose a fillet type.',
    shared_hole_layout_source_changed: 'The source features changed. Reopen their shared layout.',
  },
  ko: {
    shell_face_replacement_unavailable: '이 피처에서는 쉘 개방면 교체를 사용할 수 없습니다.',
    shell_face_replacement_invalid_target: '교체할 쉘 바디의 유효한 평면을 선택하세요.',
    fillet_endpoint_requires_single_edge: '끝점 위치는 원본 직선 또는 열린 원호 모서리 1개가 필요합니다.',
    fillet_endpoint_unsupported_curve: '이 곡선 유형에는 끝점 위치를 표시할 수 없습니다.',
    fillet_endpoint_loading: '원본 모서리의 끝점 위치를 읽는 중…',
    fillet_endpoint_unavailable: '원본 모서리의 끝점 위치를 읽을 수 없습니다.',
    fillet_family_requires_solid: '필렛 유형을 선택하려면 현재 솔리드 바디가 필요합니다.',
    shared_hole_layout_source_changed: '원본 피처가 변경되었습니다. 공유 레이아웃을 다시 여세요.',
  },
};

export function formatSolidReason(
  code: SolidReasonCode,
  locale: SolidReasonLocale = 'en',
): string {
  return SOLID_REASON_MESSAGES[locale][code];
}
