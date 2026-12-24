import test from 'node:test';
import assert from 'node:assert/strict';
import { xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import {
  extractSketchOuterBoundary,
  flattenSketchBooleanGroup,
  getSketchDerivedOps,
  syncSketchDerivedOps,
} from '../src/sketch/vectorNetworkSketch';

function makeRect(x0: number, y0: number, x1: number, y1: number): SketchShape {
  return { kind: 'rectangle', a: [x0, y0], b: [x1, y1] };
}

function makeSketch(shapes: readonly SketchShape[]): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: shapes[shapes.length - 1] ?? null,
    done: shapes.slice(0, -1),
    picked: [],
    editDim: null,
  };
}

function shapeMaxX(shape: SketchShape): number {
  if (shape.kind === 'rectangle') return Math.max(shape.a[0], shape.b[0]);
  if (shape.kind === 'polygon') return Math.max(...shape.points.map(p => p[0]));
  return NaN;
}

test('extractSketchOuterBoundary updates extracted contour automatically when a construction source shape moves', () => {
  const initial = makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]);
  const extracted = extractSketchOuterBoundary(initial, { selectedShapeIndices: [0, 1] });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;

  const ops = getSketchDerivedOps(extracted.next);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].kind, 'outer-boundary');

  const shapes1 = getSketchShapes(extracted.next);
  assert.equal(shapes1.length, 3);
  assert.equal(shapes1[0].construction, true);
  assert.equal(shapes1[1].construction, true);
  assert.equal(shapes1[2].construction, undefined);
  assert.ok(Math.abs(shapeMaxX(shapes1[2]) - 30) < 1e-3, `expected initial maxX=30, got ${shapeMaxX(shapes1[2])}`);

  // Move source rectangle #2 right by +10 mm (10..30 -> 15..40) and make it active
  const movedSource: SketchShape = { ...shapes1[1], kind: 'rectangle', a: [15, 0], b: [40, 20] };
  const edited: SketchState = {
    ...extracted.next,
    shape: movedSource,
    done: [shapes1[0], shapes1[2]],
    activeOutlineIndex: 1,
  };
  const synced = syncSketchDerivedOps(edited);
  const shapes2 = getSketchShapes(synced);
  assert.equal(shapes2.length, 3);
  assert.ok(Math.abs(shapeMaxX(shapes2[2]) - 40) < 1e-3, `expected auto-updated maxX=40, got ${shapeMaxX(shapes2[2])}`);
});

test('flattenSketchBooleanGroup with preserveSourcesAsConstruction auto-updates union & subtract when source moves', () => {
  const initial = makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]);
  const res = flattenSketchBooleanGroup(
    initial,
    { id: 'test-sub', op: 'subtract', sourceIndices: [0, 1], active: true },
    { preserveSourcesAsConstruction: true },
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const shapes1 = getSketchShapes(res.next);
  assert.equal(shapes1.length, 3);
  assert.equal(shapes1[0].construction, true);
  assert.equal(shapes1[1].construction, true);
  assert.ok(Math.abs(shapeMaxX(shapes1[2]) - 10) < 1e-3, `expected A-B maxX=10, got ${shapeMaxX(shapes1[2])}`);

  // Shift cutting rectangle B to [14..34] -> A - B should automatically grow to maxX=14!
  const movedB: SketchShape = { ...shapes1[1], kind: 'rectangle', a: [14, 0], b: [34, 20] };
  const edited: SketchState = {
    ...res.next,
    shape: movedB,
    done: [shapes1[0], shapes1[2]],
    activeOutlineIndex: 1,
  };
  const synced = syncSketchDerivedOps(edited);
  const shapes2 = getSketchShapes(synced);
  assert.ok(Math.abs(shapeMaxX(shapes2[2]) - 14) < 1e-3, `expected auto-updated A-B maxX=14, got ${shapeMaxX(shapes2[2])}`);
});

test('syncSketchDerivedOps updates when a construction source in done[] moves while result polygon stays active', () => {
  const initial = makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]);
  const extracted = extractSketchOuterBoundary(initial, { selectedShapeIndices: [0, 1] });
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;

  const shapes1 = getSketchShapes(extracted.next);
  // Vector Network drag moves shapes1[1] inside done[] while extracted.next.shape remains the result polygon!
  const movedSource: SketchShape = { ...shapes1[1], kind: 'rectangle', a: [12, 0], b: [45, 20] };
  const dragged: SketchState = {
    ...extracted.next,
    done: [shapes1[0], movedSource],
    shape: shapes1[2],
  };
  const synced = syncSketchDerivedOps(dragged, extracted.next);
  const shapes2 = getSketchShapes(synced);
  assert.equal(shapes2.length, 3);
  assert.ok(Math.abs(shapeMaxX(shapes2[2]) - 45) < 1e-3, `expected maxX=45 while result stayed active, got ${shapeMaxX(shapes2[2])}`);
});

test('live intersect boolean clears result when sources separate and restores result when re-overlapping', () => {
  const initial = makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]);
  const res = flattenSketchBooleanGroup(
    initial,
    { id: 'test-int', op: 'intersect', sourceIndices: [0, 1], active: true },
    { preserveSourcesAsConstruction: true },
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const shapes1 = getSketchShapes(res.next);
  assert.equal(shapes1.length, 3);

  // Move B completely away to [50..70] -> intersection becomes empty
  const apartB: SketchShape = { ...shapes1[1], kind: 'rectangle', a: [50, 0], b: [70, 20] };
  const apartState: SketchState = { ...res.next, done: [shapes1[0], apartB], shape: shapes1[2] };
  const syncedApart = syncSketchDerivedOps(apartState, res.next);
  assert.equal(getSketchShapes(syncedApart).length, 2, 'empty intersection should remove stale result polygon');
  assert.equal(getSketchDerivedOps(syncedApart).length, 1, 'derivedOp link must stay alive when temporarily empty');

  // Move B back to [5..25] -> intersection [5..20] reappears automatically!
  const backB: SketchShape = { ...apartB, a: [5, 0], b: [25, 20] };
  const backState: SketchState = { ...syncedApart, done: [shapes1[0]], shape: backB };
  const syncedBack = syncSketchDerivedOps(backState, syncedApart);
  const shapesBack = getSketchShapes(syncedBack);
  assert.equal(shapesBack.length, 3, 'intersection polygon should reappear when sources overlap again');
  assert.ok(Math.abs(shapeMaxX(shapesBack[2]) - 20) < 1e-3);
});
