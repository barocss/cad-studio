const MIN_DEGREE = 1;
const MAX_DEGREE = 9;
const MIN_POLES = 2;
const MAX_CURVE_POLES = 1024;
const MIN_WEIGHT = 1e-6;
const MAX_WEIGHT = 1e6;
const MAX_COORD = 1e6;

export interface ClampedCurvePath {
  readonly degree: number;
  readonly controlPoints: ReadonlyArray<readonly [number, number, number]>;
  readonly knots: ReadonlyArray<number>;
  readonly weights: ReadonlyArray<number>;
}

/**
 * Validates an open clamped NURBS path against the kernel input bounds and returns
 * its exact start and end points (`controlPoints[0]` and `controlPoints[n - 1]`).
 * Returns `null` when the curve fails validation.
 */
export function sweepPathEndpoints(
  path: ClampedCurvePath,
): [readonly [number, number, number], readonly [number, number, number]] | null {
  if (!path || typeof path !== 'object') return null;
  const { degree, controlPoints, knots, weights } = path;

  if (!Array.isArray(controlPoints) || controlPoints.length < MIN_POLES || controlPoints.length > MAX_CURVE_POLES) {
    return null;
  }
  const count = controlPoints.length;

  if (!Number.isInteger(degree) || degree < MIN_DEGREE || degree > MAX_DEGREE || degree >= count) {
    return null;
  }
  if (!Array.isArray(knots) || knots.length !== count + degree + 1) {
    return null;
  }
  for (let i = 0; i < knots.length; i++) {
    if (!Number.isFinite(knots[i])) return null;
    if (i > 0 && knots[i] < knots[i - 1]) return null;
  }

  const left = knots[degree];
  const right = knots[count];
  if (!(left < right)) return null;

  for (let i = 0; i <= degree; i++) {
    if (knots[i] !== left || knots[count + i] !== right) return null;
  }

  let repeated = 0;
  let previous = left;
  for (let i = degree + 1; i < count; i++) {
    const value = knots[i];
    if (!(value > left && value < right)) return null;
    repeated = value === previous ? repeated + 1 : 1;
    if (repeated > degree) return null;
    previous = value;
  }

  if (!Array.isArray(weights) || weights.length !== count) return null;
  for (let i = 0; i < count; i++) {
    const pt = controlPoints[i];
    if (!Array.isArray(pt) || pt.length !== 3) return null;
    for (let axis = 0; axis < 3; axis++) {
      if (!Number.isFinite(pt[axis]) || Math.abs(pt[axis]) > MAX_COORD) return null;
    }
    const w = weights[i];
    if (!Number.isFinite(w) || w < MIN_WEIGHT || w > MAX_WEIGHT) return null;
  }

  return [controlPoints[0], controlPoints[count - 1]];
}
