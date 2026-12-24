import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_EDIT } from '@barocss/cad-model/app';
import { draftInputs } from '@barocss/cad-model/app/draftInputs';
import { commandNumberRule, featureNumberInvalid, featureNumberBounds, featureNumberRange } from '../src/app/featureNumberInput';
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
});
