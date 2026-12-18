export interface AssemblyBomSourceItem {
  id: string;
  partName: string;
  isPurchased: boolean;
  massG: number | null;
  volumeMm3: number | null;
  locked: boolean;
  dofWhenUnlocked: number;
}

export interface BomSummarySnapshot {
  partCount: number;
  purchasedCount: number;
  totalMassG: number;
  rows: Array<{ id: string; displayName: string; massG: number }>;
  summaryMatchesRows: boolean;
}

export function buildConsistentAssemblyBomSummary(
  items: readonly AssemblyBomSourceItem[],
): BomSummarySnapshot {
  const rows = items.map((item) => ({
    id: item.id,
    displayName: item.partName.trim() || item.id,
    massG: Number.isFinite(item.massG) && (item.massG as number) >= 0 ? (item.massG as number) : 0,
  }));

  const purchasedCount = items.filter((item) => item.isPurchased).length;
  const totalMassG = Number(rows.reduce((sum, row) => sum + row.massG, 0).toFixed(2));

  return {
    partCount: rows.length,
    purchasedCount,
    totalMassG,
    rows,
    summaryMatchesRows: rows.length === items.length,
  };
}

export function computeAssemblyDofWithLocks(
  items: readonly Pick<AssemblyBomSourceItem, 'id' | 'locked' | 'dofWhenUnlocked'>[],
): { totalDof: number; lockedCount: number; movableCount: number } {
  let totalDof = 0;
  let lockedCount = 0;
  let movableCount = 0;

  for (const item of items) {
    if (item.locked) {
      lockedCount += 1;
    } else {
      const dof = Number.isFinite(item.dofWhenUnlocked) && item.dofWhenUnlocked > 0
        ? item.dofWhenUnlocked
        : 0;
      totalDof += dof;
      if (dof > 0) movableCount += 1;
    }
  }

  return { totalDof, lockedCount, movableCount };
}

export function preserveMassPropertiesAfterRigidMove(
  previous: { massG: number | null; volumeMm3: number | null; surfaceAreaMm2: number | null },
  next: { massG: number | null; volumeMm3: number | null; surfaceAreaMm2: number | null },
): { massG: number | null; volumeMm3: number | null; surfaceAreaMm2: number | null } {
  const pickPositive = (fresh: number | null, cached: number | null): number | null => {
    if (typeof fresh === 'number' && Number.isFinite(fresh) && fresh > 0) return fresh;
    if (typeof cached === 'number' && Number.isFinite(cached) && cached > 0) return cached;
    return null;
  };

  return {
    massG: pickPositive(next.massG, previous.massG),
    volumeMm3: pickPositive(next.volumeMm3, previous.volumeMm3),
    surfaceAreaMm2: pickPositive(next.surfaceAreaMm2, previous.surfaceAreaMm2),
  };
}
