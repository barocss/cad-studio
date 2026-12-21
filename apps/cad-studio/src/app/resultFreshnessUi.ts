import {
  clearanceResult,
  feaResult,
  inputFreshnessOf,
  interferenceResult,
  type InputName,
  type Result as FreshnessStampedResult,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

export type { FreshnessStampedResult };

export interface EvaluatedResultFreshnessUi {
  readonly status: 'current' | 'stale';
  readonly staleInputs: readonly InputName[];
  readonly inputsText: string;
  readonly badgeText: string;
  readonly bannerText: string;
}

const INPUT_NAME_KEY: Partial<Readonly<Record<InputName, StudioMessageKey>>> = Object.freeze({
  model: 'freshness.input.model',
  material: 'freshness.input.material',
  simulation: 'freshness.input.simulation',
  pose: 'freshness.input.pose',
  references: 'freshness.input.references',
});

let studioFreshnessRunSeq = 0;
function nextRunId(prefix: string): string {
  studioFreshnessRunSeq += 1;
  return `${prefix}-${studioFreshnessRunSeq}`;
}

export function formatStaleInputsList(locale: StudioLocale, staleInputs: readonly InputName[]): string {
  if (!staleInputs.length) return studioT(locale, 'freshness.input.model');
  return staleInputs.map(name => studioT(locale, INPUT_NAME_KEY[name] ?? 'freshness.input.model')).join(', ');
}

export function stampStudioFeaResult(doc: StudioDoc, payload: unknown): FreshnessStampedResult {
  return feaResult(doc, nextRunId('fea'), {
    status: 'ok',
    value: payload,
  });
}

export function stampStudioInterferenceResult(
  doc: StudioDoc,
  payload: unknown,
  poseOverride?: unknown,
): FreshnessStampedResult {
  return interferenceResult(doc, nextRunId('interference'), {
    status: 'ok',
    value: payload,
    ...(poseOverride !== undefined ? { poseOverride } : {}),
  });
}

export function stampStudioClearanceResult(
  doc: StudioDoc,
  payload: unknown,
  poseOverride?: unknown,
): FreshnessStampedResult {
  return clearanceResult(doc, nextRunId('clearance'), {
    status: 'ok',
    value: payload,
    ...(poseOverride !== undefined ? { poseOverride } : {}),
  });
}

export function evaluateResultFreshnessUi(
  stamped: FreshnessStampedResult | null | undefined,
  currentDoc: StudioDoc | null | undefined,
  bannerKey: 'freshness.feaStaleBanner' | 'freshness.interferenceStaleBanner' | 'freshness.clearanceStaleBanner',
  locale: StudioLocale,
  poseOverride?: unknown,
): EvaluatedResultFreshnessUi | null {
  if (!stamped || !currentDoc) return null;
  const evaluated = inputFreshnessOf(
    stamped,
    currentDoc,
    poseOverride !== undefined ? { poseOverride } : undefined,
  );
  const status: 'current' | 'stale' = evaluated.state === 'current' ? 'current' : 'stale';
  const inputsText = formatStaleInputsList(locale, evaluated.changed);
  return {
    status,
    staleInputs: evaluated.changed,
    inputsText,
    badgeText: status === 'stale'
      ? studioT(locale, 'freshness.badge.stale', { inputs: inputsText })
      : '',
    bannerText: status === 'stale'
      ? studioT(locale, bannerKey, { inputs: inputsText })
      : '',
  };
}
