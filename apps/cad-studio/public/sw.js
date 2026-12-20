/*
 * BaroCSS CAD Studio — Offline-First Service Worker (#56)
 * Precaches the app shell, self-hosted fonts, icons, and Vite production chunks from
 * `./precache-manifest.json` so CAD Studio launches and models 100% offline.
 */
const LEGACY_CACHE_PREFIX = 'barocss-cad-studio-offline-';
const CACHE_PREFIX = 'barocss-cad-studio-offline-v4-';
const FALLBACK_CACHE_NAME = `${CACHE_PREFIX}shell-v4`;
/** Keep active + up to 7 prior deploy caches so open tabs never hit 503 on hashed chunks mid-session (#478, #482, #985). */
const MAX_RETAINED_DEPLOY_CACHES = 8;
const CORE_SHELL_URLS = [
  './',
  './index.html',
  './boot-guard.js',
  './manifest.webmanifest',
  './fonts/fonts.css',
  './icons/icon-512.svg',
  './icons/icon-maskable.svg',
];

let activeCacheName = FALLBACK_CACHE_NAME;

function isStrictCodeOrStyleAsset(pathname) {
  return /\.(?:m?js|css|wasm)$/i.test(pathname);
}

function isHtmlResponse(response) {
  if (!response || !response.headers) return false;
  const contentType = response.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('text/html');
}

function isPoisonedAssetResponse(pathname, response) {
  return isStrictCodeOrStyleAsset(pathname) && isHtmlResponse(response);
}

async function readPrecacheManifest() {
  try {
    const response = await fetch('./precache-manifest.json', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data.version !== 'string' || !Array.isArray(data.urls)) return null;
    return data;
  } catch {
    return null;
  }
}

async function precacheUrls(cache, urls) {
  const unique = Array.from(new Set(urls.filter(u => typeof u === 'string' && u.length > 0)));
  // Fetch in small batches so large WASM/JS bundles do not saturate browser connection pools.
  const BATCH_SIZE = 8;
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const slice = unique.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      slice.map(async url => {
        const res = await fetch(url, { cache: 'reload' });
        const pathname = new URL(url, self.location.href).pathname;
        if (res && res.ok && !isPoisonedAssetResponse(pathname, res)) {
          await cache.put(url, res.clone());
        }
      }),
    );
  }
}

function isImmutableHashedAsset(pathname) {
  return /-[A-Za-z0-9_-]{8}\.(?:m?js|css|wasm)$/i.test(pathname);
}

function isStaticAssetPath(pathname) {
  return (
    pathname.includes('/assets/') ||
    pathname.includes('/fonts/') ||
    pathname.includes('/icons/') ||
    /\.(?:js|mjs|css|wasm|woff2|ttf|svg|png|webp|bcad|webmanifest)$/i.test(pathname)
  );
}

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const manifest = await readPrecacheManifest();
      activeCacheName = manifest ? `${CACHE_PREFIX}${manifest.version}` : FALLBACK_CACHE_NAME;
      const cache = await caches.open(activeCacheName);
      const urls = manifest ? [...CORE_SHELL_URLS, ...manifest.urls] : CORE_SHELL_URLS;
      await precacheUrls(cache, urls);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const currentGenKeys = keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== activeCacheName);
      // Retain up to (MAX_RETAINED_DEPLOY_CACHES - 1) most recent prior v3 caches so already-open tabs
      // keep resolving their immutable hashed lazy chunks across live redeploys without triggering reloads (#478, #482).
      const retainCount = Math.max(0, MAX_RETAINED_DEPLOY_CACHES - 1);
      const retainedPrior = new Set(currentGenKeys.slice(-retainCount));
      await Promise.all(
        keys
          .filter(key => key.startsWith(LEGACY_CACHE_PREFIX) && key !== activeCacheName && !retainedPrior.has(key))
          .map(key => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(activeCacheName);
        try {
          const networkResponse = await fetch(request, { cache: 'no-store' });
          if (networkResponse && networkResponse.ok) {
            void cache.put('./index.html', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return (
            (await caches.match(request)) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./')) ||
            new Response('BaroCSS CAD Studio is offline and not yet cached.', {
              status: 503,
              headers: { 'content-type': 'text/plain; charset=utf-8' },
            })
          );
        }
      })(),
    );
    return;
  }

  if (isStaticAssetPath(url.pathname)) {
    // Unhashed code/style entries (e.g. `/assets/engine-worker.js`) MUST be network-first
    // so returning browser profiles never serve a stale worker pointing at old chunk hashes (#169).
    const mustUseNetworkFirst = isStrictCodeOrStyleAsset(url.pathname) && !isImmutableHashedAsset(url.pathname);
    event.respondWith(
      (async () => {
        const cache = await caches.open(activeCacheName);
        if (mustUseNetworkFirst) {
          try {
            const networkResponse = await fetch(request, { cache: 'no-store' });
            if (isPoisonedAssetResponse(url.pathname, networkResponse)) {
              await cache.delete(request);
              return new Response('Stale asset replaced by newer deployment.', {
                status: 503,
                headers: { 'content-type': 'text/plain; charset=utf-8' },
              });
            }
            if (networkResponse && networkResponse.ok) {
              void cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          } catch {
            const cachedFallback = await caches.match(request);
            if (cachedFallback && !isPoisonedAssetResponse(url.pathname, cachedFallback)) {
              return cachedFallback;
            }
            return new Response('BaroCSS CAD Studio asset unavailable offline.', {
              status: 503,
              headers: { 'content-type': 'text/plain; charset=utf-8' },
            });
          }
        }
        const cached = await caches.match(request);
        if (cached) {
          if (!isPoisonedAssetResponse(url.pathname, cached)) {
            return cached;
          }
          await cache.delete(request);
        }
        const networkResponse = await fetch(request);
        if (isPoisonedAssetResponse(url.pathname, networkResponse)) {
          await cache.delete(request);
          return new Response('Stale asset replaced by newer deployment.', {
            status: 503,
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          });
        }
        if (networkResponse && networkResponse.ok) {
          void cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })(),
    );
  }
});
