import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';
import { findLockedSelectedBodies, isBodyLocked, withBodyLocked } from '../src/app/multiBodyActions';
import { DirectRow, SkeletonRow, SketchRow } from '../src/ui/BrowserGeometryRows';

interface StubEl {
  tagName: string;
  type?: string;
  role?: string;
  classList: { contains: (cls: string) => boolean };
  getAttribute: (name: string) => string | null;
  closest: (selector: string) => StubEl | null;
  blur: () => void;
}

function makeStubElement(opts: {
  tagName: string;
  type?: string;
  role?: string;
  scope?: string;
  classes?: readonly string[];
}): StubEl {
  const classes = new Set(opts.classes ?? []);
  const el: StubEl = {
    tagName: opts.tagName.toUpperCase(),
    type: opts.type,
    role: opts.role,
    classList: { contains: cls => classes.has(cls) },
    getAttribute: name => {
      if (name === 'type') return opts.type ?? null;
      if (name === 'role') return opts.role ?? null;
      if (name === 'data-focus-scope') return opts.scope ?? null;
      return null;
    },
    closest: selector => {
      if (selector === '[data-focus-scope]' && opts.scope) return el;
      if (selector.includes('button') && el.tagName === 'BUTTON') return el;
      if (selector.includes('[role="treeitem"]') && opts.role === 'treeitem') return el;
      return null;
    },
    blur: () => {},
  };
  return el;
}

function makeKeyEvent(
  key: string,
  target: StubEl,
  mods: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; code?: string } = {},
) {
  let prevented = false;
  return {
    key,
    code: mods.code ?? key,
    shiftKey: !!mods.shiftKey,
    ctrlKey: !!mods.ctrlKey,
    altKey: !!mods.altKey,
    metaKey: !!mods.metaKey,
    repeat: false,
    target: target as unknown as EventTarget,
    preventDefault: () => { prevented = true; },
    get defaultPrevented() { return prevented; },
  };
}

function walkReactTree(node: unknown, visit: (el: React.ReactElement<Record<string, unknown>>) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkReactTree(item, visit);
    return;
  }
  const el = node as React.ReactElement<Record<string, unknown>>;
  if ('type' in el && 'props' in el) {
    visit(el);
    walkReactTree(el.props?.children, visit);
  }
}

test('#154: inputArbitrator allows Delete & Backspace on model-tree row buttons, but blocks them in rename <input>', () => {
  const rowButton = makeStubElement({ tagName: 'button', scope: 'model-tree', classes: ['ol', 'sel'] });
  const treeItem = makeStubElement({ tagName: 'div', role: 'treeitem', scope: 'model-tree' });
  const renameInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'model-tree', classes: ['ol-name-edit'] });
  const inspectorBtn = makeStubElement({ tagName: 'button', scope: 'inspector' });

  const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };

  for (const key of ['Delete', 'Backspace'] as const) {
    assert.deepEqual(arbitrateStudioKeyEvent(makeKeyEvent(key, rowButton), ctx), {
      action: 'dispatch-viewport',
      scope: 'model-tree',
    });
    assert.deepEqual(arbitrateStudioKeyEvent(makeKeyEvent(key, treeItem), ctx), {
      action: 'dispatch-viewport',
      scope: 'model-tree',
    });
    // Rename text input inside model-tree MUST keep Delete/Backspace native!
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent(key, renameInput), ctx).action, 'block-native');
    // Inspector buttons MUST stay isolated!
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent(key, inspectorBtn), ctx).action, 'block-native');
  }
});

test('#154: end-to-end dispatchKey invokes model.deleteSelection from model-tree button on Delete/Backspace, NOT from rename input', () => {
  const doc = emptyDoc();
  let deleted = 0;

  const bindings: KeyboardBindings = {
    dialog: {
      blocked: false,
      paletteOpen: false,
      openPalette: () => {},
      closePalette: () => {},
      openHelp: () => {},
      dismissInspection: () => false,
    },
    toggleAiCopilot: () => {},
    model: {
      doc,
      evaluated: doc,
      bodiesFor: doc,
      bodies: [],
      marker: null,
      clipboard: { current: null },
      chatSelection: { current: null },
      selection: { faces: [], edges: [], bodies: [0], sketches: [] },
      directSelection: [],
      canChange: () => true,
      commit: () => true,
      commitDirect: () => {},
      deleteSelection: () => { deleted += 1; },
      clearSelection: () => {},
      fit: () => {},
      notice: () => {},
    },
    drawing: false,
    save: () => {},
    replayHistory: () => {},
    command: {
      active: null,
      start: () => {},
      apply: () => {},
      cancel: () => {},
      repeat: () => {},
    },
    sketch: {
      current: null,
      update: () => {},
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

  const rowButton = makeStubElement({ tagName: 'button', scope: 'model-tree', classes: ['ol', 'sel'] });
  const renameInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'model-tree', classes: ['ol-name-edit'] });

  const evDel = makeKeyEvent('Delete', rowButton);
  dispatchKey(evDel as unknown as KeyboardEvent, bindings);
  assert.equal(deleted, 1, 'Delete on focused model-tree row button must invoke model.deleteSelection');
  assert.equal(evDel.defaultPrevented, true);

  const evBs = makeKeyEvent('Backspace', rowButton);
  dispatchKey(evBs as unknown as KeyboardEvent, bindings);
  assert.equal(deleted, 2, 'Backspace on focused model-tree row button must invoke model.deleteSelection');
  assert.equal(evBs.defaultPrevented, true);

  // Rename <input> inside model-tree MUST NOT delete the body!
  const evRenameBs = makeKeyEvent('Backspace', renameInput);
  dispatchKey(evRenameBs as unknown as KeyboardEvent, bindings);
  assert.equal(deleted, 2, 'Backspace inside model-tree rename <input> must NOT delete selection');
  assert.equal(evRenameBs.defaultPrevented, false);
});

test('#154: SketchRow, SkeletonRow & DirectRow render crisp Delete icon buttons with real delete callbacks', () => {
  const deletedSketches: number[] = [];
  const sketchEl = SketchRow({
    index: 2,
    selected: [2],
    readers: new Set(),
    onPick: () => {},
    onDelete: idx => { deletedSketches.push(idx); },
  });

  let sketchDeleteBtn: React.ReactElement<Record<string, unknown>> | null = null;
  walkReactTree(sketchEl, el => {
    if (el.props['data-tree-delete'] === 'sketch') sketchDeleteBtn = el;
  });
  assert.ok(sketchDeleteBtn, 'SketchRow must render [data-tree-delete="sketch"] button');
  assert.equal(sketchDeleteBtn!.props['aria-label'], 'Delete Sketch 3');
  let stopped = false;
  (sketchDeleteBtn!.props.onClick as (ev: { stopPropagation: () => void; currentTarget: null }) => void)({
    stopPropagation: () => { stopped = true; },
    currentTarget: null,
  });
  assert.equal(stopped, true, 'Sketch delete click must stopPropagation');
  assert.deepEqual(deletedSketches, [2]);

  const deletedSkeletons: number[] = [];
  const skeletonEl = SkeletonRow({
    item: { index: 4, key: 'sk4', name: '3D Sketch 1' },
    selected: [4],
    onPick: () => {},
    onToggleHidden: () => {},
    onDelete: idx => { deletedSkeletons.push(idx); },
  });
  let skeletonDeleteBtn: React.ReactElement<Record<string, unknown>> | null = null;
  walkReactTree(skeletonEl, el => {
    if (el.props['data-tree-delete'] === 'skeleton') skeletonDeleteBtn = el;
  });
  assert.ok(skeletonDeleteBtn, 'SkeletonRow must render [data-tree-delete="skeleton"] button');
  assert.equal(skeletonDeleteBtn!.props['aria-label'], 'Delete 3D Sketch 1');
  (skeletonDeleteBtn!.props.onClick as (ev: { stopPropagation: () => void; currentTarget: null }) => void)({
    stopPropagation: () => {},
    currentTarget: null,
  });
  assert.deepEqual(deletedSkeletons, [4]);

  let directCommitted: readonly string[] | null = null;
  const directObj = { id: 'curve-1', kind: 'curve' as const, name: 'Guide Curve 1', points: [[0, 0, 0], [10, 0, 0]] as [number, number, number][] };
  const docWithDirect: StudioDoc = {
    ...emptyDoc(),
    direct: { objects: [directObj] as unknown as NonNullable<StudioDoc['direct']>['objects'] },
  };
  const directEl = DirectRow({
    doc: docWithDirect,
    object: docWithDirect.direct!.objects[0],
    selected: ['curve-1'],
    actions: {
      retarget: () => false,
      commit: next => {
        directCommitted = next.objects.map(o => o.id);
        return true;
      },
      selectGeometry: () => {},
      selectModel: () => {},
    },
  });
  let directDeleteBtn: React.ReactElement<Record<string, unknown>> | null = null;
  walkReactTree(directEl, el => {
    if (el.props['data-tree-delete'] === 'direct') directDeleteBtn = el;
  });
  assert.ok(directDeleteBtn, 'DirectRow must render [data-tree-delete="direct"] button');
  (directDeleteBtn!.props.onClick as (ev: { stopPropagation: () => void }) => void)({
    stopPropagation: () => {},
  });
  assert.deepEqual(directCommitted, [], 'Clicking DirectRow Delete removes that curve cleanly');
});

test('#154: Locked body guard stays enforced via withBodyLocked + findLockedSelectedBodies', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'circle', center: [0, 0], radius: 10 });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  const evalRes = evaluateDoc(doc);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;
  const body = evalRes.bodies[0];
  assert.equal(isBodyLocked(doc, body), false);
  const lockedDoc = withBodyLocked(doc, body, true);
  assert.equal(isBodyLocked(lockedDoc, body), true);
  const lockedList = findLockedSelectedBodies(lockedDoc, evalRes.bodies, [0]);
  assert.equal(lockedList.length, 1);
});

test('#1642: deleting 1 of 2 Split output bodies narrows split outputSide instead of deleting the parent Split feature', async () => {
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const { buildSplitSubsetDeleteDoc, selectExclusiveBodyDeleteIndices } = await import('../src/state/useFeatureHistory');

  const doc: StudioDoc = {
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] },
      { kind: 'extrude', sketch: 0, height: 25 },
      { kind: 'hole', parent: { node: 1, side: 'solid' }, axis: 'z', side: 'max', center: [0, 0], radius: 6, depth: 25 },
      { kind: 'split', parent: { node: 2, side: 'solid' }, axis: 'x', at: 0 },
    ],
    bodies: {
      b3_negative: { name: 'Left Half' },
      b3_positive: { name: 'Right Half' },
    },
  };

  const r0 = evaluatePart(doc);
  assert.ok(r0.ok, 'initial split must evaluate');
  assert.equal(r0.bodies.length, 2, 'split produces 2 bodies (negative & positive)');
  const negIdx = r0.bodies.findIndex(b => b.ref?.node === 3 && b.ref?.side === 'negative');
  const posIdx = r0.bodies.findIndex(b => b.ref?.node === 3 && b.ref?.side === 'positive');
  assert.ok(negIdx >= 0 && posIdx >= 0, 'both split halves must be present');
  const halfVol = r0.bodies[negIdx]!.volume;
  assert.ok(Math.abs(halfVol - 18586.28) < 10, `expected ~18,586.28 mm³ half volume, got ${halfVol}`);

  // Deleting ONLY positive half: selectExclusiveBodyDeleteIndices is [], buildSplitSubsetDeleteDoc narrows outputSide to 'negative'
  assert.deepEqual(selectExclusiveBodyDeleteIndices(doc.nodes, r0.bodies, [posIdx]), []);
  const afterDeletePos = buildSplitSubsetDeleteDoc(doc, r0.bodies, [posIdx]);
  assert.ok(afterDeletePos, 'must build a subset delete doc for 1 of 2 split bodies');
  assert.equal(afterDeletePos.nodes[3]?.kind === 'split' ? afterDeletePos.nodes[3].outputSide : undefined, 'negative');
  assert.equal(afterDeletePos.bodies?.b3_negative?.name, 'Left Half');
  assert.equal(afterDeletePos.bodies?.b3_positive, undefined);

  const r1 = evaluatePart(afterDeletePos);
  assert.ok(r1.ok, 'narrowed split doc must evaluate cleanly');
  assert.equal(r1.bodies.length, 1, 'must leave exactly 1 surviving split half');
  assert.equal(r1.bodies[0]!.ref?.side, 'negative');
  assert.ok(Math.abs(r1.bodies[0]!.volume - halfVol) < 1e-2, `surviving half volume must stay ${halfVol}, got ${r1.bodies[0]!.volume}`);

  // Deleting ONLY negative half keeps positive half
  const afterDeleteNeg = buildSplitSubsetDeleteDoc(doc, r0.bodies, [negIdx]);
  assert.ok(afterDeleteNeg);
  assert.equal(afterDeleteNeg.nodes[3]?.kind === 'split' ? afterDeleteNeg.nodes[3].outputSide : undefined, 'positive');
  const r2 = evaluatePart(afterDeleteNeg);
  assert.ok(r2.ok && r2.bodies.length === 1 && r2.bodies[0]!.ref?.side === 'positive');

  // Deleting BOTH halves returns null from buildSplitSubsetDeleteDoc and falls through to normal exclusive delete
  assert.equal(buildSplitSubsetDeleteDoc(doc, r0.bodies, [negIdx, posIdx]), null);
  assert.deepEqual(selectExclusiveBodyDeleteIndices(doc.nodes, r0.bodies, [negIdx, posIdx]), [3, 2, 1, 0]);

  // Deleting the unconsumed positive half when a downstream feature builds on the negative half still succeeds
  const docWithDownstream: StudioDoc = {
    parameters: {},
    nodes: [
      ...doc.nodes,
      { kind: 'hole', parent: { node: 3, side: 'negative' }, axis: 'z', side: 'max', center: [-12, 0], radius: 2, depth: 25 },
    ],
  };
  const rd0 = evaluatePart(docWithDownstream);
  assert.ok(rd0.ok && rd0.bodies.length === 2);
  const posIdxDown = rd0.bodies.findIndex(b => b.ref?.node === 3 && b.ref?.side === 'positive');
  assert.ok(posIdxDown >= 0);
  const afterDeleteUnconsumed = buildSplitSubsetDeleteDoc(docWithDownstream, rd0.bodies, [posIdxDown]);
  assert.ok(afterDeleteUnconsumed, 'deleting unconsumed split half while sibling has downstream feature must succeed');
  const rd1 = evaluatePart(afterDeleteUnconsumed);
  assert.ok(rd1.ok && rd1.bodies.length === 1 && rd1.bodies[0]!.ref?.node === 4);
});
