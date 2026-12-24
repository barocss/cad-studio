import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  evaluateSurfaceLaceZMap,
  SURFACE_LACE_DEFAULTS,
  SURFACE_LACE_PRESETS,
} from '../src/ui/surfaceLaceZMapPanelModel';

function makeSolidPlateDoc(): StudioDoc {
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 30] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  return doc;
}

test('3-Axis Ball-Nose Surface Lace CAM & Z-Map Simulator (#3209): generates gouge-free toolpath, Z-Map SVG & G-code', () => {
  for (const preset of SURFACE_LACE_PRESETS) {
    if (preset.id === 'active-doc-surface') continue;
    const res = evaluateSurfaceLaceZMap({
      ...SURFACE_LACE_DEFAULTS,
      presetId: preset.id,
      direction: preset.id === 'freeform-saddle' ? 'y' : 'x',
    });
    assert.equal(res.valid, true, `preset ${preset.id} failed: ${res.error}`);
    assert.ok(res.toolpath, 'toolpath missing');
    assert.ok(res.sim, 'Z-Map simulation missing');
    assert.ok(res.sim.removedVolumeMM3 > 0, 'expected material removal');
    assert.equal(res.sim.gougeCount, 0, `expected 0 gouges for ${preset.id}`);
    assert.equal(
      res.sim.rapidCollisionCount,
      0,
      `expected 0 rapid collisions for ${preset.id}`,
    );
    assert.ok(res.zMapSvg.includes('<svg'), 'expected Z-Map SVG');
    assert.ok(res.gcodeLines > 10, 'expected G-code lines');
  }
});

test('3D Surface Lace links to active viewport 3D solid (#1423)', () => {
  const emptyRes = evaluateSurfaceLaceZMap(
    { ...SURFACE_LACE_DEFAULTS, presetId: 'active-doc-surface' },
    emptyDoc(),
  );
  assert.equal(emptyRes.valid, false);
  assert.equal(emptyRes.error, 'NO_ACTIVE_SOLID');

  const realRes = evaluateSurfaceLaceZMap(
    { ...SURFACE_LACE_DEFAULTS, presetId: 'active-doc-surface' },
    makeSolidPlateDoc(),
  );
  assert.equal(realRes.valid, true, `active-doc-surface failed: ${realRes.error}`);
  assert.ok(realRes.toolpath && realRes.toolpath.moves.length > 10);
  assert.ok(realRes.gcodeLines > 10);
});
