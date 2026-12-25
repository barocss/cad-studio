import type { Dispatch, RefObject, SetStateAction } from 'react';
import {
  expressionParameterNames,
  isReservedParameterIdentifier,
  PARAMETER_NAME,
} from '@barocss/cad-model/engine';
import { toggleBandPick } from '@barocss/cad-model/sketch/band';
import type { SketchNode } from '@barocss/cad-model/doc';
import { ellipseMatches } from '@barocss/cad-model/sketch/ellipse';
import { isDefaultPlane } from '@barocss/cad-model/sketch';
import { commitDimension, commitInlineDimension, dimensionLabel, dimensionValue, drivingDimensionValue, isSettled, isVerifiedFixedTriangleEdit, type EditRefusalClassification, type Polygon } from '@barocss/cad-model/sketch';
import { sketchClick } from '@barocss/cad-model/sketch';
import { nextPicks, samePick, type SketchPendingParam, type SketchPick } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  hasActiveExpressionEditor,
  tryInsertDimensionReference,
  type DimensionReferenceSource,
  type StagedDimensionPromotion,
} from '../app/expressionReferenceBridge';
import type { InlineSketchDimensionConfirmMeta } from '../ui/InlineSketchDimension';
import { circleAxisPairConflict, circleDistanceConflict, concentricCircleDistanceConflict, edgeCircleDistanceConflict, equalArcRadiusConflict, fixedArcRadiusConflict, fixedPointDistanceConflict, opposingLengthConflict } from '../sketch/constraintList';
import type { CoordinateIntent } from '../sketch/coordinateFeedback';
import { matchesStoredTriangle } from '../sketch/fixedTriangleEditor';
import type { SceneSketchActions } from './SceneViewport';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { resolveFilletPointCoordinate } from './sketchPointDrag';
import { normalizePolygonDimKey } from './sketchDimensionGeometry';
import {
  activateDraftShapeInPlace,
  applyCrossShapeDimension,
  encodeCrossShapeDimKey,
  isCrossShapeDimKey,
  resolveCrossShapeAnchor,
  resolveCrossShapeMeasure,
  resolveCrossShapeMeasureFromKey,
  type CrossShapeAnchor,
} from './crossShapeDimension';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import { commitDimensionFlipSafe } from '../sketch/flipSafeDimension';

const outlinePickIssues = {
  dimension: 'Pick two points on the same outline to add a distance constraint.',
  select: 'Select points on one outline at a time.',
  inactive: 'Pick a point on the active outline.',
};
export const isOutlinePickIssue = (reason: string | undefined) =>
  reason === outlinePickIssues.dimension || reason === outlinePickIssues.select || reason === outlinePickIssues.inactive;

function bareSketchParamSymbol(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return PARAMETER_NAME.test(trimmed) && !isReservedParameterIdentifier(trimmed) ? trimmed : null;
}

function resolveSketchDimRefSource(
  key: string,
  shape: SketchShape,
): DimensionReferenceSource | null {
  const exprMap = (shape as { expressions?: Record<string, string>; dimHints?: Record<string, string> });
  const exprKey = key === 'slot-length' ? 'length' : key === 'slot-width' ? 'width' : key;
  const rawExpr = exprMap.expressions?.[exprKey] ?? exprMap.dimHints?.[exprKey] ?? null;
  const symbol = bareSketchParamSymbol(rawExpr);
  const dependsOnParameters = rawExpr ? expressionParameterNames(rawExpr) : undefined;

  let value = NaN;
  if (shape.kind === 'polygon') {
    const drv = drivingDimensionValue(shape, key);
    value = drv ?? dimensionValue(shape, key) ?? NaN;
  } else if (shape.kind === 'circle') {
    value = key === 'radius' ? shape.r : 2 * shape.r;
  } else if (shape.kind === 'rectangle') {
    value = key === 'height' ? Math.abs(shape.b[1] - shape.a[1]) : Math.abs(shape.b[0] - shape.a[0]);
  } else if (shape.kind === 'slot') {
    value = key === 'slot-width' ? shape.r * 2 : Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]);
  }
  if (!Number.isFinite(value)) return null;
  return {
    sourceId: 'sk-dim:' + key,
    symbol,
    value,
    unitKind: 'linear',
    dependsOnParameters,
    payload: { surface: 'sketch', shape, key: exprKey },
  };
}

function attachShapeExprAndPending<T extends SketchShape>(
  target: T,
  key: string,
  expr: string | null | undefined,
  pendingAdditions: Record<string, SketchPendingParam>,
): T {
  const baseExprs: Record<string, string> = { ...((target as { expressions?: Record<string, string> }).expressions ?? {}) };
  if (expr === null) delete baseExprs[key];
  else if (typeof expr === 'string' && expr.trim().length > 0) baseExprs[key] = expr.trim();

  const baseHints = target.dimHints ? { ...target.dimHints } : undefined;
  if (baseHints) delete baseHints[key];

  const basePending: Record<string, SketchPendingParam> = {
    ...(target.pendingParams ?? {}),
    ...pendingAdditions,
  };

  return {
    ...target,
    ...(Object.keys(baseExprs).length ? { expressions: baseExprs } : { expressions: undefined }),
    ...(baseHints !== undefined ? { dimHints: Object.keys(baseHints).length ? baseHints : undefined } : {}),
    ...(Object.keys(basePending).length ? { pendingParams: basePending } : {}),
  } as T;
}

/** A panel input may outlive the render that owned its draft. */
export function ownsPanelDrivingDimension<T>(doc: T, currentDoc: T, owner: SketchState | null,
  rendered: SketchState | null, generation: number, currentGeneration: number): boolean {
  return doc === currentDoc && owner !== null && rendered === owner && generation === currentGeneration;
}

interface ReopenedSketchSource { source: SketchNode; recoveredLengths: WeakSet<Polygon> }

interface SketchViewportInputs {
  liveShape: RefObject<SketchShape | null>;
  sketch: SketchState | null;
  currentSketchSource(): ReopenedSketchSource | undefined;
  setSketch: Dispatch<SetStateAction<SketchState | null>>;
  setSketchError(reason: string, classification?: EditRefusalClassification): void;
  offerEllipseAxes?(draft: SketchState): void;
  clearOutlinePickIssue(): void;
  updateCircleDiameter(shape: Extract<SketchShape, { kind: 'circle' }>, diameter: number): void;
  setConstraintConflict(reason: string, source: Polygon, ids: readonly string[]): void;
  updateShape: SceneSketchActions['onSketchShape'];
  trimSketch: NonNullable<SceneSketchActions['onSketchTrim']>;
  autoScaleOnFirstDimension?: boolean;
  recordSketchDraft?: (before: SketchState, after: SketchState) => void;
  setActiveOutline?: (next: SketchState) => void;
  onActivateShapeIndex?: (shapeIndex: number) => void;
}

/** Authoring may recover only the stored, literal main outline of a single XY sketch. */
function canRecoverLength(sketch: SketchState | null, opened: ReopenedSketchSource | undefined, source: Polygon): boolean {
  const node = opened?.source;
  if (!sketch || sketch.shape !== source || !isDefaultPlane(sketch.plane) ||
    sketch.done?.length || sketch.band || sketch.association || sketch.associationDetached ||
    node?.profile !== 'polygon' || node.on || node.association ||
    node.regions?.length || node.holes?.length || node.construction?.length) return false;

  // A recovered shape is admitted only by identity in the edit session that produced it.
  if (opened?.recoveredLengths.has(source)) return true;
  return matchesStoredTriangle(node, source);
}

/** Viewport gestures use Studio's existing sketch state and shape history. */
export function studioSketchViewportActions({ liveShape, sketch, currentSketchSource, setSketch, setSketchError, offerEllipseAxes, clearOutlinePickIssue, updateCircleDiameter, setConstraintConflict, updateShape, trimSketch, autoScaleOnFirstDimension = true, recordSketchDraft, setActiveOutline, onActivateShapeIndex }: SketchViewportInputs): SceneSketchActions & {
  recoverPanelDimension(source: Polygon, field: 'lengths' | 'radii', edge: number, value: number): boolean;
  recoverPanelCoordinate(intent: CoordinateIntent): boolean;
} {
  const reportArcConflict = (source: Polygon, key: string, value: number, conflict: NonNullable<ReturnType<typeof fixedArcRadiusConflict>>) => {
    const [a, b] = conflict.points, chord = Number(conflict.chord.toPrecision(12));
    const minimum = Number((conflict.chord / 2).toPrecision(12));
    setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the ${chord} mm chord set by fixed points ${a + 1} and ${b + 1}. The radius must be at least ${minimum} mm.`, source, conflict.ids);
  };
  const reportEqualArcConflict = (source: Polygon, key: string, value: number, conflict: NonNullable<ReturnType<typeof equalArcRadiusConflict>>) => {
    setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with equal-radius arc ${conflict.otherArc + 1} locked at R${conflict.radius} mm.`, source, conflict.ids);
  };
  const applyDimension = (
    opened: ReopenedSketchSource | undefined,
    source: Polygon,
    key: string,
    value: number,
    meta?: InlineSketchDimensionConfirmMeta,
  ) => {
    let workingSource: Polygon = source;
    const sameShapePromos: StagedDimensionPromotion[] = [];
    const donePromos: { shape: SketchShape; key: string; symbol: string }[] = [];
    const pendingAdditions: Record<string, SketchPendingParam> = {};
    if (meta?.assignment) {
      pendingAdditions[meta.assignment.name] = { value: meta.assignment.value, expr: meta.assignment.expr };
    }
    for (const promo of meta?.usedPromotions ?? []) {
      pendingAdditions[promo.symbol] = { value: promo.value, expr: null };
      const payload = promo.payload as { surface?: string; shape?: SketchShape; key?: string } | undefined;
      if (payload?.surface === 'sketch' && payload.key) {
        if (!payload.shape || payload.shape === source) {
          sameShapePromos.push(promo);
          if ((payload.key.startsWith('len') || payload.key.startsWith('rad')) && drivingDimensionValue(workingSource, payload.key) === null) {
            const locked = commitDimension(workingSource, payload.key, promo.value, { autoScale: false });
            if (locked.ok) workingSource = locked.shape;
          }
        } else {
          donePromos.push({ shape: payload.shape, key: payload.key, symbol: promo.symbol });
        }
      }
    }

    const result = commitDimensionFlipSafe(workingSource, key, value, {
      autoScale: autoScaleOnFirstDimension,
      inline: Boolean(opened),
    });
    if (!result.ok) {
      const arc = fixedArcRadiusConflict(source, key, value);
      if (arc) {
        reportArcConflict(source, key, value, arc);
        return;
      }
      const equalArc = equalArcRadiusConflict(source, key, value);
      if (equalArc) {
        reportEqualArcConflict(source, key, value, equalArc);
        return;
      }
      const concentricDist = concentricCircleDistanceConflict(source, key, value);
      if (concentricDist) {
        setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with concentric circles ${concentricDist.a + 1} and ${concentricDist.b + 1}.`, source, concentricDist.ids);
        return;
      }
      const edge = opposingLengthConflict(source, key, value);
      const circle = circleDistanceConflict(source, key, value);
      const circleAxes = circle ? undefined : circleAxisPairConflict(source, key, value);
      const edgeCircle = edgeCircleDistanceConflict(source, key, value);
      const fixed = fixedPointDistanceConflict(source, key, value);
      if (edgeCircle) {
        const { ids, span, spanEdge, opposite, oppositeDistance } = edgeCircle;
        setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the ${span} mm length of edge ${spanEdge + 1} and the ${oppositeDistance} mm distance from edge ${opposite + 1}.`, source, ids);
      } else if (fixed) {
        const [a, b] = fixed.points;
        setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the ${Number(fixed.distance.toPrecision(15))} mm distance set by fixed points ${a + 1} and ${b + 1}.`, source, fixed.ids);
      } else if (circle) setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the stored ${circle.axis} distance of ${circle.value} mm.`, source, [circle.id]);
      else if (circleAxes) {
        const { horizontal, vertical, distance } = circleAxes;
        setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the stored horizontal ${horizontal.value} mm and vertical ${vertical.value} mm distances (together ≈ ${Number(distance.toPrecision(10))} mm).`, source, [horizontal.id, vertical.id]);
      } else if (edge !== undefined) setConstraintConflict(result.reason, source, [`len:${edge}`]);
      else setSketchError(result.reason, result.classification);
      return;
    }
    if (donePromos.length > 0) {
      setSketch(current => current ? {
        ...current,
        done: (current.done ?? []).map(d => {
          const hit = donePromos.find(p => p.shape === d);
          return hit ? attachShapeExprAndPending(d, hit.key, hit.symbol, {}) : d;
        }),
      } : current);
    }
    let nextShape: Polygon = attachShapeExprAndPending(result.shape, key, meta?.expr, pendingAdditions);
    for (const promo of sameShapePromos) {
      const payload = promo.payload as { key?: string } | undefined;
      if (payload?.key) {
        nextShape = attachShapeExprAndPending(nextShape, payload.key, promo.symbol, {});
      }
    }
    if (opened && isVerifiedFixedTriangleEdit(nextShape, source)) opened.recoveredLengths.add(nextShape);
    updateShape(nextShape);
  };
  return {
    recoverPanelCoordinate(intent) {
      if (liveShape.current !== intent.source) return true;
      const next = resolveFilletPointCoordinate(sketch, intent);
      if (next === undefined) return false;
      if (next === null) setSketchError(`Could not set point ${intent.point + 1} ${'XY'[intent.axis]} to ${intent.requested} mm with the current constraints.`, 'inconsistent');
      else if (next !== intent.source) updateShape(next);
      return true;
    },
    recoverPanelDimension(source: Polygon, field: 'lengths' | 'radii', edge: number, value: number): boolean {
      if (liveShape.current !== source || sketch?.shape !== source) return true;
      if (field === 'radii') {
        const key = `rad${edge}`, arc = fixedArcRadiusConflict(source, key, value);
        if (arc && !commitDimension(source, key, value).ok) {
          reportArcConflict(source, key, value, arc);
          return true;
        }
        const equalArc = equalArcRadiusConflict(source, key, value);
        if (equalArc && !commitDimension(source, key, value).ok) {
          reportEqualArcConflict(source, key, value, equalArc);
          return true;
        }
        return false;
      }
      const key = `len${edge}`;
      const opposite = opposingLengthConflict(source, key, value);
      if (opposite !== undefined) {
        const result = commitDimension(source, key, value);
        if (!result.ok) {
          setConstraintConflict(result.reason, source, [`len:${opposite}`]);
          return true;
        }
      }
      const fixed = fixedPointDistanceConflict(source, key, value);
      if (fixed) {
        const result = commitDimension(source, key, value);
        if (!result.ok) {
          const [a, b] = fixed.points;
          setConstraintConflict(`${dimensionLabel(source, key)} = ${value} mm conflicts with the ${Number(fixed.distance.toPrecision(15))} mm distance set by fixed points ${a + 1} and ${b + 1}.`, source, fixed.ids);
          return true;
        }
      }
      const opened = edge === 2 ? currentSketchSource() : undefined;
      if (opened && canRecoverLength(sketch, opened, source)) {
        if (value !== source.lengths?.[edge]) applyDimension(opened, source, key, value);
        return true;
      }
      // Adding an edge lock through the generic shape update loses its diagnostic label.
      // Keep the Model refusal for new locks on a plain outline, without changing
      // the existing apply, history, or already-driving edge routes.
      if (isSettled(source) && source.lengths?.[edge] === undefined && !source.bulges?.some(Boolean)
        && !source.circles?.length && !source.spline && !source.ellipse && Number.isFinite(value) && value >= 0.001) {
        const result = commitDimension(source, key, value, { autoScale: autoScaleOnFirstDimension });
        if (!result.ok) {
          setSketchError(result.reason, result.classification);
          return true;
        }
      }
      return false;
    },
    onSketchShape: updateShape,
    onSketchDoneShape(doneIndex, nextShape) {
      setSketch(current => {
        if (!current || !current.done || doneIndex < 0 || doneIndex >= current.done.length) return current;
        const nextDone = current.done.map((item, idx) => (idx === doneIndex ? nextShape : item));
        const next: SketchState = { ...current, done: nextDone };
        recordSketchDraft?.(current, next);
        return next;
      });
    },
    onSketchTrim: trimSketch,
    onSketchPick(hit, additive) {
      const source = liveShape.current;
      if (hit?.kind === 'active-circle') {
        if (source === hit.outline && source === sketch?.shape && sketch.tool === 'dimension') {
          clearOutlinePickIssue();
          setSketch(current => current === sketch ? { ...current, picked: [], editDim: 'diameter' } : current);
        }
        return;
      }
      if (hit?.kind === 'parked-shape' || hit?.kind === 'parked-outline-point') {
        if (!sketch || source !== sketch.shape) return;
        const allShapes = getSketchShapes(sketch);
        const targetShapeIndex = hit.kind === 'parked-shape'
          ? hit.shapeIndex
          : allShapes.indexOf(hit.outline);
        if (targetShapeIndex < 0) return;

        // Cross-shape Dimension (`D`) pairing when 1 anchor was already picked on the active shape!
        if (sketch.tool === 'dimension' && sketch.picked?.length === 1) {
          const activeShapeIdx = sketch.shape ? allShapes.indexOf(sketch.shape) : -1;
          const firstPick = sketch.picked[0];
          const anchorA: CrossShapeAnchor | null = activeShapeIdx >= 0 && firstPick && !firstPick.done
            ? (firstPick.kind === 'point'
                ? resolveCrossShapeAnchor(sketch, activeShapeIdx, 'vertex', firstPick.i)
                : firstPick.kind === 'edge'
                  ? resolveCrossShapeAnchor(sketch, activeShapeIdx, 'edge', firstPick.i)
                  : null)
            : null;
          const anchorB: CrossShapeAnchor | null = hit.kind === 'parked-shape'
            ? (hit.anchor ?? resolveCrossShapeAnchor(sketch, targetShapeIndex, 'center', 0))
            : (() => {
                const outline = hit.outline;
                if (outline.kind === 'polygon') {
                  const vi = outline.points.findIndex(p => Math.hypot(p[0] - hit.point[0], p[1] - hit.point[1]) < 1e-4);
                  return vi >= 0 ? resolveCrossShapeAnchor(sketch, targetShapeIndex, 'vertex', vi) : null;
                }
                return resolveCrossShapeAnchor(sketch, targetShapeIndex, 'vertex', 0);
              })();
          if (anchorA && anchorB && anchorA.shapeIndex !== anchorB.shapeIndex) {
            const measure = resolveCrossShapeMeasure(anchorA, anchorB);
            if (measure) {
              clearOutlinePickIssue();
              const xKey = encodeCrossShapeDimKey(measure);
              setSketch(current => current === sketch ? { ...current, picked: [], editDim: xKey } : current);
              return;
            }
          }
        }

        // Otherwise seamlessly activate the clicked `sk.done` shape in-place without clearing draftHistory!
        const nextEditDim = hit.kind === 'parked-shape' ? (hit.editDim ?? null) : null;
        const activated = activateDraftShapeInPlace(sketch, targetShapeIndex, nextEditDim);
        if (activated) {
          clearOutlinePickIssue();
          liveShape.current = activated.shape;
          if (setActiveOutline) setActiveOutline(activated);
          else setSketch(activated);
          onActivateShapeIndex?.(targetShapeIndex);
        }
        return;
      }
      clearOutlinePickIssue();
      // A matching ellipse's outline vertices and arcs are generated by its axis definition.
      // Direct dimensions on either must use the same explicit Rx/Ry recovery.
      if (sketch?.tool === 'dimension' && source === sketch.shape && source?.kind === 'polygon'
        && (hit?.kind === 'edge' || hit?.kind === 'point' && Number.isSafeInteger(hit.i)
          && hit.i >= 0 && hit.i < source.points.length) && ellipseMatches(source)) {
        const next: SketchState = { ...sketch, picked: [], editDim: null };
        setSketchError('Edit Rx or Ry in the Ellipse section.');
        setSketch(current => current === sketch ? next : current);
        offerEllipseAxes?.(next);
        return;
      }
      setSketch(current => {
        if (!current) return current;
        if (current.tool === 'select' && current.shape?.kind === 'polygon' && !isSettled(current.shape)) {
          return { ...current, picked: nextPicks(current.picked ?? [], hit, additive), editDim: null };
        }
        return sketchClick(current, hit, additive);
      });
    },
    onSketchBoxPick(picks: readonly SketchPick[], additive: boolean) {
      clearOutlinePickIssue();
      setSketch(current => {
        if (!current || current.tool !== 'select') return current;
        if (picks.length === 0) {
          return additive ? current : { ...current, picked: [], editDim: null };
        }
        const base = additive ? [...(current.picked ?? [])] : [];
        for (const item of picks) {
          if (!base.some(existing => samePick(existing, item))) base.push(item);
        }
        return { ...current, picked: base, editDim: null };
      });
    },
    onSketchBandPick: index => setSketch(sketch => sketch && index !== null ? toggleBandPick(sketch, index) : sketch),
    onDimClick(key, clickedShape) {
      if (hasActiveExpressionEditor()) {
        const candidateShape = clickedShape ?? liveShape.current;
        if (candidateShape) {
          const refSource = resolveSketchDimRefSource(key, candidateShape);
          if (refSource && tryInsertDimensionReference(refSource)) return;
        }
      }
      if (typeof document === 'undefined') return;
      const input = document.getElementById('sk-' + key) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    },
    onDimEdit: editDim => {
      if (editDim === null && liveShape.current?.kind === 'circle' && liveShape.current !== sketch?.shape) return;
      // 1-click badge activation on a settled shape in `sk.done` (`done:<shapeIndex>:<dimKey>`)
      if (typeof editDim === 'string' && editDim.startsWith('done:') && sketch) {
        const parts = editDim.slice('done:'.length).split(':');
        const idx = Number(parts[0]);
        const rawKey = parts.slice(1).join(':');
        if (Number.isSafeInteger(idx) && idx >= 0 && rawKey) {
          const allShapes = getSketchShapes(sketch);
          const target = allShapes[idx];
          const normalizedKey = target?.kind === 'polygon' ? normalizePolygonDimKey(target, rawKey) : rawKey;
          const activated = activateDraftShapeInPlace(sketch, idx, normalizedKey);
          if (activated) {
            clearOutlinePickIssue();
            liveShape.current = activated.shape;
            if (setActiveOutline) setActiveOutline(activated);
            else setSketch(activated);
            onActivateShapeIndex?.(idx);
            return;
          }
        }
      }
      if (isCrossShapeDimKey(editDim)) {
        clearOutlinePickIssue();
        setSketch(cur => cur && { ...cur, picked: [], editDim });
        return;
      }
      const normalized = editDim && liveShape.current?.kind === 'polygon'
        ? normalizePolygonDimKey(liveShape.current, editDim)
        : editDim;
      setSketch(sketch => sketch && { ...sketch, editDim: normalized });
    },
    onDimCommit(key, value, source, meta) {
      if (isCrossShapeDimKey(key)) {
        if (!sketch) return;
        const measure = resolveCrossShapeMeasureFromKey(sketch, key);
        if (!measure) {
          setSketch(cur => cur && { ...cur, editDim: null });
          return;
        }
        const applied = applyCrossShapeDimension(sketch, measure, value);
        if (!applied.ok) {
          setSketchError(applied.reason);
          setSketch(cur => cur && { ...cur, editDim: null });
          return;
        }
        liveShape.current = applied.nextSketch.shape;
        recordSketchDraft?.(sketch, applied.nextSketch);
        setSketch(applied.nextSketch);
        return;
      }
      if (liveShape.current !== source) return;
      const hasMetaChange = !!(meta?.assignment || meta?.expr !== undefined || meta?.usedPromotions?.length);
      if (source.kind === 'slot') {
        if ((key !== 'slot-length' && key !== 'slot-width') || sketch?.shape !== source || sketch.editDim !== key) return;
        const isLen = key === 'slot-length';
        const valid = Number.isFinite(value) && value >= (isLen ? 0.01 : 0.02);
        const curLen = Math.hypot(source.b[0] - source.a[0], source.b[1] - source.a[1]);
        const curWidth = source.r * 2;
        const curVal = isLen ? curLen : curWidth;
        setSketch(current => current && current.editDim === key ? { ...current, editDim: null } : current);
        if (valid && (value !== curVal || hasMetaChange)) {
          const pendingAdditions: Record<string, SketchPendingParam> = {};
          if (meta?.assignment) pendingAdditions[meta.assignment.name] = { value: meta.assignment.value, expr: meta.assignment.expr };
          for (const promo of meta?.usedPromotions ?? []) pendingAdditions[promo.symbol] = { value: promo.value, expr: null };
          const exprKey = isLen ? 'length' : 'width';
          const nextSlot = attachShapeExprAndPending(source, exprKey, meta?.expr, pendingAdditions);
          const nextSlotHints = { ...(nextSlot.dimHints ?? {}), [exprKey]: meta?.expr ?? String(value) };
          if (isLen) {
            const dx = source.b[0] - source.a[0], dy = source.b[1] - source.a[1];
            const ux = curLen > 1e-6 ? dx / curLen : 1;
            const uy = curLen > 1e-6 ? dy / curLen : 0;
            updateShape({ ...nextSlot, dimHints: nextSlotHints, b: [source.a[0] + ux * value, source.a[1] + uy * value] }, true);
          } else {
            updateShape({ ...nextSlot, dimHints: nextSlotHints, r: value / 2 }, true);
          }
        } else if (!valid) {
          setSketchError(studioT(loadStudioLocale(), isLen ? 'sketch.slot.errLengthMin' : 'sketch.slot.errWidthMin'));
        }
        return;
      }
      if (source.kind === 'rectangle') {
        if ((key !== 'width' && key !== 'height') || sketch?.shape !== source || sketch.editDim !== key) return;
        const valid = Number.isFinite(value) && value >= 0.01;
        const x0 = Math.min(source.a[0], source.b[0]), y0 = Math.min(source.a[1], source.b[1]);
        const curW = Math.abs(source.b[0] - source.a[0]), curH = Math.abs(source.b[1] - source.a[1]);
        const curVal = key === 'width' ? curW : curH;
        setSketch(current => current && current.editDim === key ? { ...current, editDim: null } : current);
        if (valid && (value !== curVal || hasMetaChange)) {
          const pendingAdditions: Record<string, SketchPendingParam> = {};
          if (meta?.assignment) pendingAdditions[meta.assignment.name] = { value: meta.assignment.value, expr: meta.assignment.expr };
          for (const promo of meta?.usedPromotions ?? []) pendingAdditions[promo.symbol] = { value: promo.value, expr: null };
          const nextRect = attachShapeExprAndPending(source, key, meta?.expr, pendingAdditions);
          const sideKey = key === 'width' ? 'widthSide' : 'heightSide';
          const nextRectHints = {
            ...(nextRect.dimHints ?? {}),
            [key]: meta?.expr ?? String(value),
            [sideKey]: nextRect.dimHints?.[sideKey] ?? (key === 'width' ? 'bottom' : 'left'),
          };
          const nextW = key === 'width' ? value : curW;
          const nextH = key === 'height' ? value : curH;
          updateShape({ ...nextRect, dimHints: nextRectHints, a: [x0, y0], b: [x0 + nextW, y0 + nextH] }, true);
        } else if (!valid) {
          setSketchError(`${key === 'width' ? 'Width' : 'Height'} must be at least 0.5 mm.`);
        }
        return;
      }
      if (source.kind === 'circle') {
        if (key !== 'diameter' || sketch?.shape !== source || sketch.editDim !== key) return;
        const valid = Number.isFinite(value) && value >= 0.02;
        if (valid && (value !== 2 * source.r || hasMetaChange)) {
          const pendingAdditions: Record<string, SketchPendingParam> = {};
          if (meta?.assignment) pendingAdditions[meta.assignment.name] = { value: meta.assignment.value, expr: meta.assignment.expr };
          for (const promo of meta?.usedPromotions ?? []) pendingAdditions[promo.symbol] = { value: promo.value, expr: null };
          const nextCircle = attachShapeExprAndPending(source, 'diameter', meta?.expr, pendingAdditions);
          const nextCircleHints = { ...(nextCircle.dimHints ?? {}), diameter: meta?.expr ?? String(value) };
          updateCircleDiameter({ ...nextCircle, dimHints: nextCircleHints }, value);
          return;
        }
        if (!valid) setSketchError('Diameter must be at least 0.5 mm.');
        setSketch(current => current === sketch ? { ...current, editDim: null } : current);
        return;
      }
      const normalizedKey = normalizePolygonDimKey(source, key);
      const opened = normalizedKey === 'len2' ? currentSketchSource() : undefined;
      setSketch(sketch => sketch && { ...sketch, editDim: null, ...(sketch.tool === 'dimension' ? { picked: [] } : {}) });
      if (!hasMetaChange && value === drivingDimensionValue(source, normalizedKey)) return;
      // An attached circle already stores its size. Confirming it adds no constraint.
      if (!hasMetaChange && normalizedKey.startsWith('cdia') && value === dimensionValue(source, normalizedKey)) return;
      applyDimension(canRecoverLength(sketch, opened, source) ? opened : undefined, source, normalizedKey, value, meta);
    },
  };
}
