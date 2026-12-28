/**
 * Structural Assembly Video helper bridging `@barocss/cad-model/assembly` (`v0.5.135+`)
 * knolling/contact-BFS sequencing to Studio's 3D viewport transforms and camera controller.
 */
import {
  computeAssemblySequence,
  computeKnollingLayout,
  evaluateAssemblyCameraAt,
  evaluateAssemblyPoseAt,
  type AssemblyBodyPose,
  type AssemblyCameraPhase,
  type AssemblyMotionMode,
  type AssemblySequence,
  type KnollingBodyInput,
  type KnollingBounds,
  type Vec3Tuple,
} from '@barocss/cad-model/assembly';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { RenderCamera, StudioDoc } from '@barocss/cad-model/doc';

export interface AssemblyVideoPlan {
  readonly sequence: AssemblySequence;
  readonly bodyIndexByKey: ReadonlyMap<string, number>;
  readonly bodyCount: number;
}

export interface AssemblyVideoOptions {
  readonly motionMode?: AssemblyMotionMode;
  readonly assembleEndT?: number;
}

function computeBodyWorldBounds(positions: ArrayLike<number>): KnollingBounds | null {
  if (!positions || positions.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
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
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

function buildExtrinsicEulerXyzAroundCenter(
  center: Vec3Tuple,
  rotDeg: Vec3,
  translation: Vec3,
): Float64Array {
  const rx = (rotDeg[0] * Math.PI) / 180;
  const ry = (rotDeg[1] * Math.PI) / 180;
  const rz = (rotDeg[2] * Math.PI) / 180;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // R = Rz * Ry * Rx (column-major 4×4 matrix)
  const m00 = cz * cy;
  const m01 = cz * sy * sx - sz * cx;
  const m02 = cz * sy * cx + sz * sx;
  const m10 = sz * cy;
  const m11 = sz * sy * sx + cz * cx;
  const m12 = sz * sy * cx - cz * sx;
  const m20 = -sy;
  const m21 = cy * sx;
  const m22 = cy * cx;

  const px = center[0];
  const py = center[1];
  const pz = center[2];
  // p' = R * (p - center) + center + translation
  const tx = center[0] + translation[0] - (m00 * px + m01 * py + m02 * pz);
  const ty = center[1] + translation[1] - (m10 * px + m11 * py + m12 * pz);
  const tz = center[2] + translation[2] - (m20 * px + m21 * py + m22 * pz);

  return new Float64Array([
    m00, m10, m20, 0,
    m01, m11, m21, 0,
    m02, m12, m22, 0,
    tx, ty, tz, 1,
  ]);
}

/**
 * Builds a deterministic knolling → structural BFS insertion → 360° hero orbit plan
 * from the active Studio document bodies. Returns `null` when fewer than 1 meshed body exists.
 */
export function buildAssemblyVideoPlan(
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  options?: AssemblyVideoOptions,
): AssemblyVideoPlan | null {
  const inputs: KnollingBodyInput[] = [];
  const bodyIndexByKey = new Map<string, number>();

  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (!body?.mesh?.positions?.length || !body.mesh.indices?.length) continue;
    const bounds = computeBodyWorldBounds(body.mesh.positions);
    if (!bounds) continue;
    const key = body.key || `body-${i}`;
    const meta = doc.bodies?.[key];
    const name = meta?.name?.trim() || key;
    const matKey = meta?.material;
    const input: KnollingBodyInput = {
      key,
      name,
      bounds,
      ...(matKey ? { materialKey: matKey } : {}),
    };
    inputs.push(input);
    bodyIndexByKey.set(key, i);
  }

  if (inputs.length === 0) return null;

  const layout = computeKnollingLayout(inputs, { layFlat: true });
  const sequence = computeAssemblySequence(inputs, layout, {
    assembleEndT: options?.assembleEndT ?? 0.78,
    motionMode: options?.motionMode ?? 'linear-insert',
  });

  return { sequence, bodyIndexByKey, bodyCount: inputs.length };
}

/**
 * Evaluates per-body 4×4 column-major transform overrides for the 3D viewport at `t ∈ [0, 1]`.
 */
export function evaluateAssemblyVideoTransforms(
  plan: AssemblyVideoPlan,
  t: number,
): Map<number, Float64Array> {
  const poses: readonly AssemblyBodyPose[] = evaluateAssemblyPoseAt(plan.sequence, t);
  const out = new Map<number, Float64Array>();
  for (const pose of poses) {
    const bodyIndex = plan.bodyIndexByKey.get(pose.key);
    const step = plan.sequence.byKey.get(pose.key);
    if (bodyIndex === undefined || !step) continue;
    out.set(
      bodyIndex,
      buildExtrinsicEulerXyzAroundCenter(step.assembledCenter, pose.rotationDeg, pose.translation),
    );
  }
  return out;
}

/**
 * Converts `evaluateAssemblyCameraAt(seq, t)` into Studio's `RenderCamera` orbit parameters.
 */
export function evaluateAssemblyVideoCamera(
  plan: AssemblyVideoPlan,
  t: number,
  fovY = 42,
): { readonly camera: RenderCamera; readonly phase: AssemblyCameraPhase } {
  const cam = evaluateAssemblyCameraAt(plan.sequence, t);
  const dx = cam.eye[0] - cam.target[0];
  const dy = cam.eye[1] - cam.target[1];
  const dz = cam.eye[2] - cam.target[2];
  const distance = Math.max(1, Math.hypot(dx, dy, dz));
  const horiz = Math.hypot(dx, dy);
  const yaw = Math.atan2(dy, dx);
  const pitch = Math.atan2(dz, Math.max(1e-6, horiz));
  return {
    camera: {
      target: [cam.target[0], cam.target[1], cam.target[2]],
      distance,
      yaw,
      pitch,
      fovY,
      ortho: false,
    },
    phase: cam.phase,
  };
}
