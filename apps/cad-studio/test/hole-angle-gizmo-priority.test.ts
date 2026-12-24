import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { selectEffectiveCommandGizmo, type EffectiveCommandGizmoParts } from '../src/viewport/useCommandGizmos';
import type { TransformGizmo } from '../src/viewport/gizmo';

function makeGizmo(label: string): TransformGizmo {
  return {
    origin: [0, 0, 0],
    turnRings: [{
      id: label,
      axis: [0, 0, 1],
      radial: [1, 0, 0],
      label,
      color: '#38bdf8',
      snapDeg: 5,
      radiusScale: 1,
      valueDeg: 0,
      rangeDeg: [-180, 180],
    }],
  };
}

function emptyParts(): EffectiveCommandGizmoParts {
  return {
    gizmo: null,
    holeAngleGizmo: null,
    historyEditGizmo: null,
    extrudeDraftGizmo: null,
    chamferAngleGizmo: null,
    draftTiltGizmo: null,
    circularPatternGizmo: null,
    linearPatternGizmo: null,
    curvePatternGizmo: null,
    sweepTwistGizmo: null,
    mirrorGizmo: null,
  };
}

describe('selectEffectiveCommandGizmo', () => {
  it('prioritizes holeAngleGizmo over historyEditGizmo and draft/chamfer gizmos', () => {
    const hole = makeGizmo('hole-angle');
    const history = makeGizmo('history-edit');
    const extrudeDraft = makeGizmo('extrude-draft');
    const chamfer = makeGizmo('chamfer-angle');
    const draftTilt = makeGizmo('draft-tilt');

    const chosen = selectEffectiveCommandGizmo({
      ...emptyParts(),
      holeAngleGizmo: hole,
      historyEditGizmo: history,
      extrudeDraftGizmo: extrudeDraft,
      chamferAngleGizmo: chamfer,
      draftTiltGizmo: draftTilt,
    });

    assert.equal(chosen, hole);
  });

  it('still defers to active body/split gizmo when present', () => {
    const bodyGizmo = makeGizmo('body-gizmo');
    const hole = makeGizmo('hole-angle');

    const chosen = selectEffectiveCommandGizmo({
      ...emptyParts(),
      gizmo: bodyGizmo,
      holeAngleGizmo: hole,
    });

    assert.equal(chosen, bodyGizmo);
  });

  it('falls back to historyEditGizmo and feature gizmos when holeAngleGizmo is null', () => {
    const history = makeGizmo('history-edit');
    const mirror = makeGizmo('mirror');

    assert.equal(selectEffectiveCommandGizmo({
      ...emptyParts(),
      historyEditGizmo: history,
      mirrorGizmo: mirror,
    }), history);

    assert.equal(selectEffectiveCommandGizmo({
      ...emptyParts(),
      mirrorGizmo: mirror,
    }), mirror);

    assert.equal(selectEffectiveCommandGizmo(emptyParts()), null);
  });
});
