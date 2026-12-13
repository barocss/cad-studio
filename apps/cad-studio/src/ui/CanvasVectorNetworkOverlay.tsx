import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { P2, Polygon, SketchShape, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  applyInlineSegmentDimension,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  commitCornerRadiusDrag,
  computePenSmartGuides,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  findClosestPointOnNetworkSegment,
  getPenRubberBandPreview,
  getVisibleTangentHandles,
  healDeleteVectorNetworkSegment,
  moveVectorNetworkVertex,
  parseInlineDimensionFormula,
  penDragHandleOnPlacedVertex,
  penEndChain,
  penPlaceVertexWithSymmetry,
  splitVectorNetworkSegmentAtT,
  toggleVertexSmoothSharp,
  unifySketchVectorNetwork,
  type CanvasBendFeedback,
  type CanvasCornerTarget,
  type CanvasVectorNetwork,
  type CanvasVectorTool,
  type PenSmartGuide,
  type SymmetryAxis,
} from '../sketch/canvasVectorNetwork';
import { flattenSketchBooleanGroup } from '../sketch/vectorNetworkSketch';
import type { FloatingConstraintAction } from '../sketch/figmaSketchUi3';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { FigmaSketchDock } from './FigmaSketchDock';

export interface CanvasVectorNetworkOverlayProps {
  readonly sketch: SketchState;
  readonly activeMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly spacePanActive?: boolean;
  readonly parameters?: Readonly<Record<string, number>>;
  readonly onChangeMode: (next: CanvasVectorTool | null) => void;
  readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
  /** Exact viewport canvas dimensions in CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Camera projection: 2D sketch-plane mm -> viewport CSS pixels [x, y]. */
  readonly project: (pt: P2) => readonly [number, number];
  /** Camera unprojection: client pointer [clientX, clientY] -> 2D sketch-plane mm. */
  readonly unproject: (clientX: number, clientY: number) => P2 | null;
}

type DragState =
  | {
      readonly kind: 'pen-drag';
      readonly anchor: P2;
      readonly placedVertexId: string;
      readonly createdSegmentId: string | null;
      readonly dragged: boolean;
    }
  | { readonly kind: 'tangent'; readonly segmentId: string; readonly end: 'start' | 'end' }
  | { readonly kind: 'vertex'; readonly vertexId: string }
  | { readonly kind: 'bend'; readonly segmentId: string; readonly altKey: boolean }
  | {
      readonly kind: 'corner';
      readonly target: CanvasCornerTarget;
      readonly basePolygon: Polygon;
      readonly vertexIndex: number;
      readonly vertex: P2;
      readonly maxRadius: number;
    };

interface InlineDimEditorState {
  readonly segmentId: string;
  readonly worldAnchor: P2;
  readonly value: string;
  readonly error: string | null;
}

function ringToProjectedPoints(ring: readonly P2[], project: (pt: P2) => readonly [number, number]): string {
  return ring
    .map(pt => {
      const [sx, sy] = project(pt);
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
}

function segmentToProjectedPath(
  net: CanvasVectorNetwork,
  seg: CanvasVectorNetwork['segments'][number],
  project: (pt: P2) => readonly [number, number],
): string | null {
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) return null;
  const [x0, y0] = project([va.x, va.y]);
  const [x1, y1] = project([vb.x, vb.y]);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;

  if (seg.kind === 'cubic-bezier' && seg.tangentStart && seg.tangentEnd) {
    const [cx1, cy1] = project([va.x + seg.tangentStart[0], va.y + seg.tangentStart[1]]);
    const [cx2, cy2] = project([vb.x + seg.tangentEnd[0], vb.y + seg.tangentEnd[1]]);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > 1e-5) {
    const dx = vb.x - va.x;
    const dy = vb.y - va.y;
    const chord = Math.hypot(dx, dy);
    if (chord > 1e-5) {
      const sweep = 4 * Math.atan(seg.bulge);
      const halfSweep = sweep * 0.5;
      const sinHalf = Math.sin(halfSweep);
      if (Math.abs(sinHalf) > 1e-5) {
        const radius = chord / (2 * Math.abs(sinHalf));
        const mx = (va.x + vb.x) * 0.5;
        const my = (va.y + vb.y) * 0.5;
        const ux = dx / chord;
        const uy = dy / chord;
        const nx = -uy;
        const ny = ux;
        const offset = (chord * 0.5) / Math.tan(halfSweep);
        const cx = mx + nx * offset;
        const cy = my + ny * offset;
        const a0 = Math.atan2(va.y - cy, va.x - cx);
        const steps = 20;
        const parts: string[] = [`M ${x0.toFixed(1)} ${y0.toFixed(1)}`];
        for (let i = 1; i <= steps; i++) {
          const ang = a0 + (sweep * i) / steps;
          const [px, py] = project([cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius]);
          parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
        }
        return parts.join(' ');
      }
    }
  }
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/**
 * Camera-Projected Unified Vector Network Overlay + Bottom-Center 7-Slot Figma UI3 Dock (#83, #89, #90, #93, #94, #95, #101).
 */
export function CanvasVectorNetworkOverlay({
  sketch,
  activeMode,
  snapStep,
  symmetryAxis,
  spacePanActive = false,
  parameters = {},
  onChangeMode,
  onChangeSymmetryAxis,
  onTriggerTraceImage,
  onSelectSketchTool,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onUpdateSketch,
  onNotify,
  width,
  height,
  project,
  unproject,
}: CanvasVectorNetworkOverlayProps) {
  const [network, setNetwork] = useState<CanvasVectorNetwork>(() => unifySketchVectorNetwork(sketch).network);
  const [hoverWorld, setHoverWorld] = useState<P2 | null>(null);
  const [suppressGuides, setSuppressGuides] = useState(false);
  const [bendFeedback, setBendFeedback] = useState<CanvasBendFeedback | null>(null);
  const [cornerReadout, setCornerReadout] = useState<string | null>(null);
  const [inlineDim, setInlineDim] = useState<InlineDimEditorState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;
  const dragStateRef = useRef<DragState | null>(null);
  const selfCommitRef = useRef(false);

  // Camera-scale-aware snap tolerance (~14 CSS px in sketch-plane mm, min 2.5 mm for reliable loop welding)
  const snapTolMm = useMemo(() => {
    const p0 = project([0, 0]);
    const p1 = project([10, 0]);
    const pxFor10Mm = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (!Number.isFinite(pxFor10Mm) || pxFor10Mm < 1e-3) return 3.0;
    const mmPerPx = 10 / pxFor10Mm;
    return Math.max(2.5, Math.min(28, mmPerPx * 14));
  }, [project]);

  useEffect(() => {
    if (selfCommitRef.current) {
      selfCommitRef.current = false;
      return;
    }
    if (!dragStateRef.current && !(activeMode === 'pen' && networkRef.current.activeVertexId !== null)) {
      const unified = unifySketchVectorNetwork(sketch);
      networkRef.current = unified.network;
      setNetwork(unified.network);
    }
  }, [activeMode, sketch]);

  // Clear Bend / Corner feedback immediately whenever switching tools/modes (#95 live QA polish)
  useEffect(() => {
    setBendFeedback(null);
    setCornerReadout(null);
    if (activeMode !== 'pen' && networkRef.current.activeVertexId !== null) {
      const ended = penEndChain(networkRef.current);
      networkRef.current = ended;
      setNetwork(ended);
    }
    if (activeMode === null) {
      setHoverWorld(null);
    }
  }, [activeMode, sketch.tool]);

  // Close inline dimension popover when leaving Dimension mode
  useEffect(() => {
    if (sketch.tool !== 'dimension' && inlineDim) {
      setInlineDim(null);
    }
  }, [inlineDim, sketch.tool]);

  const commitNetworkToSketch = useCallback(
    (nextNet: CanvasVectorNetwork) => {
      const shapes = exportVectorNetworkToSketchShapes(nextNet);
      if (shapes.length === 0) return;
      selfCommitRef.current = true;
      onUpdateSketch(prev => {
        if (!prev) return prev;
        const constructionShapes = [
          ...(prev.done ?? []).filter(s => s.construction),
          ...(prev.shape?.construction ? [prev.shape] : []),
        ];
        const primary: SketchShape = shapes[shapes.length - 1];
        const done: SketchShape[] = [...constructionShapes, ...shapes.slice(0, -1)];
        return { ...prev, shape: primary, done };
      });
    },
    [onUpdateSketch],
  );

  // Capture-phase shortcuts: V Select, P Pen, B Paint Bucket, Delete/Backspace Heal-Delete, Esc chain-end
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (!event.shiftKey && lower === 'v') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onSelectSketchTool('select');
        onChangeMode('select');
        return;
      }
      if (!event.shiftKey && lower === 'b') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onChangeMode(activeMode === 'paint-bucket' ? null : 'paint-bucket');
        return;
      }
      if (!event.shiftKey && lower === 'p') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onChangeMode(activeMode === 'pen' ? null : 'pen');
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && activeMode === 'select') {
        const selSegId = networkRef.current.selectedSegmentIds[0];
        if (selSegId) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const res = healDeleteVectorNetworkSegment(networkRef.current, selSegId, event.shiftKey);
          if (res.ok) {
            networkRef.current = res.next;
            setNetwork(res.next);
            commitNetworkToSketch(res.next);
            onNotify?.(
              event.shiftKey ? 'Raw cut segment' : 'Heal-deleted interior wall',
              res.healedVertices.length > 0
                ? `Merged ${res.healedVertices.length} seam vertex`
                : 'Outer boundary preserved',
            );
          }
        }
        return;
      }
      if (event.key === 'Escape' && (activeMode !== null || inlineDim !== null)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (inlineDim) {
          setInlineDim(null);
          return;
        }
        if (activeMode === 'pen' && networkRef.current.activeVertexId !== null) {
          const ended = penEndChain(networkRef.current);
          networkRef.current = ended;
          setNetwork(ended);
          dragStateRef.current = null;
          setIsDragging(false);
          return;
        }
        onChangeMode(null);
        onSelectSketchTool('select');
        setBendFeedback(null);
        setCornerReadout(null);
        dragStateRef.current = null;
        setIsDragging(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeMode, commitNetworkToSketch, inlineDim, onChangeMode, onNotify, onSelectSketchTool]);

  const paintHover = useMemo(
    () => evaluateCanvasPaintBucketHover(sketch, activeMode === 'paint-bucket' ? hoverWorld : null),
    [activeMode, hoverWorld, sketch],
  );

  const cornerData = useMemo(
    () => collectActiveCanvasCornerHandles(sketch),
    [sketch],
  );

  const tangentHandles = useMemo(
    () => getVisibleTangentHandles(network),
    [network],
  );

  // Figma Smart Alignment & Tangent Inference Guides (#95)
  const smartGuidesResult = useMemo(() => {
    if (!hoverWorld || isDragging || (activeMode !== 'pen' && activeMode !== 'select')) {
      return { snappedPoint: hoverWorld, guides: [] as readonly PenSmartGuide[] };
    }
    const activeId = activeMode === 'pen' ? network.activeVertexId : null;
    const res = computePenSmartGuides(network, hoverWorld, activeId, snapTolMm * 0.6, suppressGuides);
    return { snappedPoint: res.snappedPoint, guides: res.guides };
  }, [activeMode, hoverWorld, isDragging, network, snapTolMm, suppressGuides]);

  const penPreview = useMemo(
    () => (activeMode === 'pen' && !isDragging
      ? getPenRubberBandPreview(network, smartGuidesResult.snappedPoint ?? hoverWorld, snapTolMm)
      : null),
    [activeMode, hoverWorld, isDragging, network, smartGuidesResult.snappedPoint, snapTolMm],
  );

  const closedShapeIndices = useMemo(() => {
    const allShapes = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
    const indices: number[] = [];
    allShapes.forEach((sh, idx) => {
      if (sh.construction) return;
      if (
        sh.kind === 'rectangle' ||
        sh.kind === 'circle' ||
        sh.kind === 'slot' ||
        (sh.kind === 'polygon' && sh.closed && sh.points.length >= 3)
      ) {
        indices.push(idx);
      }
    });
    return indices;
  }, [sketch.done, sketch.shape]);

  const handleFlatten = useCallback(() => {
    if (closedShapeIndices.length < 2) return;
    const res = flattenSketchBooleanGroup(sketch, {
      id: `canvas-vn-flatten-${closedShapeIndices.join('-')}`,
      op: 'union',
      sourceIndices: closedShapeIndices,
      active: true,
    });
    if (!res.ok) {
      onNotify?.('Flatten unavailable', res.reason);
      return;
    }
    onUpdateSketch(() => res.next);
    const unified = unifySketchVectorNetwork(res.next);
    networkRef.current = unified.network;
    setNetwork(unified.network);
    onNotify?.(
      'Flattened to Vector Network',
      `${res.flattenedCount} clean contour${res.flattenedCount === 1 ? '' : 's'} (0 mm² slivers removed)`,
    );
  }, [closedShapeIndices, onNotify, onUpdateSketch, sketch]);

  const handleApplyFloatingConstraint = useCallback(
    (action: FloatingConstraintAction) => {
      onNotify?.(`Constraint: ${action.label}`, action.hint);
    },
    [onNotify],
  );

  const beginCapture = (event: React.PointerEvent<Element>) => {
    setIsDragging(true);
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* synthetic test events may lack active pointerId */
    }
  };

  const handleSvgPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (spacePanActive || event.button !== 0) return;
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;

      if (activeMode === 'paint-bucket') {
        event.stopPropagation();
        const toggled = clickCanvasPaintBucket(sketch, pt, event.shiftKey);
        if (toggled) {
          onUpdateSketch(() => toggled.next);
          onNotify?.(
            toggled.result.mode === 'solid' ? 'Region active for Extrude' : 'Region set to Hole / Excluded',
            `${toggled.result.selectedRegionIds.length} active · ${toggled.result.mergedArea.toFixed(1)} mm²`,
          );
        }
        return;
      }

      if (activeMode === 'pen') {
        event.stopPropagation();
        const guidedPt = event.metaKey
          ? pt
          : computePenSmartGuides(networkRef.current, pt, networkRef.current.activeVertexId, snapTolMm * 0.6, false).snappedPoint;

        // Check if clicking on an existing Cubic Bézier or Arc midpoint to insert an exact split vertex (#101)
        const nearVertex = networkRef.current.vertices.some(
          v => Math.hypot(v.x - guidedPt[0], v.y - guidedPt[1]) <= snapTolMm,
        );
        if (!nearVertex && networkRef.current.activeVertexId === null) {
          for (const seg of networkRef.current.segments) {
            if (seg.kind === 'line') continue;
            const hit = findClosestPointOnNetworkSegment(networkRef.current, seg, guidedPt);
            if (hit && hit.dist <= snapTolMm && hit.t > 0.06 && hit.t < 0.94) {
              const split = splitVectorNetworkSegmentAtT(networkRef.current, seg.id, hit.t);
              if (split.ok) {
                const nextNet: CanvasVectorNetwork = {
                  ...split.next,
                  activeVertexId: split.insertedVertexId,
                };
                networkRef.current = nextNet;
                setNetwork(nextNet);
                commitNetworkToSketch(nextNet);
                onNotify?.('Inserted curve vertex', `Exact ${seg.kind === 'cubic-bezier' ? 'De Casteljau' : 'Arc'} split`);
                return;
              }
            }
          }
        }

        const placed = penPlaceVertexWithSymmetry(
          networkRef.current,
          guidedPt,
          symmetryAxis,
          null,
          { shiftKey: event.shiftKey, altKey: event.altKey },
          snapTolMm,
        );
        networkRef.current = placed.next;
        setNetwork(placed.next);
        commitNetworkToSketch(placed.next);
        if (placed.closedLoop) {
          onNotify?.('Closed Vector Network loop', `${placed.next.vertices.length} vertices · ready for Paint Bucket & Extrude`);
          return;
        }
        const placedVert = placed.next.vertices.find(v => v.id === placed.placedVertexId);
        dragStateRef.current = {
          kind: 'pen-drag',
          anchor: placedVert ? [placedVert.x, placedVert.y] : guidedPt,
          placedVertexId: placed.placedVertexId,
          createdSegmentId: placed.createdSegmentId,
          dragged: false,
        };
        beginCapture(event);
      }
    },
    [activeMode, commitNetworkToSketch, onNotify, onUpdateSketch, sketch, snapTolMm, spacePanActive, symmetryAxis, unproject],
  );

  const handleSvgPointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (spacePanActive) return;
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;
      setHoverWorld(pt);
      setSuppressGuides(event.metaKey);

      const drag = dragStateRef.current;
      if (!drag) return;

      if (drag.kind === 'pen-drag') {
        const handleOut: P2 = [pt[0] - drag.anchor[0], pt[1] - drag.anchor[1]];
        const dragThreshold = Math.max(0.5, snapTolMm * 0.2);
        if (Math.hypot(handleOut[0], handleOut[1]) >= dragThreshold) {
          dragStateRef.current = { ...drag, dragged: true };
          const nextNet = penDragHandleOnPlacedVertex(
            networkRef.current,
            drag.placedVertexId,
            drag.createdSegmentId,
            handleOut,
            { shiftKey: event.shiftKey, altKey: event.altKey },
          );
          networkRef.current = nextNet;
          setNetwork(nextNet);
          commitNetworkToSketch(nextNet);
        }
        return;
      }

      if (drag.kind === 'tangent') {
        const nextNet = dragBezierTangentHandle(networkRef.current, drag.segmentId, drag.end, pt, {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        });
        networkRef.current = nextNet;
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet);
        return;
      }

      if (drag.kind === 'vertex') {
        const guidedPt = event.metaKey
          ? pt
          : computePenSmartGuides(networkRef.current, pt, drag.vertexId, snapTolMm * 0.5, false).snappedPoint;
        const nextNet = moveVectorNetworkVertex(networkRef.current, drag.vertexId, guidedPt);
        networkRef.current = nextNet;
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet);
        return;
      }

      if (drag.kind === 'bend') {
        const bent = applyCanvasDirectBend(networkRef.current, drag.segmentId, pt, {
          altKey: drag.altKey || event.altKey,
        });
        if (bent.ok) {
          networkRef.current = bent.next;
          setNetwork(bent.next);
          setBendFeedback(bent.feedback);
          commitNetworkToSketch(bent.next);
        }
        return;
      }

      if (drag.kind === 'corner') {
        const dist = Math.hypot(pt[0] - drag.vertex[0], pt[1] - drag.vertex[1]);
        const clampedR = Math.max(0.5, Math.min(drag.maxRadius, Math.round(dist * 2) / 2));
        onUpdateSketch(prev => {
          if (!prev) return prev;
          const res = commitCornerRadiusDrag(prev, drag.target, drag.basePolygon, drag.vertexIndex, clampedR);
          if (!res.ok) return prev;
          setCornerReadout(res.readout);
          return res.next;
        });
      }
    },
    [commitNetworkToSketch, onUpdateSketch, snapTolMm, spacePanActive, unproject],
  );

  const handleSvgPointerUp = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (dragStateRef.current) {
        const kind = dragStateRef.current.kind;
        if (kind !== 'corner') {
          commitNetworkToSketch(networkRef.current);
        }
        dragStateRef.current = null;
        setIsDragging(false);
        try {
          if (svgRef.current?.hasPointerCapture(event.pointerId)) {
            svgRef.current.releasePointerCapture(event.pointerId);
          }
        } catch {
          /* synthetic event */
        }
      }
    },
    [commitNetworkToSketch],
  );

  const handleCommitInlineDim = useCallback(() => {
    if (!inlineDim) return;
    const parsed = parseInlineDimensionFormula(inlineDim.value, parameters);
    if (!parsed.ok) {
      setInlineDim(prev => (prev ? { ...prev, error: parsed.reason } : null));
      return;
    }
    const applied = applyInlineSegmentDimension(networkRef.current, inlineDim.segmentId, parsed.value);
    if (!applied.ok) {
      setInlineDim(prev => (prev ? { ...prev, error: applied.reason } : null));
      return;
    }
    networkRef.current = applied.next;
    setNetwork(applied.next);
    commitNetworkToSketch(applied.next);
    setInlineDim(null);
    onNotify?.(
      `Dimension set: ${parsed.value} mm`,
      parsed.expression ? `Evaluated from =${parsed.expression}` : 'Segment length updated',
    );
  }, [commitNetworkToSketch, inlineDim, onNotify, parameters]);

  const isDimensionMode = sketch.tool === 'dimension' && activeMode === null;
  const showInteractiveSvg = (activeMode !== null || isDimensionMode || symmetryAxis !== 'off') && width > 0 && height > 0;
  const svgCapturesBackground = !spacePanActive && (activeMode === 'pen' || activeMode === 'paint-bucket' || isDragging);
  const topHudReadout = bendFeedback?.readout ?? cornerReadout ?? null;
  const liveCursorHudText = bendFeedback?.readout ?? cornerReadout ?? (activeMode === 'paint-bucket' ? paintHover.hoverReadout : null);
  const liveCursorScreen = hoverWorld ? project(hoverWorld) : null;
  const inlineDimScreen = inlineDim ? project(inlineDim.worldAnchor) : null;

  return (
    <div
      className="canvas-vn-viewport-layer pointer-events-none absolute inset-0 overflow-hidden"
      data-canvas-vector-network
      data-active-tool={activeMode ?? (isDimensionMode ? 'dimension' : 'idle')}
      data-symmetry-axis={symmetryAxis}
    >
      {/* Top-Center Bend / Corner Readout Pill — never overlaps bottom Display/Iso views bar (#95) */}
      {topHudReadout && (
        <div className="canvas-vn-top-hud pointer-events-none" data-canvas-vn-top-hud="true">
          <Badge variant="secondary" className="shadow-md">
            {topHudReadout}
          </Badge>
        </div>
      )}

      {/* Camera-Projected Interactive Vector Network SVG — 1:1 aligned to 3D viewport canvas */}
      {showInteractiveSvg && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          className={`absolute inset-0 select-none ${svgCapturesBackground ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'}`}
          data-canvas-vn-svg
          data-camera-projected="true"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
        >
          <defs>
            <pattern id="vn-hatch-active" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.5" />
            </pattern>
            <pattern id="vn-hatch-hover" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.75" />
            </pattern>
          </defs>

          {/* Live Symmetry Mirror Centerline Axis (#101) */}
          {symmetryAxis !== 'off' && (() => {
            const pA = symmetryAxis === 'y' ? project([0, -250]) : project([-250, 0]);
            const pB = symmetryAxis === 'y' ? project([0, 250]) : project([250, 0]);
            return (
              <g className="pointer-events-none" data-vn-symmetry-axis={symmetryAxis}>
                <line
                  x1={pA[0]}
                  y1={pA[1]}
                  x2={pB[0]}
                  y2={pB[1]}
                  stroke="#ec4899"
                  strokeWidth="1.5"
                  strokeDasharray="8 5"
                  strokeOpacity="0.85"
                />
              </g>
            );
          })()}

          {/* Figma Smart Alignment & Tangent Inference Guides (#95) */}
          {!spacePanActive && smartGuidesResult.guides.map((g, idx) => {
            const [x0, y0] = project(g.from);
            const [x1, y1] = project(g.to);
            const mx = (x0 + x1) * 0.5;
            const my = (y0 + y1) * 0.5;
            return (
              <g key={`guide-${g.kind}-${idx}`} className="pointer-events-none" data-vn-smart-guide={g.kind}>
                <line
                  x1={x0}
                  y1={y0}
                  x2={x1}
                  y2={y1}
                  stroke="#f472b6"
                  strokeWidth="1.25"
                  strokeDasharray="4 3"
                  strokeOpacity="0.9"
                />
                <rect x={mx - 11} y={my - 9} width={22} height={16} rx={4} fill="#831843" fillOpacity="0.9" />
                <text x={mx} y={my + 2.5} textAnchor="middle" fill="#fbcfe8" fontSize="9.5" fontWeight="600">
                  {g.badge}
                </text>
              </g>
            );
          })}

          {/* Direct Canvas Paint Bucket Regions */}
          {activeMode === 'paint-bucket' && paintHover.regions.map(region => {
            const isSelected = paintHover.selectedRegionIds.includes(region.id);
            const isHovered = paintHover.hoveredRegion?.id === region.id;
            return (
              <polygon
                key={region.id}
                points={ringToProjectedPoints(region.ring, project)}
                fill={isHovered ? 'url(#vn-hatch-hover)' : isSelected ? 'url(#vn-hatch-active)' : 'transparent'}
                stroke="currentColor"
                strokeWidth={isHovered ? 2.25 : 1.25}
                strokeDasharray={isSelected ? undefined : '5 4'}
                className={isSelected ? 'text-sky-400' : isHovered ? 'text-emerald-400' : 'text-muted-foreground/60'}
                data-vn-region={region.id}
                data-vn-region-state={isSelected ? 'solid' : 'hole'}
              />
            );
          })}

          {/* Dissolved Internal Walls Preview */}
          {activeMode === 'paint-bucket' && paintHover.dissolvedWalls.map(([a, b], idx) => {
            const [x0, y0] = project(a);
            const [x1, y1] = project(b);
            return (
              <line
                key={`wall-${idx}`}
                x1={x0}
                y1={y0}
                x2={x1}
                y2={y1}
                stroke="currentColor"
                strokeWidth="1.75"
                strokeDasharray="4 4"
                className="text-sky-300/85"
                data-vn-dissolved-wall
              />
            );
          })}

          {/* Interactive Segment Hit Targets (Bend / Select / ⌘+Click Curve Split / Dim D Inline Input) */}
          {(activeMode === 'select' || activeMode === 'bend' || activeMode === 'pen' || isDimensionMode) && network.segments.map(seg => {
            const d = segmentToProjectedPath(network, seg, project);
            if (!d) return null;
            const isSelected = network.selectedSegmentIds.includes(seg.id);
            const va = network.vertices.find(v => v.id === seg.startVertexId);
            const vb = network.vertices.find(v => v.id === seg.endVertexId);
            return (
              <g key={seg.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={
                    spacePanActive
                      ? 'pointer-events-none'
                      : activeMode === 'bend'
                        ? 'pointer-events-auto cursor-grab'
                        : isDimensionMode
                          ? 'pointer-events-auto cursor-text'
                          : 'pointer-events-auto cursor-pointer'
                  }
                  data-vn-segment={seg.id}
                  data-vn-segment-kind={seg.kind}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || activeMode === 'pen') return;
                    if (isDimensionMode && va && vb) {
                      e.stopPropagation();
                      const len = Math.hypot(vb.x - va.x, vb.y - va.y);
                      setInlineDim({
                        segmentId: seg.id,
                        worldAnchor: [(va.x + vb.x) * 0.5, (va.y + vb.y) * 0.5],
                        value: String(Math.round(len * 100) / 100),
                        error: null,
                      });
                      return;
                    }
                    // ⌘+Click on any segment in Select mode -> exact midpoint/curve vertex insertion (#101)
                    if (activeMode === 'select' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
                      const clickPt = unproject(e.clientX, e.clientY);
                      if (clickPt) {
                        const hit = findClosestPointOnNetworkSegment(networkRef.current, seg, clickPt);
                        if (hit && hit.t > 0.05 && hit.t < 0.95) {
                          e.stopPropagation();
                          const split = splitVectorNetworkSegmentAtT(networkRef.current, seg.id, hit.t);
                          if (split.ok) {
                            networkRef.current = split.next;
                            setNetwork(split.next);
                            commitNetworkToSketch(split.next);
                            onNotify?.('Inserted vertex on curve', `Exact ${seg.kind} split`);
                            return;
                          }
                        }
                      }
                    }
                    if (activeMode === 'bend' || e.metaKey || e.ctrlKey) {
                      e.stopPropagation();
                      dragStateRef.current = { kind: 'bend', segmentId: seg.id, altKey: e.altKey };
                      beginCapture(e);
                    } else if (activeMode === 'select') {
                      e.stopPropagation();
                      setNetwork(prev => ({ ...prev, selectedSegmentIds: [seg.id] }));
                    }
                  }}
                />
                {(isSelected || activeMode === 'bend') && (
                  <path
                    d={d}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    className={isSelected ? 'pointer-events-none text-sky-400' : 'pointer-events-none text-sky-400/55'}
                  />
                )}
              </g>
            );
          })}

          {/* Live Pen Rubber-Band Preview Line / Curve & Snap Ring */}
          {activeMode === 'pen' && penPreview && (() => {
            const [x0, y0] = project(penPreview.from);
            const [x1, y1] = project(penPreview.to);
            let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            if (penPreview.kind === 'cubic-bezier' && penPreview.cp1 && penPreview.cp2) {
              const [c1x, c1y] = project(penPreview.cp1);
              const [c2x, c2y] = project(penPreview.cp2);
              d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            }
            return (
              <g className="pointer-events-none" data-vn-pen-rubberband={penPreview.kind}>
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeDasharray="5 4"
                  className="text-sky-400"
                />
                {penPreview.snap && (
                  <circle
                    cx={x1}
                    cy={y1}
                    r={8}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-emerald-400"
                    data-vn-pen-snap={penPreview.snap.kind}
                  />
                )}
              </g>
            );
          })()}

          {/* Interactive Cubic Bézier Diamond Tangent Handles */}
          {activeMode !== 'paint-bucket' && !isDimensionMode && tangentHandles.map(h => {
            const [ax, ay] = project(h.anchor);
            const [hx, hy] = project(h.handle);
            return (
              <g key={`${h.segmentId}-${h.end}`} data-vn-tangent-handle={`${h.segmentId}-${h.end}`}>
                <line
                  x1={ax}
                  y1={ay}
                  x2={hx}
                  y2={hy}
                  stroke="currentColor"
                  strokeWidth="1.25"
                  className="pointer-events-none text-sky-400/85"
                />
                <polygon
                  points={`${hx},${hy - 5} ${hx + 5},${hy} ${hx},${hy + 5} ${hx - 5},${hy}`}
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="1.25"
                  className={spacePanActive ? 'pointer-events-none text-sky-400' : 'pointer-events-auto cursor-grab text-sky-400'}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || h.end === 'pending-out') return;
                    e.stopPropagation();
                    dragStateRef.current = { kind: 'tangent', segmentId: h.segmentId, end: h.end };
                    beginCapture(e);
                  }}
                />
              </g>
            );
          })}

          {/* Vector Network Vertices (Double-click in Select toggles Smooth ↔ Sharp — #101) */}
          {activeMode !== 'paint-bucket' && !isDimensionMode && network.vertices.map(v => {
            const [vx, vy] = project([v.x, v.y]);
            const isSelected = network.selectedVertexIds.includes(v.id);
            const isActivePenNode = activeMode === 'pen' && network.activeVertexId === v.id;
            return (
              <circle
                key={v.id}
                cx={vx}
                cy={vy}
                r={isActivePenNode || isSelected ? 5 : 3.75}
                fill="currentColor"
                stroke="white"
                strokeWidth="1.5"
                className={
                  !spacePanActive && activeMode === 'select'
                    ? 'pointer-events-auto cursor-move text-sky-400'
                    : isActivePenNode
                      ? 'pointer-events-none text-emerald-400'
                      : 'pointer-events-none text-sky-300'
                }
                data-vn-vertex={v.id}
                data-vn-vertex-symmetry={v.tangentSymmetry}
                onPointerDown={e => {
                  if (spacePanActive || e.button !== 0 || activeMode !== 'select') return;
                  e.stopPropagation();
                  setNetwork(prev => ({ ...prev, selectedVertexIds: [v.id] }));
                  dragStateRef.current = { kind: 'vertex', vertexId: v.id };
                  beginCapture(e);
                }}
                onDoubleClick={e => {
                  if (spacePanActive || activeMode !== 'select') return;
                  e.stopPropagation();
                  const toggled = toggleVertexSmoothSharp(networkRef.current, v.id);
                  networkRef.current = toggled.next;
                  setNetwork(toggled.next);
                  commitNetworkToSketch(toggled.next);
                  onNotify?.(
                    toggled.mode === 'smooth' ? 'Vertex set to Smooth Bézier' : 'Vertex set to Sharp Cusp',
                    'Double-click any vertex to toggle Smooth ↔ Sharp',
                  );
                }}
              />
            );
          })}

          {/* On-Canvas Cyan Circular Corner-Radius Dot Handles */}
          {activeMode === 'select' && !spacePanActive && cornerData?.handles.map(handle => {
            const [hx, hy] = project(handle.handlePosition);
            return (
              <circle
                key={`corner-${handle.vertexIndex}`}
                cx={hx}
                cy={hy}
                r="5"
                fill="#06b6d4"
                stroke="white"
                strokeWidth="1.75"
                className="pointer-events-auto cursor-nwse-resize"
                data-vn-corner-handle={handle.vertexIndex}
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: 'corner',
                    target: cornerData.target,
                    basePolygon: cornerData.polygon,
                    vertexIndex: handle.vertexIndex,
                    vertex: handle.vertex,
                    maxRadius: handle.maxRadius,
                  };
                  beginCapture(e);
                }}
              />
            );
          })}

          {/* Live Cursor HUD Readout */}
          {liveCursorHudText && liveCursorScreen && liveCursorScreen.every(Number.isFinite) && (
            <g className="pointer-events-none" data-vn-cursor-hud>
              <rect
                x={liveCursorScreen[0] + 14}
                y={liveCursorScreen[1] - 26}
                width={Math.max(84, liveCursorHudText.length * 6.8 + 16)}
                height={22}
                rx={5}
                className="dim-chip"
              />
              <text
                x={liveCursorScreen[0] + 14 + Math.max(84, liveCursorHudText.length * 6.8 + 16) / 2}
                y={liveCursorScreen[1] - 11.5}
                textAnchor="middle"
                className="dim-text"
              >
                {liveCursorHudText}
              </text>
            </g>
          )}
        </svg>
      )}

      {/* Inline On-Canvas Dimension Numeric / Formula Input (Dim D — #95, with Korean/CJK IME guard) */}
      {inlineDim && inlineDimScreen && inlineDimScreen.every(Number.isFinite) && (
        <div
          className="inline-canvas-dim-popover pointer-events-auto rounded-lg border border-sky-400/70 bg-popover/95 p-1.5 shadow-xl backdrop-blur-md"
          style={{ left: `${inlineDimScreen[0]}px`, top: `${Math.max(56, inlineDimScreen[1] - 10)}px` }}
          data-inline-canvas-dim-popover="true"
        >
          <div className="flex items-center gap-1">
            <Input
              autoFocus
              value={inlineDim.value}
              aria-label="Inline driving dimension (mm or =formula)"
              placeholder="64 or =Width/2"
              className="h-7 w-28 font-mono text-xs"
              data-inline-canvas-dim-input="true"
              onChange={e => setInlineDim(prev => (prev ? { ...prev, value: e.target.value, error: null } : null))}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitInlineDim();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInlineDim(null);
                }
              }}
            />
            <span className="text-[10.5px] text-muted-foreground">mm</span>
          </div>
          {inlineDim.error && (
            <div className="mt-1 text-[10px] text-destructive" role="alert">
              {inlineDim.error}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Center 7-Slot Figma UI3 Floating Sketch Tool Dock (#94, #101) */}
      <FigmaSketchDock
        sketch={sketch}
        activeCanvasMode={activeMode}
        snapStep={snapStep}
        symmetryAxis={symmetryAxis}
        canFlatten={closedShapeIndices.length >= 2}
        onSelectSketchTool={onSelectSketchTool}
        onChangeCanvasMode={onChangeMode}
        onChangeSymmetryAxis={onChangeSymmetryAxis}
        onTriggerTraceImage={onTriggerTraceImage}
        onToggleConstruction={onToggleConstruction}
        onClearProfile={onClearProfile}
        onCycleSnapStep={onCycleSnapStep}
        onFlatten={handleFlatten}
        onApplyFloatingConstraint={handleApplyFloatingConstraint}
      />
    </div>
  );
}
