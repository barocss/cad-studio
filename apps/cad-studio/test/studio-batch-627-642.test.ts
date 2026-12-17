import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MIN_SKETCH_DIMENSION_MM,
  sketchDimensionErrorKey,
  validateSketchDimensionDraft,
} from '../src/sketch/sketchDimensionValidation';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

describe('Studio Batch #627, #642 — Sketch dimension & slot width input validation', () => {
  it('#627 rejects empty, non-finite, zero, and negative dimension inputs instead of silently clamping to 0.5', () => {
    assert.deepEqual(validateSketchDimensionDraft(''), { ok: false, code: 'empty', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('   '), { ok: false, code: 'empty', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('abc'), { ok: false, code: 'not_finite', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('NaN'), { ok: false, code: 'not_finite', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('0'), { ok: false, code: 'below_min', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('-5'), { ok: false, code: 'below_min', min: MIN_SKETCH_DIMENSION_MM });
    assert.deepEqual(validateSketchDimensionDraft('0.49'), { ok: false, code: 'below_min', min: MIN_SKETCH_DIMENSION_MM });
  });

  it('#627 accepts valid finite values at or above the minimum threshold', () => {
    assert.deepEqual(validateSketchDimensionDraft('0.5'), { ok: true, value: 0.5 });
    assert.deepEqual(validateSketchDimensionDraft('14'), { ok: true, value: 14 });
    assert.deepEqual(validateSketchDimensionDraft(' 33.6 '), { ok: true, value: 33.6 });
    assert.deepEqual(validateSketchDimensionDraft('-0', 0), { ok: true, value: 0 });
  });

  it('#642 maps slot and general dimension validation errors to existing EN/KO i18n keys', () => {
    assert.equal(sketchDimensionErrorKey('slot-width', 'below_min'), 'sketch.slot.errWidthMin');
    assert.equal(sketchDimensionErrorKey('slot-length', 'below_min'), 'sketch.slot.errLengthMin');
    assert.equal(sketchDimensionErrorKey('width', 'below_min'), 'diagnostic.validation.gtZeroMm');
    assert.equal(sketchDimensionErrorKey('height', 'below_min'), 'diagnostic.validation.gtZeroMm');
    assert.equal(sketchDimensionErrorKey('diameter', 'below_min'), 'diagnostic.validation.gtZeroMm');
    assert.equal(sketchDimensionErrorKey('width', 'empty'), 'diagnostic.validation.enterValid');
    assert.equal(sketchDimensionErrorKey('slot-width', 'not_finite'), 'diagnostic.validation.enterValid');

    const en = JSON.parse(readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales/en.json'), 'utf8')) as Record<string, string>;
    const ko = JSON.parse(readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales/ko.json'), 'utf8')) as Record<string, string>;
    for (const key of [
      'sketch.slot.errWidthMin',
      'sketch.slot.errLengthMin',
      'diagnostic.validation.gtZeroMm',
      'diagnostic.validation.enterValid',
    ]) {
      assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
      assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
    }
  });

  it('wires SketchPanel constrained numeric fields with inline alert feedback, Enter guard, and Escape reset', () => {
    const src = readFileSync(resolve(STUDIO_ROOT, 'src/ui/SketchPanel.tsx'), 'utf8');
    assert.match(src, /validateSketchDimensionDraft\(raw,\s*min\)/);
    assert.match(src, /data-sketch-dim-error=\{id\}/);
    assert.match(src, /'aria-invalid': Boolean\(numError\)/);
    assert.match(src, /e\.code === 'Escape' \|\| e\.key === 'Escape'/);
    assert.match(src, /e\.code === 'Enter' \|\| e\.key === 'Enter'/);
    assert.match(src, /t\('sketch\.slot\.errWidthMin'\)/);
    assert.match(src, /t\('sketch\.slot\.errLengthMin'\)/);
    assert.match(src, /t\('diagnostic\.validation\.gtZeroMm'\)/);
  });
});
