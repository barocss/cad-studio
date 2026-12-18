export interface ChamferRefusalBanner {
  titleKey: 'modeling.chamfer.refusal.tooLargeTitle';
  detailKey: 'modeling.chamfer.refusal.tooLargeDetail';
  detailParams: { measured: number; safeMax: number };
  shouldWrapText: true;
}

export function formatChamferRefusalBanner(
  measuredMm: number,
  safeMaxMm: number,
): ChamferRefusalBanner {
  if (!Number.isFinite(measuredMm) || measuredMm <= 0) {
    throw new RangeError(
      `measuredMm must be a finite positive number, got ${measuredMm}`,
    );
  }
  if (!Number.isFinite(safeMaxMm) || safeMaxMm < 0) {
    throw new RangeError(
      `safeMaxMm must be a finite non-negative number, got ${safeMaxMm}`,
    );
  }
  return {
    titleKey: 'modeling.chamfer.refusal.tooLargeTitle',
    detailKey: 'modeling.chamfer.refusal.tooLargeDetail',
    detailParams: {
      measured: measuredMm,
      safeMax: safeMaxMm,
    },
    shouldWrapText: true,
  };
}
