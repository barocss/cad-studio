import test from 'node:test';
import assert from 'node:assert/strict';
import type { SketchShape } from '@barocss/cad-model/sketch';
import { shapeNode, xyPlane } from '@barocss/cad-model/sketch';
import { manualSketchRegion } from '../src/sketch/manualSketchRegion';
import { computeExactShapeMetrics } from '../src/sketch/sketchRegionShade';
import { computeSketchLocalCenter } from '../src/app/sketchSpatialTransform';

function makeCrescent2Vertex(): Extract<SketchShape, { kind: 'polygon' }> {
  return {
    kind: 'polygon',
    points: [[0, 0], [40, 0]],
    closed: true,
    pending: false,
    beziers: [
      { cp1: [10, 20], cp2: [30, 20] },
      { cp1: [30, 10], cp2: [10, 10] },
    ],
  };
}

function makeCurvedTriangle3Vertex(): Extract<SketchShape, { kind: 'polygon' }> {
  return {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [20, 30]],
    closed: true,
    pending: false,
    beziers: [
      { cp1: [12, -16], cp2: [28, -16] },
      { cp1: [44, 14], cp2: [36, 26] },
      { cp1: [4, 26], cp2: [-4, 14] },
    ],
  };
}

test('2-vertex closed cubic Bézier crescent preserves area, perimeter, and region bounds', () => {
  const crescent = makeCrescent2Vertex();

  const metrics = computeExactShapeMetrics(crescent);
  assert.ok(metrics, 'computeExactShapeMetrics must return metrics for 2-vertex closed cubic Bézier');
  assert.ok(metrics.areaMm2 > 150, `expected positive crescent area, got ${metrics.areaMm2}`);
  assert.ok(metrics.perimeterMm > 80, `expected curved perimeter > 80, got ${metrics.perimeterMm}`);

  const reg = manualSketchRegion([], { plane: xyPlane(), tool: 'select', shape: crescent, done: [] });
  assert.ok(reg[1][1] >= 15, `expected manualSketchRegion maxY >= 15, got ${reg[1][1]}`);
});

test('3-vertex closed cubic Bézier polygon preserves curved area and local center', () => {
  const tri = makeCurvedTriangle3Vertex();

  // Straight triangle area is 0.5 * 40 * 30 = 600 mm^2; outward-bowed Bézier triangle must be strictly larger
  const metrics = computeExactShapeMetrics(tri);
  assert.ok(metrics, 'computeExactShapeMetrics must return metrics');
  assert.ok(metrics.areaMm2 > 900, `expected curved area > 900 (straight=600), got ${metrics.areaMm2}`);

  const node = shapeNode({ plane: xyPlane(), tool: 'select', shape: tri, done: [] });
  if (node) {
    const center = computeSketchLocalCenter(node);
    assert.ok(center[1] < 15, `expected curved center Y < 15, got ${center[1]}`);
  }
});
