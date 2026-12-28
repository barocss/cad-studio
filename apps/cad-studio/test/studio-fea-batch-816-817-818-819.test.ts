import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { starterDoc } from '@barocss/cad-model/doc';
import { applyDirectEditToHistory, evaluateDoc } from '@barocss/cad-model/engine';
import enMfgExport from '../src/i18n/locales/en/simulate-fea.json';
import koMfgExport from '../src/i18n/locales/ko/simulate-fea.json';
import {
  computeMassGrams,
  evaluateModalMeshMass,
  resolveModalConstraintBinding,
} from '../src/fea/modalMassCheck';
import { evaluateMeshConvergence } from '../src/fea/meshConvergenceHint';
import { resolveFeaMaterialSync } from '../src/fea/materialSync';
import { formatDirectBridgeError } from '../src/ui/directHistoryBridgePanelModel';
import { filterVerificationLabs } from '../src/ui/verificationLabsSearchModel';
import { evaluateAccurateStructuralFeaSuite } from '../src/ui/StructuralFeaLabPanel';
import {
  dominantAxisFromNormal,
  MAX_LOAD_AREA_MM2,
  MAX_PRESSURE_MPA,
  pressureToTotalForceN,
  resolveConstraintAxisLocks,
  validateCustomMaterialProperties,
} from '../src/fea/boundaryConditionSpecs';
import {
  MAX_DEFORMATION_SCALE,
  applyScalarMapDeformationAndLegend,
  clampLegendRange,
  findStressExtrema,
  probeNearestNode,
  scaleDeformedPosition,
  validateLegendRangeInput,
  type FeaNodeSample,
} from '../src/fea/resultProbe';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import {
  detectFixedLoadFaceConflicts,
  solveStudioSimulation,
  type SimulationFaceTargetWithConstraint,
} from '../src/viewport/simulationFea';
import { resolveWorkspacePaletteTarget } from '../src/app/workspacePaletteCommands';
import { humanizeBrepFaceLabel } from '../src/ui/SimulateWorkspacePanel';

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

test('#1510: roller constraint fixes only normal DOF, catches rigid-body sliding, flags fixed+load conflict & large deformation', () => {
  assert.equal(dominantAxisFromNormal([0, 0, 1]), 'z');
  assert.equal(dominantAxisFromNormal([-1, 0, 0]), 'x');
  assert.equal(dominantAxisFromNormal([0, -1, 0]), 'y');

  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const body = ev.bodies[0];
  const topFace = body.mesh.faces.find(f => f.name.includes('top'))!;
  const sideFace = body.mesh.faces.find(f => f.name.includes('side'))!;
  assert.ok(topFace && sideFace);

  // 1. Single roller on Top Face + tangential -X load on Side Face -> under-constrained rigid body must NOT falsely converge!
  const rollerTarget: SimulationFaceTargetWithConstraint = {
    bodyKey: body.key,
    face: topFace.name,
    centroid: [...topFace.centroid] as [number, number, number],
    normal: [...topFace.normal] as [number, number, number],
    constraintKind: 'roller',
    normalAxis: 'z',
  };
  const rollerOutcome = solveStudioSimulation(ev.bodies, {
    version: 1,
    material: 'aluminum-6061',
    fixedFaces: [rollerTarget],
    loads: [{
      id: 'l1',
      target: {
        bodyKey: body.key,
        face: sideFace.name,
        centroid: [...sideFace.centroid] as [number, number, number],
        normal: [...sideFace.normal] as [number, number, number],
      },
      magnitudeN: 1024,
      direction: '-x',
    }],
    gravity: false,
    targetSafetyFactor: 2.0,
    displayField: 'vonMises',
    meshDivisions: 8,
  });
  assert.equal(rollerOutcome.ok, false, 'Unconstrained tangential sliding on a single roller must fail rigid-body check');
  if (!rollerOutcome.ok) {
    assert.equal(rollerOutcome.errorKey, 'simulate.error.rigidBodyInsufficient');
  }

  // 2. Same-face Fixed Support + Load conflict detection
  const conflicts = detectFixedLoadFaceConflicts({
    version: 1,
    material: 'aluminum-6061',
    fixedFaces: [{ bodyKey: body.key, face: topFace.name }],
    loads: [{ id: 'l1', target: { bodyKey: body.key, face: topFace.name }, magnitudeN: 250, direction: '-z' }],
    gravity: false,
    targetSafetyFactor: 2.0,
    displayField: 'vonMises',
    meshDivisions: 8,
  });
  assert.deepEqual(conflicts, [topFace.name]);

  // 3. Extreme load (1e9 N) triggers largeDeformationWarning (> 5% of characteristic part length)
  const hugeLoadOutcome = solveStudioSimulation(ev.bodies, {
    version: 1,
    material: 'aluminum-6061',
    fixedFaces: [{ bodyKey: body.key, face: sideFace.name }],
    loads: [{ id: 'l1', target: { bodyKey: body.key, face: topFace.name }, magnitudeN: 1e9, direction: '-z' }],
    gravity: false,
    targetSafetyFactor: 2.0,
    displayField: 'vonMises',
    meshDivisions: 8,
  });
  assert.equal(hugeLoadOutcome.ok, true);
  if (hugeLoadOutcome.ok) {
    assert.equal(hugeLoadOutcome.largeDeformationWarning, true);
    assert.ok(hugeLoadOutcome.largeDeformationRatio > 0.05);
    assert.equal(hugeLoadOutcome.constrainedDofCount, hugeLoadOutcome.fixedNodeCount * 3);
  }
});

test('#1511: 3D deformation scale displaces ScalarMap mesh, legend rejects min>=max, thermal3D palette & offset-face history', () => {
  // 1. Inverted legend range rejected & clampLegendRange never returns inverted min > max
  const inv = validateLegendRangeInput('100', '10', 0, 4.77);
  assert.equal(inv.valid, false);
  if (!inv.valid) assert.equal(inv.errorKey, 'simulate.error.invertedLegendRange');
  const clamped = clampLegendRange({ min: 100, max: 10 }, 0, 4.77);
  assert.ok(clamped.min <= clamped.max, `clamped.min (${clamped.min}) must be <= clamped.max (${clamped.max})`);

  // 2. Deformation scale visibly displaces refined ScalarMap mesh vertices
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const body = ev.bodies[0];
  const sideFace = body.mesh.faces.find(f => f.name.includes('side'))!;
  const topFace = body.mesh.faces.find(f => f.name.includes('top'))!;
  const solved = solveStudioSimulation(ev.bodies, {
    version: 1,
    material: 'aluminum-6061',
    fixedFaces: [{ bodyKey: body.key, face: sideFace.name }],
    loads: [{ id: 'l1', target: { bodyKey: body.key, face: topFace.name }, magnitudeN: 500, direction: '-z' }],
    gravity: false,
    targetSafetyFactor: 2.0,
    displayField: 'vonMises',
    meshDivisions: 8,
  });
  assert.equal(solved.ok, true);
  if (solved.ok) {
    assert.ok(solved.refinedDisplacements && solved.refinedDisplacements.length === solved.scalarMaps[0].mesh!.positions.length);
    const deformedMaps = applyScalarMapDeformationAndLegend(solved.scalarMaps, solved.refinedDisplacements, 100, { min: 1, max: 20 });
    const basePos = solved.scalarMaps[0].mesh!.positions;
    const defPos = deformedMaps[0].mesh!.positions;
    let maxDelta = 0;
    for (let i = 0; i < basePos.length; i++) {
      const d = Math.abs(defPos[i] - basePos[i]);
      if (d > maxDelta) maxDelta = d;
    }
    assert.ok(maxDelta > 1e-3, `Expected deformed 3D mesh vertices to move at 100x scale, maxDelta=${maxDelta}`);
    assert.deepEqual(deformedMaps[0].range, [1, 20]);
  }

  // 3. 3D Thermal Conduction palette command resolves to Simulate thermal subAction
  assert.deepEqual(resolveWorkspacePaletteTarget('simulate-thermal-conduction'), {
    workspace: 'Simulate',
    subAction: 'simulate-thermal',
  });

  // 4. Offset face push-pull history description & simulation study history description
  const outKey = Object.keys(doc.outputs)[0];
  const pushPull = applyDirectEditToHistory(doc, {
    kind: 'push-pull-face',
    outputKey: outKey,
    faces: [topFace.nativePlaneName ?? topFace.name.split('+')[0]],
    distance: 10,
  });
  assert.equal(pushPull.doc.nodes.length, doc.nodes.length + 1);
  assert.equal(describeHistoryAction(doc, pushPull.doc, 'ko'), '면 오프셋');
  const simDoc = { ...doc, simulation: { version: 1 as const, material: 'steel-a36' as const, fixedFaces: [], loads: [], gravity: false, targetSafetyFactor: 2, displayField: 'vonMises' as const, meshDivisions: 10 } };
  assert.equal(describeHistoryAction(doc, simDoc, 'ko'), '해석 설정');
});

test('#1512: Left rail Simulate icon, Palette z-index, recovery-reopen above map-legend, & KO face/direction labels', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const leftNavSrc = fs.readFileSync(path.join(srcRoot, 'ui/LeftNavigationPanel.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(srcRoot, 'ui/viewport-hud-layout.css'), 'utf8');
  const advSrc = fs.readFileSync(path.join(srcRoot, 'ui/SimulateAdvancedSolverSection.tsx'), 'utf8');

  assert.match(leftNavSrc, /id: 'Simulate'/, 'Left workbench rail must include 1-click Simulate icon');
  assert.match(cssSrc, /:has\(\.map-legend\)\s*\[data-recovery-reopen='true'\]/, 'Recovery pill must offset above .map-legend');
  assert.match(advSrc, /writeZip/, 'OpenFOAM / Elmer multi-file export must bundle ZIP archive');
  assert.match(advSrc, /hasSupportFaces/, 'Buckling must require at least one support face');

  const koT = (key: string, vars?: Record<string, string | number>) => {
    let raw = (koMfgExport as Record<string, string>)[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) raw = raw.replace(`{${k}}`, String(v));
    }
    return raw;
  };
  assert.equal(humanizeBrepFaceLabel('n1.top', koT as never), '상단 면');
  assert.equal(humanizeBrepFaceLabel('n1.side0', koT as never), '측면 1');
  assert.equal(humanizeBrepFaceLabel('n1.top'), 'Top Face');

  // Material sync maps inspector canonical IDs (al6061, ss304) cleanly without bogus fallback warnings
  const syncAl = resolveFeaMaterialSync({
    partMaterialId: 'al6061',
    studyMaterialId: 'aluminum-6061',
    supportedFeaMaterialIds: ['aluminum-6061', 'steel-a36', 'stainless-304', 'titanium-ti6al4v', 'abs'],
  });
  assert.equal(syncAl.effectiveMaterialId, 'aluminum-6061');
  assert.equal(syncAl.matchesPartMaterial, true);
  assert.equal(syncAl.usedFallback, false);
  assert.equal(syncAl.warningKey, null);
});

test('#1970 FEA mid-span Gauss-point verification passes (<5%), direct error parses JSON cleanly, and Korean lab search finds robotics', () => {
  const feaReport = evaluateAccurateStructuralFeaSuite();
  assert.equal(feaReport.qualified, true, `expected FEA suite qualified, got: ${feaReport.summary}`);
  assert.ok(feaReport.cantileverDeflectionErrPct < 5.0, `δ err ${feaReport.cantileverDeflectionErrPct}%`);
  assert.ok(feaReport.cantileverStressErrPct < 5.0, `σ err ${feaReport.cantileverStressErrPct}%`);
  assert.equal(feaReport.negativeControlsPassed, feaReport.negativeControlsTotal);

  const rawJsonErr = new Error(
    '[VALUE] Direct-to-History edit failed evaluation: {"title":"The kernel could not build this","hint":"Undo the last change","detail":"[BAD_VALUE] Offset face: distance must be a finite nonzero native length.","code":"BAD_VALUE"}',
  );
  const formattedKo = formatDirectBridgeError(rawJsonErr, 'ko');
  assert.doesNotMatch(formattedKo, /\{|"title"|"code"/);
  assert.match(formattedKo, /면 오프셋/);
  assert.equal(
    formatDirectBridgeError(new Error('Push/pull distance must be a non-zero number.'), 'ko'),
    '밀기/당기기 거리는 0이 아닌 숫자여야 합니다.',
  );

  const koLabHits = filterVerificationLabs('로보틱스', 'all', 'all').entries;
  assert.ok(koLabHits.some(e => e.id === 'robotics-urdf-ik'), 'Korean search "로보틱스" must match robotics-urdf-ik');

  const shrinkSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../../packages/studio-plugin-labs-cae-showcase/src/ui/ShrinkFitVesselLabPanel.tsx'),
    'utf8',
  );
  assert.match(shrinkSrc, /hubOuterMM <= nomDiaMM/);
  assert.match(shrinkSrc, /data-shrink-fit-status="invalid"/);

  const batSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../../packages/studio-plugin-labs-cae-showcase/src/ui/BatteryHxThermalLabPanel.tsx'),
    'utf8',
  );
  assert.match(batSrc, /F = \$\{hxRes\.correctionFactorF\.toFixed\(2\)\} · /);
  assert.match(batSrc, /Math\.min\(400,/);
});
