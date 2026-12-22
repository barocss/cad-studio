import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../src/viewport/camera';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { hitsSlotPerimeter, pickSketchViewport } from '../src/viewport/sketchOutlinePick';
import { t as studioT } from '../src/i18n/studioI18n';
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
  resolveSingleEdgeDimKey,
  stepCrossShapeDimensionClick,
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

test('Studio #323 (1): Reverse-order Edge -> Circle Center & Edge -> Circle Rim 2-click cross-shape D flow + edge highlight + Undo/Redo', () => {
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

  const cam = makeCam();
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };

  // Click 1: Rectangle left edge (x=0, y=30) FIRST (reverse order vs Circle -> Edge)
  const [leftEdgeX, leftEdgeY] = project(0, 30);
  const firstPicked = pickCrossShapeAnchor(sketch, project, leftEdgeX, leftEdgeY);
  assert.equal(firstPicked?.kind, 'edge');
  assert.equal(firstPicked?.shapeIndex, 0);
  const step1 = stepCrossShapeDimensionClick({
    sketch,
    firstAnchor: null,
    clickedAnchor: firstPicked,
    cursorWorld: [0, 30],
  });
  assert.equal(step1.kind, 'arm', 'Clicking a straight edge first must arm cross-shape anchor #1');
  if (step1.kind !== 'arm') return;

  // Overlay renders unmistakable edge highlight for armed edge anchor
  const armItems: ReactNode[] = [];
  drawSketchOverlay({
    sk: sketch,
    shape: circle,
    cam,
    w: 900,
    h: 700,
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    draft: { cursor: null, crossDimAnchor: step1.anchor, crossDimHover: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    lengthLabelLayout: makeLengthLayout(),
    items: armItems,
  });
  const armHtml = renderToStaticMarkup(createElement('svg', null, ...armItems));
  assert.ok(armHtml.includes('data-cross-dim-anchor="true"'), 'Armed edge must render cross-dim-anchor marker');
  assert.ok(armHtml.includes('data-cross-dim-anchor-kind="edge"'), 'Armed edge must expose edge anchor kind');
  assert.ok(armHtml.includes('class="sk-pick-edge"'), 'Armed edge must highlight the edge segment');

  // Click 2A: Circle center (22, 30) -> immediately opens xdim:perp (22 mm)
  const [centerX, centerY] = project(22, 30);
  const secondCenter = pickCrossShapeAnchor(sketch, project, centerX, centerY, undefined, undefined, { includeCircleRim: true });
  const step2Center = stepCrossShapeDimensionClick({
    sketch,
    firstAnchor: step1.anchor,
    clickedAnchor: secondCenter,
    cursorWorld: [22, 30],
  });
  assert.equal(step2Center.kind, 'open-cross-dim');
  if (step2Center.kind !== 'open-cross-dim') return;
  assert.equal(step2Center.measure.mode, 'perp');
  assert.ok(Math.abs(step2Center.measure.value - 22) < 1e-6);
  assert.equal(step2Center.measure.movableShapeIndex, 1, 'Circle hole must be movable even when Rectangle edge was clicked first');
  assert.equal(step2Center.measure.fixedShapeIndex, 0, 'Rectangle edge must stay anchored');

  // Click 2B: Circle rim (28, 30) while edge is armed -> ALSO resolves to Circle center (22 mm)!
  const [rimX, rimY] = project(28, 30);
  const secondRim = pickCrossShapeAnchor(sketch, project, rimX, rimY, undefined, undefined, { includeCircleRim: true });
  assert.equal(secondRim?.kind, 'center');
  assert.equal(secondRim?.shapeIndex, 1);
  const step2Rim = stepCrossShapeDimensionClick({
    sketch,
    firstAnchor: step1.anchor,
    clickedAnchor: secondRim,
    cursorWorld: [28, 30],
  });
  assert.equal(step2Rim.kind, 'open-cross-dim');
  if (step2Rim.kind === 'open-cross-dim') {
    assert.equal(step2Rim.dimKey, step2Center.dimKey);
  }

  // Commit 15 mm via studioSketchViewportActions -> moves Circle to (15, 30) + 1-step Undo/Redo
  const doc = emptyDoc();
  const history = createDraftHistory();
  let currentSketch: SketchState | null = { ...sketch, editDim: step2Center.dimKey };
  const liveShape = { current: sketch.shape };
  const actions = studioSketchViewportActions({
    liveShape,
    sketch: currentSketch,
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
  actions.onDimCommit?.(step2Center.dimKey, 15, circle);
  assert.ok(currentSketch);
  const shapesAfter = getSketchShapes(currentSketch);
  assert.deepEqual(shapesAfter[0], rect, 'Rectangle must stay anchored');
  assert.deepEqual(shapesAfter[1].kind === 'circle' ? shapesAfter[1].c : null, [15, 30]);

  const undoStep = history.undo(draftHistoryState(doc, currentSketch));
  assert.ok(undoStep);
  const undone = restoreDraftHistory(currentSketch, undoStep);
  assert.deepEqual(undone.shape?.kind === 'circle' ? undone.shape.c : null, [22, 30]);
  const redoStep = history.redo(draftHistoryState(doc, undone));
  assert.ok(redoStep);
  const redone = restoreDraftHistory(undone, redoStep);
  assert.deepEqual(redone.shape?.kind === 'circle' ? redone.shape.c : null, [15, 30]);
});

test('Studio #323 (2): Parallel Rect A right edge -> Rect B left edge & Vertex -> Vertex any-order 2-click cross-shape D flow', () => {
  const rA: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const rB: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [65, 0], b: [95, 20] };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: rA,
    done: [rB],
    picked: [],
    editDim: null,
  };

  const cam = makeCam();
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };

  // Click 1: Rect A right edge (x=40, y=10)
  const [eAx, eAy] = project(40, 10);
  const anchorA = pickCrossShapeAnchor(sketch, project, eAx, eAy);
  assert.equal(anchorA?.kind, 'edge');
  assert.equal(anchorA?.shapeIndex, 1);
  const step1 = stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: anchorA, cursorWorld: [40, 10] });
  assert.equal(step1.kind, 'arm');
  if (step1.kind !== 'arm') return;

  // Click 2: Rect B left edge (x=65, y=10) -> opens xdim:perp (25 mm)
  const [eBx, eBy] = project(65, 10);
  const anchorB = pickCrossShapeAnchor(sketch, project, eBx, eBy, undefined, undefined, { includeCircleRim: true });
  assert.equal(anchorB?.kind, 'edge');
  assert.equal(anchorB?.shapeIndex, 0);
  const step2 = stepCrossShapeDimensionClick({ sketch, firstAnchor: step1.anchor, clickedAnchor: anchorB, cursorWorld: [65, 10] });
  assert.equal(step2.kind, 'open-cross-dim');
  if (step2.kind !== 'open-cross-dim') return;
  assert.equal(step2.measure.mode, 'perp');
  assert.ok(Math.abs(step2.measure.value - 25) < 1e-6);

  // Commit 10 mm -> Rect A shifts +15 mm so gap between x=55 and x=65 is exact 10 mm
  const doc = emptyDoc();
  const history = createDraftHistory();
  let currentSketch: SketchState | null = { ...sketch, editDim: step2.dimKey };
  const liveShape = { current: rA };
  const actions = studioSketchViewportActions({
    liveShape,
    sketch: currentSketch,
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
  actions.onDimCommit?.(step2.dimKey, 10, rA);
  assert.ok(currentSketch);
  const nextShapes = getSketchShapes(currentSketch);
  assert.deepEqual(nextShapes[0], rB, 'Rect B must remain anchored');
  assert.equal(nextShapes[1].kind, 'rectangle');
  if (nextShapes[1].kind === 'rectangle') {
    assert.deepEqual(nextShapes[1].a, [15, 0]);
    assert.deepEqual(nextShapes[1].b, [55, 20]);
  }
  const undoStep = history.undo(draftHistoryState(doc, currentSketch));
  assert.ok(undoStep);
  const undone = restoreDraftHistory(currentSketch, undoStep);
  assert.deepEqual(undone.shape?.kind === 'rectangle' ? undone.shape.b : null, [40, 20]);

  // Vertex -> Vertex cross-shape pick (Rect A top-right (40,20) -> Rect B bottom-left (65,0) with cursor above -> ΔX 25 mm)
  const [vAx, vAy] = project(40, 20);
  const [vBx, vBy] = project(65, 0);
  const vAnchorA = pickCrossShapeAnchor(sketch, project, vAx, vAy);
  const vAnchorB = pickCrossShapeAnchor(sketch, project, vBx, vBy);
  assert.equal(vAnchorA?.kind, 'vertex');
  assert.equal(vAnchorB?.kind, 'vertex');
  const vStep1 = stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: vAnchorA, cursorWorld: [40, 20] });
  assert.equal(vStep1.kind, 'arm');
  if (vStep1.kind !== 'arm') return;
  const vStep2 = stepCrossShapeDimensionClick({ sketch, firstAnchor: vStep1.anchor, clickedAnchor: vAnchorB, cursorWorld: [52, 45] });
  assert.equal(vStep2.kind, 'open-cross-dim');
  if (vStep2.kind === 'open-cross-dim') {
    assert.equal(vStep2.measure.mode, 'dx');
    assert.equal(vStep2.measure.value, 25);
  }
});

test('Studio #323 (3): Preserves single-edge, single-shape, Circle rim 1-click diameter, same-shape pairs & viewportPointerInput wiring', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [100, 60] };
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [50, 30], r: 12 };
  const poly: Polygon = { kind: 'polygon', points: [[0, 0], [30, 0], [30, 20], [0, 20]], closed: true };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: circle,
    done: [rect],
    picked: [],
    editDim: null,
  };
  const cam = makeCam();
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };

  // 1. Clicking Circle rim with NO anchor armed -> passthrough (opens diameter in 1 click!)
  const [rimX, rimY] = project(62, 30);
  const rimFirst = pickCrossShapeAnchor(sketch, project, rimX, rimY);
  assert.equal(rimFirst, null, 'Circle rim must NOT arm cross-shape anchor on 1st click');
  assert.equal(
    stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: rimFirst, cursorWorld: [62, 30] }).kind,
    'passthrough',
  );

  // 2. Clicking parked Rect bottom edge -> empty space (or re-clicking same edge) -> opens 'done:0:width'
  const bottomEdge = resolveCrossShapeAnchor(sketch, 0, 'edge', 0)!;
  assert.equal(resolveSingleEdgeDimKey(sketch, bottomEdge), 'done:0:width');
  const armEdge = stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: bottomEdge });
  assert.equal(armEdge.kind, 'arm');
  if (armEdge.kind === 'arm') {
    const placeEmpty = stepCrossShapeDimensionClick({ sketch, firstAnchor: armEdge.anchor, clickedAnchor: null });
    assert.deepEqual(placeEmpty, { kind: 'open-single-dim', dimKey: 'done:0:width' });
    const reclickSame = stepCrossShapeDimensionClick({ sketch, firstAnchor: armEdge.anchor, clickedAnchor: bottomEdge });
    assert.deepEqual(reclickSame, { kind: 'open-single-dim', dimKey: 'done:0:width' });
    // Opposite horizontal edge (top edge subIndex 2) on same Rect -> 'done:0:height'
    const topEdge = resolveCrossShapeAnchor(sketch, 0, 'edge', 2)!;
    const oppEdges = stepCrossShapeDimensionClick({ sketch, firstAnchor: armEdge.anchor, clickedAnchor: topEdge });
    assert.deepEqual(oppEdges, { kind: 'open-single-dim', dimKey: 'done:0:height' });
  }

  // 3. Same-shape Polygon pairs (two vertices -> dist, two edges -> ang) & active edge -> len0
  const polySketch: SketchState = { plane: xyPlane(), tool: 'dimension', shape: poly, done: [circle], picked: [], editDim: null };
  const pV0 = resolveCrossShapeAnchor(polySketch, 1, 'vertex', 0)!;
  const pV2 = resolveCrossShapeAnchor(polySketch, 1, 'vertex', 2)!;
  const pPairV = stepCrossShapeDimensionClick({ sketch: polySketch, firstAnchor: pV0, clickedAnchor: pV2 });
  assert.equal(pPairV.kind, 'open-single-dim');
  if (pPairV.kind === 'open-single-dim') assert.ok(pPairV.dimKey.startsWith('dist'));

  const pE0 = resolveCrossShapeAnchor(polySketch, 1, 'edge', 0)!;
  const pE1 = resolveCrossShapeAnchor(polySketch, 1, 'edge', 1)!;
  const pPairE = stepCrossShapeDimensionClick({ sketch: polySketch, firstAnchor: pE0, clickedAnchor: pE1 });
  assert.equal(pPairE.kind, 'open-single-dim');
  if (pPairE.kind === 'open-single-dim') assert.ok(pPairE.dimKey.startsWith('ang'));

  const pSingleE = stepCrossShapeDimensionClick({ sketch: polySketch, firstAnchor: pE0, clickedAnchor: null });
  assert.deepEqual(pSingleE, { kind: 'open-single-dim', dimKey: 'len0' });

  // 4. Single-shape sketch (or 1 shape + 1 construction line) -> passthrough immediately
  const constructionLine: Polygon = { kind: 'polygon', points: [[0, 0], [50, 0]], closed: false, construction: true };
  const singleSketch: SketchState = { plane: xyPlane(), tool: 'dimension', shape: rect, done: [constructionLine], picked: [], editDim: null };
  const singleEdge = resolveCrossShapeAnchor(singleSketch, 1, 'edge', 0)!;
  assert.equal(
    stepCrossShapeDimensionClick({ sketch: singleSketch, firstAnchor: null, clickedAnchor: singleEdge }).kind,
    'passthrough',
  );

  // 5. Non-edge armed anchor + empty space click -> clean cancel
  const circleCenter = resolveCrossShapeAnchor(sketch, 1, 'center', 0)!;
  assert.deepEqual(
    stepCrossShapeDimensionClick({ sketch, firstAnchor: circleCenter, clickedAnchor: null }),
    { kind: 'cancel' },
  );

  // 6. Source-level invariant: viewportPointerInput.ts delegates D-mode clicks to stepCrossShapeDimensionClick without center-only gate
  const pointerInputPath = path.resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts');
  const pointerInputSrc = fs.readFileSync(pointerInputPath, 'utf8');
  assert.ok(pointerInputSrc.includes('stepCrossShapeDimensionClick('), 'viewportPointerInput.ts must route D clicks through stepCrossShapeDimensionClick');
  assert.equal(
    pointerInputSrc.includes("anchor?.kind === 'center'"),
    false,
    'viewportPointerInput.ts must NOT restrict cross-shape D first-anchor arming to circle centers only',
  );
});

test('Wave 44B (1): Slot straight perimeter edge + end-cap single-click pick and selectedShapeIndices sync on activation', () => {
  const arc3pt: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [30, 0]],
    bulges: [0.6],
    closed: false,
  };
  const slot: Extract<SketchShape, { kind: 'slot' }> = {
    kind: 'slot',
    a: [50, 30],
    b: [90, 30],
    r: 10,
  };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: arc3pt,
    done: [slot],
    activeOutlineIndex: 1,
    picked: [],
    editDim: null,
  };
  const cam = makeCam();
  const project = (x: number, y: number): [number, number] => {
    const p = cam.project([x, y, 0], 900, 700);
    return [p[0], p[1]];
  };

  // Top straight horizontal perimeter edge of Slot: midpoint (70, 40)
  const [topX, topY] = project(70, 40);
  assert.equal(hitsSlotPerimeter(slot, project, topX, topY), true, 'Top straight edge must hit Slot perimeter');
  const topHit = pickSketchViewport(sketch, arc3pt, project, topX, topY);
  assert.equal(topHit?.kind, 'parked-shape');
  if (topHit?.kind === 'parked-shape') {
    assert.equal(topHit.shapeIndex, 0);
    assert.equal(topHit.shape.kind, 'slot');
  }

  // Bottom straight horizontal perimeter edge of Slot: midpoint (70, 20)
  const [botX, botY] = project(70, 20);
  assert.equal(hitsSlotPerimeter(slot, project, botX, botY), true, 'Bottom straight edge must hit Slot perimeter');
  const botHit = pickSketchViewport(sketch, arc3pt, project, botX, botY);
  assert.equal(botHit?.kind, 'parked-shape');
  if (botHit?.kind === 'parked-shape') {
    assert.equal(botHit.shapeIndex, 0);
  }

  // Right semicircular end cap of Slot: (100, 30)
  const [capX, capY] = project(100, 30);
  assert.equal(hitsSlotPerimeter(slot, project, capX, capY), true, 'Right semicircular end cap must hit Slot perimeter');

  // Empty interior midpoint (70, 30) must NOT falsely hit perimeter
  const [midX, midY] = project(70, 30);
  assert.equal(hitsSlotPerimeter(slot, project, midX, midY), false, 'Interior center must not hit Slot perimeter');

  // Clicking either Slot straight edge OR arc-center handle via onSketchPick MUST fire onActivateShapeIndex([0])
  let curSketch: SketchState | null = sketch;
  const activatedIndices: number[] = [];
  const actions = studioSketchViewportActions({
    liveShape: { current: arc3pt },
    sketch,
    currentSketchSource: () => undefined,
    setSketch: next => {
      curSketch = typeof next === 'function' ? next(curSketch) : next;
    },
    setSketchError: () => undefined,
    clearOutlinePickIssue: () => undefined,
    updateCircleDiameter: () => undefined,
    setConstraintConflict: () => undefined,
    updateShape: () => undefined,
    trimSketch: () => undefined,
    onActivateShapeIndex: idx => { activatedIndices.push(idx); },
  });
  assert.ok(topHit, 'Expected parked-shape hit on Slot straight edge');
  actions.onSketchPick?.(topHit, false);
  assert.equal(curSketch?.shape?.kind, 'slot', 'Slot must become active sketch.shape');
  assert.deepEqual(activatedIndices, [0], 'Activating parked Slot must sync selectedShapeIndices via onActivateShapeIndex');

  // Reversed: Slot active, clicking parked 3-pt arc curve activates arc cleanly
  const revSketch: SketchState = {
    ...sketch,
    shape: slot,
    done: [arc3pt],
    activeOutlineIndex: 0,
  };
  const [arcMidX, arcMidY] = project(15, -9); // midpoint of bulge=0.6 arc between (0,0) and (30,0)
  const arcHit = pickSketchViewport(revSketch, slot, project, arcMidX, arcMidY);
  assert.equal(arcHit?.kind, 'parked-shape', 'Clicking parked 3-pt arc curve must hit parked-shape');
});

test('Wave 44B (2-5): 3D Diff pill clearance, SectionBar nowrap, Fillet error wrap, and EN/KO i18n parity', () => {
  const layoutCss = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  const sectionBarSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/SectionBar.tsx'), 'utf8');

  // 2) 3D Diff pill positioned below the 40px top-center floating pill toolbar (top: 48..88px)
  assert.match(layoutCss, /\.studio\.ia-3panel\s+\.edit-diff-pill\s*\{[\s\S]*?top:\s*98px/, '3D Diff pill must sit below top toolbar at 98px');

  // 3) SectionBar '× 닫기' and axis/toggle buttons must not wrap onto 2 lines
  assert.match(stylesCss, /\.section-bar button\s*\{[^}]*white-space:\s*nowrap/, '.section-bar button must enforce white-space: nowrap');
  assert.match(sectionBarSrc, /data-section-close="true"/, 'SectionBar close button must exist');
  assert.ok(sectionBarSrc.includes('whitespace-nowrap shrink-0'), 'SectionBar buttons must carry whitespace-nowrap shrink-0');

  // 4) Fillet CORNER_SETBACK_EXCEEDS_EDGE error head wraps badge instead of crushing Korean title 1-char/line
  assert.match(layoutCss, /\.hud-error-head\s*\{[^}]*flex-wrap:\s*wrap/, '.hud-error-head must flex-wrap');
  assert.match(stylesCss, /\.hud-error\s*\{[^}]*word-break:\s*keep-all/, '.hud-error must keep Korean words intact');

  // 5) EN/KO i18n translations for Wave 44B keys
  assert.equal(studioT('ko', 'sketch.status.slot'), '슬롯');
  assert.equal(studioT('ko', 'params.diff3d'), '3D 변경 비교');
  assert.equal(studioT('ko', 'params.direct'), '직접 참조');
  assert.equal(studioT('ko', 'nodeEditor.editOffset'), '오프셋 편집');
  assert.equal(studioT('ko', 'diagnostic.cornerSetbackExceedsEdge.badge'), '코너 셋백 초과');
  assert.equal(studioT('en', 'diagnostic.cornerSetbackExceedsEdge.badge'), 'Corner setback');
});
