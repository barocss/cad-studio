import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import {
  LIVE_HEX_FEA_DEFAULTS,
  evaluateLiveHexFea,
} from '../src/ui/liveHexFeaPanelModel';

test('Live Active-Doc 3D Hex-Voxel Structural FEA (#3201): voxelizes active B-rep, solves Von Mises & renders SVG', () => {
  // 1. Active StudioDoc B-rep solid (64×32×8 mm plate)
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    min: [0, 0],
    max: [64, 32],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 8 });

  const live = evaluateLiveHexFea(doc, LIVE_HEX_FEA_DEFAULTS);
  assert.equal(live.valid, true, `live FEA failed: ${live.error}`);
  assert.equal(live.sourceMode, 'voxelized-brep');
  assert.ok(live.elementCount >= 8);
  assert.equal(live.result?.converged, true, `live converged=${live.result?.converged} res=${live.result?.relativeResidual}`);
  assert.ok((live.result?.maxVonMisesMPa ?? 0) > 0);
  assert.ok((live.result?.maxDisplacementMM ?? 0) > 0);
  assert.ok(live.heatmapSvg.includes('<svg'));

  // 2. Parametric cantilever preset
  const beam = evaluateLiveHexFea(emptyDoc(), {
    ...LIVE_HEX_FEA_DEFAULTS,
    sourceId: 'cantilever-beam',
    material: 'steel-a36',
    loadZNewtons: 1000,
  });
  assert.equal(beam.valid, true, `beam failed: ${beam.error}`);
  assert.equal(beam.result?.converged, true, `beam converged=${beam.result?.converged}`);
});

test('Wave 26A (#1570): Multi-body welded frame bonded FEA, disconnected-body diagnostic, stale BC detection, and 3D load arrow projection', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const {
    solveStudioSimulation,
    detectStaleSimulationBoundaryConditions,
    pruneStaleSimulationBoundaryConditions,
  } = await import('../src/viewport/simulationFea');
  const { buildFeaBoundaryOverlayPrimitives } = await import('../src/viewport/FeaBoundaryOverlay');

  const boxCmd = commands.find(c => c.id === 'box')!;
  // Create two touching welded bodies (base plate 0..40x0..40x0..10 + vertical post 10..30x10..30x10..50)
  let doc = boxCmd.build!({ doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } }, { w: 40, d: 40, h: 10, x: 0, y: 0, z: 0 });
  doc = boxCmd.build!({ doc, bodies: [], selection: { bodies: [], faces: [], edges: [] } }, { w: 20, d: 20, h: 40, x: 10, y: 10, z: 10 });
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  assert.equal(ev.bodies.length, 2);

  const baseBody = ev.bodies[0];
  const postBody = ev.bodies[1];
  const baseBottom = baseBody.mesh.faces.find(f => f.normal[2] < -0.9)!;
  const postTop = postBody.mesh.faces.find(f => f.normal[2] > 0.9)!;
  const multiStudy = {
    version: 1 as const,
    material: 'steel-a36' as const,
    fixedFaces: [{ bodyKey: baseBody.key, face: baseBottom.name, centroid: [...baseBottom.centroid] as [number, number, number], normal: [...baseBottom.normal] as [number, number, number] }],
    loads: [{ id: 'l1', target: { bodyKey: postBody.key, face: postTop.name, centroid: [...postTop.centroid] as [number, number, number], normal: [...postTop.normal] as [number, number, number] }, direction: '-z' as const, magnitudeN: 1000 }],
    gravity: false,
    meshDivisions: 8,
  };

  const outcome = solveStudioSimulation(ev.bodies, multiStudy);
  assert.equal(outcome.ok, true, outcome.ok ? '' : `bonded multi-body solve failed: ${outcome.message}`);
  if (outcome.ok) {
    assert.equal(outcome.bondedBodyKeys?.length, 2, 'both touching welded bodies must be bonded');
    assert.equal(outcome.scalarMaps.length, 2, 'scalar maps must cover all bonded bodies');
    assert.ok(outcome.fea.maxVonMisesMPa > 0);
  }

  // Stale BC detection when bodies disappear
  const staleCheck = detectStaleSimulationBoundaryConditions([baseBody], multiStudy);
  assert.equal(staleCheck.hasStale, true, 'load on removed postBody must be flagged stale');
  assert.deepEqual(staleCheck.staleLoadIds, ['l1']);
  const pruned = pruneStaleSimulationBoundaryConditions([baseBody], multiStudy);
  assert.equal(pruned.loads.length, 0);
  assert.equal(pruned.fixedFaces.length, 1);

  // CPU 3D load arrow & fixed support marker projection
  const overlay = buildFeaBoundaryOverlayPrimitives({
    bodies: ev.bodies,
    study: multiStudy,
    cameraDistance: 120,
    projectSegment: (a, b) => [[a[0] * 2, a[2] * 2], [b[0] * 2, b[2] * 2]],
  });
  assert.equal(overlay.supports.length, 1, 'expected 1 projected fixed support marker');
  assert.equal(overlay.arrows.length, 1, 'expected 1 projected 3D load arrow');
  assert.equal(overlay.arrows[0]!.label, '1000 N');
});

test('#1747 & #1734: buildAutoCantileverStudy preserves user load, invalidLoadIds hides stale 3D arrow, and modal/thermal scalar maps build cleanly', async () => {
  const { buildAutoCantileverStudy } = await import('../src/viewport/simulationFea');
  const { buildFeaBoundaryOverlayPrimitives } = await import('../src/viewport/FeaBoundaryOverlay');
  const { buildModeShapeScalarMap, buildThermalScalarMap } = await import('../src/ui/SimulateAdvancedSolverSection');
  const { rectanglePart } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const ev = evaluateDoc(rectanglePart(80, 30, 20), 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const auto500 = buildAutoCantileverStudy(ev.bodies, undefined, 500);
  assert.ok(auto500);
  assert.equal(auto500.loads[0]!.magnitudeN, 500, 'Auto-Setup must preserve user-entered 500 N load');

  const hiddenOverlay = buildFeaBoundaryOverlayPrimitives({
    bodies: ev.bodies,
    study: auto500,
    cameraDistance: 120,
    projectSegment: (a, b) => [[a[0], a[2]], [b[0], b[2]]],
    invalidLoadIds: new Set([auto500.loads[0]!.id]),
  });
  assert.equal(hiddenOverlay.arrows.length, 0, 'invalid draft load must immediately hide stale 3D arrow');

  const body = ev.bodies[0]!;
  const modalMap = buildModeShapeScalarMap(body, 1, 'Mode 1');
  assert.equal(modalMap.per, 'vertex');
  assert.equal(modalMap.unit, 'rel');
  assert.equal(modalMap.values.length, Math.floor(body.mesh.positions.length / 3));

  const temps = new Float64Array(12 * 8 * 6).fill(42.5);
  temps[0] = 25;
  temps[temps.length - 1] = 88;
  const thermalMap = buildThermalScalarMap(body, {
    mode: 'steady',
    resolution: [12, 8, 6],
    converged: true,
    iterations: 10,
    maxResidualC: 1e-4,
    simulatedTimeSec: 0,
    temperaturesC: temps,
    heatFluxMagWPerM2: new Float64Array(temps.length),
    minTempC: 25,
    maxTempC: 88,
    meanTempC: 42.5,
    maxHeatFluxWPerM2: 100,
    totalHeatGenerationW: 25,
  }, 'Temperature (°C)');
  assert.equal(thermalMap.unit, '°C');
  assert.deepEqual(thermalMap.range, [25, 88]);
});
