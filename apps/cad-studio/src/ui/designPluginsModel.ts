import { tessellateBrep, type Brep, type ExplodeTextPoint, type Point } from '@barocss/cad';
import { withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { partBreps, type BodyResult } from '@barocss/cad-model/engine';
import {
  applyConvergentMeshFeature,
  meshToBrep,
  type ConvergentFeatureOp,
  type ConvergentMeshFeatureResult,
  type MeshToBrepResult,
  type ScanTriangleMesh,
} from '@barocss/plugin-convergent-mesh';
import {
  buildMoldToolingSplit,
  type MoldFaceCategory,
  type MoldToolingSplitResult,
} from '@barocss/plugin-mold-plastics';
import {
  buildMedialAxisVCarve,
  explodeTextContours,
  extrudeExplodedText,
  type ExplodedTextComponent,
  type MedialAxisVCarveResult,
  type VCarveMedialNode,
} from '@barocss/plugin-vcarve-text';

export type DesignPluginTab = 'convergent' | 'mold' | 'vcarve';

export type DesignPluginDisabledReason = 'noBody' | 'noSolid' | 'emptyText';

export interface MeshPayload {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
  readonly triangleCount: number;
}

export type ConvergentOpKind =
  | 'mesh-to-brep'
  | 'cylindrical-hole'
  | 'mounting-boss'
  | 'datum-plane-cut';

export const CONVERGENT_OPS: readonly ConvergentOpKind[] = Object.freeze([
  'mesh-to-brep',
  'cylindrical-hole',
  'mounting-boss',
  'datum-plane-cut',
]);

export interface ConvergentParams {
  readonly op: ConvergentOpKind;
  readonly distanceToleranceMM: number;
  readonly normalAngleDeg: number;
  readonly featureRadiusMM: number;
  readonly featureDepthOrHeightMM: number;
  readonly cutOffsetZMM: number;
}

export const CONVERGENT_BOUNDS = Object.freeze({
  distanceToleranceMM: { min: 0.005, max: 2.0 },
  normalAngleDeg: { min: 2, max: 45 },
  featureRadiusMM: { min: 0.5, max: 100 },
  featureDepthOrHeightMM: { min: 0.5, max: 200 },
  cutOffsetZMM: { min: -200, max: 200 },
});

export const CONVERGENT_DEFAULTS: ConvergentParams = Object.freeze({
  op: 'mesh-to-brep',
  distanceToleranceMM: 0.05,
  normalAngleDeg: 18,
  featureRadiusMM: 4,
  featureDepthOrHeightMM: 8,
  cutOffsetZMM: 0,
});

export interface ConvergentWorkflowResult {
  readonly valid: boolean;
  readonly disabledReason: DesignPluginDisabledReason | null;
  readonly params: ConvergentParams;
  readonly meshToBrepResult: MeshToBrepResult | null;
  readonly featureResult: ConvergentMeshFeatureResult | null;
  readonly outputMesh: MeshPayload | null;
  readonly error: string | null;
}

export type PullAxisId = '+Z' | '-Z' | '+Y' | '-Y' | '+X' | '-X';

export const PULL_AXES: readonly PullAxisId[] = Object.freeze([
  '+Z',
  '-Z',
  '+Y',
  '-Y',
  '+X',
  '-X',
]);

export type MoldPartingMode = 'radiated' | 'ruled';

export const MOLD_PARTING_MODES: readonly MoldPartingMode[] = Object.freeze([
  'radiated',
  'ruled',
]);

export interface MoldSplitParams {
  readonly pullAxis: PullAxisId;
  readonly partingMode: MoldPartingMode;
  readonly minDraftAngleDeg: number;
  readonly moldBlockPaddingMM: number;
  readonly partingOffsetMM: number;
}

export const MOLD_SPLIT_BOUNDS = Object.freeze({
  minDraftAngleDeg: { min: 0.5, max: 15 },
  moldBlockPaddingMM: { min: 2, max: 100 },
  partingOffsetMM: { min: -100, max: 100 },
});

export const MOLD_SPLIT_DEFAULTS: MoldSplitParams = Object.freeze({
  pullAxis: '+Z',
  partingMode: 'radiated',
  minDraftAngleDeg: 1.5,
  moldBlockPaddingMM: 10,
  partingOffsetMM: 0,
});

export interface MoldFaceCategoryCounts {
  readonly cavity: number;
  readonly core: number;
  readonly vertical: number;
  readonly straddle: number;
  readonly undercut: number;
}

export interface MoldSplitWorkflowResult {
  readonly valid: boolean;
  readonly disabledReason: DesignPluginDisabledReason | null;
  readonly params: MoldSplitParams;
  readonly split: MoldToolingSplitResult | null;
  readonly faceCounts: MoldFaceCategoryCounts | null;
  readonly cavityMesh: MeshPayload | null;
  readonly coreMesh: MeshPayload | null;
  readonly basePartingZ?: number | null;
  readonly partingOffsetOutOfBounds?: boolean;
  readonly pullRangeMM?: readonly [number, number] | null;
  readonly error: string | null;
}

export type VCarveMode = 'vcarve' | 'extrude';

export const VCARVE_MODES: readonly VCarveMode[] = Object.freeze([
  'vcarve',
  'extrude',
]);

export interface VCarveParams {
  readonly mode: VCarveMode;
  readonly text: string;
  readonly heightMM: number;
  readonly vBitAngleDeg: number;
  readonly maxDepthMM: number;
  readonly zOffsetMM: number;
}

export const VCARVE_BOUNDS = Object.freeze({
  heightMM: { min: 4, max: 120 },
  vBitAngleDeg: { min: 30, max: 150 },
  maxDepthMM: { min: 0.2, max: 30 },
  zOffsetMM: { min: -500, max: 500 },
});

export const VCARVE_DEFAULTS: VCarveParams = Object.freeze({
  mode: 'vcarve',
  text: 'CAD',
  heightMM: 14,
  vBitAngleDeg: 90,
  maxDepthMM: 3,
  zOffsetMM: 0,
});

export interface VCarveWorkflowResult {
  readonly valid: boolean;
  readonly disabledReason: DesignPluginDisabledReason | null;
  readonly params: VCarveParams;
  readonly contours2D: readonly (readonly (readonly [number, number])[])[];
  readonly medialSpine: readonly VCarveMedialNode[];
  readonly sharpCornerCount: number;
  readonly maxCarveDepthMM: number;
  readonly removedVolumeMM3: number;
  readonly componentCount: number;
  readonly cubicCurveCount: number;
  readonly strictValid: boolean;
  readonly outputMesh: MeshPayload | null;
  readonly error: string | null;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function clampConvergentParams(input: Partial<ConvergentParams> = {}): ConvergentParams {
  const op: ConvergentOpKind =
    input.op && CONVERGENT_OPS.includes(input.op) ? input.op : CONVERGENT_DEFAULTS.op;
  return {
    op,
    distanceToleranceMM: clampFinite(
      input.distanceToleranceMM ?? CONVERGENT_DEFAULTS.distanceToleranceMM,
      CONVERGENT_BOUNDS.distanceToleranceMM.min,
      CONVERGENT_BOUNDS.distanceToleranceMM.max,
      CONVERGENT_DEFAULTS.distanceToleranceMM,
    ),
    normalAngleDeg: clampFinite(
      input.normalAngleDeg ?? CONVERGENT_DEFAULTS.normalAngleDeg,
      CONVERGENT_BOUNDS.normalAngleDeg.min,
      CONVERGENT_BOUNDS.normalAngleDeg.max,
      CONVERGENT_DEFAULTS.normalAngleDeg,
    ),
    featureRadiusMM: clampFinite(
      input.featureRadiusMM ?? CONVERGENT_DEFAULTS.featureRadiusMM,
      CONVERGENT_BOUNDS.featureRadiusMM.min,
      CONVERGENT_BOUNDS.featureRadiusMM.max,
      CONVERGENT_DEFAULTS.featureRadiusMM,
    ),
    featureDepthOrHeightMM: clampFinite(
      input.featureDepthOrHeightMM ?? CONVERGENT_DEFAULTS.featureDepthOrHeightMM,
      CONVERGENT_BOUNDS.featureDepthOrHeightMM.min,
      CONVERGENT_BOUNDS.featureDepthOrHeightMM.max,
      CONVERGENT_DEFAULTS.featureDepthOrHeightMM,
    ),
    cutOffsetZMM: clampFinite(
      input.cutOffsetZMM ?? CONVERGENT_DEFAULTS.cutOffsetZMM,
      CONVERGENT_BOUNDS.cutOffsetZMM.min,
      CONVERGENT_BOUNDS.cutOffsetZMM.max,
      CONVERGENT_DEFAULTS.cutOffsetZMM,
    ),
  };
}

export function clampMoldSplitParams(input: Partial<MoldSplitParams> = {}): MoldSplitParams {
  const pullAxis: PullAxisId =
    input.pullAxis && PULL_AXES.includes(input.pullAxis) ? input.pullAxis : MOLD_SPLIT_DEFAULTS.pullAxis;
  const partingMode: MoldPartingMode =
    input.partingMode && MOLD_PARTING_MODES.includes(input.partingMode)
      ? input.partingMode
      : MOLD_SPLIT_DEFAULTS.partingMode;
  return {
    pullAxis,
    partingMode,
    minDraftAngleDeg: clampFinite(
      input.minDraftAngleDeg ?? MOLD_SPLIT_DEFAULTS.minDraftAngleDeg,
      MOLD_SPLIT_BOUNDS.minDraftAngleDeg.min,
      MOLD_SPLIT_BOUNDS.minDraftAngleDeg.max,
      MOLD_SPLIT_DEFAULTS.minDraftAngleDeg,
    ),
    moldBlockPaddingMM: clampFinite(
      input.moldBlockPaddingMM ?? MOLD_SPLIT_DEFAULTS.moldBlockPaddingMM,
      MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.min,
      MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.max,
      MOLD_SPLIT_DEFAULTS.moldBlockPaddingMM,
    ),
    partingOffsetMM: clampFinite(
      input.partingOffsetMM ?? MOLD_SPLIT_DEFAULTS.partingOffsetMM,
      MOLD_SPLIT_BOUNDS.partingOffsetMM.min,
      MOLD_SPLIT_BOUNDS.partingOffsetMM.max,
      MOLD_SPLIT_DEFAULTS.partingOffsetMM,
    ),
  };
}

export function clampVCarveParams(input: Partial<VCarveParams> = {}): VCarveParams {
  const mode: VCarveMode =
    input.mode && VCARVE_MODES.includes(input.mode) ? input.mode : VCARVE_DEFAULTS.mode;
  const rawText = typeof input.text === 'string' ? input.text : VCARVE_DEFAULTS.text;
  return {
    mode,
    text: rawText.slice(0, 24),
    heightMM: clampFinite(
      input.heightMM ?? VCARVE_DEFAULTS.heightMM,
      VCARVE_BOUNDS.heightMM.min,
      VCARVE_BOUNDS.heightMM.max,
      VCARVE_DEFAULTS.heightMM,
    ),
    vBitAngleDeg: clampFinite(
      input.vBitAngleDeg ?? VCARVE_DEFAULTS.vBitAngleDeg,
      VCARVE_BOUNDS.vBitAngleDeg.min,
      VCARVE_BOUNDS.vBitAngleDeg.max,
      VCARVE_DEFAULTS.vBitAngleDeg,
    ),
    maxDepthMM: clampFinite(
      input.maxDepthMM ?? VCARVE_DEFAULTS.maxDepthMM,
      VCARVE_BOUNDS.maxDepthMM.min,
      VCARVE_BOUNDS.maxDepthMM.max,
      VCARVE_DEFAULTS.maxDepthMM,
    ),
    zOffsetMM: clampFinite(
      input.zOffsetMM ?? VCARVE_DEFAULTS.zOffsetMM,
      VCARVE_BOUNDS.zOffsetMM.min,
      VCARVE_BOUNDS.zOffsetMM.max,
      VCARVE_DEFAULTS.zOffsetMM,
    ),
  };
}

export function pullAxisToVector(axis: PullAxisId): Point {
  switch (axis) {
    case '+Z': return [0, 0, 1];
    case '-Z': return [0, 0, -1];
    case '+Y': return [0, 1, 0];
    case '-Y': return [0, -1, 0];
    case '+X': return [1, 0, 0];
    case '-X': return [-1, 0, 0];
  }
}

function brepToMeshPayload(brep: Brep): MeshPayload {
  const tess = tessellateBrep(brep, { segmentsPerQuarter: 8 });
  return {
    positions: Array.from(tess.positions),
    indices: Array.from(tess.indices),
    triangleCount: Math.floor(tess.indices.length / 3),
  };
}

function displayBodyToScanMesh(body: BodyResult): ScanTriangleMesh {
  const srcPos = body.mesh.positions;
  const positions: Point[] = [];
  for (let i = 0; i + 2 < srcPos.length; i += 3) {
    positions.push([srcPos[i], srcPos[i + 1], srcPos[i + 2]]);
  }
  return {
    id: body.key,
    positions,
    indices: Array.from(body.mesh.indices),
  };
}

export function runConvergentMeshWorkflow(
  selectedBody: BodyResult | null | undefined,
  input: Partial<ConvergentParams> = {},
): ConvergentWorkflowResult {
  const params = clampConvergentParams(input);
  if (!selectedBody || selectedBody.mesh.indices.length < 12) {
    return {
      valid: false,
      disabledReason: 'noBody',
      params,
      meshToBrepResult: null,
      featureResult: null,
      outputMesh: null,
      error: null,
    };
  }

  try {
    const scanMesh = displayBodyToScanMesh(selectedBody);
    if (params.op === 'mesh-to-brep') {
      const res = meshToBrep(scanMesh, {
        id: `${selectedBody.key}_brep`,
        distanceToleranceMM: params.distanceToleranceMM,
        normalAngleDeg: params.normalAngleDeg,
        synthesizeFeatureTree: true,
      });
      return {
        valid: true,
        disabledReason: null,
        params,
        meshToBrepResult: res,
        featureResult: null,
        outputMesh: brepToMeshPayload(res.brep),
        error: null,
      };
    }

    const { min, max } = selectedBody.mesh.bounds;
    const cx = (min[0] + max[0]) * 0.5;
    const cy = (min[1] + max[1]) * 0.5;
    const cz = (min[2] + max[2]) * 0.5;

    let op: ConvergentFeatureOp;
    if (params.op === 'cylindrical-hole') {
      op = {
        kind: 'cylindrical-hole',
        id: `${selectedBody.key}_hole`,
        origin: [cx, cy, min[2]],
        axis: [0, 0, 1],
        radius: params.featureRadiusMM,
        depth: params.featureDepthOrHeightMM,
      };
    } else if (params.op === 'mounting-boss') {
      op = {
        kind: 'mounting-boss',
        id: `${selectedBody.key}_boss`,
        origin: [cx, cy, max[2]],
        axis: [0, 0, 1],
        radius: params.featureRadiusMM,
        height: params.featureDepthOrHeightMM,
      };
    } else {
      op = {
        kind: 'datum-plane-cut',
        id: `${selectedBody.key}_cut`,
        origin: [cx, cy, cz + params.cutOffsetZMM],
        normal: [0, 0, 1],
      };
    }

    const featureRes = applyConvergentMeshFeature(scanMesh, op);
    const flatPositions: number[] = [];
    for (const p of featureRes.mesh.positions) {
      flatPositions.push(p[0], p[1], p[2]);
    }
    const outputMesh: MeshPayload = {
      positions: flatPositions,
      indices: Array.from(featureRes.mesh.indices),
      triangleCount: Math.floor(featureRes.mesh.indices.length / 3),
    };
    return {
      valid: outputMesh.triangleCount > 0,
      disabledReason: null,
      params,
      meshToBrepResult: null,
      featureResult: featureRes,
      outputMesh,
      error: outputMesh.triangleCount > 0 ? null : 'empty-mesh',
    };
  } catch (err) {
    return {
      valid: false,
      disabledReason: null,
      params,
      meshToBrepResult: null,
      featureResult: null,
      outputMesh: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function resolveSelectedBodyBrep(
  doc: StudioDoc,
  selectedBody: BodyResult | null | undefined,
): Brep | null {
  if (!selectedBody) return null;
  try {
    const entries = partBreps(doc);
    const match = entries.find(e => e.key === selectedBody.key);
    if (match && match.brep.faces.length > 0) return match.brep;
  } catch {
    return null;
  }
  return null;
}

export function runMoldToolingSplitWorkflow(
  doc: StudioDoc,
  selectedBody: BodyResult | null | undefined,
  input: Partial<MoldSplitParams> = {},
): MoldSplitWorkflowResult {
  const params = clampMoldSplitParams(input);
  if (!selectedBody) {
    return {
      valid: false,
      disabledReason: 'noBody',
      params,
      split: null,
      faceCounts: null,
      cavityMesh: null,
      coreMesh: null,
      error: null,
    };
  }

  const partBrep = resolveSelectedBodyBrep(doc, selectedBody);
  if (!partBrep) {
    return {
      valid: false,
      disabledReason: 'noSolid',
      params,
      split: null,
      faceCounts: null,
      cavityMesh: null,
      coreMesh: null,
      error: null,
    };
  }

  try {
    const pullDirection = pullAxisToVector(params.pullAxis);
    const { min, max } = selectedBody.mesh.bounds;
    const axisIndex = params.pullAxis.endsWith('X') ? 0 : params.pullAxis.endsWith('Y') ? 1 : 2;
    const sign = params.pullAxis.startsWith('-') ? -1 : 1;
    const endA = min[axisIndex] * sign;
    const endB = max[axisIndex] * sign;
    const pullMin = Math.min(endA, endB);
    const pullMax = Math.max(endA, endB);

    // Compute the automatic silhouette parting plane first so partingOffsetMM is always a
    // continuous relative offset (Z_base + offset) with zero discontinuity at 0 mm (#1779).
    const baseSplit = buildMoldToolingSplit({
      part: partBrep,
      id: `${selectedBody.key}_mold`,
      pullDirection,
      minDraftAngleDeg: params.minDraftAngleDeg,
      moldBlockPaddingMM: params.moldBlockPaddingMM,
      partingMode: params.partingMode,
      partingZOverride: undefined,
    });
    const basePartingZ = baseSplit.partingLine.partingZ;
    const requestedPartingZ = basePartingZ + params.partingOffsetMM;
    const split = Math.abs(params.partingOffsetMM) > 1e-6
      ? buildMoldToolingSplit({
          part: partBrep,
          id: `${selectedBody.key}_mold`,
          pullDirection,
          minDraftAngleDeg: params.minDraftAngleDeg,
          moldBlockPaddingMM: params.moldBlockPaddingMM,
          partingMode: params.partingMode,
          partingZOverride: requestedPartingZ,
        })
      : baseSplit;
    const partingOffsetOutOfBounds =
      requestedPartingZ < pullMin - 1e-6 || requestedPartingZ > pullMax + 1e-6;

    const counts: Record<MoldFaceCategory, number> = {
      cavity: 0,
      core: 0,
      vertical: 0,
      straddle: 0,
      undercut: 0,
    };
    for (const fc of split.faceClassifications) {
      counts[fc.category] += 1;
    }

    return {
      valid: true,
      disabledReason: null,
      params,
      split,
      faceCounts: counts,
      cavityMesh: brepToMeshPayload(split.cavitySolid),
      coreMesh: brepToMeshPayload(split.coreSolid),
      basePartingZ,
      partingOffsetOutOfBounds,
      pullRangeMM: [pullMin, pullMax],
      error: null,
    };
  } catch (err) {
    return {
      valid: false,
      disabledReason: null,
      params,
      split: null,
      faceCounts: null,
      cavityMesh: null,
      coreMesh: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Simple, non-self-intersecting CCW closed polygon glyph templates on a [0..0.72] x [0..1.0] unit cell.
 * Every polygon is strictly CCW with positive signed area so both `buildMedialAxisVCarve` and
 * `explodeTextContours` + `extrudeExplodedText` execute deterministically with zero self-intersections.
 */
const GLYPH_POLYGONS: Readonly<Record<string, readonly (readonly [number, number])[]>> = Object.freeze({
  A: [[0, 0], [0.2, 0], [0.36, 0.55], [0.52, 0], [0.72, 0], [0.46, 1], [0.26, 1]],
  B: [[0, 0], [0.68, 0], [0.72, 0.25], [0.56, 0.5], [0.7, 0.75], [0.62, 1], [0, 1]],
  C: [[0, 0], [0.7, 0], [0.7, 0.22], [0.24, 0.22], [0.24, 0.78], [0.7, 0.78], [0.7, 1], [0, 1]],
  D: [[0, 0], [0.52, 0], [0.72, 0.25], [0.72, 0.75], [0.52, 1], [0, 1]],
  E: [[0, 0], [0.7, 0], [0.7, 0.2], [0.24, 0.2], [0.24, 0.42], [0.6, 0.42], [0.6, 0.58], [0.24, 0.58], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1]],
  F: [[0, 0], [0.24, 0], [0.24, 0.42], [0.6, 0.42], [0.6, 0.6], [0.24, 0.6], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1]],
  G: [[0, 0], [0.72, 0], [0.72, 0.54], [0.38, 0.54], [0.38, 0.36], [0.5, 0.36], [0.5, 0.2], [0.24, 0.2], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1]],
  H: [[0, 0], [0.22, 0], [0.22, 0.4], [0.5, 0.4], [0.5, 0], [0.72, 0], [0.72, 1], [0.5, 1], [0.5, 0.6], [0.22, 0.6], [0.22, 1], [0, 1]],
  I: [[0.14, 0], [0.58, 0], [0.58, 0.2], [0.46, 0.2], [0.46, 0.8], [0.58, 0.8], [0.58, 1], [0.14, 1], [0.14, 0.8], [0.26, 0.8], [0.26, 0.2], [0.14, 0.2]],
  J: [[0, 0], [0.62, 0], [0.62, 1], [0.4, 1], [0.4, 0.22], [0.22, 0.22], [0.22, 0.36], [0, 0.36]],
  K: [[0, 0], [0.22, 0], [0.22, 0.38], [0.48, 0], [0.72, 0], [0.38, 0.5], [0.72, 1], [0.48, 1], [0.22, 0.62], [0.22, 1], [0, 1]],
  L: [[0, 0], [0.7, 0], [0.7, 0.22], [0.24, 0.22], [0.24, 1], [0, 1]],
  M: [[0, 0], [0.2, 0], [0.2, 0.62], [0.36, 0.32], [0.52, 0.62], [0.52, 0], [0.72, 0], [0.72, 1], [0.52, 1], [0.36, 0.68], [0.2, 1], [0, 1]],
  N: [[0, 0], [0.2, 0], [0.2, 0.62], [0.52, 0], [0.72, 0], [0.72, 1], [0.52, 1], [0.52, 0.38], [0.2, 1], [0, 1]],
  O: [[0.16, 0], [0.56, 0], [0.72, 0.2], [0.72, 0.8], [0.56, 1], [0.16, 1], [0, 0.8], [0, 0.2]],
  P: [[0, 0], [0.24, 0], [0.24, 0.42], [0.62, 0.42], [0.72, 0.56], [0.72, 0.86], [0.62, 1], [0, 1]],
  Q: [[0.16, 0], [0.52, 0], [0.68, -0.08], [0.74, 0.08], [0.72, 0.8], [0.56, 1], [0.16, 1], [0, 0.8], [0, 0.2]],
  R: [[0, 0], [0.24, 0], [0.24, 0.4], [0.48, 0], [0.72, 0], [0.48, 0.42], [0.7, 0.56], [0.7, 0.86], [0.58, 1], [0, 1]],
  S: [[0, 0], [0.7, 0], [0.7, 0.56], [0.24, 0.56], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1], [0, 0.4], [0.46, 0.4], [0.46, 0.2], [0, 0.2]],
  T: [[0.24, 0], [0.48, 0], [0.48, 0.78], [0.72, 0.78], [0.72, 1], [0, 1], [0, 0.78], [0.24, 0.78]],
  U: [[0, 0], [0.72, 0], [0.72, 1], [0.5, 1], [0.5, 0.22], [0.22, 0.22], [0.22, 1], [0, 1]],
  V: [[0.24, 0], [0.48, 0], [0.72, 1], [0.5, 1], [0.36, 0.36], [0.22, 1], [0, 1]],
  W: [[0, 0], [0.22, 0], [0.36, 0.36], [0.5, 0], [0.72, 0], [0.72, 1], [0.54, 1], [0.54, 0.38], [0.36, 0.7], [0.18, 0.38], [0.18, 1], [0, 1]],
  X: [[0, 0], [0.22, 0], [0.36, 0.32], [0.5, 0], [0.72, 0], [0.48, 0.5], [0.72, 1], [0.5, 1], [0.36, 0.68], [0.22, 1], [0, 1], [0.24, 0.5]],
  Y: [[0.24, 0], [0.48, 0], [0.48, 0.44], [0.72, 1], [0.5, 1], [0.36, 0.64], [0.22, 1], [0, 1], [0.24, 0.44]],
  Z: [[0, 0], [0.72, 0], [0.72, 0.2], [0.3, 0.2], [0.72, 0.8], [0.72, 1], [0, 1], [0, 0.8], [0.42, 0.8], [0, 0.2]],
  '0': [[0.14, 0], [0.58, 0], [0.7, 0.18], [0.7, 0.82], [0.58, 1], [0.14, 1], [0.02, 0.82], [0.02, 0.18]],
  '1': [[0.16, 0], [0.58, 0], [0.58, 0.2], [0.46, 0.2], [0.46, 1], [0.18, 1], [0.18, 0.8], [0.26, 0.8], [0.26, 0.2], [0.16, 0.2]],
  '2': [[0, 0], [0.7, 0], [0.7, 0.2], [0.26, 0.2], [0.7, 0.56], [0.7, 1], [0, 1], [0, 0.78], [0.46, 0.78], [0.46, 0.58], [0, 0.22]],
  '3': [[0, 0], [0.7, 0], [0.7, 1], [0, 1], [0, 0.8], [0.46, 0.8], [0.46, 0.58], [0.14, 0.58], [0.14, 0.42], [0.46, 0.42], [0.46, 0.2], [0, 0.2]],
  '4': [[0.44, 0], [0.66, 0], [0.66, 0.3], [0.72, 0.3], [0.72, 0.5], [0.66, 0.5], [0.66, 1], [0.44, 1], [0.44, 0.5], [0.22, 0.5], [0.22, 1], [0, 1], [0, 0.3], [0.44, 0.3]],
  '5': [[0, 0], [0.7, 0], [0.7, 0.58], [0.24, 0.58], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1], [0, 0.4], [0.46, 0.4], [0.46, 0.2], [0, 0.2]],
  '6': [[0, 0], [0.7, 0], [0.7, 0.56], [0.24, 0.56], [0.24, 0.8], [0.7, 0.8], [0.7, 1], [0, 1]],
  '7': [[0.24, 0], [0.48, 0], [0.7, 0.8], [0.7, 1], [0, 1], [0, 0.78], [0.46, 0.78]],
  '8': [[0.08, 0], [0.64, 0], [0.72, 0.25], [0.58, 0.5], [0.72, 0.75], [0.64, 1], [0.08, 1], [0, 0.75], [0.14, 0.5], [0, 0.25]],
  '9': [[0, 0], [0.7, 0], [0.7, 1], [0, 1], [0, 0.44], [0.46, 0.44], [0.46, 0.2], [0, 0.2]],
  '-': [[0.1, 0.4], [0.62, 0.4], [0.62, 0.6], [0.1, 0.6]],
  '_': [[0, 0], [0.72, 0], [0.72, 0.18], [0, 0.18]],
  '.': [[0.24, 0], [0.48, 0], [0.48, 0.22], [0.24, 0.22]],
});

const FALLBACK_GLYPH: readonly (readonly [number, number])[] = Object.freeze([
  [0.06, 0],
  [0.66, 0],
  [0.66, 1],
  [0.06, 1],
]);

export function buildTextGlyphContours(
  text: string,
  heightMM: number,
): readonly (readonly (readonly [number, number])[])[] {
  const normalized = text.trim().toUpperCase();
  if (!normalized) return [];
  const h = clampFinite(heightMM, VCARVE_BOUNDS.heightMM.min, VCARVE_BOUNDS.heightMM.max, VCARVE_DEFAULTS.heightMM);
  const advance = h * 0.9;
  const contours: (readonly [number, number])[][] = [];
  let cursorX = 0;

  for (const ch of normalized) {
    if (ch === ' ') {
      cursorX += h * 0.55;
      continue;
    }
    const tpl = GLYPH_POLYGONS[ch] ?? FALLBACK_GLYPH;
    const ring: [number, number][] = tpl.map(([u, v]) => [
      +(cursorX + u * h).toFixed(4),
      +(v * h).toFixed(4),
    ]);
    contours.push(ring);
    cursorX += advance;
  }
  return contours;
}

export function runVCarveTextWorkflow(
  input: Partial<VCarveParams> = {},
): VCarveWorkflowResult {
  const params = clampVCarveParams(input);
  const contours2D = buildTextGlyphContours(params.text, params.heightMM);
  if (contours2D.length === 0) {
    return {
      valid: false,
      disabledReason: 'emptyText',
      params,
      contours2D: [],
      medialSpine: [],
      sharpCornerCount: 0,
      maxCarveDepthMM: 0,
      removedVolumeMM3: 0,
      componentCount: 0,
      cubicCurveCount: 0,
      strictValid: false,
      outputMesh: null,
      error: null,
    };
  }

  try {
    if (params.mode === 'vcarve') {
      const mergedPositions: number[] = [];
      const mergedIndices: number[] = [];
      const allSpine: VCarveMedialNode[] = [];
      let sharpCornerCount = 0;
      let maxCarveDepthMM = 0;
      let removedVolumeMM3 = 0;
      let allValid = true;

      for (let i = 0; i < contours2D.length; i++) {
        const ring = contours2D[i];
        const res: MedialAxisVCarveResult = buildMedialAxisVCarve({
          id: `vcarve_g${i}`,
          contours: [ring],
          vBitAngleDeg: params.vBitAngleDeg,
          maxDepthMM: params.maxDepthMM,
          targetSurface: { kind: 'planar', zOffsetMM: params.zOffsetMM },
        });
        const vertexOffset = mergedPositions.length / 3;
        for (let k = 0; k < res.troughMesh.positions.length; k++) {
          mergedPositions.push(res.troughMesh.positions[k]);
        }
        for (let k = 0; k < res.troughMesh.indices.length; k++) {
          mergedIndices.push(res.troughMesh.indices[k] + vertexOffset);
        }
        for (const node of res.medialSpine) allSpine.push(node);
        sharpCornerCount += res.sharpCornerCount;
        maxCarveDepthMM = Math.max(maxCarveDepthMM, res.maxCarveDepthMM);
        removedVolumeMM3 += res.removedVolumeEstimateMM3;
        if (!res.valid) allValid = false;
      }

      const outputMesh: MeshPayload = {
        positions: mergedPositions,
        indices: mergedIndices,
        triangleCount: Math.floor(mergedIndices.length / 3),
      };

      return {
        valid: outputMesh.triangleCount > 0,
        disabledReason: null,
        params,
        contours2D,
        medialSpine: allSpine,
        sharpCornerCount,
        maxCarveDepthMM,
        removedVolumeMM3,
        componentCount: contours2D.length,
        cubicCurveCount: 0,
        strictValid: allValid,
        outputMesh,
        error: outputMesh.triangleCount > 0 ? null : 'empty-mesh',
      };
    }

    // Mode: 'extrude' — explodeTextContours + extrudeExplodedText
    const allComponents: ExplodedTextComponent[] = [];
    let cubicCurveCount = 0;
    for (const ring of contours2D) {
      const pts: ExplodeTextPoint[] = ring.map(([x, y]) => ({ x, y, onCurve: true }));
      const exploded = explodeTextContours([pts], { scale: 1 });
      for (const comp of exploded.components) allComponents.push(comp);
      cubicCurveCount += exploded.cubicCurves.length;
    }

    const extruded = extrudeExplodedText(allComponents, {
      id: 'vcarve_extruded_text',
      height: params.maxDepthMM,
      from: params.zOffsetMM,
    });
    const outputMesh = brepToMeshPayload(extruded.brep);

    return {
      valid: outputMesh.triangleCount > 0,
      disabledReason: null,
      params,
      contours2D,
      medialSpine: [],
      sharpCornerCount: 0,
      maxCarveDepthMM: params.maxDepthMM,
      removedVolumeMM3: 0,
      componentCount: allComponents.length,
      cubicCurveCount,
      strictValid: extruded.check.valid,
      outputMesh,
      error: outputMesh.triangleCount > 0 ? null : 'empty-mesh',
    };
  } catch (err) {
    return {
      valid: false,
      disabledReason: null,
      params,
      contours2D,
      medialSpine: [],
      sharpCornerCount: 0,
      maxCarveDepthMM: 0,
      removedVolumeMM3: 0,
      componentCount: 0,
      cubicCurveCount: 0,
      strictValid: false,
      outputMesh: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function appendMeshPayloadToDoc(
  doc: StudioDoc,
  mesh: MeshPayload,
  name: string,
): StudioDoc {
  return withNode(doc, {
    kind: 'mesh',
    name: name.trim() || 'Plugin Mesh',
    unit: 'mm',
    positions: [...mesh.positions],
    indices: [...mesh.indices],
    representation: 'facets',
  });
}

/** Strips redundant leading `Mesh` prefixes (e.g. `"Mesh Mesh Box Mesh 1"` → `"Box Mesh 1"`). */
export function stripDuplicateMeshPrefix(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Body';
  const stripped = trimmed.replace(/^(?:mesh\s+)+/i, '').trim();
  return stripped || trimmed;
}

/** Appends a reconstructed exact B-Rep solid as a first-class `base-feature` node (#1781). */
export function appendBrepSolidToDoc(
  doc: StudioDoc,
  brep: Brep,
  name: string,
): StudioDoc {
  return withNode(doc, {
    kind: 'base-feature',
    name: stripDuplicateMeshPrefix(name) || 'B-Rep Solid',
    brep,
    units: 'mm',
  });
}

export interface ConvergentRangeIssue {
  readonly field: 'distanceToleranceMM' | 'normalAngleDeg' | 'featureRadiusMM' | 'featureDepthOrHeightMM' | 'cutOffsetZMM';
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly clamped: number;
}

/** Detects out-of-range convergent parameters for the active operation before clamping (#1781). */
export function findConvergentOutOfRangeIssues(input: ConvergentParams): readonly ConvergentRangeIssue[] {
  const issues: ConvergentRangeIssue[] = [];
  const check = (
    field: ConvergentRangeIssue['field'],
    value: number,
    bounds: { readonly min: number; readonly max: number },
  ) => {
    if (!Number.isFinite(value) || value < bounds.min || value > bounds.max) {
      const clamped = !Number.isFinite(value)
        ? bounds.min
        : Math.min(bounds.max, Math.max(bounds.min, value));
      issues.push({ field, value, min: bounds.min, max: bounds.max, clamped });
    }
  };
  if (input.op === 'mesh-to-brep') {
    check('distanceToleranceMM', input.distanceToleranceMM, CONVERGENT_BOUNDS.distanceToleranceMM);
    check('normalAngleDeg', input.normalAngleDeg, CONVERGENT_BOUNDS.normalAngleDeg);
  } else if (input.op === 'cylindrical-hole' || input.op === 'mounting-boss') {
    check('featureRadiusMM', input.featureRadiusMM, CONVERGENT_BOUNDS.featureRadiusMM);
    check('featureDepthOrHeightMM', input.featureDepthOrHeightMM, CONVERGENT_BOUNDS.featureDepthOrHeightMM);
  } else if (input.op === 'datum-plane-cut') {
    check('cutOffsetZMM', input.cutOffsetZMM, CONVERGENT_BOUNDS.cutOffsetZMM);
  }
  return issues;
}

/** Heuristic + tag detector for inserted mold cavity/core tooling mesh nodes (#1779). */
export interface MoldSplitValidationIssues {
  readonly minDraft?: 'invalid' | 'range';
  readonly padding?: 'invalid' | 'range';
  readonly partingOffset?: 'invalid' | 'range' | 'outsidePart';
  readonly computedPartingZ?: number;
}

/**
 * Validates raw string draft values for Mold Split WITHOUT silently clamping behind the
 * user's back so out-of-range inputs (e.g. `padding=999/0`, `partingOffset=±999`) show clear
 * errors and block the false `"Core & Cavity Valid"` badge (#1975, #1966).
 */
export function validateMoldSplitDraftInputs(
  raw: { readonly minDraft: string; readonly padding: string; readonly partingOffset: string },
  opts?: { readonly basePartingZ?: number | null; readonly pullRangeMM?: readonly [number, number] | null },
): { readonly issues: MoldSplitValidationIssues; readonly parsed: MoldSplitParams | null; readonly hasError: boolean } {
  const issues: {
    minDraft?: 'invalid' | 'range';
    padding?: 'invalid' | 'range';
    partingOffset?: 'invalid' | 'range' | 'outsidePart';
    computedPartingZ?: number;
  } = {};
  const parseStrict = (text: string): number | null => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };
  const d = parseStrict(raw.minDraft);
  if (d === null) issues.minDraft = 'invalid';
  else if (d < MOLD_SPLIT_BOUNDS.minDraftAngleDeg.min || d > MOLD_SPLIT_BOUNDS.minDraftAngleDeg.max) issues.minDraft = 'range';

  const pad = parseStrict(raw.padding);
  if (pad === null) issues.padding = 'invalid';
  else if (pad < MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.min || pad > MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.max) issues.padding = 'range';

  const off = parseStrict(raw.partingOffset);
  if (off === null) issues.partingOffset = 'invalid';
  else if (off < MOLD_SPLIT_BOUNDS.partingOffsetMM.min || off > MOLD_SPLIT_BOUNDS.partingOffsetMM.max) issues.partingOffset = 'range';
  else if (opts?.basePartingZ != null && opts.pullRangeMM) {
    const requestedZ = opts.basePartingZ + off;
    if (requestedZ < opts.pullRangeMM[0] - 1e-6 || requestedZ > opts.pullRangeMM[1] + 1e-6) {
      issues.partingOffset = 'outsidePart';
      issues.computedPartingZ = requestedZ;
    }
  }

  const hasError = Boolean(issues.minDraft || issues.padding || issues.partingOffset);
  const parsed: MoldSplitParams | null =
    !hasError && d !== null && pad !== null && off !== null
      ? {
          pullAxis: MOLD_SPLIT_DEFAULTS.pullAxis,
          partingMode: MOLD_SPLIT_DEFAULTS.partingMode,
          minDraftAngleDeg: d,
          moldBlockPaddingMM: pad,
          partingOffsetMM: off,
        }
      : null;
  return { issues, parsed, hasError };
}

export function isMoldToolingBodyName(name: string | null | undefined): boolean {
  if (!name) return false;
  return /\s·\s*(?:캐비티|코어|Cavity|Core)(?:\s*\d+)?$/i.test(name.trim())
    || /\s+(?:Cavity|Core)(?:\s*\d+)?$/i.test(name.trim());
}

export function isMoldToolingNode(node: StudioDoc['nodes'][number]): boolean {
  if (node.kind !== 'mesh') return false;
  const name = (node.name ?? '').trim();
  if (!name) return false;
  return /\s·\s*(?:캐비티|코어|Cavity|Core)(?:\s*\d+)?$/i.test(name)
    || /\s+(?:Cavity|Core)(?:\s*\d+)?$/i.test(name);
}

/**
 * Returns a shallow copy of `doc` with inserted mold cavity/core tooling mesh nodes suppressed
 * so `제조 → 금형` parting line & halves analysis only evaluates the target part solid (#1779).
 */
export function excludeMoldToolingNodes(doc: StudioDoc): StudioDoc {
  if (!doc.nodes.some(isMoldToolingNode)) return doc;
  return {
    ...doc,
    nodes: doc.nodes.map((node) => (isMoldToolingNode(node) ? { ...node, suppressed: true } : node)),
  };
}

/** Deterministic geometry signature of a body's bounding box & volume for mold staleness detection (#1779). */
export function computeMoldSourceSignature(body: BodyResult | null | undefined): string | null {
  if (!body) return null;
  const { min, max } = body.mesh.bounds;
  const vol = typeof body.volume === 'number' && Number.isFinite(body.volume) ? body.volume.toFixed(2) : 'na';
  return `${body.key}|${min.map((v) => v.toFixed(3)).join(',')}|${max.map((v) => v.toFixed(3)).join(',')}|${vol}`;
}

export function appendMoldToolingToDoc(
  doc: StudioDoc,
  cavityMesh: MeshPayload,
  coreMesh: MeshPayload,
  baseName: string,
  labels?: { readonly cavity?: string; readonly core?: string },
): StudioDoc {
  const prefix = baseName.trim() || 'Mold';
  const cavityName = labels?.cavity?.trim() ? `${prefix} · ${labels.cavity.trim()}` : `${prefix} Cavity`;
  const coreName = labels?.core?.trim() ? `${prefix} · ${labels.core.trim()}` : `${prefix} Core`;
  // Replace existing cavity/core nodes for the same source body in place instead of stacking duplicates (#1779).
  let replacedCavity = false;
  let replacedCore = false;
  const nextNodes = doc.nodes.map((node) => {
    if (node.kind === 'mesh' && node.name === cavityName && !replacedCavity) {
      replacedCavity = true;
      return {
        ...node,
        suppressed: undefined,
        positions: [...cavityMesh.positions],
        indices: [...cavityMesh.indices],
      };
    }
    if (node.kind === 'mesh' && node.name === coreName && !replacedCore) {
      replacedCore = true;
      return {
        ...node,
        suppressed: undefined,
        positions: [...coreMesh.positions],
        indices: [...coreMesh.indices],
      };
    }
    return node;
  });
  let nextDoc: StudioDoc = replacedCavity || replacedCore ? { ...doc, nodes: nextNodes } : doc;
  if (!replacedCavity) {
    nextDoc = appendMeshPayloadToDoc(nextDoc, cavityMesh, cavityName);
  }
  if (!replacedCore) {
    nextDoc = appendMeshPayloadToDoc(nextDoc, coreMesh, coreName);
  }
  return nextDoc;
}
