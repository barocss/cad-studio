import type { PartInstance } from '@barocss/cad-model/doc';
import { hostOf } from '@barocss/cad-model/engine';
import { BASE, type FaceTable, type Freedom, type Mate, type MateKind, type Problem } from '@barocss/cad-model/assembly';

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
  kind: MateKind | 'auto',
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
  { kind: 'parallel', group: 'fixed', remainingDof: 4, slides: 3, turns: 1 },
  { kind: 'perpendicular', group: 'fixed', remainingDof: 4, slides: 3, turns: 1 },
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
      { kind: 'parallel', recommended: false, reason: 'Keep planes parallel without fixing distance.' },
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
