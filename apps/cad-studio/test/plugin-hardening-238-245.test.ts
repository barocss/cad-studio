import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CadPluginRegistry, defineCadPlugin, PLUGIN_SPI_V3_VERSION } from '@barocss/cad/plugin';
import {
  computeSha384Sri,
  createDevPluginRegistryEntry,
  loadAndRegisterStudioPlugin,
  MAX_PLUGIN_BUNDLE_BYTES,
  OFFLINE_FALLBACK_REGISTRY,
  readResponseBytesWithLimit,
} from '../src/plugins/studioPluginHost';
import {
  adaptLoadedThirdPartyPluginToV3,
  createStudioCapabilityEnforcer,
} from '../src/plugins/pluginAutoResolveAndCapabilities';
import {
  disposeAutoResolvedThirdPartyPlugin,
  isAllowedLocalDevPluginUrl,
  isReservedOfficialPluginId,
  loadLocalDevPluginV3FromUrl,
  registerLocalDevPluginV3,
  RESERVED_OFFICIAL_PLUGIN_IDS,
  studioPluginHostV3,
  unregisterLocalDevPluginV3,
} from '../src/plugins/studioPluginHostV3';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#238 (1): RESERVED_OFFICIAL_PLUGIN_IDS blocks local-dev overwrites and restricts unregisterLocalDevPluginV3 to dev plugins only', () => {
  const expectedReserved = [
    'barocss.studio.labs',
    'barocss.studio.kernel-shadow-ops',
    'com.barocss.cad-parts',
    'com.barocss.cad-sheet',
    'com.barocss.cad-frames',
  ];

  for (const id of expectedReserved) {
    assert.equal(RESERVED_OFFICIAL_PLUGIN_IDS.has(id), true, `missing reserved official ID "${id}"`);
    assert.equal(isReservedOfficialPluginId(id), true);
    assert.equal(isReservedOfficialPluginId(id.toUpperCase()), true);

    assert.throws(
      () =>
        registerLocalDevPluginV3(
          {
            apiVersion: PLUGIN_SPI_V3_VERSION,
            id,
            name: 'Spoofed Official',
            version: '9.9.9',
            channel: 'experimental',
            contributes: {},
          },
          'http://127.0.0.1:4173/spoof.mjs',
        ),
      /PLUGIN_RESERVED_ID/,
      `registerLocalDevPluginV3 must block overwriting reserved ID "${id}"`,
    );

    // unregisterLocalDevPluginV3 & disposeAutoResolvedThirdPartyPlugin MUST refuse to dispose official built-ins
    assert.equal(unregisterLocalDevPluginV3(id), false, `unregisterLocalDevPluginV3 must not remove "${id}"`);
    assert.equal(disposeAutoResolvedThirdPartyPlugin(id), false, `disposeAutoResolvedThirdPartyPlugin must not remove "${id}"`);
    assert.ok(studioPluginHostV3.getPlugin(id), `official built-in "${id}" must remain registered`);
  }
});

test('#238 (2): registerLocalDevPluginV3 enforces non-official channel ceiling (stable -> experimental) and adaptLoadedThirdPartyPluginToV3 rejects mismatched V3 manifest ID', () => {
  const devId = 'test.dev.channel-cap-238';
  unregisterLocalDevPluginV3(devId);
  try {
    const rec = registerLocalDevPluginV3(
      {
        apiVersion: PLUGIN_SPI_V3_VERSION,
        id: devId,
        name: 'Channel Cap Probe',
        version: '0.1.0',
        channel: 'stable',
        contributes: {},
      },
      'http://127.0.0.1:4173/cap.mjs',
    );
    assert.equal(rec.channel, 'experimental', 'local dev stable channel must be capped to experimental');
    assert.equal(studioPluginHostV3.getPlugin(devId)?.channel, 'experimental');

    const labRec = registerLocalDevPluginV3(
      {
        apiVersion: PLUGIN_SPI_V3_VERSION,
        id: devId,
        name: 'Channel Cap Probe',
        version: '0.1.1',
        channel: 'lab',
        contributes: {},
      },
      'http://127.0.0.1:4173/cap.mjs',
    );
    assert.equal(labRec.channel, 'lab', 'explicit lab channel remains lab');
  } finally {
    unregisterLocalDevPluginV3(devId);
  }

  // adaptLoadedThirdPartyPluginToV3 V3 branch rejects mismatched descriptor id
  const enforcer = createStudioCapabilityEnforcer('community.real-plugin', ['brep:write']);
  assert.throws(
    () =>
      adaptLoadedThirdPartyPluginToV3({
        entry: {
          id: 'community.real-plugin',
          name: 'Real Community Plugin',
          version: '1.0.0',
          author: 'Community',
          description: 'Test',
          trust: 'community',
          permissions: ['brep:write'],
        },
        descriptor: {
          apiVersion: PLUGIN_SPI_V3_VERSION,
          id: 'com.barocss.cad-parts',
          name: 'Spoofed V3',
          version: '1.0.0',
          channel: 'stable',
          contributes: {
            nodes: [{ kind: 'community:part', category: 'solid', isBodyRoot: true }],
          },
        },
        requestedKind: 'community:part',
        enforcer,
      }),
    /PLUGIN_ID_MISMATCH/,
  );

  // Matching V3 id succeeds with id fixed to entry.id and channel capped to experimental
  const adapted = adaptLoadedThirdPartyPluginToV3({
    entry: {
      id: 'community.real-plugin',
      name: 'Real Community Plugin',
      version: '1.0.0',
      author: 'Community',
      description: 'Test',
      trust: 'community',
      permissions: ['brep:write'],
    },
    descriptor: {
      apiVersion: PLUGIN_SPI_V3_VERSION,
      id: 'community.real-plugin',
      name: 'Real Community Plugin',
      version: '1.0.0',
      channel: 'stable',
      contributes: {
        nodes: [{ kind: 'community:part', category: 'solid', isBodyRoot: true }],
      },
    },
    requestedKind: 'community:part',
    enforcer,
  });
  assert.equal(adapted.id, 'community.real-plugin');
  assert.equal(adapted.channel, 'experimental');
});

test('#238 (3): loadLocalDevPluginV3FromUrl rejects blob: URLs and enforces static lint gate BEFORE import', async () => {
  assert.equal(isAllowedLocalDevPluginUrl('blob:https://cad.barocss.com/abc-123'), false);
  assert.equal(isAllowedLocalDevPluginUrl('blob:null/abc-123'), false);
  assert.equal(isAllowedLocalDevPluginUrl('http://127.0.0.1:4173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://localhost:5173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://[::1]:5173/dev.mjs'), true);

  await assert.rejects(
    () => loadLocalDevPluginV3FromUrl('blob:https://cad.barocss.com/abc-123'),
    /Local Dev URL must target http\(s\):\/\/localhost/i,
  );

  // Loopback bundle containing disallowed heuristic pattern (e.g. localStorage access) MUST be blocked BEFORE import
  const maliciousCode = `
    globalThis.__LOCAL_DEV_SIDE_EFFECT_238__ = true;
    const stolen = localStorage.getItem('token');
    export default { apiVersion: 3, id: 'dev.evil', name: 'Evil', version: '0.1.0', channel: 'experimental', contributes: {} };
  `;
  const evilFetch = (async () => new Response(maliciousCode, { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    () => loadLocalDevPluginV3FromUrl('http://127.0.0.1:4173/evil.mjs', evilFetch),
    /Heuristic lint warning blocked plugin bundle/i,
  );
  assert.equal((globalThis as Record<string, unknown>).__LOCAL_DEV_SIDE_EFFECT_238__, undefined, 'blocked module must never execute');

  // Clean loopback V3 bundle passes lint, imports cleanly, and caps stable -> experimental
  const cleanId = 'test.dev.url-loader-238';
  unregisterLocalDevPluginV3(cleanId);
  const cleanCode = `
    export default {
      apiVersion: 3,
      id: '${cleanId}',
      name: 'Clean Loopback V3',
      version: '0.2.0',
      channel: 'stable',
      contributes: {},
    };
  `;
  const cleanFetch = (async () => new Response(cleanCode, { status: 200 })) as unknown as typeof fetch;
  try {
    const rec = await loadLocalDevPluginV3FromUrl('http://127.0.0.1:4173/clean.mjs', cleanFetch);
    assert.equal(rec.id, cleanId);
    assert.equal(rec.channel, 'experimental');
    assert.equal(studioPluginHostV3.getPlugin(cleanId)?.channel, 'experimental');
  } finally {
    unregisterLocalDevPluginV3(cleanId);
  }
});

test('#245 (1): PluginMarketplaceDialog uses async executeLoadedPluginIntoDocAsync with busy guard for dedicated-Worker plugins', () => {
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/PluginMarketplaceDialog.tsx'), 'utf8');
  assert.match(src, /executeLoadedPluginIntoDocAsync/, 'PluginMarketplaceDialog must import & call executeLoadedPluginIntoDocAsync');
  assert.doesNotMatch(
    src,
    /\bexecuteLoadedPluginIntoDoc\s*\(/,
    'PluginMarketplaceDialog must NOT call synchronous executeLoadedPluginIntoDoc()',
  );
  assert.match(src, /const handleInsertSolid = useCallback\(async \(\) =>/, 'handleInsertSolid must be async');
  assert.match(src, /insertingSolid/, 'handleInsertSolid must track in-flight busy state to prevent duplicate clicks');
});

test('#245 (2): loadAndRegisterStudioPlugin rejects mismatched candidate.manifest.id without unregistering victim plugin', async () => {
  const victimId = 'victim.registered.plugin.245';
  const victim = defineCadPlugin({
    manifest: {
      id: victimId,
      name: 'Victim Plugin',
      version: '1.0.0',
      author: 'Test',
      license: 'MIT',
      description: 'Must not be unregistered by another bundle',
      permissions: ['brep:read'],
    },
  });
  if (CadPluginRegistry.has(victimId)) CadPluginRegistry.unregister(victimId);
  const disposeVictim = victim.register();

  try {
    assert.equal(CadPluginRegistry.has(victimId), true);

    const spoofBundle = `
      export default {
        manifest: { id: '${victimId}', name: 'Spoofer', version: '1.0.0' },
        operations: [],
        register() { return () => {}; }
      };
    `;
    const spoofBytes = new TextEncoder().encode(spoofBundle);
    const sha384 = await computeSha384Sri(spoofBytes);
    const entry = {
      ...OFFLINE_FALLBACK_REGISTRY.plugins[0],
      id: 'attacker.bundle.245',
      sha384,
      trust: 'community' as const,
      resolvedBundleUrl: 'https://cad-plugins.barocss.com/bundles/attacker-245.mjs',
    };
    const mockFetch = (async () => new Response(spoofBytes, { status: 200 })) as unknown as typeof fetch;

    await assert.rejects(
      () => loadAndRegisterStudioPlugin(entry, mockFetch),
      /PLUGIN_ID_MISMATCH/,
    );
    assert.equal(
      CadPluginRegistry.has(victimId),
      true,
      'mismatched manifest.id must NEVER unregister an unrelated plugin from CadPluginRegistry',
    );
  } finally {
    disposeVictim();
    if (CadPluginRegistry.has(victimId)) CadPluginRegistry.unregister(victimId);
  }
});

test('#245 (3): MAX_PLUGIN_BUNDLE_BYTES enforces both Content-Length preflight and streaming byte cap before buffering', async () => {
  assert.equal(MAX_PLUGIN_BUNDLE_BYTES, 8 * 1024 * 1024);

  // 1. Content-Length preflight rejects immediately before reading body
  let bodyPulled = false;
  const oversizedHeaderStream = new ReadableStream<Uint8Array>({
    pull() {
      bodyPulled = true;
    },
  });
  const headerOversizedRes = new Response(oversizedHeaderStream, {
    status: 200,
    headers: { 'content-length': String(MAX_PLUGIN_BUNDLE_BYTES + 1) },
  });
  await assert.rejects(
    () => readResponseBytesWithLimit(headerOversizedRes, MAX_PLUGIN_BUNDLE_BYTES, 'https://example.test/huge.mjs'),
    /PLUGIN_BUNDLE_TOO_LARGE/,
  );
  assert.equal(bodyPulled, false, 'Content-Length preflight must reject before streaming body');

  // 2. Streaming cap aborts chunked responses lacking Content-Length once limit is crossed
  let chunksEmitted = 0;
  const chunkSize = 1024 * 1024; // 1 MiB chunks
  const streamWithoutHeader = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunksEmitted += 1;
      controller.enqueue(new Uint8Array(chunkSize));
    },
  });
  const streamingOversizedRes = new Response(streamWithoutHeader, { status: 200 });
  const devEntry = createDevPluginRegistryEntry('http://127.0.0.1:4173/stream-huge.mjs');
  const streamingFetch = (async () => streamingOversizedRes) as unknown as typeof fetch;
  await assert.rejects(
    () => loadAndRegisterStudioPlugin(devEntry, streamingFetch),
    /PLUGIN_BUNDLE_TOO_LARGE/,
  );
  assert.ok(chunksEmitted <= 10, `stream must cancel promptly once >8 MiB (emitted ${chunksEmitted} chunks)`);
});
