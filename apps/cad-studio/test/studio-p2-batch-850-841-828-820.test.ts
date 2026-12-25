import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMoldPlasticsRegistry } from '../src/plugins/moldPlasticsRegistry';
import { createDrivingDimension3dDraft } from '../src/viewport/dimension3dDraft';
import {
  clipHiddenEdgeSegment,
  computeHiddenEdgeDepthTolerance,
} from '../src/viewport/cpuHiddenEdgeSubdivision';
import {
  buildAssemblyFeaConnectivity,
  translateMateToFeaContact,
} from '../src/fea/assemblyContactMapping';

test('#850: consolidates mold-plastics registry with single active split backend', () => {
  const defaultRegistry = resolveMoldPlasticsRegistry();
  assert.equal(defaultRegistry.activeSplitBackend, 'cad-cae');
  assert.equal(defaultRegistry.hasDuplicateSplitBackend, false);
  assert.equal(defaultRegistry.entries.length, 3);

  const pluginRegistry = resolveMoldPlasticsRegistry('plugin-mold-plastics');
  assert.equal(pluginRegistry.activeSplitBackend, 'plugin-mold-plastics');
  assert.equal(pluginRegistry.hasDuplicateSplitBackend, false);
});

test('#841: validates 3D driving dimension drafts for faces, circles, and edges', () => {
  const faceDim = createDrivingDimension3dDraft({
    id: 'dim_1',
    kind: 'parallel-face-distance',
    targetIds: ['face_a', 'face_b'],
    valueMm: 25,
    parameterName: 'plate_thickness',
  });
  assert.equal(faceDim.ok, true);

  const missingTarget = createDrivingDimension3dDraft({
    id: 'dim_2',
    kind: 'parallel-face-distance',
    targetIds: ['face_a'],
    valueMm: 25,
  });
  assert.equal(missingTarget.ok, false);

  const invalidValue = createDrivingDimension3dDraft({
    id: 'dim_3',
    kind: 'edge-length',
    targetIds: ['edge_1'],
    valueMm: -4,
  });
  assert.equal(invalidValue.ok, false);

  const circleDim = createDrivingDimension3dDraft({
    id: 'dim_4',
    kind: 'circle-diameter',
    targetIds: ['circle_1'],
    valueMm: 12,
  });
  assert.equal(circleDim.ok, true);
});

test('#828: subdivides long screen edges and clips occluded middle sub-segments', () => {
  assert.ok(computeHiddenEdgeDepthTolerance(100) < 1);

  const clipped = clipHiddenEdgeSegment(
    { x: 0, y: 0, z: 10 },
    { x: 60, y: 0, z: 10 },
    x => (x >= 20 && x <= 40 ? 5 : 20),
    6,
  );
  assert.ok(clipped.length > 0);
  assert.ok(clipped.length < 10);
  for (const seg of clipped) {
    const midX = (seg.start.x + seg.end.x) * 0.5;
    assert.ok(midX < 20 || midX > 40, `Expected occluded region to be clipped, got midX=${midX}`);
  }
});

test('#820: maps assembly mates to FEA contact types and flags disconnected parts', () => {
  assert.equal(translateMateToFeaContact('fastened'), 'bonded');
  assert.equal(translateMateToFeaContact('coincident'), 'bonded');
  assert.equal(translateMateToFeaContact('cylindrical'), 'sliding');
  assert.equal(translateMateToFeaContact('distance'), 'separation');

  const connectivity = buildAssemblyFeaConnectivity(
    ['base', 'bracket', 'loose_bolt'],
    [{ id: 'm1', kind: 'fastened', partA: 'base', partB: 'bracket' }],
  );
  assert.equal(connectivity.isFullyConnected, false);
  assert.deepEqual(connectivity.disconnectedPartIds, ['loose_bolt']);
  assert.equal(connectivity.contacts[0].contactKind, 'bonded');
});

test('EN/KO labs & viewport parity and live UI/renderer wiring (#850, #841, #828, #820)', () => {
  const studioRoot = resolve(import.meta.dirname, '..');
  for (const domain of ['labs.json', 'viewport.json']) {
    const en = JSON.parse(readFileSync(resolve(studioRoot, `src/i18n/locales/en/${domain}`), 'utf8')) as Record<string, string>;
    const ko = JSON.parse(readFileSync(resolve(studioRoot, `src/i18n/locales/ko/${domain}`), 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), `Parity mismatch in ${domain}`);
  }

  const cpuRenderer = readFileSync(resolve(studioRoot, 'src/viewport/cpu/cpuRasterizer.ts'), 'utf8');
  const moldPanel = readFileSync(resolve(studioRoot, 'src/ui/MoldDesignLabPanel.tsx'), 'utf8');
  const feaPanel = readFileSync(resolve(studioRoot, 'src/ui/StructuralFeaLabPanel.tsx'), 'utf8');
  const measurePanel = readFileSync(resolve(studioRoot, 'src/ui/MeasurementInspector.tsx'), 'utf8');
  assert.match(cpuRenderer, /clipHiddenEdgeSegment/);
  assert.match(cpuRenderer, /computeHiddenEdgeDepthTolerance/);
  assert.match(moldPanel, /resolveMoldPlasticsRegistry/);
  assert.match(feaPanel, /buildAssemblyFeaConnectivity/);
  assert.match(measurePanel, /createDrivingDimension3dDraft/);
});
