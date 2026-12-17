import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { translateStudioUiKey } from '../src/i18n/localeFallbackI18n.ts';
import {
  resolveBalloonOffsetFromLabel,
  resolveNonOverlappingTopOffset,
} from '../src/viewport/hudRegionClearance.ts';
import {
  BOX_SELECT_RULE_I18N,
  doesBoxSelectSurface,
} from '../src/viewport/boxSelectSurfaceRule.ts';
import {
  formatHollowFeatureLabel,
  formatHollowUndoToast,
} from '../src/mesh/hollowFeatureLabel.ts';
import { sanitizeValidationErrorMessage } from '../src/app/validationErrorSanitizer.ts';

describe('QA P2 batch (#572, #573, #585, #602, #603)', () => {
  it('translates unlocalized drawing, validation, and mesh labels in ko locale (#572)', () => {
    assert.equal(translateStudioUiKey('drawing.autoDim', 'ko'), '자동 치수');
    assert.equal(translateStudioUiKey('validation.genericRefusal', 'ko').includes('GENERIC_REFUSAL'), false);
    assert.equal(translateStudioUiKey('mesh.unsavedCageDraft', 'en'), 'Unsaved cage edit draft');
  });

  it('keeps FEA legend below top toolbar and shifts balloon clear of FRONT label (#573)', () => {
    assert.equal(resolveNonOverlappingTopOffset(20, 64, 12), 76);
    const shifted = resolveBalloonOffsetFromLabel(
      { x: 100, y: 110 },
      { x: 80, y: 100, width: 60, height: 24 },
      18,
    );
    assert.equal(shifted.y, 82);
  });

  it('selects fully enclosed open surfaces on left-to-right drag with rule hints (#585)', () => {
    assert.equal(
      doesBoxSelectSurface(
        { minX: 0, minY: 0, maxX: 100, maxY: 100 },
        { minX: 20, minY: 20, maxX: 60, maxY: 60 },
        'ltr-window',
      ),
      true,
    );
    assert.ok(BOX_SELECT_RULE_I18N.ko['ltr-window'].length > 0);
  });

  it('labels Hollow mesh operations distinctly from Hole Ø4 in tree and toasts (#602)', () => {
    assert.equal(formatHollowFeatureLabel(2, 'ko'), '속 비우기 2 mm');
    assert.equal(formatHollowUndoToast('undo', 2, 'ko'), '실행 취소됨: 속 비우기 2 mm');
    assert.equal(formatHollowFeatureLabel(2, 'en').includes('Hole'), false);
  });

  it('strips BarocssError, bracket codes, and internal body IDs from validation UI (#603)', () => {
    const cleanedHole = sanitizeValidationErrorMessage(
      'BarocssError: [HOLE_SIZE] The hole removes the entire solid body.',
    );
    assert.equal(cleanedHole, 'The hole removes the entire solid body.');

    const cleanedIds = sanitizeValidationErrorMessage(
      'Error: 선택한 두 바디가 겹치지 않습니다 b2 b4',
    );
    assert.equal(cleanedIds.includes('b2'), false);
    assert.equal(cleanedIds.includes('b4'), false);
    assert.equal(cleanedIds.includes('Error:'), false);
  });
});
