import { Component, type ErrorInfo, type ReactNode } from 'react';
import { loadStudioLocale, t as translateStudioKey, type StudioMessageKey } from '../i18n/studioI18n';

function safeViewportBoundaryT(key: StudioMessageKey, fallback: string): string {
  try {
    return translateStudioKey(loadStudioLocale(), key);
  } catch {
    return fallback;
  }
}

export interface ViewportErrorBoundaryProps {
  children: ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
}

interface ViewportErrorBoundaryState {
  error: Error | null;
}

/**
 * Isolates unexpected 3D viewport runtime failures so the Studio shell,
 * document state, and recovery controls stay mounted and interactive.
 */
export class ViewportErrorBoundary extends Component<ViewportErrorBoundaryProps, ViewportErrorBoundaryState> {
  override state: ViewportErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ViewportErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console -- error boundary diagnostic log
    console.error('Viewport render error caught by ViewportErrorBoundary:', error, info);
    this.props.onError?.(error, info);
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div
          className="viewport-fallback"
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            width: '100%',
            height: '100%',
            padding: '24px',
            textAlign: 'center',
            color: 'var(--foreground, var(--text, #e6e7eb))',
            background: 'var(--studio-canvas, var(--bg, #181a1e))',
          }}
        >
          <div style={{ fontWeight: 600, fontSize: '13px' }}>
            {safeViewportBoundaryT('errorBoundary.viewport.title', '3D viewport recovered from a rendering error')}
          </div>
          <div style={{ fontSize: '12px', opacity: 0.75, maxWidth: '420px' }}>
            {this.state.error.message || safeViewportBoundaryT('errorBoundary.viewport.fallbackMessage', 'An unexpected viewport error occurred.')}
          </div>
          <button
            type="button"
            className="btn"
            aria-label={safeViewportBoundaryT('errorBoundary.viewport.reloadAria', 'Reload 3D viewport')}
            onClick={this.handleReset}
          >
            {safeViewportBoundaryT('errorBoundary.viewport.reload', 'Reload viewport')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
