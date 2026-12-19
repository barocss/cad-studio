import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rectanglePart, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type EvalResult, type ProjectedCurveResult } from '@barocss/cad-model/engine';
import type { Field, Values } from '@barocss/cad-model/app';
import { createCommandHudActions } from '../src/app/commandHudActions';
import type { Active } from '../src/app/commandState';
import type { StudioNotice } from '../src/app/studioNotice';
import { createValueStore } from '../src/state/valueStore';
import type { EngineClient } from '../src/engine/client';
import type { useCommandPreview as Hook } from '../src/state/useCommandPreview';

const studio = existsSync(resolve('src/state/useCommandPreview.ts')) ? process.cwd() : resolve('apps/cad-studio');
const { build } = createRequire(join(studio, 'package.json'))('esbuild') as typeof import('esbuild');
const temporary = await mkdtemp(join(tmpdir(), 'empty-numeric-preview-'));
let useCommandPreview: typeof Hook;
try {
  const outfile = join(temporary, 'preview.mjs');
  await build({
    entryPoints: [join(studio, 'src/state/useCommandPreview.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    plugins: [{
      name: 'preview-hooks',
      setup(builder) {
        builder.onResolve({ filter: /^react$/ }, args => args.importer.endsWith('/useCommandPreview.ts') ? { path: 'react', namespace: 'preview-hooks' } : undefined);
        builder.onLoad({ filter: /.*/, namespace: 'preview-hooks' }, () => ({ contents: 'export const useRef=current=>({current}),useCallback=f=>f;' }));
      },
    }],
  });
  ({ useCommandPreview } = await import(pathToFileURL(outfile).href));
} finally {
  await rm(temporary, { recursive: true, force: true });
}

const tick = () => new Promise(resolve => setTimeout(resolve, 15));
async function until(condition: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await tick();
  }
  assert.fail('Preview did not settle');
}

function previewFixture(id: 'box' | 'linear-pattern', fields: Field[], initialValues: Values) {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { clearTimeout, setTimeout } });
  const doc = rectanglePart(40, 30, 10);
  const evaluated = evaluateDoc(doc, 0);
  assert.ok(evaluated.ok);
  const active = {
    cmd: {
      id,
      label: id,
      fields: () => fields,
      build: (ctx: { doc: StudioDoc }) => ctx.doc,
    },
    ctx: { doc, bodies: evaluated.bodies, selection: { faces: [], edges: [], bodies: [] } },
    values: initialValues,
    preview: 'ok',
  } as unknown as Active;
  const store = createValueStore<Active | null>(active);
  const calls: { doc: StudioDoc; revision: number }[] = [];
  const bodiesHistory: (BodyResult[] | null)[] = [];
  const instancesHistory: (readonly PartInstance[] | null)[] = [];
  const curvesHistory: (ProjectedCurveResult[] | null)[] = [];
  const previewFor = { current: 'seeded' as string | null };
  let work: (doc: StudioDoc, revision: number) => Promise<EvalResult> = async (_doc, revision) => ({ ...evaluated, revision });
  const engine = {
    preview(nextDoc: StudioDoc, revision: number) {
      calls.push({ doc: nextDoc, revision });
      return work(nextDoc, revision);
    },
  } as EngineClient;
  let revision = 0;
  const api = useCommandPreview({
    command: { activeStore: store, bearingRootCurrent: true },
    worker: { engine, nextRevision: () => ++revision, currentBearingDoc: () => doc },
    result: {
      setPreviewBodies: value => { bodiesHistory.push(typeof value === 'function' ? value(null) : value); },
      setPreviewInstances: value => { instancesHistory.push(typeof value === 'function' ? value(null) : value); },
      setPreviewProjectedCurves: value => { curvesHistory.push(typeof value === 'function' ? value(null) : value); },
      previewFor,
    },
  });
  const stop = api.watch();
  return {
    evaluated,
    store,
    calls,
    bodiesHistory,
    instancesHistory,
    curvesHistory,
    previewFor,
    work(next: typeof work) { work = next; },
    set(patch: Values) { store.set(a => a && { ...a, values: { ...a.values, ...patch }, preview: 'busy' }); },
    cleanup() {
      stop();
      api.retire();
      if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    },
  };
}

test('clearing box Width X retires in-flight preview, clears all preview outputs, and preserves validation state', async () => {
  const fields: Field[] = [{ key: 'w', label: 'Width X', kind: 'length' }];
  const h = previewFixture('box', fields, { w: 40 });
  try {
    let release!: (value: EvalResult) => void;
    h.work(async () => new Promise(resolve => { release = resolve; }));
    await until(() => h.calls.length === 1);
    const pending = h.calls[0];

    h.set({ w: '' });
    assert.equal(h.store.get()?.preview, 'error');
    assert.equal(h.store.get()?.error?.title, 'Enter a value');
    assert.equal(h.store.get()?.error?.hint, 'Width X is empty.');
    assert.equal(h.previewFor.current, null);
    assert.equal(h.bodiesHistory.at(-1), null);
    assert.equal(h.instancesHistory.at(-1), null);
    assert.equal(h.curvesHistory.at(-1), null);

    release({ ...h.evaluated, revision: pending.revision });
    await tick();
    assert.equal(h.store.get()?.preview, 'error');
    assert.equal(h.store.get()?.error?.hint, 'Width X is empty.');
    assert.equal(h.previewFor.current, null);

    h.work(async (_doc, revision) => ({ ...h.evaluated, revision }));
    h.set({ w: 55 });
    await until(() => h.store.get()?.preview === 'ok');
    assert.equal(h.store.get()?.error, undefined);
  } finally {
    h.cleanup();
  }
});

test('clearing linear-pattern count retires in-flight preview, clears all preview outputs, and preserves validation state', async () => {
  const fields: Field[] = [
    { key: 'count', label: 'Count', kind: 'count' },
    { key: 'span', label: 'Span', kind: 'length' },
  ];
  const h = previewFixture('linear-pattern', fields, { count: 3, span: 60, distanceMode: 'span' });
  try {
    let release!: (value: EvalResult) => void;
    h.work(async () => new Promise(resolve => { release = resolve; }));
    await until(() => h.calls.length === 1);
    const pending = h.calls[0];

    h.set({ count: '' });
    assert.equal(h.store.get()?.preview, 'error');
    assert.equal(h.store.get()?.error?.title, 'Enter a value');
    assert.equal(h.store.get()?.error?.hint, 'Count is empty.');
    assert.equal(h.previewFor.current, null);
    assert.equal(h.bodiesHistory.at(-1), null);
    assert.equal(h.instancesHistory.at(-1), null);
    assert.equal(h.curvesHistory.at(-1), null);

    release({ ...h.evaluated, revision: pending.revision });
    await tick();
    assert.equal(h.store.get()?.preview, 'error');
    assert.equal(h.store.get()?.error?.hint, 'Count is empty.');
    assert.equal(h.previewFor.current, null);

    h.work(async (_doc, revision) => ({ ...h.evaluated, revision }));
    h.set({ count: 4 });
    await until(() => h.store.get()?.preview === 'ok');
    assert.equal(h.store.get()?.error, undefined);
  } finally {
    h.cleanup();
  }
});

test('commandHudActions avoids busy churn and retires pending work when clearing numeric box or linear-pattern inputs', () => {
  for (const spec of [
    { id: 'box', key: 'w', label: 'Width X', kind: 'length' as const, initial: { w: 40 } },
    { id: 'linear-pattern', key: 'count', label: 'Count', kind: 'count' as const, initial: { count: 3, span: 60 } },
  ]) {
    const doc = rectanglePart(30, 20, 10);
    const active = {
      cmd: { id: spec.id, fields: () => [{ key: spec.key, label: spec.label, kind: spec.kind }] },
      ctx: { doc },
      values: spec.initial,
      preview: 'ok',
    } as unknown as Active;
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
    actions.changeHudValue(spec.key, '');
    assert.deepEqual(events, ['typed', 'clear-apply', 'clear-repeat', 'retire', 'publish']);
    assert.equal(store.get()?.preview, 'error');
    assert.equal(store.get()?.error?.title, 'Enter a value');
    assert.equal(store.get()?.error?.hint, `${spec.label} is empty.`);
    assert.equal(store.get()?.values[spec.key], '');
  }
});

test('Hud guards LinearSpanSpacing against empty and non-finite span or count values', async () => {
  const hud = await readFile(join(studio, 'src/ui/Hud.tsx'), 'utf8');
  assert.match(hud, /active\.values\.span\s*!==\s*''\s*&&\s*active\.values\.count\s*!==\s*''/);
  assert.match(hud, /Number\.isFinite\(Number\(active\.values\.span\)\)\s*&&\s*Number\.isFinite\(Number\(active\.values\.count\)\)/);
});
