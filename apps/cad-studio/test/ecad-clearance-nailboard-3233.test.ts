import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ECAD_NAILBOARD_DEFAULTS,
  evaluateEcadNailboard,
  fixNailboardSvgHeaderClearance,
  NAILBOARD_PRESETS,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/ecadClearanceNailboardPanelModel';

test('PCB Clearance, Thermal Via Path & Multi-Branch Harness Nailboard (#3233): audits clearance, vias & SVG', () => {
  for (const preset of NAILBOARD_PRESETS) {
    const res = evaluateEcadNailboard({
      ...ECAD_NAILBOARD_DEFAULTS,
      presetId: preset.id,
    });
    assert.equal(res.valid, true, `preset ${preset.id} failed: ${res.error}`);
    assert.ok(res.harness, 'harness report missing');
    assert.ok(res.thermal, 'thermal result missing');
    assert.equal(res.allClear, true, `expected clearance pass for ${preset.id}`);
    assert.equal(res.harness.allValid, true);
    assert.ok(res.harness.totalCutLengthMM > 100);
    assert.ok(res.nailboardSvg.includes('<svg'));
  }

  const clash = evaluateEcadNailboard({
    ...ECAD_NAILBOARD_DEFAULTS,
    lidHeightMM: 7.0,
  });
  assert.equal(clash.valid, true);
  assert.equal(clash.allClear, false, 'expected lid clash when lidZ < component maxZ');
});

test('Wave 19B (#1502): Nailboard SVG offsets top connector boxes cleanly below header strip (>=24px separation)', () => {
  const res = evaluateEcadNailboard(ECAD_NAILBOARD_DEFAULTS);
  assert.equal(res.valid, true);
  assert.ok(res.nailboardSvg.includes('transform="translate(0,'), 'overlapping top connector tags must be translated below header');
  const match = /transform="translate\(0,(\d+)\)"/.exec(res.nailboardSvg);
  assert.ok(match && Number(match[1]) >= 24, `expected vertical shift >= 24px, got ${match?.[1]}`);
  // Idempotent when already separated
  const alreadyClean = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 250"><text x="14" y="20">HDR</text><rect x="10" y="50" width="40" height="16"/></svg>';
  assert.equal(fixNailboardSvgHeaderClearance(alreadyClean), alreadyClean);
});

test('Nailboard SVG prevents bottom J3_NTC clipping, offsets wire labels with halo, and boosts contrast (#1883)', () => {
  const res = evaluateEcadNailboard(ECAD_NAILBOARD_DEFAULTS);
  assert.equal(res.valid, true);
  const svg = res.nailboardSvg;
  const vbMatch = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  assert.ok(vbMatch, 'expected viewBox');
  const vbH = Number(vbMatch[2]);
  assert.ok(vbH > 260, `expected expanded viewBox height > 260 so lower branch J3_NTC is never clipped, got ${vbH}`);
  assert.ok(svg.includes('paint-order="stroke"'), 'wire labels must render with dark stroke halo to stay legible clear of wire lines');
  assert.ok(svg.includes('fill="#f1f5f9"'), 'wire labels must use high-contrast light fill');
  assert.ok(!svg.includes('fill="#94a3b8"'), 'low-contrast footer text (#94a3b8) must be upgraded to #cbd5e1');
});
