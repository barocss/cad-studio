import { arcOf, type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { isVertexDoubleTap, toggleSelectionId, toggleVertexSmoothSharp, type CanvasVectorNetwork, type CanvasVectorTool, type VertexTapSample } from '../sketch/canvasVectorNetwork';
import { findExactClosestPointOnSegment, insertMidPathVertexOnSegment, type OpenEndpointWeldTarget } from '../sketch/sketchVectorWaveA';
import { computeShapeBounds } from '../sketch/sketch2dTransform';
import { activateDraftShapeInPlace, resolveTwoSegmentParallelDimension, type TwoSegmentParallelDimInput } from '../viewport/crossShapeDimension';
import { segmentToProjectedPath, type DragState, type InlineDimEditorState } from './CanvasVectorNetworkOverlay';
export interface CanvasVnSegmentsAndVerticesSvgProps {
  sketch: SketchState;
  activeMode: CanvasVectorTool | null;
  spacePanActive: boolean;
  hoveredShapeIndex: number | null;
  onChangeSelectedShapes?: (indices: readonly number[]) => void;
  onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean; }) => void;
  onPointerPassthrough?: { readonly onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => void; readonly onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => void; readonly onPointerUp: (event: React.PointerEvent<SVGSVGElement>) => void; };
  dimFirstPickArmedRef?: import("react").RefObject<boolean>;
  dimFirstSegmentRef?: import("react").RefObject<TwoSegmentParallelDimInput | null>;
  onNotify: ((title: string, hint?: string) => void) | undefined;
  project: (pt: P2) => readonly [number, number];
  unproject: (clientX: number, clientY: number) => P2 | null;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  network: CanvasVectorNetwork;
  setNetwork: import("react").Dispatch<import("react").SetStateAction<CanvasVectorNetwork>>;
  inlineDim: InlineDimEditorState | null;
  setInlineDim: import("react").Dispatch<import("react").SetStateAction<InlineDimEditorState | null>>;
  weldPreview: OpenEndpointWeldTarget | null;
  pencilPreviewPoints: readonly P2[] | null;
  networkRef: import("react").RefObject<CanvasVectorNetwork>;
  dragStateRef: import("react").RefObject<DragState | null>;
  lastVertexTapRef: import("react").RefObject<VertexTapSample | null>;
  lastVertexToggleAtRef: import("react").RefObject<number>;
  selfCommitRef: import("react").RefObject<boolean>;
  shapes: readonly SketchShape[];
  isPathEditing: boolean;
  pathEditCircle: ({ kind: "circle"; c: [number, number]; r: number; expressions?: Record<string, string>; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  pathEditSlot: ({ kind: "slot"; a: [number, number]; b: [number, number]; r: number; expressions?: { length?: string; width?: string; }; } & { construction?: true; pendingParams?: Record<string, import("@barocss/cad-model/sketch").SketchPendingParam>; dimHints?: Record<string, string>; ids?: string[]; offsetOf?: string; }) | null;
  commitNetworkToSketch: (nextNet: CanvasVectorNetwork, transient?: boolean) => void;
  paintHover: import("../sketch/canvasVectorNetwork").CanvasPaintBucketHover;
  pathEditVisibleSegments: readonly import("../sketch/canvasVectorNetwork").VectorNetworkSegment[];
  pathEditVisibleVertices: readonly import("../sketch/canvasVectorNetwork").VectorNetworkVertex[];
  tangentHandles: readonly import("../sketch/canvasVectorNetwork").TangentHandleView[];
  penPreview: import("../sketch/canvasVectorNetwork").PenRubberBandPreview | null;
  beginCapture: (event: React.PointerEvent<Element>) => void;
  isDimensionMode: boolean;
  midPathInsertPreview: import("../sketch/sketchVectorWaveA").MidPathInsertTarget | null;
}
export function CanvasVnSegmentsAndVerticesSvg(props: CanvasVnSegmentsAndVerticesSvgProps) {
  const { sketch, activeMode, spacePanActive, hoveredShapeIndex, onChangeSelectedShapes, onUpdateSketch, onPointerPassthrough, dimFirstPickArmedRef, dimFirstSegmentRef, onNotify, project, unproject, t, network, setNetwork, inlineDim, setInlineDim, weldPreview, pencilPreviewPoints, networkRef, dragStateRef, lastVertexTapRef, lastVertexToggleAtRef, selfCommitRef, shapes, isPathEditing, pathEditCircle, pathEditSlot, commitNetworkToSketch, paintHover, pathEditVisibleSegments, pathEditVisibleVertices, tangentHandles, penPreview, beginCapture, isDimensionMode, midPathInsertPreview } = props;
  const forwardDimTwoEntityClick = (e: React.PointerEvent<Element>, isFirstPickFallback: boolean) => {
    setInlineDim(null);
    const wasArmed = Boolean(dimFirstPickArmedRef?.current) || (sketch.picked?.length ?? 0) > 0;
    if (dimFirstPickArmedRef) {
      dimFirstPickArmedRef.current = wasArmed ? false : isFirstPickFallback;
    }
    e.stopPropagation();
    onPointerPassthrough?.onPointerDown(e as unknown as React.PointerEvent<SVGSVGElement>);
  };
  const isCuttingTool = sketch.tool === 'trim' || sketch.tool === 'extend' || sketch.tool === 'split';
  return (
    <>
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

          {/* Interactive Segment Hit Targets — shown in Path Edit Mode (scoped to target shape), Bend, Pen, or Dimension (#108, #111) */}
          {(isPathEditing || activeMode === 'bend' || activeMode === 'pen' || isDimensionMode) && pathEditVisibleSegments.map(seg => {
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
                    spacePanActive || isCuttingTool
                      ? 'pointer-events-none'
                      : activeMode === 'bend' || isPathEditing
                        ? 'pointer-events-auto cursor-grab'
                        : isDimensionMode
                          ? 'pointer-events-auto cursor-text'
                          : 'pointer-events-auto cursor-pointer'
                  }
                  data-vn-segment={seg.id}
                  data-vn-segment-kind={seg.kind}
                  onMouseDown={e => {
                    if (isDimensionMode && e.button === 0) {
                      e.preventDefault();
                    }
                  }}
                  onDoubleClick={e => {
                    if (spacePanActive || !isPathEditing) return;
                    const clickPt = unproject(e.clientX, e.clientY);
                    if (!clickPt) return;
                    const hit = findExactClosestPointOnSegment(networkRef.current, seg, clickPt);
                    if (hit && hit.t > 0.05 && hit.t < 0.95) {
                      e.preventDefault();
                      e.stopPropagation();
                      const split = insertMidPathVertexOnSegment(networkRef.current, seg.id, hit.t);
                      if (split.ok) {
                        networkRef.current = split.next;
                        setNetwork(split.next);
                        commitNetworkToSketch(split.next);
                        onNotify?.(t('sketch.pathEdit.insertedVertex'), t('sketch.pathEdit.exactSplit', { kind: seg.kind }));
                      }
                    }
                  }}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || activeMode === 'pen') return;
                    if (isDimensionMode && va && vb) {
                      // 1) Check 2-edge parallel distance upgrade FIRST (both plain click AND Shift+click),
                      // using either the live `inlineDim` segment OR `dimFirstSegmentRef` (which survives blur/close).
                      if (seg.kind === 'line') {
                        let firstSegInput: TwoSegmentParallelDimInput | null = null;
                        if (inlineDim?.kind === 'segment' && inlineDim.segmentId !== seg.id) {
                          const firstSeg = network.segments.find(s => s.id === inlineDim.segmentId);
                          const fa = firstSeg ? network.vertices.find(v => v.id === firstSeg.startVertexId) : undefined;
                          const fb = firstSeg ? network.vertices.find(v => v.id === firstSeg.endVertexId) : undefined;
                          if (firstSeg && fa && fb) {
                            firstSegInput = { id: firstSeg.id, kind: firstSeg.kind, a: [fa.x, fa.y], b: [fb.x, fb.y] };
                          }
                        } else if (dimFirstSegmentRef?.current && dimFirstSegmentRef.current.id !== seg.id) {
                          firstSegInput = dimFirstSegmentRef.current;
                        }
                        if (firstSegInput) {
                          const resolved = resolveTwoSegmentParallelDimension(
                            sketch,
                            firstSegInput,
                            { id: seg.id, kind: seg.kind, a: [va.x, va.y], b: [vb.x, vb.y] },
                          );
                          if (resolved) {
                            e.preventDefault();
                            e.stopPropagation();
                            setInlineDim(null);
                            if (dimFirstSegmentRef) dimFirstSegmentRef.current = null;
                            if (dimFirstPickArmedRef) dimFirstPickArmedRef.current = false;
                            if (resolved.kind === 'cross-shape') {
                              onUpdateSketch(prev => prev && { ...prev, picked: [], editDim: resolved.editDim }, { transient: true });
                            } else {
                              onChangeSelectedShapes?.([resolved.shapeIndex]);
                              onUpdateSketch(prev => {
                                if (!prev) return prev;
                                const activated = activateDraftShapeInPlace(prev, resolved.shapeIndex, resolved.editDim);
                                return activated ?? { ...prev, picked: [], editDim: resolved.editDim };
                              }, { transient: true });
                            }
                            return;
                          }
                        }
                      }
                      const hasActiveFirstPick = Boolean(dimFirstPickArmedRef?.current) || (sketch.picked?.length ?? 0) > 0;
                      if (e.shiftKey || hasActiveFirstPick) {
                        if (dimFirstSegmentRef) dimFirstSegmentRef.current = null;
                        forwardDimTwoEntityClick(e, true);
                        return;
                      }
                      e.stopPropagation();
                      if (seg.kind === 'arc' && Math.abs(seg.bulge ?? 0) > 1e-5) {
                        if (dimFirstSegmentRef) dimFirstSegmentRef.current = null;
                        const arc = arcOf([va.x, va.y], [vb.x, vb.y], seg.bulge ?? 0);
                        const midAng = arc.start + arc.sweep * 0.5;
                        const arcMid: P2 = [
                          arc.center[0] + Math.cos(midAng) * arc.radius,
                          arc.center[1] + Math.sin(midAng) * arc.radius,
                        ];
                        setInlineDim({
                          kind: 'arc-radius',
                          segmentId: seg.id,
                          worldAnchor: arcMid,
                          value: String(Math.round(arc.radius * 100) / 100),
                          error: null,
                        });
                        return;
                      }
                      const len = Math.hypot(vb.x - va.x, vb.y - va.y);
                      if (dimFirstSegmentRef && seg.kind === 'line') {
                        dimFirstSegmentRef.current = { id: seg.id, kind: 'line', a: [va.x, va.y], b: [vb.x, vb.y] };
                      }
                      setInlineDim({
                        kind: 'segment',
                        segmentId: seg.id,
                        worldAnchor: [(va.x + vb.x) * 0.5, (va.y + vb.y) * 0.5],
                        value: String(Math.round(len * 100) / 100),
                        error: null,
                      });
                      return;
                    }
                    // ⌘+Drag = Direct Bend, ⌘+Click (< 4px) = Insert Split Vertex (#113 / 4.4)
                    if ((isPathEditing || activeMode === 'select') && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
                      const clickPt = unproject(e.clientX, e.clientY);
                      if (clickPt) {
                        e.stopPropagation();
                        dragStateRef.current = {
                          kind: 'cmd-segment',
                          segmentId: seg.id,
                          startClient: [e.clientX, e.clientY],
                          startWorld: clickPt,
                          altKey: e.altKey,
                        };
                        beginCapture(e);
                        return;
                      }
                    }
                    if (activeMode === 'bend' || e.metaKey || e.ctrlKey) {
                      e.stopPropagation();
                      dragStateRef.current = { kind: 'bend', segmentId: seg.id, altKey: e.altKey };
                      beginCapture(e);
                    } else if (activeMode === 'select' || isPathEditing) {
                      // Plain click selects segment (or keeps multi-selection if already selected) & starts 3px-deadzoned edge drag in Path Edit Mode (#113, #134, #373)
                      if (isPathEditing) e.stopPropagation();
                      const alreadySelected = networkRef.current.selectedSegmentIds.includes(seg.id);
                      const nextSegIds = e.shiftKey
                        ? toggleSelectionId(networkRef.current.selectedSegmentIds, seg.id, true)
                        : (isPathEditing && alreadySelected && networkRef.current.selectedSegmentIds.length > 1)
                          ? networkRef.current.selectedSegmentIds
                          : [seg.id];
                      const nextNet: CanvasVectorNetwork = {
                        ...networkRef.current,
                        selectedSegmentIds: nextSegIds,
                        selectedVertexIds: e.shiftKey ? networkRef.current.selectedVertexIds : [],
                      };
                      networkRef.current = nextNet;
                      setNetwork(nextNet);
                      if (isPathEditing) {
                        const segIdxList = nextSegIds
                          .map(id => pathEditVisibleSegments.findIndex(item => item.id === id))
                          .filter(idx => idx >= 0);
                        selfCommitRef.current = true;
                        onUpdateSketch(prev => prev && {
                          ...prev,
                          picked: segIdxList.map(i => ({ kind: 'edge' as const, i })),
                        }, { transient: true });
                        if (!e.shiftKey) {
                          const startWorld = unproject(e.clientX, e.clientY);
                          if (startWorld) {
                            dragStateRef.current = {
                              kind: 'segment-move',
                              segmentIds: nextSegIds,
                              baseNetwork: nextNet,
                              startWorld,
                              startClient: [e.clientX, e.clientY],
                              moved: false,
                            };
                            beginCapture(e);
                          }
                        }
                      }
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

          {/* Dimension (D) Interactive Hit Targets for Parametric Slots (Length + Radius) & Circles (Diameter) (#127) */}
          {isDimensionMode && !spacePanActive && shapes.map((sh, shapeIdx) => {
            if (sh.kind === 'slot') {
              const dx = sh.b[0] - sh.a[0];
              const dy = sh.b[1] - sh.a[1];
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const nx = -uy;
              const ny = ux;
              const r = sh.r;
              const p0: P2 = [sh.a[0] - nx * r, sh.a[1] - ny * r];
              const p1: P2 = [sh.b[0] - nx * r, sh.b[1] - ny * r];
              const p2: P2 = [sh.b[0] + nx * r, sh.b[1] + ny * r];
              const p3: P2 = [sh.a[0] + nx * r, sh.a[1] + ny * r];
              const [x0, y0] = project(p0);
              const [x1, y1] = project(p1);
              const [x2, y2] = project(p2);
              const [x3, y3] = project(p3);
              if (![x0, y0, x1, y1, x2, y2, x3, y3].every(Number.isFinite)) return null;
              const sampleEndArc = (center: readonly [number, number], baseAng: number): string => {
                const pts: string[] = [];
                for (let k = 0; k <= 12; k++) {
                  const ang = baseAng + (Math.PI * k) / 12;
                  const [px, py] = project([center[0] + Math.cos(ang) * r, center[1] + Math.sin(ang) * r]);
                  pts.push(`${k === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`);
                }
                return pts.join(' ');
              };
              const baseAngle = Math.atan2(dy, dx);
              const arcBPath = sampleEndArc(sh.b, baseAngle - Math.PI * 0.5);
              const arcAPath = sampleEndArc(sh.a, baseAngle + Math.PI * 0.5);
              const openLenDim = (e: React.PointerEvent, midWorld: P2) => {
                if (e.button !== 0) return;
                if (e.shiftKey || dimFirstPickArmedRef?.current || (sketch.picked?.length ?? 0) > 0) {
                  forwardDimTwoEntityClick(e, true);
                  return;
                }
                e.stopPropagation();
                setInlineDim({
                  kind: 'slot-length',
                  shapeIndex: shapeIdx,
                  worldAnchor: midWorld,
                  value: String(Math.round(len * 100) / 100),
                  error: null,
                });
              };
              const openRadDim = (e: React.PointerEvent, anchorWorld: P2) => {
                if (e.button !== 0) return;
                if (e.shiftKey || dimFirstPickArmedRef?.current || (sketch.picked?.length ?? 0) > 0) {
                  forwardDimTwoEntityClick(e, true);
                  return;
                }
                e.stopPropagation();
                setInlineDim({
                  kind: 'slot-radius',
                  shapeIndex: shapeIdx,
                  worldAnchor: anchorWorld,
                  value: String(Math.round(r * 100) / 100),
                  error: null,
                });
              };
              return (
                <g key={`dim-slot-${shapeIdx}`}>
                  <line
                    x1={x0} y1={y0} x2={x1} y2={y1}
                    stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-length={String(shapeIdx)}
                    onPointerDown={e => openLenDim(e, [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5])}
                  />
                  <line
                    x1={x2} y1={y2} x2={x3} y2={y3}
                    stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-length={String(shapeIdx)}
                    onPointerDown={e => openLenDim(e, [(p2[0] + p3[0]) * 0.5, (p2[1] + p3[1]) * 0.5])}
                  />
                  <path
                    d={arcBPath} fill="none" stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-radius={String(shapeIdx)}
                    onPointerDown={e => openRadDim(e, [sh.b[0] + ux * r, sh.b[1] + uy * r])}
                  />
                  <path
                    d={arcAPath} fill="none" stroke="transparent" strokeWidth={14}
                    className="pointer-events-auto cursor-text"
                    data-dim-slot-radius={String(shapeIdx)}
                    onPointerDown={e => openRadDim(e, [sh.a[0] - ux * r, sh.a[1] - uy * r])}
                  />
                </g>
              );
            }
            if (sh.kind === 'circle') {
              const [cxPx, cyPx] = project([sh.c[0], sh.c[1]]);
              const [exPx, eyPx] = project([sh.c[0] + sh.r, sh.c[1]]);
              const rPx = Math.hypot(exPx - cxPx, eyPx - cyPx);
              if (!Number.isFinite(cxPx) || !Number.isFinite(cyPx) || !Number.isFinite(rPx) || rPx < 2) return null;
              return (
                <circle
                  key={`dim-circle-${shapeIdx}`}
                  cx={cxPx}
                  cy={cyPx}
                  r={rPx}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className="pointer-events-auto cursor-text"
                  data-dim-circle-diameter={String(shapeIdx)}
                  onPointerDown={e => {
                    if (e.button !== 0) return;
                    if (e.shiftKey || dimFirstPickArmedRef?.current || (sketch.picked?.length ?? 0) > 0) {
                      forwardDimTwoEntityClick(e, true);
                      return;
                    }
                    e.stopPropagation();
                    setInlineDim({
                      kind: 'circle-diameter',
                      shapeIndex: shapeIdx,
                      worldAnchor: [sh.c[0] + sh.r * 0.7, sh.c[1] + sh.r * 0.7],
                      value: String(Math.round(sh.r * 2 * 100) / 100),
                      error: null,
                    });
                  }}
                />
              );
            }
            return null;
          })}

          {/* Soft Hover Highlight for Left Sketch Elements List Row Hover (#126) */}
          {hoveredShapeIndex !== null && hoveredShapeIndex >= 0 && hoveredShapeIndex < shapes.length && (() => {
            const hb = computeShapeBounds(shapes[hoveredShapeIndex]);
            if (!hb) return null;
            const p0 = project([hb.minX, hb.maxY]);
            const p1 = project([hb.maxX, hb.maxY]);
            const p2 = project([hb.maxX, hb.minY]);
            const p3 = project([hb.minX, hb.minY]);
            if (![p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]].every(Number.isFinite)) return null;
            return (
              <polygon
                points={`${p0[0].toFixed(1)},${p0[1].toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)} ${p3[0].toFixed(1)},${p3[1].toFixed(1)}`}
                fill="rgba(56, 189, 248, 0.1)"
                stroke="#38bdf8"
                strokeWidth="2"
                strokeDasharray="6 4"
                className="pointer-events-none"
                data-sketch-layer-hover-highlight={String(hoveredShapeIndex)}
              />
            );
          })()}

          {/* Freehand Pencil Tool (⇧P) Live Ink Stroke Preview (#119) */}
          {pencilPreviewPoints && pencilPreviewPoints.length >= 2 && (() => {
            const pathStr = pencilPreviewPoints
              .map((p, idx) => {
                const [sx, sy] = project(p);
                return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
              })
              .join(' ');
            return (
              <path
                d={pathStr}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.92"
                className="pointer-events-none"
                data-pencil-stroke-preview="true"
              />
            );
          })()}

          {/* Live Hover `+` Preview Dot for Effortless Mid-Path Point Insertion on ANY Segment (#118, #151) */}
          {midPathInsertPreview && (() => {
            const [ix, iy] = project(midPathInsertPreview.point);
            if (!Number.isFinite(ix) || !Number.isFinite(iy)) return null;
            const interactiveDot = isPathEditing && !spacePanActive;
            return (
              <g
                className={interactiveDot ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                data-vn-insert-preview="true"
                data-vn-insert-kind={midPathInsertPreview.segmentKind}
                onPointerDown={e => {
                  if (!interactiveDot || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const split = insertMidPathVertexOnSegment(
                    networkRef.current,
                    midPathInsertPreview.segmentId,
                    midPathInsertPreview.t,
                  );
                  if (!split.ok) return;
                  networkRef.current = split.next;
                  setNetwork(split.next);
                  commitNetworkToSketch(split.next);
                  lastVertexTapRef.current = null;
                  lastVertexToggleAtRef.current = performance.now();
                  onNotify?.(t('sketch.pathEdit.insertedVertex'), t('sketch.pathEdit.exactSplit', { kind: midPathInsertPreview.segmentKind }));
                  const insertedVert = split.next.vertices.find(v => v.id === split.insertedVertexId);
                  if (insertedVert) {
                    const startPos: P2 = [insertedVert.x, insertedVert.y];
                    dragStateRef.current = {
                      kind: 'vertex',
                      vertexId: split.insertedVertexId,
                      startClient: [e.clientX, e.clientY],
                      startWorld: unproject(e.clientX, e.clientY) ?? startPos,
                      startPos,
                      moved: false,
                    };
                    beginCapture(e);
                  }
                }}
              >
                <circle cx={ix} cy={iy} r={10} fill="transparent" />
                <circle cx={ix} cy={iy} r={7} fill="#0284c7" stroke="#ffffff" strokeWidth="1.75" />
                <line x1={ix - 3.2} y1={iy} x2={ix + 3.2} y2={iy} stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
                <line x1={ix} y1={iy - 3.2} x2={ix} y2={iy + 3.2} stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
              </g>
            );
          })()}

          {/* Glowing Emerald Open-Endpoint Auto-Weld Snap Ring (#118) */}
          {weldPreview && (() => {
            const [wx, wy] = project(weldPreview.point);
            if (!Number.isFinite(wx) || !Number.isFinite(wy)) return null;
            const weldLabel = t('sketch.vn.weldHint');
            const pillW = Math.max(72, weldLabel.length * 7.2 + 16);
            return (
              <g className="pointer-events-none" data-vn-weld-ring="true">
                <circle cx={wx} cy={wy} r={12} fill="rgba(16, 185, 129, 0.22)" stroke="#34d399" strokeWidth="1.75" />
                <circle cx={wx} cy={wy} r={6.5} fill="none" stroke="#10b981" strokeWidth="2.25" />
                <rect x={wx + 14} y={wy - 22} width={pillW} height={19} rx={5} fill="#059669" />
                <text
                  x={wx + 14 + pillW * 0.5}
                  y={wy - 9}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10.5"
                  fontWeight="600"
                >
                  {weldLabel}
                </text>
              </g>
            );
          })()}

          {/* Live Pen Rubber-Band Preview Line / Curve, Close-Loop Magnet Ring & Segment Length Pill (#117) */}
          {activeMode === 'pen' && penPreview && (() => {
            const [x0, y0] = project(penPreview.from);
            const [x1, y1] = project(penPreview.to);
            let d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            if (penPreview.kind === 'cubic-bezier' && penPreview.cp1 && penPreview.cp2) {
              const [c1x, c1y] = project(penPreview.cp1);
              const [c2x, c2y] = project(penPreview.cp2);
              d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            }
            const segLen = Math.hypot(penPreview.to[0] - penPreview.from[0], penPreview.to[1] - penPreview.from[1]);
            const isCloseLoop =
              penPreview.snap?.kind === 'vertex' &&
              network.vertices.length >= 3 &&
              penPreview.snap.id !== network.activeVertexId;
            const closeLabel = t('sketch.panel.closeLoop');
            const closePillW = Math.max(66, closeLabel.length * 7.2 + 16);
            const lenText = `${Math.round(segLen * 10) / 10} mm`;
            const lenPillW = Math.max(54, lenText.length * 6.8 + 12);
            return (
              <g className="pointer-events-none" data-vn-pen-rubberband={penPreview.kind}>
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeDasharray="5 4"
                  className={isCloseLoop ? 'text-emerald-400' : 'text-sky-400'}
                />
                {isCloseLoop ? (
                  <g data-vn-pen-close-ring="true" data-vn-pen-snap="close-loop">
                    <circle cx={x1} cy={y1} r={11.5} fill="rgba(16, 185, 129, 0.18)" stroke="#34d399" strokeWidth="1.5" />
                    <circle cx={x1} cy={y1} r={6.5} fill="none" stroke="#10b981" strokeWidth="2.25" />
                    <rect x={x1 + 14} y={y1 - 24} width={closePillW} height={19} rx={5} fill="#059669" />
                    <text
                      x={x1 + 14 + closePillW * 0.5}
                      y={y1 - 11}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="10.5"
                      fontWeight="600"
                    >
                      {closeLabel}
                    </text>
                  </g>
                ) : penPreview.snap ? (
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
                ) : null}
                {segLen >= 0.5 && Number.isFinite(x1) && Number.isFinite(y1) && (
                  <g data-vn-pen-length-pill="true">
                    <rect x={x1 + 14} y={y1 + 10} width={lenPillW} height={18} rx={4} fill="rgba(15, 23, 42, 0.88)" stroke="rgba(56, 189, 248, 0.65)" strokeWidth="1" />
                    <text
                      x={x1 + 14 + lenPillW * 0.5}
                      y={y1 + 22.5}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {lenText}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}

          {/* Interactive Cubic Bézier Diamond Tangent Handles — Path Edit / Pen / Bend (#108) */}
          {(isPathEditing || activeMode === 'pen' || activeMode === 'bend') && !isDimensionMode && tangentHandles.map(h => {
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
                  className={spacePanActive || isCuttingTool ? 'pointer-events-none text-sky-400' : 'pointer-events-auto cursor-grab text-sky-400'}
                  onPointerDown={e => {
                    if (spacePanActive || e.button !== 0 || h.end === 'pending-out') return;
                    e.stopPropagation();
                    dragStateRef.current = {
                      kind: 'tangent',
                      segmentId: h.segmentId,
                      end: h.end,
                      startClient: [e.clientX, e.clientY],
                      moved: false,
                    };
                    beginCapture(e);
                  }}
                />
              </g>
            );
          })}

          {/* Dimension (D) Vertex Hit Targets for 2-Entity Point↔Point and Point↔Edge Dimensions (Wave 24 P0.4) */}
          {isDimensionMode && !spacePanActive && pathEditVisibleVertices.map(v => {
            const [vx, vy] = project([v.x, v.y]);
            if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
            return (
              <g
                key={`dim-v-${v.id}`}
                className="pointer-events-auto cursor-crosshair text-sky-300"
                data-vn-dim-vertex={v.id}
                onPointerDown={e => {
                  if (spacePanActive || e.button !== 0) return;
                  forwardDimTwoEntityClick(e, true);
                }}
              >
                <circle cx={vx} cy={vy} r={9} fill="transparent" />
                <circle cx={vx} cy={vy} r={3.5} fill="white" stroke="currentColor" strokeWidth={1.5} />
              </g>
            );
          })}

          {/* Vector Network Vertices — Path Edit Mode (scoped to target shape) / Pen / Bend (Double-click toggles Smooth ↔ Sharp — #101, #108, #111) */}
          {(isPathEditing || activeMode === 'pen' || activeMode === 'bend') && !isDimensionMode && !pathEditCircle && !pathEditSlot && pathEditVisibleVertices.map(v => {
            const [vx, vy] = project([v.x, v.y]);
            const isSelected = network.selectedVertexIds.includes(v.id);
            const isActivePenNode = activeMode === 'pen' && network.activeVertexId === v.id;
            return (
              <g
                key={v.id}
                className={
                  !spacePanActive && isPathEditing
                    ? 'pointer-events-auto cursor-move text-sky-400'
                    : isActivePenNode
                      ? 'pointer-events-none text-emerald-400'
                      : 'pointer-events-none text-sky-300'
                }
                data-vn-vertex={v.id}
                data-vn-vertex-symmetry={v.tangentSymmetry}
                onPointerDown={e => {
                  if (spacePanActive || e.button !== 0 || !isPathEditing) return;
                  e.stopPropagation();
                  // Reliable timestamp + distance double-tap detector (pointer capture suppresses native dblclick — #113 / 4.3)
                  const tap: VertexTapSample = {
                    vertexId: v.id,
                    timeMs: performance.now(),
                    clientX: e.clientX,
                    clientY: e.clientY,
                  };
                  if (!e.shiftKey && isVertexDoubleTap(lastVertexTapRef.current, tap, 350, 6)) {
                    lastVertexTapRef.current = null;
                    lastVertexToggleAtRef.current = tap.timeMs;
                    const toggled = toggleVertexSmoothSharp(networkRef.current, v.id);
                    networkRef.current = toggled.next;
                    setNetwork(toggled.next);
                    commitNetworkToSketch(toggled.next);
                    onNotify?.(
                      toggled.mode === 'smooth' ? 'Vertex set to Smooth Bézier' : 'Vertex set to Sharp Cusp',
                      'Double-click any vertex to toggle Smooth ↔ Sharp',
                    );
                    return;
                  }
                  lastVertexTapRef.current = tap;
                  // Plain click keeps clicked vertex selected & clears segment selection; Shift+Click toggles multi-selection (#373)
                  const nextVertIds = e.shiftKey
                    ? toggleSelectionId(networkRef.current.selectedVertexIds, v.id, true)
                    : [v.id];
                  const nextNet: CanvasVectorNetwork = {
                    ...networkRef.current,
                    selectedVertexIds: nextVertIds,
                    selectedSegmentIds: e.shiftKey ? networkRef.current.selectedSegmentIds : [],
                  };
                  networkRef.current = nextNet;
                  setNetwork(nextNet);
                  if (e.shiftKey) {
                    const ptIdxList = nextVertIds
                      .map(id => pathEditVisibleVertices.findIndex(item => item.id === id))
                      .filter(idx => idx >= 0);
                    selfCommitRef.current = true;
                    onUpdateSketch(prev => prev && {
                      ...prev,
                      picked: ptIdxList.map(i => ({ kind: 'point' as const, i })),
                    }, { transient: true });
                    return;
                  }
                  const startWorld = unproject(e.clientX, e.clientY) ?? ([v.x, v.y] as P2);
                  dragStateRef.current = {
                    kind: 'vertex',
                    vertexId: v.id,
                    startClient: [e.clientX, e.clientY],
                    startWorld,
                    startPos: [v.x, v.y],
                    pointerType: e.pointerType,
                    moved: false,
                  };
                  beginCapture(e);
                }}
                onDoubleClick={e => {
                  if (spacePanActive || !isPathEditing) return;
                  e.stopPropagation();
                  if (performance.now() - lastVertexToggleAtRef.current < 400) return;
                  lastVertexToggleAtRef.current = performance.now();
                  const toggled = toggleVertexSmoothSharp(networkRef.current, v.id);
                  networkRef.current = toggled.next;
                  setNetwork(toggled.next);
                  commitNetworkToSketch(toggled.next);
                  onNotify?.(
                    toggled.mode === 'smooth' ? 'Vertex set to Smooth Bézier' : 'Vertex set to Sharp Cusp',
                    'Double-click any vertex to toggle Smooth ↔ Sharp',
                  );
                }}
              >
                {/* Generous 28px transparent touch hit halo preserving crisp 4.25–5.25px visual vertex dot (#203) */}
                {isPathEditing && !spacePanActive && (
                  <circle cx={vx} cy={vy} r={14} fill="transparent" />
                )}
                <circle
                  cx={vx}
                  cy={vy}
                  r={isActivePenNode || isSelected ? 5.25 : 4.25}
                  fill={isPathEditing ? '#ffffff' : 'currentColor'}
                  stroke={isPathEditing ? '#3b82f6' : 'white'}
                  strokeWidth="1.65"
                />
              </g>
            );
          })}

          {/* Circle Path Edit Mode: 4 Cardinal Quadrant Vertices + Center Handle (promotes to 4-arc Vector Network on deform — #108) */}
    </>
  );
}
