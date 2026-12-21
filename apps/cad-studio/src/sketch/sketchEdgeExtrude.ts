// Pure extraction of selected 2D sketch edge(s) into a continuous open-path Polygon / SketchNode
// for 1-click `Extrude Edge` (`surface-extrude` or `thin-extrude`) while preserving exact plane,
// face attachment, and curved arc bulges. Compatible with v0.2.0 today and future SDK `edgeIndices`.
import type { SketchNode } from '@barocss/cad-model/doc';
import {
  isDefaultPlane,
  openProfileOf,
  type Polygon,
  type SketchPick,
  type SketchPlane,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { srT } from './sketchReasonI18n';

export type SketchEdgeExtrudeKind = 'surface-extrude' | 'thin-extrude';

export type ExtractSketchEdgesResult =
  | {
      readonly ok: true;
      readonly chains: readonly Polygon[];
      readonly edgeIndices: readonly number[];
      readonly allEdges: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

interface DirectedEdge {
  readonly index: number;
  readonly startIdx: number;
  readonly endIdx: number;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
  readonly bulge: number;
}

function asOutline(shape: SketchShape | null | undefined): {
  readonly points: readonly (readonly [number, number])[];
  readonly bulges: readonly number[];
  readonly closed: boolean;
} | null {
  if (!shape) return null;
  if (shape.kind === 'rectangle') {
    const { a, b } = shape;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) return null;
    return {
      points: [
        [a[0], a[1]],
        [b[0], a[1]],
        [b[0], b[1]],
        [a[0], b[1]],
      ],
      bulges: [0, 0, 0, 0],
      closed: true,
    };
  }
  if (shape.kind === 'polygon' && shape.points.length >= 2) {
    return {
      points: shape.points.map(p => [p[0], p[1]] as const),
      bulges: shape.bulges ?? shape.points.map(() => 0),
      closed: shape.closed,
    };
  }
  return null;
}

/** Valid unique edge indices currently picked on the active sketch shape. */
export function selectedSketchEdgeIndices(
  shape: SketchShape | null | undefined,
  picked: readonly SketchPick[] | undefined,
): readonly number[] {
  const outline = asOutline(shape);
  if (!outline || !picked?.length) return [];
  const edgeCount = outline.closed ? outline.points.length : outline.points.length - 1;
  if (edgeCount <= 0) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const p of picked) {
    if (p.kind !== 'edge' || p.done) continue;
    if (!Number.isInteger(p.i) || p.i < 0 || p.i >= edgeCount) continue;
    if (seen.has(p.i)) continue;
    seen.add(p.i);
    out.push(p.i);
  }
  return out;
}

/** Count of valid picked edges on the active sketch (only when Select tool is active). */
export function countPickedSketchEdges(sketch: SketchState | null | undefined): number {
  if (!sketch || sketch.tool !== 'select') return 0;
  return selectedSketchEdgeIndices(sketch.shape, sketch.picked).length;
}

/**
 * Extract selected edge(s) on a rectangle, closed polygon, or open polyline into minimal contiguous
 * open polyline chain(s), preserving wrap-around continuity (e.g. edge N-1 + edge 0) and arc bulges.
 */
export function extractSelectedSketchEdges(
  shape: SketchShape | null | undefined,
  picked: readonly SketchPick[] | undefined,
): ExtractSketchEdgesResult {
  const outline = asOutline(shape);
  if (!outline) {
    return { ok: false, reason: srT('sketch.reason.edgeExtrudeInvalidShape') };
  }
  const n = outline.points.length;
  const edgeCount = outline.closed ? n : n - 1;
  const edgeIndices = selectedSketchEdgeIndices(shape, picked);
  if (!edgeIndices.length) {
    return { ok: false, reason: srT('sketch.reason.edgeExtrudeNeedEdge') };
  }

  // Selecting every edge of a closed polygon preserves the closed loop directly.
  if (outline.closed && edgeIndices.length === edgeCount) {
    const fullPoly: Polygon = {
      kind: 'polygon',
      points: outline.points.map(p => [p[0], p[1]]),
      bulges: [...outline.bulges.slice(0, n)],
      closed: true,
    };
    return { ok: true, chains: [fullPoly], edgeIndices, allEdges: true };
  }

  const byStart = new Map<number, DirectedEdge>();
  const incoming = new Set<number>();
  const edges: DirectedEdge[] = [];
  for (const idx of edgeIndices) {
    const startIdx = idx;
    const endIdx = (idx + 1) % n;
    const edge: DirectedEdge = {
      index: idx,
      startIdx,
      endIdx,
      start: outline.points[startIdx],
      end: outline.points[endIdx],
      bulge: outline.bulges[idx] ?? 0,
    };
    edges.push(edge);
    byStart.set(startIdx, edge);
    incoming.add(endIdx);
  }

  // Chain starts are vertices with an outgoing selected edge and no incoming selected edge.
  const starts = edges
    .filter(e => !incoming.has(e.startIdx))
    .sort((a, b) => a.index - b.index);
  const visited = new Set<number>();
  const chains: Polygon[] = [];

  const traceFrom = (first: DirectedEdge) => {
    const pts: [number, number][] = [[first.start[0], first.start[1]]];
    const bulges: number[] = [];
    let cur: DirectedEdge | undefined = first;
    while (cur && !visited.has(cur.index)) {
      visited.add(cur.index);
      pts.push([cur.end[0], cur.end[1]]);
      bulges.push(cur.bulge);
      cur = byStart.get(cur.endIdx);
    }
    bulges.push(0);
    chains.push({
      kind: 'polygon',
      points: pts,
      bulges,
      closed: false,
    });
  };

  for (const s of starts) {
    if (!visited.has(s.index)) traceFrom(s);
  }
  for (const e of edges) {
    if (!visited.has(e.index)) traceFrom(e);
  }

  return { ok: true, chains, edgeIndices, allEdges: false };
}

/** Build a ready-to-commit SketchNode for an extracted edge chain on the exact same plane & face. */
export function buildExtractedEdgeSketchNode(
  plane: SketchPlane,
  base: SketchState['base'] | undefined,
  chain: Polygon,
  parameters: Readonly<Record<string, number>> = {},
): { readonly ok: true; readonly node: SketchNode } | { readonly ok: false; readonly reason: string } {
  const profile = openProfileOf([chain], plane, parameters);
  if ('error' in profile) {
    return { ok: false, reason: profile.error };
  }
  const node = {
    ...profile.node,
    ...(isDefaultPlane(plane) ? {} : { plane }),
    ...(base ? { on: base } : {}),
  } as SketchNode;
  return { ok: true, node };
}
