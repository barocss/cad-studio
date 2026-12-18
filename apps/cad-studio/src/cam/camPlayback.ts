export const CAM_PLAYBACK_SPEEDS = Object.freeze([0.5, 1, 2, 4] as const);
export type CamPlaybackSpeed = (typeof CAM_PLAYBACK_SPEEDS)[number];

export interface CamPlaybackState {
  readonly totalMoves: number;
  readonly currentIndex: number;
  readonly playing: boolean;
  readonly speed: CamPlaybackSpeed;
  readonly loop: boolean;
}

export interface CamPlaybackSnapshot {
  readonly currentIndex: number;
  readonly totalMoves: number;
  readonly progressRatio: number;
  readonly playing: boolean;
  readonly atStart: boolean;
  readonly atEnd: boolean;
}

/**
 * Scales moves consumed per animation frame so large toolpaths (5,000+ moves)
 * play smoothly without frame hitching.
 */
export function computeMovesPerTick(
  totalMoves: number,
  speed: CamPlaybackSpeed,
  baseMovesPerSec = 60,
  dtMs = 16.67,
): number {
  const safeTotal = Math.max(0, Math.floor(totalMoves));
  const autoScale = safeTotal >= 5000 ? Math.ceil(safeTotal / 600) : 1;
  const raw = ((baseMovesPerSec * autoScale) * speed * Math.max(0, dtMs)) / 1000;
  return Math.max(1, Math.round(raw));
}

export function createCamPlaybackSnapshot(state: CamPlaybackState): CamPlaybackSnapshot {
  const total = Math.max(0, Math.floor(state.totalMoves));
  const clamped = total === 0 ? 0 : Math.max(0, Math.min(total, Math.floor(state.currentIndex)));
  return {
    currentIndex: clamped,
    totalMoves: total,
    progressRatio: total === 0 ? 0 : clamped / total,
    playing: state.playing && total > 0,
    atStart: clamped === 0,
    atEnd: total === 0 || clamped >= total,
  };
}

/** Advances playback by one tick; stops or loops when reaching the final move. */
export function tickCamPlayback(state: CamPlaybackState, dtMs = 16.67): CamPlaybackState {
  const total = Math.max(0, Math.floor(state.totalMoves));
  if (!state.playing || total === 0) return state;
  const step = computeMovesPerTick(total, state.speed, 60, dtMs);
  const next = state.currentIndex + step;
  if (next >= total) {
    return state.loop
      ? { ...state, currentIndex: 0, playing: true }
      : { ...state, currentIndex: total, playing: false };
  }
  return { ...state, currentIndex: next };
}

export function stepCamPlayback(state: CamPlaybackState, delta: number): CamPlaybackState {
  const total = Math.max(0, Math.floor(state.totalMoves));
  const next = Math.max(0, Math.min(total, Math.floor(state.currentIndex + delta)));
  return { ...state, currentIndex: next, playing: false };
}

export function jumpCamPlayback(state: CamPlaybackState, target: 'start' | 'end'): CamPlaybackState {
  const total = Math.max(0, Math.floor(state.totalMoves));
  return {
    ...state,
    currentIndex: target === 'start' ? 0 : total,
    playing: false,
  };
}
