import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSketchRegions, extendAt, extendPreview, trimAt, trimPreview } from '@barocss/cad-model/sketch';
import { profileOf } from '@barocss/cad-model/sketch';
import { sampleOutline } from '@barocss/cad-model/sketch';
import { weldAndJoinTrimmedShapes } from '../src/sketch/sketchTrimFallback';
import type { SketchShape } from '../src/viewport/Viewport';

const area = (pts: [number, number][]) => Math.abs(pts.reduce((t, p, i) => { const q = pts[(i + 1) % pts.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const openLine = (a: [number, number], b: [number, number]): SketchShape =>
  ({ kind: 'polygon', points: [a, b], bulges: [0, 0], closed: false });

test('trim: a rectangle and a circle across its edge become one keyhole outline in two clicks', () => {
  const shapes: SketchShape[] = [{ kind: 'rectangle', a: [0, 0], b: [20, 10] }, { kind: 'circle', c: [20, 5], r: 4 }];
  assert.ok('error' in profileOf(shapes), 'overlapping shapes are refused before the trim');
  // The rectangle's edge inside the circle.
  const preview = trimPreview(shapes, [20, 5.2], 0.5);
  assert.deepEqual(preview, [[20, 1], [20, 9]]);
  const a = trimAt(shapes, [20.1, 5.2], 0.5);
  assert.ok('shapes' in a);
  const rect = a.shapes[0];
  assert.ok(rect.kind === 'polygon' && !rect.closed);
  assert.deepEqual(rect.points, [[20, 9], [20, 10], [0, 10], [0, 0], [20, 0], [20, 1]]);
  // Then the circle's arc inside the rectangle: what is left joins the rectangle's ends and closes it.
  const b = trimAt(a.shapes, [16.2, 5], 0.5);
  assert.ok('shapes' in b);
  assert.equal(b.shapes.length, 1);
  const k = b.shapes[0];
  assert.ok(k.kind === 'polygon' && k.closed, JSON.stringify(k));
  const ring = sampleOutline(k.points, k.bulges, true);
  assert.ok(Math.abs(area(ring) - (200 + Math.PI * 16 / 2)) < 0.2, String(area(ring)));
  assert.ok('node' in profileOf(b.shapes), 'one profile now');
});

test('trim: an open line is cut back to its crossings, or split in two; a lone circle goes', () => {
  // A line across a rectangle: clicked outside it, the end beyond the edge goes.
  const shapes: SketchShape[] = [{ kind: 'rectangle', a: [0, 0], b: [20, 10] }, { kind: 'polygon', points: [[-5, 5], [25, 5]], bulges: [0, 0], closed: false }];
  const a = trimAt(shapes, [-3, 5], 0.5);
  assert.ok('shapes' in a);
  const line = a.shapes.find(s => s.kind === 'polygon' && !s.closed);
  assert.ok(line && line.kind === 'polygon');
  assert.deepEqual(line.points, [[0, 5], [25, 5]]);
  // Clicked between the edges: the part inside goes, leaving two pieces.
  const b = trimAt(shapes, [10, 5], 0.5);
  assert.ok('shapes' in b);
  const pieces = b.shapes.filter(s => s.kind === 'polygon' && !s.closed);
  assert.deepEqual(pieces.map(s => s.kind === 'polygon' && s.points), [[[-5, 5], [0, 5]], [[20, 5], [25, 5]]]);
  // A circle crossing nothing: removed whole. Off every shape: refused.
  const c = trimAt([{ kind: 'circle', c: [0, 0], r: 3 }], [3, 0.1], 0.5);
  assert.ok('shapes' in c && c.shapes.length === 0);
  assert.ok('error' in trimAt(shapes, [50, 50], 0.5));
});

test('extend: a line runs on to the shape ahead of it; an arc round its circle; nothing ahead is refused', async () => {
  const { splitAt } = await import('@barocss/cad-model/sketch/trim');
  const { arcOf } = await import('@barocss/cad-model/sketch/profile');
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
  // A line from inside, stopping short of the right edge: its end runs on to x = 20.
  const line: SketchShape = { kind: 'polygon', points: [[5, 5], [15, 5]], bulges: [0, 0], closed: false };
  assert.deepEqual(extendPreview([rect, line], [14.8, 5.1], 0.5), [[15, 5], [20, 5]]);
  const a = extendAt([rect, line], [14.8, 5.1], 0.5);
  assert.ok('shapes' in a && a.shapes[1].kind === 'polygon');
  assert.deepEqual(a.shapes[1].points, [[5, 5], [20, 5]]);
  // Its start, the other way, to x = 0.
  const b = extendAt([rect, line], [5.2, 4.9], 0.5);
  assert.ok('shapes' in b && b.shapes[1].kind === 'polygon');
  assert.deepEqual(b.shapes[1].points, [[0, 5], [15, 5]]);
  // An arc about (10, 5), r 3, a quarter from (13, 5) to (10, 8): runs on to a line at y = 5 on the far side.
  const arc: SketchShape = { kind: 'polygon', points: [[13, 5], [10, 8]], bulges: [Math.tan(Math.PI / 8), 0], closed: false };
  const cut: SketchShape = { kind: 'polygon', points: [[0, 5], [8, 5]], bulges: [0, 0], closed: false };
  const c = extendAt([arc, cut], [10.1, 8], 0.5);
  assert.ok('shapes' in c && c.shapes[0].kind === 'polygon');
  assert.deepEqual(c.shapes[0].points[1], [7, 5]);
  const k = arcOf(c.shapes[0].points[0] as [number, number], c.shapes[0].points[1] as [number, number], c.shapes[0].bulges![0]);
  assert.ok(Math.abs(k.sweep - Math.PI) < 1e-6 && Math.abs(k.radius - 3) < 1e-6, 'a half circle now');
  assert.ok('error' in extendAt([line], [15, 5], 0.5), 'nothing ahead');
  // Split: a rectangle edge gets a point; a circle becomes two halves.
  const s = splitAt([rect], [20, 4], 0.5);
  assert.ok('shapes' in s && s.shapes[0].kind === 'polygon' && s.shapes[0].closed);
  assert.deepEqual(s.shapes[0].points, [[0, 0], [20, 0], [20, 4], [20, 10], [0, 10]]);
  const ci = splitAt([{ kind: 'circle', c: [0, 0], r: 5 }], [5, 0], 0.5);
  assert.ok('shapes' in ci && ci.shapes[0].kind === 'polygon');
  assert.deepEqual(ci.shapes[0].points, [[5, 0], [-5, 0]]);
  // An arc split in two keeps its circle.
  const sa = splitAt([arc], [10 + 3 * Math.cos(Math.PI / 4), 5 + 3 * Math.sin(Math.PI / 4)], 0.5);
  assert.ok('shapes' in sa && sa.shapes[0].kind === 'polygon');
  assert.equal(sa.shapes[0].points.length, 3);
  for (const i of [0, 1]) { const q = arcOf(sa.shapes[0].points[i] as [number, number], sa.shapes[0].points[i + 1] as [number, number], sa.shapes[0].bulges![i]); assert.ok(Math.abs(q.radius - 3) < 1e-5); }
});

test('D715: line Extend keeps the nearest boundary under translation, target order and distant geometry', () => {
  for (const [x, y] of [[0, 0], [8192, -4096], [-8192, 4096], [4096, 8192], [-4096, -8192]]) {
    const start: [number, number] = [x, y], before: [number, number] = [x + 1, y];
    const end: [number, number] = [x + 65 / 64, y], click: [number, number] = [x + 0.75, y];
    const near = openLine([end[0], y - 1], [end[0], y + 1]);
    const far = openLine([x + 2, y - 1], [x + 2, y + 1]);
    const distant = openLine([x < 0 ? 8192 : -8192, y + 3], [x < 0 ? 8193 : -8191, y + 3]);
    for (const reversed of [false, true]) for (const targets of [[near], [near, far], [far, distant, near]]) {
      const shape = reversed ? openLine(before, start) : openLine(start, before);
      const shapes = [shape, ...targets], original = JSON.stringify(shapes);
      assert.deepEqual(extendPreview(shapes, click, 1 / 32), [before, end]);
      const applied = extendAt(shapes, click, 1 / 32);
      assert.ok('shapes' in applied && applied.shapes[0].kind === 'polygon');
      assert.deepEqual(applied.shapes[0].points, reversed ? [end, start] : [start, end]);
      assert.deepEqual(applied.shapes.slice(1).map(s => s.kind === 'polygon' && s.points), targets.map(s => s.kind === 'polygon' && s.points));
      assert.equal(JSON.stringify(shapes), original);
    }
  }
});

test('D715: line Extend distinguishes zero contact from a positive hit that cannot move the stored endpoint', () => {
  const source = openLine([0, 0], [1, 0]), far = openLine([2, -1], [2, 1]);
  const at: [number, number] = [0.75, 0], tol = 1 / 32;
  const touching = openLine([1, -1], [1, 1]);
  assert.deepEqual(extendPreview([source, touching, far], at, tol), [[1, 0], [2, 0]]);
  for (const shapes of [
    [source, touching],
    [source, openLine([0.5, -1], [0.5, 1])],
    [source, openLine([2, 0], [2, 0])],
    [source, openLine([1.5, 0], [2, 0])],
  ]) {
    assert.equal(extendPreview(shapes, at, tol), null);
    assert.ok('error' in extendAt(shapes, at, tol));
  }
  for (const gap of [2 ** -22, 2 ** -21]) {
    const near = openLine([1 + gap, -1], [1 + gap, 1]);
    const shapes = [source, far, near], original = JSON.stringify(shapes);
    assert.equal(extendPreview(shapes, at, tol), null);
    assert.deepEqual(extendAt(shapes, at, tol), { error: 'The first crossing cannot be resolved at sketch precision.' });
    assert.equal(JSON.stringify(shapes), original);
  }
  const representable = openLine([1 + 2 ** -20, -1], [1 + 2 ** -20, 1]);
  assert.deepEqual(extendPreview([source, representable, far], at, tol), [[1, 0], [1.000001, 0]]);
  // The exact intercept is 1 + 2^-56. A local subtraction can hide that positive advance.
  const cancelled = openLine([2, -1], [2 ** -55, 1]);
  assert.equal(extendPreview([source, cancelled, far], at, tol), null);
  assert.ok('error' in extendAt([source, cancelled, far], at, tol));
});

test('D715: line Extend admits only actual intersections on bounded lines, circles and arcs', () => {
  const source = openLine([0, 0], [1, 0]), far = openLine([8, -1], [8, 1]);
  const half: SketchShape = { kind: 'polygon', points: [[4, -2], [4, 2]], bulges: [1, 0], closed: false };
  const reversed: SketchShape = { kind: 'polygon', points: [[4, 2], [4, -2]], bulges: [-1, 0], closed: false };
  const cases: [SketchShape[], number][] = [
    [[{ kind: 'circle', c: [4, 0], r: 2 }, far], 2],
    [[half, far], 6],
    [[reversed, far], 6],
    [[half, openLine([5, -1], [5, 1])], 5],
    [[{ kind: 'circle', c: [4, 2], r: 2 }, far], 4],
    [[{ kind: 'circle', c: [4, 2 + 2 ** -34], r: 2 }, far], 8],
    [[openLine([2, 2 ** -34], [2, 1]), far], 8],
    [[{ kind: 'rectangle', a: [3, -1], b: [5, 1] }, far], 3],
    [[openLine([3, -1], [3, 1]), openLine([3, -2], [3, 2])], 3],
  ];
  for (const [targets, x] of cases) {
    const shapes = [source, ...targets], at: [number, number] = [0.75, 0];
    assert.deepEqual(extendPreview(shapes, at, 1 / 32), [[1, 0], [x, 0]]);
    const applied = extendAt(shapes, at, 1 / 32);
    assert.ok('shapes' in applied && applied.shapes[0].kind === 'polygon');
    assert.deepEqual(applied.shapes[0].points, [[0, 0], [x, 0]]);
  }
});

test('D715: an oblique source and target intersect at the authored point after translation', () => {
  for (const [x, y] of [[0, 0], [8192, -8192], [-8192, 8192]]) {
    const gap = 1 / 64;
    const source = openLine([x, y], [x + 1, y + 1]);
    const near = openLine([x + gap, y + 2 + gap], [x + 2 + gap, y + gap]);
    const far = openLine([x + 2, y + 1], [x + 2, y + 3]);
    const end: [number, number] = [x + 1 + gap, y + 1 + gap];
    assert.deepEqual(extendPreview([source, far, near], [x + 0.75, y + 0.75], 1 / 32), [[x + 1, y + 1], end]);
  }
});

test('exact occurrence trim refuses an ambiguous midpoint crossing', () => {
  const right: SketchShape = { kind: 'rectangle', a: [10, 0], b: [20, 10] };
  const left: SketchShape = { kind: 'rectangle', a: [0, 0], b: [10, 10] };
  const crossing = openLine([8, 5], [12, 5]);
  const selected = { shape: 1, side: 3 };
  const result = trimAt([left, right], [10, 5], 1e-6, undefined, selected);
  assert.ok('shapes' in result);
  const [untouched, opened] = result.shapes;
  assert.ok(untouched.kind === 'rectangle' && opened.kind === 'polygon' && !opened.closed);
  assert.deepEqual([untouched.a, untouched.b], [[0, 0], [10, 10]]);
  assert.deepEqual(opened.points, [[10, 0], [20, 0], [20, 10], [10, 10]]);
  const ids = result.shapes.flatMap(shape => shape.ids ?? []);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok('error' in trimAt([left, right, crossing], [10, 5], 1e-6, undefined, selected));
});

test('#1476 circle-line trim endpoint welding snaps micro-gapped arc/line junctions into a closed 1-region link loop', () => {
  // Simulate Ø60 (c=(-40,0), r=30) + Ø30 (c=(40,0), r=15) connected by top/bottom lines
  // after trimming inner arcs, with a ~0.005 mm precision mismatch on the large circle (R=30) junctions.
  const y = 12;
  const x1Exact = -40 + Math.sqrt(30 * 30 - y * y); // ~ -12.504546
  const x2Exact = 40 - Math.sqrt(15 * 15 - y * y);  // 31
  const bigArcAngle = Math.atan2(y, x1Exact - (-40));
  const bigSweep = 2 * Math.PI - 2 * bigArcAngle;
  const bigBulge = Math.tan(bigSweep / 4);
  const smallArcAngle = Math.atan2(y, x2Exact - 40);
  const smallSweep = 2 * smallArcAngle;
  const smallBulge = Math.tan(smallSweep / 4);

  const microGappedShapes: SketchShape[] = [
    // Large circle outer arc with 0.004 mm drift at endpoints
    { kind: 'polygon', points: [[x1Exact + 0.004, y + 0.002], [x1Exact - 0.003, -y - 0.002]], bulges: [bigBulge, 0], closed: false },
    // Small circle outer arc
    { kind: 'polygon', points: [[x2Exact, -y], [x2Exact, y]], bulges: [smallBulge, 0], closed: false },
    // Top and bottom connecting lines
    openLine([x1Exact, y], [x2Exact, y]),
    openLine([x1Exact, -y], [x2Exact, -y]),
  ];

  // Before welding: micro-gap prevents region closure
  assert.equal(detectSketchRegions(microGappedShapes).length, 0);

  // After welding: arc & line endpoints weld to exact intersection and close into 1 clean region
  const welded = weldAndJoinTrimmedShapes(microGappedShapes);
  assert.equal(welded.length, 1, 'Expected 4 open pieces to weld and join into 1 closed link loop');
  const loop = welded[0]!;
  assert.equal(loop.kind, 'polygon');
  if (loop.kind === 'polygon') {
    assert.equal(loop.closed, true, 'Welded link loop must be closed');
  }
  assert.equal(detectSketchRegions(welded).length, 1, 'Welded link loop must yield exactly 1 closed region');
  assert.ok('node' in profileOf(welded), 'Welded link loop must produce a valid extrudable profile');
});

test('#1634: weldAndJoinTrimmedShapes preserves, reverses (swapping cp1/cp2), and closes open cubic Bézier chains', () => {
  // 1. Forward open cubic Bézier chain join
  const bezA: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [10, 0]],
    bulges: [0],
    beziers: [{ cp1: [3, 5], cp2: [7, 5] }],
  };
  const bezB: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[10, 0], [20, 0]],
    bulges: [0],
    beziers: [{ cp1: [13, -5], cp2: [17, -5] }],
  };
  const joinedForward = weldAndJoinTrimmedShapes([bezA, bezB]);
  assert.equal(joinedForward.length, 1);
  const fPoly = joinedForward[0]!;
  assert.equal(fPoly.kind, 'polygon');
  if (fPoly.kind === 'polygon') {
    assert.equal(fPoly.closed, false);
    assert.deepEqual(fPoly.points, [[0, 0], [10, 0], [20, 0]]);
    assert.deepEqual(fPoly.beziers, [
      { cp1: [3, 5], cp2: [7, 5] },
      { cp1: [13, -5], cp2: [17, -5] },
    ]);
  }

  // 2. Reversed-end join (aEnd === bEnd) must swap cp1/cp2 on reversed cubic Bézier
  const bezBReversed: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[20, 0], [10, 0]],
    bulges: [0],
    beziers: [{ cp1: [17, -5], cp2: [13, -5] }],
  };
  const joinedReversed = weldAndJoinTrimmedShapes([bezA, bezBReversed]);
  assert.equal(joinedReversed.length, 1);
  const rPoly = joinedReversed[0]!;
  assert.equal(rPoly.kind, 'polygon');
  if (rPoly.kind === 'polygon') {
    assert.deepEqual(rPoly.points, [[0, 0], [10, 0], [20, 0]]);
    assert.deepEqual(rPoly.beziers, [
      { cp1: [3, 5], cp2: [7, 5] },
      { cp1: [13, -5], cp2: [17, -5] },
    ]);
  }

  // 3. Mixed cubic Bézier + straight open segment preserves null slot for straight edge
  const straightSeg: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[10, 0], [20, 10]],
  };
  const joinedMixed = weldAndJoinTrimmedShapes([bezA, straightSeg]);
  assert.equal(joinedMixed.length, 1);
  const mPoly = joinedMixed[0]!;
  assert.equal(mPoly.kind, 'polygon');
  if (mPoly.kind === 'polygon') {
    assert.deepEqual(mPoly.beziers, [{ cp1: [3, 5], cp2: [7, 5] }, null]);
  }

  // 4. Two open cubic Bézier halves with micro-gap close into a 2-vertex closed cubic Bézier loop
  const topHalf: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [10, 0]],
    bulges: [0],
    beziers: [{ cp1: [3, 6], cp2: [7, 6] }],
  };
  const bottomHalf: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[10.002, 0], [0, 0.002]],
    bulges: [0],
    beziers: [{ cp1: [7, -6], cp2: [3, -6] }],
  };
  const closedLoopRes = weldAndJoinTrimmedShapes([topHalf, bottomHalf]);
  assert.equal(closedLoopRes.length, 1);
  const loopPoly = closedLoopRes[0]!;
  assert.equal(loopPoly.kind, 'polygon');
  if (loopPoly.kind === 'polygon') {
    assert.equal(loopPoly.closed, true, '2-vertex cubic Bézier loop must close cleanly');
    assert.equal(loopPoly.points.length, 2);
    assert.equal(loopPoly.beziers?.length, 2);
    assert.ok(loopPoly.beziers?.[0] && loopPoly.beziers?.[1], 'Both cubic Bézier edges must be preserved');
  }
});

test('#1667: weldAndJoinTrimmedShapes shifts cubic Bézier control points on weld & preserveConstraintsAfterTrim skips Bézier edges', async () => {
  const { weldAndJoinTrimmedShapes, preserveConstraintsAfterTrim } = await import('../src/sketch/sketchTrimFallback');

  // 1. Welding two cubic Bézier chains with a 0.004 mm gap must shift adjacent cp2 / cp1 by the weld delta
  const segA: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [10, 0]],
    bulges: [0],
    beziers: [{ cp1: [3, 6], cp2: [7, 6] }],
  };
  const segB: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[10.004, 0], [20, 0]],
    bulges: [0],
    beziers: [{ cp1: [13.004, -6], cp2: [17, -6] }],
  };
  const welded = weldAndJoinTrimmedShapes([segA, segB]);
  assert.equal(welded.length, 1);
  const wPoly = welded[0]!;
  assert.equal(wPoly.kind, 'polygon');
  if (wPoly.kind === 'polygon') {
    assert.deepEqual(wPoly.points[1], [10.002, 0]);
    assert.deepEqual(wPoly.beziers?.[0]?.cp2, [7.002, 6], 'segA cp2 must shift by +0.002 along X to preserve tangent');
    assert.deepEqual(wPoly.beziers?.[1]?.cp1, [13.002, -6], 'segB cp1 must shift by -0.002 along X to preserve tangent');
  }

  // 2. preserveConstraintsAfterTrim must NEVER copy H/V from a cubic Bézier edge onto a straight trimmed piece
  const srcWithBezierAndHv: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [20, 0]],
    bulges: [0],
    beziers: [{ cp1: [6, 10], cp2: [14, 10] }],
    hv: { h: [0], v: [] },
  };
  const trimmedStraightPiece: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [10, 0]],
    bulges: [0],
  };
  const preserved = preserveConstraintsAfterTrim([srcWithBezierAndHv], [trimmedStraightPiece]);
  assert.equal(preserved.length, 1);
  const outPiece = preserved[0]!;
  assert.equal(outPiece.kind, 'polygon');
  if (outPiece.kind === 'polygon') {
    assert.equal(outPiece.hv, undefined, 'H/V constraint from cubic Bézier edge must not be copied onto straight piece');
  }
});
