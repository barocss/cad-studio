import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { P2, Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  commitCornerRadiusDrag,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  getPenRubberBandPreview,
  getVisibleTangentHandles,
  importSketchToVectorNetwork,
  moveVectorNetworkVertex,
  penDragHandleOnPlacedVertex,
  penEndChain,
  penPlaceVertex,
  type CanvasBendFeedback,
  type CanvasCornerTarget,
  type CanvasVectorNetwork,
  type CanvasVectorTool,
} from '../sketch/canvasVectorNetwork';
import { flattenSketchBooleanGroup } from '../sketch/vectorNetworkSketch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface CanvasVectorNetworkOverlayProps {
  readonly sketch: SketchState;
  readonly activeMode: CanvasVectorTool | null;
  readonly onChangeMode: (next: CanvasVectorTool | null) => void;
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
    // Sample true circular arc in sketch-plane coordinates and project each point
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
 * Camera-Projected Canvas-First Figma Vector Network Overlay (Issues #83 / #89 / #90).
 *
 * Mounted strictly inside `.viewport` using the live 3D camera projection (`cam.project` /
 * `screenToSketchPlane`) so vertices, Cubic Bézier diamond tangent handles, Pen rubber-band
 * previews, Bend arcs, Paint Bucket hatches, and cyan corner-radius dots align 1:1 with WebGPU
 * sketch geometry across every pan/zoom/orbit frame and never occlude side panels or Ribbon.
 */
export function CanvasVectorNetworkOverlay({
  sketch,
  activeMode,
  onChangeMode,
  onUpdateSketch,
  onNotify,
  width,
  height,
  project,
  unproject,
}: CanvasVectorNetworkOverlayProps) {
  const [network, setNetwork] = useState<CanvasVectorNetwork>(() => importSketchToVectorNetwork(sketch));
  const [hoverWorld, setHoverWorld] = useState<P2 | null>(null);
  const [bendFeedback, setBendFeedback] = useState<CanvasBendFeedback | null>(null);
  const [cornerReadout, setCornerReadout] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;
  const dragStateRef = useRef<DragState | null>(null);

  // Camera-scale-aware snap tolerance (~10 CSS px in sketch-plane mm)
  const snapTolMm = useMemo(() => {
    const p0 = project([0, 0]);
    const p1 = project([10, 0]);
    const pxFor10Mm = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (!Number.isFinite(pxFor10Mm) || pxFor10Mm < 1e-3) return 2.5;
    const mmPerPx = 10 / pxFor10Mm;
    return Math.max(0.75, Math.min(24, mmPerPx * 10));
  }, [project]);

  // Keep network hydrated from SketchState whenever user is not actively mid-drag or mid-pen-chain
  useEffect(() => {
    if (!dragStateRef.current && !(activeMode === 'pen' && networkRef.current.activeVertexId !== null)) {
      setNetwork(importSketchToVectorNetwork(sketch));
    }
  }, [activeMode, sketch]);

  // Clear open pen chain if user switches away from Pen mode
  useEffect(() => {
    if (activeMode !== 'pen' && networkRef.current.activeVertexId !== null) {
      setNetwork(prev => penEndChain(prev));
    }
    if (activeMode === null) {
      setBendFeedback(null);
      setCornerReadout(null);
      setHoverWorld(null);
    }
  }, [activeMode]);

  // Capture-phase keyboard shortcuts:
  // - `B` toggles Paint Bucket, `P` toggles Pen
  // - `Esc` while Pen has an active chain ends ONLY the open chain (keeps Pen ready!)
  // - `Esc` again (or on any other active VN mode) returns to Select WITHOUT exiting Sketch Mode!
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === 'b') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onChangeMode(activeMode === 'paint-bucket' ? null : 'paint-bucket');
      } else if (lower === 'p') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onChangeMode(activeMode === 'pen' ? null : 'pen');
      } else if (event.key === 'Escape' && activeMode !== null) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (activeMode === 'pen' && networkRef.current.activeVertexId !== null) {
          setNetwork(prev => penEndChain(prev));
          dragStateRef.current = null;
          setIsDragging(false);
          return;
        }
        onChangeMode(null);
        setBendFeedback(null);
        setCornerReadout(null);
        dragStateRef.current = null;
        setIsDragging(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeMode, onChangeMode]);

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

  const penPreview = useMemo(
    () => (activeMode === 'pen' && !isDragging ? getPenRubberBandPreview(network, hoverWorld, snapTolMm) : null),
    [activeMode, hoverWorld, isDragging, network, snapTolMm],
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

  const commitNetworkToSketch = useCallback(
    (nextNet: CanvasVectorNetwork) => {
      const shapes = exportVectorNetworkToSketchShapes(nextNet);
      if (shapes.length === 0) return;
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
    setNetwork(importSketchToVectorNetwork(res.next));
    onNotify?.(
      'Flattened to Vector Network',
      `${res.flattenedCount} clean contour${res.flattenedCount === 1 ? '' : 's'} (0 mm² slivers removed)`,
    );
  }, [closedShapeIndices, onNotify, onUpdateSketch, sketch]);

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
      if (event.button !== 0) return;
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
        const placed = penPlaceVertex(networkRef.current, pt, null, {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        }, snapTolMm);
        networkRef.current = placed.next;
        setNetwork(placed.next);
        commitNetworkToSketch(placed.next);
        dragStateRef.current = {
          kind: 'pen-drag',
          anchor: [
            placed.next.vertices.find(v => v.id === placed.placedVertexId)?.x ?? pt[0],
            placed.next.vertices.find(v => v.id === placed.placedVertexId)?.y ?? pt[1],
          ],
          placedVertexId: placed.placedVertexId,
          createdSegmentId: placed.createdSegmentId,
          dragged: false,
        };
        beginCapture(event);
      }
    },
    [activeMode, commitNetworkToSketch, onNotify, onUpdateSketch, sketch, snapTolMm, unproject],
  );

  const handleSvgPointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const pt = unproject(event.clientX, event.clientY);
      if (!pt) return;
      setHoverWorld(pt);

      const drag = dragStateRef.current;
      if (!drag) return;

      if (drag.kind === 'pen-drag') {
        const handleOut: P2 = [pt[0] - drag.anchor[0], pt[1] - drag.anchor[1]];
        const dragThreshold = Math.max(0.5, snapTolMm * 0.25);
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
        const nextNet = moveVectorNetworkVertex(networkRef.current, drag.vertexId, pt);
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
    [commitNetworkToSketch, onUpdateSketch, snapTolMm, unproject],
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

  const toggleMode = useCallback(
    (mode: CanvasVectorTool) => {
      onChangeMode(activeMode === mode ? null : mode);
      setBendFeedback(null);
      setCornerReadout(null);
    },
    [activeMode, onChangeMode],
  );

  const svgCapturesBackground = activeMode === 'pen' || activeMode === 'paint-bucket' || isDragging;
  const liveCursorHudText = bendFeedback?.readout ?? cornerReadout ?? (activeMode === 'paint-bucket' ? paintHover.hoverReadout : null);
  const liveCursorScreen = hoverWorld ? project(hoverWorld) : null;

  return (
    <div
      className="canvas-vn-viewport-layer pointer-events-none absolute inset-0 overflow-hidden"
      data-canvas-vector-network
      data-active-tool={activeMode ?? 'idle'}
    >
      {/* Docked Vector Network Mode Bar — strictly inside 3D viewport bounds below Sketch Ribbon */}
      <div
        className="canvas-vn-mode-bar pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-background/95 px-2 py-1 shadow-md backdrop-blur-md"
        role="toolbar"
        aria-label="Canvas Vector Network Tools"
        data-canvas-vn-toolbar
      >
        <Button
          type="button"
          size="xs"
          variant={activeMode === 'pen' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="pen"
          aria-pressed={activeMode === 'pen'}
          onClick={() => toggleMode('pen')}
        >
          Pen (P)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeMode === 'bend' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="bend"
          aria-pressed={activeMode === 'bend'}
          onClick={() => toggleMode('bend')}
        >
          Bend (⌘+Drag)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeMode === 'paint-bucket' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="paint-bucket"
          aria-pressed={activeMode === 'paint-bucket'}
          onClick={() => toggleMode('paint-bucket')}
        >
          Paint Bucket (B)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeMode === 'select' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="select"
          aria-pressed={activeMode === 'select'}
          onClick={() => toggleMode('select')}
        >
          Handles &amp; Corners
        </Button>
        {closedShapeIndices.length >= 2 && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            data-canvas-vn-flatten="true"
            title="Flatten overlapping closed profiles into clean Vector Network contours (removes 0 mm² slivers)"
            onClick={handleFlatten}
          >
            Flatten
          </Button>
        )}
        {paintHover.hoverReadout && (
          <Badge variant="secondary" data-paint-bucket-readout>
            {paintHover.hoverReadout}
          </Badge>
        )}
        {bendFeedback && (
          <Badge variant="secondary" data-bend-readout>
            {bendFeedback.readout}
          </Badge>
        )}
        {cornerReadout && (
          <Badge variant="secondary" data-corner-readout>
            {cornerReadout}
          </Badge>
        )}
      </div>

      {/* Camera-Projected Interactive Vector Network SVG — 1:1 aligned to 3D viewport canvas */}
      {activeMode !== null && width > 0 && height > 0 && (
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

          {/* Interactive Segment Hit Targets + Accent Highlights (aligned 1:1 over WebGPU/sketchOverlay geometry) */}
          {activeMode !== 'paint-bucket' && network.segments.map(seg => {
            const d = segmentToProjectedPath(network, seg, project);
            if (!d) return null;
            const isSelected = network.selectedSegmentIds.includes(seg.id);
            return (
              <g key={seg.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={activeMode === 'bend' ? 'pointer-events-auto cursor-grab' : 'pointer-events-auto cursor-pointer'}
                  data-vn-segment={seg.id}
                  data-vn-segment-kind={seg.kind}
                  onPointerDown={e => {
                    if (e.button !== 0 || activeMode === 'pen') return;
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
                    r={7}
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
          {activeMode !== 'paint-bucket' && tangentHandles.map(h => {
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
                  className="pointer-events-auto cursor-grab text-sky-400"
                  onPointerDown={e => {
                    if (e.button !== 0 || h.end === 'pending-out') return;
                    e.stopPropagation();
                    dragStateRef.current = { kind: 'tangent', segmentId: h.segmentId, end: h.end };
                    beginCapture(e);
                  }}
                />
              </g>
            );
          })}

          {/* Vector Network Vertices (Rubber-Band Draggable) */}
          {activeMode !== 'paint-bucket' && network.vertices.map(v => {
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
                  activeMode === 'select'
                    ? 'pointer-events-auto cursor-move text-sky-400'
                    : isActivePenNode
                      ? 'pointer-events-none text-emerald-400'
                      : 'pointer-events-none text-sky-300'
                }
                data-vn-vertex={v.id}
                onPointerDown={e => {
                  if (e.button !== 0 || activeMode !== 'select') return;
                  e.stopPropagation();
                  setNetwork(prev => ({ ...prev, selectedVertexIds: [v.id] }));
                  dragStateRef.current = { kind: 'vertex', vertexId: v.id };
                  beginCapture(e);
                }}
              />
            );
          })}

          {/* On-Canvas Cyan Circular Corner-Radius Dot Handles (commits real arc fillet to SketchState) */}
          {activeMode === 'select' && cornerData?.handles.map(handle => {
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

          {/* Live Cursor HUD Readout (R xx.x mm for Bend / Corner Fillet / Region Area) */}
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
    </div>
  );
}
