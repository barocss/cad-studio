export interface LouverPreflightInput {
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly sheetThicknessMm: number;
  readonly hostFaceLengthMm: number;
  readonly hostFaceWidthMm: number;
  readonly marginMm?: number;
}

export interface LouverPreflightResult {
  readonly ok: boolean;
  readonly code?: 'EXCEEDS_HOST_FACE' | 'HEIGHT_TOO_SMALL' | 'INVALID_DIMENSIONS';
  readonly message?: string;
}

/**
 * Validates sheet-metal louver parameters against the target face footprint and
 * sheet thickness so failures surface concrete numeric guidance instead of bare GEOMETRY codes.
 */
export function preflightLouverParams(input: LouverPreflightInput): LouverPreflightResult {
  const margin = input.marginMm ?? 2;
  if (
    !Number.isFinite(input.lengthMm) ||
    !Number.isFinite(input.widthMm) ||
    !Number.isFinite(input.heightMm) ||
    !Number.isFinite(input.sheetThicknessMm) ||
    input.lengthMm <= 0 ||
    input.widthMm <= 0 ||
    input.heightMm <= 0 ||
    input.sheetThicknessMm <= 0
  ) {
    return {
      ok: false,
      code: 'INVALID_DIMENSIONS',
      message: 'Louver length, width, height, and sheet thickness must be positive numbers.',
    };
  }

  if (input.heightMm < input.sheetThicknessMm) {
    return {
      ok: false,
      code: 'HEIGHT_TOO_SMALL',
      message: `Louver height (${input.heightMm}mm) must be at least sheet thickness (${input.sheetThicknessMm}mm).`,
    };
  }

  const maxLength = Math.max(0, input.hostFaceLengthMm - margin * 2);
  const maxWidth = Math.max(0, input.hostFaceWidthMm - margin * 2);
  if (input.lengthMm > maxLength || input.widthMm > maxWidth) {
    return {
      ok: false,
      code: 'EXCEEDS_HOST_FACE',
      message: `Louver footprint (${input.lengthMm}x${input.widthMm}mm) exceeds usable face area (${maxLength}x${maxWidth}mm with ${margin}mm margin).`,
    };
  }

  return { ok: true };
}
