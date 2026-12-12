import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { resolveServiceWorkerUrl, shouldRegisterOfflinePwa } from '../src/app/registerOfflinePwa';

const STUDIO_ROOT = resolve(process.cwd(), 'index.html').endsWith('apps/cad-studio/index.html')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/cad-studio');

test('index.html has zero external Google Fonts links and links local fonts & PWA manifest', () => {
  const html = readFileSync(resolve(STUDIO_ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /fonts\.googleapis\.com/i);
  assert.doesNotMatch(html, /fonts\.gstatic\.com/i);
  assert.match(html, /rel="manifest"\s+href="\/manifest\.webmanifest"/);
  assert.match(html, /rel="stylesheet"\s+href="\/fonts\/fonts\.css"/);
});

test('public/fonts/fonts.css declares local IBM Plex Sans & Mono with zero remote URLs', () => {
  const css = readFileSync(resolve(STUDIO_ROOT, 'public/fonts/fonts.css'), 'utf8');
  assert.match(css, /font-family:\s*'IBM Plex Sans'/);
  assert.match(css, /font-family:\s*'IBM Plex Mono'/);
  assert.doesNotMatch(css, /https?:\/\//i);
});

test('manifest.webmanifest is valid standalone PWA manifest with existing icons & CAD file_handlers', () => {
  const raw = readFileSync(resolve(STUDIO_ROOT, 'public/manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(raw) as {
    name: string;
    short_name: string;
    display: string;
    start_url: string;
    icons: Array<{ src: string; purpose?: string }>;
    file_handlers: Array<{ accept: Record<string, string[]> }>;
  };
  assert.equal(manifest.name, 'BaroCSS CAD Studio');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    const rel = icon.src.replace(/^\//, '');
    assert.equal(existsSync(resolve(STUDIO_ROOT, 'public', rel)), true, `missing icon ${rel}`);
  }
  const exts = manifest.file_handlers.flatMap(h => Object.values(h.accept).flat());
  assert.ok(exts.includes('.bcad'));
  assert.ok(exts.includes('.step'));
  assert.ok(exts.includes('.stl'));
});

test('public/sw.js implements precache-manifest, offline navigate fallback, and /api/ bypass', () => {
  const sw = readFileSync(resolve(STUDIO_ROOT, 'public/sw.js'), 'utf8');
  assert.match(sw, /precache-manifest\.json/);
  assert.match(sw, /request\.mode\s*===\s*'navigate'/);
  assert.match(sw, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /SKIP_WAITING/);
});

test('shouldRegisterOfflinePwa gates DEV and Tauri Desktop and enables production web builds', () => {
  assert.equal(shouldRegisterOfflinePwa({ isProd: true, isTauri: false, hasServiceWorker: true, protocol: 'https:' }), true);
  assert.equal(shouldRegisterOfflinePwa({ isProd: true, isTauri: false, hasServiceWorker: true, protocol: 'http:' }), true);
  assert.equal(shouldRegisterOfflinePwa({ isProd: false, isTauri: false, hasServiceWorker: true, protocol: 'http:' }), false);
  assert.equal(shouldRegisterOfflinePwa({ isProd: true, isTauri: true, hasServiceWorker: true, protocol: 'https:' }), false);
  assert.equal(shouldRegisterOfflinePwa({ isProd: true, isTauri: false, hasServiceWorker: false, protocol: 'https:' }), false);
  assert.equal(shouldRegisterOfflinePwa({ isProd: true, isTauri: false, hasServiceWorker: true, protocol: 'file:' }), false);

  assert.equal(resolveServiceWorkerUrl('/'), '/sw.js');
  assert.equal(resolveServiceWorkerUrl('/studio'), '/studio/sw.js');
  assert.equal(resolveServiceWorkerUrl('/studio/'), '/studio/sw.js');
});
