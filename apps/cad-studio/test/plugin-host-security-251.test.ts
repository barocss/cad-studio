/**
 * Security regression tests for barocss/cad-studio#251:
 * 1. `executeLoadedPluginIntoDoc` keeps `id: 'plugin_feature'` and `kind: op.kind` immutable
 *    even when plugin schema/user parameters contain `id` or `kind`.
 * 2. `executeLoadedPluginIntoDocAsync` rejects invalid/empty-faces Worker `payload.brep`
 *    before calling `exportStep()`.
 * 3. `executeLoadedPluginIntoDocAsync` runs `validatePluginStepPayload()` on serialized
 *    `payload.brep` STEP output, rejecting >16 MiB payloads (`PLUGIN_STEP_TOO_LARGE`) and
 *    re-verifying valid B-Rep round-trips.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { outputOf, type Brep } from '@barocss/cad';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { snapshotOf } from '@barocss/cad-model/engine';
import {
  createStudioCapabilityEnforcer,
  executeLoadedPluginIntoDoc,
  executeLoadedPluginIntoDocAsync,
  MAX_PLUGIN_STEP_BYTES,
  OFFLINE_FALLBACK_REGISTRY,
  type LoadedStudioPlugin,
} from '../src/plugins/studioPluginHost';

function makeTestBrep(): Brep {
  const snap = snapshotOf(starterDoc());
  const firstOut = snap.outputs[0]!;
  const outId = typeof firstOut === 'string' ? firstOut : firstOut.id;
  return outputOf(snap, outId).brep;
}

function makeLoadedPlugin(overrides: Partial<LoadedStudioPlugin> = {}): LoadedStudioPlugin {
  const baseEntry = OFFLINE_FALLBACK_REGISTRY.plugins[0]!;
  return {
    id: 'test.security.plugin.251',
    entry: {
      ...baseEntry,
      id: 'test.security.plugin.251',
      name: 'Security Test Plugin 251',
      resolvedBundleUrl: 'https://cad-plugins.barocss.com/bundles/test-251.mjs',
    },
    descriptor: null,
    moduleExports: {},
    dispose: () => {},
    loadedAt: new Date().toISOString(),
    paramDefaults: {},
    capabilityEnforcer: createStudioCapabilityEnforcer('test.security.plugin.251', ['brep:read', 'brep:write']),
    isolationMode: 'main-thread',
    ...overrides,
  };
}

test('#251 (1): executeLoadedPluginIntoDoc blocks id and kind parameter overwrite attacks', () => {
  let receivedPayload: Record<string, unknown> | null = null;
  const sampleBox = makeTestBrep();

  const loaded = makeLoadedPlugin({
    descriptor: {
      manifest: {
        id: 'test.security.plugin.251',
        name: 'Security Test Plugin 251',
        version: '1.0.0',
        author: 'Test',
        license: 'MIT',
        description: 'Tests immutable id/kind fields',
        permissions: ['brep:write'],
      },
      operations: [
        {
          kind: 'custom_safe_op',
          paramsSchema: {},
          handler: (feature: Record<string, unknown>) => {
            receivedPayload = { ...feature };
            return () => ({ brep: sampleBox });
          },
        } as never,
      ],
      validateParams: (_kind: string, values: Readonly<Record<string, unknown>>) => ({
        ok: true,
        values: { ...values },
      }),
    } as unknown as LoadedStudioPlugin['descriptor'],
  });

  const res = executeLoadedPluginIntoDoc(emptyDoc(), loaded, {
    id: 'hijacked_feature_id',
    kind: 'box',
    widthMm: 20,
  });

  assert.ok(receivedPayload, 'Plugin op handler must be invoked');
  assert.equal(receivedPayload['id'], 'plugin_feature', 'id must remain immutable plugin_feature');
  assert.equal(receivedPayload['kind'], 'custom_safe_op', 'kind must remain immutable op.kind');
  assert.equal(receivedPayload['widthMm'], 20, 'Non-reserved params must still pass through');
  assert.equal(res.faceCount, sampleBox.faces.length);
  assert.equal(res.doc.nodes.length, 1);
});

test('#251 (2): executeLoadedPluginIntoDocAsync rejects empty-faces or malformed Worker payload.brep', async () => {
  const emptyFacesPlugin = makeLoadedPlugin({
    isolationMode: 'dedicated-worker',
    workerHandle: {
      pluginId: 'test.security.plugin.251',
      operationKinds: ['worker_op'],
      invokeOperation: async () => ({
        ok: true,
        payload: { brep: { faces: [], vertices: [], edges: [] } as unknown as Brep },
      }),
      terminate: () => {},
    } as unknown as LoadedStudioPlugin['workerHandle'],
  });

  await assert.rejects(
    () => executeLoadedPluginIntoDocAsync(emptyDoc(), emptyFacesPlugin, {}),
    /PLUGIN_BREP_INVALID/,
  );

  const nonArrayFacesPlugin = makeLoadedPlugin({
    isolationMode: 'dedicated-worker',
    workerHandle: {
      pluginId: 'test.security.plugin.251',
      operationKinds: ['worker_op'],
      invokeOperation: async () => ({
        ok: true,
        payload: { brep: { faces: 'not-an-array' } as unknown as Brep },
      }),
      terminate: () => {},
    } as unknown as LoadedStudioPlugin['workerHandle'],
  });

  await assert.rejects(
    () => executeLoadedPluginIntoDocAsync(emptyDoc(), nonArrayFacesPlugin, {}),
    /PLUGIN_BREP_INVALID/,
  );
});

test('#251 (3): executeLoadedPluginIntoDocAsync validates serialized payload.brep STEP and rejects >16 MiB payloads', async () => {
  const validBox = makeTestBrep();

  // Valid B-Rep passes exportStep -> validatePluginStepPayload -> withNode
  const validWorkerPlugin = makeLoadedPlugin({
    isolationMode: 'dedicated-worker',
    workerHandle: {
      pluginId: 'test.security.plugin.251',
      operationKinds: ['worker_op'],
      invokeOperation: async () => ({
        ok: true,
        payload: { brep: validBox },
      }),
      terminate: () => {},
    } as unknown as LoadedStudioPlugin['workerHandle'],
  });

  const okRes = await executeLoadedPluginIntoDocAsync(emptyDoc(), validWorkerPlugin, {});
  assert.ok(okRes.faceCount > 0);
  assert.equal(okRes.doc.nodes.length, 1);

  // Oversized serialized STEP (> MAX_PLUGIN_STEP_BYTES = 16 MiB) is rejected by validatePluginStepPayload
  const oversizedName = 'X'.repeat(MAX_PLUGIN_STEP_BYTES + 1024);
  const oversizedWorkerPlugin = makeLoadedPlugin({
    entry: {
      ...OFFLINE_FALLBACK_REGISTRY.plugins[0]!,
      id: 'test.security.plugin.251',
      name: oversizedName,
      resolvedBundleUrl: 'https://cad-plugins.barocss.com/bundles/test-251.mjs',
    },
    isolationMode: 'dedicated-worker',
    workerHandle: {
      pluginId: 'test.security.plugin.251',
      operationKinds: ['worker_op'],
      invokeOperation: async () => ({
        ok: true,
        payload: { brep: validBox },
      }),
      terminate: () => {},
    } as unknown as LoadedStudioPlugin['workerHandle'],
  });

  await assert.rejects(
    () => executeLoadedPluginIntoDocAsync(emptyDoc(), oversizedWorkerPlugin, {}),
    /PLUGIN_STEP_TOO_LARGE/,
  );
});
