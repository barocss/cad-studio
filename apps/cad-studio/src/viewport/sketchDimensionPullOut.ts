import {
  arcOf,
  dimensionValue,
  type P2,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import {
  computeArcRadialLeader,
  computeLinearSpanGeometry,
  normalizePolygonDimKey,
  type ArcRadialLeaderGeometry,
  type LinearSpanDimensionGeometry,
  type ScreenPt,
  type ScreenXY,
} from './sketchDimensionGeometry';
import {
  isCrossShapeDimKey,
  resolveCrossShapeMeasureFromKey,
  resolveSingleEdgeDimKey,
  type CrossShapeAnchor,
  type CrossShapeDimClickAction,
  type CrossShapeMeasure,
} from './crossShapeDimension';
import {
  hitCurvedPolygonEdgeIndex,
  hitSlotPerimeterPart,
  type SketchViewportPick,
} from './sketchOutlinePick';

export type SketchPullOutOrientation = 'aligned' | 'x' | 'y';

export interface SketchPullOutLinearTarget {
  readonly kind: 'linear';
  readonly dimKey: string;
  readonly a: P2;
  readonly b: P2;
  readonly allowAxisSwitch: boolean;
  /** Vertex indices on the active polygon so diagonal edges / 2-point spans can switch between `len{i}`/`dist`, `dx`, and `dy`. */
  readonly pointIndices?: readonly [number, number];
  /** Optional cross-shape measure when pulling out a cross-shape (`xdim:...`) dimension. */
  readonly crossMeasure?: CrossShapeMeasure;
  readonly centroid?: P2;
}

export interface SketchPullOutRadialTarget {
  readonly kind: 'radial';
  readonly dimKey: string;
  readonly center: P2;
  readonly radius: number;
  readonly anchorOnCurve: P2;
  readonly isDiameter: boolean;
}

export type SketchPullOutTarget = SketchPullOutLinearTarget | SketchPullOutRadialTarget;

export interface SketchPullOutDraft {
  readonly target: SketchPullOutTarget;
  readonly startClient: ScreenXY;
  readonly cursorWorld: P2;
  readonly cursorScreen: ScreenXY;
  /** True once pointer drag has crossed the CSS pixel deadzone (`3.5px`). */
  readonly dragged: boolean;
  /** True when user clicked and released without dragging, entering click-move-click placement mode. */
  readonly clickMoveMode: boolean;
  /** Optional first cross-shape anchor so a 2nd click on a different shape in click-move-click upgrades to cross-shape dimension. */
  readonly armAnchorOnClick?: CrossShapeAnchor;
}

export interface ResolveSketchDimensionPressInput {
  readonly sketch: SketchState;
  readonly liveShape: SketchShape | null;
  readonly project: (u: number, v: number) => readonly number[];
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
  readonly anchor: CrossShapeAnchor | null;
  readonly action: CrossShapeDimClickAction;
  readonly hit: SketchViewportPick | null;
}

/**
 * Resolves the pull-out `dimKey` on `pointerdown` in 2D Sketch `Dimension (D)` tool across ALL
 * shape types (Rectangle, Circle, Slot, Closed Polygon, 2-Vertex Curved Loop, Open Line, Arc,
 * and parked shapes in `sketch.done`).
 */
export function resolveSketchDimensionPressKey({
  sketch,
  liveShape,
  project,
  x,
  y,
  scale,
  anchor,
  action,
  hit,
}: ResolveSketchDimensionPressInput): string | null {
  if (sketch.tool !== 'dimension') return null;
  if (action.kind === 'open-single-dim' || action.kind === 'open-cross-dim') {
    return action.dimKey;
  }
  // Direct edge press on ANY Rectangle, Closed Polygon, or Open Line (active or parked in `done`)
  if (anchor?.kind === 'edge') {
    const edgeKey = resolveSingleEdgeDimKey(sketch, anchor);
    if (edgeKey) return edgeKey;
  }
  // Active Slot straight side -> `slot-length`, semicircular end cap -> `slot-width`
  if (liveShape?.kind === 'slot') {
    const part = hitSlotPerimeterPart(liveShape, project, x, y);
    if (part === 'side') return 'slot-length';
    if (part === 'arc') return 'slot-width';
  }
  if (hit) {
    if (hit.kind === 'active-circle') return 'diameter';
    if (hit.kind === 'edge' && !hit.done) return `len${hit.i}`;
    if (
      hit.kind === 'point'
      && !hit.done
      && sketch.picked?.length === 1
      && sketch.picked[0]?.kind === 'point'
      && sketch.picked[0].i !== hit.i
    ) {
      return `dist${sketch.picked[0].i}_${hit.i}`;
    }
    if (hit.kind === 'parked-shape') {
      const prefix = `done:${hit.shapeIndex}:`;
      if (hit.shape.kind === 'circle') return `${prefix}diameter`;
      if (hit.shape.kind === 'slot') {
        const part = hitSlotPerimeterPart(hit.shape, project, x, y);
        return `${prefix}${part === 'arc' ? 'slot-width' : 'slot-length'}`;
      }
      if (hit.anchor?.kind === 'edge') {
        return resolveSingleEdgeDimKey(sketch, hit.anchor);
      }
      if (hit.shape.kind === 'polygon') {
        const curvedIdx = hitCurvedPolygonEdgeIndex(hit.shape, project, x, y, scale);
        if (curvedIdx !== null) return `${prefix}len${curvedIdx}`;
      }
    }
  }
  return null;
}

export interface SketchPullOutPreview {
  readonly orientation: SketchPullOutOrientation;
  readonly resolvedDimKey: string;
  readonly valueMm: number;
  readonly formattedValue: string;
  readonly orientationBadge: '' | 'ΔX' | 'ΔY';
  /** Signed perpendicular/radial offset in CSS pixels along the dimension normal. */
  readonly offsetPx: number;
  /** Signed perpendicular/radial offset in sketch-plane mm (for polygon `len{i}` layout). */
  readonly offsetMm: number;
  readonly linearGeometry?: LinearSpanDimensionGeometry;
  readonly radialGeometry?: ArcRadialLeaderGeometry;
  readonly pillAt: ScreenXY;
}

export const SKETCH_PULLOUT_DEADZONE_PX = 3.5;
const AXIS_EPS = 1e-3;
const MAX_OFFSET_PX = 600;
const MIN_PULLOUT_PX = 14;

/** Enforces the 3–4px CSS pixel deadzone before transitioning a click into a pull-out drag. */
export function hasCrossedPullOutDeadzone(
  startClient: ScreenXY,
  currentClient: ScreenXY,
  deadzonePx = SKETCH_PULLOUT_DEADZONE_PX,
): boolean {
  const dx = currentClient[0] - startClient[0];
  const dy = currentClient[1] - startClient[1];
  return Number.isFinite(dx) && Number.isFinite(dy) && Math.hypot(dx, dy) >= deadzonePx;
}

/**
 * Automatically chooses dimension orientation (`aligned` | `x` | `y`) for a diagonal edge or
 * 2 non-axis-aligned vertices based on cursor pull direction (matching DrawingWorkspace `orientFor`):
 * - Pulled vertically above/below the X-span → `'x'` (horizontal `ΔX` dimension)
 * - Pulled horizontally left/right of the Y-span → `'y'` (vertical `ΔY` dimension)
 * - Pulled diagonally / perpendicular to the segment → `'aligned'` (true Euclidean distance)
 */
export function resolveSketchPullOutOrientation(
  a: P2,
  b: P2,
  cursor: P2,
  allowAxisSwitch: boolean,
): SketchPullOutOrientation {
  if (!allowAxisSwitch) return 'aligned';
  if (![a[0], a[1], b[0], b[1], cursor[0], cursor[1]].every(Number.isFinite)) return 'aligned';
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (dx < AXIS_EPS || dy < AXIS_EPS) return 'aligned';

  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);

  const insideX = cursor[0] >= minX && cursor[0] <= maxX;
  const insideY = cursor[1] >= minY && cursor[1] <= maxY;

  if (insideX && !insideY) return 'x';
  if (insideY && !insideX) return 'y';
  return 'aligned';
}

function fmtPullOutValue(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const rounded = Math.round(v * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function clampOffsetPx(v: number): number {
  if (!Number.isFinite(v)) return 26;
  return Math.max(-MAX_OFFSET_PX, Math.min(MAX_OFFSET_PX, v));
}

function polygonCentroid(poly: Polygon): P2 {
  const n = poly.points.length;
  if (n === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const p of poly.points) {
    sx += p[0];
    sy += p[1];
  }
  return [sx / n, sy / n];
}

function resolveDimKeyForOrientation(
  target: SketchPullOutLinearTarget,
  orientation: SketchPullOutOrientation,
): string {
  if (orientation === 'aligned') return target.dimKey;
  if (target.pointIndices) {
    const [ia, ib] = target.pointIndices;
    const prefix = orientation === 'x' ? 'dx' : 'dy';
    const donePrefix = /^(done:\d+:)/.exec(target.dimKey)?.[1] ?? '';
    return `${donePrefix}${prefix}${ia}_${ib}`;
  }
  if (isCrossShapeDimKey(target.dimKey)) {
    const parts = target.dimKey.split(':');
    if (parts.length >= 2 && (parts[1] === 'aligned' || parts[1] === 'dx' || parts[1] === 'dy')) {
      parts[1] = orientation === 'x' ? 'dx' : 'dy';
      return parts.join(':');
    }
  }
  return target.dimKey;
}

/**
 * Resolves a concrete `SketchPullOutTarget` from a dimension key (`len0`, `rad1`, `width`, `height`,
 * `diameter`, `slot-length`, `slot-width`, `dist0_2`, `dx0_2`, `dy0_2`, `done:i:key`, `xdim:...`)
 * against the current `SketchState`.
 */
export function resolveSketchPullOutTarget(
  sketch: SketchState,
  rawDimKey: string,
): SketchPullOutTarget | null {
  if (!rawDimKey) return null;
  const dimKeyStr: string = rawDimKey;

  if (isCrossShapeDimKey(dimKeyStr)) {
    const m = resolveCrossShapeMeasureFromKey(sketch, dimKeyStr);
    if (!m) return null;
    const dx = Math.abs(m.witnessTo[0] - m.witnessFrom[0]);
    const dy = Math.abs(m.witnessTo[1] - m.witnessFrom[1]);
    return {
      kind: 'linear',
      dimKey: dimKeyStr,
      a: m.witnessFrom,
      b: m.witnessTo,
      allowAxisSwitch: m.mode !== 'perp' && dx > AXIS_EPS && dy > AXIS_EPS,
      crossMeasure: m,
      centroid: [(m.witnessFrom[0] + m.witnessTo[0]) * 0.5, (m.witnessFrom[1] + m.witnessTo[1]) * 0.5],
    };
  }

  let shape: SketchShape | null = sketch.shape;
  let innerKey: string = rawDimKey;
  let keyPrefix = '';
  if (innerKey.startsWith('done:')) {
    const parts = innerKey.slice('done:'.length).split(':');
    const idx = Number(parts[0]);
    const rest = parts.slice(1).join(':');
    const allShapes = getSketchShapes(sketch);
    if (!Number.isSafeInteger(idx) || idx < 0 || idx >= allShapes.length || !rest) return null;
    shape = allShapes[idx] ?? null;
    innerKey = rest;
    keyPrefix = `done:${idx}:`;
  }
  if (!shape) return null;

  if (shape.kind === 'rectangle') {
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const x1 = Math.max(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    const y1 = Math.max(shape.a[1], shape.b[1]);
    const centroid: P2 = [(x0 + x1) * 0.5, (y0 + y1) * 0.5];
    if (innerKey === 'width') {
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}width`,
        a: [x0, y0],
        b: [x1, y0],
        allowAxisSwitch: false,
        centroid,
      };
    }
    if (innerKey === 'height') {
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}height`,
        a: [x1, y0],
        b: [x1, y1],
        allowAxisSwitch: false,
        centroid,
      };
    }
    return null;
  }

  if (shape.kind === 'circle') {
    if (innerKey !== 'diameter') return null;
    return {
      kind: 'radial',
      dimKey: `${keyPrefix}diameter`,
      center: [shape.c[0], shape.c[1]],
      radius: shape.r,
      anchorOnCurve: [shape.c[0] + shape.r * Math.SQRT1_2, shape.c[1] + shape.r * Math.SQRT1_2],
      isDiameter: true,
    };
  }

  if (shape.kind === 'slot') {
    const dx = shape.b[0] - shape.a[0];
    const dy = shape.b[1] - shape.a[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const mid: P2 = [(shape.a[0] + shape.b[0]) * 0.5, (shape.a[1] + shape.b[1]) * 0.5];
    if (innerKey === 'slot-length') {
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}slot-length`,
        a: [shape.a[0], shape.a[1]],
        b: [shape.b[0], shape.b[1]],
        allowAxisSwitch: false,
        centroid: mid,
      };
    }
    if (innerKey === 'slot-width') {
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}slot-width`,
        a: [mid[0] - nx * shape.r, mid[1] - ny * shape.r],
        b: [mid[0] + nx * shape.r, mid[1] + ny * shape.r],
        allowAxisSwitch: false,
        centroid: mid,
      };
    }
    return null;
  }

  if (shape.kind === 'polygon' && shape.points.length >= 2) {
    const normalized = normalizePolygonDimKey(shape, innerKey);
    const n = shape.points.length;
    const centroid = polygonCentroid(shape);

    const edgeMatch = /^(len|rad)(\d+)$/.exec(normalized);
    if (edgeMatch) {
      const idx = Number(edgeMatch[2]);
      if (!Number.isSafeInteger(idx) || idx < 0 || idx >= n) return null;
      const nextIdx = (idx + 1) % n;
      const pa = shape.points[idx];
      const pb = shape.points[nextIdx];
      if (!pa || !pb) return null;
      const bulge = shape.bulges?.[idx] ?? 0;
      if (edgeMatch[1] === 'rad' && Math.abs(bulge) > 1e-6) {
        const arc = arcOf(pa, pb, bulge);
        const t = arc.start + arc.sweep * 0.5;
        return {
          kind: 'radial',
          dimKey: `${keyPrefix}rad${idx}`,
          center: [arc.center[0], arc.center[1]],
          radius: arc.radius,
          anchorOnCurve: [
            arc.center[0] + arc.radius * Math.cos(t),
            arc.center[1] + arc.radius * Math.sin(t),
          ],
          isDiameter: false,
        };
      }
      const dx = Math.abs(pb[0] - pa[0]);
      const dy = Math.abs(pb[1] - pa[1]);
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}len${idx}`,
        a: [pa[0], pa[1]],
        b: [pb[0], pb[1]],
        allowAxisSwitch: dx > AXIS_EPS && dy > AXIS_EPS,
        pointIndices: [idx, nextIdx],
        centroid,
      };
    }

    const ptMatch = /^(dist|dx|dy)(\d+)_(\d+)$/.exec(normalized);
    if (ptMatch) {
      const ia = Number(ptMatch[2]);
      const ib = Number(ptMatch[3]);
      const pa = shape.points[ia];
      const pb = shape.points[ib];
      if (!pa || !pb) return null;
      const dx = Math.abs(pb[0] - pa[0]);
      const dy = Math.abs(pb[1] - pa[1]);
      return {
        kind: 'linear',
        dimKey: `${keyPrefix}${normalized}`,
        a: [pa[0], pa[1]],
        b: [pb[0], pb[1]],
        allowAxisSwitch: dx > AXIS_EPS && dy > AXIS_EPS,
        pointIndices: [ia, ib],
        centroid,
      };
    }

    const cdiaMatch = /^cdia(\d+)$/.exec(normalized);
    if (cdiaMatch) {
      const j = Number(cdiaMatch[1]);
      const c = shape.circles?.[j];
      if (!c) return null;
      return {
        kind: 'radial',
        dimKey: `${keyPrefix}cdia${j}`,
        center: [c.c[0], c.c[1]],
        radius: c.r,
        anchorOnCurve: [c.c[0] + c.r * Math.SQRT1_2, c.c[1] + c.r * Math.SQRT1_2],
        isDiameter: true,
      };
    }

    // Fallback check that dimensionValue exists
    const val = dimensionValue(shape, normalized);
    if (val === null) return null;
  }

  return null;
}

/**
 * Computes the live SVG pull-out preview geometry, orientation, projected value, and signed offset
 * for a 2D sketch dimension following `cursorWorld`.
 */
export function computeSketchPullOutPreview(
  target: SketchPullOutTarget,
  cursorWorld: P2,
  project: (u: number, v: number) => ScreenPt,
): SketchPullOutPreview {
  if (target.kind === 'radial') {
    const cScreen = project(target.center[0], target.center[1]);
    const curScreen = project(cursorWorld[0], cursorWorld[1]);
    const dxW = cursorWorld[0] - target.center[0];
    const dyW = cursorWorld[1] - target.center[1];
    const distW = Math.hypot(dxW, dyW);
    const dirW: P2 = distW > 1e-6
      ? [dxW / distW, dyW / distW]
      : [
          (target.anchorOnCurve[0] - target.center[0]) / (target.radius || 1),
          (target.anchorOnCurve[1] - target.center[1]) / (target.radius || 1),
        ];
    const rimWorld: P2 = [
      target.center[0] + dirW[0] * target.radius,
      target.center[1] + dirW[1] * target.radius,
    ];
    const rimScreen = project(rimWorld[0], rimWorld[1]);
    const pullPx = Math.hypot(curScreen[0] - rimScreen[0], curScreen[1] - rimScreen[1]);
    const dirDot = (curScreen[0] - cScreen[0]) * (rimScreen[0] - cScreen[0])
      + (curScreen[1] - cScreen[1]) * (rimScreen[1] - cScreen[1]);
    const rawOffsetPx = dirDot >= 0 ? Math.max(MIN_PULLOUT_PX, pullPx) : MIN_PULLOUT_PX;
    const offsetPx = clampOffsetPx(rawOffsetPx);
    const leader = computeArcRadialLeader(cScreen, rimScreen, offsetPx);
    const valueMm = target.isDiameter ? target.radius * 2 : target.radius;
    return {
      orientation: 'aligned',
      resolvedDimKey: target.dimKey,
      valueMm,
      formattedValue: `${target.isDiameter ? 'Ø' : 'R'}${fmtPullOutValue(valueMm)}`,
      orientationBadge: '',
      offsetPx,
      offsetMm: Math.max(0, distW - target.radius),
      radialGeometry: leader,
      pillAt: leader.pillAt,
    };
  }

  const orientation = resolveSketchPullOutOrientation(
    target.a,
    target.b,
    cursorWorld,
    target.allowAxisSwitch,
  );
  const resolvedDimKey = resolveDimKeyForOrientation(target, orientation);
  const sa = project(target.a[0], target.a[1]);
  const sb = project(target.b[0], target.b[1]);
  const curScreen = project(cursorWorld[0], cursorWorld[1]);

  let endsWorld: readonly [P2, P2] = [target.a, target.b];
  let valueMm = Math.hypot(target.b[0] - target.a[0], target.b[1] - target.a[1]);
  let orientationBadge: '' | 'ΔX' | 'ΔY' = '';

  if (orientation === 'x') {
    const farY = Math.abs(cursorWorld[1] - target.a[1]) >= Math.abs(cursorWorld[1] - target.b[1])
      ? Math.max(target.a[1], target.b[1])
      : Math.min(target.a[1], target.b[1]);
    const refY = cursorWorld[1] >= Math.max(target.a[1], target.b[1])
      ? Math.max(target.a[1], target.b[1])
      : cursorWorld[1] <= Math.min(target.a[1], target.b[1])
        ? Math.min(target.a[1], target.b[1])
        : farY;
    endsWorld = [[target.a[0], refY], [target.b[0], refY]];
    valueMm = Math.abs(target.b[0] - target.a[0]);
    orientationBadge = 'ΔX';
  } else if (orientation === 'y') {
    const refX = cursorWorld[0] >= Math.max(target.a[0], target.b[0])
      ? Math.max(target.a[0], target.b[0])
      : cursorWorld[0] <= Math.min(target.a[0], target.b[0])
        ? Math.min(target.a[0], target.b[0])
        : Math.max(target.a[0], target.b[0]);
    endsWorld = [[refX, target.a[1]], [refX, target.b[1]]];
    valueMm = Math.abs(target.b[1] - target.a[1]);
    orientationBadge = 'ΔY';
  }

  const e0 = project(endsWorld[0][0], endsWorld[0][1]);
  const e1 = project(endsWorld[1][0], endsWorld[1][1]);
  const centroidScreen = target.centroid
    ? project(target.centroid[0], target.centroid[1])
    : [(e0[0] + e1[0]) * 0.5, (e0[1] + e1[1]) * 0.5] as ScreenPt;

  // Determine the signed pixel offset along the outward normal computed by computeLinearSpanGeometry
  const unitSpan = computeLinearSpanGeometry(sa, sb, centroidScreen, 1, [e0, e1]);
  const outward = unitSpan.outward;
  const midE: ScreenXY = [(e0[0] + e1[0]) * 0.5, (e0[1] + e1[1]) * 0.5];
  const rawSignedPx = (curScreen[0] - midE[0]) * outward[0] + (curScreen[1] - midE[1]) * outward[1];
  const offsetPx = clampOffsetPx(
    Math.abs(rawSignedPx) < MIN_PULLOUT_PX
      ? (rawSignedPx < 0 ? -MIN_PULLOUT_PX : MIN_PULLOUT_PX)
      : rawSignedPx,
  );

  // Convert screen offsetPx to sketch-plane mm along the screen normal
  const segLenWorld = Math.hypot(endsWorld[1][0] - endsWorld[0][0], endsWorld[1][1] - endsWorld[0][1]);
  const segLenPx = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
  const pxPerMm = segLenWorld > 1e-6 && segLenPx > 1e-3 ? segLenPx / segLenWorld : 1;
  // Also orient offsetMm relative to canonical normal `[-u[1], u[0]]` used by SketchLengthLabelLayout
  const ux = segLenPx > 1e-6 ? (e1[0] - e0[0]) / segLenPx : 1;
  const uy = segLenPx > 1e-6 ? (e1[1] - e0[1]) / segLenPx : 0;
  const normalSign = (-uy) * outward[0] + ux * outward[1] < 0 ? -1 : 1;
  const offsetMm = (offsetPx * normalSign) / pxPerMm;

  const linearGeometry = computeLinearSpanGeometry(sa, sb, centroidScreen, offsetPx, [e0, e1]);
  const formattedValue = orientationBadge
    ? `${orientationBadge} ${fmtPullOutValue(valueMm)}`
    : fmtPullOutValue(valueMm);

  return {
    orientation,
    resolvedDimKey,
    valueMm,
    formattedValue,
    orientationBadge,
    offsetPx,
    offsetMm,
    linearGeometry,
    pillAt: linearGeometry.pillAt,
  };
}
