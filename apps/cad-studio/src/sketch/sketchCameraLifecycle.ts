/**
 * Sketch Camera Auto-Align & 3D Restore Lifecycle (`cadrs #680`).
 *
 * Pure helpers governing automatic camera alignment square to an opened sketch
 * plane and smooth restoration of the pre-sketch 3D perspective on exit.
 */
import type { RenderCamera } from '@barocss/cad-model/doc';

/** Deep-clones a 3D RenderCamera snapshot before entering Sketch mode. */
export function capturePreSketchCamera(
  camera: RenderCamera | null | undefined,
): RenderCamera | null {
  if (!camera) return null;
  return {
    target: [camera.target[0], camera.target[1], camera.target[2]],
    distance: camera.distance,
    yaw: camera.yaw,
    pitch: camera.pitch,
    fovY: camera.fovY,
    ortho: camera.ortho,
  };
}

/** Determines whether opening a sketch should automatically align the camera square to the sketch plane. */
export function shouldAutoAlignSketchPlane(opts: {
  readonly autoLookAtSketch: boolean;
  readonly autoFrameReopened?: boolean;
  readonly isReopen: boolean;
}): boolean {
  if (!opts.autoLookAtSketch) return false;
  if (opts.isReopen) {
    return opts.autoFrameReopened !== false;
  }
  return true;
}

/** Plans the camera to restore when exiting Sketch mode (null keeps the current camera). */
export function planSketchExitCamera(
  saved3d: RenderCamera | null,
  autoLookAtSketch: boolean,
): RenderCamera | null {
  if (!autoLookAtSketch || !saved3d) return null;
  return capturePreSketchCamera(saved3d);
}

/** Computes the unit view direction vector from camera target toward camera eye (`OrbitCamera` convention). */
export function cameraEyeDirection(camera: Pick<RenderCamera, 'yaw' | 'pitch'>): readonly [number, number, number] {
  const cp = Math.cos(camera.pitch);
  return [cp * Math.cos(camera.yaw), cp * Math.sin(camera.yaw), Math.sin(camera.pitch)];
}

/** Returns true when a camera looks square onto a sketch plane normal within `toleranceRad` (default ~2°). */
export function isCameraAlignedToPlaneNormal(
  camera: Pick<RenderCamera, 'yaw' | 'pitch'>,
  normal: readonly [number, number, number],
  toleranceRad = 0.035,
): boolean {
  const len = Math.hypot(normal[0], normal[1], normal[2]);
  if (len < 1e-9) return false;
  const nx = normal[0] / len;
  const ny = normal[1] / len;
  const nz = normal[2] / len;
  const [ex, ey, ez] = cameraEyeDirection(camera);
  const dot = Math.max(-1, Math.min(1, ex * nx + ey * ny + ez * nz));
  return Math.acos(dot) <= toleranceRad;
}
