import { arcOf, bulgeThrough, type P2, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import { ELLIPSE_MIN_RATIO, ellipseError, ellipseShape, normalAngle, reellipse, type EllipseDef } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError, type SplineDef } from '@barocss/cad-model/sketch/spline';
import {
  EPS,
  MIN_DIM_MM,
  ROTATION_SNAP_DEG,
  makeBounds,
  round2,
  type Bounds2D,
  type TransformHandleId,
} from './sketch2dTransformCore';
import { computeSelectionBounds, computeShapeBounds } from './sketch2dBoundsHitTest';

type PolygonRule = NonNullable<Polygon['rules']>[number];
export type HvTransformMode = 'keep' | 'swap' | 'clear';

/**
 * Classifies how horizontal/vertical (`hv`) constraints behave under a 2D rotation or reflection:
 * - Rotation: 0°/180° keeps `hv`, 90°/270° swaps `h <-> v`, oblique angles clear `hv`.
 * - Reflection across axis at `angleDeg`: 0°/90° keeps `hv`, 45°/135° swaps `h <-> v`, oblique axes clear `hv`.
 */
export function classifyHvTransformMode(kind: 'rotate' | 'reflect', angleDeg: number): HvTransformMode {
  if (!Number.isFinite(angleDeg)) return 'clear';
  if (kind === 'rotate') {
    const norm = ((angleDeg % 360) + 360) % 360;
    if (norm < 0.01 || Math.abs(norm - 180) < 0.01 || Math.abs(norm - 360) < 0.01) return 'keep';
    if (Math.abs(norm - 90) < 0.01 || Math.abs(norm - 270) < 0.01) return 'swap';
    return 'clear';
  }
  const twiceNorm = (((2 * angleDeg) % 180) + 180) % 180;
  if (twiceNorm < 0.01 || Math.abs(twiceNorm - 180) < 0.01) return 'keep';
  if (Math.abs(twiceNorm - 90) < 0.01) return 'swap';
  return 'clear';
}

export function transformPolygonHv(
  hv: Polygon['hv'],
  mode: HvTransformMode,
): Polygon['hv'] {
  if (!hv) return undefined;
  if (mode === 'keep') return { h: [...hv.h], v: [...hv.v] };
  if (mode === 'swap') return { h: [...hv.v], v: [...hv.h] };
  return undefined;
}

const AXIS_LOCKED_RULE_KINDS = new Set<PolygonRule['kind']>([
  'dx', 'dy', 'cdx', 'cdy', 'ccdx', 'ccdy', 'cedge', 'cgap', 'adia', 'pcdx', 'pcdy',
]);

const DIMENSIONAL_RULE_KINDS = new Set<PolygonRule['kind']>([
  'fix', 'distance', 'dx', 'dy', 'cdist', 'cdx', 'cdy', 'cedge', 'cgap',
  'ccdist', 'ccdx', 'ccdy', 'adia', 'pcdx', 'pcdy',
]);

const NON_UNIFORM_SCALE_DROP_KINDS = new Set<PolygonRule['kind']>([
  'angle', 'perpendicular', 'equal', 'ctan', 'actan', 'cctan', 'symmetric', 'csym',
]);

/**
 * Updates or strips `Polygon.rules` consistently after a 2D transform so stale `fix`, `distance`,
 * or axis-locked (`dx`/`dy`) rules never remain pinned to pre-transform coordinates (#1620).
 */
export function transformPolygonRules(
  rules: Polygon['rules'],
  opts:
    | { readonly kind: 'translate'; readonly dx: number; readonly dy: number; readonly mapPt: (p: readonly [number, number]) => [number, number] }
    | { readonly kind: 'rotate'; readonly hvMode: HvTransformMode; readonly mapPt: (p: readonly [number, number]) => [number, number] }
    | { readonly kind: 'flip'; readonly mapPt: (p: readonly [number, number]) => [number, number] }
    | { readonly kind: 'scale'; readonly sx: number; readonly sy: number }
    | { readonly kind: 'mirrorCopy'; readonly hvMode: HvTransformMode },
): Polygon['rules'] {
  if (!rules || rules.length === 0) return undefined;
  const out: PolygonRule[] = [];
  for (const rule of rules) {
    if (opts.kind === 'scale') {
      if (DIMENSIONAL_RULE_KINDS.has(rule.kind)) continue;
      if (Math.abs(opts.sx - opts.sy) > 1e-4 && NON_UNIFORM_SCALE_DROP_KINDS.has(rule.kind)) continue;
      out.push(rule);
      continue;
    }
    if (rule.kind === 'fix') {
      if (opts.kind === 'mirrorCopy') continue;
      out.push({ ...rule, at: opts.mapPt(rule.at) });
      continue;
    }
    if (opts.kind === 'translate') {
      if (rule.kind === 'adia' && ((rule.axis === 'y' && Math.abs(opts.dx) > EPS) || (rule.axis === 'x' && Math.abs(opts.dy) > EPS))) {
        continue;
      }
      out.push(rule);
      continue;
    }
    if (opts.kind === 'flip') {
      if (rule.kind === 'adia' || rule.kind === 'cgap' || rule.kind === 'pcdx' || rule.kind === 'pcdy') {
        continue;
      }
      out.push(rule);
      continue;
    }
    // rotate or mirrorCopy
    if (opts.hvMode === 'clear') {
      if (AXIS_LOCKED_RULE_KINDS.has(rule.kind)) continue;
      out.push(rule);
      continue;
    }
    if (opts.hvMode === 'swap') {
      if (rule.kind === 'adia' || rule.kind === 'pcdx' || rule.kind === 'pcdy') continue;
      if (rule.kind === 'dx') { out.push({ ...rule, kind: 'dy' }); continue; }
      if (rule.kind === 'dy') { out.push({ ...rule, kind: 'dx' }); continue; }
      if (rule.kind === 'cdx') { out.push({ ...rule, kind: 'cdy' }); continue; }
      if (rule.kind === 'cdy') { out.push({ ...rule, kind: 'cdx' }); continue; }
      if (rule.kind === 'ccdx') { out.push({ ...rule, kind: 'ccdy' }); continue; }
      if (rule.kind === 'ccdy') { out.push({ ...rule, kind: 'ccdx' }); continue; }
      if (rule.kind === 'cedge') { out.push({ ...rule, axis: rule.axis === 0 ? 1 : 0 }); continue; }
      if (rule.kind === 'cgap') continue;
      out.push(rule);
      continue;
    }
    // hvMode === 'keep' (180° rotation or axis-aligned mirrorCopy)
    if (opts.kind === 'mirrorCopy' && (rule.kind === 'adia' || rule.kind === 'cgap' || rule.kind === 'pcdx' || rule.kind === 'pcdy')) {
      continue;
    }
    out.push(rule);
  }
  return out.length > 0 ? out : undefined;
}

export function rebuildAnalyticEllipse(shape: Polygon, nextDef: EllipseDef): Polygon {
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

export function rebuildAnalyticSpline(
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
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return shape;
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
      const nextRules = transformPolygonRules(shape.rules, { kind: 'translate', dx, dy, mapPt: move });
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
        ...(shape.rules ? { rules: nextRules } : {}),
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
      const nextRules = transformPolygonRules(shape.rules, { kind: 'scale', sx, sy });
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
        ...(shape.rules ? { rules: nextRules } : {}),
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
  if (!Number.isFinite(angleDeg) || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return shape;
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
      const hvMode = classifyHvTransformMode('rotate', angleDeg);
      const nextHv = transformPolygonHv(shape.hv, hvMode);
      const nextRules = transformPolygonRules(shape.rules, { kind: 'rotate', hvMode, mapPt: rot });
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
        ...(shape.hv ? { hv: nextHv } : {}),
        ...(shape.rules ? { rules: nextRules } : {}),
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
        const nextRules = transformPolygonRules(sh.rules, { kind: 'flip', mapPt: flipPt });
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
          ...(sh.rules ? { rules: nextRules } : {}),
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

