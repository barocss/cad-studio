import {
  addNetworkEdge,
  addNetworkVertex,
  arcOf,
  createVectorNetwork,
  detectVectorNetworkRegions,
  dragNetworkVertex,
  healDeleteNetworkVertex,
  incidentNetworkEdges,
  splitNetworkEdge,
  vertexDegree as sdkVertexDegree,
  type P2,
  type Polygon,
  type SketchBezierSegment,
  type SketchShape,
  type SketchState,
  type VectorNetwork as SdkVectorNetwork,
} from '@barocss/cad-model/sketch';
import { fitCubicBezierToBiarcSegments, type BiarcFitSegment } from './biarcFit';
import { getSketchShapes } from './sketch2dTransform';

export { fitCubicBezierToBiarcSegments, type BiarcFitSegment };
import {
  applyMultiVertexCornerRadius,
  bendSegmentToCircularArc,
  bendSegmentToCubicBezier,
  collectSketchRegions,
  computeDissolvedSharedWalls,
  computeVertexCornerHandles,
  hitTestSketchRegion,
  rectangleToPolygon,
  resolveCornerDragTargetIndices,
  togglePaintBucketRegion,
  type PaintBucketToggleResult,
  type VectorNetworkRegion,
  type VertexCornerHandle,
} from './vectorNetworkSketch';

/**
 * Canvas-First Vector Network Engine (Issue #72 / #83).
 *
 * Delegates core Vector Network graph topology, region detection, edge splitting,
 * vertex dragging, and direct curve bending directly to `@barocss/cad-model/sketch/vectorNetwork` v0.5.0 (`#3513`).
 */

export type CanvasVectorTool = 'select' | 'pen' | 'pencil' | 'bend' | 'paint-bucket' | 'scale' | 'fillet' | 'regular-polygon';

export type TangentSymmetryMode = 'mirror' | 'angle' | 'independent';

export interface VectorNetworkVertex {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly cornerRadius?: number;
  readonly tangentSymmetry: TangentSymmetryMode;
  /** Source index in `getSketchShapes(sketch)` for strict Path Edit Mode scoping (#111 / #346). */
  readonly sourceShapeIndex?: number;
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
  /** Source index in `getSketchShapes(sketch)` for strict Path Edit Mode scoping (#111 / #346). */
  readonly sourceShapeIndex?: number;
}

export interface CanvasVectorNetwork {
  readonly vertices: readonly VectorNetworkVertex[];
  readonly segments: readonly VectorNetworkSegment[];
  readonly activeVertexId: string | null;
  /** Independent active vertex for the live symmetry-mirrored Pen chain (#103). */
  readonly mirroredActiveVertexId?: string | null;
  /** Outgoing cubic Bézier handle pulled on `activeVertexId` while dragging in Pen mode. */
  readonly pendingOutHandle?: P2 | null;
  /** Non-network native shapes (e.g. `circle`, `slot`, `ellipse`, `spline`, `text`, `band`) preserved on round-trip. */
  readonly preservedShapes?: readonly SketchShape[];
  /** Original shape indices corresponding 1:1 with `preservedShapes`, preserving stable ordering on export (#126). */
  readonly preservedShapeIndices?: readonly number[];
  readonly selectedVertexIds: readonly string[];
  readonly selectedSegmentIds: readonly string[];
  readonly activeTool: CanvasVectorTool;
  readonly nextIdCounter: number;
}

export interface TangentHandleView {
  readonly segmentId: string;
  readonly vertexId: string;
  readonly end: 'start' | 'end' | 'pending-out';
  readonly anchor: P2;
  readonly handle: P2;
  readonly symmetry: TangentSymmetryMode;
}

export interface PenSnapTarget {
  readonly kind: 'vertex' | 'segment';
  readonly id: string;
  readonly point: P2;
  readonly t?: number;
}

export interface PenRubberBandPreview {
  readonly from: P2;
  readonly to: P2;
  readonly kind: 'line' | 'cubic-bezier';
  readonly cp1?: P2;
  readonly cp2?: P2;
  readonly snap: PenSnapTarget | null;
}

export type CanvasCornerTarget =
  | { readonly kind: 'shape' }
  | { readonly kind: 'done'; readonly index: number };

export type SymmetryAxis = 'off' | 'x' | 'y';

export type SmartGuideKind = 'horizontal' | 'vertical' | 'perpendicular' | 'tangent' | 'midpoint' | 'align-x' | 'align-y';

export interface PenSmartGuide {
  readonly kind: SmartGuideKind;
  readonly from: P2;
  readonly to: P2;
  readonly badge: string;
}

export interface PenSmartGuideResult {
  readonly snappedPoint: P2;
  readonly guides: readonly PenSmartGuide[];
}

export interface InlineDimensionParseResult {
  readonly ok: true;
  readonly value: number;
  readonly expression: string | null;
  /** Present when the user entered an inline assignment like `w = 40` or `hole_d = 12 * 2`. */
  readonly declaredParam?: { readonly name: string; readonly value: number; readonly rhsExpression: string | null };
  /** True when wrapped in parentheses `(40)` or `ref:40` to mark a non-driving reference dimension. */
  readonly driven?: boolean;
}

export type InlineDimensionParseOutcome =
  | InlineDimensionParseResult
  | { readonly ok: false; readonly reason: string };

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

/** True when a polygon carries an exact analytic `EllipseDef` (`shape.ellipse` / `shape.fromEllipse`). */
export function isAnalyticEllipsePolygon(shape: SketchShape | null | undefined): boolean {
  return Boolean(shape && shape.kind === 'polygon' && (shape.ellipse || shape.fromEllipse));
}

/** True when a polygon carries an exact analytic Fit-Point `SplineDef` (`shape.spline` / `shape.fromSpline`). */
export function isAnalyticSplinePolygon(shape: SketchShape | null | undefined): boolean {
  return Boolean(shape && shape.kind === 'polygon' && (shape.spline || shape.fromSpline));
}

/** True for non-network parametric sketch shapes preserved verbatim on VectorNetwork import/export round-trip. */
export function isNativeParametricSketchShape(shape: SketchShape | null | undefined): boolean {
  if (!shape) return false;
  return (
    shape.kind === 'circle' ||
    shape.kind === 'slot' ||
    shape.kind === 'text' ||
    shape.kind === 'equation-curve' ||
    isAnalyticEllipsePolygon(shape) ||
    isAnalyticSplinePolygon(shape)
  );
}

/** Snap a 2D vector's angle to 15-degree increments while preserving its length. */
export function snapVectorAngle15Deg(dx: number, dy: number): P2 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return [0, 0];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < EPS) return [0, 0];
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedRad = (Math.round(deg / SNAP_DEG_STEP) * SNAP_DEG_STEP * Math.PI) / 180;
  return [round2(Math.cos(snappedRad) * len), round2(Math.sin(snappedRad) * len)];
}

export function createEmptyCanvasVectorNetwork(activeTool: CanvasVectorTool = 'pen'): CanvasVectorNetwork {
  return {
    vertices: [],
    segments: [],
    activeVertexId: null,
    pendingOutHandle: null,
    preservedShapes: [],
    preservedShapeIndices: [],
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeTool,
    nextIdCounter: 1,
  };
}

/** Convert a studio `CanvasVectorNetwork` to the official `@barocss/cad-model` v0.5.0 `VectorNetwork`. */
export function toSdkVectorNetwork(net: CanvasVectorNetwork): SdkVectorNetwork {
  let sdkNet = createVectorNetwork();
  const vertMap = new Map(net.vertices.map(v => [v.id, v]));
  for (const v of net.vertices) {
    sdkNet = addNetworkVertex(sdkNet, [v.x, v.y], {
      id: v.id,
      ...(v.cornerRadius !== undefined ? { cornerRadius: v.cornerRadius } : {}),
    }).network;
  }
  for (const seg of net.segments) {
    const va = vertMap.get(seg.startVertexId);
    const vb = vertMap.get(seg.endVertexId);
    if (!va || !vb) continue;
    if (seg.kind === 'arc') {
      sdkNet = addNetworkEdge(sdkNet, seg.startVertexId, seg.endVertexId, {
        id: seg.id,
        kind: 'arc',
        bulge: seg.bulge ?? 0,
      }).network;
    } else if (seg.kind === 'cubic-bezier') {
      const ts = seg.tangentStart ?? [round2((vb.x - va.x) / 3), round2((vb.y - va.y) / 3)];
      const te = seg.tangentEnd ?? [round2((va.x - vb.x) / 3), round2((va.y - vb.y) / 3)];
      sdkNet = addNetworkEdge(sdkNet, seg.startVertexId, seg.endVertexId, {
        id: seg.id,
        kind: 'bezier',
        cp1: [va.x + ts[0], va.y + ts[1]],
        cp2: [vb.x + te[0], vb.y + te[1]],
      }).network;
    } else {
      sdkNet = addNetworkEdge(sdkNet, seg.startVertexId, seg.endVertexId, {
        id: seg.id,
        kind: 'line',
      }).network;
    }
  }
  return sdkNet;
}

/** Detect minimal enclosed regions directly via `@barocss/cad-model` v0.5.0 `detectVectorNetworkRegions`. */
export function detectCanvasVectorNetworkRegions(net: CanvasVectorNetwork) {
  return detectVectorNetworkRegions(toSdkVectorNetwork(net));
}

export function vertexDegree(net: CanvasVectorNetwork, vertexId: string): number {
  return sdkVertexDegree(toSdkVectorNetwork(net), vertexId);
}

export function incidentSegments(net: CanvasVectorNetwork, vertexId: string): readonly VectorNetworkSegment[] {
  const edgeIds = new Set(incidentNetworkEdges(toSdkVectorNetwork(net), vertexId).map(e => e.id));
  return net.segments.filter(s => edgeIds.has(s.id));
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
  readonly createdSegmentId: string | null;
  readonly branchedFromExisting: boolean;
  readonly splitSegmentId: string | null;
  readonly closedLoop: boolean;
} {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
    return {
      next: net,
      placedVertexId: net.activeVertexId ?? '',
      createdSegmentId: null,
      branchedFromExisting: false,
      splitSegmentId: null,
      closedLoop: false,
    };
  }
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
        const sdkSplit = splitNetworkEdge(
          toSdkVectorNetwork({ ...net, vertices, segments }),
          seg.id,
          hit.t,
          { junctionVertexId: splitId },
        );
        const sdkVert = sdkSplit.network.vertices.find(v => v.id === sdkSplit.junctionVertexId);
        const splitVertex: VectorNetworkVertex = {
          id: splitId,
          x: round2(sdkVert ? sdkVert.x : hit.proj[0]),
          y: round2(sdkVert ? sdkVert.y : hit.proj[1]),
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
      tangentSymmetry: handleOut ? (modifiers.altKey ? 'independent' : 'mirror') : 'independent',
    });
    targetVertexId = newId;
  } else if (handleOut) {
    const idx = vertices.findIndex(v => v.id === targetVertexId);
    if (idx >= 0) {
      vertices[idx] = {
        ...vertices[idx],
        tangentSymmetry: modifiers.altKey ? 'independent' : 'mirror',
      };
    }
  }

  // 5. Connect from activeVertexId -> targetVertexId if activeVertexId is set and distinct
  let newSegmentId: string | null = null;
  let closedLoop = false;
  if (net.activeVertexId && net.activeVertexId !== targetVertexId) {
    const prevId = net.activeVertexId;
    const prevVert = vertices.find(v => v.id === prevId);
    const currVert = vertices.find(v => v.id === targetVertexId);
    // Check if previous vertex had an explicit pending outgoing handle OR mirrored incoming bezier handle
    let prevOutHandle: P2 | null = net.pendingOutHandle ? [round2(net.pendingOutHandle[0]), round2(net.pendingOutHandle[1])] : null;
    if (!prevOutHandle && prevVert && prevVert.tangentSymmetry === 'mirror') {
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
    if (branchedFromExisting && !splitSegmentId) {
      closedLoop = true;
    }
  }

  return {
    next: {
      ...net,
      vertices,
      segments,
      activeVertexId: closedLoop ? null : targetVertexId,
      pendingOutHandle: closedLoop ? null : handleOut,
      selectedVertexIds: [targetVertexId],
      selectedSegmentIds: newSegmentId ? [newSegmentId] : net.selectedSegmentIds,
      nextIdCounter: counter,
    },
    placedVertexId: targetVertexId,
    createdSegmentId: newSegmentId,
    branchedFromExisting,
    splitSegmentId,
    closedLoop,
  };
}

/**
 * Vector Pen Tool click+drag handler: updates the placed vertex's live Cubic Bézier tangent handles
 * IN PLACE without creating duplicate vertices/segments.
 * - Default: symmetric `mirror` handle (`tangentEnd = -handleOut`, `pendingOutHandle = +handleOut`).
 * - `Alt/Option`: breaks symmetry (`independent` cusp — moves outgoing handle without disturbing incoming handle).
 * - `Shift`: snaps handle angle to 15° increments.
 */
export function penDragHandleOnPlacedVertex(
  net: CanvasVectorNetwork,
  placedVertexId: string,
  incomingSegmentId: string | null,
  dragHandleOut: P2,
  modifiers: ModifierFlags = {},
): CanvasVectorNetwork {
  const len = Math.hypot(dragHandleOut[0], dragHandleOut[1]);
  if (!Number.isFinite(len) || len < 0.25) return net;

  const handleOut: P2 = modifiers.shiftKey
    ? snapVectorAngle15Deg(dragHandleOut[0], dragHandleOut[1])
    : [round2(dragHandleOut[0]), round2(dragHandleOut[1])];
  const breakSymmetry = Boolean(modifiers.altKey);
  const nextSymmetry: TangentSymmetryMode = breakSymmetry ? 'independent' : 'mirror';

  const nextVertices = net.vertices.map(v =>
    v.id === placedVertexId ? { ...v, tangentSymmetry: nextSymmetry } : v,
  );

  let nextSegments = net.segments;
  if (incomingSegmentId) {
    nextSegments = net.segments.map(seg => {
      if (seg.id !== incomingSegmentId) return seg;
      const va = nextVertices.find(v => v.id === seg.startVertexId);
      const vb = nextVertices.find(v => v.id === seg.endVertexId);
      if (!va || !vb) return seg;
      const dx = vb.x - va.x;
      const dy = vb.y - va.y;
      const tangentStart: P2 = seg.tangentStart ?? [round2(dx / 3), round2(dy / 3)];
      const tangentEnd: P2 = breakSymmetry && seg.tangentEnd
        ? seg.tangentEnd
        : [round2(-handleOut[0]), round2(-handleOut[1])];
      return {
        ...seg,
        kind: 'cubic-bezier' as const,
        bulge: undefined,
        tangentStart,
        tangentEnd,
      };
    });
  }

  return {
    ...net,
    vertices: nextVertices,
    segments: nextSegments,
    pendingOutHandle: handleOut,
    selectedVertexIds: [placedVertexId],
    selectedSegmentIds: incomingSegmentId ? [incomingSegmentId] : net.selectedSegmentIds,
  };
}

/** Ends ONLY the current open Pen chain (`Esc` while Pen active) while keeping Pen tool ready. */
export function penEndChain(net: CanvasVectorNetwork): CanvasVectorNetwork {
  return {
    ...net,
    activeVertexId: null,
    mirroredActiveVertexId: null,
    pendingOutHandle: null,
  };
}

/** Find a camera-scale-aware snap target (existing vertex or mid-segment) for Pen hover/click. */
export function findPenSnapTarget(
  net: CanvasVectorNetwork,
  worldPt: P2,
  snapTol = 2.0,
): PenSnapTarget | null {
  for (const v of net.vertices) {
    if (Math.hypot(v.x - worldPt[0], v.y - worldPt[1]) <= snapTol) {
      return { kind: 'vertex', id: v.id, point: [v.x, v.y] };
    }
  }
  for (const seg of net.segments) {
    const va = findVertex(net, seg.startVertexId);
    const vb = findVertex(net, seg.endVertexId);
    if (!va || !vb) continue;
    const hit = projectPointOnSegment(worldPt, [va.x, va.y], [vb.x, vb.y]);
    if (hit.dist <= snapTol && hit.t > 0.08 && hit.t < 0.92) {
      return { kind: 'segment', id: seg.id, point: [round2(hit.proj[0]), round2(hit.proj[1])], t: hit.t };
    }
  }
  return null;
}

/** Compute live rubber-band preview from `activeVertexId` to the current cursor in Pen mode. */
export function getPenRubberBandPreview(
  net: CanvasVectorNetwork,
  hoverWorld: P2 | null,
  snapTol = 2.0,
): PenRubberBandPreview | null {
  if (!hoverWorld || !net.activeVertexId || !Number.isFinite(hoverWorld[0]) || !Number.isFinite(hoverWorld[1])) return null;
  const activeVert = findVertex(net, net.activeVertexId);
  if (!activeVert) return null;
  const snap = findPenSnapTarget(net, hoverWorld, snapTol);
  const to: P2 = snap ? snap.point : hoverWorld;
  const from: P2 = [activeVert.x, activeVert.y];

  let outHandle: P2 | null = net.pendingOutHandle
    ? [round2(net.pendingOutHandle[0]), round2(net.pendingOutHandle[1])]
    : null;
  if (!outHandle && activeVert.tangentSymmetry === 'mirror') {
    const incoming = net.segments.find(s => s.endVertexId === activeVert.id && s.kind === 'cubic-bezier' && s.tangentEnd);
    if (incoming?.tangentEnd) {
      outHandle = [round2(-incoming.tangentEnd[0]), round2(-incoming.tangentEnd[1])];
    }
  }
  if (outHandle) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    return {
      from,
      to,
      kind: 'cubic-bezier',
      cp1: [round2(from[0] + outHandle[0]), round2(from[1] + outHandle[1])],
      cp2: [round2(to[0] - dx / 3), round2(to[1] - dy / 3)],
      snap,
    };
  }
  return {
    from,
    to,
    kind: 'line',
    snap,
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

  // Also show live outgoing handle pulled on the active vertex while it is selected in Pen mode
  if (net.activeVertexId && net.pendingOutHandle && selVerts.has(net.activeVertexId)) {
    const activeVert = findVertex(net, net.activeVertexId);
    if (activeVert) {
      handles.push({
        segmentId: '__pending__',
        vertexId: activeVert.id,
        end: 'pending-out',
        anchor: [activeVert.x, activeVert.y],
        handle: [round2(activeVert.x + net.pendingOutHandle[0]), round2(activeVert.y + net.pendingOutHandle[1])],
        symmetry: activeVert.tangentSymmetry,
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
  if (!Number.isFinite(targetWorldPt[0]) || !Number.isFinite(targetWorldPt[1])) return net;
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
  const dragged = dragNetworkVertex(toSdkVectorNetwork(net), vertexId, nextPos);
  const posById = new Map(dragged.network.vertices.map(v => [v.id, v]));
  return {
    ...net,
    vertices: net.vertices.map(v => {
      const updated = posById.get(v.id);
      return updated ? { ...v, x: round2(updated.x), y: round2(updated.y) } : v;
    }),
  };
}

/**
 * Translate all unique endpoint vertices of one or more selected Path Edit segments by `(dx, dy)`
 * while keeping arc `bulge` and relative Bézier `tangentStart`/`tangentEnd` intact so adjacent
 * edges rubber-band smoothly (#134).
 */
export function translateVectorNetworkSegments(
  net: CanvasVectorNetwork,
  segmentIds: readonly string[],
  dx: number,
  dy: number,
): CanvasVectorNetwork {
  if (segmentIds.length === 0 || !Number.isFinite(dx) || !Number.isFinite(dy)) return net;
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) return net;
  const segSet = new Set(segmentIds);
  const vertIds = new Set<string>();
  for (const s of net.segments) {
    if (segSet.has(s.id)) {
      vertIds.add(s.startVertexId);
      vertIds.add(s.endVertexId);
    }
  }
  if (vertIds.size === 0) return net;
  return {
    ...net,
    vertices: net.vertices.map(v =>
      vertIds.has(v.id) ? { ...v, x: round2(v.x + dx), y: round2(v.y + dy) } : v,
    ),
  };
}

/**
 * Compute relative vertex drag target with a CSS pixel deadzone (`>= 4px` default) so plain clicks
 * and double-clicks NEVER trigger vertex movement or magnetic teleportation (#136).
 */
export function computeDeadzonedVertexDragTarget(
  startClient: readonly [number, number],
  curClient: readonly [number, number],
  startWorld: P2,
  curWorld: P2,
  startPos: P2,
  alreadyMoved: boolean,
  deadzonePx = 4,
): { readonly moved: boolean; readonly target: P2 } {
  if (
    !Number.isFinite(startClient[0]) || !Number.isFinite(startClient[1]) ||
    !Number.isFinite(curClient[0]) || !Number.isFinite(curClient[1]) ||
    !Number.isFinite(startWorld[0]) || !Number.isFinite(startWorld[1]) ||
    !Number.isFinite(curWorld[0]) || !Number.isFinite(curWorld[1]) ||
    !Number.isFinite(startPos[0]) || !Number.isFinite(startPos[1])
  ) {
    return { moved: false, target: startPos };
  }
  const distPx = Math.hypot(curClient[0] - startClient[0], curClient[1] - startClient[1]);
  const moved = alreadyMoved || distPx >= deadzonePx;
  if (!moved) {
    return { moved: false, target: startPos };
  }
  return {
    moved: true,
    target: [startPos[0] + (curWorld[0] - startWorld[0]), startPos[1] + (curWorld[1] - startWorld[1])],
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
  const shapes: SketchShape[] = [...getSketchShapes(sketch)];
  const regions = collectSketchRegions(shapes);
  const selectedRegionIds = sketch.selectedRegionIds ?? [];
  const dissolvedWalls = computeDissolvedSharedWalls(regions, selectedRegionIds);
  const hoveredRegion = hoveredWorldPt ? hitTestSketchRegion(regions, hoveredWorldPt) : null;
  const isSelected = hoveredRegion
    ? selectedRegionIds.length === 0 || selectedRegionIds.includes(hoveredRegion.id)
    : false;
  const hoverReadout = hoveredRegion
    ? `${isSelected ? 'Solid Profile' : 'Hole / Exclude'} · ${round2(hoveredRegion.area)} mm²`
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
  const shapes: SketchShape[] = [...getSketchShapes(sketch)];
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
  targetShapeIndex?: number | null,
  preferredInsetMm?: number,
): { readonly polygon: Polygon; readonly handles: readonly VertexCornerHandle[]; readonly target: CanvasCornerTarget } | null {
  if (!sketch) return null;
  // Explicit null means nothing is selected / Object Mode: NEVER fall back to an unselected shape (#340).
  if (targetShapeIndex === null) return null;
  let poly: Polygon | null = null;
  let target: CanvasCornerTarget = { kind: 'shape' };
  if (typeof targetShapeIndex === 'number') {
    const done = sketch.done ?? [];
    const activeInsertAt = sketch.activeOutlineIndex !== undefined
      ? Math.max(0, Math.min(done.length, sketch.activeOutlineIndex))
      : done.length;
    let chosen: SketchShape | undefined;
    if (sketch.shape && targetShapeIndex === activeInsertAt) {
      chosen = sketch.shape;
      target = { kind: 'shape' };
    } else {
      const doneIdx = sketch.shape && targetShapeIndex > activeInsertAt ? targetShapeIndex - 1 : targetShapeIndex;
      chosen = done[doneIdx];
      target = { kind: 'done', index: doneIdx };
    }
    if (!chosen || chosen.construction) return null;
    if (chosen.kind === 'polygon' && chosen.closed) {
      poly = chosen;
    } else if (chosen.kind === 'rectangle') {
      poly = rectangleToPolygon(chosen);
    } else {
      return null;
    }
  } else {
    if (sketch.shape && !sketch.shape.construction) {
      if (sketch.shape.kind === 'polygon' && sketch.shape.closed) {
        poly = sketch.shape;
      } else if (sketch.shape.kind === 'rectangle') {
        poly = rectangleToPolygon(sketch.shape);
      }
    }
    if (!poly && sketch.done && sketch.done.length > 0) {
      for (let i = sketch.done.length - 1; i >= 0; i--) {
        const sh = sketch.done[i];
        if (sh.construction) continue;
        if (sh.kind === 'polygon' && sh.closed) {
          poly = sh;
          target = { kind: 'done', index: i };
          break;
        }
        if (sh.kind === 'rectangle') {
          poly = rectangleToPolygon(sh);
          target = { kind: 'done', index: i };
          break;
        }
      }
    }
  }
  if (!poly) return null;
  if (poly.fromSpline || poly.spline || poly.fromEllipse || poly.ellipse) return null;
  const n = poly.points.length;
  // Exclude interior biarc join vertices belonging to exported Cubic Bézier spans so smooth curves
  // never spawn stray cyan corner-radius dots on curve shoulders (#111).
  const bezierInterior = new Set<number>();
  for (const span of exportedBezierSpansByPolygon.get(poly) ?? []) {
    const end = span.endVertexIdx === 0 ? n : span.endVertexIdx;
    for (let k = span.startVertexIdx + 1; k < end; k++) {
      bezierInterior.add(k);
    }
  }
  // Filter out dense smooth curve tessellation points (interior turning angle > 155°) so Pen closed
  // Bezier loops only expose logical sharp corners instead of cluttering with tessellation dots (#108).
  const isLogicalCorner = (idx: number): boolean => {
    if (bezierInterior.has(idx)) return false;
    if (n <= 6) return true;
    const prev = poly!.points[(idx - 1 + n) % n];
    const cur = poly!.points[idx];
    const next = poly!.points[(idx + 1) % n];
    const ax = prev[0] - cur[0], ay = prev[1] - cur[1];
    const bx = next[0] - cur[0], by = next[1] - cur[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-4 || lb < 1e-4) return false;
    const cosAng = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
    const deg = (Math.acos(cosAng) * 180) / Math.PI;
    return deg <= 155;
  };
  const indices = (selectedVertexIndices && selectedVertexIndices.length > 0
    ? selectedVertexIndices
    : poly.points.map((_, i) => i)
  ).filter(isLogicalCorner);
  const handles = computeVertexCornerHandles(poly, indices, preferredInsetMm);
  return { polygon: poly, handles, target };
}

/**
 * Map selected Path Edit Mode `CanvasVectorNetwork` vertices to matching polygon vertex indices
 * in `handles` so multi-selected vertices drive simultaneous multi-corner fillet drags (Wave 62B).
 */
export function resolveSelectedCornerVertexIndices(
  network: CanvasVectorNetwork,
  handles: readonly VertexCornerHandle[],
): readonly number[] {
  if (network.selectedVertexIds.length === 0 || handles.length === 0) return [];
  const selectedIds = new Set(network.selectedVertexIds);
  const selectedPositions: P2[] = [];
  for (const v of network.vertices) {
    if (selectedIds.has(v.id)) selectedPositions.push([v.x, v.y]);
  }
  if (selectedPositions.length === 0) return [];
  const matched: number[] = [];
  const seen = new Set<number>();
  for (const pos of selectedPositions) {
    let bestIdx = -1;
    let bestDist = 1e-2;
    for (const h of handles) {
      const d = Math.hypot(h.vertex[0] - pos[0], h.vertex[1] - pos[1]);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = h.vertexIndex;
      }
    }
    if (bestIdx >= 0 && !seen.has(bestIdx)) {
      seen.add(bestIdx);
      matched.push(bestIdx);
    }
  }
  return matched;
}

export { resolveCornerDragTargetIndices };

/**
 * Commit a live corner-radius drag directly into `SketchState` (mutating the actual polygon
 * geometry with exact circular arc fillets so both 2D overlay and 3D Extrude stay in sync).
 * Always computes against `basePolygon` captured at pointerDown so repeated pointerMove events
 * adjust the fillet radius smoothly instead of compounding splits.
 */
export function commitCornerRadiusDrag(
  sketch: SketchState,
  target: CanvasCornerTarget,
  basePolygon: Polygon,
  vertexIndexOrIndices: number | readonly number[],
  radius: number,
):
  | {
      readonly ok: true;
      readonly next: SketchState;
      readonly shape: Polygon;
      readonly readout: string;
      readonly appliedCount: number;
      readonly appliedRadius: number;
      readonly clamped: boolean;
    }
  | { readonly ok: false; readonly reason: string } {
  const targetIndices = Array.isArray(vertexIndexOrIndices) ? vertexIndexOrIndices : [vertexIndexOrIndices];
  const res = applyMultiVertexCornerRadius(basePolygon, targetIndices, radius);
  if (!res.ok) return res;
  if (target.kind === 'done') {
    const done = [...(sketch.done ?? [])];
    if (target.index < 0 || target.index >= done.length) {
      return { ok: false, reason: 'Target sketch shape no longer exists.' };
    }
    done[target.index] = res.shape;
    return {
      ok: true,
      shape: res.shape,
      readout: res.readout,
      appliedCount: res.appliedCount,
      appliedRadius: res.appliedRadius,
      clamped: res.clamped,
      next: { ...sketch, done },
    };
  }
  return {
    ok: true,
    shape: res.shape,
    readout: res.readout,
    appliedCount: res.appliedCount,
    appliedRadius: res.appliedRadius,
    clamped: res.clamped,
    next: { ...sketch, shape: res.shape },
  };
}

interface ExportedBezierSpan {
  readonly startVertexIdx: number;
  readonly endVertexIdx: number;
  readonly start: P2;
  readonly end: P2;
  readonly tangentStart: P2;
  readonly tangentEnd: P2;
}

/**
 * Lossless metadata map remembering exact original Cubic Bézier anchors & tangents on exported
 * closed biarc-fitted polygons so re-importing into `CanvasVectorNetwork` (Path Edit Mode / Undo)
 * restores ONLY the real anchor vertices + diamond tangent handles (zero fake interior vertices — #111).
 */
const exportedBezierSpansByPolygon = new WeakMap<Polygon, readonly ExportedBezierSpan[]>();

/** Recover lossless source Cubic Bézier spans stored on an exported polygon (either native `poly.beziers` or legacy WeakMap — #111). */
export function getExportedBezierSpans(poly: Polygon): readonly ExportedBezierSpan[] | undefined {
  const weak = exportedBezierSpansByPolygon.get(poly);
  if (weak && weak.length > 0) return weak;
  if (!poly.beziers || poly.beziers.length === 0) return undefined;
  const n = poly.points.length;
  const limit = poly.closed ? n : Math.max(0, n - 1);
  const spans: ExportedBezierSpan[] = [];
  for (let i = 0; i < limit; i++) {
    const seg = poly.beziers[i];
    if (!seg || !('cp1' in seg) || !seg.cp1 || !seg.cp2) continue;
    const sPt = poly.points[i];
    const endIdx = poly.closed ? (i + 1) % n : i + 1;
    const ePt = poly.points[endIdx];
    if (!sPt || !ePt) continue;
    spans.push({
      startVertexIdx: i,
      endVertexIdx: endIdx,
      start: [sPt[0], sPt[1]],
      end: [ePt[0], ePt[1]],
      tangentStart: [round2(seg.cp1[0] - sPt[0]), round2(seg.cp1[1] - sPt[1])],
      tangentEnd: [round2(seg.cp2[0] - ePt[0]), round2(seg.cp2[1] - ePt[1])],
    });
  }
  return spans.length > 0 ? spans : undefined;
}

/**
 * Import an active `SketchState` into an editable `CanvasVectorNetwork`,
 * welding coincident vertices (`<= 0.05 mm`) so closed loops and multi-curve junctions never
 * produce duplicate unmerged vertices, while preserving exact analytic `circle`/`slot`/etc.
 * shapes on round-trip (#83, #93, #111).
 */
export function importSketchToVectorNetwork(sketch: SketchState | null): CanvasVectorNetwork {
  let net = createEmptyCanvasVectorNetwork('select');
  if (!sketch) return net;
  // Match `getSketchShapes(sketch)` canonical order (`[...done, shape]`) so `sourceShapeIndex`,
  // `preservedShapeIndices`, `SketchLayersPanel`, and `pathEditTarget` stay 1:1 aligned (#126).
  const shapes: SketchShape[] = [...getSketchShapes(sketch)];
  const vertices: VectorNetworkVertex[] = [];
  const segments: VectorNetworkSegment[] = [];
  const preservedShapes: SketchShape[] = [];
  const preservedShapeIndices: number[] = [];
  let counter = 1;
  const WELD_TOL = 0.05;

  const findOrAddVertex = (
    x: number,
    y: number,
    symmetry: TangentSymmetryMode = 'independent',
    sourceShapeIndex?: number,
  ): string => {
    const rx = round2(x);
    const ry = round2(y);
    for (const v of vertices) {
      if (Math.hypot(v.x - rx, v.y - ry) <= WELD_TOL) {
        return v.id;
      }
    }
    const id = `v${counter++}`;
    vertices.push({
      id,
      x: rx,
      y: ry,
      tangentSymmetry: symmetry,
      ...(sourceShapeIndex !== undefined ? { sourceShapeIndex } : {}),
    });
    return id;
  };

  for (let shapeIdx = 0; shapeIdx < shapes.length; shapeIdx++) {
    const shape = shapes[shapeIdx];
    if (shape.construction) continue;
    if (shape.kind === 'bezier' && shape.poles.length >= 2) {
      const poles = shape.poles;
      if (poles.length === 2) {
        const [p0, p1] = poles;
        const v0Id = findOrAddVertex(p0[0], p0[1], 'independent', shapeIdx);
        const v1Id = findOrAddVertex(p1[0], p1[1], 'independent', shapeIdx);
        if (v0Id !== v1Id) {
          segments.push({
            id: `s${counter++}`,
            startVertexId: v0Id,
            endVertexId: v1Id,
            kind: 'line',
            sourceShapeIndex: shapeIdx,
          });
        }
      } else if (poles.length === 3) {
        // Exact degree elevation: quadratic Bézier [p0, p1, p2] -> exact cubic Bézier [p0, c1, c2, p2] (#151)
        const [p0, p1, p2] = poles;
        const c1x = p0[0] + (2 / 3) * (p1[0] - p0[0]);
        const c1y = p0[1] + (2 / 3) * (p1[1] - p0[1]);
        const c2x = p2[0] + (2 / 3) * (p1[0] - p2[0]);
        const c2y = p2[1] + (2 / 3) * (p1[1] - p2[1]);
        const v0Id = findOrAddVertex(p0[0], p0[1], 'mirror', shapeIdx);
        const v1Id = findOrAddVertex(p2[0], p2[1], 'mirror', shapeIdx);
        segments.push({
          id: `s${counter++}`,
          startVertexId: v0Id,
          endVertexId: v1Id,
          kind: 'cubic-bezier',
          tangentStart: [round2(c1x - p0[0]), round2(c1y - p0[1])],
          tangentEnd: [round2(c2x - p2[0]), round2(c2y - p2[1])],
          sourceShapeIndex: shapeIdx,
        });
      } else if (poles.length === 4) {
        const [p0, c1, c2, p3] = poles;
        const v0Id = findOrAddVertex(p0[0], p0[1], 'mirror', shapeIdx);
        const v1Id = findOrAddVertex(p3[0], p3[1], 'mirror', shapeIdx);
        segments.push({
          id: `s${counter++}`,
          startVertexId: v0Id,
          endVertexId: v1Id,
          kind: 'cubic-bezier',
          tangentStart: [round2(c1[0] - p0[0]), round2(c1[1] - p0[1])],
          tangentEnd: [round2(c2[0] - p3[0]), round2(c2[1] - p3[1])],
          sourceShapeIndex: shapeIdx,
        });
      } else if ((poles.length - 1) % 3 === 0) {
        // Multi-span chained cubic Bézier (p0, c1, c2, p3, c4, c5, p6, ...) (#151)
        for (let k = 0; k + 3 < poles.length; k += 3) {
          const p0 = poles[k];
          const c1 = poles[k + 1];
          const c2 = poles[k + 2];
          const p3 = poles[k + 3];
          const v0Id = findOrAddVertex(p0[0], p0[1], 'mirror', shapeIdx);
          const v1Id = findOrAddVertex(p3[0], p3[1], 'mirror', shapeIdx);
          segments.push({
            id: `s${counter++}`,
            startVertexId: v0Id,
            endVertexId: v1Id,
            kind: 'cubic-bezier',
            tangentStart: [round2(c1[0] - p0[0]), round2(c1[1] - p0[1])],
            tangentEnd: [round2(c2[0] - p3[0]), round2(c2[1] - p3[1])],
            sourceShapeIndex: shapeIdx,
          });
        }
      } else {
        // Higher-order open Bézier spline: import editable polyline/curve vertices (never drop to uneditable preservedShapes)
        const vIds = poles.map(pt => findOrAddVertex(pt[0], pt[1], 'independent', shapeIdx));
        for (let k = 0; k + 1 < vIds.length; k++) {
          if (vIds[k] === vIds[k + 1]) continue;
          segments.push({
            id: `s${counter++}`,
            startVertexId: vIds[k],
            endVertexId: vIds[k + 1],
            kind: 'line',
            sourceShapeIndex: shapeIdx,
          });
        }
      }
    } else if (
      (shape.kind === 'polygon' && !isAnalyticEllipsePolygon(shape) && !isAnalyticSplinePolygon(shape)) ||
      shape.kind === 'rectangle'
    ) {
      const poly = shape.kind === 'rectangle' ? rectangleToPolygon(shape) : shape;
      if (poly.points.length < 2) continue;
      // Honor both WeakMap spans AND persisted `shape.beziers` on BOTH open AND closed polygons (#151)
      const persistedBeziers =
        shape.kind === 'polygon'
          ? ((shape as Polygon & {
              readonly beziers?: readonly (
                | ExportedBezierSpan
                | {
                    readonly index?: number;
                    readonly startVertexIdx?: number;
                    readonly endVertexIdx?: number;
                    readonly cp1?: P2;
                    readonly cp2?: P2;
                    readonly c1?: P2;
                    readonly c2?: P2;
                    readonly tangentStart?: P2;
                    readonly tangentEnd?: P2;
                    readonly start?: P2;
                    readonly end?: P2;
                  }
              )[];
            }).beziers ?? undefined)
          : undefined;
      const weakSpans = shape.kind === 'polygon' ? exportedBezierSpansByPolygon.get(shape) : undefined;
      const normalizedSpans: ExportedBezierSpan[] = [];
      if (weakSpans && weakSpans.length > 0) {
        normalizedSpans.push(...weakSpans);
      } else if (Array.isArray(persistedBeziers) && persistedBeziers.length > 0) {
        const nPts = poly.points.length;
        for (let arrayIdx = 0; arrayIdx < persistedBeziers.length; arrayIdx++) {
          const raw = persistedBeziers[arrayIdx];
          if (!raw) continue;
          const startIdx =
            ('startVertexIdx' in raw && typeof raw.startVertexIdx === 'number'
              ? raw.startVertexIdx
              : 'index' in raw && typeof raw.index === 'number'
                ? raw.index
                : arrayIdx);
          if (startIdx < 0 || startIdx >= nPts) continue;
          const endIdx =
            ('endVertexIdx' in raw && typeof raw.endVertexIdx === 'number'
              ? raw.endVertexIdx
              : poly.closed ? (startIdx + 1) % nPts : startIdx + 1);
          if (!poly.closed && endIdx >= nPts) continue;
          const sPt = ('start' in raw && raw.start ? raw.start : poly.points[startIdx]);
          const ePt = ('end' in raw && raw.end ? raw.end : poly.points[endIdx % nPts]);
          if (!sPt || !ePt) continue;
          const cp1 = 'cp1' in raw ? raw.cp1 : 'c1' in raw ? raw.c1 : undefined;
          const cp2 = 'cp2' in raw ? raw.cp2 : 'c2' in raw ? raw.c2 : undefined;
          const ts: P2 | undefined =
            ('tangentStart' in raw && raw.tangentStart
              ? raw.tangentStart
              : cp1 ? [round2(cp1[0] - sPt[0]), round2(cp1[1] - sPt[1])] : undefined);
          const te: P2 | undefined =
            ('tangentEnd' in raw && raw.tangentEnd
              ? raw.tangentEnd
              : cp2 ? [round2(cp2[0] - ePt[0]), round2(cp2[1] - ePt[1])] : undefined);
          if (!ts || !te) continue;
          normalizedSpans.push({
            startVertexIdx: startIdx,
            endVertexIdx: endIdx,
            start: [sPt[0], sPt[1]],
            end: [ePt[0], ePt[1]],
            tangentStart: [ts[0], ts[1]],
            tangentEnd: [te[0], te[1]],
          });
        }
      }

      if (normalizedSpans.length > 0) {
        // Restore exact lossless anchor vertices & Cubic Bézier tangent handles on BOTH open & closed polygons (#111, #151)
        const spanByStart = new Map(normalizedSpans.map(sp => [sp.startVertexIdx, sp]));
        const n = poly.points.length;
        const limit = poly.closed ? n : n - 1;
        let i = 0;
        let guard = 0;
        while (i < limit && guard++ <= n) {
          const span = spanByStart.get(i);
          if (span) {
            const vA = findOrAddVertex(span.start[0], span.start[1], 'mirror', shapeIdx);
            const vB = findOrAddVertex(span.end[0], span.end[1], 'mirror', shapeIdx);
            segments.push({
              id: `s${counter++}`,
              startVertexId: vA,
              endVertexId: vB,
              kind: 'cubic-bezier',
              tangentStart: [span.tangentStart[0], span.tangentStart[1]],
              tangentEnd: [span.tangentEnd[0], span.tangentEnd[1]],
              sourceShapeIndex: shapeIdx,
            });
            if (poly.closed && (span.endVertexIdx === 0 || span.endVertexIdx <= i)) break;
            if (!poly.closed && (span.endVertexIdx <= i || span.endVertexIdx >= limit)) break;
            i = span.endVertexIdx;
          } else {
            const aPt = poly.points[i];
            const bPt = poly.points[(i + 1) % n];
            const aId = findOrAddVertex(aPt[0], aPt[1], 'independent', shapeIdx);
            const bId = findOrAddVertex(bPt[0], bPt[1], 'independent', shapeIdx);
            if (aId !== bId) {
              const bulge = poly.bulges?.[i] ?? 0;
              segments.push({
                id: `s${counter++}`,
                startVertexId: aId,
                endVertexId: bId,
                kind: Math.abs(bulge) > EPS ? 'arc' : 'line',
                ...(Math.abs(bulge) > EPS ? { bulge } : {}),
                sourceShapeIndex: shapeIdx,
              });
            }
            i += 1;
          }
        }
        continue;
      }
      const vIds: string[] = poly.points.map(pt => findOrAddVertex(pt[0], pt[1], 'independent', shapeIdx));
      const edgeCount = poly.closed ? poly.points.length : poly.points.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        const aId = vIds[i];
        const bId = vIds[(i + 1) % vIds.length];
        if (aId === bId) continue;
        const bulge = poly.bulges?.[i] ?? 0;
        segments.push({
          id: `s${counter++}`,
          startVertexId: aId,
          endVertexId: bId,
          kind: Math.abs(bulge) > EPS ? 'arc' : 'line',
          ...(Math.abs(bulge) > EPS ? { bulge } : {}),
          sourceShapeIndex: shapeIdx,
        });
      }
    } else {
      // Preserve exact analytic Circle, Slot, Ellipse, Spline, Text, Band, Equation curves (#83, #93)
      preservedShapes.push(shape);
      preservedShapeIndices.push(shapeIdx);
    }
  }
  net = { ...net, vertices, segments, preservedShapes, preservedShapeIndices, nextIdCounter: counter };
  return net;
}

function lineSegmentIntersectionT(a: P2, b: P2, c: P2, d: P2): { t: number; u: number; point: P2 } | null {
  const rX = b[0] - a[0];
  const rY = b[1] - a[1];
  const sX = d[0] - c[0];
  const sY = d[1] - c[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = c[0] - a[0];
  const qpY = c[1] - a[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t <= 0.01 || t >= 0.99 || u <= 0.01 || u >= 0.99) return null;
  return { t, u, point: [round2(a[0] + t * rX), round2(a[1] + t * rY)] };
}

function lineCircleIntersectionTs(a: P2, b: P2, center: P2, radius: number): { t: number; point: P2 }[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const fx = a[0] - center[0];
  const fy = a[1] - center[1];
  const A = dx * dx + dy * dy;
  if (A < EPS) return [];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * A * C;
  if (disc <= 1e-8) return [];
  const sqrtD = Math.sqrt(disc);
  const out: { t: number; point: P2 }[] = [];
  for (const t of [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)]) {
    if (t > 0.01 && t < 0.99) {
      out.push({ t, point: [round2(a[0] + t * dx), round2(a[1] + t * dy)] });
    }
  }
  return out;
}

/**
 * Unified Parametric Vector Network Graph with real-time implicit intersection splitting (#93):
 * - Combines `Rect`, `Circle`, `Polygon`, `Arc`, `Slot`, `Bezier`, and `Pen` into ONE graph.
 * - Preserves exact analytic `Circle` / `Arc` / `Cubic Bézier` definitions (zero polyline tessellation).
 * - Automatically splits crossing straight segments and segments crossing exact `Circle` boundaries
 *   at shared vertices via `@barocss/cad-model/sketch` `splitNetworkEdge` so every enclosed cell is
 *   immediately clickable with Paint Bucket (`B`) and rubber-band draggable.
 */
export function unifySketchVectorNetwork(sketch: SketchState | null): {
  readonly network: CanvasVectorNetwork;
  readonly splitCount: number;
  readonly intersectionVertices: readonly P2[];
} {
  const base = importSketchToVectorNetwork(sketch);
  if (base.segments.length === 0) {
    return { network: base, splitCount: 0, intersectionVertices: [] };
  }

  let counter = base.nextIdCounter;
  const vertices: VectorNetworkVertex[] = [...base.vertices];
  const vertById = new Map(vertices.map(v => [v.id, v]));
  const WELD_TOL = 0.05;

  const findOrAddVert = (pt: P2): string => {
    for (const v of vertices) {
      if (Math.hypot(v.x - pt[0], v.y - pt[1]) <= WELD_TOL) return v.id;
    }
    const id = `v${counter++}`;
    const v: VectorNetworkVertex = { id, x: round2(pt[0]), y: round2(pt[1]), tangentSymmetry: 'independent' };
    vertices.push(v);
    vertById.set(id, v);
    return id;
  };

  // Collect exact analytic circles from preservedShapes for Line-Circle implicit splitting
  const analyticCircles = (base.preservedShapes ?? []).filter(
    (s): s is Extract<SketchShape, { kind: 'circle' }> => s.kind === 'circle' && !s.construction,
  );

  // Collect split parameters t in (0.01, 0.99) per line segment
  const splitsBySeg = new Map<string, { t: number; point: P2 }[]>();
  const recordSplit = (segId: string, t: number, point: P2) => {
    const list = splitsBySeg.get(segId) ?? [];
    if (!list.some(item => Math.abs(item.t - t) < 1e-3)) {
      list.push({ t, point });
      splitsBySeg.set(segId, list);
    }
  };

  // 1. Line-Line intersections
  for (let i = 0; i < base.segments.length; i++) {
    const sA = base.segments[i];
    if (sA.kind !== 'line') continue;
    const va0 = vertById.get(sA.startVertexId);
    const va1 = vertById.get(sA.endVertexId);
    if (!va0 || !va1) continue;
    for (let j = i + 1; j < base.segments.length; j++) {
      const sB = base.segments[j];
      if (sB.kind !== 'line') continue;
      if (
        sA.startVertexId === sB.startVertexId ||
        sA.startVertexId === sB.endVertexId ||
        sA.endVertexId === sB.startVertexId ||
        sA.endVertexId === sB.endVertexId
      ) {
        continue;
      }
      const vb0 = vertById.get(sB.startVertexId);
      const vb1 = vertById.get(sB.endVertexId);
      if (!vb0 || !vb1) continue;
      const hit = lineSegmentIntersectionT([va0.x, va0.y], [va1.x, va1.y], [vb0.x, vb0.y], [vb1.x, vb1.y]);
      if (hit) {
        recordSplit(sA.id, hit.t, hit.point);
        recordSplit(sB.id, hit.u, hit.point);
      }
    }
    // 2. Line-Circle intersections (analytic circle boundary split)
    for (const circle of analyticCircles) {
      const hits = lineCircleIntersectionTs([va0.x, va0.y], [va1.x, va1.y], [circle.c[0], circle.c[1]], circle.r);
      for (const hit of hits) {
        recordSplit(sA.id, hit.t, hit.point);
      }
    }
  }

  if (splitsBySeg.size === 0) {
    return { network: base, splitCount: 0, intersectionVertices: [] };
  }

  const nextSegments: VectorNetworkSegment[] = [];
  const intersectionVertices: P2[] = [];
  let splitCount = 0;

  for (const seg of base.segments) {
    const hits = splitsBySeg.get(seg.id);
    if (!hits || hits.length === 0) {
      nextSegments.push(seg);
      continue;
    }
    hits.sort((a, b) => a.t - b.t);
    let prevVertId = seg.startVertexId;
    for (const hit of hits) {
      const jId = findOrAddVert(hit.point);
      if (!intersectionVertices.some(p => Math.hypot(p[0] - hit.point[0], p[1] - hit.point[1]) <= WELD_TOL)) {
        intersectionVertices.push(hit.point);
      }
      if (jId !== prevVertId) {
        nextSegments.push({
          id: `s${counter++}`,
          startVertexId: prevVertId,
          endVertexId: jId,
          kind: 'line',
          ...(seg.sourceShapeIndex !== undefined ? { sourceShapeIndex: seg.sourceShapeIndex } : {}),
        });
        prevVertId = jId;
        splitCount += 1;
      }
    }
    if (prevVertId !== seg.endVertexId) {
      nextSegments.push({
        id: `s${counter++}`,
        startVertexId: prevVertId,
        endVertexId: seg.endVertexId,
        kind: 'line',
        ...(seg.sourceShapeIndex !== undefined ? { sourceShapeIndex: seg.sourceShapeIndex } : {}),
      });
    }
  }

  return {
    network: {
      ...base,
      vertices,
      segments: nextSegments,
      nextIdCounter: counter,
    },
    splitCount,
    intersectionVertices,
  };
}

/**
 * Vector Network `Heal-Delete` on a Vector Network segment (#93):
 * - Default (`forceRawCut: false`): deletes a shared interior wall between two adjacent regions,
 *   merges the regions seamlessly while preserving the outer boundary, and heals redundant degree-2
 *   collinear vertices via `@barocss/cad-model/sketch` `healDeleteNetworkVertex`.
 * - `Shift+Delete` (`forceRawCut: true`): removes only the targeted segment without healing endpoints.
 */
export function healDeleteVectorNetworkSegment(
  net: CanvasVectorNetwork,
  segmentId: string,
  forceRawCut = false,
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly healedVertices: readonly string[] } | { readonly ok: false; readonly reason: string } {
  const target = net.segments.find(s => s.id === segmentId);
  if (!target) return { ok: false, reason: 'Segment not found.' };

  let remainingSegments = net.segments.filter(s => s.id !== segmentId);
  let remainingVertices = [...net.vertices];
  const healedVertices: string[] = [];

  if (!forceRawCut) {
    // Check endpoints: if deleting this shared wall leaves a collinear degree-2 vertex, heal-merge it
    const endpoints = [target.startVertexId, target.endVertexId];
    for (const vid of endpoints) {
      const incident = remainingSegments.filter(s => s.startVertexId === vid || s.endVertexId === vid);
      if (incident.length === 0) {
        remainingVertices = remainingVertices.filter(v => v.id !== vid);
        healedVertices.push(vid);
        continue;
      }
      if (incident.length === 2 && incident[0].kind === 'line' && incident[1].kind === 'line') {
        const vCenter = remainingVertices.find(v => v.id === vid);
        const otherA = incident[0].startVertexId === vid ? incident[0].endVertexId : incident[0].startVertexId;
        const otherB = incident[1].startVertexId === vid ? incident[1].endVertexId : incident[1].startVertexId;
        const vA = remainingVertices.find(v => v.id === otherA);
        const vB = remainingVertices.find(v => v.id === otherB);
        if (vCenter && vA && vB && otherA !== otherB) {
          const ux = vA.x - vCenter.x;
          const uy = vA.y - vCenter.y;
          const vx = vB.x - vCenter.x;
          const vy = vB.y - vCenter.y;
          const lenU = Math.hypot(ux, uy);
          const lenV = Math.hypot(vx, vy);
          if (lenU > EPS && lenV > EPS) {
            const cross = Math.abs((ux * vy - uy * vx) / (lenU * lenV));
            const dot = (ux * vx + uy * vy) / (lenU * lenV);
            // Collinear opposite directions -> heal-delete the degree-2 seam vertex via SDK
            if (cross < 0.02 && dot < -0.95) {
              const healed = healDeleteNetworkVertex(
                toSdkVectorNetwork({ ...net, vertices: remainingVertices, segments: remainingSegments }),
                vid,
              );
              if (healed.network.vertices.every(v => v.id !== vid)) {
                remainingSegments = [
                  ...remainingSegments.filter(s => s.id !== incident[0].id && s.id !== incident[1].id),
                  {
                    id: `s${net.nextIdCounter + healedVertices.length + 1}`,
                    startVertexId: otherA,
                    endVertexId: otherB,
                    kind: 'line',
                  },
                ];
                remainingVertices = remainingVertices.filter(v => v.id !== vid);
                healedVertices.push(vid);
              }
            }
          }
        }
      }
    }
  } else {
    // Raw cut: prune completely isolated degree-0 vertices only
    remainingVertices = remainingVertices.filter(v =>
      remainingSegments.some(s => s.startVertexId === v.id || s.endVertexId === v.id),
    );
  }

  return {
    ok: true,
    healedVertices,
    next: {
      ...net,
      vertices: remainingVertices,
      segments: remainingSegments,
      selectedSegmentIds: net.selectedSegmentIds.filter(id => id !== segmentId),
      selectedVertexIds: net.selectedVertexIds.filter(id => remainingVertices.some(v => v.id === id)),
      nextIdCounter: net.nextIdCounter + healedVertices.length + 2,
    },
  };
}

/**
 * Export a `CanvasVectorNetwork` back to native `SketchShape[]` (`polygon` closed loops + open
 * `bezier`/`polygon` chains + preserved native `circle`/`slot`/etc. shapes) so edits commit
 * cleanly to `SketchState` with ZERO open ends on closed loops (straight, arc, or cubic-bezier!)
 * and extrude directly in 3D (#83, #90, #93).
 */
export interface OrderedExportedShape {
  readonly shape: SketchShape;
  readonly sourceIndex: number | null;
}

export function exportVectorNetworkToSketchShapesWithOrder(net: CanvasVectorNetwork): readonly OrderedExportedShape[] {
  const orderedExport: { readonly shape: SketchShape; readonly order: number; readonly seq: number }[] = [];
  let seq = 0;
  const pushExport = (shape: SketchShape, order: number) => {
    orderedExport.push({ shape, order, seq: seq++ });
  };
  const preserved = net.preservedShapes ?? [];
  const preservedIndices = net.preservedShapeIndices ?? [];
  for (let i = 0; i < preserved.length; i++) {
    pushExport(preserved[i], preservedIndices[i] ?? i);
  }
  const vertMap = new Map(net.vertices.map(v => [v.id, v]));
  const used = new Set<string>();

  type OrientedEdge = {
    readonly seg: VectorNetworkSegment;
    readonly fromId: string;
    readonly toId: string;
    readonly reversed: boolean;
  };

  const findNextUnused = (vertexId: string, preferStartId?: string): OrientedEdge | null => {
    // Prefer closing back to preferStartId if available
    if (preferStartId) {
      for (const s of net.segments) {
        if (used.has(s.id)) continue;
        if (s.startVertexId === vertexId && s.endVertexId === preferStartId) {
          return { seg: s, fromId: vertexId, toId: preferStartId, reversed: false };
        }
        if (s.endVertexId === vertexId && s.startVertexId === preferStartId) {
          return { seg: s, fromId: vertexId, toId: preferStartId, reversed: true };
        }
      }
    }
    for (const s of net.segments) {
      if (used.has(s.id)) continue;
      if (s.startVertexId === vertexId) {
        return { seg: s, fromId: vertexId, toId: s.endVertexId, reversed: false };
      }
      if (s.endVertexId === vertexId) {
        return { seg: s, fromId: vertexId, toId: s.startVertexId, reversed: true };
      }
    }
    return null;
  };

  // Pass 1: Extract closed cycles (walk undirected graph, supporting Line + Arc + Cubic Bézier loops!)
  for (const startSeg of net.segments) {
    if (used.has(startSeg.id)) continue;
    const vStart = vertMap.get(startSeg.startVertexId);
    const vEnd = vertMap.get(startSeg.endVertexId);
    if (!vStart || !vEnd) continue;

    // Try walking a chain starting from startSeg
    const chain: OrientedEdge[] = [{ seg: startSeg, fromId: startSeg.startVertexId, toId: startSeg.endVertexId, reversed: false }];
    const localUsed = new Set<string>([startSeg.id]);
    const originId = startSeg.startVertexId;
    let headId = startSeg.endVertexId;
    let closed = false;

    while (chain.length < net.segments.length + 1) {
      if (headId === originId && chain.length >= 2) {
        // Accept 2-segment closed loops only when at least one edge is curved (e.g., half-moon line+arc
        // from Slice or 2-arc split circle — #147), preventing 0-area 2-line degenerate loops.
        if (chain.length >= 3 || chain.some(item => item.seg.kind === 'arc' || item.seg.kind === 'cubic-bezier')) {
          closed = true;
        }
        break;
      }
      let next: OrientedEdge | null = null;
      // Prefer closing back to originId once we have >= 2 edges
      if (chain.length >= 2) {
        for (const s of net.segments) {
          if (used.has(s.id) || localUsed.has(s.id)) continue;
          if (s.startVertexId === headId && s.endVertexId === originId) {
            next = { seg: s, fromId: headId, toId: originId, reversed: false };
            break;
          }
          if (s.endVertexId === headId && s.startVertexId === originId) {
            next = { seg: s, fromId: headId, toId: originId, reversed: true };
            break;
          }
        }
      }
      if (!next) {
        for (const s of net.segments) {
          if (used.has(s.id) || localUsed.has(s.id)) continue;
          if (s.startVertexId === headId) {
            next = { seg: s, fromId: headId, toId: s.endVertexId, reversed: false };
            break;
          }
          if (s.endVertexId === headId) {
            next = { seg: s, fromId: headId, toId: s.startVertexId, reversed: true };
            break;
          }
        }
      }
      if (!next) break;
      localUsed.add(next.seg.id);
      chain.push(next);
      headId = next.toId;
    }

    if (closed) {
      for (const item of chain) used.add(item.seg.id);
      const pts: [number, number][] = [];
      const bulges: number[] = [];
      const beziers: (SketchBezierSegment | null)[] = [];
      for (const item of chain) {
        const va = vertMap.get(item.fromId);
        const vb = vertMap.get(item.toId);
        if (!va || !vb) continue;
        pts.push([va.x, va.y]);
        if (item.seg.kind === 'cubic-bezier') {
          const rawStart = item.seg.tangentStart ?? [round2((vb.x - va.x) / 3), round2((vb.y - va.y) / 3)];
          const rawEnd = item.seg.tangentEnd ?? [round2((va.x - vb.x) / 3), round2((va.y - vb.y) / 3)];
          const ts = item.reversed ? rawEnd : rawStart;
          const te = item.reversed ? rawStart : rawEnd;
          bulges.push(0);
          beziers.push({
            cp1: [round2(va.x + ts[0]), round2(va.y + ts[1])],
            cp2: [round2(vb.x + te[0]), round2(vb.y + te[1])],
          });
        } else if (item.seg.kind === 'arc') {
          const b = item.seg.bulge ?? 0;
          bulges.push(item.reversed ? -b : b);
          beziers.push(null);
        } else {
          bulges.push(0);
          beziers.push(null);
        }
      }
      const hasBulge = bulges.some(b => Math.abs(b) > EPS);
      const hasBezier = beziers.some(b => b !== null);
      if (pts.length >= 3 || (pts.length === 2 && (hasBulge || hasBezier))) {
        // Export exact analytic `Polygon.beziers` (`{ cp1, cp2 }`) + `bulges` directly with ZERO 4-biarc
        // vertex explosion, preserving exact anchor vertex counts and persistent diamond handles across Finish/Re-edit!
        const exportedPoly: Polygon = {
          kind: 'polygon',
          points: pts,
          ...(hasBulge ? { bulges } : {}),
          ...(hasBezier ? { beziers } : {}),
          closed: true,
          pending: false,
        };
        const chainOrder = chain.reduce(
          (minIdx, item) => (item.seg.sourceShapeIndex !== undefined && item.seg.sourceShapeIndex < minIdx ? item.seg.sourceShapeIndex : minIdx),
          Number.POSITIVE_INFINITY,
        );
        pushExport(exportedPoly, chainOrder);
      }
    }
  }

  // Pass 2 & 3: Export remaining open segments (including chained/split Cubic Bézier + Line + Arc open paths — #126, #151).
  // - Single isolated open `cubic-bezier` stays native `{ kind: 'bezier', poles: [p0, c1, c2, p3] }`.
  // - Any connected multi-segment open chain (e.g., split Cubic Bézier or mixed Line/Arc/Bézier open rail)
  //   exports as ONE continuous open `polygon` with exact biarc bulges AND lossless `exportedBezierSpansByPolygon`
  //   so `openProfileOf` never refuses multi-segment split curves!
  const remainingOpenSegs = net.segments.filter(s => !used.has(s.id));
  const openDeg = new Map<string, number>();
  for (const s of remainingOpenSegs) {
    openDeg.set(s.startVertexId, (openDeg.get(s.startVertexId) ?? 0) + 1);
    openDeg.set(s.endVertexId, (openDeg.get(s.endVertexId) ?? 0) + 1);
  }
  const orderedSeeds = [...remainingOpenSegs].sort((a, b) => {
    const aTerm = (openDeg.get(a.startVertexId) === 1 || openDeg.get(a.endVertexId) === 1) ? 0 : 1;
    const bTerm = (openDeg.get(b.startVertexId) === 1 || openDeg.get(b.endVertexId) === 1) ? 0 : 1;
    return aTerm - bTerm;
  });

  for (const startSeg of orderedSeeds) {
    if (used.has(startSeg.id)) continue;
    used.add(startSeg.id);
    const vStart = vertMap.get(startSeg.startVertexId);
    const vEnd = vertMap.get(startSeg.endVertexId);
    if (!vStart || !vEnd) continue;

    const chain: OrientedEdge[] = [{ seg: startSeg, fromId: startSeg.startVertexId, toId: startSeg.endVertexId, reversed: false }];
    let chainOrder = startSeg.sourceShapeIndex ?? Number.POSITIVE_INFINITY;
    let headId = startSeg.endVertexId;
    let tailId = startSeg.startVertexId;

    // Walk forward from headId
    while (true) {
      const next = findNextUnused(headId);
      if (!next) break;
      used.add(next.seg.id);
      if (next.seg.sourceShapeIndex !== undefined && next.seg.sourceShapeIndex < chainOrder) {
        chainOrder = next.seg.sourceShapeIndex;
      }
      chain.push(next);
      headId = next.toId;
    }

    // Walk backward from tailId, prepending oriented edges in forward travel order (prev.toId -> tailId)
    while (true) {
      const prev = findNextUnused(tailId);
      if (!prev) break;
      used.add(prev.seg.id);
      if (prev.seg.sourceShapeIndex !== undefined && prev.seg.sourceShapeIndex < chainOrder) {
        chainOrder = prev.seg.sourceShapeIndex;
      }
      chain.unshift({ seg: prev.seg, fromId: prev.toId, toId: tailId, reversed: !prev.reversed });
      tailId = prev.toId;
    }

    // Single isolated open cubic-bezier -> preserve native 4-pole `bezier` shape
    if (chain.length === 1 && chain[0].seg.kind === 'cubic-bezier') {
      const item = chain[0];
      const va = vertMap.get(item.fromId);
      const vb = vertMap.get(item.toId);
      if (!va || !vb) continue;
      const rawStart = item.seg.tangentStart ?? [round2((vb.x - va.x) / 3), round2((vb.y - va.y) / 3)];
      const rawEnd = item.seg.tangentEnd ?? [round2((va.x - vb.x) / 3), round2((va.y - vb.y) / 3)];
      const ts = item.reversed ? rawEnd : rawStart;
      const te = item.reversed ? rawStart : rawEnd;
      pushExport({
        kind: 'bezier',
        poles: [
          [va.x, va.y],
          [round2(va.x + ts[0]), round2(va.y + ts[1])],
          [round2(vb.x + te[0]), round2(vb.y + te[1])],
          [vb.x, vb.y],
        ],
      }, chainOrder);
      continue;
    }

    const pts: [number, number][] = [];
    const bulges: number[] = [];
    const beziers: (SketchBezierSegment | null)[] = [];

    for (let ci = 0; ci < chain.length; ci++) {
      const item = chain[ci];
      const va = vertMap.get(item.fromId);
      const vb = vertMap.get(item.toId);
      if (!va || !vb) continue;
      if (pts.length === 0) {
        pts.push([va.x, va.y]);
      }
      if (item.seg.kind === 'cubic-bezier') {
        const rawStart = item.seg.tangentStart ?? [round2((vb.x - va.x) / 3), round2((vb.y - va.y) / 3)];
        const rawEnd = item.seg.tangentEnd ?? [round2((va.x - vb.x) / 3), round2((va.y - vb.y) / 3)];
        const ts = item.reversed ? rawEnd : rawStart;
        const te = item.reversed ? rawStart : rawEnd;
        bulges.push(0);
        beziers.push({
          cp1: [round2(va.x + ts[0]), round2(va.y + ts[1])],
          cp2: [round2(vb.x + te[0]), round2(vb.y + te[1])],
        });
        pts.push([vb.x, vb.y]);
      } else if (item.seg.kind === 'arc') {
        const b = item.seg.bulge ?? 0;
        bulges.push(item.reversed ? -b : b);
        beziers.push(null);
        pts.push([vb.x, vb.y]);
      } else {
        bulges.push(0);
        beziers.push(null);
        pts.push([vb.x, vb.y]);
      }
    }

    const hasBulge = bulges.some(b => Math.abs(b) > EPS);
    const hasBezier = beziers.some(b => b !== null);
    const exportedPoly: Polygon = {
      kind: 'polygon',
      points: pts,
      ...(hasBulge ? { bulges: [...bulges, 0] } : {}),
      ...(hasBezier ? { beziers: [...beziers, null] } : {}),
      closed: false,
      pending: false,
    };
    pushExport(exportedPoly, chainOrder);
  }
  orderedExport.sort((a, b) => (a.order !== b.order ? a.order - b.order : a.seq - b.seq));
  return orderedExport.map(item => ({
    shape: item.shape,
    sourceIndex: Number.isFinite(item.order) ? item.order : null,
  }));
}

export function exportVectorNetworkToSketchShapes(net: CanvasVectorNetwork): SketchShape[] {
  return exportVectorNetworkToSketchShapesWithOrder(net).map(item => item.shape);
}

/**
 * Reconstruct canonical `SketchShape[]` order when committing a `CanvasVectorNetwork` back to `SketchState`
 * (Wave 24 P0.1):
 * - Construction shapes stay at their exact original indices.
 * - Native parametric shapes (`circle`, `slot`, `ellipse`, `spline`, `text`, `equation-curve`) stay at their
 *   original indices (updated if carried in `exported`, preserved if absent).
 * - Network-exported shapes return to their original `sourceShapeIndex` slot (with fallback to in-order slot
 *   placement when `sourceShapeIndex` is unset), and newly created network shapes append at the end.
 */
function samePoint2D(a: readonly [number, number] | undefined, b: readonly [number, number] | undefined, eps = 1e-6): boolean {
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

function sameExportedShapeGeometry(prev: SketchShape, next: SketchShape): boolean {
  if (prev === next) return true;
  if (prev.kind !== next.kind) return false;
  if (prev.kind === 'polygon' && next.kind === 'polygon') {
    if (Boolean(prev.closed) !== Boolean(next.closed)) return false;
    if (prev.points.length !== next.points.length) return false;
    for (let i = 0; i < prev.points.length; i++) {
      if (!samePoint2D(prev.points[i], next.points[i])) return false;
      const pb = prev.bulges?.[i] ?? 0;
      const nb = next.bulges?.[i] ?? 0;
      if (Math.abs(pb - nb) > 1e-6) return false;
    }
    return true;
  }
  if (prev.kind === 'bezier' && next.kind === 'bezier') {
    if (prev.poles.length !== next.poles.length) return false;
    return prev.poles.every((p, i) => samePoint2D(p, next.poles[i]));
  }
  return false;
}

export function mergeExportedNetworkIntoCanonicalOrder(
  prevShapes: readonly SketchShape[],
  nextNet: CanvasVectorNetwork,
): SketchShape[] {
  const exportedEntries = exportVectorNetworkToSketchShapesWithOrder(nextNet);
  if (exportedEntries.length === 0) return [];

  const nativeBySlot = new Map<number, SketchShape>();
  const unindexedNative: SketchShape[] = [];
  const networkBySlot = new Map<number, SketchShape[]>();
  const unindexedNetwork: SketchShape[] = [];

  for (const entry of exportedEntries) {
    const isNative = isNativeParametricSketchShape(entry.shape);
    const hasValidSlot = entry.sourceIndex !== null && entry.sourceIndex >= 0 && entry.sourceIndex < prevShapes.length;
    if (isNative) {
      if (hasValidSlot && !nativeBySlot.has(entry.sourceIndex!)) {
        nativeBySlot.set(entry.sourceIndex!, entry.shape);
      } else {
        unindexedNative.push(entry.shape);
      }
    } else if (hasValidSlot) {
      const bucket = networkBySlot.get(entry.sourceIndex!) ?? [];
      bucket.push(entry.shape);
      networkBySlot.set(entry.sourceIndex!, bucket);
    } else {
      unindexedNetwork.push(entry.shape);
    }
  }

  const placed: SketchShape[] = [];
  let unindexedNativeCursor = 0;
  let unindexedNetworkCursor = 0;

  for (let i = 0; i < prevShapes.length; i++) {
    const prevShape = prevShapes[i];
    if (prevShape.construction) {
      placed.push(prevShape);
      continue;
    }
    if (isNativeParametricSketchShape(prevShape)) {
      const updatedNative = nativeBySlot.get(i);
      if (updatedNative) {
        placed.push(updatedNative);
        nativeBySlot.delete(i);
      } else if (unindexedNativeCursor < unindexedNative.length && unindexedNative[unindexedNativeCursor] === prevShape) {
        placed.push(unindexedNative[unindexedNativeCursor++]);
      } else {
        placed.push(prevShape);
      }
      continue;
    }
    const slotNetworkShapes = networkBySlot.get(i);
    if (slotNetworkShapes && slotNetworkShapes.length > 0) {
      if (slotNetworkShapes.length === 1 && sameExportedShapeGeometry(prevShape, slotNetworkShapes[0]!)) {
        placed.push(prevShape);
      } else if (slotNetworkShapes.length === 1 && prevShape.ids?.length && !slotNetworkShapes[0]!.ids?.length) {
        const exported = slotNetworkShapes[0]!;
        const sideCount = exported.kind === 'polygon'
          ? exported.points.length
          : exported.kind === 'rectangle' || exported.kind === 'slot'
            ? 4
            : 1;
        const preservedIds = prevShape.ids.length === sideCount
          ? [...prevShape.ids]
          : sideCount <= 1
            ? [prevShape.ids[0]!]
            : [
                prevShape.ids[0]!,
                ...Array.from({ length: sideCount - 1 }, (_, k) => prevShape.ids![k + 1] ?? `${prevShape.ids![0]}_s${k + 1}`),
              ];
        placed.push({ ...exported, ids: preservedIds });
      } else {
        placed.push(...slotNetworkShapes);
      }
      networkBySlot.delete(i);
    } else if (unindexedNetworkCursor < unindexedNetwork.length && networkBySlot.size === 0) {
      placed.push(unindexedNetwork[unindexedNetworkCursor++]);
    }
  }

  for (const leftover of nativeBySlot.values()) placed.push(leftover);
  while (unindexedNativeCursor < unindexedNative.length) {
    const candidate = unindexedNative[unindexedNativeCursor++];
    if (!placed.includes(candidate)) placed.push(candidate);
  }
  for (const bucket of networkBySlot.values()) placed.push(...bucket);
  while (unindexedNetworkCursor < unindexedNetwork.length) {
    placed.push(unindexedNetwork[unindexedNetworkCursor++]);
  }

  return placed;
}

// ---------------------------------------------------------------------------
// Issues #95 & #101 — Complex Organic Tracing & Phase 4 Ergonomics
// ---------------------------------------------------------------------------

/** Evaluate a Cubic Bézier curve at parameter `t in [0, 1]`. */
export function evaluateCubicBezier2D(p0: P2, c1: P2, c2: P2, p3: P2, t: number): P2 {
  const mt = 1 - t;
  return [
    mt * mt * mt * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t * t * t * p3[0],
    mt * mt * mt * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t * t * t * p3[1],
  ];
}

/**
 * Exact De Casteljau subdivision of a Cubic Bézier curve at parameter `t in (0, 1)`,
 * preserving exact curve shape (`< 1e-6 mm` error) across both child cubic segments (#101).
 */
export function splitCubicBezierDeCasteljau(
  p0: P2,
  c1: P2,
  c2: P2,
  p3: P2,
  t: number,
): {
  readonly point: P2;
  readonly left: readonly [P2, P2, P2, P2];
  readonly right: readonly [P2, P2, P2, P2];
} {
  const lerp = (a: P2, b: P2): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const q0 = lerp(p0, c1);
  const q1 = lerp(c1, c2);
  const q2 = lerp(c2, p3);
  const r0 = lerp(q0, q1);
  const r1 = lerp(q1, q2);
  const s = lerp(r0, r1);
  return {
    point: s,
    left: [p0, q0, r0, s],
    right: [s, r1, q2, p3],
  };
}

/**
 * Insert a vertex along ANY existing `line`, `arc`, or `cubic-bezier` segment at parameter `t in (0.02, 0.98)`:
 * - `line`: linear split
 * - `arc`: exact circular-arc bulge split (`tan(sweep * t / 4)` & `tan(sweep * (1 - t) / 4)`)
 * - `cubic-bezier`: exact De Casteljau split preserving exact organic curve silhouette (#101)
 */
export function splitVectorNetworkSegmentAtT(
  net: CanvasVectorNetwork,
  segmentId: string,
  t: number,
): { readonly ok: true; readonly next: CanvasVectorNetwork; readonly insertedVertexId: string } | { readonly ok: false; readonly reason: string } {
  const segIndex = net.segments.findIndex(s => s.id === segmentId);
  if (segIndex < 0) return { ok: false, reason: 'Segment not found.' };
  const seg = net.segments[segIndex];
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return { ok: false, reason: 'Segment endpoints missing.' };
  const clampedT = Math.max(0.02, Math.min(0.98, t));

  let counter = net.nextIdCounter;
  const insertedVertexId = `v${counter++}`;
  const vertices = [...net.vertices];
  const segments = [...net.segments];

  const sourceTag = seg.sourceShapeIndex !== undefined ? { sourceShapeIndex: seg.sourceShapeIndex } : {};

  if (seg.kind === 'cubic-bezier') {
    const p0: P2 = [va.x, va.y];
    const p3: P2 = [vb.x, vb.y];
    const ts = seg.tangentStart ?? [(vb.x - va.x) / 3, (vb.y - va.y) / 3];
    const te = seg.tangentEnd ?? [(va.x - vb.x) / 3, (va.y - vb.y) / 3];
    const c1: P2 = [p0[0] + ts[0], p0[1] + ts[1]];
    const c2: P2 = [p3[0] + te[0], p3[1] + te[1]];
    const sub = splitCubicBezierDeCasteljau(p0, c1, c2, p3, clampedT);
    const midPt: P2 = [round2(sub.point[0]), round2(sub.point[1])];
    vertices.push({ id: insertedVertexId, x: midPt[0], y: midPt[1], tangentSymmetry: 'mirror', ...sourceTag });
    const leftSeg: VectorNetworkSegment = {
      id: `s${counter++}`,
      startVertexId: seg.startVertexId,
      endVertexId: insertedVertexId,
      kind: 'cubic-bezier',
      tangentStart: [round2(sub.left[1][0] - p0[0]), round2(sub.left[1][1] - p0[1])],
      tangentEnd: [round2(sub.left[2][0] - midPt[0]), round2(sub.left[2][1] - midPt[1])],
      ...sourceTag,
    };
    const rightSeg: VectorNetworkSegment = {
      id: `s${counter++}`,
      startVertexId: insertedVertexId,
      endVertexId: seg.endVertexId,
      kind: 'cubic-bezier',
      tangentStart: [round2(sub.right[1][0] - midPt[0]), round2(sub.right[1][1] - midPt[1])],
      tangentEnd: [round2(sub.right[2][0] - p3[0]), round2(sub.right[2][1] - p3[1])],
      ...sourceTag,
    };
    segments.splice(segIndex, 1, leftSeg, rightSeg);
  } else if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > EPS) {
    // Use exact kernel `arcOf` for mathematically exact split point & sub-arc sweeps (#126)
    const arc = arcOf([va.x, va.y], [vb.x, vb.y], seg.bulge);
    const sweep = arc ? arc.sweep : 4 * Math.atan(seg.bulge);
    const midPt: P2 = arc
      ? [
          round2(arc.center[0] + Math.cos(arc.start + arc.sweep * clampedT) * arc.radius),
          round2(arc.center[1] + Math.sin(arc.start + arc.sweep * clampedT) * arc.radius),
        ]
      : [round2(va.x + (vb.x - va.x) * clampedT), round2(va.y + (vb.y - va.y) * clampedT)];
    vertices.push({ id: insertedVertexId, x: midPt[0], y: midPt[1], tangentSymmetry: 'independent', ...sourceTag });
    segments.splice(
      segIndex,
      1,
      { id: `s${counter++}`, startVertexId: seg.startVertexId, endVertexId: insertedVertexId, kind: 'arc', bulge: Math.tan((sweep * clampedT) / 4), ...sourceTag },
      { id: `s${counter++}`, startVertexId: insertedVertexId, endVertexId: seg.endVertexId, kind: 'arc', bulge: Math.tan((sweep * (1 - clampedT)) / 4), ...sourceTag },
    );
  } else {
    const midPt: P2 = [round2(va.x + (vb.x - va.x) * clampedT), round2(va.y + (vb.y - va.y) * clampedT)];
    vertices.push({ id: insertedVertexId, x: midPt[0], y: midPt[1], tangentSymmetry: 'independent', ...sourceTag });
    segments.splice(
      segIndex,
      1,
      { id: `s${counter++}`, startVertexId: seg.startVertexId, endVertexId: insertedVertexId, kind: 'line', ...sourceTag },
      { id: `s${counter++}`, startVertexId: insertedVertexId, endVertexId: seg.endVertexId, kind: 'line', ...sourceTag },
    );
  }

  return {
    ok: true,
    insertedVertexId,
    next: {
      ...net,
      vertices,
      segments,
      selectedVertexIds: [insertedVertexId],
      nextIdCounter: counter,
    },
  };
}

/**
 * Exact analytic closest point & parameter `t ∈ [0, 1]` on ANY circular arc (`0° < |sweep| < 360°`,
 * including `|bulge| > 1` major arcs > 180° — #151) using kernel `arcOf`.
 */
export function closestPointOnArc(
  a: P2,
  b: P2,
  bulge: number,
  worldPt: P2,
): { readonly t: number; readonly dist: number; readonly point: P2 } {
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(chord > EPS) || !(Math.abs(bulge) > EPS)) {
    const hit = projectPointOnSegment(worldPt, a, b);
    return { t: hit.t, dist: hit.dist, point: hit.proj };
  }
  const arc = arcOf(a, b, bulge);
  if (!Number.isFinite(arc.radius) || !(arc.radius > EPS) || !(Math.abs(arc.sweep) > EPS)) {
    const hit = projectPointOnSegment(worldPt, a, b);
    return { t: hit.t, dist: hit.dist, point: hit.proj };
  }
  const TWO_PI = Math.PI * 2;
  const ang = Math.atan2(worldPt[1] - arc.center[1], worldPt[0] - arc.center[0]);
  const absSweep = Math.abs(arc.sweep);
  const delta =
    arc.sweep > 0
      ? (((ang - arc.start) % TWO_PI) + TWO_PI) % TWO_PI
      : (((arc.start - ang) % TWO_PI) + TWO_PI) % TWO_PI;

  if (delta <= absSweep) {
    const t = delta / absSweep;
    const projAng = arc.start + arc.sweep * t;
    const pt: P2 = [
      arc.center[0] + Math.cos(projAng) * arc.radius,
      arc.center[1] + Math.sin(projAng) * arc.radius,
    ];
    return { t, dist: Math.hypot(worldPt[0] - pt[0], worldPt[1] - pt[1]), point: pt };
  }

  const distA = Math.hypot(worldPt[0] - a[0], worldPt[1] - a[1]);
  const distB = Math.hypot(worldPt[0] - b[0], worldPt[1] - b[1]);
  return distA <= distB
    ? { t: 0, dist: distA, point: [a[0], a[1]] }
    : { t: 1, dist: distB, point: [b[0], b[1]] };
}

/**
 * Find closest parameter `t` on a segment (supporting `line`, minor & major `arc`, and `cubic-bezier`)
 * for camera-projected curve midpoint vertex insertion (`⌘+Click` or `Pen` click on curve).
 */
export function findClosestPointOnNetworkSegment(
  net: CanvasVectorNetwork,
  seg: VectorNetworkSegment,
  worldPt: P2,
): { readonly t: number; readonly dist: number; readonly point: P2 } | null {
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return null;
  if (seg.kind === 'line') {
    const hit = projectPointOnSegment(worldPt, [va.x, va.y], [vb.x, vb.y]);
    return { t: hit.t, dist: hit.dist, point: hit.proj };
  }
  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > EPS) {
    return closestPointOnArc([va.x, va.y], [vb.x, vb.y], seg.bulge, worldPt);
  }
  if (seg.kind === 'cubic-bezier') {
    const p0: P2 = [va.x, va.y];
    const p3: P2 = [vb.x, vb.y];
    const ts = seg.tangentStart ?? [(vb.x - va.x) / 3, (vb.y - va.y) / 3];
    const te = seg.tangentEnd ?? [(va.x - vb.x) / 3, (va.y - vb.y) / 3];
    const c1: P2 = [p0[0] + ts[0], p0[1] + ts[1]];
    const c2: P2 = [p3[0] + te[0], p3[1] + te[1]];
    let bestT = 0.5;
    let bestDist = Infinity;
    let bestPt: P2 = p0;
    const samples = 36;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      const pt = evaluateCubicBezier2D(p0, c1, c2, p3, t);
      const d = Math.hypot(pt[0] - worldPt[0], pt[1] - worldPt[1]);
      if (d < bestDist) {
        bestDist = d;
        bestT = t;
        bestPt = pt;
      }
    }
    return { t: bestT, dist: bestDist, point: bestPt };
  }
  const hit = projectPointOnSegment(worldPt, [va.x, va.y], [vb.x, vb.y]);
  return { t: hit.t, dist: hit.dist, point: hit.proj };
}

/**
 * Double-click any vertex in `Select (V)` to toggle cleanly between:
 * - **Smooth mirrored Cubic Bézier** (C1 tangent handles along neighbor chord)
 * - **Sharp cusp corner** (straightened incident handles, ideal for tiger ear tips / stripe points!) (#101)
 */
export function toggleVertexSmoothSharp(
  net: CanvasVectorNetwork,
  vertexId: string,
): { readonly next: CanvasVectorNetwork; readonly mode: 'smooth' | 'sharp' } {
  const vert = findVertex(net, vertexId);
  if (!vert) return { next: net, mode: 'sharp' };

  const incident = net.segments.filter(s => s.startVertexId === vertexId || s.endVertexId === vertexId);
  const hasNonZeroBezierHandle = incident.some(s => {
    if (s.kind !== 'cubic-bezier') return false;
    if (s.startVertexId === vertexId && s.tangentStart && Math.hypot(s.tangentStart[0], s.tangentStart[1]) > 0.25) {
      return true;
    }
    if (s.endVertexId === vertexId && s.tangentEnd && Math.hypot(s.tangentEnd[0], s.tangentEnd[1]) > 0.25) {
      return true;
    }
    return false;
  });
  const hasSmoothBezier =
    hasNonZeroBezierHandle ||
    (vert.tangentSymmetry === 'mirror' && incident.some(s => s.kind === 'cubic-bezier'));

  if (hasSmoothBezier) {
    // Toggle Smooth -> Sharp cusp corner
    const nextVertices = net.vertices.map(v =>
      v.id === vertexId ? { ...v, tangentSymmetry: 'independent' as const } : v,
    );
    const nextSegments = net.segments.map(s => {
      if (s.kind !== 'cubic-bezier') return s;
      if (s.startVertexId !== vertexId && s.endVertexId !== vertexId) return s;
      const zeroStart = s.startVertexId === vertexId ? ([0, 0] as P2) : (s.tangentStart ?? ([0, 0] as P2));
      const zeroEnd = s.endVertexId === vertexId ? ([0, 0] as P2) : (s.tangentEnd ?? ([0, 0] as P2));
      const bothZero = Math.hypot(zeroStart[0], zeroStart[1]) <= 0.25 && Math.hypot(zeroEnd[0], zeroEnd[1]) <= 0.25;
      if (bothZero) {
        return {
          id: s.id,
          startVertexId: s.startVertexId,
          endVertexId: s.endVertexId,
          kind: 'line' as const,
          ...(s.sourceShapeIndex !== undefined ? { sourceShapeIndex: s.sourceShapeIndex } : {}),
        };
      }
      return { ...s, tangentStart: zeroStart, tangentEnd: zeroEnd };
    });
    return {
      mode: 'sharp',
      next: { ...net, vertices: nextVertices, segments: nextSegments, selectedVertexIds: [vertexId] },
    };
  }

  // Toggle Sharp -> Smooth mirrored Cubic Bézier
  // Compute natural tangent direction from incoming/outgoing neighbor chord
  const neighbors: VectorNetworkVertex[] = [];
  for (const s of incident) {
    const otherId = s.startVertexId === vertexId ? s.endVertexId : s.startVertexId;
    const other = findVertex(net, otherId);
    if (other) neighbors.push(other);
  }
  let dirX = 1;
  let dirY = 0;
  let handleLen = 8;
  if (neighbors.length >= 2) {
    const dx = neighbors[1].x - neighbors[0].x;
    const dy = neighbors[1].y - neighbors[0].y;
    const chord = Math.hypot(dx, dy);
    if (chord > EPS) {
      dirX = dx / chord;
      dirY = dy / chord;
      handleLen = Math.max(3, Math.min(20, chord * 0.25));
    }
  } else if (neighbors.length === 1) {
    const dx = vert.x - neighbors[0].x;
    const dy = vert.y - neighbors[0].y;
    const len = Math.hypot(dx, dy);
    if (len > EPS) {
      dirX = dx / len;
      dirY = dy / len;
      handleLen = Math.max(3, Math.min(18, len * 0.3));
    }
  }
  const tangentVec: P2 = [round2(dirX * handleLen), round2(dirY * handleLen)];

  const nextVertices = net.vertices.map(v =>
    v.id === vertexId ? { ...v, tangentSymmetry: 'mirror' as const } : v,
  );
  const nextSegments = net.segments.map((s) => {
    if (s.startVertexId !== vertexId && s.endVertexId !== vertexId) return s;
    const va = findVertex(net, s.startVertexId);
    const vb = findVertex(net, s.endVertexId);
    if (!va || !vb) return s;
    const segIdx = incident.findIndex(inc => inc.id === s.id);
    const sign = segIdx === 0 ? -1 : 1;
    const h: P2 = [round2(tangentVec[0] * sign), round2(tangentVec[1] * sign)];
    // Keep untouched sharp neighbor corners at [0, 0] so Smooth -> Sharp cleanly reverts back to straight lines (#113 / 4.3)
    const defaultStart: P2 = s.tangentStart ?? [0, 0];
    const defaultEnd: P2 = s.tangentEnd ?? [0, 0];
    return {
      ...s,
      kind: 'cubic-bezier' as const,
      bulge: undefined,
      tangentStart: s.startVertexId === vertexId ? h : defaultStart,
      tangentEnd: s.endVertexId === vertexId ? h : defaultEnd,
    };
  });

  return {
    mode: 'smooth',
    next: { ...net, vertices: nextVertices, segments: nextSegments, selectedVertexIds: [vertexId] },
  };
}

/** Mirror a 2D point across the active sketch symmetry axis (`y` = vertical X=0 mirror, `x` = horizontal Y=0 mirror). */
export function mirrorPointAcrossAxis(pt: P2, axis: SymmetryAxis): P2 {
  if (axis === 'y') return [round2(-pt[0]), round2(pt[1])];
  if (axis === 'x') return [round2(pt[0]), round2(-pt[1])];
  return pt;
}

/**
 * Mirror a `Pen (P)` vertex/segment placement live across the active symmetry axis (`x` or `y`),
 * welding points that land within `snapTol` of the symmetry centerline (`x=0` or `y=0`) cleanly
 * so symmetric organic silhouettes (e.g. tiger head!) form a single watertight closed contour (#101).
 */
export function penPlaceVertexWithSymmetry(
  net: CanvasVectorNetwork,
  point: P2,
  axis: SymmetryAxis,
  dragHandleOut?: P2 | null,
  modifiers: ModifierFlags = {},
  snapTol = 2.5,
): ReturnType<typeof penPlaceVertex> {
  if (axis === 'off') {
    return penPlaceVertex(net, point, dragHandleOut, modifiers, snapTol);
  }
  // Snap point onto the symmetry axis if within snapTol (centerline welding!)
  const snappedPt: P2 =
    axis === 'y' && Math.abs(point[0]) <= snapTol
      ? [0, round2(point[1])]
      : axis === 'x' && Math.abs(point[1]) <= snapTol
        ? [round2(point[0]), 0]
        : point;

  const prevActiveId = net.activeVertexId;
  const prevMirroredActiveId = net.mirroredActiveVertexId ?? null;
  const primary = penPlaceVertex(net, snappedPt, dragHandleOut, modifiers, snapTol);

  // When starting a brand-new chain (after Escape / closed loop), spawn an independent mirrored start vertex
  // so subsequent open strokes (e.g. tiger whiskers) never stitch back to a prior closed contour (#103).
  if (!primary.createdSegmentId || !prevActiveId) {
    const placedVert = primary.next.vertices.find(v => v.id === primary.placedVertexId);
    if (!placedVert) return primary;
    const mStart = mirrorPointAcrossAxis([placedVert.x, placedVert.y], axis);
    const onAxisStart = Math.hypot(mStart[0] - placedVert.x, mStart[1] - placedVert.y) <= 0.05;
    if (onAxisStart) {
      return {
        ...primary,
        next: { ...primary.next, mirroredActiveVertexId: placedVert.id },
      };
    }
    const counter = primary.next.nextIdCounter;
    const mId = `v${counter}`;
    const nextVertices = [
      ...primary.next.vertices,
      { id: mId, x: mStart[0], y: mStart[1], tangentSymmetry: placedVert.tangentSymmetry },
    ];
    return {
      ...primary,
      next: {
        ...primary.next,
        vertices: nextVertices,
        mirroredActiveVertexId: mId,
        nextIdCounter: counter + 1,
      },
    };
  }
  const seg = primary.next.segments.find(s => s.id === primary.createdSegmentId);
  const va = primary.next.vertices.find(v => v.id === seg?.startVertexId);
  const vb = primary.next.vertices.find(v => v.id === seg?.endVertexId);
  if (!seg || !va || !vb) return primary;

  const mA = mirrorPointAcrossAxis([va.x, va.y], axis);
  const mB = mirrorPointAcrossAxis([vb.x, vb.y], axis);
  const onAxisA = Math.hypot(mA[0] - va.x, mA[1] - va.y) <= 0.05;
  const onAxisB = Math.hypot(mB[0] - vb.x, mB[1] - vb.y) <= 0.05;
  if (onAxisA && onAxisB) {
    return {
      ...primary,
      next: { ...primary.next, mirroredActiveVertexId: vb.id },
    };
  }

  let counter = primary.next.nextIdCounter;
  const vertices = [...primary.next.vertices];
  const segments = [...primary.next.segments];

  const createMirroredVertex = (pt: P2, symmetry: TangentSymmetryMode): string => {
    const id = `v${counter++}`;
    vertices.push({ id, x: pt[0], y: pt[1], tangentSymmetry: symmetry });
    return id;
  };

  const findMirroredInCurrentChain = (pt: P2): string | null => {
    for (const v of vertices) {
      if (v.id === va.id || v.id === vb.id) continue;
      if (Math.hypot(v.x - pt[0], v.y - pt[1]) <= 0.05) return v.id;
    }
    return null;
  };

  const validPrevMirrored =
    prevMirroredActiveId && vertices.some(v => v.id === prevMirroredActiveId)
      ? prevMirroredActiveId
      : null;

  const mStartId = onAxisA
    ? va.id
    : validPrevMirrored ?? createMirroredVertex(mA, va.tangentSymmetry);

  const mEndId = onAxisB
    ? vb.id
    : primary.closedLoop
      ? (findMirroredInCurrentChain(mB) ?? createMirroredVertex(mB, vb.tangentSymmetry))
      : createMirroredVertex(mB, vb.tangentSymmetry);

  const mirrorVec = (v?: P2): P2 | undefined => {
    if (!v) return undefined;
    return axis === 'y' ? [round2(-v[0]), round2(v[1])] : [round2(v[0]), round2(-v[1])];
  };

  segments.push({
    id: `s${counter++}`,
    startVertexId: mStartId,
    endVertexId: mEndId,
    kind: seg.kind,
    ...(seg.bulge !== undefined ? { bulge: -seg.bulge } : {}),
    ...(seg.tangentStart ? { tangentStart: mirrorVec(seg.tangentStart) } : {}),
    ...(seg.tangentEnd ? { tangentEnd: mirrorVec(seg.tangentEnd) } : {}),
  });

  // If the new vertex welded onto the symmetry axis after starting from off-axis, loop is now symmetric-closed!
  const weldedOnAxis = onAxisB && !onAxisA;
  const chainClosed = primary.closedLoop || weldedOnAxis;

  return {
    ...primary,
    closedLoop: chainClosed,
    next: {
      ...primary.next,
      vertices,
      segments,
      activeVertexId: chainClosed ? null : primary.next.activeVertexId,
      mirroredActiveVertexId: chainClosed ? null : mEndId,
      pendingOutHandle: chainClosed ? null : primary.next.pendingOutHandle,
      nextIdCounter: counter,
    },
  };
}

/**
 * Smart Alignment & Tangent Inference Guides (#95):
 * Detects and snaps to Horizontal (`H`), Vertical (`V`), Perpendicular (`⊥`), Tangent (`⌒`),
 * Midpoint (`Mid`), and Existing Vertex X/Y alignment while drawing with `Pen (P)` or dragging vertices.
 * Holding `⌘` (`suppress: true`) temporarily disables snapping for freehand organic tracing.
 */
export function computePenSmartGuides(
  net: CanvasVectorNetwork,
  cursorWorld: P2,
  activeVertexId: string | null,
  snapTol = 2.0,
  suppress = false,
): PenSmartGuideResult {
  if (suppress) return { snappedPoint: cursorWorld, guides: [] };
  const guides: PenSmartGuide[] = [];
  let sx = cursorWorld[0];
  let sy = cursorWorld[1];

  // 1. Horizontal (H) / Vertical (V) / Perpendicular (⊥) / Tangent (⌒) from activeVertexId
  const activeVert = activeVertexId ? findVertex(net, activeVertexId) : undefined;
  if (activeVert) {
    const dx = sx - activeVert.x;
    const dy = sy - activeVert.y;
    const dist = Math.hypot(dx, dy);
    if (dist > snapTol) {
      if (Math.abs(dy) <= snapTol) {
        sy = activeVert.y;
        guides.push({ kind: 'horizontal', from: [activeVert.x, activeVert.y], to: [sx, sy], badge: 'H' });
      } else if (Math.abs(dx) <= snapTol) {
        sx = activeVert.x;
        guides.push({ kind: 'vertical', from: [activeVert.x, activeVert.y], to: [sx, sy], badge: 'V' });
      } else {
        // Check incoming segment for Tangent (⌒) or Perpendicular (⊥) inference
        const inc = net.segments.find(s => s.endVertexId === activeVert.id || s.startVertexId === activeVert.id);
        if (inc) {
          const otherId = inc.startVertexId === activeVert.id ? inc.endVertexId : inc.startVertexId;
          const other = findVertex(net, otherId);
          if (other) {
            const tx = activeVert.x - other.x;
            const ty = activeVert.y - other.y;
            const tLen = Math.hypot(tx, ty);
            if (tLen > EPS) {
              const ux = tx / tLen;
              const uy = ty / tLen;
              const along = dx * ux + dy * uy;
              const perpDist = Math.abs(dx * -uy + dy * ux);
              const tangDist = Math.abs(along);
              if (perpDist <= snapTol && along > 0) {
                sx = round2(activeVert.x + ux * along);
                sy = round2(activeVert.y + uy * along);
                guides.push({ kind: 'tangent', from: [activeVert.x, activeVert.y], to: [sx, sy], badge: '⌒' });
              } else if (tangDist <= snapTol) {
                const perpSigned = dx * -uy + dy * ux;
                sx = round2(activeVert.x + -uy * perpSigned);
                sy = round2(activeVert.y + ux * perpSigned);
                guides.push({ kind: 'perpendicular', from: [activeVert.x, activeVert.y], to: [sx, sy], badge: '⊥' });
              }
            }
          }
        }
      }
    }
  }

  // 2. Existing vertex X / Y alignment inference
  for (const v of net.vertices) {
    if (v.id === activeVertexId) continue;
    if (Math.abs(sx - v.x) <= snapTol && !guides.some(g => g.kind === 'vertical' || g.kind === 'align-x')) {
      sx = v.x;
      guides.push({ kind: 'align-x', from: [v.x, v.y], to: [sx, sy], badge: 'X' });
    }
    if (Math.abs(sy - v.y) <= snapTol && !guides.some(g => g.kind === 'horizontal' || g.kind === 'align-y')) {
      sy = v.y;
      guides.push({ kind: 'align-y', from: [v.x, v.y], to: [sx, sy], badge: 'Y' });
    }
    if (guides.length >= 2) break;
  }

  // 3. Segment Midpoint snap
  if (guides.length === 0) {
    for (const seg of net.segments) {
      const va = findVertex(net, seg.startVertexId);
      const vb = findVertex(net, seg.endVertexId);
      if (!va || !vb) continue;
      const mx = (va.x + vb.x) * 0.5;
      const my = (va.y + vb.y) * 0.5;
      if (Math.hypot(sx - mx, sy - my) <= snapTol) {
        sx = round2(mx);
        sy = round2(my);
        guides.push({ kind: 'midpoint', from: [va.x, va.y], to: [sx, sy], badge: 'Mid' });
        break;
      }
    }
  }

  return {
    snappedPoint: [round2(sx), round2(sy)],
    guides,
  };
}

/**
 * Pure numeric & parametric formula parser for Inline On-Canvas Dimension Input (`D`) (#95):
 * Supports plain positive numbers (`64`, `12.5`) and parametric expressions (`=Width/2`, `=64/2 + 4`, `=R*2`).
 * Safe recursive-descent evaluator (zero `eval` / `Function`!).
 */
export function parseInlineDimensionFormula(
  raw: string,
  parameters: Readonly<Record<string, number>> = {},
): InlineDimensionParseOutcome {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: 'Enter a positive dimension value or formula.' };
  let inner = trimmed;
  let driven = false;
  if (/^\(.*\)$/.test(inner)) {
    const candidate = inner.slice(1, -1).trim();
    // Treat outer parens `(40)` as driven reference syntax when balanced inside
    let depth = 0;
    let balanced = true;
    for (const ch of candidate) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth < 0) { balanced = false; break; }
      }
    }
    if (balanced && depth === 0 && candidate.length > 0) {
      driven = true;
      inner = candidate;
    }
  } else if (/^ref\s*:/i.test(inner)) {
    driven = true;
    inner = inner.replace(/^ref\s*:/i, '').trim();
  }
  // Inline parameter declaration: `w = 40` or `hole_d = 12 * 2`
  const assignMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(inner);
  let declaredParamName: string | null = null;
  let isFormula = inner.startsWith('=');
  let expr = isFormula ? inner.slice(1).trim() : inner;
  if (assignMatch) {
    declaredParamName = assignMatch[1];
    expr = assignMatch[2].trim();
    isFormula = true;
  }
  if (!expr) return { ok: false, reason: 'Formula is empty.' };

  // Tokenize numbers, identifiers, operators + - * / ( )
  const tokens: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      tokens.push(num);
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) ident += expr[i++];
      tokens.push(ident);
      continue;
    }
    return { ok: false, reason: `Unexpected character "${ch}" in dimension.` };
  }

  let pos = 0;
  const parseExpr = (): number => {
    let val = parseTerm();
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };
  const parseTerm = (): number => {
    let val = parseFactor();
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++];
      const rhs = parseFactor();
      if (op === '/' && Math.abs(rhs) < 1e-12) throw new Error('Division by zero in dimension formula.');
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  };
  const parseFactor = (): number => {
    if (pos >= tokens.length) throw new Error('Incomplete dimension formula.');
    const tok = tokens[pos++];
    if (tok === '-') return -parseFactor();
    if (tok === '+') return parseFactor();
    if (tok === '(') {
      const inner = parseExpr();
      if (tokens[pos++] !== ')') throw new Error('Missing closing parenthesis.');
      return inner;
    }
    if (/^[0-9.]+$/.test(tok)) {
      const n = Number(tok);
      if (!Number.isFinite(n)) throw new Error(`Invalid number "${tok}".`);
      return n;
    }
    // Parameter lookup (case-insensitive fallback)
    if (tok in parameters && Number.isFinite(parameters[tok])) return parameters[tok];
    const matchKey = Object.keys(parameters).find(k => k.toLowerCase() === tok.toLowerCase());
    if (matchKey && Number.isFinite(parameters[matchKey])) return parameters[matchKey];
    throw new Error(`Unknown parameter "${tok}".`);
  };

  try {
    const value = parseExpr();
    if (pos < tokens.length) return { ok: false, reason: `Unexpected token "${tokens[pos]}".` };
    if (!Number.isFinite(value) || value <= 0) {
      return { ok: false, reason: 'Dimension must evaluate to a positive number.' };
    }
    const rounded = round2(value);
    if (declaredParamName) {
      const rhsIsFormula = !/^[0-9.]+$/.test(expr);
      return {
        ok: true,
        value: rounded,
        expression: declaredParamName,
        declaredParam: {
          name: declaredParamName,
          value: rounded,
          rhsExpression: rhsIsFormula ? expr : null,
        },
        ...(driven ? { driven: true } : {}),
      };
    }
    return {
      ok: true,
      value: rounded,
      expression: isFormula ? expr : null,
      ...(driven ? { driven: true } : {}),
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Invalid dimension formula.' };
  }
}

/**
 * Apply a driving length to a straight Vector Network segment by scaling its end vertex
 * along its direction vector (used by Inline Canvas Dimension Input `D` — #95).
 * When the segment belongs to an orthogonal 4-segment closed rectangle loop (#493),
 * translates the opposite corner vertex by the exact same delta so all 4 right angles
 * and parallel opposite edges are preserved instead of distorting into a trapezoid.
 */
export function applyInlineSegmentDimension(
  net: CanvasVectorNetwork,
  segmentId: string,
  targetLengthMm: number,
): { readonly ok: true; readonly next: CanvasVectorNetwork } | { readonly ok: false; readonly reason: string } {
  if (!Number.isFinite(targetLengthMm) || targetLengthMm <= 0) {
    return { ok: false, reason: 'Target length must be positive.' };
  }
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg) return { ok: false, reason: 'Segment not found.' };
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return { ok: false, reason: 'Segment endpoints missing.' };
  const dx = vb.x - va.x;
  const dy = vb.y - va.y;
  const curLen = Math.hypot(dx, dy);
  if (curLen < EPS) return { ok: false, reason: 'Cannot dimension a zero-length segment.' };
  const ux = dx / curLen;
  const uy = dy / curLen;
  const deltaLen = targetLengthMm - curLen;
  const deltaX = ux * deltaLen;
  const deltaY = uy * deltaLen;

  // Detect orthogonal 4-edge rectangle loop containing `seg` (straight line segments only).
  const isStraightSeg = (s: VectorNetworkSegment) => s.kind === 'line';
  const otherEndpoint = (s: VectorNetworkSegment, vid: string) =>
    s.startVertexId === vid ? s.endVertexId : s.endVertexId === vid ? s.startVertexId : null;
  let movedEndCompanionId: string | null = null;
  if (isStraightSeg(seg)) {
    const incidentA = net.segments.filter(s => s.id !== seg.id && (s.startVertexId === va.id || s.endVertexId === va.id));
    const incidentB = net.segments.filter(s => s.id !== seg.id && (s.startVertexId === vb.id || s.endVertexId === vb.id));
    if (incidentA.length === 1 && incidentB.length === 1 && isStraightSeg(incidentA[0]) && isStraightSeg(incidentB[0])) {
      const va2Id = otherEndpoint(incidentA[0], va.id);
      const vb2Id = otherEndpoint(incidentB[0], vb.id);
      if (va2Id && vb2Id && va2Id !== vb2Id && va2Id !== vb.id && vb2Id !== va.id) {
        const oppSeg = net.segments.find(
          s =>
            s.id !== seg.id &&
            s.id !== incidentA[0].id &&
            s.id !== incidentB[0].id &&
            ((s.startVertexId === va2Id && s.endVertexId === vb2Id) ||
              (s.startVertexId === vb2Id && s.endVertexId === va2Id)),
        );
        const va2 = findVertex(net, va2Id);
        const vb2 = findVertex(net, vb2Id);
        if (oppSeg && isStraightSeg(oppSeg) && va2 && vb2) {
          const ax = va2.x - va.x, ay = va2.y - va.y, aLen = Math.hypot(ax, ay);
          const bx = vb2.x - vb.x, by = vb2.y - vb.y, bLen = Math.hypot(bx, by);
          const ox = vb2.x - va2.x, oy = vb2.y - va2.y, oLen = Math.hypot(ox, oy);
          if (aLen > EPS && bLen > EPS && oLen > EPS) {
            const perpA = Math.abs((ax / aLen) * ux + (ay / aLen) * uy) < 1e-3;
            const perpB = Math.abs((bx / bLen) * ux + (by / bLen) * uy) < 1e-3;
            const parallelOpp = Math.abs((ox / oLen) * uy - (oy / oLen) * ux) < 1e-3;
            const sameSideLen = Math.abs(oLen - curLen) < 1e-2 && Math.abs(aLen - bLen) < 1e-2;
            if (perpA && perpB && parallelOpp && sameSideLen) {
              movedEndCompanionId = vb2.id;
            }
          }
        }
      }
    }
  }

  const nextEnd: P2 = [round2(va.x + ux * targetLengthMm), round2(va.y + uy * targetLengthMm)];
  let nextNet = moveVectorNetworkVertex(net, vb.id, nextEnd);
  if (movedEndCompanionId) {
    const vb2 = findVertex(nextNet, movedEndCompanionId);
    if (vb2) {
      nextNet = moveVectorNetworkVertex(nextNet, vb2.id, [
        round2(vb2.x + deltaX),
        round2(vb2.y + deltaY),
      ]);
    }
  }
  return {
    ok: true,
    next: nextNet,
  };
}

/**
 * Compute exact analytic bulge `tan(sweep / 4)` for an arc between endpoints `a` and `b`
 * at `targetRadiusMm`, preserving arc winding sign and minor/major arc classification (Wave 24 P0.4).
 */
export function computeAnalyticBulgeForRadius(
  a: P2,
  b: P2,
  currentBulge: number,
  targetRadiusMm: number,
): { readonly ok: true; readonly bulge: number } | { readonly ok: false; readonly reason: string } {
  if (!Number.isFinite(targetRadiusMm) || targetRadiusMm <= 0) {
    return { ok: false, reason: 'Target radius must be positive.' };
  }
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (chord < EPS) {
    return { ok: false, reason: 'Cannot dimension a zero-length arc.' };
  }
  const minR = chord * 0.5;
  if (targetRadiusMm < minR - 1e-4) {
    return {
      ok: false,
      reason: `Radius must be at least ${Math.ceil(minR * 100) / 100} mm (half the chord length).`,
    };
  }
  const halfSin = Math.min(1, minR / targetRadiusMm);
  const halfAngle = Math.asin(halfSin);
  const isMajor = Math.abs(currentBulge) > 1;
  const sweep = isMajor ? 2 * Math.PI - 2 * halfAngle : 2 * halfAngle;
  const sign = currentBulge < 0 ? -1 : 1;
  return { ok: true, bulge: sign * Math.tan(sweep / 4) };
}

/**
 * Apply an exact analytic radius `R` to a circular arc segment in `CanvasVectorNetwork`
 * by updating its bulge (`tan(sweep / 4)`) while keeping endpoints exact (Wave 24 P0.4).
 */
export function applyInlineArcRadiusDimension(
  net: CanvasVectorNetwork,
  segmentId: string,
  targetRadiusMm: number,
): { readonly ok: true; readonly next: CanvasVectorNetwork } | { readonly ok: false; readonly reason: string } {
  const seg = net.segments.find(s => s.id === segmentId);
  if (!seg || seg.kind !== 'arc') return { ok: false, reason: 'Arc segment not found.' };
  const va = findVertex(net, seg.startVertexId);
  const vb = findVertex(net, seg.endVertexId);
  if (!va || !vb) return { ok: false, reason: 'Arc endpoints missing.' };
  const computed = computeAnalyticBulgeForRadius([va.x, va.y], [vb.x, vb.y], seg.bulge ?? 0.25, targetRadiusMm);
  if (!computed.ok) return computed;
  return {
    ok: true,
    next: {
      ...net,
      segments: net.segments.map(s => (s.id === segmentId ? { ...s, bulge: computed.bulge } : s)),
    },
  };
}

export interface VertexTapSample {
  readonly vertexId: string;
  readonly timeMs: number;
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * Pure double-tap detector for Path Edit Mode vertices (#113 / 4.3).
 * Avoids native `dblclick` suppression caused by SVG `setPointerCapture` on `pointerdown`.
 */
export function isVertexDoubleTap(
  prev: VertexTapSample | null,
  next: VertexTapSample,
  maxMs = 350,
  maxDistPx = 6,
): boolean {
  if (!prev || prev.vertexId !== next.vertexId) return false;
  const dt = next.timeMs - prev.timeMs;
  if (dt < 0 || dt > maxMs) return false;
  return Math.hypot(next.clientX - prev.clientX, next.clientY - prev.clientY) <= maxDistPx;
}

/**
 * Disambiguate `⌘+Drag` (direct Bend) vs `⌘+Click` (insert split vertex) on a segment (#113 / 4.4).
 */
export function resolveCmdSegmentGesture(
  startClient: readonly [number, number],
  endClient: readonly [number, number],
  dragThresholdPx = 4,
): 'bend' | 'split' {
  const dist = Math.hypot(endClient[0] - startClient[0], endClient[1] - startClient[1]);
  return dist >= dragThresholdPx ? 'bend' : 'split';
}

/** Toggle or replace a selection ID with `Shift+Click` additive multi-selection (#113 / 6.2). */
export function toggleSelectionId(
  current: readonly string[],
  id: string,
  additive: boolean,
): readonly string[] {
  if (!additive) return [id];
  return current.includes(id) ? current.filter(item => item !== id) : [...current, id];
}

/**
 * Apply a Floating Constraint Pill action directly onto `sketch.shape` (mutating real geometry
 * and constraint metadata rather than only showing a toast — #113 / 6.2).
 */
export function applyFloatingConstraintToSketch(
  sketch: SketchState,
  constraintId: string,
): { readonly ok: true; readonly next: SketchState; readonly summary: string } | { readonly ok: false; readonly reason: string } {
  const rawShape = sketch.shape;
  if (!rawShape) return { ok: false, reason: 'Select a sketch shape first.' };
  const poly: Polygon | null =
    rawShape.kind === 'polygon'
      ? rawShape
      : rawShape.kind === 'rectangle'
        ? rectangleToPolygon(rawShape)
        : null;
  if (!poly || poly.points.length < 2) {
    return { ok: false, reason: 'Constraints apply to polygon/path edges and vertices.' };
  }
  const n = poly.points.length;
  const edgeIndices = (sketch.picked ?? [])
    .filter(p => p.kind === 'edge' && !p.done && p.i >= 0 && p.i < n)
    .map(p => p.i);
  const pointIndices = (sketch.picked ?? [])
    .filter(p => p.kind === 'point' && !p.done && p.i >= 0 && p.i < n)
    .map(p => p.i);

  const pts: [number, number][] = poly.points.map(p => [p[0], p[1]]);
  const hvH = new Set<number>(poly.hv?.h ?? []);
  const hvV = new Set<number>(poly.hv?.v ?? []);
  const tangents = new Set<number>(poly.tangents ?? []);
  const lengths: Record<number, number> = { ...(poly.lengths ?? {}) };
  let summary = '';

  if (constraintId === 'horizontal' || constraintId === 'vertical') {
    const targets = edgeIndices.length > 0 ? edgeIndices : [0];
    for (const ei of targets) {
      const a = pts[ei];
      const bIdx = (ei + 1) % n;
      const b = pts[bIdx];
      if (!a || !b) continue;
      if (constraintId === 'horizontal') {
        const midY = round2((a[1] + b[1]) * 0.5);
        pts[ei] = [a[0], midY];
        pts[bIdx] = [b[0], midY];
        hvH.add(ei);
        hvV.delete(ei);
      } else {
        const midX = round2((a[0] + b[0]) * 0.5);
        pts[ei] = [midX, a[1]];
        pts[bIdx] = [midX, b[1]];
        hvV.add(ei);
        hvH.delete(ei);
      }
    }
    summary = `${constraintId === 'horizontal' ? 'Horizontal' : 'Vertical'} applied to ${targets.length} edge${targets.length === 1 ? '' : 's'}`;
  } else if (constraintId === 'parallel' || constraintId === 'perpendicular') {
    if (edgeIndices.length < 2) return { ok: false, reason: 'Shift+Click at least 2 edges.' };
    const refIdx = edgeIndices[0];
    const refA = pts[refIdx];
    const refB = pts[(refIdx + 1) % n];
    const rdx = refB[0] - refA[0];
    const rdy = refB[1] - refA[1];
    const rLen = Math.hypot(rdx, rdy);
    if (rLen < EPS) return { ok: false, reason: 'Reference edge has zero length.' };
    const dirX = constraintId === 'parallel' ? rdx / rLen : -rdy / rLen;
    const dirY = constraintId === 'parallel' ? rdy / rLen : rdx / rLen;
    for (const ei of edgeIndices.slice(1)) {
      const a = pts[ei];
      const bIdx = (ei + 1) % n;
      const b = pts[bIdx];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < EPS) continue;
      const sign = (b[0] - a[0]) * dirX + (b[1] - a[1]) * dirY < 0 ? -1 : 1;
      pts[bIdx] = [round2(a[0] + dirX * segLen * sign), round2(a[1] + dirY * segLen * sign)];
    }
    summary = `${constraintId === 'parallel' ? 'Parallel' : 'Perpendicular'} applied across ${edgeIndices.length} edges`;
  } else if (constraintId === 'equal') {
    if (edgeIndices.length < 2) return { ok: false, reason: 'Shift+Click at least 2 edges.' };
    const refIdx = edgeIndices[0];
    const refA = pts[refIdx];
    const refB = pts[(refIdx + 1) % n];
    const targetLen = round2(Math.hypot(refB[0] - refA[0], refB[1] - refA[1]));
    if (targetLen < EPS) return { ok: false, reason: 'Reference edge has zero length.' };
    lengths[refIdx] = targetLen;
    for (const ei of edgeIndices.slice(1)) {
      const a = pts[ei];
      const bIdx = (ei + 1) % n;
      const b = pts[bIdx];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < EPS) continue;
      pts[bIdx] = [round2(a[0] + ((b[0] - a[0]) / len) * targetLen), round2(a[1] + ((b[1] - a[1]) / len) * targetLen)];
      lengths[ei] = targetLen;
    }
    summary = `Equal length (${targetLen} mm) applied to ${edgeIndices.length} edges`;
  } else if (constraintId === 'tangent') {
    const joint = pointIndices[0] ?? (edgeIndices.length >= 2 ? edgeIndices[1] : edgeIndices[0] ?? 0);
    tangents.add(joint);
    summary = `Tangent applied at vertex P${joint + 1}`;
  } else if (constraintId === 'coincident') {
    if (pointIndices.length < 2) return { ok: false, reason: 'Shift+Click 2 vertices.' };
    const anchor = pts[pointIndices[0]];
    for (const pi of pointIndices.slice(1)) {
      pts[pi] = [anchor[0], anchor[1]];
    }
    summary = `Coincident merged ${pointIndices.length} vertices`;
  } else if (constraintId === 'fix') {
    summary = `Fixed ${Math.max(1, pointIndices.length)} vertex anchor`;
  } else {
    return { ok: false, reason: `Constraint "${constraintId}" applied.` };
  }

  const nextPoly: Polygon = {
    ...poly,
    points: pts,
    hv: { h: [...hvH], v: [...hvV] },
    ...(tangents.size > 0 ? { tangents: [...tangents] } : {}),
    ...(Object.keys(lengths).length > 0 ? { lengths } : {}),
  };
  return {
    ok: true,
    summary,
    next: { ...sketch, shape: nextPoly },
  };
}
