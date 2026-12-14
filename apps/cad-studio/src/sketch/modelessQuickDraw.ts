/**
 * Modeless On-Plane Ephemeral Sketch (#186 Wave 4 S3, #198):
 *
 * Lets users press R / C / L / A / Q or click "Quick Draw on Face" on any selected planar 3D face
 * to arm a sketch plane directly in 3D perspective (with optional `N` normal-to-plane snap),
 * draw rectangles, circles, free polylines, 3-point arcs, or center arcs with automatic closed
 * region detection + highlight, promote seamlessly to the full 2D precision sketch editor
 * preserving the exact same sketch, or turn any closed region into an atomic Extrude Join / Cut
 * or Revolve in ONE single `StudioDoc` commit (1-step `⌘Z` Undo reverts both sketch and solid).
 */
import { commands, type Ctx } from '@barocss/cad-model/app';
import { withNode, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  detectSketchRegions,
  isDefaultPlane,
  shapeOutline,
  withIds,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { humanizeFaceName } from '../app/humanizeEntityIds';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { prepareSketchLaunch } from './sketchLaunch';
import { getSketchShapes } from './sketch2dTransform';
import { reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from './sketchUxV2';

export type QuickDrawTool = 'rectangle' | 'circle' | 'polygon' | 'arc' | 'carc';

export const QUICK_DRAW_TOOLS: readonly QuickDrawTool[] = Object.freeze([
  'rectangle',
  'circle',
  'polygon',
  'arc',
  'carc',
]);

export const QUICK_DRAW_MIN_HEIGHT_MM = 0.1;

/**
 * Parses a live Quick Draw height input draft.
 * Returns the finite numeric height when valid (`>= 0.1 mm`), or `null` when empty / non-finite / below min.
 */
export function parseQuickDrawHeightDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < QUICK_DRAW_MIN_HEIGHT_MM) return null;
  return parsed;
}

/**
 * Restores an empty or invalid Quick Draw height draft on blur back to the authoritative `heightMm`.
 */
export function resolveQuickDrawHeightOnBlur(raw: string, fallbackHeightMm: number): string {
  const parsed = parseQuickDrawHeightDraft(raw);
  if (parsed !== null) return raw.trim();
  const safeFallback =
    Number.isFinite(fallbackHeightMm) && fallbackHeightMm >= QUICK_DRAW_MIN_HEIGHT_MM
      ? fallbackHeightMm
      : QUICK_DRAW_MIN_HEIGHT_MM;
  return String(safeFallback);
}

/**
 * Synchronizes `heightDraft` when the external `heightMm` prop changes,
 * preserving active typing (e.g. `"10."` or `"0.50"`) when the draft already equals `heightMm`.
 */
export function syncQuickDrawHeightDraft(
  currentDraft: string,
  nextHeightMm: number,
  isFocused: boolean,
): string {
  if (!Number.isFinite(nextHeightMm) || nextHeightMm < QUICK_DRAW_MIN_HEIGHT_MM) {
    return currentDraft;
  }
  const parsedDraft = parseQuickDrawHeightDraft(currentDraft);
  if (isFocused && parsedDraft !== null && Math.abs(parsedDraft - nextHeightMm) < 1e-9) {
    return currentDraft;
  }
  return String(nextHeightMm);
}

export type QuickDrawSolidAction =
  | { readonly kind: 'extrude'; readonly op: 'join' | 'cut' | 'new'; readonly height: number }
  | { readonly kind: 'revolve'; readonly op: 'join' | 'cut' | 'new'; readonly angleDeg: number };

export interface QuickDrawRegionInfo {
  readonly id: string;
  readonly areaMm2: number;
  readonly centroid: readonly [number, number];
}

export interface QuickDrawRegionSummary {
  readonly hasClosedProfile: boolean;
  readonly regionCount: number;
  readonly totalAreaMm2: number;
  readonly regions: readonly QuickDrawRegionInfo[];
}

export interface ModelessQuickDrawLaunchResult {
  readonly ok: true;
  readonly sketch: SketchState;
  readonly bounds: readonly [[number, number], [number, number]];
  readonly faceLabel: string;
}

/** IME-safe keyboard mapping (matches both `event.code` and `event.key` for EN & KO keyboards). */
export function mapKeyToQuickDrawTool(code: string, key: string): QuickDrawTool | null {
  const lower = key.toLowerCase();
  if (code === 'KeyR' || lower === 'r') return 'rectangle';
  if (code === 'KeyC' || lower === 'c') return 'circle';
  if (code === 'KeyL' || lower === 'l') return 'polygon';
  if (code === 'KeyA' || lower === 'a') return 'arc';
  if (code === 'KeyQ' || lower === 'q') return 'carc';
  return null;
}

/** Normalizes any active `SketchState['tool']` to a supported Quick Draw toolbar highlight. */
export function resolveQuickDrawToolbarTool(tool: SketchState['tool'] | undefined): QuickDrawTool {
  if (tool === 'circle' || tool === 'polygon' || tool === 'arc' || tool === 'carc') return tool;
  return 'rectangle';
}

/** True when exactly one planar 3D face is selected and ready for modeless on-plane drawing. */
export function canQuickDrawOnSelection(ctx: Ctx): boolean {
  if (ctx.selection.faces.length !== 1) return false;
  if (ctx.selection.edges.length > 0 || (ctx.selection.vertices?.length ?? 0) > 0) return false;
  const pick = ctx.selection.faces[0];
  if (!pick) return false;
  const face = ctx.bodies[pick.body]?.mesh.faces[pick.face];
  return face?.kind === 'plane';
}

/**
 * Arms a modeless on-plane sketch directly on the selected planar 3D face with the requested tool.
 * Caller deliberately preserves the 3D perspective camera (no forced `frameSketch`), letting the
 * user press `N` optionally to snap normal-to-plane.
 */
export function launchModelessQuickDraw(
  doc: StudioDoc,
  ctx: Ctx,
  tool: QuickDrawTool = 'rectangle',
): ModelessQuickDrawLaunchResult | { readonly ok: false; readonly reason: string } {
  if (!canQuickDrawOnSelection(ctx)) {
    return { ok: false, reason: studioT(loadStudioLocale(), 'quickDraw.err.selectPlanarFace') };
  }
  const pick = ctx.selection.faces[0]!;
  const face = ctx.bodies[pick.body]?.mesh.faces[pick.face];
  const launched = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx,
    hasPlacedSelection: false,
  });
  if (!launched.ok) {
    return { ok: false, reason: launched.notice.hint || launched.notice.title };
  }
  const quickSketch: SketchState = {
    ...launched.sketch,
    tool,
  };
  return {
    ok: true,
    sketch: quickSketch,
    bounds: launched.bounds,
    faceLabel: face?.name ? humanizeFaceName(face.name) : 'Face',
  };
}

function isClosedNonConstructionShape(shape: SketchShape): boolean {
  if (shape.construction) return false;
  if (shape.kind === 'rectangle' || shape.kind === 'circle' || shape.kind === 'slot') {
    return true;
  }
  if (shape.kind === 'polygon') {
    if (!shape.closed) return false;
    if (shape.points.length >= 3) return true;
    // 2-vertex curved loops (half-moon / split circle) are valid closed shapes (AGENTS.md Rule #2)
    if (shape.points.length === 2 && shape.bulges?.some(b => typeof b === 'number' && Math.abs(b) > 1e-6)) {
      return true;
    }
  }
  return false;
}

const EMPTY_REGION_SUMMARY: QuickDrawRegionSummary = Object.freeze({
  hasClosedProfile: false,
  regionCount: 0,
  totalAreaMm2: 0,
  regions: Object.freeze([]),
});

/**
 * Detects enclosed planar regions in a Modeless Quick Draw sketch, supporting:
 * - Closed rectangles, circles, slots, polygons, and 2-vertex curved loops (half-moons)
 * - Open line + arc + polyline segments whose endpoints close a loop (`detectSketchRegions`)
 */
export function analyzeQuickDrawRegions(sketch: SketchState | null): QuickDrawRegionSummary {
  if (!sketch) return EMPTY_REGION_SUMMARY;
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) return EMPTY_REGION_SUMMARY;
  const eligible = shapes.filter(
    s => !s.construction && s.kind !== 'text' && s.kind !== 'equation-curve',
  );
  if (eligible.length === 0) return EMPTY_REGION_SUMMARY;

  const detected = detectSketchRegions(eligible);
  if (detected.length > 0) {
    const regions: QuickDrawRegionInfo[] = detected
      .map(r => ({
        id: r.id,
        areaMm2: Math.round(r.area * 10) / 10,
        centroid: [r.centroid[0], r.centroid[1]] as const,
      }))
      .sort((a, b) => b.areaMm2 - a.areaMm2);
    const totalAreaMm2 = Math.round(regions.reduce((sum, r) => sum + r.areaMm2, 0) * 10) / 10;
    return {
      hasClosedProfile: true,
      regionCount: regions.length,
      totalAreaMm2,
      regions,
    };
  }

  if (eligible.some(isClosedNonConstructionShape)) {
    return {
      hasClosedProfile: true,
      regionCount: eligible.filter(isClosedNonConstructionShape).length,
      totalAreaMm2: 0,
      regions: EMPTY_REGION_SUMMARY.regions,
    };
  }
  return EMPTY_REGION_SUMMARY;
}

/** True as soon as the ephemeral sketch contains at least one closed, extrudable 2D profile or detected region. */
export function hasClosedQuickDrawShape(sketch: SketchState | null): boolean {
  return analyzeQuickDrawRegions(sketch).hasClosedProfile;
}

/**
 * Promotes an active Modeless Quick Draw sketch into the full 2D precision sketch editor,
 * preserving every drawn shape (`done` + active `shape`), plane, parent `base`, `selectedRegionIds`,
 * and `activeOutlineIndex` with zero geometry loss (#198).
 */
export function promoteQuickDrawToFullSketch(sketch: SketchState): {
  readonly sketch: SketchState;
  readonly shapeCount: number;
} {
  const shapes = getSketchShapes(sketch);
  return {
    sketch: {
      ...sketch,
      ...(sketch.done ? { done: [...sketch.done] } : {}),
      ...(sketch.selectedRegionIds ? { selectedRegionIds: [...sketch.selectedRegionIds] } : {}),
    },
    shapeCount: shapes.length,
  };
}

function sketchShapeBounds2D(shapes: readonly SketchShape[]): { minX: number; maxX: number; minY: number; maxY: number } | null {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const visit = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const s of shapes) {
    if (s.construction) continue;
    if (s.kind === 'rectangle') {
      visit(Number(s.a[0]), Number(s.a[1]));
      visit(Number(s.b[0]), Number(s.b[1]));
    } else if (s.kind === 'circle') {
      const cx = Number(s.c[0]), cy = Number(s.c[1]), r = Math.abs(Number(s.r));
      visit(cx - r, cy - r);
      visit(cx + r, cy + r);
    } else {
      const outline = shapeOutline(s);
      if (outline.length > 0) {
        for (const pt of outline) visit(Number(pt[0]), Number(pt[1]));
      } else if (s.kind === 'polygon') {
        for (const pt of s.points) visit(Number(pt[0]), Number(pt[1]));
      }
    }
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : null;
}

/**
 * Serializes the active modeless ephemeral sketch + requested 3D Extrude/Cut/Revolve operation
 * into ONE atomic `StudioDoc` so a single `commit(doc)` + single `⌘Z` Undo reverts both cleanly.
 */
export function buildAtomicQuickDrawSolidDoc(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  sketch: SketchState,
  action: QuickDrawSolidAction,
): { readonly ok: true; readonly doc: StudioDoc; readonly sketchIndex: number }
 | { readonly ok: false; readonly error: string } {
  const rawShapes = getSketchShapes(sketch);
  const summary = analyzeQuickDrawRegions(sketch);
  if (!summary.hasClosedProfile) {
    return { ok: false, error: studioT(loadStudioLocale(), 'quickDraw.err.drawClosedProfileFirst') };
  }
  const shapes = withIds(rawShapes);
  const reconciledRegionIds = reconcileSelectedRegionIds(
    rawShapes,
    shapes,
    sketch.selectedRegionIds,
  );
  const smart = resolveSmartAutoRegionProfile(shapes, doc.parameters, {
    selectedRegionIds: reconciledRegionIds,
  });
  if (!smart.ok) {
    return { ok: false, error: smart.error ?? studioT(loadStudioLocale(), 'quickDraw.err.resolveClosedProfileFailed') };
  }
  const plane = sketch.plane;
  const placedSketch: ModelNode = {
    ...smart.node,
    ...(isDefaultPlane(plane)
      ? {}
      : {
          plane: {
            origin: [...plane.origin],
            normal: [...plane.normal],
            xAxis: [...plane.xAxis],
          },
        }),
    ...(sketch.base ? { on: sketch.base } : {}),
  } as SketchNode;

  const withSketchDoc = withNode(doc, placedSketch);
  const sketchIndex = withSketchDoc.nodes.length - 1;
  const sketchCtx: Ctx = {
    doc: withSketchDoc,
    bodies: [...bodies],
    selection: { bodies: [], faces: [], edges: [], sketches: [sketchIndex] },
  };

  if (action.kind === 'extrude') {
    const height = Math.abs(action.height);
    if (!Number.isFinite(height) || height < 0.1) {
      return { ok: false, error: studioT(loadStudioLocale(), 'quickDraw.err.positiveDistance') };
    }
    const extrudeCmd = commands.find(c => c.id === 'extrude');
    if (!extrudeCmd?.build) {
      return { ok: false, error: studioT(loadStudioLocale(), 'quickDraw.err.extrudeUnavailable') };
    }
    const effectiveOp = action.op === 'cut'
      ? 'cut'
      : action.op === 'join' && sketch.base
        ? 'join'
        : 'new';
    const defaults = extrudeCmd.defaults?.(sketchCtx) ?? {};
    try {
      const solidDoc = extrudeCmd.build(sketchCtx, {
        ...defaults,
        h: height,
        op: effectiveOp,
      });
      return { ok: true, doc: solidDoc, sketchIndex };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  // Revolve: place safe exterior hinge axis along the sketch's minX edge (zero self-intersection pinch)
  const bounds = sketchShapeBounds2D(shapes);
  const axisOffset = bounds ? bounds.minX - 1 : -1;
  const angleDeg = Math.max(5, Math.min(360, Math.abs(action.angleDeg || 90)));
  const revolveCmd = commands.find(c => c.id === 'revolve');
  if (!revolveCmd?.build) {
    return { ok: false, error: studioT(loadStudioLocale(), 'quickDraw.err.revolveUnavailable') };
  }
  const revDefaults = revolveCmd.defaults?.(sketchCtx) ?? {};
  const revOp = action.op === 'cut' ? 'cut' : action.op === 'join' && sketch.base ? 'join' : 'new';
  try {
    const solidDoc = revolveCmd.build(sketchCtx, {
      ...revDefaults,
      axis: 'y',
      axisOffset,
      deg: angleDeg,
      op: revOp,
    });
    return { ok: true, doc: solidDoc, sketchIndex };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
