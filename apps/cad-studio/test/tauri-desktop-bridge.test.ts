import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filtersForFileName,
  getDesktopRuntimeInfo,
  isTauriDesktop,
  loadProviderSecretViaTauri,
  readLocalCadFileViaTauri,
  saveBytesViaTauri,
  storeProviderSecretViaTauri,
  type TauriGlobalApi,
} from '../src/desktop/tauriBridge';
import { saveBytes } from '../src/ui/files';

function withMockTauri(api: TauriGlobalApi | undefined, run: () => Promise<void> | void) {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: api ? { __TAURI__: api } : {},
  });
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else delete (globalThis as Record<string, unknown>).window;
    });
}

test('tauriBridge degrades cleanly to null/false in standard web browsers', async () => {
  await withMockTauri(undefined, async () => {
    assert.equal(isTauriDesktop(), false);
    assert.equal(await getDesktopRuntimeInfo(), null);
    assert.equal(await readLocalCadFileViaTauri('/tmp/part.bcad'), null);
    assert.equal(await saveBytesViaTauri(new Uint8Array([1, 2, 3]), 'part.bcad'), null);
    assert.equal(await storeProviderSecretViaTauri('openai', 'sk-test'), false);
    assert.equal(await loadProviderSecretViaTauri('openai'), null);
  });
});

test('filtersForFileName maps CAD extensions to native OS dialog filters', () => {
  assert.deepEqual(filtersForFileName('bracket.bcad'), [{ name: 'BaroCSS CAD Model', extensions: ['bcad'] }]);
  assert.deepEqual(filtersForFileName('housing.STEP'), [{ name: 'STEP B-Rep Solid', extensions: ['step', 'stp'] }]);
  assert.deepEqual(filtersForFileName('drawing.pdf'), [{ name: 'PDF Engineering Drawing', extensions: ['pdf'] }]);
  assert.equal(filtersForFileName('unknown.xyz'), undefined);
});

test('saveBytes routes through native Tauri dialog + atomic Rust write_local_cad_file', async () => {
  const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
  let dialogResult: string | null = '/Users/engineer/bracket.bcad';

  await withMockTauri(
    {
      core: {
        async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
          calls.push({ cmd, args });
          if (cmd === 'get_desktop_runtime_info') {
            return {
              appName: 'BaroCSS CAD',
              version: '0.1.0',
              os: 'macos',
              arch: 'aarch64',
              daemonUrl: 'http://127.0.0.1:52023',
              mcpDiscoveryPath: '/Users/engineer/.barocss/mcp-bridge.json',
              supportedExtensions: ['bcad', 'step', 'iges', 'dxf', 'pdf'],
            } as T;
          }
          if (cmd === 'read_local_cad_file') {
            return { path: String(args?.path), fileName: 'bracket.bcad', bytes: [65, 66, 67] } as T;
          }
          if (cmd === 'write_local_cad_file') {
            return ((args?.bytes as number[] | undefined)?.length ?? 0) as T;
          }
          if (cmd === 'store_provider_secret') return true as T;
          if (cmd === 'load_provider_secret') return 'sk-stored' as T;
          throw new Error(`Unexpected command: ${cmd}`);
        },
      },
      dialog: {
        async save() {
          return dialogResult;
        },
      },
    },
    async () => {
      assert.equal(isTauriDesktop(), true);

      const info = await getDesktopRuntimeInfo();
      assert.equal(info?.appName, 'BaroCSS CAD');

      const bytes = new Uint8Array([10, 20, 30, 40]);
      assert.equal(await saveBytes(bytes, 'bracket.bcad', 'application/json'), 'saved');
      const writeCall = calls.find(c => c.cmd === 'write_local_cad_file');
      assert.deepEqual(writeCall?.args, { path: '/Users/engineer/bracket.bcad', bytes: [10, 20, 30, 40] });

      dialogResult = null;
      assert.equal(await saveBytes(bytes, 'bracket.bcad', 'application/json'), 'cancelled');

      const file = await readLocalCadFileViaTauri('/Users/engineer/bracket.bcad');
      assert.equal(file?.name, 'bracket.bcad');
      assert.equal(await file?.text(), 'ABC');

      assert.equal(await storeProviderSecretViaTauri('anthropic', 'sk-stored'), true);
      assert.equal(await loadProviderSecretViaTauri('anthropic'), 'sk-stored');
    },
  );
});
