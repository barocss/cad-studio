export interface ProcessQuoteItem {
  processId: 'cnc' | 'sheet-metal' | 'injection' | 'printing';
  totalUsd: number;
  quantity: number;
}

export interface CanonicalCostSnapshot {
  cncTotalUsd: number;
  cncUnitUsd: number;
  comparisonCncUsd: number;
  formattedCncTotal: string;
}

function roundUsd(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

export function buildCanonicalCostSnapshot(
  quotes: readonly ProcessQuoteItem[],
): CanonicalCostSnapshot {
  const cnc = quotes.find((q) => q.processId === 'cnc');
  const safeQty = cnc && Number.isFinite(cnc.quantity) && cnc.quantity > 0 ? cnc.quantity : 1;
  const cncTotalUsd = roundUsd(cnc?.totalUsd ?? 0);
  const cncUnitUsd = roundUsd(cncTotalUsd / safeQty);

  return {
    cncTotalUsd,
    cncUnitUsd,
    comparisonCncUsd: cncTotalUsd,
    formattedCncTotal: `$${cncTotalUsd.toFixed(2)}`,
  };
}
