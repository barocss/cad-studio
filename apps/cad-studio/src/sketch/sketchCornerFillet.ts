import { arcOf, chamferCorner, sampleOutline, type P2, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { getSketchShapes } from './sketch2dTransform';
import { applyVertexCornerRadius, rectangleToPolygon } from './vectorNetworkSketch';

/**
 * Pure analytic 2D Sketch Corner Fillet engine (UX Overhaul #3 — `F` shortcut):
 * - Enumerates sharp corner vertices across Rectangles (auto-promoted to 4-vertex closed polygons)
 *   and closed/open Polygons using canonical `getSketchShapes(sketch)` order.
 * - Supports both 1-click vertex hover/apply AND 2-segment click-pair corner resolution.
 * - Delegates fillet math strictly to exact analytic `applyVertexCornerRadius` (`roundCorner` +
 *   `roundCornerAdjacentToArc`, exact circular arc `bulge = tan(sweep/4)` — zero polyline approximation).
 */

export const DEFAULT_SKETCH_FILLET_RADIUS_MM = 4;

export interface FilletCornerTarget {
  readonly shapeIndex: number;
  readonly vertexIndex: number;
  readonly point: P2;
  readonly isRectangle: boolean;
  /** Present when targeting an existing fillet arc edge for radius re-edit (#675). */
  readonly existingArcEdgeIndex?: number;
}

export interface FilletSegmentHit {
  readonly shapeIndex: number;
  readonly edgeIndex: number;
  readonly startVertex: number;
  readonly endVertex: number;
  readonly distance: number;
}

export interface FilletArcPreview {
  readonly center: P2;
  readonly radius: number;
  readonly start: P2;
  readonly end: P2;
  readonly bulge: number;
  readonly sampledPoints: readonly P2[];
}

export type InteractiveCornerFilletResult =
  | {
      readonly ok: true;
      readonly target: FilletCornerTarget;
      readonly radius: number;
      readonly updatedShape: Polygon;
      readonly nextShapes: readonly SketchShape[];
      readonly readout: string;
      readonly arc: FilletArcPreview | null;
    }
  | {
      readonly ok: false;
      readonly target: FilletCornerTarget;
      readonly radius: number;
      readonly reason: string;
    };

const EPS = 1e-6;

function promoteToPolygon(shape: SketchShape): { readonly poly: Polygon; readonly isRectangle: boolean } | null {
  if (shape.construction) return null;
  if (shape.kind === 'rectangle') {
    const w = Math.abs(shape.b[0] - shape.a[0]);
    const h = Math.abs(shape.b[1] - shape.a[1]);
    if (!(w > EPS && h > EPS)) return null;
    return { poly: rectangleToPolygon(shape), isRectangle: true };
  }
  if (shape.kind === 'polygon' && !shape.pending && !shape.ellipse && shape.points.length >= 3) {
    return { poly: shape, isRectangle: false };
  }
  return null;
}

function edgeTangentAt(poly: Polygon, edgeIndex: number, atEnd: boolean): P2 | null {
  const n = poly.points.length;
  const a = poly.points[edgeIndex];
  const b = poly.points[(edgeIndex + 1) % n];
  const bulge = poly.bulges?.[edgeIndex] ?? 0;
  if (Math.abs(bulge) > EPS) {
    const arc = arcOf(a, b, bulge);
    if (!Number.isFinite(arc.radius) || arc.radius <= EPS) return null;
    const angle = atEnd ? arc.start + arc.sweep : arc.start;
    const sign = arc.sweep >= 0 ? 1 : -1;
    return [-sign * Math.sin(angle), sign * Math.cos(angle)];
  }
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (!(len > EPS)) return null;
  return [dx / len, dy / len];
}

function isCornerVertexFilletable(poly: Polygon, vertexIndex: number): boolean {
  const n = poly.points.length;
  if (n < 3) return false;
  if (!poly.closed && (vertexIndex <= 0 || vertexIndex >= n - 1)) return false;
  const prevEdge = (vertexIndex - 1 + n) % n;
  const nextEdge = vertexIndex;
  const tIn = edgeTangentAt(poly, prevEdge, true);
  const tOut = edgeTangentAt(poly, nextEdge, false);
  if (!tIn || !tOut) return false;
  // Smooth tangent join (collinear or tangent arc transition): skip as already smooth
  const dot = tIn[0] * tOut[0] + tIn[1] * tOut[1];
  return dot < 1 - 1e-3 && dot > -1 + 1e-3;
}


function lineLineIntersection(p1: P2, d1: P2, p2: P2, d2: P2): P2 | null {
  const det = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(det) <= 1e-8) return null;
  const rx = p2[0] - p1[0];
  const ry = p2[1] - p1[1];
  const t = (rx * d2[1] - ry * d2[0]) / det;
  if (!Number.isFinite(t)) return null;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

/**
 * Analytically reconstructs the sharp corner vertex replaced by an existing tangent fillet arc edge `arcEdgeIndex` (#675).
 * Returns the virtual sharp corner point, arc midpoint, and restored sharp polygon ready for `applyVertexCornerRadius`.
 */
export function restoreSharpCornerFromFilletArc(
  poly: Polygon,
  arcEdgeIndex: number,
): { readonly restored: Polygon; readonly vertexIndex: number; readonly sharpPoint: P2; readonly arcMidpoint: P2 } | null {
  const n = poly.points.length;
  if (n < 4) return null;
  const bulge = poly.bulges?.[arcEdgeIndex] ?? 0;
  if (Math.abs(bulge) <= EPS) return null;
  if (!poly.closed && (arcEdgeIndex <= 0 || arcEdgeIndex >= n - 2)) return null;

  const prevEdge = (arcEdgeIndex - 1 + n) % n;
  const nextEdge = (arcEdgeIndex + 1) % n;
  if (Math.abs(poly.bulges?.[prevEdge] ?? 0) > EPS || Math.abs(poly.bulges?.[nextEdge] ?? 0) > EPS) return null;

  const pPrev = poly.points[prevEdge];
  const a = poly.points[arcEdgeIndex];
  const b = poly.points[nextEdge];
  const pNext = poly.points[(nextEdge + 1) % n];

  const d1: P2 = [a[0] - pPrev[0], a[1] - pPrev[1]];
  const d2: P2 = [pNext[0] - b[0], pNext[1] - b[1]];
  const l1 = Math.hypot(d1[0], d1[1]);
  const l2 = Math.hypot(d2[0], d2[1]);
  if (!(l1 > EPS && l2 > EPS)) return null;

  const sharp = lineLineIntersection(pPrev, [d1[0] / l1, d1[1] / l1], b, [d2[0] / l2, d2[1] / l2]);
  if (!sharp) return null;

  const arc = arcOf(a, b, bulge);
  if (!Number.isFinite(arc.radius) || arc.radius <= EPS) return null;
  const midAngle = arc.start + arc.sweep / 2;
  const arcMidpoint: P2 = [
    arc.center[0] + arc.radius * Math.cos(midAngle),
    arc.center[1] + arc.radius * Math.sin(midAngle),
  ];

  // Collapse the arc edge (a -> b) into the single restored sharp vertex, keeping bulges & beziers aligned (#1669).
  const nextPoints: P2[] = [];
  const nextBulges: number[] = [];
  const srcBulges = poly.bulges ?? new Array<number>(n).fill(0);
  const srcBeziers = poly.beziers;
  const nextBeziers: (NonNullable<Polygon['beziers']>[number])[] | undefined = srcBeziers ? [] : undefined;
  let restoredVertexIndex = -1;
  for (let i = 0; i < n; i++) {
    if (i === arcEdgeIndex) {
      restoredVertexIndex = nextPoints.length;
      nextPoints.push(sharp);
      nextBulges.push(srcBulges[nextEdge] ?? 0);
      nextBeziers?.push(srcBeziers?.[nextEdge] ?? null);
      continue;
    }
    if (i === nextEdge) continue;
    nextPoints.push([poly.points[i][0], poly.points[i][1]]);
    nextBulges.push(srcBulges[i] ?? 0);
    nextBeziers?.push(srcBeziers?.[i] ?? null);
  }
  if (restoredVertexIndex < 0 || nextPoints.length < 3) return null;

  const hasAnyBulge = nextBulges.some(v => Math.abs(v) > EPS);
  const hasAnyBezier = Boolean(nextBeziers?.some(Boolean));
  const restored: Polygon = {
    ...poly,
    points: nextPoints,
    ...(hasAnyBulge ? { bulges: nextBulges } : { bulges: undefined }),
    ...(hasAnyBezier ? { beziers: nextBeziers } : { beziers: undefined }),
  };
  return { restored, vertexIndex: restoredVertexIndex, sharpPoint: sharp, arcMidpoint };
}

/** Collects every filletable corner vertex across all non-construction Rectangles and Polygons in canonical order. */
export function collectFilletableSketchCorners(sketch: SketchState): readonly FilletCornerTarget[] {
  const shapes = getSketchShapes(sketch);
  const out: FilletCornerTarget[] = [];
  shapes.forEach((shape, shapeIndex) => {
    const promoted = promoteToPolygon(shape);
    if (!promoted) return;
    const { poly, isRectangle } = promoted;
    const n = poly.points.length;
    const startIdx = poly.closed ? 0 : 1;
    const endIdx = poly.closed ? n : n - 1;
    for (let vi = startIdx; vi < endIdx; vi++) {
      if (!isCornerVertexFilletable(poly, vi)) continue;
      const pt = poly.points[vi];
      out.push({
        shapeIndex,
        vertexIndex: vi,
        point: [pt[0], pt[1]],
        isRectangle,
      });
    }
    // Also expose existing tangent fillet arcs so clicking an R4 arc with R2 replaces its radius (#675).
    const edgeCount = poly.closed ? n : n - 1;
    for (let ei = 0; ei < edgeCount; ei++) {
      const restored = restoreSharpCornerFromFilletArc(poly, ei);
      if (!restored) continue;
      out.push({
        shapeIndex,
        vertexIndex: ei,
        point: restored.arcMidpoint,
        isRectangle: false,
        existingArcEdgeIndex: ei,
      });
    }
  });
  return out;
}

/** Hit-tests the nearest filletable corner vertex within `worldTol` mm. */
export function findFilletCornerTarget(
  sketch: SketchState,
  worldPoint: P2,
  worldTol: number,
): FilletCornerTarget | null {
  const corners = collectFilletableSketchCorners(sketch);
  let best: FilletCornerTarget | null = null;
  let bestDist = worldTol;
  for (const c of corners) {
    const d = Math.hypot(c.point[0] - worldPoint[0], c.point[1] - worldPoint[1]);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function pointToSegmentDist(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/** Hit-tests the nearest polygon/rectangle edge within `worldTol` mm for two-segment corner fillet selection. */
export function findFilletSegmentHit(
  sketch: SketchState,
  worldPoint: P2,
  worldTol: number,
): FilletSegmentHit | null {
  const shapes = getSketchShapes(sketch);
  let best: FilletSegmentHit | null = null;
  let bestDist = worldTol;
  shapes.forEach((shape, shapeIndex) => {
    const promoted = promoteToPolygon(shape);
    if (!promoted) return;
    const { poly } = promoted;
    const n = poly.points.length;
    const edgeCount = poly.closed ? n : n - 1;
    for (let ei = 0; ei < edgeCount; ei++) {
      const a = poly.points[ei];
      const b = poly.points[(ei + 1) % n];
      const bulge = poly.bulges?.[ei] ?? 0;
      let d: number;
      if (Math.abs(bulge) > EPS) {
        const arc = arcOf(a, b, bulge);
        const ang = Math.atan2(worldPoint[1] - arc.center[1], worldPoint[0] - arc.center[0]);
        let rel = ang - arc.start;
        if (arc.sweep > 0) {
          rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          d = rel <= arc.sweep + 0.05
            ? Math.abs(Math.hypot(worldPoint[0] - arc.center[0], worldPoint[1] - arc.center[1]) - arc.radius)
            : Math.min(Math.hypot(worldPoint[0] - a[0], worldPoint[1] - a[1]), Math.hypot(worldPoint[0] - b[0], worldPoint[1] - b[1]));
        } else {
          rel = ((rel % (2 * Math.PI)) - 2 * Math.PI) % (2 * Math.PI);
          d = rel >= arc.sweep - 0.05
            ? Math.abs(Math.hypot(worldPoint[0] - arc.center[0], worldPoint[1] - arc.center[1]) - arc.radius)
            : Math.min(Math.hypot(worldPoint[0] - a[0], worldPoint[1] - a[1]), Math.hypot(worldPoint[0] - b[0], worldPoint[1] - b[1]));
        }
      } else {
        d = pointToSegmentDist(worldPoint, a, b);
      }
      if (d <= bestDist) {
        bestDist = d;
        best = {
          shapeIndex,
          edgeIndex: ei,
          startVertex: ei,
          endVertex: (ei + 1) % n,
          distance: d,
        };
      }
    }
  });
  return best;
}

/** Resolves the shared filletable corner vertex when the user selects two meeting segments on the same shape. */
export function resolveFilletCornerFromTwoSegments(
  sketch: SketchState,
  segA: FilletSegmentHit,
  segB: FilletSegmentHit,
): FilletCornerTarget | null {
  if (segA.shapeIndex !== segB.shapeIndex || segA.edgeIndex === segB.edgeIndex) return null;
  let sharedVertex: number | null = null;
  if (segA.endVertex === segB.startVertex || segA.endVertex === segB.endVertex) {
    sharedVertex = segA.endVertex;
  } else if (segA.startVertex === segB.startVertex || segA.startVertex === segB.endVertex) {
    sharedVertex = segA.startVertex;
  }
  if (sharedVertex === null) return null;
  const shapes = getSketchShapes(sketch);
  const shape = shapes[segA.shapeIndex];
  if (!shape) return null;
  const promoted = promoteToPolygon(shape);
  if (!promoted || !isCornerVertexFilletable(promoted.poly, sharedVertex)) return null;
  const pt = promoted.poly.points[sharedVertex];
  return {
    shapeIndex: segA.shapeIndex,
    vertexIndex: sharedVertex,
    point: [pt[0], pt[1]],
    isRectangle: promoted.isRectangle,
  };
}

function extractInsertedFilletArc(after: Polygon, cornerPoint: P2): FilletArcPreview | null {
  const n = after.points.length;
  const edgeCount = after.closed ? n : n - 1;
  let bestArc: FilletArcPreview | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < edgeCount; i++) {
    const bulge = after.bulges?.[i] ?? 0;
    if (Math.abs(bulge) <= EPS) continue;
    const a = after.points[i];
    const b = after.points[(i + 1) % n];
    const arc = arcOf(a, b, bulge);
    if (!Number.isFinite(arc.radius) || arc.radius <= EPS) continue;
    const midAngle = arc.start + arc.sweep / 2;
    const midPt: P2 = [
      arc.center[0] + arc.radius * Math.cos(midAngle),
      arc.center[1] + arc.radius * Math.sin(midAngle),
    ];
    const dist = Math.hypot(midPt[0] - cornerPoint[0], midPt[1] - cornerPoint[1]);
    if (dist < bestDist) {
      bestDist = dist;
      const sampled = sampleOutline([a, b], [bulge, 0], false).map(p => [p[0], p[1]] as P2);
      bestArc = {
        center: [arc.center[0], arc.center[1]],
        radius: arc.radius,
        start: [a[0], a[1]],
        end: [b[0], b[1]],
        bulge,
        sampledPoints: sampled,
      };
    }
  }
  return bestArc;
}

/**
 * Localizes kernel `roundCorner` / `applyVertexCornerRadius` English refusal text
 * (e.g. `R4 does not fit there: the edges are too short (at most R3.9).`) into EN/KO (#555).
 */
export function localizeCornerFilletError(raw: string, locale: StudioLocale = loadStudioLocale()): string {
  const fitMatch = /^R([0-9.]+)\s+does not fit there:.*\(at most R([0-9.]+)\)\.?$/i.exec(raw.trim());
  if (fitMatch) {
    return studioT(locale, 'sketch.fillet.err.radiusTooLarge', { r: fitMatch[1], max: fitMatch[2] });
  }
  if (/chamfer distance must be shorter than both edges/i.test(raw)) {
    return studioT(locale, 'sketch.chamfer.err.tooLarge');
  }
  if (/at least 0\.25\s*mm/i.test(raw)) {
    return studioT(locale, 'sketch.fillet.err.minRadius');
  }
  if (/does not fit|too short|collinear|parallel/i.test(raw)) {
    return studioT(locale, 'sketch.fillet.err.invalidCorner');
  }
  return raw;
}

/**
 * Preserves existing Rectangle driving width/height dimensions on surviving un-filleted/un-chamfered
 * opposite edges when a Rectangle is promoted to a Polygon by 2D Fillet or Chamfer (#1837).
 */
function preserveRectangleDrivingDimsOnPolygon(
  source: SketchShape,
  resultPoly: Polygon,
): Polygon {
  if (source.kind !== 'rectangle') return resultPoly;
  const x0 = Math.min(source.a[0], source.b[0]);
  const x1 = Math.max(source.a[0], source.b[0]);
  const y0 = Math.min(source.a[1], source.b[1]);
  const y1 = Math.max(source.a[1], source.b[1]);
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  const hasDrivingWidth = Boolean(source.expressions?.width) || (Boolean(source.dimHints?.width) && !/^\s*\(.*\)\s*$/.test(source.dimHints!.width!));
  const hasDrivingHeight = Boolean(source.expressions?.height) || (Boolean(source.dimHints?.height) && !/^\s*\(.*\)\s*$/.test(source.dimHints!.height!));
  if (!hasDrivingWidth && !hasDrivingHeight) return resultPoly;

  const nextLengths: Record<number, number> = { ...(resultPoly.lengths ?? {}) };
  let added = false;
  const pts = resultPoly.points;
  const n = pts.length;
  const edgeTol = 1e-3;
  let widthPreserved = false;
  let heightPreserved = false;

  for (let i = 0; i < n; i++) {
    if (Math.abs(resultPoly.bulges?.[i] ?? 0) > EPS) continue;
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const isHoriz = Math.abs(b[1] - a[1]) <= edgeTol;
    const isVert = Math.abs(b[0] - a[0]) <= edgeTol;
    if (hasDrivingWidth && !widthPreserved && isHoriz && Math.abs(len - width) <= edgeTol) {
      nextLengths[i] = Math.round(width * 1000) / 1000;
      widthPreserved = true;
      added = true;
    } else if (hasDrivingHeight && !heightPreserved && isVert && Math.abs(len - height) <= edgeTol) {
      nextLengths[i] = Math.round(height * 1000) / 1000;
      heightPreserved = true;
      added = true;
    }
  }
  return added ? { ...resultPoly, lengths: nextLengths } : resultPoly;
}

/**
 * Preserves horizontal/vertical (`hv`) edge constraints and surviving vertex `fix` rules
 * when 2D Fillet or Chamfer promotes a Rectangle or modifies a Polygon corner (#1805).
 */
function preserveConstraintsOnCornerBlend(
  source: SketchShape,
  basePoly: Polygon,
  resultPoly: Polygon,
): Polygon {
  const pts = resultPoly.points;
  const n = pts.length;
  const tol = 1e-3;

  // 1. Preserve horizontal / vertical (`hv`) constraints on surviving straight edges
  const hadHv = source.kind === 'rectangle' || Boolean(basePoly.hv?.h?.length || basePoly.hv?.v?.length);
  let nextHv = resultPoly.hv;
  if (hadHv && n >= 3) {
    const hSet = new Set<number>(resultPoly.hv?.h ?? []);
    const vSet = new Set<number>(resultPoly.hv?.v ?? []);
    const edgeCount = resultPoly.closed ? n : n - 1;
    for (let i = 0; i < edgeCount; i++) {
      if (Math.abs(resultPoly.bulges?.[i] ?? 0) > EPS) continue;
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const dx = Math.abs(b[0] - a[0]);
      const dy = Math.abs(b[1] - a[1]);
      if (dy <= tol && dx > tol) {
        if (source.kind === 'rectangle') {
          hSet.add(i);
        } else if (basePoly.hv?.h?.length) {
          const matchedBaseH = basePoly.hv.h.some(bi => {
            const ba = basePoly.points[bi];
            const bb = basePoly.points[(bi + 1) % basePoly.points.length];
            return ba && bb && Math.abs(ba[1] - a[1]) <= tol && Math.abs(bb[1] - b[1]) <= tol;
          });
          if (matchedBaseH) hSet.add(i);
        }
      } else if (dx <= tol && dy > tol) {
        if (source.kind === 'rectangle') {
          vSet.add(i);
        } else if (basePoly.hv?.v?.length) {
          const matchedBaseV = basePoly.hv.v.some(bi => {
            const ba = basePoly.points[bi];
            const bb = basePoly.points[(bi + 1) % basePoly.points.length];
            return ba && bb && Math.abs(ba[0] - a[0]) <= tol && Math.abs(bb[0] - b[0]) <= tol;
          });
          if (matchedBaseV) vSet.add(i);
        }
      }
    }
    const hArr = [...hSet].sort((a, b) => a - b);
    const vArr = [...vSet].sort((a, b) => a - b);
    if (hArr.length > 0 || vArr.length > 0) {
      nextHv = { h: hArr, v: vArr };
    }
  }

  // 2. Preserve surviving vertex `fix` rules by 2D coordinate match (immune to index shifts)
  const sourceFixRules = (basePoly.rules ?? []).filter(
    (r): r is Extract<NonNullable<Polygon['rules']>[number], { kind: 'fix' }> => r.kind === 'fix',
  );
  const nextRules: NonNullable<Polygon['rules']>[number][] = (resultPoly.rules ?? []).filter(r => r.kind !== 'fix');
  if (sourceFixRules.length > 0) {
    for (const rule of sourceFixRules) {
      const refPt = basePoly.points[rule.point] ?? rule.at;
      if (!refPt) continue;
      const newIdx = pts.findIndex(p => Math.hypot(p[0] - refPt[0], p[1] - refPt[1]) <= tol);
      if (newIdx >= 0 && !nextRules.some(r => r.kind === 'fix' && r.point === newIdx)) {
        nextRules.push({ kind: 'fix', point: newIdx, at: [pts[newIdx]![0], pts[newIdx]![1]] });
      }
    }
  }

  return {
    ...resultPoly,
    ...(nextHv ? { hv: nextHv } : {}),
    ...(nextRules.length > 0 ? { rules: nextRules } : {}),
  };
}

/**
 * Evaluates (for live preview or click commit) an exact analytic 2D corner fillet on `target`
 * with radius `radius` mm. Auto-promotes Rectangles to 4-vertex closed Polygons with exact circular arcs.
 */
export function evaluateInteractiveCornerFillet(
  sketch: SketchState,
  target: FilletCornerTarget,
  radius: number,
): InteractiveCornerFilletResult {
  const shapes = getSketchShapes(sketch);
  const source = shapes[target.shapeIndex];
  const locale = loadStudioLocale();
  if (!source) {
    return { ok: false, target, radius, reason: studioT(locale, 'sketch.fillet.err.targetMissing') };
  }
  const promoted = promoteToPolygon(source);
  if (!promoted) {
    return { ok: false, target, radius, reason: studioT(locale, 'sketch.fillet.err.unsupportedShape') };
  }
  let basePoly = promoted.poly;
  let baseVertexIndex = target.vertexIndex;
  let arcRefPoint = target.point;
  if (target.existingArcEdgeIndex !== undefined) {
    const restored = restoreSharpCornerFromFilletArc(promoted.poly, target.existingArcEdgeIndex);
    if (!restored) {
      return { ok: false, target, radius, reason: studioT(locale, 'sketch.fillet.err.invalidCorner') };
    }
    basePoly = restored.restored;
    baseVertexIndex = restored.vertexIndex;
    arcRefPoint = restored.sharpPoint;
  }
  const editableBasePoly: Polygon = basePoly.rules?.some(r => r.kind === 'fix' && r.point === baseVertexIndex)
    ? { ...basePoly, rules: basePoly.rules.filter(r => !(r.kind === 'fix' && r.point === baseVertexIndex)) }
    : basePoly;
  const applied = applyVertexCornerRadius(editableBasePoly, [baseVertexIndex], radius);
  if (!applied.ok) {
    return { ok: false, target, radius, reason: localizeCornerFilletError(applied.reason, locale) };
  }
  const preservedShape = preserveConstraintsOnCornerBlend(
    source,
    basePoly,
    preserveRectangleDrivingDimsOnPolygon(source, applied.shape),
  );
  const nextShapes = shapes.map((s, idx) => (idx === target.shapeIndex ? preservedShape : s));
  return {
    ok: true,
    target,
    radius,
    updatedShape: preservedShape,
    nextShapes,
    readout: applied.readout,
    arc: extractInsertedFilletArc(preservedShape, arcRefPoint),
  };
}

/**
 * Exact 2D Sketch Corner Chamfer evaluator (#1590):
 * Applies a straight chamfer bevel of distance `distanceMm` to a rectangle (auto-promoted to polygon)
 * or polygon corner via `@barocss/cad-model/sketch` `chamferCorner`.
 */
export function evaluateInteractiveCornerChamfer(
  sketch: SketchState,
  target: FilletCornerTarget,
  distanceMm: number,
  locale: StudioLocale = loadStudioLocale(),
): InteractiveCornerFilletResult {
  if (!Number.isFinite(distanceMm) || distanceMm <= EPS) {
    return { ok: false, target, radius: distanceMm, reason: studioT(locale, 'sketch.fillet.err.invalidCorner') };
  }
  const shapes = getSketchShapes(sketch);
  const src = shapes[target.shapeIndex];
  if (!src) {
    return { ok: false, target, radius: distanceMm, reason: studioT(locale, 'sketch.fillet.err.invalidCorner') };
  }
  const promoted = promoteToPolygon(src);
  if (!promoted) {
    return { ok: false, target, radius: distanceMm, reason: studioT(locale, 'sketch.fillet.err.invalidCorner') };
  }
  const editableChamferPoly: Polygon = promoted.poly.rules?.some(r => r.kind === 'fix' && r.point === target.vertexIndex)
    ? { ...promoted.poly, rules: promoted.poly.rules.filter(r => !(r.kind === 'fix' && r.point === target.vertexIndex)) }
    : promoted.poly;
  const result = chamferCorner(editableChamferPoly, target.vertexIndex, distanceMm);
  if ('error' in result) {
    if (result.error === 'The chamfer distance must be shorter than both edges.') {
      const pts = editableChamferPoly.points;
      const n = pts.length;
      const cur = pts[target.vertexIndex];
      const prev = pts[(target.vertexIndex - 1 + n) % n];
      const next = pts[(target.vertexIndex + 1) % n];
      const maxEdge = cur && prev && next
        ? Math.min(Math.hypot(cur[0] - prev[0], cur[1] - prev[1]), Math.hypot(next[0] - cur[0], next[1] - cur[1]))
        : 0;
      return {
        ok: false,
        target,
        radius: distanceMm,
        reason: studioT(locale, 'sketch.reason.chamferDistanceTooLarge', {
          distance: Number(distanceMm.toFixed(2)),
          max: Number(maxEdge.toFixed(2)),
        }),
      };
    }
    return { ok: false, target, radius: distanceMm, reason: localizeCornerFilletError(result.error, locale) };
  }
  const preservedShape = preserveConstraintsOnCornerBlend(
    src,
    promoted.poly,
    preserveRectangleDrivingDimsOnPolygon(src, result.shape),
  );
  const nextShapes = shapes.map((s, idx) => (idx === target.shapeIndex ? preservedShape : s));
  return {
    ok: true,
    target,
    radius: distanceMm,
    updatedShape: preservedShape,
    nextShapes,
    readout: `C${Number(distanceMm.toFixed(2))} mm`,
    arc: null,
  };
}
