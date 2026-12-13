import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { P2, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  getVisibleTangentHandles,
  importSketchToVectorNetwork,
  moveVectorNetworkVertex,
  penPlaceVertex,
  type CanvasBendFeedback,
  type CanvasVectorNetwork,
  type CanvasVectorTool,
} from '../sketch/canvasVectorNetwork';
import { applyVertexCornerRadius } from '../sketch/vectorNetworkSketch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface CanvasVectorNetworkOverlayProps {
  readonly sketch: SketchState;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
}

const CANVAS_VIEWBOX_SIZE = 400;
const CANVAS_HALF = CANVAS_VIEWBOX_SIZE / 2;
const WORLD_TO_SVG = 2.0;

function worldToSvg(pt: P2): [number, number] {
  return [CANVAS_HALF + pt[0] * WORLD_TO_SVG, CANVAS_HALF - pt[1] * WORLD_TO_SVG];
}

function svgToWorld(x: number, y: number): P2 {
  return [(x - CANVAS_HALF) / WORLD_TO_SVG, (CANVAS_HALF - y) / WORLD_TO_SVG];
}

function ringToSvgPoints(ring: readonly P2[]): string {
  return ring
    .map(pt => {
      const [sx, sy] = worldToSvg(pt);
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
}

function segmentToSvgPath(
  net: CanvasVectorNetwork,
  seg: CanvasVectorNetwork['segments'][number],
): string | null {
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) return null;
  const [x0, y0] = worldToSvg([va.x, va.y]);
  const [x1, y1] = worldToSvg([vb.x, vb.y]);
  if (seg.kind === 'cubic-bezier' && seg.tangentStart && seg.tangentEnd) {
    const [cx1, cy1] = worldToSvg([va.x + seg.tangentStart[0], va.y + seg.tangentStart[1]]);
    const [cx2, cy2] = worldToSvg([vb.x + seg.tangentEnd[0], vb.y + seg.tangentEnd[1]]);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > 1e-5) {
    const mx = (va.x + vb.x) * 0.5;
    const my = (va.y + vb.y) * 0.5;
    const dx = vb.x - va.x;
    const dy = vb.y - va.y;
    const sagitta = seg.bulge * 0.5;
    const ctrlWorld: P2 = [mx + dy * sagitta * 2, my - dx * sagitta * 2];
    const [cx, cy] = worldToSvg(ctrlWorld);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/**
 * Interactive Canvas-First Figma Vector Network Overlay (Issue #72).
 *
 * Provides direct 2D canvas interaction for:
 * - True Pen Tool (`P`) with click+drag Cubic Bézier diamond tangent handles & degree-3+ branching
 * - Direct `⌘+Drag` / `Ctrl+Drag` Bend (Circular Arc default; `⌥+⌘+Drag` Cubic Bézier)
 * - Direct Canvas Paint Bucket (`B`) with live diagonal hatch hover & instant Solid/Hole toggle
 * - On-Canvas Circular Corner-Radius dot handles (including Arc-adjacent vertices)
 */
export function CanvasVectorNetworkOverlay({
  sketch,
  onUpdateSketch,
  onNotify,
}: CanvasVectorNetworkOverlayProps) {
  const [activeCanvasMode, setActiveCanvasMode] = useState<CanvasVectorTool | null>(null);
  const [network, setNetwork] = useState<CanvasVectorNetwork>(() => importSketchToVectorNetwork(sketch));
  const [hoverWorld, setHoverWorld] = useState<P2 | null>(null);
  const [bendFeedback, setBendFeedback] = useState<CanvasBendFeedback | null>(null);
  const [cornerReadout, setCornerReadout] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<
    | { kind: 'pen-drag'; anchor: P2 }
    | { kind: 'tangent'; segmentId: string; end: 'start' | 'end' }
    | { kind: 'vertex'; vertexId: string }
    | { kind: 'bend'; segmentId: string; altKey: boolean }
    | { kind: 'corner'; vertexIndex: number; vertex: P2; maxRadius: number }
    | null
  >(null);

  // Sync network from sketch when user is not actively dragging inside the overlay
  useEffect(() => {
    if (!dragStateRef.current && activeCanvasMode !== 'pen') {
      setNetwork(importSketchToVectorNetwork(sketch));
    }
  }, [activeCanvasMode, sketch]);

  // Global keyboard shortcuts for Canvas-First Vector Network (`B` Paint Bucket, `P` Pen, `Escape` exit overlay)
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
        setActiveCanvasMode(cur => (cur === 'paint-bucket' ? null : 'paint-bucket'));
      } else if (lower === 'p') {
        setActiveCanvasMode(cur => (cur === 'pen' ? null : 'pen'));
      } else if (event.key === 'Escape' && activeCanvasMode !== null) {
        setActiveCanvasMode(null);
        setBendFeedback(null);
        setCornerReadout(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCanvasMode]);

  const paintHover = useMemo(
    () => evaluateCanvasPaintBucketHover(sketch, activeCanvasMode === 'paint-bucket' ? hoverWorld : null),
    [activeCanvasMode, hoverWorld, sketch],
  );

  const cornerData = useMemo(
    () => collectActiveCanvasCornerHandles(sketch),
    [sketch],
  );

  const tangentHandles = useMemo(
    () => getVisibleTangentHandles(network),
    [network],
  );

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

  const clientToWorld = useCallback((clientX: number, clientY: number): P2 | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = ((clientX - rect.left) / rect.width) * CANVAS_VIEWBOX_SIZE;
    const sy = ((clientY - rect.top) / rect.height) * CANVAS_VIEWBOX_SIZE;
    return svgToWorld(sx, sy);
  }, []);

  const handleSvgPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const pt = clientToWorld(event.clientX, event.clientY);
      if (!pt) return;

      if (activeCanvasMode === 'paint-bucket') {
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

      if (activeCanvasMode === 'pen') {
        dragStateRef.current = { kind: 'pen-drag', anchor: pt };
        const placed = penPlaceVertex(network, pt, null, {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        });
        setNetwork(placed.next);
        commitNetworkToSketch(placed.next);
      }
    },
    [activeCanvasMode, clientToWorld, commitNetworkToSketch, network, onNotify, onUpdateSketch, sketch],
  );

  const handleSvgPointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const pt = clientToWorld(event.clientX, event.clientY);
      if (!pt) return;
      setHoverWorld(pt);

      const drag = dragStateRef.current;
      if (!drag) return;

      if (drag.kind === 'pen-drag') {
        const handleOut: P2 = [pt[0] - drag.anchor[0], pt[1] - drag.anchor[1]];
        if (Math.hypot(handleOut[0], handleOut[1]) > 1.0) {
          const placed = penPlaceVertex(network, drag.anchor, handleOut, {
            shiftKey: event.shiftKey,
            altKey: event.altKey,
          });
          setNetwork(placed.next);
        }
        return;
      }

      if (drag.kind === 'tangent') {
        const nextNet = dragBezierTangentHandle(network, drag.segmentId, drag.end, pt, {
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        });
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet);
        return;
      }

      if (drag.kind === 'vertex') {
        const nextNet = moveVectorNetworkVertex(network, drag.vertexId, pt);
        setNetwork(nextNet);
        commitNetworkToSketch(nextNet);
        return;
      }

      if (drag.kind === 'bend') {
        const bent = applyCanvasDirectBend(network, drag.segmentId, pt, {
          altKey: drag.altKey || event.altKey,
        });
        if (bent.ok) {
          setNetwork(bent.next);
          setBendFeedback(bent.feedback);
          commitNetworkToSketch(bent.next);
        }
        return;
      }

      if (drag.kind === 'corner' && cornerData) {
        const dist = Math.hypot(pt[0] - drag.vertex[0], pt[1] - drag.vertex[1]);
        const clampedR = Math.max(0.5, Math.min(drag.maxRadius, Math.round(dist * 2) / 2));
        const res = applyVertexCornerRadius(cornerData.polygon, [drag.vertexIndex], clampedR);
        if (res.ok) {
          setCornerReadout(res.readout);
          onUpdateSketch(prev => (prev ? { ...prev, shape: res.shape } : prev));
        }
      }
    },
    [clientToWorld, commitNetworkToSketch, cornerData, network, onUpdateSketch],
  );

  const handleSvgPointerUp = useCallback(() => {
    if (dragStateRef.current) {
      commitNetworkToSketch(network);
      dragStateRef.current = null;
    }
  }, [commitNetworkToSketch, network]);

  const toggleMode = useCallback((mode: CanvasVectorTool) => {
    setActiveCanvasMode(cur => (cur === mode ? null : mode));
    setBendFeedback(null);
    setCornerReadout(null);
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center"
      data-canvas-vector-network
      data-active-tool={activeCanvasMode ?? 'idle'}
    >
      {/* Floating Canvas-First Vector Network Mode Pill */}
      <div
        className="pointer-events-auto mt-14 flex items-center gap-1 rounded-full border border-border bg-background/95 px-2 py-1 shadow-md backdrop-blur-md"
        role="toolbar"
        aria-label="Canvas Vector Network Tools"
      >
        <Button
          type="button"
          size="xs"
          variant={activeCanvasMode === 'pen' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="pen"
          aria-pressed={activeCanvasMode === 'pen'}
          onClick={() => toggleMode('pen')}
        >
          Pen (P)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeCanvasMode === 'bend' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="bend"
          aria-pressed={activeCanvasMode === 'bend'}
          onClick={() => toggleMode('bend')}
        >
          Bend (⌘+Drag)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeCanvasMode === 'paint-bucket' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="paint-bucket"
          aria-pressed={activeCanvasMode === 'paint-bucket'}
          onClick={() => toggleMode('paint-bucket')}
        >
          Paint Bucket (B)
        </Button>
        <Button
          type="button"
          size="xs"
          variant={activeCanvasMode === 'select' ? 'secondary' : 'ghost'}
          data-canvas-vn-tool="select"
          aria-pressed={activeCanvasMode === 'select'}
          onClick={() => toggleMode('select')}
        >
          Handles & Corners
        </Button>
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

      {/* Interactive 2D SVG Canvas Overlay (active only when a canvas-first vector tool is engaged) */}
      {activeCanvasMode !== null && (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CANVAS_VIEWBOX_SIZE} ${CANVAS_VIEWBOX_SIZE}`}
          className="pointer-events-auto h-full w-full max-h-[calc(100vh-8rem)] max-w-[calc(100vw-24rem)] cursor-crosshair select-none"
          data-canvas-vn-svg
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
        >
          <defs>
            <pattern id="vn-hatch-active" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" />
            </pattern>
            <pattern id="vn-hatch-hover" width="6" height="6" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" />
            </pattern>
          </defs>

          {/* Direct Canvas Paint Bucket Regions */}
          {activeCanvasMode === 'paint-bucket' && paintHover.regions.map(region => {
            const isSelected = paintHover.selectedRegionIds.includes(region.id);
            const isHovered = paintHover.hoveredRegion?.id === region.id;
            return (
              <polygon
                key={region.id}
                points={ringToSvgPoints(region.ring)}
                fill={isHovered ? 'url(#vn-hatch-hover)' : isSelected ? 'url(#vn-hatch-active)' : 'transparent'}
                stroke="currentColor"
                strokeWidth={isHovered ? 2 : 1}
                strokeDasharray={isSelected ? undefined : '4 3'}
                className={isSelected ? 'text-sky-400' : isHovered ? 'text-emerald-400' : 'text-muted-foreground/60'}
                data-vn-region={region.id}
                data-vn-region-state={isSelected ? 'solid' : 'hole'}
              />
            );
          })}

          {/* Dissolved Internal Walls Preview */}
          {activeCanvasMode === 'paint-bucket' && paintHover.dissolvedWalls.map(([a, b], idx) => {
            const [x0, y0] = worldToSvg(a);
            const [x1, y1] = worldToSvg(b);
            return (
              <line
                key={`wall-${idx}`}
                x1={x0}
                y1={y0}
                x2={x1}
                y2={y1}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="3 3"
                className="text-sky-300/80"
                data-vn-dissolved-wall
              />
            );
          })}

          {/* Vector Network Segments (Line / Arc / Cubic Bézier) */}
          {activeCanvasMode !== 'paint-bucket' && network.segments.map(seg => {
            const d = segmentToSvgPath(network, seg);
            if (!d) return null;
            const isSelected = network.selectedSegmentIds.includes(seg.id);
            return (
              <path
                key={seg.id}
                d={d}
                fill="none"
                stroke="currentColor"
                strokeWidth={isSelected ? 2.5 : 1.75}
                className={isSelected ? 'text-sky-400 cursor-grab' : 'text-foreground/80 cursor-pointer'}
                data-vn-segment={seg.id}
                data-vn-segment-kind={seg.kind}
                onPointerDown={e => {
                  if (activeCanvasMode === 'bend' || e.metaKey || e.ctrlKey) {
                    e.stopPropagation();
                    dragStateRef.current = { kind: 'bend', segmentId: seg.id, altKey: e.altKey };
                  } else if (activeCanvasMode === 'select') {
                    e.stopPropagation();
                    setNetwork(prev => ({ ...prev, selectedSegmentIds: [seg.id] }));
                  }
                }}
              />
            );
          })}

          {/* Interactive Cubic Bézier Diamond Tangent Handles */}
          {activeCanvasMode !== 'paint-bucket' && tangentHandles.map(h => {
            const [ax, ay] = worldToSvg(h.anchor);
            const [hx, hy] = worldToSvg(h.handle);
            return (
              <g key={`${h.segmentId}-${h.end}`} data-vn-tangent-handle={`${h.segmentId}-${h.end}`}>
                <line
                  x1={ax}
                  y1={ay}
                  x2={hx}
                  y2={hy}
                  stroke="currentColor"
                  strokeWidth="1"
                  className="text-sky-400/80"
                />
                <polygon
                  points={`${hx},${hy - 4.5} ${hx + 4.5},${hy} ${hx},${hy + 4.5} ${hx - 4.5},${hy}`}
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="1"
                  className="text-sky-400 cursor-grab"
                  onPointerDown={e => {
                    e.stopPropagation();
                    dragStateRef.current = { kind: 'tangent', segmentId: h.segmentId, end: h.end };
                  }}
                />
              </g>
            );
          })}

          {/* Vector Network Vertices (Rubber-Band Draggable) */}
          {activeCanvasMode !== 'paint-bucket' && network.vertices.map(v => {
            const [vx, vy] = worldToSvg([v.x, v.y]);
            const isSelected = network.selectedVertexIds.includes(v.id);
            return (
              <circle
                key={v.id}
                cx={vx}
                cy={vy}
                r={isSelected ? 4.5 : 3.5}
                fill="currentColor"
                stroke="white"
                strokeWidth="1.25"
                className={isSelected ? 'text-sky-400 cursor-move' : 'text-foreground cursor-pointer'}
                data-vn-vertex={v.id}
                onPointerDown={e => {
                  if (activeCanvasMode === 'select') {
                    e.stopPropagation();
                    setNetwork(prev => ({ ...prev, selectedVertexIds: [v.id] }));
                    dragStateRef.current = { kind: 'vertex', vertexId: v.id };
                  }
                }}
              />
            );
          })}

          {/* On-Canvas Circular Corner-Radius Dot Handles (including Arc-adjacent vertices) */}
          {activeCanvasMode === 'select' && cornerData?.handles.map(handle => {
            const [hx, hy] = worldToSvg(handle.handlePosition);
            return (
              <circle
                key={`corner-${handle.vertexIndex}`}
                cx={hx}
                cy={hy}
                r="4"
                fill="white"
                stroke="currentColor"
                strokeWidth="1.75"
                className="text-sky-500 cursor-nwse-resize"
                data-vn-corner-handle={handle.vertexIndex}
                onPointerDown={e => {
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: 'corner',
                    vertexIndex: handle.vertexIndex,
                    vertex: handle.vertex,
                    maxRadius: handle.maxRadius,
                  };
                }}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
}
