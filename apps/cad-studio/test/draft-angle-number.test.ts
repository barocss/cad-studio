import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_EDIT, editFields } from '@barocss/cad-model/app';
import { draftInputs } from '@barocss/cad-model/app/draftInputs';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { commandNumberRule, featureNumberInvalid, featureNumberBounds, featureNumberRange, historyNumberRule } from '../src/app/featureNumberInput';
import { augmentNodeEditorFields } from '../src/ui/NodeEditor';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary';
test('Draft and Edit Draft share the native open signed angle range', () => {
  for (const command of ['draft', DRAFT_EDIT]) {
    assert.equal(commandNumberRule(command, 'deg'), 'draft-angle');
    assert.equal(commandNumberRule(command, 'deg2'), 'draft-angle');
    assert.equal(commandNumberRule(command, 'neutral'), undefined);
  }
  for (const value of ['', 0, -0, -45, 45, -46, 46, NaN, Infinity, -Infinity]) assert.equal(featureNumberInvalid(value, 'draft-angle'), true);
  for (const value of [-44.999, -44.5, -44.25, -.001, .001, 44.25, 44.5, 44.999]) assert.equal(featureNumberInvalid(value, 'draft-angle'), false);
  assert.deepEqual(featureNumberBounds('draft-angle'), { min: -44, max: 44 });
  assert.match(featureNumberRange('draft-angle'), /excluding 0°/);
  const field = draftInputs().find(field => field.key === 'deg');
  assert.deepEqual(field?.kind === 'deg' ? [field.min, field.max] : undefined, [-45, 45]);
  assert.equal(commandNumberRule('fillet', 'tension'), 'open-unit');
});

test('#1315 Revolve Two-sided dynamic angle bounds reject out-of-range inputs and Shell thickness enforces positive rule', () => {
  const revRule = commandNumberRule('revolve', 'deg', undefined, { min: 1, max: 270 });
  assert.deepEqual(revRule, { rangeMin: 1, rangeMax: 270, unit: 'deg' });
  assert.equal(featureNumberInvalid(500, revRule!), true);
  assert.equal(featureNumberInvalid(-30, revRule!), true);
  assert.equal(featureNumberInvalid(0, revRule!), true);
  assert.equal(featureNumberInvalid(1, revRule!), false);
  assert.equal(featureNumberInvalid(270, revRule!), false);
  assert.deepEqual(featureNumberBounds(revRule), { min: 1, max: 270 });
  assert.match(featureNumberRange(revRule!, 'en'), /1°.*270°/);
  assert.match(featureNumberRange(revRule!, 'ko'), /1°.*270°/);

  assert.equal(commandNumberRule('shell', 't'), 'positive');
  assert.equal(featureNumberInvalid(-5, 'positive'), true);
  assert.equal(featureNumberInvalid(0, 'positive'), true);
  assert.equal(featureNumberInvalid(2.1, 'positive'), false);

  // #2047: revolve angle/angle2 aliases enforce 1..360° bounds instead of falling back to generic positive error
  for (const key of ['angle', 'angle2'] as const) {
    const aliasRule = commandNumberRule('revolve', key);
    assert.deepEqual(aliasRule, { rangeMin: 1, rangeMax: 360, unit: 'deg' });
    assert.equal(featureNumberInvalid(400, aliasRule!), true);
    assert.equal(featureNumberInvalid(180, aliasRule!), false);
    assert.deepEqual(historyNumberRule([{ kind: 'revolve', id: 'n0', sketch: 0, angle: 360, axis: 'z' } as unknown as ModelNode], 0, key), { rangeMin: 1, rangeMax: 360, unit: 'deg' });
  }

  // #2000: frame-miter weld end gap enforces 0..50 mm in HUD validation before Apply
  const miterGapRule = commandNumberRule('frame-miter', 'gap');
  assert.deepEqual(miterGapRule, { rangeMin: 0, rangeMax: 50, unit: 'mm' });
  assert.equal(featureNumberInvalid(-1, miterGapRule!), true);
  assert.equal(featureNumberInvalid(51, miterGapRule!), true);
  assert.equal(featureNumberInvalid(0, miterGapRule!), false);
  assert.equal(featureNumberInvalid(50, miterGapRule!), false);
});

test('History NodeEditor augments two-sided Draft deg2, Circular Pattern 2..64, Linear Pattern 2..24, Scale mode & Extrude chip label (#1314, #1330)', () => {
  const sketchNode: ModelNode = { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [40, 40] };
  const extrudeNode: ModelNode = { kind: 'extrude', id: 'n1', sketch: 0, height: 17.8, draft: 45 };
  const draftNode: ModelNode = {
    kind: 'draft',
    id: 'n2',
    parent: { node: 1, side: 'solid' },
    faces: ['n1.side0'],
    angle: 44,
    angle2: 5,
    pull: 'z',
    neutral: 15,
  };
  const circNode: ModelNode = {
    kind: 'circular-pattern',
    id: 'n3',
    parent: { node: 2, side: 'solid' },
    axis: 'z',
    count: 4,
    angle: 90,
  };
  const linNode: ModelNode = {
    kind: 'linear-pattern',
    id: 'n4',
    parent: { node: 3, side: 'solid' },
    axis: 'x',
    spacing: 20,
    count: 3,
  };
  const scaleNode: ModelNode = {
    kind: 'scale',
    id: 'n5',
    parent: { node: 4, side: 'solid' },
    factor: 1.5,
  };
  const nodes: ModelNode[] = [sketchNode, extrudeNode, draftNode, circNode, linNode, scaleNode];

  // 1. Two-sided Draft re-edit exposes deg2 and validates both deg & deg2
  assert.equal(historyNumberRule(nodes, 2, 'deg'), 'draft-angle');
  assert.equal(historyNumberRule(nodes, 2, 'deg2'), 'draft-angle');
  const draftFields = augmentNodeEditorFields(editFields(nodes, 2, {}), nodes, 2, null);
  const deg2Field = draftFields.find(f => f.key === 'deg2');
  assert.ok(deg2Field && deg2Field.kind === 'number', 'expected deg2 field on two-sided draft');
  assert.equal(deg2Field.get(nodes), 5);
  const updatedDraftNodes = deg2Field.set(nodes, 12);
  assert.equal((updatedDraftNodes[2] as typeof draftNode).angle2, 12);

  // 2. Circular pattern count range unified to 2..64
  const circFields = augmentNodeEditorFields(editFields(nodes, 3, {}), nodes, 3, null);
  const circCount = circFields.find(f => f.key === 'count');
  assert.ok(circCount && circCount.kind === 'number');
  assert.deepEqual(circCount.integerRange, { min: 2, max: 64 });

  // 3. Linear pattern count range enforces min 2..24
  const linFields = augmentNodeEditorFields(editFields(nodes, 4, {}), nodes, 4, null);
  const linCount = linFields.find(f => f.key === 'count');
  assert.ok(linCount && linCount.kind === 'number');
  assert.deepEqual(linCount.integerRange, { min: 2, max: 24 });

  // 4. Scale mode switches cleanly between uniform (k) and non-uniform (kx, ky, kz)
  assert.equal(historyNumberRule(nodes, 5, 'kx'), 'scale-factor');
  const scaleFieldsUniform = augmentNodeEditorFields(editFields(nodes, 5, {}), nodes, 5, null);
  const modeField = scaleFieldsUniform.find(f => f.key === 'scaleMode');
  assert.ok(modeField && modeField.kind === 'choice');
  assert.equal(modeField.get(nodes), 'uniform');
  const nonUniformNodes = modeField.set(nodes, 'non-uniform');
  const scaleFieldsNonUniform = augmentNodeEditorFields(editFields(nonUniformNodes, 5, {}), nonUniformNodes, 5, null);
  assert.deepEqual(
    scaleFieldsNonUniform.filter(f => f.key === 'kx' || f.key === 'ky' || f.key === 'kz').map(f => f.key),
    ['kx', 'ky', 'kz'],
  );

  // 5. Extrude draft edit immediately updates timeline chip summary label in KO
  const extrudeFields = editFields(nodes, 1, {});
  const extrudeDraftField = extrudeFields.find(f => f.key === 'draft');
  assert.ok(extrudeDraftField && extrudeDraftField.kind === 'number');
  const updatedExtrudeNodes = extrudeDraftField.set(nodes, 10);
  const beforeDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes, outputs: {}, nextId: 6 } as unknown as StudioDoc;
  const afterDoc = { ...beforeDoc, nodes: updatedExtrudeNodes } as unknown as StudioDoc;
  assert.equal(buildHistoryChipSummary(beforeDoc, 1, 6, 'ko').label, '돌출 17.8 · 45°');
  assert.equal(buildHistoryChipSummary(afterDoc, 1, 6, 'ko').label, '돌출 17.8 · 10°');
});
