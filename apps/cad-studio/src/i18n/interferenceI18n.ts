import type { StudioLocale } from './studioI18n';

const EN_MESSAGES = Object.freeze({
  'interference.ariaLabel': 'Interference',
  'interference.title': 'INTERFERENCE',
  'interference.close': 'Close interference',
  'interference.checking': 'Checking…',
  'interference.order': 'Order',
  'interference.orderAria': 'Interference order',
  'interference.orderOriginal': 'Original order',
  'interference.orderLargest': 'Largest volume first',
  'interference.orderSmallest': 'Smallest volume first',
  'interference.scopeAria': 'Interference check scope',
  'interference.scopeAll': 'All base bodies · {bodies} bodies · {pairs} pairs',
  'interference.scopeSelected': 'Selected base bodies · {bodies} bodies · {pairs} pairs',
  'interference.hiddenIncluded': 'hidden (included)',
  'interference.snapshotNote': 'Results belong to this check. Changing selection does not rerun it.',
  'interference.selectHint': 'Select at least two bodies to check only that selection.',
  'interference.noOverlap': 'No bodies overlap.',
  'interference.failed': 'Interference check failed. {count} pairs could not be checked.',
  'interference.incomplete': 'Interference check incomplete. {count} pairs could not be checked.',
  'recovery.later': 'Later',
  'recovery.reopenBanner': 'Unsaved copy: {fileName}',
  'recovery.reopenBannerAria': 'Reopen unsaved recovery dialog for {fileName}',
  'bom.renameHint': 'Rename this part in the Model Tree to display a custom name in BOM',
} as const);

export type StudioCompanionI18nKey = keyof typeof EN_MESSAGES;

const KO_MESSAGES: Readonly<Record<StudioCompanionI18nKey, string>> = Object.freeze({
  'interference.ariaLabel': '간섭 검사',
  'interference.title': '간섭 검사',
  'interference.close': '간섭 검사 닫기',
  'interference.checking': '검사 중…',
  'interference.order': '정렬',
  'interference.orderAria': '간섭 정렬 순서',
  'interference.orderOriginal': '원래 순서',
  'interference.orderLargest': '큰 부피 순',
  'interference.orderSmallest': '작은 부피 순',
  'interference.scopeAria': '간섭 검사 범위',
  'interference.scopeAll': '전체 기준 바디 · 바디 {bodies}개 · 쌍 {pairs}개',
  'interference.scopeSelected': '선택한 기준 바디 · 바디 {bodies}개 · 쌍 {pairs}개',
  'interference.hiddenIncluded': '숨김 포함',
  'interference.snapshotNote': '현재 검사 시점의 결과입니다. 선택을 변경해도 자동 재실행되지 않습니다.',
  'interference.selectHint': '바디를 2개 이상 선택하면 선택한 항목만 검사할 수 있습니다.',
  'interference.noOverlap': '겹치는 바디가 없습니다.',
  'interference.failed': '간섭 검사에 실패했습니다. {count}개 쌍을 검사할 수 없습니다.',
  'interference.incomplete': '간섭 검사가 일부 완료되지 않았습니다. {count}개 쌍을 검사할 수 없습니다.',
  'recovery.later': '나중에',
  'recovery.reopenBanner': '복구 가능: {fileName}',
  'recovery.reopenBannerAria': '{fileName} 복구 다이얼로그 다시 열기',
  'bom.renameHint': '모델 트리에서 부품 이름을 변경하면 BOM에 표시됩니다',
});

export function translateStudioCompanion(
  locale: StudioLocale,
  key: StudioCompanionI18nKey,
  vars?: Record<string, string | number>,
): string {
  const table = locale === 'ko' ? KO_MESSAGES : EN_MESSAGES;
  let text: string = table[key] ?? EN_MESSAGES[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
