export interface DeclarativeAssemblySnapshot {
  name: string;
  partIds: string[];
  mateCount: number;
}

export function serializeAssemblyDslSnapshot(
  snapshot: DeclarativeAssemblySnapshot,
): string {
  return JSON.stringify({
    version: 1,
    name: snapshot.name,
    partIds: [...snapshot.partIds],
    mateCount: snapshot.mateCount,
  });
}

export function parseAssemblyDslSnapshot(raw: string): DeclarativeAssemblySnapshot | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DeclarativeAssemblySnapshot>;
    if (
      typeof parsed.name !== 'string' ||
      !Array.isArray(parsed.partIds) ||
      typeof parsed.mateCount !== 'number'
    ) {
      return null;
    }
    return {
      name: parsed.name,
      partIds: parsed.partIds.map((p) => String(p)),
      mateCount: parsed.mateCount,
    };
  } catch {
    return null;
  }
}

export function isManualExportReady(stepCount: number): boolean {
  return Number.isFinite(stepCount) && stepCount >= 1;
}
