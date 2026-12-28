import test from 'node:test';
import assert from 'node:assert/strict';
import { rectanglePart } from '@barocss/cad-model/doc';
import { xyPlane } from '@barocss/cad-model/sketch';
import type { SketchState, SketchShape } from '@barocss/cad-model/sketch';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { activateDraftOutline, sketchCutInputs, switchTool } from '../src/app/sketchControls';
import { mergeExportedNetworkIntoCanonicalOrder, penPlaceVertexWithSymmetry, unifySketchVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import { applyShapesToSketch, getSketchShapes } from '../src/sketch/sketch2dTransform';
import { withSketchDerivedOps } from '../src/sketch/vectorNetworkSketch';
import { shouldConfirmSketchExit } from '../src/sketch/sketchInputGuards';
import { canAutoSnapSketchFacePlane } from '../src/sketch/sketchLaunch';
const doc = rectanglePart(30, 20, 3), plane = xyPlane();
const main: SketchShape = { kind: 'polygon', closed: true, points: [[0, 0], [30, 0], [30, 20], [0, 20]], ids: ['e0', 'e1', 'e2', 'e3'], hv: { h: [0, 2], v: [1, 3] } };
const second = (closed: boolean): SketchShape => ({ kind: 'polygon', closed, points: closed ? [[45, 10], [60, 10], [60, 30], [45, 30]] : [[45, 10], [60, 10], [60, 30], [45, 30], [45, 15]], ids: closed ? ['e4', 'e5', 'e6', 'e7'] : ['e4', 'e5', 'e6', 'e7', 'e8'] });
const draft = (other: SketchShape): SketchState => ({ tool: 'extend', shape: null, done: [main, other], plane, editNode: 0, mainIds: main.ids });
const geometry = (state: SketchState) => sketchCutInputs(state).shapes;
function replay(history: ReturnType<typeof createDraftHistory>, state: SketchState, forward = false) {
  const step = forward ? history.redo(draftHistoryState(doc, state)) : history.undo(draftHistoryState(doc, state)); assert.ok(step);
  return restoreDraftHistory(state, step);
}
test('Extend close then Select keeps Undo/Redo for the same second outline and document/workplane', () => {
  const before = draft(second(false)), after = draft(second(true)), history = createDraftHistory(), saved = JSON.stringify(doc);
  history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
  const selecting = switchTool(after, 'select');
  assert.deepEqual(history.available(draftHistoryState(doc, selecting)), { undo: true, redo: false });
  const undone = replay(history, selecting), redone = replay(history, undone, true);
  assert.deepEqual(geometry(undone), geometry(before)); assert.deepEqual(geometry(redone), geometry(after));
  assert.equal(undone.plane, plane); assert.equal(redone.tool, 'select'); assert.equal(JSON.stringify(doc), saved);
});
test('active outline changes preserve two Trim/Extend steps and Offset-added geometry', () => {
  const guide = (x: number): SketchShape => ({ kind: 'polygon', construction: true, closed: false, points: [[40, 5], [x, 5]], ids: ['guide'] });
  const closed = second(true), states = [60, 55, 65].map(x => ({ ...draft(closed), done: [main, closed, guide(x)] }));
  for (const index of [0, 1]) {
    const history = createDraftHistory();
    history.push(draftHistoryState(doc, states[0]), draftHistoryState(doc, states[1])); history.push(draftHistoryState(doc, states[1]), draftHistoryState(doc, states[2]));
    let selected = activateDraftOutline(switchTool(states[2], 'select'), index)!;
    selected = replay(history, selected); assert.deepEqual(geometry(selected), geometry(states[1]));
    selected = replay(history, selected); assert.deepEqual(geometry(selected), geometry(states[0]));
    selected = replay(history, selected, true); selected = replay(history, selected, true); assert.deepEqual(geometry(selected), geometry(states[2]));
  }
  const before = switchTool(draft(closed), 'select'), hole: SketchShape = { kind: 'rectangle', a: [47, 12], b: [58, 28], ids: ['h0', 'h1', 'h2', 'h3'] };
  const after = { ...before, done: [...before.done!, hole] }, history = createDraftHistory();
  history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
  const selecting = activateDraftOutline(after, 0)!;
  const undone = replay(history, selecting); assert.deepEqual(geometry(undone), geometry(before));
  assert.deepEqual(geometry(replay(history, undone, true)), geometry(after));
});
test('selection equivalence rejects reordered or edited geometry and every changed owner boundary', () => {
  const before = draft(second(false)), after = draft(second(true)), selected = switchTool(after, 'select');
  const wrong: SketchState[] = [{ ...selected, plane: xyPlane() }, { ...selected, editNode: 1 }, { ...selected, mainIds: [...main.ids!] },
    { ...selected, shape: { ...selected.shape!, ids: ['different'] } },
    { ...selected, shape: { ...selected.shape!, construction: true } },
    { ...selected, done: [{ ...main, ids: ['new'] }] },
    { ...selected, shape: { ...second(true), points: [[45, 10], [61, 10], [60, 30], [45, 30]] } as SketchShape },
    { ...selected, shape: { ...selected.shape!, rules: [{ kind: 'fix', point: 0, at: [45, 10] }] } as SketchShape }];
  for (const state of wrong) {
    const history = createDraftHistory(); history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
    assert.equal(history.available(draftHistoryState(doc, state)).undo, false);
  }
  const history = createDraftHistory(); history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
  assert.equal(history.available(draftHistoryState({ ...doc }, selected)).undo, false);
});


test('repartition never reorders independent authored outlines or accepts a cloned nested geometry owner', () => {
  const other: SketchShape = { kind: 'polygon', construction: true, closed: false, points: [[70, 0], [80, 0]], ids: ['guide'] };
  const before = draft(second(false)), closed = second(true), after = { ...draft(closed), done: [main, closed, other] };
  const selected = activateDraftOutline({ ...after, tool: 'select' }, 1)!;
  const history = createDraftHistory(); history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
  assert.equal(history.available(draftHistoryState(doc, selected)).undo, true);
  assert.equal(history.available(draftHistoryState(doc, { ...selected, activeOutlineIndex: 2 })).undo, false);
  assert.ok(selected.shape?.kind === 'polygon');
  assert.equal(history.available(draftHistoryState(doc, { ...selected, shape: { ...selected.shape, points: selected.shape.points.map(point => [...point]) } })).undo, false);
});

test('#1337: sequential Line -> Rect -> Circle -> Arc -> Slot -> Pen Bezier preserves 2nd Undo (Slot) and 1st Redo (Curve)', () => {
  const line: SketchShape = { kind: 'polygon', closed: false, pending: false, points: [[-30, 0], [-10, 0]], bulges: [0, 0] };
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 15] };
  const circle: SketchShape = { kind: 'circle', c: [35, 10], r: 8 };
  const arc: SketchShape = { kind: 'polygon', closed: false, pending: false, points: [[50, 0], [65, 10]], bulges: [0.35, 0] };
  const slot: SketchShape = { kind: 'slot', a: [0, 25], b: [20, 25], r: 5 };

  const beforeSlot: SketchState = { tool: 'slot', shape: null, done: [line, rect, circle, arc], plane };
  const afterSlot: SketchState = { tool: 'slot', shape: slot, done: [line, rect, circle, arc], plane };
  const history = createDraftHistory();
  history.push(draftHistoryState(doc, beforeSlot), draftHistoryState(doc, afterSlot));

  // Pen tool builds vector network from [line, rect, circle, arc, slot], places 2 vertices (Curve 1),
  // and merges back into canonical order without cloning unchanged Line / Arc references.
  const prevShapes = getSketchShapes(afterSlot);
  const net0 = unifySketchVectorNetwork(afterSlot).network;
  const placed1 = penPlaceVertexWithSymmetry(net0, [-20, 35], 'off');
  const mergedAfterPt1 = mergeExportedNetworkIntoCanonicalOrder(prevShapes, placed1.next);
  assert.equal(mergedAfterPt1.length, prevShapes.length);
  assert.equal(mergedAfterPt1[0], line, 'unchanged Line must keep exact reference identity');
  assert.equal(mergedAfterPt1[3], arc, 'unchanged Arc must keep exact reference identity');

  const placed2 = penPlaceVertexWithSymmetry(placed1.next, [-5, 45], 'off');
  const mergedAfterPt2 = mergeExportedNetworkIntoCanonicalOrder(prevShapes, placed2.next);
  assert.equal(mergedAfterPt2.length, 6);
  assert.equal(mergedAfterPt2[0], line);
  assert.equal(mergedAfterPt2[3], arc);
  const afterCurve = applyShapesToSketch(afterSlot, mergedAfterPt2, 5, { preserveRegions: true });
  history.push(draftHistoryState(doc, afterSlot), draftHistoryState(doc, afterCurve));

  // 1st Undo removes Curve 1 (6 -> 5)
  const afterUndo1 = replay(history, afterCurve, false);
  assert.equal(getSketchShapes(afterUndo1).length, 5);

  // 2nd Undo removes Slot 1 (5 -> 4) without clearing history
  assert.equal(history.available(draftHistoryState(doc, afterUndo1)).undo, true);
  const afterUndo2 = replay(history, afterUndo1, false);
  assert.equal(getSketchShapes(afterUndo2).length, 4);

  // 1st Redo restores Slot 1 (4 -> 5) and 2nd Redo restores Curve 1 (5 -> 6)
  const afterRedo1 = replay(history, afterUndo2, true);
  assert.equal(getSketchShapes(afterRedo1).length, 5);
  const afterRedo2 = replay(history, afterRedo1, true);
  assert.equal(getSketchShapes(afterRedo2).length, 6);
});

test('#1671: draftHistory compares derivedOps, shouldConfirmSketchExit checks done[], and canAutoSnapSketchFacePlane rejects NaN', () => {
  const before = draft(second(true));
  const after = withSketchDerivedOps(before, [
    { kind: 'offset', id: 'op-1', sourceShapeIndex: 0, distanceMm: 2, resultShapeIndices: [1] } as unknown as Parameters<typeof withSketchDerivedOps>[1][number],
  ]);
  const history = createDraftHistory();
  history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));
  assert.equal(history.available(draftHistoryState(doc, after)).undo, true);

  assert.equal(
    shouldConfirmSketchExit({
      plane: xyPlane(),
      anchor: { kind: 'xy', offset: 0 },
      tool: 'select',
      shape: null,
      done: [{ kind: 'rectangle', a: [0, 0], b: [10, 10] }],
      base: null,
    }),
    true,
  );

  assert.equal(
    canAutoSnapSketchFacePlane({
      plane: xyPlane(),
      anchor: { kind: 'xy', offset: Number.NaN },
      tool: 'select',
      shape: null,
      done: [],
      base: null,
    }),
    false,
  );
  assert.equal(
    canAutoSnapSketchFacePlane({
      plane: { ...xyPlane(), normal: [Number.NaN, 0, 1] },
      anchor: { kind: 'xy', offset: 0 },
      tool: 'select',
      shape: null,
      done: [],
      base: null,
    }),
    false,
  );
});
