export type BreakpointToken = 'wide' | 'desktop' | 'tablet' | 'compact';

export const RESPONSIVE_BREAKPOINTS_PX: Readonly<Record<BreakpointToken, number>> = {
  wide: 1440,
  desktop: 1280,
  tablet: 1024,
  compact: 768,
};

export type NoticeSeverity = 'info' | 'success' | 'warning' | 'error';

export type NoticeChannel = 'transient' | 'persistent';

export type NoticeTargetSlot = 'StudioNoticeStack' | 'ViewportStatusBar';

export interface StudioNoticeItem {
  readonly id: string;
  readonly severity: NoticeSeverity;
  readonly message: string;
  readonly channel: NoticeChannel;
  readonly createdAt: number;
  readonly autoDismissMs: number | null;
}

export interface RoutedNotice extends StudioNoticeItem {
  readonly slot: NoticeTargetSlot;
}

const DEFAULT_AUTO_DISMISS_MS: Readonly<Record<NoticeSeverity, number>> = {
  info: 4000,
  success: 3500,
  warning: 6000,
  error: 8000,
};

const CHANNEL_SLOT_MAP: Readonly<Record<NoticeChannel, NoticeTargetSlot>> = {
  transient: 'StudioNoticeStack',
  persistent: 'ViewportStatusBar',
};

const LEGACY_BREAKPOINT_REDIRECTS: Readonly<Record<number, BreakpointToken>> = {
  1279: 'desktop',
  1260: 'desktop',
  1240: 'desktop',
  1180: 'tablet',
};

export function resolveBreakpointToken(viewportWidthPx: number): BreakpointToken {
  if (!Number.isFinite(viewportWidthPx) || viewportWidthPx <= RESPONSIVE_BREAKPOINTS_PX.compact) {
    return 'compact';
  }
  if (viewportWidthPx <= RESPONSIVE_BREAKPOINTS_PX.tablet) {
    return 'tablet';
  }
  if (viewportWidthPx <= RESPONSIVE_BREAKPOINTS_PX.desktop) {
    return 'desktop';
  }
  return 'wide';
}

export function normalizeLegacyBreakpoint(rawPx: number): number {
  const redirect = LEGACY_BREAKPOINT_REDIRECTS[rawPx];
  if (redirect) {
    return RESPONSIVE_BREAKPOINTS_PX[redirect];
  }
  return RESPONSIVE_BREAKPOINTS_PX[resolveBreakpointToken(rawPx)];
}

export function buildMediaQuery(token: BreakpointToken): string {
  return `(max-width: ${RESPONSIVE_BREAKPOINTS_PX[token]}px)`;
}

export function routeStudioNotice(
  input: Omit<StudioNoticeItem, 'autoDismissMs'> & { readonly autoDismissMs?: number | null },
): RoutedNotice {
  const autoDismissMs =
    input.channel === 'persistent'
      ? null
      : (input.autoDismissMs ?? DEFAULT_AUTO_DISMISS_MS[input.severity]);

  return {
    id: input.id,
    severity: input.severity,
    message: input.message,
    channel: input.channel,
    createdAt: input.createdAt,
    autoDismissMs,
    slot: CHANNEL_SLOT_MAP[input.channel],
  };
}

export function partitionNoticesBySlot(
  notices: readonly RoutedNotice[],
): {
  readonly transientStack: readonly RoutedNotice[];
  readonly statusBar: readonly RoutedNotice[];
} {
  const transientStack: RoutedNotice[] = [];
  const statusBar: RoutedNotice[] = [];

  for (const notice of notices) {
    if (notice.slot === 'StudioNoticeStack') {
      transientStack.push(notice);
    } else {
      statusBar.push(notice);
    }
  }

  return { transientStack, statusBar };
}
