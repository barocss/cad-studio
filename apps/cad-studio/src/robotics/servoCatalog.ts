import { emptyDoc, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { freshPartId, revisionOf } from '@barocss/cad-model/assembly';
import type { JointSettings } from '@barocss/cad-model/robot';
import { computeNonOverlappingInsertPosition } from '../app/studioPartInsertion';
import { t, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

/** Exact conversion factor from kg·cm to N·mm (1 kgf = 9.80665 N, 1 cm = 10 mm). */
export const KG_CM_TO_N_MM = 98.0665;

export interface HobbyServoSpec {
  readonly id: string;
  readonly label: string;
  readonly category: 'micro' | 'standard' | 'high-torque';
  readonly bodyWidthMm: number;
  readonly bodyLengthMm: number;
  readonly bodyHeightMm: number;
  readonly mountingEarSpanMm: number;
  readonly shaftOffsetMm: number;
  readonly stallTorqueKgCm: number;
  /** No-load transit speed in seconds per 60° (datasheet rating at nominal voltage). */
  readonly noLoadSpeedSecPer60Deg: number;
  /** Mechanical travel range in degrees `[lower, upper]`. */
  readonly rangeDeg: readonly [number, number];
  readonly massG: number;
}

export interface ServoBracketDraft {
  readonly servoId: string;
  readonly partName: string;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly wallThicknessMm: number;
  readonly clearanceMm: number;
  readonly mateReady: true;
  readonly suggestedMountFace: 'bottom' | 'front';
}

export interface ServoBracketOptions {
  readonly wallThicknessMm?: number;
  readonly clearanceMm?: number;
  readonly mountFace?: 'bottom' | 'front';
}

export type ServoBracketDraftResult =
  | { readonly ok: true; readonly draft: ServoBracketDraft }
  | { readonly ok: false; readonly errorKey: StudioMessageKey; readonly error: string };

export const SERVO_BRACKET_WALL_BOUNDS = Object.freeze({
  min: 1.2,
  max: 50,
  default: 2.5,
});

export const SERVO_BRACKET_CLEARANCE_BOUNDS = Object.freeze({
  min: 0.1,
  max: 20,
  default: 0.3,
});

export const HOBBY_SERVO_CATALOG: readonly HobbyServoSpec[] = Object.freeze([
  {
    id: 'micro-9g',
    label: 'Micro 9g Servo',
    category: 'micro',
    bodyWidthMm: 12.2,
    bodyLengthMm: 22.8,
    bodyHeightMm: 22.7,
    mountingEarSpanMm: 32.2,
    shaftOffsetMm: 6.1,
    stallTorqueKgCm: 1.8,
    noLoadSpeedSecPer60Deg: 0.12,
    rangeDeg: [-90, 90],
    massG: 9,
  },
  {
    id: 'metal-micro-13g',
    label: 'Metal-Gear Micro 13g Servo',
    category: 'micro',
    bodyWidthMm: 12.5,
    bodyLengthMm: 23.0,
    bodyHeightMm: 24.5,
    mountingEarSpanMm: 32.5,
    shaftOffsetMm: 6.2,
    stallTorqueKgCm: 3.5,
    noLoadSpeedSecPer60Deg: 0.11,
    rangeDeg: [-90, 90],
    massG: 13.4,
  },
  {
    id: 'standard-55g',
    label: 'Standard 55g Servo',
    category: 'standard',
    bodyWidthMm: 20.0,
    bodyLengthMm: 40.7,
    bodyHeightMm: 39.5,
    mountingEarSpanMm: 54.0,
    shaftOffsetMm: 10.0,
    stallTorqueKgCm: 11.0,
    noLoadSpeedSecPer60Deg: 0.16,
    rangeDeg: [-90, 90],
    massG: 55,
  },
  {
    id: 'high-torque-64g',
    label: 'High-Torque Metal 64g Servo',
    category: 'high-torque',
    bodyWidthMm: 20.2,
    bodyLengthMm: 40.8,
    bodyHeightMm: 40.5,
    mountingEarSpanMm: 55.0,
    shaftOffsetMm: 10.1,
    stallTorqueKgCm: 25.0,
    noLoadSpeedSecPer60Deg: 0.15,
    rangeDeg: [-90, 90],
    massG: 64,
  },
]);

/**
 * Converts a hobby servo datasheet spec into user-unit revolute `JointSettings`
 * (`lower`/`upper` in deg, `effort` in N·mm via `kg·cm × 98.0665`, `velocity` in °/s via `60 / secPer60Deg`).
 */
export function servoSpecToJointSettings(servo: HobbyServoSpec): JointSettings {
  const effort = Math.round(servo.stallTorqueKgCm * KG_CM_TO_N_MM * 10) / 10;
  const velocity = Math.round((60 / servo.noLoadSpeedSecPer60Deg) * 10) / 10;
  return {
    lower: servo.rangeDeg[0],
    upper: servo.rangeDeg[1],
    effort,
    velocity,
  };
}

/** Filters the built-in servo catalog by category and/or minimum stall torque. */
export function filterServoCatalog(
  filter: {
    readonly category?: HobbyServoSpec['category'];
    readonly minTorqueKgCm?: number;
    readonly query?: string;
  } = {},
  locale: StudioLocale = 'en',
): readonly HobbyServoSpec[] {
  if (
    filter.minTorqueKgCm !== undefined &&
    (!Number.isFinite(filter.minTorqueKgCm) || filter.minTorqueKgCm < 0)
  ) {
    throw new RangeError(t(locale, 'servoCatalog.error.minTorqueInvalid'));
  }
  const q = filter.query?.trim().toLowerCase() ?? '';
  return HOBBY_SERVO_CATALOG.filter(servo => {
    if (filter.category && servo.category !== filter.category) return false;
    if (filter.minTorqueKgCm !== undefined && servo.stallTorqueKgCm < filter.minTorqueKgCm) return false;
    if (q && !servo.label.toLowerCase().includes(q) && !servo.id.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Finds a servo specification by ID. */
export function findServoById(servoId: string): HobbyServoSpec | undefined {
  return HOBBY_SERVO_CATALOG.find(s => s.id === servoId);
}

/** Resolves a localized display label for a built-in hobby servo specification. */
export function localizeServoLabel(servo: Pick<HobbyServoSpec, 'id' | 'label'>, locale: StudioLocale = 'en'): string {
  const key = `servoCatalog.item.${servo.id}` as StudioMessageKey;
  const translated = t(locale, key);
  return translated && translated !== key ? translated : servo.label;
}

/**
 * Validates and builds a mate-ready mounting bracket draft payload for a selected hobby servo.
 * Rejects invalid, zero, negative, non-finite, or oversized inputs explicitly instead of clamping.
 */
export function buildServoBracketDraftResult(
  servoId: string,
  options: ServoBracketOptions = {},
  locale: StudioLocale = 'en',
): ServoBracketDraftResult {
  const servo = findServoById(servoId);
  if (!servo) {
    const errorKey: StudioMessageKey = 'servoCatalog.error.notFound';
    return { ok: false, errorKey, error: t(locale, errorKey) };
  }

  const wallThicknessMm = options.wallThicknessMm ?? SERVO_BRACKET_WALL_BOUNDS.default;
  if (!Number.isFinite(wallThicknessMm) || wallThicknessMm <= 0) {
    const errorKey: StudioMessageKey = 'servoCatalog.error.wallThicknessInvalid';
    return { ok: false, errorKey, error: t(locale, errorKey) };
  }
  if (wallThicknessMm < SERVO_BRACKET_WALL_BOUNDS.min || wallThicknessMm > SERVO_BRACKET_WALL_BOUNDS.max) {
    const errorKey: StudioMessageKey = 'servoCatalog.error.wallThicknessRange';
    return {
      ok: false,
      errorKey,
      error: t(locale, errorKey, { min: SERVO_BRACKET_WALL_BOUNDS.min, max: SERVO_BRACKET_WALL_BOUNDS.max }),
    };
  }

  const clearanceMm = options.clearanceMm ?? SERVO_BRACKET_CLEARANCE_BOUNDS.default;
  if (!Number.isFinite(clearanceMm) || clearanceMm <= 0) {
    const errorKey: StudioMessageKey = 'servoCatalog.error.clearanceInvalid';
    return { ok: false, errorKey, error: t(locale, errorKey) };
  }
  if (clearanceMm < SERVO_BRACKET_CLEARANCE_BOUNDS.min || clearanceMm > SERVO_BRACKET_CLEARANCE_BOUNDS.max) {
    const errorKey: StudioMessageKey = 'servoCatalog.error.clearanceRange';
    return {
      ok: false,
      errorKey,
      error: t(locale, errorKey, { min: SERVO_BRACKET_CLEARANCE_BOUNDS.min, max: SERVO_BRACKET_CLEARANCE_BOUNDS.max }),
    };
  }

  return {
    ok: true,
    draft: {
      servoId: servo.id,
      partName: `${servo.label} Bracket`,
      widthMm: Math.round((servo.bodyWidthMm + clearanceMm * 2 + wallThicknessMm * 2) * 100) / 100,
      depthMm: Math.round((servo.mountingEarSpanMm + wallThicknessMm * 2) * 100) / 100,
      heightMm: Math.round((servo.bodyHeightMm + wallThicknessMm) * 100) / 100,
      wallThicknessMm,
      clearanceMm,
      mateReady: true,
      suggestedMountFace: options.mountFace ?? 'bottom',
    },
  };
}

/** Convenience wrapper returning the validated bracket draft, or null if servo is unknown; throws RangeError on invalid dimensions. */
export function buildServoBracketDraft(
  servoId: string,
  options: ServoBracketOptions = {},
  locale: StudioLocale = 'en',
): ServoBracketDraft | null {
  const result = buildServoBracketDraftResult(servoId, options, locale);
  if (!result.ok) {
    if (result.errorKey === 'servoCatalog.error.notFound') return null;
    throw new RangeError(result.error);
  }
  return result.draft;
}

/** Builds a valid parametric 3D solid `StudioDoc` for a servo mounting bracket (#1483). */
export function buildServoBracketDoc(draft: ServoBracketDraft): StudioDoc {
  const halfW = Math.round((draft.widthMm / 2) * 1000) / 1000;
  const halfD = Math.round((draft.depthMm / 2) * 1000) / 1000;
  const pts: [number, number][] = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ];
  let partDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'polygon',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    points: pts,
  });
  partDoc = withNode(partDoc, {
    kind: 'extrude',
    sketch: 0,
    height: draft.heightMm,
  });
  return {
    ...partDoc,
    bodies: {
      b0: { name: draft.partName },
    },
  };
}

/** Builds a mate-ready `PartInstance` for a servo mounting bracket placed without overlap in `doc` (#1483). */
export function buildServoBracketInstance(doc: StudioDoc, draft: ServoBracketDraft): PartInstance {
  const partDoc = buildServoBracketDoc(draft);
  const placement = computeNonOverlappingInsertPosition({
    rootBodies: [],
    instanceBodies: new Map(),
    existingInstances: doc.instances ?? [],
  });
  const taken = new Set((doc.instances ?? []).map(i => i.id));
  let idx = 1;
  while (taken.has(`servo_bracket${idx}`)) idx++;
  return {
    id: `servo_bracket${idx}`,
    name: draft.partName,
    doc: partDoc,
    position: placement,
    rotation: [0, 0, 0],
    part: {
      id: freshPartId(doc),
      rev: revisionOf(partDoc),
      source: `servo-catalog:${draft.servoId}`,
    },
  };
}
