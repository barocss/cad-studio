/**
 * Modeless On-Plane Ephemeral Sketch (#186 Wave 4 S3):
 *
 * Lets users press R / C / L or click "Quick Draw on Face" on any selected planar 3D face
 * to arm a sketch plane directly in 3D perspective (with optional `N` normal-to-plane snap),
 * and immediately turn any completed closed shape into an atomic Extrude Join / Cut or Revolve
 * in ONE single `StudioDoc` commit (1-step `⌘Z` Undo reverts both sketch and solid).
 */
import { commands, type Ctx } from '@barocss/cad-model/app';
import { withNode, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  isDefaultPlane,
  withIds,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { humanizeFaceName } from '../app/humanizeEntityIds';
import { prepareSketchLaunch } from './sketchLaunch';
import { getSketchShapes } from './sketch2dTransform';
import { resolveSmartAutoRegionProfile } from './sketchUxV2';

export type QuickDrawTool = 'rectangle' | 'circle' | 'polygon';

export type QuickDrawSolidAction =
  | { readonly kind: 'extrude'; readonly op: 'join' | 'cut' | 'new'; readonly height: number }
  | { readonly kind: 'revolve'; readonly op: 'join' | 'cut' | 'new'; readonly angleDeg: number };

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
  return null;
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
    return { ok: false, reason: 'Select a single planar 3D face to Quick Draw.' };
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

/** True as soon as the ephemeral sketch contains at least one closed, extrudable 2D profile. */
export function hasClosedQuickDrawShape(sketch: SketchState | null): boolean {
  if (!sketch) return false;
  const shapes = getSketchShapes(sketch);
  return shapes.some(isClosedNonConstructionShape);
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
    } else if (s.kind === 'polygon') {
      for (const pt of s.points) visit(Number(pt[0]), Number(pt[1]));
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
  if (!rawShapes.some(isClosedNonConstructionShape)) {
    return { ok: false, error: 'Draw a closed shape (rectangle, circle, or closed polygon) first.' };
  }
  const shapes = withIds(rawShapes);
  const smart = resolveSmartAutoRegionProfile(shapes, doc.parameters, {
    selectedRegionIds: sketch.selectedRegionIds,
  });
  if (!smart.ok) {
    return { ok: false, error: smart.error ?? 'Could not resolve closed profile from sketch.' };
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
      return { ok: false, error: 'Enter a positive distance (>= 0.1 mm).' };
    }
    const extrudeCmd = commands.find(c => c.id === 'extrude');
    if (!extrudeCmd?.build) {
      return { ok: false, error: 'Extrude command unavailable.' };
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
    return { ok: false, error: 'Revolve command unavailable.' };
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
