import {
  addAnimationTrack,
  createAnimationTimeline,
  evaluateTimelineAt,
  type AnimationKeyframe,
  type AnimationTimeline,
  type AnimationTrack,
  type EasingKind,
  type TrackKind,
} from '@barocss/cad-model/assembly/animationTimeline';
import type { RenderCamera, StudioDoc } from '@barocss/cad-model/doc';

export type {
  AnimationKeyframe,
  AnimationTimeline,
  AnimationTrack,
  EasingKind,
  TrackKind,
};

export const ASSEMBLY_TIMELINE_TRACK_KINDS: readonly TrackKind[] = Object.freeze([
  'explode',
  'mate',
  'camera',
  'section',
]);

export const ASSEMBLY_TIMELINE_EASINGS: readonly EasingKind[] = Object.freeze([
  'linear',
  'ease-in',
  'ease-out',
  'ease-in-out',
]);

export const ASSEMBLY_TIMELINE_MIN_DURATION_S = 0.1;
export const ASSEMBLY_TIMELINE_MAX_DURATION_S = 600;
export const DEFAULT_ASSEMBLY_TIMELINE_DURATION_S = 6;
export const DEFAULT_ASSEMBLY_TIMELINE_FPS = 30;
export const CAMERA_AZIMUTH_TARGET = 'orbit:azimuth';
export const CAMERA_ELEVATION_TARGET = 'orbit:elevation';
export const CAMERA_ZOOM_TARGET = 'orbit:zoom';

const KEYFRAME_TIME_EPS = 1e-3;
const DEFAULT_CAMERA_ELEVATION_DEG = 25;
const DEFAULT_CAMERA_ZOOM = 1;

export interface AssemblyCameraPose {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly zoom: number;
}

export interface AssemblyTimelineSample {
  readonly timeS: number;
  readonly durationS: number;
  readonly frameIndex: number;
  readonly explodeFactor: number;
  readonly hasExplodeTrack: boolean;
  readonly mateValues: Readonly<Record<string, number>>;
  readonly cameraPose: AssemblyCameraPose | null;
  readonly sectionOffset: number | null;
  readonly rawValues: Readonly<Record<string, number>>;
}

export interface SerializedAssemblyTimeline {
  readonly version: 1;
  readonly id: string;
  readonly durationS: number;
  readonly fps: number;
  readonly tracks: readonly AnimationTrack[];
}

export type StudioDocWithAssemblyTimeline = StudioDoc & {
  assemblyTimeline?: SerializedAssemblyTimeline;
};

function round4(n: number): number {
  const r = Math.round(n * 10000) / 10000;
  return r === 0 ? 0 : r;
}

function sanitizeDuration(durationS: number): number {
  if (!Number.isFinite(durationS)) return DEFAULT_ASSEMBLY_TIMELINE_DURATION_S;
  return Math.max(
    ASSEMBLY_TIMELINE_MIN_DURATION_S,
    Math.min(ASSEMBLY_TIMELINE_MAX_DURATION_S, round4(durationS)),
  );
}

function sanitizeFps(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return DEFAULT_ASSEMBLY_TIMELINE_FPS;
  return Math.max(1, Math.min(120, Math.round(fps)));
}

function isTrackKind(value: unknown): value is TrackKind {
  return value === 'explode' || value === 'mate' || value === 'camera' || value === 'section';
}

function isEasingKind(value: unknown): value is EasingKind {
  return value === 'linear' || value === 'ease-in' || value === 'ease-out' || value === 'ease-in-out';
}

/**
 * Clamp any timeline scrub or playback time into `[0, durationS]`.
 * Non-finite inputs clamp safely to `0`.
 */
export function clampTimelineTime(timeS: number, durationS: number): number {
  const safeDuration = sanitizeDuration(durationS);
  if (!Number.isFinite(timeS)) return 0;
  return round4(Math.max(0, Math.min(safeDuration, timeS)));
}

/**
 * Clamp an explode track factor into the unit interval `[0, 1]`.
 * Non-finite inputs clamp safely to `0`.
 */
export function clampExplodeFactor(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return round4(Math.max(0, Math.min(1, value)));
}

export function defaultTargetIdForTrackKind(kind: TrackKind): string {
  switch (kind) {
    case 'explode':
      return 'assembly';
    case 'mate':
      return 'mate-1';
    case 'camera':
      return CAMERA_AZIMUTH_TARGET;
    case 'section':
      return 'z-plane';
  }
}

export function makeAssemblyTrackId(kind: TrackKind, targetId?: string): string {
  const cleanTarget = targetId?.trim() || defaultTargetIdForTrackKind(kind);
  return `${kind}:${cleanTarget}`;
}

export function createDefaultAssemblyTimeline(
  durationS = DEFAULT_ASSEMBLY_TIMELINE_DURATION_S,
  fps = DEFAULT_ASSEMBLY_TIMELINE_FPS,
  id = 'assembly-timeline',
): AnimationTimeline {
  const cleanId = id.trim() || 'assembly-timeline';
  return createAnimationTimeline(cleanId, sanitizeDuration(durationS), sanitizeFps(fps));
}

function rebuildTimeline(
  id: string,
  durationS: number,
  fps: number,
  tracks: readonly AnimationTrack[],
): AnimationTimeline {
  let next = createDefaultAssemblyTimeline(durationS, fps, id);
  const seenIds = new Set<string>();
  for (const track of tracks) {
    if (!track || !isTrackKind(track.kind) || !Array.isArray(track.keyframes) || track.keyframes.length === 0) {
      continue;
    }
    const cleanTarget = track.targetId.trim() || defaultTargetIdForTrackKind(track.kind);
    const cleanTrackId = track.id.trim() || makeAssemblyTrackId(track.kind, cleanTarget);
    if (seenIds.has(cleanTrackId)) continue;
    const validFrames: AnimationKeyframe[] = [];
    for (const kf of track.keyframes) {
      if (!kf || !Number.isFinite(kf.timeS) || !Number.isFinite(kf.value)) continue;
      const clampedT = clampTimelineTime(kf.timeS, next.durationS);
      const cleanVal = track.kind === 'explode' ? clampExplodeFactor(kf.value) : round4(kf.value);
      const easing: EasingKind = isEasingKind(kf.easing) ? kf.easing : 'linear';
      const existingIdx = validFrames.findIndex(f => Math.abs(f.timeS - clampedT) <= KEYFRAME_TIME_EPS);
      const nextKf: AnimationKeyframe = { timeS: clampedT, value: cleanVal, easing };
      if (existingIdx >= 0) validFrames[existingIdx] = nextKf;
      else validFrames.push(nextKf);
    }
    if (validFrames.length === 0) continue;
    seenIds.add(cleanTrackId);
    next = addAnimationTrack(next, {
      id: cleanTrackId,
      targetId: cleanTarget,
      kind: track.kind,
      keyframes: validFrames,
    });
  }
  return next;
}

export function setTimelineDuration(timeline: AnimationTimeline, durationS: number): AnimationTimeline {
  return rebuildTimeline(timeline.id, sanitizeDuration(durationS), timeline.fps, timeline.tracks);
}

/**
 * Insert or update a keyframe on the specified track kind & target at `timeS`.
 * Replaces any existing keyframe within `1 ms` of `timeS` and keeps keyframes sorted.
 */
export function addTrackKeyframe(
  timeline: AnimationTimeline,
  trackKind: TrackKind,
  timeS: number,
  value: number,
  easing: EasingKind = 'ease-in-out',
  targetId?: string,
): AnimationTimeline {
  const cleanTarget = targetId?.trim() || defaultTargetIdForTrackKind(trackKind);
  const trackId = makeAssemblyTrackId(trackKind, cleanTarget);
  const clampedTime = clampTimelineTime(timeS, timeline.durationS);
  const sanitizedValue = trackKind === 'explode'
    ? clampExplodeFactor(value)
    : Number.isFinite(value)
      ? round4(value)
      : 0;
  const safeEasing: EasingKind = isEasingKind(easing) ? easing : 'linear';
  const nextKeyframe: AnimationKeyframe = {
    timeS: clampedTime,
    value: sanitizedValue,
    easing: safeEasing,
  };

  const existing = timeline.tracks.find(t => t.id === trackId);
  const nextTracks: AnimationTrack[] = existing
    ? timeline.tracks.map(t => {
        if (t.id !== trackId) return t;
        const filtered = t.keyframes.filter(kf => Math.abs(kf.timeS - clampedTime) > KEYFRAME_TIME_EPS);
        return {
          ...t,
          keyframes: [...filtered, nextKeyframe].sort((a, b) => a.timeS - b.timeS),
        };
      })
    : [
        ...timeline.tracks,
        {
          id: trackId,
          targetId: cleanTarget,
          kind: trackKind,
          keyframes: [nextKeyframe],
        },
      ];

  return rebuildTimeline(timeline.id, timeline.durationS, timeline.fps, nextTracks);
}

/**
 * Convenience helper to stamp all 3 orbit camera channels (`azimuth`, `elevation`, `zoom`)
 * at `timeS` in a single immutable update.
 */
export function addCameraPoseKeyframe(
  timeline: AnimationTimeline,
  timeS: number,
  pose: AssemblyCameraPose,
  easing: EasingKind = 'ease-in-out',
): AnimationTimeline {
  let next = addTrackKeyframe(timeline, 'camera', timeS, pose.azimuthDeg, easing, CAMERA_AZIMUTH_TARGET);
  next = addTrackKeyframe(next, 'camera', timeS, pose.elevationDeg, easing, CAMERA_ELEVATION_TARGET);
  next = addTrackKeyframe(next, 'camera', timeS, Math.max(0.1, pose.zoom), easing, CAMERA_ZOOM_TARGET);
  return next;
}

/**
 * Remove the keyframe at `timeS` from `trackId`. Drops the track if it has no remaining keyframes.
 */
export function removeTrackKeyframe(
  timeline: AnimationTimeline,
  trackId: string,
  timeS: number,
): AnimationTimeline {
  const nextTracks: AnimationTrack[] = [];
  for (const track of timeline.tracks) {
    if (track.id !== trackId) {
      nextTracks.push(track);
      continue;
    }
    const remaining = track.keyframes.filter(kf => Math.abs(kf.timeS - timeS) > KEYFRAME_TIME_EPS);
    if (remaining.length > 0) {
      nextTracks.push({ ...track, keyframes: remaining });
    }
  }
  return rebuildTimeline(timeline.id, timeline.durationS, timeline.fps, nextTracks);
}

export function removeTrack(timeline: AnimationTimeline, trackId: string): AnimationTimeline {
  return rebuildTimeline(
    timeline.id,
    timeline.durationS,
    timeline.fps,
    timeline.tracks.filter(t => t.id !== trackId),
  );
}

/**
 * Sample every `explode`, `mate`, `camera`, and `section` track at `timeS`
 * via `@barocss/cad-model/assembly/animationTimeline`.
 */
export function sampleAssemblyTimelineAt(
  timeline: AnimationTimeline,
  timeS: number,
): AssemblyTimelineSample {
  const clampedTime = clampTimelineTime(timeS, timeline.durationS);
  const raw = evaluateTimelineAt(timeline, clampedTime);

  let hasExplodeTrack = false;
  let explodeFactor = 0;
  const mateValues: Record<string, number> = {};
  let hasCameraTrack = false;
  let azimuthDeg = 0;
  let elevationDeg = DEFAULT_CAMERA_ELEVATION_DEG;
  let zoom = DEFAULT_CAMERA_ZOOM;
  let sectionOffset: number | null = null;

  for (const track of timeline.tracks) {
    const val = raw.values[track.id];
    if (!Number.isFinite(val)) continue;
    switch (track.kind) {
      case 'explode':
        hasExplodeTrack = true;
        explodeFactor = clampExplodeFactor(val);
        break;
      case 'mate':
        mateValues[track.targetId] = val;
        break;
      case 'camera':
        hasCameraTrack = true;
        if (track.targetId === CAMERA_ELEVATION_TARGET) {
          elevationDeg = Math.max(-85, Math.min(85, val));
        } else if (track.targetId === CAMERA_ZOOM_TARGET) {
          zoom = Math.max(0.1, val);
        } else {
          azimuthDeg = val;
        }
        break;
      case 'section':
        sectionOffset = val;
        break;
    }
  }

  return {
    timeS: raw.timeS,
    durationS: timeline.durationS,
    frameIndex: raw.frameIndex,
    explodeFactor,
    hasExplodeTrack,
    mateValues,
    cameraPose: hasCameraTrack
      ? {
          azimuthDeg: round4(azimuthDeg),
          elevationDeg: round4(elevationDeg),
          zoom: round4(zoom),
        }
      : null,
    sectionOffset,
    rawValues: raw.values,
  };
}

/**
 * Serialize an `AnimationTimeline` into a plain JSON-safe document payload.
 */
export function serializeAssemblyTimeline(timeline: AnimationTimeline): SerializedAssemblyTimeline {
  return {
    version: 1,
    id: timeline.id,
    durationS: sanitizeDuration(timeline.durationS),
    fps: sanitizeFps(timeline.fps),
    tracks: timeline.tracks.map(track => ({
      id: track.id,
      targetId: track.targetId,
      kind: track.kind,
      keyframes: track.keyframes.map(kf => ({
        timeS: clampTimelineTime(kf.timeS, timeline.durationS),
        value: track.kind === 'explode' ? clampExplodeFactor(kf.value) : round4(kf.value),
        ...(kf.easing ? { easing: kf.easing } : {}),
      })),
    })),
  };
}

/**
 * Deserialize a persisted document payload back into a validated `AnimationTimeline`.
 * Preserves track count and keyframe count identically across valid round-trips.
 */
export function deserializeAssemblyTimeline(raw: unknown): AnimationTimeline {
  if (!raw || typeof raw !== 'object') {
    return createDefaultAssemblyTimeline();
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : 'assembly-timeline';
  const durationS = typeof obj.durationS === 'number' ? obj.durationS : DEFAULT_ASSEMBLY_TIMELINE_DURATION_S;
  const fps = typeof obj.fps === 'number' ? obj.fps : DEFAULT_ASSEMBLY_TIMELINE_FPS;
  const rawTracks = Array.isArray(obj.tracks) ? (obj.tracks as AnimationTrack[]) : [];
  return rebuildTimeline(id, durationS, fps, rawTracks);
}

/**
 * Read a persisted assembly animation timeline from a `StudioDoc`, or `null` if none is stored.
 */
export function readAssemblyTimelineFromDoc(doc: StudioDoc): AnimationTimeline | null {
  const raw = (doc as StudioDocWithAssemblyTimeline).assemblyTimeline;
  if (!raw || typeof raw !== 'object') return null;
  return deserializeAssemblyTimeline(raw);
}

/**
 * Persist (or clear) an assembly animation timeline on a `StudioDoc` immutably.
 */
export function writeAssemblyTimelineToDoc(
  doc: StudioDoc,
  timeline: AnimationTimeline | null,
): StudioDoc {
  const next = { ...(doc as StudioDocWithAssemblyTimeline) };
  if (!timeline) {
    delete next.assemblyTimeline;
    return next;
  }
  next.assemblyTimeline = serializeAssemblyTimeline(timeline);
  return next;
}

/**
 * Apply an evaluated orbit `AssemblyCameraPose` onto a base `RenderCamera`
 * without mutating the base camera.
 */
export function applyCameraPoseToRenderCamera(
  base: RenderCamera,
  pose: AssemblyCameraPose,
): RenderCamera {
  const yawRad = (pose.azimuthDeg * Math.PI) / 180;
  const pitchRad = Math.max(-1.48, Math.min(1.48, (pose.elevationDeg * Math.PI) / 180));
  const safeZoom = Math.max(0.1, pose.zoom);
  return {
    target: [base.target[0], base.target[1], base.target[2]],
    distance: Math.max(1e-3, base.distance / safeZoom),
    yaw: base.yaw + yawRad,
    pitch: pitchRad,
    fovY: base.fovY,
    ortho: base.ortho,
  };
}
