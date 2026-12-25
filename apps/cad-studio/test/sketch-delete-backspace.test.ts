import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addLinearPattern,
  commitDimension,
  constraintEntries,
  isSettled,
  rectangleOutline,
  type Polygon,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { emptyDoc } from '@barocss/cad-model/doc';
import {
  canDeleteSketchSelection,
  collectSketchBoxPicks,
  deleteSketchSelection,
  pickOpenPolygon,
} from '../src/sketch/deleteSketchSelection';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';

const XY_PLANE: SketchState['plane'] = {
  origin: [0, 0, 0],
  u: [1, 0, 0],
  v: [0, 1, 0],
  n: [0, 0, 1],
};

function makeRectPolygon(w = 40, h = 20): Polygon {
  const poly = rectangleOutline({ kind: 'rectangle', a: [0, 0], b: [w, h] });
  assert.ok(poly && isSettled(poly));
  return poly;
}

function makeSketch(patch: Partial<SketchState>): SketchState {
  return {
    plane: XY_PLANE,
    tool: 'select',
    shape: null,
    done: [],
    picked: [],
    editDim: null,
    ...patch,
  };
}

describe('deleteSketchSelection — entities, constraints, dimensions & undo/redo', () => {
  it('deletes a single selected rectangle edge into a clean 3-edge open polyline without dangling constraints', () => {
    const rect = makeRectPolygon(40, 20);
    const withLen = commitDimension(rect, 'len0', 40);
    assert.equal(withLen.ok, true);
    const sketch = makeSketch({
      shape: withLen.shape,
      picked: [{ kind: 'edge', i: 0 }],
    });

    const result = deleteSketchSelection(sketch);
    assert.equal(result.changed, true);
    assert.deepEqual(result.next.picked, []);
    assert.equal(result.next.shape?.kind, 'polygon');
    if (result.next.shape?.kind === 'polygon') {
      assert.equal(result.next.shape.closed, false);
      assert.equal(result.next.shape.points.length, 4); // 3 surviving edges -> 4 points
      assert.equal(result.next.shape.lengths, undefined);
      assert.equal(result.next.shape.hv, undefined);
      assert.equal(result.next.shape.fromRectangle, undefined);
    }
  });

  it('splits a rectangle into two open segments when two opposite edges are selected and deleted', () => {
    const sketch = makeSketch({
      shape: makeRectPolygon(40, 20),
      picked: [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 2 }],
    });

    const result = deleteSketchSelection(sketch);
    assert.equal(result.changed, true);
    assert.equal(result.next.shape?.kind, 'polygon');
    assert.equal(result.next.done?.length, 1);
    assert.equal(result.next.done?.[0].kind, 'polygon');
  });

  it('deletes the entire rectangle when all 4 edges are selected and restores it cleanly via Sketch Undo', () => {
    const doc = emptyDoc();
    const history = createDraftHistory();
    const before = makeSketch({
      shape: makeRectPolygon(40, 20),
      picked: [
        { kind: 'edge', i: 0 },
        { kind: 'edge', i: 1 },
        { kind: 'edge', i: 2 },
        { kind: 'edge', i: 3 },
      ],
    });

    const deleted = deleteSketchSelection(before);
    assert.equal(deleted.changed, true);
    assert.equal(deleted.next.shape, null);
    assert.deepEqual(deleted.next.picked, []);

    history.push(draftHistoryState(doc, before), draftHistoryState(doc, deleted.next));
    const undoneStep = history.undo(draftHistoryState(doc, deleted.next));
    assert.ok(undoneStep);
    const restored = restoreDraftHistory(deleted.next, undoneStep);
    assert.equal(restored.shape?.kind, 'polygon');
    if (restored.shape?.kind === 'polygon') {
      assert.equal(restored.shape.closed, true);
      assert.equal(restored.shape.points.length, 4);
    }

    const redoneStep = history.redo(draftHistoryState(doc, restored));
    assert.ok(redoneStep);
    const redone = restoreDraftHistory(restored, redoneStep);
    assert.equal(redone.shape, null);
  });

  it('deletes picked attached circles and removes dangling circle rules/patterns', () => {
    const rect: Polygon = {
      ...makeRectPolygon(60, 40),
      circles: [
        { c: [15, 20], r: 4 },
        { c: [45, 20], r: 4 },
      ],
      rules: [{ kind: 'ccdist', a: 0, b: 1, value: 30 }],
    };
    const sketch = makeSketch({
      shape: rect,
      picked: [{ kind: 'circle', i: 0 }],
    });

    const result = deleteSketchSelection(sketch);
    assert.equal(result.changed, true);
    assert.equal(result.next.shape?.kind, 'polygon');
    if (result.next.shape?.kind === 'polygon') {
      assert.equal(result.next.shape.circles?.length, 1);
      assert.deepEqual(result.next.shape.circles?.[0].c, [45, 20]);
      assert.equal(result.next.shape.rules, undefined);
    }
  });

  it('deletes picked standalone circles in done and picked linear pattern copies', () => {
    const baseRect: Polygon = {
      ...makeRectPolygon(80, 40),
      circles: [{ c: [15, 20], r: 3 }],
    };
    const patterned = addLinearPattern(baseRect, {
      seedCircle: 0,
      axis: 'x',
      sign: 1,
      spacing: 15,
      count: 3,
    });
    assert.equal(patterned.ok, true);
    const sketch = makeSketch({
      shape: patterned.shape,
      done: [{ kind: 'circle', c: [100, 10], r: 5 }],
      picked: [
        { kind: 'pattern-circle', pattern: patterned.patternId, i: 1 },
        { kind: 'circle', i: 0, done: true },
      ],
    });

    const result = deleteSketchSelection(sketch);
    assert.equal(result.changed, true);
    assert.equal(result.next.done?.length, 0);
    if (result.next.shape?.kind === 'polygon') {
      assert.equal(result.next.shape.patterns?.length ?? 0, 0);
    }
  });

  it('deletes an inspected constraint or active driving dimension without deleting geometry', () => {
    const rect = makeRectPolygon(40, 20);
    const withLen = commitDimension(rect, 'len0', 40);
    assert.equal(withLen.ok, true);

    const lenConstraint = constraintEntries(withLen.shape).find(e => e.label === 'Length' && e.removable);
    assert.ok(lenConstraint);

    const byConstraint = deleteSketchSelection(
      makeSketch({ shape: withLen.shape }),
      { inspectedConstraintId: lenConstraint.id },
    );
    assert.equal(byConstraint.changed, true);
    assert.equal(byConstraint.next.shape?.kind, 'polygon');
    if (byConstraint.next.shape?.kind === 'polygon') {
      assert.equal(byConstraint.next.shape.lengths?.[0], undefined);
    }

    const byDim = deleteSketchSelection(
      makeSketch({ shape: withLen.shape, editDim: 'len0' }),
    );
    assert.equal(byDim.changed, true);
    if (byDim.next.shape?.kind === 'polygon') {
      assert.equal(byDim.next.shape.lengths?.[0], undefined);
    }
  });

  it('deletes active non-settled shapes (rectangle, circle, slot, open line) and ignores empty selection on settled outline in Select mode', () => {
    const rawRect = makeSketch({
      tool: 'rectangle',
      shape: { kind: 'rectangle', a: [0, 0], b: [30, 15] },
    });
    assert.equal(canDeleteSketchSelection(rawRect), true);
    assert.equal(deleteSketchSelection(rawRect).next.shape, null);

    const circle = makeSketch({
      tool: 'select',
      shape: { kind: 'circle', c: [10, 10], r: 8 },
    });
    assert.equal(deleteSketchSelection(circle).next.shape, null);

    const openLine = makeSketch({
      tool: 'select',
      shape: { kind: 'polygon', points: [[0, 0], [20, 0]], closed: false, pending: false },
      picked: [{ kind: 'point', i: 0 }],
    });
    assert.equal(deleteSketchSelection(openLine).next.shape, null);

    const idleSelect = makeSketch({
      tool: 'select',
      shape: makeRectPolygon(40, 20),
      picked: [],
    });
    assert.equal(canDeleteSketchSelection(idleSelect), false);
    assert.equal(deleteSketchSelection(idleSelect).changed, false);
  });
});

describe('collectSketchBoxPicks & pickOpenPolygon', () => {
  it('supports window (left→right) and crossing (right→left) marquee selection in Sketch Select mode', () => {
    const rect = makeRectPolygon(40, 20);
    const sketch = makeSketch({ shape: rect });
    const identityProject = (u: number, v: number) => [u, v] as const;

    // Window box enclosing only bottom edge (0,0)-(40,0)
    const windowPicks = collectSketchBoxPicks(sketch, rect, identityProject, {
      left: -5,
      right: 45,
      top: -5,
      bottom: 5,
    }, false);
    assert.deepEqual(windowPicks, [{ kind: 'edge', i: 0 }]);

    // Crossing box touching bottom edge & both vertical edges
    const crossingPicks = collectSketchBoxPicks(sketch, rect, identityProject, {
      left: -5,
      right: 45,
      top: -5,
      bottom: 5,
    }, true);
    assert.deepEqual(crossingPicks.map(p => p.i).sort(), [0, 1, 3]);

    // Full marquee box around entire rectangle selects all 4 edges -> Delete removes whole rectangle
    const allPicks = collectSketchBoxPicks(sketch, rect, identityProject, {
      left: -10,
      right: 50,
      top: -10,
      bottom: 30,
    }, false);
    assert.equal(allPicks.length, 4);
    const deleted = deleteSketchSelection({ ...sketch, picked: allPicks });
    assert.equal(deleted.changed, true);
    assert.equal(deleted.next.shape, null);
  });

  it('picks open polyline vertices and edges accurately', () => {
    const line: Polygon = { kind: 'polygon', points: [[0, 0], [40, 0], [40, 20]], closed: false, pending: false };
    const project = (u: number, v: number) => [u, v] as const;
    assert.deepEqual(pickOpenPolygon(line, project, 0, 1), { kind: 'point', i: 0 });
    assert.deepEqual(pickOpenPolygon(line, project, 20, 2), { kind: 'edge', i: 0 });
    assert.deepEqual(pickOpenPolygon(line, project, 41, 10), { kind: 'edge', i: 1 });
    assert.equal(pickOpenPolygon(line, project, 100, 100), null);
  });

  it('#1653 preserves and remaps Polygon.beziers when deleting edges from a cubic Bézier polygon', () => {
    const bezClosedPoly: Polygon = {
      kind: 'polygon',
      points: [[0, 0], [10, 0], [10, 10], [0, 10]],
      closed: true,
      pending: false,
      beziers: [
        { cp1: [3, 6], cp2: [7, 6] },
        null,
        { cp1: [7, 14], cp2: [3, 14] },
        null,
      ],
    };

    // Deleting edge 1 leaves single open chain with edges [2, 3, 0]
    const singleDel = deleteSketchSelection(makeSketch({ shape: bezClosedPoly, picked: [{ kind: 'edge', i: 1 }] }));
    assert.equal(singleDel.changed, true);
    assert.equal(singleDel.next.shape?.kind, 'polygon');
    if (singleDel.next.shape?.kind === 'polygon') {
      assert.equal(singleDel.next.shape.closed, false);
      assert.deepEqual(singleDel.next.shape.points, [[10, 10], [0, 10], [0, 0], [10, 0]]);
      assert.deepEqual(singleDel.next.shape.beziers, [
        { cp1: [7, 14], cp2: [3, 14] },
        null,
        { cp1: [3, 6], cp2: [7, 6] },
      ]);
    }

    // Deleting edges 1 and 3 splits into two surviving open chains, each preserving its Bézier edge
    const splitDel = deleteSketchSelection(makeSketch({
      shape: bezClosedPoly,
      picked: [{ kind: 'edge', i: 1 }, { kind: 'edge', i: 3 }],
    }));
    assert.equal(splitDel.changed, true);
    const chains = [splitDel.next.shape, ...(splitDel.next.done ?? [])].filter(
      (s): s is Polygon => s?.kind === 'polygon',
    );
    assert.equal(chains.length, 2);
    assert.deepEqual(chains[0].beziers, [{ cp1: [7, 14], cp2: [3, 14] }]);
    assert.deepEqual(chains[1].beziers, [{ cp1: [3, 6], cp2: [7, 6] }]);
  });
});

describe('dispatchKey — Sketch Delete & Backspace shortcut', () => {
  function createMockBindings(draft: SketchState, deleteCalls: number[]): KeyboardBindings {
    const doc = emptyDoc();
    return {
      dialog: {
        blocked: false,
        paletteOpen: false,
        openPalette: () => {},
        closePalette: () => {},
        openHelp: () => {},
        dismissInspection: () => false,
      },
      model: {
        doc,
        evaluated: doc,
        bodiesFor: doc,
        bodies: [],
        marker: null,
        clipboard: { current: null },
        chatSelection: { current: null },
        selection: { faces: [], edges: [], bodies: [], sketches: [] },
        directSelection: [],
        canChange: () => true,
        commit: () => true,
        commitDirect: () => {},
        deleteSelection: () => { throw new Error('3D model deleteSelection must not run in sketch mode'); },
        clearSelection: () => {},
        fit: () => {},
        notice: () => {},
      },
      drawing: false,
      save: () => {},
      replayHistory: () => {},
      command: { active: null, start: () => {}, apply: () => {}, cancel: () => {}, repeat: () => {} },
      sketch: {
        current: draft,
        update: () => {},
        deleteSelection: () => {
          deleteCalls.push(1);
          return true;
        },
        finish: () => {},
        cancelAction: () => false,
        applyAction: () => false,
      },
      measurement: { active: false, canFocus: false, focus: () => {}, clear: () => {} },
      escape: {
        hasDirectCandidate: () => false,
        discardDirectCandidate: () => {},
        invalidateProjection: () => {},
        cancelSectionFacePick: () => false,
      },
    };
  }

  it('triggers sketch.deleteSelection on Delete and Backspace in sketch mode and prevents default', () => {
    const draft = makeSketch({ shape: makeRectPolygon(40, 20), picked: [{ kind: 'edge', i: 0 }] });
    for (const key of ['Delete', 'Backspace']) {
      const calls: number[] = [];
      let prevented = false;
      const event = {
        key,
        code: key,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        defaultPrevented: false,
        isComposing: false,
        target: null,
        preventDefault: () => { prevented = true; },
      } as unknown as KeyboardEvent;

      dispatchKey(event, createMockBindings(draft, calls));
      assert.equal(calls.length, 1, `Expected sketch.deleteSelection for ${key}`);
      assert.equal(prevented, true, `Expected preventDefault for ${key}`);
    }
  });
});
