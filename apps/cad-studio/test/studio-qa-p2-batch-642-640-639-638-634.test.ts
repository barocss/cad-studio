import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateSlotWidthInput } from '../src/sketch/slotDimensionGuard.ts';
import { validateSphereRadius } from '../src/modeling/primitiveInputValidation.ts';
import { buildRegularPolygon } from '../src/sketch/polygonToolGeometry.ts';
import { resolveDuplicateShortcut } from '../src/app/duplicateShortcutDispatch.ts';
import { validatePipeDiameterInput } from '../src/modeling/pipeDiameterGuard.ts';

describe('QA P2 batch (#642, #640, #639, #638, #634)', () => {
  it('rejects 0 or negative slot widths and keeps previous valid value (#642)', () => {
    assert.deepEqual(validateSlotWidthInput(0, 14), {
      ok: false,
      restoredWidthMm: 14,
      validationKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput(-5, 14), {
      ok: false,
      restoredWidthMm: 14,
      validationKey: 'sketch.slot.widthMustBePositive',
    });
    assert.deepEqual(validateSlotWidthInput(18, 14), { ok: true, widthMm: 18 });
  });

  it('returns sphere-specific validation message key for radius 0 (#640)', () => {
    assert.deepEqual(validateSphereRadius(0), {
      ok: false,
      code: 'INVALID_DIMENSION',
      messageKey: 'primitive.sphere.radiusMustBePositive',
    });
    assert.deepEqual(validateSphereRadius(12), { ok: true });
  });

  it('generates a closed regular N-gon from center and radius point (#639)', () => {
    const hex = buildRegularPolygon({ x: 0, y: 0 }, { x: 10, y: 0 }, 6);
    assert.equal(hex.sides, 6);
    assert.equal(hex.closed, true);
    assert.equal(hex.vertices.length, 6);
    assert.ok(Math.abs(hex.radiusMm - 10) < 1e-6);
  });

  it('dispatches duplicate-body for Ctrl+D and Cmd+D when body is selected (#638)', () => {
    assert.deepEqual(
      resolveDuplicateShortcut({
        key: 'd',
        ctrlKey: true,
        metaKey: false,
        selectedBodyIds: ['bracket-01'],
      }),
      { command: 'duplicate-body', bodyIds: ['bracket-01'] },
    );
    assert.deepEqual(
      resolveDuplicateShortcut({
        key: 'D',
        ctrlKey: false,
        metaKey: true,
        selectedBodyIds: ['bracket-01'],
      }),
      { command: 'duplicate-body', bodyIds: ['bracket-01'] },
    );
    assert.deepEqual(
      resolveDuplicateShortcut({
        key: 'd',
        ctrlKey: true,
        metaKey: false,
        selectedBodyIds: [],
      }),
      { command: 'none' },
    );
  });

  it('rejects non-positive pipe diameter and syncs input field to previous model value (#634)', () => {
    assert.deepEqual(validatePipeDiameterInput(-5, 12), {
      ok: false,
      diameterMm: 12,
      fieldValueMm: 12,
      reasonKey: 'pipe.diameter.mustBePositive',
    });
    assert.deepEqual(validatePipeDiameterInput(16, 12), {
      ok: true,
      diameterMm: 16,
      fieldValueMm: 16,
    });
  });
});
