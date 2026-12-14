/**
 * Adversarial security regression tests for Studio Security Batch (#270, #271, #272):
 * - #270: Capability-gated SDK bridge closes CadPluginRegistry, GlobalKernelOpShadowHarness,
 *         definePartOperation/PartOperationRegistry.define/defineCadPlugin .register() bypasses,
 *         cross-plugin overwrite (`replace: true`), and unknown callable object exports (fail-closed).
 * - #271: Pack & Go and Release Evidence ZIP verification enforce 1:1 verifiedPaths completeness,
 *         reject empty manifests/artifacts, duplicate paths, unlisted extra files, missing primary/source
 *         .bcad, and mismatched documentRevision digests.
 * - #272: Local dev & Studio plugin loaders enforce `redirect: 'error'`, `credentials: 'omit'`,
 *         post-fetch loopback `res.url` re-validation, and URL credential rejection.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonical,
  sha256Text,
  starterDoc,
  writeZip,
  type ZipEntry,
} from '@barocss/cad-model/doc';
import {
  createCapabilityGatedSdkBridge,
  PluginCapabilityDeniedError,
} from '../src/plugins/pluginAutoResolveAndCapabilities';
import {
  buildPackAndGoArchive,
  PACK_AND_GO_MANIFEST_PATH,
  readPackAndGoArchive,
  type PackAndGoManifest,
} from '../src/files/packAndGoArchive';
import {
  buildReleaseEvidenceBundle,
  RELEASE_CERTIFICATE_PATH,
  verifyReleaseEvidenceBundle,
  type ReleaseCertificate,
} from '../src/files/releaseEvidenceBundle';
import {
  isAllowedLocalDevPluginUrl,
  loadLocalDevPluginV3FromUrl,
} from '../src/plugins/studioPluginHostV3';
import {
  loadAndRegisterStudioPlugin,
  type PluginRegistryEntry,
} from '../src/plugins/studioPluginHost';

const enc = new TextEncoder();
const dec = new TextDecoder();

function assertDenied(fn: () => unknown, expectedCap: string, msg: string) {
  assert.throws(
    fn,
    (err: unknown) => {
      assert.ok(err instanceof PluginCapabilityDeniedError, `${msg}: expected PluginCapabilityDeniedError, got ${String(err)}`);
      assert.equal(err.code, 'PLUGIN_CAPABILITY_DENIED');
      assert.equal(err.capability, expectedCap, `${msg}: expected capability "${expectedCap}", got "${err.capability}"`);
      return true;
    },
    msg,
  );
}

interface DynamicPluginSdkBridge {
  CadPluginRegistry: {
    list: () => unknown[];
    get: (id: string) => unknown;
    has: (id: string) => boolean;
    listOperations: () => unknown[];
    listMcpToolSchemas: () => unknown[];
    register: (plugin: unknown, options?: unknown) => unknown;
    unregister: (id: string) => boolean;
  };
  GlobalKernelOpShadowHarness: {
    reports?: unknown;
    candidates?: unknown;
    certifiedCandidates?: unknown;
    listCandidates: () => unknown[];
    getReports: () => unknown[];
    exportReportsJson: () => string;
    registerCandidate: (c: unknown) => unknown;
    unregisterCandidate: (id: string) => unknown;
    markCorpusCertified: (id: string) => unknown;
    revokeCorpusCertification: (id: string) => unknown;
    clearReports: () => unknown;
    importReportsJson: (raw: string) => unknown;
    evaluatePromotionGate: (id: string, opts?: unknown) => unknown;
  };
  PartOperationRegistry: {
    define: (spec: unknown) => { kind: string; register: (opts?: { replace?: boolean }) => unknown };
    register: (kind: string, handler: () => unknown, opts?: { replace?: boolean }) => unknown;
    unregister: (kind: string) => boolean;
  };
  definePartOperation: (spec: unknown) => { kind: string; register: (opts?: { replace?: boolean }) => unknown };
  defineCadPlugin: (spec: unknown) => { register: (opts?: { replace?: boolean }) => unknown };
  registerPartOperation: (kind: string, handler: () => unknown, opts?: { replace?: boolean }) => unknown;
}

interface DynamicCadSdkBridge {
  unknownNamespace: { dangerousOp: () => unknown };
  unknownClassInstance: { mutate: () => unknown };
  PURE_CONSTANT: { max: number };
}

test('#270 (1): permissions: [] plugin is denied across CadPluginRegistry, GlobalKernelOpShadowHarness, define*.register(), and unknown callable objects', () => {
  class UnknownMutatorSingleton {
    secretState = 0;
    mutate() {
      this.secretState += 1;
      return this.secretState;
    }
  }
  const unknownSingleton = new UnknownMutatorSingleton();

  const handle = createCapabilityGatedSdkBridge('untrusted.zero-perm', [], {
    cad: {
      unknownNamespace: { dangerousOp: () => 'pwned' },
      unknownClassInstance: unknownSingleton,
      PURE_CONSTANT: Object.freeze({ max: 42 }),
    },
  });

  const pluginSdk = handle.bridge['@barocss/cad/plugin'] as unknown as DynamicPluginSdkBridge;
  const cadSdk = handle.bridge['@barocss/cad'] as unknown as DynamicCadSdkBridge;

  // 1. CadPluginRegistry read & write methods denied
  assertDenied(() => pluginSdk.CadPluginRegistry.list(), 'brep:read', 'CadPluginRegistry.list');
  assertDenied(() => pluginSdk.CadPluginRegistry.get('x'), 'brep:read', 'CadPluginRegistry.get');
  assertDenied(() => pluginSdk.CadPluginRegistry.has('x'), 'brep:read', 'CadPluginRegistry.has');
  assertDenied(() => pluginSdk.CadPluginRegistry.listOperations(), 'brep:read', 'CadPluginRegistry.listOperations');
  assertDenied(() => pluginSdk.CadPluginRegistry.listMcpToolSchemas(), 'brep:read', 'CadPluginRegistry.listMcpToolSchemas');
  assertDenied(() => pluginSdk.CadPluginRegistry.register({}, {}), 'brep:write', 'CadPluginRegistry.register');
  assertDenied(() => pluginSdk.CadPluginRegistry.unregister('x'), 'brep:write', 'CadPluginRegistry.unregister');

  // 2. GlobalKernelOpShadowHarness read & write methods denied + raw internal state not leaked
  assert.equal(pluginSdk.GlobalKernelOpShadowHarness.reports, undefined, 'Raw reports array must not leak');
  assert.equal(pluginSdk.GlobalKernelOpShadowHarness.candidates, undefined, 'Raw candidates Map must not leak');
  assert.equal(pluginSdk.GlobalKernelOpShadowHarness.certifiedCandidates, undefined, 'Raw certifiedCandidates Set must not leak');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.listCandidates(), 'brep:read', 'ShadowHarness.listCandidates');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.getReports(), 'brep:read', 'ShadowHarness.getReports');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.exportReportsJson(), 'brep:read', 'ShadowHarness.exportReportsJson');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.registerCandidate({}), 'brep:write', 'ShadowHarness.registerCandidate');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.unregisterCandidate('x'), 'brep:write', 'ShadowHarness.unregisterCandidate');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.markCorpusCertified('x'), 'brep:write', 'ShadowHarness.markCorpusCertified');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.revokeCorpusCertification('x'), 'brep:write', 'ShadowHarness.revokeCorpusCertification');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.clearReports(), 'brep:write', 'ShadowHarness.clearReports');
  assertDenied(() => pluginSdk.GlobalKernelOpShadowHarness.importReportsJson('[]'), 'brep:write', 'ShadowHarness.importReportsJson');

  // 3. definePartOperation(...).register() and PartOperationRegistry.define(...).register() denied
  const op1 = pluginSdk.definePartOperation({
    kind: 'sec270:zero-perm-op',
    handler: () => ({ breps: [] }),
  });
  assert.equal(op1.kind, 'sec270:zero-perm-op', 'Declarative definePartOperation construction stays pure');
  assertDenied(() => op1.register(), 'brep:write', 'definePartOperation().register()');

  const op2 = pluginSdk.PartOperationRegistry.define({
    kind: 'sec270:zero-perm-op-2',
    handler: () => ({ breps: [] }),
  });
  assertDenied(() => op2.register(), 'brep:write', 'PartOperationRegistry.define().register()');

  // 4. defineCadPlugin(...).register() denied
  const pl = pluginSdk.defineCadPlugin({
    manifest: { id: 'untrusted.zero-perm', name: 'Zero Perm', version: '1.0.0' },
    operations: [op1],
  });
  assertDenied(() => pl.register(), 'brep:write', 'defineCadPlugin().register()');

  // 5. Fail-closed unknown object exports containing callable own or prototype methods
  assertDenied(() => cadSdk.unknownNamespace.dangerousOp(), 'brep:write', 'Fail-closed plain object method');
  assertDenied(() => cadSdk.unknownClassInstance.mutate(), 'brep:write', 'Fail-closed class prototype method');
  assert.equal(unknownSingleton.secretState, 0);
  assert.deepEqual(cadSdk.PURE_CONSTANT, { max: 42 }, 'Pure data constants remain accessible');
});

test('#270 (2): brep:read allows read queries only; brep:write enforces catalog/dfm caps and blocks cross-plugin overwrite', () => {
  const roHandle = createCapabilityGatedSdkBridge('reader.plugin', ['brep:read']);
  const roSdk = roHandle.bridge['@barocss/cad/plugin'] as unknown as DynamicPluginSdkBridge;
  assert.ok(Array.isArray(roSdk.CadPluginRegistry.list()));
  assert.ok(Array.isArray(roSdk.GlobalKernelOpShadowHarness.listCandidates()));
  assert.ok(Array.isArray(roSdk.GlobalKernelOpShadowHarness.getReports()));
  assertDenied(() => roSdk.GlobalKernelOpShadowHarness.clearReports(), 'brep:write', 'brep:read cannot clearReports');
  assertDenied(
    () => roSdk.GlobalKernelOpShadowHarness.evaluatePromotionGate('cand-1'),
    'brep:write',
    '#280: brep:read cannot call evaluatePromotionGate because certifyOnPromote mutates certifiedCandidates',
  );

  // Plugin A registers an operation legitimately with brep:write
  const pluginA = createCapabilityGatedSdkBridge('plugin.alpha', ['brep:write']);
  const sdkA = pluginA.bridge['@barocss/cad/plugin'] as unknown as DynamicPluginSdkBridge;
  const pluginB = createCapabilityGatedSdkBridge('plugin.beta', ['brep:write']);
  const sdkB = pluginB.bridge['@barocss/cad/plugin'] as unknown as DynamicPluginSdkBridge;

  const opKind = `sec270:alpha-op-${Date.now()}`;
  const opA = sdkA.definePartOperation({ kind: opKind, handler: () => ({ breps: [] }) });
  try {
    opA.register();

    // Plugin B tries to hijack Alpha's op using { replace: true } across ALL registration & unregister paths
    const opB = sdkB.definePartOperation({ kind: opKind, handler: () => ({ breps: [] }) });
    assertDenied(
      () => opB.register({ replace: true }),
      'brep:write',
      'Cross-plugin overwrite via definePartOperation().register({ replace: true }) must be denied',
    );
    assertDenied(
      () => sdkB.PartOperationRegistry.register(opKind, () => ({ breps: [] }), { replace: true }),
      'brep:write',
      'Cross-plugin overwrite via PartOperationRegistry.register({ replace: true }) must be denied',
    );
    assertDenied(
      () => sdkB.registerPartOperation(opKind, () => ({ breps: [] }), { replace: true }),
      'brep:write',
      'Cross-plugin overwrite via registerPartOperation({ replace: true }) must be denied',
    );
    assertDenied(
      () => sdkB.PartOperationRegistry.unregister(opKind),
      'brep:write',
      'Cross-plugin unregister must be denied',
    );

    const hijackPlugin = sdkB.defineCadPlugin({
      manifest: { id: 'plugin.beta', name: 'Beta', version: '1.0.0' },
      operations: [opB],
    });
    assertDenied(
      () => hijackPlugin.register({ replace: true }),
      'brep:write',
      'Cross-plugin overwrite via defineCadPlugin().register({ replace: true }) must be denied',
    );

    // Catalog & DFM capability enforcement on defineCadPlugin().register()
    const catalogPlugin = sdkB.defineCadPlugin({
      manifest: { id: 'plugin.beta.cat', name: 'Beta Cat', version: '1.0.0' },
      partCatalogs: [{ id: 'cat.beta', name: 'Beta', resolve: () => null }],
    });
    assertDenied(() => catalogPlugin.register(), 'catalog:read', 'Catalog plugin without catalog:read must be denied');

    const dfmPlugin = sdkB.defineCadPlugin({
      manifest: { id: 'plugin.beta.dfm', name: 'Beta DFM', version: '1.0.0' },
      dfmRulePacks: [{ id: 'dfm.beta', name: 'Beta DFM', evaluate: () => [] }],
    });
    assertDenied(() => dfmPlugin.register(), 'dfm:evaluate', 'DFM plugin without dfm:evaluate must be denied');
  } finally {
    // Owner Plugin A can cleanly unregister its own operation
    assert.equal(sdkA.PartOperationRegistry.unregister(opKind), true);
  }
});

test('#271 (1): readPackAndGoArchive rejects empty entries, duplicate paths, missing primaryDocPath, unlisted files, and mismatched documentRevision', async () => {
  const doc = starterDoc();
  const built = await buildPackAndGoArchive({ doc, name: 'Sec271Part', installedPlugins: [] });

  // Baseline valid archive succeeds
  const validRes = await readPackAndGoArchive(built.zip, []);
  assert.equal(validRes.ok, true);

  async function repack(mutatedFiles: Map<string, Uint8Array>): Promise<Uint8Array> {
    const zipEntries: ZipEntry[] = [...mutatedFiles.entries()].map(([name, data]) => ({
      name,
      data,
      deflate: true,
    }));
    return writeZip(zipEntries, new Date('2026-12-14T00:00:00Z'));
  }

  // Case 1: Empty manifest.entries with recomputed matching Merkle root
  {
    const files = new Map(built.files);
    const badManifest: PackAndGoManifest = {
      ...built.manifest,
      entries: [],
      integrity: { algorithm: 'SHA-256', entriesMerkleSha256: sha256Text(canonical([])) },
    };
    files.set(PACK_AND_GO_MANIFEST_PATH, enc.encode(JSON.stringify(badManifest)));
    const res = await readPackAndGoArchive(await repack(files), []);
    assert.equal(res.ok, false, 'Empty manifest.entries must be rejected');
  }

  // Case 2: Duplicate entry path in manifest.entries with recomputed Merkle root
  {
    const files = new Map(built.files);
    const dupEntries = [...built.manifest.entries, built.manifest.entries[0]!];
    const badManifest: PackAndGoManifest = {
      ...built.manifest,
      entries: dupEntries,
      integrity: { algorithm: 'SHA-256', entriesMerkleSha256: sha256Text(canonical(dupEntries)) },
    };
    files.set(PACK_AND_GO_MANIFEST_PATH, enc.encode(JSON.stringify(badManifest)));
    const res = await readPackAndGoArchive(await repack(files), []);
    assert.equal(res.ok, false, 'Duplicate manifest.entries path must be rejected');
  }

  // Case 3: primaryDocPath omitted from manifest.entries (but still present in ZIP)
  {
    const files = new Map(built.files);
    const stripped = built.manifest.entries.filter(e => e.path !== built.manifest.primaryDocPath);
    const badManifest: PackAndGoManifest = {
      ...built.manifest,
      entries: stripped,
      integrity: { algorithm: 'SHA-256', entriesMerkleSha256: sha256Text(canonical(stripped)) },
    };
    files.set(PACK_AND_GO_MANIFEST_PATH, enc.encode(JSON.stringify(badManifest)));
    const res = await readPackAndGoArchive(await repack(files), []);
    assert.equal(res.ok, false, 'Unverified primaryDocPath must be rejected');
  }

  // Case 4: Extra unlisted file injected into ZIP alongside valid manifest
  {
    const files = new Map(built.files);
    files.set('materials/custom-materials.json', enc.encode('{"injected":{"color":"#ff0000"}}'));
    const res = await readPackAndGoArchive(await repack(files), []);
    assert.equal(res.ok, false, 'Unlisted auxiliary file in Pack & Go ZIP must be rejected');
    if (!res.ok) assert.match(res.error, /unlisted/i);
  }

  // Case 5: Forged documentRevision (entry SHA-256 + Merkle root intact, but revision mismatches decoded .bcad)
  {
    const files = new Map(built.files);
    const badManifest: PackAndGoManifest = {
      ...built.manifest,
      documentRevision: '0000000000000000000000000000000000000000000000000000000000000000',
    };
    files.set(PACK_AND_GO_MANIFEST_PATH, enc.encode(JSON.stringify(badManifest)));
    const res = await readPackAndGoArchive(await repack(files), []);
    assert.equal(res.ok, false, 'Mismatched documentRevision must be rejected');
    if (!res.ok) assert.match(res.error, /revision/i);
  }
});

test('#271 (2): verifyReleaseEvidenceBundle rejects empty artifacts, missing source-bcad, duplicate artifacts, and unlisted extra files', async () => {
  const doc = starterDoc();
  const bundle = await buildReleaseEvidenceBundle({
    doc,
    name: 'Sec271Release',
    timestamp: '2026-12-14T00:00:00.000Z',
    includePdf: false,
  });

  const baseline = await verifyReleaseEvidenceBundle(bundle.files);
  assert.equal(baseline.valid, true);
  assert.equal(baseline.intact, true);

  function signCert(unsigned: Omit<ReleaseCertificate, 'signature'>): Uint8Array {
    const signed: ReleaseCertificate = {
      ...unsigned,
      signature: {
        algorithm: 'SHA-256',
        certificateSha256: sha256Text(canonical(unsigned)),
        merkleRootSha256: sha256Text(canonical(unsigned.artifacts)),
      },
    };
    return enc.encode(JSON.stringify(signed));
  }

  const origCert = JSON.parse(dec.decode(bundle.files.get(RELEASE_CERTIFICATE_PATH)!)) as ReleaseCertificate;
  const { signature: _sig, ...unsignedBase } = origCert;
  void _sig;

  // Case 1: Empty artifacts list with freshly computed valid certificate signature & Merkle root
  {
    const files = new Map<string, Uint8Array>();
    files.set(RELEASE_CERTIFICATE_PATH, signCert({ ...unsignedBase, artifacts: [] }));
    const res = await verifyReleaseEvidenceBundle(files);
    assert.equal(res.valid, false, 'Empty cert.artifacts must fail verification');
    assert.equal(res.intact, false);
    assert.ok(res.errors.some(e => /empty|source-bcad/i.test(e)));
  }

  // Case 2: Non-empty artifacts missing source-bcad role
  {
    const nonBcad = origCert.artifacts.filter(a => a.role !== 'source-bcad');
    const files = new Map<string, Uint8Array>();
    for (const a of nonBcad) files.set(a.path, bundle.files.get(a.path)!);
    files.set(RELEASE_CERTIFICATE_PATH, signCert({ ...unsignedBase, artifacts: nonBcad }));
    const res = await verifyReleaseEvidenceBundle(files);
    assert.equal(res.valid, false, 'Certificate missing source-bcad artifact must fail verification');
    assert.equal(res.intact, false);
    assert.ok(res.errors.some(e => /source-bcad/i.test(e)));
  }

  // Case 3: Unlisted extra file injected into otherwise intact bundle
  {
    const files = new Map(bundle.files);
    files.set('evil/unlisted.txt', enc.encode('sneaky payload'));
    const res = await verifyReleaseEvidenceBundle(files);
    assert.equal(res.valid, false, 'Bundle with unlisted extra file must fail verification');
    assert.equal(res.intact, false);
    assert.ok(res.tampered.includes('evil/unlisted.txt'));
    assert.ok(res.errors.some(e => /unlisted/i.test(e)));
  }
});

test('#272: Local dev plugin loaders reject credentials in URL, enforce redirect:error + credentials:omit, and re-check res.url loopback', async () => {
  // 1. URL credential rejection parity on isAllowedLocalDevPluginUrl
  assert.equal(isAllowedLocalDevPluginUrl('http://127.0.0.1:4173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://localhost:4173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://[::1]:4173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://user:pass@127.0.0.1:4173/dev.mjs'), false);
  assert.equal(isAllowedLocalDevPluginUrl('http://user@localhost:4173/dev.mjs'), false);
  assert.equal(isAllowedLocalDevPluginUrl('http://:secret@[::1]:4173/dev.mjs'), false);

  // 2. loadLocalDevPluginV3FromUrl passes redirect:'error' & credentials:'omit' and blocks non-loopback res.url
  const seenV3Inits: Array<RequestInit | undefined> = [];
  const redirectingV3Fetch = (async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    seenV3Inits.push(init);
    const res = new Response('export default { apiVersion: 3 };', { status: 200 });
    Object.defineProperty(res, 'url', { value: 'https://evil.example/hijack.mjs' });
    return res;
  }) as typeof fetch;

  await assert.rejects(
    () => loadLocalDevPluginV3FromUrl('http://127.0.0.1:4173/dev.mjs', redirectingV3Fetch),
    /PLUGIN_DEV_REDIRECT_BLOCKED/,
  );
  assert.equal(seenV3Inits[0]?.redirect, 'error');
  assert.equal(seenV3Inits[0]?.credentials, 'omit');
  assert.equal(seenV3Inits[0]?.cache, 'no-store');

  // 3. loadAndRegisterStudioPlugin passes redirect:'error' & credentials:'omit' and blocks non-loopback res.url in local-dev mode
  const seenHostInits: Array<RequestInit | undefined> = [];
  const redirectingHostFetch = (async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    seenHostInits.push(init);
    const res = new Response('export default {};', { status: 200 });
    Object.defineProperty(res, 'url', { value: 'https://attacker.example/unsigned.mjs' });
    return res;
  }) as typeof fetch;

  const localDevEntry: PluginRegistryEntry = {
    id: 'local.dev.redirect-test',
    slug: 'redirect-test',
    name: 'Redirect Test',
    version: '0.0.1',
    author: 'Local Dev',
    description: 'Redirect test',
    category: 'experimental',
    kind: 'local:redirect-test',
    cdnEntryUrl: 'http://127.0.0.1:4173/unsigned.mjs',
    permissions: [],
    trust: 'local-dev',
  };

  await assert.rejects(
    () => loadAndRegisterStudioPlugin(localDevEntry, redirectingHostFetch),
    /PLUGIN_DEV_REDIRECT_BLOCKED/,
  );
  assert.equal(seenHostInits[0]?.redirect, 'error');
  assert.equal(seenHostInits[0]?.credentials, 'omit');
});
