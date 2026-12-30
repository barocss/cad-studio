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

export interface CamNumericRange {
  readonly min: number;
  readonly max: number;
}

export const CAM_25D_PARAM_LIMITS = Object.freeze({
  toolDiaMM: Object.freeze({ min: 2, max: 16 }),
  spindleRpm: Object.freeze({ min: 2000, max: 30000 }),
  feedMMPerMin: Object.freeze({ min: 200, max: 6000 }),
  stepdownMM: Object.freeze({ min: 0.5, max: 10 }),
  stepoverPct: Object.freeze({ min: 20, max: 80 }),
} as const);

export const CAM_LACE_PARAM_LIMITS = Object.freeze({
  toolDiaMM: Object.freeze({ min: 2, max: 20 }),
  stepoverPct: Object.freeze({ min: 10, max: 80 }),
  feedMMPerMin: Object.freeze({ min: 100, max: 10000 }),
} as const);

export const CAM_DRILL_PARAM_LIMITS = Object.freeze({
  drillDiaMM: Object.freeze({ min: 1.5, max: 25 }),
  holeDepthMM: Object.freeze({ min: 2, max: 80 }),
  peckDepthMM: Object.freeze({ min: 0, max: 40 }),
} as const);

export const CAM_OP_PARAM_LIMITS = Object.freeze({
  depthMm: Object.freeze({ min: 0.5, max: 200 }),
  stepoverMm: Object.freeze({ min: 0.2, max: 50 }),
  stepdownMm: Object.freeze({ min: 0.2, max: 50 }),
} as const);

export interface CamNumericClampResult {
  readonly value: number;
  readonly clamped: 'min' | 'max' | null;
  readonly invalid: boolean;
  readonly rawNumber: number | null;
}

/**
 * Strictly parses and clamps a CAM numeric input string to `[min, max]`.
 * Guarantees negative values ALWAYS clamp to `min` (never jumping to `max` or dropping `-` sign, #1422).
 */
export function clampCamNumericInput(
  raw: string,
  range: CamNumericRange,
  fallback: number,
): CamNumericClampResult {
  const n = parseStrictFiniteNumber(raw);
  if (n === null) {
    return {
      value: Math.max(range.min, Math.min(range.max, fallback)),
      clamped: null,
      invalid: true,
      rawNumber: null,
    };
  }
  if (n < range.min) {
    return { value: range.min, clamped: 'min', invalid: false, rawNumber: n };
  }
  if (n > range.max) {
    return { value: range.max, clamped: 'max', invalid: false, rawNumber: n };
  }
  return { value: n, clamped: null, invalid: false, rawNumber: n };
}

export interface CamStockThroughCutViolation {
  readonly opId: string;
  readonly opName: string;
  readonly depthMm: number;
  readonly stockHeightMm: number;
  readonly excessMm: number;
}

/**
 * Detects any enabled setup operation whose cut depth exceeds the machining stock Z thickness,
 * which risks penetrating the machine bed or vise (#1422).
 */
export const CAM_STOCK_DIM_LIMITS = Object.freeze({
  minMm: 1,
  maxMm: 2000,
});

export interface CamStockBlockValidation {
  readonly valid: boolean;
  readonly parsed: [number, number, number] | null;
  readonly invalidAxes: readonly ('X' | 'Y' | 'Z')[];
}

/**
 * Strictly validates Machining Stock X/Y/Z string drafts against physical bounds (1..2000 mm)
 * so negative inputs or 999999 cannot silently concatenate or overflow removed-volume telemetry (#1999).
 */
export function validateCamStockBlockDraft(
  drafts: readonly [string, string, string],
): CamStockBlockValidation {
  const axes = ['X', 'Y', 'Z'] as const;
  const parsed: number[] = [];
  const invalidAxes: ('X' | 'Y' | 'Z')[] = [];
  for (let i = 0; i < 3; i++) {
    const n = parseStrictFiniteNumber(drafts[i]!);
    if (n === null || n < CAM_STOCK_DIM_LIMITS.minMm || n > CAM_STOCK_DIM_LIMITS.maxMm) {
      invalidAxes.push(axes[i]!);
    } else {
      parsed.push(n);
    }
  }
  if (invalidAxes.length > 0) {
    return { valid: false, parsed: null, invalidAxes };
  }
  return {
    valid: true,
    parsed: [parsed[0]!, parsed[1]!, parsed[2]!],
    invalidAxes: [],
  };
}

/**
 * Splits a G-code program into non-empty lines so trailing newlines or blank lines
 * do not inflate the reported G-code line count (fixing #1999: `M30\n` reported 161 lines instead of 160).
 */
export function splitGcodeLines(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
}

export function detectStockThroughCutViolations(
  operations: readonly {
    readonly id: string;
    readonly name: string;
    readonly enabled: boolean;
    readonly depthMm: number;
  }[],
  stockHeightMm: number | null | undefined,
): readonly CamStockThroughCutViolation[] {
  if (stockHeightMm === null || stockHeightMm === undefined || !Number.isFinite(stockHeightMm) || stockHeightMm <= 0) {
    return [];
  }
  const violations: CamStockThroughCutViolation[] = [];
  for (const op of operations) {
    if (!op.enabled) continue;
    if (Number.isFinite(op.depthMm) && op.depthMm > stockHeightMm + 1e-6) {
      violations.push({
        opId: op.id,
        opName: op.name,
        depthMm: op.depthMm,
        stockHeightMm,
        excessMm: +(op.depthMm - stockHeightMm).toFixed(2),
      });
    }
  }
  return violations;
}
