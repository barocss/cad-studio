import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeCatmullRomBezierChain3D } from '../src/skeleton/useSkeletonEditor';

describe('PR 3 — 3D Sketch 3-Point Arc, Smooth G1 3D Spline & Curve-on-Face Surface Projection', () => {
  it('computes G1 continuous 3D Catmull-Rom cubic Bézier control handles across spatial fit-point chains', () => {
    const twoPt = computeCatmullRomBezierChain3D([[0, 0, 0], [30, 0, 15]]);
    assert.equal(twoPt.length, 1);
    assert.deepEqual(twoPt[0].c1, [10, 0, 5]);
    assert.deepEqual(twoPt[0].c2, [20, 0, 10]);

    const multiPt = computeCatmullRomBezierChain3D([
      [0, 0, 0],
      [20, 15, 10],
      [45, 5, 25],
      [60, 20, 35],
    ]);
    assert.equal(multiPt.length, 3);
    const p1 = [20, 15, 10];
    const inVec = [p1[0] - multiPt[0].c2[0], p1[1] - multiPt[0].c2[1], p1[2] - multiPt[0].c2[2]];
    const outVec = [multiPt[1].c1[0] - p1[0], multiPt[1].c1[1] - p1[1], multiPt[1].c1[2] - p1[2]];
    assert.ok(Math.hypot(inVec[0] - outVec[0], inVec[1] - outVec[1], inVec[2] - outVec[2]) < 1e-9);
  });
});
