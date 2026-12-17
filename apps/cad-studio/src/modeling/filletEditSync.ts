export type FilletLocale = 'en' | 'ko';

export interface FilletFeatureNode {
  id: string;
  radiusMm: number;
  label: string;
}

const FILLET_ERROR_MESSAGES: Record<FilletLocale, Record<string, string>> = {
  en: {
    RADIUS_EXCEEDS_FACE: 'Fillet radius is too large for the selected face. Try a smaller value.',
    INVALID_RADIUS: 'Fillet radius must be a positive number.',
  },
  ko: {
    RADIUS_EXCEEDS_FACE: '필렛 반지름이 선택한 면에 비해 너무 큽니다. 더 작은 값을 입력하세요.',
    INVALID_RADIUS: '필렛 반지름은 0보다 큰 숫자여야 합니다.',
  },
};

export function formatFilletErrorMessage(rawCode: string, locale: FilletLocale): string {
  const table = FILLET_ERROR_MESSAGES[locale];
  return table[rawCode] ?? rawCode;
}

export function formatFilletTreeLabel(radiusMm: number): string {
  const normalized = Number(radiusMm.toFixed(3));
  return `Fillet R${normalized}`;
}

export function applySafeFilletRadius(
  node: FilletFeatureNode,
  safeRadiusMm: number,
): FilletFeatureNode {
  return {
    ...node,
    radiusMm: safeRadiusMm,
    label: formatFilletTreeLabel(safeRadiusMm),
  };
}
