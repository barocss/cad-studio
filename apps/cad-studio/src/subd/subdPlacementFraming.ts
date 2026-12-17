export interface ViewportInsetBounds {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly rightInspectorWidthPx: number;
}

export interface SubdSpawnPlan {
  readonly position: readonly [number, number, number];
  readonly shouldAutoSelect: true;
  readonly shouldFitCamera: true;
  readonly usableViewportWidthPx: number;
}

/**
 * Computes a viewport-centered SubD spawn plan that accounts for the right inspector
 * panel width so newly created boxes or spheres are never clipped off-screen.
 */
export function planSubdPrimitiveSpawn(
  bounds: ViewportInsetBounds,
  existingCount: number = 0,
  spacingMm: number = 30,
): SubdSpawnPlan {
  const usableViewportWidthPx = Math.max(200, bounds.widthPx - Math.max(0, bounds.rightInspectorWidthPx));
  const clampedIndex = Math.max(0, Math.trunc(existingCount));
  // Keep spawned primitives clustered near origin in alternating offsets so F-fit frames cleanly.
  const step = Math.ceil(clampedIndex / 2);
  const sign = clampedIndex % 2 === 1 ? 1 : -1;
  const xOffset = clampedIndex === 0 ? 0 : sign * step * spacingMm;

  return {
    position: [xOffset, 0, 0],
    shouldAutoSelect: true,
    shouldFitCamera: true,
    usableViewportWidthPx,
  };
}
