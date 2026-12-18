export type BomViewMode = 'flat' | 'multilevel' | 'parts-only';

export interface BomInstanceInput {
  partId: string;
  name: string;
  unitMassG: number;
  isSubAssembly?: boolean;
}

export interface BomRowSummary {
  partId: string;
  name: string;
  quantity: number;
  totalMassG: number;
}

export function buildSingleSourceBomRows(
  instances: readonly BomInstanceInput[],
  mode: BomViewMode,
): BomRowSummary[] {
  const grouped = new Map<string, BomRowSummary>();
  for (const inst of instances) {
    const partId = inst.partId.trim();
    if (!partId) {
      throw new RangeError('BOM instance partId must be a non-empty string');
    }
    if (!Number.isFinite(inst.unitMassG) || inst.unitMassG < 0) {
      throw new RangeError(
        `BOM instance unitMassG for "${partId}" must be a finite non-negative number (got ${inst.unitMassG})`,
      );
    }
    if (mode === 'parts-only' && inst.isSubAssembly) continue;
    const prev = grouped.get(partId);
    if (prev) {
      prev.quantity += 1;
      prev.totalMassG = Math.round((prev.totalMassG + inst.unitMassG) * 100) / 100;
    } else {
      grouped.set(partId, {
        partId,
        name: inst.name,
        quantity: 1,
        totalMassG: Math.round(inst.unitMassG * 100) / 100,
      });
    }
  }
  return Array.from(grouped.values());
}

export function filterValidInterferencePairs(
  pairs: readonly { partA: string; partB: string }[],
): { partA: string; partB: string }[] {
  const seen = new Set<string>();
  const out: { partA: string; partB: string }[] = [];
  for (const pair of pairs) {
    const partA = pair.partA.trim();
    const partB = pair.partB.trim();
    if (!partA || !partB || partA === partB) continue;
    const key = partA < partB ? `${partA}|${partB}` : `${partB}|${partA}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ partA, partB });
  }
  return out;
}
