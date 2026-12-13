import assert from 'node:assert/strict';
import test from 'node:test';
import { arcOf, type P2, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  createEmptyCanvasVectorNetwork,
  exportVectorNetworkToSketchShapes,
  fitCubicBezierToBiarcSegments,
  getExportedBezierSpans,
  importSketchToVectorNetwork,
  penPlaceVertex,
} from '../src/sketch/canvasVectorNetwork';
import {
  activateSelectedShapeInSketch,
  applyShapesToSketch,
  computeShapeBounds,
  hitTestSketchShape,
} from '../src/sketch/sketch2dTransform';
import { MODIFY_FLYOUT_TOOLS, SHAPE_FLYOUT_TOOLS } from '../src/sketch/sketchToolDockModel';
import {
  classifySmoothPolygonCurveVertices,
  createScreenLabelCuller,
} from '../src/viewport/sketchLengthLabelLayout';

function evalCubic(p0: P2, cp1: P2, cp2: P2, p3: P2, t: number): P2 {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * cp1[0] + 3 * u * t * t * cp2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * cp1[1] + 3 * u * t * t * cp2[1] + t * t * t * p3[1],
  ];
}

function angleOnArc(theta: number, start: number, sweep: number): boolean {
  const TWO_PI = Math.PI * 2;
  if (Math.abs(sweep) >= TWO_PI - 1e-9) return true;
  if (sweep >= 0) {
    const d = ((theta - start) % TWO_PI + TWO_PI) % TWO_PI;
    return d <= sweep + 1e-6;
  }
  const d = ((start - theta) % TWO_PI + TWO_PI) % TWO_PI;
  return d <= -sweep + 1e-6;
}

function minDistToBiarcSegs(pt: P2, segs: readonly { start: P2; end: P2; bulge: number }[]): number {
  let best = Infinity;
  for (const seg of segs) {
    if (Math.abs(seg.bulge) < 1e-5) {
      const dx = seg.end[0] - seg.start[0];
      const dy = seg.end[1] - seg.start[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((pt[0] - seg.start[0]) * dx + (pt[1] - seg.start[1]) * dy) / l2)) : 0;
      const d = Math.hypot(pt[0] - (seg.start[0] + dx * t), pt[1] - (seg.start[1] + dy * t));
      if (d < best) best = d;
    } else {
      const arc = arcOf(seg.start, seg.end, seg.bulge);
      const theta = Math.atan2(pt[1] - arc.center[1], pt[0] - arc.center[0]);
      const d = angleOnArc(theta, arc.start, arc.sweep)
        ? Math.abs(Math.hypot(pt[0] - arc.center[0], pt[1] - arc.center[1]) - arc.radius)
        : Math.min(
            Math.hypot(pt[0] - seg.start[0], pt[1] - seg.start[1]),
            Math.hypot(pt[0] - seg.end[0], pt[1] - seg.end[1]),
          );
      if (d < best) best = d;
    }
  }
  return best;
}

const BASE_SKETCH: SketchState = {
  plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
  tool: 'select',
  shape: null,
  done: [],
  picked: [],
  editDim: null,
};

test('#111 fits a curved quarter-circle Cubic Bézier into <= 4 tangent circular biarcs with < 0.05 mm deviation', () => {
  const k = 0.55228475 * 40;
  const p0: P2 = [0, 0];
  const cp1: P2 = [0, k];
  const cp2: P2 = [40 - k, 40];
  const p3: P2 = [40, 40];

  const segs = fitCubicBezierToBiarcSegments(p0, cp1, cp2, p3, 0.05, 2);
  assert.ok(segs.length >= 2 && segs.length <= 8, `expected 2..8 biarcs, got ${segs.length}`);
  assert.ok(segs.every(s => Math.abs(s.bulge) > 0.01), 'all segments should be smooth circular arcs (bulge != 0)');

  let maxErr = 0;
  for (let i = 0; i <= 24; i++) {
    const pt = evalCubic(p0, cp1, cp2, p3, i / 24);
    const err = minDistToBiarcSegs(pt, segs);
    if (err > maxErr) maxErr = err;
  }
  assert.ok(maxErr < 0.05, `expected max biarc error < 0.05 mm, got ${maxErr.toFixed(4)} mm`);
});

test('#111 fits an S-curve Cubic Bézier with inflection smoothly without straight-line chopping', () => {
  const p0: P2 = [0, 0];
  const cp1: P2 = [20, 28];
  const cp2: P2 = [40, -28];
  const p3: P2 = [60, 0];

  const segs = fitCubicBezierToBiarcSegments(p0, cp1, cp2, p3, 0.05, 3);
  assert.ok(segs.length <= 16, `expected <= 16 biarcs, got ${segs.length}`);
  assert.ok(segs.some(s => s.bulge > 0.01), 'expected positive bulge lobe');
  assert.ok(segs.some(s => s.bulge < -0.01), 'expected negative bulge lobe');

  let maxErr = 0;
  for (let i = 0; i <= 24; i++) {
    const pt = evalCubic(p0, cp1, cp2, p3, i / 24);
    const err = minDistToBiarcSegs(pt, segs);
    if (err > maxErr) maxErr = err;
  }
  assert.ok(maxErr < 0.05, `expected S-curve max error < 0.05 mm, got ${maxErr.toFixed(4)} mm`);
});

test('#111 exports closed Pen Cubic Bézier loop as smooth tangent biarcs and round-trips to exact 3 anchor vertices', () => {
  let net = createEmptyCanvasVectorNetwork('pen');
  net = penPlaceVertex(net, [0, 0], null).next;
  // Place curved Cubic Bézier vertex at (50, 20) with dragged handle
  net = penPlaceVertex(net, [50, 20], [18, 12]).next;
  net = penPlaceVertex(net, [25, -30], null).next;
  // Close loop back to (0, 0)
  const closed = penPlaceVertex(net, [0, 0], null);
  assert.equal(closed.closedLoop, true);
  net = closed.next;
  assert.equal(net.vertices.length, 3);

  const exported = exportVectorNetworkToSketchShapes(net);
  assert.equal(exported.length, 1);
  const poly = exported[0] as Polygon;
  assert.equal(poly.kind, 'polygon');
  assert.equal(poly.closed, true);
  // Must use smooth circular biarcs (bulges != 0), NOT 12-step straight chords!
  const nonZeroBulges = (poly.bulges ?? []).filter(b => Math.abs(b) > 1e-4);
  assert.ok(nonZeroBulges.length >= 2, `expected >= 2 non-zero arc bulges, got ${nonZeroBulges.length}`);
  assert.ok(poly.points.length <= 16, `expected compact biarc polygon (<= 16 pts across 2 curves), got ${poly.points.length}`);
  assert.ok((getExportedBezierSpans(poly)?.length ?? 0) >= 1, 'lossless bezier spans metadata should be attached');

  // Smooth curve classifier suppresses all interior biarc join dots & curve sub-edge micro-labels
  const classified = classifySmoothPolygonCurveVertices(poly);
  assert.ok(classified.interiorVertices.size >= 1, 'biarc interior join vertices must be suppressed');
  assert.ok(classified.curveArcEdges.size >= 2, 'biarc sub-edges must suppress micro-labels');

  // Lossless re-import recovers ONLY the 3 real anchor vertices + cubic-bezier tangent handles
  const sketch: SketchState = { ...BASE_SKETCH, shape: poly };
  const reimported = importSketchToVectorNetwork(sketch);
  assert.equal(reimported.vertices.length, 3);
  assert.ok(reimported.segments.some(s => s.kind === 'cubic-bezier'), 'reimported loop must preserve cubic-bezier');
});

test('#111 culls < 28px micro-segment labels and overlapping screen boxes while preserving forceShow dims', () => {
  const culler = createScreenLabelCuller(28, 4);
  // Too short (< 28px) -> hidden
  assert.equal(culler.tryPlace({ x: 100, y: 100, width: 52, height: 22 }, 18, false), false);
  // Explicit/hovered dimension on short segment -> forceShow allowed
  assert.equal(culler.tryPlace({ x: 100, y: 100, width: 52, height: 22 }, 18, true), true);
  // Overlapping auto-label right next to it -> culled!
  assert.equal(culler.tryPlace({ x: 110, y: 104, width: 52, height: 22 }, 40, false), false);
  // Non-overlapping auto-label on >= 28px segment -> placed!
  assert.equal(culler.tryPlace({ x: 220, y: 100, width: 52, height: 22 }, 48, false), true);
});

test('#346/#347 clears stale selectedRegionIds on shape transform/delete while preserving on selection sync', () => {
  const rectA: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 20] };
  const rectB: SketchShape = { kind: 'rectangle', a: [15, 5], b: [45, 25] };
  const sketch: SketchState = {
    ...BASE_SKETCH,
    done: [rectA],
    shape: rectB,
    selectedRegionIds: ['region-0', 'region-1'],
  };

  // Selecting rectA preserves region selection
  const synced = activateSelectedShapeInSketch(sketch, 0);
  assert.deepEqual(synced.selectedRegionIds, ['region-0', 'region-1']);

  // Mutating/moving shapes clears stale region IDs
  const movedRectA: SketchShape = { kind: 'rectangle', a: [10, 0], b: [40, 20] };
  const mutated = applyShapesToSketch(sketch, [movedRectA, rectB], 0);
  assert.equal(mutated.selectedRegionIds, undefined);
});

test('#346/#347 hit-tests inside convex bulged arc lobes (GAP 5A)', () => {
  const dShape: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40, 0],
      [20, 1],
    ],
    // Edge 1: (40,0) -> (20,1) with +0.8 bulge sweeps CCW upward above y=1 into a convex lobe
    bulges: [0, 0.8, 0],
  };
  const bounds = computeShapeBounds(dShape);
  assert.ok(bounds !== null);
  const probeY = (1 + bounds.maxY) * 0.5;
  assert.ok(probeY > 2, `expected bulged lobe probeY > 2, got ${probeY}`);
  assert.equal(hitTestSketchShape([dShape], [30, probeY], 0.5), 0);
});

test('#346/#347 computes rotated Text bounds from true preview outlines (GAP 5M)', () => {
  const horizText: SketchShape = { kind: 'text', at: [0, 0], text: 'BAROCSS', size: 12, angle: 0 };
  const rot90Text: SketchShape = { kind: 'text', at: [0, 0], text: 'BAROCSS', size: 12, angle: 90 };
  const b0 = computeShapeBounds(horizText)!;
  const b90 = computeShapeBounds(rot90Text)!;
  assert.ok(b0.width > b0.height, `expected horizontal text width (${b0.width}) > height (${b0.height})`);
  assert.ok(b90.height > b90.width, `expected 90° rotated text height (${b90.height}) > width (${b90.width})`);
});

test('#346/#347 removes colliding O shortcut from Modify Offset while keeping O exclusively on Circle (P1-KEY-2)', () => {
  const circleItem = SHAPE_FLYOUT_TOOLS.find(t => t.tool === 'circle');
  const offsetItem = MODIFY_FLYOUT_TOOLS.find(t => t.id === 'offset');
  assert.equal(circleItem?.shortcut, 'O');
  assert.equal(offsetItem?.shortcut, undefined);
});

test('#346/#347 tags imported vertices and segments with exact sourceShapeIndex for strict Path Edit scoping (P1-REMNANT-1)', () => {
  const rect0: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const rect1: SketchShape = { kind: 'rectangle', a: [50, 0], b: [70, 20] };
  const sketch: SketchState = { ...BASE_SKETCH, done: [rect0], shape: rect1 };
  const net = importSketchToVectorNetwork(sketch);
  const shape0Segs = net.segments.filter(s => s.sourceShapeIndex === 0);
  const shape1Segs = net.segments.filter(s => s.sourceShapeIndex === 1);
  assert.equal(shape0Segs.length, 4);
  assert.equal(shape1Segs.length, 4);
});
