import { canonical } from '@barocss/cad-model/doc';
import {
  buildBoltCircleProfile2D,
  buildHexNutProfile2D,
  buildInvoluteGearProfile2D,
  buildKeywayShaftProfile2D,
  buildParametricSketchProfile2D,
  din6885KeywayForDiameter,
  type BoltCircleProfileParams,
  type HexNutProfileParams,
  type InvoluteGearProfileParams,
  type KeywayShaftProfileParams,
  type ParametricProfileBuildResult,
  type ParametricSketchProfileKind,
  type ParametricSketchProfileSpec,
  type SketchParametricProfileMeta,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { applyShapesToSketch, getSketchShapes } from './sketch2dTransformCore';

export {
  buildBoltCircleProfile2D,
  buildHexNutProfile2D,
  buildInvoluteGearProfile2D,
  buildKeywayShaftProfile2D,
  buildParametricSketchProfile2D,
  din6885KeywayForDiameter,
};
export type {
  BoltCircleProfileParams,
  HexNutProfileParams,
  InvoluteGearProfileParams,
  KeywayShaftProfileParams,
  ParametricProfileBuildResult,
  ParametricSketchProfileKind,
  ParametricSketchProfileSpec,
  SketchParametricProfileMeta,
};

export const PARAMETRIC_PROFILE_KINDS: readonly ParametricSketchProfileKind[] = Object.freeze([
  'involute-gear',
  'bolt-circle',
  'keyway-shaft',
  'hex-nut',
]);

export interface ParametricProfileDraftState {
  readonly kind: ParametricSketchProfileKind;
  readonly mode: 'create' | 'edit';
  /** Original profile metadata when editing an existing parametric profile group. */
  readonly editingMeta?: SketchParametricProfileMeta;
  // Shared placement
  readonly centerX: string;
  readonly centerY: string;
  readonly rotationDeg: string;
  // Involute gear
  readonly module: string;
  readonly teeth: string;
  readonly pressureAngleDeg: string;
  readonly profileShift: string;
  readonly boreDiameter: string;
  readonly keyway: boolean;
  // Bolt circle
  readonly pcd: string;
  readonly holeDiameter: string;
  readonly count: string;
  readonly startAngleDeg: string;
  readonly centerHoleDiameter: string;
  readonly outerDiameter: string;
  readonly skipIndices?: readonly number[];
  // Keyway shaft/hub
  readonly diameter: string;
  readonly keywayMode: 'shaft' | 'hub';
  readonly keyWidth: string;
  readonly keyDepth: string;
  // Hex nut
  readonly acrossFlats: string;
}

export interface SelectedParametricProfileGroup {
  readonly meta: SketchParametricProfileMeta;
  readonly indices: readonly number[];
  readonly primaryIndex: number;
}

function fmtNum(v: number | undefined, fallback = ''): string {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return String(Math.round(v * 1e6) / 1e6);
}

export function createDefaultParametricProfileDraft(
  kind: ParametricSketchProfileKind,
  center: readonly [number, number] = [0, 0],
): ParametricProfileDraftState {
  return {
    kind,
    mode: 'create',
    centerX: fmtNum(center[0], '0'),
    centerY: fmtNum(center[1], '0'),
    rotationDeg: '0',
    // Involute gear defaults (m=2, Z=18, 20°, bore 10mm)
    module: '2',
    teeth: '18',
    pressureAngleDeg: '20',
    profileShift: '0',
    boreDiameter: '10',
    keyway: false,
    // Bolt circle defaults (PCD 40mm, 6x Ø5mm, center bore 16mm, outer flange 56mm)
    pcd: '40',
    holeDiameter: '5',
    count: '6',
    startAngleDeg: '0',
    centerHoleDiameter: '16',
    outerDiameter: '56',
    // Keyway shaft/hub defaults (Ø20mm shaft, DIN 6885 auto width/depth)
    diameter: '20',
    keywayMode: 'shaft',
    keyWidth: '',
    keyDepth: '',
    // Hex nut defaults (M10: AF 17mm, bore 10mm)
    acrossFlats: '17',
  };
}

export function draftFromParametricProfileMeta(meta: SketchParametricProfileMeta): ParametricProfileDraftState {
  const base = createDefaultParametricProfileDraft(meta.kind);
  switch (meta.kind) {
    case 'involute-gear': {
      const p = meta.params as InvoluteGearProfileParams & { readonly pressureAngle?: number; readonly rotation?: number };
      return {
        ...base,
        kind: 'involute-gear',
        mode: 'edit',
        editingMeta: meta,
        centerX: fmtNum(p.center?.[0], '0'),
        centerY: fmtNum(p.center?.[1], '0'),
        rotationDeg: fmtNum(p.rotationDeg ?? p.rotation, '0'),
        module: fmtNum(p.module, '2'),
        teeth: fmtNum(p.teeth, '18'),
        pressureAngleDeg: fmtNum(p.pressureAngleDeg ?? p.pressureAngle, '20'),
        profileShift: fmtNum(p.profileShift, '0'),
        boreDiameter: fmtNum(p.boreDiameter, '0'),
        keyway: Boolean(p.keyway),
      };
    }
    case 'bolt-circle': {
      const p = meta.params as BoltCircleProfileParams & { readonly startAngle?: number };
      const startAngle = p.startAngleDeg ?? p.startAngle;
      return {
        ...base,
        kind: 'bolt-circle',
        mode: 'edit',
        editingMeta: meta,
        centerX: fmtNum(p.center?.[0], '0'),
        centerY: fmtNum(p.center?.[1], '0'),
        rotationDeg: fmtNum(startAngle, '0'),
        pcd: fmtNum(p.pcd, '40'),
        holeDiameter: fmtNum(p.holeDiameter, '5'),
        count: fmtNum(p.count, '6'),
        startAngleDeg: fmtNum(startAngle, '0'),
        centerHoleDiameter: fmtNum(p.centerHoleDiameter, '0'),
        outerDiameter: fmtNum(p.outerDiameter, '0'),
        skipIndices: p.skipIndices ? [...p.skipIndices] : undefined,
      };
    }
    case 'keyway-shaft': {
      const p = meta.params as KeywayShaftProfileParams & { readonly rotation?: number };
      return {
        ...base,
        kind: 'keyway-shaft',
        mode: 'edit',
        editingMeta: meta,
        centerX: fmtNum(p.center?.[0], '0'),
        centerY: fmtNum(p.center?.[1], '0'),
        rotationDeg: fmtNum(p.rotationDeg ?? p.rotation, '0'),
        diameter: fmtNum(p.diameter, '20'),
        keywayMode: p.mode,
        keyWidth: fmtNum(p.keyWidth, ''),
        keyDepth: fmtNum(p.keyDepth, ''),
      };
    }
    case 'hex-nut': {
      const p = meta.params as HexNutProfileParams & { readonly rotation?: number };
      return {
        ...base,
        kind: 'hex-nut',
        mode: 'edit',
        editingMeta: meta,
        centerX: fmtNum(p.center?.[0], '0'),
        centerY: fmtNum(p.center?.[1], '0'),
        rotationDeg: fmtNum(p.rotationDeg ?? p.rotation, '0'),
        acrossFlats: fmtNum(p.acrossFlats, '17'),
        boreDiameter: fmtNum(p.boreDiameter, '0'),
      };
    }
  }
}

function parseRequiredNumber(label: string, raw: string): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: `${label} is required.` };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, error: `${label} must be a finite number.` };
  }
  return { ok: true, value };
}

function parseOptionalNumber(
  label: string,
  raw: string,
  defaultValue?: number,
): { readonly ok: true; readonly value: number | undefined } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: defaultValue };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, error: `${label} must be a finite number.` };
  }
  return { ok: true, value };
}

export function parseParametricProfileDraft(
  draft: ParametricProfileDraftState,
): { readonly ok: true; readonly spec: ParametricSketchProfileSpec } | { readonly ok: false; readonly error: string } {
  const cx = parseOptionalNumber('Center X', draft.centerX, 0);
  if (!cx.ok) return cx;
  const cy = parseOptionalNumber('Center Y', draft.centerY, 0);
  if (!cy.ok) return cy;
  const rot = parseOptionalNumber('Rotation', draft.rotationDeg, 0);
  if (!rot.ok) return rot;
  const center: readonly [number, number] = [cx.value ?? 0, cy.value ?? 0];
  const rotationDeg = rot.value ?? 0;

  switch (draft.kind) {
    case 'involute-gear': {
      const mod = parseRequiredNumber('Module', draft.module);
      if (!mod.ok) return mod;
      const teeth = parseRequiredNumber('Teeth', draft.teeth);
      if (!teeth.ok) return teeth;
      const pa = parseOptionalNumber('Pressure Angle', draft.pressureAngleDeg, 20);
      if (!pa.ok) return pa;
      const shift = parseOptionalNumber('Profile Shift', draft.profileShift, 0);
      if (!shift.ok) return shift;
      const bore = parseOptionalNumber('Bore Diameter', draft.boreDiameter, 0);
      if (!bore.ok) return bore;
      return {
        ok: true,
        spec: {
          kind: 'involute-gear',
          module: mod.value,
          teeth: teeth.value,
          pressureAngleDeg: pa.value,
          profileShift: shift.value,
          boreDiameter: bore.value,
          keyway: draft.keyway,
          center,
          rotationDeg,
        },
      };
    }
    case 'bolt-circle': {
      const pcd = parseRequiredNumber('PCD', draft.pcd);
      if (!pcd.ok) return pcd;
      const hole = parseRequiredNumber('Hole Diameter', draft.holeDiameter);
      if (!hole.ok) return hole;
      const count = parseRequiredNumber('Count', draft.count);
      if (!count.ok) return count;
      const startAngle = parseOptionalNumber('Start Angle', draft.startAngleDeg, rotationDeg);
      if (!startAngle.ok) return startAngle;
      const centerHole = parseOptionalNumber('Center Hole', draft.centerHoleDiameter, 0);
      if (!centerHole.ok) return centerHole;
      const outer = parseOptionalNumber('Outer Diameter', draft.outerDiameter, 0);
      if (!outer.ok) return outer;
      return {
        ok: true,
        spec: {
          kind: 'bolt-circle',
          pcd: pcd.value,
          holeDiameter: hole.value,
          count: count.value,
          startAngleDeg: startAngle.value ?? rotationDeg,
          centerHoleDiameter: centerHole.value,
          outerDiameter: outer.value,
          center,
          ...(draft.skipIndices?.length ? { skipIndices: draft.skipIndices } : {}),
        },
      };
    }
    case 'keyway-shaft': {
      const dia = parseRequiredNumber('Diameter', draft.diameter);
      if (!dia.ok) return dia;
      const kw = parseOptionalNumber('Key Width', draft.keyWidth, undefined);
      if (!kw.ok) return kw;
      const kd = parseOptionalNumber('Key Depth', draft.keyDepth, undefined);
      if (!kd.ok) return kd;
      return {
        ok: true,
        spec: {
          kind: 'keyway-shaft',
          diameter: dia.value,
          mode: draft.keywayMode,
          ...(kw.value !== undefined ? { keyWidth: kw.value } : {}),
          ...(kd.value !== undefined ? { keyDepth: kd.value } : {}),
          center,
          rotationDeg,
        },
      };
    }
    case 'hex-nut': {
      const af = parseRequiredNumber('Across Flats', draft.acrossFlats);
      if (!af.ok) return af;
      const bore = parseOptionalNumber('Bore Diameter', draft.boreDiameter, 0);
      if (!bore.ok) return bore;
      return {
        ok: true,
        spec: {
          kind: 'hex-nut',
          acrossFlats: af.value,
          boreDiameter: bore.value,
          center,
          rotationDeg,
        },
      };
    }
  }
}

/** Strips internal kernel refusal tags (`[VALUE]`, `[TOPOLOGY]`, `[GEOMETRY]`, etc.) for clean user-facing hints. */
export function sanitizeParametricProfileError(raw: string): string {
  return raw
    .replace(/^\s*\[(?:VALUE|TOPOLOGY|GEOMETRY|TOLERANCE|LIMIT|STATE|KERNEL)\]\s*/i, '')
    .trim();
}

export function evaluateParametricProfileDraft(
  draft: ParametricProfileDraftState,
): { readonly ok: true; readonly result: ParametricProfileBuildResult } | { readonly ok: false; readonly error: string } {
  const parsed = parseParametricProfileDraft(draft);
  if (!parsed.ok) return { ok: false, error: sanitizeParametricProfileError(parsed.error) };
  try {
    const result = buildParametricSketchProfile2D(parsed.spec);
    return { ok: true, result };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: sanitizeParametricProfileError(message) };
  }
}

export function sameParametricProfileMeta(
  a: SketchParametricProfileMeta | undefined,
  b: SketchParametricProfileMeta | undefined,
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  return canonical(a) === canonical(b);
}

/**
 * Finds the parametric profile group associated with the currently selected shape(s)
 * (or active `sketch.shape` fallback) in canonical `getSketchShapes(sketch)` order.
 */
export function findSelectedParametricProfileGroup(
  sketch: SketchState,
  selectedShapeIndices: readonly number[] = [],
): SelectedParametricProfileGroup | null {
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) return null;

  let anchorMeta: SketchParametricProfileMeta | undefined;
  let primaryIndex = -1;

  for (const idx of selectedShapeIndices) {
    const sh = shapes[idx];
    if (sh?.parametricProfile) {
      anchorMeta = sh.parametricProfile;
      primaryIndex = idx;
      break;
    }
  }

  if (!anchorMeta && sketch.shape?.parametricProfile) {
    const activeIdx = shapes.indexOf(sketch.shape);
    if (activeIdx >= 0) {
      anchorMeta = sketch.shape.parametricProfile;
      primaryIndex = activeIdx;
    }
  }

  if (!anchorMeta || primaryIndex < 0) return null;

  const indices: number[] = [];
  for (let i = 0; i < shapes.length; i++) {
    if (sameParametricProfileMeta(shapes[i].parametricProfile, anchorMeta)) {
      indices.push(i);
    }
  }

  if (indices.length === 0) return null;
  return {
    meta: anchorMeta,
    indices,
    primaryIndex: indices[0],
  };
}

/**
 * Inserts a newly generated parametric 2D standard profile into the active sketch
 * cleanly so all generated shapes live in canonical `getSketchShapes(nextSketch)` order
 * and record as a single atomic `draftHistory` step.
 */
export function insertParametricProfileIntoSketch(
  sketch: SketchState,
  spec: ParametricSketchProfileSpec,
): {
  readonly ok: true;
  readonly nextSketch: SketchState;
  readonly insertedIndices: readonly number[];
  readonly result: ParametricProfileBuildResult;
} | {
  readonly ok: false;
  readonly error: string;
} {
  let result: ParametricProfileBuildResult;
  try {
    result = buildParametricSketchProfile2D(spec);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const existing = getSketchShapes(sketch);
  const generated: SketchShape[] = sketch.construct
    ? result.shapes.map(sh => ({ ...sh, construction: true as const }))
    : [...result.shapes];

  const startIdx = existing.length;
  const nextShapes = [...existing, ...generated];
  const insertedIndices = generated.map((_, i) => startIdx + i);
  const nextSketch = applyShapesToSketch(
    { ...sketch, tool: 'select' },
    nextShapes,
    startIdx,
  );
  return {
    ok: true,
    nextSketch,
    insertedIndices,
    result,
  };
}

/**
 * Atomically replaces every sibling shape belonging to `originalMeta` with the newly
 * generated `SketchShape[]` for `nextSpec`, preserving all unrelated shapes and their order.
 */
export function replaceParametricProfileInSketch(
  sketch: SketchState,
  originalMeta: SketchParametricProfileMeta,
  nextSpec: ParametricSketchProfileSpec,
): {
  readonly ok: true;
  readonly nextSketch: SketchState;
  readonly replacedIndices: readonly number[];
  readonly result: ParametricProfileBuildResult;
} | {
  readonly ok: false;
  readonly error: string;
} {
  let result: ParametricProfileBuildResult;
  try {
    result = buildParametricSketchProfile2D(nextSpec);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const existing = getSketchShapes(sketch);
  const matchingIndices: number[] = [];
  for (let i = 0; i < existing.length; i++) {
    if (sameParametricProfileMeta(existing[i].parametricProfile, originalMeta)) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length === 0) {
    return { ok: false, error: 'Selected parametric profile group was not found in the active sketch.' };
  }

  const allConstruction = matchingIndices.every(i => Boolean(existing[i].construction));
  const generated: SketchShape[] = allConstruction
    ? result.shapes.map(sh => ({ ...sh, construction: true as const }))
    : [...result.shapes];

  const matchSet = new Set<number>(matchingIndices);
  const insertAt = matchingIndices[0];
  const nextShapes: SketchShape[] = [];
  let inserted = false;
  for (let i = 0; i < existing.length; i++) {
    if (i === insertAt && !inserted) {
      nextShapes.push(...generated);
      inserted = true;
    }
    if (!matchSet.has(i)) {
      nextShapes.push(existing[i]);
    }
  }
  if (!inserted) {
    nextShapes.push(...generated);
  }

  const replacedIndices = generated.map((_, i) => insertAt + i);
  const nextSketch = applyShapesToSketch(
    { ...sketch, tool: 'select' },
    nextShapes,
    insertAt,
  );
  return {
    ok: true,
    nextSketch,
    replacedIndices,
    result,
  };
}
