import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProductionSheetWithPreservedViews } from '../src/drawing/productionSheetPreserve.ts';
import { resolvePostGearApplySelection } from '../src/parts/gearSelectionSync.ts';
import { computeSketchTopBarLayout } from '../src/sketch/sketchTopBarOverflowLayout.ts';
import { resolveSketchReturnTab } from '../src/sketch/sketchOriginTabReturn.ts';
import { evaluateSketchExit, resolveSketchExitAction } from '../src/sketch/sketchExitGuard.ts';
import { formatChamferRefusalBanner } from '../src/modeling/chamferRefusalBanner.ts';
import { validateSlotWidthInput } from '../src/sketch/slotWidthGuard.ts';
import { resolveSketchToolShortcut } from '../src/sketch/sketchShortcutDispatch.ts';

describe('QA P2 batch (#656, #657, #650, #648, #643, #607, #609, #612, #613)', () => {
  it('preserves SECTION A-A and DETAIL B and anchors BOM balloons per part (#656)', () => {
    const res = buildProductionSheetWithPreservedViews(
      ['SECTION A-A'],
      ['DETAIL B (1:1)'],
      [
        { itemNumber: 1, partId: 'part-1', anchorX: 10, anchorY: 20 },
        { itemNumber: 2, partId: 'part-2', anchorX: 50, anchorY: 30 },
      ],
    );
    assert.deepEqual(res.preservedSectionIds, ['SECTION A-A']);
    assert.deepEqual(res.preservedDetailIds, ['DETAIL B (1:1)']);
    assert.deepEqual(res.balloons[0].target, [10, 20]);
    assert.deepEqual(res.balloons[1].target, [50, 30]);
  });

  it('selects newly created gear in tree and inspector instead of previous gusset (#657)', () => {
    assert.deepEqual(resolvePostGearApplySelection('gusset-1', 'gear-z20'), {
      selectedBodyId: 'gear-z20',
      inspectorTargetId: 'gear-z20',
      treeFocusedId: 'gear-z20',
    });
  });

  it('pins Undo/Redo and AI button while truncating overflowing sketch badges (#650)', () => {
    const layout = computeSketchTopBarLayout({
      barWidthPx: 600,
      undoRedoWidthPx: 80,
      aiButtonWidthPx: 96,
      badgeTextWidthPx: 500,
    });
    assert.equal(layout.keepUndoRedoVisible, true);
    assert.equal(layout.keepAiButtonVisible, true);
    assert.equal(layout.availableBadgeWidthPx, 400);
    assert.equal(layout.shouldTruncateBadges, true);

    assert.throws(
      () =>
        computeSketchTopBarLayout({
          barWidthPx: 600,
          undoRedoWidthPx: -1,
          aiButtonWidthPx: 96,
          badgeTextWidthPx: 100,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        computeSketchTopBarLayout({
          barWidthPx: 600,
          undoRedoWidthPx: 80,
          aiButtonWidthPx: 96,
          badgeTextWidthPx: 100,
          gapPx: Number.NaN,
        }),
      RangeError,
    );
  });

  it('returns to surface or sheet-metal tab after sketch finishes (#648)', () => {
    assert.equal(resolveSketchReturnTab('surface'), 'surface');
    assert.equal(resolveSketchReturnTab('sheet-metal'), 'sheet-metal');
    assert.equal(resolveSketchReturnTab(null), 'solid');
  });

  it('requests discard confirmation when exiting a non-empty or dirty sketch (#643, #612)', () => {
    assert.deepEqual(
      evaluateSketchExit({ entityCount: 1, isDirty: true, hasActiveSnapshot: true }),
      {
        action: 'confirm-discard',
        allowUndoRestore: true,
        titleKey: 'sketch.exit.confirmDiscardTitle',
        undoHintKey: 'sketch.exit.confirmDiscardUndoHint',
      },
    );
    assert.deepEqual(
      evaluateSketchExit({ entityCount: 0, isDirty: true, hasActiveSnapshot: false }),
      {
        action: 'confirm-discard',
        allowUndoRestore: false,
        titleKey: 'sketch.exit.confirmDiscardTitle',
      },
    );
    assert.deepEqual(
      evaluateSketchExit({ entityCount: 0, isDirty: false, hasActiveSnapshot: false }),
      { action: 'exit-immediately' },
    );
    assert.equal(resolveSketchExitAction(1, true), 'confirm-discard');
    assert.equal(resolveSketchExitAction(0, true), 'confirm-discard');
    assert.equal(resolveSketchExitAction(0, false), 'exit-immediately');
    assert.throws(
      () => evaluateSketchExit({ entityCount: -1, isDirty: false, hasActiveSnapshot: false }),
      RangeError,
    );
  });

  it('returns i18n keys for chamfer refusal banner without raw code leakage (#607)', () => {
    const banner = formatChamferRefusalBanner(100, 8);
    assert.deepEqual(banner, {
      titleKey: 'modeling.chamfer.refusal.tooLargeTitle',
      detailKey: 'modeling.chamfer.refusal.tooLargeDetail',
      detailParams: { measured: 100, safeMax: 8 },
      shouldWrapText: true,
    });
    assert.equal(banner.detailKey.includes('RADIUS_EXCEEDS_FACE'), false);
    assert.throws(() => formatChamferRefusalBanner(0, 8), RangeError);
    assert.throws(() => formatChamferRefusalBanner(10, -1), RangeError);
  });

  it('rejects 0, empty, negative, and non-finite slot widths while restoring previous width (#609)', () => {
    assert.deepEqual(validateSlotWidthInput(0, 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput('', 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput('-5', 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput(Number.NaN, 14), {
      ok: false,
      restoredWidthMm: 14,
      reasonKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput('18', 14), {
      ok: true,
      widthMm: 18,
    });
    assert.throws(() => validateSlotWidthInput('18', 0), RangeError);
  });

  it('dispatches IME-safe event.code shortcuts when sketch mode is active (#613)', () => {
    const active = { isSketchActive: true, isTextInputFocused: false, hasModifier: false };
    assert.equal(resolveSketchToolShortcut({ code: 'KeyO' }, active), 'offset');
    assert.equal(resolveSketchToolShortcut({ code: 'KeyM' }, active), 'mirror');
    assert.equal(resolveSketchToolShortcut({ code: 'KeyD' }, active), 'dimension');
    assert.equal(resolveSketchToolShortcut({ code: 'KeyA' }, active), 'arc');
    assert.equal(resolveSketchToolShortcut('KeyL', active), 'line');
    assert.equal(resolveSketchToolShortcut('KeyR', active), 'rectangle');
    assert.equal(resolveSketchToolShortcut('KeyC', active), 'circle');
    assert.equal(
      resolveSketchToolShortcut({ code: 'KeyO', isComposing: true }, active),
      null,
    );
    assert.equal(
      resolveSketchToolShortcut({ code: 'KeyO', keyCode: 229 }, active),
      null,
    );
    assert.equal(
      resolveSketchToolShortcut({ code: 'KeyO' }, { ...active, isTextInputFocused: true }),
      null,
    );
    assert.equal(
      resolveSketchToolShortcut({ code: 'KeyO' }, { ...active, hasModifier: true }),
      null,
    );
  });
});
