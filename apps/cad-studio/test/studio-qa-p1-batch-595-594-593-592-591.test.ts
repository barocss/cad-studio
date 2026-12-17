import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHistoryEditOverlayLayout,
  resolveHistoryEditKeyAction,
} from '../src/app/historyEditOverlayLayout.ts';
import {
  getAutoDimToastVerdict,
  resolveDrawingSheetLayers,
} from '../src/drawing/drawingSheetLayersState.ts';
import { resolveSketchInspectorApply } from '../src/sketch/sketchInspectorApplyIntent.ts';
import { checkBodyMutationAllowed } from '../src/modeling/lockedBodyEditGuard.ts';

describe('QA P1 batch (#595, #594, #593, #592, #591)', () => {
  it('positions history edit Finish/Cancel above the tab bar and handles Escape (#595)', () => {
    const layout = computeHistoryEditOverlayLayout({
      viewportHeightPx: 900,
      bottomTabBarHeightPx: 44,
    });
    assert.equal(layout.bottomOffsetPx, 56);
    assert.equal(layout.zIndex, 60);
    assert.equal(layout.isEscSupported, true);
    assert.equal(resolveHistoryEditKeyAction('Escape', true), 'cancel-edit');
    assert.equal(resolveHistoryEditKeyAction('Escape', false), 'none');
  });

  it('preserves section A-A and auto-dimensions when BOM table is toggled (#594, #592)', () => {
    const next = resolveDrawingSheetLayers(
      {
        showSectionAA: true,
        bomEnabled: false,
        dimensionIds: ['dim-1', 'dim-2'],
        sectionViewIds: ['sec-a-a'],
      },
      true,
    );
    assert.equal(next.showBomTable, true);
    assert.deepEqual(next.visibleSectionIds, ['sec-a-a']);
    assert.deepEqual(next.visibleDimensionIds, ['dim-1', 'dim-2']);
    assert.equal(next.shouldToastAutoDimSuccess, true);

    assert.equal(getAutoDimToastVerdict(6, 0), 'warning-not-rendered');
    assert.equal(getAutoDimToastVerdict(6, 6), 'success');
    assert.equal(getAutoDimToastVerdict(0, 0), 'none');
  });

  it('applies corner radius instead of default 1.5x scale when corner R is entered (#593)', () => {
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'unknown',
        cornerRadiusMm: 4,
        scaleFactor: 1.5,
      }),
      { kind: 'apply-corner-radius', radiusMm: 4 },
    );
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'corner-radius',
        cornerRadiusMm: 0,
        scaleFactor: 1.5,
      }),
      { kind: 'noop', reason: 'invalid-radius' },
    );
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'scale',
        cornerRadiusMm: 0,
        scaleFactor: 2,
      }),
      { kind: 'apply-scale', factor: 2 },
    );
  });

  it('blocks hole, move, and delete mutations on locked bodies (#591)', () => {
    const locked = new Set(['bracket-01']);
    assert.deepEqual(checkBodyMutationAllowed('hole', ['bracket-01'], locked), {
      allowed: false,
      code: 'BODY_LOCKED',
      blockedBodyIds: ['bracket-01'],
      hintKey: 'tree.unlockBeforeEdit',
    });
    assert.deepEqual(checkBodyMutationAllowed('move', ['bracket-01'], locked), {
      allowed: false,
      code: 'BODY_LOCKED',
      blockedBodyIds: ['bracket-01'],
      hintKey: 'tree.unlockBeforeEdit',
    });
    assert.deepEqual(checkBodyMutationAllowed('hole', ['other-body'], locked), {
      allowed: true,
    });
  });
});
