import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatChamferRefusalBanner } from '../src/modeling/chamferRefusalBanner.ts';
import { validateSlotWidthInput } from '../src/sketch/slotWidthGuard.ts';
import { resolveSketchExitAction } from '../src/sketch/sketchExitGuard.ts';
import { resolveSketchToolShortcut } from '../src/sketch/sketchShortcutDispatch.ts';

describe('QA P2 batch (#607, #609, #612, #613)', () => {
  it('formats wrapped localized chamfer refusal banner without raw code leakage (#607)', () => {
    const ko = formatChamferRefusalBanner(100, 8, 'ko');
    assert.equal(ko.shouldWrapText, true);
    assert.equal(ko.detail.includes('RADIUS_EXCEEDS_FACE'), false);
    assert.ok(ko.detail.includes('8 mm'));
  });

  it('rejects 0 and negative slot widths while keeping previous valid width (#609)', () => {
    assert.deepEqual(validateSlotWidthInput(0, 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput('-5', 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput('18', 14), {
      ok: true,
      widthMm: 18,
    });
  });

  it('prompts confirm-discard when exiting a sketch with unsaved entities (#612)', () => {
    assert.equal(resolveSketchExitAction(1, true), 'confirm-discard');
    assert.equal(resolveSketchExitAction(0, true), 'exit-immediately');
    assert.equal(resolveSketchExitAction(3, false), 'exit-immediately');
  });

  it('dispatches O, M, D, and A shortcuts when sketch mode is active and unfocused (#613)', () => {
    const active = { isSketchActive: true, isTextInputFocused: false, hasModifier: false };
    assert.equal(resolveSketchToolShortcut('O', active), 'offset');
    assert.equal(resolveSketchToolShortcut('m', active), 'mirror');
    assert.equal(resolveSketchToolShortcut('d', active), 'dimension');
    assert.equal(resolveSketchToolShortcut('a', active), 'arc');
    assert.equal(
      resolveSketchToolShortcut('o', { ...active, isTextInputFocused: true }),
      null,
    );
  });
});
