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
import { computeExactShapeMetrics, formatRegionHoverLabel } from '../src/sketch/sketchRegionShade';
import { computeSketchLocalCenter } from '../src/app/sketchSpatialTransform';
import { collectSketchRegions, polygonCentroid } from '../src/sketch/vectorNetworkSketch';
import { applyUniformSmartGap, scaleShapeProportionally, tidyUpShapes } from '../src/sketch/sketchVectorWaveB';
import { insertMidPathVertexOnSegment } from '../src/sketch/sketchVectorWaveA';
import { alignmentAnchorKey, roundAlignmentCoord } from '../src/sketch/sketchAlignmentGuides';
import { guardSketchOffsetCommit } from '../src/sketch/sketchOffsetSafetyGuard';
import { analyzeSketchDiagnostics } from '../src/sketch/sketchDiagnostics';
import { nudgeSketchShapes } from '../src/sketch/sketchErgonomics';
import { cloneSelectedShapes, distributeSelectedShapes, duplicateStepRepeatShapes } from '../src/sketch/sketch2dLayoutOps';
import { applyCircularSketchPattern2D, translateShapeExact } from '../src/sketch/sketchPattern2d';
import { computeArcRadialLeader, computeLinearSpanGeometry, normalizePolygonDimKey } from '../src/viewport/sketchDimensionGeometry';
import { detectAnalyticSlotFromPolygon } from '../src/sketch/restoreNativeSlots';
import { buildDxfImportDoc } from '../src/files/dxfImportModel';
import { emptyDoc } from '@barocss/cad-model/doc';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import {
  computeDeadzonedVertexDragTarget,
  createEmptyCanvasVectorNetwork,
  dragBezierTangentHandle,
  getPenRubberBandPreview,
  penPlaceVertex,
  snapVectorAngle15Deg,
} from '../src/sketch/canvasVectorNetwork';
import { evaluateAdaptiveConstraintsForSelection } from '../src/sketch/constraintContextBar';
import { sketchNodeToSweepPath3D } from '../src/sketch/openPathSweepBridge';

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

test('non-finite input guards in scaleShapeProportionally, computeExactShapeMetrics, polygonCentroid, and roundAlignmentCoord (#1636)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
  assert.deepEqual(scaleShapeProportionally(rect, Number.NaN, [0, 0]), rect);
  assert.deepEqual(scaleShapeProportionally(rect, 2, [Number.NaN, 0]), rect);

  assert.equal(
    computeExactShapeMetrics({ kind: 'polygon', points: [[Number.NaN, 0], [10, 0], [10, 10]], closed: true, pending: false }),
    null,
  );
  assert.equal(
    computeExactShapeMetrics({ kind: 'circle', c: [0, 0], r: Number.NaN }),
    null,
  );
  assert.deepEqual(polygonCentroid([[Number.NaN, 0], [10, 0], [10, 10]]), [0, 0]);
  assert.equal(roundAlignmentCoord(Number.NaN), 0);
  assert.equal(roundAlignmentCoord(Number.POSITIVE_INFINITY), 0);
});

test('non-finite input guards in offsetSelectedShapes and guardSketchOffsetCommit (#1672)', () => {
  const badRect: SketchShape = { kind: 'rectangle', a: [Number.NaN, 0], b: [20, 10] };
  const badCircle: SketchShape = { kind: 'circle', c: [0, 0], r: Number.NaN };
  const badSlot: SketchShape = { kind: 'slot', a: [0, 0], b: [20, 0], r: Number.NaN };
  const badPoly: SketchShape = {
    kind: 'polygon',
    points: [[Number.NaN, 0], [20, 0], [20, 10]],
    closed: true,
    pending: false,
  };
  assert.equal(offsetSelectedShapes([badRect], [0], 2).ok, false);
  assert.equal(offsetSelectedShapes([badCircle], [0], 2).ok, false);
  assert.equal(offsetSelectedShapes([badSlot], [0], 2).ok, false);
  assert.equal(offsetSelectedShapes([badPoly], [0], 2).ok, false);

  const guardNaN = guardSketchOffsetCommit({
    sourceLoopCount: 1,
    offsetDistanceMm: 2,
    resultVertexCount: Number.NaN,
    hasNonFiniteCoordinate: false,
    snapshotId: 'snap-1',
  });
  assert.equal(guardNaN.ok, false);
  if (!guardNaN.ok) {
    assert.equal(guardNaN.code, 'INVALID_OFFSET_GEOMETRY');
  }
});

test('sketchDiagnostics handles Polygon.beziers crossings/duplicates and skips non-finite vertices (#1704)', () => {
  const makeSketchState = (shapes: readonly SketchShape[]) =>
    ({
      plane: xyPlane(),
      done: shapes.slice(0, -1),
      shape: shapes[shapes.length - 1] ?? null,
    }) as Parameters<typeof analyzeSketchDiagnostics>[0];

  // 1. Polygon with bottom cubic Bézier bowing up to y ≈ 75 crossed by a horizontal line at y = 50
  const bowedPoly: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [100, 0], [100, 100], [0, 100]],
    closed: true,
    pending: false,
    beziers: [{ cp1: [25, 100], cp2: [75, 100] }, null, null, null],
  };
  const crossLine: SketchShape = {
    kind: 'polygon',
    points: [[-10, 50], [110, 50]],
    closed: false,
    pending: false,
  };
  const diagCross = analyzeSketchDiagnostics(makeSketchState([bowedPoly, crossLine]));
  assert.ok(
    diagCross.selfIntersections.length >= 4,
    `expected >= 4 crossings (2 vertical + 2 Bézier), got ${diagCross.selfIntersections.length}`,
  );

  // 2. Curved Bézier edge paired with straight chord sharing endpoints must NOT be flagged as duplicate
  const bezEdge: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [100, 0]],
    closed: false,
    pending: false,
    beziers: [{ cp1: [30, 50], cp2: [70, 50] }],
  };
  const chordEdge: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [100, 0]],
    closed: false,
    pending: false,
  };
  const diagDup = analyzeSketchDiagnostics(makeSketchState([bezEdge, chordEdge]));
  assert.equal(diagDup.duplicateSegments.length, 0, 'Bézier curve must not be flagged as duplicate of its chord');

  // 3. Non-finite polygon vertices must not emit NaN bounds/detailText
  const badOpen: SketchShape = {
    kind: 'polygon',
    points: [[Number.NaN, 0], [10, 0]],
    closed: false,
    pending: false,
  };
  const diagNaN = analyzeSketchDiagnostics(makeSketchState([badOpen]));
  assert.equal(diagNaN.openEndpoints.length, 0);
  assert.equal(diagNaN.selfIntersections.length, 0);
});

test('non-finite guards in nudgeSketchShapes, tidyUpShapes, applyUniformSmartGap, insertMidPathVertexOnSegment, formatRegionHoverLabel, alignmentAnchorKey (#1649)', () => {
  const r0: SketchShape = { kind: 'rectangle', a: [0, 0], b: [10, 10] };
  const r1: SketchShape = { kind: 'rectangle', a: [20, 0], b: [30, 10] };
  const rBad: SketchShape = { kind: 'rectangle', a: [Number.NaN, 0], b: [10, 10] };
  const sketch = { plane: xyPlane(), done: [], shape: r0 } as Parameters<typeof nudgeSketchShapes>[0];
  assert.equal(nudgeSketchShapes(sketch, [0], Number.NaN, 5).ok, false);
  assert.equal(nudgeSketchShapes(sketch, [0], 5, Number.POSITIVE_INFINITY).ok, false);

  assert.equal(tidyUpShapes([r0, r1], [0, 1], { defaultGapMm: Number.NaN }).ok, false);
  const tidyWithBad = tidyUpShapes([r0, rBad, r1], [0, 1, 2]);
  assert.equal(tidyWithBad.ok, true);
  if (tidyWithBad.ok) {
    const outR1 = tidyWithBad.shapes[2] as Extract<SketchShape, { kind: 'rectangle' }>;
    assert.equal(Number.isFinite(outR1.a[0]) && Number.isFinite(outR1.a[1]), true);
  }

  const gapOut = applyUniformSmartGap([r0, r1], [0, 1], 'horizontal', Number.NaN);
  assert.deepEqual(gapOut[1], r1);

  const emptyNet = { vertices: [], segments: [], activeVertexId: null, selectedVertexIds: [] } as Parameters<typeof insertMidPathVertexOnSegment>[0];
  assert.equal(insertMidPathVertexOnSegment(emptyNet, 'seg-1', Number.NaN).ok, false);

  assert.equal(formatRegionHoverLabel(Number.NaN, Number.POSITIVE_INFINITY), '0.0 mm² · 0.0 mm');
  assert.equal(alignmentAnchorKey([Number.NaN, Number.POSITIVE_INFINITY]), '0:0');
});

test('non-finite guards in sketch2dLayoutOps, sketchPattern2d, and sketchDimensionGeometry (#1656)', () => {
  const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [10, 10] };
  const rNan: SketchShape = { kind: 'rectangle', a: [Number.NaN, 0], b: [10, 10] };
  const r3: SketchShape = { kind: 'rectangle', a: [40, 0], b: [50, 10] };

  assert.equal(cloneSelectedShapes([r1], [0], Number.NaN, 5).newIndices.length, 0);
  assert.equal(duplicateStepRepeatShapes([r1], [0], { kind: 'move', dx: Number.NaN, dy: Number.POSITIVE_INFINITY }).newIndices.length, 0);
  assert.equal(duplicateStepRepeatShapes([r1], [0], { kind: 'scale', scaleX: Number.NaN, scaleY: 2 }).newIndices.length, 0);
  const distOut = distributeSelectedShapes([r1, rNan, r3], [0, 1, 2], 'horizontal');
  assert.deepEqual(distOut[2], r3);

  assert.deepEqual(translateShapeExact(r1, Number.NaN, 5), r1);
  assert.equal(
    applyCircularSketchPattern2D([r1], { targetIndices: [0], center: [Number.NaN, 0], count: 4, totalAngleDeg: 360 }).ok,
    false,
  );

  const leader = computeArcRadialLeader([Number.NaN, 0], [10, 0], Number.POSITIVE_INFINITY);
  assert.equal(Number.isFinite(leader.center[0]) && Number.isFinite(leader.leaderEnd[0]) && Number.isFinite(leader.pillAt[0]), true);

  const span = computeLinearSpanGeometry([0, 0], [10, Number.NaN], [5, 5], 26);
  assert.equal(span.arrow2Path.includes('NaN'), false);
  assert.equal(Number.isFinite(span.pillAt[0]) && Number.isFinite(span.pillAt[1]), true);

  const nanBulgePoly: Extract<SketchShape, { kind: 'polygon' }> = {
    kind: 'polygon',
    points: [[0, 0], [10, 0], [10, 10]],
    bulges: [Number.NaN, 0, 0],
    closed: true,
    pending: false,
  };
  assert.equal(normalizePolygonDimKey(nanBulgePoly, 'rad0'), 'rad0');
});

test('non-finite guards in detectAnalyticSlotFromPolygon and buildDxfImportDoc (#1661)', () => {
  const nanSlot: Extract<SketchShape, { kind: 'polygon' }> = {
    kind: 'polygon',
    points: [[Number.NaN, -5], [20, -5], [20, 5], [0, 5]],
    bulges: [0, 1, 0, 1],
    closed: true,
    pending: false,
  };
  assert.equal(detectAnalyticSlotFromPolygon(nanSlot), null);

  const infSlot: Extract<SketchShape, { kind: 'polygon' }> = {
    kind: 'polygon',
    points: [[Number.POSITIVE_INFINITY, -5], [20, -5], [20, 5], [0, 5]],
    bulges: [0, 1, 0, 1],
    closed: true,
    pending: false,
  };
  assert.equal(detectAnalyticSlotFromPolygon(infSlot), null);

  const badPreview = {
    sketch: {
      profiles: [
        {
          outer: [{ kind: 'line', start: [Number.NaN, 0], end: [10, 0] }],
          holes: [],
          netArea: 100,
          bounds: { min: [Number.NaN, 0], max: [10, 0] },
        },
      ],
      openPaths: [],
      warnings: [],
    },
    profileCount: 1,
    holeCount: 0,
    openPathCount: 0,
    boundsMM: { min: [Number.NaN, 0], max: [10, 0] },
    widthMM: 10,
    heightMM: 0,
    unitLabel: 'mm',
    outerSvgPaths: [],
    holeSvgPaths: [],
    openSvgPaths: [],
    warningCount: 0,
    warningSample: null,
  } as unknown as Parameters<typeof buildDxfImportDoc>[1];

  assert.throws(
    () =>
      buildDxfImportDoc(emptyDoc(), badPreview, {
        plane: 'xy',
        outputMode: 'sketch',
        targetMode: 'new-part',
        extrudeHeightMM: 10,
        centerOnOrigin: true,
      }),
    /non-finite/i,
  );
});

test('inlineSegmentDimension rejects NaN trailing vertex & 1e308 overflow (#1693)', () => {
  const mkNet = (x0: number, y0: number, x1: number, y1: number) => ({
    ...createEmptyCanvasVectorNetwork('select'),
    vertices: [
      { id: 'v0', x: x0, y: y0, tangentSymmetry: 'independent' as const },
      { id: 'v1', x: x1, y: y1, tangentSymmetry: 'independent' as const },
    ],
    segments: [
      { id: 's0', startVertexId: 'v0', endVertexId: 'v1', kind: 'line' as const, sourceShapeIndex: 0 },
    ],
  });
  const nanPoly: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [10, 0], [Number.NaN, 0]],
    closed: false,
    pending: false,
  };
  const nanRes = applyInlineSegmentDimensionToShapes([nanPoly], mkNet(0, 0, 10, 0), 's0', 25);
  assert.equal(nanRes.handled, true);
  if (nanRes.handled) assert.equal(nanRes.ok, false);

  const hugePoly: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [1e308, 0], [1e308, 10]],
    closed: false,
    pending: false,
  };
  const hugeRes = applyInlineSegmentDimensionToShapes([hugePoly], mkNet(0, 0, 1e308, 0), 's0', 25);
  assert.equal(hugeRes.handled, true);
  if (hugeRes.handled) assert.equal(hugeRes.ok, false);
});

test('canvasVectorNetwork non-finite guards, Bézier H/V exclusion, and curve sweep NaN guard (#1700)', () => {
  assert.deepEqual(snapVectorAngle15Deg(Number.NaN, 10), [0, 0]);
  assert.deepEqual(snapVectorAngle15Deg(Number.POSITIVE_INFINITY, 10), [0, 0]);

  const net0 = createEmptyCanvasVectorNetwork('pen');
  const placedBad = penPlaceVertex(net0, [Number.NaN, Number.POSITIVE_INFINITY]);
  assert.equal(placedBad.next.vertices.length, 0);

  const p1 = penPlaceVertex(net0, [0, 0]);
  const p2 = penPlaceVertex(p1.next, [20, 0], [5, 10]);
  const bezId = p2.createdSegmentId!;
  const afterBadDrag = dragBezierTangentHandle(p2.next, bezId, 'start', [Number.NaN, Number.POSITIVE_INFINITY]);
  assert.equal(afterBadDrag, p2.next);

  const badDrag = computeDeadzonedVertexDragTarget([0, 0], [10, 0], [0, 0], [Number.NaN, 5], [10, 10], false, 4);
  assert.equal(badDrag.moved, false);
  assert.deepEqual(badDrag.target, [10, 10]);

  assert.equal(getPenRubberBandPreview(p1.next, [Number.NaN, Number.POSITIVE_INFINITY]), null);

  const bezPoly: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [100, 0], [100, 50], [0, 50]],
    closed: true,
    pending: false,
    beziers: [{ cp1: [30, 50], cp2: [70, 50] }, null, null, null],
  };
  const evalBez = evaluateAdaptiveConstraintsForSelection({
    plane: xyPlane(),
    done: [],
    shape: bezPoly,
    tool: 'select',
    picked: [{ kind: 'edge', i: 0 }],
  } as Parameters<typeof evaluateAdaptiveConstraintsForSelection>[0]);
  const horiz = evalBez.items.find(it => it.id === 'horizontal');
  const vert = evalBez.items.find(it => it.id === 'vertical');
  assert.equal(horiz?.enabled, false);
  assert.equal(vert?.enabled, false);

  const badCurveDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'sketch',
        profile: 'curve',
        curves: [
          {
            degree: 1,
            knots: [0, 0, 1, 1],
            controlPoints: [[0, 0, 0], [Number.NaN, 10, 0]],
            weights: [1, 1],
          },
        ],
      },
    ],
  } as unknown as Parameters<typeof sketchNodeToSweepPath3D>[0];
  assert.equal(sketchNodeToSweepPath3D(badCurveDoc, 0).ok, false);
});
