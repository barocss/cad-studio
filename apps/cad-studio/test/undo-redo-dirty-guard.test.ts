import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { commands } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { STARTER_DRIVE_ROWS } from '../src/app/starterCatalogs';
import { adoptStudioDocument, type StudioDocumentUndo } from '../src/state/studioDocumentAdoption';
import { commitStudioModel } from '../src/state/studioModelCommit';
import { createWorkOwnership, type WorkHistory } from '../src/state/workOwnership';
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
