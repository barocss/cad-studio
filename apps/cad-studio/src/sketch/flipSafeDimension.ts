import {
  commitDimension,
  commitInlineDimension,
  dimensionValue,
  drivingDimensionValue,
  type EditResult,
  type P2,
  type Polygon,
  type SketchPick,
} from '@barocss/cad-model/sketch';
import {
  sketchEntityZoomBounds,
  type SketchDofItem,
  type SketchDofReport,
  type SketchDofStatus,
} from './sketchDofReport';

function signedPolygonArea(points: readonly P2[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

function segmentsProperlyCross(a0: P2, a1: P2, b0: P2, b1: P2): boolean {
  const orient = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = orient(a0, a1, b0);
  const o2 = orient(a0, a1, b1);
  const o3 = orient(b0, b1, a0);
  const o4 = orient(b0, b1, a1);
  return ((o1 > 1e-6 && o2 < -1e-6) || (o1 < -1e-6 && o2 > 1e-6))
    && ((o3 > 1e-6 && o4 < -1e-6) || (o3 < -1e-6 && o4 > 1e-6));
}

function countNonAdjacentSelfCrossings(poly: Polygon): number {
  const pts = poly.points;
  const n = pts.length;
  const edgeCount = poly.closed ? n : n - 1;
  if (edgeCount < 4) return 0;
  let crossings = 0;
  for (let i = 0; i < edgeCount; i++) {
    if (poly.bulges?.[i] || poly.beziers?.[i]) continue;
    const a0 = pts[i];
    const a1 = pts[(i + 1) % n];
    for (let j = i + 2; j < edgeCount; j++) {
      if (poly.closed && i === 0 && j === edgeCount - 1) continue;
      if (poly.bulges?.[j] || poly.beziers?.[j]) continue;
      const b0 = pts[j];
      const b1 = pts[(j + 1) % n];
      if (segmentsProperlyCross(a0, a1, b0, b1)) crossings++;
    }
  }
  return crossings;
}

function hasOrientationFlip(before: Polygon, after: Polygon): boolean {
  if (before.points.length !== after.points.length) return false;
  if (before.closed && before.points.length >= 3) {
    const areaBefore = signedPolygonArea(before.points);
    const areaAfter = signedPolygonArea(after.points);
    if (Math.abs(areaBefore) > 1e-3 && Math.abs(areaAfter) > 1e-3 && Math.sign(areaBefore) !== Math.sign(areaAfter)) {
      return true;
    }
  }
  const prevCross = countNonAdjacentSelfCrossings(before);
  const nextCross = countNonAdjacentSelfCrossings(after);
  if (nextCross > prevCross) return true;

  const n = before.points.length;
  if (n >= 3) {
    let validCorners = 0;
    let invertedCorners = 0;
    const cornerCount = before.closed ? n : n - 2;
    for (let k = 0; k < cornerCount; k++) {
      const iPrev = before.closed ? (k - 1 + n) % n : k;
      const iCur = before.closed ? k : k + 1;
      const iNext = before.closed ? (k + 1) % n : k + 2;
      const b0 = before.points[iPrev], b1 = before.points[iCur], b2 = before.points[iNext];
      const a0 = after.points[iPrev], a1 = after.points[iCur], a2 = after.points[iNext];
      const crossB = (b1[0] - b0[0]) * (b2[1] - b1[1]) - (b1[1] - b0[1]) * (b2[0] - b1[0]);
      const crossA = (a1[0] - a0[0]) * (a2[1] - a1[1]) - (a1[1] - a0[1]) * (a2[0] - a1[0]);
      if (Math.abs(crossB) > 1e-3 && Math.abs(crossA) > 1e-3) {
        validCorners++;
        if (Math.sign(crossB) !== Math.sign(crossA)) invertedCorners++;
      }
    }
    if (validCorners >= 3 && invertedCorners >= Math.ceil(validCorners * 0.5)) {
      return true;
    }
  }
  return false;
}

/**
 * Flip-resistant dimension commit using Homotopy Continuation (Stage 2.4):
 * Preserves polygon signed orientation & vertex half-plane topology during large 10x–50x dimension jumps
 * (`10 mm -> 200 mm` or `200 mm -> 10 mm`) where a single Newton-Raphson jump would otherwise fold over or diverge.
 */
export function commitDimensionFlipSafe(
  source: Polygon,
  key: string,
  targetValue: number,
  options?: { readonly autoScale?: boolean; readonly inline?: boolean },
): EditResult {
  const runSingle = (poly: Polygon, val: number, autoScale: boolean): EditResult =>
    options?.inline
      ? commitInlineDimension(poly, key, val, { autoScale })
      : commitDimension(poly, key, val, { autoScale });

  const autoScale = options?.autoScale ?? true;
  const direct = runSingle(source, targetValue, autoScale);

  const curVal = drivingDimensionValue(source, key) ?? dimensionValue(source, key);
  const isLargeJump =
    curVal !== null
    && Number.isFinite(curVal)
    && curVal > 1e-3
    && targetValue > 1e-3
    && (targetValue / curVal >= 1.45 || curVal / targetValue >= 1.45);

  if (direct.ok && !hasOrientationFlip(source, direct.shape)) {
    return direct;
  }

  if (!isLargeJump || curVal === null || !(curVal > 1e-3) || !(targetValue > 1e-3)) {
    return direct;
  }

  const ratio = Math.max(targetValue / curVal, curVal / targetValue);
  const steps = Math.min(16, Math.max(5, Math.ceil(Math.log(ratio) / Math.log(1.32))));
  let currentPoly: Polygon = source;
  let lastAccepted: Extract<EditResult, { ok: true }> | null = null;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const stepVal = s === steps ? targetValue : curVal * Math.pow(targetValue / curVal, t);
    const stepRes = runSingle(currentPoly, stepVal, s === 1 ? autoScale : false);
    if (!stepRes.ok) {
      return direct;
    }
    if (hasOrientationFlip(currentPoly, stepRes.shape)) {
      return direct;
    }
    currentPoly = stepRes.shape;
    lastAccepted = stepRes;
  }
  return lastAccepted ?? direct;
}

/**
 * Decomposed constraint-cluster DOF analyzer for large polygons (`points.length > 64`)
 * where the dense single-matrix GCS solver hits its 64-segment cap (`Too many points (at most 64 segments).`).
 * Prevents large architectural/castle/exploded-text sketches from falsely reporting `Over-constrained`!
 */
export function computeLargePolygonDecomposedDof(
  shape: Polygon,
  conflictIds?: readonly string[],
): SketchDofReport {
  const n = shape.points.length;
  const edgeCount = shape.closed ? n : Math.max(0, n - 1);
  const baseCoordDof = n * 2 + (shape.circles?.length ?? 0) * 3;

  let constrainedEquations = 0;
  constrainedEquations += Object.keys(shape.lengths ?? {}).length;
  constrainedEquations += Object.keys(shape.radii ?? {}).length;
  constrainedEquations += (shape.hv?.h.length ?? 0) + (shape.hv?.v.length ?? 0);
  constrainedEquations += (shape.tangents ?? []).length;
  constrainedEquations += (shape.equalRadii ?? []).length;
  constrainedEquations += (shape.concentric ?? []).length * 2;
  for (const rule of shape.rules ?? []) {
    if (
      rule.kind === 'fix'
      || rule.kind === 'symmetric'
      || rule.kind === 'csym'
      || rule.kind === 'cconc'
      || rule.kind === 'carcconc'
    ) {
      constrainedEquations += 2;
    } else {
      constrainedEquations += 1;
    }
  }

  const explicitConflicts = conflictIds ? Array.from(new Set(conflictIds)) : [];
  const dof = Math.max(0, baseCoordDof - constrainedEquations);
  const redundantCount = explicitConflicts.length;

  const items: SketchDofItem[] = [];
  for (const cid of explicitConflicts) {
    items.push(
      Object.freeze({
        id: `conflict:${cid}`,
        kind: 'conflict' as const,
        label: `Conflict ${cid}`,
        detail: 'Conflicting constraint',
        constraintId: cid,
      }),
    );
  }

  if (dof > 0 && items.length === 0) {
    let added = 0;
    for (let i = 0; i < edgeCount && added < 24; i++) {
      const hasDim = shape.bulges?.[i] ? shape.radii?.[i] !== undefined : shape.lengths?.[i] !== undefined;
      if (hasDim) continue;
      const pick: SketchPick = { kind: 'edge', i };
      items.push(
        Object.freeze({
          id: `edge:${i}`,
          kind: 'edge' as const,
          label: shape.bulges?.[i] ? `Arc ${i + 1}` : `Edge ${i + 1}`,
          detail: 'unconstrained curve',
          pick,
          bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
        }),
      );
      added++;
    }
  }

  const status: SketchDofStatus =
    redundantCount > 0 ? 'over-constrained' : dof === 0 ? 'fully-constrained' : 'under-constrained';

  const summaryLabel =
    status === 'over-constrained'
      ? `Over-constrained · +${redundantCount} redundant`
      : status === 'fully-constrained'
        ? 'Fully constrained · 0 DOF'
        : `Under-constrained · ${dof} DOF`;

  return Object.freeze({
    status,
    dof,
    redundantCount,
    summaryLabel,
    items: Object.freeze(items),
    conflictIds: Object.freeze(explicitConflicts),
  });
}
