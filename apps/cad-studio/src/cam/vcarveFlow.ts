import type { StudioDoc } from '@barocss/cad-model/doc';

export type VCarveErrorKey =
  | 'cam.vcarve.error.selectTextNode'
  | 'cam.vcarve.error.explodeRequired'
  | 'cam.vcarve.error.invalidBitAngle'
  | 'cam.vcarve.error.invalidDepth'
  | 'cam.vcarve.error.invalidFeedRate';

export interface VCarveValidationError {
  readonly key: VCarveErrorKey;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface VCarveTextSource {
  readonly id: string;
  readonly label: string;
  readonly kind: 'text' | 'text-relief' | 'sketch-text';
  readonly contourCount: number;
}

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
  | { readonly ok: false; readonly errors: readonly VCarveValidationError[] };

const DEFAULT_FEED_RATE_MM_MIN = 600;

/**
 * Computes the analytic surface cut width for a V-bit cutter at `depthMm` and `bitAngleDeg`:
 * `w = 2 * d * tan(theta / 2)`.
 */
export function computeVCarveCutWidthMm(depthMm: number, bitAngleDeg: number): number {
  const halfRad = ((bitAngleDeg * Math.PI) / 180) / 2;
  return Math.round(2 * depthMm * Math.tan(halfRad) * 1000) / 1000;
}

/** Collects selectable text nodes and sketch text entities from the active Studio document. */
export function listVCarveTextSources(doc: StudioDoc): VCarveTextSource[] {
  const sources: VCarveTextSource[] = [];
  for (let i = 0; i < doc.nodes.length; i += 1) {
    const node = doc.nodes[i] as {
      id?: string;
      name?: string;
      kind?: string;
      text?: string;
      texts?: ReadonlyArray<{ text?: string }>;
      shapes?: ReadonlyArray<unknown>;
    };
    const nodeId = typeof node.id === 'string' && node.id.trim().length > 0
      ? node.id.trim()
      : `${node.kind ?? 'node'}-${i + 1}`;
    if (node.kind === 'text' || node.kind === 'text-relief') {
      const label = node.text?.trim() || node.name?.trim() || nodeId;
      sources.push({
        id: nodeId,
        label,
        kind: node.kind,
        contourCount: Array.isArray(node.shapes) ? node.shapes.length : 0,
      });
    } else if (node.kind === 'sketch' && Array.isArray(node.texts) && node.texts.length > 0) {
      const firstText = node.texts[0]?.text?.trim();
      const label = firstText || node.name?.trim() || nodeId;
      sources.push({
        id: nodeId,
        label,
        kind: 'sketch-text',
        contourCount: Array.isArray(node.shapes) ? node.shapes.length : 0,
      });
    }
  }
  return sources;
}

/** Validates an exploded text contour selection and builds a V-carve toolpath request. */
export function planVCarveFromText(input: VCarveToolpathInput): VCarvePlanResult {
  const errors: VCarveValidationError[] = [];
  if (!input.sourceTextNodeId.trim()) {
    errors.push({ key: 'cam.vcarve.error.selectTextNode' });
  }
  if (!Number.isInteger(input.explodedContourCount) || input.explodedContourCount <= 0) {
    errors.push({ key: 'cam.vcarve.error.explodeRequired' });
  }
  if (!Number.isFinite(input.bitAngleDeg) || input.bitAngleDeg <= 5 || input.bitAngleDeg >= 170) {
    errors.push({ key: 'cam.vcarve.error.invalidBitAngle' });
  }
  if (!Number.isFinite(input.maxDepthMm) || input.maxDepthMm <= 0) {
    errors.push({ key: 'cam.vcarve.error.invalidDepth' });
  }
  if (
    input.feedRateMmMin !== undefined
    && (!Number.isFinite(input.feedRateMmMin) || input.feedRateMmMin <= 0)
  ) {
    errors.push({ key: 'cam.vcarve.error.invalidFeedRate' });
  }
  if (errors.length > 0) return { ok: false, errors };

  const feedRateMmMin = input.feedRateMmMin ?? DEFAULT_FEED_RATE_MM_MIN;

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

/** Formats a validated V-carve toolpath plan as export-ready JSON. */
export function formatVCarvePlanJson(plan: VCarveToolpathPlan): string {
  return JSON.stringify(
    {
      format: 'barocss.vcarve-plan.v1',
      status: 'display-estimate-no-gcode',
      ...plan,
    },
    null,
    2,
  );
}
