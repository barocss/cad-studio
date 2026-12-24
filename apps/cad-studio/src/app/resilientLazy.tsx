import { Component, lazy, type ComponentType, type ErrorInfo, type LazyExoticComponent, type ReactNode } from 'react';
import { isStaleChunkReloadInFlight } from '../StudioErrorBoundary';

/**
 * Resilient `React.lazy` helper for named exports (#439):
 * - Validates that the dynamically imported module and requested export actually exist
 *   (preventing Vite preload error resolution to `undefined` from crashing with
 *   `Cannot read properties of undefined (reading 'default')`).
 * - Retries once on transient chunk fetch failure before throwing a real `ChunkLoadError`.
 */
export function lazyNamed<
  TKey extends string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  TModule extends { [K in TKey]: ComponentType<any> },
>(
  loader: () => Promise<TModule | undefined>,
  exportName: TKey,
): LazyExoticComponent<TModule[TKey]> {
  const loadOnce = async (): Promise<{ default: TModule[TKey] }> => {
    const mod = await loader();
    const resolved = mod && typeof mod === 'object' ? mod[exportName] : undefined;
    if (typeof resolved !== 'function' && (typeof resolved !== 'object' || resolved === null)) {
      if (isStaleChunkReloadInFlight()) {
        // Stay cleanly suspended while the stale-chunk reload completes (<=150ms) so React
        // never flashes a TypeError crash banner mid-navigation (#1433).
        return new Promise<never>(() => {});
      }
      throw new Error(`ChunkLoadError: lazy module export "${String(exportName)}" was unavailable.`);
    }
    return { default: resolved };
  };
  return lazy(async () => {
    try {
      return await loadOnce();
    } catch {
      if (isStaleChunkReloadInFlight()) {
        return new Promise<never>(() => {});
      }
      await new Promise<void>(resolve => { setTimeout(resolve, 60); });
      return loadOnce();
    }
  });
}

interface SilentLazyBoundaryProps {
  readonly children: ReactNode;
  readonly fallback?: ReactNode;
  readonly onError?: (error: Error, info: ErrorInfo) => void;
}

interface SilentLazyBoundaryState {
  readonly failed: boolean;
}

/**
 * Local ErrorBoundary isolating secondary lazy sub-panels (e.g. COTS override controls,
 * pinned measurement readouts) so a transient chunk hiccup during edge/face selection
 * degrades gracefully instead of unmounting the root Studio workspace (#439).
 */
export class SilentLazyBoundary extends Component<SilentLazyBoundaryProps, SilentLazyBoundaryState> {
  override state: SilentLazyBoundaryState = { failed: false };

  static getDerivedStateFromError(): SilentLazyBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  override render(): ReactNode {
    if (this.state.failed) return this.props.fallback ?? null;
    return this.props.children;
  }
}
