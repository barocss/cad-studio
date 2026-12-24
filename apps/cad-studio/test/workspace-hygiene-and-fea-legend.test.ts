import test from 'node:test';
import assert from 'node:assert/strict';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  buildAutoCantileverStudy,
  formatFeaSafetyFactor,
  solveStudioSimulation,
} from '../src/viewport/simulationFea';
import { resolveSimulateDisabledTooltips } from '../src/ui/SimulateWorkspacePanel';

test('#2094 FEA scalar map legend ceiling aligns with solver maxVonMisesMPa and maxDisplacementMM', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1, 8, false);
  assert.ok(ev.ok && ev.bodies.length >= 1);

  const study = buildAutoCantileverStudy(ev.bodies);
  assert.ok(study, 'expected auto cantilever study for starter bracket');

  const stressOut = solveStudioSimulation(ev.bodies, { ...study, displayField: 'vonMises' });
  assert.equal(stressOut.ok, true);
  if (stressOut.ok) {
    assert.ok(
      stressOut.scalarMaps[0].range[1] >= stressOut.fea.maxVonMisesMPa - 1e-9,
      `legend max (${stressOut.scalarMaps[0].range[1]}) must be >= solver maxVonMisesMPa (${stressOut.fea.maxVonMisesMPa})`,
    );
  }

  const dispOut = solveStudioSimulation(ev.bodies, { ...study, displayField: 'displacement' });
  assert.equal(dispOut.ok, true);
  if (dispOut.ok) {
    assert.ok(
      dispOut.scalarMaps[0].range[1] >= dispOut.fea.maxDisplacementMM - 1e-9,
      `legend max (${dispOut.scalarMaps[0].range[1]}) must be >= solver maxDisplacementMM (${dispOut.fea.maxDisplacementMM})`,
    );
  }
});

test('#1448 FEA rejects <= 0 / NaN loads, disables Solve tooltip, and aligns unclamped nodal SF with KPI', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1, 8, false);
  assert.ok(ev.ok && ev.bodies.length >= 1);

  const study = buildAutoCantileverStudy(ev.bodies);
  assert.ok(study && study.loads.length > 0);

  for (const invalidMag of [0, -100, Number.NaN]) {
    const res = solveStudioSimulation(ev.bodies, {
      ...study,
      loads: [{ ...study.loads[0], magnitudeN: invalidMag }],
    });
    assert.equal(res.ok, false, `load magnitude ${invalidMag} must be rejected`);
    if (!res.ok) {
      assert.equal(res.errorKey, 'simulate.error.invalidForce');
    }
  }

  const tips = resolveSimulateDisabledTooltips({
    hasMesh: true,
    hasPickedFace: true,
    validDraftForce: true,
    fixedCount: 1,
    loadCount: 1,
    gravity: false,
    hasInvalidLoad: true,
  });
  assert.equal(tips.solveKey, 'simulate.error.invalidForce');

  // Light load produces SF > 10; nodal samples must NOT artificially clamp at 10.00x.
  const lightOut = solveStudioSimulation(ev.bodies, {
    ...study,
    loads: [{ ...study.loads[0], magnitudeN: 1 }],
  });
  assert.equal(lightOut.ok, true);
  if (lightOut.ok && lightOut.nodeSamples) {
    const maxNode = lightOut.nodeSamples.reduce((a, b) => (b.vonMisesMpa > a.vonMisesMpa ? b : a));
    assert.ok(
      maxNode.safetyFactor > 10,
      `expected unclamped nodal SF > 10 for 1 N load, got ${maxNode.safetyFactor}`,
    );
    assert.equal(formatFeaSafetyFactor(71.96), '71.96×');
    assert.equal(formatFeaSafetyFactor(Number.POSITIVE_INFINITY), '> 999×');
  }
});
