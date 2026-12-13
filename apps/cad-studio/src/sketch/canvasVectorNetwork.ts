import type { P2, Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  bendSegmentToCircularArc,
  bendSegmentToCubicBezier,
  collectSketchRegions,
  computeDissolvedSharedWalls,
  computeVertexCornerHandles,
  hitTestSketchRegion,
  rectangleToPolygon,
  togglePaintBucketRegion,
  type PaintBucketToggleResult,
  type VectorNetworkRegion,
  type VertexCornerHandle,
} from './vectorNetworkSketch';

/**
 * Canvas-First Figma Vector Network Engine (Issue #72).
 *
 * Data structures mirror `barocss/cad#3513` (PR #3526) Vector Network primitives
 * (`vertices` + `segments` + `tangentStart`/`tangentEnd` + `bulge` + `regions`)
 * so the studio can swap to the native `@barocss/cad` v0.5.0 kernel adapter cleanly.
 */

export type CanvasVectorTool = 'select' | 'pen' | 'bend' | 'paint-bucket';

export type TangentSymmetryMode = 'mirror' | 'angle' | 'independent';

export interface VectorNetworkVertex {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly cornerRadius?: number;
  readonly tangentSymmetry: TangentSymmetryMode;
}

export interface VectorNetworkSegment {
  readonly id: string;
  readonly startVertexId: string;
  readonly endVertexId: string;
  readonly kind: 'line' | 'arc' | 'cubic-bezier';
  /** Circular arc bulge (`tan(sweep / 4)`) when `kind === 'arc'`. */
  readonly bulge?: number;
  /** Outgoing tangent offset relative to start vertex (`c1 - p0`) when `kind === 'cubic-bezier'`. */
  readonly tangentStart?: P2;
  /** Incoming tangent offset relative to end vertex (`c2 - p3`) when `kind === 'cubic-bezier'`. */
  readonly tangentEnd?: P2;
}

export interface CanvasVectorNetwork {
  readonly vertices: readonly VectorNetworkVertex[];
  readonly segments: readonly VectorNetworkSegment[];
  readonly activeVertexId: string | null;
  readonly selectedVertexIds: readonly string[];
  readonly selectedSegmentIds: readonly string[];
  readonly activeTool: CanvasVectorTool;
  readonly nextIdCounter: number;
}

export interface TangentHandleView {
  readonly segmentId: string;
  readonly vertexId: string;
  readonly end: 'start' | 'end';
  readonly anchor: P2;
  readonly handle: P2;
  readonly symmetry: TangentSymmetryMode;
}

export interface CanvasBendFeedback {
  readonly segmentId: string;
  readonly kind: 'arc' | 'cubic-bezier';
  readonly readout: string;
  readonly radius?: number;
}

export interface CanvasPaintBucketHover {
  readonly regions: readonly VectorNetworkRegion[];
  readonly hoveredRegion: VectorNetworkRegion | null;
  readonly selectedRegionIds: readonly string[];
  readonly dissolvedWalls: readonly (readonly [P2, P2])[];
  readonly hoverReadout: string | null;
}

export interface ModifierFlags {
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
}

const EPS = 1e-6;
const SNAP_DEG_STEP = 15;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/** Snap a 2D vector's angle to 15-degree increments while preserving its length. */
export function snapVectorAngle15Deg(dx: number, dy: number): P2 {
  const len = Math.hypot(dx, dy);
  if (len < EPS) return [0, 0];
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedRad = (Math.round(deg / SNAP_DEG_STEP) * SNAP_DEG_STEP * Math.PI) / 180;
  return [round2(Math.cos(snappedRad) * len), round2(Math.sin(snappedRad) * len)];
}

export function createEmptyCanvasVectorNetwork(activeTool: CanvasVectorTool = 'pen'): CanvasVectorNetwork {
  return {
    vertices: [],
    segments: [],
    activeVertexId: null,
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeTool,
    nextIdCounter: 1,
  };
}

export function vertexDegree(net: CanvasVectorNetwork, vertexId: string): number {
  let deg = 0;
  for (const seg of net.segments) {
    if (seg.startVertexId === vertexId) deg++;
    if (seg.endVertexId === vertexId) deg++;
  }
  return deg;
}

export function incidentSegments(net: CanvasVectorNetwork, vertexId: string): readonly VectorNetworkSegment[] {
  return net.segments.filter(s => s.startVertexId === vertexId || s.endVertexId === vertexId);
}

function findVertex(net: CanvasVectorNetwork, id: string): VectorNetworkVertex | undefined {
  return net.vertices.find(v => v.id === id);
}

function projectPointOnSegment(p: P2, a: P2, b: P2): { t: number; dist: number; proj: P2 } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) {
    return { t: 0, dist: Math.hypot(p[0] - a[0], p[1] - a[1]), proj: a };
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  const proj: P2 = [a[0] + dx * t, a[1] + dy * t];
  return { t, dist: Math.hypot(p[0] - proj[0], p[1] - proj[1]), proj };
}

/**
 * True Pen Tool (`P`) click or click+drag placement:
 * - Click (`!dragHandleOut`): places sharp corner vertex.
 * - Click + Drag (`dragHandleOut`): places smooth Cubic Bézier vertex (`Mirror Angle & Length`),
 *   with `Shift` snapping handle angle to 15° increments.
 * - Clicking an existing vertex snaps & branches (arbitrary degree 3+ networks).
 * - Clicking mid-segment splits that segment and branches a T-junction vertex.
 */
export function penPlaceVertex(
  net: CanvasVectorNetwork,
  point: P2,
  dragHandleOut?: P2 | null,
  modifiers: ModifierFlags = {},
  snapTol = 2.0,
): {
  readonly next: CanvasVectorNetwork;
  readonly placedVertexId: string;
  readonly branchedFromExisting: boolean;
  readonly splitSegmentId: string | null;
} {
  let counter = net.nextIdCounter;
  const vertices = [...net.vertices];
  const segments = [...net.segments];

  let targetVertexId: string | null = null;
  let branchedFromExisting = false;
  let splitSegmentId: string | null = null;

  // 1. Check snap to existing vertex (closes loop or starts/ends arbitrary-degree branch)
  for (const v of vertices) {
    if (Math.hypot(v.x - point[0], v.y - point[1]) <= snapTol) {
      targetVertexId = v.id;
      branchedFromExisting = true;
      break;
    }
  }

  // 2. Check snap to mid-segment (split edge to form a degree-3 T-junction)
  if (!targetVertexId) {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const va = vertices.find(v => v.id === seg.startVertexId);
      const vb = vertices.find(v => v.id === seg.endVertexId);
      if (!va || !vb) continue;
      const hit = projectPointOnSegment(point, [va.x, va.y], [vb.x, vb.y]);
      if (hit.dist <= snapTol && hit.t > 0.08 && hit.t < 0.92) {
        const splitId = `v${counter++}`;
        const splitVertex: VectorNetworkVertex = {
          id: splitId,
          x: round2(hit.proj[0]),
          y: round2(hit.proj[1]),
          tangentSymmetry: 'independent',
        };
        vertices.push(splitVertex);
        const segA: VectorNetworkSegment = {
          id: `s${counter++}`,
          startVertexId: seg.startVertexId,
          endVertexId: splitId,
          kind: 'line',
        };
        const segB: VectorNetworkSegment = {
          id: `s${counter++}`,
          startVertexId: splitId,
          endVertexId: seg.endVertexId,
          kind: 'line',
        };
        segments.splice(i, 1, segA, segB);
        targetVertexId = splitId;
        splitSegmentId = seg.id;
        branchedFromExisting = true;
        break;
      }
    }
  }

  // 3. Normalize drag handle if user dragged to create a smooth Cubic Bézier node
  let handleOut: P2 | null = null;
  if (dragHandleOut && Math.hypot(dragHandleOut[0], dragHandleOut[1]) > 0.5) {
    handleOut = modifiers.shiftKey
      ? snapVectorAngle15Deg(dragHandleOut[0], dragHandleOut[1])
      : [round2(dragHandleOut[0]), round2(dragHandleOut[1])];
  }

  // 4. Create new vertex if not snapped
  if (!targetVertexId) {
    const newId = `v${counter++}`;
    vertices.push({
      id: newId,
      x: round2(point[0]),
      y: round2(point[1]),
      tangentSymmetry: handleOut ? 'mirror' : 'independent',
    });
    targetVertexId = newId;
  }

  // 5. Connect from activeVertexId -> targetVertexId if activeVertexId is set and distinct
  let newSegmentId: string | null = null;
  if (net.activeVertexId && net.activeVertexId !== targetVertexId) {
    const prevId = net.activeVertexId;
    const prevVert = vertices.find(v => v.id === prevId);
    const currVert = vertices.find(v => v.id === targetVertexId);
    // Check if previous vertex had an outgoing smooth handle from its incoming bezier
    let prevOutHandle: P2 | null = null;
    if (prevVert && prevVert.tangentSymmetry === 'mirror') {
      const incoming = segments.find(s => s.endVertexId === prevId && s.kind === 'cubic-bezier' && s.tangentEnd);
      if (incoming?.tangentEnd) {
        prevOutHandle = [round2(-incoming.tangentEnd[0]), round2(-incoming.tangentEnd[1])];
      }
    }
    const isBezier = Boolean(handleOut || prevOutHandle);
    newSegmentId = `s${counter++}`;
    if (isBezier && prevVert && currVert) {
      const dx = currVert.x - prevVert.x;
      const dy = currVert.y - prevVert.y;
      const tangentStart: P2 = prevOutHandle ?? [round2(dx / 3), round2(dy / 3)];
      const tangentEnd: P2 = handleOut
        ? [round2(-handleOut[0]), round2(-handleOut[1])]
        : [round2(-dx / 3), round2(-dy / 3)];
      segments.push({
        id: newSegmentId,
        startVertexId: prevId,
        endVertexId: targetVertexId,
        kind: 'cubic-bezier',
        tangentStart,
        tangentEnd,
      });
    } else {
      segments.push({
        id: newSegmentId,
        startVertexId: prevId,
        endVertexId: targetVertexId,
        kind: 'line',
      });
    }
  }

  return {
    next: {
      ...net,
      vertices,
      segments,
      activeVertexId: targetVertexId,
      selectedVertexIds: [targetVertexId],
      selectedSegmentIds: newSegmentId ? [newSegmentId] : net.selectedSegmentIds,
      nextIdCounter: counter,
    },
    placedVertexId: targetVertexId,
    branchedFromExisting,
    splitSegmentId,
  };
}

/**
 * Collect all visible diamond Cubic Bézier tangent handles for the current selection
 * (selected vertices or selected segments).
 */
export function getVisibleTangentHandles(net: CanvasVectorNetwork): readonly TangentHandleView[] {
  const selVerts = new Set(net.selectedVertexIds);
  const selSegs = new Set(net.selectedSegmentIds);
  const handles: TangentHandleView[] = [];

  for (const seg of net.segments) {
    if (seg.kind !== 'cubic-bezier') continue;
    const segSelected = selSegs.has(seg.id);
    const startVert = findVertex(net, seg.startVertexId);
    const endVert = findVertex(net, seg.endVertexId);
    if (startVert && seg.tangentStart && (segSelected || selVerts.has(startVert.id))) {
      handles.push({
        segmentId: seg.id,
        vertexId: startVert.id,
        end: 'start',
        anchor: [startVert.x, startVert.y],
        handle: [round2(startVert.x + seg.tangentStart[0]), round2(startVert.y + seg.tangentStart[1])],
        symmetry: startVert.tangentSymmetry,
      });
    }
    if (endVert && seg.tangentEnd && (segSelected || selVerts.has(endVert.id))) {
      handles.push({
        segmentId: seg.id,
        vertexId: endVert.id,
        end: 'end',
        anchor: [endVert.x, endVert.y],
        handle: [round2(endVert.x + seg.tangentEnd[0]), round2(endVert.y + seg.tangentEnd[1])],
        symmetry: endVert.tangentSymmetry,
      });
    }
  }
  return handles;
}

/**
 * Interactive drag of a Cubic Bézier diamond tangent handle directly on the 2D canvas:
 * - Default: mirrors the paired tangent handle across the shared vertex (`Mirror Angle & Length`).
 * - `Alt/Option`: breaks symmetry (`independent` cusp) without disturbing the opposite handle.
 * - `Shift`: snaps handle angle to 15° increments.
 */
export function dragBezierTangentHandle(
  net: CanvasVectorNetwork,
  segmentId: string,
  end: 'start' | 'end',
  targetWorldPt: P2,
  modifiers: ModifierFlags = {},
): CanvasVectorNetwork {
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg || seg.kind !== 'cubic-bezier') return net;
  const vertexId = end === 'start' ? seg.startVertexId : seg.endVertexId;
  const vert = findVertex(net, vertexId);
  if (!vert) return net;

  let dx = targetWorldPt[0] - vert.x;
  let dy = targetWorldPt[1] - vert.y;
  if (modifiers.shiftKey) {
    [dx, dy] = snapVectorAngle15Deg(dx, dy);
  } else {
    dx = round2(dx);
    dy = round2(dy);
  }
  const nextOffset: P2 = [dx, dy];
  const breakSymmetry = Boolean(modifiers.altKey);
  const nextSymmetry: TangentSymmetryMode = breakSymmetry ? 'independent' : vert.tangentSymmetry;

  const nextVertices = net.vertices.map(v =>
    v.id === vertexId ? { ...v, tangentSymmetry: nextSymmetry } : v,
  );

  const nextSegments = net.segments.map(s => {
    if (s.id === segmentId) {
      return end === 'start'
        ? { ...s, tangentStart: nextOffset }
        : { ...s, tangentEnd: nextOffset };
    }
    // Mirror paired tangent handle on any other cubic-bezier sharing `vertexId`
    if (!breakSymmetry && nextSymmetry !== 'independent' && s.kind === 'cubic-bezier') {
      if (s.startVertexId === vertexId && s.tangentStart) {
        const oppLen = nextSymmetry === 'angle' ? Math.hypot(s.tangentStart[0], s.tangentStart[1]) : Math.hypot(dx, dy);
        const curLen = Math.hypot(dx, dy);
        const scale = curLen > EPS ? oppLen / curLen : 0;
        return { ...s, tangentStart: [round2(-dx * scale), round2(-dy * scale)] as P2 };
      }
      if (s.endVertexId === vertexId && s.tangentEnd) {
        const oppLen = nextSymmetry === 'angle' ? Math.hypot(s.tangentEnd[0], s.tangentEnd[1]) : Math.hypot(dx, dy);
        const curLen = Math.hypot(dx, dy);
        const scale = curLen > EPS ? oppLen / curLen : 0;
        return { ...s, tangentEnd: [round2(-dx * scale), round2(-dy * scale)] as P2 };
      }
    }
    return s;
  });

  return {
    ...net,
    vertices: nextVertices,
    segments: nextSegments,
  };
}

/**
 * Drag any vertex (including degree 3+ branch vertices) and rubber-band all incident
 * Lines, Arcs, and Cubic Béziers simultaneously.
 */
export function moveVectorNetworkVertex(
  net: CanvasVectorNetwork,
  vertexId: string,
  nextPos: P2,
): CanvasVectorNetwork {
  const exists = net.vertices.some(v => v.id === vertexId);
  if (!exists || !nextPos.every(Number.isFinite)) return net;
  return {
    ...net,
    vertices: net.vertices.map(v =>
      v.id === vertexId ? { ...v, x: round2(nextPos[0]), y: round2(nextPos[1]) } : v,
    ),
  };
}

/**
 * Direct Canvas `⌘+Drag` / `Ctrl+Drag` Bend Tool (no Dock click required):
 * - Default (`altKey: false`): bends segment into exact Circular Arc with `R` badge readout.
 * - `⌥+⌘+Drag` (`altKey: true`): bends segment into Cubic Bézier with live diamond tangent handles.
 */
export function applyCanvasDirectBend(
  net: CanvasVectorNetwork,
  segmentId: string,
  dragPoint: P2,
  options: { readonly altKey?: boolean } = {},
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly feedback: CanvasBendFeedback } | { readonly ok: false; readonly reason: string } {
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg) return { ok: false, reason: 'Segment not found.' };
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return { ok: false, reason: 'Segment endpoints missing.' };
  const a: P2 = [va.x, va.y];
  const b: P2 = [vb.x, vb.y];

  if (options.altKey) {
    const res = bendSegmentToCubicBezier(a, b, dragPoint, true);
    if (!res.ok) return res;
    const [, c1, c2] = res.shape.poles;
    const tangentStart: P2 = [round2(c1[0] - a[0]), round2(c1[1] - a[1])];
    const tangentEnd: P2 = [round2(c2[0] - b[0]), round2(c2[1] - b[1])];
    const nextSegments = net.segments.map(s =>
      s.id === segmentId
        ? { ...s, kind: 'cubic-bezier' as const, bulge: undefined, tangentStart, tangentEnd }
        : s,
    );
    return {
      ok: true,
      next: { ...net, segments: nextSegments, selectedSegmentIds: [segmentId] },
      feedback: { segmentId, kind: 'cubic-bezier', readout: res.readout },
    };
  }

  const tmpPoly: Polygon = { kind: 'polygon', points: [[a[0], a[1]], [b[0], b[1]]], closed: false, pending: false };
  const res = bendSegmentToCircularArc(tmpPoly, 0, dragPoint);
  if (!res.ok) return res;
  const nextSegments = net.segments.map(s =>
    s.id === segmentId
      ? { ...s, kind: 'arc' as const, bulge: res.bulge, tangentStart: undefined, tangentEnd: undefined }
      : s,
  );
  return {
    ok: true,
    next: { ...net, segments: nextSegments, selectedSegmentIds: [segmentId] },
    feedback: { segmentId, kind: 'arc', radius: res.radius, readout: res.readout },
  };
}

/**
 * Direct Canvas Paint Bucket (`B`) hover & hit-test evaluation:
 * Returns live regions, hovered region highlight + area badge, and dissolved internal walls.
 */
export function evaluateCanvasPaintBucketHover(
  sketch: SketchState | null,
  hoveredWorldPt: P2 | null,
): CanvasPaintBucketHover {
  if (!sketch) {
    return { regions: [], hoveredRegion: null, selectedRegionIds: [], dissolvedWalls: [], hoverReadout: null };
  }
  const shapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const regions = collectSketchRegions(shapes);
  const selectedRegionIds = sketch.selectedRegionIds ?? [];
  const dissolvedWalls = computeDissolvedSharedWalls(regions, selectedRegionIds);
  const hoveredRegion = hoveredWorldPt ? hitTestSketchRegion(regions, hoveredWorldPt) : null;
  const isSelected = hoveredRegion ? selectedRegionIds.includes(hoveredRegion.id) : false;
  const hoverReadout = hoveredRegion
    ? `${isSelected ? 'Hole / Exclude' : 'Solid Profile'} · ${round2(hoveredRegion.area)} mm²`
    : null;
  return {
    regions,
    hoveredRegion,
    selectedRegionIds,
    dissolvedWalls,
    hoverReadout,
  };
}

/**
 * Direct Canvas Paint Bucket (`B`) click: toggles the region directly under `worldPt`
 * between Active Solid Profile and Hole / Excluded without touching any Dock chips.
 */
export function clickCanvasPaintBucket(
  sketch: SketchState,
  worldPt: P2,
  shiftKey = false,
): { readonly next: SketchState; readonly result: PaintBucketToggleResult; readonly region: VectorNetworkRegion } | null {
  const shapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const regions = collectSketchRegions(shapes);
  const hit = hitTestSketchRegion(regions, worldPt);
  if (!hit) return null;
  const result = togglePaintBucketRegion(regions, sketch.selectedRegionIds, hit.id, shiftKey);
  return {
    region: hit,
    result,
    next: {
      ...sketch,
      selectedRegionIds: result.selectedRegionIds.length > 0 ? [...result.selectedRegionIds] : undefined,
    },
  };
}

/**
 * Collect on-canvas circular vertex corner-radius dot handles for the active polygon or rectangle
 * (including vertices adjacent to curved Arc edges — Issue #72 Bug #4).
 */
export function collectActiveCanvasCornerHandles(
  sketch: SketchState | null,
  selectedVertexIndices?: readonly number[],
): { readonly polygon: Polygon; readonly handles: readonly VertexCornerHandle[] } | null {
  if (!sketch?.shape) return null;
  let poly: Polygon | null = null;
  if (sketch.shape.kind === 'polygon' && sketch.shape.closed) {
    poly = sketch.shape;
  } else if (sketch.shape.kind === 'rectangle') {
    poly = rectangleToPolygon(sketch.shape);
  }
  if (!poly) return null;
  const indices = selectedVertexIndices && selectedVertexIndices.length > 0
    ? selectedVertexIndices
    : poly.points.map((_, i) => i);
  const handles = computeVertexCornerHandles(poly, indices);
  return { polygon: poly, handles };
}

/**
 * Hydrate a `CanvasVectorNetwork` from the active `SketchState` (polygons, rectangles, beziers).
 */
export function importSketchToVectorNetwork(sketch: SketchState | null): CanvasVectorNetwork {
  let net = createEmptyCanvasVectorNetwork('select');
  if (!sketch) return net;
  const shapes: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
  const vertices: VectorNetworkVertex[] = [];
  const segments: VectorNetworkSegment[] = [];
  let counter = 1;

  for (const shape of shapes) {
    if (shape.construction) continue;
    if (shape.kind === 'bezier' && shape.poles.length === 4) {
      const [p0, c1, c2, p3] = shape.poles;
      const v0Id = `v${counter++}`;
      const v1Id = `v${counter++}`;
      vertices.push(
        { id: v0Id, x: round2(p0[0]), y: round2(p0[1]), tangentSymmetry: 'mirror' },
        { id: v1Id, x: round2(p3[0]), y: round2(p3[1]), tangentSymmetry: 'mirror' },
      );
      segments.push({
        id: `s${counter++}`,
        startVertexId: v0Id,
        endVertexId: v1Id,
        kind: 'cubic-bezier',
        tangentStart: [round2(c1[0] - p0[0]), round2(c1[1] - p0[1])],
        tangentEnd: [round2(c2[0] - p3[0]), round2(c2[1] - p3[1])],
      });
    } else if (shape.kind === 'polygon' || shape.kind === 'rectangle') {
      const poly = shape.kind === 'rectangle' ? rectangleToPolygon(shape) : shape;
      if (poly.points.length < 2) continue;
      const vIds: string[] = [];
      for (const pt of poly.points) {
        const id = `v${counter++}`;
        vIds.push(id);
        vertices.push({ id, x: round2(pt[0]), y: round2(pt[1]), tangentSymmetry: 'independent' });
      }
      const edgeCount = poly.closed ? poly.points.length : poly.points.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const bulge = poly.bulges?.[i] ?? 0;
        segments.push({
          id: `s${counter++}`,
          startVertexId: vIds[i],
          endVertexId: vIds[(i + 1) % vIds.length],
          kind: Math.abs(bulge) > EPS ? 'arc' : 'line',
          ...(Math.abs(bulge) > EPS ? { bulge } : {}),
        });
      }
    }
  }
  net = { ...net, vertices, segments, nextIdCounter: counter };
  return net;
}

/**
 * Export a `CanvasVectorNetwork` back to native `SketchShape[]` (`bezier` + `polygon` chains)
 * so edits commit cleanly to `SketchState` and extrude directly in 3D.
 */
export function exportVectorNetworkToSketchShapes(net: CanvasVectorNetwork): SketchShape[] {
  const shapes: SketchShape[] = [];
  const vertMap = new Map(net.vertices.map(v => [v.id, v]));
  const nonBezier = net.segments.filter(s => s.kind !== 'cubic-bezier');

  for (const seg of net.segments) {
    if (seg.kind !== 'cubic-bezier') continue;
    const va = vertMap.get(seg.startVertexId);
    const vb = vertMap.get(seg.endVertexId);
    if (!va || !vb) continue;
    const ts = seg.tangentStart ?? [round2((vb.x - va.x) / 3), round2((vb.y - va.y) / 3)];
    const te = seg.tangentEnd ?? [round2((va.x - vb.x) / 3), round2((va.y - vb.y) / 3)];
    shapes.push({
      kind: 'bezier',
      poles: [
        [va.x, va.y],
        [round2(va.x + ts[0]), round2(va.y + ts[1])],
        [round2(vb.x + te[0]), round2(vb.y + te[1])],
        [vb.x, vb.y],
      ],
    });
  }

  // Chain contiguous line/arc segments into open or closed Polygon shapes
  const used = new Set<string>();
  for (const startSeg of nonBezier) {
    if (used.has(startSeg.id)) continue;
    used.add(startSeg.id);
    const vStart = vertMap.get(startSeg.startVertexId);
    const vEnd = vertMap.get(startSeg.endVertexId);
    if (!vStart || !vEnd) continue;
    const pts: [number, number][] = [[vStart.x, vStart.y], [vEnd.x, vEnd.y]];
    const bulges: number[] = [startSeg.kind === 'arc' ? (startSeg.bulge ?? 0) : 0];
    let headId = startSeg.endVertexId;
    const originId = startSeg.startVertexId;
    let closed = false;

    while (true) {
      const nextSeg = nonBezier.find(s => !used.has(s.id) && s.startVertexId === headId);
      if (!nextSeg) break;
      used.add(nextSeg.id);
      bulges.push(nextSeg.kind === 'arc' ? (nextSeg.bulge ?? 0) : 0);
      if (nextSeg.endVertexId === originId) {
        closed = true;
        break;
      }
      const vNext = vertMap.get(nextSeg.endVertexId);
      if (!vNext) break;
      pts.push([vNext.x, vNext.y]);
      headId = nextSeg.endVertexId;
    }

    const hasBulge = bulges.some(b => Math.abs(b) > EPS);
    shapes.push({
      kind: 'polygon',
      points: pts,
      ...(hasBulge ? { bulges: closed ? bulges : [...bulges, 0] } : {}),
      closed,
      pending: false,
    });
  }
  return shapes;
}
