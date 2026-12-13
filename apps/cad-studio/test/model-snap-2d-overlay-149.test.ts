import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSmartAlignmentSnap,
  snapPointToModelTargets,
  type Bounds2D,
  type ModelSnapTarget2D,
} from '../src/sketch/sketch2dTransform';

const BRACKET_MODEL_TARGETS: readonly ModelSnapTarget2D[] = Object.freeze([
  // Bracket-01 outer corners (0..64 x 0..32) + center hole (32, 16)
  { point: [0, 0], kind: 'end' },
  { point: [64, 0], kind: 'end' },
  { point: [64, 32], kind: 'end' },
  { point: [0, 32], kind: 'end' },
  { point: [32, 0], kind: 'mid' },
  { point: [32, 32], kind: 'mid' },
  { point: [32, 16], kind: 'centre' },
]);

test('#149: Object Move snaps 2D Rectangle center (cx, cy) directly onto projected 3D hole center (32, 16)', () => {
  // Moving 10x10 rect near hole center (32, 16): center at (31.3, 16.6)
  const movingBox: Bounds2D = {
    minX: 26.3,
    minY: 11.6,
    maxX: 36.3,
    maxY: 21.6,
    cx: 31.3,
    cy: 16.6,
    width: 10,
    height: 10,
  };
  const res = computeSmartAlignmentSnap(movingBox, [], 1.5, {
    mode: 'move',
    modelTargets: BRACKET_MODEL_TARGETS,
  });

  assert.equal(res.snappedBox.cx, 32);
  assert.equal(res.snappedBox.cy, 16);
  assert.equal(res.guides.length, 2);
  assert.equal(res.guides[0].sourceKind, 'centre');
  assert.equal(res.guides[1].sourceKind, 'centre');
  assert.equal(res.lockedPoints.length, 1);
  assert.deepEqual(res.lockedPoints[0].point, [32, 16]);
  assert.equal(res.lockedPoints[0].kind, 'centre');
});

test('#149: Object Move & Resize snap 2D Rectangle outer edge (minX/maxX) onto projected 3D outer edge (64)', () => {
  // Move: right edge near x=64
  const moveBox: Bounds2D = {
    minX: 53.2,
    minY: 5,
    maxX: 63.2,
    maxY: 15,
    cx: 58.2,
    cy: 10,
    width: 10,
    height: 10,
  };
  const moveRes = computeSmartAlignmentSnap(moveBox, [], 1.5, {
    mode: 'move',
    modelTargets: BRACKET_MODEL_TARGETS,
  });
  assert.equal(moveRes.snappedBox.maxX, 64);
  assert.ok(moveRes.guides.some(g => g.axis === 'x' && g.value === 64 && g.sourceKind === 'end'));
  assert.ok(moveRes.lockedPoints.some(p => p.point[0] === 64));

  // Scale (east handle): drags maxX near 64
  const scaleBox: Bounds2D = {
    minX: 20,
    minY: 8,
    maxX: 63.4,
    maxY: 24,
    cx: 41.7,
    cy: 16,
    width: 43.4,
    height: 16,
  };
  const scaleRes = computeSmartAlignmentSnap(scaleBox, [], 1.5, {
    mode: 'scale',
    handle: 'e',
    modelTargets: BRACKET_MODEL_TARGETS,
  });
  assert.equal(scaleRes.snappedBox.maxX, 64);
  assert.equal(scaleRes.snappedBox.minX, 20);
  assert.ok(scaleRes.guides.some(g => g.axis === 'x' && g.value === 64 && g.sourceKind === 'end'));
});

test('#149: Pen & Path Edit Vertex snap directly to 3D hole center (point magnet) and 3D X/Y guides; Cmd suppresses', () => {
  // 1. Direct 2D point-to-point magnet onto hole center (32, 16)
  const magnet = snapPointToModelTargets([32.4, 15.6], BRACKET_MODEL_TARGETS, 1.2, 1.0, false);
  assert.equal(magnet.snapped, true);
  assert.deepEqual(magnet.point, [32, 16]);
  assert.equal(magnet.lockedPoints.length, 1);
  assert.equal(magnet.lockedPoints[0].kind, 'centre');
  assert.equal(magnet.guides.length, 2);

  // 2. Axis alignment guide only (near X=64, far from Y=0/32)
  const axisOnly = snapPointToModelTargets([63.5, 22], BRACKET_MODEL_TARGETS, 1.2, 1.0, false);
  assert.equal(axisOnly.snapped, true);
  assert.deepEqual(axisOnly.point, [64, 22]);
  assert.equal(axisOnly.guides.length, 1);
  assert.equal(axisOnly.guides[0].axis, 'x');
  assert.equal(axisOnly.guides[0].value, 64);

  // 3. Holding Cmd (suppress=true) disables snapping completely
  const suppressed = snapPointToModelTargets([32.4, 15.6], BRACKET_MODEL_TARGETS, 1.2, 1.0, true);
  assert.equal(suppressed.snapped, false);
  assert.deepEqual(suppressed.point, [32.4, 15.6]);
  assert.equal(suppressed.guides.length, 0);
  assert.equal(suppressed.lockedPoints.length, 0);

  const moveSuppressed = computeSmartAlignmentSnap(
    { minX: 26.3, minY: 11.6, maxX: 36.3, maxY: 21.6, cx: 31.3, cy: 16.6, width: 10, height: 10 },
    [],
    1.5,
    { mode: 'move', suppress: true, modelTargets: BRACKET_MODEL_TARGETS },
  );
  assert.equal(moveSuppressed.dx, 0);
  assert.equal(moveSuppressed.dy, 0);
  assert.equal(moveSuppressed.lockedPoints.length, 0);
});
