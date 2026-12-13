import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  applyFloatingConstraintToSketch,
  createEmptyCanvasVectorNetwork,
  getPenRubberBandPreview,
  importSketchToVectorNetwork,
  isVertexDoubleTap,
  penEndChain,
  penPlaceVertexWithSymmetry,
  resolveCmdSegmentGesture,
  splitVectorNetworkSegmentAtT,
  toggleSelectionId,
  toggleVertexSmoothSharp,
} from '../src/sketch/canvasVectorNetwork';
import {
  createDraftHistory,
  draftHistoryState,
  restoreDraftHistory,
} from '../src/sketch/draftHistory';
import {
  applyShapesToSketch,
  deleteSelectedShapes,
  rotateSelectedShapes,
  scaleSelectedShapes,
  translateSelectedShapes,
  computeShapeBounds,
} from '../src/sketch/sketch2dTransform';
import {
  collectSketchRegions,
  flattenSketchBooleanGroup,
} from '../src/sketch/vectorNetworkSketch';

const BASE_SKETCH: SketchState = {
  plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
  tool: 'select',
  shape: null,
  done: [],
  picked: [],
  editDim: null,
};

test('#113 [4.3] vertex double-tap detector reliably triggers Sharp <-> Smooth toggle despite pointer capture', () => {
  const first = { vertexId: 'v1', timeMs: 1000, clientX: 250, clientY: 180 };
  assert.equal(isVertexDoubleTap(null, first), false);
  // Second tap within 350ms and 6px on same vertex -> double tap!
  assert.equal(isVertexDoubleTap(first, { vertexId: 'v1', timeMs: 1210, clientX: 253, clientY: 182 }), true);
  // Too slow (> 350ms) -> false
  assert.equal(isVertexDoubleTap(first, { vertexId: 'v1', timeMs: 1450, clientX: 250, clientY: 180 }), false);
  // Moved too far (> 6px) -> false
  assert.equal(isVertexDoubleTap(first, { vertexId: 'v1', timeMs: 1120, clientX: 262, clientY: 180 }), false);
  // Different vertex -> false
  assert.equal(isVertexDoubleTap(first, { vertexId: 'v2', timeMs: 1120, clientX: 250, clientY: 180 }), false);

  // Sharp rectangle vertex -> Smooth Bézier -> back to Sharp Cusp
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const net = importSketchToVectorNetwork({ ...BASE_SKETCH, shape: rect });
  const v0 = net.vertices[0];
  const smooth = toggleVertexSmoothSharp(net, v0.id);
  assert.equal(smooth.mode, 'smooth');
  assert.ok(smooth.next.segments.some(s => s.kind === 'cubic-bezier'), 'Sharp -> Smooth must convert incident segments to cubic-bezier');
  const sharp = toggleVertexSmoothSharp(smooth.next, v0.id);
  assert.equal(sharp.mode, 'sharp');
  const sharpVert = sharp.next.vertices.find(v => v.id === v0.id)!;
  assert.equal(sharpVert.tangentSymmetry, 'independent');
  for (const seg of sharp.next.segments) {
    if (seg.kind !== 'cubic-bezier') continue;
    if (seg.startVertexId === v0.id) {
      assert.deepEqual(seg.tangentStart, [0, 0], 'Smooth -> Sharp must zero outgoing tangent at toggled vertex');
    }
    if (seg.endVertexId === v0.id) {
      assert.deepEqual(seg.tangentEnd, [0, 0], 'Smooth -> Sharp must zero incoming tangent at toggled vertex');
    }
  }
});

test('#113 [4.4] Cmd+Drag (>= 4px) bends segment while Cmd+Click (< 4px) splits segment', () => {
  assert.equal(resolveCmdSegmentGesture([100, 100], [102, 101], 4), 'split');
  assert.equal(resolveCmdSegmentGesture([100, 100], [105, 100], 4), 'bend');
  assert.equal(resolveCmdSegmentGesture([100, 100], [100, 104], 4), 'bend');

  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const net = importSketchToVectorNetwork({ ...BASE_SKETCH, shape: rect });
  const seg0 = net.segments[0];

  // Cmd+Drag -> Bend converts straight segment to circular arc
  const bent = applyCanvasDirectBend(net, seg0.id, [20, -10], { altKey: false });
  assert.equal(bent.ok, true);
  if (bent.ok) {
    assert.equal(bent.feedback.kind, 'arc');
  }

  // Cmd+Click -> Split inserts vertex cleanly at t = 0.5
  const split = splitVectorNetworkSegmentAtT(net, seg0.id, 0.5);
  assert.equal(split.ok, true);
  if (split.ok) {
    assert.equal(split.next.vertices.length, net.vertices.length + 1);
  }
});

test('#113 [5.3] Flatten filters < 0.05 mm² zero-area slivers and supports clean Undo', () => {
  const doc = { nodes: [], parameters: {} } as unknown as StudioDoc;
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const circle: SketchShape = { kind: 'circle', c: [38, 15], r: 15 };
  const before: SketchState = { ...BASE_SKETCH, done: [rect], shape: circle };

  const flat = flattenSketchBooleanGroup(before, {
    id: 'test-union',
    op: 'union',
    sourceIndices: [0, 1],
    active: true,
  });
  assert.equal(flat.ok, true);
  if (!flat.ok) return;

  const afterShapes = [...(flat.next.done ?? []), ...(flat.next.shape ? [flat.next.shape] : [])];
  const regions = collectSketchRegions(afterShapes);
  assert.ok(regions.length >= 1, 'Flattened union must produce at least 1 valid region');
  for (const r of regions) {
    assert.ok(r.area >= 0.05, `Expected zero < 0.05 mm² slivers, got ${r.area} mm²`);
  }

  // Verify Undo cleanly restores the pre-flatten 2 shapes
  const history = createDraftHistory();
  history.push(draftHistoryState(doc, before), draftHistoryState(doc, flat.next));
  const undoneStep = history.undo(draftHistoryState(doc, flat.next));
  assert.ok(undoneStep !== null);
  const restored = restoreDraftHistory(flat.next, undoneStep);
  assert.equal(restored.shape, circle);
  assert.equal(restored.done?.length, 1);
});

test('#113 [7.1] Multi-step 2D Sketch 5-Step Undo -> 5-Step Redo preserves full redo stack (zero 1-step truncation)', () => {
  const doc = { nodes: [], parameters: {} } as unknown as StudioDoc;
  const history = createDraftHistory();

  // Step 0: empty sketch (note: done starts as undefined, matching fresh sketch!)
  const s0: SketchState = { ...BASE_SKETCH, tool: 'rectangle', shape: null, done: undefined };

  // Step 1: Draw rectangle (done stays undefined)
  const rect1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const s1: SketchState = { ...s0, shape: rect1 };
  history.push(draftHistoryState(doc, s0), draftHistoryState(doc, s1));

  // Step 2: Switch to Select & Move (applyShapesToSketch produces done: [] — brand new empty array!)
  const s1Select: SketchState = { ...s1, tool: 'select', done: [] };
  const movedShapes = translateSelectedShapes([rect1], [0], 15, 10);
  const s2 = applyShapesToSketch(s1Select, movedShapes, 0);
  history.push(draftHistoryState(doc, s1Select), draftHistoryState(doc, s2));

  // Step 3: Resize
  const box2 = computeShapeBounds(s2.shape!)!;
  const scaledShapes = scaleSelectedShapes([s2.shape!], [0], box2, {
    ...box2,
    maxX: box2.maxX + 20,
    width: box2.width + 20,
    cx: box2.cx + 10,
  });
  const s3 = applyShapesToSketch(s2, scaledShapes, 0);
  history.push(draftHistoryState(doc, s2), draftHistoryState(doc, s3));

  // Step 4: Rotate 30 deg
  const box3 = computeShapeBounds(s3.shape!)!;
  const rotatedShapes = rotateSelectedShapes([s3.shape!], [0], [box3.cx, box3.cy], 30);
  const s4 = applyShapesToSketch(s3, rotatedShapes, 0);
  history.push(draftHistoryState(doc, s3), draftHistoryState(doc, s4));

  // Step 5: Delete
  const deletedShapes = deleteSelectedShapes([s4.shape!], [0]);
  const s5 = applyShapesToSketch(s4, deletedShapes);
  history.push(draftHistoryState(doc, s4), draftHistoryState(doc, s5));

  // Undo ALL 5 steps
  let cur = s5;
  for (let i = 5; i >= 1; i--) {
    const avail = history.available(draftHistoryState(doc, cur));
    assert.equal(avail.undo, true, `Undo should be available at step ${i}`);
    const step = history.undo(draftHistoryState(doc, cur));
    assert.ok(step !== null, `Undo #${6 - i} must succeed`);
    cur = restoreDraftHistory(cur, step);
  }
  assert.equal(cur.shape, null, 'After 5 undos, sketch should return to empty state');

  // Redo ALL 5 steps — MUST NOT truncate after step 1!
  for (let i = 1; i <= 5; i++) {
    const avail = history.available(draftHistoryState(doc, cur));
    assert.equal(avail.redo, true, `Redo must stay available at redo step ${i}/5`);
    const step = history.redo(draftHistoryState(doc, cur));
    assert.ok(step !== null, `Redo #${i} must succeed`);
    cur = restoreDraftHistory(cur, step);
  }
  assert.equal(cur.shape, null, 'After 5 redos, sketch should reach final deleted state');
  assert.equal(history.available(draftHistoryState(doc, cur)).redo, false);
});

test('#113 [7.4] Sym Y Pen Escape clears both primary and mirrored active vertices & rubberband preview', () => {
  let net = createEmptyCanvasVectorNetwork('pen');
  const p1 = penPlaceVertexWithSymmetry(net, [20, 10], 'y', null, {}, 2.0);
  net = p1.next;
  assert.ok(net.activeVertexId !== null);
  assert.ok(net.mirroredActiveVertexId != null);
  assert.ok(getPenRubberBandPreview(net, [35, 25], 2.0) !== null);

  const ended = penEndChain(net);
  assert.equal(ended.activeVertexId, null);
  assert.equal(ended.mirroredActiveVertexId, null);
  assert.equal(ended.pendingOutHandle, null);
  assert.equal(getPenRubberBandPreview(ended, [35, 25], 2.0), null);
});

test('#113 [6.2 + 2.9 + 8.2] Shift+Click multi-select, functional Floating Constraint Pill, Text focus & Armed Escape contracts', () => {
  // Shift+Click additive selection toggle
  let sel = toggleSelectionId([], 's1', false);
  assert.deepEqual(sel, ['s1']);
  sel = toggleSelectionId(sel, 's2', true);
  assert.deepEqual(sel, ['s1', 's2']);
  sel = toggleSelectionId(sel, 's1', true);
  assert.deepEqual(sel, ['s2']);

  // Functional Floating Constraint Pill mutates real polygon geometry & constraints
  const tiltedQuad: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [30, 4], [30, 24], [0, 20]],
    closed: true,
  };
  const sk: SketchState = {
    ...BASE_SKETCH,
    shape: tiltedQuad,
    picked: [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 2 }],
  };
  const horiz = applyFloatingConstraintToSketch(sk, 'horizontal');
  assert.equal(horiz.ok, true);
  if (horiz.ok) {
    const poly = horiz.next.shape as Polygon;
    assert.equal(poly.points[0][1], poly.points[1][1], 'Horizontal constraint must level edge 0 endpoints');
    assert.ok(poly.hv?.h.includes(0));
  }
  const eq = applyFloatingConstraintToSketch(sk, 'equal');
  assert.equal(eq.ok, true);
  if (eq.ok) {
    const poly = eq.next.shape as Polygon;
    assert.ok(poly.lengths?.[0] !== undefined && poly.lengths?.[2] !== undefined);
  }

  // Structural contracts for pill clearance (bottom >= 94px inside 14px dock = 108px > 96px Views bar), Text focus, Armed Escape
  const root = process.cwd();
  const css = fs.readFileSync(path.join(root, 'src/ui/workspace-ia.css'), 'utf8');
  assert.match(css, /\.sketch-floating-constraint-pill[\s\S]*bottom:\s*112px/);

  const vnOverlay = fs.readFileSync(path.join(root, 'src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(vnOverlay, /input\[aria-label="Sketch text"\]/);

  const kb = fs.readFileSync(path.join(root, 'src/app/useStudioKeyboard.ts'), 'utf8');
  assert.match(kb, /escape\.cancelArmedCommand\?\.\(\)/);
});
