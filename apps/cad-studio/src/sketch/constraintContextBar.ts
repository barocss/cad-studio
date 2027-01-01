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
import { loadStudioLocale, t as studioT, type StudioI18nKey } from '../i18n/studioI18n';
import { localizeConstraintRefusalReason } from '../i18n/sketchFeatureUxI18n';
import {
  addReferenceDimension,
  applyConstraint,
  arcOf,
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
import { applyFloatingConstraintToSketch, computeAnalyticBulgeForRadius } from './canvasVectorNetwork';
import { findSketchOpenEnds } from './openEnds';
import {
  addSketchGeometricConstraint,
  applyShapesToSketch,
  getSketchGeometricConstraints,
  getSketchShapes,
  isShapeFixed,
  setShapeFixed,
  type PersistedGeometricConstraintKind,
} from './sketch2dTransform';
import { computeSketchDofReport, type SketchDofItem, type SketchDofReport, type SketchZoomBounds2D } from './sketchDofReport';
import { expandSketchShapesForRegions, hasAutoExtrudableRegion } from './sketchUxV2';
import { rectangleToPolygon } from './vectorNetworkSketch';
import { encodeCrossShapeDimKey, resolveCrossShapeAnchor, resolveCrossShapeMeasure } from '../viewport/crossShapeDimension';

export type AdaptiveConstraintId =
  | 'horizontal'
  | 'vertical'
  | 'dimension'
  | 'coincident'
  | 'midpoint'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'equal'
  | 'symmetric'
  | 'fix'
  | 'distance';

export interface AdaptiveConstraintSelectionContext {
  readonly selectedShapeIndices?: readonly number[];
  readonly isPathEditing?: boolean;
  readonly pathEditShapeIndex?: number | null;
  readonly pathEditVertexCount?: number;
  readonly pathEditSegmentCount?: number;
}

export interface AdaptiveConstraintSpec {
  readonly id: AdaptiveConstraintId;
  readonly glyph: string;
  readonly labelKey: StudioMessageKey;
  readonly shortLabelKey: StudioMessageKey;
}

export const ADAPTIVE_CONSTRAINT_CATALOG: readonly AdaptiveConstraintSpec[] = Object.freeze([
  Object.freeze({ id: 'horizontal', glyph: '―', labelKey: 'sketch.constraint.horizontal', shortLabelKey: 'sketch.constraint.short.horizontal' }),
  Object.freeze({ id: 'vertical', glyph: '│', labelKey: 'sketch.constraint.vertical', shortLabelKey: 'sketch.constraint.short.vertical' }),
  Object.freeze({ id: 'dimension', glyph: '↦', labelKey: 'sketch.constraint.dimension', shortLabelKey: 'sketch.constraint.short.dimension' }),
  Object.freeze({ id: 'coincident', glyph: '⊙', labelKey: 'sketch.constraint.coincident', shortLabelKey: 'sketch.constraint.short.coincident' }),
  Object.freeze({ id: 'midpoint', glyph: '△', labelKey: 'sketch.constraint.midpoint', shortLabelKey: 'sketch.constraint.short.midpoint' }),
  Object.freeze({ id: 'parallel', glyph: '∥', labelKey: 'sketch.constraint.parallel', shortLabelKey: 'sketch.constraint.short.parallel' }),
  Object.freeze({ id: 'perpendicular', glyph: '⊥', labelKey: 'sketch.constraint.perpendicular', shortLabelKey: 'sketch.constraint.short.perpendicular' }),
  Object.freeze({ id: 'tangent', glyph: '⌒', labelKey: 'sketch.constraint.tangent', shortLabelKey: 'sketch.constraint.short.tangent' }),
  Object.freeze({ id: 'equal', glyph: '=', labelKey: 'sketch.constraint.equal', shortLabelKey: 'sketch.constraint.short.equal' }),
  Object.freeze({ id: 'symmetric', glyph: '⇔', labelKey: 'sketch.constraint.symmetric', shortLabelKey: 'sketch.constraint.short.symmetric' }),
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

function isBezierEdge(poly: Polygon | null, edgeIndex: number): boolean {
  if (!poly) return false;
  return Boolean(poly.beziers?.[edgeIndex]);
}

function isOpenStraightLine(shape: SketchShape | null | undefined): boolean {
  return Boolean(
    shape &&
    shape.kind === 'polygon' &&
    !shape.closed &&
    shape.points.length === 2 &&
    !(shape.bulges?.some(b => Math.abs(b) > 1e-5)) &&
    !(shape.beziers?.some(Boolean)),
  );
}

function isOpenArcSegment(shape: SketchShape | null | undefined): boolean {
  return Boolean(
    shape &&
    shape.kind === 'polygon' &&
    !shape.closed &&
    shape.points.length === 2 &&
    shape.bulges?.some(b => Math.abs(b) > 1e-5),
  );
}

/**
 * Evaluates EVERY constraint in `ADAPTIVE_CONSTRAINT_CATALOG` against the current selection
 * across ALL 3 Studio selection channels:
 * 1. Explicit `sketch.picked` (edge / vertex / circle picks & DOF jump picks)
 * 2. Path Edit Mode (`isPathEditing`, `pathEditShapeIndex`, vertex/segment picks)
 * 3. Select (V) Object Mode (`selectedShapeIndices` — line, rect, circle, polygon, multi-selection)
 *
 * Activates ONLY geometrically valid constraints and provides an explicit i18n disabled reason
 * for every invalid one (#202 Acceptance Criterion 1).
 */
export function evaluateAdaptiveConstraintsForSelection(
  sketch: SketchState | null,
  selectionContext?: AdaptiveConstraintSelectionContext,
): AdaptiveConstraintEvaluation {
  if (!sketch) return EMPTY_ADAPTIVE_EVAL;
  const picked = sketch.picked ?? [];
  const allShapes = getSketchShapes(sketch);
  const validShapeIndices = (selectionContext?.selectedShapeIndices ?? []).filter(
    i => i >= 0 && i < allShapes.length,
  );
  const isPathEditing = Boolean(
    selectionContext?.isPathEditing &&
    selectionContext.pathEditShapeIndex !== null &&
    selectionContext.pathEditShapeIndex !== undefined &&
    selectionContext.pathEditShapeIndex >= 0 &&
    selectionContext.pathEditShapeIndex < allShapes.length,
  );

  // Determine effective selection counts & entity classification across all 3 selection sources
  let pickedCount = picked.length;
  let pointsCount = 0;
  let straightEdgesCount = 0;
  let arcEdgesCount = 0;
  let circlesCount = 0;
  let closedShapesCount = 0;
  let singleEdgeIndex: number | null = null;
  let singlePointIndex: number | null = null;
  let pairEdgeA: number | null = null;
  let pairEdgeB: number | null = null;
  let activePoly: Polygon | null = toPolygonIfSupported(sketch.shape);
  let singleSelectedShape: SketchShape | null = null;
  let multiAllRectangles = false;
  let multiAllSlots = false;

  if (picked.length > 0 && !(!isPathEditing && validShapeIndices.length >= 2)) {
    const pts = picked.filter(p => p.kind === 'point');
    const eds = picked.filter(p => p.kind === 'edge');
    const circs = picked.filter(p => p.kind === 'circle');
    const straightEds = eds.filter(e => !isArcEdge(activePoly, e.i) && !isBezierEdge(activePoly, e.i));
    const arcEds = eds.filter(e => isArcEdge(activePoly, e.i));
    pointsCount = pts.length;
    straightEdgesCount = straightEds.length;
    arcEdgesCount = arcEds.length;
    circlesCount = circs.length;
    if (straightEds.length === 1) singleEdgeIndex = straightEds[0]!.i;
    if (straightEds.length >= 2) {
      pairEdgeA = straightEds[0]!.i;
      pairEdgeB = straightEds[1]!.i;
    }
    if (pts.length === 1) singlePointIndex = pts[0]!.i;
  } else if (isPathEditing) {
    const edited = allShapes[selectionContext!.pathEditShapeIndex!];
    activePoly = toPolygonIfSupported(edited);
    const vCount = selectionContext?.pathEditVertexCount ?? 0;
    const sCount = selectionContext?.pathEditSegmentCount ?? 0;
    if (vCount > 0 || sCount > 0) {
      pickedCount = vCount + sCount;
      pointsCount = vCount;
      straightEdgesCount = sCount;
    } else if (isOpenStraightLine(edited)) {
      pickedCount = 1;
      straightEdgesCount = 1;
      singleEdgeIndex = 0;
    } else if (isOpenArcSegment(edited)) {
      pickedCount = 1;
      arcEdgesCount = 1;
    } else {
      // Active Path Edit on polygon/rect/circle: surface vertex/segment constraint context immediately
      pickedCount = 1;
      pointsCount = 1;
      singlePointIndex = 0;
    }
  } else if (validShapeIndices.length > 0) {
    pickedCount = validShapeIndices.length;
    const selectedShapes = validShapeIndices.map(i => allShapes[i]!);
    if (selectedShapes.length === 1) {
      const only = selectedShapes[0]!;
      singleSelectedShape = only;
      activePoly = toPolygonIfSupported(only);
      if (isOpenStraightLine(only)) {
        straightEdgesCount = 1;
        singleEdgeIndex = 0;
      } else if (isOpenArcSegment(only)) {
        arcEdgesCount = 1;
      } else if (only.kind === 'circle') {
        circlesCount = 1;
      } else if (only.kind === 'rectangle' || only.kind === 'polygon' || only.kind === 'slot') {
        closedShapesCount = 1;
        straightEdgesCount = 1;
        singleEdgeIndex = 0;
      } else {
        closedShapesCount = 1;
      }
    } else {
      multiAllRectangles = selectedShapes.every(sh => sh.kind === 'rectangle');
      multiAllSlots = selectedShapes.every(sh => sh.kind === 'slot');
      for (const sh of selectedShapes) {
        if (isOpenStraightLine(sh)) straightEdgesCount += 1;
        else if (isOpenArcSegment(sh)) arcEdgesCount += 1;
        else if (sh.kind === 'circle') circlesCount += 1;
        else closedShapesCount += 1;
      }
    }
  } else {
    return EMPTY_ADAPTIVE_EVAL;
  }

  const totalEdges = straightEdgesCount + arcEdgesCount;
  const totalCurveEntities = arcEdgesCount + circlesCount;

  const items: AdaptiveConstraintItem[] = ADAPTIVE_CONSTRAINT_CATALOG.map(spec => {
    switch (spec.id) {
      case 'horizontal': {
        if (straightEdgesCount === 1 && pointsCount === 0 && totalCurveEntities === 0) {
          const already = singleEdgeIndex !== null && Boolean(activePoly?.hv?.h?.includes(singleEdgeIndex));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        if (pointsCount === 2 && totalEdges === 0 && circlesCount === 0) {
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
        if (straightEdgesCount === 1 && pointsCount === 0 && totalCurveEntities === 0) {
          const already = singleEdgeIndex !== null && Boolean(activePoly?.hv?.v?.includes(singleEdgeIndex));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        if (pointsCount === 2 && totalEdges === 0 && circlesCount === 0) {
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
      case 'dimension': {
        if (
          straightEdgesCount === 1 ||
          arcEdgesCount === 1 ||
          circlesCount === 1 ||
          closedShapesCount === 1 ||
          pointsCount === 2
        ) {
          const already = singleEdgeIndex !== null && Boolean(activePoly?.lengths?.[singleEdgeIndex] !== undefined);
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needDimensionable',
        };
      }
      case 'coincident': {
        if (
          (pointsCount === 2 && totalEdges === 0 && circlesCount === 0 && closedShapesCount === 0) ||
          (pointsCount === 1 && (totalEdges === 1 || circlesCount === 1) && closedShapesCount === 0) ||
          (circlesCount >= 2 && pointsCount === 0 && totalEdges === 0 && closedShapesCount === 0) ||
          (circlesCount === 1 && (arcEdgesCount === 1 || straightEdgesCount === 1) && closedShapesCount === 0) ||
          (arcEdgesCount >= 2 && pointsCount === 0 && circlesCount === 0 && straightEdgesCount === 0 && closedShapesCount === 0) ||
          (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0)
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoPointsOrCurve',
        };
      }
      case 'midpoint': {
        if (
          (pointsCount === 1 && straightEdgesCount === 1 && circlesCount === 0 && closedShapesCount === 0) ||
          (circlesCount === 1 && straightEdgesCount === 1 && pointsCount === 0 && closedShapesCount === 0) ||
          (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0) ||
          ((circlesCount === 1 || straightEdgesCount === 1) && closedShapesCount === 1 && pointsCount === 0)
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needPointAndLine',
        };
      }
      case 'parallel': {
        if (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0) {
          const already = pairEdgeA !== null && pairEdgeB !== null && Boolean(
            activePoly?.rules?.some(r => r.kind === 'parallel' && ((r.a === pairEdgeA && r.b === pairEdgeB) || (r.a === pairEdgeB && r.b === pairEdgeA))),
          );
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoStraightLines',
        };
      }
      case 'perpendicular': {
        if (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0) {
          const already = pairEdgeA !== null && pairEdgeB !== null && Boolean(
            activePoly?.rules?.some(r => r.kind === 'perpendicular' && ((r.a === pairEdgeA && r.b === pairEdgeB) || (r.a === pairEdgeB && r.b === pairEdgeA))),
          );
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
          (totalCurveEntities >= 1 && (pickedCount === 1 || pickedCount === 2) && pointsCount === 0) ||
          (pointsCount === 1 && singlePointIndex !== null && activePoly && (
            isArcEdge(activePoly, singlePointIndex) ||
            isArcEdge(activePoly, (singlePointIndex + activePoly.points.length - 1) % activePoly.points.length)
          ))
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
          (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0) ||
          (totalCurveEntities >= 2 && pointsCount === 0 && straightEdgesCount === 0 && closedShapesCount === 0) ||
          multiAllRectangles ||
          multiAllSlots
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
        if (
          ((pointsCount === 2 || circlesCount === 2) && straightEdgesCount === 1 && closedShapesCount === 0) ||
          (straightEdgesCount >= 2 && pointsCount === 0 && totalCurveEntities === 0 && closedShapesCount === 0)
        ) {
          return { ...spec, enabled: true };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needTwoItemsAndAxis',
        };
      }
      case 'fix': {
        if (
          pointsCount === 1 ||
          (totalEdges === 1 && pointsCount === 0) ||
          circlesCount === 1 ||
          closedShapesCount === 1
        ) {
          const already =
            isShapeFixed(singleSelectedShape) ||
            (singlePointIndex !== null && Boolean(
              activePoly?.rules?.some(r => r.kind === 'fix' && r.point === singlePointIndex),
            ));
          return { ...spec, enabled: true, alreadyApplied: already };
        }
        return {
          ...spec,
          enabled: false,
          disabledReasonKey: 'sketch.constraint.reason.needSingleEntity',
        };
      }
      case 'distance': {
        if (pickedCount === 2) {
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
    pickedCount,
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
    case 'midpoint': return null;
    case 'equal': return 'equal';
    case 'distance': return null;
    case 'dimension': return null;
  }
}

interface SemanticConflictHit {
  readonly reason: string;
  readonly conflictIds: readonly string[];
  readonly conflictLabels: readonly string[];
  readonly targetConstraintId?: string;
}

function cT(key: StudioI18nKey, vars?: Record<string, string | number>): string {
  return studioT(loadStudioLocale(), key, vars);
}

function localizedConstraintName(id: AdaptiveConstraintId): string {
  return cT(`sketch.constraint.${id}` as StudioI18nKey);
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
        reason: cT('sketch.constraint.conflictVertHoriz', { edge: ei + 1 }),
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
        reason: cT('sketch.constraint.conflictHorizVert', { edge: ei + 1 }),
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
        reason: cT('sketch.constraint.conflictParPerp', { a: a + 1, b: b + 1 }),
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
        reason: cT('sketch.constraint.conflictPerpPar', { a: a + 1, b: b + 1 }),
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
        reason: cT('sketch.constraint.conflictEqualLen', { a: a + 1, b: b + 1, la, lb }),
        conflictIds: ids,
        conflictLabels: labels,
        targetConstraintId: ids[ids.length - 1],
      };
    }
  }
  return null;
}

export function requiredEntityCountForConstraint(id: AdaptiveConstraintId): 1 | 2 {
  if (id === 'horizontal' || id === 'vertical' || id === 'fix' || id === 'dimension') {
    return 1;
  }
  return 2;
}

/**
 * Resolves default fallback picks when an object-mode rectangle/polygon is selected without
 * explicit vertex/edge sub-picks. `fix` targets vertex 0 so the solver receives a valid point pick.
 */
export function resolveFallbackConstraintPicks(
  poly: Polygon | null,
  constraintId: AdaptiveConstraintId,
): SketchPick[] {
  if (!poly) return [];
  if (constraintId === 'fix') {
    if (poly.points.length > 1) return [{ kind: 'point' as const, i: 1 }];
    return poly.points.length > 0 ? [{ kind: 'point' as const, i: 0 }] : [];
  }
  return [{ kind: 'edge' as const, i: 0 }];
}

/**
 * Applies an adaptive constraint with immediate solver preview & conflict refusal (#202 Acceptance Criterion 2).
 * Never mutates the original sketch when a conflict is detected; returns the conflicting constraint
 * set and a 1-click alternative (add driven dimension or remove conflicting constraint).
 */
export function applyAdaptiveConstraintWithConflictCheck(
  sketch: SketchState,
  constraintId: AdaptiveConstraintId,
  selectionContext?: AdaptiveConstraintSelectionContext,
): AdaptiveConstraintApplyResult {
  const allShapes = getSketchShapes(sketch);
  const validShapeIndices = (selectionContext?.selectedShapeIndices ?? []).filter(
    i => i >= 0 && i < allShapes.length,
  );
  const targetShapeIndex =
    selectionContext?.isPathEditing && selectionContext.pathEditShapeIndex !== null && selectionContext.pathEditShapeIndex !== undefined
      ? selectionContext.pathEditShapeIndex
      : validShapeIndices[0];

  // If applying to a shape selected in Object Mode or armed sub-entity pick (even if it sits in `sketch.done`),
  // resolve `allShapes[targetShapeIndex]` first before falling back to `sketch.shape`.
  const targetShape =
    (targetShapeIndex !== undefined && targetShapeIndex >= 0 && targetShapeIndex < allShapes.length
      ? allShapes[targetShapeIndex]
      : undefined) ?? sketch.shape;

  const dofBefore = computeSketchDofReport(sketch)?.dof ?? 0;

  // Issue #537 [P1] & #2D-7: Multi-shape Object-Mode 2-entity geometric constraints across separate open lines,
  // circles, or rectangles (e.g. Shift-clicking or box-selecting 2 lines and clicking Parallel / Perpendicular / Equal / Coincident / Distance).
  if (!selectionContext?.isPathEditing && validShapeIndices.length >= 2) {
    const selectedEntries = validShapeIndices.map(idx => ({ idx, shape: allShapes[idx]! }));
    const openLines = selectedEntries.filter(
      (e): e is { idx: number; shape: Polygon } => e.shape.kind === 'polygon' && isOpenStraightLine(e.shape),
    );
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const commitMultiShapes = (
      updates: ReadonlyMap<number, SketchShape>,
      customSummary?: string,
      persistConstraint?: { readonly kind: PersistedGeometricConstraintKind; readonly indices: readonly number[] },
    ): AdaptiveConstraintApplyResult => {
      const nextShapes = allShapes.map((sh, i) => updates.get(i) ?? sh);
      let next = applyShapesToSketch(sketch, nextShapes, validShapeIndices[0]!, { preserveRegions: true });
      if (persistConstraint) {
        next = addSketchGeometricConstraint(next, persistConstraint.kind, persistConstraint.indices);
      }
      const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
      return {
        ok: true,
        next,
        summary: customSummary ?? cT(
          persistConstraint ? 'sketch.constraint.persistedSummary' : 'sketch.constraint.alignedSummary',
          { name: localizedConstraintName(constraintId) },
        ),
        dofBefore,
        dofAfter,
      };
    };

    if ((constraintId === 'parallel' || constraintId === 'perpendicular') && openLines.length >= 2) {
      const ref = openLines[0]!.shape;
      const [a0, a1] = ref.points;
      const rdx = a1[0] - a0[0];
      const rdy = a1[1] - a0[1];
      const rLen = Math.hypot(rdx, rdy);
      if (rLen > 1e-6) {
        const ux = rdx / rLen;
        const uy = rdy / rLen;
        const tx = constraintId === 'parallel' ? ux : -uy;
        const ty = constraintId === 'parallel' ? uy : ux;
        const refIsH = Boolean(ref.hv?.h?.includes(0)) || Math.abs(rdy) < 1e-5;
        const refIsV = Boolean(ref.hv?.v?.includes(0)) || Math.abs(rdx) < 1e-5;
        const updates = new Map<number, SketchShape>();
        for (const item of openLines.slice(1)) {
          const [b0, b1] = item.shape.points;
          const bdx = b1[0] - b0[0];
          const bdy = b1[1] - b0[1];
          const bLen = Math.hypot(bdx, bdy);
          if (bLen <= 1e-6) continue;
          const sign = bdx * tx + bdy * ty >= 0 ? 1 : -1;
          const mx = (b0[0] + b1[0]) * 0.5;
          const my = (b0[1] + b1[1]) * 0.5;
          const hx = tx * sign * bLen * 0.5;
          const hy = ty * sign * bLen * 0.5;
          const nextPts: [number, number][] = [
            [round2(mx - hx), round2(my - hy)],
            [round2(mx + hx), round2(my + hy)],
          ];
          const nextHv =
            constraintId === 'parallel'
              ? (refIsH ? { h: [0], v: [] } : refIsV ? { h: [], v: [0] } : item.shape.hv)
              : (refIsH ? { h: [], v: [0] } : refIsV ? { h: [0], v: [] } : item.shape.hv);
          updates.set(item.idx, {
            ...item.shape,
            points: nextPts,
            ...(nextHv ? { hv: nextHv } : {}),
          });
        }
        if (updates.size > 0) {
          return commitMultiShapes(updates, undefined, {
            kind: constraintId,
            indices: openLines.map(e => e.idx),
          });
        }
      }
    }

    if (constraintId === 'equal') {
      if (openLines.length >= 2) {
        const [a0, a1] = openLines[0]!.shape.points;
        const targetLen = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
        if (targetLen > 1e-4) {
          const targetRounded = round2(targetLen);
          const updates = new Map<number, SketchShape>();
          updates.set(openLines[0]!.idx, {
            ...openLines[0]!.shape,
            lengths: { ...(openLines[0]!.shape.lengths ?? {}), 0: targetRounded },
          });
          for (const item of openLines.slice(1)) {
            const [b0, b1] = item.shape.points;
            const bdx = b1[0] - b0[0];
            const bdy = b1[1] - b0[1];
            const bLen = Math.hypot(bdx, bdy);
            const ux = bLen > 1e-6 ? bdx / bLen : 1;
            const uy = bLen > 1e-6 ? bdy / bLen : 0;
            const mx = (b0[0] + b1[0]) * 0.5;
            const my = (b0[1] + b1[1]) * 0.5;
            const hx = ux * targetLen * 0.5;
            const hy = uy * targetLen * 0.5;
            updates.set(item.idx, {
              ...item.shape,
              points: [
                [round2(mx - hx), round2(my - hy)],
                [round2(mx + hx), round2(my + hy)],
              ],
              lengths: { ...(item.shape.lengths ?? {}), 0: targetRounded },
            });
          }
          return commitMultiShapes(updates, undefined, {
            kind: 'equal',
            indices: openLines.map(e => e.idx),
          });
        }
      }
      const circles = selectedEntries.filter(
        (e): e is { idx: number; shape: Extract<SketchShape, { kind: 'circle' }> } => e.shape.kind === 'circle',
      );
      if (circles.length >= 2) {
        const targetR = circles[0]!.shape.r;
        const updates = new Map<number, SketchShape>();
        for (const item of circles.slice(1)) {
          updates.set(item.idx, { ...item.shape, r: targetR });
        }
        if (updates.size > 0) {
          return commitMultiShapes(updates, undefined, {
            kind: 'equal',
            indices: circles.map(e => e.idx),
          });
        }
      }
      const rects = selectedEntries.filter(
        (e): e is { idx: number; shape: Extract<SketchShape, { kind: 'rectangle' }> } => e.shape.kind === 'rectangle',
      );
      if (rects.length >= 2) {
        const w0 = Math.abs(rects[0]!.shape.b[0] - rects[0]!.shape.a[0]);
        const h0 = Math.abs(rects[0]!.shape.b[1] - rects[0]!.shape.a[1]);
        const updates = new Map<number, SketchShape>();
        for (const item of rects.slice(1)) {
          const cx = (item.shape.a[0] + item.shape.b[0]) * 0.5;
          const cy = (item.shape.a[1] + item.shape.b[1]) * 0.5;
          updates.set(item.idx, {
            ...item.shape,
            a: [round2(cx - w0 * 0.5), round2(cy - h0 * 0.5)],
            b: [round2(cx + w0 * 0.5), round2(cy + h0 * 0.5)],
          });
        }
        if (updates.size > 0) {
          return commitMultiShapes(updates, undefined, {
            kind: 'equal',
            indices: rects.map(e => e.idx),
          });
        }
      }
      const openArcsEq = selectedEntries.filter(
        (e): e is { idx: number; shape: Polygon } => e.shape.kind === 'polygon' && isOpenArcSegment(e.shape),
      );
      if (openArcsEq.length >= 2) {
        const refArc = openArcsEq[0]!.shape;
        const refInfo = arcOf(refArc.points[0]!, refArc.points[1]!, refArc.bulges![0]!);
        if (Number.isFinite(refInfo.radius) && refInfo.radius > 1e-4) {
          const updates = new Map<number, SketchShape>();
          for (const item of openArcsEq.slice(1)) {
            const res = computeAnalyticBulgeForRadius(
              item.shape.points[0]!,
              item.shape.points[1]!,
              item.shape.bulges?.[0] ?? 0.25,
              refInfo.radius,
            );
            if (res.ok) {
              updates.set(item.idx, {
                ...item.shape,
                bulges: [res.bulge, 0],
                radii: { ...(item.shape.radii ?? {}), 0: round2(refInfo.radius) },
              });
            }
          }
          if (updates.size > 0) {
            return commitMultiShapes(updates, undefined, {
              kind: 'equal',
              indices: openArcsEq.map(e => e.idx),
            });
          }
        }
      }
      const slotsEq = selectedEntries.filter(
        (e): e is { idx: number; shape: Extract<SketchShape, { kind: 'slot' }> } => e.shape.kind === 'slot',
      );
      if (slotsEq.length >= 2) {
        const refSlot = slotsEq[0]!.shape;
        const refLen = Math.hypot(refSlot.b[0] - refSlot.a[0], refSlot.b[1] - refSlot.a[1]);
        const updates = new Map<number, SketchShape>();
        for (const item of slotsEq.slice(1)) {
          const curDx = item.shape.b[0] - item.shape.a[0];
          const curDy = item.shape.b[1] - item.shape.a[1];
          const curLen = Math.hypot(curDx, curDy);
          const ux = curLen > 1e-6 ? curDx / curLen : 1;
          const uy = curLen > 1e-6 ? curDy / curLen : 0;
          updates.set(item.idx, {
            ...item.shape,
            b: [round2(item.shape.a[0] + ux * refLen), round2(item.shape.a[1] + uy * refLen)],
            r: refSlot.r,
          });
        }
        if (updates.size > 0) {
          return commitMultiShapes(updates, undefined, {
            kind: 'equal',
            indices: slotsEq.map(e => e.idx),
          });
        }
      }
    }

    if (constraintId === 'coincident' && openLines.length >= 2) {
      const refPts = openLines[0]!.shape.points;
      const moveItem = openLines[1]!;
      const movPts = moveItem.shape.points;
      let bestDist = Infinity;
      let bestRef = refPts[0]!;
      let bestMovIdx = 0;
      for (const rp of refPts) {
        for (let mi = 0; mi < movPts.length; mi++) {
          const mp = movPts[mi]!;
          const d = Math.hypot(rp[0] - mp[0], rp[1] - mp[1]);
          if (d < bestDist) {
            bestDist = d;
            bestRef = rp;
            bestMovIdx = mi;
          }
        }
      }
      const nextPts = movPts.map((p, i) => (i === bestMovIdx ? [bestRef[0], bestRef[1]] as [number, number] : p));
      const updates = new Map<number, SketchShape>([[moveItem.idx, { ...moveItem.shape, points: nextPts }]]);
      return commitMultiShapes(updates, undefined, {
        kind: 'coincident',
        indices: [openLines[0]!.idx, moveItem.idx],
      });
    }

    if ((constraintId === 'horizontal' || constraintId === 'vertical') && openLines.length >= 2) {
      const updates = new Map<number, SketchShape>();
      for (const item of openLines) {
        const [a, b] = item.shape.points;
        const nextPoints: [number, number][] = constraintId === 'horizontal'
          ? [[a[0], a[1]], [b[0], a[1]]]
          : [[a[0], a[1]], [a[0], b[1]]];
        updates.set(item.idx, {
          ...item.shape,
          points: nextPoints,
          hv: constraintId === 'horizontal' ? { h: [0], v: [] } : { h: [], v: [0] },
        });
      }
      return commitMultiShapes(updates);
    }

    const circles = selectedEntries.filter(
      (e): e is { idx: number; shape: Extract<SketchShape, { kind: 'circle' }> } => e.shape.kind === 'circle',
    );
    const openArcs = selectedEntries.filter(
      (e): e is { idx: number; shape: Polygon } => e.shape.kind === 'polygon' && isOpenArcSegment(e.shape),
    );

    // Midpoint on Circle+Line, Line+Line, Circle+Polygon/Rect, or Line+Polygon/Rect (#1384)
    if (constraintId === 'midpoint') {
      const closedHostEntries = selectedEntries
        .map(entry => ({ idx: entry.idx, poly: entry.shape.kind === 'rectangle' || (entry.shape.kind === 'polygon' && entry.shape.closed) ? toPolygonIfSupported(entry.shape) : null }))
        .filter((e): e is { idx: number; poly: Polygon } => Boolean(e.poly && e.poly.points.length >= 2));

      const nearestEdgeMidpoint = (host: Polygon, refPt: readonly [number, number]): [number, number] | null => {
        const n = host.points.length;
        const segCount = host.closed ? n : n - 1;
        let bestD = Infinity;
        let bestMid: [number, number] | null = null;
        for (let i = 0; i < segCount; i++) {
          if (Math.abs(host.bulges?.[i] ?? 0) > 1e-4) continue;
          const a = host.points[i]!;
          const b = host.points[(i + 1) % n]!;
          const mid: [number, number] = [
          Math.round(((a[0] + b[0]) * 0.5) * 100) / 100,
          Math.round(((a[1] + b[1]) * 0.5) * 100) / 100,
        ];
          const d = Math.hypot(refPt[0] - mid[0], refPt[1] - mid[1]);
          if (d < bestD) { bestD = d; bestMid = mid; }
        }
        return bestMid;
      };

      if (circles.length === 1 && openLines.length === 1) {
        const circ = circles[0]!;
        const ln = openLines[0]!;
        const [a, b] = ln.shape.points;
        const mid: [number, number] = [round2((a![0] + b![0]) * 0.5), round2((a![1] + b![1]) * 0.5)];
        if (!isShapeFixed(circ.shape)) {
          return commitMultiShapes(new Map([[circ.idx, { ...circ.shape, c: mid }]]));
        }
        if (!isShapeFixed(ln.shape)) {
          const dx = circ.shape.c[0] - mid[0];
          const dy = circ.shape.c[1] - mid[1];
          const movedPts = ln.shape.points.map(p => [round2(p[0] + dx), round2(p[1] + dy)] as [number, number]);
          return commitMultiShapes(new Map([[ln.idx, { ...ln.shape, points: movedPts }]]));
        }
      }

      if (openLines.length >= 2) {
        const anchor = isShapeFixed(openLines[1]!.shape) && !isShapeFixed(openLines[0]!.shape) ? openLines[1]! : openLines[0]!;
        const moveItem = anchor === openLines[0] ? openLines[1]! : openLines[0]!;
        if (!isShapeFixed(moveItem.shape)) {
          const [a, b] = anchor.shape.points;
          const mid: [number, number] = [round2((a![0] + b![0]) * 0.5), round2((a![1] + b![1]) * 0.5)];
          const movPts = moveItem.shape.points;
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < movPts.length; i++) {
            const d = Math.hypot(movPts[i]![0] - mid[0], movPts[i]![1] - mid[1]);
            if (d < bestDist) { bestDist = d; bestIdx = i; }
          }
          const nextPts = movPts.map((p, i) => (i === bestIdx ? mid : [p[0], p[1]] as [number, number]));
          return commitMultiShapes(new Map([[moveItem.idx, { ...moveItem.shape, points: nextPts }]]));
        }
      }

      if (circles.length === 1 && closedHostEntries.length >= 1 && !isShapeFixed(circles[0]!.shape)) {
        const circ = circles[0]!;
        const mid = nearestEdgeMidpoint(closedHostEntries[0]!.poly, circ.shape.c);
        if (mid) return commitMultiShapes(new Map([[circ.idx, { ...circ.shape, c: mid }]]));
      }

      if (openLines.length === 1 && closedHostEntries.length >= 1 && !isShapeFixed(openLines[0]!.shape)) {
        const ln = openLines[0]!;
        const host = closedHostEntries[0]!.poly;
        let bestEndIdx = 0;
        let bestMid: [number, number] | null = null;
        let bestDist = Infinity;
        for (let i = 0; i < ln.shape.points.length; i++) {
          const m = nearestEdgeMidpoint(host, ln.shape.points[i]!);
          if (!m) continue;
          const d = Math.hypot(ln.shape.points[i]![0] - m[0], ln.shape.points[i]![1] - m[1]);
          if (d < bestDist) { bestDist = d; bestEndIdx = i; bestMid = m; }
        }
        if (bestMid) {
          const nextPts = ln.shape.points.map((p, i) => (i === bestEndIdx ? bestMid! : [p[0], p[1]] as [number, number]));
          return commitMultiShapes(new Map([[ln.idx, { ...ln.shape, points: nextPts }]]));
        }
      }
    }

    // Coincident on Circle+Circle (concentric), Circle+Arc (concentric), Arc+Arc (concentric), or Circle+Line (snap endpoint to rim)
    if (constraintId === 'coincident') {
      if (circles.length >= 2) {
        const existingGeo = getSketchGeometricConstraints(sketch);
        const c0Idx = circles[0]!.idx;
        const c1Idx = circles[1]!.idx;
        const existingTangent = existingGeo.find(
          c => c.kind === 'tangent' && c.shapeIndices.includes(c0Idx) && c.shapeIndices.includes(c1Idx),
        );
        if (existingTangent) {
          return {
            ok: false,
            rejected: true,
            reason: cT('sketch.constraint.conflictTangentCoincident'),
            conflictIds: [existingTangent.id],
            conflictLabels: [localizedConstraintName('tangent')],
            alternative: { kind: 'remove-conflict', labelKey: 'sketch.constraint.altRemoveConflict', targetConstraintId: existingTangent.id },
          };
        }
        const anchorC = circles[0]!.shape.c;
        const updates = new Map<number, SketchShape>();
        for (const item of circles.slice(1)) {
          updates.set(item.idx, { ...item.shape, c: [anchorC[0], anchorC[1]] });
        }
        return commitMultiShapes(updates, undefined, {
          kind: 'coincident',
          indices: circles.map(item => item.idx),
        });
      }
      if (circles.length === 1 && openLines.length === 1) {
        const circ = circles[0]!.shape;
        const ln = openLines[0]!;
        const [p0, p1] = ln.shape.points;
        const d0 = Math.abs(Math.hypot(p0[0] - circ.c[0], p0[1] - circ.c[1]) - circ.r);
        const d1 = Math.abs(Math.hypot(p1[0] - circ.c[0], p1[1] - circ.c[1]) - circ.r);
        const moveIdx = d0 <= d1 ? 0 : 1;
        const targetPt = ln.shape.points[moveIdx]!;
        const vx = targetPt[0] - circ.c[0];
        const vy = targetPt[1] - circ.c[1];
        const vLen = Math.hypot(vx, vy);
        const snapped: [number, number] =
          vLen > 1e-6
            ? [round2(circ.c[0] + (vx / vLen) * circ.r), round2(circ.c[1] + (vy / vLen) * circ.r)]
            : [round2(circ.c[0] + circ.r), round2(circ.c[1])];
        const nextPts = ln.shape.points.map((pt, idx) => (idx === moveIdx ? snapped : [pt[0], pt[1]] as [number, number]));
        return commitMultiShapes(new Map([[ln.idx, { ...ln.shape, points: nextPts }]]));
      }
      if (circles.length === 1 && openArcs.length === 1) {
        const circ = circles[0]!;
        const arcItem = openArcs[0]!;
        const arcInfo = arcOf(arcItem.shape.points[0]!, arcItem.shape.points[1]!, arcItem.shape.bulges![0]!);
        return commitMultiShapes(new Map([[circ.idx, { ...circ.shape, c: [round2(arcInfo.center[0]), round2(arcInfo.center[1])] }]]));
      }
      if (openArcs.length >= 2) {
        const refArc = openArcs[0]!.shape;
        const refInfo = arcOf(refArc.points[0]!, refArc.points[1]!, refArc.bulges![0]!);
        const updates = new Map<number, SketchShape>();
        for (const item of openArcs.slice(1)) {
          const curInfo = arcOf(item.shape.points[0]!, item.shape.points[1]!, item.shape.bulges![0]!);
          const dx = refInfo.center[0] - curInfo.center[0];
          const dy = refInfo.center[1] - curInfo.center[1];
          updates.set(item.idx, {
            ...item.shape,
            points: item.shape.points.map(p => [round2(p[0] + dx), round2(p[1] + dy)] as [number, number]),
          });
        }
        if (updates.size > 0) return commitMultiShapes(updates);
      }
    }

    // Tangent on Circle+Circle, Circle+Line, Circle+Arc, Line+Arc, or Circle+Rectangle/Polygon
    if (constraintId === 'tangent') {
      if (circles.length >= 2) {
        const c1Item = circles[0]!;
        const c1 = c1Item.shape;
        const c2Item = circles[1]!;
        const c2 = c2Item.shape;
        const existingGeo = getSketchGeometricConstraints(sketch);
        const existingCoincident = existingGeo.find(
          c => c.kind === 'coincident' && c.shapeIndices.includes(c1Item.idx) && c.shapeIndices.includes(c2Item.idx),
        );
        const dx = c2.c[0] - c1.c[0];
        const dy = c2.c[1] - c1.c[1];
        const dist = Math.hypot(dx, dy);
        // Two concentric circles cannot satisfy non-degenerate tangency (#2013).
        if (existingCoincident || dist < 1e-4) {
          const conflictId = existingCoincident?.id ?? `coincident:${c1Item.idx}:${c2Item.idx}`;
          return {
            ok: false,
            rejected: true,
            reason: cT('sketch.constraint.conflictCoincidentTangent'),
            conflictIds: [conflictId],
            conflictLabels: [localizedConstraintName('coincident')],
            alternative: { kind: 'remove-conflict', labelKey: 'sketch.constraint.altRemoveConflict', targetConstraintId: conflictId },
          };
        }
        const ux = dx / dist;
        const uy = dy / dist;
        // Prefer external tangency (r1 + r2) unless c2 is clearly inside c1
        const internalDist = Math.abs(c1.r - c2.r);
        const externalDist = c1.r + c2.r;
        const targetDist = internalDist > 1e-4 && Math.abs(dist - internalDist) < Math.abs(dist - externalDist) * 0.45
          ? internalDist
          : externalDist;
        const nextCenter: [number, number] = [round2(c1.c[0] + ux * targetDist), round2(c1.c[1] + uy * targetDist)];
        return commitMultiShapes(new Map([[c2Item.idx, { ...c2, c: nextCenter }]]), undefined, {
          kind: 'tangent',
          indices: [c1Item.idx, c2Item.idx],
        });
      }
      if (circles.length === 1 && openLines.length === 1) {
        const circItem = circles[0]!;
        const circ = circItem.shape;
        const [a, b] = openLines[0]!.shape.points;
        const ldx = b[0] - a[0];
        const ldy = b[1] - a[1];
        const lLen = Math.hypot(ldx, ldy);
        if (lLen > 1e-6) {
          const nx = -ldy / lLen;
          const ny = ldx / lLen;
          const signedDist = (circ.c[0] - a[0]) * nx + (circ.c[1] - a[1]) * ny;
          const sign = signedDist >= 0 ? 1 : -1;
          const shift = sign * circ.r - signedDist;
          const nextC: [number, number] = [round2(circ.c[0] + nx * shift), round2(circ.c[1] + ny * shift)];
          return commitMultiShapes(new Map([[circItem.idx, { ...circ, c: nextC }]]));
        }
      }
      if (openArcs.length === 1 && openLines.length === 1) {
        const arcItem = openArcs[0]!;
        const arcInfo = arcOf(arcItem.shape.points[0]!, arcItem.shape.points[1]!, arcItem.shape.bulges![0]!);
        const [a, b] = openLines[0]!.shape.points;
        const ldx = b[0] - a[0];
        const ldy = b[1] - a[1];
        const lLen = Math.hypot(ldx, ldy);
        if (lLen > 1e-6 && Number.isFinite(arcInfo.radius) && arcInfo.radius > 1e-6) {
          const nx = -ldy / lLen;
          const ny = ldx / lLen;
          const signedDist = (arcInfo.center[0] - a[0]) * nx + (arcInfo.center[1] - a[1]) * ny;
          const sign = signedDist >= 0 ? 1 : -1;
          const shift = sign * arcInfo.radius - signedDist;
          const movedPts = arcItem.shape.points.map(
            p => [round2(p[0] + nx * shift), round2(p[1] + ny * shift)] as [number, number],
          );
          return commitMultiShapes(new Map([[arcItem.idx, { ...arcItem.shape, points: movedPts }]]));
        }
      }
      if (circles.length === 1 && openArcs.length === 1) {
        const circItem = circles[0]!;
        const circ = circItem.shape;
        const arcInfo = arcOf(openArcs[0]!.shape.points[0]!, openArcs[0]!.shape.points[1]!, openArcs[0]!.shape.bulges![0]!);
        if (Number.isFinite(arcInfo.radius) && arcInfo.radius > 1e-6) {
          const dx = circ.c[0] - arcInfo.center[0];
          const dy = circ.c[1] - arcInfo.center[1];
          const d = Math.hypot(dx, dy);
          const ux = d > 1e-6 ? dx / d : 1;
          const uy = d > 1e-6 ? dy / d : 0;
          const targetD = arcInfo.radius + circ.r;
          const nextC: [number, number] = [round2(arcInfo.center[0] + ux * targetD), round2(arcInfo.center[1] + uy * targetD)];
          return commitMultiShapes(new Map([[circItem.idx, { ...circ, c: nextC }]]));
        }
      }
      if (openArcs.length >= 2) {
        const arc1Info = arcOf(openArcs[0]!.shape.points[0]!, openArcs[0]!.shape.points[1]!, openArcs[0]!.shape.bulges![0]!);
        const arc2Item = openArcs[1]!;
        const arc2Info = arcOf(arc2Item.shape.points[0]!, arc2Item.shape.points[1]!, arc2Item.shape.bulges![0]!);
        if (Number.isFinite(arc1Info.radius) && Number.isFinite(arc2Info.radius) && arc1Info.radius > 1e-6 && arc2Info.radius > 1e-6) {
          const dx = arc2Info.center[0] - arc1Info.center[0];
          const dy = arc2Info.center[1] - arc1Info.center[1];
          const d = Math.hypot(dx, dy);
          const ux = d > 1e-6 ? dx / d : 1;
          const uy = d > 1e-6 ? dy / d : 0;
          const targetD = arc1Info.radius + arc2Info.radius;
          const shiftX = arc1Info.center[0] + ux * targetD - arc2Info.center[0];
          const shiftY = arc1Info.center[1] + uy * targetD - arc2Info.center[1];
          const movedPts = arc2Item.shape.points.map(
            p => [round2(p[0] + shiftX), round2(p[1] + shiftY)] as [number, number],
          );
          return commitMultiShapes(new Map([[arc2Item.idx, { ...arc2Item.shape, points: movedPts }]]));
        }
      }
      if (circles.length === 1 && selectedEntries.length >= 2) {
        const circItem = circles[0]!;
        const circ = circItem.shape;
        const other = selectedEntries.find(e => e.idx !== circItem.idx);
        const otherPoly = other ? toPolygonIfSupported(other.shape) : null;
        if (otherPoly && otherPoly.points.length >= 2) {
          const nPts = otherPoly.points.length;
          const edgeCount = otherPoly.closed ? nPts : nPts - 1;
          let bestShift: [number, number] | null = null;
          let bestAbsShift = Infinity;
          for (let ei = 0; ei < edgeCount; ei++) {
            if (Math.abs(otherPoly.bulges?.[ei] ?? 0) > 1e-5) continue;
            const a = otherPoly.points[ei]!;
            const b = otherPoly.points[(ei + 1) % nPts]!;
            const ldx = b[0] - a[0];
            const ldy = b[1] - a[1];
            const lLen = Math.hypot(ldx, ldy);
            if (lLen <= 1e-6) continue;
            const nx = -ldy / lLen;
            const ny = ldx / lLen;
            const signedDist = (circ.c[0] - a[0]) * nx + (circ.c[1] - a[1]) * ny;
            const sign = signedDist >= 0 ? 1 : -1;
            const shift = sign * circ.r - signedDist;
            if (Math.abs(shift) < bestAbsShift) {
              bestAbsShift = Math.abs(shift);
              bestShift = [nx * shift, ny * shift];
            }
          }
          if (bestShift) {
            const nextC: [number, number] = [round2(circ.c[0] + bestShift[0]), round2(circ.c[1] + bestShift[1])];
            return commitMultiShapes(new Map([[circItem.idx, { ...circ, c: nextC }]]));
          }
        }
      }
    }

    // Symmetric on 2 Circles + 1 Line axis OR 2 Open Lines across axis
    if (constraintId === 'symmetric') {
      if (circles.length === 2 && openLines.length === 1) {
        const c1 = circles[0]!.shape;
        const c2Item = circles[1]!;
        const [a, b] = openLines[0]!.shape.points;
        const ldx = b[0] - a[0];
        const ldy = b[1] - a[1];
        const lLen2 = ldx * ldx + ldy * ldy;
        if (lLen2 > 1e-8) {
          const tProj = ((c1.c[0] - a[0]) * ldx + (c1.c[1] - a[1]) * ldy) / lLen2;
          const footX = a[0] + tProj * ldx;
          const footY = a[1] + tProj * ldy;
          const mirroredC: [number, number] = [round2(2 * footX - c1.c[0]), round2(2 * footY - c1.c[1])];
          return commitMultiShapes(new Map([[c2Item.idx, { ...c2Item.shape, c: mirroredC, r: c1.r }]]));
        }
      }
      if (openLines.length >= 2) {
        const l1 = openLines[0]!.shape;
        const l2Item = openLines[1]!;
        const mirroredPts: [number, number][] = l1.points.map(p => [round2(-p[0]), round2(p[1])]);
        return commitMultiShapes(new Map([[l2Item.idx, { ...l2Item.shape, points: mirroredPts }]]));
      }
    }

    if (constraintId === 'distance') {
      const anchorForEntry = (entry: { readonly idx: number; readonly shape: SketchShape }) => {
        if (entry.shape.kind === 'circle' || entry.shape.kind === 'slot') {
          return resolveCrossShapeAnchor(sketch, entry.idx, 'center', 0);
        }
        return resolveCrossShapeAnchor(sketch, entry.idx, 'vertex', 0);
      };
      const anchorA = anchorForEntry(selectedEntries[0]!);
      const anchorB = anchorForEntry(selectedEntries[1]!);
      const measure = anchorA && anchorB ? resolveCrossShapeMeasure(anchorA, anchorB) : null;
      if (measure) {
        const xKey = encodeCrossShapeDimKey(measure);
        const next: SketchState = { ...sketch, picked: [], editDim: xKey };
        return {
          ok: true,
          next,
          summary: `${localizedConstraintName('distance')}: ${round2(measure.value)} mm`,
          dofBefore,
          dofAfter: dofBefore,
        };
      }
    }
  }

  // Handle Dimension (`치수` / `Dim`) cleanly on single line / arc / circle / rectangle
  if (constraintId === 'dimension' && targetShape) {
    const commitUpdatedShape = (updated: SketchShape, label: string): AdaptiveConstraintApplyResult => {
      const next = targetShapeIndex !== undefined && targetShapeIndex >= 0 && targetShapeIndex < allShapes.length
        ? applyShapesToSketch(
            sketch,
            allShapes.map((sh, idx) => (idx === targetShapeIndex ? updated : sh)),
            targetShapeIndex,
            { preserveRegions: true },
          )
        : { ...sketch, shape: updated };
      const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
      return { ok: true, next, summary: label, dofBefore, dofAfter };
    };
    if (targetShape.kind === 'polygon' && targetShape.points.length >= 2) {
      const edgeIdx = sketch.picked?.find(p => p.kind === 'edge')?.i ?? 0;
      const a = targetShape.points[edgeIdx]!;
      const b = targetShape.points[(edgeIdx + 1) % targetShape.points.length]!;
      const len = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 100) / 100;
      if (len > 1e-4) {
        const updated: Polygon = {
          ...targetShape,
          lengths: { ...(targetShape.lengths ?? {}), [edgeIdx]: len },
        };
        return commitUpdatedShape(updated, `Driving length ${len} mm applied`);
      }
    } else if (targetShape.kind === 'rectangle') {
      const poly = rectangleToPolygon(targetShape);
      const w = Math.round(Math.abs(targetShape.b[0] - targetShape.a[0]) * 100) / 100;
      const h = Math.round(Math.abs(targetShape.b[1] - targetShape.a[1]) * 100) / 100;
      const updated: Polygon = { ...poly, lengths: { ...(poly.lengths ?? {}), 0: w, 1: h } };
      return commitUpdatedShape(updated, `Driving dimensions ${w} × ${h} mm applied`);
    } else if (targetShape.kind === 'circle') {
      const diam = Math.round(targetShape.r * 2 * 100) / 100;
      const updatedCircle: Extract<SketchShape, { kind: 'circle' }> = {
        ...targetShape,
        expressions: { ...(targetShape.expressions ?? {}), diameter: String(diam) },
      };
      const committed = commitUpdatedShape(updatedCircle, `Diameter Ø${diam} mm`);
      if (committed.ok) {
        return {
          ...committed,
          next: { ...committed.next, editDim: 'diameter' },
        };
      }
      return committed;
    } else if (targetShape.kind === 'slot') {
      const len = Math.round(Math.hypot(targetShape.b[0] - targetShape.a[0], targetShape.b[1] - targetShape.a[1]) * 100) / 100;
      const updatedSlot: Extract<SketchShape, { kind: 'slot' }> = {
        ...targetShape,
        expressions: { ...(targetShape.expressions ?? {}), length: String(len) },
      };
      const committed = commitUpdatedShape(updatedSlot, `Slot length ${len} mm`);
      if (committed.ok) {
        return {
          ...committed,
          next: { ...committed.next, editDim: 'slot-length' },
        };
      }
      return committed;
    }
  }

  // Handle Horizontal / Vertical directly on a selected Slot (Wave 24 P1.1)
  if (
    (constraintId === 'horizontal' || constraintId === 'vertical') &&
    targetShape &&
    targetShape.kind === 'slot' &&
    targetShapeIndex !== undefined
  ) {
    const dx = targetShape.b[0] - targetShape.a[0];
    const dy = targetShape.b[1] - targetShape.a[1];
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const nextB: [number, number] =
        constraintId === 'horizontal'
          ? [round2(targetShape.a[0] + (dx >= 0 ? len : -len)), targetShape.a[1]]
          : [targetShape.a[0], round2(targetShape.a[1] + (dy >= 0 ? len : -len))];
      const updatedSlot: Extract<SketchShape, { kind: 'slot' }> = {
        ...targetShape,
        b: nextB,
      };
      const next = applyShapesToSketch(
        sketch,
        allShapes.map((sh, idx) => (idx === targetShapeIndex ? updatedSlot : sh)),
        targetShapeIndex,
        { preserveRegions: true },
      );
      const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
      return {
        ok: true,
        next,
        summary: cT('sketch.constraint.appliedSummary', { name: localizedConstraintName(constraintId), before: dofBefore, after: dofAfter }),
        dofBefore,
        dofAfter,
      };
    }
  }

  // Handle Horizontal / Vertical directly on a selected 2-point open line segment in Object Mode
  if (
    (constraintId === 'horizontal' || constraintId === 'vertical') &&
    targetShape &&
    targetShape.kind === 'polygon' &&
    isOpenStraightLine(targetShape) &&
    targetShapeIndex !== undefined
  ) {
    const existingH = targetShape.hv?.h?.includes(0);
    const existingV = targetShape.hv?.v?.includes(0);
    if (constraintId === 'horizontal' && existingV) {
      return {
        ok: false,
        rejected: true,
        reason: cT('sketch.constraint.conflictVertHoriz', { edge: 1 }),
        conflictIds: ['v:0'],
        conflictLabels: ['Vertical (edge 1)'],
        alternative: { kind: 'remove-conflict', labelKey: 'sketch.constraint.altRemoveConflict', targetConstraintId: 'v:0' },
      };
    }
    if (constraintId === 'vertical' && existingH) {
      return {
        ok: false,
        rejected: true,
        reason: cT('sketch.constraint.conflictHorizVert', { edge: 1 }),
        conflictIds: ['h:0'],
        conflictLabels: ['Horizontal (edge 1)'],
        alternative: { kind: 'remove-conflict', labelKey: 'sketch.constraint.altRemoveConflict', targetConstraintId: 'h:0' },
      };
    }
    const [a, b] = targetShape.points;
    const nextPoints: [number, number][] = constraintId === 'horizontal'
      ? [[a[0], a[1]], [b[0], a[1]]]
      : [[a[0], a[1]], [a[0], b[1]]];
    const updated: Polygon = {
      ...targetShape,
      points: nextPoints,
      hv: constraintId === 'horizontal' ? { h: [0], v: [] } : { h: [], v: [0] },
    };
    const next = applyShapesToSketch(
      sketch,
      allShapes.map((sh, idx) => (idx === targetShapeIndex ? updated : sh)),
      targetShapeIndex,
      { preserveRegions: true },
    );
    const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
    return {
      ok: true,
      next,
      summary: cT('sketch.constraint.appliedSummary', { name: localizedConstraintName(constraintId), before: dofBefore, after: dofAfter }),
      dofBefore,
      dofAfter,
    };
  }

  // Object-Mode `fix` on single Circle / Slot / Rectangle / Open Line / Open Arc — persists real `fixed: true`
  // without destructively converting a Rectangle/Circle/Slot into a Polygon even when an edge/vertex pick is present (#1862).
  if (
    !selectionContext?.isPathEditing
    && constraintId === 'fix'
    && targetShape
    && targetShapeIndex !== undefined
  ) {
    if (targetShape.kind === 'circle' || targetShape.kind === 'slot' || targetShape.kind === 'rectangle') {
      const fixedShape = setShapeFixed(targetShape, true);
      const next = applyShapesToSketch(
        sketch,
        allShapes.map((sh, idx) => (idx === targetShapeIndex ? fixedShape : sh)),
        targetShapeIndex,
        { preserveRegions: true },
      );
      const dofAfter = computeSketchDofReport(next)?.dof ?? Math.max(0, dofBefore - 2);
      return {
        ok: true,
        next,
        summary: cT('sketch.constraint.appliedSummary', {
          name: localizedConstraintName('fix'),
          before: dofBefore,
          after: dofAfter,
        }),
        dofBefore,
        dofAfter,
      };
    }
    if (targetShape.kind === 'polygon' && !targetShape.closed && targetShape.points.length >= 2) {
      const existingRules = targetShape.rules ?? [];
      const addedRules = targetShape.points
        .map((_, pi) => pi)
        .filter(pi => !existingRules.some(r => r.kind === 'fix' && r.point === pi))
        .map(pi => ({
          kind: 'fix' as const,
          point: pi,
          at: [targetShape.points[pi]![0], targetShape.points[pi]![1]] as [number, number],
        }));
      const updatedPoly: Polygon = {
        ...targetShape,
        rules: [...existingRules, ...addedRules],
      };
      const next = applyShapesToSketch(
        sketch,
        allShapes.map((sh, idx) => (idx === targetShapeIndex ? updatedPoly : sh)),
        targetShapeIndex,
        { preserveRegions: true },
      );
      const dofAfter = computeSketchDofReport(next)?.dof ?? Math.max(0, dofBefore - addedRules.length * 2);
      return {
        ok: true,
        next,
        summary: cT('sketch.constraint.appliedSummary', { name: localizedConstraintName('fix'), before: dofBefore, after: dofAfter }),
        dofBefore,
        dofAfter,
      };
    }
  }

  const poly = toPolygonIfSupported(targetShape);
  const picked = sketch.picked?.length
    ? sketch.picked
    : resolveFallbackConstraintPicks(poly, constraintId);
  if (!poly) {
    return {
      ok: false,
      rejected: true,
      reason: cT('sketch.constraint.needSelection'),
      conflictIds: [],
      conflictLabels: [],
      alternative: { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
    };
  }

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
      const localizedReason = localizeConstraintRefusalReason(applied.reason, loadStudioLocale());
      return {
        ok: false,
        rejected: true,
        reason: localizedReason,
        conflictIds,
        conflictLabels,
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
        reason: cT('sketch.constraint.solverFailed'),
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
        reason: cT('sketch.constraint.overConstrained', { name: localizedConstraintName(constraintId), count: Math.max(1, ids.length) }),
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

    const resolvedIdx =
      targetShapeIndex !== undefined && targetShapeIndex >= 0 && targetShapeIndex < allShapes.length
        ? targetShapeIndex
        : sketch.shape
          ? allShapes.indexOf(sketch.shape)
          : -1;
    const next: SketchState =
      resolvedIdx >= 0
        ? applyShapesToSketch(
            sketch,
            allShapes.map((sh, idx) => (idx === resolvedIdx ? applied.shape : sh)),
            resolvedIdx,
            { preserveRegions: true },
          )
        : { ...sketch, shape: applied.shape };
    const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
    return {
      ok: true,
      next,
      summary: cT('sketch.constraint.appliedSummary', { name: localizedConstraintName(constraintId), before: dofBefore, after: dofAfter }),
      dofBefore,
      dofAfter,
    };
  }

  // 2b. Single-shape sub-entity Midpoint (1 vertex + 1 straight edge on the same outline, #1384)
  if (constraintId === 'midpoint') {
    const ptPick = picked.find(p => p.kind === 'point');
    const edgePick = picked.find(p => p.kind === 'edge');
    if (ptPick && edgePick && !isArcEdge(poly, edgePick.i)) {
      const n = poly.points.length;
      const a = poly.points[edgePick.i];
      const b = poly.points[(edgePick.i + 1) % n];
      if (a && b && ptPick.i >= 0 && ptPick.i < n) {
        const isPtFixed = isShapeFixed(poly) || Boolean(poly.rules?.some(r => r.kind === 'fix' && r.point === ptPick.i));
        if (isPtFixed) {
          return {
            ok: false,
            rejected: true,
            reason: cT('sketch.constraint.solverFailed'),
            conflictIds: [],
            conflictLabels: [],
            alternative: { kind: 'add-driven-dimension', labelKey: 'sketch.constraint.altAddDrivenDim' },
          };
        }
        const mid: [number, number] = [
          Math.round(((a[0] + b[0]) * 0.5) * 100) / 100,
          Math.round(((a[1] + b[1]) * 0.5) * 100) / 100,
        ];
        const nextPoly: Polygon = {
          ...poly,
          points: poly.points.map((p, i) => (i === ptPick.i ? mid : [p[0], p[1]] as [number, number])),
        };
        const resolvedIdx =
          targetShapeIndex !== undefined && targetShapeIndex >= 0 && targetShapeIndex < allShapes.length
            ? targetShapeIndex
            : targetShape
              ? allShapes.indexOf(targetShape)
              : -1;
        const next =
          resolvedIdx >= 0
            ? applyShapesToSketch(
                sketch,
                allShapes.map((sh, i) => (i === resolvedIdx ? nextPoly : sh)),
                resolvedIdx,
                { preserveRegions: true },
              )
            : { ...sketch, shape: nextPoly };
        const dofAfter = computeSketchDofReport(next)?.dof ?? dofBefore;
        return {
          ok: true,
          next,
          summary: cT('sketch.constraint.appliedSummary', { name: localizedConstraintName(constraintId), before: dofBefore, after: dofAfter }),
          dofBefore,
          dofAfter,
        };
      }
    }
  }

  // 3. Fallback to geometric floating constraint helper (e.g. mixed distance / edge pair)
  const fallback = applyFloatingConstraintToSketch(sketch, constraintId);
  if (!fallback.ok) {
    const localizedReason = localizeConstraintRefusalReason(fallback.reason, loadStudioLocale());
    return {
      ok: false,
      rejected: true,
      reason: localizedReason,
      conflictIds: [],
      conflictLabels: [],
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
  if (!poly) return { ok: false, reason: cT('sketch.reason.constraintNoActiveOutline') };

  if (alternative.kind === 'remove-conflict' && alternative.targetConstraintId) {
    const removed = removeConstraint(poly, alternative.targetConstraintId);
    if (removed === poly) {
      return { ok: false, reason: cT('sketch.reason.constraintRemoveFailed', { id: alternative.targetConstraintId }) };
    }
    return {
      ok: true,
      next: { ...sketch, shape: removed },
      summary: cT('sketch.constraint.removedSummary', { id: alternative.targetConstraintId }),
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
    return { ok: false, reason: cT('sketch.reason.constraintDrivenNeedPick') };
  }
  const added = addReferenceDimension(poly, aIdx, bIdx, 'distance');
  if (!added.ok) {
    return { ok: false, reason: added.reason };
  }
  return {
    ok: true,
    next: { ...sketch, shape: added.shape },
    summary: cT('sketch.constraint.drivenAddedSummary', { a: aIdx + 1, b: bIdx + 1 }),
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

export interface ComputeSketchHealthOptions {
  readonly dofReport?: SketchDofReport | null;
  readonly regions?: readonly ReturnType<typeof detectSketchRegions>[number][];
}

/**
 * Computes the complete real-time Sketch Health & Stability Grade summary for the always-on
 * DOF Status Chip (`DOF N · Open N · Regions N · Extrude Ready`) and its clickable zoom targets (#202).
 */
export function computeSketchHealthSummary(
  sketch: SketchState | null,
  precomputed?: ComputeSketchHealthOptions,
): SketchHealthSummary {
  if (!sketch) return EMPTY_HEALTH_SUMMARY;
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) return EMPTY_HEALTH_SUMMARY;

  let entityCount = 0;
  for (const s of shapes) {
    if (s.kind === 'polygon') entityCount += Math.max(1, s.points.length);
    else if (s.kind === 'rectangle') entityCount += 4;
    else entityCount += 1;
  }

  const dofReport = precomputed && 'dofReport' in precomputed
    ? (precomputed.dofReport ?? null)
    : computeSketchDofReport(sketch);
  const openEndsReport = findSketchOpenEnds(sketch);
  const regions = precomputed?.regions !== undefined
    ? precomputed.regions
    : (() => {
        const eligible = expandSketchShapesForRegions(shapes);
        return eligible.length > 0 ? detectSketchRegions(eligible).filter(r => Math.abs(r.area) >= 0.05) : [];
      })();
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
  const regionLocale = loadStudioLocale();
  for (const [idx, reg] of regions.entries()) {
    const span = Math.max(16, Math.sqrt(Math.max(1, reg.area)) * 0.9);
    jumpItems.push({
      id: `region:${reg.id}:${idx}`,
      category: 'region',
      label: studioT(regionLocale, 'sketch.dof.regionLabel', { index: idx + 1 }),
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

export interface ArmedConstraintSubEntityHit {
  readonly shapeIndex: number;
  readonly pick: SketchPick;
}

/**
 * Hit-test individual polygon/rectangle vertices and edges when an adaptive constraint tool
 * (`H`, `V`, `=`, `⊥`, `∥`, `Fix`, `Coincident`, `Tangent`) is armed from the toolbar (Wave 24 P1.1).
 */
export function pickSubEntityForArmedConstraint(
  shapes: readonly SketchShape[],
  pt: readonly [number, number],
  tolMm: number,
  constraintId: AdaptiveConstraintId,
): ArmedConstraintSubEntityHit | null {
  const preferVertex = constraintId === 'fix' || constraintId === 'coincident' || constraintId === 'midpoint' || constraintId === 'symmetric';
  let bestVertex: { readonly shapeIndex: number; readonly i: number; readonly dist: number } | null = null;
  let bestEdge: { readonly shapeIndex: number; readonly i: number; readonly dist: number } | null = null;

  for (let shapeIndex = 0; shapeIndex < shapes.length; shapeIndex++) {
    const sh = shapes[shapeIndex];
    if (!sh || sh.construction) continue;
    const poly = toPolygonIfSupported(sh);
    if (!poly || poly.points.length < 2) continue;

    // 1. Vertex check
    for (let i = 0; i < poly.points.length; i++) {
      const p = poly.points[i]!;
      const d = Math.hypot(pt[0] - p[0], pt[1] - p[1]);
      if (d <= tolMm && (!bestVertex || d < bestVertex.dist)) {
        bestVertex = { shapeIndex, i, dist: d };
      }
    }

    // 2. Edge check (point-to-segment distance)
    const edgeCount = poly.closed ? poly.points.length : poly.points.length - 1;
    for (let i = 0; i < edgeCount; i++) {
      const a = poly.points[i]!;
      const b = poly.points[(i + 1) % poly.points.length]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      if (l2 <= 1e-8) continue;
      const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2));
      const d = Math.hypot(pt[0] - (a[0] + dx * t), pt[1] - (a[1] + dy * t));
      if (d <= tolMm && (!bestEdge || d < bestEdge.dist)) {
        bestEdge = { shapeIndex, i, dist: d };
      }
    }
  }

  if (preferVertex) {
    if (bestVertex) return { shapeIndex: bestVertex.shapeIndex, pick: { kind: 'point', i: bestVertex.i } };
    if (bestEdge) return { shapeIndex: bestEdge.shapeIndex, pick: { kind: 'edge', i: bestEdge.i } };
    return null;
  }
  if (bestEdge) return { shapeIndex: bestEdge.shapeIndex, pick: { kind: 'edge', i: bestEdge.i } };
  if (bestVertex) return { shapeIndex: bestVertex.shapeIndex, pick: { kind: 'point', i: bestVertex.i } };
  return null;
}
