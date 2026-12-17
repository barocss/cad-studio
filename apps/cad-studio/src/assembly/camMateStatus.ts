export type CamMateLocale = 'en' | 'ko';

export interface CamMateStatusInfo {
  isConstrainedByPrimarySolver: false;
  statusCode: 'CAM_EXPERIMENTAL_LIMIT';
  guidance: string;
}

const CAM_GUIDANCE: Record<CamMateLocale, string> = {
  en: 'Cam mates are currently preview-only in the primary solver. Use discrete contact poses or constraint sets as a workaround.',
  ko: '캠 메이트는 현재 주 솔버에서 구속이 적용되지 않는 미리보기 상태입니다. 접촉 구간별 자세 또는 구속 세트로 우회해 주세요.',
};

export function getCamMateStatusInfo(
  locale: CamMateLocale = 'en',
): CamMateStatusInfo {
  return {
    isConstrainedByPrimarySolver: false,
    statusCode: 'CAM_EXPERIMENTAL_LIMIT',
    guidance: CAM_GUIDANCE[locale],
  };
}
