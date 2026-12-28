/**
 * Structural Assembly Video helper bridging `@barocss/cad-model/assembly` (`v0.5.135+`)
 * knolling/contact-BFS sequencing to Studio's 3D viewport transforms, placed instance
 * explode offsets, and camera controller.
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
  readonly instanceIdByKey: ReadonlyMap<string, string>;
  readonly bodyCount: number;
}

export interface AssemblyVideoOptions {
  readonly motionMode?: AssemblyMotionMode;
  readonly assembleEndT?: number;
  readonly instanceBodies?: ReadonlyMap<string, { readonly bodies: readonly BodyResult[] }>;
}

export interface AssemblyVideoFrame {
  readonly bodyTransforms: Map<number, Float64Array>;
  readonly instanceOffsets: Map<string, Vec3>;
}

function buildExtrinsicEulerXyzMatrix(
  rotDeg: readonly [number, number, number],
  translation: readonly [number, number, number],
  pivot: readonly [number, number, number] = [0, 0, 0],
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

  const m00 = cz * cy;
  const m01 = cz * sy * sx - sz * cx;
  const m02 = cz * sy * cx + sz * sx;
  const m10 = sz * cy;
  const m11 = sz * sy * sx + cz * cx;
  const m12 = sz * sy * cx - cz * sx;
  const m20 = -sy;
  const m21 = cy * sx;
  const m22 = cy * cx;

  const px = pivot[0];
  const py = pivot[1];
  const pz = pivot[2];
  const tx = px + translation[0] - (m00 * px + m01 * py + m02 * pz);
  const ty = py + translation[1] - (m10 * px + m11 * py + m12 * pz);
  const tz = pz + translation[2] - (m20 * px + m21 * py + m22 * pz);

  return new Float64Array([
    m00, m10, m20, 0,
    m01, m11, m21, 0,
    m02, m12, m22, 0,
    tx, ty, tz, 1,
  ]);
}

function computeBodyWorldBounds(
  positions: ArrayLike<number>,
  worldMatrix?: Float64Array | null,
): KnollingBounds | null {
  if (!positions || positions.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const lx = positions[i]!;
    const ly = positions[i + 1]!;
    const lz = positions[i + 2]!;
    if (!Number.isFinite(lx) || !Number.isFinite(ly) || !Number.isFinite(lz)) continue;
    const x = worldMatrix ? worldMatrix[0]! * lx + worldMatrix[4]! * ly + worldMatrix[8]! * lz + worldMatrix[12]! : lx;
    const y = worldMatrix ? worldMatrix[1]! * lx + worldMatrix[5]! * ly + worldMatrix[9]! * lz + worldMatrix[13]! : ly;
    const z = worldMatrix ? worldMatrix[2]! * lx + worldMatrix[6]! * ly + worldMatrix[10]! * lz + worldMatrix[14]! : lz;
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

function mergeBounds(a: KnollingBounds | null, b: KnollingBounds | null): KnollingBounds | null {
  if (!a) return b;
  if (!b) return a;
  return {
    min: [
      Math.min(a.min[0], b.min[0]),
      Math.min(a.min[1], b.min[1]),
      Math.min(a.min[2], b.min[2]),
    ],
    max: [
      Math.max(a.max[0], b.max[0]),
      Math.max(a.max[1], b.max[1]),
      Math.max(a.max[2], b.max[2]),
    ],
  };
}

/**
 * Builds a deterministic knolling → structural BFS insertion → 360° hero orbit plan
 * across BOTH base Part Studio bodies AND placed assembly instances (`doc.instances`).
 * Returns `null` when fewer than 1 meshed body/instance exists.
 */
export function buildAssemblyVideoPlan(
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  options?: AssemblyVideoOptions,
): AssemblyVideoPlan | null {
  const inputs: KnollingBodyInput[] = [];
  const bodyIndexByKey = new Map<string, number>();
  const instanceIdByKey = new Map<string, string>();

  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (!body?.mesh?.positions?.length || !body.mesh.indices?.length) continue;
    const bounds = computeBodyWorldBounds(body.mesh.positions);
    if (!bounds) continue;
    const key = body.key || `body-${i}`;
    const meta = doc.bodies?.[key];
    const name = meta?.name?.trim() || key;
    const matKey = meta?.material;
    inputs.push({
      key,
      name,
      bounds,
      ...(matKey ? { materialKey: matKey } : {}),
    });
    bodyIndexByKey.set(key, i);
  }

  const instMap = options?.instanceBodies;
  if (instMap && doc.instances?.length) {
    for (const inst of doc.instances) {
      if (inst.hidden) continue;
      const evaluatedInst = instMap.get(inst.id);
      if (!evaluatedInst?.bodies?.length) continue;
      const instMatrix = buildExtrinsicEulerXyzMatrix(inst.rotation, inst.position);
      let combined: KnollingBounds | null = null;
      for (const b of evaluatedInst.bodies) {
        if (!b?.mesh?.positions?.length || !b.mesh.indices?.length) continue;
        combined = mergeBounds(combined, computeBodyWorldBounds(b.mesh.positions, instMatrix));
      }
      if (!combined) continue;
      const key = `inst:${inst.id}`;
      inputs.push({
        key,
        name: inst.name?.trim() || inst.id,
        bounds: combined,
      });
      instanceIdByKey.set(key, inst.id);
    }
  }

  if (inputs.length === 0) return null;

  const layout = computeKnollingLayout(inputs, { layFlat: true });
  const sequence = computeAssemblySequence(inputs, layout, {
    assembleEndT: options?.assembleEndT ?? 0.78,
    motionMode: options?.motionMode ?? 'linear-insert',
  });

  return { sequence, bodyIndexByKey, instanceIdByKey, bodyCount: inputs.length };
}

/**
 * Evaluates per-body 4×4 transforms (for base bodies) AND per-instance world offset vectors
 * (for placed `doc.instances` via `manualExplodeStore`) at normalized time `t ∈ [0, 1]`.
 */
export function evaluateAssemblyVideoFrame(
  plan: AssemblyVideoPlan,
  t: number,
): AssemblyVideoFrame {
  const poses: readonly AssemblyBodyPose[] = evaluateAssemblyPoseAt(plan.sequence, t);
  const bodyTransforms = new Map<number, Float64Array>();
  const instanceOffsets = new Map<string, Vec3>();
  for (const pose of poses) {
    const bodyIndex = plan.bodyIndexByKey.get(pose.key);
    const step = plan.sequence.byKey.get(pose.key);
    if (!step) continue;
    if (bodyIndex !== undefined) {
      bodyTransforms.set(
        bodyIndex,
        buildExtrinsicEulerXyzMatrix(pose.rotationDeg, pose.translation, step.assembledCenter as Vec3Tuple),
      );
      continue;
    }
    const instId = plan.instanceIdByKey.get(pose.key);
    if (instId !== undefined) {
      const dx = pose.translation[0];
      const dy = pose.translation[1];
      const dz = pose.translation[2];
      if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 || Math.abs(dz) > 1e-6) {
        instanceOffsets.set(instId, [dx, dy, dz]);
      }
    }
  }
  return { bodyTransforms, instanceOffsets };
}

/** Backwards-compatible wrapper returning only base body transforms. */
export function evaluateAssemblyVideoTransforms(
  plan: AssemblyVideoPlan,
  t: number,
): Map<number, Float64Array> {
  return evaluateAssemblyVideoFrame(plan, t).bodyTransforms;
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
