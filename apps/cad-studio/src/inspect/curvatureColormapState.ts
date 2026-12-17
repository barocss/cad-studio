export interface CurvatureLegendState {
  enabled: boolean;
  minCurvature: number;
  maxCurvature: number;
  colors: string[];
}

export function sampleCurvatureColor(normalizedT: number): string {
  const t = Math.min(1, Math.max(0, Number.isFinite(normalizedT) ? normalizedT : 0.5));
  if (t < 0.25) return '#2563eb';
  if (t < 0.5) return '#06b6d4';
  if (t < 0.75) return '#facc15';
  return '#ef4444';
}

export function buildCurvatureOverlayState(
  samples: readonly number[],
): CurvatureLegendState {
  const finite = samples.filter((v) => Number.isFinite(v));
  if (finite.length === 0) {
    return {
      enabled: false,
      minCurvature: 0,
      maxCurvature: 0,
      colors: [],
    };
  }

  const minCurvature = Math.min(...finite);
  const maxCurvature = Math.max(...finite);
  const span = maxCurvature - minCurvature;

  const colors = finite.map((v) => {
    const t = span > 1e-9 ? (v - minCurvature) / span : 0.5;
    return sampleCurvatureColor(t);
  });

  return {
    enabled: true,
    minCurvature,
    maxCurvature,
    colors,
  };
}
