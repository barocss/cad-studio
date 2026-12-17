export interface VCarveToolpathInput {
  readonly sourceTextNodeId: string;
  readonly explodedContourCount: number;
  /** Included angle of the V-bit cutter in degrees (e.g., 60 or 90). */
  readonly bitAngleDeg: number;
  /** Maximum carving depth in mm. */
  readonly maxDepthMm: number;
  readonly feedRateMmMin?: number;
}

export interface VCarveToolpathPlan {
  readonly sourceTextNodeId: string;
  readonly contourCount: number;
  readonly bitAngleDeg: number;
  readonly maxDepthMm: number;
  readonly maxCutWidthMm: number;
  readonly feedRateMmMin: number;
  readonly exportReady: true;
}

export type VCarvePlanResult =
  | { readonly ok: true; readonly plan: VCarveToolpathPlan }
  | { readonly ok: false; readonly errors: readonly string[] };

/**
 * Computes the analytic surface cut width for a V-bit cutter at `depthMm` and `bitAngleDeg`:
 * `w = 2 * d * tan(theta / 2)`.
 */
export function computeVCarveCutWidthMm(depthMm: number, bitAngleDeg: number): number {
  const halfRad = ((bitAngleDeg * Math.PI) / 180) / 2;
  return Math.round(2 * depthMm * Math.tan(halfRad) * 1000) / 1000;
}

/** Validates an exploded text contour selection and builds a V-carve toolpath request. */
export function planVCarveFromText(input: VCarveToolpathInput): VCarvePlanResult {
  const errors: string[] = [];
  if (!input.sourceTextNodeId.trim()) errors.push('Select a source text node first.');
  if (!Number.isInteger(input.explodedContourCount) || input.explodedContourCount <= 0) {
    errors.push('Explode the text into at least one closed contour before generating V-carve toolpaths.');
  }
  if (!Number.isFinite(input.bitAngleDeg) || input.bitAngleDeg <= 5 || input.bitAngleDeg >= 170) {
    errors.push('V-bit included angle must be between 5° and 170°.');
  }
  if (!Number.isFinite(input.maxDepthMm) || input.maxDepthMm <= 0) {
    errors.push('Maximum carving depth (mm) must be a positive number.');
  }
  if (errors.length > 0) return { ok: false, errors };

  const feedRateMmMin = Number.isFinite(input.feedRateMmMin) && (input.feedRateMmMin ?? 0) > 0
    ? (input.feedRateMmMin as number)
    : 600;

  return {
    ok: true,
    plan: {
      sourceTextNodeId: input.sourceTextNodeId.trim(),
      contourCount: input.explodedContourCount,
      bitAngleDeg: input.bitAngleDeg,
      maxDepthMm: input.maxDepthMm,
      maxCutWidthMm: computeVCarveCutWidthMm(input.maxDepthMm, input.bitAngleDeg),
      feedRateMmMin,
      exportReady: true,
    },
  };
}
