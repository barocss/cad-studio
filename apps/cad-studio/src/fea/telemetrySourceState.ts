export type TelemetrySourceKind = 'demo' | 'live';

export interface TelemetryConnectionInput {
  readonly endpointUrl?: string | null;
  readonly connected: boolean;
}

export interface TelemetryDisplayState {
  readonly mode: TelemetrySourceKind;
  readonly badgeLabel: string;
  /** Whether real health verdicts (e.g., "Healthy" / Health Score) should be shown as live facts. */
  readonly showLiveHealthVerdict: boolean;
  readonly notice: string | null;
}

/**
 * Prevents placeholder digital-twin telemetry values from presenting as live measured readings
 * when no external data source is connected.
 */
export function resolveTelemetryDisplayState(input: TelemetryConnectionInput): TelemetryDisplayState {
  const endpoint = input.endpointUrl?.trim() ?? '';
  const isLive = input.connected && endpoint.length > 0;
  if (isLive) {
    return {
      mode: 'live',
      badgeLabel: 'Live',
      showLiveHealthVerdict: true,
      notice: null,
    };
  }
  return {
    mode: 'demo',
    badgeLabel: 'Demo Data',
    showLiveHealthVerdict: false,
    notice: 'No telemetry source connected. Showing sample demo values rather than live measurements.',
  };
}
