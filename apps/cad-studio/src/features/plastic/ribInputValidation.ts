export type PlasticLocale = 'en' | 'ko';

export interface HostBounds3D {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export interface RibInputParams {
  length: number;
  width: number;
  protrusion: number;
  center: { x: number; y: number; z: number };
}

export type RibValidationCode =
  | 'INVALID_CENTER'
  | 'NON_POSITIVE_LENGTH'
  | 'NON_POSITIVE_WIDTH'
  | 'NON_POSITIVE_PROTRUSION'
  | 'OVERSIZE_LENGTH'
  | 'OVERSIZE_WIDTH'
  | 'OVERSIZE_PROTRUSION';

export interface RibValidationIssue {
  code: RibValidationCode;
  field: 'length' | 'width' | 'protrusion' | 'center';
  value?: number;
  maxAllowed?: number;
  message: string;
}

export interface RibValidationResult {
  valid: boolean;
  allowPreview: boolean;
  allowApply: boolean;
  issues: RibValidationIssue[];
  summary: string | null;
}

export interface RibBoundsOptions {
  hostBounds?: HostBounds3D | null;
  maxFactor?: number;
  absoluteCeilingMm?: number;
}

const DEFAULT_MAX_FACTOR = 4;
const DEFAULT_ABSOLUTE_CEILING_MM = 5000;

const RIB_ERROR_TITLES: Record<PlasticLocale, string> = {
  en: 'Invalid rib input',
  ko: '리브 입력값이 올바르지 않습니다',
};

const RIB_MESSAGES: Record<PlasticLocale, Record<RibValidationCode, string>> = {
  en: {
    INVALID_CENTER: 'Enter a finite centre position for the rib.',
    NON_POSITIVE_LENGTH: 'Rib length must be greater than 0 mm.',
    NON_POSITIVE_WIDTH: 'Rib width must be greater than 0 mm.',
    NON_POSITIVE_PROTRUSION: 'Rib protrusion must be greater than 0 mm.',
    OVERSIZE_LENGTH: 'Rib length exceeds the maximum allowed size for the selected body.',
    OVERSIZE_WIDTH: 'Rib width exceeds the maximum allowed size for the selected body.',
    OVERSIZE_PROTRUSION: 'Rib protrusion exceeds the maximum allowed size for the selected body.',
  },
  ko: {
    INVALID_CENTER: '리브 중심 좌표에 유한한 숫자를 입력하세요.',
    NON_POSITIVE_LENGTH: '리브 길이는 0 mm보다 커야 합니다.',
    NON_POSITIVE_WIDTH: '리브 너비는 0 mm보다 커야 합니다.',
    NON_POSITIVE_PROTRUSION: '리브 돌출 높이는 0 mm보다 커야 합니다.',
    OVERSIZE_LENGTH: '리브 길이가 선택한 형상 기준 허용 범위를 초과했습니다.',
    OVERSIZE_WIDTH: '리브 너비가 선택한 형상 기준 허용 범위를 초과했습니다.',
    OVERSIZE_PROTRUSION: '리브 돌출 높이가 선택한 형상 기준 허용 범위를 초과했습니다.',
  },
};

function resolveLocale(locale: string | undefined): PlasticLocale {
  return locale === 'en' ? 'en' : 'ko';
}

function formatLimitSuffix(locale: PlasticLocale, maxAllowed: number): string {
  const formatted = Number.isInteger(maxAllowed) ? String(maxAllowed) : maxAllowed.toFixed(1);
  return locale === 'en' ? ` (max ${formatted} mm)` : ` (최대 ${formatted} mm)`;
}

export function computeRibMaxAllowedMm(
  hostBounds?: HostBounds3D | null,
  maxFactor = DEFAULT_MAX_FACTOR,
  absoluteCeilingMm = DEFAULT_ABSOLUTE_CEILING_MM,
): number {
  const safeFactor = Number.isFinite(maxFactor) && maxFactor > 0 ? maxFactor : DEFAULT_MAX_FACTOR;
  const safeCeiling =
    Number.isFinite(absoluteCeilingMm) && absoluteCeilingMm > 0
      ? absoluteCeilingMm
      : DEFAULT_ABSOLUTE_CEILING_MM;

  if (
    !hostBounds ||
    !Number.isFinite(hostBounds.sizeX) ||
    !Number.isFinite(hostBounds.sizeY) ||
    !Number.isFinite(hostBounds.sizeZ)
  ) {
    return safeCeiling;
  }

  const maxHostSpan = Math.max(
    Math.abs(hostBounds.sizeX),
    Math.abs(hostBounds.sizeY),
    Math.abs(hostBounds.sizeZ),
  );
  if (maxHostSpan <= 0) {
    return safeCeiling;
  }

  return Math.min(safeCeiling, Math.max(1, maxHostSpan * safeFactor));
}

export function validateRibInput(
  params: RibInputParams,
  localeInput: string | undefined,
  options: RibBoundsOptions = {},
): RibValidationResult {
  const locale = resolveLocale(localeInput);
  const dict = RIB_MESSAGES[locale];
  const issues: RibValidationIssue[] = [];
  const maxAllowed = computeRibMaxAllowedMm(
    options.hostBounds,
    options.maxFactor,
    options.absoluteCeilingMm,
  );

  const { x, y, z } = params.center;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    issues.push({
      code: 'INVALID_CENTER',
      field: 'center',
      message: dict.INVALID_CENTER,
    });
  }

  const checks: Array<{
    field: 'length' | 'width' | 'protrusion';
    value: number;
    nonPositive: RibValidationCode;
    oversize: RibValidationCode;
  }> = [
    {
      field: 'length',
      value: params.length,
      nonPositive: 'NON_POSITIVE_LENGTH',
      oversize: 'OVERSIZE_LENGTH',
    },
    {
      field: 'width',
      value: params.width,
      nonPositive: 'NON_POSITIVE_WIDTH',
      oversize: 'OVERSIZE_WIDTH',
    },
    {
      field: 'protrusion',
      value: params.protrusion,
      nonPositive: 'NON_POSITIVE_PROTRUSION',
      oversize: 'OVERSIZE_PROTRUSION',
    },
  ];

  for (const check of checks) {
    if (!Number.isFinite(check.value) || check.value <= 0) {
      issues.push({
        code: check.nonPositive,
        field: check.field,
        value: check.value,
        message: dict[check.nonPositive],
      });
    } else if (check.value > maxAllowed) {
      issues.push({
        code: check.oversize,
        field: check.field,
        value: check.value,
        maxAllowed,
        message: `${dict[check.oversize]}${formatLimitSuffix(locale, maxAllowed)}`,
      });
    }
  }

  const valid = issues.length === 0;
  return {
    valid,
    allowPreview: valid,
    allowApply: valid,
    issues,
    summary: valid ? null : `${RIB_ERROR_TITLES[locale]}: ${issues[0].message}`,
  };
}
