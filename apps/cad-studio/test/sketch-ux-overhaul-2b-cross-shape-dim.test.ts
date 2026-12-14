import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../src/viewport/camera';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { pickSketchViewport } from '../src/viewport/sketchOutlinePick';
import { studioSketchViewportActions } from '../src/viewport/studioSketchViewportActions';
import {
  activateDraftShapeInPlace,
  applyCrossShapeDimension,
  encodeCrossShapeDimKey,
  isCrossShapeDimKey,
  pickCrossShapeAnchor,
  resolveCrossShapeAnchor,
  resolveCrossShapeMeasure,
  resolveCrossShapeMeasureFromKey,
} from '../src/viewport/crossShapeDimension';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';

function makeCam(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [50, 30, 0];
  cam.distance = 180;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  return cam;
}

function makeLengthLayout(): SketchLengthLabelLayout {
  return {
    position: () => undefined,
    reset: () => {},
    cancel: () => false,
    handlers: () => ({
      onPointerDown() {},
      onPointerMove() {},
      onPointerUp() {},
      onPointerCancel() {},
      onLostPointerCapture() {},
      onClick() {},
      onDoubleClick() {},
    }),
  };
}

test('Overhaul #2b (1): settled shapes in sk.done keep dimension badges visible & 1-click activate in-place without clearing draftHistory', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [100, 60] };
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [25, 30], r: 6 };
  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [65, 25], b: [85, 25], r: 4 };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: circle,
    done: [rect, slot],
    picked: [],
    editDim: null,
  };

  const cam = makeCam();
  const items: ReactNode[] = [];
  drawSketchOverlay({
    sk: sketch,
    shape: circle,
    cam,
    w: 900,
    h: 700,
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    lengthLabelLayout: makeLengthLayout(),
    items,
  });
  const html = renderToStaticMarkup(createElement('svg', null, ...items));
  assert.ok(html.includes('data-done-dim="width"'), 'Settled rectangle in sk.done must keep width badge visible');
  assert.ok(html.includes('data-done-dim="height"'), 'Settled rectangle in sk.done must keep height badge visible');
  assert.ok(html.includes('data-done-dim="slot-length"'), 'Settled slot in sk.done must keep slot-length badge visible');

  // Seamless in-place activation preserves canonical getSketchShapes order AND never invalidates draftHistory
  const doc = emptyDoc();
  const history = createDraftHistory();
  const prevState: SketchState = { ...sketch, shape: { kind: 'circle', c: [25, 30], r: 5 } };
  history.push(draftHistoryState(doc, prevState), draftHistoryState(doc, sketch));

  const canonicalBefore = getSketchShapes(sketch);
  const activatedRect = activateDraftShapeInPlace(sketch, 0, 'width');
  assert.ok(activatedRect);
  assert.equal(activatedRect.shape, rect);
  assert.equal(activatedRect.editDim, 'width');
  assert.equal(activatedRect.activeOutlineIndex, 0);
  assert.deepEqual(getSketchShapes(activatedRect), canonicalBefore, 'Canonical shape order must stay identical');
  assert.equal(history.available(draftHistoryState(doc, activatedRect)).undo, true, 'Activating a done shape must preserve draftHistory undo stack');

  // 1-click badge edit via studioSketchViewportActions.onDimEdit('done:1:slot-width') activates slot & opens slot-width
  let currentSketch: SketchState | null = sketch;
  const liveShape = { current: sketch.shape };
  const actions = studioSketchViewportActions({
    liveShape,
    sketch,
    currentSketchSource: () => undefined,
    setSketch: next => {
      currentSketch = typeof next === 'function' ? next(currentSketch) : next;
    },
    setActiveOutline: next => {
      currentSketch = next;
      liveShape.current = next.shape;
    },
    setSketchError: () => undefined,
    clearOutlinePickIssue: () => undefined,
    updateCircleDiameter: () => undefined,
    setConstraintConflict: () => undefined,
    updateShape: () => undefined,
    trimSketch: () => undefined,
  });
  actions.onDimEdit?.('done:1:slot-width');
  assert.equal(currentSketch?.shape, slot);
  assert.equal(currentSketch?.editDim, 'slot-width');

  // Clicking a parked circle in sk.done via pickSketchViewport + onSketchPick activates it seamlessly
  const sketchWithRectActive: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rect,
    done: [circle],
    picked: [],
    editDim: null,
  };
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };
  const [cxPx, cyPx] = project(25, 30);
  const hit = pickSketchViewport(sketchWithRectActive, rect, project, cxPx, cyPx);
  assert.equal(hit?.kind, 'parked-shape');
  assert.equal(hit?.kind === 'parked-shape' ? hit.shape : null, circle);
});

test('Overhaul #2b (2): Cross-Shape D Positioning moves Circle hole center to exact 15.0 mm from Rectangle edge with CAD arrows & ⌘Z Undo/Redo', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [100, 60] };
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [22, 30], r: 6 };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: circle,
    done: [rect],
    picked: [],
    editDim: null,
  };

  // Canonical order: [0] = rect (done), [1] = circle (active)
  const cam = makeCam();
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };
  const [holeX, holeY] = project(22, 30);
  const [leftEdgeX, leftEdgeY] = project(0, 30);

  const anchorA = pickCrossShapeAnchor(sketch, project, holeX, holeY);
  const anchorB = pickCrossShapeAnchor(sketch, project, leftEdgeX, leftEdgeY);
  assert.equal(anchorA?.kind, 'center');
  assert.equal(anchorA?.shapeIndex, 1);
  assert.equal(anchorB?.kind, 'edge');
  assert.equal(anchorB?.shapeIndex, 0);

  const measure = resolveCrossShapeMeasure(anchorA!, anchorB!);
  assert.ok(measure);
  assert.equal(measure.mode, 'perp');
  assert.ok(Math.abs(measure.value - 22) < 1e-6);
  assert.equal(measure.movableShapeIndex, 1, 'Circle hole should be the movable shape');
  assert.equal(measure.fixedShapeIndex, 0, 'Rectangle should remain anchored');

  // Round-trip key encoding & live CAD witness/arrow overlay + InlineSketchDimension mounting
  const xKey = encodeCrossShapeDimKey(measure);
  assert.equal(isCrossShapeDimKey(xKey), true);
  const decodedMeasure = resolveCrossShapeMeasureFromKey(sketch, xKey);
  assert.ok(decodedMeasure && Math.abs(decodedMeasure.value - 22) < 1e-6);

  const editingSketch: SketchState = { ...sketch, editDim: xKey };
  const items: ReactNode[] = [];
  const editorNode = drawSketchOverlay({
    sk: editingSketch,
    shape: circle,
    cam,
    w: 900,
    h: 700,
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    draft: { cursor: null, crossDimAnchor: anchorA, crossDimHover: measure },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    lengthLabelLayout: makeLengthLayout(),
    items,
  });
  const svgHtml = renderToStaticMarkup(createElement('svg', null, ...items));
  assert.ok(svgHtml.includes('data-cross-dim-anchor="true"'));
  assert.ok(svgHtml.includes('data-cross-dim-active="true"'));
  assert.ok(svgHtml.includes('data-dim-extension="xdim"'));
  assert.ok(svgHtml.includes('data-dim-line="xdim"'));
  assert.ok(svgHtml.includes('data-dim-span-arrow="xdim"'));
  assert.ok(editorNode, 'InlineSketchDimension editor must mount for active cross-shape dimension');

  // Commit 15 mm through studioSketchViewportActions.onDimCommit + verify 1-step draftHistory Undo/Redo
  const doc = emptyDoc();
  const history = createDraftHistory();
  let currentSketch: SketchState | null = editingSketch;
  const liveShape = { current: editingSketch.shape };
  const actions = studioSketchViewportActions({
    liveShape,
    sketch: editingSketch,
    currentSketchSource: () => undefined,
    setSketch: next => {
      currentSketch = typeof next === 'function' ? next(currentSketch) : next;
    },
    recordSketchDraft: (before, after) => {
      history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
    },
    setSketchError: () => undefined,
    clearOutlinePickIssue: () => undefined,
    updateCircleDiameter: () => undefined,
    setConstraintConflict: () => undefined,
    updateShape: () => undefined,
    trimSketch: () => undefined,
  });

  actions.onDimCommit?.(xKey, 15, circle);
  assert.ok(currentSketch);
  const movedShapes = getSketchShapes(currentSketch);
  assert.deepEqual(movedShapes[0], rect, 'Rectangle must remain strictly anchored at [0,0]..[100,60]');
  assert.equal(movedShapes[1].kind, 'circle');
  if (movedShapes[1].kind === 'circle') {
    assert.deepEqual(movedShapes[1].c, [15, 30], 'Circle hole center must move to exact x = 15 mm');
    assert.equal(movedShapes[1].r, 6, 'Circle radius must remain unchanged');
  }

  // ⌘Z Undo restores original circle at (22, 30); ⌘⇧Z Redo re-applies (15, 30)
  const undoStep = history.undo(draftHistoryState(doc, currentSketch));
  assert.ok(undoStep, '1-step Undo must exist after cross-shape dimension commit');
  const undone = restoreDraftHistory(currentSketch, undoStep);
  assert.equal(undone.shape?.kind === 'circle' ? undone.shape.c[0] : null, 22);

  const redoStep = history.redo(draftHistoryState(doc, undone));
  assert.ok(redoStep, '1-step Redo must exist');
  const redone = restoreDraftHistory(undone, redoStep);
  assert.equal(redone.shape?.kind === 'circle' ? redone.shape.c[0] : null, 15);
});

test('Overhaul #2b (3): Cursor-quadrant ΔX / ΔY / Aligned point-to-point & parallel-edge cross-shape dimensions + active->parked pairing', () => {
  const c1: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [10, 10], r: 5 };
  const c2: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [40, 30], r: 5 };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: c1,
    done: [c2],
    picked: [],
    editDim: null,
  };
  const a1 = resolveCrossShapeAnchor(sketch, 1, 'center', 0)!; // c1 (active at index 1)
  const a2 = resolveCrossShapeAnchor(sketch, 0, 'center', 0)!; // c2 (done at index 0)

  // Cursor above between centers -> ΔX mode (30 mm) -> commit 50 mm moves c1.x to -10, keeps y = 10
  const mDx = resolveCrossShapeMeasure(a1, a2, [25, 55])!;
  assert.equal(mDx.mode, 'dx');
  assert.equal(mDx.prefix, 'ΔX ');
  assert.equal(mDx.value, 30);
  const resDx = applyCrossShapeDimension(sketch, mDx, 50);
  assert.equal(resDx.ok, true);
  if (resDx.ok) {
    const moved = getSketchShapes(resDx.nextSketch)[1];
    assert.deepEqual(moved.kind === 'circle' ? moved.c : null, [-10, 10]);
  }

  // Cursor left between centers -> ΔY mode (20 mm) -> commit 35 mm moves c1.y to -5, keeps x = 10
  const mDy = resolveCrossShapeMeasure(a1, a2, [-15, 20])!;
  assert.equal(mDy.mode, 'dy');
  assert.equal(mDy.prefix, 'ΔY ');
  assert.equal(mDy.value, 20);
  const resDy = applyCrossShapeDimension(sketch, mDy, 35);
  assert.equal(resDy.ok, true);
  if (resDy.ok) {
    const moved = getSketchShapes(resDy.nextSketch)[1];
    assert.deepEqual(moved.kind === 'circle' ? moved.c : null, [10, -5]);
  }

  // Diagonal cursor -> Aligned distance -> commit 50 mm yields exact Euclidean distance 50.000
  const mAligned = resolveCrossShapeMeasure(a1, a2, [25, 20])!;
  assert.equal(mAligned.mode, 'aligned');
  const resAl = applyCrossShapeDimension(sketch, mAligned, 50);
  assert.equal(resAl.ok, true);
  if (resAl.ok) {
    const moved = getSketchShapes(resAl.nextSketch)[1];
    assert.equal(moved.kind, 'circle');
    if (moved.kind === 'circle') {
      assert.ok(Math.abs(Math.hypot(moved.c[0] - 40, moved.c[1] - 30) - 50) < 1e-4);
    }
  }

  // Parallel straight edges: Rect A [0..40] right edge <-> Rect B [65..95] left edge -> gap 25 -> commit 10 -> Rect A shifts +15
  const rA: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const rB: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [65, 0], b: [95, 20] };
  const skParallel: SketchState = { plane: xyPlane(), tool: 'dimension', shape: rA, done: [rB], picked: [], editDim: null };
  const eA = resolveCrossShapeAnchor(skParallel, 1, 'edge', 1)!; // right edge x=40 of rA
  const eB = resolveCrossShapeAnchor(skParallel, 0, 'edge', 3)!; // left edge x=65 of rB
  const mPar = resolveCrossShapeMeasure(eA, eB)!;
  assert.equal(mPar.mode, 'perp');
  assert.equal(mPar.value, 25);
  const resPar = applyCrossShapeDimension(skParallel, mPar, 10);
  assert.equal(resPar.ok, true);
  if (resPar.ok) {
    const nextA = getSketchShapes(resPar.nextSketch)[1];
    assert.equal(nextA.kind, 'rectangle');
    if (nextA.kind === 'rectangle') {
      assert.equal(nextA.b[0], 55, 'Rect A right edge must shift from 40 to 55 (10 mm gap to 65)');
    }
  }

  // Active shape vertex picked + click parked polygon vertex via onSketchPick -> opens xdim (never "same outline" refusal!)
  const polyA: Polygon = { kind: 'polygon', points: [[0, 0], [20, 0], [20, 20], [0, 20]], closed: true };
  const polyB: Polygon = { kind: 'polygon', points: [[50, 0], [70, 0], [70, 20], [50, 20]], closed: true };
  const skPick: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: polyA,
    done: [polyB],
    picked: [{ kind: 'point', i: 1 }],
    editDim: null,
  };
  let pickedSketch: SketchState | null = skPick;
  const errors: string[] = [];
  const actions = studioSketchViewportActions({
    liveShape: { current: polyA },
    sketch: skPick,
    currentSketchSource: () => undefined,
    setSketch: next => {
      pickedSketch = typeof next === 'function' ? next(pickedSketch) : next;
    },
    setSketchError: reason => { errors.push(reason); },
    clearOutlinePickIssue: () => undefined,
    updateCircleDiameter: () => undefined,
    setConstraintConflict: () => undefined,
    updateShape: () => undefined,
    trimSketch: () => undefined,
  });
  actions.onSketchPick?.({ kind: 'parked-outline-point', outline: polyB, point: [50, 0] }, false);
  assert.deepEqual(errors, [], 'Cross-outline D pick must NOT emit a same-outline refusal error');
  assert.ok(isCrossShapeDimKey(pickedSketch?.editDim), 'Cross-outline D pick must open xdim inline editor');
});
