import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { createStepPreparation, deriveStepProfile, type StepOwner, type StepPreview } from '../src/files/stepExportPreparation';
import { StepExportPanel } from '../src/files/StepExportPanel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import type { ModelExportController } from '../src/files/useModelExports';
const text = "FILE_SCHEMA(('AUTOMOTIVE_DESIGN')); geometry";
function setup() {
  const doc = emptyDoc(); let owner: StepOwner = { doc, shown: doc, evaluated: doc, name: 'part', fresh: true, hasBody: true, hasMeshes: true, hasVisibleMeshes: false };
  let preview: StepPreview | null = null;
  const jobs: { doc: typeof doc; meshes: string; rootScope: StepPreview['rootScope']; resolve(value: { text: string; omitted?: string[]; scope?: NonNullable<StepPreview['scope']> } | { error: string }): void; reject(error: Error): void }[] = [];
  const downloads: { bytes: Uint8Array; name: string; doc: unknown }[] = [], notices: string[] = [];
  const control = createStepPreparation({ current: () => owner, changed: value => { preview = value; }, notice: value => notices.push(value), step: (doc, _name, meshes, rootScope) => new Promise((resolve, reject) => jobs.push({ doc, meshes, rootScope, resolve, reject })), download: (bytes, name, doc) => downloads.push({ bytes, name, doc }) });
  return { control, jobs, downloads, notices, get preview() { return preview; }, get owner() { return owner; }, set owner(value) { owner = value; } };
}
test('prepare reports actual losses and requires an explicit current download without mutating the document', async () => {
  const s = setup(), before = JSON.stringify(s.owner.doc), work = s.control.prepare();
  assert.equal(s.preview?.stage, 'preparing'); assert.equal(s.downloads.length, 0);
  s.jobs[0].resolve({ text, omitted: ['actual loss'] }); await work;
  assert.equal(s.preview?.stage, 'ready'); assert.deepEqual(s.preview?.losses, ['actual loss']); assert.match(s.preview!.profile, /AP214/);
  s.control.download(); assert.equal(s.preview, null); assert.equal(s.downloads.length, 1);
  assert.equal(new TextDecoder().decode(s.downloads[0].bytes), text); assert.equal(s.downloads[0].name, 'part.step'); assert.equal(s.downloads[0].doc, s.owner.doc);
  assert.equal(JSON.stringify(s.owner.doc), before); s.control.download(); assert.equal(s.downloads.length, 1);
});
for (const action of ['cancel', 'dispose'] as const) test(`${action} drops late success and error`, async () => {
  for (const reject of [false, true]) { const s = setup(), work = s.control.prepare(); s.control[action](); if (reject) s.jobs[0].reject(new Error('late')); else s.jobs[0].resolve({ text }); await work; s.control.download(); assert.equal(s.downloads.length, 0); assert.notEqual(s.preview?.stage, 'ready'); assert.equal(s.notices.length, 0); }
});
for (const key of ['doc', 'shown', 'evaluated', 'name', 'fresh', 'hasBody'] as const) test(`synchronous ${key} change rejects late results and final download before reconcile`, async () => {
  for (const afterReady of [false, true]) { const s = setup(), work = s.control.prepare(); if (afterReady) { s.jobs[0].resolve({ text }); await work; }
    s.owner = { ...s.owner, [key]: key === 'name' ? 'opened' : key === 'fresh' || key === 'hasBody' ? false : emptyDoc() };
    if (!afterReady) { s.jobs[0].resolve({ text }); await work; }
    s.control.download(); assert.equal(s.downloads.length, 0); assert.equal(s.preview, null);
  }
});
test('reconcile invalidates pending preparation and stale errors', async () => {
  const s = setup(), work = s.control.prepare(); s.owner = { ...s.owner, doc: emptyDoc() }; s.control.reconcile(); s.jobs[0].reject(new Error('old worker')); await work; assert.equal(s.preview, null); assert.deepEqual(s.notices, []);
});
test('mesh changes supersede bytes and late errors; selected representation reaches worker', async () => {
  const s = setup(), first = s.control.prepare('planar'), second = s.control.prepare('tessellated');
  assert.deepEqual(s.jobs.map(j => j.meshes), ['planar', 'tessellated']); s.jobs[1].resolve({ text: "FILE_SCHEMA(('AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF')); new" }); await second;
  s.jobs[0].reject(new Error('old planar failure')); await first; assert.equal(s.preview?.meshes, 'tessellated'); assert.match(s.preview!.profile, /AP242/); s.control.download(); assert.match(new TextDecoder().decode(s.downloads[0].bytes), /new$/);
});
test('not fresh and no exportable body refuse before worker; active worker refusal stays local', async () => {
  for (const key of ['fresh', 'hasBody'] as const) { const s = setup(); s.owner = { ...s.owner, [key]: false }; await s.control.prepare(); assert.equal(s.jobs.length, 0); assert.equal(s.preview, null); assert.equal(s.notices.length, 1); }
  const s = setup(), work = s.control.prepare(); s.jobs[0].resolve({ error: 'unsupported mesh' }); await work; assert.equal(s.preview?.stage, 'error'); assert.equal(s.preview?.error, 'unsupported mesh'); s.control.download(); assert.equal(s.downloads.length, 0);
});

test('shown variant placements and current decoration own the payload while evaluated prefix geometry remains exact', async () => {
  const s = setup(), old = s.owner.evaluated;
  const shown = { ...old, bodies: { b1: { name: 'New red name', color: '#f00' } }, instances: [{ id: 'variant', name: 'Variant', doc: emptyDoc(), position: [20, 0, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }] };
  s.owner = { ...s.owner, shown }; const work = s.control.prepare();
  assert.equal(s.jobs[0].doc.instances, shown.instances); assert.equal(s.jobs[0].doc.bodies, shown.bodies); assert.equal(s.jobs[0].doc.nodes, old.nodes); assert.equal(s.jobs[0].doc.outputs, old.outputs);
  s.jobs[0].resolve({ text, omitted: ['Current decoration loss'] }); await work; assert.deepEqual(s.preview?.losses, ['Current decoration loss']);
});

test('scope travels with current prepared bytes and is cleared on visibility edits', async () => {
  const s = setup(), work = s.control.prepare();
  const scope = { rootBodies: 2, hiddenRootBodies: 1, placedBodies: 3, occurrences: 1, nativeBodies: 5 };
  s.jobs[0].resolve({ text, scope }); await work;
  assert.deepEqual(s.preview?.scope, scope); assert.notEqual(s.preview?.scope, scope);
  s.owner = { ...s.owner, shown: { ...s.owner.shown, bodies: { b0: { hidden: true } } } };
  s.control.reconcile(); assert.equal(s.preview, null); s.control.download(); assert.equal(s.downloads.length, 0);
});

const visibleScope = { rootBodies: 1, hiddenRootBodies: 0, excludedHiddenRootBodies: 1, placedBodies: 0, occurrences: 0, nativeBodies: 1 };

test('a scope switch clears older bytes and late replies and hides excluded mesh choices', async () => {
  const s = setup(), previous = s.control.prepare(), next = s.control.prepare('auto', 'visible');
  assert.deepEqual(s.jobs.map(job => job.rootScope), ['all', 'visible']);
  assert.equal(s.preview?.rootScope, 'visible');
  assert.equal(s.preview?.hasMeshes, false);
  s.jobs[0].resolve({ text: 'obsolete STEP including hidden roots' });
  await previous;
  s.control.download();
  assert.equal(s.preview?.stage, 'preparing');
  assert.equal(s.downloads.length, 0);
  s.jobs[1].resolve({ text, scope: visibleScope });
  await next;
  assert.deepEqual(s.preview?.scope, visibleScope);
  s.control.download();
  assert.equal(new TextDecoder().decode(s.downloads[0].bytes), text);
});

test('visible scope rejects replies without matching exclusion counts and ignores stale same-count visibility swaps', async () => {
  const s = setup(), wrong = s.control.prepare('auto', 'visible');
  s.jobs[0].resolve({ text, scope: { ...visibleScope, hiddenRootBodies: 1 } });
  await wrong;
  assert.equal(s.preview?.stage, 'error');
  assert.match(s.preview!.error!, /selected root body scope/);
  s.owner = { ...s.owner, shown: { ...s.owner.shown, bodies: { b0: { hidden: false }, b1: { hidden: true } } } };
  const old = s.control.prepare('auto', 'visible');
  s.owner = { ...s.owner, shown: { ...s.owner.shown, bodies: { b0: { hidden: true }, b1: { hidden: false } } } };
  s.jobs[1].resolve({ text, scope: visibleScope });
  await old;
  assert.equal(s.preview, null);
  s.control.download();
  assert.equal(s.downloads.length, 0);
});

test('deriveStepProfile selects AP214 for pure B-Rep solids and AP242 for mixed/mesh or assembly (#1899)', async () => {
  const ap242Header = "FILE_SCHEMA(('AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF'));";
  const ap214Header = "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));";

  // Pure B-Rep solid (no meshes, no assembly) displays AP214 even when STEP header includes AP242 colour schema.
  assert.equal(deriveStepProfile(ap242Header, { hasMeshes: false, locale: 'en' }), 'STEP AP214 · B-Rep geometry · mm');
  assert.equal(deriveStepProfile(ap242Header, { hasMeshes: false, locale: 'ko' }), 'STEP AP214 · 정밀 B-Rep 형상 · mm');
  assert.equal(deriveStepProfile(ap214Header, { hasMeshes: false, locale: 'ko' }), 'STEP AP214 · 정밀 B-Rep 형상 · mm');

  // Mixed B-Rep/mesh or tessellated entities display AP242 mixed.
  assert.equal(deriveStepProfile(ap242Header, { hasMeshes: true, locale: 'en' }), 'STEP AP242 · B-Rep / mixed geometry · mm');
  assert.equal(deriveStepProfile(ap242Header, { hasMeshes: true, locale: 'ko' }), 'STEP AP242 · B-Rep/메시 혼합 형상 · mm');
  assert.equal(
    deriveStepProfile(`${ap242Header} TESSELLATED_SOLID('mesh')`, { hasMeshes: false, locale: 'ko' }),
    'STEP AP242 · B-Rep/메시 혼합 형상 · mm',
  );

  // Assembly displays AP242 assembly (or AP214 assembly when pure B-Rep AUTOMOTIVE_DESIGN).
  assert.equal(
    deriveStepProfile(`${ap242Header} NEXT_ASSEMBLY_USAGE_OCCURRENCE()`, { hasMeshes: false, locale: 'ko' }),
    'STEP AP242 · 어셈블리 · mm',
  );
  assert.equal(
    deriveStepProfile(ap242Header, { hasMeshes: false, hasAssembly: true, locale: 'en' }),
    'STEP AP242 · assembly · mm',
  );
  assert.equal(
    deriveStepProfile(`${ap214Header} NEXT_ASSEMBLY_USAGE_OCCURRENCE()`, { hasMeshes: false, locale: 'en' }),
    'STEP AP214 · B-Rep assembly · mm',
  );

  // Integration via createStepPreparation on pure B-Rep owner (hasMeshes: false) with AP242 text.
  const s = setup();
  s.owner = { ...s.owner, hasMeshes: false, hasVisibleMeshes: false };
  const work = s.control.prepare();
  s.jobs[0].resolve({ text: ap242Header });
  await work;
  assert.match(s.preview!.profile, /AP214/);
});

test('StepExportPanel applies comfortable padding and blocks invalid filenames (#1889, #1899)', () => {
  const controller = {
    editablePreview: null,
    stepPreview: {
      name: 'Bracket-01',
      meshes: 'auto',
      rootScope: 'all',
      hasMeshes: false,
      stage: 'ready',
      profile: 'STEP AP214 · B-Rep geometry · mm',
      losses: [],
    },
    exportFileStem: 'bad:name*',
    changeExportFileStem() {},
    clearStepAsk() {},
    exportStepFile: async () => {},
    downloadStep() {},
  } as unknown as ModelExportController;

  const html = renderToStaticMarkup(createElement(StudioLocaleProvider, null, createElement(StepExportPanel, { controller })));
  assert.match(html, /data-step-export-panel="true"/);
  assert.match(html, /!p-3/);
  assert.match(html, /!gap-2\.5/);
  assert.match(html, /data-export-filename-error="reserved-chars"/);
  assert.match(html, /disabled=""[^>]*>Export<\/button>/);
});
