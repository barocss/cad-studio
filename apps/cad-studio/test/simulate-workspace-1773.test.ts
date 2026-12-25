import test from 'node:test';
import assert from 'node:assert/strict';
import { rectanglePart, withNode, type SimulationStudyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, defaultSimulationStudy, checkDocumentSimulation } from '@barocss/cad-model/engine';
import { readStudioDoc } from '@barocss/cad-model/doc';
import { resolveInspectorSurface } from '../src/app/workspaceIa';
import {
  buildAutoCantileverStudy,
  resolveSimulationFace,
  solveStudioSimulation,
} from '../src/viewport/simulationFea';
import {
  findDisplacementExtrema,
  findStressExtrema,
  scaleDeformedPosition,
} from '../src/fea/resultProbe';

function makeBracketDoc(): StudioDoc {
  const base = rectanglePart(64, 32, 8);
  return withNode(base, {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [32, 16],
    radius: 4,
  });
}

test('StudioDoc.simulation validates and survives .bcad JSON save/open round-trip', () => {
  const base = makeBracketDoc();
  const study: SimulationStudyDoc = {
    ...defaultSimulationStudy(),
    material: 'steel-a36',
    fixedFaces: [{ bodyKey: 'b2', face: 'n1.side0', centroid: [0, 16, 4], normal: [-1, 0, 0] }],
    loads: [{
      id: 'load-tip',
      target: { bodyKey: 'b2', face: 'n1.side2', centroid: [64, 16, 4], normal: [1, 0, 0] },
      magnitudeN: 400,
      direction: '-z',
    }],
    targetSafetyFactor: 2.5,
    displayField: 'vonMises',
    meshDivisions: 10,
  };
  const saved = JSON.stringify({ ...base, simulation: study });
  const loaded = readStudioDoc(saved);
  assert.ok('doc' in loaded, JSON.stringify(loaded));
  assert.deepEqual(loaded.doc.simulation, study);

  // Invalid negative force magnitude is rejected cleanly
  const bad = checkDocumentSimulation({
    simulation: {
      ...study,
      loads: [{ ...study.loads[0], magnitudeN: -10 }],
    },
  });
  assert.ok(bad.length > 0, 'negative force must fail validation');
});

test('Simulate workspace resolves inspector surface cleanly and solves live B-Rep FEA with 3D WebGPU ScalarMaps', () => {
  const surface = resolveInspectorSurface({
    workspace: 'Simulate',
    hasActiveCommand: false,
    stepAsk: false,
    routePanelOpen: false,
    hasInsetReview: false,
    hasMidpointReview: false,
    sketching: false,
    bomOpen: false,
    rebuildOpen: false,
    variantsOpen: false,
    libraryOpen: false,
    hasMeasurement: false,
    hasCutDraft: false,
    cageActive: false,
    skeletonActive: false,
    hasBridgeActive: false,
    hasDirectFillActive: false,
    hasDirectSelection: false,
    hasInterference: false,
    stepsShown: false,
    hasNestedPart: false,
    instanceSelectionCount: 0,
    hasAssemblyDraft: false,
    roboticsPackActive: false,
    hasJointTree: false,
    clearanceActive: false,
  });
  assert.equal(surface, 'simulate');

  const doc = makeBracketDoc();
  const evaluated = evaluateDoc(doc, 1);
  assert.ok(evaluated.ok, JSON.stringify(!evaluated.ok && evaluated.error));
  assert.ok(evaluated.bodies.length > 0);

  const study = buildAutoCantileverStudy(evaluated.bodies);
  assert.ok(study !== null);
  assert.equal(study.fixedFaces.length, 1);
  assert.equal(study.loads.length, 1);

  // Face resolution finds the exact live DisplayFace
  const fixedFace = resolveSimulationFace(evaluated.bodies[0], study.fixedFaces[0]);
  assert.ok(fixedFace !== null);
  assert.equal(fixedFace.name, study.fixedFaces[0].face);

  // Solve for all 3 display fields (Von Mises, Safety Factor, Displacement)
  for (const field of ['vonMises', 'safetyFactor', 'displacement'] as const) {
    const out = solveStudioSimulation(evaluated.bodies, { ...study, displayField: field, meshDivisions: 8 });
    assert.ok(out.ok, JSON.stringify(out));
    assert.equal(out.fea.converged, true);
    assert.ok(out.elementCount >= 8, `expected >= 8 H8 elements, got ${out.elementCount}`);
    assert.ok(out.fea.maxVonMisesMPa > 0, 'expected positive Von Mises stress');
    assert.ok(out.fea.maxDisplacementMM > 0, 'expected positive tip displacement');
    assert.ok(out.reactionBalanceErrN < 1e-1, `expected equilibrium error < 0.1 N, got ${out.reactionBalanceErrN}`);
    assert.equal(out.scalarMaps.length, 1);
    const map = out.scalarMaps[0];
    assert.equal(map.per, 'triangle');
    assert.ok(map.mesh && map.mesh.indices.length > evaluated.bodies[0].mesh.indices.length, 'expected refined display mesh');
    assert.equal(map.values.length, map.mesh.indices.length / 3);
    assert.ok(map.values.every(v => Number.isFinite(v)), 'all scalar map values must be finite');
    if (field === 'vonMises') assert.equal(map.unit, 'MPa');
    if (field === 'safetyFactor') assert.equal(map.unit, 'SF');
    if (field === 'displacement') assert.equal(map.unit, 'mm');
  }
});

test('Auto-Setup & voxelizer converge cleanly on thin-walled axisymmetric ring housings with bolt holes', () => {
  const circleHole = (cx: number, cy: number, r: number) => [
    { kind: 'arc' as const, start: [cx + r, cy] as [number, number], end: [cx - r, cy] as [number, number], center: [cx, cy] as [number, number], direction: 'ccw' as const },
    { kind: 'arc' as const, start: [cx - r, cy] as [number, number], end: [cx + r, cy] as [number, number], center: [cx, cy] as [number, number], direction: 'ccw' as const },
  ];
  const ringHousing: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      {
        kind: 'sketch',
        profile: 'circle',
        center: [0, 0],
        radius: 61,
        holes: [
          circleHole(0, 0, 7),
          circleHole(56, 0, 3),
          circleHole(0, 56, 3),
          circleHole(-56, 0, 3),
          circleHole(0, -56, 3),
        ],
      },
      { kind: 'extrude', sketch: 0, height: 6 },
      {
        kind: 'sketch',
        plane: { origin: [0, 0, 6], normal: [0, 0, 1], xAxis: [1, 0, 0] },
        profile: 'circle',
        center: [0, 0],
        radius: 61,
        holes: [
          circleHole(0, 0, 51),
          circleHole(56, 0, 3),
          circleHole(0, 56, 3),
          circleHole(-56, 0, 3),
          circleHole(0, -56, 3),
        ],
      },
      { kind: 'extrude', sketch: 2, height: 18 },
      { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } },
    ],
    outputs: { b1: { node: 4, side: 'solid' } },
  };

  const evaluated = evaluateDoc(ringHousing);
  assert.equal(evaluated.bodies.length, 1);
  const study = buildAutoCantileverStudy(evaluated.bodies);
  assert.ok(study, 'auto-setup must build a study for ring housing');
  assert.ok(!/\.hole\d*\./i.test(study.fixedFaces[0].face), `fixed face should avoid tiny bolt holes, got ${study.fixedFaces[0].face}`);
  assert.ok(!/\.hole\d*\./i.test(study.loads[0].target.face), `load face should avoid tiny bolt holes, got ${study.loads[0].target.face}`);

  const out = solveStudioSimulation(evaluated.bodies, { ...study, meshDivisions: 10 });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(out.fea.converged, true, 'ring housing FEA must converge cleanly');
  assert.ok(out.elementCount >= 40, `expected >= 40 H8 elements for ring housing, got ${out.elementCount}`);
  assert.ok(out.fea.maxDisplacementMM > 0 && out.fea.maxDisplacementMM < 1, `expected physical displacement < 1 mm, got ${out.fea.maxDisplacementMM}`);
  assert.ok(out.fea.maxVonMisesMPa > 0 && out.fea.maxVonMisesMPa < 50, `expected physical Von Mises < 50 MPa, got ${out.fea.maxVonMisesMPa}`);
  assert.ok(out.reactionBalanceErrN < 1.0, `expected equilibrium error < 1 N, got ${out.reactionBalanceErrN}`);
});

test('#1406 buildAutoCantileverStudy preserves existing manual user loads (e.g. Top Face 1000 N) and only auto-fills missing fixed supports', () => {
  const boxDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { kind: 'extrude', sketch: 0, height: 20 },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
  };
  const evaluated = evaluateDoc(boxDoc);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;
  assert.equal(evaluated.bodies.length, 1);
  const body = evaluated.bodies[0]!;
  const topFace = body.mesh.faces.find(f => f.normal[2] > 0.9)!;
  assert.ok(topFace);

  const existingStudy = {
    version: 1 as const,
    material: 'aluminum-6061',
    fixedFaces: [],
    loads: [
      {
        id: 'manual-load-1',
        target: {
          bodyKey: body.key,
          face: topFace.name,
          centroid: [...topFace.centroid] as [number, number, number],
          normal: [...topFace.normal] as [number, number, number],
        },
        magnitudeN: 1000,
        direction: '-z' as const,
      },
    ],
    gravity: false,
    targetSafetyFactor: 2.0,
    displayField: 'vonMises' as const,
    meshDivisions: 10,
  };

  const next = buildAutoCantileverStudy(evaluated.bodies, existingStudy);
  assert.ok(next);
  // Existing manual 1000 N top-face load MUST be preserved intact
  assert.equal(next.loads.length, 1);
  assert.equal(next.loads[0]!.id, 'manual-load-1');
  assert.equal(next.loads[0]!.magnitudeN, 1000);
  assert.equal(next.loads[0]!.target.face, topFace.name);
  // Missing fixed support is auto-filled on a face distinct from the loaded top face
  assert.equal(next.fixedFaces.length, 1);
  assert.notEqual(next.fixedFaces[0]!.face, topFace.name);
});

test('#1901 FEA probe & deformed peak coordinates on 100x20x10 mm cantilever stay in exact model mm (tip X ≈ 100 mm, root stress X <= 15 mm)', () => {
  const beamDoc = rectanglePart(100, 20, 10);
  const evaluated = evaluateDoc(beamDoc, 1);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;
  const body = evaluated.bodies[0]!;
  const fixedFace = body.mesh.faces.find(f => f.normal[0] < -0.9)!;
  const tipFace = body.mesh.faces.find(f => f.normal[0] > 0.9)!;
  assert.ok(fixedFace && tipFace, 'Expected -X fixed face and +X tip face on 100x20x10 beam');

  const study: SimulationStudyDoc = {
    ...defaultSimulationStudy(),
    material: 'aluminum-6061',
    fixedFaces: [{
      bodyKey: body.key,
      face: fixedFace.name,
      centroid: [...fixedFace.centroid] as [number, number, number],
      normal: [...fixedFace.normal] as [number, number, number],
    }],
    loads: [{
      id: 'tip-load',
      target: {
        bodyKey: body.key,
        face: tipFace.name,
        centroid: [...tipFace.centroid] as [number, number, number],
        normal: [...tipFace.normal] as [number, number, number],
      },
      magnitudeN: 100,
      direction: '-z',
    }],
    meshDivisions: 10,
  };

  const out = solveStudioSimulation(evaluated.bodies, study);
  assert.equal(out.ok, true, JSON.stringify(out));
  if (!out.ok) return;
  assert.ok(out.nodeSamples && out.nodeSamples.length > 0);

  const stressExtrema = findStressExtrema(out.nodeSamples);
  const dispExtrema = findDisplacementExtrema(out.nodeSamples);
  assert.ok(stressExtrema && dispExtrema);

  // Max stress occurs near the fixed root (X ≈ 0..15 mm), NOT at X = 100 mm
  assert.ok(
    stressExtrema.max.position[0] >= -0.1 && stressExtrema.max.position[0] <= 15,
    `Expected root max stress X in [0, 15] mm, got ${stressExtrema.max.position[0]}`,
  );
  // Max deformation occurs at the free tip (X ≈ 100 mm), NEVER 1/10-scaled to X ≈ 10 mm
  assert.ok(
    Math.abs(dispExtrema.max.position[0] - 100) < 1e-3,
    `Expected free-tip max displacement X ≈ 100 mm, got ${dispExtrema.max.position[0]}`,
  );
  const deformedPeak = scaleDeformedPosition(dispExtrema.max.position, dispExtrema.max.displacement, 10);
  assert.ok(
    deformedPeak[0] > 95 && deformedPeak[0] <= 105,
    `Expected deformed peak X near 100 mm, got (${deformedPeak.join(', ')})`,
  );
  assert.ok(
    dispExtrema.max.displacement[2] < 0,
    `Expected negative Z deflection under -Z tip load, got ${dispExtrema.max.displacement[2]}`,
  );
});
