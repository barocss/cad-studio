export interface StandardPartSpawnInput {
  existingMaxXMm: number;
  existingCenterYMm: number;
  partRadiusMm: number;
  gapMm?: number;
}

export interface StandardPartSpawnPlan {
  position: [number, number, number];
  shouldFitCamera: true;
  shouldSelectInsertedPart: true;
}

export function planStandardPartSpawn(
  input: StandardPartSpawnInput,
): StandardPartSpawnPlan {
  const safeMaxX = Number.isFinite(input.existingMaxXMm) ? input.existingMaxXMm : 0;
  const safeCenterY = Number.isFinite(input.existingCenterYMm) ? input.existingCenterYMm : 0;
  const safeRadius = Math.max(1, Number.isFinite(input.partRadiusMm) ? input.partRadiusMm : 10);
  const gap = Math.max(4, Number.isFinite(input.gapMm) ? input.gapMm! : 12);

  return {
    position: [safeMaxX + gap + safeRadius, safeCenterY, 0],
    shouldFitCamera: true,
    shouldSelectInsertedPart: true,
  };
}
