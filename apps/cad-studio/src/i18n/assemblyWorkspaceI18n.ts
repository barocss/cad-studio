export type AssemblyLocale = 'en' | 'ko';

const ASSEMBLY_WORKSPACE_LABELS: Record<AssemblyLocale, Record<string, string>> = {
  en: {
    'assemble.library': 'Library',
    'assemble.mates': 'Mates',
    'assemble.joints': 'Joints',
    'assemble.steps': 'Steps',
    'assemble.cut': 'Assembly Cut',
    'assemble.pattern': 'Pattern',
    'assemble.panel.exportStepAp242': 'Export STEP AP242',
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
    'assemble.panel.exportStepAp242': 'STEP AP242 내보내기',
    'assemble.inContext.finish': '완료',
    'assemble.inContext.cancel': '취소',
  },
};

export function getAssemblyLabel(
  key: string,
  locale: AssemblyLocale = 'en',
): string {
  return ASSEMBLY_WORKSPACE_LABELS[locale][key] ?? ASSEMBLY_WORKSPACE_LABELS.en[key] ?? key;
}

export function shouldClearErrorToastOnContextChange(
  previousContextKey: string,
  nextContextKey: string,
): boolean {
  return previousContextKey !== nextContextKey;
}
