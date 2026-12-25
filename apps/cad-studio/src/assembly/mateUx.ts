import type { PartInstance } from '@barocss/cad-model/doc';
import { hostOf } from '@barocss/cad-model/engine';
import { BASE, previewMatrix, type FaceTable, type Freedom, type Mate, type MateKind, type MateRef, type Problem } from '@barocss/cad-model/assembly';
import type { Vec3 } from '@barocss/cad-model/engine';

/** Mate kind selectable in the Add Mate dropdown, including 1-DOF Revolute & Slider presets (#1377) and Parallel & Perpendicular (#1625). */
export type MateDraftKind = MateKind | 'auto' | 'revolute' | 'slider' | 'parallel' | 'perpendicular';

export interface FaceOptionLabel {
  readonly id: string;
  readonly label: string;
}

/**
 * Builds human-readable dropdown labels for a part's face table.
 * Hides raw kernel topology IDs (e.g. `n1.side0`, `face17`) by default, appending a clean ordinal
 * suffix (`#1`, `#2`, ...) only when two faces share the same human label.
 */
export function formatFaceOptionLabels(
  entries: readonly string[],
  table: FaceTable | undefined,
  labelOf: (name: string, table: FaceTable | undefined) => string,
  showTechnicalIds = false,
): FaceOptionLabel[] {
  const baseLabels = entries.map(id => labelOf(id, table));
  const counts = new Map<string, number>();
  for (const label of baseLabels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return entries.map((id, index) => {
    const base = baseLabels[index]!;
    const total = counts.get(base) ?? 1;
    let display = base;
    if (total > 1) {
      const next = (seen.get(base) ?? 0) + 1;
      seen.set(base, next);
      display = `${base} #${next}`;
    }
    if (showTechnicalIds) display = `${display} · ${id}`;
    return { id, label: display };
  });
}

export type MatePrereqSeverity = 'ready' | 'warn' | 'missing';

export interface MatePrereqCheck {
  readonly id: string;
  readonly met: boolean;
  readonly messageKey:
    | 'mate.prereq.gearAxesMet'
    | 'mate.prereq.gearAxesMissing'
    | 'mate.prereq.gearSupportTip'
    | 'mate.prereq.rackPinionAxisMet'
    | 'mate.prereq.rackPinionAxisMissing'
    | 'mate.prereq.rackLinearMet'
    | 'mate.prereq.rackLinearMissing'
    | 'mate.prereq.slotFaceMet'
    | 'mate.prereq.slotFaceMissing'
    | 'mate.prereq.slotPinMet'
    | 'mate.prereq.slotPinMissing';
  readonly vars?: Record<string, string | number>;
}

export interface MatePrereqReport {
  readonly kind: 'gear' | 'rack-pinion' | 'slot';
  readonly severity: MatePrereqSeverity;
  readonly checks: readonly MatePrereqCheck[];
}

/**
 * Evaluates causal geometric/kinematic prerequisites for advanced mechanical mates
 * (`gear`, `rack-pinion`, `slot`) so users immediately see what geometry or support mate is needed
 * before clicking faces blindly.
 */
export function evaluateMatePrerequisites(
  kind: MateDraftKind,
  tableFor: (part: string) => FaceTable | undefined,
  instances: readonly PartInstance[],
  mates: readonly Mate[],
): MatePrereqReport | null {
  if (kind !== 'gear' && kind !== 'rack-pinion' && kind !== 'slot') return null;

  const partIds = [BASE, ...instances.map(i => i.id)];
  let partsWithCylinder = 0;
  let partsWithLinearOrPlane = 0;
  let slotFaceCount = 0;

  for (const part of partIds) {
    const table = tableFor(part);
    if (!table) continue;
    let hasCyl = false;
    let hasLin = false;
    for (const face of Object.values(table)) {
      if (!face) continue;
      if (face.kind === 'cylinder' || face.kind === 'circle') hasCyl = true;
      if (face.kind === 'line' || face.kind === 'plane' || face.kind === 'slot') hasLin = true;
      if (face.kind === 'slot') slotFaceCount += 1;
    }
    if (hasCyl) partsWithCylinder += 1;
    if (hasLin) partsWithLinearOrPlane += 1;
  }

  if (kind === 'gear') {
    const hasTwoAxes = partsWithCylinder >= 2;
    const rotarySupportCount = mates.filter(m => m.kind === 'concentric' || m.kind === 'cylindrical').length;
    const checks: MatePrereqCheck[] = [
      hasTwoAxes
        ? { id: 'gear-axes', met: true, messageKey: 'mate.prereq.gearAxesMet', vars: { count: partsWithCylinder } }
        : { id: 'gear-axes', met: false, messageKey: 'mate.prereq.gearAxesMissing', vars: { count: partsWithCylinder } },
      { id: 'gear-support', met: rotarySupportCount >= 1, messageKey: 'mate.prereq.gearSupportTip', vars: { count: rotarySupportCount } },
    ];
    return {
      kind,
      severity: !hasTwoAxes ? 'missing' : rotarySupportCount >= 1 ? 'ready' : 'warn',
      checks,
    };
  }

  if (kind === 'rack-pinion') {
    const hasPinion = partsWithCylinder >= 1;
    const hasRack = partsWithLinearOrPlane >= 2 || (partsWithLinearOrPlane >= 1 && instances.length >= 1);
    const checks: MatePrereqCheck[] = [
      hasPinion
        ? { id: 'rp-pinion', met: true, messageKey: 'mate.prereq.rackPinionAxisMet', vars: { count: partsWithCylinder } }
        : { id: 'rp-pinion', met: false, messageKey: 'mate.prereq.rackPinionAxisMissing' },
      hasRack
        ? { id: 'rp-rack', met: true, messageKey: 'mate.prereq.rackLinearMet' }
        : { id: 'rp-rack', met: false, messageKey: 'mate.prereq.rackLinearMissing' },
    ];
    return {
      kind,
      severity: !hasPinion || !hasRack ? 'missing' : 'ready',
      checks,
    };
  }

  // kind === 'slot'
  const hasSlot = slotFaceCount > 0;
  const hasPin = partsWithCylinder >= 1;
  const checks: MatePrereqCheck[] = [
    hasSlot
      ? { id: 'slot-face', met: true, messageKey: 'mate.prereq.slotFaceMet', vars: { count: slotFaceCount } }
      : { id: 'slot-face', met: false, messageKey: 'mate.prereq.slotFaceMissing' },
    hasPin
      ? { id: 'slot-pin', met: true, messageKey: 'mate.prereq.slotPinMet', vars: { count: partsWithCylinder } }
      : { id: 'slot-pin', met: false, messageKey: 'mate.prereq.slotPinMissing' },
  ];
  return {
    kind,
    severity: !hasSlot ? 'missing' : !hasPin ? 'warn' : 'ready',
    checks,
  };
}

export type InstanceDofKind = 'grounded' | 'full' | 'under' | 'conflict';

export interface InstanceDofBadge {
  readonly code: string;
  /** Human-readable non-negative label shared by badges, solver readouts, and joint panels. */
  readonly displayLabel: string;
  readonly kind: InstanceDofKind;
  readonly dof: number;
  readonly slides: number;
  readonly turns: number;
  /** IDs of conflicting mates when `kind === 'conflict'`. */
  readonly conflictMateIds?: readonly string[];
}

export interface UnifiedDofSummary {
  readonly label: string;
  readonly remainingDof: number;
  readonly slides: number;
  readonly turns: number;
  readonly isOverConstrained: boolean;
  readonly conflictMateIds: readonly string[];
}

/**
 * Computes the single-source tree DOF badge for a top-level placed part:
 * - `(f)`: grounded / fixed in place
 * - `(0)`: fully constrained by mates (0 slides, 0 turns)
 * - `(-N)`: under-constrained with N remaining degrees of freedom (unmated free part = `(-6)`)
 * - `(!)`: over-constrained or participating in an unsolved mate conflict (with `conflictMateIds`)
 *
 * UI surfaces that display numeric DOF counts should read `displayLabel` or `summarizeInstanceDof()`
 * so internal negative badge codes are never presented as negative freedom values.
 */
export function computeInstanceDofBadge(
  inst: Pick<PartInstance, 'id' | 'grounded'>,
  freedom: Readonly<Record<string, Freedom>> | undefined,
  problems: readonly Problem[] | undefined,
  mates: readonly Mate[] | undefined,
): InstanceDofBadge {
  if (inst.grounded) {
    return { code: '(f)', displayLabel: 'Fixed', kind: 'grounded', dof: 0, slides: 0, turns: 0 };
  }
  const mateList = mates ?? [];
  const problemIds = new Set((problems ?? []).map(p => p.mate));
  const conflictMateIds = mateList
    .filter(m => problemIds.has(m.id) && (hostOf(m.a.part) === inst.id || hostOf(m.b.part) === inst.id))
    .map(m => m.id);
  if (conflictMateIds.length > 0) {
    return { code: '(!)', displayLabel: 'Over-constrained', kind: 'conflict', dof: 0, slides: 0, turns: 0, conflictMateIds };
  }
  const f = freedom?.[inst.id];
  if (f) {
    const slides = Math.max(0, f.slides);
    const turns = Math.max(0, f.turns);
    const dof = slides + turns;
    if (dof === 0) {
      return { code: '(0)', displayLabel: '0 DOF', kind: 'full', dof: 0, slides: 0, turns: 0 };
    }
    return { code: `(-${dof})`, displayLabel: `${dof} DOF`, kind: 'under', dof, slides, turns };
  }
  const attachedMates = mateList.filter(m => hostOf(m.b.part) === inst.id).map(m => m.id);
  if (attachedMates.length > 0) {
    return { code: '(!)', displayLabel: 'Over-constrained', kind: 'conflict', dof: 0, slides: 0, turns: 0, conflictMateIds: attachedMates };
  }
  return { code: '(-6)', displayLabel: '6 DOF', kind: 'under', dof: 6, slides: 3, turns: 3 };
}

/** Projects an `InstanceDofBadge` into the unified non-negative summary for solver & joint panels. */
export function summarizeInstanceDof(badge: InstanceDofBadge): UnifiedDofSummary {
  const remainingDof = Math.max(0, badge.dof);
  const conflictMateIds = badge.conflictMateIds ?? [];
  if (badge.kind === 'conflict') {
    const suffix = conflictMateIds.length > 0 ? ` (${conflictMateIds.join(', ')})` : '';
    return {
      label: `Over-constrained${suffix}`,
      remainingDof: 0,
      slides: 0,
      turns: 0,
      isOverConstrained: true,
      conflictMateIds,
    };
  }
  return {
    label: badge.displayLabel,
    remainingDof,
    slides: Math.max(0, badge.slides),
    turns: Math.max(0, badge.turns),
    isOverConstrained: false,
    conflictMateIds: [],
  };
}

export type MateMotionGroup = 'fixed' | 'rotary' | 'linear' | 'transmission';

export interface MateKindSpec {
  readonly kind: MateKind;
  readonly group: MateMotionGroup;
  /** Typical remaining degrees of freedom introduced by this mate between two free parts. */
  readonly remainingDof: number;
  readonly slides: number;
  readonly turns: number;
}

export interface MateCandidate extends MateKindSpec {
  readonly recommended: boolean;
  readonly reason: string;
}

const MATE_KIND_SPECS: readonly MateKindSpec[] = Object.freeze([
  // Fixed / positioning
  { kind: 'fastened', group: 'fixed', remainingDof: 0, slides: 0, turns: 0 },
  { kind: 'lock', group: 'fixed', remainingDof: 0, slides: 0, turns: 0 },
  { kind: 'coincident', group: 'fixed', remainingDof: 3, slides: 2, turns: 1 },
  { kind: 'distance', group: 'fixed', remainingDof: 3, slides: 2, turns: 1 },
  { kind: 'angle', group: 'fixed', remainingDof: 4, slides: 3, turns: 1 },
  { kind: 'tangent', group: 'fixed', remainingDof: 4, slides: 2, turns: 2 },
  // Rotary
  { kind: 'concentric', group: 'rotary', remainingDof: 2, slides: 1, turns: 1 },
  { kind: 'ball', group: 'rotary', remainingDof: 3, slides: 0, turns: 3 },
  { kind: 'universal', group: 'rotary', remainingDof: 2, slides: 0, turns: 2 },
  // Linear / guided
  { kind: 'cylindrical', group: 'linear', remainingDof: 2, slides: 1, turns: 1 },
  { kind: 'slot', group: 'linear', remainingDof: 2, slides: 1, turns: 1 },
  { kind: 'path', group: 'linear', remainingDof: 1, slides: 1, turns: 0 },
  // Transmission / coupled motion
  { kind: 'gear', group: 'transmission', remainingDof: 1, slides: 0, turns: 1 },
  { kind: 'rack-pinion', group: 'transmission', remainingDof: 1, slides: 1, turns: 0 },
  { kind: 'screw', group: 'transmission', remainingDof: 1, slides: 0, turns: 1 },
  { kind: 'cam', group: 'transmission', remainingDof: 1, slides: 0, turns: 1 },
]);

/** Groups all supported mate kinds by desired motion category with remaining DOF metadata. */
export function groupMateKindsByMotion(): Record<MateMotionGroup, readonly MateKindSpec[]> {
  return {
    fixed: MATE_KIND_SPECS.filter(s => s.group === 'fixed'),
    rotary: MATE_KIND_SPECS.filter(s => s.group === 'rotary'),
    linear: MATE_KIND_SPECS.filter(s => s.group === 'linear'),
    transmission: MATE_KIND_SPECS.filter(s => s.group === 'transmission'),
  };
}

function specOf(kind: MateKind): MateKindSpec {
  return MATE_KIND_SPECS.find(s => s.kind === kind) ?? MATE_KIND_SPECS[0]!;
}

/**
 * Infers ranked mate candidates from two selected face kinds so common mates
 * (`coincident`, `concentric`, `tangent`, `slot`) can be created without memorizing all mate types.
 */
export function inferMateCandidates(faceAKind: string | null | undefined, faceBKind: string | null | undefined): MateCandidate[] {
  const a = (faceAKind ?? '').toLowerCase();
  const b = (faceBKind ?? '').toLowerCase();
  const pair = [a, b].sort();

  const pick = (kinds: readonly { kind: MateKind; recommended: boolean; reason: string }[]): MateCandidate[] =>
    kinds.map(item => ({ ...specOf(item.kind), recommended: item.recommended, reason: item.reason }));

  if (!a || !b) {
    return pick([
      { kind: 'coincident', recommended: true, reason: 'Select two faces to infer the best mate.' },
      { kind: 'concentric', recommended: false, reason: 'Align cylindrical or circular axes.' },
      { kind: 'fastened', recommended: false, reason: 'Lock two parts together rigidly.' },
    ]);
  }

  if ((pair[0] === 'circle' || pair[0] === 'cylinder') && pair[1] === 'slot') {
    return pick([
      { kind: 'slot', recommended: true, reason: 'Pin glides along the selected slot.' },
      { kind: 'concentric', recommended: false, reason: 'Align axis with the slot center.' },
    ]);
  }

  if ((pair[0] === 'cylinder' || pair[0] === 'circle') && (pair[1] === 'cylinder' || pair[1] === 'circle')) {
    return pick([
      { kind: 'concentric', recommended: true, reason: 'Co-axial cylinders or circular edges.' },
      { kind: 'cylindrical', recommended: false, reason: 'Allow sliding and rotation on one axis.' },
      { kind: 'gear', recommended: false, reason: 'Couple rotation between parallel shafts.' },
      { kind: 'screw', recommended: false, reason: 'Couple rotation with axial advance.' },
    ]);
  }

  if ((pair[0] === 'cylinder' || pair[0] === 'circle') && pair[1] === 'plane') {
    return pick([
      { kind: 'tangent', recommended: true, reason: 'Keep cylinder tangent to the planar face.' },
      { kind: 'concentric', recommended: false, reason: 'Center circular edge on the face normal.' },
      { kind: 'distance', recommended: false, reason: 'Maintain an explicit offset from the plane.' },
    ]);
  }

  if (pair[0] === 'plane' && pair[1] === 'plane') {
    return pick([
      { kind: 'coincident', recommended: true, reason: 'Flush or mate two planar faces.' },
      { kind: 'distance', recommended: false, reason: 'Offset two planes by a fixed gap.' },
      { kind: 'angle', recommended: false, reason: 'Hold a specified angle between planes.' },
    ]);
  }

  return pick([
    { kind: 'fastened', recommended: true, reason: 'Lock the selected references rigidly.' },
    { kind: 'coincident', recommended: false, reason: 'Bring the selected references together.' },
    { kind: 'distance', recommended: false, reason: 'Maintain a fixed separation.' },
  ]);
}

/** Returns whether a mate kind supports flipping its alignment/axis direction as a 1-click conflict recovery. */
export function canFlipMateForRecovery(kind: MateKind): boolean {
  return kind !== 'lock' && kind !== 'ball' && kind !== 'universal' && kind !== 'cylindrical' && kind !== 'gear' && kind !== 'rack-pinion' && kind !== 'cam';
}

/** Picks a sensible default part for the current mate step (avoids repeating the Step 1 part in Step 2). */
export function defaultPartForMateStep(
  instances: readonly PartInstance[],
  step: 1 | 2 | 3,
  pickedPart?: string,
): string {
  if (step === 2 && pickedPart) {
    const pickedHost = hostOf(pickedPart);
    const otherInstance = instances.find(i => i.id !== pickedHost);
    if (otherInstance) return otherInstance.id;
    if (pickedHost !== BASE) return BASE;
  }
  return instances[0]?.id ?? BASE;
}

export interface FilteredFaceEntries {
  readonly entries: readonly string[];
  readonly compatibleCount: number;
  readonly totalCount: number;
  readonly usedFallback: boolean;
}

const ORIGIN_PLANE_RE = /^origin:(xy|xz|yz)$/;

/** Returns whether an origin plane (XY/XZ/YZ) is a valid reference for the given mate kind (#1028). */
export function mateKindAcceptsOriginPlane(kind: MateDraftKind): boolean {
  return (
    kind !== 'concentric'
    && kind !== 'revolute'
    && kind !== 'slider'
    && kind !== 'gear'
    && kind !== 'screw'
    && kind !== 'slot'
    && kind !== 'path'
    && kind !== 'cam'
  );
}

/**
 * Filters a part's face-table entries to geometry compatible with the selected mate kind (#1028),
 * preventing incompatible planes from cluttering concentric/gear/slot pickers.
 * Falls back to all entries with `usedFallback: true` if no entries match.
 */
export function filterCompatibleFaceEntries(
  entries: readonly string[],
  table: FaceTable | undefined,
  kind: MateDraftKind,
): FilteredFaceEntries {
  const totalCount = entries.length;
  if (kind === 'auto' || !table || totalCount === 0) {
    return { entries, compatibleCount: totalCount, totalCount, usedFallback: false };
  }

  const isCompatible = (id: string): boolean => {
    const f = table[id];
    const fk = f?.kind ?? (ORIGIN_PLANE_RE.test(id) ? 'plane' : undefined);
    if (!fk) return true;
    switch (kind) {
      case 'concentric':
      case 'revolute':
      case 'cylindrical':
      case 'screw':
        return fk === 'cylinder' || fk === 'circle' || fk === 'cone' || fk === 'sphere';
      case 'slider':
        return fk === 'cylinder' || fk === 'circle' || fk === 'cone' || fk === 'line' || fk === 'slot';
      case 'gear':
        return fk === 'cylinder' || fk === 'circle' || fk === 'cone';
      case 'slot':
        return fk === 'slot' || fk === 'cylinder' || fk === 'circle';
      case 'path':
        return fk === 'curve' || fk === 'line' || fk === 'circle' || fk === 'slot' || fk === 'cylinder';
      case 'rack-pinion':
        return fk === 'cylinder' || fk === 'circle' || fk === 'line' || fk === 'plane';
      case 'tangent':
        return fk === 'plane' || fk === 'cylinder' || fk === 'sphere' || fk === 'cone';
      case 'angle':
      case 'parallel':
      case 'perpendicular':
        return fk === 'plane' || fk === 'cylinder' || fk === 'line';
      case 'coincident':
      case 'distance':
        return fk === 'plane' || fk === 'cylinder' || fk === 'cone' || fk === 'line' || fk === 'circle';
      default:
        return true;
    }
  };

  const filtered = entries.filter(isCompatible);
  if (filtered.length === 0) {
    return { entries, compatibleCount: 0, totalCount, usedFallback: true };
  }
  return { entries: filtered, compatibleCount: filtered.length, totalCount, usedFallback: false };
}

/**
 * Keeps the editable mate kind list aligned with the creatable mate kind list (#1028),
 * placing geometry-compatible kinds first while preserving the full non-lock set.
 */
export function resolveUnifiedMateKinds(
  allKinds: readonly MateKind[],
  compatibleKinds: readonly MateKind[],
  currentKind: MateKind,
): MateKind[] {
  const creatable = allKinds.filter(k => k !== 'lock');
  const seen = new Set<MateKind>();
  const out: MateKind[] = [];
  const push = (k: MateKind) => {
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  };
  if (currentKind === 'lock') {
    push('lock');
    return out;
  }
  push(currentKind);
  for (const k of compatibleKinds) {
    if (k !== 'lock') push(k);
  }
  for (const k of creatable) {
    push(k);
  }
  return out;
}

/**
 * Computes relative 4×4 preview transforms for a live mate draft (`draft.preview.instances` vs committed `doc.instances`)
 * so toggling Flip alignment, Parallel, Perpendicular, Angle, or Distance updates the 3D viewport immediately before Apply (#1625).
 */
export function computeMateDraftPreviewTransforms(
  baseInstances: readonly PartInstance[] | undefined,
  previewInstances: readonly PartInstance[] | undefined,
): ReadonlyMap<string, Float64Array> | null {
  if (!baseInstances?.length || !previewInstances?.length) return null;
  const out = new Map<string, Float64Array>();
  for (const next of previewInstances) {
    const orig = baseInstances.find(i => i.id === next.id);
    if (!orig) continue;
    const moved = orig.position.some((v, k) => Math.abs(v - next.position[k]!) > 1e-9)
      || orig.rotation.some((v, k) => Math.abs(v - next.rotation[k]!) > 1e-9);
    if (!moved) continue;
    out.set(next.id, previewMatrix({
      kind: 'pose',
      from: { position: [...orig.position] as Vec3, rotation: [...orig.rotation] as Vec3 },
      to: { position: [...next.position] as Vec3, rotation: [...next.rotation] as Vec3 },
    }));
  }
  return out.size > 0 ? out : null;
}

/**
 * Localizes raw kernel robot joint tree problem messages (`NOT_CONNECTED`, multi-DOF, etc.) so users
 * never see raw English error codes in Korean mode (#1028, #1625).
 */
export function localizeJointProblemMessage(
  problem: { readonly code: string; readonly message: string; readonly parts?: readonly string[] },
  nameOfPart: (partId: string) => string,
  t: (
    key: 'jointsPanel.problem.notConnected' | 'jointsPanel.problem.notSingleDof',
    vars?: Record<string, string | number>,
  ) => string,
): string {
  const partLabel = problem.parts && problem.parts.length > 0
    ? problem.parts.map(nameOfPart).join(', ')
    : nameOfPart(BASE);
  if (problem.code === 'NOT_CONNECTED') {
    return t('jointsPanel.problem.notConnected', { part: partLabel });
  }
  if (
    problem.code === 'NOT_A_JOINT'
    || problem.code === 'TOO_MANY_DOF'
    || problem.code === 'MULTI_DOF'
    || problem.code === 'UNDERCONSTRAINED'
    || /more than one degree of freedom|not a 1-dof|degrees? of freedom|not a joint|not one joint chain|no joint of the tree makes that|turns and \d+ slides/i.test(problem.message)
  ) {
    return t('jointsPanel.problem.notSingleDof', { part: partLabel });
  }
  return problem.message.replace(/\s+\((?:base|root|p\d+|inst[_-]?\d+|body_\d+)\)/gi, '');
}

/**
 * Localizes raw kernel link inertia issues (`NO_BODY` / `massless`) so users see clear
 * localized guidance instead of raw English `"base part is massless"` (#1028).
 */
export function localizeLinkMassIssueMessage(
  issue: { readonly code: string; readonly message: string },
  linkLabel: string,
  isDummyLink: boolean,
  t: (
    key: 'jointsPanel.problem.massless' | 'jointsPanel.problem.dummyMassless',
    vars?: Record<string, string | number>,
  ) => string,
): string {
  if (issue.code === 'NO_BODY' || /massless/i.test(issue.message)) {
    return isDummyLink
      ? t('jointsPanel.problem.dummyMassless')
      : t('jointsPanel.problem.massless', { part: linkLabel });
  }
  return `${linkLabel}: ${issue.message}`;
}

function applyMat3(R: readonly number[], v: readonly number[]): [number, number, number] {
  return [
    R[0]! * v[0]! + R[1]! * v[1]! + R[2]! * v[2]!,
    R[3]! * v[0]! + R[4]! * v[1]! + R[5]! * v[2]!,
    R[6]! * v[0]! + R[7]! * v[1]! + R[8]! * v[2]!,
  ];
}

function dot3(a: readonly number[], b: readonly number[]): number {
  return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
}

function norm3(v: readonly number[]): [number, number, number] | null {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  if (!(l > 1e-9)) return null;
  return [v[0]! / l, v[1]! / l, v[2]! / l];
}

function eulerRotationMatrixDeg(rotation: readonly [number, number, number]): readonly number[] {
  const deg = Math.PI / 180;
  const cx = Math.cos((rotation[0] ?? 0) * deg), sx = Math.sin((rotation[0] ?? 0) * deg);
  const cy = Math.cos((rotation[1] ?? 0) * deg), sy = Math.sin((rotation[1] ?? 0) * deg);
  const cz = Math.cos((rotation[2] ?? 0) * deg), sz = Math.sin((rotation[2] ?? 0) * deg);
  // R = Rz * Ry * Rx (matches @barocss/cad-model placement rotationMatrix)
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}

function partWorldTransform(
  part: string,
  instances: readonly PartInstance[],
): { readonly R: readonly number[]; readonly t: readonly [number, number, number] } {
  if (part === BASE) return { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  const host = part.split('/')[0]!;
  const inst = instances.find(i => i.id === host);
  if (!inst) return { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  return {
    R: eulerRotationMatrixDeg(inst.rotation),
    t: [inst.position[0] ?? 0, inst.position[1] ?? 0, inst.position[2] ?? 0],
  };
}

interface WorldPlaneCandidate {
  readonly faceId: string;
  readonly normal: [number, number, number];
  readonly point: [number, number, number];
}

function collectWorldPlanes(
  part: string,
  table: FaceTable | undefined,
  instances: readonly PartInstance[],
): WorldPlaneCandidate[] {
  const out: WorldPlaneCandidate[] = [];
  const { R, t } = partWorldTransform(part, instances);
  if (table) {
    for (const [faceId, face] of Object.entries(table)) {
      if (face?.kind !== 'plane') continue;
      const n = norm3(applyMat3(R, face.normal));
      if (!n) continue;
      const p = applyMat3(R, face.point);
      out.push({ faceId, normal: n, point: [p[0] + t[0], p[1] + t[1], p[2] + t[2]] });
    }
  }
  const originPlanes: readonly [string, readonly [number, number, number]][] = [
    ['origin:xy', [0, 0, 1]],
    ['origin:xz', [0, 1, 0]],
    ['origin:yz', [1, 0, 0]],
  ];
  for (const [faceId, localN] of originPlanes) {
    const n = norm3(applyMat3(R, localN));
    if (!n) continue;
    out.push({ faceId, normal: n, point: [t[0], t[1], t[2]] });
  }
  return out;
}

/**
 * Builds the companion mate needed to turn a 2-DOF coaxial `concentric` mate into a true
 * 1-DOF `revolute` (hinge: axial lock) or `slider` (prismatic: rotation lock) joint (#1377).
 */
export function buildJointPresetCompanionMate(options: {
  readonly preset: 'revolute' | 'slider';
  readonly companionId: string;
  readonly primary: Mate;
  readonly solvedInstances: readonly PartInstance[];
  readonly tableFor: (part: string) => FaceTable | undefined;
}): Mate | null {
  const { preset, companionId, primary, solvedInstances, tableFor } = options;
  if (primary.kind !== 'concentric') return null;
  const tableA = tableFor(primary.a.part);
  const tableB = tableFor(primary.b.part);
  const faceA = tableA?.[primary.a.face];
  if (!faceA || !('axis' in faceA) || !faceA.axis) return null;
  const { R: rA } = partWorldTransform(primary.a.part, solvedInstances);
  const worldAxis = norm3(applyMat3(rA, faceA.axis));
  if (!worldAxis) return null;

  const planesA = collectWorldPlanes(primary.a.part, tableA, solvedInstances);
  const planesB = collectWorldPlanes(primary.b.part, tableB, solvedInstances);

  if (preset === 'revolute') {
    const perpA = planesA.find(p => Math.abs(dot3(p.normal, worldAxis)) > 0.99);
    const perpB = planesB.find(p => Math.abs(dot3(p.normal, worldAxis)) > 0.99);
    if (!perpA || !perpB) return null;
    const sameDir = dot3(perpA.normal, perpB.normal) >= 0;
    const signedDist = dot3(
      [perpB.point[0] - perpA.point[0], perpB.point[1] - perpA.point[1], perpB.point[2] - perpA.point[2]],
      perpA.normal,
    );
    const roundedDist = Math.round(signedDist * 1e6) / 1e6;
    const refA: MateRef = { part: primary.a.part, face: perpA.faceId };
    const refB: MateRef = { part: primary.b.part, face: perpB.faceId };
    if (Math.abs(roundedDist) < 1e-3) {
      return {
        id: companionId,
        kind: 'coincident',
        a: refA,
        b: refB,
        ...(sameDir ? { flip: true } : {}),
      };
    }
    return {
      id: companionId,
      kind: 'distance',
      a: refA,
      b: refB,
      distance: roundedDist,
      ...(sameDir ? { flip: true } : {}),
    };
  }

  // preset === 'slider': lock rotation about worldAxis with an Angle mate between two planes perpendicular to worldAxis.
  const sideA = planesA.find(p => Math.abs(dot3(p.normal, worldAxis)) < 0.05);
  const sideB = planesB.find(p => Math.abs(dot3(p.normal, worldAxis)) < 0.05);
  if (!sideA || !sideB) return null;
  const cos = Math.max(-1, Math.min(1, dot3(sideA.normal, sideB.normal)));
  const angleDeg = Math.round((Math.acos(cos) * 180 / Math.PI) * 1e4) / 1e4;
  return {
    id: companionId,
    kind: 'angle',
    a: { part: primary.a.part, face: sideA.faceId },
    b: { part: primary.b.part, face: sideB.faceId },
    angle: angleDeg,
  };
}
