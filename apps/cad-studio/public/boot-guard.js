/*
 * BaroCSS CAD Studio — Early Bootstrap Watchdog (#1086, #1130)
 * Runs under CSP `script-src 'self'` independently of the main Vite ESM bundle graph.
 * If a static entry chunk or modulepreload fails during a live deployment rollover (before
 * `main.tsx` can attach `vite:preloadError`), purges stale offline caches and performs a
 * single cooldown-guarded reload, falling back to an interactive recovery card if needed.
 */
(function () {
  var RELOAD_KEY = 'barocss:vite-preload-reload-ts';
  var COOLDOWN_MS = 30000;
  var CACHE_PREFIX = 'barocss-cad-studio-offline-';
  var WATCHDOG_MS = 5000;
  var recovering = false;

  function rootMounted() {
    var root = document.getElementById('root');
    return Boolean(root && root.childNodes && root.childNodes.length > 0);
  }

  function purgeOfflineCaches(done) {
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      done();
    }
    var timer = setTimeout(finish, 180);
    try {
      var p1 =
        typeof caches !== 'undefined' && typeof caches.keys === 'function'
          ? caches.keys().then(function (keys) {
              return Promise.all(
                keys
                  .filter(function (k) {
                    return k.indexOf(CACHE_PREFIX) === 0;
                  })
                  .map(function (k) {
                    return caches.delete(k);
                  }),
              );
            })
          : Promise.resolve();
      var p2 =
        navigator && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function'
          ? navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(
                regs.map(function (r) {
                  return r.update();
                }),
              );
            })
          : Promise.resolve();
      Promise.all([p1, p2]).then(
        function () {
          clearTimeout(timer);
          finish();
        },
        function () {
          clearTimeout(timer);
          finish();
        },
      );
    } catch (_e) {
      clearTimeout(timer);
      finish();
    }
  }

  function detectKoreanLocale() {
    try {
      var stored = localStorage.getItem('barocss.studio.locale') || localStorage.getItem('barocss-studio-locale');
      if (stored) return stored.toLowerCase().indexOf('ko') === 0;
    } catch (_e) {
      /* localStorage unavailable */
    }
    var lang = (navigator && (navigator.language || (navigator.languages && navigator.languages[0]))) || '';
    return String(lang).toLowerCase().indexOf('ko') === 0;
  }

  function renderFallbackCard() {
    if (rootMounted()) return;
    var root = document.getElementById('root');
    if (!root) return;
    var isKo = detectKoreanLocale();
    var wrap = document.createElement('div');
    wrap.setAttribute('role', 'alert');
    wrap.setAttribute('data-boot-recovery-card', 'true');
    wrap.style.cssText =
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;width:100vw;height:100vh;padding:24px;box-sizing:border-box;background:#1a1d21;color:#f8fafc;font-family:"IBM Plex Sans",system-ui,sans-serif;text-align:center;';
    var title = document.createElement('div');
    title.style.cssText = 'font-size:15px;font-weight:600;word-break:keep-all;';
    title.textContent = isKo
      ? 'BaroCSS CAD Studio가 업데이트되었습니다 — 새로고침이 필요합니다'
      : 'BaroCSS CAD Studio updated — reload required';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText =
      'height:34px;padding:0 16px;border-radius:8px;border:0;background:#2dd4bf;color:#0f172a;font-size:13px;font-weight:600;cursor:pointer;';
    btn.textContent = isKo ? '작업 공간 새로고침' : 'Reload workspace';
    btn.addEventListener('click', function () {
      purgeOfflineCaches(function () {
        window.location.reload();
      });
    });
    wrap.appendChild(title);
    wrap.appendChild(btn);
    root.appendChild(wrap);
  }

  function triggerBootRecovery() {
    if (recovering || rootMounted()) return;
    recovering = true;
    var canAutoReload = true;
    var now = Date.now();
    try {
      var prev = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
      if (prev > 0 && now - prev < COOLDOWN_MS) {
        canAutoReload = false;
      } else {
        sessionStorage.setItem(RELOAD_KEY, String(now));
      }
    } catch (_e) {
      /* sessionStorage unavailable */
    }
    if (canAutoReload) {
      purgeOfflineCaches(function () {
        window.location.reload();
      });
    } else {
      renderFallbackCard();
    }
  }

  window.addEventListener(
    'error',
    function (event) {
      if (rootMounted()) return;
      var target = event && event.target;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        var url = target.src || target.href || '';
        if (/\/assets\/|\/src\/main\.tsx|\.m?js($|\?)/i.test(url)) {
          triggerBootRecovery();
        }
      }
    },
    true,
  );

  window.addEventListener('unhandledrejection', function (event) {
    if (rootMounted()) return;
    var reason = event && event.reason;
    var msg = reason && reason.message ? String(reason.message) : String(reason || '');
    if (/Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Unable to preload CSS/i.test(msg)) {
      triggerBootRecovery();
    }
  });

  function armPostLoadWatchdog() {
    setTimeout(function () {
      if (!rootMounted()) {
        triggerBootRecovery();
      }
    }, WATCHDOG_MS);
  }

  if (document.readyState === 'complete') {
    armPostLoadWatchdog();
  } else {
    window.addEventListener('load', armPostLoadWatchdog, { once: true });
  }
})();
