import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
import { SilentLazyBoundary, lazyNamed } from '../src/app/resilientLazy';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { prepareSketchLaunch } from '../src/sketch/sketchLaunch';
import { sketchCutInputs, switchTool } from '../src/app/sketchControls';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { ViewportStatusBar } from '../src/ui/ViewportStatusBar';
import { enMessages as en } from '../src/i18n/locales/index.js';
import { koMessages as ko } from '../src/i18n/locales/index.js';
const STUDIO_ROOT = resolve(import.meta.dirname, '..');

test('#439: lazyNamed validates named export, retries once on transient failure, and avoids reading default of undefined', async () => {
  const FakeComp = () => null;
  let attempts = 0;
  const lazyOk = lazyNamed(async () => {
    attempts++;
    if (attempts === 1) return undefined;
    return { FakeComp };
  }, 'FakeComp');
  assert.ok(lazyOk);
  const loaded = await (lazyOk as unknown as { _payload: { _result: () => Promise<{ default: unknown }> } })._payload._result();
  assert.equal(attempts, 2);
  assert.equal(loaded.default, FakeComp);

  const lazyMissing = lazyNamed(async () => undefined as unknown as { Missing: () => null } | undefined, 'Missing');
  await assert.rejects(
    () => (lazyMissing as unknown as { _payload: { _result: () => Promise<unknown> } })._payload._result(),
    /ChunkLoadError/,
  );

  const boundaryHtml = renderToStaticMarkup(
    createElement(SilentLazyBoundary, { fallback: createElement('span', null, 'fallback') }, createElement('span', null, 'ok')),
  );
  assert.match(boundaryHtml, /ok/);
});

test('#438 & #443: SketchPlanePickerOverlay renders synchronously (no lazy gap), never hijacks plane on hover, and XY launch always creates XY plane', () => {
  const pickerSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/SketchPlanePickerOverlay.tsx'), 'utf8');
  assert.equal(
    /onMouseEnter=\{\(\) => setHighlighted/.test(pickerSrc),
    false,
    'Hovering over YZ on the way to Apply must never mutate highlighted plane',
  );
  const overlaysSrc = readFileSync(resolve(STUDIO_ROOT, 'src/app/controllers/stageOverlays/StageDocksAndNoticesOverlays.tsx'), 'utf8');
  assert.match(overlaysSrc, /import\s+\{\s*SketchPlanePickerOverlay\s*\}\s+from\s+'(?:\.\.\/)+ui\/SketchPlanePickerOverlay'/);
  const sessionSrc = readSessionControllerSource();
  assert.match(sessionSrc, /onStartSketch:\s*\(\)\s*=>\s*\{[\s\S]*?setEditNode\(null\);[\s\S]*?setWorkspace\('Design'\);[\s\S]*?startRef\.current\(sketchCmd\);/);
  const doc = emptyDoc();
  const launch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    hasPlacedSelection: false,
    datumPlane: 'xy',
  });
  assert.equal(launch.ok, true);
  if (launch.ok) {
    assert.deepEqual(launch.sketch.plane.normal, [0, 0, 1]);
    assert.equal(launch.sketch.anchor?.kind, 'xy');
  }
});

test('#436: Ctrl+Z / Cmd+Z / Ctrl+Y inside a Sketch number box dispatches to Sketch Undo instead of native input undo', () => {
  const fakeNumberInput = {
    tagName: 'INPUT',
    type: 'number',
    classList: { contains: () => false },
    getAttribute: (name: string) => (name === 'type' ? 'number' : null),
    closest: (selector: string) => (selector === '[data-focus-scope]' ? { getAttribute: () => 'inspector' } : null),
  };
  for (const ev of [
    { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false },
    { key: 'ㅋ', code: 'KeyZ', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false },
    { key: 'z', code: 'KeyZ', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false },
    { key: 'y', code: 'KeyY', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false },
  ]) {
    const decision = arbitrateStudioKeyEvent(
      { ...ev, target: fakeNumberInput as unknown as EventTarget },
      { mode: 'sketch', activeCommand: false, dialogBlocked: false, paletteOpen: false },
    );
    assert.equal(decision.action, 'dispatch-viewport');
  }
});

test('#436: Sketch draft history stays undoable across Rectangle -> Width=60 -> Height=40 -> Circle -> Undo back to empty', () => {
  const doc = emptyDoc();
  const plane = xyPlane();
  const emptyDraft: SketchState = { tool: 'rectangle', shape: null, plane, base: null, anchor: { kind: 'xy', offset: 0 } };
  const r53x32: SketchShape = { kind: 'rectangle', a: [0, 0], b: [53, 32] };
  const r60x32: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 32] };
  const r60x40: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 40] };
  const circle: SketchShape = { kind: 'circle', c: [20, 20], r: 8 };

  const s1: SketchState = { ...emptyDraft, shape: r53x32 };
  const s2: SketchState = { ...emptyDraft, shape: r60x32 };
  const s3: SketchState = { ...emptyDraft, shape: r60x40 };
  const circleArmed = switchTool(s3, 'circle');
  const s4: SketchState = { ...circleArmed, shape: circle };

  const history = createDraftHistory();
  history.push(draftHistoryState(doc, emptyDraft), draftHistoryState(doc, s1));
  history.push(draftHistoryState(doc, s1), draftHistoryState(doc, s2));
  history.push(draftHistoryState(doc, s2), draftHistoryState(doc, s3));
  history.push(draftHistoryState(doc, circleArmed), draftHistoryState(doc, s4));

  // After Rectangle -> Width=60 -> Height=40 -> Circle, undo 4 times all the way to empty!
  let cur: SketchState = s4;
  assert.equal(history.available(draftHistoryState(doc, cur)).undo, true);

  // Undo #1: removes Circle
  const step1 = history.undo(draftHistoryState(doc, cur));
  assert.ok(step1);
  cur = restoreDraftHistory(cur, step1);
  assert.equal(sketchCutInputs(cur).shapes.length, 1);
  assert.equal(history.available(draftHistoryState(doc, cur)).undo, true, 'Undo MUST remain enabled after removing Circle');

  // Undo #2: reverts Height 40 -> 32
  const step2 = history.undo(draftHistoryState(doc, cur));
  assert.ok(step2);
  cur = restoreDraftHistory(cur, step2);
  assert.deepEqual(cur.shape, r60x32);
  assert.equal(history.available(draftHistoryState(doc, cur)).undo, true);

  // Undo #3: reverts Width 60 -> 53
  const step3 = history.undo(draftHistoryState(doc, cur));
  assert.ok(step3);
  cur = restoreDraftHistory(cur, step3);
  assert.deepEqual(cur.shape, r53x32);
  assert.equal(history.available(draftHistoryState(doc, cur)).undo, true);

  // Undo #4: reverts Rectangle -> empty sketch
  const step4 = history.undo(draftHistoryState(doc, cur));
  assert.ok(step4);
  cur = restoreDraftHistory(cur, step4);
  assert.equal(cur.shape, null);
  assert.equal(sketchCutInputs(cur).shapes.length, 0);
});

test('#435: Circle shortcut unified to C, CPU renderer badge renders in ViewportStatusBar, and KO status localizes solids', () => {
  assert.match(en['sketch.dock.shapesTip'], /Circle \(C\)/);
  assert.doesNotMatch(en['sketch.dock.shapesTip'], /Circle \(O\)/);
  assert.match(ko['sketch.dock.shapesTip'], /원 \(C\)/);
  assert.doesNotMatch(ko['sketch.dock.shapesTip'], /원 \(O\)/);

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const mem = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, 'ko']]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    },
  };
  let html = '';
  try {
    html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ViewportStatusBar, {
          compactNav: true,
          viewBackend: 'cpu',
          ortho: false,
          busy: false,
          slow: false,
          modelUnavailable: false,
          fresh: true,
          doc: emptyDoc(),
          bodies: [{ key: 'b1', topology: { kind: 'solid' } } as never],
          shownBodies: [{ key: 'b1', topology: { kind: 'solid' } } as never],
          selection: { faces: [], edges: [], bodies: [] },
          lastMs: 18,
          hasInstances: false,
          viewportInstances: [],
          instanceEntries: new Map(),
          placedBusy: false,
          quickMeasurementEnabled: false,
          cursorSink: { current: null },
        }),
      ),
    );
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
  assert.match(html, /data-renderer-backend="cpu"/);
  assert.match(html, /솔리드 1개/);
  assert.doesNotMatch(html, /1 solid/);
});

test('#437: Top ribbon prereq badge uses top-right absolute positioning and sketch DOF pill has generous max-width', () => {
  const css = readFileSync(resolve(STUDIO_ROOT, 'src/ui/workspace-ia.css'), 'utf8');
  const badgeBlock = css.match(/\.ribbon-prereq-badge\s*\{[\s\S]*?\}/)?.[0] ?? '';
  assert.match(badgeBlock, /position:\s*absolute/);
  assert.match(badgeBlock, /top:\s*2px/);
  assert.match(badgeBlock, /right:\s*3px/);
  const dofBlock = css.match(/\.sketch-focus-pill\s+\.sketch-dof-pill\s*\{[\s\S]*?\}/)?.[0] ?? '';
  const maxW = Number(dofBlock.match(/max-width:\s*(\d+)px/)?.[1] ?? '0');
  assert.ok(maxW >= 240, `Expected .sketch-dof-pill max-width >= 240px, got ${maxW}px`);
});

test('#440: Undo/Redo replay notices carry autoDismissMs and documentSource so stale toasts never linger', () => {
  const src = readFileSync(resolve(STUDIO_ROOT, 'src/state/useDocumentHistoryActions.ts'), 'utf8');
  const matches = src.match(/autoDismissMs:\s*\d+/g) ?? [];
  assert.ok(matches.length >= 2, 'Both Undo and Redo replay notices must set autoDismissMs');
  assert.match(src, /documentSource:\s*\{\s*doc:\s*entry\.doc\s*\}/);
});
