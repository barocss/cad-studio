import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBrep } from '@barocss/cad';
import { PartOperationRegistry } from '@barocss/cad/plugin';
import {
  emptyDoc,
  ensureNodePluginsLoaded,
  unregisterFeatureNode,
  withNode,
  type ModelNode,
} from '@barocss/cad-model/doc';
import { evaluateDoc, snapshotOf } from '@barocss/cad-model/engine';
import {
  PluginCapabilityDeniedError,
  buildPluginWorkerBootstrapScript,
  computeSha384Sri,
  createCapabilityGatedSdkBridge,
  executeLoadedPluginIntoDoc,
  loadAndRegisterStudioPlugin,
  type PluginRegistryDocument,
  type PluginRegistryEntry,
} from '../src/plugins/studioPluginHost';
import {
  clearPendingPluginInstallProposals,
  confirmAndInstallProposedPlugin,
  createStudioPluginNodeResolver,
  disposeAutoResolvedThirdPartyPlugin,
  listPendingPluginInstallProposals,
  type PluginInstallProposal,
} from '../src/plugins/studioPluginHostV3';

const VALID_THIRD_PARTY_PLUGIN_SOURCE = `
import { defineCadPluginV3, brepFromPrismatic, prismaticFromProfile } from '@barocss/cad/plugin';

export default defineCadPluginV3({
  apiVersion: 3,
  id: 'com.acme.bracket-197',
  name: 'Acme Parametric Bracket',
  version: '1.2.0',
  channel: 'stable',
  contributes: {
    nodes: [
      {
        kind: 'acme:bracket-197',
        category: 'solid',
        isBodyRoot: true,
        evaluate: (feature, ctx) => {
          const w = ctx.dim(feature.width ?? 30, 'width', true);
          const d = ctx.dim(feature.depth ?? 20, 'depth', true);
          const h = ctx.dim(feature.height ?? 10, 'height', true);
          return () => ({
            kind: 'solid',
            brep: brepFromPrismatic(
              prismaticFromProfile({
                outer: [
                  { kind: 'line', start: [0, 0], end: [w, 0] },
                  { kind: 'line', start: [w, 0], end: [w, d] },
                  { kind: 'line', start: [w, d], end: [0, d] },
                  { kind: 'line', start: [0, d], end: [0, 0] },
                ],
                height: h,
                tag: ctx.at,
              }),
            ),
          });
        },
      },
    ],
  },
});
`;

async function makeMockFetch(bundleMap: Readonly<Record<string, string>>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const body = bundleMap[url];
    if (body === undefined) {
      return new Response('Not found', { status: 404 });
    }
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/javascript' } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

test('#197: uninstalled third-party .bcad node proposes install without silent execution, then evaluates live B-Rep after explicit confirmation', async () => {
  const kind = 'acme:bracket-197';
  const pluginId = 'com.acme.bracket-197';
  const bundleUrl = 'https://plugins.acme.example/bundles/bracket-197.mjs';
  const sha384 = await computeSha384Sri(new TextEncoder().encode(VALID_THIRD_PARTY_PLUGIN_SOURCE));

  const registry: PluginRegistryDocument = {
    schemaVersion: 1,
    registryUrl: 'https://plugins.acme.example/registry.json',
    plugins: [
      {
        id: pluginId,
        name: 'Acme Parametric Bracket',
        version: '1.2.0',
        spiVersion: 2,
        author: 'Acme CAD Tools',
        license: 'MIT',
        category: 'feature',
        description: 'Parametric mounting bracket plugin',
        kind,
        permissions: ['brep:read', 'brep:write'],
        sha384,
        trust: 'community',
        resolvedBundleUrl: bundleUrl,
      },
    ],
  };

  disposeAutoResolvedThirdPartyPlugin(pluginId);
  PartOperationRegistry.unregister(kind);
  unregisterFeatureNode(kind);
  clearPendingPluginInstallProposals();

  try {
    const doc = withNode(emptyDoc(), {
      kind,
      pluginId,
      width: 30,
      depth: 20,
      height: 10,
    } as unknown as ModelNode);

    // 1. Without explicit confirmation -> ZERO bundle fetch, proposal queued!
    const { fetchImpl: noExecFetch, calls: noExecCalls } = await makeMockFetch({
      [bundleUrl]: VALID_THIRD_PARTY_PLUGIN_SOURCE,
    });
    const resolverNoConfirm = createStudioPluginNodeResolver({
      registry,
      fetchImpl: noExecFetch,
    });
    const firstPass = await ensureNodePluginsLoaded(doc, resolverNoConfirm);
    assert.equal(firstPass.allResolved, false);
    assert.equal(noExecCalls.length, 0, 'unconfirmed third-party plugin MUST NOT fetch or execute remotely');
    const proposals = listPendingPluginInstallProposals();
    assert.equal(proposals.length, 1);
    assert.equal(proposals[0].pluginId, pluginId);
    assert.equal(proposals[0].sha384, sha384);
    assert.deepEqual(proposals[0].missingKinds, [kind]);

    // 2. Explicit user decline -> still ZERO fetch / ZERO execution!
    let promptedProposal: PluginInstallProposal | null = null;
    const declinedPass = await ensureNodePluginsLoaded(
      doc,
      createStudioPluginNodeResolver({
        registry,
        fetchImpl: noExecFetch,
        confirmInstall: proposal => {
          promptedProposal = proposal;
          return false;
        },
      }),
    );
    assert.equal(declinedPass.allResolved, false);
    assert.ok(promptedProposal);
    assert.equal(noExecCalls.length, 0, 'declined proposal MUST NOT fetch or execute bundle');

    // 3. Explicit user confirmation via confirmAndInstallProposedPlugin -> SRI verified + live evaluation!
    const approved = await confirmAndInstallProposedPlugin(pluginId, { fetchImpl: noExecFetch });
    assert.ok(approved && typeof approved === 'object' && 'loaded' in approved && approved.loaded === true);
    assert.equal(noExecCalls.length, 1);
    assert.equal(listPendingPluginInstallProposals().length, 0, 'approved proposal is cleared');

    // Ensure doc plugin registry resolves now & evaluates real manifold B-Rep (30 * 20 * 10 = 6000 mm³)
    const afterPass = await ensureNodePluginsLoaded(doc, resolverNoConfirm);
    assert.equal(afterPass.allResolved, true);
    const ev = evaluateDoc(doc, 1);
    assert.equal(ev.ok, true);
    if (!ev.ok) return;
    assert.equal(ev.bodies.length, 1);
    assert.equal(Math.round(ev.bodies[0].volume ?? 0), 6000);
    const snap = snapshotOf(doc);
    assert.equal(checkBrep(snap.outputs[0].brep, { strict: true }).valid, true);
  } finally {
    disposeAutoResolvedThirdPartyPlugin(pluginId);
    PartOperationRegistry.unregister(kind);
    unregisterFeatureNode(kind);
    clearPendingPluginInstallProposals();
  }
});

test('#197: marketplace auto-resolve refuses missing SHA-384 SRI before prompting and blocks tampered bytes', async () => {
  const kind = 'acme:unsigned-197';
  const pluginId = 'com.acme.unsigned-197';
  const bundleUrl = 'https://plugins.acme.example/bundles/unsigned-197.mjs';
  const doc = withNode(emptyDoc(), { kind, pluginId } as unknown as ModelNode);

  // A. Missing SRI -> refused before confirmInstall is even called
  let promptCalls = 0;
  const { fetchImpl, calls } = await makeMockFetch({ [bundleUrl]: VALID_THIRD_PARTY_PLUGIN_SOURCE });
  const missingSriRes = await ensureNodePluginsLoaded(
    doc,
    createStudioPluginNodeResolver({
      registry: {
        schemaVersion: 1,
        registryUrl: 'https://plugins.acme.example/registry.json',
        plugins: [
          {
            id: pluginId,
            name: 'Unsigned Plugin',
            version: '1.0.0',
            spiVersion: 2,
            author: 'Untrusted',
            license: 'MIT',
            category: 'feature',
            description: 'Missing SRI',
            kind,
            permissions: ['brep:write'],
            resolvedBundleUrl: bundleUrl,
          },
        ],
      },
      fetchImpl,
      confirmInstall: () => {
        promptCalls++;
        return true;
      },
    }),
  );
  assert.equal(missingSriRes.allResolved, false);
  assert.equal(promptCalls, 0, 'missing SRI must be refused before prompting user');
  assert.equal(calls.length, 0);

  // B. Tampered bytes with mismatched SHA-384 SRI -> rejected on fetch
  const wrongSha384 = await computeSha384Sri(new TextEncoder().encode('export default {};'));
  const tamperedRes = await ensureNodePluginsLoaded(
    doc,
    createStudioPluginNodeResolver({
      registry: {
        schemaVersion: 1,
        registryUrl: 'https://plugins.acme.example/registry.json',
        plugins: [
          {
            id: pluginId,
            name: 'Tampered Plugin',
            version: '1.0.0',
            spiVersion: 2,
            author: 'Acme',
            license: 'MIT',
            category: 'feature',
            description: 'Tampered bundle',
            kind,
            permissions: ['brep:write'],
            sha384: wrongSha384,
            resolvedBundleUrl: bundleUrl,
          },
        ],
      },
      fetchImpl,
      confirmInstall: () => true,
    }),
  );
  assert.equal(tamperedRes.allResolved, false);
  assert.equal(PartOperationRegistry.has(kind), false);
});

test('#197: SDK bridge & host strictly enforce brep:read, brep:write, catalog:read, and dfm:evaluate capabilities', async () => {
  // 1. Bridge with ONLY `brep:read`
  const readOnlyBridge = createCapabilityGatedSdkBridge('com.acme.readonly', ['brep:read']);
  const cadReadOnly = readOnlyBridge.bridge['@barocss/cad'] as Record<string, (...args: unknown[]) => unknown>;
  const pluginReadOnly = readOnlyBridge.bridge['@barocss/cad/plugin'] as Record<string, unknown>;

  // Allowed: pure declarative helper + brep:read
  assert.equal(typeof pluginReadOnly.defineCadPluginV3, 'function');
  assert.doesNotThrow(() => (pluginReadOnly.listRegisteredPartOperations as () => unknown)());

  // Blocked: brep:write
  assert.throws(
    () => cadReadOnly.evaluateCadPart({}),
    (err: unknown) => err instanceof PluginCapabilityDeniedError && err.code === 'PLUGIN_CAPABILITY_DENIED' && err.capability === 'brep:write',
  );
  assert.throws(
    () => (pluginReadOnly.PartOperationRegistry as { register: (...a: unknown[]) => unknown }).register('x', () => () => ({})),
    (err: unknown) => err instanceof PluginCapabilityDeniedError && err.capability === 'brep:write',
  );

  // Blocked: catalog:read
  assert.throws(
    () => (pluginReadOnly.listProfileCatalogProviders as () => unknown)(),
    (err: unknown) => err instanceof PluginCapabilityDeniedError && err.capability === 'catalog:read',
  );

  // Blocked: dfm:evaluate
  assert.throws(
    () => (pluginReadOnly.listDfmRulePacks as () => unknown)(),
    (err: unknown) => err instanceof PluginCapabilityDeniedError && err.capability === 'dfm:evaluate',
  );

  assert.ok(readOnlyBridge.enforcer.getAuditLog().filter(e => !e.allowed).length >= 4);
  readOnlyBridge.dispose();

  // 2. Bridge with `catalog:read` + `dfm:evaluate` (NO brep:read, NO brep:write)
  const catalogDfmBridge = createCapabilityGatedSdkBridge('com.acme.catalog-dfm', ['catalog:read', 'dfm:evaluate']);
  const pluginCatDfm = catalogDfmBridge.bridge['@barocss/cad/plugin'] as Record<string, (...args: unknown[]) => unknown>;
  assert.doesNotThrow(() => pluginCatDfm.listProfileCatalogProviders());
  assert.doesNotThrow(() => pluginCatDfm.listDfmRulePacks());
  assert.throws(
    () => pluginCatDfm.listRegisteredPartOperations(),
    (err: unknown) => err instanceof PluginCapabilityDeniedError && err.capability === 'brep:read',
  );
  catalogDfmBridge.dispose();

  // 3. Loaded plugin lacking `brep:write` is blocked from calling executeLoadedPluginIntoDoc AND from registering ops
  const readOnlyPluginSrc = `export const createPreviewBrep = () => ({});`;
  const roSha = await computeSha384Sri(new TextEncoder().encode(readOnlyPluginSrc));
  const roUrl = 'https://plugins.acme.example/bundles/ro.mjs';
  const { fetchImpl } = await makeMockFetch({ [roUrl]: readOnlyPluginSrc });
  const roEntry: PluginRegistryEntry = {
    id: 'com.acme.ro-exec-test',
    name: 'Read-Only Test',
    version: '1.0.0',
    spiVersion: 2,
    author: 'Acme',
    license: 'MIT',
    category: 'feature',
    description: 'Lacks brep:write',
    kind: 'acme:ro-exec-test',
    permissions: ['brep:read'],
    sha384: roSha,
    resolvedBundleUrl: roUrl,
  };
  const loaded = await loadAndRegisterStudioPlugin(roEntry, fetchImpl);
  try {
    assert.throws(
      () => executeLoadedPluginIntoDoc(emptyDoc(), loaded, {}),
      (err: unknown) => err instanceof PluginCapabilityDeniedError && err.capability === 'brep:write',
    );
  } finally {
    loaded.dispose();
  }

  // 4. Dedicated Worker bootstrap enforces exact `brep:write`, `catalog:read`, and `dfm:evaluate` guards
  const workerScript = buildPluginWorkerBootstrapScript('export default {};', {
    pluginId: 'com.acme.worker-cap-test',
    permissions: ['brep:read'],
  });
  assert.match(workerScript, /!__granted\.has\('brep:write'\)/);
  assert.match(workerScript, /!__granted\.has\('catalog:read'\)/);
  assert.match(workerScript, /!__granted\.has\('dfm:evaluate'\)/);
});
