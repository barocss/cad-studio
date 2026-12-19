export type AnalysisKind = 'static' | 'modal' | 'buckling' | 'thermal';

export type FreshnessStatus = 'empty' | 'fresh' | 'stale';

export type InvalidationReason =
  | 'material_changed'
  | 'mesh_changed'
  | 'load_changed'
  | 'constraint_changed'
  | 'geometry_changed';

export type FreshnessLocale = 'en' | 'ko';

export interface AnalysisInputSnapshot {
  readonly materialId: string;
  readonly meshSignature: string;
  readonly loadSignature: string;
  readonly constraintSignature: string;
  readonly geometryVersion: number;
}

export interface AnalysisResultEntry<T = unknown> {
  readonly kind: AnalysisKind;
  readonly result: T | null;
  readonly snapshot: AnalysisInputSnapshot | null;
  readonly computedAt: number | null;
}

export interface AnalysisFreshnessEvaluation {
  readonly kind: AnalysisKind;
  readonly status: FreshnessStatus;
  readonly reasons: readonly InvalidationReason[];
  readonly hasRetainedResult: boolean;
  readonly badgeLabel: string;
  readonly noticeMessage: string;
}

const LOCALE_BADGES: Readonly<Record<FreshnessLocale, Readonly<Record<FreshnessStatus, string>>>> = {
  en: {
    empty: 'Not run',
    fresh: 'Up to date',
    stale: 'Out of date — re-run required',
  },
  ko: {
    empty: '미실행',
    fresh: '최신',
    stale: '이전 결과 — 재해석 필요',
  },
};

const REASON_LABELS: Readonly<Record<FreshnessLocale, Readonly<Record<InvalidationReason, string>>>> = {
  en: {
    material_changed: 'material changed',
    mesh_changed: 'mesh changed',
    load_changed: 'load changed',
    constraint_changed: 'constraint changed',
    geometry_changed: 'geometry changed',
  },
  ko: {
    material_changed: '재질 변경',
    mesh_changed: '메시 변경',
    load_changed: '하중 변경',
    constraint_changed: '구속조건 변경',
    geometry_changed: '형상 변경',
  },
};

const NOTICE_TEMPLATES: Readonly<Record<FreshnessLocale, { readonly stalePrefix: string; readonly empty: string; readonly fresh: string }>> = {
  en: {
    stalePrefix: 'Previous results retained for reference',
    empty: 'No analysis results yet. Run analysis to compute results.',
    fresh: 'Results match the current model inputs.',
  },
  ko: {
    stalePrefix: '비교를 위해 이전 결과를 유지하고 있습니다',
    empty: '아직 해석 결과가 없습니다. 해석을 실행해 결과를 확인하세요.',
    fresh: '현재 모델 입력 조건과 일치하는 최신 결과입니다.',
  },
};

export function diffAnalysisSnapshots(
  previous: AnalysisInputSnapshot,
  current: AnalysisInputSnapshot,
): readonly InvalidationReason[] {
  const reasons: InvalidationReason[] = [];
  if (previous.materialId !== current.materialId) reasons.push('material_changed');
  if (previous.meshSignature !== current.meshSignature) reasons.push('mesh_changed');
  if (previous.loadSignature !== current.loadSignature) reasons.push('load_changed');
  if (previous.constraintSignature !== current.constraintSignature) reasons.push('constraint_changed');
  if (previous.geometryVersion !== current.geometryVersion) reasons.push('geometry_changed');
  return reasons;
}

export function evaluateAnalysisFreshness<T>(
  entry: AnalysisResultEntry<T>,
  current: AnalysisInputSnapshot,
  locale: FreshnessLocale = 'en',
): AnalysisFreshnessEvaluation {
  if (entry.result === null || entry.snapshot === null) {
    return {
      kind: entry.kind,
      status: 'empty',
      reasons: [],
      hasRetainedResult: false,
      badgeLabel: LOCALE_BADGES[locale].empty,
      noticeMessage: NOTICE_TEMPLATES[locale].empty,
    };
  }

  const reasons = diffAnalysisSnapshots(entry.snapshot, current);
  if (reasons.length === 0) {
    return {
      kind: entry.kind,
      status: 'fresh',
      reasons: [],
      hasRetainedResult: true,
      badgeLabel: LOCALE_BADGES[locale].fresh,
      noticeMessage: NOTICE_TEMPLATES[locale].fresh,
    };
  }

  const reasonText = reasons.map((reason) => REASON_LABELS[locale][reason]).join(', ');
  return {
    kind: entry.kind,
    status: 'stale',
    reasons,
    hasRetainedResult: true,
    badgeLabel: LOCALE_BADGES[locale].stale,
    noticeMessage: `${NOTICE_TEMPLATES[locale].stalePrefix} (${reasonText}).`,
  };
}

export function reconcileAnalysisResultOnInputChange<T>(
  entry: AnalysisResultEntry<T>,
  current: AnalysisInputSnapshot,
  locale: FreshnessLocale = 'en',
): {
  readonly entry: AnalysisResultEntry<T>;
  readonly freshness: AnalysisFreshnessEvaluation;
} {
  const freshness = evaluateAnalysisFreshness(entry, current, locale);
  return {
    entry,
    freshness,
  };
}
