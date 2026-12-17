import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildOrderedHistoryBarSteps } from '../src/app/historyBarSequence.ts';
import { resolveSelectionAfterPartApply } from '../src/parts/partApplySelectionSync.ts';
import {
  resolveSketchShapeTitle,
  shouldDismissRecoveryBannerOnNewPart,
} from '../src/sketch/sketchShapeTitleResolver.ts';

describe('QA P2 batch (#635, #652, #583)', () => {
  it('preserves all 5 contiguous history steps without skipping Step 2 (#635)', () => {
    const steps = buildOrderedHistoryBarSteps([
      { id: 's1', label: 'Sketch 1' },
      { id: 's2', label: 'Pipe 1' },
      { id: 's3', label: 'Edit Pipe' },
      { id: 's4', label: 'Fillet R2' },
      { id: 's5', label: 'Hole Ø6' },
    ]);
    assert.deepEqual(
      steps.map((s) => s.stepNumber),
      [1, 2, 3, 4, 5],
    );
    assert.equal(steps[1].id, 's2');
  });

  it('moves selection and inspector target to newly created Gear part after Apply (#652)', () => {
    const next = resolveSelectionAfterPartApply('gear-m2-z20', 'gusset-1', ['gusset-1']);
    assert.equal(next.selectedBodyId, 'gear-m2-z20');
    assert.equal(next.inspectorTargetId, 'gear-m2-z20');
    assert.ok(next.expandedTreeNodeIds.includes('gear-m2-z20'));
  });

  it('labels 3-vertex closed profiles as Triangle and dismisses recovery banner on New Part (#583)', () => {
    assert.equal(resolveSketchShapeTitle('polygon', 3, 'ko'), '삼각형');
    assert.equal(resolveSketchShapeTitle('rectangle', 4, 'ko'), '사각형');
    assert.equal(resolveSketchShapeTitle('polygon', 5, 'en'), 'Polygon');
    assert.equal(shouldDismissRecoveryBannerOnNewPart(true), true);
  });
});
