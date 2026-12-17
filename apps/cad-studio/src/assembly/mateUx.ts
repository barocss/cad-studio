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
  readonly displayLabel?: string;
  readonly kind: InstanceDofKind;
  readonly dof: number;
  readonly slides: number;
  readonly turns: number;
  readonly conflictMateIds?: readonly string[];
}

export interface ResolvedInstanceDofBadge extends InstanceDofBadge {
  readonly displayLabel: string;
  readonly conflictMateIds: readonly string[];
}

export interface AssemblyDofSummary {
  readonly perInstance: Readonly<Record<string, ResolvedInstanceDofBadge>>;
  readonly totalDof: number;
  readonly groundedCount: number;
  readonly fullCount: number;
  readonly underCount: number;
  readonly conflictCount: number;
  readonly conflictMateIds: readonly string[];
}

/**
 * Computes the single-source assembly tree DOF badge for a top-level placed part:
 * - `grounded` (`Fix` / `(f)`): fixed in place
 * - `full` (`0 DOF` / `(0)`): fully constrained by mates (0 slides, 0 turns)
 * - `under` (`N DOF` / `(-N)`): under-constrained with N remaining degrees of freedom (unmated free part = `6 DOF`)
 * - `conflict` (`!` / `(!)`): over-constrained or participating in an unsolved mate conflict
 */
export function computeInstanceDofBadge(
  inst: Pick<PartInstance, 'id' | 'grounded'>,
  freedom: Readonly<Record<string, Freedom>> | undefined,
  problems: readonly Problem[] | undefined,
  mates: readonly Mate[] | undefined,
): ResolvedInstanceDofBadge {
  if (inst.grounded) {
    return { code: '(f)', displayLabel: 'Fix', kind: 'grounded', dof: 0, slides: 0, turns: 0, conflictMateIds: [] };
  }
  const mateList = mates ?? [];
  const problemIds = new Set((problems ?? []).map(p => p.mate));
  const conflictMateIds = mateList
    .filter(m => problemIds.has(m.id) && (hostOf(m.a.part) === inst.id || hostOf(m.b.part) === inst.id))
    .map(m => m.id);
  if (conflictMateIds.length > 0) {
    return { code: '(!)', displayLabel: '!', kind: 'conflict', dof: 0, slides: 0, turns: 0, conflictMateIds };
  }
  const f = freedom?.[inst.id];
  if (f) {
    const dof = Math.max(0, f.slides + f.turns);
    if (dof === 0) {
      return { code: '(0)', displayLabel: '0 DOF', kind: 'full', dof: 0, slides: 0, turns: 0, conflictMateIds: [] };
    }
    return { code: `(-${dof})`, displayLabel: `${dof} DOF`, kind: 'under', dof, slides: f.slides, turns: f.turns, conflictMateIds: [] };
  }
  const unsolvedMates = mateList.filter(m => hostOf(m.b.part) === inst.id).map(m => m.id);
  if (unsolvedMates.length > 0) {
    return { code: '(!)', displayLabel: '!', kind: 'conflict', dof: 0, slides: 0, turns: 0, conflictMateIds: unsolvedMates };
  }
  return { code: '(-6)', displayLabel: '6 DOF', kind: 'under', dof: 6, slides: 3, turns: 3, conflictMateIds: [] };
}

/**
 * Single-source assembly DOF summary shared across the model tree badges, solver readout, and joint/mate panels.
 */
export function summarizeAssemblyDof(
  instances: readonly Pick<PartInstance, 'id' | 'grounded'>[],
  freedom: Readonly<Record<string, Freedom>> | undefined,
  problems: readonly Problem[] | undefined,
  mates: readonly Mate[] | undefined,
): AssemblyDofSummary {
  const perInstance: Record<string, ResolvedInstanceDofBadge> = {};
  let totalDof = 0;
  let groundedCount = 0;
  let fullCount = 0;
  let underCount = 0;
  let conflictCount = 0;
  const conflictSet = new Set<string>();

  for (const inst of instances) {
    const badge = computeInstanceDofBadge(inst, freedom, problems, mates);
    perInstance[inst.id] = badge;
    totalDof += badge.dof;
    if (badge.kind === 'grounded') groundedCount += 1;
    else if (badge.kind === 'full') fullCount += 1;
    else if (badge.kind === 'under') underCount += 1;
    else {
      conflictCount += 1;
      for (const mateId of badge.conflictMateIds) conflictSet.add(mateId);
    }
  }

  return {
    perInstance,
    totalDof,
    groundedCount,
    fullCount,
    underCount,
    conflictCount,
    conflictMateIds: [...conflictSet],
  };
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
