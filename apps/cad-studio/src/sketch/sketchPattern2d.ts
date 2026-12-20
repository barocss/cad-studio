import {
  applyCircularSketchPattern,
  mirrorSketchShapes,
  recomputeAssociativeMirror,
  rotatePointAround,
  rotateSketchShape,
  withIds,
  type CircularPatternSpec,
  type MirrorAxis2D,
  type P2,
  type Polygon,
  type SketchBezierSegment,
  type SketchMirrorRelation,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import { ellipseError, reellipse } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError } from '@barocss/cad-model/sketch/spline';

export type SketchPatternMode2D = 'linear' | 'circular';

export interface LinearPatternSpec2D {
  readonly targetIndices: readonly number[];
  readonly countX: number;
  readonly countY: number;
  readonly spacingX: number;
  readonly spacingY: number;
  readonly angleDeg?: number;
}

export interface CircularPatternUiSpec2D {
  readonly targetIndices: readonly number[];
  readonly center: P2;
  readonly count: number;
  readonly totalAngleDeg: number;
  readonly equalSpacing?: boolean;
  readonly clockwise?: boolean;
  readonly skipOrdinals?: readonly number[];
}

export type SketchPatternResult2D =
  | {
      readonly ok: true;
      readonly shapes: SketchShape[];
      readonly addedIndices: number[];
      readonly addedShapes: SketchShape[];
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

function round3(n: number): number {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

function stripShapeIds<T extends SketchShape>(shape: T): T {
  const clone = { ...shape } as Record<string, unknown>;
  delete clone.ids;
  if ('circleIds' in clone) delete clone.circleIds;
  return clone as T;
}

/**
 * Translates any `SketchShape` analytically by `(dx, dy)` mm while preserving exact `Circle`,
 * `Rectangle`, `Slot`, `Polygon` (`bulges` & `beziers`), `Bezier`, and `Text` definitions.
 */
export function translateShapeExact(shape: SketchShape, dx: number, dy: number): SketchShape {
  const stripped = stripShapeIds(shape);
  if (stripped.kind === 'circle') {
    return {
      ...stripped,
      c: [round3(stripped.c[0] + dx), round3(stripped.c[1] + dy)],
    };
  }
  if (stripped.kind === 'rectangle') {
    return {
      ...stripped,
      a: [round3(stripped.a[0] + dx), round3(stripped.a[1] + dy)],
      b: [round3(stripped.b[0] + dx), round3(stripped.b[1] + dy)],
    };
  }
  if (stripped.kind === 'slot') {
    return {
      ...stripped,
      a: [round3(stripped.a[0] + dx), round3(stripped.a[1] + dy)],
      b: [round3(stripped.b[0] + dx), round3(stripped.b[1] + dy)],
    };
  }
  if (stripped.kind === 'bezier') {
    return {
      ...stripped,
      poles: stripped.poles.map(p => [round3(p[0] + dx), round3(p[1] + dy)] as [number, number]),
    };
  }
  if (stripped.kind === 'text') {
    return {
      ...stripped,
      at: [round3(stripped.at[0] + dx), round3(stripped.at[1] + dy)],
    };
  }
  if (stripped.kind === 'polygon') {
    const nextBeziers: (SketchBezierSegment | null)[] | undefined = stripped.beziers
      ? stripped.beziers.map(seg =>
          seg
            ? {
                cp1: [round3(seg.cp1[0] + dx), round3(seg.cp1[1] + dy)],
                cp2: [round3(seg.cp2[0] + dx), round3(seg.cp2[1] + dy)],
              }
            : null,
        )
      : undefined;
    const nextCircles = stripped.circles?.map(c => ({
      ...c,
      c: [round3(c.c[0] + dx), round3(c.c[1] + dy)] as [number, number],
    }));
    if (stripped.ellipse) {
      const nextEllipse = {
        ...stripped.ellipse,
        center: [round3(stripped.ellipse.center[0] + dx), round3(stripped.ellipse.center[1] + dy)] as [number, number],
      };
      if (ellipseError(nextEllipse) === null) {
        const rebuilt = reellipse(stripped, nextEllipse);
        return {
          ...rebuilt,
          ...(stripped.fromEllipse ? { fromEllipse: true } : {}),
          ...(stripped.construction ? { construction: true } : {}),
          ...(nextCircles ? { circles: nextCircles } : {}),
        };
      }
    }
    if (stripped.spline) {
      const nextSpline = {
        ...stripped.spline,
        fit: stripped.spline.fit.map((p: [number, number]) => [round3(p[0] + dx), round3(p[1] + dy)] as [number, number]),
      };
      if (splineEditError(nextSpline) === null) {
        const rebuilt = respline(stripped, nextSpline);
        return {
          ...rebuilt,
          ...(stripped.fromSpline ? { fromSpline: true } : {}),
          ...(stripped.construction ? { construction: true } : {}),
          ...(nextCircles ? { circles: nextCircles } : {}),
        };
      }
    }
    const poly: Polygon = {
      ...stripped,
      points: stripped.points.map(p => [round3(p[0] + dx), round3(p[1] + dy)]),
      ...(nextBeziers ? { beziers: nextBeziers } : {}),
      ...(nextCircles ? { circles: nextCircles } : {}),
    };
    return poly;
  }
  return stripped;
}

/**
 * Applies an analytic 2D Linear Pattern (`Nx × Ny` grid along `angleDeg`) to the selected shapes.
 */
export function applyLinearSketchPattern2D(
  shapes: readonly SketchShape[],
  spec: LinearPatternSpec2D,
): SketchPatternResult2D {
  const validIndices = [...new Set(spec.targetIndices.filter(i => i >= 0 && i < shapes.length))];
  if (validIndices.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const nx = Math.floor(spec.countX);
  const ny = Math.floor(spec.countY);
  if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 1 || ny < 1 || (nx === 1 && ny === 1)) {
    return { ok: false, reason: 'Pattern count must produce at least 2 instances (e.g. 3 × 1 or 2 × 2).' };
  }
  if (nx * ny > 256) {
    return { ok: false, reason: 'Pattern count exceeds 256 instances.' };
  }
  if (!Number.isFinite(spec.spacingX) || !Number.isFinite(spec.spacingY)) {
    return { ok: false, reason: 'Pattern spacing must be a finite millimeter value.' };
  }
  if ((nx > 1 && Math.abs(spec.spacingX) < 1e-4) || (ny > 1 && Math.abs(spec.spacingY) < 1e-4)) {
    return { ok: false, reason: 'Pattern spacing along active axes must be non-zero.' };
  }

  const rad = ((spec.angleDeg ?? 0) * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const rawGenerated: SketchShape[] = [];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (ix === 0 && iy === 0) continue;
      const localDx = ix * spec.spacingX;
      const localDy = iy * spec.spacingY;
      const dx = localDx * cosA - localDy * sinA;
      const dy = localDx * sinA + localDy * cosA;
      for (const srcIdx of validIndices) {
        rawGenerated.push(translateShapeExact(shapes[srcIdx], dx, dy));
      }
    }
  }

  const baseLen = shapes.length;
  const finalized = withIds([...shapes, ...rawGenerated]);
  const addedShapes = finalized.slice(baseLen);
  const addedIndices = addedShapes.map((_, k) => baseLen + k);

  return {
    ok: true,
    shapes: finalized,
    addedIndices,
    addedShapes,
  };
}

/**
 * Applies an analytic 2D Circular Pattern around `spec.center` delegating directly to
 * `@barocss/cad-model/sketch`'s `applyCircularSketchPattern` (with automatic fallback for
 * shapes lacking pre-assigned `ids` via `withIds` / `rotateSketchShape`).
 */
export function applyCircularSketchPattern2D(
  shapes: readonly SketchShape[],
  spec: CircularPatternUiSpec2D,
): SketchPatternResult2D {
  const validIndices = [...new Set(spec.targetIndices.filter(i => i >= 0 && i < shapes.length))];
  if (validIndices.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const count = Math.floor(spec.count);
  if (!Number.isFinite(count) || count < 2 || count > 256) {
    return { ok: false, reason: 'Circular pattern count must be between 2 and 256.' };
  }
  if (!Number.isFinite(spec.totalAngleDeg) || Math.abs(spec.totalAngleDeg) < 1 || Math.abs(spec.totalAngleDeg) > 360) {
    return { ok: false, reason: 'Total angle must be between 1° and 360°.' };
  }

  const normalizedShapes = withIds(shapes);
  const seedIds: string[] = [];
  for (const idx of validIndices) {
    const sh = normalizedShapes[idx];
    if (sh?.ids && sh.ids[0]) {
      seedIds.push(sh.ids[0]);
    }
  }

  if (seedIds.length === validIndices.length && seedIds.length > 0) {
    const sdkSpec: CircularPatternSpec = {
      seedIds,
      center: [spec.center[0], spec.center[1]],
      count,
      totalAngleDeg: Math.abs(spec.totalAngleDeg),
      equalSpacing: spec.equalSpacing ?? true,
      clockwise: spec.clockwise ?? spec.totalAngleDeg < 0,
      ...(spec.skipOrdinals?.length ? { skipOrdinals: spec.skipOrdinals } : {}),
    };
    const res = applyCircularSketchPattern(normalizedShapes, sdkSpec);
    if (res.ok) {
      const baseLen = normalizedShapes.length;
      const addedShapes = res.shapes.slice(baseLen);
      const addedIndices = addedShapes.map((_, k) => baseLen + k);
      return {
        ok: true,
        shapes: [...res.shapes],
        addedIndices,
        addedShapes,
      };
    }
  }

  const totalSpan = Math.abs(spec.totalAngleDeg);
  const fullCircle = Math.abs(totalSpan - 360) < 1e-4;
  const stepDeg = fullCircle ? 360 / count : totalSpan / (count - 1);
  const sign = (spec.clockwise ?? spec.totalAngleDeg < 0) ? -1 : 1;
  const skipSet = new Set(spec.skipOrdinals ?? []);

  const rawGenerated: SketchShape[] = [];
  for (let ord = 1; ord < count; ord++) {
    if (skipSet.has(ord)) continue;
    const rad = ((sign * stepDeg * ord) * Math.PI) / 180;
    for (const srcIdx of validIndices) {
      const src = normalizedShapes[srcIdx];
      let rotated: SketchShape;
      if (src.kind === 'text') {
        const nextAt = rotatePointAround(src.at, spec.center, rad);
        rotated = {
          ...stripShapeIds(src),
          at: [round3(nextAt[0]), round3(nextAt[1])],
          angle: round3((src.angle ?? 0) + (rad * 180) / Math.PI),
        };
      } else {
        rotated = stripShapeIds(rotateSketchShape(src, spec.center, rad));
      }
      rawGenerated.push(rotated);
    }
  }

  if (rawGenerated.length === 0) {
    return { ok: false, reason: 'All circular pattern instances were skipped.' };
  }

  const baseLen = normalizedShapes.length;
  const finalized = withIds([...normalizedShapes, ...rawGenerated]);
  const addedShapes = finalized.slice(baseLen);
  const addedIndices = addedShapes.map((_, k) => baseLen + k);

  return {
    ok: true,
    shapes: finalized,
    addedIndices,
    addedShapes,
  };
}

export function applyAssociativeMirror2D(
  shapes: readonly SketchShape[],
  targetIndices: readonly number[],
  axis: MirrorAxis2D,
):
  | {
      readonly ok: true;
      readonly shapes: SketchShape[];
      readonly addedIndices: readonly number[];
      readonly relations: readonly SketchMirrorRelation[];
    }
  | { readonly ok: false; readonly reason: string } {
  const valid = [...new Set(targetIndices.filter(i => i >= 0 && i < shapes.length))];
  if (valid.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to mirror.' };
  }
  const res = mirrorSketchShapes(shapes, {
    axis,
    shapeIndices: valid,
    copy: true,
  });
  if ('error' in res) {
    return { ok: false, reason: res.error };
  }
  return {
    ok: true,
    shapes: res.shapes,
    addedIndices: res.mirroredIndices,
    relations: res.relations,
  };
}

export function syncAssociativeMirrorsOnShapes(
  shapes: readonly SketchShape[],
  relations: readonly SketchMirrorRelation[],
): {
  readonly shapes: readonly SketchShape[];
  readonly activeRelations: readonly SketchMirrorRelation[];
} {
  if (relations.length === 0) {
    return { shapes, activeRelations: relations };
  }
  let current: SketchShape[] = [...shapes];
  const activeRelations: SketchMirrorRelation[] = [];
  for (const rel of relations) {
    if (
      rel.sourceShapeIndex < 0 ||
      rel.sourceShapeIndex >= current.length ||
      rel.mirroredShapeIndex < 0 ||
      rel.mirroredShapeIndex >= current.length ||
      rel.sourceShapeIndex === rel.mirroredShapeIndex
    ) {
      continue;
    }
    const updated = recomputeAssociativeMirror(current, rel);
    if (!('error' in updated)) {
      current = updated.shapes;
      activeRelations.push(rel);
    }
  }
  return { shapes: current, activeRelations };
}
