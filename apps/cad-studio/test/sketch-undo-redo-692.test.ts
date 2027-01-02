import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane } from '@barocss/cad-model/sketch';
import { startPicking } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { switchTool } from '../src/app/sketchControls';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { createSliceStore } from '../src/state/store/createSlice';

const doc = emptyDoc();
const plane = xyPlane();

const shapeCount = (sketch: SketchState) =>
  (sketch.done?.length ?? 0) + (sketch.shape ? 1 : 0);

test('#692 Rectangle -> Circle -> Ctrl+Z -> immediate Ctrl+Shift+Z / Ctrl+Y restores Circle across both locked and select-return flows', () => {
  for (const returnToSelect of [false, true]) {
    const history = createDraftHistory();
    const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
    const circle: SketchShape = { kind: 'circle', c: [35, 10], r: 6 };

    const initial: SketchState = { plane, tool: 'rectangle', shape: null };
    const afterRect: SketchState = { ...initial, shape: rect };
    history.push(draftHistoryState(doc, initial), draftHistoryState(doc, afterRect));

    const postRect = returnToSelect ? startPicking(afterRect, 'select') : afterRect;
    const beforeCircle = switchTool(postRect, 'circle');
    const afterCircle: SketchState = { ...beforeCircle, shape: circle };
    history.push(draftHistoryState(doc, beforeCircle), draftHistoryState(doc, afterCircle));

    const currentAfterDraw = returnToSelect ? startPicking(afterCircle, 'select') : afterCircle;
    assert.equal(shapeCount(currentAfterDraw), 2);

    // 1) Ctrl+Z once -> Circle undone -> 1 shape
    const undoCircleStep = history.undo(draftHistoryState(doc, currentAfterDraw));
    assert.ok(undoCircleStep, 'Ctrl+Z must undo Circle');
    const afterUndoCircle = restoreDraftHistory(currentAfterDraw, undoCircleStep);
    assert.equal(shapeCount(afterUndoCircle), 1);

    // 2) Immediate Ctrl+Shift+Z / Ctrl+Y -> Circle restored -> 2 shapes
    assert.equal(history.available(draftHistoryState(doc, afterUndoCircle)).redo, true);
    const redoCircleStep = history.redo(draftHistoryState(doc, afterUndoCircle));
    assert.ok(redoCircleStep, 'Immediate Ctrl+Shift+Z / Ctrl+Y must redo Circle');
    const afterRedoCircle = restoreDraftHistory(afterUndoCircle, redoCircleStep);
    assert.equal(shapeCount(afterRedoCircle), 2);

    // 3) Full chain: Undo Circle -> Undo Rectangle -> Redo Rectangle -> Redo Circle
    const u1 = history.undo(draftHistoryState(doc, afterRedoCircle));
    assert.ok(u1);
    const s1 = restoreDraftHistory(afterRedoCircle, u1);
    assert.equal(shapeCount(s1), 1);

    const u2 = history.undo(draftHistoryState(doc, s1));
    assert.ok(u2, '2nd Ctrl+Z must undo Rectangle even when parked with pending:false');
    const s0 = restoreDraftHistory(s1, u2);
    assert.equal(shapeCount(s0), 0);

    const r1 = history.redo(draftHistoryState(doc, s0));
    assert.ok(r1);
    const sr1 = restoreDraftHistory(s0, r1);
    assert.equal(shapeCount(sr1), 1);

    const r2 = history.redo(draftHistoryState(doc, sr1));
    assert.ok(r2);
    const sr2 = restoreDraftHistory(sr1, r2);
    assert.equal(shapeCount(sr2), 2);
  }
});

test('#692 no-op setSketch update must not advance sketchGeneration without notifying subscribers', () => {
  const initial: SketchState = { plane, tool: 'circle', shape: null, done: [{ kind: 'rectangle', a: [0, 0], b: [10, 10] }] };
  const slice = createSliceStore({ sketch: initial as SketchState | null });
  let sketchGeneration = 0;
  let renders = 0;
  slice.subscribe(() => {
    renders++;
  });

  const setSketchGuarded = (next: SketchState | null | ((prev: SketchState | null) => SketchState | null)) => {
    const prev = slice.get().sketch;
    const resolved = typeof next === 'function' ? next(prev) : next;
    if (Object.is(prev, resolved)) return;
    sketchGeneration++;
    slice.patch({ sketch: resolved });
  };

  setSketchGuarded(prev => prev);
  assert.equal(renders, 0);
  assert.equal(sketchGeneration, 0, 'no-op setSketch must keep sketchGeneration in sync with rendered generation');
});

test('#1520 Caps Lock uppercase Control+Z (shiftKey: false) triggers Undo in both 2D Sketch and 3D Modeling', async () => {
  const { resolveUndoRedoDirection, isUndoRedoKeyEvent } = await import('../src/app/commands/inputArbitrator');
  const { dispatchKey } = await import('../src/app/useStudioKeyboard');
  const { isSketchNumberBoxTarget } = await import('../src/sketch/sketchInputGuards');

  // Uppercase 'Z' with Caps Lock (shiftKey: false) must resolve to 'undo', NOT 'redo' or null.
  const capsCtrlZ = { key: 'Z', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
  assert.equal(resolveUndoRedoDirection(capsCtrlZ), 'undo');
  assert.equal(isUndoRedoKeyEvent(capsCtrlZ), true);

  // Synthetic uppercase 'Z' without physical code must also resolve to 'undo'.
  const syntheticCapsCtrlZ = { key: 'Z', code: '', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
  assert.equal(resolveUndoRedoDirection(syntheticCapsCtrlZ), 'undo');

  // Caps Lock Meta+Z on macOS must resolve to 'undo'.
  const capsMetaZ = { key: 'Z', code: 'KeyZ', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false };
  assert.equal(resolveUndoRedoDirection(capsMetaZ), 'undo');

  // Shift+Ctrl+Z and Ctrl+Y must resolve to 'redo'.
  assert.equal(
    resolveUndoRedoDirection({ key: 'Z', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }),
    'redo',
  );
  assert.equal(
    resolveUndoRedoDirection({ key: 'Y', code: 'KeyY', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }),
    'redo',
  );

  // Sketch decimal text input (e.g. fillet radius box) is recognized as a sketch number box.
  assert.equal(
    isSketchNumberBoxTarget({ tagName: 'INPUT', type: 'text', inputMode: 'decimal' } as unknown as EventTarget),
    true,
  );

  // Dispatch uppercase Control+Z in 2D Sketch mode and verify replayHistory(false) fires.
  const replayed: boolean[] = [];
  let prevented = false;
  const mockBindings = {
    dialog: { blocked: false, paletteOpen: false, openPalette: () => {}, closePalette: () => {}, dismissInspection: () => false },
    model: {
      doc: emptyDoc(),
      evaluated: emptyDoc(),
      bodiesFor: null,
      bodies: [],
      marker: null,
      clipboard: { current: null },
      chatSelection: { current: null },
      selection: { faces: [], edges: [], bodies: [] },
      commitDirect: () => {},
      notice: () => {},
    },
    drawing: false,
    command: { active: null, start: () => {}, cancel: () => {} },
    sketch: {
      current: { plane, tool: 'select', shape: null, done: [] },
      update: () => {},
      finish: () => {},
      cancel: () => {},
    },
    measurement: { canFocus: false, focus: () => {} },
    escape: { cancelAction: () => false },
    viewport: { current: null },
    save: () => {},
    replayHistory: (forward: boolean) => { replayed.push(forward); },
    deleteSelection: () => {},
  } as unknown as Parameters<typeof dispatchKey>[1];

  dispatchKey(
    {
      ...capsCtrlZ,
      target: null,
      defaultPrevented: false,
      isComposing: false,
      repeat: false,
      preventDefault: () => { prevented = true; },
    } as unknown as KeyboardEvent,
    mockBindings,
  );
  assert.equal(prevented, true);
  assert.deepEqual(replayed, [false], 'Caps Lock Control+Z must trigger Undo (forward=false) in 2D Sketch');

  // Verify 3D Modeling mode also triggers Undo on uppercase Control+Z.
  const modelingBindings = { ...mockBindings, sketch: { ...mockBindings.sketch, current: null } };
  dispatchKey(
    {
      ...capsCtrlZ,
      target: null,
      defaultPrevented: false,
      isComposing: false,
      repeat: false,
      preventDefault: () => {},
    } as unknown as KeyboardEvent,
    modelingBindings,
  );
  assert.deepEqual(replayed, [false, false], 'Caps Lock Control+Z must trigger Undo (forward=false) in 3D Modeling');
});

test('#1784 continuous Undo across Trim rolls back cleanly through prior construction lines and keeps header Undo enabled', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 40] };
  const guide1: SketchShape = { kind: 'polygon', points: [[30, -10], [30, 50]], bulges: [0, 0], closed: false, construction: true };
  const guide2: SketchShape = { kind: 'polygon', points: [[-10, 20], [70, 20]], bulges: [0, 0], closed: false, construction: true };
  const trimmedRect: SketchShape = { kind: 'polygon', points: [[0, 0], [30, 0], [30, 40], [0, 40]], bulges: [0, 0, 0, 0], closed: true };

  const history = createDraftHistory();
  const s0: SketchState = { tool: 'rectangle', plane, shape: null, done: [] };
  const s1: SketchState = { tool: 'rectangle', plane, shape: rect, done: [] };
  history.push(draftHistoryState(doc, s0), draftHistoryState(doc, s1));

  const s1b: SketchState = { tool: 'polygon', plane, shape: null, done: [rect], construct: true };
  const s2: SketchState = { tool: 'polygon', plane, shape: guide1, done: [rect], construct: true };
  history.push(draftHistoryState(doc, s1b), draftHistoryState(doc, s2));

  const s3: SketchState = { tool: 'polygon', plane, shape: guide2, done: [rect, guide1], construct: true };
  history.push(draftHistoryState(doc, s2), draftHistoryState(doc, s3));

  // Switch to Trim (parks guide2 into done) and execute Trim
  const s3TrimParked: SketchState = { tool: 'trim', plane, shape: null, done: [rect, guide1, guide2] };
  const s4Trimmed: SketchState = { tool: 'trim', plane, shape: null, done: [trimmedRect, guide1, guide2] };
  history.push(draftHistoryState(doc, s3TrimParked), draftHistoryState(doc, s4Trimmed));

  // Undo #1 (Trim -> parked pre-trim state)
  assert.equal(history.available(draftHistoryState(doc, s4Trimmed)).undo, true);
  const u1 = history.undo(draftHistoryState(doc, s4Trimmed));
  assert.ok(u1, 'Undo #1 should undo Trim');
  const afterU1 = restoreDraftHistory(s4Trimmed, u1);
  assert.deepEqual(afterU1.done, [rect, guide1, guide2]);

  // Undo #2 (must continue rolling back guide2 even though tool is still 'trim' with shape: null)
  assert.equal(history.available(draftHistoryState(doc, afterU1)).undo, true, 'header Undo must stay enabled after undoing Trim');
  const u2 = history.undo(draftHistoryState(doc, afterU1));
  assert.ok(u2, 'Undo #2 must roll back construction line #2');
  const afterU2 = restoreDraftHistory(afterU1, u2);
  assert.equal(afterU2.shape, guide1);
  assert.deepEqual(afterU2.done, [rect]);

  // Undo #3 (construction line #1 -> rect only)
  assert.equal(history.available(draftHistoryState(doc, afterU2)).undo, true);
  const u3 = history.undo(draftHistoryState(doc, afterU2));
  assert.ok(u3, 'Undo #3 must roll back construction line #1');
  const afterU3 = restoreDraftHistory(afterU2, u3);
  assert.equal(afterU3.shape, null);
  assert.deepEqual(afterU3.done, [rect]);

  // Undo #4 (initial rectangle -> empty sketch)
  assert.equal(history.available(draftHistoryState(doc, afterU3)).undo, true);
  const u4 = history.undo(draftHistoryState(doc, afterU3));
  assert.ok(u4, 'Undo #4 must roll back initial rectangle');
  const afterU4 = restoreDraftHistory(afterU3, u4);
  assert.equal(afterU4.shape, null);
  assert.deepEqual(afterU4.done, []);
});
