import { CadNumericPolicy } from '@barocss/cad';
import { savedFilletRadius } from '@barocss/cad-model/sketch';
import type { P2 } from '@barocss/cad-model/sketch';
import type { Polygon } from '@barocss/cad-model/sketch';
import { canDragOutlinePoint, dragOutlinePoint } from '@barocss/cad-model/sketch/pointDrag';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import type { CoordinateIntent } from '../sketch/coordinateFeedback';
import type { SketchAlignmentResult } from '../sketch/sketchAlignmentGuides';
import { dragPolygonEdge, dragRectangleEdge, hitRectangleEdge, sketchEdgeMidpoint } from '../sketch/sketchEdgeDrag';
import { isShapeFixed } from '../sketch/sketch2dTransform';
import { snapTo } from './gizmo';
import type { SketchViewportPick } from './sketchOutlinePick';

export { hitRectangleEdge };

export type SketchRectangle = Extract<SketchShape, { kind: 'rectangle' }>;
export type SketchCircle = Extract<SketchShape, { kind: 'circle' }>;
export type DraggableSketchOutline = Polygon | SketchRectangle | SketchCircle;

export function isOpenDraggablePolygon(shape: SketchShape | null | undefined): shape is Polygon {
  return Boolean(
    shape &&
    shape.kind === 'polygon' &&
    !shape.pending &&
    !shape.closed &&
    shape.points.length >= 2 &&
    shape.points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)),
  );
}

export function isDraggableOutlineShape(shape: SketchShape | null | undefined): shape is DraggableSketchOutline {
  if (!shape) return false;
  if (shape.kind === 'rectangle') {
    const [x0, y0] = shape.a, [x1, y1] = shape.b;
    return Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1)
      && Math.abs(x1 - x0) > 1e-6 && Math.abs(y1 - y0) > 1e-6;
  }
  if (shape.kind === 'circle') {
    const [cx, cy] = shape.c, r = shape.r;
    return Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 1e-6;
  }
  if (isOpenDraggablePolygon(shape)) return true;
  return canDragOutlinePoint(shape);
}

export function pointDragOutline(sketch: SketchState | null): DraggableSketchOutline | null {
  if (sketch?.tool !== 'select' || sketch.editDim || sketch.association || sketch.band) return null;
  return isDraggableOutlineShape(sketch.shape) ? sketch.shape : null;
}

/** Return the active sketch outline eligible for direct edge/rim dragging in Select mode. */
export function edgeDragOutline(sketch: SketchState | null): DraggableSketchOutline | null {
  if (sketch?.tool !== 'select' || sketch.editDim || sketch.association || sketch.band) return null;
  const s = sketch.shape;
  if (!s || s.construction) return null;
  if (s.kind === 'rectangle') {
    const [x0, y0] = s.a, [x1, y1] = s.b;
    return Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1)
      && Math.abs(x1 - x0) > 1e-6 && Math.abs(y1 - y0) > 1e-6 ? s : null;
  }
  if (s.kind === 'circle') {
    const [cx, cy] = s.c, r = s.r;
    return Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 1e-6 ? s : null;
  }
  if (s.kind === 'polygon' && !s.pending && s.points.length >= 2) {
    return s;
  }
  return null;
}

export function rectangleCorners(rect: SketchRectangle): [P2, P2, P2, P2] {
  const [x0, y0] = rect.a, [x1, y1] = rect.b;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

export function outlineCornerPoint(outline: DraggableSketchOutline, point: number): P2 {
  if (outline.kind === 'rectangle') return rectangleCorners(outline)[point] ?? outline.a;
  if (outline.kind === 'circle') return point === 1 ? [outline.c[0] + outline.r, outline.c[1]] : outline.c;
  return outline.points[point];
}

export function hitRectangleCorner(
  rect: SketchRectangle,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  pointPx = 9,
): number | null {
  const corners = rectangleCorners(rect);
  let best: number | null = null;
  let bestD = pointPx;
  for (let i = 0; i < corners.length; i++) {
    const q = project(corners[i][0], corners[i][1]);
    const d = Math.hypot(q[0] - x, q[1] - y);
    if (d <= bestD) { bestD = d; best = i; }
  }
  return best;
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Hit-test a Circle's center (0: move) or rim (1: resize radius) in viewport pixels. */
export function hitCircleHandle(
  circle: SketchCircle,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  pointPx = 9,
): 0 | 1 | null {
  const [cx, cy] = circle.c;
  const centerPx = project(cx, cy);
  if (Math.hypot(centerPx[0] - x, centerPx[1] - y) <= pointPx) return 0;
  const steps = 32;
  let prev = project(cx + circle.r, cy);
  let minRim = Infinity;
  for (let i = 1; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const cur = project(cx + Math.cos(theta) * circle.r, cy + Math.sin(theta) * circle.r);
    const d = pointToSegmentDist(x, y, prev[0], prev[1], cur[0], cur[1]);
    if (d < minRim) minRim = d;
    prev = cur;
  }
  return minRim <= pointPx ? 1 : null;
}

export function hitPolygonVertex(
  poly: Polygon,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  pointPx = 10,
): number | null {
  let best: number | null = null;
  let bestD = pointPx;
  for (let i = 0; i < poly.points.length; i++) {
    const q = project(poly.points[i][0], poly.points[i][1]);
    const d = Math.hypot(q[0] - x, q[1] - y);
    if (d <= bestD) { bestD = d; best = i; }
  }
  return best;
}

export function hitPolygonEdge(
  poly: Polygon,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  edgePx = 8,
): number | null {
  const n = poly.points.length;
  if (n < 2) return null;
  const segCount = poly.closed ? n : n - 1;
  let best: number | null = null;
  let bestD = edgePx;
  for (let i = 0; i < segCount; i++) {
    const a = project(poly.points[i][0], poly.points[i][1]);
    const b = project(poly.points[(i + 1) % n][0], poly.points[(i + 1) % n][1]);
    const d = pointToSegmentDist(x, y, a[0], a[1], b[0], b[1]);
    if (d <= bestD) { bestD = d; best = i; }
  }
  return best;
}

function isPolygonVertexFixed(poly: Polygon, index: number): boolean {
  if (isShapeFixed(poly)) return true;
  return Boolean(poly.rules?.some(r => r.kind === 'fix' && r.point === index));
}

export function dragOpenPolygonPoint(poly: Polygon, index: number, target: P2): Polygon | null {
  if (!isOpenDraggablePolygon(poly) || !Number.isInteger(index) || index < 0 || index >= poly.points.length || !target.every(Number.isFinite)) {
    return null;
  }
  if (isPolygonVertexFixed(poly, index)) return null;
  const nextPts: P2[] = poly.points.map(p => [p[0], p[1]]);
  let tx = target[0];
  let ty = target[1];

  const incidentSegs: { segIdx: number; otherIdx: number }[] = [];
  if (index > 0) incidentSegs.push({ segIdx: index - 1, otherIdx: index - 1 });
  if (index < poly.points.length - 1) incidentSegs.push({ segIdx: index, otherIdx: index + 1 });

  for (const { segIdx, otherIdx } of incidentSegs) {
    const otherFixed = isPolygonVertexFixed(poly, otherIdx);
    const otherPt = nextPts[otherIdx]!;
    const isH = Boolean(poly.hv?.h?.includes(segIdx));
    const isV = Boolean(poly.hv?.v?.includes(segIdx));
    if (isH) {
      if (otherFixed) ty = otherPt[1];
      else nextPts[otherIdx] = [otherPt[0], ty];
    }
    if (isV) {
      if (otherFixed) tx = otherPt[0];
      else nextPts[otherIdx] = [tx, otherPt[1]];
    }
    const lockedLen = poly.lengths?.[segIdx];
    if (Number.isFinite(lockedLen) && (lockedLen as number) > 1e-4) {
      const anchor = nextPts[otherIdx]!;
      const dx = tx - anchor[0];
      const dy = ty - anchor[1];
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        tx = anchor[0] + (dx / d) * (lockedLen as number);
        ty = anchor[1] + (dy / d) * (lockedLen as number);
      }
    }
  }

  // Reject degenerate zero-length collapse against an adjacent vertex
  for (const { otherIdx } of incidentSegs) {
    const otherPt = nextPts[otherIdx]!;
    if (Math.hypot(tx - otherPt[0], ty - otherPt[1]) < 0.005) return null;
  }

  nextPts[index] = [tx, ty];
  if (nextPts.every((p, i) => p[0] === poly.points[i]![0] && p[1] === poly.points[i]![1])) return poly;
  return { ...poly, points: nextPts };
}

export interface SketchDragHitTarget {
  readonly outline: DraggableSketchOutline;
  readonly point: number;
  readonly dragKind: 'point' | 'edge';
  /** Undefined when targeting `sketch.shape`; 0-based index into `sketch.done` when targeting a parked shape. */
  readonly doneIndex?: number;
}

/**
 * Hit-test any draggable vertex, circle center/rim, rectangle corner, or edge in Select mode,
 * across both `sketch.shape` and `sketch.done` (prioritizing vertex/center handles over edges
 * and skipping fixed shapes/vertices, #1384).
 */
export function findSketchDragTarget(
  sketch: SketchState | null,
  project: (u: number, v: number) => readonly number[],
  x: number,
  y: number,
  activeHit?: SketchViewportPick | null,
): SketchDragHitTarget | null {
  if (!sketch || sketch.tool !== 'select' || sketch.editDim || sketch.association || sketch.band) return null;
  const candidates: { shape: SketchShape; doneIndex?: number }[] = [];
  if (sketch.shape) candidates.push({ shape: sketch.shape, doneIndex: undefined });
  if (sketch.done?.length) {
    for (let i = sketch.done.length - 1; i >= 0; i--) {
      const sh = sketch.done[i];
      if (sh) candidates.push({ shape: sh, doneIndex: i });
    }
  }

  // Pass 1: Vertex / corner / circle center & rim handles across active and done shapes
  for (const { shape, doneIndex } of candidates) {
    if (!isDraggableOutlineShape(shape)) continue;
    if (isShapeFixed(shape)) continue;
    if (shape.kind === 'rectangle') {
      const idx = hitRectangleCorner(shape, project, x, y);
      if (idx !== null) return { outline: shape, point: idx, dragKind: 'point', doneIndex };
    } else if (shape.kind === 'circle') {
      const idx = hitCircleHandle(shape, project, x, y, 10);
      if (idx !== null) return { outline: shape, point: idx, dragKind: 'point', doneIndex };
    } else if (shape.kind === 'polygon') {
      const idx = doneIndex === undefined && activeHit?.kind === 'point' && !activeHit.done
        ? activeHit.i
        : hitPolygonVertex(shape, project, x, y, 10);
      if (idx !== null && !isPolygonVertexFixed(shape, idx)) {
        return { outline: shape, point: idx, dragKind: 'point', doneIndex };
      }
    }
  }

  // Pass 2: Edge dragging across active and done non-construction shapes
  for (const { shape, doneIndex } of candidates) {
    if (shape.construction || isShapeFixed(shape)) continue;
    if (shape.kind === 'rectangle' && isDraggableOutlineShape(shape)) {
      const idx = hitRectangleEdge(shape, project, x, y);
      if (idx !== null) return { outline: shape, point: idx, dragKind: 'edge', doneIndex };
    } else if (shape.kind === 'polygon' && !shape.pending && shape.points.length >= 2) {
      const idx = doneIndex === undefined && activeHit?.kind === 'edge' && !activeHit.done
        ? activeHit.i
        : hitPolygonEdge(shape, project, x, y, 8);
      if (idx !== null) return { outline: shape, point: idx, dragKind: 'edge', doneIndex };
    }
  }

  return null;
}

export function dragCircleHandle(circle: SketchCircle, index: number, target: P2): SketchCircle | null {
  if (isShapeFixed(circle)) return null;
  if ((index !== 0 && index !== 1) || !target.every(Number.isFinite)) return null;
  if (index === 0) {
    if (target[0] === circle.c[0] && target[1] === circle.c[1]) return circle;
    return { ...circle, c: [target[0], target[1]] };
  }
  const r = Math.hypot(target[0] - circle.c[0], target[1] - circle.c[1]);
  if (!Number.isFinite(r) || r < 0.01) return null;
  if (Math.abs(r - circle.r) < 1e-9) return circle;
  return { ...circle, r };
}

export function dragRectangleCorner(rect: SketchRectangle, index: number, target: P2): SketchRectangle | null {
  if (isShapeFixed(rect)) return null;
  if (!Number.isInteger(index) || index < 0 || index > 3 || !target.every(Number.isFinite)) return null;
  let [x0, y0] = rect.a, [x1, y1] = rect.b;
  if (index === 0) { x0 = target[0]; y0 = target[1]; }
  else if (index === 1) { x1 = target[0]; y0 = target[1]; }
  else if (index === 2) { x1 = target[0]; y1 = target[1]; }
  else { x0 = target[0]; y1 = target[1]; }
  if (Math.abs(x1 - x0) < 0.005 || Math.abs(y1 - y0) < 0.005) return null;
  if (x0 === rect.a[0] && y0 === rect.a[1] && x1 === rect.b[0] && y1 === rect.b[1]) return rect;
  return { ...rect, a: [x0, y0], b: [x1, y1] };
}

/** Use the finite point-drag solve for a numeric coordinate on an original Fillet endpoint. */
export function resolveFilletPointCoordinate(sketch: SketchState | null, { source, point, axis, requested }: CoordinateIntent) {
  if (sketch?.shape !== source || source.kind !== 'polygon' || !Number.isInteger(point) || !Number.isFinite(requested)) return;
  const current = source.points[point], previous = (point - 1 + source.points.length) % source.points.length;
  if (!current || (!source.bulges?.[point] && !source.bulges?.[previous])) return;
  if (savedFilletRadius(source, point) === undefined && savedFilletRadius(source, previous) === undefined) return;
  if (pointDragOutline(sketch) !== source) return;
  if (current[axis] === requested) return source;
  const target: P2 = [...current];
  target[axis] = requested;
  const shape = dragOutlinePoint(source, point, target);
  // The pointer can project onto a free axis. A typed coordinate must reach its own value.
  return shape && Math.abs(shape.points[point][axis] - requested) <= CadNumericPolicy.linearTolerance ? shape : null;
}

export interface SketchPointPress {
  owner: SketchState;
  outline: DraggableSketchOutline;
  point: number;
  dragKind?: 'point' | 'edge';
  /** Index in `owner.done` when dragging a parked shape directly in Select mode (#1384). */
  doneIndex?: number;
  pointer: number;
  frame: string;
  pixel: P2;
  at: P2;
  active: boolean;
  target?: P2;
  last?: DraggableSketchOutline;
  readout?: string;
  blockedReason?: string;
}

const DRAG_DEADZONE_PX = 4;

export function advanceSketchPointPress(
  press: SketchPointPress,
  pixel: P2,
  at: P2,
  step: number,
  fine: boolean,
  alignment?: SketchAlignmentResult | null,
) {
  if (!press.active && Math.hypot(pixel[0] - press.pixel[0], pixel[1] - press.pixel[1]) <= DRAG_DEADZONE_PX) return;
  press.active = true;
  const grid = fine ? Math.max(0.001, step / 10) : Math.max(0.001, step);

  if (press.dragKind === 'edge') {
    if (isShapeFixed(press.outline)) {
      press.blockedReason = 'Fixed';
      return;
    }
    const rawTarget: P2 = [
      alignment?.vertical ? alignment.point[0] : press.at[0] + snapTo(at[0] - press.at[0], grid),
      alignment?.horizontal ? alignment.point[1] : press.at[1] + snapTo(at[1] - press.at[1], grid),
    ];
    if (press.target?.[0] === rawTarget[0] && press.target[1] === rawTarget[1]) return;
    press.target = rawTarget;

    if (press.outline.kind === 'rectangle') {
      const edgeIdx = press.point as 0 | 1 | 2 | 3;
      const anchor = sketchEdgeMidpoint(press.outline, edgeIdx) ?? press.at;
      const edgeTarget: P2 = [
        alignment?.vertical ? alignment.point[0] : anchor[0] + snapTo(at[0] - press.at[0], grid),
        alignment?.horizontal ? alignment.point[1] : anchor[1] + snapTo(at[1] - press.at[1], grid),
      ];
      const res = dragRectangleEdge(press.outline, edgeIdx, edgeTarget);
      if (res.ok) {
        press.last = res.shape === press.outline ? undefined : res.shape;
        press.readout = res.readout;
        press.blockedReason = undefined;
      } else {
        press.blockedReason = res.reason;
      }
      return;
    }

    if (press.outline.kind === 'polygon') {
      const res = dragPolygonEdge(press.outline, press.point, press.at, rawTarget);
      if (res.ok) {
        press.last = res.shape === press.outline ? undefined : res.shape;
        press.readout = res.readout;
        press.blockedReason = undefined;
      } else {
        press.blockedReason = res.reason;
      }
      return;
    }
    return;
  }

  if (press.outline.kind === 'circle' && press.point === 1) {
    const [cx, cy] = press.outline.c;
    const rawR = Math.hypot(at[0] - cx, at[1] - cy);
    const minCircleR = Math.max(0.01, Math.min(0.5, grid));
    const snappedR = Math.max(minCircleR, snapTo(rawR, grid));
    const target: P2 = [cx + snappedR, cy];
    if (press.target?.[0] === target[0] && press.target[1] === target[1]) return;
    press.target = target;
    const next = dragCircleHandle(press.outline, 1, target);
    if (next) {
      press.last = next === press.outline ? undefined : next;
      const prec = snappedR < 1 ? 1000 : 100;
      const rRound = Math.round(snappedR * prec) / prec;
      const dRound = Math.round(snappedR * 2 * prec) / prec;
      press.readout = `R ${rRound} mm (Ø ${dRound})`;
      press.blockedReason = undefined;
    }
    return;
  }
  const from = outlineCornerPoint(press.outline, press.point);
  const target: P2 = [
    alignment?.vertical ? alignment.point[0] : from[0] + snapTo(at[0] - press.at[0], grid),
    alignment?.horizontal ? alignment.point[1] : from[1] + snapTo(at[1] - press.at[1], grid),
  ];
  if (press.target?.[0] === target[0] && press.target[1] === target[1]) return;
  press.target = target;
  if (target[0] === from[0] && target[1] === from[1]) { press.last = undefined; return; }
  const next = press.outline.kind === 'rectangle'
    ? dragRectangleCorner(press.outline, press.point, target)
    : press.outline.kind === 'circle'
      ? dragCircleHandle(press.outline, press.point, target)
      : !press.outline.closed
        ? dragOpenPolygonPoint(press.outline, press.point, target)
        : dragOutlinePoint(press.outline, press.point, target);
  if (next) {
    press.last = next === press.outline ? undefined : next;
    press.blockedReason = undefined;
  }
}
