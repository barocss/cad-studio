import assert from 'node:assert/strict';
import test from 'node:test';
import { FeatureNodeRegistry } from '@barocss/cad-model/doc';
import {
  OFFLINE_FALLBACK_REGISTRY,
  isValidSha384Sri,
} from '../src/plugins/studioPluginHost';
import {
  isAllowedLocalDevPluginUrl,
  registerLocalDevPluginV3,
  unregisterLocalDevPluginV3,
} from '../src/plugins/studioPluginHostV3';

test('QA hardening: OFFLINE_FALLBACK_REGISTRY pins valid SHA-384 SRI digests on every entry', () => {
  assert.ok(OFFLINE_FALLBACK_REGISTRY.plugins.length >= 3);
  for (const entry of OFFLINE_FALLBACK_REGISTRY.plugins) {
    assert.equal(
      isValidSha384Sri(entry.sha384),
      true,
      `OFFLINE_FALLBACK_REGISTRY entry "${entry.id}" must pin a valid sha384-<64-base64> SRI digest`,
    );
  }
});

test('QA hardening: isAllowedLocalDevPluginUrl rejects data: and blob: URLs while allowing loopback only', () => {
  assert.equal(isAllowedLocalDevPluginUrl('data:text/javascript,export default {}'), false);
  assert.equal(isAllowedLocalDevPluginUrl('data:text/javascript;base64,ZXhwb3J0IGRlZmF1bHQge30='), false);
  assert.equal(isAllowedLocalDevPluginUrl('blob:https://cad.barocss.com/123'), false);
  assert.equal(isAllowedLocalDevPluginUrl('http://127.0.0.1:4173/plugin.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://localhost:5173/plugin.mjs'), true);
});

test('QA hardening: studioPluginHostV3 syncs contributed nodes with FeatureNodeRegistry on register and dispose', () => {
  const pluginId = 'test.qa.feature-sync';
  const nodeKind = 'qa:synced-node-492';
  unregisterLocalDevPluginV3(pluginId);

  try {
    registerLocalDevPluginV3(
      {
        apiVersion: 3,
        id: pluginId,
        name: 'QA Node Sync Probe',
        version: '0.1.0',
        channel: 'lab',
        contributes: {
          nodes: [
            {
              kind: nodeKind,
              category: 'solid',
              isBodyRoot: true,
            },
          ],
        },
      },
      'http://127.0.0.1:4173/sync.mjs',
    );
    const spec = FeatureNodeRegistry.get(nodeKind);
    assert.ok(spec, 'registering CadPluginV3 on studioPluginHostV3 must sync node into FeatureNodeRegistry');
    assert.equal(spec.category, 'solid');
    assert.equal(FeatureNodeRegistry.isBodyRoot({ kind: nodeKind }), true);

    assert.equal(unregisterLocalDevPluginV3(pluginId), true);
    assert.equal(
      FeatureNodeRegistry.get(nodeKind),
      undefined,
      'disposing CadPluginV3 on studioPluginHostV3 must unregister node from FeatureNodeRegistry',
    );
  } finally {
    unregisterLocalDevPluginV3(pluginId);
  }
});
