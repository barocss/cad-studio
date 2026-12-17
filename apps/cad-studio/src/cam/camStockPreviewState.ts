export interface CamStockBlock {
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

export interface CamPreviewInput {
  stock: CamStockBlock | null;
  totalMoves: number;
  progressPct: number;
  rendererMode: 'webgpu' | 'cpu';
}

export interface CamPreviewState {
  hasConfiguredStock: boolean;
  showMissingStockBanner: boolean;
  clampedProgressPct: number;
  visibleMoveCount: number;
  shouldRenderCpuOverlay: boolean;
}

export function computeCamStockPreviewState(
  input: CamPreviewInput,
): CamPreviewState {
  const hasConfiguredStock = Boolean(
    input.stock &&
      Number.isFinite(input.stock.widthMm) &&
      input.stock.widthMm > 0 &&
      Number.isFinite(input.stock.depthMm) &&
      input.stock.depthMm > 0 &&
      Number.isFinite(input.stock.heightMm) &&
      input.stock.heightMm > 0,
  );

  const clampedProgressPct = Math.min(
    100,
    Math.max(0, Number.isFinite(input.progressPct) ? input.progressPct : 0),
  );
  const safeTotalMoves = Math.max(0, Math.floor(Number.isFinite(input.totalMoves) ? input.totalMoves : 0));
  const visibleMoveCount = hasConfiguredStock
    ? Math.round((safeTotalMoves * clampedProgressPct) / 100)
    : 0;

  return {
    hasConfiguredStock,
    showMissingStockBanner: !hasConfiguredStock,
    clampedProgressPct,
    visibleMoveCount,
    shouldRenderCpuOverlay:
      input.rendererMode === 'cpu' && hasConfiguredStock && safeTotalMoves > 0,
  };
}
