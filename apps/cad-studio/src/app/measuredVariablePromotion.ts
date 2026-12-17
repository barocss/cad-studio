// ASM-23 (#767): Measured variable promotion (clearance/measurement -> named parameter)
// with model-change refresh reconciliation and stale status tracking.
import { digestOf, revisionContent, type StudioDoc } from '@barocss/cad-model/doc';
import { addParameters, withParameters } from '@barocss/cad-model/engine';
import type { ClearancePair } from '@barocss/cad-model/team/clearanceMap';
import { clearancePairState } from '../viewport/clearanceAnalysis';

export type MeasuredVariableSource =
  | { readonly kind: 'clearance-gap'; readonly pairA: string; readonly pairB: string }
  | { readonly kind: 'measurement'; readonly label: string };

export type MeasuredVariableStatus = 'fresh' | 'stale';

export interface PromotedMeasuredVariable {
  readonly name: string;
  readonly value: number;
  readonly source: MeasuredVariableSource;
  readonly docRevision: string;
  readonly status: MeasuredVariableStatus;
  readonly staleReason?: string;
}

const VALID_PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function roundMeasuredMm(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function samePair(a1: string, b1: string, a2: string, b2: string): boolean {
  return (a1 === a2 && b1 === b2) || (a1 === b2 && b1 === a2);
}

/** Converts an arbitrary measurement label into a valid parameter identifier. */
export function sanitizeMeasuredParamName(label: string, fallback = 'measured_value'): string {
  const cleaned = label
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `m_${cleaned}` : cleaned;
}

/**
 * Promotes a measured value (such as an assembly clearance minGap) into a named
 * parameter in `doc.parameters` so it can drive expressions and configurations (#767).
 */
export function promoteMeasuredVariable(
  doc: StudioDoc,
  input: {
    readonly name: string;
    readonly value: number;
    readonly source: MeasuredVariableSource;
    readonly drivenValues?: Readonly<Record<string, number>>;
  },
): { readonly ok: true; readonly doc: StudioDoc; readonly record: PromotedMeasuredVariable } | { readonly ok: false; readonly error: string } {
  const name = input.name.trim();
  if (!name || !VALID_PARAM_NAME.test(name)) {
    return { ok: false, error: 'Parameter name must start with a letter or underscore and use letters, digits, or underscores.' };
  }
  if (!Number.isFinite(input.value)) {
    return { ok: false, error: 'Measured value must be finite.' };
  }
  if (doc.parameterExpressions && Object.hasOwn(doc.parameterExpressions, name)) {
    return { ok: false, error: `Parameter "${name}" is already driven by an expression.` };
  }
  if (doc.drivenDimensions && Object.hasOwn(doc.drivenDimensions, name)) {
    return { ok: false, error: `Name "${name}" is already used by a driven dimension.` };
  }

  const rounded = roundMeasuredMm(input.value);
  try {
    const nextDoc = Object.hasOwn(doc.parameters, name)
      ? withParameters(doc, { [name]: rounded }, input.drivenValues ? { drivenValues: input.drivenValues } : undefined)
      : addParameters(doc, { [name]: rounded });
    const record: PromotedMeasuredVariable = {
      name,
      value: rounded,
      source: input.source,
      docRevision: digestOf(revisionContent(nextDoc)),
      status: 'fresh',
    };
    return { ok: true, doc: nextDoc, record };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.replace(/^\[\w+\] /, '') : String(err) };
  }
}

/**
 * Convenience trigger for the Measure panel's "Promote to Parameter" action:
 * sanitizes the suggested name, promotes the measurement, and returns the updated
 * `promotedVariables` map ready to pass into `ParametersPanel`.
 */
export function triggerMeasurementPromotion(
  doc: StudioDoc,
  existingRecords: Readonly<Record<string, PromotedMeasuredVariable>>,
  input: {
    readonly label: string;
    readonly value: number;
    readonly suggestedName?: string;
    readonly drivenValues?: Readonly<Record<string, number>>;
  },
):
  | {
      readonly ok: true;
      readonly doc: StudioDoc;
      readonly record: PromotedMeasuredVariable;
      readonly records: Record<string, PromotedMeasuredVariable>;
    }
  | { readonly ok: false; readonly error: string } {
  const name = sanitizeMeasuredParamName(input.suggestedName ?? input.label);
  const res = promoteMeasuredVariable(doc, {
    name,
    value: input.value,
    source: { kind: 'measurement', label: input.label },
    drivenValues: input.drivenValues,
  });
  if (!res.ok) return res;
  return {
    ok: true,
    doc: res.doc,
    record: res.record,
    records: { ...existingRecords, [res.record.name]: res.record },
  };
}

export interface PromotedVariablesSummary {
  readonly total: number;
  readonly freshCount: number;
  readonly staleCount: number;
  readonly hasStale: boolean;
  readonly entries: readonly PromotedMeasuredVariable[];
}

/** Summarizes promoted variable freshness for badge counts in `ParametersPanel` and Measure panel. */
export function summarizePromotedVariables(
  records: Readonly<Record<string, PromotedMeasuredVariable>>,
): PromotedVariablesSummary {
  const entries = Object.values(records);
  let freshCount = 0;
  let staleCount = 0;
  for (const entry of entries) {
    if (entry.status === 'stale') staleCount += 1;
    else freshCount += 1;
  }
  return {
    total: entries.length,
    freshCount,
    staleCount,
    hasStale: staleCount > 0,
    entries,
  };
}

export interface ReconcileMeasuredVariablesInput {
  readonly doc: StudioDoc;
  readonly records: Readonly<Record<string, PromotedMeasuredVariable>>;
  readonly clearanceStage?: 'idle' | 'evaluating' | 'updating' | 'ready' | 'error';
  readonly clearancePairs?: readonly ClearancePair[];
  readonly drivenValues?: Readonly<Record<string, number>>;
}

export interface ReconcileMeasuredVariablesResult {
  readonly doc: StudioDoc;
  readonly records: Record<string, PromotedMeasuredVariable>;
  readonly updatedNames: readonly string[];
  readonly staleNames: readonly string[];
}

/**
 * Reconciles promoted measured variables after a model edit or clearance re-evaluation (#767):
 * - When clearance analysis is ready and the tracked pair is present & classified, updates the
 *   parameter value (re-evaluating dependent expressions) and marks status `'fresh'`.
 * - When the model changed before re-evaluation completes, or the tracked pair disappeared / was
 *   refused / pending, marks status `'stale'` with a descriptive `staleReason`.
 */
export function reconcileMeasuredVariables({
  doc,
  records,
  clearanceStage,
  clearancePairs,
  drivenValues,
}: ReconcileMeasuredVariablesInput): ReconcileMeasuredVariablesResult {
  const currentRevision = digestOf(revisionContent(doc));
  let nextDoc = doc;
  const nextRecords: Record<string, PromotedMeasuredVariable> = {};
  const updatedNames: string[] = [];
  const staleNames: string[] = [];

  for (const [key, rec] of Object.entries(records)) {
    if (!Object.hasOwn(doc.parameters, rec.name)) continue;

    if (rec.source.kind === 'clearance-gap') {
      if (clearanceStage === 'ready' && clearancePairs) {
        const match = clearancePairs.find(p => samePair(p.a, p.b, rec.source.kind === 'clearance-gap' ? rec.source.pairA : '', rec.source.kind === 'clearance-gap' ? rec.source.pairB : ''));
        if (!match) {
          staleNames.push(rec.name);
          nextRecords[key] = {
            ...rec,
            status: 'stale',
            staleReason: 'Tracked clearance pair is no longer within the clearance results.',
          };
          continue;
        }
        const pairState = clearancePairState(match);
        if (pairState === 'refused' || pairState === 'pending' || !Number.isFinite(match.minGap)) {
          staleNames.push(rec.name);
          nextRecords[key] = {
            ...rec,
            status: 'stale',
            staleReason: `Clearance pair is ${pairState}; measurement cannot be refreshed.`,
          };
          continue;
        }
        const refreshed = roundMeasuredMm(match.minGap);
        if (Math.abs(refreshed - nextDoc.parameters[rec.name]) > 1e-9) {
          nextDoc = withParameters(nextDoc, { [rec.name]: refreshed }, drivenValues ? { drivenValues } : undefined);
          updatedNames.push(rec.name);
        }
        const postRev = digestOf(revisionContent(nextDoc));
        nextRecords[key] = {
          ...rec,
          value: refreshed,
          docRevision: postRev,
          status: 'fresh',
          staleReason: undefined,
        };
        continue;
      }

      if (rec.docRevision !== currentRevision) {
        staleNames.push(rec.name);
        nextRecords[key] = {
          ...rec,
          status: 'stale',
          staleReason: 'Model changed — re-run clearance analysis to refresh this variable.',
        };
        continue;
      }
    } else if (rec.docRevision !== currentRevision) {
      staleNames.push(rec.name);
      nextRecords[key] = {
        ...rec,
        status: 'stale',
        staleReason: 'Model changed since this measurement was promoted.',
      };
      continue;
    }

    nextRecords[key] = rec;
    if (rec.status === 'stale') staleNames.push(rec.name);
  }

  return { doc: nextDoc, records: nextRecords, updatedNames, staleNames };
}
