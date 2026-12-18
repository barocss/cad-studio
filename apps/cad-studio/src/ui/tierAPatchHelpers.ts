import { lookupThreadCatalog } from '@barocss/cad-model/app';
import { dimNumber, type ModelNode, type SurfaceEmbossNode } from '@barocss/cad-model/doc';
import {
  bendAllowance,
  bendDeduction,
  resolvePressBrakeUnfoldRule,
  type ResolvedPressBrakeRule,
  type SheetUnfoldMethod,
} from '@barocss/cad-sheet';
import type { StudioI18nKey } from '../i18n/studioI18n';
import type { NumericDraftRule } from './NumericDraftInput';

export type ExtrudeNode = Extract<ModelNode, { kind: 'extrude' }>;
export type HoleNode = Extract<ModelNode, { kind: 'hole' }>;
export type FilletNode = Extract<ModelNode, { kind: 'fillet' }>;
export type FaceThreadNode = Extract<ModelNode, { kind: 'face-thread' }>;
export type SheetRuleNode = Extract<ModelNode, { kind: 'sheet-base' | 'sheet-contour' | 'sheet-convert' }>;
export type CellGridNode = Extract<ModelNode, { kind: 'cell-grid' }>;

export const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
export const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

/** Switch an Extrude node cleanly between fixed `Distance` and `To Next` (`#3866`). */
export function setExtrudeEndCondition(
  node: ExtrudeNode,
  mode: 'distance' | 'to-next',
  fallbackHeight = 10,
): ExtrudeNode {
  const next: ExtrudeNode = { ...node };
  if (mode === 'to-next') {
    next.to = 'next';
    delete next.height;
    delete next.cutDepth;
  } else {
    delete next.to;
    if (next.height === undefined) {
      next.height = Number.isFinite(fallbackHeight) && fallbackHeight > 0 ? fallbackHeight : 10;
    }
  }
  return next;
}

export type FarSeatKind = 'none' | 'counterbore' | 'countersink';

export function farSeatKindOf(far: HoleNode['far']): FarSeatKind {
  if (!far || far === 'same') return 'none';
  return far.type;
}

/** Mutate a Through-Hole node's Far-Side Seat (`#3866`). */
export function setHoleFarSeat(
  node: HoleNode,
  kind: FarSeatKind,
  parameters: Readonly<Record<string, number>> = {},
  patch?: { readonly diameter?: number; readonly depth?: number; readonly angle?: number },
): HoleNode {
  const next: HoleNode = { ...node };
  if (kind === 'none') {
    delete next.far;
    return next;
  }
  const drillDia = Math.max(0.5, dimNumber(node.radius, parameters) * 2);
  const existing = node.far && node.far !== 'same' ? node.far : null;
  const baseDia =
    existing && existing.type === kind
      ? dimNumber(existing.diameter, parameters)
      : Math.round((drillDia + 4) * 100) / 100;
  const diameter = patch?.diameter !== undefined && Number.isFinite(patch.diameter) && patch.diameter > 0
    ? patch.diameter
    : baseDia;

  if (kind === 'counterbore') {
    const baseDepth = existing?.type === 'counterbore' ? dimNumber(existing.depth, parameters) : 3;
    const depth = patch?.depth !== undefined && Number.isFinite(patch.depth) && patch.depth > 0
      ? patch.depth
      : baseDepth;
    next.far = { type: 'counterbore', diameter, depth };
    return next;
  }

  const baseAngle = existing?.type === 'countersink' && existing.angle !== undefined
    ? dimNumber(existing.angle, parameters)
    : 90;
  const angle = patch?.angle !== undefined && Number.isFinite(patch.angle) && patch.angle > 1 && patch.angle < 179
    ? patch.angle
    : baseAngle;
  next.far = { type: 'countersink', diameter, angle };
  return next;
}

export function isFilletG2(node: FilletNode): boolean {
  return node.continuity === 'g2' || node.continuity === 'curvature' || node.section?.kind === 'g2';
}

/** Toggle a Fillet node cleanly between `G1 Tangent` and `G2 Curvature` (`#3865`). */
export function setFilletContinuity(node: FilletNode, mode: 'g1' | 'g2'): FilletNode {
  const next: FilletNode = { ...node };
  if (mode === 'g2') {
    next.continuity = 'g2';
    // Kernel contract: G2 cross-section strips cannot be combined directly with setback G2 corners.
    if (next.corner === 'g2') delete next.corner;
    if (next.section?.kind === 'conic') delete next.section;
  } else {
    delete next.continuity;
    if (next.section?.kind === 'g2') delete next.section;
  }
  return next;
}

/** Toggle a Fillet node cleanly between `Ball` and `G2 Smooth` 3-edge corner blend (`#3865`). */
export function setFilletCorner(node: FilletNode, mode: 'ball' | 'g2'): FilletNode {
  const next: FilletNode = { ...node };
  if (mode === 'g2') {
    next.corner = 'g2';
    // Kernel contract: G2 setback corners apply to circular/G1 strips.
    if (next.continuity === 'g2' || next.continuity === 'curvature') delete next.continuity;
    if (next.section?.kind === 'g2') delete next.section;
  } else {
    delete next.corner;
  }
  return next;
}

/** Patch a Curved Surface Emboss node (`#3909`), omitting default 0/false values on serialization. */
export function patchSurfaceEmbossNode(
  node: SurfaceEmbossNode,
  patch: Partial<{
    readonly mode: SurfaceEmbossNode['mode'];
    readonly depth: number;
    readonly projection: NonNullable<SurfaceEmbossNode['projection']>;
    readonly tangentChain: boolean;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly rotationDeg: number;
  }>,
): SurfaceEmbossNode {
  const next: SurfaceEmbossNode = { ...node };
  if (patch.mode !== undefined) {
    next.mode = patch.mode;
    if (patch.mode === 'split-face') delete next.depth;
    else if (next.depth === undefined) next.depth = 2;
  }
  if (patch.depth !== undefined && Number.isFinite(patch.depth) && patch.depth > 0) {
    next.depth = patch.depth;
  }
  if (patch.projection !== undefined) {
    next.projection = patch.projection;
  }
  if (patch.tangentChain !== undefined) {
    if (patch.tangentChain) next.tangentChain = true;
    else delete next.tangentChain;
  }
  if (patch.offsetX !== undefined && Number.isFinite(patch.offsetX)) {
    if (patch.offsetX === 0) delete next.offsetX;
    else next.offsetX = patch.offsetX;
  }
  if (patch.offsetY !== undefined && Number.isFinite(patch.offsetY)) {
    if (patch.offsetY === 0) delete next.offsetY;
    else next.offsetY = patch.offsetY;
  }
  if (patch.rotationDeg !== undefined && Number.isFinite(patch.rotationDeg)) {
    if (patch.rotationDeg === 0) delete next.rotationDeg;
    else next.rotationDeg = patch.rotationDeg;
  }
  return next;
}

export const RULE_POSITIVE_HALF: NumericDraftRule = Object.freeze({ exclusiveMin: 0, step: 0.5 });
export const RULE_COUNTERSINK_ANGLE: NumericDraftRule = Object.freeze({ exclusiveMin: 1, exclusiveMax: 179, step: 5 });
export const RULE_OFFSET: NumericDraftRule = Object.freeze({ step: 1 });
export const RULE_ROTATION: NumericDraftRule = Object.freeze({ step: 5 });
export const RULE_K_FACTOR: NumericDraftRule = Object.freeze({ min: 0, max: 1, step: 0.02 });
export const RULE_PRESS_BRAKE_MM: NumericDraftRule = Object.freeze({ min: 0, step: 0.1 });

export const THREAD_SERIES_GROUPS: ReadonlyArray<readonly [string, StudioI18nKey]> = Object.freeze([
  ['iso-metric', 'v0523.thread.seriesIso'],
  ['unc', 'v0523.thread.seriesUnc'],
  ['unf', 'v0523.thread.seriesUnf'],
  ['bspp', 'v0523.thread.seriesBspp'],
  ['bspt', 'v0523.thread.seriesBspt'],
  ['npt', 'v0523.thread.seriesNpt'],
]);

export const HOLE_THREAD_SERIES: ReadonlySet<string> = new Set(['iso-metric', 'unc', 'unf']);

/** Switch a Face Thread node cleanly between `Cosmetic` (lightweight PMI/ring) and `Modeled` (3D helix) (`#3858`). */
export function setFaceThreadMode(node: FaceThreadNode, mode: 'cosmetic' | 'modeled'): FaceThreadNode {
  return { ...node, mode };
}

/** Apply a standard ISO/UNC/UNF/BSP/NPT catalog preset onto a `face-thread` node (`#3858`). */
export function applyFaceThreadPreset(node: FaceThreadNode, designation: string): FaceThreadNode {
  const entry = lookupThreadCatalog(designation);
  if (!entry) return node;
  return {
    ...node,
    designation: entry.designation,
    diameter: entry.majorDiameterMM,
    pitch: entry.pitchMM,
    flankAngle: entry.flankAngleDeg,
  };
}

/** Apply or clear a standard tapped-hole thread preset onto a `hole` node (`#3858`). */
export function applyHoleThreadPreset(node: HoleNode, designation: string | null): HoleNode {
  const next: HoleNode = { ...node };
  if (!designation) {
    delete next.thread;
    return next;
  }
  const entry = lookupThreadCatalog(designation);
  if (!entry) return node;
  next.thread = entry.designation;
  const tapDrill = entry.tapDrillMM ?? entry.minorDiameterMM;
  if (Number.isFinite(tapDrill) && tapDrill > 0) {
    next.radius = Math.round((tapDrill / 2) * 1000) / 1000;
  }
  return next;
}

/** Convert and apply a Press-Brake Unfold Method (`k_factor` | `deduction` | `allowance`) to a Sheet Metal base/rule node (`#3868`). */
export function applySheetUnfoldMethod(
  node: SheetRuleNode,
  spec: { readonly unfoldMethod: SheetUnfoldMethod; readonly value: number },
  parameters: Readonly<Record<string, number>> = {},
): { readonly ok: true; readonly node: SheetRuleNode; readonly resolved: ResolvedPressBrakeRule } | { readonly ok: false; readonly error: string } {
  const thickness = node.thickness !== undefined ? dimNumber(node.thickness, parameters) : 2;
  const bendRadius = dimNumber(node.bendRadius, parameters);
  const input =
    spec.unfoldMethod === 'k_factor'
      ? { unfoldMethod: 'k_factor' as const, kFactor: spec.value }
      : spec.unfoldMethod === 'deduction'
        ? { unfoldMethod: 'deduction' as const, bendDeduction: spec.value, referenceAngleDeg: 90 }
        : { unfoldMethod: 'allowance' as const, bendAllowance: spec.value, referenceAngleDeg: 90 };
  try {
    const resolved = resolvePressBrakeUnfoldRule(input, thickness, bendRadius);
    const roundedK = Math.round(resolved.kFactor * 1e6) / 1e6;
    const { bendTable: _dropTable, ...rest } = node;
    void _dropTable;
    const next = { ...rest, kFactor: roundedK } as SheetRuleNode;
    return { ok: true, node: next, resolved };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message.replace(/^\[\w+\]\s*/, '') : String(err),
    };
  }
}
