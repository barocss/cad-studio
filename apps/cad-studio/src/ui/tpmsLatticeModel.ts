import {
  analyzeAmPrintability,
  build3mfPackageFiles,
  generateTpmsLatticeMesh,
  type AmPrintabilityOptions,
  type AmPrintabilityReport,
  type ThreeMfPackageFiles,
  type TpmsKind,
  type TpmsLatticeResult,
  type TpmsSolidMode,
} from '@barocss/plugin-lattice-3mf';
import {
  withNode,
  writeZip,
  type StudioDoc,
  type ZipEntry,
} from '@barocss/cad-model/doc';

export type TpmsBoundsTuple = readonly [number, number, number, number, number, number];

export interface BodyMeshBoundsLike {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface TpmsLatticeParams {
  readonly kind: TpmsKind;
  readonly mode: TpmsSolidMode;
  readonly cellSizeMM: number;
  readonly isoThreshold: number;
  readonly resolution: number;
  readonly maxOverhangDeg: number;
  readonly fallbackBoxMM: readonly [number, number, number];
}

export type TpmsPrintabilitySeverity = 'pass' | 'warn' | 'fail';

export type TpmsPrintabilityGuidanceKey =
  | 'pass'
  | 'overhangWarn'
  | 'multiComponentWarn'
  | 'fail';

export interface TpmsPrintabilityDiagnosis {
  readonly severity: TpmsPrintabilitySeverity;
  readonly overhangPct: number;
  readonly hasMultipleComponents: boolean;
  readonly guidanceKeys: readonly TpmsPrintabilityGuidanceKey[];
}

export interface ThreeMfPackageSummary {
  readonly entryCount: number;
  readonly entryNames: readonly string[];
  readonly totalXmlBytes: number;
}

export interface TpmsLatticeWorkflowResult {
  readonly valid: boolean;
  readonly params: TpmsLatticeParams;
  readonly bounds: TpmsBoundsTuple;
  readonly usedSelectedBody: boolean;
  readonly lattice: TpmsLatticeResult | null;
  readonly printability: AmPrintabilityReport | null;
  readonly diagnosis: TpmsPrintabilityDiagnosis | null;
  readonly threeMfPackage: ThreeMfPackageFiles | null;
  readonly packageSummary: ThreeMfPackageSummary | null;
  readonly error: string | null;
}

export const TPMS_KINDS: readonly TpmsKind[] = Object.freeze([
  'gyroid',
  'schwarz-p',
  'schwarz-d',
  'lidinoid',
]);

export const TPMS_SOLID_MODES: readonly TpmsSolidMode[] = Object.freeze([
  'sheet',
  'network',
]);

export const TPMS_LATTICE_BOUNDS = Object.freeze({
  cellSizeMM: { min: 2, max: 200 },
  isoThreshold: { min: 0.05, max: 0.95 },
  resolution: { min: 6, max: 28 },
  maxOverhangDeg: { min: 15, max: 75 },
  boxDimMM: { min: 4, max: 500 },
});

export const TPMS_LATTICE_DEFAULTS: TpmsLatticeParams = Object.freeze({
  kind: 'gyroid',
  mode: 'sheet',
  cellSizeMM: 10,
  isoThreshold: 0.5,
  resolution: 12,
  maxOverhangDeg: 45,
  fallbackBoxMM: Object.freeze([20, 20, 20] as const),
});

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export type TpmsValidationField =
  | 'cellSizeMM'
  | 'isoThreshold'
  | 'resolution'
  | 'maxOverhangDeg'
  | 'fallbackBoxMM';

export interface TpmsValidationIssue {
  readonly field: TpmsValidationField;
  readonly value: number;
  readonly min: number;
  readonly max: number;
}

/**
 * Validates raw TPMS lattice inputs against `TPMS_LATTICE_BOUNDS` before generation
 * so out-of-range values (e.g. cellSize = 0.1 mm or isoThreshold = 0) are explicitly
 * blocked instead of silently producing degenerate meshes (#1416).
 */
export function validateTpmsLatticeParams(
  input: TpmsLatticeParams,
  options: { readonly checkFallbackBox?: boolean } = {},
): readonly TpmsValidationIssue[] {
  const issues: TpmsValidationIssue[] = [];
  const checkRange = (field: TpmsValidationField, value: number, bounds: { readonly min: number; readonly max: number }) => {
    if (!Number.isFinite(value) || value < bounds.min - 1e-9 || value > bounds.max + 1e-9) {
      issues.push({ field, value, min: bounds.min, max: bounds.max });
    }
  };
  checkRange('cellSizeMM', input.cellSizeMM, TPMS_LATTICE_BOUNDS.cellSizeMM);
  checkRange('isoThreshold', input.isoThreshold, TPMS_LATTICE_BOUNDS.isoThreshold);
  checkRange('resolution', input.resolution, TPMS_LATTICE_BOUNDS.resolution);
  checkRange('maxOverhangDeg', input.maxOverhangDeg, TPMS_LATTICE_BOUNDS.maxOverhangDeg);
  if (options.checkFallbackBox) {
    for (const dim of input.fallbackBoxMM) {
      if (!Number.isFinite(dim) || dim < TPMS_LATTICE_BOUNDS.boxDimMM.min - 1e-9 || dim > TPMS_LATTICE_BOUNDS.boxDimMM.max + 1e-9) {
        issues.push({
          field: 'fallbackBoxMM',
          value: dim,
          min: TPMS_LATTICE_BOUNDS.boxDimMM.min,
          max: TPMS_LATTICE_BOUNDS.boxDimMM.max,
        });
        break;
      }
    }
  }
  return issues;
}

export function clampTpmsLatticeParams(
  input: Partial<TpmsLatticeParams> = {},
): TpmsLatticeParams {
  const kind: TpmsKind =
    input.kind && TPMS_KINDS.includes(input.kind)
      ? input.kind
      : TPMS_LATTICE_DEFAULTS.kind;
  const mode: TpmsSolidMode =
    input.mode && TPMS_SOLID_MODES.includes(input.mode)
      ? input.mode
      : TPMS_LATTICE_DEFAULTS.mode;

  const cellSizeMM = clampFinite(
    input.cellSizeMM ?? TPMS_LATTICE_DEFAULTS.cellSizeMM,
    TPMS_LATTICE_BOUNDS.cellSizeMM.min,
    TPMS_LATTICE_BOUNDS.cellSizeMM.max,
    TPMS_LATTICE_DEFAULTS.cellSizeMM,
  );
  const isoThreshold = clampFinite(
    input.isoThreshold ?? TPMS_LATTICE_DEFAULTS.isoThreshold,
    TPMS_LATTICE_BOUNDS.isoThreshold.min,
    TPMS_LATTICE_BOUNDS.isoThreshold.max,
    TPMS_LATTICE_DEFAULTS.isoThreshold,
  );
  const resolution = Math.round(
    clampFinite(
      input.resolution ?? TPMS_LATTICE_DEFAULTS.resolution,
      TPMS_LATTICE_BOUNDS.resolution.min,
      TPMS_LATTICE_BOUNDS.resolution.max,
      TPMS_LATTICE_DEFAULTS.resolution,
    ),
  );
  const maxOverhangDeg = clampFinite(
    input.maxOverhangDeg ?? TPMS_LATTICE_DEFAULTS.maxOverhangDeg,
    TPMS_LATTICE_BOUNDS.maxOverhangDeg.min,
    TPMS_LATTICE_BOUNDS.maxOverhangDeg.max,
    TPMS_LATTICE_DEFAULTS.maxOverhangDeg,
  );

  const rawBox = input.fallbackBoxMM ?? TPMS_LATTICE_DEFAULTS.fallbackBoxMM;
  const fallbackBoxMM: readonly [number, number, number] = [
    clampFinite(rawBox[0], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20),
    clampFinite(rawBox[1], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20),
    clampFinite(rawBox[2], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20),
  ];

  return {
    kind,
    mode,
    cellSizeMM,
    isoThreshold,
    resolution,
    maxOverhangDeg,
    fallbackBoxMM,
  };
}

export function resolveTpmsBoundsFromBody(
  bodyBounds: BodyMeshBoundsLike | null | undefined,
  fallbackBoxMM: readonly [number, number, number] = TPMS_LATTICE_DEFAULTS.fallbackBoxMM,
): { readonly bounds: TpmsBoundsTuple; readonly usedSelectedBody: boolean } {
  if (bodyBounds) {
    const [minX, minY, minZ] = bodyBounds.min;
    const [maxX, maxY, maxZ] = bodyBounds.max;
    const allFinite = [minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite);
    if (allFinite && maxX - minX > 1e-3 && maxY - minY > 1e-3 && maxZ - minZ > 1e-3) {
      return {
        bounds: [minX, minY, minZ, maxX, maxY, maxZ],
        usedSelectedBody: true,
      };
    }
  }
  const dx = clampFinite(fallbackBoxMM[0], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20);
  const dy = clampFinite(fallbackBoxMM[1], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20);
  const dz = clampFinite(fallbackBoxMM[2], TPMS_LATTICE_BOUNDS.boxDimMM.min, TPMS_LATTICE_BOUNDS.boxDimMM.max, 20);
  return {
    bounds: [0, 0, 0, dx, dy, dz],
    usedSelectedBody: false,
  };
}

export function classifyPrintabilityReport(
  report: AmPrintabilityReport,
): TpmsPrintabilityDiagnosis {
  const overhangPct = Number.isFinite(report.overhangFraction)
    ? Math.max(0, Math.min(100, report.overhangFraction * 100))
    : 0;
  const hasMultipleComponents = report.connectivity === 'multiple-indexed-components';
  const isEmpty = report.triangleCount === 0 || report.connectivity === 'empty';

  if (isEmpty || report.printabilityScore < 50 || overhangPct >= 45) {
    return {
      severity: 'fail',
      overhangPct,
      hasMultipleComponents,
      guidanceKeys: ['fail'],
    };
  }

  const guidanceKeys: TpmsPrintabilityGuidanceKey[] = [];
  if (overhangPct >= 15 || report.printabilityScore < 80) {
    guidanceKeys.push('overhangWarn');
  }
  if (hasMultipleComponents) {
    guidanceKeys.push('multiComponentWarn');
  }

  if (guidanceKeys.length > 0) {
    return {
      severity: 'warn',
      overhangPct,
      hasMultipleComponents,
      guidanceKeys,
    };
  }

  return {
    severity: 'pass',
    overhangPct,
    hasMultipleComponents: false,
    guidanceKeys: ['pass'],
  };
}

export function summarizeThreeMfPackage(
  pkg: ThreeMfPackageFiles,
): ThreeMfPackageSummary {
  const encoder = new TextEncoder();
  const entryNames = Object.keys(pkg.files).sort();
  let totalXmlBytes = 0;
  for (const name of entryNames) {
    totalXmlBytes += encoder.encode(pkg.files[name] ?? '').byteLength;
  }
  return {
    entryCount: entryNames.length,
    entryNames,
    totalXmlBytes,
  };
}

export function formatByteSizeCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function runTpmsLatticeWorkflow(
  input: Partial<TpmsLatticeParams> = {},
  options: {
    readonly bodyBounds?: BodyMeshBoundsLike | null;
    readonly partTitle?: string;
  } = {},
): TpmsLatticeWorkflowResult {
  const params = clampTpmsLatticeParams(input);
  const { bounds, usedSelectedBody } = resolveTpmsBoundsFromBody(
    options.bodyBounds,
    params.fallbackBoxMM,
  );

  try {
    const lattice = generateTpmsLatticeMesh({
      kind: params.kind,
      mode: params.mode,
      bounds,
      cellSizeMM: params.cellSizeMM,
      isoThreshold: params.isoThreshold,
      resolution: [params.resolution, params.resolution, params.resolution],
    });

    if (lattice.triangleCount <= 0 || lattice.indices.length < 3) {
      return {
        valid: false,
        params,
        bounds,
        usedSelectedBody,
        lattice,
        printability: null,
        diagnosis: null,
        threeMfPackage: null,
        packageSummary: null,
        error: 'empty-mesh',
      };
    }

    const amOptions: AmPrintabilityOptions = {
      buildDirection: [0, 0, 1],
      maxOverhangDeg: params.maxOverhangDeg,
      bedToleranceMM: 0.2,
    };
    const printability = analyzeAmPrintability(lattice, amOptions);
    const diagnosis = classifyPrintabilityReport(printability);

    const objectName = options.partTitle?.trim() || `TPMS-${params.kind}`;
    const threeMfPackage = build3mfPackageFiles(
      [
        {
          id: 1,
          name: objectName,
          mesh: lattice,
        },
      ],
      {
        title: objectName,
        application: 'BaroCSS CAD Studio',
        unit: 'millimeter',
      },
    );
    const packageSummary = summarizeThreeMfPackage(threeMfPackage);

    return {
      valid: true,
      params,
      bounds,
      usedSelectedBody,
      lattice,
      printability,
      diagnosis,
      threeMfPackage,
      packageSummary,
      error: null,
    };
  } catch (err) {
    return {
      valid: false,
      params,
      bounds,
      usedSelectedBody,
      lattice: null,
      printability: null,
      diagnosis: null,
      threeMfPackage: null,
      packageSummary: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function buildThreeMfZipArchive(
  pkg: ThreeMfPackageFiles,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = Object.keys(pkg.files)
    .sort()
    .map(name => ({
      name,
      data: encoder.encode(pkg.files[name] ?? ''),
    }));
  return writeZip(entries, new Date(0));
}

export interface SingleBodyTpmsResolution {
  readonly lattice: TpmsLatticeResult;
  readonly adjustedThreshold: number | null;
  readonly switchedToNetwork: boolean;
  readonly originalComponents: number;
}

const SINGLE_BODY_THRESHOLD_CANDIDATES = [0.45, 0.5, 0.55, 0.65, 0.8, 0.9] as const;

/**
 * Splits a triangle mesh by edge-adjacent (or shared-vertex) connected components and returns
 * the component count along with a helper to extract the largest unified component so adding
 * a TPMS lattice to a Studio doc can NEVER explode into 17 separate fragmented bodies (#1997, #2004).
 */
function analyzeTriangleMeshComponents(
  positions: Float32Array,
  indices: Uint32Array,
): { readonly count: number; readonly largestIndices: Uint32Array } {
  const triCount = Math.floor(indices.length / 3);
  if (triCount <= 1) return { count: triCount, largestIndices: indices };
  const parent = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) parent[t] = t;
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[x] !== r) {
      const next = parent[x]!;
      parent[x] = r;
      x = next;
    }
    return r;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  // Group triangles sharing an undirected mesh edge (matches B-Rep shell splitting semantics).
  const edgeToTri = new Map<string, number>();
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3]!;
    const i1 = indices[t * 3 + 1]!;
    const i2 = indices[t * 3 + 2]!;
    const edges: readonly [number, number][] = [
      i0 < i1 ? [i0, i1] : [i1, i0],
      i1 < i2 ? [i1, i2] : [i2, i1],
      i2 < i0 ? [i2, i0] : [i0, i2],
    ];
    for (const [a, b] of edges) {
      const key = `${a}:${b}`;
      const prev = edgeToTri.get(key);
      if (prev === undefined) {
        edgeToTri.set(key, t);
      } else {
        unite(prev, t);
      }
    }
  }
  const counts = new Map<number, number>();
  let bestRoot = -1;
  let bestCount = 0;
  for (let t = 0; t < triCount; t++) {
    const r = find(t);
    const nextCount = (counts.get(r) ?? 0) + 1;
    counts.set(r, nextCount);
    if (nextCount > bestCount) {
      bestCount = nextCount;
      bestRoot = r;
    }
  }
  if (counts.size <= 1) return { count: counts.size, largestIndices: indices };
  const out = new Uint32Array(bestCount * 3);
  let k = 0;
  for (let t = 0; t < triCount; t++) {
    if (find(t) !== bestRoot) continue;
    out[k++] = indices[t * 3]!;
    out[k++] = indices[t * 3 + 1]!;
    out[k++] = indices[t * 3 + 2]!;
  }
  return { count: counts.size, largestIndices: out };
}

function keepLargestComponentLattice(lattice: TpmsLatticeResult): TpmsLatticeResult {
  const { count, largestIndices } = analyzeTriangleMeshComponents(lattice.positions, lattice.indices);
  if (count <= 1) return lattice;
  const remap = new Map<number, number>();
  const compactPos: number[] = [];
  const compactIdx = new Uint32Array(largestIndices.length);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < largestIndices.length; i++) {
    const origV = largestIndices[i]!;
    let mapped = remap.get(origV);
    if (mapped === undefined) {
      mapped = compactPos.length / 3;
      remap.set(origV, mapped);
      const x = lattice.positions[origV * 3]!;
      const y = lattice.positions[origV * 3 + 1]!;
      const z = lattice.positions[origV * 3 + 2]!;
      compactPos.push(x, y, z);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    compactIdx[i] = mapped;
  }
  const positions = new Float32Array(compactPos);
  let surfaceAreaMM2 = 0;
  let signedVol6 = 0;
  for (let t = 0; t < compactIdx.length; t += 3) {
    const i0 = compactIdx[t]! * 3;
    const i1 = compactIdx[t + 1]! * 3;
    const i2 = compactIdx[t + 2]! * 3;
    const x0 = positions[i0]!, y0 = positions[i0 + 1]!, z0 = positions[i0 + 2]!;
    const x1 = positions[i1]!, y1 = positions[i1 + 1]!, z1 = positions[i1 + 2]!;
    const x2 = positions[i2]!, y2 = positions[i2 + 1]!, z2 = positions[i2 + 2]!;
    const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
    const bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
    surfaceAreaMM2 += 0.5 * Math.hypot(
      ay * bz - az * by,
      az * bx - ax * bz,
      ax * by - ay * bx,
    );
    signedVol6 +=
      x0 * (y1 * z2 - z1 * y2)
      + y0 * (z1 * x2 - x1 * z2)
      + z0 * (x1 * y2 - y1 * x2);
  }
  const bounds: [number, number, number, number, number, number] = Number.isFinite(minX)
    ? [minX, minY, minZ, maxX, maxY, maxZ]
    : [0, 0, 0, 0, 0, 0];
  const boxVol = Math.max(0, bounds[3] - bounds[0]) * Math.max(0, bounds[4] - bounds[1]) * Math.max(0, bounds[5] - bounds[2]);
  const meshVol = Math.abs(signedVol6) / 6;
  const estimatedVolumeFraction = boxVol > 1e-12
    ? Math.min(1, Math.max(0, +(meshVol / boxVol).toFixed(4)))
    : 0;
  return {
    ...lattice,
    positions,
    indices: compactIdx,
    vertexCount: compactPos.length / 3,
    triangleCount: compactIdx.length / 3,
    bounds,
    surfaceAreaMM2,
    estimatedVolumeFraction,
  };
}

/**
 * Ensures adding a TPMS lattice to a Studio document always yields one unified connected
 * mesh body instead of exploding into dozens of disconnected islands (e.g. 17 or 105 pinched
 * gyroid sheet bubbles, #1997, #2004).
 */
export function resolveSingleBodyTpmsLattice(
  params: TpmsLatticeParams,
  bounds: TpmsBoundsTuple,
  currentLattice: TpmsLatticeResult,
  currentPrintability: AmPrintabilityReport | null,
): SingleBodyTpmsResolution {
  const edgeComponents = analyzeTriangleMeshComponents(currentLattice.positions, currentLattice.indices).count;
  const originalComponents = Math.max(currentPrintability?.indexedComponentCount ?? 1, edgeComponents);
  if (originalComponents <= 1) {
    return {
      lattice: currentLattice,
      adjustedThreshold: null,
      switchedToNetwork: false,
      originalComponents,
    };
  }
  const amOptions: AmPrintabilityOptions = {
    buildDirection: [0, 0, 1],
    maxOverhangDeg: params.maxOverhangDeg,
    bedToleranceMM: 0.2,
  };
  for (const candidate of SINGLE_BODY_THRESHOLD_CANDIDATES) {
    if (candidate <= params.isoThreshold + 1e-6) continue;
    const trial = generateTpmsLatticeMesh({
      kind: params.kind,
      mode: params.mode,
      bounds,
      cellSizeMM: params.cellSizeMM,
      isoThreshold: candidate,
      resolution: [params.resolution, params.resolution, params.resolution],
    });
    if (trial.triangleCount <= 0) continue;
    const report = analyzeAmPrintability(trial, amOptions);
    if (report.indexedComponentCount === 1 && analyzeTriangleMeshComponents(trial.positions, trial.indices).count === 1) {
      return {
        lattice: trial,
        adjustedThreshold: candidate,
        switchedToNetwork: false,
        originalComponents,
      };
    }
  }
  if (params.mode !== 'network') {
    for (const candidate of [params.isoThreshold, 0.35, 0.2, 0.05]) {
      const trial = generateTpmsLatticeMesh({
        kind: params.kind,
        mode: 'network',
        bounds,
        cellSizeMM: params.cellSizeMM,
        isoThreshold: candidate,
        resolution: [params.resolution, params.resolution, params.resolution],
      });
      if (trial.triangleCount <= 0) continue;
      const report = analyzeAmPrintability(trial, amOptions);
      if (report.indexedComponentCount === 1 && analyzeTriangleMeshComponents(trial.positions, trial.indices).count === 1) {
        return {
          lattice: trial,
          adjustedThreshold: Math.abs(candidate - params.isoThreshold) > 1e-6 ? candidate : null,
          switchedToNetwork: true,
          originalComponents,
        };
      }
    }
  }
  return {
    lattice: keepLargestComponentLattice(currentLattice),
    adjustedThreshold: null,
    switchedToNetwork: false,
    originalComponents,
  };
}

export function appendTpmsLatticeToDoc(
  doc: StudioDoc,
  lattice: TpmsLatticeResult,
  name?: string,
): StudioDoc {
  const meshName = name?.trim() || `TPMS ${lattice.kind}`;
  return withNode(doc, {
    kind: 'mesh',
    name: meshName,
    unit: 'mm',
    positions: Array.from(lattice.positions),
    indices: Array.from(lattice.indices),
    representation: 'facets',
  });
}
