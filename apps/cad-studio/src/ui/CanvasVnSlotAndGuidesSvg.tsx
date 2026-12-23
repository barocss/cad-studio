import type { P2, Polygon, SketchShape } from '@barocss/cad-model/sketch';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { CanvasCornerTarget } from '../sketch/canvasVectorNetwork';
import { type DragState } from './CanvasVectorNetworkOverlay';
export interface CanvasVnSlotAndGuidesSvgProps {
  spacePanActive: boolean;
  project: (pt: P2) => readonly [number, number];
  isDragging: boolean;
  marqueeRect: { readonly a: P2; readonly b: P2; } | null;
  pathEditTarget: number | null;
  dragStateRef: import("react").RefObject<DragState | null>;
  shapes: readonly SketchShape[];
  isPathEditing: boolean;
  pathEditCircle: ({ kind: "circle"; c: [number, number]; r: number; expressions?: Record<string, string>; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  pathEditSlot: ({ kind: "slot"; a: [number, number]; b: [number, number]; r: number; expressions?: { length?: string; width?: string; }; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  cornerData: { readonly polygon: Polygon; readonly handles: readonly import("../sketch/vectorNetworkSketch").VertexCornerHandle[]; readonly target: CanvasCornerTarget; } | null;
  selectedCornerVertexIndices?: readonly number[];
  beginCapture: (event: React.PointerEvent<Element>) => void;
  redlineGuides: readonly import("../sketch/sketch2dTransform").RedlineDistanceGuide[];
}
export function CanvasVnSlotAndGuidesSvg(props: CanvasVnSlotAndGuidesSvgProps) {
  const t = useStudioT();
  const { spacePanActive, project, isDragging, marqueeRect, pathEditTarget, dragStateRef, shapes, isPathEditing, pathEditCircle, pathEditSlot, cornerData, selectedCornerVertexIndices = [], beginCapture, redlineGuides } = props;
  return (
    <>
          {isPathEditing && pathEditSlot && pathEditTarget !== null && (() => {
            const pA = project(pathEditSlot.a);
            const pB = project(pathEditSlot.b);
            const dx = pathEditSlot.b[0] - pathEditSlot.a[0];
            const dy = pathEditSlot.b[1] - pathEditSlot.a[1];
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len;
            const ny = dx / len;
            const midWorld: P2 = [(pathEditSlot.a[0] + pathEditSlot.b[0]) * 0.5, (pathEditSlot.a[1] + pathEditSlot.b[1]) * 0.5];
            const radWorld: P2 = [midWorld[0] + nx * pathEditSlot.r, midWorld[1] + ny * pathEditSlot.r];
            const pMid = project(midWorld);
            const pRad = project(radWorld);
            return (
              <g data-slot-path-edit="true">
                <line x1={pA[0]} y1={pA[1]} x2={pB[0]} y2={pB[1]} stroke="#3b82f6" strokeWidth="1.25" strokeDasharray="4 3" className="pointer-events-none" />
                <line x1={pMid[0]} y1={pMid[1]} x2={pRad[0]} y2={pRad[1]} stroke="#06b6d4" strokeWidth="1.25" className="pointer-events-none" />
                {(['a', 'b'] as const).map(endKey => {
                  const pt = endKey === 'a' ? pA : pB;
                  return (
                    <circle
                      key={`slot-${endKey}`}
                      cx={pt[0]}
                      cy={pt[1]}
                      r="4.75"
                      fill="#ffffff"
                      stroke="#3b82f6"
                      strokeWidth="1.75"
                      className="pointer-events-auto cursor-move"
                      data-slot-end-handle={endKey}
                      onPointerDown={ev => {
                        if (ev.button !== 0 || spacePanActive) return;
                        ev.stopPropagation();
                        dragStateRef.current = {
                          kind: 'slot-end',
                          shapeIndex: pathEditTarget,
                          end: endKey,
                          slot: pathEditSlot,
                          baseShapes: shapes,
                        };
                        beginCapture(ev);
                      }}
                    />
                  );
                })}
                <circle
                  cx={pRad[0]}
                  cy={pRad[1]}
                  r="4.75"
                  fill="#06b6d4"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  className="pointer-events-auto cursor-ns-resize"
                  data-slot-radius-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    dragStateRef.current = {
                      kind: 'slot-radius',
                      shapeIndex: pathEditTarget,
                      slot: pathEditSlot,
                      baseShapes: shapes,
                    };
                    beginCapture(ev);
                  }}
                />
              </g>
            );
          })()}

          {/* On-Canvas Cyan Circular Corner-Radius Dot Handles — strictly gated to active Path Edit Mode & exact target shape (#108, #340, Wave 62B) */}
          {isPathEditing && !pathEditCircle && !pathEditSlot && !spacePanActive && (!isDragging || dragStateRef.current?.kind === 'corner') && cornerData?.handles.map(handle => {
            const [hx, hy] = project(handle.handlePosition);
            const allHandleIndices = cornerData.handles.map(h => h.vertexIndex);
            const maxAllRadius = cornerData.handles.reduce((m, h) => Math.max(m, h.maxRadius), handle.maxRadius);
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
                    allHandleIndices,
                    selectedVertexIndices: selectedCornerVertexIndices,
                    vertex: handle.vertex,
                    maxRadius: handle.maxRadius,
                    maxAllRadius,
                    startClient: [e.clientX, e.clientY],
                    moved: false,
                  };
                  beginCapture(e);
                }}
              >
                <title>{t('sketch.corner.vnHandleHint')}</title>
              </circle>
            );
          })}

          {/* Marquee Multi-Select Box (#103) */}
          {marqueeRect && (() => {
            const p0 = project(marqueeRect.a);
            const p1 = project(marqueeRect.b);
            const x = Math.min(p0[0], p1[0]);
            const y = Math.min(p0[1], p1[1]);
            const mw = Math.abs(p1[0] - p0[0]);
            const mh = Math.abs(p1[1] - p0[1]);
            return (
              <rect
                x={x}
                y={y}
                width={mw}
                height={mh}
                fill="rgba(59, 130, 246, 0.12)"
                stroke="#3b82f6"
                strokeWidth="1.25"
                className="pointer-events-none"
                data-sketch-marquee="true"
              />
            );
          })()}

          {/* Option-Hover Red-Line Distance Guides (#103) */}
          {redlineGuides.map((g, idx) => {
            const p0 = project(g.from);
            const p1 = project(g.to);
            const mx = (p0[0] + p1[0]) * 0.5;
            const my = (p0[1] + p1[1]) * 0.5;
            const pillW = Math.max(54, g.label.length * 7.2 + 12);
            return (
              <g key={`redline-${g.kind}-${idx}`} className="pointer-events-none" data-sketch-redline={g.kind}>
                <line
                  x1={p0[0]}
                  y1={p0[1]}
                  x2={p1[0]}
                  y2={p1[1]}
                  stroke="#f43f5e"
                  strokeWidth="1.5"
                  strokeDasharray="4 2.5"
                />
                <circle cx={p0[0]} cy={p0[1]} r="2.5" fill="#f43f5e" />
                <circle cx={p1[0]} cy={p1[1]} r="2.5" fill="#f43f5e" />
                <rect x={mx - pillW * 0.5} y={my - 9} width={pillW} height={17} rx={4} fill="#e11d48" />
                <text x={mx} y={my + 2.5} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                  {g.label}
                </text>
              </g>
            );
          })}

          {/* Inter-Shape + Projected 3D Model Smart Alignment Snap Guides & Marker Rings (#108, #149) */}
    </>
  );
}
