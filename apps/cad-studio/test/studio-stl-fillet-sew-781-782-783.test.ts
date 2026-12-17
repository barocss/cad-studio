import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Ctx, Selection } from '@barocss/cad-model/app/commands';
import type { DirectGeometry } from '@barocss/cad-model/engine/direct';
import { downloadBytes, resetDownloadQueueForTest } from '../src/ui/files';
import { CLEAR_ALL_FILLET_EDGES, createStudioFilletPicking } from '../src/app/studioFilletPicking';
import {
  collectSelectableDirectIds,
  collectVisibleDirectSurfaceIds,
  MAX_SEW_SURFACE_SELECTION,
} from '../src/app/directSurfaceSelection';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';
import { t as studioT } from '../src/i18n/studioI18n';
import type { Active } from '../src/app/commandState';

test('#781: downloadBytes attaches anchor to document.body and staggers burst downloads (.stl + .source.json)', () => {
  resetDownloadQueueForTest();

  const origDoc = globalThis.document;
  const origUrl = globalThis.URL;
  const origSetTimeout = globalThis.setTimeout;
  const origDateNow = Date.now;

  const events: Array<{ kind: string; name?: string; delay?: number; appended?: boolean }> = [];
  const scheduled: Array<{ fn: () => void; delay: number }> = [];
  let now = 10_000;
  let urlSeq = 0;

  const body = {
    children: new Set<unknown>(),
    appendChild(node: { parentNode?: unknown }) {
      node.parentNode = body;
      this.children.add(node);
      return node;
    },
    removeChild(node: { parentNode?: unknown }) {
      this.children.delete(node);
      node.parentNode = null;
      return node;
    },
  };

  (globalThis as unknown as { document: unknown }).document = {
    body,
    createElement(tag: string) {
      assert.equal(tag, 'a');
      const el = {
        href: '',
        download: '',
        rel: '',
        style: { display: '' },
        parentNode: null as unknown,
        click() {
          events.push({
            kind: 'click',
            name: el.download,
            appended: body.children.has(el),
          });
        },
      };
      return el;
    },
  };

  (globalThis as unknown as { URL: unknown }).URL = {
    createObjectURL() {
      return `blob:test-${++urlSeq}`;
    },
    revokeObjectURL(url: string) {
      events.push({ kind: 'revoke', name: url });
    },
  };

  (globalThis as unknown as { setTimeout: unknown }).setTimeout = (fn: () => void, delay?: number) => {
    scheduled.push({ fn, delay: delay ?? 0 });
    return scheduled.length;
  };
  Date.now = () => now;

  try {
    downloadBytes(new Uint8Array([1, 2, 3]), 'bracket.stl', 'model/stl');
    downloadBytes(new Uint8Array([4, 5, 6]), 'bracket.source.json', 'application/json');

    // First download runs synchronously and is attached to document.body during click.
    assert.equal(events.filter(e => e.kind === 'click').length, 1);
    assert.deepEqual(events[0], { kind: 'click', name: 'bracket.stl', appended: true });
    assert.equal(body.children.size, 0);

    // Second download is staggered (150ms) and first revoke is scheduled well after (10_000ms).
    const staggerTask = scheduled.find(task => task.delay === 150);
    const revokeTask = scheduled.find(task => task.delay === 10_000);
    assert.ok(staggerTask, 'Expected second burst download to be staggered by 150ms');
    assert.ok(revokeTask, 'Expected Blob URL revocation to be delayed by 10_000ms');

    staggerTask.fn();
    assert.deepEqual(
      events.filter(e => e.kind === 'click'),
      [
        { kind: 'click', name: 'bracket.stl', appended: true },
        { kind: 'click', name: 'bracket.source.json', appended: true },
      ],
    );
    assert.equal(body.children.size, 0);
  } finally {
    Date.now = origDateNow;
    (globalThis as unknown as { setTimeout: unknown }).setTimeout = origSetTimeout;
    (globalThis as unknown as { URL: unknown }).URL = origUrl;
    (globalThis as unknown as { document: unknown }).document = origDoc;
    resetDownloadQueueForTest();
  }
});

test('#782: CLEAR_ALL_FILLET_EDGES clears all picked edges atomically and FilletPickedEdges wires rejected-edge guidance', () => {
  const doc = { nodes: [] } as unknown as Ctx['doc'];
  const initialSelection: Selection = {
    faces: [],
    edges: [
      { body: 0, edge: 1 },
      { body: 0, edge: 2 },
    ],
    bodies: [],
  };
  const context = { doc, bodies: [], selection: initialSelection } as unknown as Ctx;
  let active: Active | null = {
    cmd: { id: 'fillet' } as Active['cmd'],
    ctx: context,
    values: { radius: 50 },
    preview: 'error',
    fillet: { type: 'edge', radiusMode: 'constant' },
  };
  let selected: Selection = initialSelection;
  let retired = 0;
  let clearedApply = 0;

  const picking = createStudioFilletPicking({
    doc,
    evaluated: doc,
    context,
    sourceIsCurrent: () => true,
    ownsEvaluatedSource: () => true,
    shownBodies: () => [],
    current: () => active,
    retire: () => { retired += 1; },
    clearApply: () => { clearedApply += 1; },
    set: next => { active = next; },
    select: next => { selected = next; },
    notice: () => {},
    setRequest: () => {},
  });

  picking.removeFilletEdge(active, CLEAR_ALL_FILLET_EDGES);

  assert.equal(retired, 1);
  assert.equal(clearedApply, 1);
  assert.deepEqual(selected, { faces: [], edges: [], bodies: [] });
  assert.ok(active);
  assert.equal(active.ctx.selection.edges.length, 0);
  assert.equal(active.preview, 'busy');
  assert.equal(active.error, undefined);

  const uiSource = readFileSync(
    resolve(import.meta.dirname, '../src/ui/FilletPickedEdges.tsx'),
    'utf8',
  );
  assert.match(uiSource, /data-fillet-rejected-edges="true"/);
  assert.match(uiSource, /data-fillet-clear-edges="true"/);
  assert.match(uiSource, /CLEAR_ALL_FILLET_EDGES/);
  assert.ok(studioT('ko', 'fillet.clearPickedEdges', { count: 2 }).includes('2'));
});

test('#783: Ctrl+A selects visible direct surfaces (up to 64), BrowserGeometryRows exposes select-all button, and ko pickAll label is disambiguated', () => {
  const objects = [
    { id: 'surf-1', name: 'S1', kind: 'surface' },
    { id: 'surf-2', name: 'S2', kind: 'surface', hidden: true },
    { id: 'surf-3', name: 'S3', kind: 'surface' },
    { id: 'curve-1', name: 'C1', kind: 'curve' },
  ];
  const direct = { objects } as unknown as DirectGeometry;

  assert.deepEqual(collectVisibleDirectSurfaceIds(direct), ['surf-1', 'surf-3']);
  assert.deepEqual(collectSelectableDirectIds(direct), ['surf-1', 'surf-3']);

  // Respects Sew's 64-surface cap.
  const manyDirect = {
    objects: Array.from({ length: 80 }, (_, idx) => ({
      id: `s-${idx}`,
      name: `S${idx}`,
      kind: 'surface',
    })),
  } as unknown as DirectGeometry;
  assert.equal(collectVisibleDirectSurfaceIds(manyDirect).length, MAX_SEW_SURFACE_SELECTION);

  // Ctrl+A dispatches selection-only commitDirect(doc.direct, ids) in modeling mode.
  let committedDirect: DirectGeometry | null = null;
  let committedSel: string[] | null = null;
  let prevented = false;
  const doc = { nodes: [], direct } as unknown as Ctx['doc'];

  const bindings: KeyboardBindings = {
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
      selection: { faces: [], edges: [], bodies: [] },
      directSelection: [],
      canChange: () => true,
      commit: () => true,
      commitDirect: (next, sel) => {
        committedDirect = next;
        committedSel = sel;
      },
      deleteSelection: () => {},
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
    measurement: {
      active: false,
      canFocus: false,
      focus: () => {},
      clear: () => {},
    },
    escape: {
      hasDirectCandidate: () => false,
      discardDirectCandidate: () => {},
      invalidateProjection: () => {},
      cancelSectionFacePick: () => false,
    },
  };

  dispatchKey(
    {
      key: 'a',
      code: 'KeyA',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      repeat: false,
      defaultPrevented: false,
      isComposing: false,
      target: null,
      preventDefault: () => { prevented = true; },
    } as unknown as KeyboardEvent,
    bindings,
  );

  assert.equal(prevented, true);
  assert.equal(committedDirect, direct);
  assert.deepEqual(committedSel, ['surf-1', 'surf-3']);

  // Korean viewport.pickAll must not say '전체 선택' (Select All).
  assert.equal(studioT('ko', 'viewport.pickAll'), '필터: 전체');
  assert.notEqual(studioT('ko', 'viewport.pickAll'), '전체 선택');

  // BrowserGeometryRows exposes a direct select-all-surfaces button.
  const browserSource = readFileSync(
    resolve(import.meta.dirname, '../src/ui/BrowserGeometryRows.tsx'),
    'utf8',
  );
  assert.match(browserSource, /data-direct-select-all-surfaces="true"/);
});
