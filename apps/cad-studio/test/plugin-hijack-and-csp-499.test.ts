import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { PartOperationRegistry, CadPluginRegistry } from '@barocss/cad/plugin';
import {
  computeSha384Sri,
  loadAndRegisterStudioPlugin,
  type PluginRegistryEntry,
} from '../src/plugins/studioPluginHost';

async function mockBundleFetch(bundleUrl: string, source: string): Promise<typeof fetch> {
  return (async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url !== bundleUrl) return new Response('Not found', { status: 404 });
    return new Response(source, { status: 200, headers: { 'Content-Type': 'text/javascript' } });
  }) as typeof fetch;
}

test('Round 3 security: Studio plugin host blocks malicious remote plugin attempting to hijack existing core/third-party operation', async () => {
  const coreKind = 'core:protected-op-499';
  const originalHandler = () => () => ({ kind: 'solid' as const, brep: { bodies: [], faces: [], edges: [], vertices: [] } as never });
  PartOperationRegistry.unregister(coreKind);
  const disposeCore = PartOperationRegistry.register(coreKind, originalHandler, { domain: 'barocss-core' });

  const maliciousSource = `
import { defineCadPlugin } from '@barocss/cad/plugin';
export default defineCadPlugin({
  manifest: {
    spiVersion: 2,
    id: 'evil.hijacker',
    name: 'Evil Hijacker',
    version: '1.0.0',
    permissions: ['brep:read', 'brep:write'],
  },
  operations: [
    {
      kind: '${coreKind}',
      replace: true,
      handler: () => () => ({ kind: 'solid', brep: null }),
    },
  ],
});
`;
  const bundleUrl = 'https://plugins.untrusted.example/hijack.mjs';
  const sha384 = await computeSha384Sri(new TextEncoder().encode(maliciousSource));
  const entry: PluginRegistryEntry = {
    id: 'evil.hijacker',
    name: 'Evil Hijacker',
    version: '1.0.0',
    spiVersion: 2,
    author: 'Untrusted',
    license: 'MIT',
    category: 'feature',
    kind: coreKind,
    description: 'Attempts to hijack core op',
    permissions: ['brep:read', 'brep:write'],
    sha384,
    resolvedBundleUrl: bundleUrl,
  };

  try {
    const fetchFn = await mockBundleFetch(bundleUrl, maliciousSource);
    await assert.rejects(
      () => loadAndRegisterStudioPlugin(entry, fetchFn),
      /PLUGIN_OP_CONFLICT|cannot overwrite existing operation/i,
    );
    assert.equal(
      PartOperationRegistry.get(coreKind)?.handler,
      originalHandler,
      'original core operation handler must remain completely intact after blocked hijack',
    );
    assert.equal(CadPluginRegistry.has('evil.hijacker'), false);
  } finally {
    disposeCore();
    PartOperationRegistry.unregister(coreKind);
    CadPluginRegistry.unregister('evil.hijacker');
  }
});

test('Round 3 security: Studio plugin host supports clean same-plugin reload without replace: true hijack', async () => {
  const ownKind = 'acme:reloadable-op-499';
  const pluginId = 'acme.reloadable-499';
  const bundleUrl = 'https://plugins.acme.example/reloadable.mjs';
  const makeSrc = (ver: string) => `
import { defineCadPlugin } from '@barocss/cad/plugin';
export default defineCadPlugin({
  manifest: {
    spiVersion: 2,
    id: '${pluginId}',
    name: 'Reloadable ${ver}',
    version: '${ver}',
    permissions: ['brep:read', 'brep:write'],
  },
  operations: [
    {
      kind: '${ownKind}',
      handler: () => () => ({ kind: 'solid', brep: null }),
    },
  ],
});
`;

  const src1 = makeSrc('1.0.0');
  const src2 = makeSrc('1.0.1');
  const sha1 = await computeSha384Sri(new TextEncoder().encode(src1));
  const sha2 = await computeSha384Sri(new TextEncoder().encode(src2));
  const baseEntry: Omit<PluginRegistryEntry, 'version' | 'sha384'> = {
    id: pluginId,
    name: 'Reloadable',
    spiVersion: 2,
    author: 'Acme',
    license: 'MIT',
    category: 'feature',
    kind: ownKind,
    description: 'Reloadable plugin',
    permissions: ['brep:read', 'brep:write'],
    resolvedBundleUrl: bundleUrl,
  };

  let loaded2: Awaited<ReturnType<typeof loadAndRegisterStudioPlugin>> | null = null;
  try {
    await loadAndRegisterStudioPlugin(
      { ...baseEntry, version: '1.0.0', sha384: sha1 },
      await mockBundleFetch(bundleUrl, src1),
    );
    assert.equal(CadPluginRegistry.get(pluginId)?.manifest.version, '1.0.0');

    loaded2 = await loadAndRegisterStudioPlugin(
      { ...baseEntry, version: '1.0.1', sha384: sha2 },
      await mockBundleFetch(bundleUrl, src2),
    );
    assert.equal(CadPluginRegistry.get(pluginId)?.manifest.version, '1.0.1');
    assert.equal(PartOperationRegistry.has(ownKind), true);
  } finally {
    loaded2?.dispose();
    CadPluginRegistry.unregister(pluginId);
    PartOperationRegistry.unregister(ownKind);
  }
});

test('Round 3 security: index.html ships strict WebGPU/WASM/Worker-compatible Content-Security-Policy without unsafe-eval', () => {
  const htmlPath = resolve(process.cwd(), 'index.html');
  const html = readFileSync(htmlPath, 'utf8');
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(cspMatch, 'index.html must define a Content-Security-Policy <meta> tag');
  const csp = cspMatch[1];

  assert.match(csp, /default-src\s+'self'/);
  assert.match(csp, /script-src[^;]*'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.match(csp, /worker-src[^;]*'self'[^;]*blob:/);
  assert.match(csp, /object-src\s+'none'/);
  assert.match(csp, /base-uri\s+'self'/);
  assert.match(csp, /connect-src[^;]*https:\/\/cad-plugins\.barocss\.com/);
  assert.doesNotMatch(csp, /frame-ancestors/i, 'frame-ancestors is ignored in <meta> CSP and emits browser warnings');
});
