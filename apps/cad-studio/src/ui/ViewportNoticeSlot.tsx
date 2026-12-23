import type { ReactNode } from 'react';

export interface ViewportNoticeSlotProps {
  /** Top-priority viewport banner (e.g. `PluginReadOnlyBanner`). */
  readonly banner?: ReactNode;
  /** Optional viewport-level `FeatureFailureNotice` card. */
  readonly failureNotice?: ReactNode;
  /** Notice / recovery stack (e.g. `StudioNoticeStack`). */
  readonly children?: ReactNode;
}

/**
 * Unified top-center viewport notice stack container (#1010).
 * Coordinates `PluginReadOnlyBanner`, `FeatureFailureNotice`, and `StudioNoticeStack`
 * inside a single vertical flex column (`pointer-events: none` wrapper with interactive children)
 * so multiple simultaneous notices never overlap each other or block 3D viewport orbits.
 */
export function ViewportNoticeSlot({
  banner,
  failureNotice,
  children,
}: ViewportNoticeSlotProps) {
  return (
    <div
      className="viewport-notice-slot"
      data-testid="viewport-notice-slot"
      data-viewport-notice-slot="true"
    >
      {banner}
      {failureNotice}
      {children}
    </div>
  );
}
