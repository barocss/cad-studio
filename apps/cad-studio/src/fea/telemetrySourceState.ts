export type TelemetrySourceKind = 'demo' | 'live';

export type TelemetryBadgeKey =
  | 'simulate.telemetry.badgeLive'
  | 'simulate.telemetry.badgeDemo';

export type TelemetryNoticeKey = 'simulate.telemetry.demoNotice';

export interface TelemetryConnectionInput {
  readonly endpointUrl?: string | null;
  readonly connected: boolean;
}

export interface TelemetryDisplayState {
  readonly mode: TelemetrySourceKind;
  readonly badgeKey: TelemetryBadgeKey;
  /** Whether real health verdicts (e.g., Healthy / Health Score) should be shown as live facts. */
  readonly showLiveHealthVerdict: boolean;
  readonly noticeKey: TelemetryNoticeKey | null;
}

/**
 * Prevents placeholder digital-twin telemetry values from presenting as live measured readings
 * when no external data source is connected. Returns typed i18n keys for UI badges and notices.
 */
export function resolveTelemetryDisplayState(input: TelemetryConnectionInput): TelemetryDisplayState {
  const endpoint = input.endpointUrl?.trim() ?? '';
  const isLive = input.connected && endpoint.length > 0;
  if (isLive) {
    return {
      mode: 'live',
      badgeKey: 'simulate.telemetry.badgeLive',
      showLiveHealthVerdict: true,
      noticeKey: null,
    };
  }
  return {
    mode: 'demo',
    badgeKey: 'simulate.telemetry.badgeDemo',
    showLiveHealthVerdict: false,
    noticeKey: 'simulate.telemetry.demoNotice',
  };
}
