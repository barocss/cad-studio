import test from 'node:test';
import assert from 'node:assert/strict';
import type { SketchShape } from '@barocss/cad-model/sketch';
import { detectSketchRegions, profileOf, shapeNode, xyPlane } from '@barocss/cad-model/sketch';
import {
  classifyOffsetDirectionForPoint,
  computeShapeBounds,
  hitTestSketchShape,
  offsetSelectedShapes,
} from '../src/sketch/sketch2dTransform';
import { manualSketchRegion } from '../src/sketch/manualSketchRegion';
import { computeExactShapeMetrics } from '../src/sketch/sketchRegionShade';
import { computeSketchLocalCenter } from '../src/app/sketchSpatialTransform';
import { collectSketchRegions } from '../src/sketch/vectorNetworkSketch';

function makeCrescent2Vertex(): Extract<SketchShape, { kind: 'polygon' }> {
  // 2-vertex closed cubic Bézier crescent spanning X=[0, 40], Y=0 at both vertices,
  // upper curve bowed to Y=15 and lower curve bowed to Y=7.5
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
      { cp1: [12, -16], cp2: [28, -16] }, // bows downward below Y=0
      { cp1: [44, 14], cp2: [36, 26] },
      { cp1: [4, 26], cp2: [-4, 14] },
    ],
  };
}

test('2-vertex closed cubic Bézier crescent has non-zero bounds, area, hit-test, and offset', () => {
  const crescent = makeCrescent2Vertex();
  const bounds = computeShapeBounds(crescent);
  assert.ok(bounds, 'bounds must exist for 2-vertex closed cubic Bézier');
  assert.ok(bounds.width >= 39.9, `expected width ~40, got ${bounds.width}`);
  // Cubic Bézier B(0.5) for y=[0, 20, 20, 0] is 15; y=[0, 10, 10, 0] is 7.5
  assert.ok(Math.abs(bounds.maxY - 15) < 1e-4, `expected maxY=15, got ${bounds.maxY}`);
  assert.ok(Math.abs(bounds.minY - 0) < 1e-4, `expected minY=0, got ${bounds.minY}`);
  assert.ok(bounds.height > 14.9, `expected height ~15, got ${bounds.height}`);

  // Exact region metrics must NOT drop 2-vertex closed cubic Bézier crescent
  const metrics = computeExactShapeMetrics(crescent);
  assert.ok(metrics, 'computeExactShapeMetrics must return metrics for 2-vertex closed cubic Bézier');
  assert.ok(metrics.areaMm2 > 150, `expected positive crescent area, got ${metrics.areaMm2}`);
  assert.ok(metrics.perimeterMm > 80, `expected curved perimeter > 80, got ${metrics.perimeterMm}`);

  // Offset outward by 2 mm must succeed and follow the curve (NOT return null)
  const offsetRes = offsetSelectedShapes([crescent], [0], 2);
  assert.ok(offsetRes, 'offset must succeed for 2-vertex closed Bézier crescent');
  assert.ok(offsetRes.shapes.length >= 2, 'offset must append a new shape');
  const offsetShape = offsetRes.shapes[offsetRes.shapes.length - 1]!;
  assert.equal(offsetShape.kind, 'polygon');
  assert.equal(offsetShape.closed, true);
  assert.ok(offsetShape.points.length >= 16, `expected curved sampled ring, got ${offsetShape.points.length} pts`);
  const offBounds = computeShapeBounds(offsetShape);
  assert.ok(offBounds && offBounds.maxY > 16.5, `expected outward offset maxY > 16.5, got ${offBounds?.maxY}`);

  // Hit-testing and offset direction classification must recognize curve interior & exterior
  assert.equal(hitTestSketchShape([crescent], [20, 11], 0.5), 0, 'point inside crescent must hit');
  assert.equal(hitTestSketchShape([crescent], [20, 3], 0.5), null, 'point outside crescent cavity must miss');
  assert.equal(classifyOffsetDirectionForPoint([crescent], [0], [20, 11]), 'inward');
  assert.equal(classifyOffsetDirectionForPoint([crescent], [0], [20, 3]), 'outward');

  // manualSketchRegion must include Bézier handles in Y bounds
  const reg = manualSketchRegion([], { plane: xyPlane(), tool: 'select', shape: crescent, done: [] });
  assert.ok(reg[1][1] >= 15, `expected manualSketchRegion maxY >= 15, got ${reg[1][1]}`);

  // Note: `@barocss/cad-model/sketch`'s shapeNode returns null for 2-vertex polygon with only `beziers`;
  // verify computeSketchLocalCenter directly on the 3-vertex closed cubic Bézier below.
});

test('3-vertex closed cubic Bézier polygon preserves curvature in bounds, metrics, and outward offset', () => {
  const tri = makeCurvedTriangle3Vertex();
  const bounds = computeShapeBounds(tri);
  assert.ok(bounds, 'bounds must exist');
  // Bottom segment y=[0, -16, -16, 0] reaches minY = -12 (beyond straight chord Y=0)
  assert.ok(Math.abs(bounds.minY - (-12)) < 1e-4, `expected minY=-12, got ${bounds.minY}`);
  assert.ok(bounds.maxX > 40, `expected maxX > 40 from curved right side, got ${bounds.maxX}`);
  assert.ok(bounds.minX < 0, `expected minX < 0 from curved left side, got ${bounds.minX}`);

  // Straight triangle area is 0.5 * 40 * 30 = 600 mm^2; outward-bowed Bézier triangle must be strictly larger
  const metrics = computeExactShapeMetrics(tri);
  assert.ok(metrics, 'computeExactShapeMetrics must return metrics');
  assert.ok(metrics.areaMm2 > 900, `expected curved area > 900 (straight=600), got ${metrics.areaMm2}`);

  const offsetRes = offsetSelectedShapes([tri], [0], 2);
  assert.ok(offsetRes, 'offset must succeed for 3-vertex closed Bézier polygon');
  const offsetShape = offsetRes.shapes[offsetRes.shapes.length - 1]!;
  assert.equal(offsetShape.kind, 'polygon');
  assert.ok(offsetShape.points.length >= 24, `expected curved sampled offset ring, got ${offsetShape.points.length} pts`);
  const offBounds = computeShapeBounds(offsetShape);
  assert.ok(offBounds && offBounds.minY < -13.5, `expected outward offset minY < -13.5, got ${offBounds?.minY}`);

  // computeSketchLocalCenter must include cubic Bézier control handles (minY drops below 0)
  const node = shapeNode({ plane: xyPlane(), tool: 'select', shape: tri, done: [] });
  if (node) {
    const center = computeSketchLocalCenter(node);
    assert.ok(center[1] < 15, `expected curved center Y < 15 (pulled by bottom curve), got ${center[1]}`);
  }
});

test('open polygon with cubic Bézier segment respects curve in bounds and offset', () => {
  const openBez: Extract<SketchShape, { kind: 'polygon' }> = {
    kind: 'polygon',
    points: [[0, 0], [40, 0]],
    closed: false,
    pending: false,
    beziers: [
      { cp1: [10, 20], cp2: [30, 20] },
      null,
    ],
  };
  const bounds = computeShapeBounds(openBez);
  assert.ok(bounds);
  assert.ok(Math.abs(bounds.maxY - 15) < 1e-4, `expected maxY=15, got ${bounds.maxY}`);

  const offsetRes = offsetSelectedShapes([openBez], [0], 2);
  assert.ok(offsetRes);
  const offsetShape = offsetRes.shapes[offsetRes.shapes.length - 1]!;
  assert.equal(offsetShape.kind, 'polygon');
  assert.ok(offsetShape.points.length >= 4, `expected curved open offset, got ${offsetShape.points.length} pts`);
});

test('collectSketchRegions preserves curved NURBS rings for 2-vertex crescent and 3-vertex Bézier loop (#1544)', () => {
  const crescent = makeCrescent2Vertex();
  const crescentRegions = collectSketchRegions([crescent]);
  assert.equal(crescentRegions.length, 1, '2-vertex crescent must yield 1 closed region');
  assert.ok(crescentRegions[0]!.ring.length >= 16, `expected curved ring >= 16 pts, got ${crescentRegions[0]!.ring.length}`);
  const crescentMaxY = Math.max(...crescentRegions[0]!.ring.map(p => p[1]));
  assert.ok(crescentMaxY >= 14.5, `expected crescent region ring maxY >= 14.5, got ${crescentMaxY}`);

  const tri = makeCurvedTriangle3Vertex();
  const triRegions = collectSketchRegions([tri]);
  assert.equal(triRegions.length, 1, '3-vertex curved Bézier polygon must yield 1 closed region');
  assert.ok(triRegions[0]!.ring.length >= 16, `expected curved fill ring (not 3-pt triangle), got ${triRegions[0]!.ring.length}`);
  const triMinY = Math.min(...triRegions[0]!.ring.map(p => p[1]));
  assert.ok(triMinY <= -11, `expected curved region fill minY <= -11, got ${triMinY}`);
});

test('outward offset of 3-vertex sharp-cusp Bézier loop avoids self-intersection and extrudes cleanly (#1544)', () => {
  const cusp: Extract<SketchShape, { kind: 'polygon' }> = {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [20, 30]],
    closed: true,
    pending: false,
    beziers: [
      { cp1: [12, -16], cp2: [28, -16] },
      { cp1: [38, 28], cp2: [22, 5] },
      { cp1: [18, 5], cp2: [2, 28] },
    ],
  };
  const offsetRes = offsetSelectedShapes([cusp], [0], 2);
  assert.equal(offsetRes.ok, true, 'sharp-cusp Bézier offset must succeed');
  if (!offsetRes.ok) return;
  const offsetShape = offsetRes.shapes[offsetRes.shapes.length - 1]!;
  const prof = profileOf([offsetShape], {}, { allowNested: true });
  assert.ok(!('error' in prof), `offset shape must not self-intersect: ${'error' in prof ? prof.error : ''}`);
  const regions = detectSketchRegions([cusp, offsetShape]);
  assert.equal(regions.length, 2, `expected 2 clean regions (inner + outer ring), got ${regions.length}`);
});
