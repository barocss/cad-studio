import { arcOf, bulgeThrough, evaluateEquationCurveShape, textShapePreviewOutlines, type P2, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { ELLIPSE_MIN_RATIO, ellipseError, ellipseShape, normalAngle, reellipse, type EllipseDef } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError, type SplineDef } from '@barocss/cad-model/sketch/spline';
import { getSketchProjectedRefs, pruneProjectedRefsForShapes, withSketchProjectedRefs } from './associativeProjection';

/**
 * Pure 2D Sketch Direct-Manipulation Engine for Sketch Mode (Issue #103).
 *
 * Supports ALL native `SketchShape` variants (`circle`, `rectangle`, `polygon`,
 * `slot`, `bezier`, `equation-curve`, `text`) while preserving exact analytic CAD
 * geometry underneath (e.g. resizing a `Circle` updates its exact radius `r` without
 * polygonizing).
 */

export interface Bounds2D {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
}

export type TransformHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type AlignMode = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom';

export type DistributeAxis = 'horizontal' | 'vertical';

export interface RedlineDistanceGuide {
  readonly kind: 'gap-x' | 'gap-y' | 'align-x' | 'align-y';
  readonly from: P2;
  readonly to: P2;
  readonly distanceMm: number;
  readonly label: string;
}

export interface StepRepeatDelta {
  readonly kind: 'move' | 'rotate' | 'scale';
  readonly dx?: number;
  readonly dy?: number;
  readonly angleDeg?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
}

export const EPS = 1e-6;
export const MIN_DIM_MM = 0.01;
export const ROTATION_SNAP_DEG = 15;

export function round2(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

export function makeBounds(minX: number, minY: number, maxX: number, maxY: number): Bounds2D {
  const x0 = Math.min(minX, maxX);
  const x1 = Math.max(minX, maxX);
  const y0 = Math.min(minY, maxY);
  const y1 = Math.max(minY, maxY);
  return {
    minX: round2(x0),
    minY: round2(y0),
    maxX: round2(x1),
    maxY: round2(y1),
    cx: round2((x0 + x1) * 0.5),
    cy: round2((y0 + y1) * 0.5),
    width: round2(x1 - x0),
    height: round2(y1 - y0),
  };
}

export type ModelSnapTargetKind = 'end' | 'mid' | 'centre' | 'quadrant' | 'origin' | 'calculated' | 'crossing';

export interface ModelSnapTarget2D {
  readonly point: P2;
  readonly kind: ModelSnapTargetKind;
}

export interface SmartAlignmentGuide {
  readonly axis: 'x' | 'y';
  readonly value: number;
  readonly from: P2;
  readonly to: P2;
  readonly label: string;
  /** Projected 3D model anchor point when locked onto a 3D vertex/center/midpoint (#149). */
  readonly anchorPoint?: P2;
  readonly sourceKind?: ModelSnapTargetKind;
}

export interface SmartAlignmentSnapResult {
  readonly dx: number;
  readonly dy: number;
  readonly snappedBox: Bounds2D;
  readonly guides: readonly SmartAlignmentGuide[];
  /** Projected 3D model points actively locked during move/resize (#149). */
  readonly lockedPoints: readonly ModelSnapTarget2D[];
}

export interface ModelPointSnapResult {
  readonly point: P2;
  readonly snapped: boolean;
  readonly guides: readonly SmartAlignmentGuide[];
  readonly lockedPoints: readonly ModelSnapTarget2D[];
}

export const TAN_PI_8 = Math.tan(Math.PI / 8);

export const TWO_PI = Math.PI * 2;
export const CARDINAL_ANGLES: readonly number[] = Object.freeze([0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]);

/** Returns true if angle `theta` lies along the directed arc sweep from `start` by `sweep` radians. */
export function angleInArcSweep(theta: number, start: number, sweep: number): boolean {
  if (Math.abs(sweep) >= TWO_PI - 1e-9) return true;
  if (sweep >= 0) {
    const delta = ((theta - start) % TWO_PI + TWO_PI) % TWO_PI;
    return delta <= sweep + 1e-9;
  }
  const delta = ((start - theta) % TWO_PI + TWO_PI) % TWO_PI;
  return delta <= -sweep + 1e-9;
}

/** Include exact analytic endpoints + cardinal extrema of a bulged circular arc via kernel `arcOf`. */
export function includeBulgeArcBounds(
  a: readonly [number, number],
  b: readonly [number, number],
  bulge: number,
  include: (x: number, y: number) => void,
): void {
  include(a[0], a[1]);
  include(b[0], b[1]);
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) return;
  const arc = arcOf([a[0], a[1]], [b[0], b[1]], bulge);
  if (!arc) return;
  const { center: [cx, cy], radius: r, start, sweep } = arc;
  for (const theta of CARDINAL_ANGLES) {
    if (angleInArcSweep(theta, start, sweep)) {
      include(cx + r * Math.cos(theta), cy + r * Math.sin(theta));
    }
  }
}

/** Solve exact 1D cubic Bézier derivative extrema roots `t ∈ (0, 1)` for `B'(t) = 0`. */
export function cubicBezierExtremaTs(p0: number, p1: number, p2: number, p3: number): number[] {
  // B'(t) / 3 = a*t^2 + b*t + c = 0
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const ts: number[] = [];
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) {
      const t = -c / b;
      if (t > 1e-7 && t < 1 - 1e-7) ts.push(t);
    }
    return ts;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return ts;
  const sqrtD = Math.sqrt(disc);
  for (const t of [(-b - sqrtD) / (2 * a), (-b + sqrtD) / (2 * a)]) {
    if (t > 1e-7 && t < 1 - 1e-7) ts.push(t);
  }
  return ts;
}

export function hasPolygonBeziers(shape: Polygon): boolean {
  const segs = shape.beziers;
  if (!segs || segs.length === 0) return false;
  const n = shape.points.length;
  const count = shape.closed ? n : Math.max(0, n - 1);
  for (let i = 0; i < count; i++) {
    const seg = segs[i];
    if (!seg) continue;
    const a = shape.points[i];
    const b = shape.points[(i + 1) % n];
    if (
      a && b
      && seg.cp1.every(Number.isFinite)
      && seg.cp2.every(Number.isFinite)
    ) {
      // Treat as curved if either handle deviates from the chord line
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) return true;
      const d1 = Math.abs((seg.cp1[0] - a[0]) * dy - (seg.cp1[1] - a[1]) * dx) / len;
      const d2 = Math.abs((seg.cp2[0] - a[0]) * dy - (seg.cp2[1] - a[1]) * dx) / len;
      if (d1 > 1e-5 || d2 > 1e-5) return true;
    }
  }
  return false;
}

export function sampleBezierPoint(poles: readonly [number, number][], t: number): P2 {
  let pts: P2[] = poles.map(p => [p[0], p[1]]);
  while (pts.length > 1) {
    const next: P2[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      next.push([
        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
      ]);
    }
    pts = next;
  }
  return pts[0];
}

/** Include exact analytic cubic Bézier extrema `B'(t) = 0` for a segment `(a, cp1, cp2, b)`. */
export function includeCubicBezierBounds(
  a: readonly [number, number],
  cp1: readonly [number, number],
  cp2: readonly [number, number],
  b: readonly [number, number],
  include: (x: number, y: number) => void,
): void {
  const poles: [number, number][] = [
    [a[0], a[1]],
    [cp1[0], cp1[1]],
    [cp2[0], cp2[1]],
    [b[0], b[1]],
  ];
  const ts = [
    ...cubicBezierExtremaTs(a[0], cp1[0], cp2[0], b[0]),
    ...cubicBezierExtremaTs(a[1], cp1[1], cp2[1], b[1]),
  ];
  for (const t of ts) {
    const pt = sampleBezierPoint(poles, t);
    include(pt[0], pt[1]);
  }
}

/** Sample points along a cubic Bézier segment from `a` to `b` (inclusive). */
export function sampleCubicBezierPoints(
  a: readonly [number, number],
  cp1: readonly [number, number],
  cp2: readonly [number, number],
  b: readonly [number, number],
  steps = 16,
): P2[] {
  const poles: [number, number][] = [
    [a[0], a[1]],
    [cp1[0], cp1[1]],
    [cp2[0], cp2[1]],
    [b[0], b[1]],
  ];
  const out: P2[] = [];
  for (let s = 0; s <= steps; s++) {
    out.push(sampleBezierPoint(poles, s / steps));
  }
  return out;
}

/** Sample points along a bulged circular arc segment from `a` to `b` (inclusive) using kernel `arcOf`. */
export function sampleBulgeArcPoints(a: readonly [number, number], b: readonly [number, number], bulge: number, steps = 24): P2[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) {
    return [[a[0], a[1]], [b[0], b[1]]];
  }
  const arc = arcOf([a[0], a[1]], [b[0], b[1]], bulge);
  if (!arc) return [[a[0], a[1]], [b[0], b[1]]];
  const { center: [cx, cy], radius, start, sweep } = arc;
  const out: P2[] = [];
  for (let i = 0; i <= steps; i++) {
    const ang = start + (sweep * i) / steps;
    out.push([cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius]);
  }
  return out;
}

/**
 * Promote an exact analytic `Circle` into a mathematically exact 4-arc closed `Polygon`
 * (cardinal vertices E, N, W, S with `bulge = tan(π/8)`) when a user deforms a cardinal
 * vertex in Path Edit Mode (#108).
 */
export function promoteCircleToFourArcPolygon(
  circle: Extract<SketchShape, { kind: 'circle' }>,
  deformedCardinalIndex?: 0 | 1 | 2 | 3,
  nextPoint?: P2,
): Extract<SketchShape, { kind: 'polygon' }> {
  const [cx, cy] = circle.c;
  const r = circle.r;
  const pts: [number, number][] = [
    [round2(cx + r), round2(cy)],
    [round2(cx), round2(cy + r)],
    [round2(cx - r), round2(cy)],
    [round2(cx), round2(cy - r)],
  ];
  if (deformedCardinalIndex !== undefined && nextPoint) {
    pts[deformedCardinalIndex] = [round2(nextPoint[0]), round2(nextPoint[1])];
  }
  return {
    kind: 'polygon',
    points: pts,
    bulges: [TAN_PI_8, TAN_PI_8, TAN_PI_8, TAN_PI_8],
    closed: true,
    pending: false,
    ...(circle.construction ? { construction: true } : {}),
  };
}

/**
 * Promote a parametric `Slot` into its exact 4-vertex closed CCW `Polygon`
 * (2 straight sides + 2 outward semicircular ends with `bulges: [0, 1, 0, 1]`)
 * when entering Path Edit Mode (#127).
 */
export function slotToEditablePolygon(
  slot: Extract<SketchShape, { kind: 'slot' }>,
): Extract<SketchShape, { kind: 'polygon' }> {
  const dx = slot.b[0] - slot.a[0];
  const dy = slot.b[1] - slot.a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const r = slot.r;
  return {
    kind: 'polygon',
    points: [
      [round2(slot.a[0] - nx * r), round2(slot.a[1] - ny * r)],
      [round2(slot.b[0] - nx * r), round2(slot.b[1] - ny * r)],
      [round2(slot.b[0] + nx * r), round2(slot.b[1] + ny * r)],
      [round2(slot.a[0] + nx * r), round2(slot.a[1] + ny * r)],
    ],
    bulges: [0, 1, 0, 1],
    closed: true,
    pending: false,
    ...(slot.construction ? { construction: true } : {}),
  };
}

/**
 * Validates that a user-entered sketch dimension (length, width, height, radius, diameter)
 * is a finite strictly positive number (`> 0`). Used across sketch dimension transforms
 * and UI editors so `0` or negative entries are rejected rather than silently clamped (#627).
 */
export function validatePositiveSketchDimension(
  value: number,
): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly code: 'NON_POSITIVE_DIMENSION' } {
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, code: 'NON_POSITIVE_DIMENSION' };
  }
  return { ok: true, value };
}

/** Update a parametric `Slot`'s center-to-center length symmetrically along its axis (#127, #627). */
export function applySlotLengthDimension(
  slot: Extract<SketchShape, { kind: 'slot' }>,
  nextLengthMm: number,
): Extract<SketchShape, { kind: 'slot' }> {
  if (!validatePositiveSketchDimension(nextLengthMm).ok) {
    return slot;
  }
  const targetLen = Math.max(MIN_DIM_MM, nextLengthMm);
  const dx = slot.b[0] - slot.a[0];
  const dy = slot.b[1] - slot.a[1];
  const curLen = Math.hypot(dx, dy);
  const ux = curLen > EPS ? dx / curLen : 1;
  const uy = curLen > EPS ? dy / curLen : 0;
  const mx = (slot.a[0] + slot.b[0]) * 0.5;
  const my = (slot.a[1] + slot.b[1]) * 0.5;
  const half = targetLen * 0.5;
  return {
    ...slot,
    a: [round2(mx - ux * half), round2(my - uy * half)],
    b: [round2(mx + ux * half), round2(my + uy * half)],
    expressions: undefined,
  };
}

/** Update a parametric `Slot`'s endcap radius `r` (#127, #627). */
export function applySlotRadiusDimension(
  slot: Extract<SketchShape, { kind: 'slot' }>,
  nextRadiusMm: number,
): Extract<SketchShape, { kind: 'slot' }> {
  if (!validatePositiveSketchDimension(nextRadiusMm).ok) {
    return slot;
  }
  return {
    ...slot,
    r: Math.max(MIN_DIM_MM, round2(nextRadiusMm)),
    expressions: undefined,
  };
}

/** Update a parametric `Circle`'s diameter (`r = diameter / 2`, #127, #627). */
export function applyCircleDiameterDimension(
  circle: Extract<SketchShape, { kind: 'circle' }>,
  nextDiameterMm: number,
): Extract<SketchShape, { kind: 'circle' }> {
  if (!validatePositiveSketchDimension(nextDiameterMm).ok) {
    return circle;
  }
  return {
    ...circle,
    r: Math.max(MIN_DIM_MM, round2(nextDiameterMm * 0.5)),
    expressions: undefined,
  };
}

/**
 * Canonical ordered list of all shapes in a `SketchState`, matching `draftShapeOrder`
 * so `activeOutlineIndex` stays 1:1 with both `TRANSFORM` and lower `SKETCH` Inspector (#108).
 */
export function getSketchShapes(sketch: SketchState): readonly SketchShape[] {
  const list: SketchShape[] = [...(sketch.done ?? [])];
  if (sketch.shape) {
    const insertAt = sketch.activeOutlineIndex !== undefined
      ? Math.max(0, Math.min(list.length, sketch.activeOutlineIndex))
      : list.length;
    list.splice(insertAt, 0, sketch.shape);
  }
  return list;
}

/** Returns true when a 2D sketch shape has zero/degenerate or non-finite extent and must not be committed as geometry (#1145, #1617). */
export function isDegenerateSketchShape(shape: SketchShape | null | undefined): boolean {
  if (!shape) return true;
  if (shape.kind === 'rectangle') {
    if (!Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) || !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1])) return true;
    return Math.abs(shape.b[0] - shape.a[0]) < 1e-4 || Math.abs(shape.b[1] - shape.a[1]) < 1e-4;
  }
  if (shape.kind === 'circle') {
    if (!Number.isFinite(shape.c[0]) || !Number.isFinite(shape.c[1]) || !Number.isFinite(shape.r)) return true;
    return !(shape.r >= 1e-4);
  }
  if (shape.kind === 'slot') {
    if (!Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) || !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1]) || !Number.isFinite(shape.r)) return true;
    return Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]) < 1e-4 && !(shape.r >= 1e-4);
  }
  if (shape.kind === 'polygon') {
    if (shape.points.length < 2) return true;
    for (const p of shape.points) {
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return true;
    }
    let maxSpan = 0;
    const p0 = shape.points[0]!;
    for (let i = 1; i < shape.points.length; i++) {
      const d = Math.hypot(shape.points[i]![0] - p0[0], shape.points[i]![1] - p0[1]);
      if (d > maxSpan) maxSpan = d;
    }
    const hasBulge = Boolean(shape.bulges?.some(b => Number.isFinite(b) && Math.abs(b) > 1e-4));
    return maxSpan < 1e-4 && !hasBulge && !hasPolygonBeziers(shape);
  }
  return false;
}

export type PersistedGeometricConstraintKind = 'parallel' | 'perpendicular' | 'equal' | 'coincident' | 'midpoint' | 'symmetric' | 'tangent';

export interface PersistedGeometricConstraint {
  readonly id: string;
  readonly kind: PersistedGeometricConstraintKind;
  readonly shapeIndices: readonly number[];
}

type SketchStateWithGeoConstraints = SketchState & {
  readonly geometricConstraints?: readonly PersistedGeometricConstraint[];
};

/** Read persisted cross-shape geometric constraints from `SketchState` (#629). */
export function getSketchGeometricConstraints(
  sketch: SketchState | null | undefined,
): readonly PersistedGeometricConstraint[] {
  if (!sketch) return [];
  const raw = (sketch as SketchStateWithGeoConstraints).geometricConstraints;
  return Array.isArray(raw) ? raw : [];
}

/** Write persisted cross-shape geometric constraints onto `SketchState` (#629). */
export function withSketchGeometricConstraints(
  sketch: SketchState,
  constraints: readonly PersistedGeometricConstraint[],
): SketchState {
  const next = { ...sketch } as SketchState & { geometricConstraints?: readonly PersistedGeometricConstraint[] };
  if (constraints.length > 0) {
    next.geometricConstraints = Object.freeze([...constraints]);
  } else {
    delete next.geometricConstraints;
  }
  return next;
}

/** Add a deduplicated cross-shape geometric constraint onto `SketchState` (#629). */
export function addSketchGeometricConstraint(
  sketch: SketchState,
  kind: PersistedGeometricConstraintKind,
  shapeIndices: readonly number[],
): SketchState {
  const normalized = [...new Set(shapeIndices.filter(i => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b);
  if (normalized.length < 2) return sketch;
  const id = `geo:${kind}:${normalized.join(':')}`;
  const existing = getSketchGeometricConstraints(sketch);
  if (existing.some(c => c.id === id)) return sketch;
  return withSketchGeometricConstraints(sketch, [
    ...existing,
    Object.freeze({ id, kind, shapeIndices: Object.freeze(normalized) }),
  ]);
}

export function pruneGeometricConstraintsForShapeCount(
  constraints: readonly PersistedGeometricConstraint[],
  shapeCount: number,
): readonly PersistedGeometricConstraint[] {
  return constraints.filter(c => c.shapeIndices.length >= 2 && c.shapeIndices.every(i => i >= 0 && i < shapeCount));
}

/** Write an updated ordered shape array cleanly back onto `SketchState`. */
export function applyShapesToSketch(
  sketch: SketchState,
  shapes: readonly SketchShape[],
  activeIndex?: number,
  opts?: { readonly preserveRegions?: boolean; readonly keepAllInDone?: boolean },
): SketchState {
  const regionPatch = opts?.preserveRegions ? {} : { selectedRegionIds: undefined };
  const validShapes = shapes.filter(s => !isDegenerateSketchShape(s));
  const existingRefs = getSketchProjectedRefs(sketch);
  const existingGeo = getSketchGeometricConstraints(sketch);
  const syncRefs = (next: SketchState): SketchState => {
    let out = existingRefs.length > 0
      ? withSketchProjectedRefs(next, pruneProjectedRefsForShapes(existingRefs, validShapes))
      : next;
    if (existingGeo.length > 0) {
      out = withSketchGeometricConstraints(out, pruneGeometricConstraintsForShapeCount(existingGeo, validShapes.length));
    }
    return out;
  };
  if (validShapes.length === 0) {
    return syncRefs({ ...sketch, ...regionPatch, shape: null, done: [], activeOutlineIndex: undefined, picked: [], editDim: null });
  }
  // #1145: When a creation tool (`rectangle`, `circle`, `polygon`, `arc`, `slot`, etc.) is active, or when
  // explicitly deleting a row, NEVER promote an unrelated finished shape from `done` into `sketch.shape`,
  // otherwise an active `drafting` pointer session can overwrite the existing shape's corner!
  if (opts?.keepAllInDone || (activeIndex === undefined && sketch.tool !== 'select')) {
    return syncRefs({
      ...sketch,
      ...regionPatch,
      done: [...validShapes],
      shape: null,
      activeOutlineIndex: undefined,
      picked: [],
      editDim: null,
    });
  }
  const idx = activeIndex !== undefined
    ? Math.max(0, Math.min(validShapes.length - 1, activeIndex))
    : sketch.activeOutlineIndex !== undefined
      ? Math.max(0, Math.min(validShapes.length - 1, sketch.activeOutlineIndex))
      : validShapes.length - 1;
  const done = validShapes.filter((_, i) => i !== idx);
  return syncRefs({
    ...sketch,
    ...regionPatch,
    done,
    shape: validShapes[idx],
    activeOutlineIndex: idx === validShapes.length - 1 ? undefined : idx,
    picked: [],
    editDim: null,
  });
}

/**
 * Sync the lower `SKETCH` Inspector (`sketch.shape`) with the currently selected `TRANSFORM` shape
 * without changing shape order or invalidating draft history partition matching (#108).
 */
export function activateSelectedShapeInSketch(sketch: SketchState, index: number): SketchState {
  const shapes = getSketchShapes(sketch);
  if (index < 0 || index >= shapes.length) return sketch;
  if (sketch.shape === shapes[index]) return sketch;
  return applyShapesToSketch(sketch, shapes, index, { preserveRegions: true });
}

/** Compute the exact 2D axis-aligned bounding box of any `SketchShape`. */
