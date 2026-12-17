import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getSurfaceToolLabel,
  sanitizeSurfaceErrorMessage,
  selectSurfaceToolCloseDropdown,
} from '../src/surface/surfaceUiAndErrors.ts';
import {
  evaluatePipeDiameterApply,
  getPipeCopy,
} from '../src/modeling/pipeValidationAndTerminology.ts';
import {
  clampFloatingInputBox,
  resolveArmedToolStartMode,
  shouldReserveUndoSlot,
} from '../src/ui/floatingOverlaySafety.ts';
import {
  formatApplySafeValueLabel,
  formatDraftErrorMessage,
  getDraftPanelLabels,
} from '../src/modeling/draftRefusalAndI18n.ts';

test('surfaceUiAndErrors closes split dropdown, strips [VALUE], and localizes labels', () => {
  const state = selectSurfaceToolCloseDropdown('surface-patch');
  assert.equal(state.activeSplitMenuId, null);
  assert.equal(state.activeToolId, 'surface-patch');

  const msg = sanitizeSurfaceErrorMessage(
    'Invalid input [VALUE] Extend surface: distance must resolve to a positive dimension.',
    'ko',
  );
  assert.equal(msg, '연장 거리는 0 mm보다 커야 합니다.');
  assert.equal(getSurfaceToolLabel('ko', 'surface-emboss'), '곡면 엠보스');
});

test('pipeValidationAndTerminology rejects <= 0 diameter, blocks no-op Undo, and uses Pipe copy', () => {
  const zero = evaluatePipeDiameterApply(8, 0, 'ko');
  assert.equal(zero.applied, false);
  assert.equal(zero.recordUndo, false);
  assert.equal(zero.diameterMm, 8);
  assert.ok(zero.toast.includes('파이프'));

  const neg = evaluatePipeDiameterApply(8, -5, 'ko');
  assert.equal(neg.applied, false);
  assert.equal(neg.recordUndo, false);

  const same = evaluatePipeDiameterApply(8, 8, 'ko');
  assert.equal(same.applied, false);
  assert.equal(same.recordUndo, false);

  const valid = evaluatePipeDiameterApply(8, 12, 'ko');
  assert.equal(valid.applied, true);
  assert.equal(valid.recordUndo, true);
  assert.equal(valid.diameterMm, 12);
  assert.equal(getPipeCopy('ko').applyButton, '파이프 적용');
});

test('floatingOverlaySafety avoids ViewCube, recovery badge, and bottom toolbar collisions', () => {
  const clamped = clampFloatingInputBox(
    { top: 10, left: 1200, width: 120, height: 36 },
    { viewportWidth: 1280, viewportHeight: 900, topReservePx: 48, bottomToolbarPx: 56, viewCubeReservePx: 140 },
  );
  assert.ok(clamped.top >= 48);
  assert.ok(clamped.left + clamped.width <= 1280 - 140);
  assert.equal(shouldReserveUndoSlot(), true);
  assert.equal(resolveArmedToolStartMode(false), 'click-to-confirm');
});

test('draftRefusalAndI18n hides raw DRAFT_REFUSAL code and localizes safe-value action and labels', () => {
  const koErr = formatDraftErrorMessage('DRAFT_REFUSAL', 'ko');
  assert.ok(!koErr.includes('DRAFT_REFUSAL'));
  assert.equal(formatApplySafeValueLabel('ko', 44), '안전값 적용 (44°)');
  assert.equal(getDraftPanelLabels('ko').neutralPlane, '중립 평면');
  assert.equal(getDraftPanelLabels('en').angle, 'Angle');
});
