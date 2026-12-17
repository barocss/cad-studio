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

export interface MaterialValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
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
 */
export function pressureToTotalForceN(pressureMpa: number, areaMm2: number): number {
  if (!Number.isFinite(pressureMpa) || !Number.isFinite(areaMm2) || areaMm2 <= 0) {
    return 0;
  }
  return pressureMpa * areaMm2;
}

/**
 * Validates user-edited custom material properties before sending them to the FEA solver.
 */
export function validateCustomMaterialProperties(props: CustomMaterialProperties): MaterialValidationResult {
  const errors: string[] = [];
  if (!Number.isFinite(props.youngsModulusMpa) || props.youngsModulusMpa <= 0) {
    errors.push('youngsModulusMpa must be positive');
  }
  if (!Number.isFinite(props.poissonsRatio) || props.poissonsRatio < 0 || props.poissonsRatio >= 0.5) {
    errors.push('poissonsRatio must be in [0, 0.5)');
  }
  if (!Number.isFinite(props.yieldStrengthMpa) || props.yieldStrengthMpa <= 0) {
    errors.push('yieldStrengthMpa must be positive');
  }
  if (!Number.isFinite(props.densityKgPerM3) || props.densityKgPerM3 <= 0) {
    errors.push('densityKgPerM3 must be positive');
  }
  return { valid: errors.length === 0, errors };
}
