import { sampleOutline, type P2, type SketchShape } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool, PenSmartGuide, SymmetryAxis } from '../sketch/canvasVectorNetwork';
import type { ModelSnapTarget2D, SmartAlignmentGuide } from '../sketch/sketch2dTransform';
import { ringToProjectedPoints } from './CanvasVectorNetworkOverlay';
export interface CanvasVnDefsAndRegionsSvgProps {
  activeMode: CanvasVectorTool | null;
  symmetryAxis: SymmetryAxis;
  spacePanActive: boolean;
  regionShadeEnabled: boolean;
  project: (pt: P2) => readonly [number, number];
  regionShadeEval: import("../sketch/sketchRegionShade").SketchRegionShadeEvaluation;
  smartGuidesResult: { snappedPoint: P2 | null; guides: readonly PenSmartGuide[]; modelGuides: readonly SmartAlignmentGuide[]; lockedPoints: readonly ModelSnapTarget2D[]; };
  modifyHoverPreview: { kind: "offset" | "mirror" | "pattern" | "project-3d" | "blend" | "scale"; shapes: readonly SketchShape[]; axisLine: readonly [P2, P2] | null; } | null;
  filletCorners: readonly import("../sketch/sketchCornerFillet").FilletCornerTarget[];
  filletHoverPreview: import("../sketch/sketchCornerFillet").InteractiveCornerFilletResult | null;
}
export function CanvasVnDefsAndRegionsSvg(props: CanvasVnDefsAndRegionsSvgProps) {
  const { activeMode, symmetryAxis, spacePanActive, regionShadeEnabled, project, regionShadeEval, smartGuidesResult, modifyHoverPreview, filletCorners, filletHoverPreview } = props;
  return (
    <>
          <defs>
            <pattern id="vn-hatch-active" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.5" />
            </pattern>
            <pattern id="vn-hatch-hover" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.75" />
            </pattern>
            <pattern id="vn-region-hole-hatch" width="9" height="9" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="9" stroke="#94a3b8" strokeOpacity="0.42" strokeWidth="1.4" />
            </pattern>
            <pattern id="vn-region-degenerate-hatch" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#ef4444" strokeOpacity="0.55" strokeWidth="1.6" />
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

          {/* Smart Alignment & Tangent Inference Guides (#95) */}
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

          {/* Always-On Translucent Closed Region Shading + Nested Hole Hatch + Hover Area/Perimeter (#98) */}
          {regionShadeEnabled && activeMode !== 'paint-bucket' && regionShadeEval.regions.length > 0 && (
            <g className="pointer-events-none" data-sketch-region-shade-layer="true">
              {regionShadeEval.regions.map(region => {
                const isSolid = region.effectiveState === 'solid';
                const fillValue = region.degenerate
                  ? 'url(#vn-region-degenerate-hatch)'
                  : isSolid
                    ? (region.isHovered ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.13)')
                    : 'url(#vn-region-hole-hatch)';
                const strokeColor = region.degenerate
                  ? '#ef4444'
                  : isSolid
                    ? (region.isHovered ? '#7db4ff' : 'rgba(125, 180, 255, 0.45)')
                    : (region.isHovered ? '#94a3b8' : 'rgba(148, 163, 184, 0.42)');
                return (
                  <polygon
                    key={`shade-${region.id}`}
                    points={ringToProjectedPoints(region.ring, project)}
                    fill={fillValue}
                    stroke={strokeColor}
                    strokeWidth={region.isHovered ? 1.75 : 1}
                    strokeDasharray={!isSolid ? '5 4' : undefined}
                    data-shaded-region={region.id}
                    data-shaded-region-state={region.effectiveState}
                    data-shaded-region-nested-hole={region.isNestedHole ? 'true' : 'false'}
                    data-shaded-region-degenerate={region.degenerate ? 'true' : 'false'}
                  />
                );
              })}
            </g>
          )}

          {/* Interactive 2D Offset / Mirror / Scale (`O` / `M` / `K`) live dashed preview (#419, #1817) */}
          {modifyHoverPreview && (
            <g
              data-sketch-modify-preview={modifyHoverPreview.kind}
              data-sketch-scale-preview={modifyHoverPreview.kind === 'scale' ? 'true' : undefined}
              pointerEvents="none"
            >
              {modifyHoverPreview.axisLine && (() => {
                const a = project(modifyHoverPreview.axisLine[0]);
                const b = project(modifyHoverPreview.axisLine[1]);
                return (
                  <line
                    x1={a[0]}
                    y1={a[1]}
                    x2={b[0]}
                    y2={b[1]}
                    stroke="#f59e0b"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                );
              })()}
              {modifyHoverPreview.shapes.map((sh, idx) => {
                if (sh.kind === 'rectangle') {
                  const minX = Math.min(sh.a[0], sh.b[0]);
                  const maxX = Math.max(sh.a[0], sh.b[0]);
                  const minY = Math.min(sh.a[1], sh.b[1]);
                  const maxY = Math.max(sh.a[1], sh.b[1]);
                  const corners = [
                    project([minX, minY]),
                    project([maxX, minY]),
                    project([maxX, maxY]),
                    project([minX, maxY]),
                  ];
                  return (
                    <polygon
                      key={`mp-rect-${idx}`}
                      points={corners.map(c => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ')}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                if (sh.kind === 'circle' && typeof sh.r === 'number') {
                  const sc = project(sh.c);
                  const sr = project([sh.c[0] + sh.r, sh.c[1]]);
                  const rPx = Math.hypot(sr[0] - sc[0], sr[1] - sc[1]);
                  return (
                    <circle
                      key={`mp-circ-${idx}`}
                      cx={sc[0]}
                      cy={sc[1]}
                      r={Math.max(1, rPx)}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                if (sh.kind === 'polygon' && sh.points.length >= 2) {
                  const hasCurved = Boolean(
                    sh.bulges?.some(b => Math.abs(b) > 1e-6) || sh.beziers?.some(Boolean),
                  );
                  const worldPts: readonly P2[] = hasCurved
                    ? sampleOutline(sh.points, sh.bulges, Boolean(sh.closed), sh.beziers).map(
                        p => [p[0], p[1]] as P2,
                      )
                    : sh.points;
                  const pts = worldPts.map(p => {
                    const sp = project(p);
                    return `${sp[0].toFixed(1)},${sp[1].toFixed(1)}`;
                  }).join(' ');
                  return sh.closed ? (
                    <polygon
                      key={`mp-poly-${idx}`}
                      points={pts}
                      fill="rgba(59, 130, 246, 0.12)"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  ) : (
                    <polyline
                      key={`mp-poly-${idx}`}
                      points={pts}
                      fill="none"
                      stroke="#7db4ff"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                  );
                }
                return null;
              })}
            </g>
          )}

          {/* Interactive 2D Corner Fillet (`F`) — corner targets & exact analytic tangent-arc preview (UX Overhaul #3) */}
          {activeMode === 'fillet' && (
            <g data-sketch-fillet-layer="true" pointerEvents="none">
              {(() => {
                const seenKeys = new Set<string>();
                return filletCorners.map(corner => {
                  const cornerKey =
                    corner.existingArcEdgeIndex !== undefined
                      ? `fc-arc-${corner.shapeIndex}-${corner.existingArcEdgeIndex}`
                      : `fc-v-${corner.shapeIndex}-${corner.vertexIndex}`;
                  if (seenKeys.has(cornerKey)) return null;
                  seenKeys.add(cornerKey);
                  const sp = project(corner.point);
                  const isTarget =
                    filletHoverPreview !== null
                    && filletHoverPreview.target.shapeIndex === corner.shapeIndex
                    && filletHoverPreview.target.vertexIndex === corner.vertexIndex
                    && filletHoverPreview.target.existingArcEdgeIndex === corner.existingArcEdgeIndex;
                  return (
                    <circle
                      key={cornerKey}
                      cx={sp[0]}
                      cy={sp[1]}
                      r={isTarget ? 7 : 4.5}
                      fill={isTarget ? 'rgba(59, 130, 246, 0.28)' : 'rgba(125, 180, 255, 0.16)'}
                      stroke={isTarget ? (filletHoverPreview?.ok ? '#7db4ff' : '#f87171') : '#7db4ff'}
                      strokeWidth={isTarget ? 2 : 1.25}
                      data-sketch-fillet-corner={`${corner.shapeIndex}:${corner.vertexIndex}`}
                      data-sketch-fillet-corner-target={isTarget ? 'true' : undefined}
                    />
                  );
                });
              })()}
              {filletHoverPreview?.ok && filletHoverPreview.arc && filletHoverPreview.arc.sampledPoints.length >= 2 && (() => {
                const arc = filletHoverPreview.arc;
                const ptsStr = arc.sampledPoints
                  .map(p => {
                    const sp = project(p);
                    return `${sp[0].toFixed(1)},${sp[1].toFixed(1)}`;
                  })
                  .join(' ');
                const spStart = project(arc.start);
                const spEnd = project(arc.end);
                const spCenter = project(arc.center);
                return (
                  <g data-sketch-fillet-preview="true">
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke="#7db4ff"
                      strokeWidth={2.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx={spStart[0]} cy={spStart[1]} r={3} fill="#7db4ff" />
                    <circle cx={spEnd[0]} cy={spEnd[1]} r={3} fill="#7db4ff" />
                    <circle cx={spCenter[0]} cy={spCenter[1]} r={2} fill="rgba(125, 180, 255, 0.7)" />
                  </g>
                );
              })()}
            </g>
          )}

          {/* Direct Canvas Paint Bucket Regions (unified Boss/Hole classification + nested hole hatch — #98) */}
          {activeMode === 'paint-bucket' && regionShadeEval.regions.map(region => {
            const isSolid = region.effectiveState === 'solid';
            const fillValue = region.degenerate
              ? 'url(#vn-region-degenerate-hatch)'
              : region.isHovered
                ? 'url(#vn-hatch-hover)'
                : isSolid
                  ? 'url(#vn-hatch-active)'
                  : 'url(#vn-region-hole-hatch)';
            return (
              <polygon
                key={region.id}
                points={ringToProjectedPoints(region.ring, project)}
                fill={fillValue}
                stroke="currentColor"
                strokeWidth={region.isHovered ? 2.25 : 1.25}
                strokeDasharray={isSolid ? undefined : '5 4'}
                className={region.degenerate ? 'text-red-400' : isSolid ? 'text-sky-400' : region.isHovered ? 'text-emerald-400' : 'text-slate-400/80'}
                data-vn-region={region.id}
                data-vn-region-state={region.effectiveState}
              />
            );
          })}

          {/* Hover Analytic Area & Perimeter Floating Readout Badge (#98; hidden during dimension mode / inline dim popover to prevent overlap #492) */}
    </>
  );
}
