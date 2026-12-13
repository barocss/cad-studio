import { Component, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';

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
const STALE_CHUNK_COOLDOWN_MS = 30_000;
const STALE_CHUNK_ERROR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed|ChunkLoadError|Unable to preload CSS/i;

/** Returns true when an error indicates a stale hashed Vite/ESM chunk after a live redeploy (#109). */
export function isStaleChunkError(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : String(cause ?? '');
  return STALE_CHUNK_ERROR_RE.test(message);
}

/**
 * Triggers a single safe page reload (guarded by sessionStorage cooldown so it never loops)
 * when a stale hashed asset fails to load after a live redeploy (#109).
 */
export function tryRecoverStaleChunkReload(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  reload: (() => void) | null = typeof window !== 'undefined' && typeof window.location?.reload === 'function' ? () => window.location.reload() : null,
  now = Date.now(),
): boolean {
  if (!reload) return false;
  try {
    const raw = storage?.getItem(STALE_CHUNK_RELOAD_KEY);
    const prevTs = raw ? Number(raw) : 0;
    if (Number.isFinite(prevTs) && prevTs > 0 && now - prevTs < STALE_CHUNK_COOLDOWN_MS) {
      return false;
    }
    storage?.setItem(STALE_CHUNK_RELOAD_KEY, String(now));
  } catch {
    // Private browsing or blocked storage: still attempt a reload once.
  }
  reload();
  return true;
}

/** Registers Vite's `vite:preloadError` listener with a 1-time sessionStorage reload guard (#109). */
export function registerVitePreloadErrorRecovery(): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const onPreloadError = (event: Event) => {
    event.preventDefault();
    tryRecoverStaleChunkReload();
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
    this.props.onError?.(error, info);
    if (isStaleChunkError(error)) {
      tryRecoverStaleChunkReload();
    }
  }

  private readonly handleReset = (): void => {
    this.props.onReset?.();
    this.setState(INITIAL_STATE);
  };

  private readonly handleReloadPage = (): void => {
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div role="alert" data-studio-error-boundary="true" style={CONTAINER_STYLE}>
          <div style={TITLE_STYLE}>
            {isStaleChunkError(this.state.error)
              ? 'BaroCSS CAD Studio was updated — reload to continue'
              : 'BaroCSS CAD Studio recovered from an unexpected error'}
          </div>
          <div style={MESSAGE_STYLE}>
            {this.state.error.message || 'An unexpected UI error interrupted the workspace.'}
          </div>
          <div style={HINT_STYLE}>
            Your local autosave recovery snapshot is preserved in browser storage.
          </div>
          <div style={ACTIONS_STYLE}>
            <button type="button" style={PRIMARY_BUTTON_STYLE} onClick={this.handleReset}>
              Retry workspace
            </button>
            <button type="button" style={SECONDARY_BUTTON_STYLE} onClick={this.handleReloadPage}>
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
