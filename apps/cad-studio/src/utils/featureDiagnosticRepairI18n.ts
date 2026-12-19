export type DiagnosticLocale = 'en' | 'ko';

export type DiagnosticFeatureKind =
  | 'shell'
  | 'fillet'
  | 'chamfer'
  | 'draft'
  | 'sew'
  | 'frame';

const SAFE_VALUE_LABEL_TEMPLATE: Readonly<Record<DiagnosticLocale, string>> = {
  en: 'Apply safe value',
  ko: '안전값 적용',
};

const FEATURE_LABELS: Readonly<
  Record<DiagnosticLocale, Readonly<Record<DiagnosticFeatureKind, string>>>
> = {
  en: {
    shell: 'Shell',
    fillet: 'Fillet',
    chamfer: 'Chamfer',
    draft: 'Draft',
    sew: 'Sew',
    frame: 'Frame',
  },
  ko: {
    shell: '쉘',
    fillet: '필렛',
    chamfer: '챔퍼',
    draft: '구배',
    sew: '결합',
    frame: '프레임',
  },
};

export function formatSafeValueButtonLabel(
  formattedValueWithUnit: string,
  locale: DiagnosticLocale = 'en',
): string {
  return `${SAFE_VALUE_LABEL_TEMPLATE[locale]} (${formattedValueWithUnit})`;
}

export function buildSafeRepairDescriptor(params: {
  readonly feature: DiagnosticFeatureKind;
  readonly fieldKey: string;
  readonly formattedValueWithUnit: string;
  readonly locale: DiagnosticLocale;
}): {
  readonly feature: DiagnosticFeatureKind;
  readonly featureLabel: string;
  readonly fieldKey: string;
  readonly label: string;
} {
  return {
    feature: params.feature,
    featureLabel: FEATURE_LABELS[params.locale][params.feature],
    fieldKey: params.fieldKey,
    label: formatSafeValueButtonLabel(params.formattedValueWithUnit, params.locale),
  };
}
