export type DynamicsPlaybackLocale = 'en' | 'ko';

export type DynamicsEventKind = 'contact' | 'torque-limit' | 'joint-limit';

export interface DynamicsPartPose {
  readonly partId: string;
  readonly position: readonly [number, number, number];
  readonly rotationDeg: readonly [number, number, number];
}

export interface DynamicsTorqueSample {
  readonly jointId: string;
  readonly torqueNm: number;
  readonly limitNm: number;
  readonly exceeded: boolean;
}

export interface DynamicsContactInterval {
  readonly id: string;
  readonly partAId: string;
  readonly partBId: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly peakImpulseNs: number;
}

export interface DynamicsFrame {
  readonly timeMs: number;
  readonly poses: readonly DynamicsPartPose[];
  readonly torques: readonly DynamicsTorqueSample[];
}

export interface DynamicsEventMarker {
  readonly id: string;
  readonly kind: DynamicsEventKind;
  readonly timeMs: number;
  readonly targetIds: readonly string[];
  readonly severity: 'info' | 'warning' | 'critical';
  readonly value: number;
  readonly threshold: number;
}

export interface DynamicsPlaybackRun {
  readonly runId: string;
  readonly durationMs: number;
  readonly frames: readonly DynamicsFrame[];
  readonly contacts: readonly DynamicsContactInterval[];
  readonly markers: readonly DynamicsEventMarker[];
}

export interface DynamicsPlaybackState {
  readonly runId: string;
  readonly currentTimeMs: number;
  readonly durationMs: number;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly selectedTargetIds: readonly string[];
  readonly activeMarkerId: string | null;
}

export interface DynamicsSyncedSnapshot {
  readonly timeMs: number;
  readonly progress: number;
  readonly frameIndex: number;
  readonly frame: DynamicsFrame | null;
  readonly activeContacts: readonly DynamicsContactInterval[];
  readonly exceededJointIds: readonly string[];
  readonly activeTorqueSeries: readonly DynamicsTorqueSample[];
  readonly nearbyMarkers: readonly DynamicsEventMarker[];
}

export interface DynamicsPlaybackLabels {
  readonly play: string;
  readonly pause: string;
  readonly contactHighlight: string;
  readonly torqueLimitExceeded: string;
  readonly jointLimitReached: string;
  readonly noFrames: string;
}

export const DYNAMICS_PLAYBACK_LABELS: Record<DynamicsPlaybackLocale, DynamicsPlaybackLabels> = {
  en: {
    play: 'Play dynamics',
    pause: 'Pause dynamics',
    contactHighlight: 'Contact interval active',
    torqueLimitExceeded: 'Joint torque exceeded limit',
    jointLimitReached: 'Joint limit reached',
    noFrames: 'No dynamics frames available',
  },
  ko: {
    play: '동역학 재생',
    pause: '동역학 일시정지',
    contactHighlight: '접촉 구간 활성',
    torqueLimitExceeded: '관절 토크 한계 초과',
    jointLimitReached: '관절 한계 도달',
    noFrames: '표시할 동역학 프레임이 없습니다',
  },
};

const MIN_PLAYBACK_RATE = 0.1;
const MAX_PLAYBACK_RATE = 8;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function getDynamicsPlaybackLabels(locale: DynamicsPlaybackLocale): DynamicsPlaybackLabels {
  return DYNAMICS_PLAYBACK_LABELS[locale];
}

export function createDynamicsPlaybackState(
  run: Pick<DynamicsPlaybackRun, 'runId' | 'durationMs'>,
  playbackRate = 1,
): DynamicsPlaybackState {
  const durationMs = Math.max(0, Number.isFinite(run.durationMs) ? run.durationMs : 0);
  return {
    runId: run.runId,
    currentTimeMs: 0,
    durationMs,
    isPlaying: false,
    playbackRate: clamp(playbackRate, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE),
    selectedTargetIds: [],
    activeMarkerId: null,
  };
}

export function scrubDynamicsTime(
  state: DynamicsPlaybackState,
  targetTimeMs: number,
): DynamicsPlaybackState {
  const nextTime = clamp(targetTimeMs, 0, state.durationMs);
  return {
    ...state,
    currentTimeMs: nextTime,
    activeMarkerId: null,
  };
}

export function toggleDynamicsPlayback(
  state: DynamicsPlaybackState,
  nextPlaying?: boolean,
): DynamicsPlaybackState {
  const shouldPlay = nextPlaying ?? !state.isPlaying;
  const resetAtEnd = shouldPlay && state.durationMs > 0 && state.currentTimeMs >= state.durationMs;
  return {
    ...state,
    currentTimeMs: resetAtEnd ? 0 : state.currentTimeMs,
    isPlaying: shouldPlay && state.durationMs > 0,
  };
}

export function setDynamicsPlaybackRate(
  state: DynamicsPlaybackState,
  rate: number,
): DynamicsPlaybackState {
  return {
    ...state,
    playbackRate: clamp(rate, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE),
  };
}

export function stepDynamicsPlayback(
  state: DynamicsPlaybackState,
  deltaMs: number,
): DynamicsPlaybackState {
  if (!state.isPlaying || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return state;
  }
  const advanced = state.currentTimeMs + deltaMs * state.playbackRate;
  if (advanced >= state.durationMs) {
    return {
      ...state,
      currentTimeMs: state.durationMs,
      isPlaying: false,
    };
  }
  return {
    ...state,
    currentTimeMs: advanced,
  };
}

export function jumpToDynamicsEvent(
  state: DynamicsPlaybackState,
  run: Pick<DynamicsPlaybackRun, 'markers'>,
  markerId: string,
): DynamicsPlaybackState {
  const marker = run.markers.find((item) => item.id === markerId);
  if (!marker) {
    return state;
  }
  return {
    ...state,
    currentTimeMs: clamp(marker.timeMs, 0, state.durationMs),
    isPlaying: false,
    selectedTargetIds: [...marker.targetIds],
    activeMarkerId: marker.id,
  };
}

export function getSyncedDynamicsSnapshot(
  run: DynamicsPlaybackRun,
  currentTimeMs: number,
  markerWindowMs = 50,
): DynamicsSyncedSnapshot {
  const clampedDuration = Math.max(0, Number.isFinite(run.durationMs) ? run.durationMs : 0);
  const timeMs = clamp(currentTimeMs, 0, clampedDuration);
  const progress = clampedDuration > 0 ? timeMs / clampedDuration : 0;

  let frameIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < run.frames.length; index += 1) {
    const distance = Math.abs(run.frames[index].timeMs - timeMs);
    if (distance < bestDistance) {
      bestDistance = distance;
      frameIndex = index;
    }
  }

  const frame = frameIndex >= 0 ? run.frames[frameIndex] : null;
  const activeTorqueSeries = frame ? frame.torques : [];
  const exceededJointIds = activeTorqueSeries
    .filter((sample) => sample.exceeded || Math.abs(sample.torqueNm) > Math.abs(sample.limitNm))
    .map((sample) => sample.jointId);

  const activeContacts = run.contacts.filter(
    (interval) => timeMs >= interval.startMs && timeMs <= interval.endMs,
  );

  const safeWindow = Math.max(0, Number.isFinite(markerWindowMs) ? markerWindowMs : 0);
  const nearbyMarkers = run.markers.filter(
    (marker) => Math.abs(marker.timeMs - timeMs) <= safeWindow,
  );

  return {
    timeMs,
    progress,
    frameIndex,
    frame,
    activeContacts,
    exceededJointIds,
    activeTorqueSeries,
    nearbyMarkers,
  };
}

export function buildTorqueChartSeries(
  run: Pick<DynamicsPlaybackRun, 'frames'>,
  jointId: string,
): readonly { readonly timeMs: number; readonly torqueNm: number; readonly limitNm: number; readonly exceeded: boolean }[] {
  const series: { timeMs: number; torqueNm: number; limitNm: number; exceeded: boolean }[] = [];
  for (const frame of run.frames) {
    const sample = frame.torques.find((item) => item.jointId === jointId);
    if (!sample) continue;
    series.push({
      timeMs: frame.timeMs,
      torqueNm: sample.torqueNm,
      limitNm: sample.limitNm,
      exceeded: sample.exceeded || Math.abs(sample.torqueNm) > Math.abs(sample.limitNm),
    });
  }
  return series;
}
