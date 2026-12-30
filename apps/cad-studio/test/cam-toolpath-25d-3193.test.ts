import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDrillToolpath } from '@barocss/cad-cae/cam';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { extractCamDocFeatures } from '../src/cam/camDocFeatures';
import {
  emitStudioGatedGCode,
  StudioGcodeGateRefusalError,
} from '../src/cam/studioGcodeReleaseGate';
import {
  CAM_OP_PRESETS,
  CAM_TOOLPATH_DEFAULTS,
  evaluateCamToolpathPanel,
  resolveDefaultCamOpPresetId,
} from '../src/ui/camToolpath25dPanelModel';
import { humanizeCamStatusMessage } from '../src/viewport/CamPanel';
import { t as studioT } from '../src/i18n/studioI18n';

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
  assert.ok(res.gcode.includes('M06'), 'Expected Fanuc tool change header in G-code');
  assert.ok(res.toolpaths.some((tp) => tp.operation === 'helix-bore'), 'Expected helix-bore operation for Ø8 hole with D6 flat endmill');
  assert.ok(!res.toolpaths.some((tp) => tp.operation === 'drill'), 'Must not emit undersize OP: drill for Ø8 hole with D6 flat endmill');
});

test('#1827 active-doc-contour machines Ø8 hole with D6mm flat endmill via exact R=1.0mm helix-bore and refuses mismatched OP: drill at release gate', () => {
  const doc = makeBracketDocWithHole();

  // 1. GRBL & Fanuc active-solid with D6mm flat endmill on Ø8 hole -> exact helical bore at R = (8 - 6) / 2 = 1.0 mm
  for (const dialect of ['grbl', 'fanuc'] as const) {
    const res = evaluateCamToolpathPanel(doc, {
      ...CAM_TOOLPATH_DEFAULTS,
      presetId: 'active-doc-contour',
      toolDiaMM: 6,
      dialect,
    });
    assert.equal(res.valid, true, `${dialect} failed: ${res.error}`);
    const helixOp = res.toolpaths.find((tp) => tp.operation === 'helix-bore');
    assert.ok(helixOp, `${dialect}: expected helix-bore toolpath for Ø8 hole with D6 flat endmill`);
    assert.equal(res.toolpaths.some((tp) => tp.operation === 'drill'), false, `${dialect}: must never emit OP: drill with D6 flat endmill for Ø8 hole`);
    assert.ok(!res.gcode.includes('OP: drill'), `${dialect}: G-code must not contain undersize OP: drill`);

    // Verify helical orbit radius around hole center (30, 16) is exact R = 1.0 mm (within 0.01 mm)
    const feedRadii = helixOp!.moves
      .filter((m) => m.kind === 'feed')
      .map((m) => Math.hypot(m.x - 30, m.y - 16))
      .filter((r) => r > 0.1);
    assert.ok(feedRadii.length >= 24, `${dialect}: expected >= 24 helical interpolation feed moves`);
    const maxRadius = Math.max(...feedRadii);
    const minRadius = Math.min(...feedRadii);
    assert.ok(Math.abs(maxRadius - 1.0) < 0.01, `${dialect}: expected max helix radius 1.0 mm, got ${maxRadius}`);
    assert.ok(Math.abs(minRadius - 1.0) < 0.01, `${dialect}: expected min helix radius 1.0 mm, got ${minRadius}`);

    // Release gate must pass cleanly for the exact helical-bore program
    const verified = res.buildReleaseArtifact();
    assert.equal(verified.policyState, 'releasable');
    assert.equal(verified.notForProduction, false);
  }

  // 2. Release gate MUST reject any OP: drill using a flat-endmill or where |holeD - toolD| > 0.05 mm
  const cutParams = {
    spindleRpm: 12000,
    feedRateMMPerMin: 1800,
    plungeRateMMPerMin: 400,
    safeZMM: 12,
    retractZMM: 4,
    stepdownMM: 2.5,
  };
  const undersizeEndmillDrill = generateDrillToolpath(
    { number: 1, kind: 'flat-endmill', diameterMM: 6, flutes: 3, fluteLengthMM: 20 },
    cutParams,
    { holes: [[30, 16]], topZMM: 0, bottomZMM: -8, peckDepthMM: 2.5 },
  );
  assert.throws(
    () => emitStudioGatedGCode({
      toolpaths: [undersizeEndmillDrill],
      dialect: 'grbl',
      programName: 'BAD_ENDMILL_DRILL',
      mode: 'release',
      clearance: { holes: [{ center: [30, 16], diameterMM: 8 }] },
    }),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
    'Release gate must refuse OP: drill with flat-endmill',
  );

  const mismatchedDrill = generateDrillToolpath(
    { number: 2, kind: 'drill', diameterMM: 6, flutes: 2, fluteLengthMM: 25 },
    cutParams,
    { holes: [[30, 16]], topZMM: 0, bottomZMM: -8, peckDepthMM: 2.5 },
  );
  assert.throws(
    () => emitStudioGatedGCode({
      toolpaths: [mismatchedDrill],
      dialect: 'grbl',
      programName: 'BAD_DIAMETER_DRILL',
      mode: 'release',
      clearance: { holes: [{ center: [30, 16], diameterMM: 8 }] },
    }),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
    'Release gate must refuse OP: drill when |holeD - toolD| > 0.05 mm',
  );
});

test('2.5D Milling active-doc-contour skips undersized internal holes (Ø6 < Ø16 tool) with warning while machining outer + Ø18 hole (#1676)', () => {
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [130, 36] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [65, 18], radius: 9 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [110, 18], radius: 3 });

  const res = evaluateCamToolpathPanel(
    doc,
    {
      ...CAM_TOOLPATH_DEFAULTS,
      presetId: 'active-doc-contour',
      toolDiaMM: 16,
      dialect: 'grbl',
    },
    'ko',
  );
  assert.equal(res.valid, true, `Expected valid toolpath with skipped Ø6 hole, got error: ${res.error}`);
  assert.equal(res.error, null);
  assert.equal(res.detectedHoles.length, 2);
  assert.equal(res.machinableHoles.length, 1);
  assert.equal(res.skippedHoles.length, 1);
  assert.ok(Math.abs(res.machinableHoles[0].diameterMM - 18) < 0.5);
  assert.ok(Math.abs(res.skippedHoles[0].diameterMM - 6) < 0.5);
  assert.ok(res.skippedHolesWarning, 'Expected localized warning for skipped undersized hole');
  assert.match(res.skippedHolesWarning!, /내부 홀 1개/);
  assert.match(res.skippedHolesWarning!, /Ø6\.0 mm/);
  assert.match(res.skippedHolesWarning!, /Ø16\.0 mm/);
  assert.match(res.skippedHolesWarning!, /Ø5\.0 mm/);
  assert.ok(res.gcode.includes('X65') && res.gcode.includes('Y18'), 'Expected machinable Ø18 hole in G-code');
  assert.ok(!res.gcode.includes('X110'), 'Skipped Ø6 hole must not be drilled with oversized tool');
});

test('#1808 CAM Beta defaults to active-doc-contour for solid docs and localizes root-part-only status in KO', () => {
  assert.equal(resolveDefaultCamOpPresetId(emptyDoc()), 'pocket-mold-cavity');
  const bracket = makeBracketDocWithHole();
  assert.equal(resolveDefaultCamOpPresetId(bracket), 'active-doc-contour');

  const koT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof humanizeCamStatusMessage>[1];
  const localized = humanizeCamStatusMessage(
    'The CNC preview supports the root part. Placed assemblies are not supported.',
    koT,
  );
  assert.ok(localized && localized.includes('루트 파트'), `Expected Korean CAM status, got: ${localized}`);
});

test('#2054: CAM preview export notifies, hashes/URIs collapse in details, and 2.5D params wire local undo/redo', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const studioRoot = path.resolve(import.meta.dirname, '..');
  const gateSrc = readFileSync(path.join(studioRoot, 'src/ui/StudioGcodeGateBar.tsx'), 'utf8');
  assert.match(gateSrc, /handleDownloadPreview[\s\S]{0,400}notifyExportComplete\(previewArtifact\)/);
  assert.match(gateSrc, /<details[^>]*data-gcode-gate-hashes="true"/);

  const mfgSrc = readFileSync(path.join(studioRoot, 'src/ui/ManufactureWorkspacePanel.tsx'), 'utf8');
  assert.match(mfgSrc, /<details[^>]*>[\s\S]{0,300}mfg\.print\.uriDetails[\s\S]{0,300}uriPreview/);

  const cam25dSrc = readFileSync(path.join(studioRoot, 'src/ui/CamToolpath25dSection.tsx'), 'utf8');
  assert.match(cam25dSrc, /camUndoRef/);
  assert.match(cam25dSrc, /recordCamParamChange\('stepdownMM'/);
  assert.match(cam25dSrc, /cam25d\.undo\.undone/);
});

test('#1999: validateCamStockBlockDraft enforces 1..2000 mm bounds and splitGcodeLines ignores trailing newline', async () => {
  const {
    CAM_STOCK_DIM_LIMITS,
    validateCamStockBlockDraft,
    splitGcodeLines,
  } = await import('../src/cam/camCutParamValidation');

  assert.equal(CAM_STOCK_DIM_LIMITS.minMm, 1);
  assert.equal(CAM_STOCK_DIM_LIMITS.maxMm, 2000);

  const ok = validateCamStockBlockDraft(['80', '48', '16']);
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.parsed, [80, 48, 16]);
  assert.deepEqual(ok.invalidAxes, []);

  const badZ = validateCamStockBlockDraft(['80', '48', '999999']);
  assert.equal(badZ.valid, false);
  assert.equal(badZ.parsed, null);
  assert.deepEqual(badZ.invalidAxes, ['Z']);

  const badNeg = validateCamStockBlockDraft(['-1', '0', '']);
  assert.equal(badNeg.valid, false);
  assert.deepEqual(badNeg.invalidAxes, ['X', 'Y', 'Z']);

  assert.deepEqual(splitGcodeLines('G0 Z5\nM30\n'), ['G0 Z5', 'M30']);
  assert.deepEqual(splitGcodeLines('G0 Z5\r\nM30\r\n'), ['G0 Z5', 'M30']);
  assert.deepEqual(splitGcodeLines(''), []);
});

test('#2009: CamPanel clarifies base B-Rep preview block count vs active setup ops and uses readable accent text', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const camPanelSrc = readFileSync(
    path.resolve(import.meta.dirname, '../src/viewport/CamPanel.tsx'),
    'utf8',
  );
  assert.ok(camPanelSrc.includes('data-cam-readout-pipeline-note="true"'));
  assert.ok(camPanelSrc.includes("t('cam.readout.basePreviewNote'"));
  assert.ok(camPanelSrc.includes('text-[var(--studio-accent-text)]'));

  // Regression guard: studioI18n uses single braces `{var}`, never `{{var}}`.
  const stockErrKo = studioT('ko', 'cam.stock.invalidRange', { axes: 'Z', min: 1, max: 2000 });
  assert.equal(stockErrKo, '소재 치수(Z)는 1~2000 mm 사이여야 합니다.');
  const noteKo = studioT('ko', 'cam.readout.basePreviewNote', { total: 433, ops: 3 });
  assert.equal(noteKo, '기본 B-Rep 프리뷰 기준(433블록). 활성 셋업 연산 3건은 상단 예상 시간·제거량에 합산됩니다.');
  const stockErrEn = studioT('en', 'cam.stock.invalidRange', { axes: 'Z', min: 1, max: 2000 });
  assert.equal(stockErrEn, 'Stock dimensions (Z) must be between 1 and 2000 mm.');
  const noteEn = studioT('en', 'cam.readout.basePreviewNote', { total: 433, ops: 3 });
  assert.equal(noteEn, 'Base B-Rep preview (433 blocks). 3 active setup ops are aggregated in time & volume above.');
});

test('#1999: CAM 2.5D & Cost quote commit to StudioDoc.machining for global Undo/Redo, max-clamp banner survives blur, and splitGcodeLines excludes blank lines', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const { splitGcodeLines } = await import('../src/cam/camCutParamValidation');
  const { readDocCam25d, readDocCostQuote, withDocCamSetup, withDocCamStock } = await import('../src/cam/camDocSetup');

  // 1. splitGcodeLines excludes trailing & internal empty lines
  assert.deepEqual(splitGcodeLines('G90\n\nG0 Z5\nM30\n\n'), ['G90', 'G0 Z5', 'M30']);

  // 2. CAM 2.5D and Cost Quote persist cleanly in StudioDoc.machining for global Undo/Redo (#1422 / #1999)
  const baseDoc = { version: 1, nodes: [] } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  assert.equal(readDocCam25d(baseDoc), null);
  assert.equal(readDocCostQuote(baseDoc), null);

  const doc1 = withDocCamSetup(baseDoc, {
    cam25d: {
      presetId: 'active-doc-contour',
      toolDiaMM: 8,
      spindleRpm: 15000,
      feedMMPerMin: 1200,
      stepdownMM: 1.5,
      stepoverPct: 45,
      dialect: 'fanuc',
    },
  });
  const doc2 = withDocCamSetup(doc1, {
    costQuote: {
      material: 'aluminum-6061',
      quantity: 250,
      toleranceTier: 'precision',
    },
  });
  assert.equal(readDocCam25d(doc2)?.toolDiaMM, 8);
  assert.equal(readDocCam25d(doc2)?.dialect, 'fanuc');
  assert.equal(readDocCostQuote(doc2)?.quantity, 250);
  assert.equal(readDocCostQuote(doc2)?.material, 'aluminum-6061');
  assert.equal(readDocCostQuote(doc2)?.toleranceTier, 'precision');

  // Stock update preserves both cam25d and costQuote
  const doc3 = withDocCamStock(doc2, {
    allowance: 2,
    stock: [{ id: 'b1', kind: 'block', size: [80, 48, 16], source: 'Custom' }],
  });
  assert.equal(readDocCam25d(doc3)?.toolDiaMM, 8);
  assert.equal(readDocCostQuote(doc3)?.quantity, 250);
  // Clearing stock keeps cam25d & costQuote intact
  const doc4 = withDocCamStock(doc3, null);
  assert.equal(readDocCam25d(doc4)?.toolDiaMM, 8);
  assert.equal(readDocCostQuote(doc4)?.quantity, 250);

  // Corrupted / array / partial / NaN / out-of-range doc.machining payloads return null cleanly
  const badCam25dPayloads: unknown[] = [
    [],
    'bad',
    { presetId: 'active-doc-contour', toolDiaMM: Number.NaN },
    { presetId: 'bogus', toolDiaMM: 8, spindleRpm: 15000, feedMMPerMin: 1200, stepdownMM: 1.5, stepoverPct: 45, dialect: 'grbl' },
    { presetId: 'active-doc-contour', toolDiaMM: 999, spindleRpm: 15000, feedMMPerMin: 1200, stepdownMM: 1.5, stepoverPct: 45, dialect: 'grbl' },
    { presetId: 'active-doc-contour', toolDiaMM: 8, spindleRpm: 15000, feedMMPerMin: 1200, stepdownMM: 1.5, stepoverPct: 45, dialect: 'invalid' },
  ];
  for (const bad of badCam25dPayloads) {
    const corruptedDoc = { version: 1, nodes: [], machining: { version: 1, cam25d: bad } } as unknown as import('@barocss/cad-model/doc').StudioDoc;
    assert.equal(readDocCam25d(corruptedDoc), null, `expected null for corrupted cam25d: ${JSON.stringify(bad)}`);
  }
  const badCostPayloads: unknown[] = [
    [],
    { quantity: Number.NaN },
    { material: 'aluminum-6061', quantity: 0, toleranceTier: 'precision' },
    { material: 'aluminum-6061', quantity: 10.5, toleranceTier: 'precision' },
    { material: 'unknown-alloy', quantity: 50, toleranceTier: 'precision' },
    { material: 'aluminum-6061', quantity: 50, toleranceTier: 'ultra' },
  ];
  for (const bad of badCostPayloads) {
    const corruptedDoc = { version: 1, nodes: [], machining: { version: 1, costQuote: bad } } as unknown as import('@barocss/cad-model/doc').StudioDoc;
    assert.equal(readDocCostQuote(corruptedDoc), null, `expected null for corrupted costQuote: ${JSON.stringify(bad)}`);
  }

  // 3. CamBoundedNumberInput preserves clamp notice across onBlur/Enter and StudioInspectorColumn wires global commit
  const studioRoot = path.resolve(import.meta.dirname, '..');
  const boundedSrc = readFileSync(path.join(studioRoot, 'src/ui/CamBoundedNumberInput.tsx'), 'utf8');
  assert.match(boundedSrc, /clampedDuringEditRef/);
  const colSrc = readFileSync(path.join(studioRoot, 'src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(colSrc, /onCommitCam25d=/);
  assert.match(colSrc, /onCommitCostQuote=/);
});
