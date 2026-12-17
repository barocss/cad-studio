import type { StudioLocale } from './studioI18n';

export type AssemblyMeasurementUxKey =
  | 'measurePromoteNameAria'
  | 'measurePromoteNamePlaceholder'
  | 'measurePromoteButton'
  | 'measurePromoteSuccess'
  | 'measurePromoteUnavailable'
  | 'dofConflictMatesHint'
  | 'partInsertPlacedTitle'
  | 'partInsertPlacedHint';

const EN: Record<AssemblyMeasurementUxKey, string> = {
  measurePromoteNameAria: 'Parameter name for promoted measurement',
  measurePromoteNamePlaceholder: 'Param name (e.g. gap_mm)',
  measurePromoteButton: 'Promote to Parameter',
  measurePromoteSuccess: 'Promoted {name} = {value} to Parameters.',
  measurePromoteUnavailable: 'Parameter promotion is unavailable in the current editing state.',
  dofConflictMatesHint: 'Conflicting mates: {mates}',
  partInsertPlacedTitle: 'Part placed beside existing geometry',
  partInsertPlacedHint: '{name} was positioned at X={x} mm to avoid overlapping existing parts. Use Assembly Mates to align it.',
};

const KO: Record<AssemblyMeasurementUxKey, string> = {
  measurePromoteNameAria: '승격할 측정 파라미터 이름',
  measurePromoteNamePlaceholder: '파라미터 이름 (예: gap_mm)',
  measurePromoteButton: '파라미터로 승격',
  measurePromoteSuccess: '{name} = {value} 값이 파라미터로 승격되었습니다.',
  measurePromoteUnavailable: '현재 편집 상태에서는 파라미터 승격을 적용할 수 없습니다.',
  dofConflictMatesHint: '충돌 메이트: {mates}',
  partInsertPlacedTitle: '기존 형상 옆에 부품을 배치했습니다',
  partInsertPlacedHint: '기존 부품과 겹치지 않도록 {name}을(를) X={x} mm 위치에 배치했습니다. 어셈블리 메이트로 정렬할 수 있습니다.',
};

const DICT: Record<StudioLocale, Record<AssemblyMeasurementUxKey, string>> = {
  en: EN,
  ko: KO,
};

export function assemblyMeasurementUxT(
  locale: StudioLocale,
  key: AssemblyMeasurementUxKey,
  vars?: Record<string, string | number>,
): string {
  const table = DICT[locale] ?? EN;
  let text = table[key] ?? EN[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
