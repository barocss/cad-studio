import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { IncomingMessage } from 'node:http';
import {
  isAllowedLoopbackMcpRequest,
  isLoopbackHostHeader,
  isLoopbackOriginHeader,
  PayloadTooLargeError,
  readBoundedReqBody,
  writeAtomicFileSafeSync,
} from '../src/app/mcpBridgeSecurity';

const STUDIO_DIR = path.resolve(import.meta.dirname, '..');

test('#492 StudioExtensionHostPanel enforces fail-closed contentWindow & opaque null origin guard', () => {
  const src = readFileSync(path.join(STUDIO_DIR, 'src/ui/StudioExtensionHostPanel.tsx'), 'utf8');
  assert.match(
    src,
    /if\s*\(!iframeRef\.current\?\.contentWindow\s*\|\|\s*event\.source\s*!==\s*iframeRef\.current\.contentWindow\s*\|\|\s*event\.origin\s*!==\s*'null'\)\s*return;/,
    'StudioExtensionHostPanel must reject missing contentWindow, mismatched source, and non-null origins',
  );
});

test('#492 PluginMarketplaceDialog validates loopback dev URLs and gates SHA-384 Verified strictly on sriStatus === verified', () => {
  const src = readFileSync(path.join(STUDIO_DIR, 'src/ui/PluginMarketplaceDialog.tsx'), 'utf8');
  assert.match(src, /isAllowedLoopbackDevPluginUrl\(trimmed\)/, 'handleLoadCustomUrl must validate loopback dev URLs');
  assert.match(src, /loaded\.sriStatus\s*===\s*'verified'/, 'toast must gate SHA-384 Verified on sriStatus === verified');
  assert.match(src, /activeLoaded\.sriStatus\s*===\s*'verified'/, 'badge must gate SHA-384 Verified on sriStatus === verified');
  assert.doesNotMatch(
    src,
    /activeLoaded\.entry\.trust\s*!==\s*'local-dev'\s*&&[\s\S]{0,120}SHA-384 Verified/,
    'must not display SHA-384 Verified solely from trust !== local-dev',
  );
});

test('#492 mcpBridgeSecurity enforces loopback Host/Origin (403), bounded request body (413), and symlink-safe atomic writes', async () => {
  // 1. Loopback Host & Origin validation
  assert.equal(isLoopbackHostHeader('localhost:5173'), true);
  assert.equal(isLoopbackHostHeader('127.0.0.1:4173'), true);
  assert.equal(isLoopbackHostHeader('[::1]:5173'), true);
  assert.equal(isLoopbackHostHeader('evil.example.com:5173'), false);
  assert.equal(isLoopbackHostHeader('localhost.evil.com'), false);
  assert.equal(isLoopbackHostHeader(undefined), false);

  assert.equal(isLoopbackOriginHeader(undefined), true);
  assert.equal(isLoopbackOriginHeader('http://localhost:5173'), true);
  assert.equal(isLoopbackOriginHeader('http://127.0.0.1:4173'), true);
  assert.equal(isLoopbackOriginHeader('https://evil.example.com'), false);
  assert.equal(isLoopbackOriginHeader('javascript:alert(1)'), false);

  assert.equal(isAllowedLoopbackMcpRequest({ host: '127.0.0.1:5173', origin: 'http://localhost:5173' }), true);
  assert.equal(isAllowedLoopbackMcpRequest({ host: '127.0.0.1:5173', origin: 'https://attacker.test' }), false);
  assert.equal(isAllowedLoopbackMcpRequest({ host: 'attacker.test:5173' }), false);

  // 2. Bounded request body rejects payloads > maxBytes with 413 PayloadTooLargeError
  const makeMockReq = (chunks: Buffer[]) => {
    const ee = new EventEmitter() as EventEmitter & { pause: () => void };
    ee.pause = () => {};
    queueMicrotask(() => {
      for (const c of chunks) ee.emit('data', c);
      ee.emit('end');
    });
    return ee as unknown as IncomingMessage;
  };

  const okBuf = await readBoundedReqBody(makeMockReq([Buffer.from('hello '), Buffer.from('world')]), 32);
  assert.equal(okBuf.toString('utf8'), 'hello world');

  await assert.rejects(
    () => readBoundedReqBody(makeMockReq([Buffer.alloc(64, 1), Buffer.alloc(64, 2)]), 100),
    (err: unknown) => err instanceof PayloadTooLargeError && err.statusCode === 413,
  );

  // 3. Symlink-safe atomic writes (`lstatSync` + `openSync(..., 'wx')`)
  const dir = mkdtempSync(path.join(tmpdir(), 'cad-studio-sec-'));
  try {
    const target = path.join(dir, 'doc.bcad');
    writeAtomicFileSafeSync(target, 'v1');
    assert.equal(readFileSync(target, 'utf8'), 'v1');
    writeAtomicFileSafeSync(target, 'v2');
    assert.equal(readFileSync(target, 'utf8'), 'v2');

    const outside = path.join(dir, 'outside.txt');
    writeFileSync(outside, 'secret', 'utf8');
    const linkPath = path.join(dir, 'escape.bcad');
    symlinkSync(outside, linkPath);

    assert.throws(
      () => writeAtomicFileSafeSync(linkPath, 'pwned'),
      /symbolic link/i,
      'must refuse writing through a symbolic link target',
    );
    assert.equal(readFileSync(outside, 'utf8'), 'secret');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // 4. Verify vite.config.ts uses the hardened middleware guards (403 + 413 + writeAtomicFileSafeSync)
  const viteSrc = readFileSync(path.join(STUDIO_DIR, 'vite.config.ts'), 'utf8');
  assert.match(viteSrc, /isAllowedLoopbackMcpRequest/);
  assert.match(viteSrc, /res\.statusCode\s*=\s*403/);
  assert.match(viteSrc, /PayloadTooLargeError\s*\?\s*413/);
  assert.match(viteSrc, /writeAtomicFileSafeSync/);
});
