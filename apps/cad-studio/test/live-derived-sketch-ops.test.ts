import test from 'node:test';
import assert from 'node:assert/strict';
import { xyPlane, solveOutline, profileOf, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { getSketchShapes, createRegularPolygonShape } from '../src/sketch/sketch2dTransform';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import {
  applyLiveSketchBoolean,
  bakeLiveSketchBoolean,
  evaluateSketchBoolean2D,
  extractSketchOuterBoundary,
  flattenSketchBooleanGroup,
  getActiveLiveSketchBooleanOp,
  getSketchDerivedOps,
  releaseLiveSketchBoolean,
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

test('#1319: applyLiveSketchBoolean persists in SketchState for Finish/Extrude, supports Undo/Redo, mode switching, and release', () => {
  const initial = makeSketch([makeRect(0, 0, 20, 20), { kind: 'circle', c: [20, 10], r: 8 }]);
  const history = createDraftHistory();
  const doc = { nodes: [], parameters: {} } as never;

  const applied = applyLiveSketchBoolean(initial, 'union', { selectedShapeIndices: [0, 1] });
  assert.equal(applied.ok, true);
  if (!applied.ok) return;

  // 1. Persisted directly in SketchState derivedOps (not React-only state)
  const activeOp = getActiveLiveSketchBooleanOp(applied.next);
  assert.ok(activeOp && activeOp.kind === 'union');
  assert.equal(applied.flattenedCount, 1);

  // 2. Finish / Extrude immediately compiles the union profile without separate Flatten
  const prof = resolveSmartAutoRegionProfile(getSketchShapes(applied.next), undefined, { allowNested: true });
  assert.equal(prof.ok, true, `Expected union profile to resolve, got: ${prof.ok ? '' : prof.error}`);

  // 3. ⌘Z Undo restores original unmerged shapes instead of deleting the circle
  history.push(draftHistoryState(doc, initial), draftHistoryState(doc, applied.next));
  const undoneStep = history.undo(draftHistoryState(doc, applied.next));
  assert.ok(undoneStep && undoneStep.kind === 'draft');
  if (!undoneStep || undoneStep.kind !== 'draft') return;
  const restored = restoreDraftHistory(applied.next, undoneStep);
  assert.equal(getActiveLiveSketchBooleanOp(restored), null);
  assert.equal(getSketchShapes(restored).filter(s => !s.construction).length, 2);

  // 4. Live mode switch union -> subtract updates derivedOp in place
  const switched = applyLiveSketchBoolean(applied.next, 'subtract');
  assert.equal(switched.ok, true);
  if (!switched.ok) return;
  assert.equal(getActiveLiveSketchBooleanOp(switched.next)?.kind, 'subtract');
  assert.ok(switched.area < applied.area);

  // 5. Release restores sources to solid; Bake removes derivedOp link while keeping contours
  const released = releaseLiveSketchBoolean(switched.next, switched.opId);
  assert.equal(getActiveLiveSketchBooleanOp(released), null);
  assert.equal(getSketchShapes(released).filter(s => !s.construction).length, 2);

  const baked = bakeLiveSketchBoolean(switched.next, switched.opId);
  assert.equal(getActiveLiveSketchBooleanOp(baked), null);
  assert.equal(getSketchShapes(baked).filter(s => !s.construction).length, 1);
});

test('#1319 Scenario C: disjoint intersect succeeds with 0 loops and restores automatically when sources overlap again', () => {
  const a = makeRect(0, 0, 10, 10);
  const b = makeRect(30, 0, 40, 10);
  const evalRes = evaluateSketchBoolean2D('intersect', [a, b]);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;
  assert.equal(evalRes.loops.length, 0);
  assert.equal(evalRes.area, 0);

  const initial = makeSketch([a, b]);
  const live = applyLiveSketchBoolean(initial, 'intersect', { selectedShapeIndices: [0, 1] });
  assert.equal(live.ok, true);
  if (!live.ok) return;
  assert.equal(live.flattenedCount, 0);
  assert.equal(getActiveLiveSketchBooleanOp(live.next)?.kind, 'intersect');

  // Move B into overlap [5..15] -> intersection contour appears automatically
  const shapes1 = getSketchShapes(live.next);
  const movedB: SketchShape = { ...shapes1[1]!, kind: 'rectangle', a: [5, 0], b: [15, 10] };
  const movedState: SketchState = { ...live.next, done: [shapes1[0]!], shape: movedB };
  const synced = syncSketchDerivedOps(movedState, live.next);
  const solids = getSketchShapes(synced).filter(s => !s.construction);
  assert.equal(solids.length, 1);
});

test('#1309: extractSketchOuterBoundary on overlapping rect+circle produces 1 clean loop without collapsed edges', () => {
  const sketch = makeSketch([
    makeRect(0, 0, 38.1, 13.8),
    { kind: 'circle', c: [19, 6.9], r: 12.9 },
  ]);
  const res = extractSketchOuterBoundary(sketch, { selectedShapeIndices: [0, 1] });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.extractedCount, 1);
  const poly = res.next.shape;
  assert.ok(poly && poly.kind === 'polygon' && poly.closed);
  const solved = solveOutline(poly.points, {}, poly.bulges);
  assert.equal(solved.ok, true, 'extracted outer boundary must not collapse an edge in solveOutline');
  const prof = profileOf([poly]);
  assert.equal('error' in prof, false, 'extracted outer boundary must produce a valid extrudable profile');
});

test('#1346: applyLiveSketchBoolean switches to select tool so construction source shapes can be dragged in-canvas', () => {
  const sketch: SketchState = {
    ...makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]),
    tool: 'rectangle',
  };
  const live = applyLiveSketchBoolean(sketch, 'intersect');
  assert.equal(live.ok, true);
  if (!live.ok) return;
  assert.equal(live.next.tool, 'select', 'Live boolean must leave sketch in select tool for direct construction drag');
  const shapes = getSketchShapes(live.next);
  const constructionSources = shapes.filter(s => s.construction);
  assert.equal(constructionSources.length, 2);
});

test('#1356: createRegularPolygonShape builds a valid closed CCW 2D N-gon and disjoint live intersect yields 0 area / 0 loops', () => {
  const hex = createRegularPolygonShape([10, 20], 15, 6);
  assert.equal(hex.kind, 'polygon');
  assert.equal(hex.closed, true);
  assert.equal(hex.points.length, 6);
  const prof = profileOf([hex]);
  assert.equal('error' in prof, false, '6-gon must produce a valid closed sketch profile');

  // Disjoint Live Intersect updates to 0 mm² (0 loops) without staying stuck on prior area
  const overlapping = makeSketch([makeRect(0, 0, 20, 20), makeRect(10, 0, 30, 20)]);
  const live = applyLiveSketchBoolean(overlapping, 'intersect');
  assert.equal(live.ok, true);
  if (!live.ok) return;
  assert.ok(live.area > 0);
  const shapes1 = getSketchShapes(live.next);
  const separatedB: SketchShape = { ...shapes1[1]!, kind: 'rectangle', a: [50, 0], b: [70, 20] };
  const sepRes = evaluateSketchBoolean2D('intersect', [
    (({ construction: _c, ...rest }) => rest as SketchShape)(shapes1[0]!),
    (({ construction: _c, ...rest }) => rest as SketchShape)(separatedB),
  ]);
  assert.equal(sepRes.ok, true);
  if (sepRes.ok) {
    assert.equal(sepRes.area, 0);
    assert.equal(sepRes.loops.length, 0);
  }
});
