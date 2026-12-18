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

function roundUsdStrict(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid ${label}: expected a finite non-negative number.`);
  }
  return Math.round(value * 100) / 100;
}

export function buildCanonicalCostSnapshot(
  quotes: readonly ProcessQuoteItem[],
): CanonicalCostSnapshot {
  const cnc = quotes.find((q) => q.processId === 'cnc');
  if (!cnc) {
    throw new RangeError('Missing CNC quote item for canonical cost snapshot.');
  }
  if (!Number.isFinite(cnc.quantity) || cnc.quantity <= 0) {
    throw new RangeError('Invalid CNC quote quantity: expected a finite positive number.');
  }
  const cncTotalUsd = roundUsdStrict(cnc.totalUsd, 'CNC totalUsd');
  const cncUnitUsd = roundUsdStrict(cncTotalUsd / cnc.quantity, 'CNC unitUsd');

  return {
    cncTotalUsd,
    cncUnitUsd,
    comparisonCncUsd: cncTotalUsd,
    formattedCncTotal: `$${cncTotalUsd.toFixed(2)}`,
  };
}
