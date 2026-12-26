import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { BUILTIN_CAM_TOOL_ENTRIES } from '@barocss/cad-cae/cam';
import { emptyDoc } from '@barocss/cad-model/doc';
import {
  CAM_25D_PARAM_LIMITS,
  CAM_DRILL_PARAM_LIMITS,
  CAM_LACE_PARAM_LIMITS,
  clampCamNumericInput,
  detectStockThroughCutViolations,
} from '../src/cam/camCutParamValidation';
import {
  readDocCamCustomTools,
  readDocCamOperations,
  readDocStockHeightMm,
  withDocCamSetup,
  withDocCamStock,
} from '../src/cam/camDocSetup';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import {
  nextFreeCamToolNumber,
  validateCustomCamToolDraft,
  CAM_OPERATION_KINDS,
  addCamOperation,
  createCustomCamToolEntry,
  createDefaultCamOperations,
  evaluateCamPipelineAtProgress,
  findActiveOperationSegment,
  getCamOperationTools,
  moveCamOperation,
  parseDefaultCamOperationName,
  removeCamOperation,
  removeCustomCamTool,
  resolveCamOperationTool,
  resolveOperationJumpMoveIndex,
  runCamOperationPipeline,
  toggleCamOperation,
  updateCamOperation,
  upsertCustomCamTool,
} from '../src/ui/camOperationsModel';

test('default CAM setup starts with Roughing + Drill + Finishing and supports add/reorder/toggle/remove', () => {
  const initial = createDefaultCamOperations();
  assert.equal(initial.length, 3);
  assert.deepEqual(
    initial.map((o) => o.kind),
    ['roughing', 'drill', 'finishing'],
  );
  assert.ok(initial.every((o) => o.enabled));

  // Add pocket and contour operations
  const withPocket = addCamOperation(initial, 'pocket');
  assert.equal(withPocket.length, 4);
  assert.equal(withPocket[3].kind, 'pocket');

  const withContour = addCamOperation(withPocket, 'contour', 'Outer Contour');
  assert.equal(withContour.length, 5);
  assert.equal(withContour[4].kind, 'contour');
  assert.equal(withContour[4].name, 'Outer Contour');

  // Reorder up/down
  const movedUp = moveCamOperation(withContour, withContour[3].id, 'up');
  assert.equal(movedUp[2].id, withContour[3].id);
  assert.equal(movedUp[3].id, withContour[2].id);

  const movedDown = moveCamOperation(movedUp, movedUp[0].id, 'down');
  assert.equal(movedDown[1].id, movedUp[0].id);

  // Out-of-bounds moves are no-ops
  const topNoop = moveCamOperation(movedDown, movedDown[0].id, 'up');
  assert.deepEqual(
    topNoop.map((o) => o.id),
    movedDown.map((o) => o.id),
  );

  // Toggle enabled
  const toggled = toggleCamOperation(movedDown, movedDown[0].id);
  assert.equal(toggled[0].enabled, false);

  // Delete operation
  const removed = removeCamOperation(toggled, toggled[4].id);
  assert.equal(removed.length, 4);
  assert.ok(removed.every((o) => o.id !== toggled[4].id));
});

test('CAM operations bind to real @barocss/cad-cae tool library presets and support tool switching', () => {
  const tools = getCamOperationTools();
  assert.ok(tools.length >= BUILTIN_CAM_TOOL_ENTRIES.length);
  for (const builtin of BUILTIN_CAM_TOOL_ENTRIES) {
    const resolved = resolveCamOperationTool(builtin.id);
    assert.equal(resolved.id, builtin.id);
    assert.equal(resolved.diameterMM, builtin.diameterMM);
  }

  const ops = createDefaultCamOperations();
  const ballTool = tools.find((t) => t.kind === 'ball-nose') ?? tools[0];
  const updated = updateCamOperation(ops, ops[0].id, {
    toolId: ballTool.id,
    depthMm: 9,
    stepoverMm: 2.2,
    stepdownMm: 1.5,
  });
  assert.equal(updated[0].toolId, ballTool.id);
  assert.equal(updated[0].depthMm, 9);
  assert.equal(updated[0].stepoverMm, 2.2);
  assert.equal(updated[0].stepdownMm, 1.5);

  // Non-finite numeric updates are ignored safely
  const safe = updateCamOperation(updated, updated[0].id, {
    depthMm: Number.NaN,
    stepoverMm: Number.POSITIVE_INFINITY,
  });
  assert.equal(safe[0].depthMm, 9);
  assert.equal(safe[0].stepoverMm, 2.2);
});

test('pipeline computes contiguous timeline segments and jump-to-operation move indices', () => {
  const ops = createDefaultCamOperations();
  const result = runCamOperationPipeline(ops, { widthMm: 80, lengthMm: 48, heightMm: 16 });

  assert.equal(result.enabledCount, 3);
  assert.equal(result.segments.length, 3);
  assert.ok(result.totalMoves > 0);
  assert.ok(result.totalEstimatedTimeS > 0);
  assert.ok(result.pipelineJob !== null, 'Expected canonical @barocss/cad-cae CamPipelineJob');
  assert.equal(result.pipelineJob?.schema, 'barocss-cam-job-v1');

  // Segments partition [0, totalMoves] contiguously
  assert.equal(result.segments[0].startMoveIndex, 0);
  assert.equal(result.segments[0].startFraction, 0);
  for (let i = 0; i < result.segments.length; i++) {
    const seg = result.segments[i];
    assert.ok(seg.startMoveIndex >= 0);
    assert.ok(seg.startMoveIndex <= seg.endMoveIndex);
    assert.ok(seg.endMoveIndex <= result.totalMoves);
    assert.ok(seg.startFraction >= 0 && seg.startFraction <= seg.endFraction && seg.endFraction <= 1);
    if (i > 0) {
      assert.equal(seg.startMoveIndex, result.segments[i - 1].endMoveIndex);
    }
  }
  const last = result.segments[result.segments.length - 1];
  assert.equal(last.endMoveIndex, result.totalMoves);
  assert.equal(last.endFraction, 1);

  // Jump-to-operation maps cleanly onto arbitrary playback scrubber counts
  const playbackMoves = 500;
  const jump0 = resolveOperationJumpMoveIndex(result.segments[0], playbackMoves);
  const jump1 = resolveOperationJumpMoveIndex(result.segments[1], playbackMoves);
  const jump2 = resolveOperationJumpMoveIndex(result.segments[2], playbackMoves);
  assert.equal(jump0, 0);
  assert.ok(jump1 > jump0 && jump1 < playbackMoves);
  assert.ok(jump2 > jump1 && jump2 < playbackMoves);

  // Active segment lookup matches segment boundaries
  assert.equal(findActiveOperationSegment(result.segments, 0)?.opId, result.segments[0].opId);
  assert.equal(
    findActiveOperationSegment(result.segments, (result.segments[1].startFraction + result.segments[1].endFraction) / 2)?.opId,
    result.segments[1].opId,
  );
  assert.equal(findActiveOperationSegment(result.segments, 1)?.opId, last.opId);
});

test('cumulative in-process stock is strictly monotonic across all 5 op kinds and disabled ops remove 0 stock', () => {
  let ops = createDefaultCamOperations();
  ops = addCamOperation(ops, 'pocket');
  ops = addCamOperation(ops, 'contour');
  assert.equal(new Set(ops.map((o) => o.kind)).size, CAM_OPERATION_KINDS.length);

  const allEnabled = runCamOperationPipeline(ops, { widthMm: 80, lengthMm: 48, heightMm: 16 });
  assert.equal(allEnabled.initialStockVolumeMm3, 80 * 48 * 16);
  assert.ok(allEnabled.totalRemovedVolumeMm3 > 0);
  assert.ok(allEnabled.totalRemovalRatio > 0 && allEnabled.totalRemovalRatio <= 1);

  let prevStock = allEnabled.initialStockVolumeMm3;
  for (const ev of allEnabled.operations) {
    assert.equal(ev.stockVolumeBeforeMm3, prevStock);
    assert.ok(ev.stockVolumeAfterMm3 >= 0);
    assert.ok(ev.stockVolumeAfterMm3 <= ev.stockVolumeBeforeMm3);
    assert.ok(Math.abs(ev.removedVolumeMm3 - (ev.stockVolumeBeforeMm3 - ev.stockVolumeAfterMm3)) < 1e-6);
    prevStock = ev.stockVolumeAfterMm3;
  }
  assert.equal(allEnabled.finalStockVolumeMm3, prevStock);

  // Disable Drill + Pocket and verify disabled ops remove 0 stock and preserve stock volume
  let withDisabled = toggleCamOperation(ops, ops[1].id);
  withDisabled = toggleCamOperation(withDisabled, ops[3].id);
  const partial = runCamOperationPipeline(withDisabled, { widthMm: 80, lengthMm: 48, heightMm: 16 });
  assert.equal(partial.enabledCount, 3);
  assert.equal(partial.segments.length, 3);

  for (const idx of [1, 3]) {
    const ev = partial.operations[idx];
    assert.equal(ev.op.enabled, false);
    assert.equal(ev.removedVolumeMm3, 0);
    assert.equal(ev.stockVolumeAfterMm3, ev.stockVolumeBeforeMm3);
    assert.equal(ev.segment, null);
  }
});

test('manufacture-cam i18n EN/KO shards maintain 100% key and placeholder parity under 40 KB', () => {
  const enPath = resolve(process.cwd(), 'src/i18n/locales/en/manufacture-cam.json');
  const koPath = resolve(process.cwd(), 'src/i18n/locales/ko/manufacture-cam.json');
  assert.ok(statSync(enPath).size < 40 * 1024, 'EN manufacture-cam.json must stay under 40 KB');
  assert.ok(statSync(koPath).size < 40 * 1024, 'KO manufacture-cam.json must stay under 40 KB');

  const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(koKeys, enKeys, 'EN and KO manufacture-cam.json must have identical keys');

  const opKeys = enKeys.filter((k) => k.startsWith('cam.ops.'));
  assert.ok(opKeys.length >= 20, 'Expected cam.ops.* i18n keys');

  const placeholders = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
  for (const key of opKeys) {
    assert.deepEqual(
      placeholders(ko[key]),
      placeholders(en[key]),
      `Placeholder mismatch for i18n key ${key}`,
    );
  }
});

test('CAM setup edits persist in StudioDoc.machining for Undo/Redo and preserve stock (#1422)', () => {
  const base = emptyDoc();
  const withStock = withDocCamStock(base, {
    allowance: 2,
    stock: [{ id: 'studio-auto-block', kind: 'block', size: [74, 42, 14], source: 'Studio Auto Stock' }],
  });
  assert.equal(readDocStockHeightMm(withStock), 14);

  const ops0 = readDocCamOperations(withStock);
  assert.equal(ops0.length, 3);

  // 1. Tool switch
  const tools = getCamOperationTools();
  const ops1 = updateCamOperation(ops0, ops0[0].id, { toolId: tools[1].id });
  const doc1 = withDocCamSetup(withStock, { operations: ops1 });
  assert.equal(readDocCamOperations(doc1)[0].toolId, tools[1].id);
  assert.equal(readDocStockHeightMm(doc1), 14, 'Stock must remain intact after CAM op edit');

  // 2. Add Pocket
  const ops2 = addCamOperation(ops1, 'pocket');
  const doc2 = withDocCamSetup(doc1, { operations: ops2 });
  assert.equal(readDocCamOperations(doc2).length, 4);

  // 3. Edit depth
  const ops3 = updateCamOperation(ops2, ops2[3].id, { depthMm: 12 });
  const doc3 = withDocCamSetup(doc2, { operations: ops3 });
  assert.equal(readDocCamOperations(doc3)[3].depthMm, 12);

  // 4. Delete operation
  const ops4 = removeCamOperation(ops3, ops3[3].id);
  const doc4 = withDocCamSetup(doc3, { operations: ops4 });
  assert.equal(readDocCamOperations(doc4).length, 3);

  // History action label localizes cleanly in EN and KO
  assert.equal(describeHistoryAction(doc1, doc2, 'en'), 'CAM Setup');
  assert.equal(describeHistoryAction(doc1, doc2, 'ko'), 'CAM 셋업');

  // Clearing stock preserves CAM operations
  const clearedStock = withDocCamStock(doc2, null);
  assert.equal(readDocStockHeightMm(clearedStock), null);
  assert.equal(readDocCamOperations(clearedStock).length, 4);
});

test('CAM numeric clamping, through-cut detection, and unified progress metrics (#1422)', () => {
  // Negative inputs ALWAYS clamp to min, never jumping to max or dropping '-'
  const negLaceDia = clampCamNumericInput('-5', CAM_LACE_PARAM_LIMITS.toolDiaMM, 6);
  assert.equal(negLaceDia.value, CAM_LACE_PARAM_LIMITS.toolDiaMM.min);
  assert.equal(negLaceDia.clamped, 'min');

  const negLaceStep = clampCamNumericInput('-5', CAM_LACE_PARAM_LIMITS.stepoverPct, 35);
  assert.equal(negLaceStep.value, CAM_LACE_PARAM_LIMITS.stepoverPct.min);
  assert.equal(negLaceStep.clamped, 'min');

  const negPeck = clampCamNumericInput('-5', CAM_DRILL_PARAM_LIMITS.peckDepthMM, 4.5);
  assert.equal(negPeck.value, 0);
  assert.equal(negPeck.clamped, 'min');

  // Over-max 2.5D inputs clamp cleanly to max
  assert.equal(clampCamNumericInput('60', CAM_25D_PARAM_LIMITS.toolDiaMM, 6).value, 16);
  assert.equal(clampCamNumericInput('120000', CAM_25D_PARAM_LIMITS.spindleRpm, 12000).value, 30000);
  assert.equal(clampCamNumericInput('18000', CAM_25D_PARAM_LIMITS.feedMMPerMin, 1800).value, 6000);
  assert.equal(clampCamNumericInput('450', CAM_25D_PARAM_LIMITS.stepoverPct, 45).value, 80);

  // Stock through-cut detection catches 60 mm depth on 14 mm stock
  const ops = updateCamOperation(createDefaultCamOperations(), 'op-1', { depthMm: 60 });
  const violations = detectStockThroughCutViolations(ops, 14);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].opId, 'op-1');
  assert.equal(violations[0].excessMm, 46);

  // Unified pipeline metrics at progress = 1.0 match pipeline totals identically (zero 50x mismatch)
  const pipeline = runCamOperationPipeline(ops, { widthMm: 74, lengthMm: 42, heightMm: 14 });
  assert.equal(pipeline.throughCutViolations.length, 1);
  const atEnd = evaluateCamPipelineAtProgress(pipeline, 1);
  assert.ok(Math.abs(atEnd.removedVolumeMm3 - pipeline.totalRemovedVolumeMm3) < 1e-6);
  assert.ok(Math.abs(atEnd.cutPct - pipeline.totalRemovalRatio * 100) < 1e-6);
  assert.ok(Math.abs(atEnd.elapsedTimeS - pipeline.totalEstimatedTimeS) < 1e-6);
  assert.equal(atEnd.remainingTimeS, 0);
});

test('custom CAM tools with flute length & holder specs round-trip via StudioDoc (#1423, #1424)', () => {
  const existing = getCamOperationTools();
  const custom = createCustomCamToolEntry(
    {
      name: 'Ø10 Deep Carbide',
      number: 9,
      kind: 'flat-endmill',
      diameterMM: 10,
      flutes: 4,
      fluteLengthMM: 32,
      overhangMM: 52,
      shankDiameterMM: 10,
      holderOuterDiameterMM: 36,
      holderLengthMM: 50,
    },
    existing,
  );
  assert.equal(custom.fluteLengthMM, 32);
  assert.equal(custom.overhangMM, 52);
  assert.equal(custom.holder?.diameterMM, 36);
  assert.equal(custom.holder?.lengthMM, 50);

  const nextCustomList = upsertCustomCamTool([], custom);
  const doc = withDocCamSetup(emptyDoc(), { customTools: nextCustomList });
  const restored = readDocCamCustomTools(doc);
  assert.equal(restored.length, 1);
  assert.equal(resolveCamOperationTool(custom.id, restored).name, 'Ø10 Deep Carbide');

  const removed = removeCustomCamTool(restored, custom.id);
  assert.equal(removed.length, 0);

  // Default operation names localize cleanly while custom names stay untouched (#1424)
  assert.deepEqual(parseDefaultCamOperationName({ kind: 'roughing', name: 'Roughing' }), {
    isDefault: true,
    suffix: '',
  });
  assert.deepEqual(parseDefaultCamOperationName({ kind: 'pocket', name: 'Pocket 2' }), {
    isDefault: true,
    suffix: ' 2',
  });
  assert.deepEqual(parseDefaultCamOperationName({ kind: 'contour', name: 'My Profile' }), {
    isDefault: false,
    suffix: '',
  });
});

test('#1740: atomic custom tool save + op assignment updates StudioDoc in a single commit and rejects negative diameter', () => {
  const existingTools = getCamOperationTools();
  const created = createCustomCamToolEntry(
    {
      name: 'Ø8 Custom Endmill',
      number: 5,
      kind: 'flat-endmill',
      diameterMM: 8,
      flutes: 3,
      fluteLengthMM: 24,
      overhangMM: 42,
      shankDiameterMM: 8,
      holderOuterDiameterMM: 32,
      holderLengthMM: 45,
    },
    existingTools,
  );
  const ops0 = createDefaultCamOperations();
  const nextTools = upsertCustomCamTool([], created);
  const nextOps = updateCamOperation(ops0, ops0[0]!.id, { toolId: created.id }, nextTools);
  const doc = withDocCamSetup(emptyDoc(), { customTools: nextTools, operations: nextOps });
  assert.equal(readDocCamCustomTools(doc).length, 1);
  assert.equal(readDocCamOperations(doc)[0]!.toolId, created.id);

  // Consecutive invalid negative inputs must always clamp to min with clamped === 'min'.
  const neg4 = clampCamNumericInput('-4', CAM_LACE_PARAM_LIMITS.toolDiaMM, 6);
  const neg2 = clampCamNumericInput('-2', CAM_LACE_PARAM_LIMITS.toolDiaMM, 2);
  assert.equal(neg4.value, CAM_LACE_PARAM_LIMITS.toolDiaMM.min);
  assert.equal(neg4.clamped, 'min');
  assert.equal(neg2.value, CAM_LACE_PARAM_LIMITS.toolDiaMM.min);
  assert.equal(neg2.clamped, 'min');
});

test('#1727: custom tool validator catches duplicate T#, negative diameter, flute>overhang, holder<shank and suggests free T#', () => {
  const existingTools = BUILTIN_CAM_TOOL_ENTRIES;
  const freeNum = nextFreeCamToolNumber(existingTools);
  assert.ok(!existingTools.some((t) => t.number === freeNum));

  const valid = validateCustomCamToolDraft(
    {
      name: '8mm 4F Carbide',
      number: freeNum,
      kind: 'flat-endmill',
      diameterMM: 8,
      flutes: 4,
      fluteLengthMM: 20,
      overhangMM: 60,
      shankDiameterMM: 8,
      holderOuterDiameterMM: 32,
      holderLengthMM: 45,
    },
    existingTools,
  );
  assert.equal(valid.ok, true);

  const dup = validateCustomCamToolDraft(
    {
      name: 'Dup',
      number: existingTools[0]!.number,
      kind: 'flat-endmill',
      diameterMM: 8,
      flutes: 4,
      fluteLengthMM: 20,
      overhangMM: 60,
      shankDiameterMM: 8,
      holderOuterDiameterMM: 32,
      holderLengthMM: 45,
    },
    existingTools,
  );
  assert.equal(dup.ok, false);
  assert.equal(dup.code, 'number_duplicate');
  assert.equal(dup.suggestedNumber, freeNum);

  const negDia = validateCustomCamToolDraft(
    {
      name: 'Neg',
      number: freeNum,
      kind: 'flat-endmill',
      diameterMM: -5,
      flutes: 3,
      fluteLengthMM: 20,
      overhangMM: 60,
      shankDiameterMM: 8,
    },
    existingTools,
  );
  assert.equal(negDia.ok, false);
  assert.equal(negDia.code, 'diameter_range');

  const fluteTooLong = validateCustomCamToolDraft(
    {
      name: 'Long flute',
      number: freeNum,
      kind: 'flat-endmill',
      diameterMM: 8,
      flutes: 3,
      fluteLengthMM: 60,
      overhangMM: 40,
      shankDiameterMM: 8,
    },
    existingTools,
  );
  assert.equal(fluteTooLong.ok, false);
  assert.equal(fluteTooLong.code, 'flute_gt_overhang');

  const holderSmall = validateCustomCamToolDraft(
    {
      name: 'Small holder',
      number: freeNum,
      kind: 'flat-endmill',
      diameterMM: 8,
      flutes: 3,
      fluteLengthMM: 20,
      overhangMM: 60,
      shankDiameterMM: 8,
      holderOuterDiameterMM: 5,
    },
    existingTools,
  );
  assert.equal(holderSmall.ok, false);
  assert.equal(holderSmall.code, 'holder_lt_shank');
});
