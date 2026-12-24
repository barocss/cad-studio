import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { commands } from '@barocss/cad-model/app';
import { arbitrateStudioKeyEvent, isUndoRedoKeyEvent } from '../src/app/commands/inputArbitrator';
import { localizePrereqReason } from '../src/app/commandPrereq';
import { applyBeforeUnloadDirtyGuard, formatDocumentWindowTitle } from '../src/app/documentDirtyGuard';
import { setDocumentDirtyViaTauri } from '../src/desktop/tauriBridge';
import { t as studioT } from '../src/i18n/studioI18n';
import { createStudioHistoryControls, describeHistoryAction } from '../src/state/studioHistoryControls';
import { localizedRibbonLabel } from '../src/ui/commandI18n';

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

test('#1379 SubD primitive Undo -> immediate Redo restores SubD box via live redo ref and Solid -> SubD label/tooltip are localized', () => {
  const doc0 = emptyDoc();
  const subdBoxCmd = commands.find(c => c.id === 'subd-box')!;
  const ctx = { doc: doc0, bodies: [], curves: [], selection: { bodies: [], faces: [], edges: [] } } as never;
  const docWithSubd = subdBoxCmd.build!(ctx, subdBoxCmd.defaults!(ctx));
  assert.equal(docWithSubd.nodes.at(-1)?.kind, 'subd');

  // Simulate synchronous store mutation where Ctrl+Z pushes onto live redo ref and Ctrl+Shift+Z fires
  // before React re-renders the `redo` prop (stale `redo: []`).
  const liveUndo = { current: [{ doc: doc0 }] };
  const liveRedo = { current: [] as { doc: StudioDoc }[] };
  let activeDoc: StudioDoc = docWithSubd;

  const controls = createStudioHistoryControls({
    document: {
      current: activeDoc,
      undo: [{ doc: doc0 }],
      redo: [], // Stale React render prop before re-render
      currentUndo: liveUndo,
      currentRedo: liveRedo,
      replay(forward: boolean) {
        if (!forward) {
          const prev = liveUndo.current.pop();
          if (prev) {
            liveRedo.current.push({ doc: activeDoc });
            activeDoc = prev.doc;
          }
        } else {
          const next = liveRedo.current.pop();
          if (next) {
            liveUndo.current.push({ doc: activeDoc });
            activeDoc = next.doc;
          }
        }
      },
    },
    sketch: { editing: false, availability: null, replay: () => {} },
    cage: null,
    skeleton: null,
  });

  // Ctrl+Z -> removes SubD box
  controls.replay(false);
  assert.equal(activeDoc.nodes.length, 0);
  assert.equal(liveRedo.current.length, 1);

  // Immediate Ctrl+Shift+Z (even with stale `redo: []` prop) -> restores SubD box completely
  controls.replay(true);
  assert.equal(activeDoc, docWithSubd);
  assert.equal(activeDoc.nodes.at(-1)?.kind, 'subd');
  assert.equal(liveRedo.current.length, 0);

  // Solid -> SubD label clarity & KO prerequisite tooltip localization
  const toSubdCmd = commands.find(c => c.id === 'subd-from-body')!;
  assert.equal(localizedRibbonLabel(toSubdCmd, (k, v) => studioT('en', k, v)), 'Solid → SubD');
  assert.equal(localizedRibbonLabel(toSubdCmd, (k, v) => studioT('ko', k, v)), '솔리드 → SubD');
  const koReason = localizePrereqReason('Select one B-Rep body to convert to SubD.', 'ko');
  assert.match(koReason, /B-Rep/);
  assert.doesNotMatch(koReason, /^Select one B-Rep body/i);
});
