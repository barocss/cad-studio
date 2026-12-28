import {
  computeAssemblySequence,
  computeKnollingLayout,
  evaluateAssemblyCameraAt,
  evaluateAssemblyPoseAt,
  type AssemblyBodyPose,
  type AssemblyCameraPose,
  type AssemblyMotionMode,
  type AssemblySequence,
  type AssemblySequenceOptions,
  type KnollingBodyInput,
  type KnollingBounds,
  type KnollingLayout,
  type KnollingLayoutOptions,
} from '@barocss/cad-model/assembly';
import type { RenderCamera } from '@barocss/cad-model/doc';

export interface AssemblyVideoBodySource {
  readonly key: string;
  readonly name?: string;
  readonly bounds?: KnollingBounds | null;
  readonly mesh?: { readonly positions: ArrayLike<number> } | null;
  readonly volumeMm3?: number;
}

export interface AssemblyVideoPlan {
  readonly layout: KnollingLayout;
  readonly sequence: AssemblySequence;
  readonly bodyCount: number;
}

export interface AssemblyVideoFrame {
  readonly t: number;
  readonly poses: readonly AssemblyBodyPose[];
  readonly camera: AssemblyCameraPose;
}

export interface AssemblyVideoExportOptions {
  readonly durationSec: number;
  readonly fps: number;
  readonly sequence: AssemblySequence;
  readonly fovYRad: number;
  readonly recordFrameLoop: (
    count: number,
    fps: number,
    drawFrame: (frameIndex: number) => void,
    postDraw?: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, frameIndex: number) => void,
  ) => Promise<Blob>;
  readonly onApplyFrame: (frame: AssemblyVideoFrame, renderCamera: RenderCamera) => void;
  readonly onProgress?: (progress: number, frameIndex: number, totalFrames: number) => void;
  readonly signal?: AbortSignal;
}

export const ASSEMBLY_VIDEO_DEFAULTS = {
  durationSec: 6,
  fps: 30,
  motionMode: 'linear-insert' as AssemblyMotionMode,
} as const;

export const ASSEMBLY_VIDEO_FPS_OPTIONS = [24, 30, 60] as const;

export const ASSEMBLY_VIDEO_DURATION_BOUNDS = {
  min: 2,
  max: 20,
} as const;

function boundsFromPositions(positions: ArrayLike<number>): KnollingBounds | null {
  if (positions.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return null;
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/** Convert Studio bodies with bounds or mesh positions into `KnollingBodyInput[]`. */
export function toKnollingBodyInputs(bodies: readonly AssemblyVideoBodySource[]): KnollingBodyInput[] {
  const inputs: KnollingBodyInput[] = [];
  for (const body of bodies) {
    const bounds = body.bounds ?? (body.mesh ? boundsFromPositions(body.mesh.positions) : null);
    if (!bounds) continue;
    inputs.push({
      key: body.key,
      ...(body.name ? { name: body.name } : {}),
      bounds,
      ...(body.volumeMm3 !== undefined && Number.isFinite(body.volumeMm3) ? { volumeMm3: body.volumeMm3 } : {}),
    });
  }
  return inputs;
}

/** Build a deterministic knolling-to-assembly sequence plan; returns null when no valid bodies exist. */
export function buildAssemblyVideoPlan(
  bodies: readonly AssemblyVideoBodySource[],
  options: {
    readonly layout?: KnollingLayoutOptions;
    readonly sequence?: AssemblySequenceOptions;
  } = {},
): AssemblyVideoPlan | null {
  const inputs = toKnollingBodyInputs(bodies);
  if (inputs.length === 0) return null;
  const layout = computeKnollingLayout(inputs, options.layout);
  const sequence = computeAssemblySequence(inputs, layout, {
    motionMode: ASSEMBLY_VIDEO_DEFAULTS.motionMode,
    ...options.sequence,
  });
  return { layout, sequence, bodyCount: inputs.length };
}

/** Evaluate exact per-body poses and camera pose at normalized time `t ∈ [0, 1]`. */
export function sampleAssemblyVideoFrame(sequence: AssemblySequence, t: number): AssemblyVideoFrame {
  const clamped = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  return {
    t: clamped,
    poses: evaluateAssemblyPoseAt(sequence, clamped),
    camera: evaluateAssemblyCameraAt(sequence, clamped),
  };
}

/** Convert an `AssemblyCameraPose` into Studio's orbit `RenderCamera` representation. */
export function cameraPoseToRenderCamera(pose: AssemblyCameraPose, fovYRad: number): RenderCamera {
  const dx = pose.eye[0] - pose.target[0];
  const dy = pose.eye[1] - pose.target[1];
  const dz = pose.eye[2] - pose.target[2];
  const horiz = Math.hypot(dx, dy);
  const distance = Math.max(1, Math.hypot(dx, dy, dz));
  const yaw = Math.atan2(dy, dx);
  const pitch = Math.atan2(dz, horiz);
  return {
    target: [pose.target[0], pose.target[1], pose.target[2]],
    distance,
    yaw,
    pitch,
    fovY: fovYRad,
    ortho: false,
  };
}

/** Convert `AssemblyBodyPose[]` into a key -> `[dx, dy, dz]` translation delta map. */
export function poseListToTranslationMap(
  poses: readonly AssemblyBodyPose[],
): Record<string, [number, number, number]> {
  const map: Record<string, [number, number, number]> = {};
  for (const pose of poses) {
    map[pose.key] = [pose.translation[0], pose.translation[1], pose.translation[2]];
  }
  return map;
}

/** Compute the total frame count for a given duration and FPS, safely clamped. */
export function computeAssemblyVideoFrameCount(durationSec: number, fps: number): number {
  const safeDuration = Math.min(
    ASSEMBLY_VIDEO_DURATION_BOUNDS.max,
    Math.max(ASSEMBLY_VIDEO_DURATION_BOUNDS.min, Number.isFinite(durationSec) ? durationSec : ASSEMBLY_VIDEO_DEFAULTS.durationSec),
  );
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : ASSEMBLY_VIDEO_DEFAULTS.fps;
  return Math.max(2, Math.round(safeDuration * safeFps));
}

/** Export a knolling-to-assembly WebM video via the viewport's WebCodecs recorder. */
export async function exportAssemblyVideo(options: AssemblyVideoExportOptions): Promise<Blob> {
  const { durationSec, fps, sequence, fovYRad, recordFrameLoop, onApplyFrame, onProgress, signal } = options;
  if (signal?.aborted) {
    throw new DOMException('Assembly video export cancelled.', 'AbortError');
  }
  const totalFrames = computeAssemblyVideoFrameCount(durationSec, fps);
  const blob = await recordFrameLoop(totalFrames, fps, frameIndex => {
    if (signal?.aborted) {
      throw new DOMException('Assembly video export cancelled.', 'AbortError');
    }
    const t = totalFrames <= 1 ? 1 : frameIndex / (totalFrames - 1);
    const frame = sampleAssemblyVideoFrame(sequence, t);
    onApplyFrame(frame, cameraPoseToRenderCamera(frame.camera, fovYRad));
    onProgress?.((frameIndex + 1) / totalFrames, frameIndex + 1, totalFrames);
  });
  if (signal?.aborted) {
    throw new DOMException('Assembly video export cancelled.', 'AbortError');
  }
  return blob;
}
