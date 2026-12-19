export type MeasurePromoteLocale = 'en' | 'ko';

export type PromotedVariableFreshness = 'fresh' | 'stale';

export interface MeasurementReading {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly unit: string;
  readonly geometryVersion: number;
}

export interface PromotedVariableRecord {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly unit: string;
  readonly sourceMeasurementId: string;
  readonly measuredAtGeometryVersion: number;
  readonly formulaRef: string;
  readonly freshness: PromotedVariableFreshness;
}

const PROMOTE_BUTTON_LABELS: Readonly<Record<MeasurePromoteLocale, string>> = {
  en: 'Promote to parameter',
  ko: '파라미터로 승격',
};

const REFRESH_BUTTON_LABELS: Readonly<Record<MeasurePromoteLocale, string>> = {
  en: 'Re-measure',
  ko: '재측정',
};

const FRESHNESS_BADGE_LABELS: Readonly<
  Record<MeasurePromoteLocale, Readonly<Record<PromotedVariableFreshness, string>>>
> = {
  en: {
    fresh: 'Up to date',
    stale: 'Out of date',
  },
  ko: {
    fresh: '최신',
    stale: '낡음',
  },
};

export function sanitizeParameterName(rawName: string): string {
  const normalized = rawName
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '');
  if (!normalized) return 'measured_param';
  return /^[0-9]/.test(normalized) ? `m_${normalized}` : normalized;
}

export function promoteMeasurementToParameter(
  reading: MeasurementReading,
): PromotedVariableRecord {
  const safeName = sanitizeParameterName(reading.name);
  return {
    id: `param_${reading.id}`,
    name: safeName,
    value: reading.value,
    unit: reading.unit,
    sourceMeasurementId: reading.id,
    measuredAtGeometryVersion: reading.geometryVersion,
    formulaRef: safeName,
    freshness: 'fresh',
  };
}

export function syncPromotedVariablesFreshness(
  variables: readonly PromotedVariableRecord[],
  currentGeometryVersion: number,
): readonly PromotedVariableRecord[] {
  return variables.map((variable) => ({
    ...variable,
    freshness:
      variable.measuredAtGeometryVersion === currentGeometryVersion ? 'fresh' : 'stale',
  }));
}

export function refreshPromotedVariableFromReading(
  variable: PromotedVariableRecord,
  updatedReading: MeasurementReading,
): PromotedVariableRecord {
  return {
    ...variable,
    value: updatedReading.value,
    unit: updatedReading.unit,
    measuredAtGeometryVersion: updatedReading.geometryVersion,
    freshness: 'fresh',
  };
}

export function getMeasurePromoteCopy(locale: MeasurePromoteLocale): {
  readonly promoteLabel: string;
  readonly refreshLabel: string;
  readonly badgeLabels: Readonly<Record<PromotedVariableFreshness, string>>;
} {
  return {
    promoteLabel: PROMOTE_BUTTON_LABELS[locale],
    refreshLabel: REFRESH_BUTTON_LABELS[locale],
    badgeLabels: FRESHNESS_BADGE_LABELS[locale],
  };
}
