import assert from 'node:assert/strict';
import test from 'node:test';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { arbitrateStudioKeyEvent, isUndoRedoKeyEvent } from '../src/app/commands/inputArbitrator';
import { applyBeforeUnloadDirtyGuard, formatDocumentWindowTitle } from '../src/app/documentDirtyGuard';
import { setDocumentDirtyViaTauri } from '../src/desktop/tauriBridge';
import { describeHistoryAction } from '../src/state/studioHistoryControls';

function baseDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 4,
    parameters: { wall: 2, width: 40 },
    nodes: [],
  };
}

function fakeElement(tagName: string, attrs: Record<string, string> = {}, scope?: string): EventTarget {
  const el = {
    tagName: tagName.toUpperCase(),
    type: attrs.type ?? '',
    getAttribute(name: string) {
      if (name === 'data-focus-scope') return scope ?? null;
      return attrs[name] ?? null;
    },
    closest(selector: string) {
      if (scope && selector === '[data-focus-scope]') return el;
      return null;
    },
  };
  return el as unknown as EventTarget;
}

test('describeHistoryAction covers Drawing, Assembly mates, Materials, and Parameters', () => {
  const doc = baseDoc();

  // Drawing view move
  const movedView = {
    ...doc,
    drawing: { views: [{ id: 'front', x: 120, y: 80 }] },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(doc, movedView), 'drawing view move');

  // Drawing dimension edit
  const movedDim = {
    ...movedView,
    drawing: {
      ...(movedView.drawing as Record<string, unknown>),
      dimensions: [{ id: 'd1', offset: 14 }],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(movedView, movedDim), 'drawing dimension');

  // Drawing sheet/scale edit
  const scaledSheet = {
    ...movedDim,
    drawing: {
      ...(movedDim.drawing as Record<string, unknown>),
      scale: '1:2',
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(movedDim, scaledSheet, 'en'), 'drawing scale');
  assert.equal(describeHistoryAction(movedDim, scaledSheet, 'ko'), '도면 축척 변경');

  // #1351: Scale change that also relayouts/clamps existing dimensions must report drawing scale, not drawing dimension.
  const scaledWithRelayout = {
    ...movedDim,
    drawing: {
      ...(movedDim.drawing as Record<string, unknown>),
      scale: 0.5,
      dimensions: [{ id: 'd1', offset: 22 }],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(movedDim, scaledWithRelayout, 'en'), 'drawing scale');
  assert.equal(describeHistoryAction(movedDim, scaledWithRelayout, 'ko'), '도면 축척 변경');

  // #1351: Auto-Dimension placing multiple dimensions alongside view/scale adjustments must report auto-dimension, not drawing view move.
  const autoDimmed = {
    ...doc,
    drawing: {
      views: [{ id: 'front', x: 100, y: 90 }],
      viewOffsets: { front: [5, -4] },
      scale: 1,
      dimensions: [
        { id: 'ad1' }, { id: 'ad2' }, { id: 'ad3' }, { id: 'ad4' }, { id: 'ad5' }, { id: 'ad6' },
      ],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(doc, autoDimmed, 'en'), 'auto-dimension');
  assert.equal(describeHistoryAction(doc, autoDimmed, 'ko'), '자동 치수');

  // #1351: Body rename only must report body rename, not body look.
  const namedBodyBefore = {
    ...doc,
    bodies: { b1: { name: 'Sheet plate T1.5', material: 'aluminum-6061', color: '#c4cdd6' } },
  } as unknown as StudioDoc;
  const namedBodyAfter = {
    ...doc,
    bodies: { b1: { name: '테스트판금', material: 'aluminum-6061', color: '#c4cdd6' } },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(namedBodyBefore, namedBodyAfter, 'en'), 'body rename');
  assert.equal(describeHistoryAction(namedBodyBefore, namedBodyAfter, 'ko'), '바디 이름 변경');

  // Assembly mate add & edit
  const withMate = {
    ...doc,
    mates: [{ id: 'm1', kind: 'distance', distance: 5 }],
  } as unknown as StudioDoc;
  const editedMate = {
    ...doc,
    mates: [{ id: 'm1', kind: 'distance', distance: 12 }],
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(doc, withMate), 'add mate');
  assert.equal(describeHistoryAction(withMate, editedMate), 'edit mate');
  assert.equal(describeHistoryAction(editedMate, doc), 'remove mate');

  // Material assignment via body look & render appearances
  const withBodyMaterial = {
    ...doc,
    bodies: { b1: { material: 'aluminum-6061', color: '#c4cdd6' } },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(doc, withBodyMaterial), 'body look');

  const withAppearance = {
    ...doc,
    render: { appearances: { b1: { color: '#3366ff', roughness: 0.25 } } },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(doc, withAppearance), 'material assignment');

  // Parameter change
  const withParam = { ...doc, parameters: { wall: 3, width: 40 } };
  assert.equal(describeHistoryAction(doc, withParam), 'parameter wall = 3');
  const withTwoParams = { ...doc, parameters: { wall: 4, width: 55 } };
  assert.equal(describeHistoryAction(doc, withTwoParams), '2 parameters');
});

test('inputArbitrator allows Cmd+Z / Shift+Cmd+Z / Ctrl+Y from controls and panels, but keeps text inputs native', () => {
  const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };
  const cmdZ = { key: 'z', code: 'KeyZ', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };
  const cmdShiftZ = { key: 'z', code: 'KeyZ', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false };
  const ctrlY = { key: 'y', code: 'KeyY', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false };

  assert.equal(isUndoRedoKeyEvent(cmdZ), true);
  assert.equal(isUndoRedoKeyEvent(cmdShiftZ), true);
  assert.equal(isUndoRedoKeyEvent(ctrlY), true);

  // Material color picker & roughness slider outside panel scopes
  const colorPicker = fakeElement('input', { type: 'color' });
  const rangeSlider = fakeElement('input', { type: 'range' });
  const selectControl = fakeElement('select');
  assert.equal(arbitrateStudioKeyEvent({ ...cmdZ, target: colorPicker }, ctx).action, 'dispatch-viewport');
  assert.equal(arbitrateStudioKeyEvent({ ...cmdShiftZ, target: rangeSlider }, ctx).action, 'dispatch-viewport');
  assert.equal(arbitrateStudioKeyEvent({ ...ctrlY, target: selectControl }, ctx).action, 'dispatch-viewport');

  // Inspector panel non-text element
  const inspectorDiv = fakeElement('div', {}, 'inspector');
  assert.equal(arbitrateStudioKeyEvent({ ...ctrlY, target: inspectorDiv }, ctx).action, 'dispatch-viewport');

  // Native text input keeps browser Undo/Redo
  const textInput = fakeElement('input', { type: 'text' });
  assert.equal(arbitrateStudioKeyEvent({ ...cmdZ, target: textInput }, ctx).action, 'block-native');
});

test('documentDirtyGuard formats ● window title and engages beforeunload guard only when dirty', () => {
  assert.equal(formatDocumentWindowTitle('bracket', true), '● bracket — BaroCSS CAD');
  assert.equal(formatDocumentWindowTitle('bracket', false), 'bracket — BaroCSS CAD');
  assert.equal(formatDocumentWindowTitle('   ', true), '● Untitled — BaroCSS CAD');

  let prevented = false;
  const cleanEvent = { preventDefault: () => { prevented = true; }, returnValue: 'initial' };
  assert.equal(applyBeforeUnloadDirtyGuard(cleanEvent, false), false);
  assert.equal(prevented, false);
  assert.equal(cleanEvent.returnValue, 'initial');

  const dirtyEvent = { preventDefault: () => { prevented = true; }, returnValue: 'initial' };
  assert.equal(applyBeforeUnloadDirtyGuard(dirtyEvent, true), true);
  assert.equal(prevented, true);
  assert.equal(dirtyEvent.returnValue, '');
});

test('setDocumentDirtyViaTauri invokes set_document_dirty command when running in Tauri', async () => {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWindow = g.window;
  try {
    g.window = {};
    assert.equal(await setDocumentDirtyViaTauri(true, 'bracket'), false);

    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    g.window = {
      __TAURI__: {
        core: {
          invoke: async (cmd: string, args?: Record<string, unknown>) => {
            calls.push({ cmd, args });
            return null;
          },
        },
      },
    };
    assert.equal(await setDocumentDirtyViaTauri(true, 'bracket'), true);
    assert.deepEqual(calls, [{ cmd: 'set_document_dirty', args: { dirty: true, fileName: 'bracket' } }]);
  } finally {
    g.window = prevWindow;
  }
});
