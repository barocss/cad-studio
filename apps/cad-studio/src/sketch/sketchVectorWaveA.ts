import { arcOf, trimAt, trimPreview, type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  closestPointOnArc,
  evaluateCubicBezier2D,
  exportVectorNetworkToSketchShapes,
  findClosestPointOnNetworkSegment,
  healDeleteVectorNetworkSegment,
  incidentSegments,
  splitVectorNetworkSegmentAtT,
  vertexDegree,
  type CanvasVectorNetwork,
  type TangentSymmetryMode,
  type VectorNetworkSegment,
  type VectorNetworkVertex,
} from './canvasVectorNetwork';
import { getSketchShapes, sampleBulgeArcPoints } from './sketch2dTransform';
import { collectSketchRegions, hitTestSketchRegion } from './vectorNetworkSketch';
import { srT } from './sketchReasonI18n';

/**
 * Pure Vector Network Core Wave A Operations (#118):
 * 1. Mid-path vertex insertion on ANY segment (`line`, `arc`, `cubic-bezier`) with exact curve sampling
 * 2. Open-endpoint drag Auto-Weld + `Join Selection (⌘J)` + `Smooth Join`
 * 3. `Delete & Heal Vertex (⇧⌫)` keeping closed loops & curvature continuous
 * 4. Quick `Scissor Swipe Trim` crossing multiple tails/interior walls in one atomic stroke
 * 5. `Paint Bucket (B)` fill retention after interior wall merge + `Alt+Click` wall dissolve
 * 6. 3-Mode Tangent Handle Mirroring (`independent` / `angle` / `mirror`)
 */

const EPS = 1e-6;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function findVertex(net: CanvasVectorNetwork, id: string): VectorNetworkVertex | undefined {
  return net.vertices.find(v => v.id === id);
}

/** Sample points along a bulged circular arc segment for accurate closest-point & swipe-intersection tests. */
function sampleSegmentPoints(net: CanvasVectorNetwork, seg: VectorNetworkSegment, steps = 20): P2[] {
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return [];
  const p0: P2 = [va.x, va.y];
  const p3: P2 = [vb.x, vb.y];

  if (seg.kind === 'cubic-bezier') {
    const ts = seg.tangentStart ?? [(vb.x - va.x) / 3, (vb.y - va.y) / 3];
    const te = seg.tangentEnd ?? [(va.x - vb.x) / 3, (va.y - vb.y) / 3];
    const c1: P2 = [p0[0] + ts[0], p0[1] + ts[1]];
    const c2: P2 = [p3[0] + te[0], p3[1] + te[1]];
    const pts: P2[] = [];
    for (let i = 0; i <= steps; i++) {
      pts.push(evaluateCubicBezier2D(p0, c1, c2, p3, i / steps));
    }
    return pts;
  }

  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > EPS) {
    const chord = Math.hypot(vb.x - va.x, vb.y - va.y);
    if (chord > EPS) {
      const arc = arcOf(p0, p3, seg.bulge);
      if (Number.isFinite(arc.radius) && arc.radius > EPS && Math.abs(arc.sweep) > EPS) {
        const arcSteps = Math.max(steps, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 18)));
        const pts: P2[] = [];
        for (let i = 0; i <= arcSteps; i++) {
          const ang = arc.start + (arc.sweep * i) / arcSteps;
          pts.push([arc.center[0] + Math.cos(ang) * arc.radius, arc.center[1] + Math.sin(ang) * arc.radius]);
        }
        return pts;
      }
    }
  }

  return [p0, p3];
}

/** Exact closest parameter `t ∈ (0, 1)` on any segment (`line`, minor & major `arc`, or `cubic-bezier`). */
export function findExactClosestPointOnSegment(
  net: CanvasVectorNetwork,
  seg: VectorNetworkSegment,
  worldPt: P2,
): { readonly t: number; readonly dist: number; readonly point: P2 } | null {
  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > EPS) {
    const va = findVertex(net, seg.startVertexId);
    const vb = findVertex(net, seg.endVertexId);
    if (va && vb) {
      return closestPointOnArc([va.x, va.y], [vb.x, vb.y], seg.bulge, worldPt);
    }
  }
  return findClosestPointOnNetworkSegment(net, seg, worldPt);
}

export interface MidPathInsertTarget {
  readonly segmentId: string;
  readonly segmentKind: VectorNetworkSegment['kind'];
  readonly t: number;
  readonly point: P2;
  readonly dist: number;
}

/**
 * Find the closest mid-path vertex insertion preview target on ANY segment (`line`, `arc`, `cubic-bezier`)
 * when cursor is not already hovering over an existing vertex.
 */
export function findMidPathInsertTarget(
  net: CanvasVectorNetwork,
  worldPt: P2,
  snapTolMm: number,
  candidateSegments?: readonly VectorNetworkSegment[],
): MidPathInsertTarget | null {
  const vertexGuard = snapTolMm * 0.75;
  for (const v of net.vertices) {
    if (Math.hypot(v.x - worldPt[0], v.y - worldPt[1]) <= vertexGuard) {
      return null;
    }
  }
  const segs = candidateSegments ?? net.segments;
  let best: MidPathInsertTarget | null = null;
  for (const seg of segs) {
    const hit = findExactClosestPointOnSegment(net, seg, worldPt);
    if (!hit || hit.dist > snapTolMm || hit.t <= 0.05 || hit.t >= 0.95) continue;
    if (!best || hit.dist < best.dist) {
      best = {
        segmentId: seg.id,
        segmentKind: seg.kind,
        t: hit.t,
        point: [round2(hit.point[0]), round2(hit.point[1])],
        dist: hit.dist,
      };
    }
  }
  return best;
}

/**
 * Insert a mid-path vertex on ANY segment (`line`, `arc`, `cubic-bezier`) cleanly without
 * locking into an unwanted trailing Pen branch chain (`activeVertexId: null`).
 */
export function insertMidPathVertexOnSegment(
  net: CanvasVectorNetwork,
  segmentId: string,
  t: number,
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly insertedVertexId: string } | { readonly ok: false; readonly reason: string } {
  if (!Number.isFinite(t) || t <= 0 || t >= 1) {
    return { ok: false, reason: 'Invalid split parameter t' };
  }
  const split = splitVectorNetworkSegmentAtT(net, segmentId, t);
  if (!split.ok) return split;
  const srcSeg = net.segments.find(s => s.id === segmentId);
  const sourceShapeIndex = srcSeg?.sourceShapeIndex;
  const nextVertices = sourceShapeIndex !== undefined
    ? split.next.vertices.map(v => (v.id === split.insertedVertexId ? { ...v, sourceShapeIndex } : v))
    : split.next.vertices;
  const nextSegments = sourceShapeIndex !== undefined
    ? split.next.segments.map(s =>
        s.startVertexId === split.insertedVertexId || s.endVertexId === split.insertedVertexId
          ? { ...s, sourceShapeIndex }
          : s,
      )
    : split.next.segments;
  return {
    ok: true,
    insertedVertexId: split.insertedVertexId,
    next: {
      ...split.next,
      vertices: nextVertices,
      segments: nextSegments,
      ...(net.preservedShapes ? { preservedShapes: net.preservedShapes } : {}),
      activeVertexId: null,
      selectedVertexIds: [split.insertedVertexId],
    },
  };
}

export interface OpenEndpointWeldTarget {
  readonly targetVertexId: string;
  readonly point: P2;
  readonly dist: number;
}

/**
 * Detect when a dragged open endpoint vertex (`degree === 1`) enters weld snap distance of
 * another open endpoint vertex (`degree === 1`).
 */
export function findOpenEndpointWeldTarget(
  net: CanvasVectorNetwork,
  draggedVertexId: string,
  worldPt: P2,
  snapTolMm: number,
): OpenEndpointWeldTarget | null {
  if (vertexDegree(net, draggedVertexId) !== 1) return null;
  let best: OpenEndpointWeldTarget | null = null;
  for (const v of net.vertices) {
    if (v.id === draggedVertexId) continue;
    if (vertexDegree(net, v.id) !== 1) continue;
    // Do not collapse a standalone 1-segment line onto itself
    const directOnly =
      net.segments.length === 1 &&
      ((net.segments[0].startVertexId === draggedVertexId && net.segments[0].endVertexId === v.id) ||
        (net.segments[0].endVertexId === draggedVertexId && net.segments[0].startVertexId === v.id));
    if (directOnly) continue;
    const d = Math.hypot(v.x - worldPt[0], v.y - worldPt[1]);
    if (d <= snapTolMm && (!best || d < best.dist)) {
      best = { targetVertexId: v.id, point: [v.x, v.y], dist: d };
    }
  }
  return best;
}

/**
 * Weld two open endpoints into 1 shared vertex (`0` duplicate vertices), closing/joining the path cleanly.
 */
export function weldOpenEndpoints(
  net: CanvasVectorNetwork,
  movingVertexId: string,
  targetVertexId: string,
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly weldedVertexId: string } | { readonly ok: false; readonly reason: string } {
  if (movingVertexId === targetVertexId) {
    return { ok: false, reason: srT('sketch.reason.weldSameVertex') };
  }
  const moving = findVertex(net, movingVertexId);
  const target = findVertex(net, targetVertexId);
  if (!moving || !target) {
    return { ok: false, reason: srT('sketch.reason.weldVertexNotFound') };
  }
  if (!Number.isFinite(moving.x) || !Number.isFinite(moving.y) || !Number.isFinite(target.x) || !Number.isFinite(target.y)) {
    return { ok: false, reason: srT('sketch.reason.weldVertexNotFound') };
  }

  const rewiredSegments = net.segments
    .map(seg => {
      const startVertexId = seg.startVertexId === movingVertexId ? targetVertexId : seg.startVertexId;
      const endVertexId = seg.endVertexId === movingVertexId ? targetVertexId : seg.endVertexId;
      if (startVertexId === seg.startVertexId && endVertexId === seg.endVertexId) return seg;
      return { ...seg, startVertexId, endVertexId };
    })
    // Drop only degenerate straight self-loops; preserve single-segment curved loops (cubic Bézier/arc, #1648).
    .filter(seg => seg.kind !== 'line' || seg.startVertexId !== seg.endVertexId);

  const remainingVertices = net.vertices.filter(v => v.id !== movingVertexId);

  return {
    ok: true,
    weldedVertexId: targetVertexId,
    next: {
      ...net,
      vertices: remainingVertices,
      segments: rewiredSegments,
      activeVertexId: null,
      selectedVertexIds: [targetVertexId],
      selectedSegmentIds: [],
    },
  };
}

/** Compute the outward continuation tangent vector leaving an open endpoint vertex (`degree === 1`). */
function openEndpointOutwardTangent(net: CanvasVectorNetwork, vertexId: string): P2 {
  const inc = incidentSegments(net, vertexId);
  const v = findVertex(net, vertexId);
  if (!v || inc.length === 0) return [1, 0];
  const seg = inc[0];
  const otherId = seg.startVertexId === vertexId ? seg.endVertexId : seg.startVertexId;
  const other = findVertex(net, otherId);
  if (!other) return [1, 0];

  if (seg.kind === 'cubic-bezier') {
    const h = seg.startVertexId === vertexId ? seg.tangentStart : seg.tangentEnd;
    if (h && Math.hypot(h[0], h[1]) > EPS) {
      const len = Math.hypot(h[0], h[1]);
      return [-h[0] / len, -h[1] / len];
    }
  }
  const dx = v.x - other.x;
  const dy = v.y - other.y;
  const len = Math.hypot(dx, dy);
  return len > EPS ? [dx / len, dy / len] : [1, 0];
}

/**
 * `Join Selection (⌘J)` and `Smooth Join`:
 * Connects 2 open endpoints (selected explicitly OR nearest open pair across open chains)
 * via weld (if within `weldTolMm`), straight segment, or smooth G1 Cubic Bézier (`smooth: true`).
 */
export function joinVectorNetworkSelection(
  net: CanvasVectorNetwork,
  opts: {
    readonly smooth?: boolean;
    readonly weldTolMm?: number;
    readonly allowedShapeIndices?: readonly number[];
  } = {},
): {
  readonly ok: true;
  readonly next: CanvasVectorNetwork;
  readonly joinedKind: 'weld' | 'line' | 'cubic-bezier';
  readonly endpointIds: readonly [string, string];
} | { readonly ok: false; readonly reason: string } {
  const { smooth = false, weldTolMm = 1.0, allowedShapeIndices } = opts;
  const allowedSet = allowedShapeIndices && allowedShapeIndices.length > 0
    ? new Set(allowedShapeIndices)
    : null;
  const inAllowedScope = (v: VectorNetworkVertex) =>
    !allowedSet || (v.sourceShapeIndex !== undefined && allowedSet.has(v.sourceShapeIndex));

  const selectedOpen = net.selectedVertexIds.filter(id => vertexDegree(net, id) === 1);
  let pair: [string, string] | null = null;

  if (selectedOpen.length >= 2) {
    pair = [selectedOpen[0], selectedOpen[1]];
  } else {
    const allOpen = net.vertices.filter(v => vertexDegree(net, v.id) === 1 && inAllowedScope(v));
    if (allOpen.length < 2) {
      return {
        ok: false,
        reason: allowedSet
          ? srT('sketch.reason.joinNeedSelectedOpenEnds')
          : srT('sketch.reason.joinNeedTwoOpenEnds'),
      };
    }
    let bestDist = Infinity;
    for (let i = 0; i < allOpen.length; i++) {
      for (let j = i + 1; j < allOpen.length; j++) {
        const a = allOpen[i];
        const b = allOpen[j];
        // Prefer joining endpoints from distinct shapes when available
        const sameSingleSeg =
          net.segments.length === 1 &&
          ((net.segments[0].startVertexId === a.id && net.segments[0].endVertexId === b.id) ||
            (net.segments[0].endVertexId === a.id && net.segments[0].startVertexId === b.id));
        if (sameSingleSeg) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < bestDist) {
          bestDist = d;
          pair = [a.id, b.id];
        }
      }
    }
  }

  if (!pair) {
    return { ok: false, reason: srT('sketch.reason.joinNeedDistinctOpenEnds') };
  }

  const va = findVertex(net, pair[0]);
  const vb = findVertex(net, pair[1]);
  if (!va || !vb) return { ok: false, reason: srT('sketch.reason.joinEndpointsMissing') };

  const dist = Math.hypot(vb.x - va.x, vb.y - va.y);
  if (dist <= weldTolMm) {
    const welded = weldOpenEndpoints(net, pair[0], pair[1]);
    if (!welded.ok) return welded;
    return { ok: true, next: welded.next, joinedKind: 'weld', endpointIds: pair };
  }

  const segId = `s${net.nextIdCounter}`;
  let newSeg: VectorNetworkSegment;
  let nextVertices = net.vertices;

  if (smooth) {
    const dirA = openEndpointOutwardTangent(net, va.id);
    const dirB = openEndpointOutwardTangent(net, vb.id);
    const handleLen = Math.max(2, dist * 0.33);
    newSeg = {
      id: segId,
      startVertexId: va.id,
      endVertexId: vb.id,
      kind: 'cubic-bezier',
      tangentStart: [round2(dirA[0] * handleLen), round2(dirA[1] * handleLen)],
      tangentEnd: [round2(dirB[0] * handleLen), round2(dirB[1] * handleLen)],
      ...(va.sourceShapeIndex !== undefined ? { sourceShapeIndex: va.sourceShapeIndex } : {}),
    };
    nextVertices = net.vertices.map(v =>
      v.id === va.id || v.id === vb.id ? { ...v, tangentSymmetry: 'angle' as const } : v,
    );
  } else {
    newSeg = {
      id: segId,
      startVertexId: va.id,
      endVertexId: vb.id,
      kind: 'line',
      ...(va.sourceShapeIndex !== undefined ? { sourceShapeIndex: va.sourceShapeIndex } : {}),
    };
  }

  return {
    ok: true,
    joinedKind: newSeg.kind === 'cubic-bezier' ? 'cubic-bezier' : 'line',
    endpointIds: pair,
    next: {
      ...net,
      vertices: nextVertices,
      segments: [...net.segments, newSeg],
      activeVertexId: null,
      selectedVertexIds: [],
      selectedSegmentIds: [segId],
      nextIdCounter: net.nextIdCounter + 1,
    },
  };
}

/**
 * `Delete & Heal Vertex (⇧⌫ / Shift+Backspace / Shift+Delete)`:
 * Deletes 1+ interior vertices (`degree === 2`) while healing/refitting a continuous segment
 * across neighboring vertices (smooth Cubic Bézier if either incident segment is curved, else Line),
 * keeping closed loops intact and smooth!
 */
export function deleteAndHealNetworkVertices(
  net: CanvasVectorNetwork,
  vertexIds: readonly string[],
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly healedCount: number } | { readonly ok: false; readonly reason: string } {
  if (vertexIds.length === 0) {
    return { ok: false, reason: srT('sketch.reason.healDeleteNeedVertex') };
  }

  let vertices = [...net.vertices];
  let segments = [...net.segments];
  let counter = net.nextIdCounter;
  let healedCount = 0;

  for (const vid of vertexIds) {
    const vCenter = vertices.find(v => v.id === vid);
    if (!vCenter) continue;
    const inc = segments.filter(s => s.startVertexId === vid || s.endVertexId === vid);

    if (inc.length === 1) {
      // Open endpoint: remove endpoint + its dangling segment
      segments = segments.filter(s => s.id !== inc[0].id);
      vertices = vertices.filter(v => v.id !== vid);
      healedCount += 1;
      continue;
    }

    if (inc.length !== 2) continue;

    const [segA, segB] = inc;
    const otherA = segA.startVertexId === vid ? segA.endVertexId : segA.startVertexId;
    const otherB = segB.startVertexId === vid ? segB.endVertexId : segB.startVertexId;
    if (otherA === otherB) continue;
    // Prevent collapsing a 2-vertex loop below valid closed contour
    const otherCount = vertices.length - 1;
    if (otherCount < 2) continue;

    const vA = vertices.find(v => v.id === otherA);
    const vB = vertices.find(v => v.id === otherB);
    if (!vA || !vB) continue;

    const isCurved = segA.kind !== 'line' || segB.kind !== 'line';
    const bridgedId = `s${counter++}`;
    let bridged: VectorNetworkSegment;

    if (isCurved) {
      const chordAB = Math.hypot(vB.x - vA.x, vB.y - vA.y);
      const lenA = Math.hypot(vCenter.x - vA.x, vCenter.y - vA.y);
      const lenB = Math.hypot(vB.x - vCenter.x, vB.y - vCenter.y);
      const scaleA = lenA > EPS ? Math.min(2.2, Math.max(1.0, chordAB / lenA)) : 1.25;
      const scaleB = lenB > EPS ? Math.min(2.2, Math.max(1.0, chordAB / lenB)) : 1.25;

      const rawTa: P2 =
        segA.kind === 'cubic-bezier'
          ? (segA.startVertexId === otherA ? segA.tangentStart : segA.tangentEnd) ?? [(vCenter.x - vA.x) / 3, (vCenter.y - vA.y) / 3]
          : [(vCenter.x - vA.x) * 0.45, (vCenter.y - vA.y) * 0.45];
      const rawTb: P2 =
        segB.kind === 'cubic-bezier'
          ? (segB.startVertexId === otherB ? segB.tangentStart : segB.tangentEnd) ?? [(vCenter.x - vB.x) / 3, (vCenter.y - vB.y) / 3]
          : [(vCenter.x - vB.x) * 0.45, (vCenter.y - vB.y) * 0.45];

      bridged = {
        id: bridgedId,
        startVertexId: otherA,
        endVertexId: otherB,
        kind: 'cubic-bezier',
        tangentStart: [round2(rawTa[0] * scaleA), round2(rawTa[1] * scaleA)],
        tangentEnd: [round2(rawTb[0] * scaleB), round2(rawTb[1] * scaleB)],
        ...(vCenter.sourceShapeIndex !== undefined ? { sourceShapeIndex: vCenter.sourceShapeIndex } : {}),
      };
    } else {
      bridged = {
        id: bridgedId,
        startVertexId: otherA,
        endVertexId: otherB,
        kind: 'line',
        ...(vCenter.sourceShapeIndex !== undefined ? { sourceShapeIndex: vCenter.sourceShapeIndex } : {}),
      };
    }

    segments = [...segments.filter(s => s.id !== segA.id && s.id !== segB.id), bridged];
    vertices = vertices.filter(v => v.id !== vid);
    healedCount += 1;
  }

  if (healedCount === 0) {
    return { ok: false, reason: srT('sketch.reason.healDeleteInvalidDegree') };
  }

  return {
    ok: true,
    healedCount,
    next: {
      ...net,
      vertices,
      segments,
      selectedVertexIds: [],
      selectedSegmentIds: [],
      nextIdCounter: counter,
    },
  };
}

/**
 * Plain `Delete` / `Backspace` on selected vertex(es) in Path Edit Mode (#373):
 * Removes ONLY the selected vertex(es) and their directly incident segments, leaving
 * all remaining edges & vertices intact as an open path (NEVER deleting the whole shape!).
 */
export function deleteNetworkVerticesRaw(
  net: CanvasVectorNetwork,
  vertexIds: readonly string[],
): {
  readonly ok: true;
  readonly next: CanvasVectorNetwork;
  readonly deletedVertexCount: number;
  readonly deletedSegmentCount: number;
} | { readonly ok: false; readonly reason: string } {
  const targetSet = new Set(vertexIds.filter(id => net.vertices.some(v => v.id === id)));
  if (targetSet.size === 0) {
    return { ok: false, reason: srT('sketch.reason.deleteNeedVertex') };
  }
  const remainingSegments = net.segments.filter(
    s => !targetSet.has(s.startVertexId) && !targetSet.has(s.endVertexId),
  );
  const deletedSegmentCount = net.segments.length - remainingSegments.length;
  const referencedVerts = new Set<string>();
  for (const s of remainingSegments) {
    referencedVerts.add(s.startVertexId);
    referencedVerts.add(s.endVertexId);
  }
  const remainingVertices = net.vertices.filter(v => !targetSet.has(v.id) && referencedVerts.has(v.id));
  return {
    ok: true,
    deletedVertexCount: targetSet.size,
    deletedSegmentCount,
    next: {
      ...net,
      vertices: remainingVertices,
      segments: remainingSegments,
      selectedVertexIds: [],
      selectedSegmentIds: [],
      activeVertexId: null,
    },
  };
}

/** 2D segment-segment intersection test for Scissor Swipe Trim. */
function segmentsIntersect2D(a: P2, b: P2, c: P2, d: P2): boolean {
  const ccw = (p1: P2, p2: P2, p3: P2) => (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(a, b, c);
  const d2 = ccw(a, b, d);
  const d3 = ccw(c, d, a);
  const d4 = ccw(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function polylineIntersectsPolyline(a: readonly P2[], b: readonly P2[]): boolean {
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      if (segmentsIntersect2D(a[i], a[i + 1], b[j], b[j + 1])) return true;
    }
  }
  return false;
}

/**
 * Quick `Scissor Swipe Trim`:
 * Swiping across 1+ protruding tails or interior walls in a single continuous stroke
 * trims every crossed Vector Network segment atomically (1 Undo step on pointerUp).
 */
export function scissorSwipeTrimVectorNetwork(
  net: CanvasVectorNetwork,
  swipeTrail: readonly P2[],
): {
  readonly ok: true;
  readonly next: CanvasVectorNetwork;
  readonly trimmedSegmentIds: readonly string[];
} | { readonly ok: false; readonly reason: string } {
  if (swipeTrail.length < 2) {
    return { ok: false, reason: srT('sketch.reason.scissorSwipeNeedSegment') };
  }
  const hitIds: string[] = [];
  for (const seg of net.segments) {
    const pts = sampleSegmentPoints(net, seg, seg.kind === 'line' ? 1 : 16);
    if (pts.length >= 2 && polylineIntersectsPolyline(swipeTrail, pts)) {
      hitIds.push(seg.id);
    }
  }
  if (hitIds.length === 0) {
    return { ok: false, reason: srT('sketch.reason.scissorNoSegmentsCrossed') };
  }

  let cur = net;
  const trimmed: string[] = [];
  for (const segId of hitIds) {
    if (!cur.segments.some(s => s.id === segId)) continue;
    const res = healDeleteVectorNetworkSegment(cur, segId, false);
    if (res.ok) {
      cur = res.next;
      trimmed.push(segId);
    }
  }
  if (trimmed.length === 0) {
    return { ok: false, reason: srT('sketch.reason.scissorTrimFailed') };
  }
  return { ok: true, next: cur, trimmedSegmentIds: trimmed };
}

function segmentIntersectionPoint2D(a: P2, b: P2, c: P2, d: P2): P2 | null {
  const rx = b[0] - a[0], ry = b[1] - a[1];
  const sx = d[0] - c[0], sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = c[0] - a[0], qpy = c[1] - a[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t >= 0 && t <= 1 && u > 0.01 && u < 0.99) {
    return [a[0] + rx * t, a[1] + ry * t];
  }
  return null;
}

function shapeToSampledSegments(shape: SketchShape): P2[][] {
  if (shape.kind === 'rectangle') {
    const [ax, ay] = shape.a, [bx, by] = shape.b;
    return [
      [[ax, ay], [bx, ay]],
      [[bx, ay], [bx, by]],
      [[bx, by], [ax, by]],
      [[ax, by], [ax, ay]],
    ];
  }
  if (shape.kind === 'polygon' && shape.points.length >= 2) {
    const out: P2[][] = [];
    const n = shape.points.length;
    const count = shape.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const p0: P2 = [shape.points[i][0], shape.points[i][1]];
      const p1: P2 = [shape.points[(i + 1) % n][0], shape.points[(i + 1) % n][1]];
      const bulge = shape.bulges?.[i] ?? 0;
      out.push(Math.abs(bulge) > 1e-4 ? sampleBulgeArcPoints(p0, p1, bulge, 16) : [p0, p1]);
    }
    return out;
  }
  if (shape.kind === 'circle') {
    const pts: P2[] = [];
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      pts.push([shape.c[0] + Math.cos(ang) * shape.r, shape.c[1] + Math.sin(ang) * shape.r]);
    }
    return [pts];
  }
  return [];
}

/**
 * Quick Scissor Swipe Trim on native `SketchShape[]` (including 1-boundary protruding tails,
 * closed loops, and multi-tail swipes — #118, #370).
 * Finds exact crossings along `swipeTrail` and trims each crossed interval cleanly via `trimAt`.
 */
export function scissorSwipeTrimSketchShapes(
  shapes: readonly SketchShape[],
  swipeTrail: readonly P2[],
  protectedShapes?: ReadonlySet<SketchShape>,
  tolMm = 0.75,
): {
  readonly ok: true;
  readonly shapes: SketchShape[];
  readonly intervals: readonly (readonly [P2, P2])[];
  readonly trimmedCount: number;
} | { readonly ok: false; readonly reason: string } {
  if (swipeTrail.length < 2) {
    return { ok: false, reason: srT('sketch.reason.scissorSwipeNeedSegment') };
  }

  // Collect ordered crossing points along swipeTrail
  const crossings: P2[] = [];
  for (let i = 0; i < swipeTrail.length - 1; i++) {
    const sa = swipeTrail[i];
    const sb = swipeTrail[i + 1];
    if (Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) < 1e-5) continue;
    const stepHits: { t: number; pt: P2 }[] = [];
    for (const sh of shapes) {
      if (protectedShapes?.has(sh)) continue;
      for (const poly of shapeToSampledSegments(sh)) {
        for (let k = 0; k < poly.length - 1; k++) {
          const hit = segmentIntersectionPoint2D(sa, sb, poly[k], poly[k + 1]);
          if (hit) {
            const segLen = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]) || 1;
            const t = Math.hypot(hit[0] - sa[0], hit[1] - sa[1]) / segLen;
            stepHits.push({ t, pt: hit });
          }
        }
      }
    }
    stepHits.sort((a, b) => a.t - b.t);
    for (const h of stepHits) {
      if (!crossings.some(prev => Math.hypot(prev[0] - h.pt[0], prev[1] - h.pt[1]) < 0.2)) {
        crossings.push(h.pt);
      }
    }
  }

  if (crossings.length === 0) {
    return { ok: false, reason: srT('sketch.reason.scissorNoSketchSegmentsCrossed') };
  }

  let draft: SketchShape[] = shapes.map(x =>
    x.kind === 'polygon' && !protectedShapes?.has(x) ? { ...x, pending: false } : x,
  );
  const intervals: [P2, P2][] = [];
  let trimmedCount = 0;

  for (const pt of crossings) {
    const preview = trimPreview(draft, pt, tolMm, protectedShapes, protectedShapes);
    const res = trimAt(draft, pt, tolMm, protectedShapes, undefined, protectedShapes);
    if ('error' in res) continue;
    draft = res.shapes;
    trimmedCount += 1;
    if (preview && preview.length >= 2) {
      intervals.push([preview[0], preview[preview.length - 1]]);
    } else {
      intervals.push([pt, pt]);
    }
  }

  if (trimmedCount === 0) {
    return { ok: false, reason: srT('sketch.reason.scissorNoCuttingBoundary') };
  }
  return { ok: true, shapes: draft, intervals, trimmedCount };
}

/**
 * `Paint Bucket (B)` Fill Retention after Interior Wall `Heal-Delete`:
 * Keeps merged/widened regions selected & highlighted whenever a shared interior wall
 * adjacent to an active region is dissolved!
 */
export function healDeleteSegmentWithRegionRetention(
  sketch: SketchState,
  net: CanvasVectorNetwork,
  segmentId: string,
  forceRawCut = false,
): {
  readonly ok: true;
  readonly nextNet: CanvasVectorNetwork;
  readonly nextSketch: SketchState;
  readonly retainedRegionIds: readonly string[];
  readonly healedVertices: readonly string[];
} | { readonly ok: false; readonly reason: string } {
  const prevShapes = [...getSketchShapes(sketch)];
  const prevRegions = collectSketchRegions(prevShapes);
  const prevSelectedSet = new Set(sketch.selectedRegionIds ?? []);
  const activeCentroids = prevRegions
    .filter(r => prevSelectedSet.has(r.id))
    .map(r => r.centroid);

  const deleted = healDeleteVectorNetworkSegment(net, segmentId, forceRawCut);
  if (!deleted.ok) return deleted;

  const exported = exportVectorNetworkToSketchShapes(deleted.next);
  const constructionShapes = [
    ...(sketch.done ?? []).filter(s => s.construction),
    ...(sketch.shape?.construction ? [sketch.shape] : []),
  ];
  const nextAllShapes = [...constructionShapes, ...exported];
  const nextRegions = collectSketchRegions(nextAllShapes);

  const retained = new Set<string>();
  for (const c of activeCentroids) {
    const hit = hitTestSketchRegion(nextRegions, c);
    if (hit) retained.add(hit.id);
  }
  // If user dissolved an interior wall with no prior selection (e.g. Alt+Click in Bucket mode), highlight the resulting merged region
  if (retained.size === 0 && activeCentroids.length === 0 && nextRegions.length > 0) {
    const va = findVertex(net, net.segments.find(s => s.id === segmentId)?.startVertexId ?? '');
    const vb = findVertex(net, net.segments.find(s => s.id === segmentId)?.endVertexId ?? '');
    if (va && vb) {
      const mid: P2 = [(va.x + vb.x) * 0.5, (va.y + vb.y) * 0.5];
      const hit = hitTestSketchRegion(nextRegions, mid);
      if (hit) retained.add(hit.id);
    }
  }

  const primary = exported.length > 0 ? exported[exported.length - 1] : null;
  const done = [...constructionShapes, ...exported.slice(0, -1)];
  const retainedRegionIds = [...retained];

  const nextSketch: SketchState = {
    ...sketch,
    shape: primary,
    done,
    activeOutlineIndex: undefined,
    selectedRegionIds: retainedRegionIds.length > 0 ? retainedRegionIds : undefined,
  };

  return {
    ok: true,
    nextNet: deleted.next,
    nextSketch,
    retainedRegionIds,
    healedVertices: deleted.healedVertices,
  };
}

/**
 * Quick `Alt+Click` Wall Dissolve in `Paint Bucket (B)` mode:
 * Finds the nearest interior dividing wall under the cursor, dissolves it via `Heal-Delete`,
 * and widens/retains the active filled region in 1 click!
 */
export function altClickBucketDissolveWall(
  sketch: SketchState,
  net: CanvasVectorNetwork,
  worldPt: P2,
  snapTolMm: number,
): ReturnType<typeof healDeleteSegmentWithRegionRetention> {
  let bestSeg: VectorNetworkSegment | null = null;
  let bestDist = Infinity;
  for (const seg of net.segments) {
    const hit = findExactClosestPointOnSegment(net, seg, worldPt);
    if (hit && hit.dist <= snapTolMm && hit.dist < bestDist) {
      bestDist = hit.dist;
      bestSeg = seg;
    }
  }
  if (!bestSeg) {
    return { ok: false, reason: srT('sketch.reason.dissolveWallAltClick') };
  }
  return healDeleteSegmentWithRegionRetention(sketch, net, bestSeg.id, false);
}

/**
 * Set 3-mode Tangent Handle Mirroring (`independent` | `angle` | `mirror`) on a vertex
 * and immediately harmonize paired Cubic Bézier tangent handles when switching to `angle` or `mirror`.
 */
export function setVertexTangentSymmetry(
  net: CanvasVectorNetwork,
  vertexId: string,
  mode: TangentSymmetryMode,
): CanvasVectorNetwork {
  const vert = findVertex(net, vertexId);
  if (!vert) return net;

  const nextVertices = net.vertices.map(v =>
    v.id === vertexId ? { ...v, tangentSymmetry: mode } : v,
  );

  if (mode === 'independent') {
    return { ...net, vertices: nextVertices };
  }

  // Harmonize the two incident cubic-bezier handles across `vertexId`
  const bezInc = net.segments.filter(
    s => s.kind === 'cubic-bezier' && (s.startVertexId === vertexId || s.endVertexId === vertexId),
  );
  if (bezInc.length < 2) {
    return { ...net, vertices: nextVertices };
  }

  const refSeg = bezInc[0];
  const refVec = refSeg.startVertexId === vertexId ? refSeg.tangentStart : refSeg.tangentEnd;
  if (!refVec) return { ...net, vertices: nextVertices };
  const refLen = Math.hypot(refVec[0], refVec[1]);
  if (refLen < EPS) return { ...net, vertices: nextVertices };

  const oppSeg = bezInc[1];
  const oppVec = oppSeg.startVertexId === vertexId ? oppSeg.tangentStart : oppSeg.tangentEnd;
  const oppLen = mode === 'angle' && oppVec && Math.hypot(oppVec[0], oppVec[1]) > EPS
    ? Math.hypot(oppVec[0], oppVec[1])
    : refLen;
  const scale = oppLen / refLen;
  const alignedOpp: P2 = [round2(-refVec[0] * scale), round2(-refVec[1] * scale)];

  const nextSegments = net.segments.map(s => {
    if (s.id !== oppSeg.id) return s;
    return s.startVertexId === vertexId
      ? { ...s, tangentStart: alignedOpp }
      : { ...s, tangentEnd: alignedOpp };
  });

  return {
    ...net,
    vertices: nextVertices,
    segments: nextSegments,
  };
}
