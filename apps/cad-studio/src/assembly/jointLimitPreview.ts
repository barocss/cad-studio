export interface JointLimitSpec {
  min: number;
  max: number;
  restPosition?: number | null;
}

function assertValidJointLimitRange(spec: JointLimitSpec): void {
  if (!Number.isFinite(spec.min) || !Number.isFinite(spec.max)) {
    throw new RangeError('Joint limit min and max must be finite numbers');
  }
  if (spec.min > spec.max) {
    throw new RangeError(
      `Joint limit min (${spec.min}) must not exceed max (${spec.max})`,
    );
  }
}

export function buildJointLimitPreviewSamples(
  spec: JointLimitSpec,
  steps: number = 5,
): number[] {
  assertValidJointLimitRange(spec);
  if (!Number.isFinite(steps) || !Number.isInteger(steps) || steps < 2) {
    throw new RangeError('Preview sample steps must be an integer >= 2');
  }
  const out: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    out.push(Math.round((spec.min + (spec.max - spec.min) * t) * 1000) / 1000);
  }
  return out;
}

export function resolveJointRestPosition(spec: JointLimitSpec): number {
  assertValidJointLimitRange(spec);
  if (spec.restPosition === undefined || spec.restPosition === null) {
    return (spec.min + spec.max) / 2;
  }
  if (!Number.isFinite(spec.restPosition)) {
    throw new RangeError('Joint restPosition must be a finite number');
  }
  if (spec.restPosition < spec.min || spec.restPosition > spec.max) {
    throw new RangeError(
      `Joint restPosition (${spec.restPosition}) must be within [${spec.min}, ${spec.max}]`,
    );
  }
  return spec.restPosition;
}
