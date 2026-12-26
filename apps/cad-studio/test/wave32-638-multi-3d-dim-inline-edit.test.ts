import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { measureBetween } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { studioCommandIdForModelCommand } from '../src/app/commands/commandRegistry';
import {
  arbitrateStudioKeyEvent,
  isInlineDimensionEditorTarget,
  isModelingClipboardOrDuplicateKeyEvent,
} from '../src/app/commands/inputArbitrator';
import { DEFAULT_KEYMAP_PREFERENCES, getModelCommandShortcutLabel } from '../src/app/commands/keymap';
import { captureMeasureTarget } from '../src/app/measureTargets';
import {
  buildMeasuredDistanceTranslateDoc,
  computeMeasuredBodyTranslation,
  resolveMeasuredBodyDriveTarget,
} from '../src/app/applyMeasuredDrivingDistance';
import {
  addPinnedMeasureDimension,
  clearPinnedMeasureDimensions,
  refreshPinnedMeasureDimensions,
  removePinnedMeasureDimension,
} from '../src/app/pinnedMeasureDimensions';
import { buildMeasureOverlay } from '../src/viewport/measureOverlayModel';

const APP_ROOT = path.resolve(import.meta.dirname, '..');

function makeStubElement(opts: {
  tagName?: string;
  type?: string;
  role?: string;
  scope?: string;
  attrs?: Record<string, string>;
}) {
  const tag = (opts.tagName ?? 'div').toUpperCase();
  const attrs: Record<string, string> = { ...(opts.attrs ?? {}) };
  if (opts.role) attrs.role = opts.role;
  if (opts.type) attrs.type = opts.type;
  if (opts.scope) attrs['data-focus-scope'] = opts.scope;
  const el = {
    tagName: tag,
    type: opts.type ?? '',
    isContentEditable: false,
    classList: { contains: () => false },
    getAttribute(name: string) {
      return attrs[name] ?? null;
    },
    closest(selector: string) {
      if (selector === '[data-focus-scope]' && opts.scope) return el;
      if (/\bbutton\b/.test(selector) && (tag === 'BUTTON' || opts.role === 'button')) return el;
      if (selector.includes('[role="treeitem"]') && opts.role === 'treeitem') return el;
      return null;
    },
  };
  return el as unknown as HTMLElement;
}

function makeKeyEvent(
  key: string,
  target: EventTarget | null,
  overrides: Partial<{ code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {},
) {
  return {
    key,
    code: overrides.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
    metaKey: Boolean(overrides.metaKey),
    ctrlKey: Boolean(overrides.ctrlKey),
    shiftKey: Boolean(overrides.shiftKey),
    altKey: Boolean(overrides.altKey),
    target,
  };
}

test('Wave 32 — #638: Mod+D / IME KeyD routes to 3D duplicate body from tree/toolbar focus and exposes modelCommandId', () => {
  assert.equal(studioCommandIdForModelCommand('duplicate'), 'model.duplicate');
  const dupShortcut = getModelCommandShortcutLabel('duplicate', undefined, DEFAULT_KEYMAP_PREFERENCES);
  assert.ok(dupShortcut === '⌘D' || dupShortcut === 'Ctrl+D', `expected ⌘D or Ctrl+D, got ${dupShortcut}`);

  assert.equal(isModelingClipboardOrDuplicateKeyEvent({ key: 'd', code: 'KeyD', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(isModelingClipboardOrDuplicateKeyEvent({ key: 'ㅇ', code: 'KeyD', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(isModelingClipboardOrDuplicateKeyEvent({ key: 'd', code: 'KeyD', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }), true);
  assert.equal(isModelingClipboardOrDuplicateKeyEvent({ key: 'd', code: 'KeyD', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }), false);
  assert.equal(isModelingClipboardOrDuplicateKeyEvent({ key: 'd', code: 'KeyD', metaKey: true, ctrlKey: false, shiftKey: false, altKey: true }), false);

  const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };
  const treeRow = makeStubElement({ tagName: 'div', role: 'treeitem', scope: 'model-tree' });
  const treeRowBtn = makeStubElement({ tagName: 'button', scope: 'model-tree' });
  const toolbarBtn = makeStubElement({ tagName: 'button' });
  const renameInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'model-tree' });

  for (const target of [treeRow, treeRowBtn]) {
    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('d', target, { metaKey: true }), ctx),
      { action: 'dispatch-viewport', scope: 'model-tree' },
    );
    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('ㅇ', target, { code: 'KeyD', metaKey: true }), ctx),
      { action: 'dispatch-viewport', scope: 'model-tree' },
    );
  }
  assert.deepEqual(
    arbitrateStudioKeyEvent(makeKeyEvent('d', toolbarBtn, { ctrlKey: true }), ctx),
    { action: 'dispatch-viewport', scope: 'viewport' },
  );
  assert.deepEqual(
    arbitrateStudioKeyEvent(makeKeyEvent('ㅇ', toolbarBtn, { code: 'KeyD', metaKey: true }), ctx),
    { action: 'dispatch-viewport', scope: 'viewport' },
  );
  assert.equal(
    arbitrateStudioKeyEvent(makeKeyEvent('d', renameInput, { metaKey: true }), ctx).action,
    'block-native',
  );

  // Inline 3D measure input owns its own Escape
  const inlineMeasureInput = makeStubElement({
    tagName: 'input',
    type: 'text',
    attrs: { 'data-measure-inline-input': 'true' },
  });
  assert.equal(isInlineDimensionEditorTarget(inlineMeasureInput), true);
});

test('Wave 32 — Multi-pinned 3D dimensions: add, deduplicate, remove, clear, and live refresh on body move', () => {
  let doc: StudioDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] }),
    { kind: 'extrude', sketch: 0, height: 20 },
  );
  doc = withNode(
    withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [40, 0], max: [60, 20] }),
    { kind: 'extrude', sketch: 2, height: 20 },
  );
  doc = withNode(
    withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 50], max: [20, 70] }),
    { kind: 'extrude', sketch: 4, height: 20 },
  );
  const evaluated = evaluateDoc(doc, 1);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;
  const bodies = evaluated.bodies;
  assert.equal(bodies.length, 3);

  // Pick top faces (normal +Z) on bodies 0, 1, 2
  const topFaceIdx = (bodyIdx: number) => {
    const idx = bodies[bodyIdx].mesh.faces.findIndex(f => f.normal[2] > 0.9);
    assert.ok(idx >= 0, `expected +Z face on body ${bodyIdx}`);
    return idx;
  };
  const f0 = topFaceIdx(0);
  const f1 = topFaceIdx(1);
  const f2 = topFaceIdx(2);

  const t0 = captureMeasureTarget({ body: 0, face: f0 }, doc, bodies[0]);
  const t1 = captureMeasureTarget({ body: 1, face: f1 }, doc, bodies[1]);
  const t2 = captureMeasureTarget({ body: 2, face: f2 }, doc, bodies[2]);
  assert.ok(t0 && t1 && t2);

  const m01 = measureBetween(bodies[0].mesh, { body: 0, face: f0 }, bodies[1].mesh, { body: 1, face: f1 });
  const m02 = measureBetween(bodies[0].mesh, { body: 0, face: f0 }, bodies[2].mesh, { body: 2, face: f2 });
  assert.ok(Math.abs(m01.distance - 20) < 1e-4, `expected 20 mm gap between box 0 and box 1, got ${m01.distance}`);
  assert.ok(Math.abs(m02.distance - 30) < 1e-4, `expected 30 mm gap between box 0 and box 2, got ${m02.distance}`);

  const drive01 = resolveMeasuredBodyDriveTarget(
    [t0, t1],
    [{ pick: { body: 0, face: f0 }, mesh: bodies[0].mesh }, { pick: { body: 1, face: f1 }, mesh: bodies[1].mesh }],
    bodies,
  );
  const drive02 = resolveMeasuredBodyDriveTarget(
    [t0, t2],
    [{ pick: { body: 0, face: f0 }, mesh: bodies[0].mesh }, { pick: { body: 2, face: f2 }, mesh: bodies[2].mesh }],
    bodies,
  );

  // Add two pinned dimensions simultaneously
  let pinned = addPinnedMeasureDimension([], {
    targets: [t0, t1],
    measured: m01,
    driveTargetBodyRef: drive01.targetBodyRef,
    driveTargetBodyLabel: drive01.targetBodyLabel,
    canDriveDistance: true,
  });
  pinned = addPinnedMeasureDimension(pinned, {
    targets: [t0, t2],
    measured: m02,
    driveTargetBodyRef: drive02.targetBodyRef,
    driveTargetBodyLabel: drive02.targetBodyLabel,
    canDriveDistance: true,
  });
  assert.equal(pinned.length, 2);
  assert.equal(pinned[0].label, '20 mm');
  assert.equal(pinned[1].label, '30 mm');
  assert.equal(pinned[0].canDriveDistance, true);

  // Deduplication: adding reversed pair (t1, t0) updates in place without duplicating
  const deduped = addPinnedMeasureDimension(pinned, {
    targets: [t1, t0],
    measured: m01,
    driveTargetBodyRef: drive01.targetBodyRef,
    canDriveDistance: true,
  });
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].id, pinned[0].id);

  // Move body 1 closer so gap changes from 20 mm -> 10 mm, then refresh ALL pinned dimensions!
  const moveCalc = computeMeasuredBodyTranslation(m01, 10, {
    bodyAKey: t0.body,
    bodyBKey: t1.body,
  });
  assert.equal(moveCalc.ok, true);
  if (!moveCalc.ok || !drive01.targetBodyRef) return;

  const movedDoc = buildMeasuredDistanceTranslateDoc(doc, drive01.targetBodyRef, moveCalc.offset);
  const movedEval = evaluateDoc(movedDoc, 1);
  assert.equal(movedEval.ok, true);
  if (!movedEval.ok) return;

  const refreshed = refreshPinnedMeasureDimensions(pinned, movedEval.bodies, movedDoc);
  assert.equal(refreshed.length, 2);
  assert.ok(Math.abs(refreshed[0].valueMm - 10) < 1e-3, `expected refreshed distance 10 mm, got ${refreshed[0].valueMm}`);
  assert.equal(refreshed[0].label, '10 mm');
  assert.ok(Math.abs(refreshed[1].valueMm - 30) < 1e-3, `second pinned dim should remain 30 mm, got ${refreshed[1].valueMm}`);

  // Also works with 2-arg call `refreshPinnedMeasureDimensions(pinned, bodies)` (without doc) when body keys persist (e.g. parametric sketch edit)
  const editedSketchDoc: StudioDoc = {
    ...doc,
    nodes: doc.nodes.map((node, idx) =>
      idx === 2 && node.kind === 'sketch'
        ? { ...node, min: [30, 0] as [number, number], max: [50, 20] as [number, number] }
        : node,
    ),
  };
  const editedSketchEval = evaluateDoc(editedSketchDoc, 1);
  assert.equal(editedSketchEval.ok, true);
  if (!editedSketchEval.ok) return;
  const refreshedTwoArg = refreshPinnedMeasureDimensions(pinned, editedSketchEval.bodies);
  assert.equal(refreshedTwoArg.length, 2);
  assert.ok(Math.abs(refreshedTwoArg[0].valueMm - 10) < 1e-3);

  // Remove one pinned dimension
  const afterRemove = removePinnedMeasureDimension(refreshed, refreshed[0].id);
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, refreshed[1].id);

  // Clear all pinned dimensions
  const cleared = clearPinnedMeasureDimensions();
  assert.equal(cleared.length, 0);
});

test('Wave 32 — Direct click-to-edit badge wiring, multi-pin UI attributes, and 100% EN/KO i18n parity', () => {
  // buildMeasureOverlay enables body-translate click-to-edit on coplanar separated faces
  const overlay = buildMeasureOverlay({
    targets: null,
    items: undefined,
    measured: {
      distance: 20,
      normalDistance: 0,
      angle: 0,
      a: [20, 10, 20],
      b: [40, 10, 20],
    },
    approximate: false,
    canDriveParallel: false,
    canDriveDistance: true,
  });
  assert.ok(overlay && overlay.kind === 'distance');
  assert.deepEqual(overlay.drivable, { currentMm: 20, mode: 'body-translate' });
  assert.equal(overlay.label, '20 mm');

  const viewportSrc = fs.readFileSync(path.join(APP_ROOT, 'src/viewport/view/viewportMeasureOverlay.tsx'), 'utf8');
  assert.match(viewportSrc, /data-measure-badge-edit="true"/);
  assert.match(viewportSrc, /data-measure-inline-input="true"/);
  assert.match(viewportSrc, /data-measure-pin-btn="true"/);
  assert.match(viewportSrc, /data-pinned-measure-id=\{pinned\.id\}/);
  assert.match(viewportSrc, /data-pinned-measure-remove=\{pinned\.id\}/);

  const inspectorSrc = fs.readFileSync(path.join(APP_ROOT, 'src/ui/MeasurementInspector.tsx'), 'utf8');
  assert.match(inspectorSrc, /data-measure-pin-btn="true"/);
  assert.match(inspectorSrc, /data-measure-clear-pins-btn="true"/);

  const enInspector = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, 'src/i18n/locales/en/inspector.json'), 'utf8'),
  ) as Record<string, string>;
  const koInspector = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, 'src/i18n/locales/ko/inspector.json'), 'utf8'),
  ) as Record<string, string>;

  const requiredKeys = [
    'measure.badgeEditHint',
    'measure.driveErrorNonNegative',
    'measure.pinCanvasDim',
    'measure.pinCanvasDimAria',
    'measure.clearAllPinnedDims',
    'measure.removePinnedDimAria',
  ];
  for (const key of requiredKeys) {
    assert.equal(typeof enInspector[key], 'string', `Missing EN key: ${key}`);
    assert.equal(typeof koInspector[key], 'string', `Missing KO key: ${key}`);
    assert.ok(enInspector[key].trim().length > 0, `Empty EN key: ${key}`);
    assert.ok(koInspector[key].trim().length > 0, `Empty KO key: ${key}`);
  }
  assert.deepEqual(Object.keys(enInspector).sort(), Object.keys(koInspector).sort());
});
