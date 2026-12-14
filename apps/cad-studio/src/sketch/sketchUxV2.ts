import type { SketchNode } from '@barocss/cad-model/doc';
import { detectSketchRegions, profileOf, type P2, type Polygon, type SketchShape, type SketchState, type SketchTool } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool } from './canvasVectorNetwork';
import { applyVertexCornerRadius, rectangleToPolygon } from './vectorNetworkSketch';
import { t, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

/**
 * Pure UX logic for Effortless 2D Sketch Ergonomics (#117):
 * 1. Auto-select & auto-return to Select (V) after drawing primitive shapes (unless Shift / Lock-Tool active)
 * 2. Whisper-quiet 1-line contextual action-hint mapping (EN / KO)
 * 3. Object-Mode direct 4-corner (and Option+Drag 1-corner) Rectangle corner-radius handles + Corner R sync
 * 4. One-click Smart Auto-Region Extrude on overlapping closed shapes
 * 5. Instant post-draw numeric size typing parser (`40 Tab 24 Enter` / `32 Enter`) & live drag size pill
 */

export const PRIMITIVE_AUTO_RETURN_ORIGINS: ReadonlySet<string> = Object.freeze(
  new Set([
    'rectangle-finish',
    'circle-finish',
    'slot-finish',
    'arc-finish',
    'centre-arc-finish',
    'ellipse-finish',
    'text-place',
  ]),
);

export interface PostDrawTransitionInput {
  readonly origin?: string | null;
  readonly tool: SketchTool;
  readonly canvasVectorMode: CanvasVectorTool | null;
  readonly shiftKey?: boolean;
  readonly toolLocked?: boolean;
}

export interface PostDrawTransitionResult {
  readonly shouldReturnToSelect: boolean;
  readonly nextTool: SketchTool;
  readonly nextCanvasMode: CanvasVectorTool | null;
  readonly allowInstantSizing: boolean;
}

/**
 * Keep active 2D draw tools (`Line`, `Rectangle`, `Circle`, `Slot`, `Arc`, `Ellipse`) armed by default
 * across consecutive shapes so users can draw multiple holes or rectangles without being kicked back
 * to `Select` after every single shape. Users exit to `Select` cleanly via `Esc` or `V` (or toggle Lock off).
 */
export const DEFAULT_SKETCH_TOOL_LOCKED = true;

/**
 * After drawing a single primitive shape (`Rect`, `Circle`, `Slot`, `Arc`, `Ellipse`, `Text`),
 * keep the active draw tool armed when `toolLocked` (default `true`) or `Shift` is active,
 * while retaining instant numeric post-draw sizing on Rectangles/Circles.
 * When `toolLocked === false` (unlocked), return to `Select (V)` with the drawn shape selected.
 */
export function resolvePostDrawSketchTransition(input: PostDrawTransitionInput): PostDrawTransitionResult {
  const { origin, tool, canvasVectorMode, shiftKey = false, toolLocked = DEFAULT_SKETCH_TOOL_LOCKED } = input;
  if (canvasVectorMode === 'pen' || canvasVectorMode === 'pencil') {
    return {
      shouldReturnToSelect: false,
      nextTool: tool,
      nextCanvasMode: canvasVectorMode,
      allowInstantSizing: false,
    };
  }
  if (!origin || !PRIMITIVE_AUTO_RETURN_ORIGINS.has(origin)) {
    return {
      shouldReturnToSelect: false,
      nextTool: tool,
      nextCanvasMode: canvasVectorMode,
      allowInstantSizing: false,
    };
  }
  const allowInstantSizing = origin === 'rectangle-finish' || origin === 'circle-finish';
  if (shiftKey || toolLocked) {
    return {
      shouldReturnToSelect: false,
      nextTool: tool,
      nextCanvasMode: canvasVectorMode,
      allowInstantSizing,
    };
  }
  return {
    shouldReturnToSelect: true,
    nextTool: 'select',
    nextCanvasMode: 'select',
    allowInstantSizing,
  };
}

/**
 * Returns true when the sketch currently has an active open `Line` / `Arc` chain in progress
 * (`tool` is `'polygon'` or `'arc'`, `shape` is an open polygon with at least 1 placed point).
 */
export function hasActiveOpenSketchChain(draft: SketchState | null | undefined): boolean {
  if (!draft) return false;
  if (draft.tool !== 'polygon' && draft.tool !== 'arc') return false;
  return draft.shape?.kind === 'polygon' && !draft.shape.closed && draft.shape.points.length >= 1;
}

/**
 * Finishes an active open `Line` / `Arc` chain cleanly while keeping the active draw tool armed:
 * - Deduplicates any trailing zero-length straight vertex (e.g., from double-click on the last vertex).
 * - If at least 2 points remain, commits the settled open polyline into `draft.done` (`pending: false`)
 *   and resets `draft.shape = null` so the next click starts a fresh disconnected chain.
 * - If only 1 dangling point was placed, clears `draft.shape = null` while keeping the tool armed.
 * Returns `null` when no active open chain is present.
 */
export function finishActiveOpenSketchChain(draft: SketchState | null | undefined): SketchState | null {
  if (!hasActiveOpenSketchChain(draft) || !draft || draft.shape?.kind !== 'polygon') return null;
  const poly = draft.shape;
  const pts = [...poly.points];
  const bulges = poly.bulges ? [...poly.bulges] : pts.map(() => 0);
  while (pts.length >= 2) {
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const segBulge = bulges[pts.length - 2] ?? 0;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4 && Math.abs(segBulge) < 1e-6) {
      pts.pop();
      bulges.pop();
    } else {
      break;
    }
  }
  if (pts.length < 2) {
    return {
      ...draft,
      shape: null,
      picked: [],
      editDim: null,
    };
  }
  const settled: Polygon = {
    ...poly,
    points: pts,
    bulges,
    closed: false,
    pending: false,
  };
  return {
    ...draft,
    shape: null,
    done: [...(draft.done ?? []), settled],
    activeOutlineIndex: undefined,
    picked: [],
    editDim: null,
  };
}

export interface SketchContextHintState {
  readonly tool: SketchTool;
  readonly canvasVectorMode: CanvasVectorTool | null;
  readonly selectedCount: number;
  readonly isPathEditing: boolean;
}

export interface SketchContextHintInput extends SketchContextHintState {
  readonly locale: StudioLocale;
}

/** Map the active Sketch tool & selection state to its JSON i18n message key (`sketch.hint.*`). */
export function resolveSketchContextHintKey(input: SketchContextHintState): StudioMessageKey {
  if (input.isPathEditing) return 'sketch.hint.pathEdit';
  if (input.canvasVectorMode === 'pencil') return 'sketch.hint.pencil';
  if (input.canvasVectorMode === 'pen') return 'sketch.hint.pen';
  if (input.canvasVectorMode === 'scale') return 'sketch.hint.scale';
  if (input.canvasVectorMode === 'paint-bucket') return 'sketch.hint.bucket';
  if (input.canvasVectorMode === 'bend') return 'sketch.hint.bend';
  if (input.tool === 'dimension' && input.canvasVectorMode === null) return 'sketch.hint.dimension';
  const isSelect = input.canvasVectorMode === 'select' || (input.canvasVectorMode === null && input.tool === 'select');
  if (isSelect) {
    return input.selectedCount > 0 ? 'sketch.hint.selectSelected' : 'sketch.hint.selectIdle';
  }
  if (input.tool === 'rectangle') return 'sketch.hint.drawRect';
  if (input.tool === 'circle') return 'sketch.hint.drawCircle';
  return 'sketch.hint.drawPrimitive';
}

/** Resolve the whisper-quiet 1-line contextual action hint for the active Sketch state & locale via JSON locale packs. */
export function resolveSketchContextHint(input: SketchContextHintInput): string {
  return t(input.locale, resolveSketchContextHintKey(input));
}

export interface RectObjectCornerHandle {
  readonly cornerIndex: 0 | 1 | 2 | 3;
  readonly cornerPoint: P2;
  readonly handlePoint: P2;
  /** Unit vector pointing diagonally inward toward the rectangle center. */
  readonly inwardBisector: P2;
  readonly maxRadius: number;
}

export type CornerEditableRectShape =
  | Extract<SketchShape, { kind: 'rectangle' }>
  | Polygon;

/** Returns true if a SketchShape is a sharp 4-corner Rectangle (either analytic `rectangle` or settled 4-vertex orthogonal `polygon`). */
export function isSharpFourCornerRect(shape: SketchShape | null | undefined): shape is CornerEditableRectShape {
  if (!shape) return false;
  if (shape.kind === 'rectangle') return true;
  if (shape.kind !== 'polygon' || !shape.closed || shape.points.length !== 4) return false;
  const hasArc = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
  if (hasArc) return false;
  // Verify roughly orthogonal 4-corner quad (handles rotated rectangles too!)
  const pts = shape.points;
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 0.5 || l2 < 0.5) return false;
    const cos = Math.abs((v1x * v2x + v1y * v2y) / (l1 * l2));
    if (cos > 0.15) return false;
  }
  return true;
}

/**
 * Compute 4 subtle inner corner-radius handle positions for a Rectangle selected in Object Mode
 * (supports BOTH analytic `rectangle` AND settled 4-vertex orthogonal `polygon`!).
 */
export function computeRectObjectCornerHandles(
  shape: CornerEditableRectShape,
): readonly RectObjectCornerHandle[] {
  const poly = shape.kind === 'rectangle' ? rectangleToPolygon(shape) : shape;
  if (!poly.closed || poly.points.length !== 4) return [];

  const pts = poly.points;
  const edgeLens = [0, 1, 2, 3].map(i => {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const minSide = Math.min(...edgeLens);
  if (!Number.isFinite(minSide) || minSide < 1) return [];

  const maxRadius = Math.max(0.5, Math.round(minSide * 0.48 * 100) / 100);
  const inset = Math.max(1.2, Math.min(minSide * 0.24, Math.max(2.5, minSide * 0.16)));

  const out: RectObjectCornerHandle[] = [];
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4];
    const curr = pts[i];
    const next = pts[(i + 1) % 4];
    const l1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]) || 1;
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]) || 1;
    const u1x = (prev[0] - curr[0]) / l1;
    const u1y = (prev[1] - curr[1]) / l1;
    const u2x = (next[0] - curr[0]) / l2;
    const u2y = (next[1] - curr[1]) / l2;
    const bx = u1x + u2x;
    const by = u1y + u2y;
    const bLen = Math.hypot(bx, by) || 1;
    const dir: P2 = [bx / bLen, by / bLen];
    out.push({
      cornerIndex: i as 0 | 1 | 2 | 3,
      cornerPoint: [curr[0], curr[1]],
      handlePoint: [curr[0] + dir[0] * inset * Math.SQRT2, curr[1] + dir[1] * inset * Math.SQRT2],
      inwardBisector: dir,
      maxRadius,
    });
  }
  return out;
}

/**
 * Round a Rectangle's corners in Object Mode (works on analytic `rectangle` AND settled 4-vertex `polygon`):
 * - Default (`singleCornerIndex === undefined`): rounds ALL 4 corners simultaneously.
 * - With `⌥+Drag` (`singleCornerIndex !== undefined`): rounds ONLY that 1 corner.
 */
export function applyRectCornerRadius(
  shape: CornerEditableRectShape,
  radiusMm: number,
  singleCornerIndex?: 0 | 1 | 2 | 3,
): { readonly ok: true; readonly shape: SketchShape; readonly appliedRadius: number; readonly cornerCount: number } | { readonly ok: false; readonly reason: string } {
  const poly = shape.kind === 'rectangle' ? rectangleToPolygon(shape) : shape;
  if (!poly.closed || poly.points.length !== 4) {
    return { ok: false, reason: 'Corner rounding requires a closed 4-corner rectangle.' };
  }
  const edgeLens = [0, 1, 2, 3].map(i => {
    const a = poly.points[i];
    const b = poly.points[(i + 1) % 4];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const minSide = Math.min(...edgeLens);
  if (!Number.isFinite(radiusMm) || radiusMm < 0) {
    return { ok: false, reason: 'Corner radius must be >= 0 mm.' };
  }
  if (radiusMm < 0.05) {
    return { ok: true, shape, appliedRadius: 0, cornerCount: singleCornerIndex !== undefined ? 1 : 4 };
  }
  const maxR = Math.max(0.25, Math.round(minSide * 0.48 * 100) / 100);
  const clampedR = Math.round(Math.min(radiusMm, maxR) * 100) / 100;
  const indices: readonly number[] = singleCornerIndex !== undefined ? [singleCornerIndex] : [0, 1, 2, 3];
  const res = applyVertexCornerRadius(poly, indices, clampedR);
  if (!res.ok) {
    return { ok: false, reason: res.reason };
  }
  return {
    ok: true,
    shape: res.shape,
    appliedRadius: clampedR,
    cornerCount: indices.length,
  };
}

/**
 * Apply uniform corner radius to all sharp vertices of a closed Polygon (for Transform Corner R input).
 */
export function applyPolygonAllCornerRadius(
  poly: Polygon,
  radiusMm: number,
): { readonly ok: true; readonly shape: Polygon; readonly appliedRadius: number } | { readonly ok: false; readonly reason: string } {
  if (!poly.closed || poly.points.length < 3) {
    return { ok: false, reason: 'Only closed polygons support Corner R.' };
  }
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    return { ok: false, reason: 'Corner radius must be > 0 mm.' };
  }
  const n = poly.points.length;
  const sharpIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const prevBulge = poly.bulges?.[(i - 1 + n) % n] ?? 0;
    const nextBulge = poly.bulges?.[i] ?? 0;
    if (Math.abs(prevBulge) < 1e-4 && Math.abs(nextBulge) < 1e-4) {
      sharpIndices.push(i);
    }
  }
  if (sharpIndices.length === 0) {
    return { ok: false, reason: 'All corners are already rounded.' };
  }
  const res = applyVertexCornerRadius(poly, sharpIndices, radiusMm);
  if (!res.ok) return { ok: false, reason: res.reason };
  return { ok: true, shape: res.shape, appliedRadius: radiusMm };
}

/** Estimate the current corner radius of a Rectangle (0) or rounded Polygon (mean arc radius, or 0 if sharp). */
export function readShapeCornerRadius(shape: SketchShape | undefined): number | null {
  if (!shape) return null;
  if (shape.kind === 'rectangle') return 0;
  if (shape.kind !== 'polygon' || !shape.closed || shape.points.length < 3) return null;
  const radii: number[] = [];
  const n = shape.points.length;
  for (let i = 0; i < n; i++) {
    const b = shape.bulges?.[i] ?? 0;
    if (Math.abs(b) > 1e-4) {
      const a = shape.points[i];
      const q = shape.points[(i + 1) % n];
      const chord = Math.hypot(q[0] - a[0], q[1] - a[1]);
      const halfSweep = 2 * Math.atan(Math.abs(b));
      const sinHalf = Math.sin(halfSweep);
      if (chord > 1e-5 && sinHalf > 1e-5) {
        radii.push(chord / (2 * sinHalf));
      }
    }
  }
  if (radii.length === 0) return 0;
  const avg = radii.reduce((acc, r) => acc + r, 0) / radii.length;
  return Math.round(avg * 100) / 100;
}

/**
 * Returns true when the sketch has an explicit Paint Bucket region selection OR at least one
 * enclosed planar region extractable by `detectSketchRegions`, even when open cutting curves
 * with dangling spurs are present (#142, #392).
 */
export function hasAutoExtrudableRegion(
  shapes: readonly SketchShape[],
  selectedRegionIds?: readonly string[],
): boolean {
  if (selectedRegionIds && selectedRegionIds.length > 0) return true;
  const nonConst = shapes.filter(
    s => !s.construction && s.kind !== 'text' && s.kind !== 'equation-curve',
  );
  if (nonConst.length === 0) return false;
  return detectSketchRegions(nonConst).length > 0;
}

/**
 * Reconciles Paint Bucket `selectedRegionIds` computed on raw draft shapes against the re-IDed /
 * joined `finishingShapes` produced by `sketchFinishInputs` + `withIds` (#397).
 * Fast-paths when all IDs already match; otherwise maps each selected raw region by closest
 * centroid/interiorPoint (`<= 0.5 mm`) and matching area (`< 5%` relative delta).
 */
export function reconcileSelectedRegionIds(
  rawShapes: readonly SketchShape[],
  finishingShapes: readonly SketchShape[],
  selectedRegionIds: readonly string[] | undefined,
): readonly string[] | undefined {
  if (!selectedRegionIds || selectedRegionIds.length === 0) return undefined;
  const filterEligible = (list: readonly SketchShape[]) =>
    list.filter(s => !s.construction && s.kind !== 'text' && s.kind !== 'equation-curve');

  const finEligible = filterEligible(finishingShapes);
  if (finEligible.length === 0) return selectedRegionIds;
  const finRegions = detectSketchRegions(finEligible);
  if (finRegions.length === 0) return selectedRegionIds;

  const finIdSet = new Set(finRegions.map(r => r.id));
  if (selectedRegionIds.every(id => finIdSet.has(id))) {
    return selectedRegionIds;
  }

  const rawEligible = filterEligible(rawShapes);
  const rawRegions = detectSketchRegions(rawEligible);
  const rawById = new Map(rawRegions.map(r => [r.id, r]));

  const mapped: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedRegionIds) {
    let resolvedId: string | null = null;
    if (finIdSet.has(id)) {
      resolvedId = id;
    } else {
      const raw = rawById.get(id);
      if (raw) {
        let bestId: string | null = null;
        let bestDist = Infinity;
        let bestAreaErr = Infinity;
        for (const cand of finRegions) {
          const areaErr = Math.abs(cand.area - raw.area) / Math.max(cand.area, raw.area, 1);
          if (areaErr >= 0.05) continue;
          const cDist = Math.hypot(cand.centroid[0] - raw.centroid[0], cand.centroid[1] - raw.centroid[1]);
          const iDist = Math.hypot(cand.interiorPoint[0] - raw.interiorPoint[0], cand.interiorPoint[1] - raw.interiorPoint[1]);
          const dist = Math.min(cDist, iDist);
          if (dist > 0.5) continue;
          if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && areaErr < bestAreaErr)) {
            bestDist = dist;
            bestAreaErr = areaErr;
            bestId = cand.id;
          }
        }
        resolvedId = bestId;
      }
    }
    if (resolvedId && !seen.has(resolvedId)) {
      seen.add(resolvedId);
      mapped.push(resolvedId);
    }
  }
  return mapped.length > 0 ? mapped : selectedRegionIds;
}

/**
 * One-Click Smart Auto-Region Profile Resolution (#117):
 * When overlapping closed shapes exist (`Rect + Circle`, etc.) and the user clicks `Extrude (E)` or
 * `Finish` without manually picking `Bucket (B)` regions first, automatically retry `profileOf` with
 * `{ autoRegions: true }` so clean overlapping regions resolve seamlessly instead of refusing with
 * `"Shapes 1 and 2 overlap"`.
 */
export function resolveSmartAutoRegionProfile(
  shapes: readonly SketchShape[],
  parameters: Readonly<Record<string, number>> | undefined,
  opts: {
    readonly allowNested?: boolean;
    readonly selectedRegionIds?: readonly string[];
  } = {},
): { readonly ok: true; readonly node: SketchNode; readonly autoResolvedOverlap: boolean } | { readonly ok: false; readonly error: string } {
  const { allowNested = false, selectedRegionIds } = opts;
  const explicitRegions = selectedRegionIds && selectedRegionIds.length > 0 ? [...selectedRegionIds] : undefined;
  const mutableShapes = [...shapes];
  const initial = profileOf(mutableShapes, parameters, {
    allowNested,
    ...(explicitRegions ? { autoRegions: true, selectedRegionIds: explicitRegions } : {}),
  });
  if (!('error' in initial)) {
    return { ok: true, node: initial.node, autoResolvedOverlap: false };
  }
  if (!explicitRegions) {
    const auto = profileOf(mutableShapes, parameters, { allowNested, autoRegions: true });
    if (!('error' in auto)) {
      return { ok: true, node: auto.node, autoResolvedOverlap: true };
    }
  }
  return { ok: false, error: initial.error };
}

/** Format a compact live cursor size pill while dragging Rectangle / Circle / Slot. */
export function formatLiveDrawSizeLabel(shape: SketchShape | null | undefined): string | null {
  if (!shape) return null;
  if (shape.kind === 'rectangle') {
    const w = Math.abs(shape.b[0] - shape.a[0]);
    const h = Math.abs(shape.b[1] - shape.a[1]);
    if (w < 0.05 && h < 0.05) return null;
    return `${Math.round(w * 10) / 10} × ${Math.round(h * 10) / 10} mm`;
  }
  if (shape.kind === 'circle') {
    const d = shape.r * 2;
    if (d < 0.1) return null;
    return `Ø ${Math.round(d * 10) / 10} mm`;
  }
  if (shape.kind === 'slot') {
    const len = Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]);
    if (len < 0.1) return null;
    return `${Math.round(len * 10) / 10} × ${Math.round(shape.r * 2 * 10) / 10} mm`;
  }
  return null;
}

/** Apply instant post-draw numeric sizing (`W` / `H` for Rect, `Ø D` for Circle) preserving anchor/center. */
export function applyInstantPostDrawSize(
  shape: SketchShape,
  primaryMm: number,
  secondaryMm?: number | null,
): SketchShape | null {
  if (!Number.isFinite(primaryMm) || primaryMm < 0.5) return null;
  if (shape.kind === 'circle') {
    return { ...shape, r: Math.round((primaryMm / 2) * 1000) / 1000 };
  }
  if (shape.kind === 'rectangle') {
    const w = Math.round(primaryMm * 1000) / 1000;
    const curH = Math.abs(shape.b[1] - shape.a[1]);
    const h = secondaryMm !== undefined && secondaryMm !== null && Number.isFinite(secondaryMm) && secondaryMm >= 0.5
      ? Math.round(secondaryMm * 1000) / 1000
      : Math.max(0.5, curH);
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    return { ...shape, a: [x0, y0], b: [x0 + w, y0 + h] };
  }
  return null;
}

/** Check if a freshly drawn shape index is present on `SketchState` (returns its canonical index in `getSketchShapes`). */
export function resolveNewlyDrawnShapeIndex(sketch: SketchState): number | null {
  if (!sketch.shape) return null;
  const doneLen = sketch.done?.length ?? 0;
  if (sketch.activeOutlineIndex !== undefined) {
    return Math.max(0, Math.min(doneLen, sketch.activeOutlineIndex));
  }
  return doneLen;
}
