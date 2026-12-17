import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMassGrams,
  evaluateModalMeshMass,
  resolveModalConstraintBinding,
} from '../src/fea/modalMassCheck';
import { evaluateMeshConvergence } from '../src/fea/meshConvergenceHint';
import {
  pressureToTotalForceN,
  resolveConstraintAxisLocks,
  validateCustomMaterialProperties,
} from '../src/fea/boundaryConditionSpecs';
import {
  clampLegendRange,
  findStressExtrema,
  probeNearestNode,
  scaleDeformedPosition,
  type FeaNodeSample,
} from '../src/fea/resultProbe';

test('#816: evaluates modal mesh mass and surfaces bounding-box approximation', () => {
  const bboxVolume = 60 * 40 * 25;
  assert.ok(Math.abs(computeMassGrams(bboxVolume, 2700) - 162) < 1e-6);

  const bboxCheck = evaluateModalMeshMass({
    meshSource: 'bounding-box',
    meshVolumeMm3: bboxVolume,
    actualVolumeMm3: 36300,
    densityKgPerM3: 2700,
  });
  assert.equal(bboxCheck.isBoundingBoxApproximation, true);
  assert.equal(bboxCheck.matchesActualMass, false);
  assert.equal(bboxCheck.warningCode, 'BOUNDING_BOX_APPROX');

  const voxelMatch = evaluateModalMeshMass({
    meshSource: 'voxel',
    meshVolumeMm3: 36000,
    actualVolumeMm3: 36300,
    densityKgPerM3: 2700,
  });
  assert.equal(voxelMatch.matchesActualMass, true);
  assert.equal(voxelMatch.warningCode, 'NONE');

  const selected = resolveModalConstraintBinding({ selectedFaceIds: ['face_1'], fallbackPlane: 'min-x' });
  assert.equal(selected.source, 'selected-faces');
  assert.deepEqual(selected.faceIds, ['face_1']);

  const fallback = resolveModalConstraintBinding({ selectedFaceIds: [], fallbackPlane: 'min-x' });
  assert.equal(fallback.source, 'fallback-plane');
  assert.equal(fallback.fallbackPlane, 'min-x');
});

test('#817: flags non-converged mesh refinement sweeps and possible singularities', () => {
  const report = evaluateMeshConvergence(
    {
      tier: 'medium',
      elementCount: 1200,
      minAspectRatio: 0.6,
      maxStressMpa: 5.83,
      maxDisplacementMm: 0.017,
      maxStressLocation: [0, 10, 5],
    },
    {
      tier: 'fine',
      elementCount: 4800,
      minAspectRatio: 0.55,
      maxStressMpa: 10.9,
      maxDisplacementMm: 0.0242,
      maxStressLocation: [0, 10, 5],
    },
  );
  assert.equal(report.converged, false);
  assert.equal(report.possibleSingularity, true);
  assert.ok(report.stressDeltaRatio > 0.8);
  assert.deepEqual(report.maxStressLocation, [0, 10, 5]);

  const converged = evaluateMeshConvergence(
    {
      tier: 'medium',
      elementCount: 2000,
      minAspectRatio: 0.7,
      maxStressMpa: 10.0,
      maxDisplacementMm: 0.02,
      maxStressLocation: [5, 5, 0],
    },
    {
      tier: 'fine',
      elementCount: 8000,
      minAspectRatio: 0.72,
      maxStressMpa: 10.2,
      maxDisplacementMm: 0.0205,
      maxStressLocation: [5, 5, 0],
    },
  );
  assert.equal(converged.converged, true);
  assert.equal(converged.possibleSingularity, false);
});

test('#818: resolves extended constraint locks, pressure force, and custom material validation', () => {
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'fixed' }), { fixX: true, fixY: true, fixZ: true });
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'pin' }), { fixX: true, fixY: true, fixZ: true });
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'roller', normalAxis: 'z' }), {
    fixX: false,
    fixY: false,
    fixZ: true,
  });

  assert.equal(pressureToTotalForceN(2.5, 400), 1000);
  assert.equal(pressureToTotalForceN(2.5, 0), 0);

  assert.equal(
    validateCustomMaterialProperties({
      youngsModulusMpa: 69000,
      poissonsRatio: 0.33,
      yieldStrengthMpa: 276,
      densityKgPerM3: 2700,
    }).valid,
    true,
  );
  assert.equal(
    validateCustomMaterialProperties({
      youngsModulusMpa: -10,
      poissonsRatio: 0.55,
      yieldStrengthMpa: 0,
      densityKgPerM3: 2700,
    }).valid,
    false,
  );
});

test('#819: finds stress extrema, probes nearest node, scales deformation, and clamps legend range', () => {
  const samples: FeaNodeSample[] = [
    { nodeId: 1, position: [0, 0, 0], displacement: [0, 0, 0], vonMisesMpa: 1.2, safetyFactor: 20 },
    { nodeId: 2, position: [30, 0, 0], displacement: [0, -0.02, 0], vonMisesMpa: 14.5, safetyFactor: 1.9 },
    { nodeId: 3, position: [60, 0, 0], displacement: [0, -0.08, 0], vonMisesMpa: 4.0, safetyFactor: 6.9 },
  ];

  const extrema = findStressExtrema(samples);
  assert.ok(extrema);
  assert.equal(extrema.min.nodeId, 1);
  assert.equal(extrema.max.nodeId, 2);

  const hit = probeNearestNode(samples, [58, 1, 0]);
  assert.equal(hit?.nodeId, 3);

  assert.deepEqual(scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], 100), [60, -8, 0]);
  assert.deepEqual(scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], -5), [60, 0, 0]);

  assert.deepEqual(clampLegendRange({ min: 20, max: 2 }, 1.2, 14.5), { min: 2, max: 14.5 });
});
