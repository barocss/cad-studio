import {
  solveLinearBuckling,
  solveStructuralModal,
  type LinearBucklingResult,
  type StructuralModalResult,
} from '@barocss/cad-cae';
import {
  generateHexBoxFeaMesh,
  selectFeaNodesOnPlane,
  type FeaMaterialId,
} from '@barocss/cad-cae/fea';
import {
  exportCalculixDeck,
  exportElmerSif,
  exportOpenFoamCase,
  externalSolverResultToEngineeringReport,
  parseLegacyVtkAscii,
  type ExternalSolverCaseBundle,
  type ExternalSolverKind,
} from '@barocss/cad-cae/solver-bridge';

export interface OpenFoamGeometryPayload {
  readonly positions: Float32Array | Float64Array;
  readonly indices: Uint32Array;
}

export interface ImportedVtkSummaryPayload {
  readonly filename: string;
  readonly nodeCount: number;
  readonly fieldCount: number;
  readonly maxStressMPa: number | null;
  readonly headline: string;
}

export type AdvancedSolverRequest =
  | {
      readonly type: 'modal';
      readonly request: number;
      readonly partDims: readonly [number, number, number];
      readonly material: FeaMaterialId;
      readonly modeCount: number;
    }
  | {
      readonly type: 'buckling';
      readonly request: number;
      readonly partDims: readonly [number, number, number];
      readonly material: FeaMaterialId;
      readonly referenceLoadN: number;
    }
  | {
      readonly type: 'export';
      readonly request: number;
      readonly solver: ExternalSolverKind;
      readonly partDims: readonly [number, number, number];
      readonly material: FeaMaterialId;
      readonly jobName: string;
      readonly openfoamGeometry?: OpenFoamGeometryPayload;
      readonly meshDivisions?: readonly [number, number, number];
      readonly appliedLoadN?: number;
    }
  | {
      readonly type: 'parse-vtk';
      readonly request: number;
      readonly filename: string;
      readonly sourceText: string;
    };

export type AdvancedSolverReply =
  | { readonly request: number; readonly type: 'modal'; readonly result: StructuralModalResult }
  | { readonly request: number; readonly type: 'buckling'; readonly result: LinearBucklingResult }
  | { readonly request: number; readonly type: 'export'; readonly bundle: ExternalSolverCaseBundle }
  | { readonly request: number; readonly type: 'parse-vtk'; readonly summary: ImportedVtkSummaryPayload }
  | { readonly request: number; readonly error: string };

function runModal(
  partDims: readonly [number, number, number],
  material: FeaMaterialId,
  modeCount: number,
): StructuralModalResult {
  const [lx, ly, lz] = partDims;
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], [5, 2, 2]);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  return solveStructuralModal({
    mesh,
    material,
    fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
    modeCount,
    maxIterations: 40,
  });
}

function runBuckling(
  partDims: readonly [number, number, number],
  material: FeaMaterialId,
  referenceLoadN: number,
): LinearBucklingResult {
  const [lx, ly, lz] = partDims;
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], [5, 2, 2]);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  const loadedNodes = selectFeaNodesOnPlane(mesh, [lx, 0, 0], [1, 0, 0], 1e-4);
  const perNode = -Math.abs(referenceLoadN) / Math.max(1, loadedNodes.length);
  return solveLinearBuckling({
    mesh,
    material,
    fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
    referenceLoads: loadedNodes.map(nodeIndex => ({ nodeIndex, forceN: [perNode, 0, 0] })),
    modeCount: 3,
    maxIterations: 40,
  });
}

function buildExportBundle(
  solver: ExternalSolverKind,
  partDims: readonly [number, number, number],
  material: FeaMaterialId,
  jobName: string,
  openfoamGeometry?: OpenFoamGeometryPayload,
  meshDivisions?: readonly [number, number, number],
  appliedLoadN?: number,
): ExternalSolverCaseBundle {
  const [lx, ly, lz] = partDims;
  const divs: [number, number, number] = meshDivisions
    ? [
        Math.max(2, Math.min(20, Math.round(meshDivisions[0]))),
        Math.max(2, Math.min(16, Math.round(meshDivisions[1]))),
        Math.max(2, Math.min(16, Math.round(meshDivisions[2]))),
      ]
    : [Math.max(4, Math.min(12, Math.round(lx / Math.max(1, lz) * 2))), 4, 3];
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], divs);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  const loadedNodes = selectFeaNodesOnPlane(mesh, [lx, 0, 0], [1, 0, 0], 1e-4);
  const loadMag = typeof appliedLoadN === 'number' && Number.isFinite(appliedLoadN) && appliedLoadN > 0 ? appliedLoadN : 250;
  const perNodeZ = -loadMag / Math.max(1, loadedNodes.length);

  if (solver === 'calculix') {
    return exportCalculixDeck({
      jobName,
      mesh,
      material,
      fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
      nodalLoads: loadedNodes.map(nodeIndex => ({ nodeIndex, forceN: [0, 0, perNodeZ] })),
      analysisType: 'static',
    });
  }
  if (solver === 'openfoam') {
    const geometry = openfoamGeometry && openfoamGeometry.positions.length >= 9 && openfoamGeometry.indices.length >= 3
      ? { positions: openfoamGeometry.positions, indices: openfoamGeometry.indices }
      : {
          positions: new Float32Array([0, 0, 0, lx, 0, 0, lx, ly, 0, 0, ly, 0]),
          indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        };
    return exportOpenFoamCase({
      partName: jobName,
      geometry,
      inletVelocityMPerS: [5, 0, 0],
      cellResolution: [
        Math.max(8, divs[0] * 2),
        Math.max(6, divs[1] * 2),
        Math.max(6, divs[2] * 2),
      ],
    });
  }
  return exportElmerSif({
    jobName,
    mesh,
    material,
    physics: 'linear-elastic',
    boundaryConditions: [
      { id: 1, name: 'FixedSupport', targetBoundaries: [1], displacementX: 0, displacementY: 0, displacementZ: 0 },
      { id: 2, name: 'AppliedLoad', targetBoundaries: [2], normalForcePa: 1e6 },
    ],
  });
}

function summarizeVtk(filename: string, sourceText: string): ImportedVtkSummaryPayload {
  const parsed = parseLegacyVtkAscii(sourceText);
  const report = externalSolverResultToEngineeringReport(parsed);
  const maxStressMPa = report.fea?.maxVonMisesMPa ?? null;
  return {
    filename,
    nodeCount: parsed.nodeCount,
    fieldCount: parsed.fields.length,
    maxStressMPa,
    headline: maxStressMPa !== null
      ? `${parsed.nodeCount} nodes · Max Von Mises ${maxStressMPa.toFixed(1)} MPa`
      : `${parsed.nodeCount} nodes · ${parsed.fields.length} field(s) imported`,
  };
}

export function handleMessage(event: MessageEvent<AdvancedSolverRequest>): void {
  const job = event.data;
  try {
    let reply: AdvancedSolverReply;
    if (job.type === 'modal') {
      reply = { request: job.request, type: 'modal', result: runModal(job.partDims, job.material, job.modeCount) };
    } else if (job.type === 'buckling') {
      reply = { request: job.request, type: 'buckling', result: runBuckling(job.partDims, job.material, job.referenceLoadN) };
    } else if (job.type === 'export') {
      reply = {
        request: job.request,
        type: 'export',
        bundle: buildExportBundle(
          job.solver,
          job.partDims,
          job.material,
          job.jobName,
          job.openfoamGeometry,
          job.meshDivisions,
          job.appliedLoadN,
        ),
      };
    } else {
      reply = { request: job.request, type: 'parse-vtk', summary: summarizeVtk(job.filename, job.sourceText) };
    }
    postMessage(reply);
  } catch (err) {
    const reply: AdvancedSolverReply = {
      request: job.request,
      error: err instanceof Error ? err.message : String(err),
    };
    postMessage(reply);
  }
}
