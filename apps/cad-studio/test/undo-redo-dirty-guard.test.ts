import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { commands, editFields } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { loadAllStarterCatalogs, STARTER_DRIVE_ROWS } from '../src/app/starterCatalogs';
import { createHistoryFeatureApply } from '../src/state/historyFeatureApply';
import { adoptStudioDocument, type StudioDocumentUndo } from '../src/state/studioDocumentAdoption';
import { commitStudioModel } from '../src/state/studioModelCommit';
import { createWorkOwnership, type WorkHistory } from '../src/state/workOwnership';
import { augmentNodeEditorFields, normalizeNodeEditorEditFields } from '../src/ui/NodeEditor';
import { arbitrateStudioKeyEvent, isUndoRedoKeyEvent } from '../src/app/commands/inputArbitrator';
import { localizePrereqReason } from '../src/app/commandPrereq';
import { applyBeforeUnloadDirtyGuard, formatDocumentWindowTitle } from '../src/app/documentDirtyGuard';
import { setDocumentDirtyViaTauri } from '../src/desktop/tauriBridge';
import { t as studioT } from '../src/i18n/studioI18n';
import { createStudioHistoryControls, describeHistoryAction } from '../src/state/studioHistoryControls';
import {
  createInspectionHistoryState,
  isInspectionSnapshotActive,
  recordInspectionHistoryChange,
  redoInspectionHistory,
  undoInspectionHistory,
  type InspectionHistorySnapshot,
} from '../src/state/inspectionHistory';
import { DEFAULT_SURFACE_ANALYSIS_SETTINGS } from '../src/viewport/analysis';
import { localizedRibbonLabel } from '../src/ui/commandI18n';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary';
import { shouldEvaluateNodeEditorPreview } from '../src/app/useNodeEditorHistoryPreview';
import { formatCutListSectionLabel } from '../src/ui/CutListDialog';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

test('#1547: Re-editing a belt-connected pulley diameter pushes its own Undo step, keeping the belt on Undo and restoring Ø100 on Redo', () => {
  const pulleyDocBefore: StudioDoc = {
    ...emptyDoc(),
    nextId: 4,
    drives: { version: 1, rows: [...STARTER_DRIVE_ROWS] },
    nodes: [
      { id: 'n0', kind: 'pulley', row: 'spz', diameter: 80, grooves: 1, bore: 10, center: [0, 0], generator: 'pulley@0' },
      { id: 'n1', kind: 'pulley', row: 'spz', diameter: 80, grooves: 1, bore: 10, center: [100, 0], generator: 'pulley@0' },
      { id: 'n2', kind: 'belt', row: 'spz', wheels: [0, 1], generator: 'belt@0' },
    ],
    outputs: {
      b0: { node: 0, side: 'solid' },
      b1: { node: 1, side: 'solid' },
      b2: { node: 2, side: 'solid' },
    },
  };
  const beforeEval = evaluateDoc(pulleyDocBefore, 1);
  assert.equal(beforeEval.ok, true);
  if (!beforeEval.ok) throw new Error('expected initial belt-drive eval to succeed');
  const beforeBeltVol = beforeEval.bodies[2]!.volume!;

  const pulleyDocTwoOnly: StudioDoc = {
    ...pulleyDocBefore,
    nodes: pulleyDocBefore.nodes.slice(0, 2),
    outputs: { b0: { node: 0, side: 'solid' }, b1: { node: 1, side: 'solid' } },
  };
  const pulleyDocEdited: StudioDoc = {
    ...pulleyDocBefore,
    nodes: [
      { ...pulleyDocBefore.nodes[0]!, diameter: 100 } as StudioDoc['nodes'][number],
      pulleyDocBefore.nodes[1]!,
      pulleyDocBefore.nodes[2]!,
    ],
  };
  const afterEval = evaluateDoc(pulleyDocEdited, 2);
  assert.equal(afterEval.ok, true);
  if (!afterEval.ok) throw new Error('expected edited pulley + belt eval to succeed');
  const afterBeltVol = afterEval.bodies[2]!.volume!;
  assert.ok(afterBeltVol > beforeBeltVol, `belt volume should grow when pulley 1 increases Ø80 -> Ø100 (${beforeBeltVol} -> ${afterBeltVol})`);

  let doc = pulleyDocBefore;
  const docNow = { current: doc };
  const workOwnership = { current: createWorkOwnership<StudioDoc, StudioDoc>() };
  const workCompletion = { current: null as object | null };
  const replacement = { current: null };
  const undoFor = { current: null as StudioDocumentUndo | null };
  let undoStack: WorkHistory<StudioDoc>[] = [{ doc: pulleyDocTwoOnly, marker: null }];
  let redoStack: WorkHistory<StudioDoc>[] = [];

  const owner = {
    doc,
    docNow,
    acceptanceScope: workOwnership.current.scope,
    replacement,
    workOwnership,
    workCompletion,
    undoFor,
    setToast: () => {},
  };
  const pushUndo = () => {
    undoFor.current = {
      entry: { doc: docNow.current, marker: null },
      scope: workOwnership.current.scope,
      base: doc,
      beforeInput: doc,
    };
  };
  const setDoc = (next: StudioDoc, whole = false) =>
    adoptStudioDocument(
      owner,
      {
        edit: { shownVariant: { current: null }, discardRoute: { current: () => {} }, routeAcceptedHandoff: { current: null } },
        history: {
          clipboard: { current: null },
          clearBodyClipboard: () => {},
          setUndo: update => { undoStack = typeof update === 'function' ? update(undoStack) : update; },
          setRedo: update => { redoStack = typeof update === 'function' ? update(redoStack) : update; },
        },
        install: {
          referenceProblems: { current: new WeakMap() },
          setDocState: nextDoc => { doc = nextDoc; },
        },
      },
      next,
      whole,
    );

  const committed = commitStudioModel({
    next: pulleyDocEdited,
    mode: { capture: false, whole: false, authored: false },
    source: { doc, marker: null, bodies: beforeEval.bodies, evaluated: () => doc },
    changes: {
      canChangeDocument: () => true,
      pushUndo,
      setDoc,
      setMarker: () => {},
      setDirty: () => {},
      setEditNode: () => {},
      retireBodies: () => {},
      setSelection: () => {},
      setToast: () => {},
    },
  });
  assert.equal(committed, true);
  assert.equal(undoStack.length, 2, 'pulley diameter re-edit must push its own undo entry on top of belt creation');
  assert.equal((doc.nodes[0] as { diameter?: number }).diameter, 100);
  assert.equal(doc.nodes[2]?.kind, 'belt');

  // 1st Undo reverts ONLY pulley 1 (100 -> 80) while preserving downstream belt node.
  const undoTop = undoStack.pop()!;
  redoStack.push({ doc, marker: null });
  doc = undoTop.doc;
  assert.equal(doc.nodes.length, 3, 'belt feature must remain after undoing pulley diameter edit');
  assert.equal(doc.nodes[2]?.kind, 'belt');
  assert.equal((doc.nodes[0] as { diameter?: number }).diameter, 80);

  // 1st Redo restores pulley 1 to Ø100 with belt intact.
  const redoTop = redoStack.pop()!;
  undoStack.push({ doc, marker: null });
  doc = redoTop.doc;
  assert.equal(doc.nodes.length, 3);
  assert.equal(doc.nodes[2]?.kind, 'belt');
  assert.equal((doc.nodes[0] as { diameter?: number }).diameter, 100);
});

test('#1624: Joint slider pose Undo/Redo takes priority over document Undo so Ctrl+Z never deletes the previous assembly step', () => {
  const step1Doc = { ...emptyDoc(), steps: [{ id: 's1', name: 'Step 1', parts: ['inst1'] }] } as unknown as StudioDoc;
  const step2Doc = { ...emptyDoc(), steps: [{ id: 's1', name: 'Step 1', parts: ['inst1'] }, { id: 's2', name: 'Step 2', parts: ['inst2'] }] } as unknown as StudioDoc;

  let activeDoc = step2Doc;
  let docUndo = [{ doc: step1Doc }];
  let docRedo: { doc: StudioDoc }[] = [];
  let pose = { j1: 25 };
  let poseUndo: Record<string, number>[] = [{ j1: 0 }];
  let poseRedo: Record<string, number>[] = [];

  const makeControls = () =>
    createStudioHistoryControls({
      document: {
        current: activeDoc,
        undo: docUndo,
        redo: docRedo,
        replay: forward => {
          if (!forward) {
            const prev = docUndo.pop();
            if (prev) {
              docRedo.push({ doc: activeDoc });
              activeDoc = prev.doc;
            }
          } else {
            const next = docRedo.pop();
            if (next) {
              docUndo.push({ doc: activeDoc });
              activeDoc = next.doc;
            }
          }
        },
      },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
      jointPose: {
        availability: { undo: poseUndo.length > 0, redo: poseRedo.length > 0 },
        undo: () => {
          const prev = poseUndo.pop();
          if (!prev) return;
          poseRedo.push({ ...pose });
          pose = prev;
        },
        redo: () => {
          const next = poseRedo.pop();
          if (!next) return;
          poseUndo.push({ ...pose });
          pose = next;
        },
      },
    });

  // 1st Ctrl+Z: reverts joint pose 25 -> 0 mm; Step 2 in activeDoc stays intact!
  let controls = makeControls();
  assert.equal(controls.undo.disabled, false);
  assert.match(controls.undo.text, /joint pose/i);
  controls.replay(false);
  assert.equal(pose.j1, 0);
  assert.equal(activeDoc, step2Doc, 'document Step 2 must NOT be deleted when undoing a joint slider pose');

  // Ctrl+Shift+Z: redoes joint pose 0 -> 25 mm.
  controls = makeControls();
  assert.equal(controls.redo.disabled, false);
  controls.replay(true);
  assert.equal(pose.j1, 25);
  assert.equal(activeDoc, step2Doc);

  // Undo pose again, then 2nd Ctrl+Z falls through to document Undo (Step 2 -> Step 1).
  makeControls().replay(false);
  assert.equal(pose.j1, 0);
  assert.equal(poseUndo.length, 0);
  makeControls().replay(false);
  assert.equal(activeDoc, step1Doc, 'after pose undo stack is empty, Ctrl+Z falls through to document undo');
});

test('#1754 real 3-step Undo/Redo round-trip: Section View offset & Draft Analysis angle undo locally and guard 3D features from silent deletion', () => {
  // Real 2-body document history: Step 1 = Box 80x60x30, Step 2 = Box 20x20x20.
  const step1Doc = rectanglePart(80, 60, 30);
  const step2Doc = withNode(
    withNode(step1Doc, { kind: 'sketch', profile: 'rectangle', width: 20, height: 20 }),
    { kind: 'extrude', sketch: 2, distance: 20, operation: 'new' },
  );
  let activeDoc: StudioDoc = step2Doc;
  const docUndo = [{ doc: step1Doc }];
  const docRedo: { doc: StudioDoc }[] = [];
  const blockedEvents: Array<'undo' | 'redo'> = [];

  const idleSnap: InspectionHistorySnapshot = {
    section: null,
    sectionHatchOn: true,
    analysis: null,
    surfaceAnalysisSettings: { ...DEFAULT_SURFACE_ANALYSIS_SETTINGS },
  };
  let inspState = createInspectionHistoryState(idleSnap);

  // Enter Section View at Y = 30 mm, then move offset to 49.5 mm.
  const sec30: InspectionHistorySnapshot = {
    ...idleSnap,
    section: { mode: 'plane', planes: [{ normal: [0, 1, 0], offset: 30 }] },
  };
  const sec495: InspectionHistorySnapshot = {
    ...idleSnap,
    section: { mode: 'plane', planes: [{ normal: [0, 1, 0], offset: 49.5 }] },
  };
  inspState = recordInspectionHistoryChange(inspState, sec30);
  inspState = recordInspectionHistoryChange(inspState, sec495);

  const makeControls = () =>
    createStudioHistoryControls({
      document: {
        current: activeDoc,
        undo: docUndo,
        redo: docRedo,
        replay(forward: boolean) {
          if (!forward) {
            const prev = docUndo.pop();
            if (prev) { docRedo.push({ doc: activeDoc }); activeDoc = prev.doc; }
          } else {
            const next = docRedo.pop();
            if (next) { docUndo.push({ doc: activeDoc }); activeDoc = next.doc; }
          }
        },
      },
      sketch: { editing: false, availability: null, replay() {} },
      cage: null,
      skeleton: null,
      inspection: {
        active: isInspectionSnapshotActive(inspState.current),
        availability: {
          undo: isInspectionSnapshotActive(inspState.current) && inspState.undoStack.length > 0,
          redo: isInspectionSnapshotActive(inspState.current) && inspState.redoStack.length > 0,
        },
        undo: () => {
          const res = undoInspectionHistory(inspState);
          if (res.restored) inspState = res.state;
        },
        redo: () => {
          const res = redoInspectionHistory(inspState);
          if (res.restored) inspState = res.state;
        },
        onBlocked: dir => { blockedEvents.push(dir); },
      },
    });

  // 1st Undo: reverts section offset 49.5 -> 30 mm; Box 20x20x20 in activeDoc stays intact!
  let controls = makeControls();
  assert.equal(controls.undo.disabled, false);
  controls.replay(false);
  assert.equal(inspState.current.section?.planes[0]?.offset, 30);
  assert.equal(activeDoc, step2Doc, '#1754: Ctrl+Z after section offset move must NOT delete 3D Box 20x20x20');
  assert.equal(makeControls().redo.disabled, false, 'Redo must be enabled after 1st Undo');

  // 1st Redo: restores section offset 30 -> 49.5 mm!
  makeControls().replay(true);
  assert.equal(inspState.current.section?.planes[0]?.offset, 49.5);
  assert.equal(activeDoc, step2Doc);

  // Undo back to 30 mm (stack now empty while Section View is still active).
  makeControls().replay(false);
  assert.equal(inspState.current.section?.planes[0]?.offset, 30);
  assert.equal(inspState.undoStack.length, 0);

  // Another Ctrl+Z while Section View is still active -> blocked with notice, 3D model STILL untouched!
  makeControls().replay(false);
  assert.deepEqual(blockedEvents, ['undo']);
  assert.equal(activeDoc, step2Doc, '#1754: Ctrl+Z while Section View is active must guard 3D model history');

  // Switch to Draft Analysis and change angle 2° -> 5° -> Undo 2° -> Redo 5°.
  const draft2: InspectionHistorySnapshot = {
    ...idleSnap,
    analysis: 'draft',
    surfaceAnalysisSettings: { ...DEFAULT_SURFACE_ANALYSIS_SETTINGS, draftAngle: 2 },
  };
  const draft5: InspectionHistorySnapshot = {
    ...idleSnap,
    analysis: 'draft',
    surfaceAnalysisSettings: { ...DEFAULT_SURFACE_ANALYSIS_SETTINGS, draftAngle: 5 },
  };
  inspState = recordInspectionHistoryChange(inspState, idleSnap);
  inspState = recordInspectionHistoryChange(inspState, draft2);
  inspState = recordInspectionHistoryChange(inspState, draft5);

  makeControls().replay(false);
  assert.equal(inspState.current.surfaceAnalysisSettings.draftAngle, 2);
  assert.equal(activeDoc, step2Doc);
  makeControls().replay(true);
  assert.equal(inspState.current.surfaceAnalysisSettings.draftAngle, 5);
  assert.equal(activeDoc, step2Doc);

  // Closing inspection completely restores normal 3D model document Undo/Redo.
  inspState = recordInspectionHistoryChange(inspState, idleSnap);
  makeControls().replay(false);
  assert.equal(activeDoc, step1Doc, 'after closing inspection view, Ctrl+Z resumes normal 3D document undo');
});

test('#1773: Spur gear & bevel gear NodeEditor fields disambiguate Teeth ("teeth", 6..200) from At Z ("z", mm) with zero key aliasing', () => {
  const gearNodes: StudioDoc['nodes'] = [
    { id: 'n0', kind: 'gear', module: 2, teeth: 20, faceWidth: 10, at: [0, 0, 0] } as unknown as StudioDoc['nodes'][number],
  ];
  const rawGearFields = editFields(gearNodes, 0);
  const normalizedGear = normalizeNodeEditorEditFields(gearNodes[0], rawGearFields);
  const augmentedGear = augmentNodeEditorFields(rawGearFields, gearNodes, 0, null);

  for (const fieldList of [normalizedGear, augmentedGear]) {
    const keys = fieldList.map(f => f.key);
    assert.equal(new Set(keys).size, keys.length, 'every gear NodeEditor field key must be unique (no duplicate "z")');
    const teethField = fieldList.find(f => f.label === 'Teeth');
    const atZField = fieldList.find(f => f.label === 'At Z');
    assert.ok(teethField && teethField.kind === 'number');
    assert.ok(atZField && atZField.kind === 'number');
    assert.equal(teethField.key, 'teeth');
    assert.deepEqual(teethField.integerRange, { min: 6, max: 200 });
    assert.equal(atZField.key, 'z');
    assert.equal(atZField.unit, 'mm');

    // Editing Teeth (20 -> 24) must NOT affect At Z (remains 0).
    const afterTeeth = teethField.set(gearNodes, 24);
    assert.equal(teethField.get(afterTeeth), 24);
    assert.equal(atZField.get(afterTeeth), 0);

    // Editing At Z (0 -> 15) must NOT affect Teeth (remains 24).
    const afterAtZ = atZField.set(afterTeeth, 15);
    assert.equal(teethField.get(afterAtZ), 24);
    assert.equal(atZField.get(afterAtZ), 15);
  }

  // Bevel gear also had duplicate key 'z' for Teeth and At Z.
  const bevelNodes: StudioDoc['nodes'] = [
    { id: 'n0', kind: 'bevel-gear', module: 2, teeth: 20, matingTeeth: 20, faceWidth: 10, at: [0, 0, 0] } as unknown as StudioDoc['nodes'][number],
  ];
  const normalizedBevel = normalizeNodeEditorEditFields(bevelNodes[0], editFields(bevelNodes, 0));
  const bevelKeys = normalizedBevel.map(f => f.key);
  assert.equal(new Set(bevelKeys).size, bevelKeys.length, 'every bevel-gear NodeEditor field key must be unique');
  assert.equal(normalizedBevel.find(f => f.label === 'Teeth')?.key, 'teeth');
  assert.equal(normalizedBevel.find(f => f.label === 'At Z')?.key, 'z');
});

test('#1773 real 3-step Undo/Redo round-trip: Gear z20->z24 re-edit after Bolt M6x20 pushes its own Undo step, keeping Bolt on 1st Undo and restoring z24 on 1st Redo', async () => {
  const catalogLoaded = loadAllStarterCatalogs(emptyDoc());
  assert.ok(!('error' in catalogLoaded), 'starter catalogs should load cleanly');
  let doc: StudioDoc = catalogLoaded.doc;

  const runCmd = (id: string, vals: Record<string, unknown> = {}, selBodies: number[] = []) => {
    const cmd = commands.find(c => c.id === id);
    assert.ok(cmd && cmd.build, `command ${id} must exist`);
    const ev = evaluateDoc(doc, 1);
    assert.equal(ev.ok, true, `eval before ${id} must succeed`);
    if (!ev.ok) throw new Error('eval failed');
    const ctx = {
      doc,
      bodies: ev.bodies,
      selection: { bodies: selBodies, faces: [], edges: [] },
      bearingAssembly: { root: doc, owner: 'base' },
    } as never;
    const def = cmd.defaults ? cmd.defaults(ctx) : {};
    return cmd.build(ctx, { ...def, ...vals });
  };

  // Build Spur Gear m2 z20 -> Stepped Shaft -> Bearing 6204 (on shaft) -> Coil Spring -> Bolt M6x20.
  doc = runCmd('gear', { m: 2, teeth: 20, b: 10 });
  doc = runCmd('shaft', {});
  doc = runCmd('bearing', {}, [1]);
  doc = runCmd('spring', {});
  const docBeforeBolt = doc;
  const docWithBoltZ20 = runCmd('fastener', {});
  const evalBeforeEdit = evaluateDoc(docWithBoltZ20, 2);
  assert.equal(evalBeforeEdit.ok, true);
  if (!evalBeforeEdit.ok) throw new Error('initial 5-feature eval must succeed');
  const initialBodyCount = evalBeforeEdit.bodies.length;
  assert.ok(initialBodyCount >= 5, `gear + shaft + bearing + spring + bolt should yield >= 5 bodies (got ${initialBodyCount})`);
  const gearVolZ20 = evalBeforeEdit.bodies[0]!.volume!;

  // Set up real commitStudioModel + adoptStudioDocument + docHistory stacks.
  doc = docWithBoltZ20;
  const docNow = { current: doc };
  const workOwnership = { current: createWorkOwnership<StudioDoc, StudioDoc>() };
  const workCompletion = { current: null as object | null };
  const replacement = { current: null };
  const undoFor = { current: null as StudioDocumentUndo | null };
  let undoStack: WorkHistory<StudioDoc>[] = [{ doc: docBeforeBolt, marker: null }];
  let redoStack: WorkHistory<StudioDoc>[] = [];
  const undoNow = { current: undoStack };
  const redoNow = { current: redoStack };
  let editNode: number | null = 0;

  const owner = {
    get doc() { return doc; },
    docNow,
    get acceptanceScope() { return workOwnership.current.scope; },
    replacement,
    workOwnership,
    workCompletion,
    undoFor,
    setToast: () => {},
  };
  const pushUndo = () => {
    undoFor.current = {
      entry: { doc: docNow.current, marker: null },
      scope: workOwnership.current.scope,
      base: doc,
      beforeInput: doc,
    };
  };
  const setDoc = (next: StudioDoc, whole = false) =>
    adoptStudioDocument(
      owner,
      {
        edit: { shownVariant: { current: null }, discardRoute: { current: () => {} }, routeAcceptedHandoff: { current: null } },
        history: {
          clipboard: { current: null },
          clearBodyClipboard: () => {},
          setUndo: update => {
            undoStack = typeof update === 'function' ? update(undoStack) : update;
            undoNow.current = undoStack;
          },
          setRedo: update => {
            redoStack = typeof update === 'function' ? update(redoStack) : update;
            redoNow.current = redoStack;
          },
        },
        install: {
          referenceProblems: { current: new WeakMap() },
          setDocState: nextDoc => { doc = nextDoc; },
        },
      },
      next,
      whole,
    );

  // Re-edit Spur Gear (index 0) Teeth 20 -> 24 via normalized NodeEditor field + real createHistoryFeatureApply.
  const gearFields = normalizeNodeEditorEditFields(doc.nodes[0], editFields(doc.nodes, 0));
  const teethField = gearFields.find(f => f.key === 'teeth' && f.kind === 'number');
  assert.ok(teethField && teethField.kind === 'number');
  const editedNodes = teethField.set(doc.nodes, 24);
  assert.equal((editedNodes[0] as { teeth?: number }).teeth, 24);

  const scopeToken = {};
  const openToken = {};
  let rev = 10;
  const applyHistoryEdit = createHistoryFeatureApply({
    model: { doc, evaluated: doc, editNode: 0, fresh: true, busy: false },
    owner: {
      document: () => docNow.current,
      evaluated: () => doc,
      marker: () => null,
      variant: () => null,
      scope: () => scopeToken,
      worker: () => 1,
      open: () => openToken,
    },
    worker: {
      engine: {
        evaluate: async (candidate, r) => evaluateDoc(candidate, r),
        part: async (candidate, r) => evaluateDoc(candidate, r) as never,
      },
      nextRevision: () => rev++,
    },
    changes: {
      canChangeDocument: () => true,
      commit: next => commitStudioModel({
        next,
        mode: { capture: true, whole: false, authored: false },
        source: { doc, marker: null, bodies: evalBeforeEdit.bodies, evaluated: () => doc },
        changes: {
          canChangeDocument: () => true,
          pushUndo,
          setDoc,
          setMarker: () => {},
          setDirty: () => {},
          setEditNode: idx => { editNode = idx; },
          retireBodies: () => {},
          setSelection: () => {},
          setToast: () => {},
        },
      }),
      applyRoundedInsetEdit: () => false,
      stageFeatureCandidate: () => {},
    },
  });

  const applyErr = await applyHistoryEdit(editedNodes, () => true);
  assert.equal(applyErr, undefined, 'gear z20 -> z24 history apply must succeed without error');
  assert.equal(editNode, null, 'NodeEditor must close on successful Apply');
  assert.equal((doc.nodes[0] as { teeth?: number }).teeth, 24, 'committed doc must have gear teeth = 24');
  assert.equal(undoStack.length, 2, 'gear re-edit must push its own undo entry on top of Bolt M6x20');
  assert.equal(redoStack.length, 0);

  const evalAfterEdit = evaluateDoc(doc, 3);
  assert.equal(evalAfterEdit.ok, true);
  if (!evalAfterEdit.ok) throw new Error('post-edit eval must succeed');
  assert.equal(evalAfterEdit.bodies.length, initialBodyCount);
  const gearVolZ24 = evalAfterEdit.bodies[0]!.volume!;
  assert.ok(gearVolZ24 > gearVolZ20 * 1.3, `gear z24 volume (${gearVolZ24}) should be significantly larger than z20 (${gearVolZ20})`);

  // Verify Undo label describes the gear edit, NOT Bolt M6x20.
  const undoLabelKo = describeHistoryAction(undoStack.at(-1)!.doc, doc, 'ko');
  assert.doesNotMatch(undoLabelKo, /볼트·너트/, `1st Undo label must describe gear edit, got "${undoLabelKo}"`);

  // Wire createStudioHistoryControls (same path as Ctrl+Z and top toolbar Undo/Redo buttons).
  const makeControls = () => createStudioHistoryControls({
    document: {
      current: doc,
      undo: undoStack,
      redo: redoStack,
      currentUndo: undoNow,
      currentRedo: redoNow,
      replay(forward) {
        if (!forward) {
          const prev = undoNow.current.at(-1);
          if (!prev) return;
          redoStack = [...redoNow.current, { doc, marker: null }];
          undoStack = undoNow.current.slice(0, -1);
          redoNow.current = redoStack;
          undoNow.current = undoStack;
          doc = prev.doc;
          docNow.current = doc;
        } else {
          const next = redoNow.current.at(-1);
          if (!next) return;
          undoStack = [...undoNow.current, { doc, marker: null }];
          redoStack = redoNow.current.slice(0, -1);
          undoNow.current = undoStack;
          redoNow.current = redoStack;
          doc = next.doc;
          docNow.current = doc;
        }
      },
    },
    sketch: { editing: false, availability: null, replay: () => {} },
    cage: null,
    skeleton: null,
    featureDraft: null,
  });

  // 1st Undo: restores Gear z=20 while keeping Bolt M6x20 (all 6 bodies) intact, and enables Redo!
  makeControls().replay(false);
  assert.equal((doc.nodes[0] as { teeth?: number }).teeth, 20, '1st Undo must restore gear teeth to 20');
  assert.equal(doc.nodes.length, docWithBoltZ20.nodes.length, '1st Undo must NOT delete Bolt M6x20');
  assert.equal(makeControls().redo.disabled, false, 'Redo must be enabled after 1st Undo');
  const evalAfterUndo1 = evaluateDoc(doc, 4);
  assert.equal(evalAfterUndo1.ok, true);
  if (evalAfterUndo1.ok) assert.equal(evalAfterUndo1.bodies.length, initialBodyCount, 'all bodies including Bolt M6x20 must remain after 1st Undo');

  // 1st Redo: restores Gear z=24 with Bolt M6x20 intact!
  makeControls().replay(true);
  assert.equal((doc.nodes[0] as { teeth?: number }).teeth, 24, '1st Redo must restore gear teeth to 24');
  assert.equal(doc.nodes.length, docWithBoltZ20.nodes.length, 'Bolt M6x20 must remain intact after 1st Redo');
  const evalAfterRedo1 = evaluateDoc(doc, 5);
  assert.equal(evalAfterRedo1.ok, true);
  if (evalAfterRedo1.ok) assert.equal(evalAfterRedo1.bodies.length, initialBodyCount);

  // 2nd Undo (1st reverts z24->z20, 2nd reverts Bolt M6x20): confirms clean stack boundary.
  makeControls().replay(false);
  assert.equal((doc.nodes[0] as { teeth?: number }).teeth, 20);
  const boltUndoLabelKo = describeHistoryAction(undoStack.at(-1)!.doc, doc, 'ko');
  assert.match(boltUndoLabelKo, /볼트·너트/, '2nd Undo should now target Bolt M6x20');
  makeControls().replay(false);
  assert.equal(doc.nodes.length, docBeforeBolt.nodes.length, '2nd Undo removes Bolt M6x20 cleanly');
});

test('#2053: Spur gear z20 -> z24 re-edit updates timeline chip label immediately, Enter key commits numeric NodeEditor input, and draft/committed Undo -> Redo round-trips cleanly', () => {
  const gearCmd = commands.find(c => c.id === 'gear');
  assert.ok(gearCmd && gearCmd.build);
  const empty = emptyDoc();
  const baseCtx = {
    doc: empty,
    bodies: [],
    selection: { bodies: [], faces: [], edges: [] },
    bearingAssembly: { root: empty, owner: 'base' },
  } as never;
  const docZ20 = gearCmd.build(baseCtx, { ...(gearCmd.defaults?.(baseCtx) ?? {}), m: 2, teeth: 20, b: 10 });

  // Initial timeline chip label in Korean is '스퍼 기어 m2 z20'.
  const chipZ20 = buildHistoryChipSummary(docZ20, 0, docZ20.nodes.length, 'ko');
  assert.equal(chipZ20.label, '스퍼 기어 m2 z20');

  // Re-edit Teeth 20 -> 24 via normalized NodeEditor field: timeline chip updates immediately to '스퍼 기어 m2 z24'.
  const gearFields = normalizeNodeEditorEditFields(docZ20.nodes[0], editFields(docZ20.nodes, 0));
  const teethField = gearFields.find(f => f.key === 'teeth' && f.kind === 'number');
  assert.ok(teethField && teethField.kind === 'number');
  const nodesZ24 = teethField.set(docZ20.nodes, 24);
  const docZ24: StudioDoc = { ...docZ20, nodes: nodesZ24 };
  const chipZ24 = buildHistoryChipSummary(docZ24, 0, docZ24.nodes.length, 'ko');
  assert.equal(chipZ24.label, '스퍼 기어 m2 z24');

  // Layer A: Uncommitted NodeEditor draft supports BOTH Ctrl+Z (24 -> 20) AND Ctrl+Shift+Z Redo (20 -> 24).
  let draftTeeth = 24;
  let draftDirty = true;
  let draftCanRedo = false;
  const makeDraftControls = () =>
    createStudioHistoryControls({
      document: {
        current: docZ20,
        undo: [],
        redo: [],
        replay: () => {},
      },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
      featureDraft: (draftDirty || draftCanRedo)
        ? {
            dirty: draftDirty,
            canRedo: draftCanRedo,
            undo: () => {
              draftTeeth = 20;
              draftDirty = false;
              draftCanRedo = true;
            },
            redo: () => {
              draftTeeth = 24;
              draftDirty = true;
              draftCanRedo = false;
            },
          }
        : null,
    });
  assert.equal(makeDraftControls().undo.disabled, false);
  makeDraftControls().replay(false);
  assert.equal(draftTeeth, 20);
  assert.equal(makeDraftControls().redo.disabled, false, 'Redo button must enable after undoing a NodeEditor draft');
  makeDraftControls().replay(true);
  assert.equal(draftTeeth, 24, 'Ctrl+Shift+Z Redo must restore 24 teeth on undone draft');

  // Layer B: NodeEditor numeric <input> onKeyDown must not swallow Enter before NodeEditor container apply().
  const nodeEditorSrc = readFileSync(resolve('src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(
    nodeEditorSrc,
    /e\.key === 'Enter' \|\| e\.code === 'Enter' \|\| e\.code === 'NumpadEnter'/,
    'NodeEditor numeric input must allow Enter / NumpadEnter to reach container apply handler',
  );
});

test('Structural Frame re-edit skips per-keystroke background preview pileup, keeps in-flight apply cancellable via Ctrl+Z, and localizes concentric radii in Cut List', () => {
  const basePreviewState = {
    sameDraftScope: true,
    suppressed: false,
    changed: true,
    ordinaryLocked: false,
    hasInvalidNumber: false,
    hasLengthProblem: false,
    hasExprDraft: false,
  };
  assert.equal(
    shouldEvaluateNodeEditorPreview({ ...basePreviewState, nodeKind: 'frame' }),
    false,
    'Multi-member structural frame re-edit must not queue debounced background boolean jobs on every keystroke',
  );
  assert.equal(
    shouldEvaluateNodeEditorPreview({ ...basePreviewState, nodeKind: 'extrude' }),
    true,
  );

  assert.equal(
    formatCutListSectionLabel('rect-tube 50 × 40 × 3, ro 6, ri 3 (concentric)', 'ko'),
    '사각 강관 50 × 40 × 3, 외측 R6, 내측 R3 (동심)',
  );
  assert.equal(
    formatCutListSectionLabel('rect-tube 50 × 40 × 3, ro 6, ri 3 (concentric)', 'en'),
    'Rect tube 50 × 40 × 3, ro 6, ri 3 (concentric)',
  );

  const nodeEditorSrc = readFileSync(resolve('src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(
    nodeEditorSrc,
    /dirty:\s*hasDirtyDraft\s*\|\|\s*hasActiveApplyPending/,
    'NodeEditor must expose in-flight apply as cancellable via Ctrl+Z / Reset',
  );
});

test('inspection view Undo never severs document modeling history and section changes label as section view', () => {
  const before = baseDoc();
  const afterExtrude = withNode(before, { kind: 'extrude', sketch: { points: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true }, height: 12 } as never);
  let activeDoc: StudioDoc = afterExtrude;
  const undoStack: { doc: StudioDoc }[] = [{ doc: before }];
  const redoStack: { doc: StudioDoc }[] = [];

  // When a pure display inspection mode (`zebra` / `curvature`) is active with guardWhenEmpty=false
  // and its local stack is empty, Undo MUST remain enabled and fall through to modeling history (#1962).
  const controls = createStudioHistoryControls({
    document: {
      current: activeDoc,
      undo: undoStack,
      redo: redoStack,
      replay(forward: boolean) {
        if (!forward) {
          const prev = undoStack.pop();
          if (prev) {
            redoStack.push({ doc: activeDoc });
            activeDoc = prev.doc;
          }
        } else {
          const next = redoStack.pop();
          if (next) {
            undoStack.push({ doc: activeDoc });
            activeDoc = next.doc;
          }
        }
      },
    },
    sketch: { editing: false, availability: null, replay: () => {} },
    cage: null,
    skeleton: null,
    inspection: {
      active: true,
      guardWhenEmpty: false,
      availability: { undo: false, redo: false },
      undo: () => assert.fail('must not consume inspection undo when inspection stack is empty'),
      redo: () => assert.fail('must not consume inspection redo when inspection stack is empty'),
    },
  });

  assert.equal(controls.undo.disabled, false, 'Top-toolbar Undo must remain enabled for document modeling history');
  controls.replay(false);
  assert.equal(activeDoc, before, 'Undo must step back into modeling history');

  const sectionBefore = { ...before, drawing: { sheet: 'A4', sections: [] } } as unknown as StudioDoc;
  const sectionAfter = { ...before, drawing: { sheet: 'A4', sections: [{ id: 'A', view: 'top', at: 16 }] } } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(sectionBefore, sectionAfter, 'ko'), '단면도');
  assert.equal(describeHistoryAction(sectionBefore, sectionAfter, 'en'), 'section view');
});
