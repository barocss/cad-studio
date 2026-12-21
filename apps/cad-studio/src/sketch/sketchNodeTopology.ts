/**
 * Unified 2D Sketch Ergonomics (#97):
 * - Node topology classification (degree 1 open-end, degree 2 shared, degree >= 3 branch/T-junction ◆)
 * - Pen (`P`) analytic segment-split & T-junction connect (exact arc bulge split + De Casteljau Bézier)
 * - `Alt` snap override (suppresses snap & inference while held, resumes immediately on release)
 * - Near-cursor inference glyphs (`H`, `V`, `Mid`, `Center`, `On-Edge`, `Intersection`, `Perp`, `Tangent`, `Split & Connect`)
 * - Smart degree-2 vertex bridging delete (preserving closed contours & 2-vertex curved loops)
 */
import type { P2, SketchShape } from '@barocss/cad-model/sketch';
import type { CanvasVectorNetwork, PenSmartGuide, VectorNetworkSegment } from './canvasVectorNetwork';
import type { ModelSnapTarget2D } from './sketch2dTransform';
import { srT } from './sketchReasonI18n';
import {
  deleteAndHealNetworkVertices,
  deleteNetworkVerticesRaw,
  insertMidPathVertexOnSegment,
  type MidPathInsertTarget,
} from './sketchVectorWaveA';

export const TOPOLOGY_ERGONOMICS_CONSTANTS = Object.freeze({
  branchDiamondHalfSizePx: 6,
  sharedDotRadiusPx: 3.25,
  centerSnapTolMultiplier: 0.85,
  maxNearCursorGlyphs: 2,
});

export type TopologyNodeRole = 'open-end' | 'shared' | 'branch';

export interface TopologyNodeMarker {
  readonly vertexId: string;
  readonly x: number;
  readonly y: number;
  readonly degree: number;
  readonly role: TopologyNodeRole;
}

export interface TopologyClassificationSummary {
  readonly nodes: readonly TopologyNodeMarker[];
  readonly openCount: number;
  readonly sharedCount: number;
  readonly branchCount: number;
}

/**
 * Classifies every vertex in a `CanvasVectorNetwork` by its incident segment degree:
 * - degree 1 -> `'open-end'` (orange ring)
 * - degree 2 -> `'shared'` (subtle filled circle)
 * - degree >= 3 -> `'branch'` (distinct crisp diamond ◆)
 */
export function classifyVectorNetworkTopologyNodes(
  net: CanvasVectorNetwork,
): TopologyClassificationSummary {
  if (net.vertices.length === 0) {
    return { nodes: [], openCount: 0, sharedCount: 0, branchCount: 0 };
  }
  const degreeMap = new Map<string, number>();
  for (const seg of net.segments) {
    degreeMap.set(seg.startVertexId, (degreeMap.get(seg.startVertexId) ?? 0) + 1);
    degreeMap.set(seg.endVertexId, (degreeMap.get(seg.endVertexId) ?? 0) + 1);
  }

  const nodes: TopologyNodeMarker[] = [];
  let openCount = 0;
  let sharedCount = 0;
  let branchCount = 0;

  for (const v of net.vertices) {
    const degree = degreeMap.get(v.id) ?? 0;
    if (degree === 0) continue;
    const role: TopologyNodeRole = degree === 1 ? 'open-end' : degree === 2 ? 'shared' : 'branch';
    if (role === 'open-end') openCount += 1;
    else if (role === 'shared') sharedCount += 1;
    else branchCount += 1;
    nodes.push({ vertexId: v.id, x: v.x, y: v.y, degree, role });
  }
  return { nodes, openCount, sharedCount, branchCount };
}

export type PenSplitConnectResult =
  | {
      readonly ok: true;
      readonly next: CanvasVectorNetwork;
      readonly junctionVertexId: string;
      readonly createdSegmentId: string | null;
      readonly mode: 'started-branch' | 'connected-t-junction';
      readonly junctionDegree: number;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

/**
 * Analytically splits an existing segment (Line, Arc via `Math.tan(remainingSweep / 4)`, or Cubic Bézier
 * via De Casteljau) and either:
 * - starts a Pen branch from the new split vertex (`activeVertexId === null`), OR
 * - connects the active Pen chain into the split vertex, forming a shared degree-3 T-junction!
 */
export function penSplitAndConnectSegment(
  net: CanvasVectorNetwork,
  segmentId: string,
  t: number,
): PenSplitConnectResult {
  const prevActiveId = net.activeVertexId;
  const split = insertMidPathVertexOnSegment(net, segmentId, t);
  if (!split.ok) {
    return { ok: false, reason: srT('sketch.reason.topologySplitFailed') };
  }

  const junctionId = split.insertedVertexId;

  // Case 1: Starting a new Pen branch directly from a mid-segment point
  if (!prevActiveId || prevActiveId === junctionId) {
    const nextNet: CanvasVectorNetwork = {
      ...split.next,
      activeVertexId: junctionId,
      selectedVertexIds: [junctionId],
    };
    const deg = nextNet.segments.filter(s => s.startVertexId === junctionId || s.endVertexId === junctionId).length;
    return {
      ok: true,
      next: nextNet,
      junctionVertexId: junctionId,
      createdSegmentId: null,
      mode: 'started-branch',
      junctionDegree: deg,
    };
  }

  // Case 2: Connecting the active Pen chain into the split point -> degree-3 T-junction!
  const alreadyLinked = split.next.segments.some(
    s =>
      (s.startVertexId === prevActiveId && s.endVertexId === junctionId)
      || (s.startVertexId === junctionId && s.endVertexId === prevActiveId),
  );
  let nextCounter = split.next.nextIdCounter;
  let createdSegId: string | null = null;
  let segments = split.next.segments;
  if (!alreadyLinked) {
    createdSegId = `s${nextCounter++}`;
    const newSeg: VectorNetworkSegment = {
      id: createdSegId,
      startVertexId: prevActiveId,
      endVertexId: junctionId,
      kind: 'line',
    };
    segments = [...segments, newSeg];
  }

  const nextNet: CanvasVectorNetwork = {
    ...split.next,
    segments,
    activeVertexId: null,
    pendingOutHandle: null,
    selectedVertexIds: [junctionId],
    nextIdCounter: nextCounter,
  };
  const deg = nextNet.segments.filter(s => s.startVertexId === junctionId || s.endVertexId === junctionId).length;

  return {
    ok: true,
    next: nextNet,
    junctionVertexId: junctionId,
    createdSegmentId: createdSegId,
    mode: 'connected-t-junction',
    junctionDegree: deg,
  };
}

/** True when `Alt` (or `Meta`) is held to temporarily pause snap & inference locking (#97). */
export function isSnapSuppressedByModifier(modifiers: {
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
}): boolean {
  return Boolean(modifiers.altKey || modifiers.metaKey);
}

export type CursorInferenceGlyphKind =
  | 'split-connect'
  | 'horizontal'
  | 'vertical'
  | 'mid'
  | 'center'
  | 'on-edge'
  | 'intersection'
  | 'perp'
  | 'tangent';

export interface CursorInferenceGlyph {
  readonly kind: CursorInferenceGlyphKind;
  readonly symbol: string;
  readonly labelKey: string;
  readonly color: string;
}

export interface CursorInferenceGlyphSummary {
  readonly suppressed: boolean;
  readonly glyphs: readonly CursorInferenceGlyph[];
}

const GLYPH_SPEC: Readonly<Record<CursorInferenceGlyphKind, { readonly symbol: string; readonly labelKey: string; readonly color: string }>> = Object.freeze({
  'split-connect': Object.freeze({ symbol: '⊥+', labelKey: 'sketch.glyph.splitConnect', color: '#38bdf8' }),
  horizontal: Object.freeze({ symbol: 'H', labelKey: 'sketch.glyph.horizontal', color: '#60a5fa' }),
  vertical: Object.freeze({ symbol: 'V', labelKey: 'sketch.glyph.vertical', color: '#60a5fa' }),
  mid: Object.freeze({ symbol: '△', labelKey: 'sketch.glyph.mid', color: '#34d399' }),
  center: Object.freeze({ symbol: '◎', labelKey: 'sketch.glyph.center', color: '#38bdf8' }),
  'on-edge': Object.freeze({ symbol: '◉', labelKey: 'sketch.glyph.onEdge', color: '#94a3b8' }),
  intersection: Object.freeze({ symbol: '×', labelKey: 'sketch.glyph.intersection', color: '#f59e0b' }),
  perp: Object.freeze({ symbol: '⊥', labelKey: 'sketch.glyph.perp', color: '#c084fc' }),
  tangent: Object.freeze({ symbol: '◯', labelKey: 'sketch.glyph.tangent', color: '#f472b6' }),
});

/**
 * Resolves crisp near-cursor snap & inference glyphs (`H`, `V`, `Mid`, `Center`, `On-Edge`,
 * `Intersection`, `Perp`, `Tangent`, `Split & Connect`).
 * Never mutates geometry or creates constraints prematurely; returns empty when `Alt` suppresses snap.
 */
export function resolveNearCursorInferenceGlyphs(options: {
  readonly hoverWorld: P2 | null;
  readonly net: CanvasVectorNetwork;
  readonly shapes: readonly SketchShape[];
  readonly smartGuides: readonly PenSmartGuide[];
  readonly lockedModelSnaps: readonly ModelSnapTarget2D[];
  readonly midPathInsert: MidPathInsertTarget | null;
  readonly isPenMode: boolean;
  readonly tolMm: number;
  readonly suppressed: boolean;
}): CursorInferenceGlyphSummary {
  if (options.suppressed) {
    return { suppressed: true, glyphs: [] };
  }
  if (!options.hoverWorld) {
    return { suppressed: false, glyphs: [] };
  }

  const found: CursorInferenceGlyphKind[] = [];
  const pushUnique = (k: CursorInferenceGlyphKind) => {
    if (!found.includes(k) && found.length < TOPOLOGY_ERGONOMICS_CONSTANTS.maxNearCursorGlyphs) {
      found.push(k);
    }
  };

  // 1. Pen segment-split & connect indicator
  if (options.isPenMode && options.midPathInsert) {
    pushUnique('split-connect');
  }

  // 2. Circle / Slot Center proximity
  const centerTol = Math.max(1.2, options.tolMm * TOPOLOGY_ERGONOMICS_CONSTANTS.centerSnapTolMultiplier);
  for (const sh of options.shapes) {
    if (sh.kind === 'circle') {
      if (Math.hypot(sh.c[0] - options.hoverWorld[0], sh.c[1] - options.hoverWorld[1]) <= centerTol) {
        pushUnique('center');
        break;
      }
    } else if (sh.kind === 'slot') {
      if (
        Math.hypot(sh.a[0] - options.hoverWorld[0], sh.a[1] - options.hoverWorld[1]) <= centerTol
        || Math.hypot(sh.b[0] - options.hoverWorld[0], sh.b[1] - options.hoverWorld[1]) <= centerTol
      ) {
        pushUnique('center');
        break;
      }
    }
  }

  // 3. Locked 3D Model Snap Targets (centre, mid, crossing, end/quadrant/origin)
  for (const snap of options.lockedModelSnaps) {
    if (snap.kind === 'centre' || snap.kind === 'origin') pushUnique('center');
    else if (snap.kind === 'mid') pushUnique('mid');
    else if (snap.kind === 'crossing') pushUnique('intersection');
    else if (snap.kind === 'end' || snap.kind === 'quadrant') pushUnique('on-edge');
  }

  // 4. Branch / T-Junction (degree >= 3) vertex proximity -> Intersection glyph
  const topo = classifyVectorNetworkTopologyNodes(options.net);
  for (const node of topo.nodes) {
    if (node.role === 'branch' && Math.hypot(node.x - options.hoverWorld[0], node.y - options.hoverWorld[1]) <= centerTol) {
      pushUnique('intersection');
      break;
    }
  }

  // 5. Smart Inference Guides (H, V, Mid, Perp, Tangent)
  for (const g of options.smartGuides) {
    if (g.kind === 'horizontal' || g.kind === 'align-y') pushUnique('horizontal');
    else if (g.kind === 'vertical' || g.kind === 'align-x') pushUnique('vertical');
    else if (g.kind === 'midpoint') pushUnique('mid');
    else if (g.kind === 'perpendicular') pushUnique('perp');
    else if (g.kind === 'tangent') pushUnique('tangent');
  }

  // 6. On-Edge projection (when hovering mid-segment outside Pen mode)
  if (!options.isPenMode && options.midPathInsert) {
    pushUnique('on-edge');
  }

  return {
    suppressed: false,
    glyphs: found.map(kind => ({ kind, ...GLYPH_SPEC[kind] })),
  };
}

export type SmartVertexDeleteResult =
  | {
      readonly ok: true;
      readonly next: CanvasVectorNetwork;
      readonly bridged: boolean;
      readonly deletedCount: number;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

/**
 * Smart vertex deletion for Path Edit Mode (#97):
 * - Plain Delete/Backspace on degree-2 vertices cleanly bridges their two neighboring endpoints
 *   (preserving closed contours and smooth curves without corrupting 2-vertex curved loops!).
 * - Degree-1 open endpoints, degree >= 3 branch junctions, or `rawCut: true` (`Shift+Delete`)
 *   remove cleanly via `deleteNetworkVerticesRaw`.
 */
export function smartDeleteSelectedVertices(
  net: CanvasVectorNetwork,
  vertexIds: readonly string[],
  opts?: { readonly rawCut?: boolean },
): SmartVertexDeleteResult {
  if (vertexIds.length === 0) {
    return { ok: false, reason: srT('sketch.reason.deleteNeedVertex') };
  }

  if (opts?.rawCut) {
    const raw = deleteNetworkVerticesRaw(net, vertexIds);
    if (!raw.ok) return { ok: false, reason: raw.reason };
    return { ok: true, next: raw.next, bridged: false, deletedCount: raw.deletedVertexCount };
  }

  // Check if any selected vertex is degree-2 and safely bridgeable (without collapsing a 2-vertex curved loop)
  const degreeMap = new Map<string, number>();
  for (const seg of net.segments) {
    degreeMap.set(seg.startVertexId, (degreeMap.get(seg.startVertexId) ?? 0) + 1);
    degreeMap.set(seg.endVertexId, (degreeMap.get(seg.endVertexId) ?? 0) + 1);
  }
  const hasBridgeableDeg2 = vertexIds.some(vid => {
    if ((degreeMap.get(vid) ?? 0) !== 2) return false;
    const inc = net.segments.filter(s => s.startVertexId === vid || s.endVertexId === vid);
    if (inc.length !== 2) return false;
    const otherA = inc[0]!.startVertexId === vid ? inc[0]!.endVertexId : inc[0]!.startVertexId;
    const otherB = inc[1]!.startVertexId === vid ? inc[1]!.endVertexId : inc[1]!.startVertexId;
    // Do NOT bridge a 2-vertex curved loop (`otherA === otherB`), keep it safe!
    return otherA !== otherB && net.vertices.length - 1 >= 2;
  });

  if (hasBridgeableDeg2) {
    const healed = deleteAndHealNetworkVertices(net, vertexIds);
    if (healed.ok) {
      return { ok: true, next: healed.next, bridged: true, deletedCount: healed.healedCount };
    }
  }

  const raw = deleteNetworkVerticesRaw(net, vertexIds);
  if (!raw.ok) return { ok: false, reason: raw.reason };
  return { ok: true, next: raw.next, bridged: false, deletedCount: raw.deletedVertexCount };
}
