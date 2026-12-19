export type A11yLocale = 'en' | 'ko';

export interface AccessibleButtonProps {
  readonly 'aria-label': string;
  readonly title: string;
}

const NO_SKETCH_TEXT_REASON: Readonly<Record<A11yLocale, string>> = {
  en: 'Add sketch text first.',
  ko: '먼저 스케치 텍스트를 추가하세요.',
};

export function buildAccessibleButtonProps(
  label: string,
  tooltip?: string,
): AccessibleButtonProps {
  const resolvedLabel = label.trim() || 'Action';
  const resolvedTooltip = (tooltip ?? resolvedLabel).trim() || resolvedLabel;
  return {
    'aria-label': resolvedLabel,
    title: resolvedTooltip,
  };
}

export function auditOutlineNoneFocusSafety(rule: {
  readonly removesOutline: boolean;
  readonly hasFocusVisibleRing: boolean;
}): { readonly safe: boolean; readonly issue: string | null } {
  if (rule.removesOutline && !rule.hasFocusVisibleRing) {
    return {
      safe: false,
      issue: 'outline:none without :focus-visible replacement hides keyboard focus.',
    };
  }
  return { safe: true, issue: null };
}

export function getPaletteNoSketchTextReason(locale: A11yLocale = 'en'): {
  readonly ok: false;
  readonly reason: string;
} {
  return {
    ok: false,
    reason: NO_SKETCH_TEXT_REASON[locale],
  };
}
