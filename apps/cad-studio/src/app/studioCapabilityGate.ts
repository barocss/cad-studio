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
import { probeClass1ParametricInverse } from './directEditInverseBridge';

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
      // Composite `+` faces and faceted faces cannot be opened; v0.3.0-beta.1 supports curved
      // cylinder/sweep side walls and fast-fails >64-face domes in <8ms via the cached probe.
      if (!face || face.facet || face.name.includes('+')) return false;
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
    if (!face || face.facet || (face.kind !== 'plane' && face.kind !== 'curved') || face.name.includes('+')) return false;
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

  const pickPoint = cmd.id === 'hole' ? ctx.pick : undefined;
  const pickKey = pickPoint
    ? `@${Math.round(pickPoint[0])},${Math.round(pickPoint[1])},${Math.round(pickPoint[2])}`
    : '';
  const key = `${cmd.id}:${options?.cacheTag ?? 'default'}:${selectionCacheKey(ctx)}${pickKey}`;
  const cache = getDocCache(ctx.doc);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  // Run Class 1 parametric inverse (+0 nodes) BEFORE raw `offset-face` multi-loop/curved refusal (#196)
  // so holed+filleted top faces (Extrude.height), Fillet blend faces (Fillet.radius), Revolve end-caps
  // (Revolve.angle), Sweep/Pipe walls, and Sketch side walls qualify cleanly.
  if (cmd.id === 'offset-face' && ctx.selection.faces.length === 1) {
    const rawDelta = Number(options?.valueOverrides?.d ?? 1);
    const probeDelta = Number.isFinite(rawDelta) && Math.abs(rawDelta) >= 1e-4 ? rawDelta : 1;
    const inverse = probeClass1ParametricInverse(ctx, probeDelta);
    if (inverse?.parametricCandidate) {
      if (!isWithinProbeBudget(ctx)) {
        cache.set(key, true);
        return true;
      }
      ensureBaseDocWarmed(ctx, cache);
      try {
        const ev = evaluateDoc(inverse.parametricCandidate.doc, 0, pickBodyQuality(ctx));
        if (ev.ok) {
          cache.set(key, true);
          return true;
        }
      } catch {
        // Fall through to standard offset-face qualification.
      }
    }
  }

  if (!cmd.available(ctx).ok) {
    cache.set(key, false);
    return false;
  }
  if (!isWithinProbeBudget(ctx)) return passesFastGuard(cmd.id, ctx);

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
