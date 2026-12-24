export type ExtendedConstraintKind = 'fixed' | 'roller' | 'pin' | 'prescribed-displacement';
export type ExtendedLoadKind = 'force' | 'pressure' | 'moment' | 'gravity';
export type AxisName = 'x' | 'y' | 'z';

export interface AxisLockFlags {
  readonly fixX: boolean;
  readonly fixY: boolean;
  readonly fixZ: boolean;
}

export interface ExtendedConstraintInput {
  readonly kind: ExtendedConstraintKind;
  readonly normalAxis?: AxisName;
  readonly displacementMm?: readonly [number, number, number];
}

export interface CustomMaterialProperties {
  readonly youngsModulusMpa: number;
  readonly poissonsRatio: number;
  readonly yieldStrengthMpa: number;
  readonly densityKgPerM3: number;
}

export type MaterialValidationErrorKey =
  | 'simulate.materialError.youngsModulus'
  | 'simulate.materialError.poissonsRatio'
  | 'simulate.materialError.yieldStrength'
  | 'simulate.materialError.density';

export interface MaterialValidationResult {
  readonly valid: boolean;
  readonly errors: readonly MaterialValidationErrorKey[];
}

export const MAX_PRESSURE_MPA = 1_000_000;
export const MAX_LOAD_AREA_MM2 = 1_000_000_000;

/**
 * Resolves the dominant Cartesian axis (`x` | `y` | `z`) aligned with a B-Rep face normal.
 * Defaults to `'z'` when no valid non-zero normal is supplied.
 */
export function dominantAxisFromNormal(normal?: readonly [number, number, number]): AxisName {
  if (!normal || !Number.isFinite(normal[0]) || !Number.isFinite(normal[1]) || !Number.isFinite(normal[2])) {
    return 'z';
  }
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  if (ax <= 1e-9 && ay <= 1e-9 && az <= 1e-9) return 'z';
  if (ax >= ay && ax >= az) return 'x';
  if (ay >= ax && ay >= az) return 'y';
  return 'z';
}

/**
 * Maps high-level constraint kinds (fixed, roller, pin, prescribed displacement)
 * to per-axis translational lock flags consumed by the FEA solver.
 */
export function resolveConstraintAxisLocks(input: ExtendedConstraintInput): AxisLockFlags {
  if (input.kind === 'fixed' || input.kind === 'pin') {
    return { fixX: true, fixY: true, fixZ: true };
  }
  if (input.kind === 'roller') {
    const axis = input.normalAxis ?? 'y';
    return {
      fixX: axis === 'x',
      fixY: axis === 'y',
      fixZ: axis === 'z',
    };
  }
  const disp = input.displacementMm ?? [0, 0, 0];
  return {
    fixX: Number.isFinite(disp[0]),
    fixY: Number.isFinite(disp[1]),
    fixZ: Number.isFinite(disp[2]),
  };
}

/**
 * Computes equivalent total force (N) from a uniform pressure load (MPa) over area (mm^2).
 * 1 MPa = 1 N/mm^2.
 * Throws a RangeError with an i18n message key when inputs are invalid, zero, negative, or oversized.
 */
export function pressureToTotalForceN(pressureMpa: number, areaMm2: number): number {
  if (!Number.isFinite(pressureMpa) || pressureMpa <= 0 || pressureMpa > MAX_PRESSURE_MPA) {
    throw new RangeError('simulate.error.invalidPressure');
  }
  if (!Number.isFinite(areaMm2) || areaMm2 <= 0 || areaMm2 > MAX_LOAD_AREA_MM2) {
    throw new RangeError('simulate.error.invalidArea');
  }
  const forceN = pressureMpa * areaMm2;
  if (!Number.isFinite(forceN) || forceN <= 0) {
    throw new RangeError('simulate.error.invalidPressure');
  }
  return forceN;
}

/**
 * Validates user-edited custom material properties before sending them to the FEA solver.
 * Returns localized i18n error keys instead of hardcoded English messages.
 */
export function validateCustomMaterialProperties(props: CustomMaterialProperties): MaterialValidationResult {
  const errors: MaterialValidationErrorKey[] = [];
  if (!Number.isFinite(props.youngsModulusMpa) || props.youngsModulusMpa <= 0) {
    errors.push('simulate.materialError.youngsModulus');
  }
  if (!Number.isFinite(props.poissonsRatio) || props.poissonsRatio < 0 || props.poissonsRatio >= 0.5) {
    errors.push('simulate.materialError.poissonsRatio');
  }
  if (!Number.isFinite(props.yieldStrengthMpa) || props.yieldStrengthMpa <= 0) {
    errors.push('simulate.materialError.yieldStrength');
  }
  if (!Number.isFinite(props.densityKgPerM3) || props.densityKgPerM3 <= 0) {
    errors.push('simulate.materialError.density');
  }
  return { valid: errors.length === 0, errors };
}
