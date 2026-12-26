import { Component, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { loadStudioLocale, t as translateStudioKey, type StudioMessageKey } from './i18n/studioI18n';

function safeBoundaryT(key: StudioMessageKey, fallback: string): string {
  try {
    return translateStudioKey(loadStudioLocale(), key);
  } catch {
    return fallback;
  }
}

export interface StudioErrorBoundaryProps {
  readonly children: ReactNode;
  readonly onError?: (error: Error, info: ErrorInfo) => void;
  readonly onReset?: () => void;
}

interface StudioErrorBoundaryState {
  readonly error: Error | null;
}

const INITIAL_STATE: StudioErrorBoundaryState = { error: null };

const STALE_CHUNK_RELOAD_KEY = 'barocss:vite-preload-reload-ts';
const STALE_CHUNK_RELOAD_COUNT_KEY = 'barocss:vite-preload-reload-count';
const STALE_CHUNK_CACHE_BUST_PARAM = 'barocss_reload';
const STALE_CHUNK_MAX_AUTO_RELOADS = 2;
const STALE_CHUNK_COOLDOWN_MS = 30_000;
const OFFLINE_CACHE_PREFIX = 'barocss-cad-studio-offline-';
const STALE_CHUNK_ERROR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed|ChunkLoadError|Unable to preload CSS/;

let staleChunkReloadInFlight = false;

/** Builds a cache-busted navigation URL that bypasses stale CDN/browser `index.html` copies (#1717). */
export function buildCacheBustedReloadUrl(href: string, now = Date.now()): string {
  try {
    const url = new URL(href);
    url.searchParams.set(STALE_CHUNK_CACHE_BUST_PARAM, String(now));
    return url.toString();
  } catch {
    const sep = href.includes('?') ? '&' : '?';
    return `${href}${sep}${STALE_CHUNK_CACHE_BUST_PARAM}=${now}`;
  }
}

/** Strips the one-shot cache-busting reload parameter from the URL after recovery boot. */
export function clearCacheBustReloadParamFromLocation(): void {
  if (typeof window === 'undefined' || !window.location?.href || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(STALE_CHUNK_CACHE_BUST_PARAM)) return;
    url.searchParams.delete(STALE_CHUNK_CACHE_BUST_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch {
    // Ignore history API restrictions.
  }
}

clearCacheBustReloadParamFromLocation();

/** Returns true while a stale-chunk cache purge + reload is actively in flight (#1433). */
export function isStaleChunkReloadInFlight(): boolean {
  return staleChunkReloadInFlight;
}

/** Test-only helper to reset the in-flight reload guard. */
export function resetStaleChunkReloadInFlightForTest(): void {
  staleChunkReloadInFlight = false;
}

/**
 * Persisted transient panel keys cleared on ErrorBoundary recovery so a crashing
 * lazy drawer (e.g. AI Copilot) can never trap the workspace in a reload loop (#191).
 * User documents and autosave recovery snapshots are intentionally untouched.
 */
export const TRANSIENT_UI_STORAGE_KEYS: readonly string[] = Object.freeze([
  'studio.chatOpen',
]);

export function resetTransientStudioUiState(
  storage: Pick<Storage, 'removeItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  if (!storage) return;
  for (const key of TRANSIENT_UI_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore restricted or private-browsing storage.
    }
  }
}

/** Returns true when an error indicates a stale hashed Vite/ESM chunk after a live redeploy (#109, #131). */
export function isStaleChunkError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : String(cause ?? '');
  return STALE_CHUNK_ERROR_RE.test(message);
}

/**
 * Purge poisoned Service Worker offline caches and prompt SW update before reloading (#131).
 * Always completes within `timeoutMs` so a stuck Cache/SW API can never block reload.
 */
export async function purgeStaleOfflineCachesAndUpdateSw(timeoutMs = 150): Promise<void> {
  const work = (async () => {
    try {
      if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
        const keys = await caches.keys();
        await Promise.allSettled(
          keys
            .filter(key => key.startsWith(OFFLINE_CACHE_PREFIX))
            .map(key => caches.delete(key)),
        );
      }
    } catch {
      // Ignore restricted cache storage environments.
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.allSettled(regs.map(reg => reg.update()));
      }
    } catch {
      // Ignore SW registration errors.
    }
  })();
  await Promise.race([
    work,
    new Promise<void>(resolve => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
}

function reloadAfterPurge(manual = false): void {
  if (typeof window === 'undefined') return;
  if (typeof window.location?.replace !== 'function' && typeof window.location?.reload !== 'function') return;
  staleChunkReloadInFlight = true;
  setTimeout(() => {
    staleChunkReloadInFlight = false;
  }, 5_000);
  try {
    // Allow active session autosave + reload handoff to flush synchronously before navigating (#478, #482, #1717).
    window.dispatchEvent(new Event('barocss:before-chunk-reload'));
  } catch {
    // Ignore event dispatch failures.
  }
  let reloaded = false;
  const doReload = () => {
    if (reloaded) return;
    reloaded = true;
    try {
      const targetUrl = buildCacheBustedReloadUrl(window.location.href);
      if (typeof window.location?.replace === 'function') {
        window.location.replace(targetUrl);
        return;
      }
    } catch {
      // Fall back to standard reload below.
    }
    window.location.reload();
  };
  const refreshHtml = async () => {
    await purgeStaleOfflineCachesAndUpdateSw();
    try {
      if (typeof fetch === 'function' && window.location?.pathname) {
        await Promise.race([
          fetch(window.location.pathname, { cache: 'reload', credentials: 'same-origin' }).catch(() => undefined),
          new Promise<void>(resolve => { setTimeout(resolve, manual ? 400 : 250); }),
        ]);
      }
    } catch {
      // Ignore network errors and proceed with cache-busted replace.
    }
  };
  void refreshHtml().finally(doReload);
}

/**
 * Triggers a single safe cache-busted page reload (guarded by sessionStorage cooldown + retry
 * counter so stale CDN HTML never traps the app in an infinite reload loop) (#109, #131, #1717).
 */
export function tryRecoverStaleChunkReload(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  reload: (() => void) | null = typeof window !== 'undefined' && typeof window.location?.reload === 'function' ? () => reloadAfterPurge(false) : null,
  now = Date.now(),
): boolean {
  if (!reload) return false;
  try {
    const raw = storage?.getItem(STALE_CHUNK_RELOAD_KEY);
    const prevTs = raw ? Number(raw) : 0;
    const rawCount = storage?.getItem(STALE_CHUNK_RELOAD_COUNT_KEY);
    const prevCount = rawCount ? Number(rawCount) : 0;
    if (Number.isFinite(prevTs) && prevTs > 0 && now - prevTs < STALE_CHUNK_COOLDOWN_MS) {
      return false;
    }
    const nextCount = Number.isFinite(prevTs) && prevTs > 0 && now - prevTs < STALE_CHUNK_COOLDOWN_MS * 4
      ? prevCount + 1
      : 1;
    if (nextCount > STALE_CHUNK_MAX_AUTO_RELOADS) {
      return false;
    }
    storage?.setItem(STALE_CHUNK_RELOAD_KEY, String(now));
    storage?.setItem(STALE_CHUNK_RELOAD_COUNT_KEY, String(nextCount));
  } catch {
    // Private browsing or blocked storage: still attempt a reload once.
  }
  reload();
  return true;
}

/**
 * Registers Vite's `vite:preloadError` listener with a 1-time sessionStorage reload guard (#109, #131).
 * Only calls `event.preventDefault()` when a reload is actually triggered; if on cooldown, lets the
 * real chunk load error propagate instead of resolving `import()` to `undefined`!
 */
export function registerVitePreloadErrorRecovery(
  recover: () => boolean = () => tryRecoverStaleChunkReload(),
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const onPreloadError = (event: Event) => {
    if (recover()) {
      event.preventDefault();
    }
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  return () => window.removeEventListener('vite:preloadError', onPreloadError);
}

const CONTAINER_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '12px',
  width: '100vw',
  height: '100vh',
  padding: '24px',
  boxSizing: 'border-box',
  textAlign: 'center',
  color: 'var(--text, #e6e7eb)',
  background: 'var(--bg, #12141a)',
  fontFamily: '"IBM Plex Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

const TITLE_STYLE: CSSProperties = {
  fontWeight: 600,
  fontSize: '15px',
  letterSpacing: '-0.01em',
};

const MESSAGE_STYLE: CSSProperties = {
  fontSize: '13px',
  opacity: 0.82,
  maxWidth: '480px',
  lineHeight: 1.5,
  wordBreak: 'break-word',
};

const HINT_STYLE: CSSProperties = {
  fontSize: '12px',
  opacity: 0.64,
  maxWidth: '440px',
};

const ACTIONS_STYLE: CSSProperties = {
  display: 'flex',
  gap: '8px',
  marginTop: '4px',
};

const PRIMARY_BUTTON_STYLE: CSSProperties = {
  padding: '6px 14px',
  borderRadius: '6px',
  border: '1px solid rgba(56, 189, 248, 0.5)',
  background: '#0284c7',
  color: '#ffffff',
  fontSize: '12px',
  fontWeight: 500,
  cursor: 'pointer',
};

const SECONDARY_BUTTON_STYLE: CSSProperties = {
  padding: '6px 14px',
  borderRadius: '6px',
  border: '1px solid rgba(255, 255, 255, 0.16)',
  background: 'rgba(255, 255, 255, 0.06)',
  color: 'var(--text, #e6e7eb)',
  fontSize: '12px',
  fontWeight: 500,
  cursor: 'pointer',
};

/**
 * Root React ErrorBoundary for BaroCSS CAD Studio so unexpected UI errors outside
 * the 3D viewport present a clean recovery screen while preserving browser autosave.
 */
export class StudioErrorBoundary extends Component<StudioErrorBoundaryProps, StudioErrorBoundaryState> {
  override state: StudioErrorBoundaryState = INITIAL_STATE;

  static getDerivedStateFromError(cause: unknown): StudioErrorBoundaryState {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    try {
      this.props.onError?.(error, info);
    } catch {
      // Never allow an error callback to escape and unmount the root recovery UI (#474).
    }
    try {
      if (isStaleChunkError(error)) {
        tryRecoverStaleChunkReload();
      }
    } catch {
      // Fall through cleanly to the rendered recovery UI.
    }
  }

  private readonly handleReset = (): void => {
    resetTransientStudioUiState();
    this.props.onReset?.();
    this.setState(INITIAL_STATE);
  };

  private readonly handleReloadPage = (): void => {
    resetTransientStudioUiState();
    try {
      sessionStorage.removeItem(STALE_CHUNK_RELOAD_COUNT_KEY);
      sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY);
    } catch {
      // Ignore storage errors.
    }
    reloadAfterPurge(true);
  };

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div role="alert" data-studio-error-boundary="true" style={CONTAINER_STYLE}>
          <div style={TITLE_STYLE}>
            {isStaleChunkError(this.state.error)
              ? safeBoundaryT('errorBoundary.studio.staleChunkTitle', 'BaroCSS CAD Studio was updated — reload to continue')
              : safeBoundaryT('errorBoundary.studio.title', 'BaroCSS CAD Studio recovered from an unexpected error')}
          </div>
          <div style={MESSAGE_STYLE}>
            {this.state.error.message || safeBoundaryT('errorBoundary.studio.fallbackMessage', 'An unexpected UI error interrupted the workspace.')}
          </div>
          <div style={HINT_STYLE}>
            {safeBoundaryT('errorBoundary.studio.hint', 'Your local autosave recovery snapshot is preserved in browser storage.')}
          </div>
          <div style={ACTIONS_STYLE}>
            <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={this.handleReset}>
              {safeBoundaryT('errorBoundary.studio.retry', 'Retry workspace')}
            </button>
            <button type="button" style={SECONDARY_BUTTON_STYLE} onClick={this.handleReloadPage}>
              {safeBoundaryT('errorBoundary.studio.reload', 'Reload page')}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
