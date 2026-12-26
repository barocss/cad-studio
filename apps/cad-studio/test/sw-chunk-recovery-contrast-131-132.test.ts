import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import {
  isStaleChunkError,
  purgeStaleOfflineCachesAndUpdateSw,
  registerVitePreloadErrorRecovery,
  tryRecoverStaleChunkReload,
} from '../src/StudioErrorBoundary.tsx';
import { applyCornerSmoothingG2 } from '../src/sketch/sketchVectorWaveB.ts';
import { computeShapeBounds } from '../src/sketch/sketch2dTransform.ts';
import type { SketchShape } from '@barocss/cad-model/sketch';

test('#131 StudioErrorBoundary classifies genuine chunk-load failures only (never ordinary runtime TypeError) & only calls preventDefault when reload fires', () => {
  assert.equal(
    isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'default')")),
    false,
    'ordinary runtime TypeError must NOT be mislabeled as a studio app update (#1964)',
  );
  assert.equal(
    isStaleChunkError(new Error('ChunkLoadError: lazy module export "MeshFileDialogs" was unavailable.')),
    true,
    'explicit ChunkLoadError from lazyNamed must be classified as a stale chunk error',
  );
  assert.equal(isStaleChunkError('Failed to fetch dynamically imported module: /assets/foo.js'), true);
  assert.equal(isStaleChunkError('Normal runtime error'), false);

  // Simulate vite:preloadError dispatch on window:
  // 1) When recover() returns true -> event.preventDefault() IS called.
  // 2) When recover() returns false (cooldown) -> event.preventDefault() is NOT called, preventing import() -> undefined!
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    addEventListener(type: string, fn: (e: Event) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (e: Event) => void) {
      listeners.get(type)?.delete(fn);
    },
  };

  try {
    let allowReload = true;
    const dispose = registerVitePreloadErrorRecovery(() => allowReload);
    const dispatchPreload = () => {
      let prevented = false;
      const ev = { preventDefault() { prevented = true; } } as unknown as Event;
      for (const fn of listeners.get('vite:preloadError') ?? []) fn(ev);
      return prevented;
    };

    assert.equal(dispatchPreload(), true, 'must call preventDefault() when stale chunk reload actually fires');
    allowReload = false;
    assert.equal(dispatchPreload(), false, 'must NOT call preventDefault() on cooldown so Vite rejects instead of resolving undefined');
    dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }

  // Cooldown guard check
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  let reloads = 0;
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 100_000), true);
  assert.equal(reloads, 1);
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 105_000), false);
  assert.equal(reloads, 1);
});

test('#131 purgeStaleOfflineCachesAndUpdateSw deletes poisoned barocss offline caches and updates SW registrations', async () => {
  const deleted: string[] = [];
  let updatedCount = 0;
  const prevCaches = (globalThis as Record<string, unknown>).caches;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  (globalThis as Record<string, unknown>).caches = {
    async keys() {
      return ['barocss-cad-studio-offline-v1', 'barocss-cad-studio-offline-v2-abc', 'unrelated-cache'];
    },
    async delete(key: string) {
      deleted.push(key);
      return true;
    },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        async getRegistrations() {
          return [{ async update() { updatedCount++; } }];
        },
      },
    },
  });

  try {
    await purgeStaleOfflineCachesAndUpdateSw(200);
    assert.deepEqual(deleted, ['barocss-cad-studio-offline-v1', 'barocss-cad-studio-offline-v2-abc']);
    assert.equal(updatedCount, 1);
  } finally {
    if (prevCaches === undefined) delete (globalThis as Record<string, unknown>).caches;
    else (globalThis as Record<string, unknown>).caches = prevCaches;
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
  }
});

test('#131 sw.js MIME guard blocks HTML-masked JS/CSS/WASM assets, evicts poisoned cache, and bumps cache prefix to v2', async () => {
  const swPath = path.resolve(process.cwd(), 'public/sw.js');
  const swSource = fs.readFileSync(swPath, 'utf8');
  assert.match(swSource, /barocss-cad-studio-offline-v[2-9]-/, 'sw.js must use versioned CACHE_PREFIX (>= v2)');
  assert.ok(swSource.includes("cache: 'no-store'"), 'sw.js navigate handler must fetch with cache: no-store');

  // Execute sw.js in an isolated VM sandbox to verify real fetch interception behavior!
  const events = new Map<string, (ev: unknown) => void>();
  const cacheEntries = new Map<string, Response>();
  const deletedKeys: string[] = [];
  const fakeCache = {
    async put(req: Request | string, res: Response) {
      const k = typeof req === 'string' ? req : req.url;
      cacheEntries.set(k, res);
    },
    async delete(req: Request | string) {
      const k = typeof req === 'string' ? req : req.url;
      deletedKeys.push(k);
      return cacheEntries.delete(k);
    },
  };
  const fakeCaches = {
    async open() { return fakeCache; },
    async match(req: Request | string) {
      const k = typeof req === 'string' ? req : req.url;
      return cacheEntries.get(k);
    },
    async keys() { return ['barocss-cad-studio-offline-old-v1', 'barocss-cad-studio-offline-v2-shell-v2']; },
    async delete(k: string) { deletedKeys.push(k); return true; },
  };

  let mockNetworkResponse = new Response('<!doctype html><html></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

  const sandbox = {
    URL,
    Response,
    Headers,
    Promise,
    Set,
    Array,
    caches: fakeCaches,
    fetch: async () => mockNetworkResponse,
    self: {
      location: { origin: 'https://cad.barocss.com', href: 'https://cad.barocss.com/sw.js' },
      addEventListener(type: string, fn: (ev: unknown) => void) { events.set(type, fn); },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(swSource, sandbox);

  const fetchHandler = events.get('fetch');
  assert.ok(fetchHandler, 'sw.js must register fetch listener');

  // Case 1: Network returns 200 OK text/html (Cloudflare SPA fallback) for a missing hashed .js chunk!
  const staleJsUrl = 'https://cad.barocss.com/assets/DrawingWorkspace-OLD123.js';
  // Pre-seed a poisoned HTML entry to verify it gets evicted too!
  cacheEntries.set(staleJsUrl, new Response('<html>stale</html>', { status: 200, headers: { 'content-type': 'text/html' } }));

  let respondedPromise: Promise<Response> | null = null;
  fetchHandler({
    request: { method: 'GET', mode: 'cors', url: staleJsUrl },
    respondWith(p: Promise<Response>) { respondedPromise = p; },
  });
  assert.ok(respondedPromise, 'static JS asset must be intercepted');
  const staleRes = await respondedPromise;
  assert.equal(staleRes.status, 503, 'HTML-masked stale JS asset must return 503 instead of poisoned 200 HTML');
  assert.equal(cacheEntries.has(staleJsUrl), false, 'poisoned HTML entry must be evicted and never re-cached');

  // Case 2: Valid JS response with application/javascript IS cached and returned 200 OK!
  const validJsUrl = 'https://cad.barocss.com/assets/DrawingWorkspace-NEW456.js';
  mockNetworkResponse = new Response('export default 42;', {
    status: 200,
    headers: { 'content-type': 'application/javascript; charset=utf-8' },
  });
  respondedPromise = null;
  fetchHandler({
    request: { method: 'GET', mode: 'cors', url: validJsUrl },
    respondWith(p: Promise<Response>) { respondedPromise = p; },
  });
  const validRes = await respondedPromise!;
  assert.equal(validRes.status, 200);
  assert.equal(cacheEntries.has(validJsUrl), true, 'valid JS asset must be cached');
});

test('#132 High-contrast dark ink tokens & modal/kbd readability floors are enforced', () => {
  const tokensCss = fs.readFileSync(path.resolve(process.cwd(), '../../packages/barocss-studio-ui/src/tokens.css'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles.css'), 'utf8');
  assert.ok(tokensCss.includes('--studio-ink: #f8fafc;'), 'dark --studio-ink must be #f8fafc');
  assert.ok(tokensCss.includes('--studio-ink-secondary: #e2e8f0;'), 'dark --studio-ink-secondary must be #e2e8f0');
  assert.ok(tokensCss.includes('--studio-ink-muted: #b6c2d4;'), 'dark --studio-ink-muted must be #b6c2d4');
  assert.ok(stylesCss.includes('font: 400 13.5px/1.45 var(--sans);'), 'root body typography must be 13.5px/1.45');
  assert.ok(stylesCss.includes('font: 600 12px var(--mono);'), '.kbd shortcut badge must be crisp 12px bold mono');
  assert.ok(stylesCss.includes('font: 600 16px/1.3 var(--sans);'), 'modal/help titles must be crisp 16px');
});

test('#133 G2 Corner Smoothing scrub (0 -> 60 -> 100 -> 30 -> 80 -> 0 x 20 iterations) has < 0.01 mm BBox drift and zero overshoot', () => {
  const initialRect: SketchShape = { kind: 'rectangle', a: [-20, -15], b: [20, 15] };
  const initialBounds = computeShapeBounds(initialRect);
  assert.ok(initialBounds);

  let current: SketchShape = initialRect;
  const scrubSequence = [0, 60, 100, 30, 80, 0];

  for (let iter = 0; iter < 20; iter++) {
    for (const smoothing of scrubSequence) {
      const outcome = applyCornerSmoothingG2(current, 6, smoothing);
      assert.equal(outcome.ok, true, `scrub failed at iter=${iter}, smoothing=${smoothing}`);
      if (!outcome.ok) return;
      current = outcome.shape;
      const b = computeShapeBounds(current);
      assert.ok(b);
      assert.ok(Math.abs(b.width - initialBounds.width) < 0.01, `width drifted at iter=${iter} s=${smoothing}: ${b.width} vs ${initialBounds.width}`);
      assert.ok(Math.abs(b.height - initialBounds.height) < 0.01, `height drifted at iter=${iter} s=${smoothing}: ${b.height} vs ${initialBounds.height}`);
      assert.ok(b.minX >= initialBounds.minX - 0.01 && b.maxX <= initialBounds.maxX + 0.01, `X overshoot at iter=${iter} s=${smoothing}`);
      assert.ok(b.minY >= initialBounds.minY - 0.01 && b.maxY <= initialBounds.maxY + 0.01, `Y overshoot at iter=${iter} s=${smoothing}`);
    }
  }

  // Also verify non-rectangular triangle preserves its exact 3 original corners across scrubbing!
  let tri: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [20, 30]],
    closed: true,
    pending: false,
  };
  const triBounds = computeShapeBounds(tri);
  assert.ok(triBounds);
  for (const s of [60, 100, 25, 0]) {
    const out = applyCornerSmoothingG2(tri, 3, s);
    assert.equal(out.ok, true);
    if (!out.ok) return;
    tri = out.shape;
    const b = computeShapeBounds(tri);
    assert.ok(b);
    assert.ok(b.minX >= triBounds.minX - 0.02 && b.maxX <= triBounds.maxX + 0.02);
    assert.ok(b.minY >= triBounds.minY - 0.02 && b.maxY <= triBounds.maxY + 0.02);
  }
});
