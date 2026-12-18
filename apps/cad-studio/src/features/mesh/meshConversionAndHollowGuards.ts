import { t as studioT, type StudioLocale } from '../../i18n/studioI18n';

export type MeshGuardLocale = StudioLocale;

export const TO_BREP_PLANAR_ANGLE_MIN_DEG = 0.5;
export const TO_BREP_PLANAR_ANGLE_MAX_DEG = 15;

export interface PlanarAngleValidationResult {
  valid: boolean;
  code: 'PLANAR_ANGLE_INVALID' | 'PLANAR_ANGLE_OUT_OF_RANGE' | null;
  clearPending: boolean;
  message: string | null;
}

function resolveLocale(locale?: string): MeshGuardLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function validateToBrepPlanarAngle(
  rawValue: number | string,
  localeInput?: string,
): PlanarAngleValidationResult {
  const locale = resolveLocale(localeInput);
  const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      code: 'PLANAR_ANGLE_INVALID',
      clearPending: true,
      message: studioT(locale, 'mesh.guard.planarAngleInvalid'),
    };
  }

  if (parsed < TO_BREP_PLANAR_ANGLE_MIN_DEG || parsed > TO_BREP_PLANAR_ANGLE_MAX_DEG) {
    return {
      valid: false,
      code: 'PLANAR_ANGLE_OUT_OF_RANGE',
      clearPending: true,
      message: studioT(locale, 'mesh.guard.planarAngleOutOfRange'),
    };
  }

  return {
    valid: true,
    code: null,
    clearPending: true,
    message: null,
  };
}

export interface HollowWallThicknessCheckResult {
  valid: boolean;
  code: 'WALL_THICKNESS_NON_POSITIVE' | null;
  shouldShiftFocus: false;
  focusTarget: 'wallThickness';
  preserveInputValue: true;
  retainedRawValue: string;
  message: string | null;
}

export function evaluateHollowWallThicknessInput(
  rawInput: string,
  localeInput?: string,
): HollowWallThicknessCheckResult {
  const locale = resolveLocale(localeInput);
  const parsed = Number(rawInput);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      code: 'WALL_THICKNESS_NON_POSITIVE',
      shouldShiftFocus: false,
      focusTarget: 'wallThickness',
      preserveInputValue: true,
      retainedRawValue: rawInput,
      message: studioT(locale, 'mesh.guard.hollowWallNonPositive'),
    };
  }

  return {
    valid: true,
    code: null,
    shouldShiftFocus: false,
    focusTarget: 'wallThickness',
    preserveInputValue: true,
    retainedRawValue: rawInput,
    message: null,
  };
}
