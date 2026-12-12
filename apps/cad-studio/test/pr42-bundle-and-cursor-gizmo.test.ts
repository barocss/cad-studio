import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampHandleValueBoxPosition,
  isInlineNumericTriggerKey,
} from '../src/viewport/HandleValueBox';

test('PR #42 Top-14 #5A: Cursor-anchored HandleValueBox clamps inside viewport & recognizes inline numeric trigger keys', () => {
  // Normal placement inside viewport (right & below handle tip)
  const center = clampHandleValueBoxPosition([500, 400], 1440, 900, { left: 260, top: 96, right: 1140, bottom: 860 });
  assert.equal(center.left, 518);
  assert.equal(center.top, 414);

  // Near right dock edge -> flips to left of handle tip and stays strictly inside right bound
  const rightEdge = clampHandleValueBoxPosition([1120, 400], 1440, 900, { left: 260, top: 96, right: 1140, bottom: 860 });
  assert.ok(rightEdge.left + 224 <= 1140 - 12, `Expected right-clamped box inside stage, got left=${rightEdge.left}`);

  // Near top-left edge -> stays strictly inside left & top padding
  const topLeft = clampHandleValueBoxPosition([262, 98], 1440, 900, { left: 260, top: 96, right: 1140, bottom: 860 });
  assert.ok(topLeft.left >= 272);
  assert.ok(topLeft.top >= 108);

  // Inline numeric trigger keys while dragging
  for (const k of ['0', '1', '5', '9', '-', '.']) {
    assert.equal(isInlineNumericTriggerKey(k), true, `Expected ${k} to trigger inline numeric edit`);
  }
  for (const k of ['a', 'Enter', 'Escape', 'Shift', ' ']) {
    assert.equal(isInlineNumericTriggerKey(k), false, `Expected ${k} not to trigger inline numeric edit`);
  }
});
