import type { P2, SketchShape } from '@barocss/cad-model/sketch';
import type { CanvasVectorNetwork, CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { formatSelectionDimensionLabel, type Bounds2D, type TransformHandleId } from '../sketch/sketch2dTransform';
import { computeRectObjectCornerHandles, isSharpFourCornerRect } from '../sketch/sketchUxV2';
import type { TouchLoupeState } from '../sketch/sketchErgonomics';
import type { SketchDiagnosticRepairAction, SketchDiagnosticsReport } from '../sketch/sketchDiagnostics';
import { TOPOLOGY_ERGONOMICS_CONSTANTS } from '../sketch/sketchNodeTopology';
import { computeHvBadgeScreenPosition, resolveVerifiedHvBadgeKind } from '../sketch/hvBadgeGeometry';
import { TRANSFORM_HANDLE_CURSOR, segmentToProjectedPath, type DragState } from './CanvasVectorNetworkOverlay';
export interface CanvasVnTransformAndDiagnosticsSvgProps {
  activeMode: CanvasVectorTool | null;
  spacePanActive: boolean;
  diagnostics: SketchDiagnosticsReport | null;
  focusedDiagnosticId: string | null;
  onApplyDiagnosticRepair: ((repair: SketchDiagnosticRepairAction) => void) | undefined;
  onNotify: ((title: string, hint?: string) => void) | undefined;
  width: number;
  project: (pt: P2) => readonly [number, number];
  unproject: (clientX: number, clientY: number) => P2 | null;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  network: CanvasVectorNetwork;
  hoverWorld: P2 | null;
  isDragging: boolean;
  activeRotationDeg: number | null;
  setActiveRotationDeg: import("react").Dispatch<import("react").SetStateAction<number | null>>;
  touchLoupe: TouchLoupeState | null;
  setActiveGapReadout: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  dragStateRef: import("react").RefObject<DragState | null>;
  shapes: readonly SketchShape[];
  validSelectedIndices: number[];
  selectionBounds: Bounds2D | null;
  isSelectDirect: boolean;
  isScaleMode: boolean;
  isPathEditing: boolean;
  applyShapesUpdate: (nextShapes: readonly SketchShape[], opts?: { readonly transient?: boolean; readonly activeIndex?: number; }) => void;
  beginCapture: (event: React.PointerEvent<Element>) => void;
  topologySummary: import("../sketch/sketchNodeTopology").TopologyClassificationSummary;
  smartGapGroup: import("../sketch/sketchVectorWaveB").SmartGapGroup | null;
  liveCursorHudText: string | null;
  liveCursorScreen: readonly [number, number] | null;
  cursorInferenceSummary: import("../sketch/sketchNodeTopology").CursorInferenceGlyphSummary;
}
export function CanvasVnTransformAndDiagnosticsSvg(props: CanvasVnTransformAndDiagnosticsSvgProps) {
  const { activeMode, spacePanActive, diagnostics, focusedDiagnosticId, onApplyDiagnosticRepair, onNotify, width, project, unproject, t, network, hoverWorld, isDragging, activeRotationDeg, setActiveRotationDeg, touchLoupe, setActiveGapReadout, dragStateRef, shapes, validSelectedIndices, selectionBounds, isSelectDirect, isScaleMode, isPathEditing, applyShapesUpdate, beginCapture, topologySummary, smartGapGroup, liveCursorHudText, liveCursorScreen, cursorInferenceSummary } = props;
  return (
    <>
          {isSelectDirect && !isPathEditing && selectionBounds && validSelectedIndices.length > 0 && (() => {
            const b = selectionBounds;
            const nw = project([b.minX, b.maxY]);
            const n = project([b.cx, b.maxY]);
            const ne = project([b.maxX, b.maxY]);
            const e = project([b.maxX, b.cy]);
            const se = project([b.maxX, b.minY]);
            const s = project([b.cx, b.minY]);
            const sw = project([b.minX, b.minY]);
            const w = project([b.minX, b.cy]);
            const allPts = [nw, n, ne, e, se, s, sw, w];
            if (!allPts.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;

            // Outward unit normal pointing away from the bottom toward the top edge for the rotate lollipop
            const upDx = n[0] - s[0];
            const upDy = n[1] - s[1];
            const upLen = Math.hypot(upDx, upDy);
            const ux = upLen > 1e-4 ? upDx / upLen : 0;
            const uy = upLen > 1e-4 ? upDy / upLen : -1;
            const rotKnobX = n[0] + ux * 20;
            const rotKnobY = n[1] + uy * 20;
            const badgeX = s[0] - ux * 18;
            const badgeY = s[1] - uy * 18;
            const dimLabel = formatSelectionDimensionLabel(shapes, validSelectedIndices, b, activeRotationDeg);
            const badgeW = Math.max(66, dimLabel.length * 6.8 + 14);

            const handles: readonly { readonly id: TransformHandleId; readonly pt: readonly [number, number] }[] = [
              { id: 'nw', pt: nw },
              { id: 'n', pt: n },
              { id: 'ne', pt: ne },
              { id: 'e', pt: e },
              { id: 'se', pt: se },
              { id: 's', pt: s },
              { id: 'sw', pt: sw },
              { id: 'w', pt: w },
            ];

            return (
              <g data-transform-box="true" data-selected-count={String(validSelectedIndices.length)}>
                <polygon
                  points={`${nw[0].toFixed(1)},${nw[1].toFixed(1)} ${ne[0].toFixed(1)},${ne[1].toFixed(1)} ${se[0].toFixed(1)},${se[1].toFixed(1)} ${sw[0].toFixed(1)},${sw[1].toFixed(1)}`}
                  fill={isScaleMode ? 'rgba(139, 92, 246, 0.08)' : 'rgba(59, 130, 246, 0.06)'}
                  stroke={isScaleMode ? '#8b5cf6' : '#3b82f6'}
                  strokeWidth="1.5"
                  strokeDasharray={isScaleMode ? '5 3' : undefined}
                  className="pointer-events-none"
                />
                {/* Rotation Stem + Lollipop Handle */}
                <line
                  x1={n[0]}
                  y1={n[1]}
                  x2={rotKnobX}
                  y2={rotKnobY}
                  stroke="#3b82f6"
                  strokeWidth="1.35"
                  className="pointer-events-none"
                />
                <circle
                  cx={rotKnobX}
                  cy={rotKnobY}
                  r="5.2"
                  fill="#ffffff"
                  stroke="#3b82f6"
                  strokeWidth="1.75"
                  className="pointer-events-auto cursor-grab"
                  data-rotate-handle="true"
                  onPointerDown={ev => {
                    if (ev.button !== 0 || spacePanActive) return;
                    ev.stopPropagation();
                    const p = unproject(ev.clientX, ev.clientY);
                    if (!p) return;
                    const center: P2 = [b.cx, b.cy];
                    const startAngleDeg = (Math.atan2(p[1] - center[1], p[0] - center[0]) * 180) / Math.PI;
                    dragStateRef.current = {
                      kind: 'shape-rotate',
                      center,
                      startAngleDeg,
                      currentDeltaDeg: 0,
                      baseShapes: shapes,
                      indices: validSelectedIndices,
                    };
                    setActiveRotationDeg(0);
                    beginCapture(ev);
                  }}
                />
                {/* 8 Corner + Edge Square Scale Handles */}
                {handles.map(h => (
                  <rect
                    key={h.id}
                    x={h.pt[0] - 4}
                    y={h.pt[1] - 4}
                    width={8}
                    height={8}
                    rx={1.2}
                    fill="#ffffff"
                    stroke="#3b82f6"
                    strokeWidth="1.5"
                    className={`pointer-events-auto ${TRANSFORM_HANDLE_CURSOR[h.id]}`}
                    data-transform-handle={h.id}
                    onPointerDown={ev => {
                      if (ev.button !== 0 || spacePanActive) return;
                      ev.stopPropagation();
                      dragStateRef.current = {
                        kind: 'shape-scale',
                        handle: h.id,
                        baseBox: b,
                        baseShapes: shapes,
                        indices: validSelectedIndices,
                        lastScaleX: 1,
                        lastScaleY: 1,
                      };
                      beginCapture(ev);
                    }}
                  />
                ))}
                {/* Object-Mode Inner 4-Corner Radius Handles for Single Selected Rectangle / 4-Corner Rect Polygon (#117) */}
                {!isDragging && !spacePanActive && validSelectedIndices.length === 1 && (() => {
                  const selIdx = validSelectedIndices[0];
                  const selShape = shapes[selIdx];
                  if (!isSharpFourCornerRect(selShape)) return null;
                  const pxW = Math.hypot(ne[0] - nw[0], ne[1] - nw[1]);
                  const pxH = Math.hypot(sw[0] - nw[0], sw[1] - nw[1]);
                  if (pxW < 42 || pxH < 42) return null;
                  const rectHandles = computeRectObjectCornerHandles(selShape);
                  return rectHandles.map(ch => {
                    const cScreen = project(ch.cornerPoint);
                    const centerScreen = project([b.cx, b.cy]);
                    const dx = centerScreen[0] - cScreen[0];
                    const dy = centerScreen[1] - cScreen[1];
                    const dist = Math.hypot(dx, dy) || 1;
                    const offsetPx = Math.max(12, Math.min(20, Math.min(pxW, pxH) * 0.2));
                    const hx = cScreen[0] + (dx / dist) * offsetPx;
                    const hy = cScreen[1] + (dy / dist) * offsetPx;
                    if (!Number.isFinite(hx) || !Number.isFinite(hy)) return null;
                    return (
                      <circle
                        key={`rect-corner-${ch.cornerIndex}`}
                        cx={hx}
                        cy={hy}
                        r="4.25"
                        fill="#ffffff"
                        stroke="#06b6d4"
                        strokeWidth="1.75"
                        className="pointer-events-auto cursor-nwse-resize"
                        data-rect-corner-handle={String(ch.cornerIndex)}
                        onPointerDown={ev => {
                          if (ev.button !== 0 || spacePanActive) return;
                          ev.stopPropagation();
                          dragStateRef.current = {
                            kind: 'rect-corner',
                            shapeIndex: selIdx,
                            cornerIndex: ch.cornerIndex,
                            cornerPoint: ch.cornerPoint,
                            inwardBisector: ch.inwardBisector,
                            maxRadius: ch.maxRadius,
                            baseRect: selShape,
                            baseShapes: shapes,
                          };
                          beginCapture(ev);
                        }}
                      >
                        <title>{t('sketch.corner.rectHandleHint')}</title>
                      </circle>
                    );
                  });
                })()}
                {/* Interactive On-Canvas Pink Smart Gap Drag Handles (#119) */}
                {smartGapGroup && !spacePanActive && smartGapGroup.handles.map(gh => {
                  const [fx, fy] = project(gh.from);
                  const [tx, ty] = project(gh.to);
                  const [cxPx, cyPx] = project(gh.center);
                  if (![fx, fy, tx, ty, cxPx, cyPx].every(Number.isFinite)) return null;
                  const isHoriz = gh.axis === 'horizontal';
                  const barHalf = 11;
                  const labelText = `${gh.gapMm} mm`;
                  const pillW = Math.max(40, labelText.length * 6.2 + 10);
                  return (
                    <g key={`smart-gap-${gh.axis}-${gh.index}`}>
                      <line
                        x1={fx}
                        y1={fy}
                        x2={tx}
                        y2={ty}
                        stroke="#ec4899"
                        strokeWidth="1.25"
                        strokeDasharray="3 2"
                        strokeOpacity="0.8"
                        className="pointer-events-none"
                      />
                      <line
                        x1={isHoriz ? cxPx : cxPx - barHalf}
                        y1={isHoriz ? cyPx - barHalf : cyPx}
                        x2={isHoriz ? cxPx : cxPx + barHalf}
                        y2={isHoriz ? cyPx + barHalf : cyPx}
                        stroke="#ec4899"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        className={`pointer-events-auto ${isHoriz ? 'cursor-ew-resize' : 'cursor-ns-resize'}`}
                        data-smart-gap-handle="true"
                        data-smart-gap-axis={gh.axis}
                        onPointerDown={ev => {
                          if (ev.button !== 0 || spacePanActive) return;
                          ev.stopPropagation();
                          const startWorld = unproject(ev.clientX, ev.clientY);
                          if (!startWorld) return;
                          dragStateRef.current = {
                            kind: 'smart-gap',
                            axis: smartGapGroup.axis,
                            handleIndex: gh.index,
                            startGapMm: smartGapGroup.uniformGapMm,
                            startPt: startWorld,
                            orderedShapeIndices: smartGapGroup.orderedShapeIndices,
                            baseShapes: shapes,
                            currentGapMm: smartGapGroup.uniformGapMm,
                          };
                          setActiveGapReadout(`${smartGapGroup.uniformGapMm.toFixed(1)} mm`);
                          beginCapture(ev);
                        }}
                      />
                      <g className="pointer-events-none" data-smart-gap-badge="true">
                        <rect
                          x={cxPx - pillW * 0.5}
                          y={isHoriz ? cyPx - barHalf - 20 : cyPx - 8}
                          width={pillW}
                          height={16}
                          rx={4}
                          fill="#db2777"
                        />
                        <text
                          x={cxPx}
                          y={isHoriz ? cyPx - barHalf - 9 : cyPx + 3}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="9.5"
                          fontWeight="600"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {labelText}
                        </text>
                      </g>
                    </g>
                  );
                })}
                {/* Live Cobalt W × H / Ø / ∠ Badge */}
                <g className="pointer-events-none" data-sketch-dim-badge="true">
                  <rect
                    x={badgeX - badgeW * 0.5}
                    y={badgeY - 9}
                    width={badgeW}
                    height={18}
                    rx={4}
                    fill="#2563eb"
                  />
                  <text
                    x={badgeX}
                    y={badgeY + 3}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {dimLabel}
                  </text>
                </g>
              </g>
            );
          })()}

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
          {/* Open-line H / V geometric constraint badges (#537 / #684): verify geometry & offset from length labels */}
          {!isPathEditing && shapes.map((sh, shapeIdx) => {
            if (sh.kind !== 'polygon' || sh.closed || sh.points.length !== 2) return null;
            const declared = sh.hv?.h?.includes(0) ? 'H' : sh.hv?.v?.includes(0) ? 'V' : null;
            if (!declared) return null;
            const glyph = resolveVerifiedHvBadgeKind(sh.points[0]!, sh.points[1]!, declared);
            if (!glyph) return null;
            const isH = glyph === 'H';
            const p0 = project(sh.points[0]!);
            const p1 = project(sh.points[1]!);
            if (!p0.every(Number.isFinite) || !p1.every(Number.isFinite)) return null;
            const [badgeX, badgeY] = computeHvBadgeScreenPosition(p0, p1, glyph);
            return (
              <g
                key={`hv-badge-${shapeIdx}`}
                className="pointer-events-auto cursor-pointer"
                data-sketch-hv-badge={isH ? 'h' : 'v'}
                onPointerDown={e => {
                  e.stopPropagation();
                  const nextShapes = shapes.map((item, idx) =>
                    idx === shapeIdx && item.kind === 'polygon'
                      ? { ...item, hv: { h: [], v: [] } }
                      : item,
                  );
                  applyShapesUpdate(nextShapes);
                  onNotify?.(t('sketch.constraint.removedTitle', { name: glyph }));
                }}
              >
                <title>{t('sketch.constraint.removeBadgeTip', { name: glyph })}</title>
                <rect x={badgeX - 9} y={badgeY - 9} width={18} height={18} rx={4} fill="#1d4ed8" stroke="#93c5fd" strokeWidth="1" />
                <text x={badgeX} y={badgeY + 3.5} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">{glyph}</text>
              </g>
            );
          })}
          {/* Always-Visible Node Topology Markers (#97):
              - Branch / T-Junction (degree >= 3): crisp diamond ◆ using dark-mode-safe blue (#7db4ff / #2563eb)
              - Closed shared vertices (degree 2): subtle crisp filled circle on hover/active sketch */}
          {!isPathEditing && !isDragging && topologySummary.nodes.length > 0 && (
            <g className="pointer-events-none" data-sketch-topology-markers="true">
              {topologySummary.nodes.map(node => {
                const [nx, ny] = project([node.x, node.y]);
                if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
                if (node.role === 'branch') {
                  const s = TOPOLOGY_ERGONOMICS_CONSTANTS.branchDiamondHalfSizePx;
                  const pts = `${nx.toFixed(1)},${(ny - s).toFixed(1)} ${(nx + s).toFixed(1)},${ny.toFixed(1)} ${nx.toFixed(1)},${(ny + s).toFixed(1)} ${(nx - s).toFixed(1)},${ny.toFixed(1)}`;
                  return (
                    <polygon
                      key={`topo-branch-${node.vertexId}`}
                      points={pts}
                      fill="#2563eb"
                      stroke="#7db4ff"
                      strokeWidth="1.75"
                      data-topology-node="branch"
                      data-topology-degree={String(node.degree)}
                    />
                  );
                }
                if (node.role === 'shared' && (activeMode === 'pen' || Boolean(hoverWorld))) {
                  return (
                    <circle
                      key={`topo-shared-${node.vertexId}`}
                      cx={nx}
                      cy={ny}
                      r={TOPOLOGY_ERGONOMICS_CONSTANTS.sharedDotRadiusPx}
                      fill="#e2e8f0"
                      stroke="#3b82f6"
                      strokeWidth="1.25"
                      fillOpacity="0.88"
                      data-topology-node="shared"
                      data-topology-degree="2"
                    />
                  );
                }
                return null;
              })}
            </g>
          )}

          {/* Near-Cursor Crisp Inference Glyphs (H, V, Mid, Center, On-Edge, Intersection, Perp, Tangent, Split & Connect — #97) */}
          {cursorInferenceSummary.glyphs.length > 0 && liveCursorScreen && liveCursorScreen.every(Number.isFinite) && (
            <g className="pointer-events-none" data-cursor-inference-glyphs="true">
              {cursorInferenceSummary.glyphs.map((glyph, idx) => {
                const label = t(glyph.labelKey as Parameters<typeof t>[0]);
                const text = glyph.symbol === label ? glyph.symbol : `${glyph.symbol} ${label}`;
                const pillW = Math.max(36, text.length * 7.2 + 16);
                const gx = Math.min(width - pillW - 10, liveCursorScreen[0] + 16);
                const gy = Math.max(54, liveCursorScreen[1] + 14 + idx * 26);
                return (
                  <g key={`glyph-${glyph.kind}`} data-cursor-glyph={glyph.kind}>
                    <rect
                      x={gx}
                      y={gy}
                      width={pillW}
                      height={22}
                      rx={5}
                      fill="rgba(15, 23, 42, 0.94)"
                      stroke={glyph.color}
                      strokeWidth="1.25"
                    />
                    <text
                      x={gx + pillW * 0.5}
                      y={gy + 15}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="12"
                      fontWeight="600"
                      fontFamily="system-ui, -apple-system, sans-serif"
                    >
                      {text}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Explainable 2D Sketch Diagnostic Canvas Markers (#99):
              - Micro-gaps / Open endpoints: orange rings + dashed micro-gap guide + clickable distance pill
              - Self-intersections: red/amber × crossing markers (clickable 1-click split)
              - Duplicate overlapping segments: purple/violet highlight stroke (clickable 1-click remove) */}
          {diagnostics && diagnostics.issues.length > 0 && (
            <g data-sketch-diagnostic-markers="true">
              {diagnostics.issues.map(issue => {
                const isFocused = focusedDiagnosticId === issue.id;
                const [sx, sy] = project(issue.point);
                if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;

                if (issue.kind === 'micro-gap' && issue.pointB) {
                  const [bx, by] = project(issue.pointB);
                  if (!Number.isFinite(bx) || !Number.isFinite(by)) return null;
                  const mx = (sx + bx) * 0.5;
                  const my = (sy + by) * 0.5;
                  const gapLabel = `${(issue.distanceMm ?? 0).toFixed(2)} mm`;
                  const pillW = Math.max(54, gapLabel.length * 6.5 + 14);
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="micro-gap"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      {isFocused && (
                        <circle cx={mx} cy={my} r={22} fill="rgba(249, 115, 22, 0.16)" stroke="#fb923c" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      <line x1={sx} y1={sy} x2={bx} y2={by} stroke="#f97316" strokeWidth="2" strokeDasharray="4 3" />
                      <circle cx={sx} cy={sy} r={6.5} fill="rgba(249, 115, 22, 0.22)" stroke="#f97316" strokeWidth="2.2" />
                      <circle cx={bx} cy={by} r={6.5} fill="rgba(249, 115, 22, 0.22)" stroke="#f97316" strokeWidth="2.2" />
                      <rect x={mx - pillW * 0.5} y={my - 26} width={pillW} height={18} rx={5} fill="#c2410c" stroke="#fdba74" strokeWidth="1" />
                      <text
                        x={mx}
                        y={my - 13.5}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {gapLabel}
                      </text>
                    </g>
                  );
                }

                if (issue.kind === 'open-endpoint') {
                  const isBranchPt = (pt: P2) =>
                    topologySummary.nodes.some(
                      n => n.role === 'branch' && Math.hypot(n.x - pt[0], n.y - pt[1]) <= 0.15,
                    );
                  const drawA = !isBranchPt(issue.point);
                  const drawB = Boolean(issue.pointB && !isBranchPt(issue.pointB));
                  if (!drawA && !drawB) return null;
                  const ptB = drawB && issue.pointB ? project(issue.pointB) : null;
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="open-endpoint"
                      data-sketch-diag-id={issue.id}
                      className="pointer-events-none"
                    >
                      {isFocused && drawA && (
                        <circle cx={sx} cy={sy} r={18} fill="rgba(249, 115, 22, 0.16)" stroke="#fb923c" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      {drawA && (
                        <circle cx={sx} cy={sy} r={6.5} fill="rgba(249, 115, 22, 0.2)" stroke="#f97316" strokeWidth="2.2" />
                      )}
                      {ptB && Number.isFinite(ptB[0]) && Number.isFinite(ptB[1]) && (
                        <circle cx={ptB[0]} cy={ptB[1]} r={6.5} fill="rgba(249, 115, 22, 0.2)" stroke="#f97316" strokeWidth="2.2" />
                      )}
                    </g>
                  );
                }

                if (issue.kind === 'self-intersection') {
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="self-intersection"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      {isFocused && (
                        <circle cx={sx} cy={sy} r={20} fill="rgba(239, 68, 68, 0.18)" stroke="#f87171" strokeWidth="2" strokeDasharray="4 3" />
                      )}
                      <circle cx={sx} cy={sy} r={10} fill="rgba(239, 68, 68, 0.22)" stroke="#f59e0b" strokeWidth="1.75" />
                      <line x1={sx - 5} y1={sy - 5} x2={sx + 5} y2={sy + 5} stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />
                      <line x1={sx + 5} y1={sy - 5} x2={sx - 5} y2={sy + 5} stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />
                    </g>
                  );
                }

                if (issue.kind === 'duplicate-segment' && issue.pointB) {
                  const [bx, by] = project(issue.pointB);
                  if (!Number.isFinite(bx) || !Number.isFinite(by)) return null;
                  return (
                    <g
                      key={issue.id}
                      data-sketch-diag-marker="duplicate-segment"
                      data-sketch-diag-id={issue.id}
                      className={onApplyDiagnosticRepair && issue.primaryRepair ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}
                      onPointerDown={e => {
                        if (!onApplyDiagnosticRepair || !issue.primaryRepair || e.button !== 0) return;
                        e.stopPropagation();
                        onApplyDiagnosticRepair(issue.primaryRepair);
                      }}
                    >
                      <line
                        x1={sx}
                        y1={sy}
                        x2={bx}
                        y2={by}
                        stroke="#a855f7"
                        strokeWidth={isFocused ? '6' : '4.5'}
                        strokeDasharray="7 4"
                        strokeLinecap="round"
                        strokeOpacity="0.88"
                      />
                    </g>
                  );
                }

                return null;
              })}
            </g>
          )}

          {/* Offset Touch / Pen Magnifier Loupe during vertex drags (#203) */}
          {touchLoupe?.visible && (() => {
            const { cx, cy, radius, worldPt, coordLabel, snapped } = touchLoupe;
            const [targetSx, targetSy] = project(worldPt);
            const zoom = 2;
            const pillW = Math.max(108, coordLabel.length * 6.4 + 16);
            return (
              <g className="pointer-events-none" data-touch-loupe="true" aria-label={t('sketch.ergo.loupeLabel')}>
                <defs>
                  <clipPath id="vn-touch-loupe-clip">
                    <circle cx={cx} cy={cy} r={radius - 2} />
                  </clipPath>
                </defs>
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="rgba(15, 23, 42, 0.92)"
                  stroke={snapped ? '#34d399' : '#60a5fa'}
                  strokeWidth="2.25"
                />
                <g clipPath="url(#vn-touch-loupe-clip)">
                  <g transform={`translate(${cx - targetSx * zoom}, ${cy - targetSy * zoom}) scale(${zoom})`}>
                    {network.segments.map(seg => {
                      const d = segmentToProjectedPath(network, seg, project);
                      if (!d) return null;
                      return (
                        <path
                          key={`loupe-${seg.id}`}
                          d={d}
                          fill="none"
                          stroke="#7db4ff"
                          strokeWidth="1.25"
                        />
                      );
                    })}
                  </g>
                  <line x1={cx - 12} y1={cy} x2={cx + 12} y2={cy} stroke="#94a3b8" strokeWidth="1" strokeDasharray="2 2" />
                  <line x1={cx} y1={cy - 12} x2={cx} y2={cy + 12} stroke="#94a3b8" strokeWidth="1" strokeDasharray="2 2" />
                  <circle cx={cx} cy={cy} r={4} fill={snapped ? '#34d399' : '#ffffff'} stroke="#2563eb" strokeWidth="1.75" />
                </g>
                <rect
                  x={cx - pillW * 0.5}
                  y={cy + radius + 4}
                  width={pillW}
                  height={20}
                  rx={5}
                  fill="rgba(15, 23, 42, 0.94)"
                  stroke="rgba(125, 180, 255, 0.5)"
                  strokeWidth="1"
                />
                <text
                  x={cx}
                  y={cy + radius + 17.5}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {coordLabel}
                </text>
              </g>
            );
          })()}
    </>
  );
}
