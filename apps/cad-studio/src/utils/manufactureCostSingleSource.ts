export type ManufactureCostLocale = 'en' | 'ko';

export type ManufactureProcessId =
  | 'cnc-3ax'
  | 'cnc-5ax'
  | 'sheet-metal'
  | 'fdm'
  | 'sla'
  | 'injection-molding';

export interface QuotePartInput {
  readonly materialCostPerUnit: number;
  readonly machineCostPerUnit: number;
  readonly setupCostTotal: number;
  readonly quantity: number;
}

export interface UnifiedProcessQuote {
  readonly processId: ManufactureProcessId;
  readonly quantity: number;
  readonly materialPerUnit: number;
  readonly machinePerUnit: number;
  readonly setupPerUnit: number;
  readonly unitPrice: number;
  readonly batchTotal: number;
}

export interface ProcessComparisonRow {
  readonly processId: ManufactureProcessId;
  readonly unitPrice: number;
  readonly batchTotal: number;
}

export interface MinWallVerification {
  readonly minWallMm: number;
  readonly holeToEdgeXMm: number;
  readonly holeToEdgeYMm: number;
  readonly thicknessMm: number;
  readonly basis: 'hole-to-edge' | 'plate-thickness';
  readonly description: string;
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeUnifiedProcessQuote(
  processId: ManufactureProcessId,
  input: QuotePartInput,
): UnifiedProcessQuote {
  const safeQty = Math.max(1, Math.floor(Number.isFinite(input.quantity) ? input.quantity : 1));
  const materialPerUnit = roundCents(Math.max(0, input.materialCostPerUnit));
  const machinePerUnit = roundCents(Math.max(0, input.machineCostPerUnit));
  const setupPerUnit = roundCents(Math.max(0, input.setupCostTotal) / safeQty);
  const unitPrice = roundCents(materialPerUnit + machinePerUnit + setupPerUnit);
  const batchTotal = roundCents(unitPrice * safeQty);

  return {
    processId,
    quantity: safeQty,
    materialPerUnit,
    machinePerUnit,
    setupPerUnit,
    unitPrice,
    batchTotal,
  };
}

export function buildConsistentQuoteViews(quotes: readonly UnifiedProcessQuote[]): {
  readonly instantQuoteByProcess: Readonly<Record<string, number>>;
  readonly comparisonRows: readonly ProcessComparisonRow[];
  readonly lcaUnitPrice: (processId: ManufactureProcessId) => number;
} {
  const map: Record<string, number> = {};
  const comparisonRows: ProcessComparisonRow[] = quotes.map((quote) => {
    map[quote.processId] = quote.unitPrice;
    return {
      processId: quote.processId,
      unitPrice: quote.unitPrice,
      batchTotal: quote.batchTotal,
    };
  });

  return {
    instantQuoteByProcess: map,
    comparisonRows,
    lcaUnitPrice: (processId) => map[processId] ?? 0,
  };
}

export function computeMinWallVerification(
  lengthMm: number,
  widthMm: number,
  thicknessMm: number,
  centralHoleDiameterMm = 0,
  locale: ManufactureCostLocale = 'en',
): MinWallVerification {
  const safeL = Math.max(0, lengthMm);
  const safeW = Math.max(0, widthMm);
  const safeT = Math.max(0, thicknessMm);
  const safeD = Math.max(0, Math.min(centralHoleDiameterMm, Math.min(safeL, safeW)));

  const holeToEdgeXMm = roundCents((safeL - safeD) / 2);
  const holeToEdgeYMm = roundCents((safeW - safeD) / 2);
  const minEdge = Math.min(holeToEdgeXMm, holeToEdgeYMm);
  const basis: 'hole-to-edge' | 'plate-thickness' =
    safeD > 0 && minEdge < safeT ? 'hole-to-edge' : 'plate-thickness';
  const minWallMm = roundCents(safeD > 0 ? Math.min(minEdge, safeT) : safeT);

  const descriptionMap: Record<ManufactureCostLocale, Record<typeof basis, string>> = {
    en: {
      'hole-to-edge': 'Minimum distance from central hole edge to outer plate boundary',
      'plate-thickness': 'Governed by plate thickness',
    },
    ko: {
      'hole-to-edge': '중앙 구멍 가장자리와 외곽 경계 간 최소 거리 기준',
      'plate-thickness': '평판 두께 기준',
    },
  };

  return {
    minWallMm,
    holeToEdgeXMm,
    holeToEdgeYMm,
    thicknessMm: roundCents(safeT),
    basis,
    description: descriptionMap[locale][basis],
  };
}
