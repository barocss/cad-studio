import type { StudioLocale } from './studioI18n';

const EN_MESSAGES = Object.freeze({
  'templates.loadingCard': 'Loading…',
  'templates.loadingBanner': 'Opening {name}…',
  'sectionBar.advanced': 'Advanced',
  'sectionBar.hideAdvanced': 'Simple',
  'sectionBar.advancedAria': 'Toggle advanced section modes',
  'sectionBar.positionInputAria': 'Section plane position (mm)',
  'palette.unavailable': 'Unavailable',
  'palette.blocked': 'Blocked',
  'palette.workspaceContext': 'Workspace: {workspace}',
} as const);

export type UxPolishI18nKey = keyof typeof EN_MESSAGES;

const KO_MESSAGES: Readonly<Record<UxPolishI18nKey, string>> = Object.freeze({
  'templates.loadingCard': '여는 중…',
  'templates.loadingBanner': '{name} 여는 중…',
  'sectionBar.advanced': '고급',
  'sectionBar.hideAdvanced': '간단히',
  'sectionBar.advancedAria': '고급 단면 모드 접기/펼치기',
  'sectionBar.positionInputAria': '단면 평면 위치 (mm)',
  'palette.unavailable': '사용 불가',
  'palette.blocked': '차단됨',
  'palette.workspaceContext': '작업공간: {workspace}',
});

export function translateUxPolish(
  locale: StudioLocale,
  key: UxPolishI18nKey,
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

/** Pure helper indicating whether a template/sample card is currently opening (#833). */
export function isTemplateCardLoading(loadingItemId: string | null, itemId: string): boolean {
  return loadingItemId !== null && loadingItemId === itemId;
}
