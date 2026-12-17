import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSectionExitRestoreState } from '../src/viewport/sectionExitRestore.ts';
import {
  ensureRecoveryUndoBoundaries,
  popSingleUndoStep,
} from '../src/app/recoveryUndoBoundary.ts';
import { evaluateSketchFilletRadiusState } from '../src/sketch/sketchFilletValidityState.ts';
import { resolveDrawingInitialScope } from '../src/drawing/drawingInitialScope.ts';
import { planPdfTextStrategy } from '../src/drawing/pdfUnicodeFontPlan.ts';

describe('QA P2 batch (#596, #598, #599, #600, #601)', () => {
  it('restores active body selection and camera fit when turning Section View off (#596)', () => {
    const state = buildSectionExitRestoreState(['bracket-01'], 'bracket-01');
    assert.deepEqual(state, {
      bodyCount: 1,
      selectedBodyId: 'bracket-01',
      shouldRefitCamera: true,
      inspectorShowsEmptyPart: false,
    });
  });

  it('pops only the last recovered operation on a single Undo (#598)', () => {
    const entries = ensureRecoveryUndoBoundaries([
      { id: 'f1', label: 'Fillet R2' },
      { id: 'f2', label: 'Convert to Mesh' },
    ]);
    const undone = popSingleUndoStep(entries);
    assert.equal(undone.popped?.id, 'f2');
    assert.equal(undone.remaining.length, 1);
    assert.equal(undone.remaining[0].id, 'f1');
  });

  it('clears sketch fillet invalid flag when R4 is corrected to R2 (#599)', () => {
    assert.equal(evaluateSketchFilletRadiusState(4, 3.5).isInvalid, true);
    assert.deepEqual(evaluateSketchFilletRadiusState(2, 3.5), {
      radiusMm: 2,
      isInvalid: false,
      errorKey: null,
    });
  });

  it('falls back from empty Part: base to populated part or assembly scope (#600)', () => {
    const scope = resolveDrawingInitialScope('base', [
      { id: 'base', bodyCount: 0 },
      { id: 'inst1', bodyCount: 1 },
    ]);
    assert.deepEqual(scope, { kind: 'part', partId: 'inst1' });
  });

  it('selects Unicode/vector strategy when PDF drawing notes include Korean text (#601)', () => {
    const koPlan = planPdfTextStrategy(['QA 테스트 주석']);
    assert.equal(koPlan.requiresUnicodeFallback, true);
    assert.equal(koPlan.strategy, 'embedded-unicode-or-vector');
    assert.ok(koPlan.substitutedChars.includes('테'));

    const asciiPlan = planPdfTextStrategy(['Bracket-01']);
    assert.equal(asciiPlan.requiresUnicodeFallback, false);
    assert.equal(asciiPlan.strategy, 'standard-helvetica');
  });
});
