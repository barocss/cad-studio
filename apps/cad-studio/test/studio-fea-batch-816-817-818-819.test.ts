import test from 'node:test';
import assert from 'node:assert/strict';
import enMfgExport from '../src/i18n/locales/en/mfg-export.json';
import koMfgExport from '../src/i18n/locales/ko/mfg-export.json';
import {
  computeMassGrams,
  evaluateModalMeshMass,
  resolveModalConstraintBinding,
} from '../src/fea/modalMassCheck';
import { evaluateMeshConvergence } from '../src/fea/meshConvergenceHint';
import {
  MAX_LOAD_AREA_MM2,
  MAX_PRESSURE_MPA,
  pressureToTotalForceN,
  resolveConstraintAxisLocks,
  validateCustomMaterialProperties,
} from '../src/fea/boundaryConditionSpecs';
import {
  MAX_DEFORMATION_SCALE,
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

test('#818: resolves extended constraint locks, rejects invalid pressure/area, and returns i18n material error keys', () => {
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'fixed' }), { fixX: true, fixY: true, fixZ: true });
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'pin' }), { fixX: true, fixY: true, fixZ: true });
  assert.deepEqual(resolveConstraintAxisLocks({ kind: 'roller', normalAxis: 'z' }), {
    fixX: false,
    fixY: false,
    fixZ: true,
  });

  assert.equal(pressureToTotalForceN(2.5, 400), 1000);
  assert.throws(() => pressureToTotalForceN(0, 400), RangeError);
  assert.throws(() => pressureToTotalForceN(-1, 400), RangeError);
  assert.throws(() => pressureToTotalForceN(Number.NaN, 400), RangeError);
  assert.throws(() => pressureToTotalForceN(MAX_PRESSURE_MPA + 1, 400), RangeError);
  assert.throws(() => pressureToTotalForceN(2.5, 0), RangeError);
  assert.throws(() => pressureToTotalForceN(2.5, -10), RangeError);
  assert.throws(() => pressureToTotalForceN(2.5, MAX_LOAD_AREA_MM2 + 1), RangeError);

  assert.equal(
    validateCustomMaterialProperties({
      youngsModulusMpa: 69000,
      poissonsRatio: 0.33,
      yieldStrengthMpa: 276,
      densityKgPerM3: 2700,
    }).valid,
    true,
  );
  const invalidMat = validateCustomMaterialProperties({
    youngsModulusMpa: -10,
    poissonsRatio: 0.55,
    yieldStrengthMpa: 0,
    densityKgPerM3: -1,
  });
  assert.equal(invalidMat.valid, false);
  assert.equal(invalidMat.errors.length, 4);
  for (const key of invalidMat.errors) {
    assert.ok(key in enMfgExport, `Missing EN key: ${key}`);
    assert.ok(key in koMfgExport, `Missing KO key: ${key}`);
  }
});

test('#819: finds stress extrema, probes nearest node, validates deformation scaling, and clamps legend range', () => {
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

  assert.deepEqual(scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], 0), [60, 0, 0]);
  assert.deepEqual(scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], 100), [60, -8, 0]);
  assert.throws(() => scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], -5), RangeError);
  assert.throws(() => scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], Number.NaN), RangeError);
  assert.throws(() => scaleDeformedPosition([60, 0, 0], [0, -0.08, 0], MAX_DEFORMATION_SCALE + 1), RangeError);
  assert.throws(() => scaleDeformedPosition([Number.POSITIVE_INFINITY, 0, 0], [0, 0, 0], 1), RangeError);

  assert.deepEqual(clampLegendRange({ min: 20, max: 2 }, 1.2, 14.5), { min: 2, max: 14.5 });
});

test('i18n parity for simulate FEA batch error and UI keys', () => {
  const enKeys = Object.keys(enMfgExport).filter(k => k.startsWith('simulate.'));
  const koKeys = Object.keys(koMfgExport).filter(k => k.startsWith('simulate.'));
  assert.deepEqual(enKeys.sort(), koKeys.sort());
});
