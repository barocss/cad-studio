// Posed and exploded instances by transform (G1): the joint sliders' pose and the explode factor as one matrix per
// instance, which the viewer puts on that instance's meshes. Nothing is copied or uploaded while a joint plays or the
// explode changes; the meshes stay as placed and are made once per geometry change.
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { BASE } from '@barocss/cad-model/assembly';
import { clean, eulerOf, matMul, placementOf } from '@barocss/cad-model/engine/placement';
import { computeSafeExplodeOffsets } from './assemblyExplode';
import { forwardKinematics, instanceMotions, type FkResult, type JointTree } from '@barocss/cad-model/robot';
import { composeInto, invert, type Motion } from '@barocss/cad-model/robot/fk';

/** Extended `RobotSettings` carrying the committed absolute joint pose values in solver units (rad / mm) (#1545). */
export type RobotSettingsWithPose = NonNullable<StudioDoc['robot']> & {
  pose?: Record<string, number>;
};

/** Reads the committed absolute joint pose (solver units: rad for revolute/continuous, mm for prismatic) from `doc.robot.pose` (#1545). */
export function readCommittedJointPose(doc: StudioDoc | undefined): Record<string, number> {
  const raw = (doc?.robot as RobotSettingsWithPose | undefined)?.pose;
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > MOTION_EPS) {
      out[k] = v;
    }
  }
  return out;
}

/** Combines committed absolute joint pose with a live preview delta pose into absolute displayed values (#1545). */
export function mergeAbsoluteJointPose(
  committed: Readonly<Record<string, number>>,
  previewDelta: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = new Set([...Object.keys(committed), ...Object.keys(previewDelta)]);
  for (const k of keys) {
    const sum = (committed[k] ?? 0) + (previewDelta[k] ?? 0);
    if (Number.isFinite(sum) && Math.abs(sum) > MOTION_EPS) {
      out[k] = sum;
    }
  }
  return out;
}

/**
 * Expands independent joint values through all mimic/gear couplings in `tree` so follower
 * badges (`at X.X °`) stay synchronized both during live drag and after Apply commits (#1695, #1705).
 */
export function expandMimicJointValues(
  tree: JointTree,
  values: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > MOTION_EPS) {
      out[k] = v;
    }
  }
  const hasMimic = tree.joints.some(j => Boolean(j.mimic));
  if (!hasMimic || Object.keys(out).length === 0) return out;
  try {
    const fk = forwardKinematics(tree, out);
    for (const [k, v] of Object.entries(fk.values)) {
      if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > MOTION_EPS) {
        out[k] = v;
      }
    }
  } catch {
    // Fallback: direct linear mimic propagation if FK cannot evaluate a partial tree.
    for (let pass = 0; pass < tree.joints.length; pass++) {
      let changed = false;
      for (const j of tree.joints) {
        if (!j.mimic || j.cam) continue;
        const lead = out[j.mimic.joint] ?? 0;
        const derived = j.mimic.multiplier * lead + (j.mimic.offset ?? 0);
        if (Number.isFinite(derived) && Math.abs(derived - (out[j.key] ?? 0)) > MOTION_EPS) {
          out[j.key] = derived;
          changed = true;
        }
      }
      if (!changed) break;
    }
  }
  return out;
}

/** Converts an absolute joint pose into a preview delta pose relative to `committed` (#1545). */
export function subtractCommittedJointPose(
  absolutePose: Readonly<Record<string, number>>,
  committed: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = new Set([...Object.keys(absolutePose), ...Object.keys(committed)]);
  for (const k of keys) {
    const diff = (absolutePose[k] ?? 0) - (committed[k] ?? 0);
    if (Number.isFinite(diff) && Math.abs(diff) > MOTION_EPS) {
      out[k] = diff;
    }
  }
  return out;
}

type Placed = {
  id: string;
  bodies: readonly BodyResult[];
  grounded?: boolean;
  /** Synchronous rigid correction (`T_target * inv(T_eval)`) while async placed-body evaluation catches up (#2011). */
  placementDelta?: Motion;
};

const MOTION_EPS = 1e-12;

/**
 * Computes the rigid world-space correction `T_to * inv(T_from)` moving bodies evaluated at `fromPlace`
 * directly to `toPlace` on the exact same render commit (e.g. Undo/Redo of baked joint poses, #2011).
 * Returns `null` when both placements already match within `1e-9`.
 */
export function relativeRigidPlacementMotion(
  fromPlace: { readonly m: readonly number[]; readonly t: readonly number[] },
  toPlace: { readonly m: readonly number[]; readonly t: readonly number[] },
): Motion | null {
  const fm = fromPlace.m, ft = fromPlace.t;
  const tm = toPlace.m, tt = toPlace.t;
  let same = true;
  for (let k = 0; k < 9; k++) {
    if (Math.abs((fm[k] ?? 0) - (tm[k] ?? 0)) > 1e-9) { same = false; break; }
  }
  if (same) {
    for (let k = 0; k < 3; k++) {
      if (Math.abs((ft[k] ?? 0) - (tt[k] ?? 0)) > 1e-9) { same = false; break; }
    }
  }
  if (same) return null;
  const invFrom: Motion = {
    R: Float64Array.from([
      fm[0] ?? 1, fm[3] ?? 0, fm[6] ?? 0,
      fm[1] ?? 0, fm[4] ?? 1, fm[7] ?? 0,
      fm[2] ?? 0, fm[5] ?? 0, fm[8] ?? 1,
    ]),
    t: Float64Array.from([
      -((fm[0] ?? 1) * (ft[0] ?? 0) + (fm[3] ?? 0) * (ft[1] ?? 0) + (fm[6] ?? 0) * (ft[2] ?? 0)),
      -((fm[1] ?? 0) * (ft[0] ?? 0) + (fm[4] ?? 1) * (ft[1] ?? 0) + (fm[7] ?? 0) * (ft[2] ?? 0)),
      -((fm[2] ?? 0) * (ft[0] ?? 0) + (fm[5] ?? 0) * (ft[1] ?? 0) + (fm[8] ?? 1) * (ft[2] ?? 0)),
    ]),
  };
  const target: Motion = {
    R: Float64Array.from([
      tm[0] ?? 1, tm[1] ?? 0, tm[2] ?? 0,
      tm[3] ?? 0, tm[4] ?? 1, tm[5] ?? 0,
      tm[6] ?? 0, tm[7] ?? 0, tm[8] ?? 1,
    ]),
    t: Float64Array.from([tt[0] ?? 0, tt[1] ?? 0, tt[2] ?? 0]),
  };
  const delta = composeInto({ R: new Float64Array(9), t: new Float64Array(3) }, target, invFrom);
  return isMotionMoved(delta) ? delta : null;
}

function isMotionMoved(m: Motion): boolean {
  return Math.abs(m.t[0]) > MOTION_EPS
    || Math.abs(m.t[1]) > MOTION_EPS
    || Math.abs(m.t[2]) > MOTION_EPS
    || Math.abs(m.R[0] - 1) > MOTION_EPS
    || Math.abs(m.R[4] - 1) > MOTION_EPS
    || Math.abs(m.R[8] - 1) > MOTION_EPS
    || Math.abs(m.R[1]) > MOTION_EPS
    || Math.abs(m.R[2]) > MOTION_EPS
    || Math.abs(m.R[3]) > MOTION_EPS
    || Math.abs(m.R[5]) > MOTION_EPS
    || Math.abs(m.R[6]) > MOTION_EPS
    || Math.abs(m.R[7]) > MOTION_EPS;
}

export interface AnchoredMotionOptions {
  /** True when the base part itself owns solid bodies in the viewport (anchor stays `BASE`). */
  readonly hasBaseBodies?: boolean;
  /** Preferred kinematic base link id (e.g. `jointTree.base` or `doc.robot.base`). */
  readonly baseLinkId?: string | null;
  /** IDs of `(f)` grounded instances that must remain stationary in pure assemblies (#1489). */
  readonly groundedIds?: readonly string[];
}

/**
 * Computes per-instance FK motions anchored to the stationary world frame (#1489).
 *
 * - When the base part owns solid bodies (`hasBaseBodies: true`), anchors to `BASE` (matching `instanceMotions`).
 * - In pure assemblies (`hasBaseBodies: false`), anchors to the `(f)` grounded base link (preferring `baseLinkId`
 *   when grounded, then the first grounded instance in `fk.motions`, then `baseLinkId`, else `BASE`) so a grounded
 *   base link strictly stays at identity (`0.000` delta) while free child links rotate/translate around the joint axis.
 */
export function resolveAnchoredInstanceMotions(
  ids: readonly string[],
  fk: FkResult,
  options?: AnchoredMotionOptions,
): Map<string, Motion> {
  if (options?.hasBaseBodies) {
    return instanceMotions(ids, fk);
  }
  const groundedSet = new Set(options?.groundedIds ?? []);
  const preferredBase = options?.baseLinkId && options.baseLinkId !== BASE ? options.baseLinkId : null;
  let anchorId: string | null = null;
  if (preferredBase && groundedSet.has(preferredBase) && fk.motions.has(preferredBase)) {
    anchorId = preferredBase;
  } else {
    for (const gid of groundedSet) {
      if (fk.motions.has(gid)) {
        anchorId = gid;
        break;
      }
    }
    if (!anchorId && preferredBase && fk.motions.has(preferredBase)) {
      anchorId = preferredBase;
    }
  }
  if (!anchorId) {
    return instanceMotions(ids, fk);
  }
  const anchorMotion = fk.motions.get(anchorId);
  const rel = anchorMotion && isMotionMoved(anchorMotion) ? invert(anchorMotion) : null;
  const out = new Map<string, Motion>();
  for (const id of ids) {
    if (id === anchorId) continue;
    const own = fk.motions.get(id);
    if (!own) continue;
    const m = rel ? composeInto({ R: new Float64Array(9), t: new Float64Array(3) }, rel, own) : own;
    if (isMotionMoved(m)) out.set(id, m);
  }
  return out;
}

/**
 * Bakes an anchored FK joint pose (in absolute solver units: rad / mm) into `doc.instances` placements
 * so clicking "Apply" in the Joints panel commits a real, undoable document change while keeping `(f)`
 * grounded instances stationary (#1489) and preserving absolute joint angles in `doc.robot.pose` (#1545).
 */
export function applyJointPoseToDoc(
  doc: StudioDoc,
  tree: JointTree,
  values: Readonly<Record<string, number>>,
  hasBaseBodies: boolean,
): StudioDoc | null {
  const instances = doc.instances;
  if (!instances?.length) return null;
  const mimicKeys = new Set(tree.joints.filter(j => Boolean(j.mimic)).map(j => j.key));
  const prevCommitted = readCommittedJointPose(doc);
  const targetAbsolute: Record<string, number> = {};
  for (const [k, v] of Object.entries(values)) {
    if (mimicKeys.has(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > MOTION_EPS) {
      targetAbsolute[k] = v;
    }
  }
  const prevIndependent: Record<string, number> = {};
  for (const [k, v] of Object.entries(prevCommitted)) {
    if (!mimicKeys.has(k)) prevIndependent[k] = v;
  }
  const deltaValues = subtractCommittedJointPose(targetAbsolute, prevIndependent);
  const hasDelta = Object.keys(deltaValues).length > 0;
  const poseChanged = (() => {
    const keys = new Set([...Object.keys(prevCommitted), ...Object.keys(targetAbsolute)]);
    for (const k of keys) {
      if (Math.abs((prevCommitted[k] ?? 0) - (targetAbsolute[k] ?? 0)) > MOTION_EPS) return true;
    }
    return false;
  })();
  if (!hasDelta && !poseChanged) return null;

  let nextInstances = instances;
  let instancesChanged = false;
  if (hasDelta) {
    const fk = forwardKinematics(tree, deltaValues);
    const groundedIds = instances.filter(i => i.grounded).map(i => i.id);
    const motions = resolveAnchoredInstanceMotions(
      instances.map(i => i.id),
      fk,
      { hasBaseBodies, baseLinkId: tree.base, groundedIds },
    );
    if (motions.size > 0) {
      nextInstances = instances.map(inst => {
        if (inst.grounded) return inst;
        const delta = motions.get(inst.id);
        if (!delta) return inst;
        const old = placementOf(inst);
        const R = delta.R;
        const t = delta.t;
        const nextR = matMul(
          [R[0], R[1], R[2], R[3], R[4], R[5], R[6], R[7], R[8]],
          [old.m[0], old.m[1], old.m[2], old.m[3], old.m[4], old.m[5], old.m[6], old.m[7], old.m[8]],
        );
        const nextT: [number, number, number] = [
          clean(R[0] * old.t[0] + R[1] * old.t[1] + R[2] * old.t[2] + t[0]),
          clean(R[3] * old.t[0] + R[4] * old.t[1] + R[5] * old.t[2] + t[1]),
          clean(R[6] * old.t[0] + R[7] * old.t[1] + R[8] * old.t[2] + t[2]),
        ];
        const nextRot = eulerOf(nextR);
        instancesChanged = true;
        return {
          ...inst,
          position: nextT,
          rotation: [nextRot[0], nextRot[1], nextRot[2]] as [number, number, number],
        };
      });
    }
  }
  if (!instancesChanged && !poseChanged) return null;

  const existingRobot = (doc.robot ?? { version: 1 as const }) as RobotSettingsWithPose;
  const nextRobot: RobotSettingsWithPose = { ...existingRobot, version: 1 };
  if (Object.keys(targetAbsolute).length > 0) {
    nextRobot.pose = targetAbsolute;
  } else {
    delete nextRobot.pose;
  }
  return {
    ...doc,
    instances: nextInstances,
    robot: nextRobot,
  };
}

/** A motion (R row-major, then t) followed by a move by `d`, as a column-major 4 × 4. */
export function poseMatrix(m: Motion | undefined, d: readonly number[] | undefined): Float64Array {
  const M = new Float64Array(16);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) M[j * 4 + i] = m ? m.R[i * 3 + j] : i === j ? 1 : 0;
    M[12 + i] = (m ? m.t[i] : 0) + (d ? d[i] : 0);
  }
  M[15] = 1;
  return M;
}

/** The motion of a column-major 4 × 4 (its rotation part row-major, and its move): to move a mesh's copy by it. */
export function motionOf(M: ArrayLike<number>): Motion {
  const R = new Float64Array(9), t = new Float64Array(3);
  for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) R[i * 3 + j] = M[j * 4 + i]; t[i] = M[12 + i]; }
  return { R, t };
}

/** The box of a mesh's positions through a column-major 4 × 4 (exact: every vertex, nothing allocated but the box). */
export function boundsUnder(P: ArrayLike<number>, M: ArrayLike<number>): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < P.length; v += 3) {
    const x = P[v], y = P[v + 1], z = P[v + 2];
    const a = M[0] * x + M[4] * y + M[8] * z + M[12], b = M[1] * x + M[5] * y + M[9] * z + M[13], c = M[2] * x + M[6] * y + M[10] * z + M[14];
    if (a < min[0]) min[0] = a; if (a > max[0]) max[0] = a;
    if (b < min[1]) min[1] = b; if (b > max[1]) max[1] = b;
    if (c < min[2]) min[2] = c; if (c > max[2]) max[2] = c;
  }
  return { min, max };
}

/** An instance's bodies with their boxes as posed (shallow copies: the meshes' arrays are shared), for the explode's middles. */
const posedBoxes = (i: Placed, m: Motion): Placed => {
  const M = poseMatrix(m, undefined);
  return { id: i.id, bodies: i.bodies.map(b => ({ ...b, mesh: { ...b.mesh, bounds: boundsUnder(b.mesh.positions, M) } })) };
};

/**
 * Each moved instance's matrix: its link's motion from the joint values (anchored to the base part when it has
 * solid bodies, or to the grounded/selected base link in pure assemblies), then its explode offset, worked out from
 * the boxes as posed (as the meshes moved by posedInstances and movedBody gave). Instances that neither move nor
 * spread are left out.
 */
export function instancePoses(
  part: readonly BodyResult[],
  instances: readonly Placed[],
  fk: FkResult | null,
  explode: number,
  baseLinkId?: string | null,
  manualOffsets?: ReadonlyMap<string, Vec3> | null,
): Map<string, Float64Array> {
  const groundedIds = instances.filter(i => i.grounded).map(i => i.id);
  const fkMotions = fk
    ? resolveAnchoredInstanceMotions(
        instances.map(i => i.id),
        fk,
        { hasBaseBodies: part.length > 0, baseLinkId, groundedIds },
      )
    : new Map<string, Motion>();
  const motions = new Map<string, Motion>();
  for (const i of instances) {
    const fkM = fkMotions.get(i.id);
    const syncM = i.placementDelta;
    if (fkM && syncM) {
      const combined = composeInto({ R: new Float64Array(9), t: new Float64Array(3) }, fkM, syncM);
      if (isMotionMoved(combined)) motions.set(i.id, combined);
    } else if (fkM) {
      motions.set(i.id, fkM);
    } else if (syncM && isMotionMoved(syncM)) {
      motions.set(i.id, syncM);
    }
  }
  const out = new Map<string, Float64Array>();
  const posedInstances = motions.size ? instances.map(i => { const m = motions.get(i.id); return m ? posedBoxes(i, m) : i; }) : instances;
  const offsets = explode ? computeSafeExplodeOffsets(part, posedInstances, explode, manualOffsets) : null;
  for (const i of instances) {
    const m = motions.get(i.id), d = offsets?.get(i.id);
    if (m || d) out.set(i.id, poseMatrix(m, d));
  }
  return out;
}
