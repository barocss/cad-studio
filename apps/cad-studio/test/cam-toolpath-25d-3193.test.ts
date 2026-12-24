import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { extractCamDocFeatures } from '../src/cam/camDocFeatures';
import { StudioGcodeGateRefusalError } from '../src/cam/studioGcodeReleaseGate';
import {
  CAM_OP_PRESETS,
  CAM_TOOLPATH_DEFAULTS,
  evaluateCamToolpathPanel,
} from '../src/ui/camToolpath25dPanelModel';

function makeBracketDocWithHole(): StudioDoc {
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 32] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 8 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [30, 16], radius: 4 });
  return doc;
}

test('2.5D CNC Milling Toolpath & G-Code (#3193): generates pocket & profile toolpaths, chip load & ISO G-code', () => {
  const doc = emptyDoc();
  for (const preset of CAM_OP_PRESETS) {
    const res = evaluateCamToolpathPanel(doc, {
      ...CAM_TOOLPATH_DEFAULTS,
      presetId: preset.id,
      toolDiaMM: preset.defaultToolDiaMM,
    });
    assert.equal(res.valid, true, `${preset.id} failed: ${res.error}`);
    assert.ok((res.toolpath?.moves.length ?? 0) >= 10);
    assert.ok((res.toolpath?.stats.cuttingLengthMM ?? 0) > 50);
    assert.ok(res.gcode.includes('G90 G21 G17'), 'should emit metric XY G-code header');
    assert.ok(res.chipLoadMM > 0 && res.surfaceSpeedMPerMin > 0);
  }
});

test('2.5D CNC Milling blocks 3-way verification on out-of-range inputs and stock through-cut (#1422)', () => {
  const doc = emptyDoc();
  const excessive = evaluateCamToolpathPanel(doc, {
    ...CAM_TOOLPATH_DEFAULTS,
    toolDiaMM: 60,
    spindleRpm: 120000,
    feedMMPerMin: 18000,
    stepoverPct: 450,
  });
  assert.ok(excessive.limitViolations.length >= 4, 'Expected limit violations for Ø60 / 120000 RPM / 18000 / 450%');
  assert.throws(
    () => excessive.buildReleaseArtifact(),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
  );

  // Stock thickness 4 mm < preset depth 8 mm must refuse verification
  const throughCut = evaluateCamToolpathPanel(doc, CAM_TOOLPATH_DEFAULTS, 'en', 4);
  assert.ok(throughCut.limitViolations.some((v) => /stock thickness/i.test(v)));
  assert.throws(
    () => throughCut.buildReleaseArtifact(),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
  );
});

test('2.5D Milling active-doc-contour detects internal Ø8 hole and emits hole toolpath in G-code (#1423)', () => {
  const doc = makeBracketDocWithHole();
  const features = extractCamDocFeatures(doc);
  assert.equal(features.hasSolid, true);
  assert.ok(features.holes.length >= 1, 'Expected Ø8 cylindrical bore to be detected');
  assert.ok(Math.abs(features.holes[0].diameterMM - 8) < 0.5, `Expected Ø8 hole, got ${features.holes[0].diameterMM}`);

  const res = evaluateCamToolpathPanel(doc, {
    ...CAM_TOOLPATH_DEFAULTS,
    presetId: 'active-doc-contour',
    dialect: 'fanuc',
  });
  assert.equal(res.valid, true, `active-doc-contour failed: ${res.error}`);
  assert.ok(res.detectedHoles.length >= 1);
  assert.ok(res.gcode.includes('X30') && res.gcode.includes('Y16'), 'Expected detected Ø8 hole coordinates (30, 16) in G-code');
  assert.ok(res.gcode.includes('T2') || res.gcode.includes('M06'), 'Expected secondary drill toolpath tool change in Fanuc G-code');
});
