import type { StudioI18nKey } from '../i18n/studioI18n';

export type KienzleCutFieldKey =
  | 'spindleRpm'
  | 'axialDepthMM'
  | 'radialEngagementMM'
  | 'feedPerToothMM'
  | 'fluteCount'
  | 'toolOverhangMM';

export interface KienzleCutDraftText {
  readonly spindleRpm: string;
  readonly axialDepthMM: string;
  readonly radialEngagementMM: string;
  readonly feedPerToothMM: string;
  readonly fluteCount: string;
  readonly toolOverhangMM: string;
}

export interface CamValidationMessage {
  readonly key: StudioI18nKey;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface KienzleCutValidationResult {
  readonly valid: boolean;
  readonly errors: Readonly<Partial<Record<KienzleCutFieldKey, CamValidationMessage>>>;
  readonly parsed: {
    readonly spindleRpm: number;
    readonly axialDepthMM: number;
    readonly radialEngagementMM: number;
    readonly feedPerToothMM: number;
    readonly fluteCount: number;
    readonly toolOverhangMM: number;
  } | null;
}

export const KIENZLE_PARAM_LIMITS = Object.freeze({
  spindleRpmMin: 500,
  axialDepthMinMM: 0.2,
  radialEngagementMinMM: 0.2,
  feedPerToothMinMM: 0.005,
  fluteCountMin: 1,
  fluteCountMax: 8,
  toolOverhangMinMM: 10,
});

function parseStrictFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Validates raw string drafts for Kienzle cutting parameters without silent clamping
 * or fallback concatenation (fixing #974: RPM `-100` -> `200` / `1000100`, silent `fz`/`ap` clamp).
 */
export function validateKienzleCutDraft(
  draft: KienzleCutDraftText,
  toolDiameterMM: number,
): KienzleCutValidationResult {
  const errors: Partial<Record<KienzleCutFieldKey, CamValidationMessage>> = {};

  const spindleRpm = parseStrictFiniteNumber(draft.spindleRpm);
  if (spindleRpm === null || spindleRpm < KIENZLE_PARAM_LIMITS.spindleRpmMin) {
    errors.spindleRpm = { key: 'cam.adv.error.rpmMin' };
  }

  const axialDepthMM = parseStrictFiniteNumber(draft.axialDepthMM);
  if (axialDepthMM === null || axialDepthMM < KIENZLE_PARAM_LIMITS.axialDepthMinMM) {
    errors.axialDepthMM = { key: 'cam.adv.error.apMin' };
  }

  const radialEngagementMM = parseStrictFiniteNumber(draft.radialEngagementMM);
  if (
    radialEngagementMM === null
    || radialEngagementMM < KIENZLE_PARAM_LIMITS.radialEngagementMinMM
    || radialEngagementMM > toolDiameterMM
  ) {
    errors.radialEngagementMM = {
      key: 'cam.adv.error.aeRange',
      params: { dia: toolDiameterMM },
    };
  }

  const feedPerToothMM = parseStrictFiniteNumber(draft.feedPerToothMM);
  if (feedPerToothMM === null || feedPerToothMM < KIENZLE_PARAM_LIMITS.feedPerToothMinMM) {
    errors.feedPerToothMM = { key: 'cam.adv.error.fzMin' };
  }

  const fluteCount = parseStrictFiniteNumber(draft.fluteCount);
  if (
    fluteCount === null
    || !Number.isInteger(fluteCount)
    || fluteCount < KIENZLE_PARAM_LIMITS.fluteCountMin
    || fluteCount > KIENZLE_PARAM_LIMITS.fluteCountMax
  ) {
    errors.fluteCount = { key: 'cam.adv.error.flutesRange' };
  }

  const toolOverhangMM = parseStrictFiniteNumber(draft.toolOverhangMM);
  if (toolOverhangMM === null || toolOverhangMM < KIENZLE_PARAM_LIMITS.toolOverhangMinMM) {
    errors.toolOverhangMM = { key: 'cam.adv.error.stickoutMin' };
  }

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    errors,
    parsed: valid
      ? {
          spindleRpm: spindleRpm!,
          axialDepthMM: axialDepthMM!,
          radialEngagementMM: radialEngagementMM!,
          feedPerToothMM: feedPerToothMM!,
          fluteCount: fluteCount!,
          toolOverhangMM: toolOverhangMM!,
        }
      : null,
  };
}

export interface VCarveInlineValidation {
  readonly valid: boolean;
  readonly bitAngleError: CamValidationMessage | null;
  readonly maxDepthError: CamValidationMessage | null;
  readonly feedRateError: CamValidationMessage | null;
}

/**
 * Validates V-Carve depth, feed rate, and bit angle immediately as the user types
 * so `0` or negative values trigger inline errors and block calculation (#974).
 */
export function validateVCarveInlineInputs(input: {
  readonly bitAngleText: string;
  readonly maxDepthText: string;
  readonly feedRateText: string;
}): VCarveInlineValidation {
  const angle = parseStrictFiniteNumber(input.bitAngleText);
  const bitAngleError: CamValidationMessage | null =
    angle === null || angle <= 5 || angle >= 170
      ? { key: 'cam.vcarve.error.invalidBitAngle' }
      : null;

  const depth = parseStrictFiniteNumber(input.maxDepthText);
  const maxDepthError: CamValidationMessage | null =
    depth === null || depth <= 0
      ? { key: 'cam.vcarve.error.invalidDepth' }
      : null;

  const feed = parseStrictFiniteNumber(input.feedRateText);
  const feedRateError: CamValidationMessage | null =
    feed === null || feed <= 0
      ? { key: 'cam.vcarve.error.invalidFeedRate' }
      : null;

  return {
    valid: !bitAngleError && !maxDepthError && !feedRateError,
    bitAngleError,
    maxDepthError,
    feedRateError,
  };
}
