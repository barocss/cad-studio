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

const EPS = 1e-6;
const MIN_DIM_MM = 0.01;
const ROTATION_SNAP_DEG = 15;

function round2(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

function makeBounds(minX: number, minY: number, maxX: number, maxY: number): Bounds2D {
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

const TAN_PI_8 = Math.tan(Math.PI / 8);

const TWO_PI = Math.PI * 2;
const CARDINAL_ANGLES: readonly number[] = Object.freeze([0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]);

/** Returns true if angle `theta` lies along the directed arc sweep from `start` by `sweep` radians. */
function angleInArcSweep(theta: number, start: number, sweep: number): boolean {
  if (Math.abs(sweep) >= TWO_PI - 1e-9) return true;
  if (sweep >= 0) {
    const delta = ((theta - start) % TWO_PI + TWO_PI) % TWO_PI;
    return delta <= sweep + 1e-9;
  }
  const delta = ((start - theta) % TWO_PI + TWO_PI) % TWO_PI;
  return delta <= -sweep + 1e-9;
}

/** Include exact analytic endpoints + cardinal extrema of a bulged circular arc via kernel `arcOf`. */
function includeBulgeArcBounds(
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
function cubicBezierExtremaTs(p0: number, p1: number, p2: number, p3: number): number[] {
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

/** Returns true when a 2D sketch shape has zero/degenerate extent and must not be committed as geometry (#1145). */
export function isDegenerateSketchShape(shape: SketchShape | null | undefined): boolean {
  if (!shape) return true;
  if (shape.kind === 'rectangle') {
    return Math.abs(shape.b[0] - shape.a[0]) < 1e-4 || Math.abs(shape.b[1] - shape.a[1]) < 1e-4;
  }
  if (shape.kind === 'circle') {
    return !(shape.r >= 1e-4);
  }
  if (shape.kind === 'slot') {
    return Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]) < 1e-4 && !(shape.r >= 1e-4);
  }
  if (shape.kind === 'polygon') {
    if (shape.points.length < 2) return true;
    let maxSpan = 0;
    const p0 = shape.points[0]!;
    for (let i = 1; i < shape.points.length; i++) {
      const d = Math.hypot(shape.points[i]![0] - p0[0], shape.points[i]![1] - p0[1]);
      if (d > maxSpan) maxSpan = d;
    }
    const hasBulge = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
    return maxSpan < 1e-4 && !hasBulge;
  }
  return false;
}

export type PersistedGeometricConstraintKind = 'parallel' | 'perpendicular' | 'equal' | 'coincident';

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

function pruneGeometricConstraintsForShapeCount(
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
export function computeShapeBounds(shape: SketchShape): Bounds2D | null {
  switch (shape.kind) {
    case 'circle':
      return makeBounds(
        shape.c[0] - shape.r,
        shape.c[1] - shape.r,
        shape.c[0] + shape.r,
        shape.c[1] + shape.r,
      );
    case 'rectangle':
      return makeBounds(shape.a[0], shape.a[1], shape.b[0], shape.b[1]);
    case 'slot': {
      const minX = Math.min(shape.a[0], shape.b[0]) - shape.r;
      const maxX = Math.max(shape.a[0], shape.b[0]) + shape.r;
      const minY = Math.min(shape.a[1], shape.b[1]) - shape.r;
      const maxY = Math.max(shape.a[1], shape.b[1]) + shape.r;
      return makeBounds(minX, minY, maxX, maxY);
    }
    case 'polygon': {
      if (shape.points.length === 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const include = (x: number, y: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      };
      for (const [x, y] of shape.points) include(x, y);
      // Exact analytic circular arc cardinal extrema via kernel `arcOf` (100% tangent-flush fit — #341)
      if (shape.bulges) {
        const n = shape.points.length;
        const count = shape.closed ? n : n - 1;
        for (let i = 0; i < count; i++) {
          const b = shape.bulges[i] ?? 0;
          if (Math.abs(b) < 1e-5) continue;
          includeBulgeArcBounds(shape.points[i], shape.points[(i + 1) % n], b, include);
        }
      }
      if (shape.circles) {
        for (const hole of shape.circles) {
          include(hole.c[0] - hole.r, hole.c[1] - hole.r);
          include(hole.c[0] + hole.r, hole.c[1] + hole.r);
        }
      }
      return Number.isFinite(minX) ? makeBounds(minX, minY, maxX, maxY) : null;
    }
    case 'bezier': {
      if (shape.poles.length === 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const include = (x: number, y: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      };
      const poles = shape.poles;
      if (poles.length === 4) {
        // Exact cubic Bézier tight curve extrema via B'(t) = 0 (strictly tighter than control-point hull — #341)
        const [p0, p1, p2, p3] = poles;
        include(p0[0], p0[1]);
        include(p3[0], p3[1]);
        const ts = [
          ...cubicBezierExtremaTs(p0[0], p1[0], p2[0], p3[0]),
          ...cubicBezierExtremaTs(p0[1], p1[1], p2[1], p3[1]),
        ];
        for (const t of ts) {
          const pt = sampleBezierPoint(poles, t);
          include(pt[0], pt[1]);
        }
      } else if (poles.length === 3) {
        // Exact quadratic Bézier tight curve extrema via B'(t) = 0
        const [p0, p1, p2] = poles;
        include(p0[0], p0[1]);
        include(p2[0], p2[1]);
        for (const axis of [0, 1] as const) {
          const denom = p0[axis] - 2 * p1[axis] + p2[axis];
          if (Math.abs(denom) > 1e-9) {
            const t = (p0[axis] - p1[axis]) / denom;
            if (t > 1e-7 && t < 1 - 1e-7) {
              const pt = sampleBezierPoint(poles, t);
              include(pt[0], pt[1]);
            }
          }
        }
      } else {
        for (let s = 0; s <= 32; s++) {
          const pt = sampleBezierPoint(poles, s / 32);
          include(pt[0], pt[1]);
        }
      }
      return Number.isFinite(minX) ? makeBounds(minX, minY, maxX, maxY) : null;
    }
    case 'text': {
      const preview = textShapePreviewOutlines(shape);
      if (
        preview?.bounds &&
        [preview.bounds.min[0], preview.bounds.min[1], preview.bounds.max[0], preview.bounds.max[1]].every(Number.isFinite)
      ) {
        return makeBounds(preview.bounds.min[0], preview.bounds.min[1], preview.bounds.max[0], preview.bounds.max[1]);
      }
      const estW = Math.max(shape.size, shape.text.length * shape.size * 0.62);
      const estH = Math.max(2, shape.size);
      const rad = ((shape.angle ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const corners: readonly P2[] = [
        [0, 0],
        [estW, 0],
        [estW, estH],
        [0, estH],
      ];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [lx, ly] of corners) {
        const wx = shape.at[0] + lx * cos - ly * sin;
        const wy = shape.at[1] + lx * sin + ly * cos;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
      }
      return makeBounds(minX, minY, maxX, maxY);
    }
    case 'equation-curve': {
      const evaluated = evaluateEquationCurveShape(shape, {});
      if (evaluated.ok && evaluated.result.bounds) {
        const { min, max } = evaluated.result.bounds;
        if ([min[0], min[1], max[0], max[1]].every(Number.isFinite)) {
          return makeBounds(min[0], min[1], max[0], max[1]);
        }
      }
      const x0 = shape.xMin ?? -20;
      const x1 = shape.xMax ?? 20;
      return makeBounds(x0, -20, x1, 20);
    }
    default:
      return null;
  }
}

/** Union bounding box across all valid selected shape indices. */
export function computeSelectionBounds(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): Bounds2D | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const b = computeShapeBounds(sh);
    if (!b) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return Number.isFinite(minX) ? makeBounds(minX, minY, maxX, maxY) : null;
}

function distToSegment(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

function pointInPolygon(p: P2, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function sampleBezierPoint(poles: readonly [number, number][], t: number): P2 {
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

function testSingleShapeHit(sh: SketchShape, point: P2, tolMm: number): boolean {
  switch (sh.kind) {
    case 'circle': {
      const d = Math.hypot(point[0] - sh.c[0], point[1] - sh.c[1]);
      return d <= sh.r + tolMm;
    }
    case 'rectangle': {
      const b = computeShapeBounds(sh);
      return Boolean(
        b &&
          point[0] >= b.minX - tolMm &&
          point[0] <= b.maxX + tolMm &&
          point[1] >= b.minY - tolMm &&
          point[1] <= b.maxY + tolMm,
      );
    }
    case 'slot': {
      return distToSegment(point, sh.a, sh.b) <= sh.r + tolMm;
    }
    case 'polygon': {
      const n = sh.points.length;
      if (n === 0) return false;
      const segCount = sh.closed ? n : n - 1;
      const hasBulges = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4));
      const sampledRing: P2[] | null = sh.closed && hasBulges ? [] : null;
      for (let k = 0; k < segCount; k++) {
        const a = sh.points[k];
        const b = sh.points[(k + 1) % n];
        const bulge = sh.bulges?.[k] ?? 0;
        if (Math.abs(bulge) > 1e-4) {
          const arcPts = sampleBulgeArcPoints(a, b, bulge, 24);
          for (let s = 0; s < arcPts.length - 1; s++) {
            if (distToSegment(point, arcPts[s], arcPts[s + 1]) <= tolMm) return true;
            if (sampledRing) sampledRing.push(arcPts[s]);
          }
        } else {
          if (distToSegment(point, a, b) <= tolMm) return true;
          if (sampledRing) sampledRing.push(a);
        }
      }
      if (sh.closed) {
        if (sampledRing && sampledRing.length >= 3 && pointInPolygon(point, sampledRing)) return true;
        if (!sampledRing && n >= 3 && pointInPolygon(point, sh.points)) return true;
      }
      return false;
    }
    case 'bezier': {
      if (sh.poles.length < 2) return false;
      const steps = 20;
      let prev = sampleBezierPoint(sh.poles, 0);
      for (let s = 1; s <= steps; s++) {
        const cur = sampleBezierPoint(sh.poles, s / steps);
        if (distToSegment(point, prev, cur) <= tolMm) return true;
        prev = cur;
      }
      return false;
    }
    case 'text':
    case 'equation-curve': {
      const b = computeShapeBounds(sh);
      return Boolean(
        b &&
          point[0] >= b.minX - tolMm &&
          point[0] <= b.maxX + tolMm &&
          point[1] >= b.minY - tolMm &&
          point[1] <= b.maxY + tolMm,
      );
    }
    default:
      return false;
  }
}

/**
 * Hit-test any sketch shape by fill OR stroke (including curved bulge Arcs — #108).
 * When `preferredIndices` is provided, already-selected shapes are checked first so dragging
 * anywhere inside a selected Circle/shape never switches away or deselects.
 */
function testSingleShapeBoundaryHit(sh: SketchShape, point: P2, tolMm: number): boolean {
  switch (sh.kind) {
    case 'rectangle': {
      const x0 = Math.min(sh.a[0], sh.b[0]);
      const x1 = Math.max(sh.a[0], sh.b[0]);
      const y0 = Math.min(sh.a[1], sh.b[1]);
      const y1 = Math.max(sh.a[1], sh.b[1]);
      const c: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      for (let i = 0; i < 4; i++) {
        if (distToSegment(point, c[i]!, c[(i + 1) % 4]!) <= tolMm) return true;
      }
      return false;
    }
    case 'circle': {
      return Math.abs(Math.hypot(point[0] - sh.c[0], point[1] - sh.c[1]) - sh.r) <= tolMm;
    }
    case 'slot': {
      // Exact capsule boundary hit: both straight perimeter edges AND both semicircular end caps (#2D-4)
      return Math.abs(distToSegment(point, sh.a, sh.b) - sh.r) <= tolMm;
    }
    case 'polygon': {
      const n = sh.points.length;
      if (n === 0) return false;
      const segCount = sh.closed ? n : n - 1;
      for (let k = 0; k < segCount; k++) {
        const a = sh.points[k]!;
        const b = sh.points[(k + 1) % n]!;
        const bulge = sh.bulges?.[k] ?? 0;
        if (Math.abs(bulge) > 1e-4) {
          const arcPts = sampleBulgeArcPoints(a, b, bulge, 24);
          for (let s = 0; s < arcPts.length - 1; s++) {
            if (distToSegment(point, arcPts[s]!, arcPts[s + 1]!) <= tolMm) return true;
          }
        } else if (distToSegment(point, a, b) <= tolMm) {
          return true;
        }
      }
      return false;
    }
    default:
      return false;
  }
}

export function hitTestSketchShape(
  shapes: readonly SketchShape[],
  point: P2,
  tolMm = 3.0,
  preferredIndices?: readonly number[],
): number | null {
  if (preferredIndices && preferredIndices.length > 0) {
    for (let k = preferredIndices.length - 1; k >= 0; k--) {
      const idx = preferredIndices[k];
      const sh = shapes[idx];
      if (sh && testSingleShapeBoundaryHit(sh, point, tolMm)) return idx;
    }
  }
  // 1) Prefer exact perimeter/stroke hits (so clicking a Slot's straight edge or arc stroke wins over an overlapping shape's interior fill)
  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    if (sh && testSingleShapeBoundaryHit(sh, point, tolMm)) return i;
  }
  // 2) Then check preferredIndices interior fill
  if (preferredIndices && preferredIndices.length > 0) {
    for (let k = preferredIndices.length - 1; k >= 0; k--) {
      const idx = preferredIndices[k];
      const sh = shapes[idx];
      if (sh && testSingleShapeHit(sh, point, tolMm)) return idx;
    }
  }
  // 3) Finally check top-most to bottom-most interior fill
  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    if (sh && testSingleShapeHit(sh, point, tolMm)) return i;
  }
  return null;
}

/** Marquee box selection: selects every shape whose bounding box intersects `[a, b]`. */
export function selectShapesInMarquee(
  shapes: readonly SketchShape[],
  a: P2,
  b: P2,
): number[] {
  const m = makeBounds(a[0], a[1], b[0], b[1]);
  const out: number[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const sb = computeShapeBounds(shapes[i]);
    if (!sb) continue;
    const intersects =
      sb.maxX >= m.minX &&
      sb.minX <= m.maxX &&
      sb.maxY >= m.minY &&
      sb.minY <= m.maxY;
    if (intersects) out.push(i);
  }
  return out;
}

function rebuildAnalyticEllipse(shape: Polygon, nextDef: EllipseDef): Polygon {
  const maxR = Math.max(0.25, nextDef.rx, nextDef.ry);
  const minAllowed = Math.max(0.25, maxR * (ELLIPSE_MIN_RATIO + 0.005));
  const clampedDef: EllipseDef = {
    center: [round2(nextDef.center[0]), round2(nextDef.center[1])],
    rx: round2(Math.max(minAllowed, nextDef.rx)),
    ry: round2(Math.max(minAllowed, nextDef.ry)),
    angle: normalAngle(nextDef.angle),
  };
  if (ellipseError(clampedDef) === null) {
    const rebuilt = reellipse(shape, clampedDef);
    return {
      ...rebuilt,
      ...(shape.fromEllipse ? { fromEllipse: true } : {}),
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  return { ...shape, ellipse: clampedDef };
}

function scaleAnalyticEllipse(shape: Polygon, def: EllipseDef, sx: number, sy: number, nextCenter: [number, number]): Polygon {
  const theta = (def.angle * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  // Conjugate semi-diameter vectors under diag(sx, sy) * R(theta) * diag(rx, ry)
  const ux = sx * def.rx * cosT;
  const uy = sy * def.rx * sinT;
  const vx = -sx * def.ry * sinT;
  const vy = sy * def.ry * cosT;
  if (Math.abs(sinT) < 1e-7 || Math.abs(cosT) < 1e-7) {
    // Axis-aligned fast path preserving current major/minor orientation angle
    const rxAlongX = Math.abs(cosT) >= Math.abs(sinT);
    const rawRx = rxAlongX ? def.rx * sx : def.rx * sy;
    const rawRy = rxAlongX ? def.ry * sy : def.ry * sx;
    return rebuildAnalyticEllipse(shape, {
      center: nextCenter,
      rx: rawRx,
      ry: rawRy,
      angle: def.angle,
    });
  }
  // Exact 2x2 SVD of J * J^T = [[A, B], [B, D]] for rotated non-uniformly scaled ellipses
  const A = ux * ux + vx * vx;
  const D = uy * uy + vy * vy;
  const B = ux * uy + vx * vy;
  const halfTr = 0.5 * (A + D);
  const halfDiff = 0.5 * (A - D);
  const disc = Math.hypot(halfDiff, B);
  const lambda1 = Math.max(0.0625, halfTr + disc);
  const lambda2 = Math.max(0.0625, halfTr - disc);
  const thetaMaxDeg = ((0.5 * Math.atan2(2 * B, A - D)) * 180) / Math.PI;
  return rebuildAnalyticEllipse(shape, {
    center: nextCenter,
    rx: Math.sqrt(lambda1),
    ry: Math.sqrt(lambda2),
    angle: thetaMaxDeg,
  });
}

function rebuildAnalyticSpline(
  shape: Polygon,
  nextFit: [number, number][],
  mapHandleDeg?: (deg: number) => number,
): Polygon {
  if (!shape.spline || nextFit.length < 2) return shape;
  const nextHandles = shape.spline.handles
    ? shape.spline.handles.map(h => (h === null ? null : normalAngle(mapHandleDeg ? mapHandleDeg(h) : h)))
    : undefined;
  const nextDef: SplineDef = {
    fit: nextFit,
    closed: shape.spline.closed,
    ...(nextHandles ? { handles: nextHandles } : {}),
  };
  if (splineEditError(nextDef) === null) {
    const rebuilt = respline(shape, nextDef);
    return {
      ...rebuilt,
      ...(shape.fromSpline ? { fromSpline: true } : {}),
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  return { ...shape, points: nextFit, spline: nextDef };
}

function scalePolygonBulgesAffinely(
  shape: Polygon,
  mappedPoints: readonly [number, number][],
  sx: number,
  sy: number,
  mapPtExact: (p: readonly [number, number]) => [number, number],
): number[] | undefined {
  if (!shape.bulges) return undefined;
  if (Math.abs(sx - sy) <= 1e-4) return [...shape.bulges];
  const n = shape.points.length;
  const edgeCount = shape.closed ? n : Math.max(0, n - 1);
  return shape.bulges.map((b, i) => {
    if (i >= edgeCount || Math.abs(b) <= 1e-5) return 0;
    const a = shape.points[i];
    const q = shape.points[(i + 1) % n];
    const aNext = mappedPoints[i];
    const qNext = mappedPoints[(i + 1) % n];
    if (!a || !q || !aNext || !qNext || Math.hypot(qNext[0] - aNext[0], qNext[1] - aNext[1]) < 1e-4) {
      return b;
    }
    try {
      const arc = arcOf(a, q, b);
      const midAng = arc.start + arc.sweep * 0.5;
      const midOrig: [number, number] = [
        arc.center[0] + arc.radius * Math.cos(midAng),
        arc.center[1] + arc.radius * Math.sin(midAng),
      ];
      const midNext = mapPtExact(midOrig);
      const fitted = bulgeThrough(aNext, qNext, midNext);
      return Number.isFinite(fitted) ? fitted : b;
    } catch {
      return b;
    }
  });
}

/** Translate any `SketchShape` cleanly by `(dx, dy)` in mm. */
export function translateShape(shape: SketchShape, dx: number, dy: number): SketchShape {
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) return shape;
  const move = (p: readonly [number, number]): [number, number] => [round2(p[0] + dx), round2(p[1] + dy)];
  switch (shape.kind) {
    case 'circle':
      return { ...shape, c: move(shape.c) };
    case 'rectangle':
      return { ...shape, a: move(shape.a), b: move(shape.b) };
    case 'slot':
      return { ...shape, a: move(shape.a), b: move(shape.b) };
    case 'polygon': {
      if (shape.ellipse) {
        const rebuilt = rebuildAnalyticEllipse(shape, {
          ...shape.ellipse,
          center: move(shape.ellipse.center),
        });
        return shape.circles
          ? { ...rebuilt, circles: shape.circles.map(c => ({ ...c, c: move(c.c) })) }
          : rebuilt;
      }
      if (shape.spline) {
        const rebuilt = rebuildAnalyticSpline(shape, shape.spline.fit.map(move));
        return shape.circles
          ? { ...rebuilt, circles: shape.circles.map(c => ({ ...c, c: move(c.c) })) }
          : rebuilt;
      }
      return {
        ...shape,
        points: shape.points.map(move),
        ...(shape.beziers
          ? {
              beziers: shape.beziers.map(seg =>
                seg ? { cp1: move(seg.cp1), cp2: move(seg.cp2) } : null,
              ),
            }
          : {}),
        ...(shape.circles ? { circles: shape.circles.map(c => ({ ...c, c: move(c.c) })) } : {}),
      };
    }
    case 'bezier':
      return { ...shape, poles: shape.poles.map(move) };
    case 'text':
      return { ...shape, at: move(shape.at) };
    default:
      return shape;
  }
}

export function translateSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  dx: number,
  dy: number,
): SketchShape[] {
  const selSet = new Set(selectedIndices);
  return shapes.map((sh, i) => (selSet.has(i) ? translateShape(sh, dx, dy) : sh));
}

/**
 * Compute the new bounding box during an 8-handle 2D resize drag,
 * supporting `Shift` (aspect-ratio lock) and `Alt` (symmetric scale from center).
 */
export function computeScaledBox(
  baseBox: Bounds2D,
  handle: TransformHandleId,
  cursor: P2,
  opts: { readonly lockAspect?: boolean; readonly fromCenter?: boolean } = {},
): Bounds2D {
  const affectsW = handle.includes('w');
  const affectsE = handle.includes('e');
  const affectsN = handle.includes('n');
  const affectsS = handle.includes('s');

  let minX = baseBox.minX;
  let maxX = baseBox.maxX;
  let minY = baseBox.minY;
  let maxY = baseBox.maxY;

  if (opts.fromCenter) {
    if (affectsW || affectsE) {
      const halfW = Math.max(MIN_DIM_MM * 0.5, Math.abs(cursor[0] - baseBox.cx));
      minX = baseBox.cx - halfW;
      maxX = baseBox.cx + halfW;
    }
    if (affectsN || affectsS) {
      const halfH = Math.max(MIN_DIM_MM * 0.5, Math.abs(cursor[1] - baseBox.cy));
      minY = baseBox.cy - halfH;
      maxY = baseBox.cy + halfH;
    }
  } else {
    if (affectsW) minX = Math.min(cursor[0], baseBox.maxX - MIN_DIM_MM);
    if (affectsE) maxX = Math.max(cursor[0], baseBox.minX + MIN_DIM_MM);
    if (affectsS) minY = Math.min(cursor[1], baseBox.maxY - MIN_DIM_MM);
    if (affectsN) maxY = Math.max(cursor[1], baseBox.minY + MIN_DIM_MM);
  }

  const isCorner = (affectsW || affectsE) && (affectsN || affectsS);
  if (opts.lockAspect && isCorner && baseBox.width > EPS && baseBox.height > EPS) {
    const aspect = baseBox.width / baseBox.height;
    let nextW = Math.max(MIN_DIM_MM, maxX - minX);
    let nextH = Math.max(MIN_DIM_MM, maxY - minY);
    if (nextW / nextH > aspect) {
      nextH = Math.max(MIN_DIM_MM, nextW / aspect);
    } else {
      nextW = Math.max(MIN_DIM_MM, nextH * aspect);
    }
    if (opts.fromCenter) {
      minX = baseBox.cx - nextW * 0.5;
      maxX = baseBox.cx + nextW * 0.5;
      minY = baseBox.cy - nextH * 0.5;
      maxY = baseBox.cy + nextH * 0.5;
    } else {
      if (affectsW) minX = maxX - nextW;
      else maxX = minX + nextW;
      if (affectsS) minY = maxY - nextH;
      else maxY = minY + nextH;
    }
  }

  return makeBounds(minX, minY, maxX, maxY);
}

/**
 * Scale a single `SketchShape` from `baseBox` into `nextBox`.
 * Preserves exact analytic `Circle` radius `r` (NEVER polygonizes!).
 */
export function scaleShapeFromBox(
  shape: SketchShape,
  baseBox: Bounds2D,
  nextBox: Bounds2D,
): SketchShape {
  const sx = baseBox.width > EPS ? nextBox.width / baseBox.width : 1;
  const sy = baseBox.height > EPS ? nextBox.height / baseBox.height : 1;
  const mapPt = (p: readonly [number, number]): [number, number] => [
    round2(nextBox.minX + (baseBox.width > EPS ? ((p[0] - baseBox.minX) / baseBox.width) * nextBox.width : 0)),
    round2(nextBox.minY + (baseBox.height > EPS ? ((p[1] - baseBox.minY) / baseBox.height) * nextBox.height : 0)),
  ];

  switch (shape.kind) {
    case 'circle': {
      const wChanged = Math.abs(nextBox.width - baseBox.width) > 1e-4;
      const hChanged = Math.abs(nextBox.height - baseBox.height) > 1e-4;
      const scaleFactor =
        wChanged && !hChanged ? sx : hChanged && !wChanged ? sy : (sx + sy) * 0.5;
      const nextR = Math.max(0.01, round2(shape.r * scaleFactor));
      return {
        ...shape,
        c: mapPt(shape.c),
        r: nextR,
        expressions: undefined,
      };
    }
    case 'rectangle':
      return {
        ...shape,
        a: mapPt(shape.a),
        b: mapPt(shape.b),
        expressions: undefined,
      };
    case 'slot': {
      const xChanged =
        Math.abs(nextBox.minX - baseBox.minX) > 1e-5 || Math.abs(nextBox.maxX - baseBox.maxX) > 1e-5;
      const yChanged =
        Math.abs(nextBox.minY - baseBox.minY) > 1e-5 || Math.abs(nextBox.maxY - baseBox.maxY) > 1e-5;
      if (!xChanged && !yChanged) return shape;

      const dx = shape.b[0] - shape.a[0];
      const dy = shape.b[1] - shape.a[1];
      const len = Math.hypot(dx, dy);
      const ux = len > EPS ? dx / len : 1;
      const uy = len > EPS ? dy / len : 0;
      const nx = -uy;
      const ny = ux;
      const sPerp = Math.hypot(sx * nx, sy * ny);
      const maxAllowedR =
        xChanged && !yChanged
          ? nextBox.width * 0.5
          : yChanged && !xChanged
            ? nextBox.height * 0.5
            : Math.min(nextBox.width, nextBox.height) * 0.5;
      const nextR = Math.max(0.005, Math.min(maxAllowedR, round2(shape.r * sPerp)));

      const baseInnerMinX = baseBox.minX + shape.r;
      const baseInnerMaxX = baseBox.maxX - shape.r;
      const baseInnerSpanX = baseInnerMaxX - baseInnerMinX;
      const nextInnerMinX = nextBox.minX + nextR;
      const nextInnerMaxX = nextBox.maxX - nextR;
      const nextInnerSpanX = Math.max(0, nextInnerMaxX - nextInnerMinX);

      const baseInnerMinY = baseBox.minY + shape.r;
      const baseInnerMaxY = baseBox.maxY - shape.r;
      const baseInnerSpanY = baseInnerMaxY - baseInnerMinY;
      const nextInnerMinY = nextBox.minY + nextR;
      const nextInnerMaxY = nextBox.maxY - nextR;
      const nextInnerSpanY = Math.max(0, nextInnerMaxY - nextInnerMinY);

      const mapSlotCenter = (p: readonly [number, number]): [number, number] => {
        const outX = !xChanged
          ? p[0]
          : baseInnerSpanX > EPS
            ? round2(nextInnerMinX + ((p[0] - baseInnerMinX) / baseInnerSpanX) * nextInnerSpanX)
            : round2(nextBox.cx);
        const outY = !yChanged
          ? p[1]
          : baseInnerSpanY > EPS
            ? round2(nextInnerMinY + ((p[1] - baseInnerMinY) / baseInnerSpanY) * nextInnerSpanY)
            : round2(nextBox.cy);
        return [outX, outY];
      };

      return {
        ...shape,
        a: mapSlotCenter(shape.a),
        b: mapSlotCenter(shape.b),
        r: nextR,
        expressions: undefined,
      };
    }
    case 'polygon': {
      const sAvg = (sx + sy) * 0.5;
      const mapCircles = shape.circles
        ? shape.circles.map(c => ({ ...c, c: mapPt(c.c), r: Math.max(0.25, round2(c.r * sAvg)) }))
        : undefined;
      if (shape.ellipse) {
        const rebuilt = scaleAnalyticEllipse(shape, shape.ellipse, sx, sy, mapPt(shape.ellipse.center));
        return mapCircles ? { ...rebuilt, circles: mapCircles } : rebuilt;
      }
      if (shape.spline) {
        const rebuilt = rebuildAnalyticSpline(
          shape,
          shape.spline.fit.map(mapPt),
          deg => {
            const rad = (deg * Math.PI) / 180;
            return (Math.atan2(sy * Math.sin(rad), sx * Math.cos(rad)) * 180) / Math.PI;
          },
        );
        return mapCircles ? { ...rebuilt, circles: mapCircles } : rebuilt;
      }
      const mapPtExact = (p: readonly [number, number]): [number, number] => [
        nextBox.minX + (baseBox.width > EPS ? ((p[0] - baseBox.minX) / baseBox.width) * nextBox.width : 0),
        nextBox.minY + (baseBox.height > EPS ? ((p[1] - baseBox.minY) / baseBox.height) * nextBox.height : 0),
      ];
      const mappedPoints = shape.points.map(mapPt);
      const nextBulges = scalePolygonBulgesAffinely(shape, mappedPoints, sx, sy, mapPtExact);
      return {
        ...shape,
        points: mappedPoints,
        ...(nextBulges ? { bulges: nextBulges } : {}),
        ...(shape.beziers
          ? {
              beziers: shape.beziers.map(seg =>
                seg ? { cp1: mapPt(seg.cp1), cp2: mapPt(seg.cp2) } : null,
              ),
            }
          : {}),
        lengths: undefined,
        radii: undefined,
        expressions: undefined,
        ...(mapCircles ? { circles: mapCircles } : {}),
      };
    }
    case 'bezier':
      return { ...shape, poles: shape.poles.map(mapPt) };
    case 'text': {
      const wChanged = Math.abs(nextBox.width - baseBox.width) > 1e-4;
      const hChanged = Math.abs(nextBox.height - baseBox.height) > 1e-4;
      const scaleFactor =
        wChanged && !hChanged ? sx : hChanged && !wChanged ? sy : (sx + sy) * 0.5;
      return {
        ...shape,
        at: [round2(nextBox.minX), round2(nextBox.minY)],
        size: Math.max(1, round2(shape.size * scaleFactor)),
      };
    }
    default:
      return shape;
  }
}

export function scaleSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  baseBox: Bounds2D,
  nextBox: Bounds2D,
): SketchShape[] {
  const selSet = new Set(selectedIndices);
  return shapes.map((sh, i) => (selSet.has(i) ? scaleShapeFromBox(sh, baseBox, nextBox) : sh));
}

/** Snap rotation angle to `15°` increments when `Shift` is held. */
export function snapRotationAngleDeg(rawDeg: number, shiftKey: boolean): number {
  if (!shiftKey) return round2(rawDeg);
  return Math.round(rawDeg / ROTATION_SNAP_DEG) * ROTATION_SNAP_DEG;
}

function rotatePoint(p: readonly [number, number], center: P2, cosA: number, sinA: number): [number, number] {
  const dx = p[0] - center[0];
  const dy = p[1] - center[1];
  return [
    round2(center[0] + dx * cosA - dy * sinA),
    round2(center[1] + dx * sinA + dy * cosA),
  ];
}

/** Rotate any `SketchShape` by `angleDeg` around `center`. */
export function rotateShapeAround(shape: SketchShape, center: P2, angleDeg: number): SketchShape {
  if (Math.abs(angleDeg) < 1e-4) return shape;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const rot = (p: readonly [number, number]) => rotatePoint(p, center, cosA, sinA);
  const isRightAngle = Math.abs(((angleDeg % 90) + 90) % 90) < 0.01;

  switch (shape.kind) {
    case 'circle':
      return { ...shape, c: rot(shape.c) };
    case 'rectangle': {
      const b = computeShapeBounds(shape);
      if (!b) return shape;
      const corners: [number, number][] = [
        [b.minX, b.minY],
        [b.maxX, b.minY],
        [b.maxX, b.maxY],
        [b.minX, b.maxY],
      ];
      if (isRightAngle) {
        const rotated = corners.map(rot);
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y] of rotated) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        return { ...shape, a: [minX, minY], b: [maxX, maxY], expressions: undefined };
      }
      return {
        kind: 'polygon',
        points: corners.map(rot),
        closed: true,
        ...(shape.construction ? { construction: true } : {}),
      };
    }
    case 'slot':
      return { ...shape, a: rot(shape.a), b: rot(shape.b) };
    case 'polygon': {
      const rotCircles = shape.circles ? shape.circles.map(c => ({ ...c, c: rot(c.c) })) : undefined;
      if (shape.ellipse) {
        const rebuilt = rebuildAnalyticEllipse(shape, {
          ...shape.ellipse,
          center: rot(shape.ellipse.center),
          angle: normalAngle(shape.ellipse.angle + angleDeg),
        });
        return rotCircles ? { ...rebuilt, circles: rotCircles } : rebuilt;
      }
      if (shape.spline) {
        const rebuilt = rebuildAnalyticSpline(shape, shape.spline.fit.map(rot), deg => deg + angleDeg);
        return rotCircles ? { ...rebuilt, circles: rotCircles } : rebuilt;
      }
      return {
        ...shape,
        points: shape.points.map(rot),
        ...(shape.beziers
          ? {
              beziers: shape.beziers.map(seg =>
                seg ? { cp1: rot(seg.cp1), cp2: rot(seg.cp2) } : null,
              ),
            }
          : {}),
        ...(isRightAngle ? {} : { hv: undefined }),
        ...(rotCircles ? { circles: rotCircles } : {}),
      };
    }
    case 'bezier':
      return { ...shape, poles: shape.poles.map(rot) };
    case 'text':
      return { ...shape, at: rot(shape.at), angle: round2((shape.angle ?? 0) + angleDeg) };
    default:
      return shape;
  }
}

export function rotateSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  center: P2,
  angleDeg: number,
): SketchShape[] {
  const selSet = new Set(selectedIndices);
  return shapes.map((sh, i) => (selSet.has(i) ? rotateShapeAround(sh, center, angleDeg) : sh));
}

/** Flip selected shape(s) horizontally (`⇧H`) or vertically (`⇧V`) across selection center. */
export function flipSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  axis: 'horizontal' | 'vertical',
): SketchShape[] {
  const box = computeSelectionBounds(shapes, selectedIndices);
  if (!box) return [...shapes];
  const selSet = new Set(selectedIndices);
  const flipPt = (p: readonly [number, number]): [number, number] =>
    axis === 'horizontal'
      ? [round2(2 * box.cx - p[0]), p[1]]
      : [p[0], round2(2 * box.cy - p[1])];

  return shapes.map((sh, i) => {
    if (!selSet.has(i)) return sh;
    switch (sh.kind) {
      case 'circle':
        return { ...sh, c: flipPt(sh.c) };
      case 'rectangle': {
        const a = flipPt(sh.a);
        const b = flipPt(sh.b);
        return {
          ...sh,
          a: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
          b: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
        };
      }
      case 'slot':
        return { ...sh, a: flipPt(sh.a), b: flipPt(sh.b) };
      case 'polygon': {
        const reflectDeg = (deg: number) => (axis === 'horizontal' ? 180 - deg : -deg);
        const flippedCircles = sh.circles ? sh.circles.map(c => ({ ...c, c: flipPt(c.c) })) : undefined;
        if (sh.ellipse) {
          const rebuilt = rebuildAnalyticEllipse(sh, {
            ...sh.ellipse,
            center: flipPt(sh.ellipse.center),
            angle: reflectDeg(sh.ellipse.angle),
          });
          return flippedCircles ? { ...rebuilt, circles: flippedCircles } : rebuilt;
        }
        if (sh.spline) {
          const rebuilt = rebuildAnalyticSpline(sh, sh.spline.fit.map(flipPt), reflectDeg);
          return flippedCircles ? { ...rebuilt, circles: flippedCircles } : rebuilt;
        }
        return {
          ...sh,
          points: sh.points.map(flipPt),
          ...(sh.bulges ? { bulges: sh.bulges.map(b => -b) } : {}),
          ...(sh.beziers
            ? {
                beziers: sh.beziers.map(seg =>
                  seg ? { cp1: flipPt(seg.cp1), cp2: flipPt(seg.cp2) } : null,
                ),
              }
            : {}),
          ...(flippedCircles ? { circles: flippedCircles } : {}),
        };
      }
      case 'bezier':
        return { ...sh, poles: sh.poles.map(flipPt) };
      case 'text':
        return { ...sh, at: flipPt(sh.at) };
      default:
        return sh;
    }
  });
}

function offsetClosedRingMiter(ring: readonly P2[], signedDistance: number): P2[] | null {
  const n = ring.length;
  if (n < 3) return null;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    area2 += x1 * y2 - x2 * y1;
  }
  const ccwSign = area2 >= 0 ? 1 : -1;
  // Outward normal for CCW ring on edge (dx, dy) is (dy, -dx) / len
  const edgeNormals: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    edgeNormals.push([(dy / len) * ccwSign, (-dx / len) * ccwSign]);
  }
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const nPrev = edgeNormals[(i - 1 + n) % n];
    const nNext = edgeNormals[i];
    const bx = nPrev[0] + nNext[0];
    const by = nPrev[1] + nNext[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push([round2(ring[i][0] + nNext[0] * signedDistance), round2(ring[i][1] + nNext[1] * signedDistance)]);
      continue;
    }
    const ux = bx / bLen;
    const uy = by / bLen;
    const cosHalf = Math.max(0.25, ux * nNext[0] + uy * nNext[1]);
    const miter = signedDistance / cosHalf;
    out.push([round2(ring[i][0] + ux * miter), round2(ring[i][1] + uy * miter)]);
  }
  let outArea2 = 0;
  for (let i = 0; i < out.length; i++) {
    const [x1, y1] = out[i];
    const [x2, y2] = out[(i + 1) % out.length];
    outArea2 += x1 * y2 - x2 * y1;
  }
  // Reject inward offset that collapsed or inverted orientation
  if (Math.abs(outArea2) < 0.1 || (area2 > 0 && outArea2 <= 0) || (area2 < 0 && outArea2 >= 0)) {
    return null;
  }
  return out;
}

function offsetOpenPolyline(pts: readonly P2[], signedDistance: number): P2[] | null {
  if (pts.length < 2) return null;
  const segNormals: P2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    segNormals.push([-dy / len, dx / len]);
  }
  if (segNormals.length === 0) return null;
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const nPrev = segNormals[Math.max(0, i - 1)];
    const nNext = segNormals[Math.min(segNormals.length - 1, i)];
    const bx = nPrev[0] + nNext[0];
    const by = nPrev[1] + nNext[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push([round2(pts[i][0] + nNext[0] * signedDistance), round2(pts[i][1] + nNext[1] * signedDistance)]);
    } else {
      const ux = bx / bLen;
      const uy = by / bLen;
      const cosHalf = Math.max(0.35, ux * nNext[0] + uy * nNext[1]);
      const miter = signedDistance / cosHalf;
      out.push([round2(pts[i][0] + ux * miter), round2(pts[i][1] + uy * miter)]);
    }
  }
  return out;
}

function samplePolygonPoints(shape: Polygon): P2[] {
  const pts: P2[] = [];
  const n = shape.points.length;
  const segCount = shape.closed ? n : Math.max(0, n - 1);
  for (let i = 0; i < segCount; i++) {
    const a = shape.points[i];
    const b = shape.points[(i + 1) % n];
    const bulge = shape.bulges?.[i] ?? 0;
    if (Math.abs(bulge) > 1e-4) {
      const arcPts = sampleBulgeArcPoints(a, b, bulge, 16);
      for (let s = 0; s < arcPts.length - 1; s++) pts.push(arcPts[s]);
    } else {
      pts.push([a[0], a[1]]);
    }
  }
  if (!shape.closed && n > 0) {
    const last = shape.points[n - 1];
    pts.push([last[0], last[1]]);
  }
  return pts;
}

function offsetSingleShape(shape: SketchShape, signedDistance: number): SketchShape | null {
  if (!Number.isFinite(signedDistance) || Math.abs(signedDistance) < 1e-4) return null;
  if (shape.kind === 'rectangle') {
    const minX = Math.min(shape.a[0], shape.b[0]) - signedDistance;
    const maxX = Math.max(shape.a[0], shape.b[0]) + signedDistance;
    const minY = Math.min(shape.a[1], shape.b[1]) - signedDistance;
    const maxY = Math.max(shape.a[1], shape.b[1]) + signedDistance;
    if (maxX - minX < 0.5 || maxY - minY < 0.5) return null;
    return {
      kind: 'rectangle',
      a: [round2(minX), round2(minY)],
      b: [round2(maxX), round2(maxY)],
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'circle') {
    const nextR = round2(shape.r + signedDistance);
    if (nextR < 0.25) return null;
    return {
      kind: 'circle',
      c: [shape.c[0], shape.c[1]],
      r: nextR,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'slot') {
    const nextR = round2(shape.r + signedDistance);
    if (nextR < 0.25) return null;
    return {
      kind: 'slot',
      a: [shape.a[0], shape.a[1]],
      b: [shape.b[0], shape.b[1]],
      r: nextR,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  if (shape.kind === 'polygon') {
    if (shape.ellipse) {
      const nextRx = round2(shape.ellipse.rx + signedDistance);
      const nextRy = round2(shape.ellipse.ry + signedDistance);
      if (nextRx < 0.25 || nextRy < 0.25) return null;
      const cand: EllipseDef = {
        ...shape.ellipse,
        rx: nextRx,
        ry: nextRy,
      };
      if (ellipseError(cand) === null) {
        const created = ellipseShape(cand);
        return shape.construction ? { ...created, construction: true } : created;
      }
    }
    const hasBulges = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
    if (shape.closed) {
      const sourcePts: P2[] = hasBulges
        ? samplePolygonPoints(shape)
        : shape.points.map(p => [p[0], p[1]] as P2);
      const offsetPts = offsetClosedRingMiter(sourcePts, signedDistance);
      if (!offsetPts) return null;
      return {
        kind: 'polygon',
        points: offsetPts,
        closed: true,
        pending: false,
        ...(shape.construction ? { construction: true } : {}),
      };
    }
    const sourcePts: P2[] = hasBulges
      ? samplePolygonPoints(shape)
      : shape.points.map(p => [p[0], p[1]] as P2);
    const offsetPts = offsetOpenPolyline(sourcePts, signedDistance);
    if (!offsetPts) return null;
    return {
      kind: 'polygon',
      points: offsetPts,
      closed: false,
      pending: false,
      ...(shape.construction ? { construction: true } : {}),
    };
  }
  return null;
}

/**
 * Duplicate selected (or last active) sketch shape(s) offset outward (`signedDistance > 0`)
 * or inward (`signedDistance < 0`), preserving exact analytic `rectangle`/`circle`/`slot` forms (#128).
 */
export function offsetSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  signedDistance: number,
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };
  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const created = offsetSingleShape(shapes[idx], signedDistance);
    if (created) {
      addedIndices.push(next.length);
      next.push(created);
    }
  }
  if (addedIndices.length === 0) return { ok: false, reason: 'collapsed' };
  return { ok: true, shapes: next, addedIndices };
}

/**
 * Mirror-copy selected (or last active) shape(s) cleanly adjacent across their bounding edge
 * (`horizontal`: reflect across right edge `maxX`; `vertical`: reflect across bottom edge `minY`),
 * negating arc bulges so curved contours mirror accurately (#128).
 */
export function mirrorCopySelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  axis: 'horizontal' | 'vertical',
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };
  const box = computeSelectionBounds(shapes, targets);
  if (!box) return { ok: false, reason: 'no-bounds' };
  const mirrorPt = (p: readonly [number, number]): [number, number] =>
    axis === 'horizontal'
      ? [round2(2 * box.maxX - p[0]), p[1]]
      : [p[0], round2(2 * box.minY - p[1])];

  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const sh = structuredClone(shapes[idx]);
    let mirrored: SketchShape;
    switch (sh.kind) {
      case 'circle':
        mirrored = { ...sh, c: mirrorPt(sh.c) };
        break;
      case 'rectangle': {
        const a = mirrorPt(sh.a);
        const b = mirrorPt(sh.b);
        mirrored = {
          ...sh,
          a: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
          b: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
        };
        break;
      }
      case 'slot':
        mirrored = { ...sh, a: mirrorPt(sh.a), b: mirrorPt(sh.b) };
        break;
      case 'polygon': {
        const reflectDeg = (deg: number) => (axis === 'horizontal' ? 180 - deg : -deg);
        const mirCircles = sh.circles ? sh.circles.map(c => ({ ...c, c: mirrorPt(c.c) })) : undefined;
        if (sh.ellipse) {
          const rebuilt = rebuildAnalyticEllipse(sh, {
            ...sh.ellipse,
            center: mirrorPt(sh.ellipse.center),
            angle: reflectDeg(sh.ellipse.angle),
          });
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else if (sh.spline) {
          const rebuilt = rebuildAnalyticSpline(sh, sh.spline.fit.map(mirrorPt), reflectDeg);
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else {
          mirrored = {
            ...sh,
            points: sh.points.map(mirrorPt),
            ...(sh.bulges ? { bulges: sh.bulges.map(b => -b) } : {}),
            ...(sh.beziers
              ? {
                  beziers: sh.beziers.map(seg =>
                    seg ? { cp1: mirrorPt(seg.cp1), cp2: mirrorPt(seg.cp2) } : null,
                  ),
                }
              : {}),
            ...(mirCircles ? { circles: mirCircles } : {}),
          };
        }
        break;
      }
      case 'bezier':
        mirrored = { ...sh, poles: sh.poles.map(mirrorPt) };
        break;
      case 'text':
        mirrored = { ...sh, at: mirrorPt(sh.at) };
        break;
      default:
        mirrored = sh;
        break;
    }
    addedIndices.push(next.length);
    next.push(mirrored);
  }
  return { ok: true, shapes: next, addedIndices };
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function pointInPolygon2D(px: number, py: number, pts: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect = (yi > py) !== (yj > py)
      && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function shapeBoundarySegments(sh: SketchShape): [P2, P2][] {
  switch (sh.kind) {
    case 'rectangle': {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      const p0: P2 = [minX, minY];
      const p1: P2 = [maxX, minY];
      const p2: P2 = [maxX, maxY];
      const p3: P2 = [minX, maxY];
      return [[p0, p1], [p1, p2], [p2, p3], [p3, p0]];
    }
    case 'polygon': {
      const segs: [P2, P2][] = [];
      const n = sh.points.length;
      if (n < 2) return segs;
      const hasBulges = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4));
      if (hasBulges) {
        const pts = samplePolygonPoints(sh);
        const limit = sh.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < limit; i++) {
          segs.push([pts[i], pts[(i + 1) % pts.length]]);
        }
        return segs;
      }
      const count = sh.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        segs.push([sh.points[i], sh.points[(i + 1) % n]]);
      }
      return segs;
    }
    case 'bezier': {
      const segs: [P2, P2][] = [];
      for (let i = 0; i + 1 < sh.poles.length; i++) {
        segs.push([sh.poles[i], sh.poles[i + 1]]);
      }
      return segs;
    }
    case 'slot':
      return [[sh.a, sh.b]];
    default:
      return [];
  }
}

export interface SketchMousePickHit {
  readonly shapeIndex: number;
  readonly segment?: readonly [P2, P2];
  readonly distanceMm: number;
}

/**
 * Pure 2D sketch hit-test for interactive Modify mouse-flow tools (`Offset` / `Mirror`, #419).
 * Prefers nearest boundary/edge segment within `tolMm`, falling back to interior containment
 * for closed shapes so clicking either an edge or the interior reliably picks the shape.
 */
export function pickSketchShapeOrSegmentAtPoint(
  shapes: readonly SketchShape[],
  pt: readonly [number, number],
  tolMm: number,
): SketchMousePickHit | null {
  const [px, py] = pt;
  const tolSq = tolMm * tolMm;
  let bestEdge: SketchMousePickHit | null = null;
  let bestInterior: SketchMousePickHit | null = null;

  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    if (!sh) continue;
    const segs = shapeBoundarySegments(sh);
    for (const seg of segs) {
      const d2 = pointToSegmentDistSq(px, py, seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
      if (d2 <= tolSq) {
        const dist = Math.sqrt(d2);
        if (!bestEdge || dist < bestEdge.distanceMm) {
          bestEdge = { shapeIndex: i, segment: seg, distanceMm: dist };
        }
      }
    }
    if (sh.kind === 'circle') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      const distToCenter = Math.hypot(px - sh.c[0], py - sh.c[1]);
      const rimDist = Math.abs(distToCenter - r);
      if (rimDist <= tolMm && (!bestEdge || rimDist < bestEdge.distanceMm)) {
        bestEdge = { shapeIndex: i, distanceMm: rimDist };
      } else if (distToCenter < r && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: distToCenter };
      }
    } else if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      if (px >= minX && px <= maxX && py >= minY && py <= maxY && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: 0 };
      }
    } else if (sh.kind === 'slot') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      const dist = Math.sqrt(pointToSegmentDistSq(px, py, sh.a[0], sh.a[1], sh.b[0], sh.b[1]));
      if (Math.abs(dist - r) <= tolMm && (!bestEdge || Math.abs(dist - r) < bestEdge.distanceMm)) {
        bestEdge = { shapeIndex: i, segment: [sh.a, sh.b], distanceMm: Math.abs(dist - r) };
      } else if (dist <= r && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: dist };
      }
    } else if (sh.kind === 'polygon' && sh.closed && sh.points.length >= 2) {
      const hasBulges = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4));
      const ring = hasBulges ? samplePolygonPoints(sh) : sh.points;
      if (ring.length >= 3 && pointInPolygon2D(px, py, ring) && !bestInterior) {
        bestInterior = { shapeIndex: i, distanceMm: 0 };
      }
    }
  }
  return bestEdge ?? bestInterior;
}

/**
 * Determine whether a canvas click/hover point lies `'inward'` or `'outward'` relative to the
 * selected sketch shape(s) for interactive 2-click Offset mouse-flow (#419).
 */
export function classifyOffsetDirectionForPoint(
  shapes: readonly SketchShape[],
  targetIndices: readonly number[],
  pt: readonly [number, number],
): 'inward' | 'outward' {
  const [px, py] = pt;
  for (const idx of targetIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      if (px > minX && px < maxX && py > minY && py < maxY) return 'inward';
    } else if (sh.kind === 'circle') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      if (Math.hypot(px - sh.c[0], py - sh.c[1]) < r) return 'inward';
    } else if (sh.kind === 'slot') {
      const r = typeof sh.r === 'number' ? sh.r : 0;
      if (Math.sqrt(pointToSegmentDistSq(px, py, sh.a[0], sh.a[1], sh.b[0], sh.b[1])) < r) return 'inward';
    } else if (sh.kind === 'polygon' && sh.closed && sh.points.length >= 2) {
      const hasBulges = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4));
      const ring = hasBulges ? samplePolygonPoints(sh) : sh.points;
      if (ring.length >= 3 && pointInPolygon2D(px, py, ring)) return 'inward';
    }
  }
  return 'outward';
}

export type SketchMirrorAxisMode = 'bounds' | 'origin-y' | 'origin-x' | 'pick-line';

/**
 * Resolves the 2D mirror axis line `(a, b)` for the active Mirror pill axis mode (#1476):
 * - `'origin-y'`: Origin Y-axis (`X = 0`)
 * - `'origin-x'`: Origin X-axis (`Y = 0`)
 * - `'pick-line'`: User-picked construction/reference line (or `null` if not picked yet)
 * - `'bounds'`: Bounding-box right edge (`mirror-h`) or bottom edge (`mirror-v`)
 */
export function resolveMirrorAxisForMode(
  shapes: readonly SketchShape[],
  targets: readonly number[],
  axisMode: SketchMirrorAxisMode,
  action: 'mirror-h' | 'mirror-v',
  pickedLine?: readonly [P2, P2] | null,
): readonly [P2, P2] | null {
  if (axisMode === 'origin-y') {
    return [[0, -100], [0, 100]];
  }
  if (axisMode === 'origin-x') {
    return [[-100, 0], [100, 0]];
  }
  if (axisMode === 'pick-line') {
    return pickedLine ?? null;
  }
  const box = computeSelectionBounds(shapes, targets);
  if (!box) return null;
  const axisA: P2 = action === 'mirror-h' ? [box.maxX + 4, box.minY - 10] : [box.minX - 10, box.minY - 4];
  const axisB: P2 = action === 'mirror-h' ? [box.maxX + 4, box.maxY + 10] : [box.maxX + 10, box.minY - 4];
  return [axisA, axisB];
}

/**
 * Exact analytic 2D reflection of selected sketch shape(s) across an arbitrary axis line
 * through `lineA -> lineB` (#419). Preserves exact rectangles for axis-aligned mirrors,
 * converts oblique reflected rectangles to exact 4-vertex polygons, and negates arc bulges.
 */
export function mirrorCopyShapesAcrossLine(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  lineA: readonly [number, number],
  lineB: readonly [number, number],
): { readonly ok: true; readonly shapes: SketchShape[]; readonly addedIndices: number[] } | { readonly ok: false; readonly reason: string } {
  const dx = lineB[0] - lineA[0];
  const dy = lineB[1] - lineA[1];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1e-6) return { ok: false, reason: 'degenerate-axis' };
  const ux = dx / len;
  const uy = dy / len;
  const axisAngleRad = Math.atan2(uy, ux);
  const axisAligned = Math.abs(ux) < 1e-5 || Math.abs(uy) < 1e-5;

  const targets = selectedIndices.length > 0
    ? selectedIndices.filter(i => i >= 0 && i < shapes.length)
    : shapes.length > 0 ? [shapes.length - 1] : [];
  if (targets.length === 0) return { ok: false, reason: 'no-shape' };

  const mirrorPt = (p: readonly [number, number]): [number, number] => {
    const vx = p[0] - lineA[0];
    const vy = p[1] - lineA[1];
    const proj = vx * ux + vy * uy;
    return [
      round2(lineA[0] + 2 * proj * ux - vx),
      round2(lineA[1] + 2 * proj * uy - vy),
    ];
  };

  const next = [...shapes];
  const addedIndices: number[] = [];
  for (const idx of targets) {
    const sh = structuredClone(shapes[idx]);
    let mirrored: SketchShape;
    switch (sh.kind) {
      case 'circle':
        mirrored = { ...sh, c: mirrorPt(sh.c) };
        break;
      case 'rectangle': {
        if (axisAligned) {
          const a = mirrorPt(sh.a);
          const b = mirrorPt(sh.b);
          mirrored = {
            ...sh,
            a: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
            b: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
          };
        } else {
          const minX = Math.min(sh.a[0], sh.b[0]);
          const maxX = Math.max(sh.a[0], sh.b[0]);
          const minY = Math.min(sh.a[1], sh.b[1]);
          const maxY = Math.max(sh.a[1], sh.b[1]);
          mirrored = {
            kind: 'polygon',
            closed: true,
            points: [
              mirrorPt([minX, minY]),
              mirrorPt([maxX, minY]),
              mirrorPt([maxX, maxY]),
              mirrorPt([minX, maxY]),
            ],
          };
        }
        break;
      }
      case 'slot':
        mirrored = { ...sh, a: mirrorPt(sh.a), b: mirrorPt(sh.b) };
        break;
      case 'polygon': {
        const axisAngleDeg = (axisAngleRad * 180) / Math.PI;
        const reflectDeg = (deg: number) => 2 * axisAngleDeg - deg;
        const mirCircles = sh.circles ? sh.circles.map(c => ({ ...c, c: mirrorPt(c.c) })) : undefined;
        if (sh.ellipse) {
          const rebuilt = rebuildAnalyticEllipse(sh, {
            ...sh.ellipse,
            center: mirrorPt(sh.ellipse.center),
            angle: reflectDeg(sh.ellipse.angle),
          });
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else if (sh.spline) {
          const rebuilt = rebuildAnalyticSpline(sh, sh.spline.fit.map(mirrorPt), reflectDeg);
          mirrored = mirCircles ? { ...rebuilt, circles: mirCircles } : rebuilt;
        } else {
          mirrored = {
            ...sh,
            points: sh.points.map(mirrorPt),
            ...(sh.bulges ? { bulges: sh.bulges.map(b => -b) } : {}),
            ...(sh.beziers
              ? {
                  beziers: sh.beziers.map(seg =>
                    seg ? { cp1: mirrorPt(seg.cp1), cp2: mirrorPt(seg.cp2) } : null,
                  ),
                }
              : {}),
            ...(mirCircles ? { circles: mirCircles } : {}),
          };
        }
        break;
      }
      case 'bezier':
        mirrored = { ...sh, poles: sh.poles.map(mirrorPt) };
        break;
      case 'text':
        mirrored = { ...sh, at: mirrorPt(sh.at) };
        break;
      default:
        mirrored = sh;
        break;
    }
    addedIndices.push(next.length);
    next.push(mirrored);
  }
  return { ok: true, shapes: next, addedIndices };
}

function isGeometricallySameShape(a: SketchShape, b: SketchShape): boolean {
  if (a.kind !== b.kind) return false;
  const eps = 1e-3;
  const ptEq = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < eps;
  switch (a.kind) {
    case 'circle':
      return b.kind === 'circle' && ptEq(a.c, b.c) && Math.abs(a.r - b.r) < eps;
    case 'rectangle':
      return b.kind === 'rectangle' && ptEq(a.a, b.a) && ptEq(a.b, b.b);
    case 'slot':
      return b.kind === 'slot' && Math.abs(a.r - b.r) < eps && ((ptEq(a.a, b.a) && ptEq(a.b, b.b)) || (ptEq(a.a, b.b) && ptEq(a.b, b.a)));
    case 'polygon': {
      if (b.kind !== 'polygon' || a.closed !== b.closed || a.points.length !== b.points.length) return false;
      if (a.ellipse && b.ellipse) {
        return ptEq(a.ellipse.center, b.ellipse.center)
          && Math.abs(a.ellipse.rx - b.ellipse.rx) < eps
          && Math.abs(a.ellipse.ry - b.ellipse.ry) < eps;
      }
      return a.points.every(p => b.points.some(q => ptEq(p, q)));
    }
    case 'bezier':
      return b.kind === 'bezier' && a.poles.length === b.poles.length && a.poles.every((p, i) => ptEq(p, b.poles[i]));
    case 'text':
      return b.kind === 'text' && ptEq(a.at, b.at) && a.text === b.text;
    default:
      return false;
  }
}

/**
 * Mirror a newly drawn primitive shape across the active 2D Sketch live symmetry axis
 * (`'y'` mirrors across vertical X=0; `'x'` mirrors across horizontal Y=0) (#530).
 * Skips self-symmetric shapes (e.g. circle centered on the axis or symmetric rectangle)
 * so duplicate overlapping shapes are never created.
 */
export function appendSymmetryMirrorShape(
  sketch: SketchState,
  drawnIndex: number,
  axis: 'off' | 'x' | 'y',
): { readonly sketch: SketchState; readonly addedIndex: number } | null {
  if (axis === 'off') return null;
  const shapes = getSketchShapes(sketch);
  if (drawnIndex < 0 || drawnIndex >= shapes.length) return null;
  const src = shapes[drawnIndex];
  const lineA: P2 = axis === 'y' ? [0, -100] : [-100, 0];
  const lineB: P2 = axis === 'y' ? [0, 100] : [100, 0];
  const res = mirrorCopyShapesAcrossLine(shapes, [drawnIndex], lineA, lineB);
  if (!res.ok || res.addedIndices.length === 0) return null;
  const addedIndex = res.addedIndices[0];
  const mirrored = res.shapes[addedIndex];
  if (isGeometricallySameShape(src, mirrored)) return null;
  return {
    sketch: applyShapesToSketch(sketch, res.shapes, drawnIndex),
    addedIndex,
  };
}

/**
 * Resolve the mirror axis line `[lineA, lineB]` for Step 2 of interactive Mirror mouse-flow (#419):
 * - If the pointer hits an edge/line segment (on a guide line or any shape edge), uses that exact segment.
 * - Otherwise infers the nearest bounding-box side toward the clicked point (left/right -> vertical mirror
 *   axis; top/bottom -> horizontal mirror axis) so clicking a side completes the mirror cleanly.
 */
export function resolveMirrorLineForCanvasClick(
  shapes: readonly SketchShape[],
  targetIndices: readonly number[],
  pt: readonly [number, number],
  tolMm: number,
): readonly [P2, P2] | null {
  const hit = pickSketchShapeOrSegmentAtPoint(shapes, pt, tolMm);
  if (hit?.segment) return hit.segment;
  const box = computeSelectionBounds(shapes, targetIndices);
  if (!box) return null;
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  const dx = pt[0] - cx;
  const dy = pt[1] - cy;
  const halfW = Math.max(1e-3, (box.maxX - box.minX) * 0.5);
  const halfH = Math.max(1e-3, (box.maxY - box.minY) * 0.5);
  // Compare normalized distance from center so aspect ratio doesn't skew side choice.
  if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) {
    const axisX = dx >= 0 ? box.maxX : box.minX;
    return [[axisX, box.minY], [axisX, box.maxY]];
  }
  const axisY = dy >= 0 ? box.maxY : box.minY;
  return [[box.minX, axisY], [box.maxX, axisY]];
}

/** Whether a shape carries a persisted `fixed` anchor constraint (Wave 24 P1.1). */
export function isShapeFixed(shape: SketchShape | null | undefined): boolean {
  if (!shape) return false;
  if ((shape as SketchShape & { readonly fixed?: boolean }).fixed === true) return true;
  if (shape.kind === 'polygon' && shape.points.length > 0 && shape.rules?.length) {
    const fixedPts = new Set(shape.rules.filter(r => r.kind === 'fix').map(r => r.point));
    if (fixedPts.size >= shape.points.length) return true;
  }
  return false;
}

/** Persist or clear `fixed` on any SketchShape (Wave 24 P1.1). */
export function setShapeFixed<T extends SketchShape>(shape: T, fixed: boolean): T {
  const copy = { ...shape } as T & { fixed?: boolean };
  if (fixed) {
    copy.fixed = true;
  } else {
    delete copy.fixed;
  }
  return copy;
}

/**
 * Unified Construction active/checked predicate across Toolbar `보조` pill,
 * Right Inspector `보조 형상` switch, and Transform header toggle (Wave 24 P0.3).
 */
export function isConstructionActiveForSelection(
  sketch: SketchState | null | undefined,
  selectedIndices: readonly number[],
): boolean {
  if (!sketch) return false;
  const isDrawTool = sketch.tool !== 'select' && sketch.tool !== 'dimension';
  if (isDrawTool) return Boolean(sketch.construct);
  const shapes = getSketchShapes(sketch);
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (valid.length === 0) return Boolean(sketch.construct);
  return valid.every(i => Boolean(shapes[i]?.construction));
}

/**
 * Unified Construction toggle mutation across Toolbar `보조` pill, Right Inspector switch,
 * Transform header toggle, and `X` shortcut (Wave 24 P0.3).
 */
export function applyUnifiedConstructionToggle(
  sketch: SketchState,
  selectedIndices: readonly number[],
): { readonly next: SketchState; readonly markedConstruction: boolean; readonly scope: 'selection' | 'draw-mode' } {
  const isDrawTool = sketch.tool !== 'select' && sketch.tool !== 'dimension';
  const shapes = getSketchShapes(sketch);
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (isDrawTool || valid.length === 0) {
    const nextConstruct = !sketch.construct;
    return {
      next: { ...sketch, construct: nextConstruct },
      markedConstruction: nextConstruct,
      scope: 'draw-mode',
    };
  }
  const { shapes: toggled, markedConstruction } = toggleConstructionOnShapes(shapes, valid);
  const next = applyShapesToSketch(sketch, toggled, valid[valid.length - 1], { preserveRegions: true });
  return { next, markedConstruction, scope: 'selection' };
}

/** Toggle `construction` guide state on selected shape indices (#128). */
export function toggleConstructionOnShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): { readonly shapes: SketchShape[]; readonly markedConstruction: boolean } {
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (valid.length === 0) return { shapes: [...shapes], markedConstruction: false };
  const allCurrentlyConstruction = valid.every(i => Boolean(shapes[i].construction));
  const nextFlag = !allCurrentlyConstruction;
  const selSet = new Set(valid);
  const nextShapes = shapes.map((sh, i) => {
    if (!selSet.has(i)) return sh;
    if (nextFlag) return { ...sh, construction: true as const };
    const copy = { ...sh } as SketchShape & { construction?: boolean };
    delete copy.construction;
    return copy;
  });
  return { shapes: nextShapes, markedConstruction: nextFlag };
}

/** Deep-clone selected shapes translated by `(dx, dy)` and return appended indices. */
export function cloneSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  dx = 0,
  dy = 0,
): { readonly shapes: SketchShape[]; readonly newIndices: number[] } {
  const next = [...shapes];
  const newIndices: number[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const cloned = translateShape(structuredClone(sh), dx, dy);
    newIndices.push(next.length);
    next.push(cloned);
  }
  return { shapes: next, newIndices };
}

/** Clone selected shapes and apply a saved Step-and-Repeat delta (`⌘D`). */
export function duplicateStepRepeatShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  lastDelta: StepRepeatDelta | null,
): { readonly shapes: SketchShape[]; readonly newIndices: number[] } {
  if (!lastDelta || lastDelta.kind === 'move') {
    const dx = lastDelta?.dx ?? 10;
    const dy = lastDelta?.dy ?? -10;
    return cloneSelectedShapes(shapes, selectedIndices, dx, dy);
  }
  const cloned = cloneSelectedShapes(shapes, selectedIndices, 0, 0);
  const box = computeSelectionBounds(cloned.shapes, cloned.newIndices);
  if (!box) return cloned;
  if (lastDelta.kind === 'rotate' && lastDelta.angleDeg) {
    return {
      shapes: rotateSelectedShapes(cloned.shapes, cloned.newIndices, [box.cx, box.cy], lastDelta.angleDeg),
      newIndices: cloned.newIndices,
    };
  }
  if (lastDelta.kind === 'scale') {
    const sx = lastDelta.scaleX ?? 1;
    const sy = lastDelta.scaleY ?? 1;
    const nextW = Math.max(MIN_DIM_MM, box.width * sx);
    const nextH = Math.max(MIN_DIM_MM, box.height * sy);
    const nextBox = makeBounds(
      box.cx - nextW * 0.5,
      box.cy - nextH * 0.5,
      box.cx + nextW * 0.5,
      box.cy + nextH * 0.5,
    );
    return {
      shapes: scaleSelectedShapes(cloned.shapes, cloned.newIndices, box, nextBox),
      newIndices: cloned.newIndices,
    };
  }
  return cloned;
}

/** Remove all selected shapes cleanly from the shape list. */
export function deleteSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): SketchShape[] {
  const selSet = new Set(selectedIndices);
  return shapes.filter((_, i) => !selSet.has(i));
}

/** Align `>= 2` selected shapes along 6 2D alignment axes. */
export function alignSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  mode: AlignMode,
): SketchShape[] {
  if (selectedIndices.length < 2) return [...shapes];
  const groupBox = computeSelectionBounds(shapes, selectedIndices);
  if (!groupBox) return [...shapes];
  const selSet = new Set(selectedIndices);

  return shapes.map((sh, i) => {
    if (!selSet.has(i)) return sh;
    const b = computeShapeBounds(sh);
    if (!b) return sh;
    let dx = 0;
    let dy = 0;
    switch (mode) {
      case 'left':
        dx = groupBox.minX - b.minX;
        break;
      case 'center-h':
        dx = groupBox.cx - b.cx;
        break;
      case 'right':
        dx = groupBox.maxX - b.maxX;
        break;
      case 'top':
        dy = groupBox.maxY - b.maxY;
        break;
      case 'center-v':
        dy = groupBox.cy - b.cy;
        break;
      case 'bottom':
        dy = groupBox.minY - b.minY;
        break;
    }
    return translateShape(sh, dx, dy);
  });
}

/** Distribute `>= 3` selected shapes with equal edge-to-edge gaps along X or Y. */
export function distributeSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  axis: DistributeAxis,
): SketchShape[] {
  if (selectedIndices.length < 3) return [...shapes];
  const items = selectedIndices
    .map(index => {
      const sh = shapes[index];
      const box = sh ? computeShapeBounds(sh) : null;
      return sh && box ? { index, box } : null;
    })
    .filter((v): v is { index: number; box: Bounds2D } => v !== null);
  if (items.length < 3) return [...shapes];

  items.sort((a, b) => (axis === 'horizontal' ? a.box.minX - b.box.minX : a.box.minY - b.box.minY));

  const first = items[0].box;
  const last = items[items.length - 1].box;
  const totalSpan = axis === 'horizontal' ? last.maxX - first.minX : last.maxY - first.minY;
  const sumSizes = items.reduce((acc, it) => acc + (axis === 'horizontal' ? it.box.width : it.box.height), 0);
  const gap = (totalSpan - sumSizes) / (items.length - 1);

  const deltaByIndex = new Map<number, P2>();
  let cursor = axis === 'horizontal' ? first.minX : first.minY;
  for (const item of items) {
    if (axis === 'horizontal') {
      deltaByIndex.set(item.index, [cursor - item.box.minX, 0]);
      cursor += item.box.width + gap;
    } else {
      deltaByIndex.set(item.index, [0, cursor - item.box.minY]);
      cursor += item.box.height + gap;
    }
  }

  return shapes.map((sh, i) => {
    const d = deltaByIndex.get(i);
    return d ? translateShape(sh, d[0], d[1]) : sh;
  });
}

/** Apply numeric Transform Inspector edits (`x`, `y`, `width`, `height`, `rotationDeg`) directly. */
export function applyNumericBoxTransform(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  patch: {
    readonly cx?: number;
    readonly cy?: number;
    readonly width?: number;
    readonly height?: number;
    readonly rotationDeg?: number;
  },
): SketchShape[] {
  const movableIndices = selectedIndices.filter(i => i >= 0 && i < shapes.length && !isShapeFixed(shapes[i]));
  if (movableIndices.length === 0) return [...shapes];
  const baseBox = computeSelectionBounds(shapes, movableIndices);
  if (!baseBox) return [...shapes];
  let next = [...shapes];

  if (patch.cx !== undefined || patch.cy !== undefined) {
    const dx = patch.cx !== undefined ? patch.cx - baseBox.cx : 0;
    const dy = patch.cy !== undefined ? patch.cy - baseBox.cy : 0;
    next = translateSelectedShapes(next, movableIndices, dx, dy);
  }

  if (patch.width !== undefined || patch.height !== undefined) {
    if (
      (patch.width !== undefined && !validatePositiveSketchDimension(patch.width).ok) ||
      (patch.height !== undefined && !validatePositiveSketchDimension(patch.height).ok)
    ) {
      return next;
    }
    const curBox = computeSelectionBounds(next, movableIndices) ?? baseBox;
    const w = patch.width !== undefined ? Math.max(MIN_DIM_MM, patch.width) : curBox.width;
    const h = patch.height !== undefined ? Math.max(MIN_DIM_MM, patch.height) : curBox.height;
    const nextBox = makeBounds(
      curBox.cx - w * 0.5,
      curBox.cy - h * 0.5,
      curBox.cx + w * 0.5,
      curBox.cy + h * 0.5,
    );
    next = scaleSelectedShapes(next, movableIndices, curBox, nextBox);
  }

  if (patch.rotationDeg !== undefined && Math.abs(patch.rotationDeg) > 1e-4) {
    const curBox = computeSelectionBounds(next, movableIndices) ?? baseBox;
    next = rotateSelectedShapes(next, movableIndices, [curBox.cx, curBox.cy], patch.rotationDeg);
  }

  return next;
}

/**
 * Compute Option-hover Red-Line Distance Guides between a selected bounding box
 * and a hovered target bounding box (or sketch origin `[0, 0]`).
 */
export function computeAltRedlineGuides(
  selectedBox: Bounds2D,
  targetBox: Bounds2D,
): readonly RedlineDistanceGuide[] {
  const guides: RedlineDistanceGuide[] = [];

  // Horizontal edge-to-edge gap (if separated in X)
  if (selectedBox.maxX < targetBox.minX - 0.05) {
    const dist = round2(targetBox.minX - selectedBox.maxX);
    const yMid = round2(
      Math.max(Math.min(selectedBox.cy, targetBox.maxY), targetBox.minY),
    );
    guides.push({
      kind: 'gap-x',
      from: [selectedBox.maxX, yMid],
      to: [targetBox.minX, yMid],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else if (targetBox.maxX < selectedBox.minX - 0.05) {
    const dist = round2(selectedBox.minX - targetBox.maxX);
    const yMid = round2(
      Math.max(Math.min(selectedBox.cy, targetBox.maxY), targetBox.minY),
    );
    guides.push({
      kind: 'gap-x',
      from: [targetBox.maxX, yMid],
      to: [selectedBox.minX, yMid],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else {
    // Overlapping in X -> show center-to-center ΔX if nonzero
    const dx = round2(Math.abs(targetBox.cx - selectedBox.cx));
    if (dx > 0.05) {
      guides.push({
        kind: 'align-x',
        from: [selectedBox.cx, selectedBox.cy],
        to: [targetBox.cx, selectedBox.cy],
        distanceMm: dx,
        label: `ΔX ${dx} mm`,
      });
    }
  }

  // Vertical edge-to-edge gap (if separated in Y)
  if (selectedBox.maxY < targetBox.minY - 0.05) {
    const dist = round2(targetBox.minY - selectedBox.maxY);
    const xMid = round2(
      Math.max(Math.min(selectedBox.cx, targetBox.maxX), targetBox.minX),
    );
    guides.push({
      kind: 'gap-y',
      from: [xMid, selectedBox.maxY],
      to: [xMid, targetBox.minY],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else if (targetBox.maxY < selectedBox.minY - 0.05) {
    const dist = round2(selectedBox.minY - targetBox.maxY);
    const xMid = round2(
      Math.max(Math.min(selectedBox.cx, targetBox.maxX), targetBox.minX),
    );
    guides.push({
      kind: 'gap-y',
      from: [xMid, targetBox.maxY],
      to: [xMid, selectedBox.minY],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else {
    const dy = round2(Math.abs(targetBox.cy - selectedBox.cy));
    if (dy > 0.05) {
      guides.push({
        kind: 'align-y',
        from: [selectedBox.cx, selectedBox.cy],
        to: [selectedBox.cx, targetBox.cy],
        distanceMm: dy,
        label: `ΔY ${dy} mm`,
      });
    }
  }

  return guides;
}

const MODEL_SNAP_KIND_PRIORITY: Readonly<Record<ModelSnapTargetKind, number>> = Object.freeze({
  centre: 0,
  end: 1,
  mid: 2,
  crossing: 3,
  quadrant: 4,
  origin: 5,
  calculated: 6,
});

const MODEL_SNAP_KIND_LABEL: Readonly<Record<ModelSnapTargetKind, string>> = Object.freeze({
  centre: '3D Center',
  end: '3D Corner',
  mid: '3D Midpoint',
  crossing: '3D Crossing',
  quadrant: '3D Quadrant',
  origin: 'Origin',
  calculated: '3D Point',
});

function dedupeModelTargets(raw: readonly ModelSnapTarget2D[] | undefined): ModelSnapTarget2D[] {
  if (!raw || raw.length === 0) return [];
  const sorted = [...raw].sort(
    (a, b) => (MODEL_SNAP_KIND_PRIORITY[a.kind] ?? 9) - (MODEL_SNAP_KIND_PRIORITY[b.kind] ?? 9),
  );
  const out: ModelSnapTarget2D[] = [];
  for (const item of sorted) {
    if (!Number.isFinite(item.point[0]) || !Number.isFinite(item.point[1])) continue;
    const dup = out.some(
      existing =>
        Math.abs(existing.point[0] - item.point[0]) <= 1e-3 &&
        Math.abs(existing.point[1] - item.point[1]) <= 1e-3,
    );
    if (!dup) out.push(item);
  }
  return out;
}

/**
 * Compute Inter-shape + Projected 3D Model Smart Alignment Snap Guides during Move or Resize
 * (`Select V`, #108, #149). Snaps Left / Center-X / Right and Top / Center-Y / Bottom against
 * all non-selected 2D shapes, projected 3D model vertices/hole centers/midpoints/edges, and
 * sketch origin (`X = 0`, `Y = 0`) within `tolMm`. Holding `⌘` (`suppress: true`) disables snap.
 */
export function computeSmartAlignmentSnap(
  movingBox: Bounds2D,
  otherBoxes: readonly Bounds2D[],
  tolMm: number,
  opts: {
    readonly suppress?: boolean;
    readonly includeOrigin?: boolean;
    readonly mode?: 'move' | 'scale';
    readonly handle?: TransformHandleId;
    readonly modelTargets?: readonly ModelSnapTarget2D[];
  } = {},
): SmartAlignmentSnapResult {
  if (opts.suppress || tolMm <= 0) {
    return { dx: 0, dy: 0, snappedBox: movingBox, guides: [], lockedPoints: [] };
  }
  const mode = opts.mode ?? 'move';
  const handle = opts.handle;
  interface SnapAxisTarget {
    readonly x: number;
    readonly y: number;
    readonly minY: number;
    readonly maxY: number;
    readonly minX: number;
    readonly maxX: number;
    readonly label: string;
    readonly priority: number;
    readonly modelTarget?: ModelSnapTarget2D;
  }
  const targets: SnapAxisTarget[] = [];
  if (opts.includeOrigin !== false) {
    targets.push({ x: 0, y: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, label: 'Origin', priority: 5 });
  }
  for (const ob of otherBoxes) {
    targets.push({ x: ob.minX, y: ob.minY, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Edge', priority: 2 });
    targets.push({ x: ob.cx, y: ob.cy, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Center', priority: 1 });
    targets.push({ x: ob.maxX, y: ob.maxY, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Edge', priority: 2 });
  }
  const uniqueModelTargets = dedupeModelTargets(opts.modelTargets);
  for (const mt of uniqueModelTargets) {
    targets.push({
      x: mt.point[0],
      y: mt.point[1],
      minX: mt.point[0],
      maxX: mt.point[0],
      minY: mt.point[1],
      maxY: mt.point[1],
      label: MODEL_SNAP_KIND_LABEL[mt.kind] ?? '3D Point',
      priority: MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6,
      modelTarget: mt,
    });
  }

  const xSources: { readonly val: number; readonly edge: 'minX' | 'cx' | 'maxX' }[] =
    mode === 'scale' && handle
      ? [
          ...(handle.includes('w') ? [{ val: movingBox.minX, edge: 'minX' as const }] : []),
          ...(handle.includes('e') ? [{ val: movingBox.maxX, edge: 'maxX' as const }] : []),
        ]
      : [
          { val: movingBox.minX, edge: 'minX' },
          { val: movingBox.cx, edge: 'cx' },
          { val: movingBox.maxX, edge: 'maxX' },
        ];

  const ySources: { readonly val: number; readonly edge: 'minY' | 'cy' | 'maxY' }[] =
    mode === 'scale' && handle
      ? [
          ...(handle.includes('s') ? [{ val: movingBox.minY, edge: 'minY' as const }] : []),
          ...(handle.includes('n') ? [{ val: movingBox.maxY, edge: 'maxY' as const }] : []),
        ]
      : [
          { val: movingBox.minY, edge: 'minY' },
          { val: movingBox.cy, edge: 'cy' },
          { val: movingBox.maxY, edge: 'maxY' },
        ];

  let bestX: {
    delta: number;
    targetX: number;
    minY: number;
    maxY: number;
    label: string;
    edge: 'minX' | 'cx' | 'maxX';
    priority: number;
    modelTarget?: ModelSnapTarget2D;
  } | null = null;
  for (const src of xSources) {
    for (const t of targets) {
      const delta = t.x - src.val;
      const absDelta = Math.abs(delta);
      if (
        absDelta <= tolMm &&
        (!bestX ||
          absDelta < Math.abs(bestX.delta) - 1e-4 ||
          (Math.abs(absDelta - Math.abs(bestX.delta)) <= 1e-4 && t.priority < bestX.priority))
      ) {
        bestX = {
          delta,
          targetX: t.x,
          minY: Math.min(movingBox.minY, t.minY),
          maxY: Math.max(movingBox.maxY, t.maxY),
          label: t.label,
          edge: src.edge,
          priority: t.priority,
          modelTarget: t.modelTarget,
        };
      }
    }
  }

  let bestY: {
    delta: number;
    targetY: number;
    minX: number;
    maxX: number;
    label: string;
    edge: 'minY' | 'cy' | 'maxY';
    priority: number;
    modelTarget?: ModelSnapTarget2D;
  } | null = null;
  for (const src of ySources) {
    for (const t of targets) {
      const delta = t.y - src.val;
      const absDelta = Math.abs(delta);
      if (
        absDelta <= tolMm &&
        (!bestY ||
          absDelta < Math.abs(bestY.delta) - 1e-4 ||
          (Math.abs(absDelta - Math.abs(bestY.delta)) <= 1e-4 && t.priority < bestY.priority))
      ) {
        bestY = {
          delta,
          targetY: t.y,
          minX: Math.min(movingBox.minX, t.minX),
          maxX: Math.max(movingBox.maxX, t.maxX),
          label: t.label,
          edge: src.edge,
          priority: t.priority,
          modelTarget: t.modelTarget,
        };
      }
    }
  }

  const dx = bestX ? round2(bestX.delta) : 0;
  const dy = bestY ? round2(bestY.delta) : 0;

  let snappedBox: Bounds2D;
  if (mode === 'scale') {
    const nextMinX = bestX && bestX.edge === 'minX' ? Math.min(bestX.targetX, movingBox.maxX - MIN_DIM_MM) : movingBox.minX;
    const nextMaxX = bestX && bestX.edge === 'maxX' ? Math.max(bestX.targetX, movingBox.minX + MIN_DIM_MM) : movingBox.maxX;
    const nextMinY = bestY && bestY.edge === 'minY' ? Math.min(bestY.targetY, movingBox.maxY - MIN_DIM_MM) : movingBox.minY;
    const nextMaxY = bestY && bestY.edge === 'maxY' ? Math.max(bestY.targetY, movingBox.minY + MIN_DIM_MM) : movingBox.maxY;
    snappedBox = makeBounds(nextMinX, nextMinY, nextMaxX, nextMaxY);
  } else {
    snappedBox = makeBounds(
      movingBox.minX + dx,
      movingBox.minY + dy,
      movingBox.maxX + dx,
      movingBox.maxY + dy,
    );
  }

  const guides: SmartAlignmentGuide[] = [];
  const lockedPoints: ModelSnapTarget2D[] = [];
  const pushLocked = (mt: ModelSnapTarget2D | undefined) => {
    if (!mt) return;
    const exists = lockedPoints.some(
      p => Math.abs(p.point[0] - mt.point[0]) <= 1e-3 && Math.abs(p.point[1] - mt.point[1]) <= 1e-3,
    );
    if (!exists) lockedPoints.push(mt);
  };

  if (bestX) {
    const loY = Math.min(snappedBox.minY, bestX.minY) - 6;
    const hiY = Math.max(snappedBox.maxY, bestX.maxY) + 6;
    guides.push({
      axis: 'x',
      value: round2(bestX.targetX),
      from: [round2(bestX.targetX), round2(loY)],
      to: [round2(bestX.targetX), round2(hiY)],
      label: bestX.label,
      ...(bestX.modelTarget ? { anchorPoint: bestX.modelTarget.point, sourceKind: bestX.modelTarget.kind } : {}),
    });
    pushLocked(bestX.modelTarget);
  }
  if (bestY) {
    const loX = Math.min(snappedBox.minX, bestY.minX) - 6;
    const hiX = Math.max(snappedBox.maxX, bestY.maxX) + 6;
    guides.push({
      axis: 'y',
      value: round2(bestY.targetY),
      from: [round2(loX), round2(bestY.targetY)],
      to: [round2(hiX), round2(bestY.targetY)],
      label: bestY.label,
      ...(bestY.modelTarget ? { anchorPoint: bestY.modelTarget.point, sourceKind: bestY.modelTarget.kind } : {}),
    });
    pushLocked(bestY.modelTarget);
  }
  return { dx, dy, snappedBox, guides, lockedPoints };
}

/**
 * Snap a 2D point (Pen placement, Path Edit vertex drag, Circle center, Slot endpoint) directly
 * to projected 3D model targets (#149):
 * 1. Direct 2D point-to-point magnet within `pointTolMm` (~6 CSS px), prioritizing 3D centers & corners.
 * 2. Otherwise independent X/Y alignment guides from projected 3D vertices & hole centers within `axisTolMm`.
 * Holding `⌘` (`suppress: true`) disables snapping cleanly.
 */
export function snapPointToModelTargets(
  rawPoint: P2,
  modelTargets: readonly ModelSnapTarget2D[] | undefined,
  pointTolMm: number,
  axisTolMm: number = pointTolMm * 0.85,
  suppress = false,
): ModelPointSnapResult {
  if (suppress || !modelTargets || modelTargets.length === 0 || !(pointTolMm > 0)) {
    return { point: rawPoint, snapped: false, guides: [], lockedPoints: [] };
  }
  const unique = dedupeModelTargets(modelTargets);

  // 1. Direct 2D point-to-point magnet
  let bestPt: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  for (const mt of unique) {
    const dist = Math.hypot(mt.point[0] - rawPoint[0], mt.point[1] - rawPoint[1]);
    const priority = MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6;
    if (
      dist <= pointTolMm &&
      (!bestPt ||
        dist < bestPt.dist - 1e-4 ||
        (Math.abs(dist - bestPt.dist) <= 1e-4 && priority < bestPt.priority))
    ) {
      bestPt = { target: mt, dist, priority };
    }
  }
  if (bestPt) {
    const p: P2 = [round2(bestPt.target.point[0]), round2(bestPt.target.point[1])];
    const label = MODEL_SNAP_KIND_LABEL[bestPt.target.kind] ?? '3D Point';
    return {
      point: p,
      snapped: true,
      lockedPoints: [bestPt.target],
      guides: [
        {
          axis: 'x',
          value: p[0],
          from: [p[0], round2(p[1] - 8)],
          to: [p[0], round2(p[1] + 8)],
          label,
          anchorPoint: p,
          sourceKind: bestPt.target.kind,
        },
        {
          axis: 'y',
          value: p[1],
          from: [round2(p[0] - 8), p[1]],
          to: [round2(p[0] + 8), p[1]],
          label,
          anchorPoint: p,
          sourceKind: bestPt.target.kind,
        },
      ],
    };
  }

  // 2. X / Y alignment guides to projected 3D model vertices & centers
  let bestX: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  let bestY: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  for (const mt of unique) {
    const priority = MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6;
    const dx = Math.abs(mt.point[0] - rawPoint[0]);
    if (
      dx <= axisTolMm &&
      (!bestX || dx < bestX.dist - 1e-4 || (Math.abs(dx - bestX.dist) <= 1e-4 && priority < bestX.priority))
    ) {
      bestX = { target: mt, dist: dx, priority };
    }
    const dy = Math.abs(mt.point[1] - rawPoint[1]);
    if (
      dy <= axisTolMm &&
      (!bestY || dy < bestY.dist - 1e-4 || (Math.abs(dy - bestY.dist) <= 1e-4 && priority < bestY.priority))
    ) {
      bestY = { target: mt, dist: dy, priority };
    }
  }

  if (!bestX && !bestY) {
    return { point: rawPoint, snapped: false, guides: [], lockedPoints: [] };
  }

  const outX = bestX ? round2(bestX.target.point[0]) : rawPoint[0];
  const outY = bestY ? round2(bestY.target.point[1]) : rawPoint[1];
  const guides: SmartAlignmentGuide[] = [];
  const lockedPoints: ModelSnapTarget2D[] = [];
  if (bestX) {
    guides.push({
      axis: 'x',
      value: outX,
      from: [outX, round2(Math.min(outY, bestX.target.point[1]) - 4)],
      to: [outX, round2(Math.max(outY, bestX.target.point[1]) + 4)],
      label: MODEL_SNAP_KIND_LABEL[bestX.target.kind] ?? '3D Point',
      anchorPoint: bestX.target.point,
      sourceKind: bestX.target.kind,
    });
    lockedPoints.push(bestX.target);
  }
  if (bestY) {
    guides.push({
      axis: 'y',
      value: outY,
      from: [round2(Math.min(outX, bestY.target.point[0]) - 4), outY],
      to: [round2(Math.max(outX, bestY.target.point[0]) + 4), outY],
      label: MODEL_SNAP_KIND_LABEL[bestY.target.kind] ?? '3D Point',
      anchorPoint: bestY.target.point,
      sourceKind: bestY.target.kind,
    });
    if (
      !lockedPoints.some(
        p =>
          Math.abs(p.point[0] - bestY.target.point[0]) <= 1e-3 &&
          Math.abs(p.point[1] - bestY.target.point[1]) <= 1e-3,
      )
    ) {
      lockedPoints.push(bestY.target);
    }
  }

  return { point: [outX, outY], snapped: true, guides, lockedPoints };
}

function formatBadgeDimMm(v: number): string {
  const abs = Math.abs(v);
  if (abs < 1) return String(Math.round(v * 1000) / 1000);
  if (abs < 10 && Math.abs(v * 10 - Math.round(v * 10)) > 1e-4) {
    return String(Math.round(v * 100) / 100);
  }
  return v.toFixed(1);
}

/** Crisp cobalt dimension badge label (`Ø 32.0 mm`, `W × H mm`, or `∠ 45.0°`). */
export function formatSelectionDimensionLabel(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  box: Bounds2D,
  activeRotationDeg: number | null = null,
): string {
  if (activeRotationDeg !== null) {
    return `∠ ${activeRotationDeg.toFixed(1)}°`;
  }
  if (selectedIndices.length === 1) {
    const single = shapes[selectedIndices[0]];
    if (single?.kind === 'circle') {
      return `Ø ${formatBadgeDimMm(single.r * 2)} mm`;
    }
  }
  return `${formatBadgeDimMm(box.width)} × ${formatBadgeDimMm(box.height)} mm`;
}

export const MIN_REGULAR_POLYGON_SIDES = 3;
export const MAX_REGULAR_POLYGON_SIDES = 64;
export const DEFAULT_REGULAR_POLYGON_SIDES = 6;

/** Clamps a regular-polygon side count into `[3, 64]` (default `6`) (#639). */
export function clampRegularPolygonSides(sides: number): number {
  if (!Number.isFinite(sides)) return DEFAULT_REGULAR_POLYGON_SIDES;
  return Math.max(MIN_REGULAR_POLYGON_SIDES, Math.min(MAX_REGULAR_POLYGON_SIDES, Math.round(sides)));
}

/**
 * Creates a closed CCW 2D regular N-gon (`sides` in `3..64`, default `6`) centered at `center` with
 * circumradius `radiusMm` and optional starting vertex angle `startAngleRad` (#1356, #639).
 */
export function createRegularPolygonShape(
  center: readonly [number, number] = [0, 0],
  radiusMm = 20,
  sides = DEFAULT_REGULAR_POLYGON_SIDES,
  startAngleRad = 0,
): Extract<SketchShape, { kind: 'polygon' }> {
  const n = clampRegularPolygonSides(sides);
  const r = Number.isFinite(radiusMm) && radiusMm > 1e-3 ? radiusMm : 20;
  const cx = Number.isFinite(center[0]) ? center[0] : 0;
  const cy = Number.isFinite(center[1]) ? center[1] : 0;
  const baseAngle = Number.isFinite(startAngleRad) ? startAngleRad : 0;
  const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
  const points: P2[] = [];
  for (let i = 0; i < n; i++) {
    const theta = baseAngle + (Math.PI * 2 * i) / n;
    points.push([round4(cx + Math.cos(theta) * r), round4(cy + Math.sin(theta) * r)]);
  }
  return {
    kind: 'polygon',
    points,
    closed: true,
    bulges: new Array(n).fill(0),
  };
}
