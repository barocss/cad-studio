import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server.edge';
import { commands, DRAFT_EDIT, OFFSET_FACE_EDIT, PIVOT_FACE, type Command, type Ctx } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Active } from '../src/app/commandState';
import {
  compactHudSteps,
  isZeroDeltaCommandNeutral,
  isZeroDeltaNeutralField,
} from '../src/app/commandZeroNeutral';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { saveStudioLocale } from '../src/i18n/studioI18n';
import type { EngineClient } from '../src/engine/client';
import { useCommandPreview } from '../src/state/useCommandPreview';
import { createValueStore } from '../src/state/valueStore';
import { Hud } from '../src/ui/Hud';

(globalThis as { window?: unknown }).window ??= globalThis;

function withLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const mem = new Map<string, string>();
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mockStorage });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: mockStorage, setTimeout, clearTimeout },
  });
  saveStudioLocale(locale);
  try {
    return fn();
  } finally {
    saveStudioLocale('en');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLs });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
  }
}

function buildBoxFixture(): { doc: StudioDoc; ctx: Ctx } {
  const doc: StudioDoc = {
    format: 'barocss-cad-v1',
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [40, 20] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 10 },
    ],
    outputs: { main: { node: 1, side: 'solid' } },
    nextId: 2,
  };
  const evaluated = evaluateDoc(doc, 0);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) throw new Error('expected valid box fixture');
  const ctx: Ctx = {
    doc,
    bodies: evaluated.bodies,
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
  };
  return { doc, ctx };
}

test('isZeroDeltaCommandNeutral covers full command matrix at 0 / identity without swallowing negative or invalid inputs', () => {
  const { ctx } = buildBoxFixture();
  const cylCtx: Ctx = {
    ...ctx,
    bodies: [
      {
        ...ctx.bodies[0]!,
        mesh: {
          ...ctx.bodies[0]!.mesh,
          faces: [
            {
              ...ctx.bodies[0]!.mesh.faces[0]!,
              exact: { kind: 'cylinder', c: [0, 0, 0], a: [0, 0, 1], r: 6, out: 1 },
            },
          ],
        },
      },
    ],
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
  };

  const neutralCases: readonly { id: string; values: Record<string, string | number>; ctx?: Ctx }[] = [
    { id: 'offset-face', values: { d: 0, offsetMode: 'distance' } },
    { id: OFFSET_FACE_EDIT, values: { d: 0, offsetMode: 'distance' } },
    { id: 'transform-face', values: { mode: 'normal-offset', distance: 0 } },
    { id: 'transform-face', values: { mode: 'translate', dx: 0, dy: 0, dz: 0 } },
    { id: 'transform-face', values: { mode: 'rotate', angle: 0 } },
    { id: 'transform-face', values: { mode: 'resize-cylinder', radius: 6 }, ctx: cylCtx },
    { id: 'transform-face', values: { mode: 'resize-cylinder', radius: 0 }, ctx: cylCtx },
    { id: 'direct-move-edge', values: { mode: 'slide', distance: 0 } },
    { id: 'direct-move-edge', values: { mode: 'tilt', angle: 0 } },
    { id: 'direct-move-edge', values: { mode: 'translate', dx: 0, dy: 0, dz: 0 } },
    { id: 'extrude', values: { h: 0, op: 'new', depth: 'distance' } },
    { id: 'extrude', values: { h: 0, op: 'join', depth: 'distance' } },
    { id: 'extrude', values: { h: 0, op: 'cut', depth: 'distance' } },
    { id: 'extrude', values: { h: 5, h2: 0, op: 'join', direction: 'two-sided', depth: 'distance' } },
    { id: 'thin-extrude', values: { wallThickness: 2, h: 0, extent: 'blind' } },
    { id: 'surface-extrude', values: { distance: 0, direction: 'one' } },
    { id: 'revolve', values: { deg: 0, direction: 'one-side' } },
    { id: 'surface-revolve', values: { angle: 0, direction: 'one' } },
    { id: 'fillet', values: { radius: 0 } },
    { id: 'face-fillet', values: { r: 0 } },
    { id: 'chamfer', values: { distance: 0 } },
    { id: 'draft', values: { deg: 0, sides: 'one' } },
    { id: DRAFT_EDIT, values: { deg: 0, sides: 'one' } },
    { id: PIVOT_FACE, values: { deg: 0 } },
    { id: 'shell', values: { t: 0, wallMode: 'uniform' } },
    { id: 'thicken', values: { t: 0 } },
    { id: 'extend-surface', values: { distance: 0 } },
    { id: 'ruled-surface', values: { length: 0 } },
    { id: 'sheet-flange', values: { length: 0, angle: 90 } },
    { id: 'sheet-flange', values: { length: 20, angle: 0 } },
    { id: 'surface-emboss', values: { mode: 'emboss', depth: 0 } },
    { id: 'text-relief', values: { depth: 0 } },
    { id: 'profile-relief', values: { depth: 0 } },
    { id: 'face-dome', values: { height: 0 } },
  ];

  for (const c of neutralCases) {
    const active = {
      cmd: { id: c.id } as Command,
      ctx: c.ctx ?? ctx,
      values: c.values,
    };
    assert.equal(
      isZeroDeltaCommandNeutral(active),
      true,
      `expected ${c.id} with ${JSON.stringify(c.values)} to be zero-delta neutral`,
    );
  }

  // Non-zero, empty, negative-unsigned, or out-of-range inputs (plus 0 mm Copy Surface) must NOT be classified as neutral
  assert.equal(isZeroDeltaNeutralField('offset-surface', 'distance', { distance: 0 }), false);
  assert.equal(isZeroDeltaNeutralField('offset-face', 'd', { d: 2, offsetMode: 'distance' }), false);
  assert.equal(isZeroDeltaNeutralField('offset-face', 'd', { d: 0, offsetMode: 'to-plane' }), false);
  assert.equal(isZeroDeltaNeutralField('offset-face', 'd', { d: '' }), false);
  assert.equal(isZeroDeltaNeutralField('fillet', 'radius', { radius: -1 }), false);
  assert.equal(isZeroDeltaNeutralField('chamfer', 'distance', { distance: -0.5 }), false);
  assert.equal(isZeroDeltaNeutralField('extrude', 'h', { h: -4, op: 'cut', depth: 'distance' }), false);
  assert.equal(isZeroDeltaNeutralField('draft', 'deg', { deg: 50 }), false);
  assert.equal(isZeroDeltaNeutralField('transform-face', 'radius', { mode: 'resize-cylinder', radius: 8 }, cylCtx), false);
});

test('useCommandPreview and Hud hold clean unchanged neutral state at 0 mm / 0° even when not dragging', async () => {
  const { ctx } = buildBoxFixture();
  const offsetFaceCmd = commands.find(c => c.id === 'offset-face')!;
  const filletCmd = commands.find(c => c.id === 'fillet')!;
  const draftCmd = commands.find(c => c.id === 'draft')!;

  let engineCalls = 0;
  const mockEngine = {
    preview: async () => {
      engineCalls++;
      return { ok: false, error: { title: 'Should never be called at 0', hint: '', detail: '' } };
    },
  } as unknown as EngineClient;

  const store = createValueStore<Active | null>(null);
  const previewFor = { current: null as string | null };
  let previewHook!: ReturnType<typeof useCommandPreview>;
  function Harness() {
    previewHook = useCommandPreview({
      command: { activeStore: store, bearingRootCurrent: true },
      worker: { engine: mockEngine, nextRevision: () => 1, currentBearingDoc: () => ctx.doc },
      result: { setPreviewBodies() {}, previewFor },
    });
    return null;
  }
  renderToString(createElement(Harness));
  const unwatch = previewHook.watch();

  withLocale('ko', () => {
    for (const [cmd, zeroValues] of [
      [offsetFaceCmd, { d: 0, offsetMode: 'distance' }],
      [filletCmd, { ...filletCmd.defaults!(ctx), radius: 0 }],
      [draftCmd, { ...draftCmd.defaults!(ctx), deg: 0 }],
    ] as const) {
      store.set({
        cmd,
        ctx: cmd.id === 'fillet'
          ? { ...ctx, selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } }
          : ctx,
        values: zeroValues,
        preview: 'busy',
        ...(cmd.id === 'fillet' ? { fillet: { type: 'edge', radiusMode: 'constant' } } : {}),
      });

      const settled = store.get()!;
      assert.equal(settled.preview, 'input', `${cmd.id} at 0 must settle on neutral 'input', not 'error'`);
      assert.equal(settled.error, undefined, `${cmd.id} at 0 must have zero error`);
      assert.equal(engineCalls, 0, `${cmd.id} at 0 must not invoke kernel preview`);

      const koHtml = renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(Hud, {
            store,
            onChange() {},
            onApply() {},
            onCancel() {},
            onBoxPreset: () => false,
            onHoleOptions: () => false,
          }),
        ),
      );
      assert.match(koHtml, /변경 없음/, `${cmd.id} at 0 must show '변경 없음' status pill in KO`);
      assert.doesNotMatch(koHtml, /거부됨|refused|aria-invalid="true"/, `${cmd.id} at 0 must render zero error/invalid markers`);
      assert.doesNotMatch(koHtml, /material added|material taken off|give it a distance|Outward/, `${cmd.id} must not render verbose English prose`);
    }
  });

  unwatch();
});

test('compactHudSteps strips parenthetical explanatory prose and Hud keeps .hud-fields above dynamic scope/result blocks', () => {
  const compactedPlus = compactHudSteps(
    'offset-face',
    [
      { label: 'Face', text: 'Top end · n1.top · Outward +Z', done: true },
      { label: 'Move', text: '2.5 mm out (material added)', done: true },
    ],
    { d: 2.5 },
  );
  assert.deepEqual(compactedPlus, [
    { label: 'Face', text: 'n1.top', done: true },
    { label: 'Move', text: '+2.5 mm', done: true },
  ]);

  const compactedMinus = compactHudSteps(
    'offset-face',
    [
      { label: 'Face', text: 'Side 2 · n1.side2 · Outward −Y', done: true },
      { label: 'Move', text: '3 mm in (material taken off)', done: true },
    ],
    { d: -3 },
  );
  assert.deepEqual(compactedMinus, [
    { label: 'Face', text: 'Side 2 · n1.side2', done: true },
    { label: 'Move', text: '−3 mm', done: true },
  ]);

  const compactedZero = compactHudSteps(
    'offset-face',
    [
      { label: 'Face', text: 'Side 2 · n1.side2 · Outward +X', done: true },
      { label: 'Move', text: 'give it a distance (out +, in −)', done: false },
    ],
    { d: 0 },
  );
  assert.deepEqual(compactedZero, [
    { label: 'Face', text: 'Side 2 · n1.side2', done: true },
    { label: 'Move', text: '0 mm', done: false },
  ]);

  const hudSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/Hud.tsx'), 'utf8');
  const fieldsIdx = hudSrc.indexOf('<div className="hud-fields">');
  const scopeIdx = hudSrc.indexOf("aria-label={view.filletScope ? 'Fillet scope' : 'Chamfer scope'}");
  const extrudeResIdx = hudSrc.indexOf('aria-label="Extrude result"');
  assert.ok(fieldsIdx > 0 && scopeIdx > fieldsIdx && extrudeResIdx > fieldsIdx, '.hud-fields must precede dynamic Fillet scope and Extrude result blocks to prevent vertical layout jitter');

  // #575: Fillet/Chamfer HUD must omit redundant hud.pickedNativeEdges row when HudAllEdgesScopeBar already displays the edge count
  assert.match(hudSrc, /const hasPrimaryEdgeCounter = active\.fillet\?\.type === 'edge' \|\| active\.cmd\.id === 'chamfer'/);
  assert.match(hudSrc, /const showPickedNativeRow = !hasPrimaryEdgeCounter/);
});

test('QA Wave 15D (#586): Escape dismisses active surface prerequisite/guidance notices from both viewport and control focus', async () => {
  const { dispatchKey } = await import('../src/app/useStudioKeyboard');

  let dismissed = 0;
  let clearedSelection = 0;
  const makeBindings = () => ({
    dialog: {
      blocked: false,
      paletteOpen: false,
      openPalette: () => {},
      closePalette: () => {},
      openHelp: () => {},
      dismissInspection: () => false,
    },
    model: {
      doc: { version: 1 as const, units: 'mm' as const, nodes: [] },
      evaluated: { version: 1 as const, units: 'mm' as const, nodes: [] },
      bodiesFor: null,
      bodies: [],
      marker: null,
      clipboard: { current: null },
      chatSelection: { current: null },
      selection: { faces: [], edges: [], bodies: [] },
      directSelection: [],
      canChange: () => true,
      commit: () => true,
      commitDirect: () => {},
      deleteSelection: () => {},
      clearSelection: () => { clearedSelection++; },
      fit: () => {},
      notice: () => {},
    },
    drawing: false,
    save: () => {},
    replayHistory: () => {},
    command: { active: null, start: () => {}, apply: () => {}, cancel: () => {}, repeat: () => {} },
    sketch: { current: null, update: () => {}, finish: () => {}, cancelAction: () => false, applyAction: () => false },
    measurement: { active: false, canFocus: false, focus: () => {}, clear: () => {} },
    escape: {
      hasDirectCandidate: () => false,
      discardDirectCandidate: () => {},
      invalidateProjection: () => {},
      cancelSectionFacePick: () => false,
      cancelArmedCommand: () => false,
      dismissNotice: () => { dismissed++; return true; },
    },
  });

  // 1. Escape on viewport dismisses non-inputPick guidance notice (e.g. Sew / Patch notice) before clearing selection
  let prevented = false;
  dispatchKey(
    {
      key: 'Escape',
      code: 'Escape',
      defaultPrevented: false,
      isComposing: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      target: null,
      preventDefault: () => { prevented = true; },
    } as unknown as KeyboardEvent,
    makeBindings(),
  );
  assert.equal(dismissed, 1, 'Escape must dismiss active guidance notice');
  assert.equal(clearedSelection, 0, 'Escape must not fall through to clearSelection when dismissing a notice');
  assert.equal(prevented, true);

  // 2. Escape when focus sits on an inspector/panel control button also dismisses the guidance notice while blurring
  let blurred = false;
  const fakeButton = {
    tagName: 'BUTTON',
    getAttribute: () => null,
    closest: (sel: string) => (sel === '[data-focus-scope]' ? { getAttribute: () => 'inspector' } : null),
    blur: () => { blurred = true; },
    ownerDocument: { querySelector: () => null },
  };
  dispatchKey(
    {
      key: 'Escape',
      code: 'Escape',
      defaultPrevented: false,
      isComposing: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      target: fakeButton,
      preventDefault: () => {},
    } as unknown as KeyboardEvent,
    makeBindings(),
  );
  assert.equal(blurred, true, 'Focused control button must blur to viewport on Escape');
  assert.equal(dismissed, 2, 'Escape from focused ribbon/panel button must also dismiss active guidance notice');
});
