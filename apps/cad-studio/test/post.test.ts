import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APERTURE_DOF_BOUNDS,
  DEFAULT_APERTURE_DOF,
  GRADES,
  apertureDofOptionOf,
  postOf,
  sanitizeApertureDof,
} from '../src/viewport/post';
import { FINISH_KINDS } from '@barocss/cad-model/doc';
import { FINISH_LABEL } from '../src/ui/renderPanelPresets';

test('G15d.1: the post as the viewer takes it — nothing when neutral, the grade preset under contrast and saturation, the vignette', () => {
  assert.deepEqual(postOf(undefined), {});
  assert.deepEqual(postOf({ grade: 'neutral', contrast: 1, saturation: 1, vignette: 0 }), {});
  assert.deepEqual(postOf({ grade: 'neutral', contrast: 1.2, saturation: 1, vignette: 0 }), { grading: { contrast: 1.2, saturation: 1 } });
  const warm = postOf({ grade: 'warm', contrast: 1, saturation: 0.9, vignette: 0.4 });
  assert.deepEqual(warm.grading, { ...GRADES.warm, contrast: 1, saturation: 0.9 });
  assert.ok((GRADES.warm.temperature ?? 0) > 0 && (GRADES.cool.temperature ?? 0) < 0);
  assert.equal(warm.vignette?.amount, 0.4);
  assert.deepEqual(postOf({ grade: 'neutral', contrast: 1, saturation: 1, vignette: 0, bloom: 0.5 }), { bloom: { strength: 0.1 } });
});

test('G15d.3: Render focus and blur pass through without unit or pixel-ratio conversions; zero blur stays off', () => {
  const neutral = { grade: 'neutral' as const, contrast: 1, saturation: 1, vignette: 0 };
  assert.deepEqual(postOf({ ...neutral, depthOfField: { focus: 125.5, blur: 6 } }), { depthOfField: { focus: 125.5, blur: 6 } });
  assert.deepEqual(postOf({ ...neutral, depthOfField: { focus: 125.5, blur: 0 } }), {});
  assert.deepEqual(postOf({ ...neutral, bloom: 0.5, depthOfField: { focus: 125.5, blur: 24 } }), {
    bloom: { strength: 0.1 }, depthOfField: { focus: 125.5, blur: 24 },
  });
});

test('v0.5.135: aperture bokeh DoF stays off by default, clamps safely, and never mixes legacy focus/blur', () => {
  const neutral = { grade: 'neutral' as const, contrast: 1, saturation: 1, vignette: 0 };
  assert.equal(DEFAULT_APERTURE_DOF.enabled, false);
  assert.equal(apertureDofOptionOf(DEFAULT_APERTURE_DOF), null);
  assert.deepEqual(postOf(neutral, DEFAULT_APERTURE_DOF), {});

  assert.deepEqual(
    sanitizeApertureDof({ enabled: true, focusDistance: -10, aperture: 99, maxBlurPx: 100 }),
    {
      enabled: true,
      focusDistance: DEFAULT_APERTURE_DOF.focusDistance,
      aperture: APERTURE_DOF_BOUNDS.aperture.max,
      maxBlurPx: APERTURE_DOF_BOUNDS.maxBlurPx.max,
    },
  );

  // When active, aperture bokeh replaces legacy DoF rather than mixing keys.
  const out = postOf(
    { ...neutral, depthOfField: { focus: 100, blur: 8 } },
    { enabled: true, focusDistance: 240, aperture: 0.25, maxBlurPx: 14 },
  );
  assert.deepEqual(out, {
    depthOfField: { focusDistance: 240, aperture: 0.25, maxBlurPx: 14 },
  });

  // Zero aperture or maxBlurPx keeps aperture pass disabled.
  assert.equal(apertureDofOptionOf({ enabled: true, focusDistance: 240, aperture: 0, maxBlurPx: 14 }), null);
  assert.equal(apertureDofOptionOf({ enabled: true, focusDistance: 240, aperture: 0.25, maxBlurPx: 0 }), null);
});

test('v0.5.135: leather_grain triplanar finish is registered at shader ID 11 with a UI label', () => {
  assert.equal(FINISH_KINDS.indexOf('leather_grain'), 10);
  assert.equal(FINISH_LABEL.leather_grain, 'Leather grain');
});

test('v0.5.137: bead_blasted (ID 12) and straight_knurl (ID 13) finishes are registered with labels', () => {
  assert.equal(FINISH_KINDS.indexOf('bead_blasted'), 11);
  assert.equal(FINISH_KINDS.indexOf('straight_knurl'), 12);
  assert.equal(FINISH_LABEL.bead_blasted, 'Bead blasted');
  assert.equal(FINISH_LABEL.straight_knurl, 'Straight knurl');
});
