import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLightingPreset,
  applyMaterialPreset,
} from '../src/render/renderPresetState.ts';
import { pruneSketchSelectionAfterUndo } from '../src/sketch/sketchSelectionPruner.ts';
import { buildCurvatureOverlayState } from '../src/inspect/curvatureColormapState.ts';
import { getCanonicalViewCubeBasis } from '../src/viewport/viewCubeAlignment.ts';
import { buildConstraintDofToast } from '../src/sketch/constraintDofToast.ts';

describe('QA P2 batch (#633, #632, #631, #630, #629)', () => {
  it('keeps Brass material selected when switching lighting to Warm (#633)', () => {
    const withBrass = applyMaterialPreset(
      { materialId: 'default', materialColorHex: '#bfc2c8', lightingPreset: 'studio' },
      'brass',
      '#d6b25a',
    );
    const withWarm = applyLightingPreset(withBrass, 'warm');
    assert.deepEqual(withWarm, {
      materialId: 'brass',
      materialColorHex: '#d6b25a',
      lightingPreset: 'warm',
    });
  });

  it('clears stale Sketch · Ellipse inspector title after Undo removes it (#632)', () => {
    const next = pruneSketchSelectionAfterUndo(
      { selectedEntityIds: ['ellipse-1'], inspectorEntityLabel: 'Sketch · Ellipse' },
      new Set<string>(),
    );
    assert.deepEqual(next, {
      selectedEntityIds: [],
      inspectorEntityLabel: null,
    });
  });

  it('enables curvature colormap overlay and legend bounds for valid samples (#631)', () => {
    const overlay = buildCurvatureOverlayState([0, 0.5, 1]);
    assert.equal(overlay.enabled, true);
    assert.equal(overlay.minCurvature, 0);
    assert.equal(overlay.maxCurvature, 1);
    assert.equal(overlay.colors.length, 3);
    assert.equal(buildCurvatureOverlayState([]).enabled, false);
  });

  it('returns axis-aligned orthonormal camera basis for ViewCube TOP (#630)', () => {
    const top = getCanonicalViewCubeBasis('TOP');
    assert.deepEqual(top.direction, [0, 0, -1]);
    assert.deepEqual(top.up, [0, 1, 0]);
  });

  it('formats post-solve DOF delta instead of stale 4 -> 4 (#629)', () => {
    const reduced = buildConstraintDofToast('parallel', 4, 3);
    assert.equal(reduced.didReduceDof, true);
    assert.equal(reduced.label, '4 → 3');

    const unchanged = buildConstraintDofToast('equal', 3, 3);
    assert.equal(unchanged.didReduceDof, false);
    assert.equal(unchanged.label, '3');
  });
});
