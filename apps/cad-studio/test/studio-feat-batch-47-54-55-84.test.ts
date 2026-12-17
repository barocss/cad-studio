import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeDynamicRotationPivot,
  computeStylusSnapAperturePx,
  normalizeSixDofInput,
  resolveHidTransport,
} from '../src/viewport/spaceMouseAndPrecisionInput.ts';
import {
  maskSecretValue,
  normalizeVaultKeyId,
  resolveKeychainBackend,
  summarizeSecretEntry,
} from '../src/desktop/osKeychainVaultContract.ts';
import {
  evaluateSigningReadiness,
  validateSignedUpdateManifest,
} from '../src/desktop/desktopSigningAndUpdater.ts';
import {
  createLaserDxfPlan,
  getClassASurfaceToolLabel,
  resolveConfigurationState,
  summarizeStepAutoHeal,
} from '../src/app/v050FeatureRegistry.ts';

test('spaceMouseAndPrecisionInput applies deadzone, pivot fallback, transport priority, and stylus aperture', () => {
  const normalized = normalizeSixDofInput({ tx: 0.02, ty: 0.525, tz: -1, rx: 0, ry: 0.05, rz: 1 });
  assert.equal(normalized.tx, 0);
  assert.equal(normalized.ry, 0);
  assert.equal(normalized.tz, -1);
  assert.equal(normalized.rz, 1);

  assert.equal(resolveHidTransport({ hasTauriNativeHid: true, hasWebHid: true }), 'tauri-native-hid');
  assert.equal(resolveHidTransport({ hasTauriNativeHid: false, hasWebHid: true }), 'webhid');
  assert.equal(resolveHidTransport({ hasTauriNativeHid: false, hasWebHid: false }), 'none');

  assert.deepEqual(computeDynamicRotationPivot([1, 2, 3], [0, 0, 0]), [1, 2, 3]);
  assert.deepEqual(computeDynamicRotationPivot(null, [4, 5, 6]), [4, 5, 6]);
  assert.ok(computeStylusSnapAperturePx(1.0) < computeStylusSnapAperturePx(0.0));
});

test('osKeychainVaultContract selects persistent OS backend and masks secrets', () => {
  const mac = resolveKeychainBackend('darwin');
  assert.equal(mac.backend, 'macOS Keychain');
  assert.equal(mac.persistent, true);

  const fallback = resolveKeychainBackend('unknown');
  assert.equal(fallback.persistent, false);

  assert.equal(normalizeVaultKeyId(' OpenAI API Key '), 'openai_api_key');
  assert.equal(maskSecretValue('sk-1234567890abcd'), '****abcd');
  assert.equal(maskSecretValue('123'), '****');

  const summary = summarizeSecretEntry('LLM Key', 'sk-999988887777', mac);
  assert.equal(summary.keyId, 'llm_key');
  assert.equal(summary.maskedPreview, '****7777');
  assert.equal(summary.persistent, true);
});

test('desktopSigningAndUpdater verifies signing readiness and rejects unsigned/insecure manifests', () => {
  const ready = evaluateSigningReadiness({
    appleDeveloperIdSet: true,
    appleNotarizationSet: true,
    windowsAuthenticodeSet: true,
    updaterPublicKeySet: true,
  });
  assert.equal(ready.macReady, true);
  assert.equal(ready.windowsReady, true);
  assert.equal(ready.updaterReady, true);
  assert.equal(ready.missing.length, 0);

  assert.equal(
    validateSignedUpdateManifest({
      version: '1.2.0',
      url: 'http://updates.example.com/app.dmg',
      signature: 'valid-signature-value',
    }).status,
    'rejected-insecure-url',
  );
  assert.equal(
    validateSignedUpdateManifest({
      version: '1.2.0',
      url: 'https://updates.example.com/app.dmg',
      signature: 'short',
    }).status,
    'rejected-unsigned',
  );
  assert.equal(
    validateSignedUpdateManifest({
      version: '1.2.0',
      url: 'https://updates.example.com/app.dmg',
      signature: 'sig-1234567890abcdef',
    }).accepted,
    true,
  );
});

test('v050FeatureRegistry covers Laser DXF plan, STEP heal summary, variants, and EN/KO surface labels', () => {
  const dxf = createLaserDxfPlan();
  assert.equal(dxf.scale, '1:1');
  assert.equal(dxf.includeTitleBlock, false);
  assert.deepEqual(dxf.layers, ['CUT', 'BEND']);

  const heal = summarizeStepAutoHeal(5, 1);
  assert.equal(heal.healedCount, 4);
  assert.equal(heal.improved, true);

  const resolved = resolveConfigurationState(
    [{ id: 'v-tall', name: 'Tall', dimensionOverrides: { height: 80 }, suppressedFeatureIds: ['f-rib'] }],
    'v-tall',
    { width: 40, height: 50 },
  );
  assert.deepEqual(resolved.dimensions, { width: 40, height: 80 });
  assert.deepEqual(resolved.suppressedFeatureIds, ['f-rib']);

  assert.equal(getClassASurfaceToolLabel('ko', 'untrim-face'), '언트림 면');
  assert.equal(getClassASurfaceToolLabel('en', 'match-surface'), 'Match Surface');
});
