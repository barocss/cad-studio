export interface OfflinePwaEnv {
  readonly isProd: boolean;
  readonly isTauri: boolean;
  readonly hasServiceWorker: boolean;
  readonly protocol?: string;
}

/**
 * Determines whether the offline-first PWA Service Worker should be registered
 * in the current runtime (production HTTPS / localhost web browser, never DEV or Tauri Desktop).
 */
export function shouldRegisterOfflinePwa(env: OfflinePwaEnv): boolean {
  if (!env.isProd || env.isTauri || !env.hasServiceWorker) return false;
  if (env.protocol && env.protocol !== 'https:' && env.protocol !== 'http:') return false;
  return true;
}

export function resolveServiceWorkerUrl(baseUrl = '/'): string {
  const normalized = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalized}sw.js`;
}

/**
 * Registers the offline-first Service Worker (`/sw.js`) after initial page load so it
 * precaches the CAD Studio shell, fonts, and bundles without competing with first paint.
 */
export function registerOfflinePwa(options?: {
  baseUrl?: string;
  isProd?: boolean;
  onRegistered?: (registration: ServiceWorkerRegistration) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return () => {};
  const win = window as unknown as { __TAURI__?: unknown };
  const isProd = options?.isProd ?? Boolean(import.meta.env?.PROD);
  const eligible = shouldRegisterOfflinePwa({
    isProd,
    isTauri: Boolean(win.__TAURI__),
    hasServiceWorker: 'serviceWorker' in navigator,
    protocol: window.location?.protocol,
  });
  if (!eligible) return () => {};

  const swUrl = resolveServiceWorkerUrl(options?.baseUrl ?? import.meta.env?.BASE_URL ?? '/');
  const register = () => {
    void navigator.serviceWorker
      .register(swUrl, { scope: options?.baseUrl ?? import.meta.env?.BASE_URL ?? '/' })
      .then(reg => {
        options?.onRegistered?.(reg);
      })
      .catch(() => {
        // Offline precaching is progressive enhancement; never block Studio boot.
      });
  };

  if (document.readyState === 'complete') {
    register();
    return () => {};
  }
  window.addEventListener('load', register, { once: true });
  return () => window.removeEventListener('load', register);
}
