import type { SketchNode } from '@barocss/cad-model/doc';
import { arcOf, detectSketchRegions, explodeSketchTextShape, profileOf, sketchTextShapeError, type P2, type Polygon, type SketchShape, type SketchState, type SketchTool } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool } from './canvasVectorNetwork';
import { applyVertexCornerRadius, collectSketchRegions, rectangleToPolygon } from './vectorNetworkSketch';
import { t, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import { srT } from './sketchReasonI18n';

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
  const allowInstantSizing = origin === 'rectangle-finish' || origin === 'circle-finish' || origin === 'slot-finish';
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
 * Returns true when the sketch currently has an active open `Line` / `Arc` / `Spline` chain in progress
 * (`tool` is `'polygon'` or `'arc'` with at least 1 placed point, or `'spline'` with at least 2 fit points).
 */
export function hasActiveOpenSketchChain(draft: SketchState | null | undefined): boolean {
  if (!draft) return false;
  if (draft.tool === 'spline') {
    return draft.shape?.kind === 'polygon' && !draft.shape.closed && Boolean(draft.shape.spline) && (draft.shape.spline?.fit.length ?? 0) >= 2;
  }
  if (draft.tool !== 'polygon' && draft.tool !== 'arc') return false;
  return draft.shape?.kind === 'polygon' && !draft.shape.closed && draft.shape.points.length >= 1;
}

/**
 * Finishes an active open `Line` / `Arc` / `Spline` chain cleanly while keeping the active draw tool armed:
 * - For `spline`, preserves the exact fit points (`fromSpline: true`, `spline: { fit, closed: false }`) and commits into `draft.done`.
 * - For `polygon`/`arc`, deduplicates any trailing zero-length straight vertex (e.g., from double-click on the last vertex).
 * - If at least 2 points remain, commits the settled open path into `draft.done` (`pending: false`)
 *   and resets `draft.shape = null` so the next click starts a fresh disconnected chain.
 * - If only 1 dangling point was placed, clears `draft.shape = null` while keeping the tool armed.
 * Returns `null` when no active open chain is present.
 */
export function finishActiveOpenSketchChain(draft: SketchState | null | undefined): SketchState | null {
  if (!hasActiveOpenSketchChain(draft) || !draft || draft.shape?.kind !== 'polygon') return null;
  const poly = draft.shape;
  if (draft.tool === 'spline' && poly.spline) {
    const settledSpline: Polygon = {
      ...poly,
      closed: false,
      fromSpline: true,
      pending: false,
      spline: {
        ...poly.spline,
        fit: [...poly.spline.fit],
        closed: false,
      },
    };
    return {
      ...draft,
      shape: null,
      done: [...(draft.done ?? []), settledSpline],
      activeOutlineIndex: undefined,
      picked: [],
      editDim: null,
    };
  }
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

/**
 * Returns true when an active open `Line` / `Arc` chain can be closed into a valid loop
 * (`>= 3` distinct vertices, OR `2` distinct vertices with at least one non-zero arc bulge per AGENTS.md Rule #2).
 */
export function canCloseActiveOpenSketchChain(draft: SketchState | null | undefined): boolean {
  if (!hasActiveOpenSketchChain(draft) || !draft || draft.shape?.kind !== 'polygon') return false;
  const pts = [...draft.shape.points];
  const bulges = draft.shape.bulges ? [...draft.shape.bulges] : pts.map(() => 0);
  while (pts.length >= 2) {
    const a = pts[pts.length - 2]!;
    const b = pts[pts.length - 1]!;
    const segBulge = bulges[pts.length - 2] ?? 0;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4 && Math.abs(segBulge) < 1e-6) {
      pts.pop();
      bulges.pop();
    } else {
      break;
    }
  }
  if (
    pts.length >= 3
    && Math.hypot(pts[pts.length - 1]![0] - pts[0]![0], pts[pts.length - 1]![1] - pts[0]![1]) < 1e-4
  ) {
    pts.pop();
    bulges.pop();
  }
  const hasBulge = bulges.some(b => Math.abs(b) > 1e-6);
  return pts.length >= 3 || (pts.length === 2 && hasBulge);
}

/**
 * Closes an active open `Line` / `Arc` chain back to its first vertex (`closed: true`),
 * settling it into `draft.done` while keeping the active draw tool armed.
 */
export function closeActiveOpenSketchChain(draft: SketchState | null | undefined): SketchState | null {
  if (!canCloseActiveOpenSketchChain(draft) || !draft || draft.shape?.kind !== 'polygon') return null;
  const poly = draft.shape;
  const pts = [...poly.points];
  const bulges = poly.bulges ? [...poly.bulges] : pts.map(() => 0);
  while (pts.length >= 2) {
    const a = pts[pts.length - 2]!;
    const b = pts[pts.length - 1]!;
    const segBulge = bulges[pts.length - 2] ?? 0;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4 && Math.abs(segBulge) < 1e-6) {
      pts.pop();
      bulges.pop();
    } else {
      break;
    }
  }
  if (
    pts.length >= 3
    && Math.hypot(pts[pts.length - 1]![0] - pts[0]![0], pts[pts.length - 1]![1] - pts[0]![1]) < 1e-4
  ) {
    const closingBulge = bulges[pts.length - 2] ?? 0;
    pts.pop();
    bulges.pop();
    if (bulges.length > 0) bulges[bulges.length - 1] = closingBulge;
  } else if (bulges.length >= pts.length) {
    bulges[pts.length - 1] = 0;
  }
  const hasBulge = bulges.some(b => Math.abs(b) > 1e-6);
  const closedPoly: Polygon = {
    ...poly,
    points: pts,
    ...(hasBulge ? { bulges } : { bulges: undefined }),
    closed: true,
    pending: false,
  };
  return {
    ...draft,
    shape: null,
    done: [...(draft.done ?? []), closedPoly],
    activeOutlineIndex: undefined,
    picked: [],
    editDim: null,
  };
}

/**
 * Pure analytic Center-to-Corner Rectangle builder:
 * - Without locked width/height: `cursor` defines a corner around `center`, producing a symmetric
 *   rectangle `[centerX - |dx|, centerY - |dy|]` to `[centerX + |dx|, centerY + |dy|]`.
 * - With locked full `width` and/or `height` (precision numeric input): centers the exact
 *   `width × height` dimensions on `center`.
 */
export function computeCenterRectangleFromAnchor(
  center: P2,
  cursor: P2,
  lockedSize?: {
    readonly width?: number;
    readonly height?: number;
    readonly expressions?: Readonly<Record<string, string>>;
  },
): Extract<SketchShape, { kind: 'rectangle' }> {
  const r6 = (v: number) => {
    const val = Math.round(v * 1e6) / 1e6;
    return Object.is(val, -0) ? 0 : val;
  };
  const halfW = lockedSize?.width !== undefined && lockedSize.width > 0
    ? lockedSize.width * 0.5
    : Math.abs(cursor[0] - center[0]);
  const halfH = lockedSize?.height !== undefined && lockedSize.height > 0
    ? lockedSize.height * 0.5
    : Math.abs(cursor[1] - center[1]);
  const exprs = lockedSize?.expressions && Object.keys(lockedSize.expressions).length > 0
    ? { ...lockedSize.expressions }
    : undefined;
  return {
    kind: 'rectangle',
    a: [r6(center[0] - halfW), r6(center[1] - halfH)],
    b: [r6(center[0] + halfW), r6(center[1] + halfH)],
    ...(exprs ? { expressions: exprs } : {}),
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
    return { ok: false, reason: srT('sketch.reason.rectCornerNeedClosed') };
  }
  const edgeLens = [0, 1, 2, 3].map(i => {
    const a = poly.points[i];
    const b = poly.points[(i + 1) % 4];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const minSide = Math.min(...edgeLens);
  if (!Number.isFinite(radiusMm) || radiusMm < 0) {
    return { ok: false, reason: srT('sketch.reason.cornerRadiusNonNegative') };
  }
  if (radiusMm < 0.05) {
    return { ok: true, shape, appliedRadius: 0, cornerCount: singleCornerIndex !== undefined ? 1 : 4 };
  }
  if (!Number.isFinite(minSide) || minSide < 0.52) {
    return { ok: false, reason: srT('sketch.reason.rectCornerTooShort') };
  }
  const maxR = Math.round(minSide * 0.48 * 100) / 100;
  if (maxR < 0.25) {
    return { ok: false, reason: srT('sketch.reason.rectCornerTooShort') };
  }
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
 * Analytically reconstructs straight-flanked tangent corner fillet arcs back into their
 * exact sharp corner vertices so existing Corner R values can be cleanly re-edited (e.g. R4 -> R2 or R0) (#697, #731).
 */
function unroundStraightTangentCornerArcs(poly: Polygon): { readonly poly: Polygon; readonly unroundedCount: number } {
  const n = poly.points.length;
  if (!poly.closed || n < 4 || !poly.bulges) return { poly, unroundedCount: 0 };
  const dropSet = new Set<number>();
  const replaceAt = new Map<number, [number, number]>();

  for (let i = 0; i < n; i++) {
    const b = poly.bulges[i] ?? 0;
    if (!Number.isFinite(b) || Math.abs(b) <= 1e-4 || Math.abs(b) >= 0.999) continue;
    const prevIdx = (i - 1 + n) % n;
    const nextIdx = (i + 1) % n;
    const afterIdx = (i + 2) % n;
    if (Math.abs(poly.bulges[prevIdx] ?? 0) > 1e-4 || Math.abs(poly.bulges[nextIdx] ?? 0) > 1e-4) continue;
    const p0 = poly.points[prevIdx];
    const a = poly.points[i];
    const q = poly.points[nextIdx];
    const p3 = poly.points[afterIdx];
    const d1x = a[0] - p0[0];
    const d1y = a[1] - p0[1];
    const d2x = p3[0] - q[0];
    const d2y = p3[1] - q[1];
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    if (!Number.isFinite(l1) || !Number.isFinite(l2) || l1 < 1e-4 || l2 < 1e-4) continue;
    const u1x = d1x / l1;
    const u1y = d1y / l1;
    const u2x = d2x / l2;
    const u2y = d2y / l2;
    const arc = arcOf([a[0], a[1]], [q[0], q[1]], b);
    if (!arc || !Number.isFinite(arc.radius) || arc.radius <= 1e-4) continue;
    const rAx = (a[0] - arc.center[0]) / arc.radius;
    const rAy = (a[1] - arc.center[1]) / arc.radius;
    const rBx = (q[0] - arc.center[0]) / arc.radius;
    const rBy = (q[1] - arc.center[1]) / arc.radius;
    if (Math.abs(u1x * rAx + u1y * rAy) > 0.08 || Math.abs(u2x * rBx + u2y * rBy) > 0.08) continue;
    const det = u1x * u2y - u1y * u2x;
    if (Math.abs(det) < 1e-4) continue;
    const dx = q[0] - a[0];
    const dy = q[1] - a[1];
    const t = (dx * u2y - dy * u2x) / det;
    const s = (u1x * dy - u1y * dx) / det;
    if (!Number.isFinite(t) || !Number.isFinite(s) || t <= 1e-4 || s <= 1e-4 || t > arc.radius * 20 || s > arc.radius * 20) {
      continue;
    }
    const px = Math.round((a[0] + t * u1x) * 1e6) / 1e6;
    const py = Math.round((a[1] + t * u1y) * 1e6) / 1e6;
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    replaceAt.set(i, [px, py]);
    dropSet.add(nextIdx);
  }

  if (replaceAt.size === 0) return { poly, unroundedCount: 0 };

  const nextPoints: [number, number][] = [];
  const nextBulges: number[] = [];
  for (let k = 0; k < n; k++) {
    if (dropSet.has(k)) continue;
    const rep = replaceAt.get(k);
    if (rep) {
      nextPoints.push(rep);
      nextBulges.push(0);
    } else {
      nextPoints.push([poly.points[k][0], poly.points[k][1]]);
      nextBulges.push(poly.bulges[k] ?? 0);
    }
  }
  if (nextPoints.length < 3) return { poly, unroundedCount: 0 };

  const rebuilt: Polygon = {
    ...poly,
    points: nextPoints,
    bulges: nextBulges,
    lengths: undefined,
    radii: undefined,
    tangents: undefined,
    equalRadii: undefined,
    concentric: undefined,
    hv: undefined,
    rules: undefined,
    ids: undefined,
  };
  return { poly: rebuilt, unroundedCount: replaceAt.size };
}

/**
 * Apply uniform corner radius to all corners of a closed Polygon (for Transform Corner R input).
 * Re-edits existing straight-flanked tangent corner fillets cleanly (including R4 -> R2 and R4 -> R0) (#697, #731).
 */
export function applyPolygonAllCornerRadius(
  poly: Polygon,
  radiusMm: number,
): { readonly ok: true; readonly shape: Polygon; readonly appliedRadius: number } | { readonly ok: false; readonly reason: string } {
  if (!poly.closed || poly.points.length < 3) {
    return { ok: false, reason: srT('sketch.reason.polyCornerClosedOnly') };
  }
  if (!Number.isFinite(radiusMm) || radiusMm < 0) {
    return { ok: false, reason: srT('sketch.reason.cornerRadiusNonNegative') };
  }
  const { poly: basePoly, unroundedCount } = unroundStraightTangentCornerArcs(poly);
  if (radiusMm < 0.05) {
    if (unroundedCount > 0) {
      return { ok: true, shape: basePoly, appliedRadius: 0 };
    }
    return { ok: true, shape: poly, appliedRadius: 0 };
  }
  const n = basePoly.points.length;
  const sharpIndices: number[] = [];
  let minSharpEdge = Infinity;
  for (let i = 0; i < n; i++) {
    const prevIdx = (i - 1 + n) % n;
    const nextIdx = (i + 1) % n;
    const prevBulge = basePoly.bulges?.[prevIdx] ?? 0;
    const nextBulge = basePoly.bulges?.[i] ?? 0;
    if (Math.abs(prevBulge) < 1e-4 && Math.abs(nextBulge) < 1e-4) {
      const prev = basePoly.points[prevIdx];
      const curr = basePoly.points[i];
      const next = basePoly.points[nextIdx];
      const l1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
      const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
      if (Number.isFinite(l1) && Number.isFinite(l2) && l1 >= 0.52 && l2 >= 0.52) {
        sharpIndices.push(i);
        minSharpEdge = Math.min(minSharpEdge, l1, l2);
      }
    }
  }
  if (sharpIndices.length === 0) {
    return { ok: false, reason: srT('sketch.reason.polyCornerNoneAvailable') };
  }
  const maxR = Math.round(minSharpEdge * 0.48 * 100) / 100;
  if (!Number.isFinite(maxR) || maxR < 0.25) {
    return { ok: false, reason: srT('sketch.reason.polyCornerTooShort') };
  }
  const clampedR = Math.round(Math.min(radiusMm, maxR) * 100) / 100;
  const res = applyVertexCornerRadius(basePoly, sharpIndices, clampedR);
  if (!res.ok) return { ok: false, reason: res.reason };
  return { ok: true, shape: res.shape, appliedRadius: clampedR };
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
 * Expands non-construction sketch shapes for planar region extraction (`detectSketchRegions`),
 * including unexploded parametric `text` shapes via their closed glyph outlines so text can be
 * directly selected and extruded as regions while preserving string editability (#1425).
 */
export function expandSketchShapesForRegions(shapes: readonly SketchShape[]): SketchShape[] {
  const out: SketchShape[] = [];
  for (const s of shapes) {
    if (!s || s.construction || s.kind === 'equation-curve') continue;
    if (s.kind === 'text') {
      if (!sketchTextShapeError(s)) {
        try {
          const exploded = explodeSketchTextShape(s);
          for (const glyphPoly of exploded.shapes) {
            out.push(glyphPoly);
          }
        } catch {
          // Ignore malformed or unsupported font records cleanly.
        }
      }
      continue;
    }
    out.push(s);
  }
  return out;
}

/**
 * Returns true when the sketch has an explicit Paint Bucket region selection OR at least one
 * enclosed planar region extractable by `detectSketchRegions`, even when open cutting curves
 * with dangling spurs are present (#142, #392) or unexploded sketch text (#1425).
 */
export function hasAutoExtrudableRegion(
  shapes: readonly SketchShape[],
  selectedRegionIds?: readonly string[],
): boolean {
  if (selectedRegionIds && selectedRegionIds.length > 0) return true;
  const nonConst = expandSketchShapesForRegions(shapes);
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
  const filterEligible = (list: readonly SketchShape[]) => expandSketchShapesForRegions(list);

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
  const rawById = new Map<string, { readonly area: number; readonly centroid: readonly [number, number]; readonly interiorPoint?: readonly [number, number] }>(
    rawRegions.map(r => [r.id, r]),
  );
  // Also include fallback region IDs from collectSketchRegions (e.g. region-1, region-2) so Paint Bucket
  // picks reconcile cleanly to finRegions (#1307).
  for (const fb of collectSketchRegions(rawEligible)) {
    if (!rawById.has(fb.id)) {
      rawById.set(fb.id, { area: fb.area, centroid: fb.centroid, interiorPoint: fb.centroid });
    }
  }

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
          const rawIp = raw.interiorPoint ?? raw.centroid;
          const iDist = Math.hypot(cand.interiorPoint[0] - rawIp[0], cand.interiorPoint[1] - rawIp[1]);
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
  // Never return stale unmapped IDs that do not exist in finRegions (#1307)
  return mapped.length > 0 ? mapped : undefined;
}

function properSegmentsCross(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]): boolean {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) <= 1e-10) return false;
  const qpx = c[0] - a[0];
  const qpy = c[1] - a[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  const eps = 1e-5;
  return t > eps && t < 1 - eps && u > eps && u < 1 - eps;
}

/**
 * Returns true when any non-construction closed polygon in `shapes` has non-adjacent
 * straight edges that properly cross each other (e.g. a Figure-8 / hourglass loop, #1476).
 */
export function hasSelfIntersectingClosedPolygon(shapes: readonly SketchShape[]): boolean {
  for (const s of shapes) {
    if (s.construction || s.kind !== 'polygon' || !s.closed || s.points.length < 4) continue;
    const pts = s.points;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a0 = pts[i]!;
      const a1 = pts[(i + 1) % n]!;
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const b0 = pts[j]!;
        const b1 = pts[(j + 1) % n]!;
        if (properSegmentsCross(a0, a1, b0, b1)) return true;
      }
    }
  }
  return false;
}

/**
 * One-Click Smart Auto-Region Profile Resolution (#117, #1476):
 * - When a self-intersecting closed polygon (e.g. Figure-8 loop) has already been decomposed into
 *   valid simple planar regions (`R1`, `R2`, …) by `detectSketchRegions`, pass those decomposed
 *   region IDs to `profileOf` instead of the raw self-intersecting outline so Extrude builds clean
 *   solids instead of failing with `"The outline crosses itself"` (#1476).
 * - When overlapping closed shapes exist (`Rect + Circle`, etc.) and the user clicks `Extrude (E)` or
 *   `Finish` without manually picking `Bucket (B)` regions first, automatically retry `profileOf` with
 *   `{ autoRegions: true }` so clean overlapping regions resolve seamlessly instead of refusing with
 *   `"Shapes 1 and 2 overlap"`.
 */
export function resolveSmartAutoRegionProfile(
  shapes: readonly SketchShape[],
  parameters: Readonly<Record<string, number>> | undefined,
  opts: {
    readonly allowNested?: boolean;
    readonly selectedRegionIds?: readonly string[];
  } = {},
): { readonly ok: true; readonly node: SketchNode; readonly autoResolvedOverlap: boolean } | { readonly ok: false; readonly error: string } {
  const { allowNested = true, selectedRegionIds } = opts;
  const explicitRegions = selectedRegionIds && selectedRegionIds.length > 0 ? [...selectedRegionIds] : undefined;
  const hasNonConstText = shapes.some(s => s.kind === 'text' && !s.construction && !sketchTextShapeError(s));
  const mutableShapes = hasNonConstText
    ? (() => {
        const expanded: SketchShape[] = [];
        for (const s of shapes) {
          if (s.kind === 'text' && !s.construction && !sketchTextShapeError(s)) {
            try {
              for (const glyphPoly of explodeSketchTextShape(s).shapes) {
                expanded.push(glyphPoly);
              }
            } catch {
              // Ignore malformed font records cleanly.
            }
            continue;
          }
          expanded.push(s);
        }
        return expanded;
      })()
    : [...shapes];

  // If no explicit Paint Bucket selection is present AND a closed polygon self-intersects
  // (e.g. Figure-8 hourglass loop), decompose via `detectSketchRegions` first so the kernel
  // receives the clean simple region polygons (`R1`, `R2`, …) rather than the raw crossing wire (#1476).
  if (!explicitRegions && hasSelfIntersectingClosedPolygon(shapes)) {
    const eligible = expandSketchShapesForRegions(shapes);
    const detected = detectSketchRegions(eligible);
    if (detected.length > 0) {
      const decomposedIds = detected.map(r => r.id);
      const decomposed = profileOf(mutableShapes, parameters, {
        allowNested,
        autoRegions: true,
        selectedRegionIds: decomposedIds,
      });
      if (!('error' in decomposed)) {
        return { ok: true, node: decomposed.node, autoResolvedOverlap: true };
      }
    }
  }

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
    // Final fallback: if `profileOf` still failed (e.g. curved self-intersection) but
    // `detectSketchRegions` found valid simple regions, resolve using those region IDs (#1476).
    const eligible = expandSketchShapesForRegions(shapes);
    const detected = detectSketchRegions(eligible);
    if (detected.length > 0) {
      const decomposed = profileOf(mutableShapes, parameters, {
        allowNested,
        autoRegions: true,
        selectedRegionIds: detected.map(r => r.id),
      });
      if (!('error' in decomposed)) {
        return { ok: true, node: decomposed.node, autoResolvedOverlap: true };
      }
    }
  }
  return { ok: false, error: initial.error };
}

export const ZOOM_ADAPTIVE_SNAP_LADDER_MM: readonly number[] = Object.freeze([
  10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001,
]);

/**
 * Subdivides the configured sketch grid snap (`baseSnapMm`, e.g. `1 mm`) along a 1–2–5
 * decimal ladder as the user zooms into the sketch plane (`pxPerMm`), keeping the effective
 * snap increment comfortable on screen (`<= maxScreenSnapPx`, default `24 px`) down to `0.001 mm`.
 * Preserves `baseSnapMm` at normal zoom and `0` when snap is disabled.
 */
export function resolveZoomAdaptiveSnapStep(
  baseSnapMm: number,
  pxPerMm: number,
  maxScreenSnapPx = 24,
): number {
  if (!(baseSnapMm > 0)) return 0;
  if (!Number.isFinite(pxPerMm) || pxPerMm <= 0 || baseSnapMm * pxPerMm <= maxScreenSnapPx) {
    return baseSnapMm;
  }
  for (const step of ZOOM_ADAPTIVE_SNAP_LADDER_MM) {
    if (step > baseSnapMm) continue;
    if (step * pxPerMm <= maxScreenSnapPx) return step;
  }
  return 0.001;
}

/** Format millimetre readouts cleanly across macro (`>= 10 mm`) and micro (`< 1 mm`, down to `0.001 mm`) scales. */
export function formatAdaptiveDimensionMm(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const abs = Math.abs(v);
  const scale = abs < 1 ? 1000 : abs < 10 ? 100 : 10;
  const rounded = Math.round(v * scale) / scale;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Format a compact live cursor size pill while dragging Rectangle / Circle / Slot. */
export function formatLiveDrawSizeLabel(shape: SketchShape | null | undefined): string | null {
  if (!shape) return null;
  if (shape.kind === 'rectangle') {
    const w = Math.abs(shape.b[0] - shape.a[0]);
    const h = Math.abs(shape.b[1] - shape.a[1]);
    if (w < 0.001 && h < 0.001) return null;
    return `${formatAdaptiveDimensionMm(w)} × ${formatAdaptiveDimensionMm(h)} mm`;
  }
  if (shape.kind === 'circle') {
    const d = shape.r * 2;
    if (d < 0.002) return null;
    return `Ø ${formatAdaptiveDimensionMm(d)} mm`;
  }
  if (shape.kind === 'slot') {
    const len = Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]);
    if (len < 0.001) return null;
    return `${formatAdaptiveDimensionMm(len)} × ${formatAdaptiveDimensionMm(shape.r * 2)} mm`;
  }
  return null;
}

/**
 * Whether instant post-draw numeric sizing (`60 Tab 40 Enter`) should be active for the current
 * sketch tool and target shape (#587). Works both when tool-locked (e.g. `sketch.tool === 'rectangle'`)
 * and when auto-returned to `select`, as long as no new pending shape drag is in progress.
 */
export function canCaptureInstantPostDrawSizing(
  tool: SketchTool,
  instantSizingIndex: number | null,
  shapes: readonly SketchShape[],
  hasPendingShape = false,
): boolean {
  if (instantSizingIndex === null || hasPendingShape) return false;
  if (tool !== 'select' && tool !== 'rectangle' && tool !== 'circle' && tool !== 'slot') {
    return false;
  }
  const target = shapes[instantSizingIndex];
  if (!target) return false;
  return target.kind === 'rectangle' || target.kind === 'circle' || target.kind === 'slot';
}

/** Apply instant post-draw numeric sizing (`W` / `H` for Rect, `Ø D` for Circle, `L` / `W` for Slot) preserving anchor/center (#117, #587). */
export function applyInstantPostDrawSize(
  shape: SketchShape,
  primaryMm: number,
  secondaryMm?: number | null,
): SketchShape | null {
  if (!Number.isFinite(primaryMm) || primaryMm <= 0) return null;
  if (shape.kind === 'circle') {
    if (primaryMm < 0.02) return null;
    return { ...shape, r: Math.round((primaryMm / 2) * 10000) / 10000 };
  }
  if (shape.kind === 'rectangle') {
    if (primaryMm < 0.01) return null;
    if (secondaryMm !== undefined && secondaryMm !== null && (!Number.isFinite(secondaryMm) || secondaryMm <= 0)) {
      return null;
    }
    const w = Math.round(primaryMm * 10000) / 10000;
    const curH = Math.abs(shape.b[1] - shape.a[1]);
    const h = secondaryMm !== undefined && secondaryMm !== null && Number.isFinite(secondaryMm) && secondaryMm >= 0.01
      ? Math.round(secondaryMm * 10000) / 10000
      : Math.max(0.01, curH);
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    return { ...shape, a: [x0, y0], b: [x0 + w, y0 + h] };
  }
  if (shape.kind === 'slot') {
    if (primaryMm < 0.01) return null;
    if (secondaryMm !== undefined && secondaryMm !== null && (!Number.isFinite(secondaryMm) || secondaryMm <= 0)) {
      return null;
    }
    const dx = shape.b[0] - shape.a[0];
    const dy = shape.b[1] - shape.a[1];
    const curLen = Math.hypot(dx, dy);
    const ux = curLen > 1e-6 ? dx / curLen : 1;
    const uy = curLen > 1e-6 ? dy / curLen : 0;
    const mx = (shape.a[0] + shape.b[0]) * 0.5;
    const my = (shape.a[1] + shape.b[1]) * 0.5;
    const half = (Math.round(primaryMm * 10000) / 10000) * 0.5;
    const nextR = secondaryMm !== undefined && secondaryMm !== null && Number.isFinite(secondaryMm) && secondaryMm >= 0.02
      ? Math.round((secondaryMm / 2) * 10000) / 10000
      : shape.r;
    const round4 = (v: number) => Math.round(v * 10000) / 10000;
    return {
      ...shape,
      a: [round4(mx - ux * half), round4(my - uy * half)],
      b: [round4(mx + ux * half), round4(my + uy * half)],
      r: nextR,
    };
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
