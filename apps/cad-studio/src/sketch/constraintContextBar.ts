/**
 * Adaptive 2D Sketch Constraint Context Bar, Conflict Refusal & DOF Stability Grade (#202):
 *
 * - Evaluates ONLY geometrically valid constraints for the active selection (point / edge / arc / pair)
 *   and explains why every remaining constraint is disabled.
 * - Immediately runs GCS solver checks on application: rejects conflicting / over-constrained
 *   constraints without mutating geometry, highlights the conflicting constraint set, and offers
 *   a 1-click alternative (e.g. add as a driven/reference dimension or remove the conflicting rule).
 * - Computes live Sketch Health & Stability Grade (`DOF · Open Ends · Regions · Extrude Ready`)
 *   with clickable zoom targets. Under-constrained extrude is ALWAYS allowed by default with a
 *   one-time per-session advisory; strict fully-defined gating is an opt-in project setting.
 */
import {
  addReferenceDimension,
  applyConstraint,
  constraintEntries,
  detectSketchRegions,
  diagnoseSketchWithGcs,
  findRedundantConstraintIds,
  removeConstraint,
  solveShape,
  type ConstraintKind,
  type Polygon,
  type SketchPick,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { applyFloatingConstraintToSketch } from './canvasVectorNetwork';
import { findSketchOpenEnds } from './openEnds';
import { getSketchShapes } from './sketch2dTransform';
import { computeSketchDofReport, type SketchDofItem, type SketchZoomBounds2D } from './sketchDofReport';
import { hasAutoExtrudableRegion } from './sketchUxV2';
import { rectangleToPolygon } from './vectorNetworkSketch';

export type AdaptiveConstraintId =
  | 'horizontal'
  | 'vertical'
  | 'coincident'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'equal'
  | 'symmetric'
  | 'fix'
  | 'distance';

export interface AdaptiveConstraintSpec {
  readonly id: AdaptiveConstraintId;
  readonly glyph: string;
  readonly labelKey: StudioMessageKey;
  readonly shortLabelKey: StudioMessageKey;
}

export const ADAPTIVE_CONSTRAINT_CATALOG: readonly AdaptiveConstraintSpec[] = Object.freeze([
  Object.freeze({ id: 'horizontal', glyph: '―', labelKey: 'sketch.constraint.horizontal', shortLabelKey: 'sketch.constraint.short.horizontal' }),
  Object.freeze({ id: 'vertical', glyph: '│', labelKey: 'sketch.constraint.vertical', shortLabelKey: 'sketch.constraint.short.vertical' }),
  Object.freeze({ id: 'coincident', glyph: '⊙', labelKey: 'sketch.constraint.coincident', shortLabelKey: 'sketch.constraint.short.coincident' }),
  Object.freeze({ id: 'parallel', glyph: '∥', labelKey: 'sketch.constraint.parallel', shortLabelKey: 'sketch.constraint.short.parallel' }),
  Object.freeze({ id: 'perpendicular', glyph: '⊥', labelKey: 'sketch.constraint.perpendicular', shortLabelKey: 'sketch.constraint.short.perpendicular' }),
  Object.freeze({ id: 'tangent', glyph: '⌒', labelKey: 'sketch.constraint.tangent', shortLabelKey: 'sketch.constraint.short.tangent' }),
  Object.freeze({ id: 'equal', glyph: '=', labelKey: 'sketch.constraint.equal', shortLabelKey: 'sketch.constraint.short.equal' }),
  Object.freeze({ id: 'symmetric', glyph: '⟷', labelKey: 'sketch.constraint.symmetric', shortLabelKey: 'sketch.constraint.short.symmetric' }),
  Object.freeze({ id: 'fix', glyph: '⚓', labelKey: 'sketch.constraint.fix', shortLabelKey: 'sketch.constraint.short.fix' }),
  Object.freeze({ id: 'distance', glyph: '↔', labelKey: 'sketch.constraint.distance', shortLabelKey: 'sketch.constraint.short.distance' }),
]);

export interface AdaptiveConstraintItem extends AdaptiveConstraintSpec {
  readonly enabled: boolean;
  readonly disabledReasonKey?: StudioMessageKey;
  readonly alreadyApplied?: boolean;
}

export interface AdaptiveConstraintEvaluation {
  readonly hasSelection: boolean;
  readonly pickedCount: number;
  readonly items: readonly AdaptiveConstraintItem[];
  readonly enabledItems: readonly AdaptiveConstraintItem[];
  readonly disabledItems: readonly AdaptiveConstraintItem[];
}

export interface ConstraintConflictAlternative {
  readonly kind: 'add-driven-dimension' | 'remove-conflict';
  readonly labelKey: StudioMessageKey;
  readonly targetConstraintId?: string;
}

export type AdaptiveConstraintApplyResult =
  | {
      readonly ok: true;
      readonly next: SketchState;
      readonly summary: string;
      readonly dofBefore: number;
      readonly dofAfter: number;
    }
  | {
      readonly ok: false;
      readonly rejected: true;
      readonly reason: string;
      readonly conflictIds: readonly string[];
      readonly conflictLabels: readonly string[];
      readonly alternative: ConstraintConflictAlternative;
    };

export type SketchHealthTone = 'idle' | 'fully-defined' | 'under-defined' | 'over-constrained';

export interface SketchHealthJumpItem {
  readonly id: string;
  readonly category: 'conflict' | 'open-end' | 'dof' | 'region';
  readonly label: string;
  readonly detail: string;
  readonly bounds: SketchZoomBounds2D;
  readonly pick?: SketchPick;
}

export interface SketchHealthSummary {
  readonly tone: SketchHealthTone;
  readonly entityCount: number;
  readonly dof: number;
  readonly openEndCount: number;
  readonly regionCount: number;
  readonly canExtrude: boolean;
  readonly conflictCount: number;
  readonly stabilityStrokeColor: string;
  readonly jumpItems: readonly SketchHealthJumpItem[];
  readonly primaryJumpTarget: SketchHealthJumpItem | null;
}

export const REQUIRE_FULLY_DEFINED_STORAGE_KEY = 'barocss.sketch.requireFullyDefined';

const EMPTY_ADAPTIVE_EVAL: AdaptiveConstraintEvaluation = Object.freeze({
  hasSelection: false,
  pickedCount: 0,
  items: Object.freeze([]),
  enabledItems: Object.freeze([]),
  disabledItems: Object.freeze([]),
});

const EMPTY_HEALTH_SUMMARY: SketchHealthSummary = Object.freeze({
  tone: 'idle',
  entityCount: 0,
  dof: 0,
  openEndCount: 0,
  regionCount: 0,
  canExtrude: false,
  conflictCount: 0,
  stabilityStrokeColor: '#60a5fa',
  jumpItems: Object.freeze([]),
  primaryJumpTarget: null,
});

function toPolygonIfSupported(shape: SketchShape | null | undefined): Polygon | null {
  if (!shape) return null;
  if (shape.kind === 'polygon') return shape;
  if (shape.kind === 'rectangle') return rectangleToPolygon(shape);
  return null;
}

function isArcEdge(poly: Polygon | null, edgeIndex: number): boolean {
  if (!poly) return false;
  return Math.abs(poly.bulges?.[edgeIndex] ?? 0) > 1e-5;
}

/**
 * Evaluates EVERY constraint in `ADAPTIVE_CONSTRAINT_CATALOG` against the current selection,
 * activating ONLY geometrically valid constraints and providing an explicit i18n disabled reason
 * for every invalid one (#202 Acceptance Criterion 1).
 */
export function evaluateAdaptiveConstraintsForSelection(
  sketch: SketchState | null,
): AdaptiveConstraintEvaluation {
  if (!sketch) return EMPTY_ADAPTIVE_EVAL;
  const picked = sketch.picked ?? [];
  if (picked.length === 0) return EMPTY_ADAPTIVE_EVAL;

  const poly = toPolygonIfSupported(sketch.shape);
  const points = picked.filter(p => p.kind === 'point');
  const edges = picked.filter(p => p.kind === 'edge');
  const circles = picked.filter(p => p.kind === 'circle');
  const straightEdges = edges.filter(e => !isArcEdge(poly, e.i));
  const arcEdges = edges.filter(e => isArcEdge(poly, e.i));
  const totalCurveEntities = arcEdges.length + circles.length;

  const items: AdaptiveConstraintItem[] = ADAPTIVE_CONSTRAINT_CATALOG.map(spec => {
    switch (spec.id) {
      case 'horizontal': {
        if (straightEdges.length === 1 && points.length === 0 && totalCurveEntities === 0) {
          const already = Boolean(poly?.hv?.h?.includes(straightEdges[0]!.i));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        if (points.length === 2 && edges.length === 0 && circles.length === 0) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: totalCurveEntities > 0
            ? 'sketch.constraint.reason.straightOnly'
            : 'sketch.constraint.reason.needSingleLineOrTwoPoints',
        };
      }
      case 'vertical': {
        if (straightEdges.length === 1 && points.length === 0 && totalCurveEntities === 0) {
          const already = Boolean(poly?.hv?.v?.includes(straightEdges[0]!.i));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        if (points.length === 2 && edges.length === 0 && circles.length === 0) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: totalCurveEntities > 0
            ? 'sketch.constraint.reason.straightOnly'
            : 'sketch.constraint.reason.needSingleLineOrTwoPoints',
        };
      }
      case 'coincident': {
        if (
          (points.length === 2 && edges.length === 0 && circles.length === 0) ||
          (points.length === 1 && (edges.length === 1 || circles.length === 1)) ||
          (circles.length === 2 && points.length === 0 && edges.length === 0) ||
          (circles.length === 1 && arcEdges.length === 1)
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoPointsOrCurve',
        };
      }
      case 'parallel': {
        if (straightEdges.length >= 2 && points.length === 0 && totalCurveEntities === 0) {
          const a = straightEdges[0]!.i;
          const b = straightEdges[1]!.i;
          const already = Boolean(poly?.rules?.some(r => r.kind === 'parallel' && ((r.a === a && r.b === b) || (r.a === b && r.b === a))));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoStraightLines',
        };
      }
      case 'perpendicular': {
        if (straightEdges.length >= 2 && points.length === 0 && totalCurveEntities === 0) {
          const a = straightEdges[0]!.i;
          const b = straightEdges[1]!.i;
          const already = Boolean(poly?.rules?.some(r => r.kind === 'perpendicular' && ((r.a === a && r.b === b) || (r.a === b && r.b === a))));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoStraightLines',
        };
      }
      case 'tangent': {
        if (
          (totalCurveEntities >= 1 && picked.length === 2 && points.length === 0) ||
          (points.length === 1 && poly && (isArcEdge(poly, points[0]!.i) || isArcEdge(poly, (points[0]!.i + poly.points.length - 1) % poly.points.length)))
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needArcOrCircle',
        };
      }
      case 'equal': {
        if (
          (straightEdges.length >= 2 && points.length === 0 && totalCurveEntities === 0) ||
          (totalCurveEntities >= 2 && points.length === 0 && straightEdges.length === 0)
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needMatchingPair',
        };
      }
      case 'symmetric': {
        if ((points.length === 2 || circles.length === 2) && straightEdges.length === 1) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoItemsAndAxis',
        };
      }
      case 'fix': {
        if (points.length === 1 || (edges.length === 1 && points.length === 0) || circles.length === 1) {
          const ptIdx = points[0]?.i;
          const already = ptIdx !== undefined && Boolean(poly?.rules?.some(r => r.kind === 'fix' && r.point === ptIdx));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needSingleEntity',
        };
      }
      case 'distance': {
        if (picked.length === 2) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoEntities',
        };
      }
    }
  });

  return {
    hasSelection: true,
    pickedCount: picked.length,
    items,
    enabledItems: items.filter(i => i.enabled),
    disabledItems: items.filter(i => !i.enabled),
  };
}

function mapAdaptiveToKernelKind(id: AdaptiveConstraintId): ConstraintKind | null {
  switch (id) {
    case 'horizontal': return 'horizontal';
    case 'vertical': return 'vertical';
    case 'parallel': return 'parallel';
    case 'perpendicular': return 'perpendicular';
    case 'fix': return 'fix';
    case 'symmetric': return 'symmetric';
    case 'tangent': return 'tangent';
    case 'coincident': return 'coincident';
    case 'equal': return 'equal';
    case 'distance': return null;
  }
}

interface SemanticConflictHit {
  readonly reason: string;
  readonly conflictIds: readonly string[];
  readonly conflictLabels: readonly string[];
  readonly targetConstraintId?: string;
}

function detectDirectSemanticConflict(
  poly: Polygon,
  picked: readonly SketchPick[],
  id: AdaptiveConstraintId,
): SemanticConflictHit | null {
  const entries = constraintEntries(poly);
  const edges = picked.filter(p => p.kind === 'edge').map(p => p.i);
  const rules = poly.rules ?? [];

  if (id === 'horizontal' && edges.length === 1) {
    const ei = edges[0]!;
    if (poly.hv?.v?.includes(ei)) {
      const existing = entries.find(e => e.label === 'Vertical' && e.involves.some(p => p.kind === 'edge' && p.i === ei));
      const cid = existing?.id ?? `v:${ei}`;
      return {
        reason: `Edge ${ei + 1} is already constrained Vertical — cannot also be Horizontal.`,
        conflictIds: [cid],
        conflictLabels: [existing ? `${existing.label} (${existing.detail})` : `Vertical (edge ${ei + 1})`],
        targetConstraintId: cid,
      };
    }
  }
  if (id === 'vertical' && edges.length === 1) {
    const ei = edges[0]!;
    if (poly.hv?.h?.includes(ei)) {
      const existing = entries.find(e => e.label === 'Horizontal' && e.involves.some(p => p.kind === 'edge' && p.i === ei));
      const cid = existing?.id ?? `h:${ei}`;
      return {
        reason: `Edge ${ei + 1} is already constrained Horizontal — cannot also be Vertical.`,
        conflictIds: [cid],
        conflictLabels: [existing ? `${existing.label} (${existing.detail})` : `Horizontal (edge ${ei + 1})`],
        targetConstraintId: cid,
      };
    }
  }
  if (id === 'perpendicular' && edges.length >= 2) {
    const [a, b] = [edges[0]!, edges[1]!];
    const hasParallel = rules.some(r => r.kind === 'parallel' && ((r.a === a && r.b === b) || (r.a === b && r.b === a)));
    const bothH = poly.hv?.h?.includes(a) && poly.hv?.h?.includes(b);
    const bothV = poly.hv?.v?.includes(a) && poly.hv?.v?.includes(b);
    if (hasParallel || bothH || bothV) {
      const matches = entries.filter(e =>
        (e.label === 'Parallel' || e.label === 'Horizontal' || e.label === 'Vertical') &&
        e.involves.some(p => p.kind === 'edge' && (p.i === a || p.i === b)),
      );
      const ids = matches.length > 0 ? matches.map(m => m.id) : [`parallel:${a}:${b}`];
      const labels = matches.length > 0 ? matches.map(m => `${m.label} (${m.detail})`) : [`Parallel (edges ${a + 1}, ${b + 1})`];
      return {
        reason: `Edges ${a + 1} and ${b + 1} are already constrained parallel — Perpendicular conflicts with them.`,
        conflictIds: ids,
        conflictLabels: labels,
        targetConstraintId: ids[0],
      };
    }
  }
  if (id === 'parallel' && edges.length >= 2) {
    const [a, b] = [edges[0]!, edges[1]!];
    const hasPerp = rules.some(r => r.kind === 'perpendicular' && ((r.a === a && r.b === b) || (r.a === b && r.b === a)));
    const oneHOneV = (poly.hv?.h?.includes(a) && poly.hv?.v?.includes(b)) || (poly.hv?.v?.includes(a) && poly.hv?.h?.includes(b));
    if (hasPerp || oneHOneV) {
      const matches = entries.filter(e =>
        (e.label === 'Perpendicular' || e.label === 'Horizontal' || e.label === 'Vertical') &&
        e.involves.some(p => p.kind === 'edge' && (p.i === a || p.i === b)),
      );
      const ids = matches.length > 0 ? matches.map(m => m.id) : [`perpendicular:${a}:${b}`];
      const labels = matches.length > 0 ? matches.map(m => `${m.label} (${m.detail})`) : [`Perpendicular (edges ${a + 1}, ${b + 1})`];
      return {
        reason: `Edges ${a + 1} and ${b + 1} are already constrained perpendicular — Parallel conflicts with them.`,
        conflictIds: ids,
        conflictLabels: labels,
        targetConstraintId: ids[0],
      };
    }
  }
  if (id === 'equal' && edges.length >= 2) {
    const [a, b] = [edges[0]!, edges[1]!];
    const la = poly.lengths?.[a];
    const lb = poly.lengths?.[b];
    if (la !== undefined && lb !== undefined && Math.abs(la - lb) > 1e-3) {
      const matches = entries.filter(e =>
        e.label === 'Length' && e.involves.some(p => p.kind === 'edge' && (p.i === a || p.i === b)),
      );
      const ids = matches.length > 0 ? matches.map(m => m.id) : [`len${a}`, `len${b}`];
      const labels = matches.length > 0
        ? matches.map(m => `${m.label} (${m.detail})`)
        : [`Length edge ${a + 1} = ${la} mm`, `Length edge ${b + 1} = ${lb} mm`];
      return {
        reason: `Edges ${a + 1} (${la} mm) and ${b + 1} (${lb} mm) already have conflicting driving lengths.`,
        conflictIds: ids,
        conflictLabels: labels,
        targetConstraintId: ids[ids.length - 1],
      };
    }
  }
  return null;
}

/**
 * Applies an adaptive constraint with immediate solver preview & conflict refusal (#202 Acceptance Criterion 2).
 * Never mutates the original sketch when a conflict is detected; returns the conflicting constraint
 * set and a 1-click alternative (add driven dimension or remove conflicting constraint).
 */
export function applyAdaptiveConstraintWithConflictCheck(
  sketch: SketchState,
  constraintId: AdaptiveConstraintId,
): AdaptiveConstraintApplyResult {
  const poly = toPolygonIfSupported(sketch.shape);
  const picked = sketch.picked ?? [];
  if (!poly) {
    return {
      ok: false,
      rejected: true,
      reason: 'Select a sketch path or polygon before applying constraints.',
      conflictIds: [],
      conflictLabels: [],
      alternative: { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
    };
  }

  const dofBefore = computeSketchDofReport(sketch)?.dof ?? 0;

  // 1. Direct semantic conflict detection (catches H vs V, Parallel vs Perp, unequal driving lengths immediately)
  const directConflict = detectDirectSemanticConflict(poly, picked, constraintId);
  if (directConflict) {
    return {
      ok: false,
      rejected: true,
      reason: directConflict.reason,
      conflictIds: directConflict.conflictIds,
      conflictLabels: directConflict.conflictLabels,
      alternative: directConflict.targetConstraintId
        ? {
            kind: 'remove-conflict',
            labelKey: 'sketch.constraint.altRemoveConflict',
            targetConstraintId: directConflict.targetConstraintId,
          }
        : { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
    };
  }

  // 2. Try canonical kernel constraint solver first
  const kernelKind = mapAdaptiveToKernelKind(constraintId);
  if (kernelKind) {
    const applied = applyConstraint(poly, [...picked], kernelKind);
    if (!applied.ok) {
      const entries = constraintEntries(poly);
      const conflictIds = findRedundantConstraintIds(poly);
      const conflictLabels = conflictIds.map(cid => {
        const hit = entries.find(e => e.id === cid);
        return hit ? `${hit.label} (${hit.detail})` : cid;
      });
      return {
        ok: false,
        rejected: true,
        reason: applied.reason,
        conflictIds,
        conflictLabels: conflictLabels.length > 0 ? conflictLabels : [applied.reason],
        alternative: constraintId === 'equal'
          ? { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' }
          : conflictIds[0]
            ? {
                kind: 'remove-conflict',
                labelKey: 'sketch.constraint.altRemoveConflict',
                targetConstraintId: conflictIds[0],
              }
            : { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
      };
    }

    const solved = solveShape(applied.shape);
    const diag = diagnoseSketchWithGcs(applied.shape);
    if (solved && !solved.ok) {
      const entries = constraintEntries(poly);
      const ids = findRedundantConstraintIds(applied.shape);
      return {
        ok: false,
        rejected: true,
        reason: 'Solver failed to satisfy constraints without conflict.',
        conflictIds: ids,
        conflictLabels: ids.map(cid => {
          const hit = entries.find(e => e.id === cid);
          return hit ? `${hit.label} (${hit.detail})` : cid;
        }),
        alternative: { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
      };
    }
    const conflictingIds = diag
      ? (diag.minimalConflictingIds.length > 0
          ? diag.minimalConflictingIds
          : diag.conflictingConstraintIds.length > 0
            ? diag.conflictingConstraintIds
            : diag.redundantConstraintIds)
      : [];
    if (diag && (diag.status === 'over-constrained' || conflictingIds.length > 0)) {
      const entries = constraintEntries(applied.shape);
      const ids = conflictingIds.length > 0 ? [...conflictingIds] : findRedundantConstraintIds(applied.shape);
      const suggestedFix = diag.singleRemovalFixes[0] ?? ids[0];
      return {
        ok: false,
        rejected: true,
        reason: `Adding ${constraintId} over-constrains the sketch (${Math.max(1, ids.length)} conflicting/redundant constraint).`,
        conflictIds: ids,
        conflictLabels: ids.map(cid => {
          const hit = entries.find(e => e.id === cid);
          return hit ? `${hit.label} (${hit.detail})` : cid;
        }),
        alternative: suggestedFix
          ? { kind: 'remove-conflict', labelKey: 'sketch.constraint.altRemoveConflict', targetConstraintId: suggestedFix }
          : { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
      };
    }

    const next: SketchState = { ...sketch, shape: applied.shape };
    const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
    return {
      ok: true,
      next,
      summary: `${constraintId} applied (${dofBefore} → ${dofAfter} DOF)`,
      dofBefore,
      dofAfter,
    };
  }

  // 3. Fallback to geometric floating constraint helper (e.g. mixed distance / edge pair)
  const fallback = applyFloatingConstraintToSketch(sketch, constraintId);
  if (!fallback.ok) {
    return {
      ok: false,
      rejected: true,
      reason: fallback.reason,
      conflictIds: [],
      conflictLabels: [fallback.reason],
      alternative: { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
    };
  }
  const dofAfter = computeSketchDofReport(fallback.next)?.dof ?? dofBefore;
  return {
    ok: true,
    next: fallback.next,
    summary: fallback.summary,
    dofBefore,
    dofAfter,
  };
}

/** Executes the 1-click alternative offered after a constraint conflict refusal. */
export function applyConstraintConflictAlternative(
  sketch: SketchState,
  alternative: ConstraintConflictAlternative,
): { readonly ok: true; readonly next: SketchState; readonly summary: string } | { readonly ok: false; readonly reason: string } {
  const poly = toPolygonIfSupported(sketch.shape);
  if (!poly) return { ok: false, reason: 'No active sketch outline.' };

  if (alternative.kind === 'remove-conflict' && alternative.targetConstraintId) {
    const removed = removeConstraint(poly, alternative.targetConstraintId);
    if (removed === poly) {
      return { ok: false, reason: `Constraint ${alternative.targetConstraintId} could not be removed.` };
    }
    return {
      ok: true,
      next: { ...sketch, shape: removed },
      summary: `Removed conflicting constraint (${alternative.targetConstraintId})`,
    };
  }

  // Add non-driving reference (driven) dimension so user keeps measurement without over-constraining
  const picked = sketch.picked ?? [];
  const edges = picked.filter(p => p.kind === 'edge');
  const points = picked.filter(p => p.kind === 'point');
  let aIdx: number | null = null;
  let bIdx: number | null = null;
  if (points.length >= 2) {
    aIdx = points[0]!.i;
    bIdx = points[1]!.i;
  } else if (edges.length >= 1) {
    aIdx = edges[0]!.i;
    bIdx = (edges[0]!.i + 1) % poly.points.length;
  }
  if (aIdx === null || bIdx === null) {
    return { ok: false, reason: 'Select an edge or 2 points to add a driven reference dimension.' };
  }
  const added = addReferenceDimension(poly, aIdx, bIdx, 'distance');
  if (!added.ok) {
    return { ok: false, reason: added.reason };
  }
  return {
    ok: true,
    next: { ...sketch, shape: added.shape },
    summary: `Added driven reference dimension (P${aIdx + 1}–P${bIdx + 1})`,
  };
}

/** Deletes a constraint directly when clicking its glyph on the canvas (#202). */
export function removeConstraintGlyphFromSketch(
  sketch: SketchState,
  constraintId: string,
): { readonly ok: true; readonly next: SketchState; readonly removedLabel: string } | { readonly ok: false } {
  if (!sketch.shape || sketch.shape.kind !== 'polygon') return { ok: false };
  const entries = constraintEntries(sketch.shape);
  const hit = entries.find(e => e.id === constraintId);
  const updated = removeConstraint(sketch.shape, constraintId);
  if (updated === sketch.shape) return { ok: false };
  return {
    ok: true,
    next: { ...sketch, shape: updated },
    removedLabel: hit ? `${hit.label} (${hit.detail})` : constraintId,
  };
}

function pointZoomBox(x: number, y: number, halfSpan = 14): SketchZoomBounds2D {
  return Object.freeze([
    Object.freeze([x - halfSpan, y - halfSpan] as const),
    Object.freeze([x + halfSpan, y + halfSpan] as const),
  ] as const);
}

/**
 * Computes the complete real-time Sketch Health & Stability Grade summary for the always-on
 * DOF Status Chip (`DOF N · Open N · Regions N · Extrude Ready`) and its clickable zoom targets (#202).
 */
export function computeSketchHealthSummary(sketch: SketchState | null): SketchHealthSummary {
  if (!sketch) return EMPTY_HEALTH_SUMMARY;
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) return EMPTY_HEALTH_SUMMARY;

  let entityCount = 0;
  for (const s of shapes) {
    if (s.kind === 'polygon') entityCount += Math.max(1, s.points.length);
    else if (s.kind === 'rectangle') entityCount += 4;
    else entityCount += 1;
  }

  const dofReport = computeSketchDofReport(sketch);
  const openEndsReport = findSketchOpenEnds(sketch);
  const eligible = shapes.filter(s => !s.construction && s.kind !== 'text' && s.kind !== 'equation-curve');
  const regions = eligible.length > 0 ? detectSketchRegions(eligible) : [];
  const canExtrude = regions.length > 0 || hasAutoExtrudableRegion(shapes, sketch.selectedRegionIds);

  const dof = dofReport ? dofReport.dof : Math.max(2, entityCount * 2);
  const conflictCount = dofReport?.status === 'over-constrained'
    ? Math.max(1, dofReport.redundantCount || dofReport.conflictIds.length)
    : 0;
  const tone: SketchHealthTone =
    conflictCount > 0
      ? 'over-constrained'
      : dofReport && (dofReport.status === 'fully-constrained' || dof === 0)
        ? 'fully-defined'
        : 'under-defined';

  // CAD convention entity colors (always paired with icon + text label, never color alone):
  // Blue = free / under-defined, High-contrast white-ink = fully-defined / fixed, Red = conflict
  const stabilityStrokeColor =
    tone === 'over-constrained'
      ? '#f87171'
      : tone === 'fully-defined'
        ? '#f8fafc'
        : '#60a5fa';

  const jumpItems: SketchHealthJumpItem[] = [];

  // 1. Conflicts first
  if (dofReport) {
    for (const item of dofReport.items) {
      if (item.kind !== 'conflict') continue;
      if (!item.bounds) continue;
      jumpItems.push({
        id: `conflict:${item.id}`,
        category: 'conflict',
        label: item.label,
        detail: item.detail,
        bounds: item.bounds,
        pick: item.pick,
      });
    }
  }

  // 2. Open endpoints
  for (const [idx, end] of openEndsReport.ends.entries()) {
    jumpItems.push({
      id: `open:${end.chainIndex}:${end.role}:${idx}`,
      category: 'open-end',
      label: end.label,
      detail: `(${Math.round(end.point[0] * 10) / 10}, ${Math.round(end.point[1] * 10) / 10})`,
      bounds: pointZoomBox(end.point[0], end.point[1], 14),
    });
  }

  // 3. Under-constrained DOF entities
  if (dofReport) {
    for (const item of dofReport.items) {
      if (item.kind === 'conflict' || !item.bounds) continue;
      jumpItems.push({
        id: `dof:${item.id}`,
        category: 'dof',
        label: item.label,
        detail: item.detail,
        bounds: item.bounds,
        pick: item.pick,
      });
    }
  }

  // 4. Enclosed extrudable regions
  for (const [idx, reg] of regions.entries()) {
    const span = Math.max(16, Math.sqrt(Math.max(1, reg.area)) * 0.9);
    jumpItems.push({
      id: `region:${reg.id}:${idx}`,
      category: 'region',
      label: `Region ${idx + 1}`,
      detail: `${Math.round(reg.area)} mm²`,
      bounds: pointZoomBox(reg.centroid[0], reg.centroid[1], span),
    });
  }

  return {
    tone,
    entityCount,
    dof,
    openEndCount: openEndsReport.ends.length,
    regionCount: regions.length,
    canExtrude,
    conflictCount,
    stabilityStrokeColor,
    jumpItems,
    primaryJumpTarget: jumpItems[0] ?? null,
  };
}

/** Read opt-in project setting for strict fully-defined extrude gating (default: false). */
export function loadRequireFullyDefinedSetting(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(REQUIRE_FULLY_DEFINED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Persist opt-in project setting for strict fully-defined extrude gating. */
export function saveRequireFullyDefinedSetting(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REQUIRE_FULLY_DEFINED_STORAGE_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export interface UnderConstrainedExtrudeDecision {
  readonly allow: boolean;
  readonly showOneTimeWarning: boolean;
  readonly blockedReasonKey?: StudioMessageKey;
}

/**
 * Enforces the #202 Stability Grade policy:
 * - Fully-defined is a stability grade, NOT a gate by default (`allow: true`).
 * - When extruding an under-constrained sketch (`dof > 0`), warns ONCE per session.
 * - Only blocks if the user explicitly enabled `requireFullyDefined` in project settings.
 */
export function evaluateUnderConstrainedExtrudeGate(
  health: SketchHealthSummary,
  opts: { readonly requireFullyDefined: boolean; readonly alreadyWarnedThisSession: boolean },
): UnderConstrainedExtrudeDecision {
  if (health.dof <= 0 || health.tone === 'fully-defined') {
    return { allow: true, showOneTimeWarning: false };
  }
  if (opts.requireFullyDefined) {
    return {
      allow: false,
      showOneTimeWarning: false,
      blockedReasonKey: 'sketch.dof.requireFullyDefinedBlocked',
    };
  }
  return {
    allow: true,
    showOneTimeWarning: !opts.alreadyWarnedThisSession,
  };
}

/** Pure helper mapping a SketchDofItem to a SketchHealthJumpItem if bounds exist. */
export function dofItemToJumpItem(item: SketchDofItem): SketchHealthJumpItem | null {
  if (!item.bounds) return null;
  return {
    id: `dof:${item.id}`,
    category: item.kind === 'conflict' ? 'conflict' : 'dof',
    label: item.label,
    detail: item.detail,
    bounds: item.bounds,
    pick: item.pick,
  };
}
