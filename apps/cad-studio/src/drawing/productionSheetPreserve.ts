export interface PartAnchor2D {
  itemNumber: number;
  partId: string;
  anchorX: number;
  anchorY: number;
}

export interface ProductionSheetBalloon {
  itemNumber: number;
  partId: string;
  target: [number, number];
  bubble: [number, number];
}

export interface ProductionSheetMergeResult {
  sheetFormat: 'A3-production';
  preservedSectionIds: string[];
  preservedDetailIds: string[];
  balloons: ProductionSheetBalloon[];
}

export function buildProductionSheetWithPreservedViews(
  existingSectionIds: readonly string[],
  existingDetailIds: readonly string[],
  parts: readonly PartAnchor2D[],
): ProductionSheetMergeResult {
  const ordered = [...parts].sort((a, b) => a.anchorY - b.anchorY);
  const balloons: ProductionSheetBalloon[] = ordered.map((part, idx) => ({
    itemNumber: part.itemNumber,
    partId: part.partId,
    target: [part.anchorX, part.anchorY],
    bubble: [part.anchorX + 24, part.anchorY - 14 - idx * 8],
  }));

  return {
    sheetFormat: 'A3-production',
    preservedSectionIds: [...existingSectionIds],
    preservedDetailIds: [...existingDetailIds],
    balloons,
  };
}
