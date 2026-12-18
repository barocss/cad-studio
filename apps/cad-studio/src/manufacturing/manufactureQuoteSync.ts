import type { DfmQuote, DfmProcess } from '@barocss/cad-cae/dfm';
import type { ManufacturingCostEstimate, ManufacturingProcessKind } from '@barocss/cad-cae';

export const DFM_TO_COMPARISON_PROCESS: Readonly<Partial<Record<DfmProcess, ManufacturingProcessKind>>> = Object.freeze({
  'cnc-3axis': 'cnc-milling',
  'sheet-metal': 'sheet-metal',
  'injection-mold': 'injection-molding',
  'fdm-3dp': 'additive-fdm',
  'sla-3dp': 'additive-sla',
});

export interface CanonicalProcessQuoteBreakdown {
  readonly unitCostUSD: number;
  readonly materialCostPerUnitUSD: number;
  readonly setupCostPerUnitUSD: number;
  readonly machiningOrCycleCostPerUnitUSD: number;
  readonly toolingCostTotalUSD: number;
}

function roundUsd(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100;
}

/**
 * Resolves the canonical per-unit cost breakdown for a given quantity from a unified
 * 6-process `DfmQuote` so the top Instant Quote, lower Process Comparison,
 * Batch KPI, and Sustainability LCA all report the exact same unit price.
 */
export function extractCanonicalQuoteBreakdown(
  quote: Pick<DfmQuote, 'materialUsd' | 'machineUsd' | 'setupUsd' | 'toolingUsd' | 'tiers'>,
  quantity: number,
): CanonicalProcessQuoteBreakdown {
  const safeQty = Math.max(1, Math.round(quantity));
  const exactTier = quote.tiers.find(tier => tier.quantity === safeQty);
  const materialCostPerUnitUSD = roundUsd(quote.materialUsd);
  const machiningOrCycleCostPerUnitUSD = roundUsd(quote.machineUsd);
  const setupCostPerUnitUSD = roundUsd(quote.setupUsd);
  const toolingCostTotalUSD = roundUsd(quote.toolingUsd);
  const summedUnit = roundUsd(
    materialCostPerUnitUSD
    + machiningOrCycleCostPerUnitUSD
    + setupCostPerUnitUSD
    + (toolingCostTotalUSD > 0 ? toolingCostTotalUSD / safeQty : 0),
  );
  const unitCostUSD = exactTier && Number.isFinite(exactTier.unitPriceUsd) && exactTier.unitPriceUsd > 0
    ? roundUsd(exactTier.unitPriceUsd)
    : summedUnit;

  return {
    unitCostUSD,
    materialCostPerUnitUSD,
    setupCostPerUnitUSD,
    machiningOrCycleCostPerUnitUSD,
    toolingCostTotalUSD,
  };
}

/**
 * Reconciles `compareManufacturingProcesses` rows against unified 6-process DFM quotes
 * so identical `(material, quantity)` inputs never diverge between the upper DFM card
 * and lower Process Comparison / Batch KPI / Sustainability LCA.
 */
export function reconcileProcessEstimatesWithUnifiedQuotes(
  estimates: readonly ManufacturingCostEstimate[],
  unifiedQuotes: Readonly<Partial<Record<ManufacturingProcessKind, CanonicalProcessQuoteBreakdown>>>,
): readonly ManufacturingCostEstimate[] {
  const updated = estimates.map(est => {
    const canonical = unifiedQuotes[est.process];
    if (!canonical) return est;
    const safeQty = Math.max(1, Math.round(est.quantity));
    return {
      ...est,
      unitCostUSD: canonical.unitCostUSD,
      totalCostUSD: roundUsd(canonical.unitCostUSD * safeQty),
      materialCostPerUnitUSD: canonical.materialCostPerUnitUSD,
      setupCostPerUnitUSD: canonical.setupCostPerUnitUSD,
      machiningOrCycleCostPerUnitUSD: canonical.machiningOrCycleCostPerUnitUSD,
      toolingCostTotalUSD: canonical.toolingCostTotalUSD,
      amortizedToolingPerUnitUSD: canonical.toolingCostTotalUSD > 0
        ? roundUsd(canonical.toolingCostTotalUSD / safeQty)
        : 0,
    };
  });
  return updated.sort((a, b) => a.unitCostUSD - b.unitCostUSD);
}

export interface MinWallBasisSummary {
  readonly minWallMm: number;
  readonly bboxMinMm: number;
  readonly ratioToBboxMin: number;
  readonly isAnalyticThinEstimate: boolean;
}

/**
 * Computes transparent context for the DFM `Min Wall` metric relative to the part's
 * minimum bounding-box dimension (e.g., an 8 mm plate with a central bore can yield
 * a `2 * V / A` analytic wall estimate near 4.42 mm).
 */
export function describeMinWallBasis(
  minWallMm: number,
  boundingBoxMM: readonly [number, number, number] | undefined,
): MinWallBasisSummary {
  const safeMinWall = Number.isFinite(minWallMm) && minWallMm > 0 ? Number(minWallMm.toFixed(2)) : 0;
  const bboxMin = boundingBoxMM
    ? Math.min(boundingBoxMM[0], boundingBoxMM[1], boundingBoxMM[2])
    : safeMinWall;
  const safeBboxMin = Number.isFinite(bboxMin) && bboxMin > 0 ? Number(bboxMin.toFixed(2)) : safeMinWall;
  const ratioToBboxMin = safeBboxMin > 0 ? Number((safeMinWall / safeBboxMin).toFixed(2)) : 1;
  return {
    minWallMm: safeMinWall,
    bboxMinMm: safeBboxMin,
    ratioToBboxMin,
    isAnalyticThinEstimate: safeBboxMin > 0 && safeMinWall < safeBboxMin * 0.9,
  };
}
