import { arcOf, evaluateEquationCurveShape, textShapePreviewOutlines, type P2, type SketchShape } from '@barocss/cad-model/sketch';
import {
  EPS,
  cubicBezierExtremaTs,
  hasPolygonBeziers,
  includeBulgeArcBounds,
  includeCubicBezierBounds,
  makeBounds,
  sampleBulgeArcPoints,
  sampleBezierPoint,
  sampleCubicBezierPoints,
  type Bounds2D,
} from './sketch2dTransformCore';

export function computeShapeBounds(shape: SketchShape): Bounds2D | null {
  switch (shape.kind) {
    case 'circle':
      if (!Number.isFinite(shape.c[0]) || !Number.isFinite(shape.c[1]) || !Number.isFinite(shape.r) || shape.r < 0) return null;
      return makeBounds(
        shape.c[0] - shape.r,
        shape.c[1] - shape.r,
        shape.c[0] + shape.r,
        shape.c[1] + shape.r,
      );
    case 'rectangle':
      if (!Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) || !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1])) return null;
      return makeBounds(shape.a[0], shape.a[1], shape.b[0], shape.b[1]);
    case 'slot': {
      if (!Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) || !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1]) || !Number.isFinite(shape.r) || shape.r < 0) return null;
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
      // Exact analytic cubic Bézier extrema via B'(t) = 0 (#1544)
      if (shape.beziers) {
        const n = shape.points.length;
        const count = shape.closed ? n : n - 1;
        for (let i = 0; i < count; i++) {
          const seg = shape.beziers[i];
          if (!seg) continue;
          const a = shape.points[i];
          const b = shape.points[(i + 1) % n];
          if (!a || !b || !seg.cp1.every(Number.isFinite) || !seg.cp2.every(Number.isFinite)) continue;
          includeCubicBezierBounds(a, seg.cp1, seg.cp2, b, include);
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

export function distToSegment(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

export function pointInPolygon(p: P2, pts: readonly [number, number][]): boolean {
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


export function testSingleShapeHit(sh: SketchShape, point: P2, tolMm: number): boolean {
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
      const hasCurves = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-4)) || hasPolygonBeziers(sh);
      const sampledRing: P2[] | null = sh.closed && hasCurves ? [] : null;
      for (let k = 0; k < segCount; k++) {
        const a = sh.points[k];
        const b = sh.points[(k + 1) % n];
        const bez = sh.beziers?.[k] ?? null;
        const bulge = sh.bulges?.[k] ?? 0;
        if (bez && bez.cp1.every(Number.isFinite) && bez.cp2.every(Number.isFinite)) {
          const bezPts = sampleCubicBezierPoints(a, bez.cp1, bez.cp2, b, 24);
          for (let s = 0; s < bezPts.length - 1; s++) {
            if (distToSegment(point, bezPts[s], bezPts[s + 1]) <= tolMm) return true;
            if (sampledRing) sampledRing.push(bezPts[s]);
          }
        } else if (Math.abs(bulge) > 1e-4) {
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
export function testSingleShapeBoundaryHit(sh: SketchShape, point: P2, tolMm: number): boolean {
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
        const bez = sh.beziers?.[k];
        if (bez) {
          let prev: P2 = a;
          const steps = 24;
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const u = 1 - t;
            const cur: P2 = [
              u * u * u * a[0] + 3 * u * u * t * bez.cp1[0] + 3 * u * t * t * bez.cp2[0] + t * t * t * b[0],
              u * u * u * a[1] + 3 * u * u * t * bez.cp1[1] + 3 * u * t * t * bez.cp2[1] + t * t * t * b[1],
            ];
            if (distToSegment(point, prev, cur) <= tolMm) return true;
            prev = cur;
          }
          continue;
        }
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

