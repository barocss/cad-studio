export interface SubdSpawnPlan {
  position: [number, number, number];
  shouldFitCamera: true;
}

export function planSubdPrimitiveSpawn(
  existingPrimitiveCount: number,
  sizeMm: number = 24,
): SubdSpawnPlan {
  const safeCount = Math.max(0, Math.floor(Number.isFinite(existingPrimitiveCount) ? existingPrimitiveCount : 0));
  const safeSize = Math.max(4, Number.isFinite(sizeMm) ? sizeMm : 24);
  if (safeCount === 0) {
    return { position: [0, 0, 0], shouldFitCamera: true };
  }
  return {
    position: [safeCount * (safeSize + 8), 0, 0],
    shouldFitCamera: true,
  };
}
