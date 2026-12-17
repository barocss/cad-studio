export type GussetGuidanceCode =
  | 'ready'
  | 'create-frame-first'
  | 'select-two-members'
  | 'select-second-member';

export const GUSSET_GUIDANCE_I18N: Record<'en' | 'ko', Record<Exclude<GussetGuidanceCode, 'ready'>, string>> = {
  en: {
    'create-frame-first': 'Create a frame before adding a gusset.',
    'select-two-members': 'Select two frame members joined by the gusset.',
    'select-second-member': 'Select one more frame member to place the gusset.',
  },
  ko: {
    'create-frame-first': '거셋을 추가하기 전에 먼저 프레임을 생성하세요.',
    'select-two-members': '거셋으로 연결할 프레임 부재 2개를 선택하세요.',
    'select-second-member': '거셋을 연결할 프레임 부재 1개를 추가로 선택하세요.',
  },
};

export function resolveGussetGuidance(
  hasExistingFrame: boolean,
  selectedMemberCount: number,
): GussetGuidanceCode {
  if (!hasExistingFrame) return 'create-frame-first';
  if (selectedMemberCount >= 2) return 'ready';
  if (selectedMemberCount === 1) return 'select-second-member';
  return 'select-two-members';
}
