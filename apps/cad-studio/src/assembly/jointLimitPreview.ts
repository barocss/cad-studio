export interface JointLimitSpec {
  min: number;
  max: number;
  restPosition?: number | null;
}

export function buildJointLimitPreviewSamples(
  spec: JointLimitSpec,
  steps: number = 5,
): number[] {
  const safeMin = Number.isFinite(spec.min) ? spec.min : 0;
  const safeMax = Number.isFinite(spec.max) ? Math.max(safeMin, spec.max) : safeMin;
  const count = Math.max(2, Math.floor(Number.isFinite(steps) ? steps : 5));
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    out.push(Math.round((safeMin + (safeMax - safeMin) * t) * 1000) / 1000);
  }
  return out;
}

export function resolveJointRestPosition(spec: JointLimitSpec): number {
  const raw =
    typeof spec.restPosition === 'number' && Number.isFinite(spec.restPosition)
      ? spec.restPosition
      : (spec.min + spec.max) / 2;
  return Math.min(spec.max, Math.max(spec.min, raw));
}
