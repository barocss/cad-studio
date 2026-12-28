import { cornersOf } from '@barocss/cad-model/sketch/entityIds';
import { segmentDistance } from '@barocss/cad-model/engine/geom2';
import { isSettled, type Polygon, type SketchPick } from '@barocss/cad-model/sketch';
import { pickSketch, type Project } from '@barocss/cad-model/sketch';
import { arcOf, sampleSegment, type P2 } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { canActivateDraftOutline } from '../app/sketchControls';
import { pickOpenPolygon } from '../sketch/deleteSketchSelection';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import { canActivateAnyDraftShape, pickCrossShapeAnchor, type CrossShapeAnchor } from './crossShapeDimension';
import type { OrbitCamera } from './camera';

type ClosedOutline = Extract<SketchShape, { kind: 'rectangle' | 'polygon' }>;
type Circle = Extract<SketchShape, { kind: 'circle' }>;
export type ParkedOutlinePoint = { kind: 'parked-outline-point'; outline: ClosedOutline; point: [number, number] };
export type ParkedShapePick = {
  kind: 'parked-shape';
  shapeIndex: number;
  shape: SketchShape;
  editDim?: string | null;
  anchor?: CrossShapeAnchor;
};
export type SketchViewportPick =
  | SketchPick
  | ParkedOutlinePoint
  | ParkedShapePick
  | { kind: 'active-circle'; outline: Circle };

const ARC_TOLERANCE_CSS = 0.25;
const ARC_MAX_SEGMENTS = 512;

/** Bound the radius of the orthographic projection for any oriented unit sketch plane. */
export function orthographicSketchScale(camera: OrbitCamera, width: number, height: number): number | undefined {
  if (!camera.ortho || width <= 0 || height <= 0) return undefined;
  const matrix = camera.projection();
  return Math.max(width * Math.abs(matrix[0]), height * Math.abs(matrix[5])) / 2;
}

/** One path for the active outline and its marks and hits. Keep the authored endpoints. */
export function projectSketchEdge(shape: Pick<Polygon, 'points' | 'bulges' | 'beziers'>, index: number,
  project: Project, orthographicScale?: number): P2[] {
  const a = shape.points[index], b = shape.points[(index + 1) % shape.points.length];
  const bez = shape.beziers?.[index] ?? null;
  const bulge = shape.bulges?.[index] ?? 0;
  const point = ([x, y]: P2): P2 => {
    const p = project(x, y);
    return [p[0], p[1]];
  };
  if (bez && !(a[0] === b[0] && a[1] === b[1])) {
    return [a, ...sampleSegment(a, b, 0, 20, bez).slice(1), b].map(point);
  }
  if (!bulge || (a[0] === b[0] && a[1] === b[1])) return [point(a), point(b)];
  if (orthographicScale === undefined || !Number.isFinite(orthographicScale) || orthographicScale <= 0) {
    return [a, ...sampleSegment(a, b, bulge, 16).slice(1), b].map(point);
  }
  const { center, radius, sweep, start } = arcOf(a, b, bulge);
  const screenRadius = radius * orthographicScale;
  if (!Number.isFinite(screenRadius) || screenRadius <= 0) {
    return [a, ...sampleSegment(a, b, bulge, 16).slice(1), b].map(point);
  }
  // Sagitta r * (1 - cos(step/2)) = 2r * sin²(step/4). The budget bounds work at extreme zoom.
  const step = Math.min(Math.PI / 2, 4 * Math.asin(Math.sqrt(Math.min(1, ARC_TOLERANCE_CSS / (2 * screenRadius)))));
  const steps = Math.min(ARC_MAX_SEGMENTS, Math.max(2, Math.ceil(Math.abs(sweep) / step)));
  const middle = Array.from({ length: steps - 1 }, (_, j) => {
    const angle = start + sweep * (j + 1) / steps;
    return point([center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]);
  });
  return [point(a), ...middle, point(b)];
}

/** Project the same ring used by the overlay. */
export function projectSketchCircle(circle: Circle, project: Project): [number, number][] {
  const { c: [x, y], r } = circle;
  return Array.from({ length: 72 }, (_, i) => {
    const [px, py] = project(x + r * Math.cos(i * Math.PI / 36), y + r * Math.sin(i * Math.PI / 36));
    return [px, py];
  });
}

function hitsCircleRim(circle: Circle, project: Project, x: number, y: number): boolean {
  if (!(circle.r > 0)) return false;
  const ring = projectSketchCircle(circle, project), at = [x, y];
  return ring.some((p, i) => segmentDistance(at, p, ring[(i + 1) % ring.length]) <= 7);
}

/** Hit-test a Slot's perimeter and distinguish straight sides (`'side'`) vs semicircular end caps (`'arc'`). */
export function hitSlotPerimeterPart(
  slot: Extract<SketchShape, { kind: 'slot' }>,
  project: Project,
  x: number,
  y: number,
  tolPx = 7,
): 'side' | 'arc' | null {
  if (!(slot.r > 0)) return null;
  const at = [x, y];
  const dx = slot.b[0] - slot.a[0];
  const dy = slot.b[1] - slot.a[1];
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-6)) {
    const ring = Array.from({ length: 48 }, (_, i) => {
      const ang = (i * Math.PI * 2) / 48;
      const [px, py] = project(slot.a[0] + slot.r * Math.cos(ang), slot.a[1] + slot.r * Math.sin(ang));
      return [px, py] as [number, number];
    });
    return ring.some((p, i) => segmentDistance(at, p, ring[(i + 1) % ring.length]) <= tolPx) ? 'arc' : null;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  // 1) Straight top and bottom perimeter edges
  for (const sign of [1, -1] as const) {
    const pa = project(slot.a[0] + sign * nx * slot.r, slot.a[1] + sign * ny * slot.r);
    const pb = project(slot.b[0] + sign * nx * slot.r, slot.b[1] + sign * ny * slot.r);
    if (segmentDistance(at, [pa[0], pa[1]], [pb[0], pb[1]]) <= tolPx) return 'side';
  }
  // 2) Both semicircular end caps around `a` and `b`
  const baseAngle = Math.atan2(uy, ux);
  const steps = 18;
  const checkArc = (center: readonly [number, number], startAng: number, endAng: number): boolean => {
    let prev = project(center[0] + slot.r * Math.cos(startAng), center[1] + slot.r * Math.sin(startAng));
    for (let i = 1; i <= steps; i++) {
      const ang = startAng + ((endAng - startAng) * i) / steps;
      const next = project(center[0] + slot.r * Math.cos(ang), center[1] + slot.r * Math.sin(ang));
      if (segmentDistance(at, [prev[0], prev[1]], [next[0], next[1]]) <= tolPx) return true;
      prev = next;
    }
    return false;
  };
  if (checkArc(slot.b, baseAngle - Math.PI / 2, baseAngle + Math.PI / 2)) return 'arc';
  if (checkArc(slot.a, baseAngle + Math.PI / 2, baseAngle + (3 * Math.PI) / 2)) return 'arc';
  return null;
}

/** Hit-test both straight perimeter edges and both semicircular end caps of a Slot in screen space. */
export function hitsSlotPerimeter(
  slot: Extract<SketchShape, { kind: 'slot' }>,
  project: Project,
  x: number,
  y: number,
  tolPx = 7,
): boolean {
  return hitSlotPerimeterPart(slot, project, x, y, tolPx) !== null;
}

/** Returns the curved edge index hit on a polygon (arc bulge or cubic Bezier), or `null` if none. */
export function hitCurvedPolygonEdgeIndex(
  poly: Polygon,
  project: Project,
  x: number,
  y: number,
  scale?: number,
  tolPx = 7,
): number | null {
  const n = poly.points.length;
  if (n < 2) return null;
  const edgeCount = poly.closed ? n : n - 1;
  const at = [x, y];
  for (let ei = 0; ei < edgeCount; ei++) {
    const hasCurve = Math.abs(poly.bulges?.[ei] ?? 0) > 1e-6 || Boolean(poly.beziers?.[ei]);
    if (!hasCurve) continue;
    const pts = projectSketchEdge(poly, ei, project, scale);
    for (let k = 0; k < pts.length - 1; k++) {
      if (segmentDistance(at, pts[k]!, pts[k + 1]!) <= tolPx) return ei;
    }
  }
  return null;
}

function hitsCurvedPolygonEdge(
  poly: Polygon,
  project: Project,
  x: number,
  y: number,
  scale?: number,
  tolPx = 7,
): boolean {
  return hitCurvedPolygonEdgeIndex(poly, project, x, y, scale, tolPx) !== null;
}

/** Prefer existing sketch picks. If they miss, check the vertices of other closed outlines. */
export function pickSketchViewport(sketch: SketchState, shape: SketchShape | null, project: Project, x: number, y: number, scale?: number): SketchViewportPick | null {
  let active: SketchPick | null = null;
  if (shape?.kind === 'polygon') {
    if (!shape.closed) {
      if ((sketch.tool === 'select' || sketch.tool === 'dimension') && shape.points.length >= 2) {
        active = pickOpenPolygon(shape, project, x, y, undefined, undefined, index => projectSketchEdge(shape, index, project, scale));
      }
    } else if (isSettled(shape)) {
      active = pickSketch(shape, project, x, y, sketch.done, undefined, undefined, index => projectSketchEdge(shape, index, project, scale));
    }
  }
  if (active) return active;
  if (sketch.tool === 'dimension' && shape?.kind === 'circle' && hitsCircleRim(shape, project, x, y)) {
    return { kind: 'active-circle', outline: shape };
  }
  // Check any non-construction shape in `sk.done` (circle rim, center, corner, straight edge)
  // so clicking settled shapes in Select / Dimension mode seamlessly activates or cross-dimensions them (#2b).
  const allShapes = getSketchShapes(sketch);
  const doneSet = new Set(sketch.done ?? []);
  const anchor = pickCrossShapeAnchor(sketch, project, x, y);
  if (anchor) {
    const targetShape = allShapes[anchor.shapeIndex];
    if (targetShape && doneSet.has(targetShape) && canActivateAnyDraftShape(targetShape)) {
      return {
        kind: 'parked-shape',
        shapeIndex: anchor.shapeIndex,
        shape: targetShape,
        anchor,
      };
    }
  }
  for (let idx = 0; idx < allShapes.length; idx++) {
    const candidate = allShapes[idx];
    if (!doneSet.has(candidate) || !canActivateAnyDraftShape(candidate)) continue;
    if (candidate.kind === 'circle' && hitsCircleRim(candidate, project, x, y)) {
      return {
        kind: 'parked-shape',
        shapeIndex: idx,
        shape: candidate,
        editDim: sketch.tool === 'dimension' ? 'diameter' : null,
      };
    }
    if (candidate.kind === 'slot' && hitsSlotPerimeter(candidate, project, x, y)) {
      return {
        kind: 'parked-shape',
        shapeIndex: idx,
        shape: candidate,
        editDim: null,
      };
    }
    if (candidate.kind === 'polygon' && !candidate.pending && hitsCurvedPolygonEdge(candidate, project, x, y, scale)) {
      return {
        kind: 'parked-shape',
        shapeIndex: idx,
        shape: candidate,
        editDim: null,
      };
    }
  }
  let best: ParkedOutlinePoint | null = null;
  let distance = 9;
  for (const outline of sketch.done ?? []) {
    if (!canActivateDraftOutline(outline)) continue;
    for (const point of cornersOf(outline) ?? []) {
      const [px, py] = project(...point);
      const gap = Math.hypot(px - x, py - y);
      if (gap <= distance) {
        distance = gap;
        best = { kind: 'parked-outline-point', outline, point };
      }
    }
  }
  return best;
}
