import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isNumericFieldInvalid } from '../src/app/numericFieldValidity.ts';
import { parseSketchDimensionInput } from '../src/sketch/sketchDimensionInputGuard.ts';
import { formatDimensionForReedit } from '../src/sketch/dimensionDisplayFormat.ts';
import { resolveConstraintPickTarget } from '../src/sketch/constraintSegmentPick.ts';
import {
  SHEET_PLATE_I18N,
  validateSheetPlateRegionCount,
} from '../src/sheetMetal/sheetPlateRegionPreflight.ts';

describe('QA P2 batch (#628, #627, #626, #625, #622)', () => {
  it('marks valid positive Distance and Hole diameter fields as valid (#628)', () => {
    assert.equal(isNumericFieldInvalid(10), false);
    assert.equal(isNumericFieldInvalid(6), false);
    assert.equal(isNumericFieldInvalid(0), true);
    assert.equal(isNumericFieldInvalid(-1), true);
  });

  it('rejects empty, 0, and negative sketch dimensions without silent clamp (#627)', () => {
    assert.deepEqual(parseSketchDimensionInput('0', 20), {
      ok: false,
      restoredValueMm: 20,
      reasonKey: 'sketch.dimension.mustBePositive',
    });
    assert.deepEqual(parseSketchDimensionInput('', 20), {
      ok: false,
      restoredValueMm: 20,
      reasonKey: 'sketch.dimension.empty',
    });
    assert.deepEqual(parseSketchDimensionInput('32.5', 20), {
      ok: true,
      valueMm: 32.5,
    });
  });

  it('formats re-edited dimensions cleanly instead of raw float noise (#626)', () => {
    assert.equal(formatDimensionForReedit(30, 30.001403300512465), '30');
    assert.equal(formatDimensionForReedit(null, 19.8019801980198, 2), '19.8');
  });

  it('allows selecting two distinct edges of the same rectangle for Equal constraint (#625)', () => {
    const first = resolveConstraintPickTarget('rect-1', 0, []);
    const second = resolveConstraintPickTarget('rect-1', 1, first);
    assert.equal(second.length, 2);
    assert.deepEqual(
      second.map((s) => s.pickKey),
      ['rect-1:edge:0', 'rect-1:edge:1'],
    );
  });

  it('returns localized single-region guidance for multi-region sheet plate sketches (#622)', () => {
    const multi = validateSheetPlateRegionCount(2);
    assert.deepEqual(multi, {
      ok: false,
      code: 'SINGLE_REGION_REQUIRED',
      messageKey: 'sheetMetal.plate.singleRegionRequired',
    });
    if (!multi.ok) {
      assert.ok(SHEET_PLATE_I18N.ko[multi.messageKey].length > 0);
      assert.ok(SHEET_PLATE_I18N.en[multi.messageKey].length > 0);
    }
    assert.deepEqual(validateSheetPlateRegionCount(1), { ok: true });
  });
});
