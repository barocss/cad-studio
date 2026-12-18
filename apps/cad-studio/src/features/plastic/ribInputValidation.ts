import { t as studioT, type StudioLocale, type StudioI18nKey } from '../../i18n/studioI18n.ts';

export type PlasticLocale = StudioLocale;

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

const RIB_MESSAGE_KEYS: Record<RibValidationCode, StudioI18nKey> = {
  INVALID_CENTER: 'plastic.rib.error.invalidCenter',
  NON_POSITIVE_LENGTH: 'plastic.rib.error.nonPositiveLength',
  NON_POSITIVE_WIDTH: 'plastic.rib.error.nonPositiveWidth',
  NON_POSITIVE_PROTRUSION: 'plastic.rib.error.nonPositiveProtrusion',
  OVERSIZE_LENGTH: 'plastic.rib.error.oversizeLength',
  OVERSIZE_WIDTH: 'plastic.rib.error.oversizeWidth',
  OVERSIZE_PROTRUSION: 'plastic.rib.error.oversizeProtrusion',
};

function resolveLocale(locale: string | undefined): PlasticLocale {
  return locale === 'en' ? 'en' : 'ko';
}

function formatLimitSuffix(locale: PlasticLocale, maxAllowed: number): string {
  const formatted = Number.isInteger(maxAllowed) ? String(maxAllowed) : maxAllowed.toFixed(1);
  return studioT(locale, 'plastic.rib.maxLimitSuffix', { maxAllowed: formatted });
}

export function computeRibMaxAllowedMm(
  hostBounds?: HostBounds3D | null,
  maxFactor = DEFAULT_MAX_FACTOR,
  absoluteCeilingMm = DEFAULT_ABSOLUTE_CEILING_MM,
): number {
  if (!Number.isFinite(maxFactor) || maxFactor <= 0) {
    throw new RangeError('maxFactor must be a finite positive number.');
  }
  if (!Number.isFinite(absoluteCeilingMm) || absoluteCeilingMm <= 0) {
    throw new RangeError('absoluteCeilingMm must be a finite positive number.');
  }

  if (hostBounds == null) {
    return absoluteCeilingMm;
  }

  if (
    !Number.isFinite(hostBounds.sizeX) ||
    !Number.isFinite(hostBounds.sizeY) ||
    !Number.isFinite(hostBounds.sizeZ)
  ) {
    throw new RangeError('hostBounds dimensions must be finite numbers.');
  }

  const maxHostSpan = Math.max(
    Math.abs(hostBounds.sizeX),
    Math.abs(hostBounds.sizeY),
    Math.abs(hostBounds.sizeZ),
  );
  if (maxHostSpan <= 0) {
    throw new RangeError('hostBounds must have at least one positive span.');
  }

  return Math.min(absoluteCeilingMm, maxHostSpan * maxFactor);
}

export function validateRibInput(
  params: RibInputParams,
  localeInput: string | undefined,
  options: RibBoundsOptions = {},
): RibValidationResult {
  const locale = resolveLocale(localeInput);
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
      message: studioT(locale, RIB_MESSAGE_KEYS.INVALID_CENTER),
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
        message: studioT(locale, RIB_MESSAGE_KEYS[check.nonPositive]),
      });
    } else if (check.value > maxAllowed) {
      issues.push({
        code: check.oversize,
        field: check.field,
        value: check.value,
        maxAllowed,
        message: `${studioT(locale, RIB_MESSAGE_KEYS[check.oversize])}${formatLimitSuffix(locale, maxAllowed)}`,
      });
    }
  }

  const valid = issues.length === 0;
  return {
    valid,
    allowPreview: valid,
    allowApply: valid,
    issues,
    summary: valid ? null : `${studioT(locale, 'plastic.rib.errorTitle')}: ${issues[0].message}`,
  };
}
