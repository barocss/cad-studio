import { angleKey, distanceKey, type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { applyShapesToSketch, getSketchShapes } from '../sketch/sketch2dTransform';

/**
 * Pure analytic Cross-Shape 2D Sketch Dimension & Outline Activation engine (UX Overhaul #2 Part 2):
 * 1. Ends the single-active-outline trap by allowing any shape (`circle`, `slot`, `rectangle`, `polygon`)
 *    in `sk.done` to be activated in-place while preserving canonical `getSketchShapes(sketch)` order.
 * 2. Enables Smart Dimension (`D`) across ANY two shapes in the same sketch (e.g. Circle hole center ->
 *    Rectangle edge, Circle center <-> Circle center, Vertex <-> Edge, Parallel Edge <-> Edge) with
 *    exact analytic `perp` / `dx` / `dy` / `aligned` measurement and rigid shape translation on commit.
 */

export type CrossShapeAnchorKind = 'center' | 'vertex' | 'edge';
export type CrossShapeDimMode = 'perp' | 'dx' | 'dy' | 'aligned';

export interface CrossShapeAnchor {
  readonly kind: CrossShapeAnchorKind;
  readonly shapeIndex: number;
  /** Index within the shape: `0` (circle center / slot a), `1` (slot b), vertex index, or edge index. */
  readonly subIndex: number;
  /** Primary anchor point in sketch-plane coordinates (center, vertex, or edge midpoint). */
  readonly point: P2;
  /** Straight edge endpoints when `kind === 'edge'`. */
  readonly edgeA?: P2;
  readonly edgeB?: P2;
}

export interface CrossShapeMeasure {
  readonly mode: CrossShapeDimMode;
  readonly anchorA: CrossShapeAnchor;
  readonly anchorB: CrossShapeAnchor;
  /** Shape index that will be rigidly translated on commit. */
  readonly movableShapeIndex: number;
  /** Shape index that stays anchored on commit. */
  readonly fixedShapeIndex: number;
  /** Exact span endpoints in sketch-plane coordinates (`from` on fixed side, `to` on movable side). */
  readonly from: P2;
  readonly to: P2;
  /** Witness-line base points (e.g., actual picked vertex/center before H/V projection). */
  readonly witnessFrom: P2;
  readonly witnessTo: P2;
  /** Current exact analytic distance in mm (`>= 0`). */
  readonly value: number;
  /** Unit direction vector along which `movableShapeIndex` moves when `value` increases. */
  readonly moveDir: P2;
  /** Compact mode prefix for on-canvas badge (`ΔX `, `ΔY `, or `''`). */
  readonly prefix: string;
}

export type CrossShapeApplyResult =
  | {
      readonly ok: true;
      readonly nextSketch: SketchState;
      readonly delta: P2;
      readonly movedShapeIndex: number;
      readonly value: number;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

const EPS = 1e-6;
const XDIM_PREFIX = 'xdim:';

export function isCrossShapeDimKey(key: string | null | undefined): key is string {
  return typeof key === 'string' && key.startsWith(XDIM_PREFIX);
}

/** Whether a shape in `sk.done` can be activated seamlessly in Select / Dimension mode. */
export function canActivateAnyDraftShape(shape: SketchShape | undefined): boolean {
  if (!shape || shape.construction) return false;
  if (shape.kind === 'rectangle' || shape.kind === 'circle' || shape.kind === 'slot') return true;
  if (shape.kind === 'polygon' && !shape.pending && shape.points.length >= 2) return true;
  return false;
}

/**
 * Activates any shape at canonical `shapeIndex` (`getSketchShapes(sketch)`) without altering
 * shape order or converting native primitives destructively, optionally opening `editDim` immediately.
 */
export function activateDraftShapeInPlace(
  sketch: SketchState,
  shapeIndex: number,
  editDim: string | null = null,
): SketchState | null {
  const ordered = getSketchShapes(sketch);
  if (shapeIndex < 0 || shapeIndex >= ordered.length) return null;
  const target = ordered[shapeIndex];
  if (!canActivateAnyDraftShape(target)) return null;
  if (target === sketch.shape) {
    return editDim !== null ? { ...sketch, picked: [], editDim } : sketch;
  }
  const nextDone = ordered.filter((_, idx) => idx !== shapeIndex);
  return {
    ...sketch,
    shape: target,
    done: nextDone,
    activeOutlineIndex: shapeIndex,
    picked: [],
    editDim,
  };
}

function rectangleCorners(rect: Extract<SketchShape, { kind: 'rectangle' }>): readonly P2[] {
  const x0 = Math.min(rect.a[0], rect.b[0]);
  const x1 = Math.max(rect.a[0], rect.b[0]);
  const y0 = Math.min(rect.a[1], rect.b[1]);
  const y1 = Math.max(rect.a[1], rect.b[1]);
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

function pointToSegmentDist2D(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/** Reconstructs a `CrossShapeAnchor` from `(shapeIndex, kind, subIndex)` against current sketch coordinates. */
export function resolveCrossShapeAnchor(
  sketch: SketchState,
  shapeIndex: number,
  kind: CrossShapeAnchorKind,
  subIndex: number,
): CrossShapeAnchor | null {
  const shapes = getSketchShapes(sketch);
  const shape = shapes[shapeIndex];
  if (!shape || shape.construction) return null;

  if (kind === 'center') {
    if (shape.kind === 'circle' && subIndex === 0) {
      return { kind: 'center', shapeIndex, subIndex: 0, point: [shape.c[0], shape.c[1]] };
    }
    if (shape.kind === 'slot' && (subIndex === 0 || subIndex === 1)) {
      const pt = subIndex === 0 ? shape.a : shape.b;
      return { kind: 'center', shapeIndex, subIndex, point: [pt[0], pt[1]] };
    }
    return null;
  }

  if (kind === 'vertex') {
    if (shape.kind === 'rectangle' && subIndex >= 0 && subIndex < 4) {
      const pt = rectangleCorners(shape)[subIndex];
      return { kind: 'vertex', shapeIndex, subIndex, point: [pt[0], pt[1]] };
    }
    if (shape.kind === 'polygon' && subIndex >= 0 && subIndex < shape.points.length) {
      const pt = shape.points[subIndex];
      if (!pt || pt.length < 2) return null;
      return { kind: 'vertex', shapeIndex, subIndex, point: [pt[0], pt[1]] };
    }
    return null;
  }

  if (kind === 'edge') {
    if (shape.kind === 'rectangle' && subIndex >= 0 && subIndex < 4) {
      const corners = rectangleCorners(shape);
      const a = corners[subIndex];
      const b = corners[(subIndex + 1) % 4];
      return {
        kind: 'edge',
        shapeIndex,
        subIndex,
        point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        edgeA: [a[0], a[1]],
        edgeB: [b[0], b[1]],
      };
    }
    if (shape.kind === 'polygon') {
      const n = shape.points.length;
      const edgeCount = shape.closed ? n : n - 1;
      if (subIndex < 0 || subIndex >= edgeCount) return null;
      if (Math.abs(shape.bulges?.[subIndex] ?? 0) > EPS) return null;
      const a = shape.points[subIndex];
      const b = shape.points[(subIndex + 1) % n];
      if (!a || !b || a.length < 2 || b.length < 2) return null;
      return {
        kind: 'edge',
        shapeIndex,
        subIndex,
        point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        edgeA: [a[0], a[1]],
        edgeB: [b[0], b[1]],
      };
    }
  }
  return null;
}

export interface PickCrossShapeAnchorOptions {
  /** When true (e.g. second click/hover while anchor #1 is already armed), picking a circle's rim resolves to its center anchor. */
  readonly includeCircleRim?: boolean;
}

/**
 * Picks the highest-priority anchor (Center > Corner/Vertex > Straight Edge > Optional Circle Rim)
 * across ALL non-construction shapes in `getSketchShapes(sketch)` at screen coordinates `(x, y)`.
 */
export function pickCrossShapeAnchor(
  sketch: SketchState,
  project: (x: number, y: number) => readonly number[],
  x: number,
  y: number,
  pointTolPx = 10,
  edgeTolPx = 7,
  options?: PickCrossShapeAnchorOptions,
): CrossShapeAnchor | null {
  const shapes = getSketchShapes(sketch);
  let bestPoint: CrossShapeAnchor | null = null;
  let bestPointDist = pointTolPx;
  let bestPointPriority = 99; // 0 = center, 1 = vertex

  let bestEdge: CrossShapeAnchor | null = null;
  let bestEdgeDist = edgeTolPx;

  let bestRim: CrossShapeAnchor | null = null;
  let bestRimDist = edgeTolPx;

  shapes.forEach((shape, shapeIndex) => {
    if (shape.construction) return;

    const considerPoint = (anchor: CrossShapeAnchor, priority: number) => {
      const sp = project(anchor.point[0], anchor.point[1]);
      const d = Math.hypot(sp[0] - x, sp[1] - y);
      if (d <= pointTolPx && (priority < bestPointPriority || (priority === bestPointPriority && d < bestPointDist))) {
        bestPoint = anchor;
        bestPointDist = d;
        bestPointPriority = priority;
      }
    };

    if (shape.kind === 'circle') {
      const centerAnchor: CrossShapeAnchor = { kind: 'center', shapeIndex, subIndex: 0, point: [shape.c[0], shape.c[1]] };
      considerPoint(centerAnchor, 0);
      if (options?.includeCircleRim && shape.r > EPS) {
        const segs = 36;
        let prev = project(shape.c[0] + shape.r, shape.c[1]);
        for (let i = 1; i <= segs; i++) {
          const theta = (i * 2 * Math.PI) / segs;
          const next = project(shape.c[0] + shape.r * Math.cos(theta), shape.c[1] + shape.r * Math.sin(theta));
          const d = pointToSegmentDist2D([x, y], [prev[0], prev[1]], [next[0], next[1]]);
          if (d < bestRimDist) {
            bestRimDist = d;
            bestRim = centerAnchor;
          }
          prev = next;
        }
      }
      return;
    }

    if (shape.kind === 'slot') {
      considerPoint({ kind: 'center', shapeIndex, subIndex: 0, point: [shape.a[0], shape.a[1]] }, 0);
      considerPoint({ kind: 'center', shapeIndex, subIndex: 1, point: [shape.b[0], shape.b[1]] }, 0);
      return;
    }

    if (shape.kind === 'rectangle') {
      const corners = rectangleCorners(shape);
      corners.forEach((pt, vi) => {
        considerPoint({ kind: 'vertex', shapeIndex, subIndex: vi, point: pt }, 1);
      });
      for (let ei = 0; ei < 4; ei++) {
        const a = corners[ei];
        const b = corners[(ei + 1) % 4];
        const pa = project(a[0], a[1]);
        const pb = project(b[0], b[1]);
        const d = pointToSegmentDist2D([x, y], [pa[0], pa[1]], [pb[0], pb[1]]);
        if (d < bestEdgeDist) {
          bestEdgeDist = d;
          bestEdge = {
            kind: 'edge',
            shapeIndex,
            subIndex: ei,
            point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            edgeA: a,
            edgeB: b,
          };
        }
      }
      return;
    }

    if (shape.kind === 'polygon' && !shape.pending && shape.points.length >= 2) {
      const n = shape.points.length;
      for (let vi = 0; vi < n; vi++) {
        const pt = shape.points[vi];
        if (!pt || pt.length < 2) continue;
        considerPoint({ kind: 'vertex', shapeIndex, subIndex: vi, point: [pt[0], pt[1]] }, 1);
      }
      const edgeCount = shape.closed ? n : n - 1;
      for (let ei = 0; ei < edgeCount; ei++) {
        if (Math.abs(shape.bulges?.[ei] ?? 0) > EPS) continue;
        const a = shape.points[ei];
        const b = shape.points[(ei + 1) % n];
        if (!a || !b || a.length < 2 || b.length < 2) continue;
        const pa = project(a[0], a[1]);
        const pb = project(b[0], b[1]);
        const d = pointToSegmentDist2D([x, y], [pa[0], pa[1]], [pb[0], pb[1]]);
        if (d < bestEdgeDist) {
          bestEdgeDist = d;
          bestEdge = {
            kind: 'edge',
            shapeIndex,
            subIndex: ei,
            point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            edgeA: [a[0], a[1]],
            edgeB: [b[0], b[1]],
          };
        }
      }
    }
  });

  return bestPoint ?? bestEdge ?? bestRim;
}

function projectPointOntoLine(p: P2, a: P2, b: P2): { readonly foot: P2; readonly dist: number; readonly normal: P2 } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (!(len > EPS)) {
    const vx = p[0] - a[0];
    const vy = p[1] - a[1];
    const d = Math.hypot(vx, vy);
    return { foot: a, dist: d, normal: d > EPS ? [vx / d, vy / d] : [1, 0] };
  }
  const ux = dx / len;
  const uy = dy / len;
  const proj = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
  const foot: P2 = [a[0] + ux * proj, a[1] + uy * proj];
  const vx = p[0] - foot[0];
  const vy = p[1] - foot[1];
  const dist = Math.hypot(vx, vy);
  const normal: P2 = dist > EPS ? [vx / dist, vy / dist] : [-uy, ux];
  return { foot, dist, normal };
}

function choosePointPairMode(a: P2, b: P2, cursorWorld?: P2 | null): 'dx' | 'dy' | 'aligned' {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (dx < 1e-4 && dy >= 1e-4) return 'dy';
  if (dy < 1e-4 && dx >= 1e-4) return 'dx';
  if (!cursorWorld) return 'aligned';

  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);
  const outsideY = cursorWorld[1] < minY - Math.max(3, dy * 0.25) || cursorWorld[1] > maxY + Math.max(3, dy * 0.25);
  const outsideX = cursorWorld[0] < minX - Math.max(3, dx * 0.25) || cursorWorld[0] > maxX + Math.max(3, dx * 0.25);
  const betweenX = cursorWorld[0] >= minX - dx * 0.2 && cursorWorld[0] <= maxX + dx * 0.2;
  const betweenY = cursorWorld[1] >= minY - dy * 0.2 && cursorWorld[1] <= maxY + dy * 0.2;

  if (outsideY && betweenX && dx > 1e-4) return 'dx';
  if (outsideX && betweenY && dy > 1e-4) return 'dy';
  return 'aligned';
}

/**
 * Computes the exact analytic cross-shape dimension measurement between `anchorA` and `anchorB`
 * on two distinct shapes in `sketch`, honoring optional `forcedMode` or cursor-quadrant auto-mode.
 */
export function resolveCrossShapeMeasure(
  anchorA: CrossShapeAnchor,
  anchorB: CrossShapeAnchor,
  cursorWorld?: P2 | null,
  forcedMode?: CrossShapeDimMode,
): CrossShapeMeasure | null {
  if (anchorA.shapeIndex === anchorB.shapeIndex) return null;

  // Case 1: Point/Center <-> Straight Edge (e.g. Circle Hole Center -> Rectangle Edge)
  if ((anchorA.kind !== 'edge' && anchorB.kind === 'edge') || (anchorA.kind === 'edge' && anchorB.kind !== 'edge')) {
    const ptAnchor = anchorA.kind !== 'edge' ? anchorA : anchorB;
    const edgeAnchor = anchorA.kind === 'edge' ? anchorA : anchorB;
    if (!edgeAnchor.edgeA || !edgeAnchor.edgeB) return null;
    const proj = projectPointOntoLine(ptAnchor.point, edgeAnchor.edgeA, edgeAnchor.edgeB);
    return {
      mode: 'perp',
      anchorA,
      anchorB,
      movableShapeIndex: ptAnchor.shapeIndex,
      fixedShapeIndex: edgeAnchor.shapeIndex,
      from: proj.foot,
      to: ptAnchor.point,
      witnessFrom: proj.foot,
      witnessTo: ptAnchor.point,
      value: proj.dist,
      moveDir: proj.normal,
      prefix: '',
    };
  }

  // Case 2: Parallel Straight Edge <-> Parallel Straight Edge
  if (anchorA.kind === 'edge' && anchorB.kind === 'edge' && anchorA.edgeA && anchorA.edgeB && anchorB.edgeA && anchorB.edgeB) {
    const dAx = anchorA.edgeB[0] - anchorA.edgeA[0];
    const dAy = anchorA.edgeB[1] - anchorA.edgeA[1];
    const dBx = anchorB.edgeB[0] - anchorB.edgeA[0];
    const dBy = anchorB.edgeB[1] - anchorB.edgeA[1];
    const lA = Math.hypot(dAx, dAy);
    const lB = Math.hypot(dBx, dBy);
    if (lA > EPS && lB > EPS) {
      const cross = Math.abs((dAx * dBy - dAy * dBx) / (lA * lB));
      if (cross < 1e-3) {
        const proj = projectPointOntoLine(anchorA.point, anchorB.edgeA, anchorB.edgeB);
        return {
          mode: 'perp',
          anchorA,
          anchorB,
          movableShapeIndex: anchorA.shapeIndex,
          fixedShapeIndex: anchorB.shapeIndex,
          from: proj.foot,
          to: anchorA.point,
          witnessFrom: proj.foot,
          witnessTo: anchorA.point,
          value: proj.dist,
          moveDir: proj.normal,
          prefix: '',
        };
      }
    }
  }

  // Case 3: Point/Center <-> Point/Center (supports cursor-quadrant ΔX / ΔY / Aligned)
  const mode: 'dx' | 'dy' | 'aligned' =
    forcedMode === 'dx' || forcedMode === 'dy' || forcedMode === 'aligned'
      ? forcedMode
      : choosePointPairMode(anchorA.point, anchorB.point, cursorWorld);

  // Move anchorA's shape relative to anchorB's anchored reference point
  const movable = anchorA;
  const fixed = anchorB;
  const vx = movable.point[0] - fixed.point[0];
  const vy = movable.point[1] - fixed.point[1];

  if (mode === 'dx') {
    const sign = vx < 0 ? -1 : 1;
    const midY = (movable.point[1] + fixed.point[1]) / 2;
    return {
      mode: 'dx',
      anchorA,
      anchorB,
      movableShapeIndex: movable.shapeIndex,
      fixedShapeIndex: fixed.shapeIndex,
      from: [fixed.point[0], midY],
      to: [movable.point[0], midY],
      witnessFrom: fixed.point,
      witnessTo: movable.point,
      value: Math.abs(vx),
      moveDir: [sign, 0],
      prefix: 'ΔX ',
    };
  }

  if (mode === 'dy') {
    const sign = vy < 0 ? -1 : 1;
    const midX = (movable.point[0] + fixed.point[0]) / 2;
    return {
      mode: 'dy',
      anchorA,
      anchorB,
      movableShapeIndex: movable.shapeIndex,
      fixedShapeIndex: fixed.shapeIndex,
      from: [midX, fixed.point[1]],
      to: [midX, movable.point[1]],
      witnessFrom: fixed.point,
      witnessTo: movable.point,
      value: Math.abs(vy),
      moveDir: [0, sign],
      prefix: 'ΔY ',
    };
  }

  const dist = Math.hypot(vx, vy);
  const dir: P2 = dist > EPS ? [vx / dist, vy / dist] : [1, 0];
  return {
    mode: 'aligned',
    anchorA,
    anchorB,
    movableShapeIndex: movable.shapeIndex,
    fixedShapeIndex: fixed.shapeIndex,
    from: fixed.point,
    to: movable.point,
    witnessFrom: fixed.point,
    witnessTo: movable.point,
    value: dist,
    moveDir: dir,
    prefix: '',
  };
}

export function encodeCrossShapeDimKey(measure: CrossShapeMeasure): string {
  const { mode, anchorA: a, anchorB: b } = measure;
  return `${XDIM_PREFIX}${mode}:${a.shapeIndex}:${a.kind}:${a.subIndex}:${b.shapeIndex}:${b.kind}:${b.subIndex}`;
}

export interface DecodedCrossShapeDimKey {
  readonly mode: CrossShapeDimMode;
  readonly shapeA: number;
  readonly kindA: CrossShapeAnchorKind;
  readonly subA: number;
  readonly shapeB: number;
  readonly kindB: CrossShapeAnchorKind;
  readonly subB: number;
}

export function decodeCrossShapeDimKey(key: string | null | undefined): DecodedCrossShapeDimKey | null {
  if (!isCrossShapeDimKey(key)) return null;
  const parts = key.slice(XDIM_PREFIX.length).split(':');
  if (parts.length !== 7) return null;
  const [mode, sA, kA, iA, sB, kB, iB] = parts;
  if (mode !== 'perp' && mode !== 'dx' && mode !== 'dy' && mode !== 'aligned') return null;
  if (kA !== 'center' && kA !== 'vertex' && kA !== 'edge') return null;
  if (kB !== 'center' && kB !== 'vertex' && kB !== 'edge') return null;
  const shapeA = Number(sA), subA = Number(iA), shapeB = Number(sB), subB = Number(iB);
  if (![shapeA, subA, shapeB, subB].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  return { mode, shapeA, kindA: kA, subA, shapeB, kindB: kB, subB };
}

export function resolveCrossShapeMeasureFromKey(
  sketch: SketchState,
  key: string | null | undefined,
): CrossShapeMeasure | null {
  const decoded = decodeCrossShapeDimKey(key);
  if (!decoded) return null;
  const anchorA = resolveCrossShapeAnchor(sketch, decoded.shapeA, decoded.kindA, decoded.subA);
  const anchorB = resolveCrossShapeAnchor(sketch, decoded.shapeB, decoded.kindB, decoded.subB);
  if (!anchorA || !anchorB) return null;
  return resolveCrossShapeMeasure(anchorA, anchorB, null, decoded.mode);
}

function round6(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function shiftP2(p: P2, dx: number, dy: number): [number, number] {
  return [round6(p[0] + dx), round6(p[1] + dy)];
}

function translateShapePrecise(shape: SketchShape, dx: number, dy: number): SketchShape {
  switch (shape.kind) {
    case 'rectangle':
      return { ...shape, a: shiftP2(shape.a, dx, dy), b: shiftP2(shape.b, dx, dy) };
    case 'circle':
      return { ...shape, c: shiftP2(shape.c, dx, dy) };
    case 'slot':
      return { ...shape, a: shiftP2(shape.a, dx, dy), b: shiftP2(shape.b, dx, dy) };
    case 'polygon':
      return {
        ...shape,
        points: shape.points.map(pt => shiftP2(pt, dx, dy)),
        ...(shape.ellipse ? { ellipse: { ...shape.ellipse, center: shiftP2(shape.ellipse.center, dx, dy) } } : {}),
        ...(shape.spline ? { spline: { ...shape.spline, fit: shape.spline.fit.map(pt => shiftP2(pt, dx, dy)) } } : {}),
      };
    case 'bezier':
      return { ...shape, poles: shape.poles.map(pt => shiftP2(pt, dx, dy)) };
    case 'text':
      return { ...shape, at: shiftP2(shape.at, dx, dy) };
    case 'equation-curve':
      return shape;
  }
}

export type CrossShapeDimClickAction =
  | { readonly kind: 'arm'; readonly anchor: CrossShapeAnchor }
  | { readonly kind: 'open-cross-dim'; readonly dimKey: string; readonly measure: CrossShapeMeasure }
  | { readonly kind: 'open-single-dim'; readonly dimKey: string }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'passthrough' };

export function isSameCrossShapeAnchor(a: CrossShapeAnchor, b: CrossShapeAnchor): boolean {
  return a.shapeIndex === b.shapeIndex && a.kind === b.kind && a.subIndex === b.subIndex;
}

function wrapShapeDimKey(sketch: SketchState, shapeIndex: number, rawKey: string): string | null {
  const shape = getSketchShapes(sketch)[shapeIndex];
  if (!shape || shape.construction) return null;
  return shape === sketch.shape ? rawKey : `done:${shapeIndex}:${rawKey}`;
}

/**
 * Resolves the single-shape driving dimension key (`width`, `height`, `len{i}`, or `done:<idx>:<key>`)
 * for a straight-edge anchor so single-edge `D` clicking works cleanly alongside any-order cross-shape picking.
 */
export function resolveSingleEdgeDimKey(sketch: SketchState, anchor: CrossShapeAnchor): string | null {
  if (anchor.kind !== 'edge') return null;
  const shape = getSketchShapes(sketch)[anchor.shapeIndex];
  if (!shape || shape.construction) return null;
  if (shape.kind === 'rectangle') {
    if (anchor.subIndex === 0 || anchor.subIndex === 2) return wrapShapeDimKey(sketch, anchor.shapeIndex, 'width');
    if (anchor.subIndex === 1 || anchor.subIndex === 3) return wrapShapeDimKey(sketch, anchor.shapeIndex, 'height');
    return null;
  }
  if (shape.kind === 'polygon' && !shape.pending && !shape.ellipse) {
    const n = shape.points.length;
    const edgeCount = shape.closed ? n : n - 1;
    if (anchor.subIndex >= 0 && anchor.subIndex < edgeCount && Math.abs(shape.bulges?.[anchor.subIndex] ?? 0) <= EPS) {
      return wrapShapeDimKey(sketch, anchor.shapeIndex, `len${anchor.subIndex}`);
    }
  }
  return null;
}

/**
 * Resolves a single-shape dimension key when the user clicks two distinct anchors on the SAME shape
 * (e.g. opposite rectangle edges -> `width`/`height`, two polygon vertices -> `dist`, two polygon edges -> `ang`,
 * two slot centers -> `slot-length`).
 */
export function resolveSameShapePairDimKey(
  sketch: SketchState,
  firstAnchor: CrossShapeAnchor,
  secondAnchor: CrossShapeAnchor,
): string | null {
  if (firstAnchor.shapeIndex !== secondAnchor.shapeIndex || isSameCrossShapeAnchor(firstAnchor, secondAnchor)) {
    return null;
  }
  const shape = getSketchShapes(sketch)[firstAnchor.shapeIndex];
  if (!shape || shape.construction) return null;

  if (shape.kind === 'rectangle') {
    if (firstAnchor.kind === 'edge' && secondAnchor.kind === 'edge') {
      const a = Math.min(firstAnchor.subIndex, secondAnchor.subIndex);
      const b = Math.max(firstAnchor.subIndex, secondAnchor.subIndex);
      if (a === 1 && b === 3) return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, 'width');
      if (a === 0 && b === 2) return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, 'height');
    }
    if (firstAnchor.kind === 'vertex' && secondAnchor.kind === 'vertex') {
      const a = Math.min(firstAnchor.subIndex, secondAnchor.subIndex);
      const b = Math.max(firstAnchor.subIndex, secondAnchor.subIndex);
      if ((a === 0 && b === 1) || (a === 2 && b === 3)) return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, 'width');
      if ((a === 1 && b === 2) || (a === 0 && b === 3)) return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, 'height');
    }
    return null;
  }

  if (shape.kind === 'slot' && firstAnchor.kind === 'center' && secondAnchor.kind === 'center') {
    return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, 'slot-length');
  }

  if (shape.kind === 'polygon' && !shape.pending && !shape.ellipse) {
    if (firstAnchor.kind === 'vertex' && secondAnchor.kind === 'vertex') {
      return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, distanceKey(shape, firstAnchor.subIndex, secondAnchor.subIndex));
    }
    if (firstAnchor.kind === 'edge' && secondAnchor.kind === 'edge') {
      return wrapShapeDimKey(sketch, firstAnchor.shapeIndex, angleKey(firstAnchor.subIndex, secondAnchor.subIndex));
    }
  }
  return null;
}

export interface StepCrossShapeDimensionClickInput {
  readonly sketch: SketchState;
  readonly firstAnchor: CrossShapeAnchor | null;
  readonly clickedAnchor: CrossShapeAnchor | null;
  readonly cursorWorld?: P2 | null;
}

/**
 * Pure 2-stage CAD Smart Dimension (`D`) click reducer supporting ANY anchor order across multi-shape sketches
 * (Edge -> Center, Center -> Edge, Parallel Edge -> Edge, Vertex -> Vertex, Vertex -> Edge, Center -> Center)
 * while preserving clean single-edge/single-shape dimensioning (re-click edge or click empty space to place).
 */
export function stepCrossShapeDimensionClick({
  sketch,
  firstAnchor,
  clickedAnchor,
  cursorWorld,
}: StepCrossShapeDimensionClickInput): CrossShapeDimClickAction {
  if (sketch.tool !== 'dimension') return { kind: 'passthrough' };

  if (firstAnchor) {
    const resolvedFirst = resolveCrossShapeAnchor(
      sketch,
      firstAnchor.shapeIndex,
      firstAnchor.kind,
      firstAnchor.subIndex,
    );
    if (!resolvedFirst) {
      return clickedAnchor ? { kind: 'arm', anchor: clickedAnchor } : { kind: 'cancel' };
    }

    // 2nd click on a DIFFERENT shape -> immediately open cross-shape driving dimension!
    if (clickedAnchor && clickedAnchor.shapeIndex !== resolvedFirst.shapeIndex) {
      const measure = resolveCrossShapeMeasure(resolvedFirst, clickedAnchor, cursorWorld);
      if (measure) {
        return { kind: 'open-cross-dim', dimKey: encodeCrossShapeDimKey(measure), measure };
      }
      return { kind: 'cancel' };
    }

    // 2nd click on the SAME edge OR empty space after arming an edge -> open single-shape edge dimension!
    if (!clickedAnchor || isSameCrossShapeAnchor(resolvedFirst, clickedAnchor)) {
      if (resolvedFirst.kind === 'edge') {
        const singleKey = resolveSingleEdgeDimKey(sketch, resolvedFirst);
        if (singleKey) return { kind: 'open-single-dim', dimKey: singleKey };
        if (clickedAnchor) return { kind: 'passthrough' };
      }
      return { kind: 'cancel' };
    }

    // 2nd click on a DIFFERENT anchor of the SAME shape -> resolve same-shape pair or re-arm cleanly.
    const pairKey = resolveSameShapePairDimKey(sketch, resolvedFirst, clickedAnchor);
    if (pairKey) return { kind: 'open-single-dim', dimKey: pairKey };
    return { kind: 'arm', anchor: clickedAnchor };
  }

  // No anchor armed yet: keep 1-shape sketches and legacy pre-picked states on direct passthrough.
  const anchorableCount = getSketchShapes(sketch).filter(sh => !sh.construction && canActivateAnyDraftShape(sh)).length;
  if (anchorableCount < 2) return { kind: 'passthrough' };
  if ((sketch.picked?.length ?? 0) > 0) return { kind: 'passthrough' };
  if (!clickedAnchor) return { kind: 'passthrough' };

  return { kind: 'arm', anchor: clickedAnchor };
}

/**
 * Applies a cross-shape driving distance (`targetValueMm >= 0`) by rigidly translating ONLY
 * `measure.movableShapeIndex` along `measure.moveDir` while keeping `measure.fixedShapeIndex` anchored.
 */
export function applyCrossShapeDimension(
  sketch: SketchState,
  measure: CrossShapeMeasure,
  targetValueMm: number,
): CrossShapeApplyResult {
  if (!Number.isFinite(targetValueMm) || targetValueMm < 0) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'sketch.crossDim.errInvalidDistance') };
  }
  const shapes = getSketchShapes(sketch);
  if (measure.movableShapeIndex < 0 || measure.movableShapeIndex >= shapes.length) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'sketch.crossDim.errTargetMissing') };
  }
  const shift = targetValueMm - measure.value;
  const tx = round6(measure.moveDir[0] * shift);
  const ty = round6(measure.moveDir[1] * shift);
  const translated = shapes.map((sh, i) => (i === measure.movableShapeIndex ? translateShapePrecise(sh, tx, ty) : sh));
  const nextSketch: SketchState = {
    ...applyShapesToSketch(sketch, translated),
    picked: [],
    editDim: null,
  };
  return {
    ok: true,
    nextSketch,
    delta: [tx, ty],
    movedShapeIndex: measure.movableShapeIndex,
    value: targetValueMm,
  };
}

export interface TwoSegmentParallelDimInput {
  readonly id: string;
  readonly kind: 'line' | 'arc' | 'cubic-bezier';
  readonly a: P2;
  readonly b: P2;
}

export type TwoSegmentParallelDimResolution =
  | { readonly kind: 'cross-shape'; readonly editDim: string; readonly measure: CrossShapeMeasure }
  | { readonly kind: 'same-shape'; readonly shapeIndex: number; readonly editDim: string }
  | null;

function matchSegmentToShapeEdge(
  shapes: readonly SketchShape[],
  a: P2,
  b: P2,
  tol = 1e-2,
): { readonly shapeIndex: number; readonly edgeIndex: number } | null {
  const samePair = (p0: readonly [number, number], p1: readonly [number, number]) =>
    (Math.hypot(p0[0] - a[0], p0[1] - a[1]) <= tol && Math.hypot(p1[0] - b[0], p1[1] - b[1]) <= tol) ||
    (Math.hypot(p0[0] - b[0], p0[1] - b[1]) <= tol && Math.hypot(p1[0] - a[0], p1[1] - a[1]) <= tol);

  for (let si = 0; si < shapes.length; si++) {
    const sh = shapes[si];
    if (!sh || sh.construction) continue;
    if (sh.kind === 'rectangle') {
      const corners = rectangleCorners(sh);
      for (let ei = 0; ei < 4; ei++) {
        if (samePair(corners[ei]!, corners[(ei + 1) % 4]!)) {
          return { shapeIndex: si, edgeIndex: ei };
        }
      }
    } else if (sh.kind === 'polygon' && sh.points.length >= 2) {
      const n = sh.points.length;
      const count = sh.closed ? n : n - 1;
      for (let ei = 0; ei < count; ei++) {
        if (Math.abs(sh.bulges?.[ei] ?? 0) > 1e-5) continue;
        if (samePair(sh.points[ei]!, sh.points[(ei + 1) % n]!)) {
          return { shapeIndex: si, edgeIndex: ei };
        }
      }
    }
  }
  return null;
}

/**
 * Resolves a 2-edge parallel distance dimension in `Dimension (D)` mode when the user clicks
 * a straight edge (opening single-edge inline dim) and then clicks a 2nd parallel straight edge
 * on either the SAME shape or a DIFFERENT shape (#2D-6).
 */
export function resolveTwoSegmentParallelDimension(
  sketch: SketchState,
  firstSeg: TwoSegmentParallelDimInput,
  secondSeg: TwoSegmentParallelDimInput,
): TwoSegmentParallelDimResolution {
  if (firstSeg.id === secondSeg.id) return null;
  if (firstSeg.kind !== 'line' || secondSeg.kind !== 'line') return null;

  const dx1 = firstSeg.b[0] - firstSeg.a[0];
  const dy1 = firstSeg.b[1] - firstSeg.a[1];
  const len1 = Math.hypot(dx1, dy1);
  const dx2 = secondSeg.b[0] - secondSeg.a[0];
  const dy2 = secondSeg.b[1] - secondSeg.a[1];
  const len2 = Math.hypot(dx2, dy2);
  if (len1 <= EPS || len2 <= EPS) return null;

  const u1x = dx1 / len1;
  const u1y = dy1 / len1;
  const u2x = dx2 / len2;
  const u2y = dy2 / len2;
  // Require parallel edges (|sin(theta)| < 0.05 ≈ 2.86°)
  if (Math.abs(u1x * u2y - u1y * u2x) > 0.05) return null;

  // Require non-zero perpendicular separation
  const perpDist = Math.abs((secondSeg.a[0] - firstSeg.a[0]) * (-u1y) + (secondSeg.a[1] - firstSeg.a[1]) * u1x);
  if (perpDist <= 1e-3) return null;

  const shapes = getSketchShapes(sketch);
  const matchA = matchSegmentToShapeEdge(shapes, firstSeg.a, firstSeg.b);
  const matchB = matchSegmentToShapeEdge(shapes, secondSeg.a, secondSeg.b);
  if (!matchA || !matchB) return null;

  const anchorA = resolveCrossShapeAnchor(sketch, matchA.shapeIndex, 'edge', matchA.edgeIndex);
  const anchorB = resolveCrossShapeAnchor(sketch, matchB.shapeIndex, 'edge', matchB.edgeIndex);
  if (!anchorA || !anchorB) return null;

  if (matchA.shapeIndex !== matchB.shapeIndex) {
    const measure = resolveCrossShapeMeasure(anchorA, anchorB);
    if (!measure) return null;
    return { kind: 'cross-shape', editDim: encodeCrossShapeDimKey(measure), measure };
  }

  // Same shape: resolve opposite parallel edges with UNWRAPPED bare keys (since caller activates `shapeIndex` in-place).
  const sh = shapes[matchA.shapeIndex];
  if (sh?.kind === 'rectangle') {
    const isHoriz = Math.abs(u1y) <= Math.abs(u1x);
    return { kind: 'same-shape', shapeIndex: matchA.shapeIndex, editDim: isHoriz ? 'height' : 'width' };
  }
  if (sh?.kind === 'polygon' && !sh.pending && !sh.ellipse) {
    const n = sh.points.length;
    if (sh.closed && n === 4 && Math.abs(matchA.edgeIndex - matchB.edgeIndex) === 2) {
      const connEdge = (Math.min(matchA.edgeIndex, matchB.edgeIndex) + 1) % 4;
      if (Math.abs(sh.bulges?.[connEdge] ?? 0) <= EPS) {
        return { kind: 'same-shape', shapeIndex: matchA.shapeIndex, editDim: `len${connEdge}` };
      }
    }
    return {
      kind: 'same-shape',
      shapeIndex: matchA.shapeIndex,
      editDim: distanceKey(sh, matchA.edgeIndex, matchB.edgeIndex),
    };
  }
  return null;
}

/**
 * If exactly 2 separate parallel 2-point straight open lines are pre-selected when entering
 * `Dimension (D)` mode, immediately resolves their cross-shape parallel distance dimension (`xdim:`).
 */
export function resolvePreselectedParallelDimension(
  sketch: SketchState,
  selectedShapeIndices: readonly number[],
): TwoSegmentParallelDimResolution {
  if (selectedShapeIndices.length !== 2) return null;
  const shapes = getSketchShapes(sketch);
  const sA = shapes[selectedShapeIndices[0]!];
  const sB = shapes[selectedShapeIndices[1]!];
  if (
    !sA || !sB || sA.construction || sB.construction ||
    sA.kind !== 'polygon' || sA.closed || sA.points.length !== 2 || Math.abs(sA.bulges?.[0] ?? 0) > EPS ||
    sB.kind !== 'polygon' || sB.closed || sB.points.length !== 2 || Math.abs(sB.bulges?.[0] ?? 0) > EPS
  ) {
    return null;
  }
  return resolveTwoSegmentParallelDimension(
    sketch,
    { id: `pre-${selectedShapeIndices[0]}`, kind: 'line', a: sA.points[0]!, b: sA.points[1]! },
    { id: `pre-${selectedShapeIndices[1]}`, kind: 'line', a: sB.points[0]!, b: sB.points[1]! },
  );
}
