import {
  validatePhysicalOverride,
  type InertiaTensor6,
  type PartInstance,
  type PhysicalOverride,
  type PhysicalProvenance,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { BASE } from '@barocss/cad-model/assembly';
import {
  forwardKinematics,
  FRAME_NAME,
  framePoses,
  frameTarget,
  solveIk,
  type FrameSettings,
  type IkResult,
  type JointTree,
  type Mat3,
} from '@barocss/cad-model/robot';

export interface RobotFrameDraft {
  readonly name: string;
  readonly link: string;
  readonly kind: 'tool' | 'sensor';
  readonly x: string;
  readonly y: string;
  readonly z: string;
  readonly rx: string;
  readonly ry: string;
  readonly rz: string;
}

export interface RobotFramePreset {
  readonly id: 'tcp' | 'camera' | 'lidar' | 'imu';
  readonly defaultName: string;
  readonly kind: 'tool' | 'sensor';
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
}

export const ROBOT_FRAME_PRESETS: readonly RobotFramePreset[] = Object.freeze([
  { id: 'tcp', defaultName: 'tcp', kind: 'tool', position: [0, 0, 20], rotation: [0, 0, 0] },
  { id: 'camera', defaultName: 'cam_front', kind: 'sensor', position: [0, 0, 25], rotation: [0, 0, 0] },
  { id: 'lidar', defaultName: 'lidar_top', kind: 'sensor', position: [0, 0, 35], rotation: [0, 0, 0] },
  { id: 'imu', defaultName: 'imu_base', kind: 'sensor', position: [0, 0, 10], rotation: [0, 0, 0] },
]);

export type RobotFrameValidationError = 'name_invalid' | 'link_missing' | 'pose_invalid';

export function validateRobotFrameDraft(
  draft: RobotFrameDraft,
): { readonly ok: true; readonly name: string; readonly settings: FrameSettings } | { readonly ok: false; readonly code: RobotFrameValidationError } {
  const name = draft.name.trim();
  if (!name || !FRAME_NAME.test(name)) {
    return { ok: false, code: 'name_invalid' };
  }
  const link = draft.link.trim();
  if (!link) {
    return { ok: false, code: 'link_missing' };
  }
  const nums = [draft.x, draft.y, draft.z, draft.rx, draft.ry, draft.rz].map(raw => {
    const trimmed = raw.trim();
    return trimmed === '' ? 0 : Number(trimmed);
  });
  if (nums.some(n => !Number.isFinite(n))) {
    return { ok: false, code: 'pose_invalid' };
  }
  const clean = (n: number) => (Object.is(n, -0) ? 0 : n);
  return {
    ok: true,
    name,
    settings: {
      link,
      kind: draft.kind,
      position: [clean(nums[0]!), clean(nums[1]!), clean(nums[2]!)],
      rotation: [clean(nums[3]!), clean(nums[4]!), clean(nums[5]!)],
    },
  };
}

export function upsertRobotFrameInDoc(doc: StudioDoc, name: string, settings: FrameSettings): StudioDoc {
  const existingRobot = doc.robot ?? { version: 1 as const };
  const nextFrames: Record<string, FrameSettings> = {
    ...(existingRobot.frames ?? {}),
    [name]: settings,
  };
  return {
    ...doc,
    robot: {
      ...existingRobot,
      frames: nextFrames,
    },
  };
}

export function removeRobotFrameFromDoc(doc: StudioDoc, name: string): StudioDoc {
  if (!doc.robot?.frames || !(name in doc.robot.frames)) return doc;
  const nextFrames: Record<string, FrameSettings> = { ...doc.robot.frames };
  delete nextFrames[name];
  const nextRobot = { ...doc.robot };
  if (Object.keys(nextFrames).length > 0) {
    nextRobot.frames = nextFrames;
  } else {
    delete nextRobot.frames;
  }
  return { ...doc, robot: nextRobot };
}

/** Returns true when `linkId` is reachable from the kinematic base through at least one non-fixed joint. */
export function isMovableRobotLink(tree: JointTree, linkId: string): boolean {
  if (!linkId || linkId === tree.base) return false;
  let current = linkId;
  const visited = new Set<string>();
  while (current && current !== tree.base && !visited.has(current)) {
    visited.add(current);
    const joint = tree.joints.find(j => j.child === current);
    if (!joint) return false;
    if (joint.type !== 'fixed') return true;
    current = joint.parent;
  }
  return false;
}

/** Pick the default end-effector link (deepest movable non-dummy link in the kinematic tree, #1526). */
export function deepestRobotLink(tree: JointTree): string {
  const depth = (linkId: string): number => {
    const visited = new Set<string>();
    let cur = linkId;
    let d = 0;
    while (cur && !visited.has(cur)) {
      visited.add(cur);
      const joint = tree.joints.find(j => j.child === cur);
      if (!joint) break;
      d += 1;
      cur = joint.parent;
    }
    return d;
  };
  if (!tree.links.length) return BASE;
  const realLinks = tree.links.filter(l => l.part !== null);
  const movableLinks = realLinks.filter(l => isMovableRobotLink(tree, l.id));
  const pool = movableLinks.length > 0 ? movableLinks : realLinks.length > 0 ? realLinks : tree.links;
  return pool.reduce((best, l) => (depth(l.id) > depth(best.id) ? l : best), pool[0]!).id;
}

/**
 * Picks the default IK target key (`frame:<name>` or `link:<id>`):
 * prefers a tool/sensor frame attached to a movable link; otherwise selects the distal movable link (#1526).
 */
export function defaultMovableIkTarget(tree: JointTree): string {
  const movableFrame = (tree.frames ?? []).find(f => isMovableRobotLink(tree, f.link));
  if (movableFrame) return `frame:${movableFrame.name}`;
  return `link:${deepestRobotLink(tree)}`;
}

/** Localizes common kernel IK refusal messages such as `"nothing moves base"` (#1526). */
export function localizeIkErrorMessage(
  raw: string,
  t: (key: 'jointsPanel.ik.errorFixedBase') => string,
): string {
  const cleaned = raw.replace(/^\[[A-Z_]+\]\s*/, '').trim();
  if (/nothing moves\b/i.test(cleaned)) {
    return t('jointsPanel.ik.errorFixedBase');
  }
  return cleaned;
}

const IDENTITY_ROT_F64 = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** Reads the current world position [x, y, z] in mm of a link or named tool/sensor frame at `currentPose`. */
export function readCurrentTcpWorldMm(
  tree: JointTree,
  targetRef: { readonly kind: 'frame'; readonly name: string } | { readonly kind: 'link'; readonly id: string },
  currentPose: Readonly<Record<string, number>>,
): readonly [number, number, number] | null {
  try {
    const fk = forwardKinematics(tree, currentPose);
    if (targetRef.kind === 'frame') {
      const poses = framePoses(tree, fk.motions);
      const fp = poses.get(targetRef.name);
      if (fp) return [fp.o[0], fp.o[1], fp.o[2]];
      const rawFrame = tree.frames?.find(f => f.name === targetRef.name);
      return rawFrame ? [rawFrame.o[0], rawFrame.o[1], rawFrame.o[2]] : null;
    }
    const ownOrigin = tree.joints.find(j => j.child === targetRef.id)?.origin ?? [0, 0, 0];
    const motion = fk.motions.get(targetRef.id);
    if (!motion) return [ownOrigin[0], ownOrigin[1], ownOrigin[2]];
    const R = motion.R;
    const t = motion.t;
    return [
      R[0] * ownOrigin[0] + R[1] * ownOrigin[1] + R[2] * ownOrigin[2] + t[0],
      R[3] * ownOrigin[0] + R[4] * ownOrigin[1] + R[5] * ownOrigin[2] + t[1],
      R[6] * ownOrigin[0] + R[7] * ownOrigin[1] + R[8] * ownOrigin[2] + t[2],
    ];
  } catch {
    return null;
  }
}

export type AssemblyIkSolveOutcome =
  | { readonly ok: true; readonly result: IkResult }
  | { readonly ok: false; readonly message: string };

/**
 * Solves inverse kinematics on the live assembly JointTree for a target world `(X, Y, Z)` mm
 * on either a named Tool/Sensor frame or a link's joint origin.
 */
export function solveAssemblyTcpIk(
  tree: JointTree,
  options: {
    readonly targetRef: { readonly kind: 'frame'; readonly name: string } | { readonly kind: 'link'; readonly id: string };
    readonly targetMm: readonly [number, number, number];
    readonly mode?: 'position' | 'pose';
    readonly currentPose?: Readonly<Record<string, number>>;
  },
): AssemblyIkSolveOutcome {
  const [tx, ty, tz] = options.targetMm;
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) {
    return { ok: false, message: 'Target XYZ coordinates must be finite numbers (mm).' };
  }
  const mode = options.mode ?? 'position';
  const targetRef = options.targetRef;
  try {
    if (targetRef.kind === 'frame') {
      const target = frameTarget(
        tree,
        targetRef.name,
        { R: IDENTITY_ROT_F64, t: new Float64Array([tx, ty, tz]) },
        mode,
      );
      const result = solveIk(tree, target, options.currentPose);
      return { ok: true, result };
    }
    const linkId = targetRef.id;
    const ownOrigin = tree.joints.find(j => j.child === linkId)?.origin ?? [0, 0, 0];
    // For a link with tool point = ownOrigin, Motion { R: I, t: target - ownOrigin } moves ownOrigin -> target.
    const result = solveIk(
      tree,
      {
        link: linkId,
        tool: ownOrigin,
        motion: {
          R: IDENTITY_ROT_F64,
          t: new Float64Array([tx - ownOrigin[0], ty - ownOrigin[1], tz - ownOrigin[2]]),
        },
        mode,
      },
      options.currentPose,
    );
    return { ok: true, result };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message.replace(/^\[[A-Z_]+\]\s*/, '') : String(error),
    };
  }
}

/** Extracts the 6 symmetric SI inertia components `[Ixx, Iyy, Izz, Ixy, Ixz, Iyz]` (kg·m²) from a row-major 3×3 Mat3. */
export function extractInertiaTensor6(inertia: Mat3): InertiaTensor6 {
  return [inertia[0], inertia[4], inertia[8], inertia[1], inertia[2], inertia[5]];
}

export interface LinkInertiaOverrideDraft {
  readonly massKg: string;
  readonly comX: string;
  readonly comY: string;
  readonly comZ: string;
  readonly ixx: string;
  readonly iyy: string;
  readonly izz: string;
  readonly ixy: string;
  readonly ixz: string;
  readonly iyz: string;
  readonly provenance: PhysicalProvenance;
}

export function validateLinkInertiaOverrideDraft(
  draft: LinkInertiaOverrideDraft,
): { readonly ok: true; readonly override: PhysicalOverride } | { readonly ok: false; readonly message: string } {
  const massKg = Number(draft.massKg.trim());
  const com = [draft.comX, draft.comY, draft.comZ].map(s => (s.trim() === '' ? 0 : Number(s.trim())));
  const tensor = [draft.ixx, draft.iyy, draft.izz, draft.ixy, draft.ixz, draft.iyz].map(s =>
    s.trim() === '' ? 0 : Number(s.trim()),
  );
  if (!Number.isFinite(massKg) || massKg <= 0) {
    return { ok: false, message: 'Mass (kg) must be a positive finite number.' };
  }
  if (com.some(v => !Number.isFinite(v)) || tensor.some(v => !Number.isFinite(v))) {
    return { ok: false, message: 'CoM and inertia tensor components must be finite numbers.' };
  }
  const hasAnyInertia = tensor.some(v => v !== 0);
  const candidate: PhysicalOverride = {
    massKg,
    centerOfMassLocal: [com[0]!, com[1]!, com[2]!],
    ...(hasAnyInertia
      ? { inertiaTensorLocal: [tensor[0]!, tensor[1]!, tensor[2]!, tensor[3]!, tensor[4]!, tensor[5]!] as InertiaTensor6 }
      : {}),
    provenance: draft.provenance,
  };
  const issues = validatePhysicalOverride(candidate);
  if (issues.length > 0) {
    return { ok: false, message: issues[0]!.message };
  }
  return { ok: true, override: candidate };
}

/** Immutably sets or clears `physicalOverride` on an assembly instance in `doc.instances`. */
export function applyLinkPhysicalOverrideToDoc(
  doc: StudioDoc,
  instanceId: string,
  override: PhysicalOverride | null,
): StudioDoc {
  if (!doc.instances?.length) return doc;
  let changed = false;
  const nextInstances: PartInstance[] = doc.instances.map(inst => {
    if (inst.id !== instanceId) return inst;
    changed = true;
    const next: PartInstance = { ...inst };
    if (override) {
      next.physicalOverride = override;
    } else {
      delete next.physicalOverride;
    }
    return next;
  });
  return changed ? { ...doc, instances: nextInstances } : doc;
}
