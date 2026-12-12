/*
 * BaroCSS CAD Studio — Offline-First Service Worker (#56)
 * Precaches the app shell, self-hosted fonts, icons, and Vite production chunks from
 * `./precache-manifest.json` so CAD Studio launches and models 100% offline.
 */
const CACHE_PREFIX = 'barocss-cad-studio-offline-';
const FALLBACK_CACHE_NAME = `${CACHE_PREFIX}shell-v1`;
const CORE_SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './fonts/fonts.css',
  './icons/icon-512.svg',
  './icons/icon-maskable.svg',
];

let activeCacheName = FALLBACK_CACHE_NAME;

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
        if (res && res.ok) {
          await cache.put(url, res.clone());
        }
      }),
    );
  }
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
      await Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== activeCacheName)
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
          const networkResponse = await fetch(request);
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
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.ok) {
          const cache = await caches.open(activeCacheName);
          void cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })(),
    );
  }
});
