import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStudioSite } from './build-studio-site.mjs';

test('buildStudioSite assembles /, /review/, /casual/, _headers, .nojekyll, and optional CNAME', () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'barocss-studio-site-test-'));
  try {
    mkdirSync(join(rootDir, 'apps/cad-studio/dist/assets'), { recursive: true });
    mkdirSync(join(rootDir, 'apps/cad-viewer/dist'), { recursive: true });
    mkdirSync(join(rootDir, 'apps/casual-studio/dist/assets'), { recursive: true });

    writeFileSync(join(rootDir, 'apps/cad-studio/dist/index.html'), '<title>Studio</title>', 'utf8');
    writeFileSync(join(rootDir, 'apps/cad-viewer/dist/index.html'), '<title>Review</title>', 'utf8');
    writeFileSync(join(rootDir, 'apps/casual-studio/dist/index.html'), '<title>Casual</title>', 'utf8');

    const receipt = buildStudioSite({
      rootDir,
      outDir: 'dist-site',
      base: '/cad-studio',
      cname: 'studio.barocss.com',
      skipBuild: true,
    });

    assert.equal(receipt.siteBase, '/cad-studio/');
    assert.equal(receipt.cname, 'studio.barocss.com');
    assert.deepEqual(receipt.routes, {
      studio: '/cad-studio/',
      review: '/cad-studio/review/',
      casual: '/cad-studio/casual/',
    });

    assert.equal(readFileSync(join(receipt.outDir, 'index.html'), 'utf8'), '<title>Studio</title>');
    assert.equal(readFileSync(join(receipt.outDir, 'review/index.html'), 'utf8'), '<title>Review</title>');
    assert.equal(readFileSync(join(receipt.outDir, 'casual/index.html'), 'utf8'), '<title>Casual</title>');
    assert.equal(existsSync(join(receipt.outDir, '.nojekyll')), true);
    assert.equal(readFileSync(join(receipt.outDir, 'CNAME'), 'utf8'), 'studio.barocss.com\n');
    assert.match(readFileSync(join(receipt.outDir, '_headers'), 'utf8'), /X-Content-Type-Options: nosniff/);
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
});
