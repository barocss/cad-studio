import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPickedSplinePoints,
  computeQuadViewportRects,
  createDefaultQuadViewportState,
  describeSharedGpuPool,
  pickSplinePointFromPane,
  projectWorldPointToPane,
  setPaneProjection,
  setQuadLayoutMode,
  updateCrosshairFromPane,
} from '../src/viewport/quadViewportLayout.ts';

test('1-up, 2-up, and 4-up layouts compute pixel-exact scissor rects on a shared GPUDevice pool', () => {
  const base = createDefaultQuadViewportState();
  const oneRects = computeQuadViewportRects(base, 1200, 800);
  assert.equal(oneRects.length, 1);
  assert.deepEqual(oneRects[0], { paneId: 'pane-persp', x: 0, y: 0, width: 1200, height: 800 });

  const two = setQuadLayoutMode(base, '2-up');
  const twoRects = computeQuadViewportRects(two, 1200, 800);
  assert.equal(twoRects.length, 2);
  assert.equal(twoRects[0].width + twoRects[1].width, 1200);

  const quad = setQuadLayoutMode(base, '4-up');
  const quadRects = computeQuadViewportRects(quad, 1200, 800);
  assert.equal(quadRects.length, 4);
  assert.deepEqual(quadRects[3], { paneId: 'pane-right', x: 600, y: 400, width: 600, height: 400 });

  const pool = describeSharedGpuPool(quad, 18);
  assert.equal(pool.drawPassesPerFrame, 4);
  assert.equal(pool.geometryBufferCount, 18);
  assert.equal(pool.duplicatedGeometryBuffers, 0);
});

test('cross-viewport projection guide hairlines synchronize across Top, Front, Right, and Perspective panes', () => {
  const quad = setQuadLayoutMode(createDefaultQuadViewportState(), '4-up');
  const world = [50, -25, 40] as const;

  const topLine = projectWorldPointToPane(world, quad.panes[0], 100);
  assert.equal(topLine.u, 0.75);
  assert.equal(topLine.v, 0.625);
  assert.equal(topLine.horizontalAxisLabel, 'X');
  assert.equal(topLine.verticalAxisLabel, 'Y');

  const frontLine = projectWorldPointToPane(world, quad.panes[2], 100);
  assert.equal(frontLine.u, 0.75);
  assert.equal(frontLine.v, 0.3);

  const rightLine = projectWorldPointToPane(world, quad.panes[3], 100);
  assert.equal(rightLine.u, 0.375);
  assert.equal(rightLine.v, 0.3);
});

test('multi-view point and spline picking preserves orthogonal depth across panes', () => {
  let state = setQuadLayoutMode(createDefaultQuadViewportState(), '4-up');

  state = pickSplinePointFromPane(state, 'pane-top', 0.7, 0.4, 1);
  assert.deepEqual(state.crosshairWorld, [40, 20, 0]);

  state = pickSplinePointFromPane(state, 'pane-front', 0.7, 0.2, 1);
  assert.deepEqual(state.crosshairWorld, [40, 20, 60]);

  state = updateCrosshairFromPane(state, 'pane-right', 0.4, 0.2, 1);
  assert.deepEqual(state.crosshairWorld, [40, -20, 60]);
  assert.equal(state.pickedSplinePoints.length, 2);

  state = setPaneProjection(state, 'pane-right', 'left');
  assert.equal(state.panes[3].projection, 'left');

  state = clearPickedSplinePoints(state);
  assert.equal(state.pickedSplinePoints.length, 0);
});
