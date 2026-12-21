import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isMultiEntityInputPickCommand,
  MULTI_ENTITY_INPUT_PICK_COMMANDS,
  resolveActiveFeatureViewportPick,
} from '../src/app/commandFirstProfile';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { studioCommandIdForModelCommand } from '../src/app/commands/commandRegistry';
import {
  arbitrateStudioKeyEvent,
  isModelingClipboardOrDuplicateKeyEvent,
} from '../src/app/commands/inputArbitrator';
import { DEFAULT_KEYMAP_PREFERENCES, getModelCommandShortcutLabel } from '../src/app/commands/keymap';
import {
  applyPrecisionCommitToCircle,
  applyPrecisionCommitToLinePolygon,
  applyPrecisionCommitToRectangle,
  applyPrecisionKey,
  buildPrecisionOverlayState,
  constrainPointByPrecisionLine,
  createPrecisionDrawState,
} from '../src/sketch/precisionDrawInput';

function makeStubElement(opts: {
  tagName?: string;
  type?: string;
  role?: string;
  scope?: string;
}) {
  const tag = (opts.tagName ?? 'div').toUpperCase();
  const attrs: Record<string, string> = {};
  if (opts.role) attrs.role = opts.role;
  if (opts.type) attrs.type = opts.type;
  if (opts.scope) attrs['data-focus-scope'] = opts.scope;
  const el = {
    tagName: tag,
    type: opts.type ?? '',
    isContentEditable: false,
    getAttribute(name: string) {
      return attrs[name] ?? null;
    },
    closest(selector: string) {
      if (selector === '[data-focus-scope]' && opts.scope) return el;
      if (selector.includes('button') && (tag === 'BUTTON' || opts.role === 'button')) return el;
      if (selector.includes('[role="treeitem"]') && opts.role === 'treeitem') return el;
      return null;
    },
  };
  return el as unknown as HTMLElement;
}

describe('Modeling UX Fixes (#1169, #1170, #638) on Wave 27', () => {
  it('#1169: treats multi-target 3D commands as additive during Command-First inputPick while keeping single-target commands non-additive', () => {
    for (const id of [
      'union',
      'difference',
      'intersect',
      'sew',
      'surface-patch',
      'align',
      'midplane',
      'three-point-plane',
      'loft',
    ]) {
      assert.equal(MULTI_ENTITY_INPUT_PICK_COMMANDS.has(id), true, `expected ${id} in MULTI_ENTITY_INPUT_PICK_COMMANDS`);
      assert.equal(isMultiEntityInputPickCommand(id), true);
    }
    assert.equal(isMultiEntityInputPickCommand('extrude'), false);
    assert.equal(isMultiEntityInputPickCommand('hole'), false);
    assert.equal(isMultiEntityInputPickCommand(null), false);
  });

  it('#1170: builds live Head-Up Precision overlay before typing, cycles fields on Tab, and commits driving dimensions on Enter', () => {
    let state = createPrecisionDrawState('rectangle');
    const initialOverlay = buildPrecisionOverlayState(state, { width: 42.5, height: 18 });
    assert.ok(initialOverlay);
    assert.equal(initialOverlay.fields[0]?.active, true);
    assert.equal(initialOverlay.fields[0]?.value, 42.5);
    assert.equal(initialOverlay.fields[1]?.active, false);

    // Pressing Tab before typing digits switches active field immediately
    const tabFirst = applyPrecisionKey(state, 'Tab', 'Tab', {}).state;
    assert.equal(tabFirst.activeIndex, 1);

    for (const ch of '50') {
      state = applyPrecisionKey(state, ch, `Digit${ch}`, {}).state;
    }
    state = applyPrecisionKey(state, 'Tab', 'Tab', {}).state;
    assert.equal(state.activeIndex, 1);
    assert.equal(state.locks.width?.value, 50);

    for (const ch of '30') {
      state = applyPrecisionKey(state, ch, `Digit${ch}`, {}).state;
    }
    const enterStep = applyPrecisionKey(state, 'Enter', 'Enter', {});
    assert.equal(enterStep.action, 'commit');
    const committedRect = applyPrecisionCommitToRectangle(
      { kind: 'rectangle', a: [0, 0], b: [10, 10] },
      [12, 8],
      enterStep.state,
    );
    assert.deepEqual(committedRect.b, [50, 30]);

    let lineState = createPrecisionDrawState('line');
    for (const ch of '80') lineState = applyPrecisionKey(lineState, ch, `Digit${ch}`, {}).state;
    lineState = applyPrecisionKey(lineState, 'Tab', 'Tab', {}).state;
    lineState = applyPrecisionKey(lineState, '0', 'Digit0', {}).state;
    const lineEnter = applyPrecisionKey(lineState, 'Enter', 'Enter', {});
    const constrained = constrainPointByPrecisionLine([0, 0], [15, 22], lineEnter.state);
    const poly = applyPrecisionCommitToLinePolygon(null, [0, 0], constrained.point, lineEnter.state);
    assert.equal(poly.lengths?.[0], 80);
    assert.deepEqual(poly.hv?.h, [0]);

    let circleState = createPrecisionDrawState('circle');
    for (const ch of '24') circleState = applyPrecisionKey(circleState, ch, `Digit${ch}`, {}).state;
    const circleEnter = applyPrecisionKey(circleState, 'Enter', 'Enter', {});
    const circle = applyPrecisionCommitToCircle({ kind: 'circle', c: [0, 0], r: 3 }, [5, 0], circleEnter.state);
    assert.equal(circle.r, 12);
  });

  it('#638: routes Mod+D (including Korean IME KeyD) from Model Tree rows and toolbar buttons while exposing Duplicate shortcut badge', () => {
    assert.equal(studioCommandIdForModelCommand('duplicate'), 'model.duplicate');
    const dupLabel = getModelCommandShortcutLabel('duplicate', undefined, DEFAULT_KEYMAP_PREFERENCES);
    assert.ok(dupLabel && /D$/i.test(dupLabel), `expected Duplicate shortcut badge to end with D, got ${dupLabel}`);

    assert.equal(
      isModelingClipboardOrDuplicateKeyEvent({
        key: 'ㅇ',
        code: 'KeyD',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      }),
      true,
    );

    const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };
    const treeRow = makeStubElement({ tagName: 'div', role: 'treeitem', scope: 'model-tree' });
    const toolbarButton = makeStubElement({ tagName: 'button', scope: 'viewport' });
    const renameInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'model-tree' });

    assert.deepEqual(
      arbitrateStudioKeyEvent(
        { key: 'ㅇ', code: 'KeyD', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: treeRow },
        ctx,
      ),
      { action: 'dispatch-viewport', scope: 'model-tree' },
    );
    assert.deepEqual(
      arbitrateStudioKeyEvent(
        { key: 'd', code: 'KeyD', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: toolbarButton },
        ctx,
      ),
      { action: 'dispatch-viewport', scope: 'viewport' },
    );
    assert.equal(
      arbitrateStudioKeyEvent(
        { key: 'd', code: 'KeyD', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: renameInput },
        ctx,
      ).action,
      'block-native',
    );
  });

  it('#1173 (Studio 3D Picking): snaps active Hole concentrically to circular edges/cylinders and picks Pattern axis + pivot from 3D edges/cylinders', () => {
    const doc = starterDoc();
    const ev = evaluatePart(doc, 0);
    assert.equal(ev.ok, true);
    if (!ev.ok) return;
    const body = ev.bodies[0]!;
    const topFaceIdx = body.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
    const cylFaceIdx = body.mesh.faces.findIndex(f => f.exact?.kind === 'cylinder');
    const circleEdgeIdx = body.mesh.edges.findIndex(e => Boolean(e.nativeCircle));
    const xEdgeIdx = body.mesh.edges.findIndex(e => e.straight && e.axis === 'x');
    const zEdgeIdx = body.mesh.edges.findIndex(e => e.straight && e.axis === 'z');
    assert.ok(topFaceIdx >= 0 && cylFaceIdx >= 0 && circleEdgeIdx >= 0 && xEdgeIdx >= 0 && zEdgeIdx >= 0);

    const holeCtx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } };
    const snappedHole = resolveActiveFeatureViewportPick(
      'hole',
      holeCtx,
      { type: 'through', d: 6, x: 10, y: 10, pat: 'one' },
      { face: null, edge: { body: 0, edge: circleEdgeIdx } },
    );
    assert.deepEqual(snappedHole, { type: 'through', d: 6, x: 32, y: 16, pat: 'one' });

    const bodyCtx = { doc, bodies: ev.bodies, selection: { bodies: [0], faces: [], edges: [] } };
    const circFromCyl = resolveActiveFeatureViewportPick(
      'circular-pattern',
      bodyCtx,
      { axis: 'x', count: 4, span: 360, px: 0, py: 0, result: 'one' },
      { face: { body: 0, face: cylFaceIdx }, edge: null },
    );
    assert.deepEqual(circFromCyl, { axis: 'z', count: 4, span: 360, px: 32, py: 16, result: 'one' });

    const linFromEdge = resolveActiveFeatureViewportPick(
      'linear-pattern',
      bodyCtx,
      { axis: 'y', axis2: 'x', spacing: 20, count: 3, count2: 2, result: 'one' },
      { face: null, edge: { body: 0, edge: xEdgeIdx } },
    );
    assert.deepEqual(linFromEdge, { axis: 'x', axis2: 'y', spacing: 20, count: 3, count2: 2, result: 'one' });
  });
});
