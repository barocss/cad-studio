import {
  applyCircularSketchPattern,
  createAssociativeSketchPattern,
  deleteAssociativeSketchPattern,
  explodeAssociativeSketchPattern,
  mirrorSketchShapes,
  recomputeAssociativeMirror,
  rotatePointAround,
  rotateSketchShape,
  syncAssociativeSketchPatterns,
  updateAssociativeSketchPattern,
  withIds,
  type AssociativePatternRefusalCode,
  type AssociativeSketchPatternPatch,
  type CircularAssociativePatternSpec,
  type CircularPatternSpec,
  type LinearAssociativePatternSpec,
  type MirrorAxis2D,
  type P2,
  type Polygon,
  type SketchBezierSegment,
  type SketchMirrorRelation,
  type SketchPatternGroup,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { canonical } from '@barocss/cad-model/doc';
import { ellipseError, reellipse } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError } from '@barocss/cad-model/sketch/spline';
import { applyShapesToSketch, getSketchShapes } from './sketch2dTransformCore';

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
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return stripped;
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
  if (!Number.isFinite(spec.center[0]) || !Number.isFinite(spec.center[1])) {
    return { ok: false, reason: 'Circular pattern center must be finite millimeter coordinates.' };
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

export type AssociativePatternSketchResult =
  | {
      readonly ok: true;
      readonly sketch: SketchState;
      readonly patternId: string;
      readonly addedIndices: readonly number[];
      readonly addedShapes: readonly SketchShape[];
    }
  | {
      readonly ok: false;
      readonly code?: AssociativePatternRefusalCode;
      readonly reason: string;
    };

function resolveActiveIndexInSyncedShapes(
  prevSketch: SketchState,
  prevShapes: readonly SketchShape[],
  nextShapes: readonly SketchShape[],
): number | undefined {
  if (nextShapes.length === 0) return undefined;
  const activeShape = prevSketch.shape;
  if (!activeShape) return undefined;
  const activeId = activeShape.ids?.[0];
  if (activeId) {
    const byId = nextShapes.findIndex(sh => sh.ids?.[0] === activeId);
    if (byId >= 0) return byId;
  }
  const prevIdx = prevShapes.indexOf(activeShape);
  if (prevIdx >= 0) {
    return Math.min(prevIdx, nextShapes.length - 1);
  }
  return nextShapes.length - 1;
}

function attachPatternsToSketch(
  baseSketch: SketchState,
  nextShapes: readonly SketchShape[],
  nextPatterns: readonly SketchPatternGroup[],
  activeIndex: number | undefined,
  opts?: { readonly preserveRegions?: boolean },
): SketchState {
  const withShapes = applyShapesToSketch(baseSketch, nextShapes, activeIndex, opts);
  if (nextPatterns.length > 0) {
    return { ...withShapes, patterns: nextPatterns };
  }
  const { patterns: _removed, ...rest } = withShapes;
  return rest;
}

/**
 * Creates a live associative 2D Linear Pattern (`SketchLinearPatternGroup`) on `sketch`,
 * recording it on `sketch.patterns` so future edits to the source shape(s) automatically
 * re-sync every generated instance.
 */
export function createAssociativeLinearPatternOnSketch(
  sketch: SketchState,
  spec: LinearPatternSpec2D,
): AssociativePatternSketchResult {
  const rawShapes = getSketchShapes(sketch);
  const validIndices = [...new Set(spec.targetIndices.filter(i => Number.isInteger(i) && i >= 0 && i < rawShapes.length))];
  if (validIndices.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const normalizedShapes = withIds(rawShapes);
  const sourceShapeIds = validIndices
    .map(i => normalizedShapes[i]?.ids?.[0])
    .filter((id): id is string => Boolean(id));
  if (sourceShapeIds.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const angle1Deg = Number.isFinite(spec.angleDeg) ? (spec.angleDeg ?? 0) : 0;
  const sdkSpec: LinearAssociativePatternSpec = {
    kind: 'linear',
    sourceShapeIds,
    count1: Math.floor(spec.countX),
    spacing1: spec.spacingX,
    angle1Deg,
    count2: Math.floor(spec.countY),
    spacing2: spec.spacingY,
    angle2Deg: angle1Deg + 90,
  };
  const res = createAssociativeSketchPattern(normalizedShapes, sketch.patterns ?? [], sdkSpec);
  if (!res.ok) {
    return { ok: false, code: res.code, reason: res.reason };
  }
  const created = res.patterns.find(p => p.id === res.patternId);
  const generatedSet = new Set(created?.generatedShapeIds ?? []);
  const addedIndices: number[] = [];
  const addedShapes: SketchShape[] = [];
  res.shapes.forEach((sh, idx) => {
    const id = sh.ids?.[0];
    if (id && generatedSet.has(id)) {
      addedIndices.push(idx);
      addedShapes.push(sh);
    }
  });
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, normalizedShapes, res.shapes)
    ?? (validIndices[0] ?? undefined);
  const nextSketch = attachPatternsToSketch(sketch, res.shapes, res.patterns, activeIdx);
  return {
    ok: true,
    sketch: nextSketch,
    patternId: res.patternId,
    addedIndices,
    addedShapes,
  };
}

/**
 * Creates a live associative 2D Circular Pattern (`SketchCircularPatternGroup`) on `sketch`,
 * recording it on `sketch.patterns` so future edits to the source shape(s) automatically
 * re-sync every generated instance.
 */
export function createAssociativeCircularPatternOnSketch(
  sketch: SketchState,
  spec: CircularPatternUiSpec2D & { readonly rotateInstances?: boolean },
): AssociativePatternSketchResult {
  const rawShapes = getSketchShapes(sketch);
  const validIndices = [...new Set(spec.targetIndices.filter(i => Number.isInteger(i) && i >= 0 && i < rawShapes.length))];
  if (validIndices.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const normalizedShapes = withIds(rawShapes);
  const sourceShapeIds = validIndices
    .map(i => normalizedShapes[i]?.ids?.[0])
    .filter((id): id is string => Boolean(id));
  if (sourceShapeIds.length === 0) {
    return { ok: false, reason: 'Select at least one sketch shape to pattern.' };
  }
  const signedTotalAngle = spec.clockwise && spec.totalAngleDeg > 0
    ? -spec.totalAngleDeg
    : spec.totalAngleDeg;
  const sdkSpec: CircularAssociativePatternSpec = {
    kind: 'circular',
    sourceShapeIds,
    center: [spec.center[0], spec.center[1]],
    count: Math.floor(spec.count),
    totalAngleDeg: signedTotalAngle,
    equalSpacing: spec.equalSpacing ?? true,
    rotateInstances: spec.rotateInstances ?? true,
    ...(spec.skipOrdinals?.length ? { skipIndices: spec.skipOrdinals } : {}),
  };
  const res = createAssociativeSketchPattern(normalizedShapes, sketch.patterns ?? [], sdkSpec);
  if (!res.ok) {
    return { ok: false, code: res.code, reason: res.reason };
  }
  const created = res.patterns.find(p => p.id === res.patternId);
  const generatedSet = new Set(created?.generatedShapeIds ?? []);
  const addedIndices: number[] = [];
  const addedShapes: SketchShape[] = [];
  res.shapes.forEach((sh, idx) => {
    const id = sh.ids?.[0];
    if (id && generatedSet.has(id)) {
      addedIndices.push(idx);
      addedShapes.push(sh);
    }
  });
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, normalizedShapes, res.shapes)
    ?? (validIndices[0] ?? undefined);
  const nextSketch = attachPatternsToSketch(sketch, res.shapes, res.patterns, activeIdx);
  return {
    ok: true,
    sketch: nextSketch,
    patternId: res.patternId,
    addedIndices,
    addedShapes,
  };
}

/**
 * Re-synchronizes all associative 2D sketch patterns on `sketch` after any source-shape edit
 * (drag, inline dimension edit, panel edit, offset, transform, fillet, or delete).
 * Returns the original `sketch` reference unchanged when there are no patterns or nothing changed.
 */
export function syncSketchAssociativePatterns(sketch: SketchState): SketchState {
  const patterns = sketch.patterns;
  if (!patterns || patterns.length === 0) return sketch;
  const shapes = getSketchShapes(sketch);
  const synced = syncAssociativeSketchPatterns(shapes, patterns);
  const shapesUnchanged =
    synced.shapes.length === shapes.length
    && synced.shapes.every((sh, idx) => sh === shapes[idx] || canonical(sh) === canonical(shapes[idx]));
  const patternsUnchanged =
    synced.patterns.length === patterns.length
    && synced.patterns.every((p, idx) => p === patterns[idx] || canonical(p) === canonical(patterns[idx]));
  if (shapesUnchanged && patternsUnchanged) return sketch;
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, shapes, synced.shapes);
  return attachPatternsToSketch(sketch, synced.shapes, synced.patterns, activeIdx, { preserveRegions: true });
}

/**
 * Updates parameters of an existing associative 2D sketch pattern (`count1`, `spacing1`,
 * `angle1Deg`, `count2`, `spacing2`, `count`, `totalAngleDeg`, `center`, `rotateInstances`, etc.)
 * and immediately re-syncs all generated instances.
 */
export function updateSketchAssociativePattern(
  sketch: SketchState,
  patternId: string,
  patch: AssociativeSketchPatternPatch,
):
  | { readonly ok: true; readonly sketch: SketchState; readonly patternId: string }
  | { readonly ok: false; readonly code: AssociativePatternRefusalCode; readonly reason: string } {
  const shapes = getSketchShapes(sketch);
  const res = updateAssociativeSketchPattern(shapes, sketch.patterns ?? [], patternId, patch);
  if (!res.ok) return res;
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, shapes, res.shapes);
  return {
    ok: true,
    sketch: attachPatternsToSketch(sketch, res.shapes, res.patterns, activeIdx),
    patternId: res.patternId,
  };
}

/**
 * Explodes an associative 2D sketch pattern: removes its `SketchPatternGroup` metadata while
 * keeping all generated instances as independent editable 2D shapes.
 */
export function explodeSketchAssociativePattern(
  sketch: SketchState,
  patternId: string,
): { readonly ok: boolean; readonly sketch: SketchState } {
  const shapes = getSketchShapes(sketch);
  const res = explodeAssociativeSketchPattern(shapes, sketch.patterns ?? [], patternId);
  if (!res.exploded) return { ok: false, sketch };
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, shapes, res.shapes);
  return {
    ok: true,
    sketch: attachPatternsToSketch(sketch, res.shapes, res.patterns, activeIdx, { preserveRegions: true }),
  };
}

/**
 * Deletes an associative 2D sketch pattern and (when `deleteInstances !== false`) removes its
 * generated instances while preserving the source shape(s).
 */
export function deleteSketchAssociativePattern(
  sketch: SketchState,
  patternId: string,
  deleteInstances = true,
): { readonly ok: boolean; readonly sketch: SketchState } {
  const shapes = getSketchShapes(sketch);
  const res = deleteAssociativeSketchPattern(shapes, sketch.patterns ?? [], patternId, deleteInstances);
  if (!res.deleted) return { ok: false, sketch };
  const activeIdx = resolveActiveIndexInSyncedShapes(sketch, shapes, res.shapes);
  return {
    ok: true,
    sketch: attachPatternsToSketch(sketch, res.shapes, res.patterns, activeIdx),
  };
}
