import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertValidExtendDistanceMm,
  getSurfaceToolLabel,
  sanitizeSurfaceErrorMessage,
  selectSurfaceToolCloseDropdown,
} from '../src/surface/surfaceUiAndErrors.ts';
import {
  assertValidPipeDiameterMm,
  evaluatePipeDiameterApply,
  getPipeCopy,
} from '../src/modeling/pipeValidationAndTerminology.ts';
import {
  clampFloatingInputBox,
  isImeSafeShortcutEvent,
  resolveArmedToolStartMode,
  shouldReserveUndoSlot,
} from '../src/ui/floatingOverlaySafety.ts';
import {
  assertValidDraftSafeAngleDeg,
  formatApplySafeValueLabel,
  formatDraftErrorMessage,
  formatSafeRepairLabel,
  getDraftPanelLabels,
} from '../src/modeling/draftRefusalAndI18n.ts';
import { directExtendGuidance } from '../src/ui/directExtendGuidance.ts';
import enStudioQa from '../src/i18n/locales/en/studio-qa.json';
import koStudioQa from '../src/i18n/locales/ko/studio-qa.json';

test('split domain EN/KO studio-qa locale files maintain 100% parity and stay under 40 KB', () => {
  const enKeys = Object.keys(enStudioQa).sort();
  const koKeys = Object.keys(koStudioQa).sort();
  assert.deepEqual(koKeys, enKeys, 'studio-qa.json EN/KO key parity mismatch');
  assert.ok(Buffer.byteLength(JSON.stringify(enStudioQa, null, 2), 'utf8') < 40_000, 'studio-qa EN exceeds 40 KB');
  assert.ok(Buffer.byteLength(JSON.stringify(koStudioQa, null, 2), 'utf8') < 40_000, 'studio-qa KO exceeds 40 KB');
});

test('surfaceUiAndErrors closes split dropdown, strips [VALUE], localizes labels, and rejects invalid distance', () => {
  const state = selectSurfaceToolCloseDropdown('surface-patch');
  assert.equal(state.activeSplitMenuId, null);
  assert.equal(state.activeToolId, 'surface-patch');
  assert.throws(() => selectSurfaceToolCloseDropdown('   '), RangeError);

  const msg = sanitizeSurfaceErrorMessage(
    'Invalid input [VALUE] Extend surface: distance must resolve to a positive dimension.',
    'ko',
  );
  assert.equal(msg, '연장 거리는 0 mm보다 커야 합니다.');
  assert.equal(getSurfaceToolLabel('ko', 'surface-emboss'), '곡면 엠보스');
  assert.equal(getSurfaceToolLabel('en', 'surface-emboss'), 'Surface Emboss');

  assert.equal(assertValidExtendDistanceMm(5), 5);
  assert.throws(() => assertValidExtendDistanceMm(0), RangeError);
  assert.throws(() => assertValidExtendDistanceMm(-5), RangeError);
  assert.throws(() => assertValidExtendDistanceMm(Number.NaN), RangeError);

  const guidanceKo = directExtendGuidance({ trims: ['trim-1'] }, 'ko');
  assert.equal(guidanceKo.blocked, true);
  assert.ok(guidanceKo.text.includes('트림'));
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
  assert.equal(getPipeCopy('en').applyButton, 'Apply Pipe');

  assert.equal(assertValidPipeDiameterMm(8), 8);
  assert.throws(() => assertValidPipeDiameterMm(0), RangeError);
  assert.throws(() => assertValidPipeDiameterMm(-5), RangeError);
  assert.throws(() => assertValidPipeDiameterMm(Number.POSITIVE_INFINITY), RangeError);
});

test('floatingOverlaySafety avoids collisions, throws RangeError on invalid geometry, and guards IME shortcuts', () => {
  const clamped = clampFloatingInputBox(
    { top: 10, left: 1200, width: 120, height: 36 },
    { viewportWidth: 1280, viewportHeight: 900, topReservePx: 48, bottomToolbarPx: 56, viewCubeReservePx: 140 },
  );
  assert.ok(clamped.top >= 48);
  assert.ok(clamped.left + clamped.width <= 1280 - 140);
  assert.equal(shouldReserveUndoSlot(), true);
  assert.equal(resolveArmedToolStartMode(false), 'click-to-confirm');

  assert.throws(
    () =>
      clampFloatingInputBox(
        { top: 10, left: 10, width: 0, height: 36 },
        { viewportWidth: 1280, viewportHeight: 900, topReservePx: 48, bottomToolbarPx: 56, viewCubeReservePx: 140 },
      ),
    RangeError,
  );
  assert.throws(
    () =>
      clampFloatingInputBox(
        { top: 10, left: 10, width: 200, height: 36 },
        { viewportWidth: 220, viewportHeight: 900, topReservePx: 48, bottomToolbarPx: 56, viewCubeReservePx: 140 },
      ),
    RangeError,
  );

  assert.equal(isImeSafeShortcutEvent({ code: 'Enter', isComposing: false, keyCode: 13 }, ['Enter']), true);
  assert.equal(isImeSafeShortcutEvent({ code: 'Enter', isComposing: true, keyCode: 13 }, ['Enter']), false);
  assert.equal(isImeSafeShortcutEvent({ code: 'Enter', nativeEvent: { isComposing: true } }, ['Enter']), false);
  assert.equal(isImeSafeShortcutEvent({ code: 'Enter', keyCode: 229 }, ['Enter']), false);
  assert.equal(isImeSafeShortcutEvent({ key: 'Enter', keyCode: 13 }, ['Enter']), false);
  assert.equal(isImeSafeShortcutEvent({ code: 'Space' }, ['Enter', 'Space']), true);
});

test('draftRefusalAndI18n hides raw codes, localizes safe-value action and labels, and rejects out-of-range angles', () => {
  const koErr = formatDraftErrorMessage('DRAFT_REFUSAL', 'ko');
  assert.ok(!koErr.includes('DRAFT_REFUSAL'));
  const koRadiusErr = formatDraftErrorMessage('RADIUS_EXCEEDS_FACE', 'ko');
  assert.ok(!koRadiusErr.includes('RADIUS_EXCEEDS_FACE'));
  assert.equal(formatApplySafeValueLabel('ko', 44), '안전값 적용 (44°)');
  assert.equal(formatApplySafeValueLabel('en', 44), 'Apply safe value (44°)');
  assert.equal(formatSafeRepairLabel('Apply safe value (44°)', 'ko'), '안전값 적용 (44°)');
  assert.equal(getDraftPanelLabels('ko').neutralPlane, '중립 평면');
  assert.equal(getDraftPanelLabels('en').angle, 'Angle');

  assert.equal(assertValidDraftSafeAngleDeg(44), 44);
  assert.throws(() => assertValidDraftSafeAngleDeg(90), RangeError);
  assert.throws(() => assertValidDraftSafeAngleDeg(-90), RangeError);
  assert.throws(() => assertValidDraftSafeAngleDeg(Number.NaN), RangeError);
});
