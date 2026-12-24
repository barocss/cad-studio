import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  jointSettingsIn,
  jointSettingsOut,
  type Joint,
  type JointSettings,
  type JointType,
} from '@barocss/cad-model/robot';

/** Actuator control mode stored alongside per-joint limits for URDF/MJCF simulation (#1482). */
export type JointControlMode = 'motor' | 'position' | 'velocity';

/** Extended per-joint settings preserving core `JointSettings` plus actuator dynamics metadata (#1482). */
export interface JointSettingsWithActuator extends JointSettings {
  controlMode?: JointControlMode;
  damping?: number;
  friction?: number;
  mechanicalReduction?: number;
  estopLimit?: number;
}

/** Editable joint limit/dynamics form values in user units (deg / deg/s / N·mm or mm / mm/s / N). */
export interface JointLimitDraft {
  readonly lower: string;
  readonly upper: string;
  readonly velocity: string;
  readonly effort: string;
  readonly controlMode?: '' | JointControlMode;
  readonly damping?: string;
  readonly friction?: string;
  readonly mechanicalReduction?: string;
  readonly estopLimit?: string;
}

export type JointLimitValidationErrorCode =
  | 'not_finite'
  | 'pair_required'
  | 'lower_gte_upper'
  | 'velocity_non_positive'
  | 'effort_non_positive'
  | 'damping_negative'
  | 'friction_negative'
  | 'gear_ratio_non_positive'
  | 'estop_non_positive';

export type JointLimitValidationResult =
  | { readonly ok: true; readonly settings: JointSettingsWithActuator | null }
  | {
      readonly ok: false;
      readonly code: JointLimitValidationErrorCode;
      readonly field: keyof JointLimitDraft;
    };

export interface JointLimitUnits {
  readonly range: '°' | 'mm';
  readonly velocity: '°/s' | 'mm/s';
  readonly effort: 'N·mm' | 'N';
}

export function jointLimitUnitsFor(type: JointType): JointLimitUnits {
  if (type === 'prismatic') {
    return { range: 'mm', velocity: 'mm/s', effort: 'N' };
  }
  return { range: '°', velocity: '°/s', effort: 'N·mm' };
}

/** Sensible default limit values (in user units) shown & pre-filled when a joint has no saved limits yet (#1377). */
export function defaultJointLimitDraftFor(type: JointType): JointLimitDraft {
  if (type === 'prismatic') {
    return { lower: '-50', upper: '50', velocity: '100', effort: '50' };
  }
  return { lower: '-90', upper: '90', velocity: '90', effort: '5000' };
}

function formatDraftNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  const rounded = Math.round(value * 1e6) / 1e6;
  const clean = Math.abs(value - rounded) < 1e-9 ? rounded : value;
  return String(Object.is(clean, -0) ? 0 : clean);
}

/** Build controlled form strings in user units from stored doc.robot.joints or current solved joint.limit. */
export function jointLimitDraftFromJoint(
  joint: Pick<Joint, 'key' | 'type' | 'limit'>,
  doc?: Pick<StudioDoc, 'robot'>,
): JointLimitDraft {
  const stored = doc?.robot?.joints?.[joint.key] as JointSettingsWithActuator | undefined;
  const userValues: JointSettingsWithActuator | undefined = stored
    ?? (joint.limit ? jointSettingsOut(joint.type, joint.limit) : undefined);
  return {
    lower: formatDraftNumber(userValues?.lower),
    upper: formatDraftNumber(userValues?.upper),
    velocity: formatDraftNumber(userValues?.velocity),
    effort: formatDraftNumber(userValues?.effort),
    controlMode: stored?.controlMode ?? '',
    damping: formatDraftNumber(stored?.damping),
    friction: formatDraftNumber(stored?.friction),
    mechanicalReduction: formatDraftNumber(stored?.mechanicalReduction),
    estopLimit: formatDraftNumber(stored?.estopLimit),
  };
}

/**
 * Initial form draft for `JointLimitEditor`: preserves existing saved/solved limits,
 * and pre-fills sensible defaults when a joint has no limits yet so clicking "Save limits"
 * persists real finite limits and clears `LIMITS_MISSING` immediately (#1377).
 */
export function jointLimitEditorInitialDraft(
  joint: Pick<Joint, 'key' | 'type' | 'limit'>,
  doc?: Pick<StudioDoc, 'robot'>,
): JointLimitDraft {
  const existing = jointLimitDraftFromJoint(joint, doc);
  const isEmpty = !existing.lower && !existing.upper && !existing.velocity && !existing.effort;
  if (!isEmpty) return existing;
  const defaults = defaultJointLimitDraftFor(joint.type);
  return {
    ...defaults,
    controlMode: existing.controlMode ?? '',
    damping: existing.damping ?? '',
    friction: existing.friction ?? '',
    mechanicalReduction: existing.mechanicalReduction ?? '',
    estopLimit: existing.estopLimit ?? '',
  };
}

function parseOptionalFinite(raw: string): { ok: true; value: number | undefined } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return { ok: false };
  return { ok: true, value: Object.is(parsed, -0) ? 0 : parsed };
}

/** Validate inline draft values (user units) and produce a canonical JointSettings entry (or null to clear). */
export function validateJointLimitDraft(
  type: JointType,
  draft: JointLimitDraft,
): JointLimitValidationResult {
  const lowerRes = parseOptionalFinite(draft.lower);
  if (!lowerRes.ok) return { ok: false, code: 'not_finite', field: 'lower' };

  const upperRes = parseOptionalFinite(draft.upper);
  if (!upperRes.ok) return { ok: false, code: 'not_finite', field: 'upper' };

  const velocityRes = parseOptionalFinite(draft.velocity);
  if (!velocityRes.ok) return { ok: false, code: 'not_finite', field: 'velocity' };

  const effortRes = parseOptionalFinite(draft.effort);
  if (!effortRes.ok) return { ok: false, code: 'not_finite', field: 'effort' };

  const dampingRes = parseOptionalFinite(draft.damping ?? '');
  if (!dampingRes.ok) return { ok: false, code: 'not_finite', field: 'damping' };

  const frictionRes = parseOptionalFinite(draft.friction ?? '');
  if (!frictionRes.ok) return { ok: false, code: 'not_finite', field: 'friction' };

  const gearRes = parseOptionalFinite(draft.mechanicalReduction ?? '');
  if (!gearRes.ok) return { ok: false, code: 'not_finite', field: 'mechanicalReduction' };

  const estopRes = parseOptionalFinite(draft.estopLimit ?? '');
  if (!estopRes.ok) return { ok: false, code: 'not_finite', field: 'estopLimit' };

  const hasLower = lowerRes.value !== undefined;
  const hasUpper = upperRes.value !== undefined;
  if (hasLower !== hasUpper) {
    return { ok: false, code: 'pair_required', field: hasLower ? 'upper' : 'lower' };
  }
  if (hasLower && hasUpper && lowerRes.value! >= upperRes.value!) {
    return { ok: false, code: 'lower_gte_upper', field: 'upper' };
  }
  if (velocityRes.value !== undefined && velocityRes.value <= 0) {
    return { ok: false, code: 'velocity_non_positive', field: 'velocity' };
  }
  if (effortRes.value !== undefined && effortRes.value <= 0) {
    return { ok: false, code: 'effort_non_positive', field: 'effort' };
  }
  if (dampingRes.value !== undefined && dampingRes.value < 0) {
    return { ok: false, code: 'damping_negative', field: 'damping' };
  }
  if (frictionRes.value !== undefined && frictionRes.value < 0) {
    return { ok: false, code: 'friction_negative', field: 'friction' };
  }
  if (gearRes.value !== undefined && gearRes.value <= 0) {
    return { ok: false, code: 'gear_ratio_non_positive', field: 'mechanicalReduction' };
  }
  if (estopRes.value !== undefined && estopRes.value <= 0) {
    return { ok: false, code: 'estop_non_positive', field: 'estopLimit' };
  }

  const next: JointSettingsWithActuator = {};
  if (hasLower && hasUpper) {
    next.lower = lowerRes.value;
    next.upper = upperRes.value;
  }
  if (velocityRes.value !== undefined) next.velocity = velocityRes.value;
  if (effortRes.value !== undefined) next.effort = effortRes.value;
  if (draft.controlMode === 'motor' || draft.controlMode === 'position' || draft.controlMode === 'velocity') {
    next.controlMode = draft.controlMode;
  }
  if (dampingRes.value !== undefined) next.damping = dampingRes.value;
  if (frictionRes.value !== undefined) next.friction = frictionRes.value;
  if (gearRes.value !== undefined) next.mechanicalReduction = gearRes.value;
  if (estopRes.value !== undefined) next.estopLimit = estopRes.value;

  // Verify unit conversion succeeds cleanly for the target joint type.
  if (Object.keys(next).length > 0) {
    const converted = jointSettingsIn(type, next);
    for (const key of ['lower', 'upper', 'velocity', 'effort'] as const) {
      if (converted[key] !== undefined && !Number.isFinite(converted[key])) {
        return { ok: false, code: 'not_finite', field: key };
      }
    }
    return { ok: true, settings: next };
  }

  return { ok: true, settings: null };
}

/** Immutably writes (or clears) `doc.robot.joints[jointKey]` in user units. */
export function applyJointLimitToDoc(
  doc: StudioDoc,
  jointKey: string,
  settings: JointSettingsWithActuator | null,
): StudioDoc {
  const existingRobot = doc.robot ?? { version: 1 as const };
  const nextJoints: Record<string, JointSettingsWithActuator> = {
    ...((existingRobot.joints ?? {}) as Record<string, JointSettingsWithActuator>),
  };
  if (settings && Object.keys(settings).length > 0) {
    nextJoints[jointKey] = { ...settings };
  } else {
    delete nextJoints[jointKey];
  }
  const nextRobot = { ...existingRobot };
  if (Object.keys(nextJoints).length > 0) {
    nextRobot.joints = nextJoints;
  } else {
    delete nextRobot.joints;
  }
  return { ...doc, robot: nextRobot };
}

/** Clamps a joint's current solver-unit pose value (rad or mm) to updated user-unit limits. */
export function clampJointPoseToSettings(
  type: JointType,
  currentCoreValue: number,
  settings: JointSettings | null,
): number {
  if (!settings || !Number.isFinite(currentCoreValue)) return currentCoreValue;
  const solver = jointSettingsIn(type, settings);
  let next = currentCoreValue;
  if (solver.lower !== undefined && next < solver.lower) next = solver.lower;
  if (solver.upper !== undefined && next > solver.upper) next = solver.upper;
  return Object.is(next, -0) ? 0 : next;
}
