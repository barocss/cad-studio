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

/**
 * Returns true when finishing a non-empty sketch on a part with no 3D bodies should frame the new profile (#700, #1357).
 * Only triggers when `autoLookAtSketch` is enabled — in 3D-space sketching (`autoLookAtSketch === false`),
 * the user's chosen camera angle and zoom are preserved without arbitrary zoom-out/reset.
 */
export function shouldFitFinishedSketchOnExit(opts: {
  readonly bodyCount: number;
  readonly isEmpty: boolean;
  readonly autoLookAtSketch?: boolean;
}): boolean {
  return Boolean(opts.autoLookAtSketch) && !opts.isEmpty && opts.bodyCount === 0;
}

export interface FinishedSketchFitPlane {
  readonly origin: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly xAxis: readonly [number, number, number];
}

/**
 * Computes a non-degenerate 3D bounding box for a finished 2D sketch region on `plane`
 * so `viewport.fit(box)` keeps the new profile framed in view after exiting Sketch mode (#700).
 */
export function computeFinishedSketchFitBox(
  min2d: readonly [number, number],
  max2d: readonly [number, number],
  plane: FinishedSketchFitPlane,
  minSpanMm = 20,
): { min: [number, number, number]; max: [number, number, number] } | null {
  const nums = [
    min2d[0], min2d[1], max2d[0], max2d[1],
    ...plane.origin, ...plane.normal, ...plane.xAxis,
  ];
  if (!nums.every(Number.isFinite)) return null;

  const nLen = Math.hypot(plane.normal[0], plane.normal[1], plane.normal[2]);
  const xLen = Math.hypot(plane.xAxis[0], plane.xAxis[1], plane.xAxis[2]);
  if (nLen < 1e-9 || xLen < 1e-9) return null;

  const nx = plane.normal[0] / nLen;
  const ny = plane.normal[1] / nLen;
  const nz = plane.normal[2] / nLen;
  const xx = plane.xAxis[0] / xLen;
  const xy = plane.xAxis[1] / xLen;
  const xz = plane.xAxis[2] / xLen;
  // yAxis = normal x xAxis
  const yx = ny * xz - nz * xy;
  const yy = nz * xx - nx * xz;
  const yz = nx * xy - ny * xx;

  const uMinRaw = Math.min(min2d[0], max2d[0]);
  const uMaxRaw = Math.max(min2d[0], max2d[0]);
  const vMinRaw = Math.min(min2d[1], max2d[1]);
  const vMaxRaw = Math.max(min2d[1], max2d[1]);
  const uCenter = (uMinRaw + uMaxRaw) / 2;
  const vCenter = (vMinRaw + vMaxRaw) / 2;
  const uHalf = Math.max((uMaxRaw - uMinRaw) / 2, minSpanMm / 2);
  const vHalf = Math.max((vMaxRaw - vMinRaw) / 2, minSpanMm / 2);
  const padNormal = Math.max(2, Math.max(uHalf, vHalf) * 0.2);

  const corners: readonly [number, number][] = [
    [uCenter - uHalf, vCenter - vHalf],
    [uCenter + uHalf, vCenter - vHalf],
    [uCenter + uHalf, vCenter + vHalf],
    [uCenter - uHalf, vCenter + vHalf],
  ];

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const [u, v] of corners) {
    for (const s of [-padNormal, padNormal] as const) {
      const px = plane.origin[0] + xx * u + yx * v + nx * s;
      const py = plane.origin[1] + xy * u + yy * v + ny * s;
      const pz = plane.origin[2] + xz * u + yz * v + nz * s;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }
  }

  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}
