import assert from 'node:assert/strict';
import test from 'node:test';
import type { Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  applyVertexCornerRadius,
  bendSegmentToCircularArc,
  bendSegmentToCubicBezier,
  collectSketchRegions,
  computeDissolvedSharedWalls,
  computeVertexCornerHandles,
  createDirectRegionShape,
  evaluateSketchBoolean2D,
  flattenSketchBooleanGroup,
  healDeleteVertex,
  hitTestSketchRegion,
  rectangleToPolygon,
  smartDeleteInternalWall,
  splitSegmentAtMidEdge,
  togglePaintBucketRegion,
} from '../src/sketch/vectorNetworkSketch';

const XY_PLANE = {
  origin: [0, 0, 0] as [number, number, number],
  u: [1, 0, 0] as [number, number, number],
  v: [0, 1, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
};

function makeRect(x0: number, y0: number, x1: number, y1: number): Extract<SketchShape, { kind: 'rectangle' }> {
  return { kind: 'rectangle', a: [x0, y0], b: [x1, y1] };
}

function makeClosedSquare(x0: number, y0: number, size: number): Polygon {
  return {
    kind: 'polygon',
    points: [
      [x0, y0],
      [x0 + size, y0],
      [x0 + size, y0 + size],
      [x0, y0 + size],
    ],
    closed: true,
    pending: false,
  };
}

function makeSketch(shape: SketchShape | null, done: SketchShape[] = []): SketchState {
  return {
    plane: XY_PLANE,
    tool: 'select',
    shape,
    done,
    make: 'extrude',
  };
}

test('Paint Bucket: nested minimal region hit-test, Solid/Hole toggle, Shift+Click dissolved walls', () => {
  const left = makeClosedSquare(0, 0, 20);
  const right = makeClosedSquare(20, 0, 20);
  const regions = collectSketchRegions([left, right]);
  assert.ok(regions.length >= 2, 'Should detect at least 2 adjacent regions');

  const hitLeft = hitTestSketchRegion(regions, [10, 10]);
  const hitRight = hitTestSketchRegion(regions, [30, 10]);
  assert.ok(hitLeft && hitRight && hitLeft.id !== hitRight.id);

  // Single click selects region as Active Solid Profile
  const firstToggle = togglePaintBucketRegion(regions, undefined, hitLeft.id, false);
  assert.equal(firstToggle.mode, 'solid');
  assert.deepEqual(firstToggle.selectedRegionIds, [hitLeft.id]);
  assert.equal(firstToggle.dissolvedWalls.length, 0);

  // Shift+Click adjacent region dissolves shared internal dividing wall at x=20
  const multiToggle = togglePaintBucketRegion(regions, firstToggle.selectedRegionIds, hitRight.id, true);
  assert.equal(multiToggle.mode, 'solid');
  assert.equal(multiToggle.selectedRegionIds.length, 2);
  assert.ok(multiToggle.dissolvedWalls.length >= 1, 'Adjacent selected regions should dissolve shared internal wall');
  assert.ok(Math.abs(multiToggle.mergedArea - 800) < 1, `Expected merged area ~800 mm², got ${multiToggle.mergedArea}`);

  // Clicking again toggles back to Hole / Excluded
  const excludeToggle = togglePaintBucketRegion(regions, multiToggle.selectedRegionIds, hitLeft.id, false);
  assert.equal(excludeToggle.mode, 'hole');
  assert.deepEqual(excludeToggle.selectedRegionIds, [hitRight.id]);

  // Direct Region Actions: Offset & Mirror
  const offsetRes = createDirectRegionShape(hitLeft, { kind: 'offset', distance: 2 });
  assert.equal(offsetRes.ok, true);
  if (offsetRes.ok) {
    assert.equal(offsetRes.shape.closed, true);
    assert.equal(offsetRes.shape.points.length, 4);
  }
  const mirrorRes = createDirectRegionShape(hitRight, { kind: 'mirror', axis: 'y' });
  assert.equal(mirrorRes.ok, true);
  if (mirrorRes.ok) {
    assert.ok(mirrorRes.shape.points.every(p => p[0] <= 0));
  }
});

test('2D Sketch Booleans: Union, Subtract, Intersect, Exclude + 1-click Flatten', () => {
  // Two 20x20 squares overlapping in a 10x20 strip (x in [10, 20], y in [0, 20])
  // Area A = 400, Area B = 400, Overlap = 200
  const a = makeRect(0, 0, 20, 20);
  const b = makeRect(10, 0, 30, 20);

  const unionRes = evaluateSketchBoolean2D('union', [a, b]);
  assert.equal(unionRes.ok, true);
  if (unionRes.ok) {
    assert.ok(Math.abs(unionRes.area - 600) < 2, `Union area expected ~600, got ${unionRes.area}`);
    assert.equal(unionRes.loops.length, 1);
  }

  const subRes = evaluateSketchBoolean2D('subtract', [a, b]);
  assert.equal(subRes.ok, true);
  if (subRes.ok) {
    assert.ok(Math.abs(subRes.area - 200) < 2, `Subtract area expected ~200, got ${subRes.area}`);
  }

  const interRes = evaluateSketchBoolean2D('intersect', [a, b]);
  assert.equal(interRes.ok, true);
  if (interRes.ok) {
    assert.ok(Math.abs(interRes.area - 200) < 2, `Intersect area expected ~200, got ${interRes.area}`);
  }

  const xorRes = evaluateSketchBoolean2D('exclude', [a, b]);
  assert.equal(xorRes.ok, true);
  if (xorRes.ok) {
    assert.ok(Math.abs(xorRes.area - 400) < 2, `Exclude area expected ~400, got ${xorRes.area}`);
    assert.equal(xorRes.loops.length, 2);
  }

  // 1-click Flatten to Vector Network
  const sketch = makeSketch(b, [a]);
  const flattened = flattenSketchBooleanGroup(sketch, {
    id: 'bool-union-0-1',
    op: 'union',
    sourceIndices: [0, 1],
    active: true,
  });
  assert.equal(flattened.ok, true);
  if (flattened.ok) {
    assert.equal(flattened.flattenedCount, 1);
    assert.equal(flattened.next.shape?.kind, 'polygon');
    assert.equal(flattened.next.done?.length ?? 0, 0);
  }
});

test('Direct Bend Tool: ⌘+Drag circular Arc & ⌥+⌘+Drag Cubic Bézier', () => {
  const poly = rectangleToPolygon(makeRect(0, 0, 40, 20));
  // Bend bottom edge (0,0)->(40,0) downward through (20, -10)
  // Chord = 40, sagitta = 10 => R = (h/2) + (c^2)/(8h) = 5 + 1600/80 = 25 mm
  const arcRes = bendSegmentToCircularArc(poly, 0, [20, -10]);
  assert.equal(arcRes.ok, true);
  if (arcRes.ok) {
    assert.ok(Math.abs(arcRes.radius - 25) < 0.1, `Expected radius 25 mm, got ${arcRes.radius}`);
    assert.match(arcRes.readout, /^R 25 mm$/);
    assert.ok(Math.abs(arcRes.shape.bulges?.[0] ?? 0) > 0.1);
  }

  const bezSym = bendSegmentToCubicBezier([0, 0], [40, 0], [20, 15], true);
  assert.equal(bezSym.ok, true);
  if (bezSym.ok) {
    assert.equal(bezSym.shape.kind, 'bezier');
    assert.equal(bezSym.shape.poles.length, 4);
    assert.equal(bezSym.symmetric, true);
  }

  const bezAsym = bendSegmentToCubicBezier([0, 0], [40, 0], [30, 12], false);
  assert.equal(bezAsym.ok, true);
  if (bezAsym.ok) {
    assert.equal(bezAsym.symmetric, false);
  }
});

test('Per-Vertex Live Corner Radius Handles, Mid-Edge Split, Heal-Delete & Smart Delete Wall', () => {
  const square = makeClosedSquare(0, 0, 40);
  const handles = computeVertexCornerHandles(square, [0, 2]);
  assert.equal(handles.length, 2);
  assert.ok(handles[0].maxRadius > 5);

  const rounded = applyVertexCornerRadius(square, [0, 2], 5);
  assert.equal(rounded.ok, true);
  if (rounded.ok) {
    assert.equal(rounded.shape.points.length, 6, 'Rounding 2 corners turns 4-gon into 6-vertex arc-blended polygon');
    assert.match(rounded.readout, /Corner R 5 mm \(2 vertices\)/);
  }

  // Mid-edge split adds shared branch vertex on edge 0
  const split = splitSegmentAtMidEdge(square, 0, [20, 0]);
  assert.equal(split.ok, true);
  if (split.ok) {
    assert.equal(split.shape.points.length, 5);
    assert.deepEqual(split.vertex, [20, 0]);

    // Heal-Delete (Shift+Delete) on inserted vertex restores clean 4-gon
    const healed = healDeleteVertex(split.shape, split.insertedIndex);
    assert.equal(healed.ok, true);
    if (healed.ok) {
      assert.equal(healed.shape.points.length, 4);
    }
  }

  // Smart Delete internal wall between two adjacent squares merges them
  const left = makeClosedSquare(0, 0, 20);
  const right = makeClosedSquare(20, 0, 20);
  const regions = collectSketchRegions([left, right]);
  const rA = hitTestSketchRegion(regions, [10, 10])!;
  const rB = hitTestSketchRegion(regions, [30, 10])!;
  const walls = computeDissolvedSharedWalls(regions, [rA.id, rB.id]);
  assert.ok(walls.length >= 1);

  const merged = smartDeleteInternalWall(makeSketch(right, [left]), rA.id, rB.id);
  assert.equal(merged.ok, true);
  if (merged.ok) {
    assert.equal(merged.next.shape?.kind, 'polygon');
  }
});

test('#1647: splitSegmentAtMidEdge performs exact de Casteljau split on cubic Bézier edges and preserves bezier alignment on straight splits', () => {
  const evalCubic = (p0: P2, c1: P2, c2: P2, p3: P2, t: number): P2 => {
    const mt = 1 - t;
    return [
      mt * mt * mt * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t * t * t * p3[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t * t * t * p3[1],
    ];
  };

  const cubicSquare: Polygon = {
    kind: 'polygon',
    closed: true,
    pending: false,
    points: [[0, 0], [40, 0], [40, 40], [0, 40]],
    bulges: [0, 0, 0, 0],
    beziers: [{ cp1: [12, 18], cp2: [28, 18] }, null, null, null],
  };

  // 1. Midpoint split (t = 0.5) on cubic Bézier edge 0
  const midSplit = splitSegmentAtMidEdge(cubicSquare, 0);
  assert.equal(midSplit.ok, true);
  if (midSplit.ok) {
    assert.equal(midSplit.shape.points.length, 5);
    assert.equal(midSplit.insertedIndex, 1);
    assert.deepEqual(midSplit.vertex, [20, 13.5]);
    assert.deepEqual(midSplit.shape.points[1], [20, 13.5]);
    assert.equal(midSplit.shape.beziers?.length, 5);
    assert.deepEqual(midSplit.shape.beziers?.[0], { cp1: [6, 9], cp2: [13, 13.5] });
    assert.deepEqual(midSplit.shape.beziers?.[1], { cp1: [27, 13.5], cp2: [34, 9] });
    assert.equal(midSplit.shape.beziers?.[2], null);
    assert.equal(midSplit.shape.beziers?.[3], null);
    assert.equal(midSplit.shape.beziers?.[4], null);

    // Verify exact curve fidelity at u = 0.25 (left t=0.5) and u = 0.75 (right t=0.5)
    const origQuarter = evalCubic([0, 0], [12, 18], [28, 18], [40, 0], 0.25);
    const leftMid = evalCubic(
      midSplit.shape.points[0] as P2,
      midSplit.shape.beziers![0]!.cp1 as P2,
      midSplit.shape.beziers![0]!.cp2 as P2,
      midSplit.shape.points[1] as P2,
      0.5,
    );
    assert.ok(Math.hypot(origQuarter[0] - leftMid[0], origQuarter[1] - leftMid[1]) < 1e-5);

    const origThreeQuarter = evalCubic([0, 0], [12, 18], [28, 18], [40, 0], 0.75);
    const rightMid = evalCubic(
      midSplit.shape.points[1] as P2,
      midSplit.shape.beziers![1]!.cp1 as P2,
      midSplit.shape.beziers![1]!.cp2 as P2,
      midSplit.shape.points[2] as P2,
      0.5,
    );
    assert.ok(Math.hypot(origThreeQuarter[0] - rightMid[0], origThreeQuarter[1] - rightMid[1]) < 1e-5);
  }

  // 2. Point-targeted off-center split near t = 0.25
  const targetOnCurve = evalCubic([0, 0], [12, 18], [28, 18], [40, 0], 0.25);
  const offCenterSplit = splitSegmentAtMidEdge(cubicSquare, 0, targetOnCurve);
  assert.equal(offCenterSplit.ok, true);
  if (offCenterSplit.ok) {
    assert.ok(
      Math.hypot(offCenterSplit.vertex[0] - targetOnCurve[0], offCenterSplit.vertex[1] - targetOnCurve[1]) < 1e-4,
      `Expected split vertex near [${targetOnCurve}], got [${offCenterSplit.vertex}]`,
    );
    assert.ok(offCenterSplit.shape.beziers?.[0], 'Left child cubic Bézier must be populated');
    assert.ok(offCenterSplit.shape.beziers?.[1], 'Right child cubic Bézier must be populated');
  }

  // 3. Splitting a straight edge on a polygon that has a later cubic Bézier keeps bezier indices aligned
  const bezierOnEdge2: Polygon = {
    kind: 'polygon',
    closed: true,
    pending: false,
    points: [[0, 0], [40, 0], [40, 40], [0, 40]],
    bulges: [0, 0, 0, 0],
    beziers: [null, null, { cp1: [28, 55], cp2: [12, 55] }, null],
  };
  const straightSplit = splitSegmentAtMidEdge(bezierOnEdge2, 0);
  assert.equal(straightSplit.ok, true);
  if (straightSplit.ok) {
    assert.equal(straightSplit.shape.points.length, 5);
    assert.equal(straightSplit.shape.beziers?.length, 5);
    assert.equal(straightSplit.shape.beziers?.[0], null);
    assert.equal(straightSplit.shape.beziers?.[1], null);
    assert.equal(straightSplit.shape.beziers?.[2], null);
    assert.deepEqual(straightSplit.shape.beziers?.[3], { cp1: [28, 55], cp2: [12, 55] });
    assert.equal(straightSplit.shape.beziers?.[4], null);
  }
});

test('#1668: healDeleteVertex remaps Polygon.beziers & hv constraints across closed/open vertex removal', () => {
  // 1. 5-vertex closed polygon with cubic Bézier on edge 2, delete vertex 1 -> Bézier shifts to edge 1
  const poly5: Polygon = {
    kind: 'polygon',
    closed: true,
    pending: false,
    points: [[0, 0], [10, 0], [20, 0], [20, 20], [0, 20]],
    bulges: [0, 0, 0, 0, 0],
    beziers: [null, null, { cp1: [28, 6], cp2: [28, 14] }, null, null],
    hv: { h: [0, 1, 3], v: [4] },
  };
  const healed1 = healDeleteVertex(poly5, 1);
  assert.equal(healed1.ok, true);
  if (healed1.ok) {
    assert.equal(healed1.shape.points.length, 4);
    assert.equal(healed1.shape.beziers?.length, 4);
    assert.equal(healed1.shape.beziers?.[0], null, 'Bridged edge 0->2 must be straight');
    assert.deepEqual(healed1.shape.beziers?.[1], { cp1: [28, 6], cp2: [28, 14] }, 'Edge 2 Bézier must shift to edge 1');
    assert.equal(healed1.shape.beziers?.[2], null);
    assert.equal(healed1.shape.beziers?.[3], null);
    assert.deepEqual(healed1.shape.hv, { h: [2], v: [3] }, 'Surviving H/V constraints must remap and bridged edges drop');
  }

  // 2. Deleting vertex 0 of closed polygon shifts edge 2 Bézier to edge 1 and bridges closing edge 3
  const healed0 = healDeleteVertex(poly5, 0);
  assert.equal(healed0.ok, true);
  if (healed0.ok) {
    assert.equal(healed0.shape.points.length, 4);
    assert.equal(healed0.shape.beziers?.length, 4);
    assert.equal(healed0.shape.beziers?.[0], null);
    assert.deepEqual(healed0.shape.beziers?.[1], { cp1: [28, 6], cp2: [28, 14] });
    assert.equal(healed0.shape.beziers?.[3], null);
  }

  // 3. Deleting a vertex adjacent to the cubic Bézier clears that curve cleanly (no stale beziers array)
  const healedAdj = healDeleteVertex(poly5, 2);
  assert.equal(healedAdj.ok, true);
  if (healedAdj.ok) {
    assert.equal(healedAdj.shape.points.length, 4);
    assert.equal(healedAdj.shape.beziers, undefined, 'Bridging over the sole Bézier must clear beziers cleanly');
  }

  // 4. Open 4-vertex polyline with cubic Bézier on edge 2, delete vertex 1 -> Bézier shifts to edge 1
  const openPoly: Polygon = {
    kind: 'polygon',
    closed: false,
    pending: false,
    points: [[0, 0], [10, 0], [20, 0], [30, 10]],
    beziers: [null, null, { cp1: [23, 8], cp2: [27, 8] }],
  };
  const healedOpen = healDeleteVertex(openPoly, 1);
  assert.equal(healedOpen.ok, true);
  if (healedOpen.ok) {
    assert.equal(healedOpen.shape.points.length, 3);
    assert.equal(healedOpen.shape.beziers?.length, 2);
    assert.equal(healedOpen.shape.beziers?.[0], null);
    assert.deepEqual(healedOpen.shape.beziers?.[1], { cp1: [23, 8], cp2: [27, 8] });
  }
});
