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
    if (mode === 'parts-only' && inst.isSubAssembly) continue;
    const prev = grouped.get(inst.partId);
    if (prev) {
      prev.quantity += 1;
      prev.totalMassG = Math.round((prev.totalMassG + inst.unitMassG) * 100) / 100;
    } else {
      grouped.set(inst.partId, {
        partId: inst.partId,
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
    if (pair.partA === pair.partB) continue;
    const key = pair.partA < pair.partB ? `${pair.partA}|${pair.partB}` : `${pair.partB}|${pair.partA}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pair);
  }
  return out;
}
