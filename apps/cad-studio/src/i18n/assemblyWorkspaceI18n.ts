import enAssemble from './locales/en/assemble.json';
import koAssemble from './locales/ko/assemble.json';

export type AssemblyLocale = 'en' | 'ko';

/**
 * Pending keys to add to `locales/{en,ko}/assemble.json` once those split domain JSON files
 * are updated in a single local commit (`assemble.panel.exportStepAp242` is already present).
 */
export const ASSEMBLY_WORKSPACE_PENDING_KEYS: Record<AssemblyLocale, Record<string, string>> = {
  en: {
    'assemble.library': 'Library',
    'assemble.mates': 'Mates',
    'assemble.joints': 'Joints',
    'assemble.steps': 'Steps',
    'assemble.cut': 'Assembly Cut',
    'assemble.pattern': 'Pattern',
    'assemble.inContext.finish': 'Finish',
    'assemble.inContext.cancel': 'Cancel',
  },
  ko: {
    'assemble.library': '라이브러리',
    'assemble.mates': '메이트',
    'assemble.joints': '조인트',
    'assemble.steps': '단계',
    'assemble.cut': '어셈블리 절삭',
    'assemble.pattern': '패턴',
    'assemble.inContext.finish': '완료',
    'assemble.inContext.cancel': '취소',
  },
};

const ASSEMBLY_DOMAIN_MESSAGES: Record<AssemblyLocale, Record<string, string>> = {
  en: { ...ASSEMBLY_WORKSPACE_PENDING_KEYS.en, ...(enAssemble as Record<string, string>) },
  ko: { ...ASSEMBLY_WORKSPACE_PENDING_KEYS.ko, ...(koAssemble as Record<string, string>) },
};

export function getAssemblyLabel(
  key: string,
  locale: AssemblyLocale = 'en',
): string {
  return ASSEMBLY_DOMAIN_MESSAGES[locale][key] ?? ASSEMBLY_DOMAIN_MESSAGES.en[key] ?? key;
}

export function shouldClearErrorToastOnContextChange(
  previousContextKey: string,
  nextContextKey: string,
): boolean {
  return previousContextKey !== nextContextKey;
}
