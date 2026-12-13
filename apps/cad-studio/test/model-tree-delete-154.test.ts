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
