import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc } from '@barocss/cad-model/doc';
import { applyDirectEditToHistory, evaluateDoc } from '@barocss/cad-model/engine';
import {
  PUSH_PULL_STEP_PRESETS,
  findPromotableDirectNodes,
  listDocumentOutputKeys,
  listOutputFaceOptions,
  runDirectPushPull,
  runFreezeHistory,
  runPromoteDirectNode,
} from '../src/ui/directHistoryBridgePanelModel';

test('Hybrid Direct-to-History Bridge supports coalescing push-pull, promote to parameter & lossless base-feature freeze', () => {
  assert.ok(PUSH_PULL_STEP_PRESETS.length >= 4);

  const doc = starterDoc();
  const outputs = listDocumentOutputKeys(doc);
  assert.ok(outputs.length >= 1);
  const outKey = outputs[0];

  const faces = listOutputFaceOptions(doc, outKey);
  assert.ok(faces.length >= 2, 'starter Bracket-01 should expose multiple planar faces');
  const topFace = faces.find((f) => f.label === 'Top face') ?? faces[0];

  // 1. Apply first push-pull (+2 mm)
  const first = runDirectPushPull(doc, {
    outputKey: outKey,
    faceName: topFace.nativeName,
    distance: 2,
  });
  assert.equal(first.outcome, 'appended');
  assert.equal(first.doc.nodes.length, doc.nodes.length + 1);

  // 2. Apply second push-pull (+3 mm) on the exact same face -> coalesces into 1 node (total +5 mm)!
  const second = runDirectPushPull(first.doc, {
    outputKey: outKey,
    faceName: topFace.nativeName,
    distance: 3,
  });
  assert.equal(second.outcome, 'coalesced');
  assert.equal(second.doc.nodes.length, first.doc.nodes.length);

  // 3. Apply a numeric edge chamfer & promote it to a live named parameter C_CHF_1
  const chamfered = applyDirectEditToHistory(
    second.doc,
    { kind: 'chamfer-edges', outputKey: outKey, edges: ['n1.side0|n1.top'], distance: 1.5 },
    { validateEval: true },
  );
  const promotable = findPromotableDirectNodes(chamfered.doc);
  assert.equal(promotable.length, 1);
  assert.equal(promotable[0].defaultParamName, 'C_CHF_1');

  const promoted = runPromoteDirectNode(chamfered.doc, promotable[0].index, 'C_CHF_1');
  assert.equal(promoted.parameters.C_CHF_1, 1.5);
  assert.equal(findPromotableDirectNodes(promoted).length, 0);

  // 4. Freeze History into 1 exact lossless base-feature B-rep
  const beforeEval = evaluateDoc(promoted, 1, 6, false);
  assert.equal(beforeEval.ok, true, beforeEval.ok ? '' : JSON.stringify(beforeEval.error));
  const frozen = runFreezeHistory(promoted, outKey);
  assert.equal(frozen.doc.nodes.length, 1);
  assert.equal(frozen.doc.nodes[0].kind, 'base-feature');

  const afterEval = evaluateDoc(frozen.doc, 2, 6, false);
  assert.equal(afterEval.ok, true);
  if (beforeEval.ok && afterEval.ok) {
    const vBefore = beforeEval.bodies[0].volume ?? 0;
    const vAfter = afterEval.bodies[0].volume ?? 0;
    assert.ok(Math.abs(vAfter - vBefore) < 1e-2, `frozen B-rep volume must match (${vBefore} vs ${vAfter})`);
  }
});


test('#1574 single-body commutative reorder, partial History Freeze/Unfreeze, and rollback insert undo toast label', async () => {
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const {
    canReorderFeatureSmart,
    canUnfreezeHistoryNode,
    freezeHistoryAtNode,
    reorderFeatureSmart,
    unfreezeHistoryNode,
  } = await import('../src/app/historyReorderAndFreeze');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  const baseDoc = {
    parameters: {},
    nodes: [
      { kind: 'sketch' as const, profile: 'rectangle' as const, min: [0, 0] as [number, number], max: [60, 40] as [number, number] },
      { kind: 'extrude' as const, sketch: 0, height: 20 },
      { kind: 'fillet' as const, parent: { node: 1, side: 'solid' as const }, edges: ['n1.side0|n1.top'], radius: 4 },
      { kind: 'hole' as const, parent: { node: 2, side: 'solid' as const }, face: 'n1.top', center: [30, 20] as [number, number], radius: 5, through: true },
      { kind: 'chamfer' as const, parent: { node: 3, side: 'solid' as const }, edges: ['n1.bottom|n1.side0'], distance: 2 },
    ],
  };

  // 1. Reordering independent Hole (#3) before Fillet (#2) on the same box must succeed!
  assert.equal(canReorderFeatureSmart(baseDoc, 3, -1), true, 'independent Hole should be reorderable before Fillet');
  const reordered = reorderFeatureSmart(baseDoc, 3, -1);
  assert.ok('doc' in reordered, `reorder failed: ${'error' in reordered ? reordered.error : ''}`);
  assert.equal(reordered.doc.nodes[2]?.kind, 'hole');
  assert.equal(reordered.doc.nodes[3]?.kind, 'fillet');
  const evalReordered = evaluatePart(reordered.doc);
  assert.ok(evalReordered.ok, `reordered doc failed evaluation: ${!evalReordered.ok ? evalReordered.error.detail : ''}`);

  // 2. Partial History Freeze at #3 (Hole) keeps #4 (Chamfer) live and supports Unfreeze!
  const frozen = freezeHistoryAtNode(baseDoc, 3);
  assert.ok('doc' in frozen, `freeze failed: ${'error' in frozen ? frozen.error : ''}`);
  assert.equal(frozen.frozenCount, 4);
  assert.equal(frozen.doc.nodes.length, 2, 'nodes 0..3 collapsed to 1 frozen base-feature + downstream chamfer preserved');
  assert.equal(frozen.doc.nodes[0]?.kind, 'base-feature');
  assert.equal(frozen.doc.nodes[1]?.kind, 'chamfer');
  assert.equal(canUnfreezeHistoryNode(frozen.doc, 0), true);
  assert.equal(describeHistoryAction(baseDoc, frozen.doc, 'ko'), '히스토리 동결');

  const unfrozen = unfreezeHistoryNode(frozen.doc, 0);
  assert.ok('doc' in unfrozen, `unfreeze failed: ${'error' in unfrozen ? unfrozen.error : ''}`);
  assert.equal(unfrozen.doc.nodes.length, 5, 'unfreeze restores all 5 original parametric nodes');
  assert.equal(unfrozen.doc.nodes[3]?.kind, 'hole');
  assert.equal(unfrozen.doc.nodes[4]?.kind, 'chamfer');
  assert.equal(describeHistoryAction(frozen.doc, unfrozen.doc, 'ko'), '히스토리 동결 해제');

  // 3. Rollback mid-history insertion undo toast describes the inserted Hole, NOT tail Chamfer!
  const withRollbackInsert = {
    parameters: {},
    nodes: [
      baseDoc.nodes[0],
      baseDoc.nodes[1],
      { kind: 'hole' as const, parent: { node: 1, side: 'solid' as const }, face: 'n1.top', center: [12, 12] as [number, number], radius: 3, through: true },
      { ...baseDoc.nodes[2], parent: { node: 2, side: 'solid' as const } },
      { ...baseDoc.nodes[3], parent: { node: 3, side: 'solid' as const } },
      { ...baseDoc.nodes[4], parent: { node: 4, side: 'solid' as const } },
    ],
  };
  const labelKo = describeHistoryAction(baseDoc, withRollbackInsert, 'ko');
  assert.match(labelKo, /구멍/, `expected inserted Hole label in Korean, got: ${labelKo}`);
  assert.doesNotMatch(labelKo, /모따기/, `must NOT report tail Chamfer label, got: ${labelKo}`);
});

test('formatDirectBridgeError resolves KO/EN messages via JSON i18n shards with zero inline locale branching', async () => {
  const { formatDirectBridgeError } = await import('../src/ui/directHistoryBridgePanelModel');
  assert.equal(formatDirectBridgeError('', 'ko'), '직접 모델링 작업을 적용할 수 없습니다.');
  assert.equal(formatDirectBridgeError('', 'en'), 'Could not apply direct edit.');
  assert.equal(
    formatDirectBridgeError(new Error('Push/pull distance must be a non-zero number.'), 'ko'),
    '밀기/당기기 거리는 0이 아닌 숫자여야 합니다.',
  );
  assert.equal(
    formatDirectBridgeError(new Error('Select an output body first.'), 'ko'),
    '먼저 대상 바디를 선택하세요.',
  );
  assert.equal(
    formatDirectBridgeError(new Error('Select a planar face to push/pull.'), 'ko'),
    '밀기/당기기를 적용할 평면을 선택하세요.',
  );
  assert.equal(
    formatDirectBridgeError(
      new Error('Direct-to-History edit failed evaluation: {"detail":"[VALUE] distance must be a finite nonzero native length"}'),
      'ko',
    ),
    '면 오프셋 거리가 허용 범위를 벗어났습니다. 0이 아닌 유한한 길이(mm)를 입력하세요.',
  );
});
