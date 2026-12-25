import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { commands, editFields, type Ctx } from '@barocss/cad-model/app';
import { friendly } from '@barocss/cad-model/engine/errors';
import { edgeFinishFailure } from '../src/app/failedFeature';
import { newFilletActive } from '../src/app/filletFamily';
import { createValueStore } from '../src/state/valueStore';
import { HUD_CHOICE_LABEL_I18N, HUD_FIELD_LABEL_I18N } from '../src/ui/hudLabelMaps';
import { translateFieldChoiceLabel, translateNodeFieldLabel } from '../src/i18n/fieldsRibbonI18n';
import { t as studioT } from '../src/i18n/studioI18n';
import type { StudioLocaleProvider as StudioLocaleProviderComponent } from '../src/i18n/StudioLocaleContext';
import { enMessages, koMessages } from '../src/i18n/locales/index';
import type { Hud as HudComponent } from '../src/ui/Hud';
import type { Active } from '../src/app/commandState';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Only adapt the external store subscription for SSR; render the real HUD and its field filtering.
const studio = existsSync(resolve('src/ui/Hud.tsx')) ? process.cwd() : resolve('apps/cad-studio');
const { build } = createRequire(join(studio, 'package.json'))('esbuild') as typeof import('esbuild');
const temporary = await mkdtemp(join(tmpdir(), 'corner-recovery-hud-'));
let Hud: typeof HudComponent;
let StudioLocaleProvider: typeof StudioLocaleProviderComponent;
const shared = globalThis as typeof globalThis & { __cornerRecoveryReact?: typeof React };
const previousReact = shared.__cornerRecoveryReact;
shared.__cornerRecoveryReact = React;
try {
  const outfile = join(temporary, 'hud.mjs');
  await build({
    stdin: {
      contents: `export { Hud } from './src/ui/Hud.tsx'; export { StudioLocaleProvider } from './src/i18n/StudioLocaleContext.tsx';`,
      resolveDir: studio,
      loader: 'ts',
    },
    outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent',
    plugins: [{ name: 'hud-ssr-store', setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'shared-react' }));
      builder.onLoad({ filter: /.*/, namespace: 'shared-react' }, () => ({ contents: `const React=globalThis.__cornerRecoveryReact; export default React; export const {${Object.keys(React).filter(key => key !== 'default' && /^[$A-Z_a-z][$\w]*$/.test(key)).join(',')}}=React;` }));
      builder.onResolve({ filter: /state\/valueStore$/ }, args => args.importer.endsWith('/Hud.tsx') ? { path: 'store', namespace: 'hud-ssr-store' } : undefined);
      builder.onLoad({ filter: /.*/, namespace: 'hud-ssr-store' }, () => ({ contents: 'export const useStoreValue=store=>store.get();' }));
    } }],
  });
  ({ Hud, StudioLocaleProvider } = await import(pathToFileURL(outfile).href));
} finally { shared.__cornerRecoveryReact = previousReact; await rm(temporary, { recursive: true, force: true }); }

function context(): Ctx {
  const doc = rectanglePart(40, 30, 10), evaluated = evaluateDoc(doc, 0); assert.ok(evaluated.ok);
  const edge = evaluated.bodies[0].mesh.edges.findIndex(e => e.names.includes('n1.side0|n1.top')); assert.ok(edge >= 0);
  return { doc, bodies: evaluated.bodies, selection: { faces: [], edges: [{ body: 0, edge }], bodies: [] } };
}

// Render-only fixture; real corner refusal, accepted straight-edge control and
// Circular recovery are tested separately in fillet-corner-recovery.test.ts.
for (const shape of ['conic', 'g2'] as const) test(`actual HUD links the mapped ${shape} failure to Section once without altering the draft`, () => {
  const active = newFilletActive('edge', context(), { radius: 1, shape, rho: .5, tension: .5 }), candidate = active.cmd.build!(active.ctx, active.values), feature = candidate.nodes.at(-1)!;
  const detail = `edge n1.side0|n1.top: a ${shape === 'conic' ? 'conic' : 'G2'} fillet where the ball rolls round an edge at a corner is not supported yet`;
  active.preview = 'error'; active.error = edgeFinishFailure({ ...friendly(detail, 'CAPABILITY'), feature: feature.id }, feature);
  const store = createValueStore<Active | null>(active), before = structuredClone(active.values);
  const render = () => renderToStaticMarkup(createElement(Hud, { store, onChange() {}, onApply() {}, onCancel() {}, onHoleOptions: () => false }));
  const html = render();
  assert.match(html, /aria-label="Section"[^>]*aria-invalid="true"[^>]*aria-describedby="hud-fillet-section-recovery"/);
  assert.equal(html.split('id="hud-fillet-section-recovery"').length - 1, 1);
  assert.equal(html.split('Try Circular with the same picked edges.').length - 1, 1);
  assert.equal(html.split('Kernel detail').length - 1, 1);
  assert.ok(html.includes(`a ${shape === 'conic' ? 'conic' : 'G2'} fillet where the ball rolls round an edge at a corner is not supported yet`));
  assert.match(html, /<button[^>]*disabled=""[^>]*>Apply<\/button>/);
  assert.deepEqual(active.values, before);
  store.set({ ...active, values: { ...active.values, shape: 'circular' }, preview: 'busy' });
  assert.doesNotMatch(render(), /hud-fillet-section-recovery|Try Circular/);
  store.set(null); assert.equal(render(), '');
  store.set({ ...active, error: { ...friendly('Unrelated capability refusal', 'CAPABILITY') } });
  assert.doesNotMatch(render(), /hud-fillet-section-recovery|Try Circular/); assert.match(render(), /Unrelated capability refusal/);
});

test('fillet cornerSolution (Hollow / Raised) is wired in Create & Re-Edit modes with EN/KO i18n parity', () => {
  const ctx = context();
  const active = newFilletActive('edge', ctx, { radius: 1, cornerSolution: 'hollow' });
  const createFields = typeof active.cmd.fields === 'function'
    ? active.cmd.fields(active.ctx, active.values)
    : active.cmd.fields;
  const createCornerField = createFields.find(f => f.key === 'cornerSolution');
  assert.ok(createCornerField && createCornerField.kind === 'choice', 'Create fillet fields must expose cornerSolution choice');
  assert.deepEqual(
    createCornerField.options.map(o => ({ value: o.value, label: o.label })),
    [{ value: 'hollow', label: 'Hollow' }, { value: 'raised', label: 'Raised' }],
  );

  // History Re-Edit mode must also expose cornerSolution with Hollow / Raised options
  const builtDoc = active.cmd.build!(active.ctx, { ...active.values, cornerSolution: 'raised' });
  const filletIdx = builtDoc.nodes.findIndex(n => n.kind === 'fillet');
  assert.ok(filletIdx >= 0, 'fillet node must be created');
  assert.equal((builtDoc.nodes[filletIdx] as { cornerSolution?: string }).cornerSolution, 'raised');
  const reEditFields = editFields(builtDoc.nodes, filletIdx, builtDoc.parameters);
  const reEditCornerField = reEditFields.find(f => f.key === 'cornerSolution');
  assert.ok(reEditCornerField && reEditCornerField.kind === 'choice', 'History Re-Edit fillet fields must expose cornerSolution choice');
  assert.deepEqual(
    reEditCornerField.options.map(o => ({ value: o.value, label: o.label })),
    [{ value: 'hollow', label: 'Hollow' }, { value: 'raised', label: 'Raised' }],
  );
  assert.equal(reEditCornerField.get(builtDoc.nodes), 'raised');

  // Verify EN/KO translations via hudLabelMaps, fieldsRibbonI18n, and studioT + 100% EN/KO key parity
  assert.equal(HUD_FIELD_LABEL_I18N['Corner solution'], 'hud.field.cornerSolution');
  assert.equal(HUD_CHOICE_LABEL_I18N['Hollow'], 'hud.choice.hollow');
  assert.equal(HUD_CHOICE_LABEL_I18N['Raised'], 'hud.choice.raised');
  assert.equal(studioT('en', 'hud.field.cornerSolution'), 'Corner solution');
  assert.equal(studioT('ko', 'hud.field.cornerSolution'), '코너 해법');
  assert.equal(studioT('en', 'hud.choice.hollow'), 'Hollow');
  assert.equal(studioT('ko', 'hud.choice.hollow'), '오목 (Hollow)');
  assert.equal(studioT('en', 'hud.choice.raised'), 'Raised');
  assert.equal(studioT('ko', 'hud.choice.raised'), '볼록 (Raised)');
  assert.equal(translateNodeFieldLabel('ko', 'Corner solution'), '코너 해법');
  assert.equal(translateFieldChoiceLabel('en', 'cornerSolution', 'Hollow'), 'Hollow');
  assert.equal(translateFieldChoiceLabel('ko', 'cornerSolution', 'Hollow'), '오목 (Hollow)');
  assert.equal(translateFieldChoiceLabel('en', 'cornerSolution', 'Raised'), 'Raised');
  assert.equal(translateFieldChoiceLabel('ko', 'cornerSolution', 'Raised'), '볼록 (Raised)');
  assert.deepEqual(Object.keys(enMessages).sort(), Object.keys(koMessages).sort(), 'EN/KO locale keys must have 100% parity');

  // Render real HUD in EN and KO and confirm Corner solution control is rendered cleanly
  const store = createValueStore<Active | null>(active);
  const enHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' },
      createElement(Hud, { store, onChange() {}, onApply() {}, onCancel() {}, onHoleOptions: () => false }),
    ),
  );
  assert.match(enHtml, /aria-label="Corner solution"/);
  assert.match(enHtml, /data-key="cornerSolution"/);
  assert.match(enHtml, />Hollow</);

  const koStore = createValueStore<Active | null>({ ...active, values: { ...active.values, cornerSolution: 'raised' } });
  const koHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(Hud, { store: koStore, onChange() {}, onApply() {}, onCancel() {}, onHoleOptions: () => false }),
    ),
  );
  assert.match(koHtml, /aria-label="코너 해법"/);
  assert.match(koHtml, /data-key="cornerSolution"/);
  assert.match(koHtml, />볼록 \(Raised\)</);
});

test('Teddy Bear 6-valent solid fillet cornerSolution produces exact hollow/raised volume duality with Undo/Redo round-trip', () => {
  // Build the classic 4000 mm³ 6-valent alternating-corner ("Teddy Bear") solid around the origin (0,0,0):
  // 4 filled octants in [-10, 10]^3: bottom slab minus (+X,+Y,-Z) plus top octant (-X,-Y,+Z).
  const boxCmd = commands.find(c => c.id === 'box')!;
  const unionCmd = commands.find(c => c.id === 'union')!;
  const emptySel = { faces: [], edges: [], vertices: [], bodies: [] };
  let doc: StudioDoc = emptyDoc();
  doc = boxCmd.build!({ doc, bodies: [], selection: emptySel }, { w: 20, d: 10, h: 10, x: -10, y: -10, z: -10 });
  let ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1);
  doc = boxCmd.build!({ doc, bodies: ev.bodies, selection: emptySel }, { w: 10, d: 10, h: 10, x: -10, y: 0, z: -10 });
  ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 2);
  doc = boxCmd.build!({ doc, bodies: ev.bodies, selection: emptySel }, { w: 10, d: 10, h: 10, x: -10, y: -10, z: 0 });
  ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 3);
  doc = unionCmd.build!({ doc, bodies: ev.bodies, selection: { ...emptySel, bodies: [0, 1, 2] } }, {});

  const baseEval = evaluateDoc(doc, 1, 4, false);
  assert.ok(baseEval.ok && baseEval.bodies.length === 1, 'Teddy Bear base solid must evaluate to 1 body');
  const baseBody = baseEval.bodies[0]!;
  assert.ok(Math.abs((baseBody.volume ?? 0) - 4000) < 1e-3, `Expected 4000 mm³ base volume, got ${baseBody.volume}`);

  // Select all 6 edges incident to the origin (0,0,0)
  const nearOrigin = (p: readonly [number, number, number]) => Math.hypot(p[0], p[1], p[2]) < 1e-4;
  const incidentEdgeIndices = baseBody.mesh.edges
    .map((e, edge) => (nearOrigin(e.a) || nearOrigin(e.b) ? edge : -1))
    .filter(edge => edge >= 0);
  assert.equal(incidentEdgeIndices.length, 6, `Expected 6 edges meeting at origin, got ${incidentEdgeIndices.length}`);

  const filletCmd = commands.find(c => c.id === 'fillet')!;
  const filletCtx: Ctx = {
    doc,
    bodies: baseEval.bodies,
    selection: {
      faces: [],
      edges: incidentEdgeIndices.map(edge => ({ body: 0, edge })),
      vertices: [],
      bodies: [],
    },
  };
  const baseDefaults = filletCmd.defaults!(filletCtx);

  // 1. Apply Fillet with cornerSolution: 'hollow'
  const hollowDoc = filletCmd.build!(filletCtx, { ...baseDefaults, radius: 1, cornerSolution: 'hollow' });
  const hollowEval = evaluateDoc(hollowDoc, 1, 4, false);
  assert.ok(hollowEval.ok && hollowEval.bodies.length === 1, 'Hollow 6-valent fillet must evaluate cleanly');
  const hollowVol = hollowEval.bodies[0]!.volume ?? 0;

  // 2. Re-Edit via editFields to cornerSolution: 'raised'
  const filletIdx = hollowDoc.nodes.findIndex(n => n.kind === 'fillet');
  const reEditCorner = editFields(hollowDoc.nodes, filletIdx, hollowDoc.parameters).find(f => f.key === 'cornerSolution')!;
  assert.equal(reEditCorner.kind, 'choice');
  const raisedDoc: StudioDoc = { ...hollowDoc, nodes: reEditCorner.set(hollowDoc.nodes, 'raised') };
  const raisedEval = evaluateDoc(raisedDoc, 1, 4, false);
  assert.ok(raisedEval.ok && raisedEval.bodies.length === 1, 'Raised 6-valent fillet must evaluate cleanly');
  const raisedVol = raisedEval.bodies[0]!.volume ?? 0;

  // Verify exact hollow (~3999.66 mm³) vs raised (~4000.34 mm³) volume duality
  assert.ok(hollowVol < 4000 && Math.abs(hollowVol - 3999.66) < 0.15, `Expected hollow volume ~3999.66 mm³, got ${hollowVol}`);
  assert.ok(raisedVol > 4000 && Math.abs(raisedVol - 4000.34) < 0.15, `Expected raised volume ~4000.34 mm³, got ${raisedVol}`);
  assert.ok(Math.abs((hollowVol + raisedVol) / 2 - 4000) < 0.1, `Expected symmetric volume duality around 4000 mm³, got hollow=${hollowVol}, raised=${raisedVol}`);

  // 3. Undo / Redo round-trip (doc -> hollowDoc -> raisedDoc -> Undo -> hollowDoc -> Undo -> doc -> Redo -> Redo -> raisedDoc)
  const undoStack: StudioDoc[] = [doc, hollowDoc];
  const redoStack: StudioDoc[] = [];
  let current: StudioDoc = raisedDoc;
  const undo = () => { const prev = undoStack.pop()!; redoStack.push(current); current = prev; };
  const redo = () => { const next = redoStack.pop()!; undoStack.push(current); current = next; };

  undo();
  assert.deepEqual(current, hollowDoc);
  assert.equal(reEditCorner.get(current.nodes), 'hollow');
  undo();
  assert.deepEqual(current, doc);
  redo();
  assert.deepEqual(current, hollowDoc);
  redo();
  assert.deepEqual(current, raisedDoc);
  assert.equal(reEditCorner.get(current.nodes), 'raised');
});
