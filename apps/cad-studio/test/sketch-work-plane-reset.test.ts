import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SketchState } from '@barocss/cad-model/sketch';
import { applySketchWorkPlanePreset, sketchWorkPlaneAxes } from '../src/app/sketchWorkPlane';

function makeSnappedSketch(): SketchState {
  return {
    plane: {
      origin: [12, -34, 50],
      xAxis: [0, 1, 0],
      normal: [1, 0, 0],
    },
    anchor: {
      kind: 'face',
      offset: 50,
      angle: 15,
      face: {
        plane: { origin: [0, 0, 50], xAxis: [1, 0, 0], normal: [0, 0, 1] },
        base: { node: 2, side: 'top' },
      },
    },
    tool: 'rectangle',
    shape: null,
    done: [],
  };
}

describe('applySketchWorkPlanePreset', () => {
  it('resets origin to [0,0,0] and syncs anchor.kind with offset 0 for XY, XZ, YZ', () => {
    const prev = makeSnappedSketch();
    for (const preset of ['xy', 'xz', 'yz'] as const) {
      const next = applySketchWorkPlanePreset(prev, preset);
      const expectedAxes = sketchWorkPlaneAxes(preset);
      assert.deepEqual(next.plane.origin, [0, 0, 0]);
      assert.deepEqual(next.plane.xAxis, expectedAxes.xAxis);
      assert.deepEqual(next.plane.normal, expectedAxes.normal);
      assert.deepEqual(next.anchor, { kind: preset, offset: 0 });
    }
  });

  it('preserves unrelated sketch state when resetting work plane', () => {
    const prev = makeSnappedSketch();
    const next = applySketchWorkPlanePreset(prev, 'xz');
    assert.equal(next.tool, 'rectangle');
    assert.equal(next.shape, null);
    assert.deepEqual(next.done, []);
  });
});
