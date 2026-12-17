export interface BodyMassProperties {
  id: string;
  volumeMm3: number;
  massG: number;
  surfaceAreaMm2?: number;
}

export interface AggregatedPartMassProperties {
  bodyCount: number;
  totalVolumeMm3: number;
  totalMassG: number;
  totalSurfaceAreaMm2: number;
}

function sanitizePositive(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

export function aggregatePartMassProperties(
  bodies: readonly BodyMassProperties[],
): AggregatedPartMassProperties {
  const seen = new Set<string>();
  let bodyCount = 0;
  let totalVolumeMm3 = 0;
  let totalMassG = 0;
  let totalSurfaceAreaMm2 = 0;

  for (const body of bodies) {
    if (!body || seen.has(body.id)) continue;
    seen.add(body.id);
    bodyCount += 1;
    totalVolumeMm3 += sanitizePositive(body.volumeMm3);
    totalMassG += sanitizePositive(body.massG);
    totalSurfaceAreaMm2 += sanitizePositive(body.surfaceAreaMm2);
  }

  return {
    bodyCount,
    totalVolumeMm3,
    totalMassG,
    totalSurfaceAreaMm2,
  };
}
