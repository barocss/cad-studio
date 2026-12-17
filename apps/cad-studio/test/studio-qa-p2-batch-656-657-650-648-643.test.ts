import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProductionSheetWithPreservedViews } from '../src/drawing/productionSheetPreserve.ts';
import { resolvePostGearApplySelection } from '../src/parts/gearSelectionSync.ts';
import { computeSketchTopBarLayout } from '../src/sketch/sketchTopBarOverflowLayout.ts';
import { resolveSketchReturnTab } from '../src/sketch/sketchOriginTabReturn.ts';
import { evaluateSketchExit } from '../src/sketch/sketchExitGuard.ts';

describe('QA P2 batch (#656, #657, #650, #648, #643)', () => {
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
  });

  it('returns to surface or sheet-metal tab after sketch finishes (#648)', () => {
    assert.equal(resolveSketchReturnTab('surface'), 'surface');
    assert.equal(resolveSketchReturnTab('sheet-metal'), 'sheet-metal');
    assert.equal(resolveSketchReturnTab(null), 'solid');
  });

  it('requests discard confirmation when exiting a non-empty sketch (#643)', () => {
    assert.deepEqual(
      evaluateSketchExit({ entityCount: 1, isDirty: true, hasActiveSnapshot: true }),
      { action: 'confirm-discard', allowUndoRestore: true },
    );
    assert.deepEqual(
      evaluateSketchExit({ entityCount: 0, isDirty: false, hasActiveSnapshot: false }),
      { action: 'exit-immediately' },
    );
  });
});
