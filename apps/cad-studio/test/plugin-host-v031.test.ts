import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  computeSha384Sri,
  createDevPluginRegistryEntry,
  defaultValuesForPluginSchema,
  executeLoadedPluginIntoDoc,
  inspectLoadedPluginCatalog,
  isAllowedLoopbackDevPluginUrl,
  loadAndRegisterStudioPlugin,
  OFFLINE_FALLBACK_REGISTRY,
  parseDevPluginQueryParam,
  parseInstallPluginQueryParam,
  resolvePluginTrustBadge,
  rewriteBareSdkImportsForHost,
  verifyPluginBundleSecurity,
} from '../src/plugins/studioPluginHost';
import { parseWaveADiagnosticSummary } from '../src/ui/threadClearancePresets';

test('Plugin Host: parses ?installPlugin=<id>, verifies SHA-384 SRI & static security, and rejects tampered/unsafe bundles', async () => {
  assert.equal(parseInstallPluginQueryParam('?installPlugin=barocss-gears-pro'), 'barocss-gears-pro');
  assert.equal(parseInstallPluginQueryParam('?foo=1&installPlugin=aluminum-8020-profiles'), 'aluminum-8020-profiles');
  assert.equal(parseInstallPluginQueryParam('?installPlugin=../bad'), null);
  assert.equal(parseInstallPluginQueryParam(''), null);

  const safeCode = 'export const ok = 42;';
  const safeBytes = new TextEncoder().encode(safeCode);
  const sri = await computeSha384Sri(safeBytes);
  assert.ok(sri.startsWith('sha384-'));

  const valid = await verifyPluginBundleSecurity(safeBytes, safeCode, sri);
  assert.equal(valid.ok, true);

  const tampered = await verifyPluginBundleSecurity(safeBytes, safeCode, 'sha384-INVALIDHASH0000000000000000000000');
  assert.equal(tampered.ok, false);
  if (!tampered.ok) assert.match(tampered.reason, /SHA-384 SRI mismatch/);

  const unsafeCode = 'export const x = window.location.href;';
  const unsafeBytes = new TextEncoder().encode(unsafeCode);
  const unsafeSri = await computeSha384Sri(unsafeBytes);
  const unsafeRes = await verifyPluginBundleSecurity(unsafeBytes, unsafeCode, unsafeSri);
  assert.equal(unsafeRes.ok, false);
  if (!unsafeRes.ok) assert.match(unsafeRes.reason, /window access/);

  const rewritten = rewriteBareSdkImportsForHost(
    'import { evaluateCadPart, outputOf } from "@barocss/cad";\nimport * as CadPlugin from "@barocss/cad/plugin";',
  );
  assert.ok(rewritten.includes('globalThis.__BAROCSS_CAD_PLUGIN_SDK__["@barocss/cad"]'));
  assert.ok(rewritten.includes('globalThis.__BAROCSS_CAD_PLUGIN_SDK__["@barocss/cad/plugin"]'));
});

test('Plugin Host: loads @barocss/cad/plugin v2 bundle with verified SHA-384, renders schema defaults, and inserts live 3D B-Rep solid', async () => {
  const sampleBundle = `
    import { evaluateCadPart, outputOf } from "@barocss/cad";
    import * as CadPlugin from "@barocss/cad/plugin";
    const schema = Object.freeze({
      widthMm: Object.freeze({ kind: "length", label: "Width", defaultMm: 28, minMm: 5, maxMm: 100 }),
      heightMm: Object.freeze({ kind: "length", label: "Height", defaultMm: 14, minMm: 2, maxMm: 80 }),
      pressureAngleDeg: Object.freeze({ kind: "angle", label: "Pressure Angle", defaultDeg: 20, minDeg: 14.5, maxDeg: 25 }),
    });
    const op = Object.freeze({
      kind: "test-plugin-block",
      domain: "plugin-test",
      params: schema,
      ui: Object.freeze({ label: "Test Plugin Block", ribbonTab: "Design", ribbonGroup: "Plugins" }),
      mcp: Object.freeze({ toolName: "test_plugin_block", description: "Create a test block" }),
      handler: (feature) => () => {
        const w = typeof feature.widthMm === "number" ? feature.widthMm : 28;
        const h = typeof feature.heightMm === "number" ? feature.heightMm : 14;
        const snap = evaluateCadPart({
          format: "barocss-cad-part",
          version: 1,
          units: "mm",
          parameters: {},
          features: [
            {
              id: "sk",
              kind: "sketch",
              profile: "loop",
              segments: [
                { kind: "line", start: [0, 0], end: [w, 0] },
                { kind: "line", start: [w, 0], end: [w, w] },
                { kind: "line", start: [w, w], end: [0, w] },
                { kind: "line", start: [0, w], end: [0, 0] },
              ],
            },
            { id: "b", kind: "extrude", sketch: "sk", height: h },
          ],
        });
        return { kind: "solid", brep: outputOf(snap, "b").brep };
      },
    });
    const plugin = CadPlugin.defineCadPlugin({
      manifest: {
        spiVersion: 2,
        id: "test-plugin-block",
        name: "Test Plugin Block",
        version: "1.0.0",
        sdkRange: "^0.3.1",
        permissions: ["brep:write"],
      },
      operations: [op],
    });
    export default plugin;
  `;
  const rawBytes = new TextEncoder().encode(sampleBundle);
  const sha384 = await computeSha384Sri(rawBytes);

  const mockFetch = (async () => new Response(rawBytes, { status: 200 })) as unknown as typeof fetch;
  const entry = {
    ...OFFLINE_FALLBACK_REGISTRY.plugins[0],
    id: 'test-plugin-block',
    name: 'Test Plugin Block',
    sha384,
    resolvedBundleUrl: 'https://example.test/test-plugin-block.mjs',
  };

  const loaded = await loadAndRegisterStudioPlugin(entry, mockFetch);
  try {
    assert.equal(loaded.verifiedSha384, sha384);
    const defaults = defaultValuesForPluginSchema(loaded.paramSchema);
    assert.deepEqual(defaults, { widthMm: 28, heightMm: 14, pressureAngleDeg: 20 });
    const insp = inspectLoadedPluginCatalog(loaded);
    assert.equal(insp.kind, 'feature');
    assert.ok(insp.summary.includes('test-plugin-block'));

    const inserted = executeLoadedPluginIntoDoc(emptyDoc(), loaded, { widthMm: 36, heightMm: 18 });
    assert.ok(inserted.faceCount >= 6);
    const ev = evaluateDoc(inserted.doc);
    assert.equal(ev.ok, true, 'Inserted plugin B-Rep solid evaluates cleanly in StudioDoc');
    if (ev.ok) {
      assert.equal(ev.bodies.length, 1);
    }
  } finally {
    loaded.dispose();
  }
});

test('Wave A v0.3.1 Diagnostics: parses *_BUDGET_EXCEEDED and SELF_INTERSECTING_RAIL / CROSSING_GUIDE_RAILS', () => {
  const budget = parseWaveADiagnosticSummary({
    title: 'STEP import refused',
    hint: 'File too large',
    detail: '[STEP_BUDGET_EXCEEDED] measured: 120000 entities, limit: 50000 entities',
  });
  assert.ok(budget);
  assert.equal(budget.kind, 'import-budget');
  assert.equal(budget.code, 'STEP_BUDGET_EXCEEDED');
  assert.ok(budget.badge.includes('120000 / 50000'));

  const rail = parseWaveADiagnosticSummary({
    title: 'Loft failed',
    hint: 'Guide rails cross',
    detail: '[CROSSING_GUIDE_RAILS] crossing at [12.5, 4.0, 8.2]',
  });
  assert.ok(rail);
  assert.equal(rail.kind, 'rail-intersection');
  assert.equal(rail.code, 'CROSSING_GUIDE_RAILS');
  assert.ok(rail.badge.includes('12.5, 4.0, 8.2'));

  assert.equal(parseWaveADiagnosticSummary({ title: 'OK', hint: 'Done', detail: '' }), null);
});

test('Local Developer Mode (?devPlugin=): strictly allows loopback only, rejects non-localhost, and resolves Official vs Community trust badges', async () => {
  assert.equal(isAllowedLoopbackDevPluginUrl('http://localhost:4173/plugin.mjs'), true);
  assert.equal(isAllowedLoopbackDevPluginUrl('http://127.0.0.1:4173/plugin.mjs'), true);
  assert.equal(isAllowedLoopbackDevPluginUrl('http://[::1]:4173/plugin.mjs'), true);
  assert.deepEqual(
    parseDevPluginQueryParam('?devPlugin=http%3A%2F%2F127.0.0.1%3A4173%2Fplugin.mjs'),
    { ok: true, url: 'http://127.0.0.1:4173/plugin.mjs' },
  );

  for (const bad of [
    'https://evil.example/plugin.mjs',
    'http://192.168.1.42:4173/plugin.mjs',
    'http://localhost.evil.com/plugin.mjs',
    'http://user:pass@127.0.0.1:4173/plugin.mjs',
    'javascript:alert(1)',
    'file:///tmp/plugin.mjs',
  ]) {
    assert.equal(isAllowedLoopbackDevPluginUrl(bad), false, `must reject ${bad}`);
    const parsed = parseDevPluginQueryParam(`?devPlugin=${encodeURIComponent(bad)}`);
    assert.ok(parsed && !parsed.ok, `parseDevPluginQueryParam must reject ${bad}`);
  }
  assert.equal(parseDevPluginQueryParam('?foo=bar'), null);

  assert.deepEqual(resolvePluginTrustBadge({ verified: true, trust: 'official' }), { tier: 'official', label: 'Official Verified' });
  assert.deepEqual(resolvePluginTrustBadge({ verified: true }), { tier: 'official', label: 'Official Verified' });
  assert.deepEqual(resolvePluginTrustBadge({ verified: false, trust: 'community' }), { tier: 'community', label: 'Community' });
  assert.deepEqual(resolvePluginTrustBadge({ verified: false }), { tier: 'community', label: 'Community' });
  const devEntry = createDevPluginRegistryEntry('http://127.0.0.1:4173/my-gear.mjs');
  assert.deepEqual(resolvePluginTrustBadge(devEntry), { tier: 'local-dev', label: 'Local Dev' });

  let seenUrl = '';
  let seenInit: RequestInit | undefined;
  const miniBundle = new TextEncoder().encode('export default { register: () => () => {} };');
  const mockFetch = (async (url: string, init?: RequestInit) => {
    seenUrl = String(url);
    seenInit = init;
    return new Response(miniBundle, { status: 200 });
  }) as unknown as typeof fetch;
  const loaded = await loadAndRegisterStudioPlugin(devEntry, mockFetch, { cacheBust: true });
  loaded.dispose();
  assert.ok(seenUrl.includes('_t='), `expected cache-busting _t param in ${seenUrl}`);
  assert.equal(seenInit?.cache, 'no-store');
});
