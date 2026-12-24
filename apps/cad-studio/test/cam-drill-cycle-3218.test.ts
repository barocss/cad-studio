import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { StudioGcodeGateRefusalError } from '../src/cam/studioGcodeReleaseGate';
import {
  CAM_DRILL_DEFAULTS,
  DRILL_PATTERN_PRESETS,
  evaluateCamDrillCycle,
} from '../src/ui/camDrillCyclePanelModel';

function makeDocWithTwoHoles(): StudioDoc {
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 32] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [15, 16], radius: 4 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [45, 16], radius: 4 });
  return doc;
}

test('CNC Peck / Deep-Hole Drilling Cycle (#3218): generates G83 peck path, saves rapid travel & exports G-code', () => {
  for (const preset of DRILL_PATTERN_PRESETS) {
    if (preset.id === 'active-doc-holes') continue;
    const res = evaluateCamDrillCycle({
      ...CAM_DRILL_DEFAULTS,
      presetId: preset.id,
      drillDiaMM: preset.defaultDiaMM,
      holeDepthMM: preset.defaultDepthMM,
    });
    assert.equal(res.valid, true, `preset ${preset.id} failed: ${res.error}`);
    assert.equal(res.holeCount, preset.holes.length);
    assert.ok(res.pecksPerHole >= 2, 'expected multi-peck G83 cycle');
    assert.ok(res.rapidSavedPct > 0, `expected TSP rapid savings for ${preset.id}`);
    assert.ok(res.pathSvg.includes('<svg'), 'expected drill path SVG');
    assert.ok(res.gcodeLines > 15, 'expected G-code lines');
  }

  const single = evaluateCamDrillCycle({
    ...CAM_DRILL_DEFAULTS,
    peckDepthMM: 0,
  });
  assert.equal(single.valid, true);
  assert.equal(single.cycleLabel, 'G81 DRILL');
});

test('Peck Drill links to active solid cylindrical holes and blocks through-cut verification (#1422, #1423)', () => {
  // Empty doc reports NO_ACTIVE_HOLES cleanly
  const emptyRes = evaluateCamDrillCycle(
    { ...CAM_DRILL_DEFAULTS, presetId: 'active-doc-holes' },
    'en',
    emptyDoc(),
  );
  assert.equal(emptyRes.valid, false);
  assert.equal(emptyRes.error, 'NO_ACTIVE_HOLES');

  // Real solid with 2 holes generates real drill toolpath
  const doc = makeDocWithTwoHoles();
  const realRes = evaluateCamDrillCycle(
    { ...CAM_DRILL_DEFAULTS, presetId: 'active-doc-holes', drillDiaMM: 8, holeDepthMM: 10, peckDepthMM: 3 },
    'en',
    doc,
    14,
  );
  assert.equal(realRes.valid, true, `active-doc-holes failed: ${realRes.error}`);
  assert.equal(realRes.holeCount, 2);
  assert.ok(realRes.gcodeFull.includes('M30'));

  // Depth exceeding stock height (20 mm > 14 mm) refuses release verification
  const throughCut = evaluateCamDrillCycle(
    { ...CAM_DRILL_DEFAULTS, presetId: 'active-doc-holes', drillDiaMM: 8, holeDepthMM: 20, peckDepthMM: 4 },
    'en',
    doc,
    14,
  );
  assert.throws(
    () => throughCut.buildReleaseArtifact(),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
  );
});
