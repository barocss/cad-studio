import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rectanglePart } from '@barocss/cad-model/engine/doc';
import type { Values } from '@barocss/cad-model/app/commands';
import type { Active } from '../src/app/commandState';
import type { StudioNotice } from '../src/app/studioNotice';
import { createCommandHudActions } from '../src/app/commandHudActions';
import { createValueStore } from '../src/state/valueStore';
import { averageSelectedFaceNormal } from '../src/subd/useCageEditor';
import { isHandleValueSuppressed } from '../src/viewport/useCommandGizmos';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel: string) => readFileSync(resolve(STUDIO_ROOT, rel), 'utf8');

test('#716: averageSelectedFaceNormal resolves outward Newell normal for triangles, non-planar quads, and multi-face selections', () => {
  // Bottom (-Z) triangle with outward normal [0, 0, -1]
  const triCage = {
    verts: [
      [0, 0, 0],
      [0, 10, 0],
      [10, 0, 0],
    ] as [number, number, number][],
    faces: [[0, 1, 2]],
    creases: [],
  };
  const triNormal = averageSelectedFaceNormal(triCage, [0]);
  assert.ok(triNormal, 'triangle face should produce a valid normal');
  assert.ok(Math.abs(triNormal[0]) < 1e-6 && Math.abs(triNormal[1]) < 1e-6 && Math.abs(triNormal[2] + 1) < 1e-6);

  // Slightly non-planar +X side quad (where strict planar cageLocalDirection throws)
  const warpedSideCage = {
    verts: [
      [10, 0, 0],
      [10.02, 10, 0],
      [10, 10, 10],
      [9.98, 0, 10],
    ] as [number, number, number][],
    faces: [[0, 1, 2, 3]],
    creases: [],
  };
  const sideNormal = averageSelectedFaceNormal(warpedSideCage, [0]);
  assert.ok(sideNormal, 'non-planar side quad should produce a valid outward normal');
  assert.ok(sideNormal[0] > 0.99, `expected +X normal, got ${JSON.stringify(sideNormal)}`);

  // Multi-face selection (+X and +Y faces) -> unit diagonal [~0.707, ~0.707, 0]
  const cornerCage = {
    verts: [
      [10, 0, 0], [10, 10, 0], [10, 10, 10], [10, 0, 10],
      [0, 10, 0], [0, 10, 10],
    ] as [number, number, number][],
    faces: [
      [0, 1, 2, 3], // +X
      [1, 4, 5, 2], // +Y
    ],
    creases: [],
  };
  const avg = averageSelectedFaceNormal(cornerCage, [0, 1]);
  assert.ok(avg, 'multi-face selection should produce an averaged outward normal');
  assert.ok(Math.abs(avg[0] - Math.SQRT1_2) < 1e-6 && Math.abs(avg[1] - Math.SQRT1_2) < 1e-6 && Math.abs(avg[2]) < 1e-6);

  // Degenerate zero-area face -> null
  const degenerate = {
    verts: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] as [number, number, number][],
    faces: [[0, 1, 2]],
    creases: [],
  };
  assert.equal(averageSelectedFaceNormal(degenerate, [0]), null);
});

test('#720: isHandleValueSuppressed blocks blank/empty strings and active expression drafts from showing 0 or stale values', () => {
  assert.equal(isHandleValueSuppressed('', false), true, 'empty string must not coerce to 0');
  assert.equal(isHandleValueSuppressed('   ', false), true, 'whitespace-only string must be suppressed');
  assert.equal(isHandleValueSuppressed(null, false), true);
  assert.equal(isHandleValueSuppressed(undefined, false), true);
  assert.equal(isHandleValueSuppressed('12abc', false), true);
  assert.equal(isHandleValueSuppressed(12, true), true, 'active expression draft must suppress stale committed handle value');
  assert.equal(isHandleValueSuppressed(12, false), false, 'valid numeric value should render');
  assert.equal(isHandleValueSuppressed(0, false), false, 'explicit numeric 0 should render');
  assert.equal(isHandleValueSuppressed('25.5', false), false, 'valid numeric string should render');
});

test('#720: setHudExpressionDraft retires stale preview and sets error state on invalid input like 12abc', () => {
  const doc = rectanglePart(30, 20, 10);
  const active = { cmd: { id: 'box' }, ctx: { doc }, values: { w: 12 } as Values, preview: 'ok' } as unknown as Active;
  const store = createValueStore<Active | null>(active);
  const notice = createValueStore<StudioNotice | null>(null);
  const events: string[] = [];
  const actions = createCommandHudActions({
    commandDoc: doc,
    activeStore: store,
    preview: {
      retire: () => events.push('retire'),
      typed: () => events.push('typed'),
      publishValues: () => events.push('publish'),
    },
    pending: {
      clearApply: () => events.push('clear-apply'),
      clearRepeat: () => events.push('clear-repeat'),
    },
    canChangeDocument: () => true,
    apply: () => events.push('apply'),
    onNotice: notice.set,
  });

  actions.setHudExpressionDraft('w', { text: '12abc', attempted: false });
  assert.ok(events.includes('retire'), 'invalid expression draft must retire stale 3D preview');
  assert.equal(store.get()?.preview, 'error');
  assert.ok(store.get()?.exprDrafts?.w, 'draft remains attached so inline validation error stays visible');

  const previewSrc = readSrc('src/state/useCommandPreview.ts');
  assert.match(previewSrc, /activeHudExpressionDrafts\(active\)/, 'useCommandPreview must inspect activeHudExpressionDrafts');
  assert.match(previewSrc, /a\?\.values === seen && a\?\.exprDrafts === seenDrafts/, 'useCommandPreview must re-evaluate when exprDrafts change');
});

test('#741: sdkAssemblyBridge translates screw and slot mates instead of silently skipping them', () => {
  const bridgeSrc = readSrc('src/assembly/sdkAssemblyBridge.ts');
  assert.match(bridgeSrc, /mate\.kind === 'screw'[\s\S]{0,400}kind:\s*'screw'[\s\S]{0,200}pitchMm:/, 'screw mate must translate to SDK screw spec');
  assert.match(bridgeSrc, /mate\.kind === 'slot'[\s\S]{0,400}kind:\s*'slot'[\s\S]{0,200}slotTarget:\s*targetA/, 'slot mate must translate to SDK slot spec');
});
