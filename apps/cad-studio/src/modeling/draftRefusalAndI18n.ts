export type DraftLocale = 'en' | 'ko';

export interface DraftPanelLabels {
  neutral: string;
  sides: string;
  pull: string;
  neutralPlane: string;
  bodyEnd: string;
  angle: string;
}

const DRAFT_PANEL_LABELS: Record<DraftLocale, DraftPanelLabels> = {
  en: {
    neutral: 'Neutral',
    sides: 'Sides',
    pull: 'Pull',
    neutralPlane: 'Neutral plane',
    bodyEnd: 'Body end',
    angle: 'Angle',
  },
  ko: {
    neutral: '중립',
    sides: '측면',
    pull: '인발 방향',
    neutralPlane: '중립 평면',
    bodyEnd: '바디 끝단',
    angle: '각도',
  },
};

const DRAFT_ERROR_MESSAGES: Record<DraftLocale, Record<string, string>> = {
  en: {
    DRAFT_REFUSAL: 'Draft angle is outside the valid range for the selected faces.',
    RADIUS_EXCEEDS_FACE: 'Value exceeds the safe geometric limit for the selected face.',
  },
  ko: {
    DRAFT_REFUSAL: '입력한 구배 각도가 선택한 면의 유효 범위를 벗어났습니다.',
    RADIUS_EXCEEDS_FACE: '입력한 값이 선택한 면의 안전 기하 한계를 초과했습니다.',
  },
};

export function getDraftPanelLabels(locale: DraftLocale): DraftPanelLabels {
  return DRAFT_PANEL_LABELS[locale];
}

export function formatDraftErrorMessage(rawCode: string, locale: DraftLocale): string {
  return DRAFT_ERROR_MESSAGES[locale][rawCode] ?? rawCode;
}

export function formatApplySafeValueLabel(locale: DraftLocale, valueDeg: number): string {
  const safeVal = Number(valueDeg.toFixed(1));
  const prefix: Record<DraftLocale, string> = {
    en: 'Apply safe value',
    ko: '안전값 적용',
  };
  return `${prefix[locale]} (${safeVal}°)`;
}
