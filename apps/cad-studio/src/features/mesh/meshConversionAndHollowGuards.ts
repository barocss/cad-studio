export type MeshGuardLocale = 'en' | 'ko';

export const TO_BREP_PLANAR_ANGLE_MIN_DEG = 0.5;
export const TO_BREP_PLANAR_ANGLE_MAX_DEG = 15;

export interface PlanarAngleValidationResult {
  valid: boolean;
  code: 'PLANAR_ANGLE_INVALID' | 'PLANAR_ANGLE_OUT_OF_RANGE' | null;
  clearPending: boolean;
  message: string | null;
}

const PLANAR_ANGLE_MESSAGES: Record<
  MeshGuardLocale,
  { invalid: string; outOfRange: string }
> = {
  en: {
    invalid: 'Enter a valid finite number for Planar angle (0.5° to 15°).',
    outOfRange: 'Planar angle must be between 0.5° and 15°.',
  },
  ko: {
    invalid: '평면 각도에 유효한 숫자를 입력하세요 (0.5° ~ 15°).',
    outOfRange: '평면 각도는 0.5°에서 15° 사이여야 합니다.',
  },
};

const HOLLOW_WALL_MESSAGES: Record<MeshGuardLocale, { nonPositive: string }> = {
  en: {
    nonPositive: 'Wall thickness must be greater than 0 mm.',
  },
  ko: {
    nonPositive: '벽 두께는 0 mm보다 커야 합니다.',
  },
};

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
      message: PLANAR_ANGLE_MESSAGES[locale].invalid,
    };
  }

  if (parsed < TO_BREP_PLANAR_ANGLE_MIN_DEG || parsed > TO_BREP_PLANAR_ANGLE_MAX_DEG) {
    return {
      valid: false,
      code: 'PLANAR_ANGLE_OUT_OF_RANGE',
      clearPending: true,
      message: PLANAR_ANGLE_MESSAGES[locale].outOfRange,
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
      message: HOLLOW_WALL_MESSAGES[locale].nonPositive,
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
