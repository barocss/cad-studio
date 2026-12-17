export type TpmsKind = 'gyroid' | 'schwarz-p' | 'diamond';

export interface TpmsLatticeConfig {
  kind: TpmsKind;
  cellSizeMm: number;
  wallThicknessMm: number;
  relativeDensity: number;
}

export interface AmPrintabilitySummary {
  printable: boolean;
  minWallMm: number;
  warnings: string[];
}

export function validateTpmsLatticeConfig(config: TpmsLatticeConfig): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!Number.isFinite(config.cellSizeMm) || config.cellSizeMm <= 0) {
    errors.push('cellSizeMm must be positive');
  }
  if (!Number.isFinite(config.wallThicknessMm) || config.wallThicknessMm <= 0) {
    errors.push('wallThicknessMm must be positive');
  }
  if (!Number.isFinite(config.relativeDensity) || config.relativeDensity <= 0 || config.relativeDensity >= 1) {
    errors.push('relativeDensity must be between 0 and 1');
  }
  return { valid: errors.length === 0, errors };
}

export function evaluatePrintabilitySummary(
  wallThicknessMm: number,
  minNozzleWallMm = 0.8,
): AmPrintabilitySummary {
  const warnings: string[] = [];
  if (wallThicknessMm < minNozzleWallMm) {
    warnings.push(`Wall thickness ${wallThicknessMm} mm is below ${minNozzleWallMm} mm`);
  }
  return {
    printable: warnings.length === 0,
    minWallMm: wallThicknessMm,
    warnings,
  };
}

export function build3mfPackageEntryList(modelName: string): string[] {
  const safeName = modelName.trim().length > 0 ? modelName.trim() : 'lattice-model';
  return [
    '[Content_Types].xml',
    '_rels/.rels',
    `3D/${safeName}.model`,
  ];
}
