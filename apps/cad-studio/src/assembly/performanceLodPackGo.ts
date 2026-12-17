export type AssemblyLodTier = 0 | 1 | 2;

export function selectAssemblyLodTier(instanceCount: number): AssemblyLodTier {
  if (instanceCount >= 500) return 2;
  if (instanceCount >= 100) return 1;
  return 0;
}

export interface ComponentCostMetric {
  partId: string;
  frameCostMs: number;
}

export function rankPerformanceBottlenecks(
  metrics: readonly ComponentCostMetric[],
  limit: number = 3,
): ComponentCostMetric[] {
  return [...metrics]
    .filter((m) => Number.isFinite(m.frameCostMs) && m.frameCostMs >= 0)
    .sort((a, b) => b.frameCostMs - a.frameCostMs)
    .slice(0, Math.max(1, limit));
}

export function buildPackAndGoManifest(
  entryFile: string,
  dependencyFiles: readonly string[],
): string[] {
  const unique = new Set<string>([entryFile.trim(), ...dependencyFiles.map((f) => f.trim())]);
  return Array.from(unique).filter((f) => f.length > 0).sort();
}
