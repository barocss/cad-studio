import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import {
  arcOf,
  sampleOutline,
  sampleSlot,
  shapeNode,
  startPicking,
  type Circle,
  type Polygon,
  type Rectangle,
  type SketchState,
  type Slot,
} from '@barocss/cad-model/sketch';
import { isUndoRedoKeyEvent } from '../src/app/commands/inputArbitrator.ts';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory.ts';
import {
  applyCircleDiameterDimension,
  applySlotLengthDimension,
  applySlotRadiusDimension,
  slotToEditablePolygon,
} from '../src/sketch/sketch2dTransform.ts';
import { applyVertexCornerRadius, computeVertexCornerHandles } from '../src/sketch/vectorNetworkSketch.ts';

function boundingBox(pts: readonly (readonly [number, number])[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

test('#127 (1) 2D Sketch Undo/Redo works across startPicking multi-shape swap + Korean IME shortcuts', () => {
  const doc = emptyDoc();
  const history = createDraftHistory();

  const rect: Rectangle = { kind: 'rectangle', a: [-20, -10], b: [20, 10] };
  const circle: Circle = { kind: 'circle', c: [35, 0], r: 10 };

  const beforeRect: SketchState = {
    plane: 'xy',
    tool: 'rectangle',
    shape: null,
    done: [],
    picked: [],
    editDim: null,
  };
  const afterRect: SketchState = {
    ...beforeRect,
    shape: rect,
  };
  history.push(draftHistoryState(doc, beforeRect), draftHistoryState(doc, afterRect));

  // Auto-return to Select after drawing Rectangle (converts rect -> rectangleOutline)
  const selectAfterRect = startPicking(afterRect, 'select');
  assert.equal(history.available(draftHistoryState(doc, selectAfterRect)).undo, true);

  // Draw a Circle while Rectangle is parked in done
  const beforeCircle: SketchState = {
    ...selectAfterRect,
    tool: 'circle',
  };
  const afterCircle: SketchState = {
    ...beforeCircle,
    shape: circle,
    done: selectAfterRect.shape ? [selectAfterRect.shape] : selectAfterRect.done,
  };
  history.push(draftHistoryState(doc, beforeCircle), draftHistoryState(doc, afterCircle));

  // Auto-return to Select after drawing Circle -> startPicking swaps shape <-> done!
  const selectAfterCircle = startPicking(afterCircle, 'select');
  assert.equal(selectAfterCircle.tool, 'select');
  assert.equal(history.available(draftHistoryState(doc, selectAfterCircle)).undo, true);

  // Undo Circle -> back to only Rectangle
  const undo1 = history.undo(draftHistoryState(doc, selectAfterCircle));
  assert.ok(undo1, '1st Cmd+Z must undo Circle even after startPicking swapped shape/done');
  const afterUndo1 = restoreDraftHistory(selectAfterCircle, undo1);
  const shapesAfterUndo1 = [...(afterUndo1.done ?? []), ...(afterUndo1.shape ? [afterUndo1.shape] : [])];
  assert.equal(shapesAfterUndo1.length, 1);

  // Undo Rectangle -> back to empty sketch
  const undo2 = history.undo(draftHistoryState(doc, afterUndo1));
  assert.ok(undo2, '2nd Cmd+Z must undo Rectangle');
  const afterUndo2 = restoreDraftHistory(afterUndo1, undo2);
  const shapesAfterUndo2 = [...(afterUndo2.done ?? []), ...(afterUndo2.shape ? [afterUndo2.shape] : [])];
  assert.equal(shapesAfterUndo2.length, 0);

  // Redo Rectangle & Circle
  const redo1 = history.redo(draftHistoryState(doc, afterUndo2));
  assert.ok(redo1, '1st Cmd+Shift+Z must redo Rectangle');
  const afterRedo1 = restoreDraftHistory(afterUndo2, redo1);
  const redo2 = history.redo(draftHistoryState(doc, afterRedo1));
  assert.ok(redo2, '2nd Cmd+Shift+Z must redo Circle');
  const afterRedo2 = restoreDraftHistory(afterRedo1, redo2);
  const shapesAfterRedo2 = [...(afterRedo2.done ?? []), ...(afterRedo2.shape ? [afterRedo2.shape] : [])];
  assert.equal(shapesAfterRedo2.length, 2);

  // Korean IME Cmd+Z (key: 'ㅋ', code: 'KeyZ') and Ctrl+Y (key: 'ㅛ', code: 'KeyY')
  assert.equal(
    isUndoRedoKeyEvent({ key: 'ㅋ', code: 'KeyZ', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }),
    true,
  );
  assert.equal(
    isUndoRedoKeyEvent({ key: 'ㅋ', code: 'KeyZ', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }),
    true,
  );
  assert.equal(
    isUndoRedoKeyEvent({ key: 'ㅛ', code: 'KeyY', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }),
    true,
  );
});

test('#127 (2) slotToEditablePolygon produces exact 4-vertex stadium loop with semicircular bulges that extrudes cleanly', () => {
  const slot: Slot = { kind: 'slot', a: [-20, 0], b: [20, 0], r: 10 };
  const poly = slotToEditablePolygon(slot);
  assert.ok(poly, 'slotToEditablePolygon must succeed on valid slot');
  assert.equal(poly.kind, 'polygon');
  assert.equal(poly.closed, true);
  assert.equal(poly.points.length, 4);
  assert.deepEqual(poly.bulges, [0, 1, 0, 1]);

  // Verify outer bounds match sampleSlot exactly
  const origBox = boundingBox(sampleSlot(slot.a, slot.b, slot.r));
  const polySampled = sampleOutline(poly.points, poly.bulges, true);
  assert.ok(polySampled.length >= 20, 'sampleOutline must produce dense arc samples');
  const polyBox = boundingBox(polySampled);
  assert.ok(Math.abs(origBox.minX - polyBox.minX) < 0.05, `minX mismatch: ${origBox.minX} vs ${polyBox.minX}`);
  assert.ok(Math.abs(origBox.maxX - polyBox.maxX) < 0.05, `maxX mismatch: ${origBox.maxX} vs ${polyBox.maxX}`);
  assert.ok(Math.abs(origBox.minY - polyBox.minY) < 0.05, `minY mismatch: ${origBox.minY} vs ${polyBox.minY}`);
  assert.ok(Math.abs(origBox.maxY - polyBox.maxY) < 0.05, `maxY mismatch: ${origBox.maxY} vs ${polyBox.maxY}`);

  // All 4 junctions of a stadium slot are G1 smooth (tangent line -> semicircle): 0 sharp corner dots!
  const handles = computeVertexCornerHandles(poly, [0, 1, 2, 3]);
  assert.equal(handles.length, 0, 'G1-smooth stadium junctions must not emit redundant corner-radius dots');

  // Verify converted polygon extrudes cleanly into a valid 3D B-Rep solid
  const sketchNode = shapeNode(poly, {});
  assert.ok(sketchNode, 'shapeNode must produce a valid sketch node for converted slot polygon');
  const doc = withNode(
    withNode(emptyDoc(), { ...sketchNode, plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } }),
    { kind: 'extrude', sketch: 0, height: 12 },
  );
  const evaluated = evaluatePart(doc, 1);
  assert.equal(evaluated.error, undefined, `evaluatePart error: ${evaluated.error}`);
  assert.ok(evaluated.bodies.length >= 1, 'converted slot polygon must extrude into a 3D body');
});

test('#127 (3) Slot & Circle Dimension (D) helpers update exact center-to-center length, radius, and diameter', () => {
  const slot: Slot = { kind: 'slot', a: [-15, 5], b: [15, 5], r: 8 };
  const resizedLen = applySlotLengthDimension(slot, 50);
  assert.ok(resizedLen);
  const newLen = Math.hypot(resizedLen.b[0] - resizedLen.a[0], resizedLen.b[1] - resizedLen.a[1]);
  assert.ok(Math.abs(newLen - 50) < 1e-4, `expected slot length 50, got ${newLen}`);
  // Midpoint preserved
  assert.ok(Math.abs((resizedLen.a[0] + resizedLen.b[0]) * 0.5 - 0) < 1e-4);
  assert.ok(Math.abs((resizedLen.a[1] + resizedLen.b[1]) * 0.5 - 5) < 1e-4);

  const resizedRad = applySlotRadiusDimension(slot, 12.5);
  assert.ok(resizedRad);
  assert.equal(resizedRad.r, 12.5);

  const circle: Circle = { kind: 'circle', c: [10, -4], r: 10 };
  const resizedDia = applyCircleDiameterDimension(circle, 36);
  assert.ok(resizedDia);
  assert.equal(resizedDia.r, 18);
  assert.deepEqual(resizedDia.c, [10, -4]);
});

test('#127 (4) Analytic Line-Arc fillet on 270-deg Pac-Man corner is exact, spike-free, extrudes cleanly, and emits 0 G1 dots', () => {
  // 270° CCW arc of radius 20 centered at (0,0) from angle 45° to 315°:
  // Start at (20*cos(45°), 20*sin(45°)), End at (20*cos(315°), 20*sin(315°)),
  // plus center vertex (0,0) forming a classic Pac-Man mouth.
  const R = 20;
  const s = R * Math.SQRT1_2;
  const pCenter: [number, number] = [0, 0];
  const pTop: [number, number] = [s, s];
  const pBot: [number, number] = [s, -s];
  // 270° CCW sweep = 3*pi/2 -> bulge = tan(3*pi/8) = sqrt(2) + 1 ≈ 2.41421356
  const bulge270 = Math.tan((3 * Math.PI) / 8);

  const pacman: Polygon = {
    kind: 'polygon',
    points: [pCenter, pTop, pBot],
    bulges: [0, bulge270, 0],
    closed: true,
    pending: false,
  };

  // Vertex 1 (pTop) is a 90° sharp corner where straight mouth line (pCenter -> pTop) meets the 270° arc (pTop -> pBot)!
  const handlesBefore = computeVertexCornerHandles(pacman, [0, 1, 2]);
  assert.equal(handlesBefore.length, 3, 'all 3 sharp Pac-Man corners must expose corner handles');

  const filletR = 4;
  const result = applyVertexCornerRadius(pacman, [1], filletR);
  assert.equal(result.ok, true, `expected analytic Line-Arc fillet to succeed, got: ${!result.ok ? result.reason : ''}`);
  if (!result.ok) return;

  const filleted = result.shape;
  assert.equal(filleted.points.length, 4, 'filleting 1 corner replaces 1 vertex with 2 tangent points');
  const pIn = filleted.points[1];
  const pOut = filleted.points[2];
  const filletBulge = filleted.bulges?.[1] ?? 0;
  const remArcBulge = filleted.bulges?.[2] ?? 0;

  // 1. pIn lies strictly on straight segment pCenter -> pTop (y === x, between 0 and s)
  assert.ok(Math.abs(pIn[0] - pIn[1]) < 0.05, `pIn must lie on line y=x, got ${JSON.stringify(pIn)}`);
  assert.ok(pIn[0] > 0 && pIn[0] < s, `pIn must lie strictly inside segment, got ${JSON.stringify(pIn)}`);

  // 2. pOut lies strictly on the circle of radius R=20 centered at (0,0)!
  const distOut = Math.hypot(pOut[0], pOut[1]);
  assert.ok(Math.abs(distOut - R) < 0.05, `pOut must lie strictly on original R=20 arc, got dist=${distOut}`);

  // 3. Remaining arc (pOut -> pBot) still has center ~(0,0) and radius ~20 (no distortion/inversion!)
  const remArc = arcOf(pOut, pBot, remArcBulge);
  assert.ok(remArc, 'remaining 270° arc must remain a valid circular arc');
  assert.ok(Math.abs(remArc.radius - R) < 0.1, `remaining arc radius must stay ~${R}, got ${remArc.radius}`);
  assert.ok(Math.hypot(remArc.center[0], remArc.center[1]) < 0.1, `remaining arc center must stay ~(0,0), got ${JSON.stringify(remArc.center)}`);

  // 4. Fillet arc (pIn -> pOut) has radius ~4 and stays strictly inside radius R=20 (zero outward spike!)
  const filletArc = arcOf(pIn, pOut, filletBulge);
  assert.ok(filletArc, 'fillet arc must be a valid circular arc');
  assert.ok(Math.abs(filletArc.radius - filletR) < 0.1, `fillet radius must be ~${filletR}, got ${filletArc.radius}`);
  const sampled = sampleOutline(filleted.points, filleted.bulges, true);
  assert.ok(sampled.length >= 20, 'filleted Pac-Man sampleOutline must produce dense arc samples');
  const maxDistFromOrigin = Math.max(...sampled.map(([x, y]) => Math.hypot(x, y)));
  assert.ok(maxDistFromOrigin <= R + 0.15, `fillet must NEVER spike outside original R=20 circle, maxDist=${maxDistFromOrigin}`);

  // 5. Tangent junctions (indices 1 & 2) are now G1 smooth -> computeVertexCornerHandles must NOT emit cyan dots on them!
  const handlesAfter = computeVertexCornerHandles(filleted, [0, 1, 2, 3]);
  const handleIndices = handlesAfter.map(h => h.vertexIndex);
  assert.deepEqual(handleIndices, [0, 3], `only remaining sharp corners [0, 3] should get handles, got ${JSON.stringify(handleIndices)}`);

  // 6. Filleted Pac-Man extrudes cleanly via kernel evaluatePart!
  const pacSketch = shapeNode(filleted, {});
  assert.ok(pacSketch, 'shapeNode must produce a valid sketch node for filleted Pac-Man');
  const doc = withNode(
    withNode(emptyDoc(), { ...pacSketch, plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } }),
    { kind: 'extrude', sketch: 0, height: 10 },
  );
  const evaluated = evaluatePart(doc, 1);
  assert.equal(evaluated.error, undefined, `filleted Pac-Man evaluatePart error: ${evaluated.error}`);
  assert.ok(evaluated.bodies.length >= 1, 'filleted Pac-Man must extrude into a valid 3D B-Rep body');
});
