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
  validInput: boolean;
  errorCode: 'INVALID_PREVIEW_INPUT' | null;
  progressPct: number;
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

  const validProgress =
    Number.isFinite(input.progressPct) &&
    input.progressPct >= 0 &&
    input.progressPct <= 100;
  const validTotalMoves =
    Number.isFinite(input.totalMoves) &&
    input.totalMoves >= 0 &&
    Math.floor(input.totalMoves) === input.totalMoves;

  if (!validProgress || !validTotalMoves) {
    return {
      hasConfiguredStock,
      showMissingStockBanner: !hasConfiguredStock,
      validInput: false,
      errorCode: 'INVALID_PREVIEW_INPUT',
      progressPct: 0,
      visibleMoveCount: 0,
      shouldRenderCpuOverlay: false,
    };
  }

  const visibleMoveCount = hasConfiguredStock
    ? Math.round((input.totalMoves * input.progressPct) / 100)
    : 0;

  return {
    hasConfiguredStock,
    showMissingStockBanner: !hasConfiguredStock,
    validInput: true,
    errorCode: null,
    progressPct: input.progressPct,
    visibleMoveCount,
    shouldRenderCpuOverlay:
      input.rendererMode === 'cpu' && hasConfiguredStock && input.totalMoves > 0,
  };
}
