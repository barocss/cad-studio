import assert from 'node:assert/strict';
import test from 'node:test';
import { exportStep } from '@barocss/cad';
import { emptyDoc, starterDoc, writeZip } from '@barocss/cad-model/doc';
import { snapshotOf } from '@barocss/cad-model/engine';
import {
  isSafeZipEntryPath,
  readZipEntries,
} from '../src/files/releaseEvidenceBundle';
import {
  buildPluginWorkerBootstrapScript,
  rewriteBareSdkImportsForWorker,
} from '../src/plugins/pluginWorkerSandbox';
import {
  MAX_PLUGIN_STEP_BYTES,
  createStudioCapabilityEnforcer,
  executeLoadedPluginIntoDoc,
  executeLoadedPluginIntoDocAsync,
  validatePluginStepPayload,
  type LoadedStudioPlugin,
} from '../src/plugins/studioPluginHost';

test('Security Round 5 #1: ZIP reader rejects deflate bombs, cumulative/entry limits, path traversal, duplicates, and truncated bounds', async () => {
  // 1. Safe path checks
  assert.equal(isSafeZipEntryPath('project/part.bcad'), true);
  assert.equal(isSafeZipEntryPath('../escape.txt'), false);
  assert.equal(isSafeZipEntryPath('a/../escape.txt'), false);
  assert.equal(isSafeZipEntryPath('/etc/passwd'), false);
  assert.equal(isSafeZipEntryPath('dir\\file.txt'), false);
  assert.equal(isSafeZipEntryPath('bad\0name.txt'), false);
  assert.equal(isSafeZipEntryPath(''), false);

  // 2. Deflate ZIP bomb aborted mid-stream via maxEntryBytes
  const bigZeros = new Uint8Array(256 * 1024); // compresses to a few hundred bytes!
  const bombZip = await writeZip([{ name: 'bomb.bin', data: bigZeros, deflate: true }]);
  await assert.rejects(
    () => readZipEntries(bombZip, { maxEntryBytes: 8 * 1024 }),
    /ZIP_BOMB_EXCEEDED/,
  );

  // 3. Cumulative archive total byte cap
  const twoFilesZip = await writeZip([
    { name: 'a.bin', data: new Uint8Array(6000), deflate: true },
    { name: 'b.bin', data: new Uint8Array(6000), deflate: true },
  ]);
  await assert.rejects(
    () => readZipEntries(twoFilesZip, { maxEntryBytes: 10_000, maxTotalBytes: 10_000 }),
    /ZIP_BOMB_EXCEEDED/,
  );
  const okEntries = await readZipEntries(twoFilesZip, { maxEntryBytes: 10_000, maxTotalBytes: 20_000 });
  assert.equal(okEntries.size, 2);

  // 4. Max entry count cap
  const threeZip = await writeZip([
    { name: 'a.txt', data: new Uint8Array([1]) },
    { name: 'b.txt', data: new Uint8Array([2]) },
    { name: 'c.txt', data: new Uint8Array([3]) },
  ]);
  await assert.rejects(
    () => readZipEntries(threeZip, { maxEntries: 2 }),
    /ZIP_ENTRY_LIMIT_EXCEEDED/,
  );

  // 5. Path traversal & absolute path rejection
  const traversalZip = await writeZip([{ name: '../evil.bcad', data: new Uint8Array([1, 2]) }]);
  await assert.rejects(() => readZipEntries(traversalZip), /ZIP_UNSAFE_PATH/);

  const absZip = await writeZip([{ name: '/abs/evil.bcad', data: new Uint8Array([1, 2]) }]);
  await assert.rejects(() => readZipEntries(absZip), /ZIP_UNSAFE_PATH/);

  // 6. Duplicate entry rejection
  const dupZip = await writeZip([
    { name: 'dup.txt', data: new Uint8Array([1]) },
    { name: 'dup.txt', data: new Uint8Array([2]) },
  ]);
  await assert.rejects(() => readZipEntries(dupZip), /ZIP_DUPLICATE_ENTRY/);

  // 7. Corrupted out-of-bounds local header offset
  const validZip = await writeZip([{ name: 'ok.txt', data: new Uint8Array([65, 66]) }]);
  const corrupted = validZip.slice();
  const view = new DataView(corrupted.buffer, corrupted.byteOffset, corrupted.byteLength);
  // Find central directory header (0x02014b50) and overwrite localHeaderOffset (offset +42) beyond file size
  let cdIdx = -1;
  for (let i = 0; i <= corrupted.byteLength - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) {
      cdIdx = i;
      break;
    }
  }
  assert.ok(cdIdx >= 0);
  view.setUint32(cdIdx + 42, 0x00ffffff, true);
  await assert.rejects(() => readZipEntries(corrupted), /out of bounds/i);
});

test('Security Round 5 #2: Dedicated Worker resolves declared opKind, validates STEP size/framing/parse, and handles bare SDK imports fail-closed', async () => {
  // 1. Bare import rewriting in Worker sandbox
  const declarativeSrc = `import { defineCadPlugin, definePartOperation } from '@barocss/cad/plugin';\nexport default defineCadPlugin({ operations: [definePartOperation({ kind: 'acme:plate' })] });`;
  const rewritten = rewriteBareSdkImportsForWorker(declarativeSrc, 'com.acme.plate');
  assert.ok(rewritten.includes('globalThis.__barocssWorkerPluginSdk'));
  assert.equal(rewritten.includes("from '@barocss/cad/plugin'"), false);

  const bootScript = buildPluginWorkerBootstrapScript(declarativeSrc, {
    pluginId: 'com.acme.plate',
    permissions: ['brep:write'],
  });
  assert.ok(bootScript.includes('__barocssWorkerPluginSdk'));

  // Unsupported bare imports in Worker MUST fail closed
  assert.throws(
    () => rewriteBareSdkImportsForWorker(`import { exportStep } from '@barocss/cad';`, 'com.acme.bad'),
    /PLUGIN_WORKER_UNSUPPORTED_BARE_IMPORT/,
  );
  assert.throws(
    () => rewriteBareSdkImportsForWorker(`import { registerDfmRulePack } from '@barocss/cad/plugin';`, 'com.acme.bad'),
    /PLUGIN_WORKER_UNSUPPORTED_BARE_IMPORT/,
  );

  // 2. Real valid STEP vs oversized / malformed / unparseable STEP
  const starterBrep = snapshotOf(starterDoc()).outputs[0].brep;
  const realStep = exportStep(starterBrep, { name: 'StarterPart' });
  const okStep = validatePluginStepPayload(realStep, 'com.acme.worker');
  assert.equal(okStep.faceCount, starterBrep.faces.length);

  assert.throws(
    () => validatePluginStepPayload('ISO-10303-21;\nDATA;\nENDSEC;\nEND-ISO-10303-21;', 'com.acme.worker'),
    /PLUGIN_STEP_PARSE_FAILED/,
  );
  assert.throws(
    () => validatePluginStepPayload('NOT A STEP FILE ISO-10303-21', 'com.acme.worker'),
    /PLUGIN_STEP_INVALID/,
  );
  assert.throws(
    () =>
      validatePluginStepPayload(
        'ISO-10303-21;\n' + 'A'.repeat(MAX_PLUGIN_STEP_BYTES + 16) + '\nEND-ISO-10303-21;',
        'com.acme.worker',
      ),
    /PLUGIN_STEP_TOO_LARGE/,
  );

  // 3. executeLoadedPluginIntoDocAsync uses workerHandle.operationKinds[0] (NOT entry.kind='feature')
  const invokedKinds: string[] = [];
  const makeLoaded = (operationKinds: readonly string[], stepPayload: string): LoadedStudioPlugin => ({
    id: 'com.acme.worker-op',
    entry: {
      id: 'com.acme.worker-op',
      name: 'Acme Worker Part',
      version: '1.0.0',
      spiVersion: 2,
      author: 'Acme',
      license: 'MIT',
      category: 'feature',
      description: 'Worker test',
      kind: 'feature', // category string that MUST NOT be passed as opKind!
      permissions: ['brep:write'],
    },
    descriptor: null,
    moduleExports: Object.freeze({}),
    paramSchema: {},
    verifiedSha384: 'sha384-' + 'B'.repeat(64),
    sriStatus: 'verified',
    isolationMode: 'dedicated-worker',
    capabilityEnforcer: createStudioCapabilityEnforcer('com.acme.worker-op', ['brep:write']),
    workerHandle: {
      pluginId: 'com.acme.worker-op',
      isolation: 'dedicated-worker',
      operationKinds,
      allowedFetchOrigins: [],
      terminate: () => {},
      invokeOperation: async (kind) => {
        invokedKinds.push(kind);
        return { ok: true, payload: { step: stepPayload, faceCount: 999 } };
      },
    },
    dispose: () => {},
  });

  // Valid declared opKind + real STEP -> succeeds and uses parsed faceCount (ignores spoofed 999)
  const res = await executeLoadedPluginIntoDocAsync(emptyDoc(), makeLoaded(['acme:bracket'], realStep), {});
  assert.deepEqual(invokedKinds, ['acme:bracket']);
  assert.equal(res.faceCount, starterBrep.faces.length);
  assert.equal(res.doc.nodes.length, 1);

  // Empty operationKinds -> fails closed with PLUGIN_NO_DECLARED_OPERATION
  await assert.rejects(
    () => executeLoadedPluginIntoDocAsync(emptyDoc(), makeLoaded([], realStep), {}),
    /PLUGIN_NO_DECLARED_OPERATION/,
  );

  // Malformed STEP from Worker -> fails closed before inserting into doc
  await assert.rejects(
    () =>
      executeLoadedPluginIntoDocAsync(
        emptyDoc(),
        makeLoaded(['acme:bracket'], 'ISO-10303-21;\n/* poisoned */\nEND-ISO-10303-21;'),
        {},
      ),
    /PLUGIN_STEP_PARSE_FAILED/,
  );
});

test('Security Round 5 #3: executeLoadedPluginIntoDoc fails closed when descriptor.validateParams rejects parameters', () => {
  let handlerCalled = false;
  const loaded: LoadedStudioPlugin = {
    id: 'com.acme.param-guard',
    entry: {
      id: 'com.acme.param-guard',
      name: 'Param Guard',
      version: '1.0.0',
      spiVersion: 2,
      author: 'Acme',
      license: 'MIT',
      category: 'feature',
      description: 'Validates params strictly',
      permissions: ['brep:write'],
    },
    descriptor: {
      operations: [
        {
          kind: 'acme:strict-box',
          handler: () => {
            handlerCalled = true;
            return () => ({ kind: 'solid', brep: {} as never });
          },
        },
      ],
      validateParams: () => ({
        ok: false,
        errors: ['radius must be > 0', 'unknown param "injected"'],
      }),
    } as unknown as LoadedStudioPlugin['descriptor'],
    moduleExports: Object.freeze({}),
    paramSchema: {},
    verifiedSha384: 'sha384-' + 'C'.repeat(64),
    sriStatus: 'verified',
    isolationMode: 'isolated-host-eval',
    capabilityEnforcer: createStudioCapabilityEnforcer('com.acme.param-guard', ['brep:write']),
    dispose: () => {},
  };

  assert.throws(
    () => executeLoadedPluginIntoDoc(emptyDoc(), loaded, { radius: -5, injected: 'bad' }),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('PLUGIN_INVALID_PARAMS') &&
      err.message.includes('radius must be > 0') &&
      err.message.includes('unknown param "injected"'),
  );
  assert.equal(handlerCalled, false, 'Handler must never execute when validateParams fails');
});
