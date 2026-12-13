import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { outputOf } from '@barocss/cad';
import { ensureNodePluginsLoaded, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { snapshotOf } from '@barocss/cad-model/engine';
import { evaluateDoc } from '@barocss/cad-model/engine/evaluate';
import {
  OFFICIAL_DOMAIN_PLUGINS_V3,
  resolveStudioPluginNode,
  studioPluginHostV3,
} from '../src/plugins/studioPluginHostV3';
import { summarizePluginReadOnlyDiagnostics } from '../src/ui/PluginReadOnlyBanner';

const APP_ROOT = process.cwd();

test('v0.5.4 K5: official CadPluginV3 domain packs (parts/sheet/frames) are registered on studioPluginHostV3 (stable)', () => {
  assert.equal(OFFICIAL_DOMAIN_PLUGINS_V3.length, 3);
  const registered = studioPluginHostV3.listPlugins();
  const byId = new Map(registered.map(p => [p.id, p]));

  const parts = byId.get('com.barocss.cad-parts');
  const sheet = byId.get('com.barocss.cad-sheet');
  const frames = byId.get('com.barocss.cad-frames');

  assert.ok(parts, 'com.barocss.cad-parts must be registered on studioPluginHostV3');
  assert.ok(sheet, 'com.barocss.cad-sheet must be registered on studioPluginHostV3');
  assert.ok(frames, 'com.barocss.cad-frames must be registered on studioPluginHostV3');

  assert.equal(parts.channel, 'stable');
  assert.equal(sheet.channel, 'stable');
  assert.equal(frames.channel, 'stable');

  assert.equal(parts.contributes.nodes?.length, 39);
  assert.equal(sheet.contributes.nodes?.length, 26);
  assert.equal(frames.contributes.nodes?.length, 11);

  assert.equal(parts.contributes.actions?.length, 5);
  assert.equal(sheet.contributes.actions?.length, 6);
  assert.equal(frames.contributes.actions?.length, 6);
});

test('v0.5.4 K4: ensureNodePluginsLoaded resolves official packs & degrades missing plugin to cached B-Rep PLUGIN_MISSING_READONLY', async () => {
  const base = starterDoc();
  const baseSnap = snapshotOf(base);
  const firstOut = baseSnap.outputs[0];
  const firstOutId = typeof firstOut === 'string' ? firstOut : firstOut?.id;
  assert.ok(firstOutId, 'starterDoc must produce a valid B-Rep output');
  const cachedBrep = outputOf(baseSnap, firstOutId).brep;
  const docWithMissingPlugin: StudioDoc = {
    ...base,
    nodes: [
      ...base.nodes,
      {
        id: 'acme-custom-1',
        kind: 'acme:custom-bracket',
        pluginId: 'com.acme.custom-bracket',
        name: 'Acme Custom Bracket',
        fallbackSnapshot: {
          brep: cachedBrep,
          cachedAt: '2026-12-14T00:00:00Z',
        },
      } as unknown as StudioDoc['nodes'][number],
    ],
  };

  // 1. Official namespace resolves cleanly via resolveStudioPluginNode
  const officialResolution = await resolveStudioPluginNode({
    kind: 'parts:spur-gear',
    namespace: 'parts',
    pluginId: 'com.barocss.cad-parts',
    nodes: [],
  });
  assert.ok(
    typeof officialResolution === 'object' && officialResolution !== null && 'loaded' in officialResolution && officialResolution.loaded === true,
    'Official parts domain pack must resolve via resolveStudioPluginNode',
  );

  // 2. Missing third-party plugin degrades cleanly without throwing
  const ensured = await ensureNodePluginsLoaded(docWithMissingPlugin, resolveStudioPluginNode);
  assert.equal(ensured.allResolved, false);
  assert.equal(ensured.missing.length, 1);
  assert.equal(ensured.diagnostics.length, 1);
  assert.equal(ensured.diagnostics[0].code, 'PLUGIN_MISSING_READONLY');
  assert.equal(ensured.diagnostics[0].mode, 'cached-brep');
  assert.equal(ensured.diagnostics[0].readOnly, true);

  // 3. Real evaluateDoc renders cached B-Rep alongside built-in solid and emits pluginDiagnostics
  const evaluated = evaluateDoc(docWithMissingPlugin, 1);
  assert.equal(evaluated.ok, true, 'evaluateDoc must succeed with cached B-Rep fallback');
  if (evaluated.ok) {
    assert.ok(evaluated.bodies.length >= 2, `Expected built-in + cached fallback bodies, got ${evaluated.bodies.length}`);
    assert.ok(evaluated.pluginDiagnostics && evaluated.pluginDiagnostics.length === 1);
    const summary = summarizePluginReadOnlyDiagnostics(evaluated.pluginDiagnostics);
    assert.ok(summary);
    assert.equal(summary.count, 1);
    assert.equal(summary.cachedCount, 1);
    assert.equal(summary.skippedCount, 0);
    assert.deepEqual(summary.providers, ['com.acme.custom-bracket']);
  }
});

test('v0.5.4 K4: PluginReadOnlyBanner i18n EN/KO parity & dark-mode token safety', () => {
  const en = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/en.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/ko.json'), 'utf8')) as Record<string, string>;
  for (const key of [
    'pluginReadOnly.badge',
    'pluginReadOnly.cachedSummary',
    'pluginReadOnly.skippedSummary',
    'pluginReadOnly.openPluginsBtn',
    'pluginReadOnly.dismissAria',
  ]) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.json missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko.json missing ${key}`);
  }
  const bannerSource = readFileSync(resolve(APP_ROOT, 'src/ui/PluginReadOnlyBanner.tsx'), 'utf8');
  assert.equal(/\b(?:text|border|fill|stroke)-accent\b/.test(bannerSource), false, 'Never use dark hover token *-accent for visible foreground');
  assert.equal(/<button\b/.test(bannerSource), false, 'Use shadcn Button instead of raw <button>');
});
