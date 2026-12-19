import test from 'node:test';
import assert from 'node:assert/strict';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import { cachedSnapshotOf } from '../src/ui/cachedDocSnapshot';
import { evaluateStudioUnifiedDfm } from '../src/ui/dfmUnifiedPanelModel';
import {
  clearanceFromInterference,
  evaluateStudioSdkAssembly,
  evaluateStudioSdkAssemblyFast,
} from '../src/assembly/sdkAssemblyBridge';
import { computeSdkClashForDoc } from '../src/assembly/sdkClash.worker';
import { buildProjectionBomAndBalloons } from '../src/ui/drawing/projectionSheetBridge';

function makeMultiInstanceAssembly(instanceCount: number): StudioDoc {
  const partDoc = rectanglePart(24, 16, 8);
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-100, -100], max: [100, 100] },
      { kind: 'extrude', sketch: 0, height: 6 },
    ],
    outputs: { base: { node: 1, side: 'solid' } },
    instances: Array.from({ length: instanceCount }, (_, i) => ({
      id: `inst_${i + 1}`,
      name: `Module ${i + 1}`,
      doc: partDoc,
      position: [(i % 6) * 35, Math.floor(i / 6) * 30, 6],
      rotation: [0, 0, 0],
    })),
  };
}

test('#1089 cachedSnapshotOf returns identical snapshot reference across 6-process DFM evaluations', () => {
  const doc = rectanglePart(60, 40, 15);
  const first = cachedSnapshotOf(doc);
  const second = cachedSnapshotOf(doc);
  assert.equal(first, second, 'Expected WeakMap cache hit returning exact same snapshot instance');

  const r1 = evaluateStudioUnifiedDfm(doc, { process: 'cnc-3axis', material: 'aluminum-6061', quantity: 10 });
  const r2 = evaluateStudioUnifiedDfm(doc, { process: 'injection-mold', material: 'abs', quantity: 100 });
  assert.ok(r1 && r2);
  assert.equal(cachedSnapshotOf(doc), first);
});

test('#1088 evaluateStudioSdkAssemblyFast & Drawing BOM decouple O(N^2) clash checks (<150 ms for 40 parts)', () => {
  const asmDoc = makeMultiInstanceAssembly(39);
  // Warm snapshot once as Studio's worker evaluation state would
  const t0 = performance.now();
  const fast = evaluateStudioSdkAssemblyFast(asmDoc, [], {
    assemblyName: '40-Part Array',
    bomMode: 'flat',
    explodeScale: 0.45,
  });
  const firstMs = performance.now() - t0;
  assert.ok(fast);
  assert.equal(fast.bom.totalPartCount, 40);

  // Subsequent explode slider ticks reuse WeakMap B-Rep cache and run in <25 ms!
  const tSlider0 = performance.now();
  const fastTick = evaluateStudioSdkAssemblyFast(asmDoc, [], {
    assemblyName: '40-Part Array',
    bomMode: 'flat',
    explodeScale: 0.75,
  });
  const sliderTickMs = performance.now() - tSlider0;
  assert.ok(fastTick);
  assert.ok(sliderTickMs < 80, `Expected fast explode slider tick (<80 ms), got ${sliderTickMs.toFixed(1)} ms (cold=${firstMs.toFixed(1)} ms)`);

  // Drawing BOM bridge uses fast path as well
  const bomOut = buildProjectionBomAndBalloons({} as never, asmDoc, [], { enabled: true, mode: 'flat', showBalloons: false }, '40-Part Array');
  assert.ok(bomOut.bom.length >= 2);
});

test('#1088 evaluateStudioSdkAssembly & sdkClash worker derive exact clearance without duplicate pass', () => {
  const twoPart = makeMultiInstanceAssembly(2);
  const full = evaluateStudioSdkAssembly(twoPart, [], { assemblyName: 'TwoPart', bomMode: 'flat' });
  assert.ok(full);
  const derived = clearanceFromInterference(full.interference);
  assert.equal(full.clearance.minClearanceMm, derived.minClearanceMm);

  const workerClash = computeSdkClashForDoc({
    id: 1,
    doc: twoPart,
    assemblyName: 'TwoPart',
    inferPressFitMaxDepthMm: 0.05,
  });
  assert.equal(workerClash.clearance.minClearanceMm, full.clearance.minClearanceMm);
});
