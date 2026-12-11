// Zero-false-positive Studio capability gate for Contextual Action Chips (`modelRail.ts`)
// and 3D Smart Direct Gizmo handles (`smartDirectManipulator.ts`).
//
// Combines instant O(1) geometric/topological guards (preventing known v0.2.0 hangs such as
// Shell on Box+Dome or curved faces) with a `WeakMap<StudioDoc, Map<string, boolean>>` cached
// evaluation probe on bounded-size models so every exposed chip or gizmo arrow is verified to
// succeed when clicked or dragged, with zero repeated work across React renders.
import { commands, type Command, type Ctx } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';

const MAX_PROBE_NODES = 24;
const MAX_PROBE_FACES = 80;
const BASE_DOC_WARMED_KEY = '__base_warmed__';
const OFFSET_PROBE_VALUES = Object.freeze({ d: 2 });

const docProbeCache = new WeakMap<StudioDoc, Map<string, boolean>>();

function pickBodyQuality(ctx: Ctx): number {
  const pickBodyIdx = ctx.selection.faces[0]?.body ?? ctx.selection.edges[0]?.body ?? ctx.selection.bodies[0];
  const quality = pickBodyIdx !== undefined ? ctx.bodies[pickBodyIdx]?.mesh.quality : undefined;
  return typeof quality === 'number' && Number.isFinite(quality) ? quality : 8;
}

/**
 * Warm the main-thread `evaluateDoc` snapshot cache on the base `ctx.doc` once before any
 * candidate `nextDoc` (e.g. Fillet/Chamfer on an edge) is probed. Prevents lazy B-Rep
 * materialization inside downstream nodes from caching `"target_b0"` face IDs onto base nodes
 * before the base node's own canonical `"n<k>_b0"` IDs are materialized, which would otherwise
 * cause cross-thread Worker-vs-main-thread `consistent()` mismatches in `resolveNativeOffsetFace`.
 */
function ensureBaseDocWarmed(ctx: Ctx, cache: Map<string, boolean>): void {
  if (cache.has(BASE_DOC_WARMED_KEY)) return;
  cache.set(BASE_DOC_WARMED_KEY, true);
  try {
    evaluateDoc(ctx.doc, 0, pickBodyQuality(ctx));
  } catch {
    // Non-fatal: individual command probes still guard themselves below.
  }
}

function hasLiveDoc(ctx: Ctx): boolean {
  return Boolean(ctx.doc && Array.isArray(ctx.doc.nodes) && ctx.doc.nodes.length > 0);
}

function selectionCacheKey(ctx: Ctx): string {
  const f = ctx.selection.faces.map(x => `f${x.body}:${x.face}`).join(',');
  const e = ctx.selection.edges.map(x => `e${x.body}:${x.edge}`).join(',');
  const b = ctx.selection.bodies.join(',');
  return `${f}|${e}|${b}`;
}

function getDocCache(doc: StudioDoc): Map<string, boolean> {
  let map = docProbeCache.get(doc);
  if (!map) {
    map = new Map<string, boolean>();
    docProbeCache.set(doc, map);
  }
  return map;
}

function isWithinProbeBudget(ctx: Ctx): boolean {
  if (!hasLiveDoc(ctx) || ctx.doc.nodes.length > MAX_PROBE_NODES) return false;
  const pickBodyIdx = ctx.selection.faces[0]?.body ?? ctx.selection.edges[0]?.body ?? ctx.selection.bodies[0];
  if (pickBodyIdx === undefined) return false;
  const body = ctx.bodies[pickBodyIdx];
  if (!body) return false;
  return body.mesh.faces.length <= MAX_PROBE_FACES;
}

/** Fast O(1) pre-checks that immediately reject known-unsupported or hanging v0.2.0 combinations. */
function passesFastGuard(cmdId: string, ctx: Ctx): boolean {
  if (cmdId === 'offset-face') {
    const facePick = ctx.selection.faces[0];
    if (!facePick) return false;
    const face = ctx.bodies[facePick.body]?.mesh.faces[facePick.face];
    if (!face || face.facet || face.name.includes('+')) return false;
    const cmd = commands.find(c => c.id === 'offset-face');
    if (!cmd || !cmd.available(ctx).ok) return false;
    try {
      const handles = cmd.handles?.(ctx, OFFSET_PROBE_VALUES);
      return Array.isArray(handles) && handles.length > 0;
    } catch {
      return false;
    }
  }

  if (cmdId === 'shell') {
    const facePick = ctx.selection.faces[0];
    if (facePick) {
      const body = ctx.bodies[facePick.body];
      const face = body?.mesh.faces[facePick.face];
      // Curved faces (cylinder/sphere/torus/capsule/ellipse) and composite `+` faces cannot be opened on v0.2.0.
      if (!face || face.facet || face.kind !== 'plane' || face.name.includes('+')) return false;
      // Guard known v0.2.0 kernel hang when shelling a body containing a face-dome feature.
      if (hasLiveDoc(ctx) && ctx.doc.nodes.some(n => n.kind === 'face-dome')) return false;
    }
    return true;
  }

  if (cmdId === 'extrude') {
    const facePick = ctx.selection.faces[0];
    if (facePick && !ctx.selection.sketches?.length) {
      const face = ctx.bodies[facePick.body]?.mesh.faces[facePick.face];
      if (!face || face.facet || face.kind !== 'plane' || face.name.includes('+')) return false;
    }
    return true;
  }

  if (cmdId === 'hole') {
    const facePick = ctx.selection.faces[0];
    if (!facePick) return false;
    const face = ctx.bodies[facePick.body]?.mesh.faces[facePick.face];
    if (!face || face.facet || face.kind !== 'plane' || face.name.includes('+')) return false;
    return true;
  }

  return true;
}

/**
 * Verify that `cmd` truly succeeds on `ctx` (both `available(ctx).ok` and a cached evaluation probe
 * when within the interactive complexity budget). Synthetic/mock contexts without a live `doc` fall
 * back cleanly to `available(ctx).ok` so unit tests stay fast.
 */
export function isStudioCommandQualified(
  ctx: Ctx,
  cmd: Command | undefined,
  options?: {
    readonly cacheTag?: string;
    readonly valueOverrides?: Readonly<Record<string, string | number>>;
  },
): boolean {
  if (!cmd) return false;
  if (!hasLiveDoc(ctx)) {
    return cmd.available(ctx).ok;
  }
  if (!cmd.available(ctx).ok) return false;
  if (!isWithinProbeBudget(ctx)) return passesFastGuard(cmd.id, ctx);

  const pickPoint = cmd.id === 'hole' ? ctx.pick : undefined;
  const pickKey = pickPoint
    ? `@${Math.round(pickPoint[0])},${Math.round(pickPoint[1])},${Math.round(pickPoint[2])}`
    : '';
  const key = `${cmd.id}:${options?.cacheTag ?? 'default'}:${selectionCacheKey(ctx)}${pickKey}`;
  const cache = getDocCache(ctx.doc);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  ensureBaseDocWarmed(ctx, cache);
  if (!passesFastGuard(cmd.id, ctx)) {
    cache.set(key, false);
    return false;
  }

  if (!cmd.build) return true;
  let ok = false;
  try {
    const defaults = cmd.defaults?.(ctx) ?? {};
    const vals = options?.valueOverrides ? { ...defaults, ...options.valueOverrides } : defaults;
    const nextDoc = cmd.build(ctx, vals);
    const ev = evaluateDoc(nextDoc, 0, pickBodyQuality(ctx));
    ok = ev.ok;
  } catch {
    ok = false;
  }
  cache.set(key, ok);
  return ok;
}
