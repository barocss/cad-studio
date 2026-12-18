export type TelemetryLocale = 'en' | 'ko';

export type TelemetrySourceFormat = 'csv' | 'json';

export type TelemetryConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'stalled'
  | 'error';

export interface TelemetrySample {
  readonly timeMs: number;
  readonly channel: string;
  readonly value: number;
  readonly unit: string;
}

export interface TelemetryChannelBinding {
  readonly channel: string;
  readonly faceId: string;
  readonly expectedUnit: string;
  readonly minThreshold?: number;
  readonly maxThreshold?: number;
}

export interface TelemetryIngestIssue {
  readonly row: number;
  readonly code: 'invalid-timestamp' | 'invalid-value' | 'missing-channel' | 'empty-row';
  readonly message: string;
}

export interface TelemetryIngestResult {
  readonly format: TelemetrySourceFormat;
  readonly origin: 'file';
  readonly samples: readonly TelemetrySample[];
  readonly channels: readonly string[];
  readonly durationMs: number;
  readonly issues: readonly TelemetryIngestIssue[];
}

export interface TelemetryBindingValidation {
  readonly matchedBindings: readonly TelemetryChannelBinding[];
  readonly missingChannels: readonly string[];
  readonly unitMismatches: readonly {
    readonly channel: string;
    readonly expectedUnit: string;
    readonly actualUnit: string;
  }[];
  readonly valid: boolean;
}

export interface TelemetryAnomaly {
  readonly timeMs: number;
  readonly channel: string;
  readonly faceId: string;
  readonly value: number;
  readonly bound: 'min' | 'max';
  readonly threshold: number;
}

export interface TelemetryStreamState {
  readonly status: TelemetryConnectionStatus;
  readonly source: 'demo' | 'file' | 'stream';
  readonly lastMessageAtMs: number | null;
  readonly reconnectAttempts: number;
  readonly errorMessage: string | null;
}

export type TelemetryStreamAction =
  | { readonly type: 'connect' }
  | { readonly type: 'connected'; readonly nowMs: number }
  | { readonly type: 'frame'; readonly nowMs: number }
  | { readonly type: 'stall' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'disconnect' }
  | { readonly type: 'load-file'; readonly nowMs: number };

export const TELEMETRY_STATUS_LABELS: Record<
  TelemetryLocale,
  Record<TelemetryConnectionStatus, string>
> = {
  en: {
    disconnected: 'Disconnected',
    connecting: 'Connecting to stream',
    connected: 'Live stream connected',
    stalled: 'Stream stalled',
    error: 'Stream error',
  },
  ko: {
    disconnected: '연결 해제됨',
    connecting: '스트림 연결 중',
    connected: '실시간 스트림 연결됨',
    stalled: '스트림 수신 지연',
    error: '스트림 오류',
  },
};

export function getTelemetryStatusLabel(
  locale: TelemetryLocale,
  status: TelemetryConnectionStatus,
): string {
  return TELEMETRY_STATUS_LABELS[locale][status];
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) return numeric;
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) return parsedDate;
  }
  return null;
}

function normalizeSamples(rawSamples: readonly TelemetrySample[]): {
  samples: TelemetrySample[];
  channels: string[];
  durationMs: number;
} {
  if (rawSamples.length === 0) {
    return { samples: [], channels: [], durationMs: 0 };
  }

  let minTime = Number.POSITIVE_INFINITY;
  let maxTime = Number.NEGATIVE_INFINITY;
  for (const sample of rawSamples) {
    if (sample.timeMs < minTime) minTime = sample.timeMs;
    if (sample.timeMs > maxTime) maxTime = sample.timeMs;
  }

  const normalized = rawSamples
    .map((sample) => ({
      timeMs: sample.timeMs - minTime,
      channel: sample.channel,
      value: sample.value,
      unit: sample.unit,
    }))
    .sort((a, b) => (a.timeMs === b.timeMs ? a.channel.localeCompare(b.channel) : a.timeMs - b.timeMs));

  const channels = Array.from(new Set(normalized.map((sample) => sample.channel))).sort();
  return {
    samples: normalized,
    channels,
    durationMs: Math.max(0, maxTime - minTime),
  };
}

export function parseTelemetryCsv(csvText: string): TelemetryIngestResult {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  const rawSamples: TelemetrySample[] = [];
  const issues: TelemetryIngestIssue[] = [];

  if (lines.length === 0 || !lines[0].trim()) {
    return {
      format: 'csv',
      origin: 'file',
      samples: [],
      channels: [],
      durationMs: 0,
      issues: [{ row: 1, code: 'empty-row', message: 'CSV header row is missing' }],
    };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const timeIdx = headers.findIndex((h) => h === 'time' || h === 'timestamp' || h === 'timems');
  const channelIdx = headers.findIndex((h) => h === 'channel' || h === 'sensor');
  const valueIdx = headers.findIndex((h) => h === 'value');
  const unitIdx = headers.findIndex((h) => h === 'unit');

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim());
    const rowNumber = i + 1;

    const timeMs = timeIdx >= 0 ? parseTimestampMs(cols[timeIdx]) : null;
    if (timeMs === null) {
      issues.push({
        row: rowNumber,
        code: 'invalid-timestamp',
        message: `Row ${rowNumber}: invalid timestamp`,
      });
      continue;
    }

    const channel = channelIdx >= 0 ? cols[channelIdx] : '';
    if (!channel) {
      issues.push({
        row: rowNumber,
        code: 'missing-channel',
        message: `Row ${rowNumber}: channel name is missing`,
      });
      continue;
    }

    const numericValue = valueIdx >= 0 ? Number(cols[valueIdx]) : Number.NaN;
    if (!Number.isFinite(numericValue)) {
      issues.push({
        row: rowNumber,
        code: 'invalid-value',
        message: `Row ${rowNumber}: numeric value is invalid`,
      });
      continue;
    }

    const unit = unitIdx >= 0 && cols[unitIdx] ? cols[unitIdx] : '';
    rawSamples.push({ timeMs, channel, value: numericValue, unit });
  }

  const normalized = normalizeSamples(rawSamples);
  return {
    format: 'csv',
    origin: 'file',
    samples: normalized.samples,
    channels: normalized.channels,
    durationMs: normalized.durationMs,
    issues,
  };
}

export function parseTelemetryJson(jsonText: string): TelemetryIngestResult {
  const issues: TelemetryIngestIssue[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      format: 'json',
      origin: 'file',
      samples: [],
      channels: [],
      durationMs: 0,
      issues: [{ row: 1, code: 'invalid-value', message: 'Invalid JSON payload' }],
    };
  }

  const entries: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { samples?: unknown }).samples)
      ? ((parsed as { samples: unknown[] }).samples)
      : [];

  const rawSamples: TelemetrySample[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const row = entries[i];
    const rowNumber = i + 1;
    if (typeof row !== 'object' || row === null) {
      issues.push({
        row: rowNumber,
        code: 'invalid-value',
        message: `Entry ${rowNumber}: expected object`,
      });
      continue;
    }
    const record = row as Record<string, unknown>;
    const timeMs = parseTimestampMs(record.timeMs ?? record.timestamp ?? record.time);
    if (timeMs === null) {
      issues.push({
        row: rowNumber,
        code: 'invalid-timestamp',
        message: `Entry ${rowNumber}: invalid timestamp`,
      });
      continue;
    }
    const channel = typeof record.channel === 'string' ? record.channel.trim() : '';
    if (!channel) {
      issues.push({
        row: rowNumber,
        code: 'missing-channel',
        message: `Entry ${rowNumber}: channel name is missing`,
      });
      continue;
    }
    const value = typeof record.value === 'number' ? record.value : Number(record.value);
    if (!Number.isFinite(value)) {
      issues.push({
        row: rowNumber,
        code: 'invalid-value',
        message: `Entry ${rowNumber}: numeric value is invalid`,
      });
      continue;
    }
    const unit = typeof record.unit === 'string' ? record.unit.trim() : '';
    rawSamples.push({ timeMs, channel, value, unit });
  }

  const normalized = normalizeSamples(rawSamples);
  return {
    format: 'json',
    origin: 'file',
    samples: normalized.samples,
    channels: normalized.channels,
    durationMs: normalized.durationMs,
    issues,
  };
}

export function bindTelemetryChannels(
  ingest: Pick<TelemetryIngestResult, 'samples' | 'channels'>,
  bindings: readonly TelemetryChannelBinding[],
): TelemetryBindingValidation {
  const channelUnits = new Map<string, string>();
  for (const sample of ingest.samples) {
    if (!channelUnits.has(sample.channel) && sample.unit) {
      channelUnits.set(sample.channel, sample.unit);
    }
  }

  const available = new Set(ingest.channels);
  const matchedBindings: TelemetryChannelBinding[] = [];
  const missingChannels: string[] = [];
  const unitMismatches: { channel: string; expectedUnit: string; actualUnit: string }[] = [];

  for (const binding of bindings) {
    if (!available.has(binding.channel)) {
      missingChannels.push(binding.channel);
      continue;
    }
    const actualUnit = channelUnits.get(binding.channel) ?? '';
    if (
      binding.expectedUnit &&
      actualUnit &&
      binding.expectedUnit.toLowerCase() !== actualUnit.toLowerCase()
    ) {
      unitMismatches.push({
        channel: binding.channel,
        expectedUnit: binding.expectedUnit,
        actualUnit,
      });
      continue;
    }
    matchedBindings.push(binding);
  }

  return {
    matchedBindings,
    missingChannels,
    unitMismatches,
    valid: missingChannels.length === 0 && unitMismatches.length === 0,
  };
}

export function sampleTelemetryAtTime(
  samples: readonly TelemetrySample[],
  timeMs: number,
): ReadonlyMap<string, TelemetrySample> {
  const safeTime = Number.isFinite(timeMs) ? timeMs : 0;
  const result = new Map<string, TelemetrySample>();
  for (const sample of samples) {
    const existing = result.get(sample.channel);
    if (!existing || Math.abs(sample.timeMs - safeTime) < Math.abs(existing.timeMs - safeTime)) {
      result.set(sample.channel, sample);
    }
  }
  return result;
}

export function detectTelemetryAnomalies(
  samples: readonly TelemetrySample[],
  bindings: readonly TelemetryChannelBinding[],
): readonly TelemetryAnomaly[] {
  const bindingByChannel = new Map(bindings.map((binding) => [binding.channel, binding]));
  const anomalies: TelemetryAnomaly[] = [];

  for (const sample of samples) {
    const binding = bindingByChannel.get(sample.channel);
    if (!binding) continue;
    if (typeof binding.minThreshold === 'number' && sample.value < binding.minThreshold) {
      anomalies.push({
        timeMs: sample.timeMs,
        channel: sample.channel,
        faceId: binding.faceId,
        value: sample.value,
        bound: 'min',
        threshold: binding.minThreshold,
      });
    } else if (typeof binding.maxThreshold === 'number' && sample.value > binding.maxThreshold) {
      anomalies.push({
        timeMs: sample.timeMs,
        channel: sample.channel,
        faceId: binding.faceId,
        value: sample.value,
        bound: 'max',
        threshold: binding.maxThreshold,
      });
    }
  }

  return anomalies;
}

export function reduceTelemetryStreamState(
  state: TelemetryStreamState,
  action: TelemetryStreamAction,
): TelemetryStreamState {
  switch (action.type) {
    case 'connect':
      return {
        ...state,
        status: 'connecting',
        source: 'stream',
        reconnectAttempts: state.reconnectAttempts + 1,
        errorMessage: null,
      };
    case 'connected':
      return {
        status: 'connected',
        source: 'stream',
        lastMessageAtMs: action.nowMs,
        reconnectAttempts: 0,
        errorMessage: null,
      };
    case 'frame':
      return {
        ...state,
        status: 'connected',
        lastMessageAtMs: action.nowMs,
        errorMessage: null,
      };
    case 'stall':
      return {
        ...state,
        status: 'stalled',
      };
    case 'error':
      return {
        ...state,
        status: 'error',
        errorMessage: action.message,
      };
    case 'disconnect':
      return {
        ...state,
        status: 'disconnected',
        errorMessage: null,
      };
    case 'load-file':
      return {
        status: 'connected',
        source: 'file',
        lastMessageAtMs: action.nowMs,
        reconnectAttempts: 0,
        errorMessage: null,
      };
  }
}
