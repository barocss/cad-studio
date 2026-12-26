import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { OrbitCamera } from '../viewport/camera';
import type { ViewportHandle } from '../viewport/view/viewportTypes';
import {
  classifyActiveRisingPart,
  extractBlueprintFloorPlan,
  formatBlueprintCommandTicker,
  projectWorldPointSafe,
  projectWorldSegmentClipped,
  type BlueprintActivePartClassification,
  type BlueprintFloorPlan,
  type BlueprintFootprintStatus,
  type BlueprintSegment3D,
} from './blueprintShowreelModel';

export interface BuildBlueprintShowreelOverlayProps {
  readonly visible: boolean;
  readonly fileName: string;
  readonly fullBodies: readonly BodyResult[];
  readonly activeBodies: readonly BodyResult[];
  readonly stepNumber: number;
  readonly totalSteps: number;
  readonly stepLabel: string;
  readonly stageRef: RefObject<HTMLElement | null>;
  readonly viewportRef?: RefObject<ViewportHandle | null>;
}

interface ProjectedLoopRenderItem {
  readonly key: string;
  readonly pathD: string;
  readonly closed: boolean;
}

interface ProjectedBubbleItem {
  readonly id: string;
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

interface ProjectedDimLabelItem {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

interface ProjectedTitleRowItem {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly fontSize: number;
  readonly text: string;
  readonly bold: boolean;
}

interface ProjectedFootprintItem {
  readonly key: string;
  readonly status: BlueprintFootprintStatus;
  readonly outerD: string;
  readonly innerD: string | null;
  readonly crosshairD: string;
}

interface ProjectedFrameSnapshot {
  readonly width: number;
  readonly height: number;
  readonly outerSheetD: string | null;
  readonly innerFrameD: string | null;
  readonly frameTicksD: string;
  readonly gridLinesD: string;
  readonly gridBubbles: readonly ProjectedBubbleItem[];
  readonly dimLinesD: string;
  readonly dimLabels: readonly ProjectedDimLabelItem[];
  readonly titleBorderD: string | null;
  readonly titleDividersD: string;
  readonly titleRows: readonly ProjectedTitleRowItem[];
  readonly footprints: readonly ProjectedFootprintItem[];
  readonly elevationGuidesD: string;
  readonly elevationTopCapD: string | null;
  readonly guideEndpoints: readonly { readonly x: number; readonly y: number; readonly top: boolean }[];
  readonly cursor: {
    readonly x: number;
    readonly y: number;
    readonly flipLeft: boolean;
    readonly pulsePhase: number;
    readonly coordReadout: string;
  } | null;
}

function projectSegmentsToPathD(
  camera: OrbitCamera,
  segments: readonly BlueprintSegment3D[],
  width: number,
  height: number,
): string {
  const parts: string[] = [];
  for (const [a, b] of segments) {
    const seg = projectWorldSegmentClipped(camera, a, b, width, height);
    if (!seg) continue;
    parts.push(
      `M${seg[0][0].toFixed(1)},${seg[0][1].toFixed(1)}L${seg[1][0].toFixed(1)},${seg[1][1].toFixed(1)}`,
    );
  }
  return parts.join('');
}

function projectClosedLoopToPathD(
  camera: OrbitCamera,
  loop: readonly Vec3[],
  width: number,
  height: number,
): ProjectedLoopRenderItem | null {
  if (loop.length < 2) return null;
  // First try direct full-polygon projection when all vertices are safely in front of near plane
  const directPts: (readonly [number, number])[] = [];
  let allVisible = true;
  for (const pt of loop) {
    const p = projectWorldPointSafe(camera, pt, width, height);
    if (!p) {
      allVisible = false;
      break;
    }
    directPts.push(p);
  }

  if (allVisible && directPts.length >= 3) {
    const d =
      directPts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`)
        .join('') + 'Z';
    return { key: 'closed', pathD: d, closed: true };
  }

  // Near-plane fallback: clip each edge individually so partially visible loops never spike
  const edgeSegments: BlueprintSegment3D[] = [];
  for (let i = 0; i < loop.length; i++) {
    edgeSegments.push([loop[i]!, loop[(i + 1) % loop.length]!]);
  }
  const clippedD = projectSegmentsToPathD(camera, edgeSegments, width, height);
  return clippedD ? { key: 'clipped', pathD: clippedD, closed: false } : null;
}

export function BuildBlueprintShowreelOverlay({
  visible,
  fileName,
  fullBodies,
  activeBodies,
  stepNumber,
  totalSteps,
  stepLabel,
  stageRef,
  viewportRef,
}: BuildBlueprintShowreelOverlayProps) {
  const plan: BlueprintFloorPlan | null = useMemo(
    () => (visible ? extractBlueprintFloorPlan(fullBodies, fileName) : null),
    [fileName, fullBodies, visible],
  );

  const prevStepNumberRef = useRef<number>(0);
  const prevCommittedKeysRef = useRef<ReadonlySet<string>>(new Set());
  const stepBaselineKeysRef = useRef<ReadonlySet<string>>(new Set());

  const classification: BlueprintActivePartClassification | null = useMemo(() => {
    if (!plan) return null;
    if (stepNumber <= 1 || stepNumber < prevStepNumberRef.current) {
      stepBaselineKeysRef.current = new Set();
    } else if (stepNumber !== prevStepNumberRef.current) {
      stepBaselineKeysRef.current = prevCommittedKeysRef.current;
    }
    const result = classifyActiveRisingPart(plan, activeBodies, stepBaselineKeysRef.current);
    prevStepNumberRef.current = stepNumber;
    prevCommittedKeysRef.current = result.activeKeys;
    return result;
  }, [activeBodies, plan, stepNumber]);

  const planRef = useRef<BlueprintFloorPlan | null>(plan);
  planRef.current = plan;
  const classRef = useRef<BlueprintActivePartClassification | null>(classification);
  classRef.current = classification;

  const cursorScreenRef = useRef<{ x: number; y: number; initialized: boolean }>({
    x: 0,
    y: 0,
    initialized: false,
  });
  const tickerRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<ProjectedFrameSnapshot | null>(null);

  useEffect(() => {
    if (!visible) {
      cursorScreenRef.current.initialized = false;
      setFrame(null);
      return;
    }

    let rafId = 0;
    let lastMs = performance.now();

    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const stageEl = stageRef.current;
      const vp = viewportRef?.current;
      const curPlan = planRef.current;
      const curClass = classRef.current;

      if (stageEl && tickerRef.current) {
        const replayBar = stageEl.querySelector('[data-build-replay-bar="true"]');
        if (replayBar) {
          const stageRect = stageEl.getBoundingClientRect();
          const barRect = replayBar.getBoundingClientRect();
          if (stageRect.height > 0 && barRect.height > 0) {
            const bottomPx = Math.max(64, Math.round(stageRect.bottom - barRect.top + 8));
            tickerRef.current.style.bottom = `${bottomPx}px`;
          }
        }
      }

      if (stageEl && vp && curPlan && curClass) {
        const width = stageEl.clientWidth;
        const height = stageEl.clientHeight;
        const cam = vp.camera;

        if (width > 0 && height > 0 && cam) {
          cam.aspect = width / Math.max(1, height);

          const outerLoopProj = projectClosedLoopToPathD(cam, curPlan.outerBorderLoop, width, height);
          const innerLoopProj = projectClosedLoopToPathD(cam, curPlan.innerFrameLoop, width, height);
          const frameTicksD = projectSegmentsToPathD(cam, curPlan.frameTicks, width, height);

          const gridLinesD = projectSegmentsToPathD(
            cam,
            curPlan.gridAxes.map(g => g.line),
            width,
            height,
          );

          const gridBubbles: ProjectedBubbleItem[] = [];
          for (const axis of curPlan.gridAxes) {
            const c2 = projectWorldPointSafe(cam, axis.bubbleCenter, width, height);
            if (!c2) continue;
            const edgeWorld: Vec3 = [
              axis.bubbleCenter[0] + axis.bubbleRadiusMm,
              axis.bubbleCenter[1],
              axis.bubbleCenter[2],
            ];
            const e2 = projectWorldPointSafe(cam, edgeWorld, width, height);
            const rPx = e2
              ? Math.max(8.5, Math.min(13.5, Math.hypot(e2[0] - c2[0], e2[1] - c2[1])))
              : 10;
            gridBubbles.push({
              id: axis.id,
              cx: c2[0],
              cy: c2[1],
              r: rPx,
            });
          }

          const dimSegs: BlueprintSegment3D[] = [];
          const dimLabels: ProjectedDimLabelItem[] = [];
          for (const dim of curPlan.dimensions) {
            dimSegs.push(dim.dimLine, dim.extA, dim.extB, dim.tickA, dim.tickB);
            const lblPt = projectWorldPointSafe(cam, dim.labelWorld, width, height);
            if (lblPt) {
              dimLabels.push({
                key: dim.axis,
                x: lblPt[0],
                y: lblPt[1],
                text: dim.label,
              });
            }
          }
          const dimLinesD = projectSegmentsToPathD(cam, dimSegs, width, height);

          const tbBorder = projectClosedLoopToPathD(
            cam,
            curPlan.titleBlock.borderLoop,
            width,
            height,
          );
          const titleDividersD = projectSegmentsToPathD(
            cam,
            curPlan.titleBlock.dividers,
            width,
            height,
          );

          const tbBL = projectWorldPointSafe(
            cam,
            curPlan.titleBlock.borderLoop[0]!,
            width,
            height,
          );
          const tbBR = projectWorldPointSafe(
            cam,
            curPlan.titleBlock.borderLoop[1]!,
            width,
            height,
          );
          const tbTL = projectWorldPointSafe(
            cam,
            curPlan.titleBlock.borderLoop[3]!,
            width,
            height,
          );
          let tbAngleDeg = 0;
          let tbFontSize = 8.0;
          let tbPxWidth = 0;
          let tbPxRowHeight = 0;
          if (tbBL && tbBR) {
            const dx = tbBR[0] - tbBL[0];
            const dy = tbBR[1] - tbBL[1];
            tbPxWidth = Math.hypot(dx, dy);
            if (tbPxWidth > 12) {
              let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
              if (ang > 90) ang -= 180;
              if (ang < -90) ang += 180;
              tbAngleDeg = ang;
              tbFontSize = Math.max(6.8, Math.min(9.6, tbPxWidth * 0.038));
            }
          }
          if (tbBL && tbTL) {
            tbPxRowHeight = Math.hypot(tbTL[0] - tbBL[0], tbTL[1] - tbBL[1]) * 0.25;
          }

          const titleRows: ProjectedTitleRowItem[] = [];
          if (!tbBL || !tbBR || tbPxWidth >= 78) {
            for (const row of curPlan.titleBlock.rows) {
              const p = projectWorldPointSafe(cam, row.anchorWorld, width, height);
              if (!p) continue;
              let rowFontSize = row.id === 'brand' ? tbFontSize + 0.5 : tbFontSize;
              if (tbPxWidth > 12) {
                const maxFsByWidth = Math.max(
                  5.2,
                  ((tbPxWidth * 0.925) / Math.max(1, row.text.length) - 0.3) / 0.61,
                );
                rowFontSize = Math.min(rowFontSize, maxFsByWidth);
              }
              if (tbPxRowHeight > 4) {
                rowFontSize = Math.min(rowFontSize, Math.max(5.2, tbPxRowHeight * 0.78));
              }
              titleRows.push({
                id: row.id,
                x: p[0],
                y: p[1],
                angleDeg: tbAngleDeg,
                fontSize: rowFontSize,
                text: row.text,
                bold: row.id === 'brand' || row.id === 'project',
              });
            }
          }

          const footprints: ProjectedFootprintItem[] = [];
          for (const item of curClass.items) {
            const outerProj = projectClosedLoopToPathD(
              cam,
              item.footprint.outerLoop,
              width,
              height,
            );
            if (!outerProj) continue;
            const innerProj = item.footprint.innerLoop
              ? projectClosedLoopToPathD(cam, item.footprint.innerLoop, width, height)
              : null;
            const crosshairD = projectSegmentsToPathD(
              cam,
              item.footprint.crosshair,
              width,
              height,
            );
            footprints.push({
              key: `${item.footprint.key}_${item.footprint.index}`,
              status: item.status,
              outerD: outerProj.pathD,
              innerD: innerProj ? innerProj.pathD : null,
              crosshairD,
            });
          }

          const elevationGuidesD = projectSegmentsToPathD(
            cam,
            curClass.elevationGuides,
            width,
            height,
          );

          let elevationTopCapD: string | null = null;
          const guideEndpoints: { readonly x: number; readonly y: number; readonly top: boolean }[] = [];
          if (curClass.elevationGuides.length > 0) {
            const topLoopWorld = curClass.elevationGuides.map(g => g[1]);
            const topCapProj = projectClosedLoopToPathD(cam, topLoopWorld, width, height);
            elevationTopCapD = topCapProj ? topCapProj.pathD : null;

            for (const [botPt, topPt] of curClass.elevationGuides) {
              const b2 = projectWorldPointSafe(cam, botPt, width, height);
              if (b2) guideEndpoints.push({ x: b2[0], y: b2[1], top: false });
              const t2 = projectWorldPointSafe(cam, topPt, width, height);
              if (t2) guideEndpoints.push({ x: t2[0], y: t2[1], top: true });
            }
          }

          let cursorSnap: ProjectedFrameSnapshot['cursor'] = null;
          const target2D = projectWorldPointSafe(cam, curClass.focusWorld, width, height);
          if (target2D) {
            const cur = cursorScreenRef.current;
            const alpha = 1 - Math.pow(1 - 0.18, dtSec * 60);
            if (!cur.initialized) {
              cur.x = target2D[0];
              cur.y = target2D[1];
              cur.initialized = true;
            } else {
              cur.x += (target2D[0] - cur.x) * alpha;
              cur.y += (target2D[1] - cur.y) * alpha;
            }
            const [fx, fy, fz] = curClass.focusWorld;
            cursorSnap = {
              x: cur.x,
              y: cur.y,
              flipLeft: cur.x > width - 190,
              pulsePhase: (nowMs % 1400) / 1400,
              coordReadout: `X ${fx.toFixed(1)} · Y ${fy.toFixed(1)} · Z ${fz.toFixed(1)} mm`,
            };
          }

          setFrame({
            width,
            height,
            outerSheetD: outerLoopProj?.pathD ?? null,
            innerFrameD: innerLoopProj?.pathD ?? null,
            frameTicksD,
            gridLinesD,
            gridBubbles,
            dimLinesD,
            dimLabels,
            titleBorderD: tbBorder?.pathD ?? null,
            titleDividersD,
            titleRows,
            footprints,
            elevationGuidesD,
            elevationTopCapD,
            guideEndpoints,
            cursor: cursorSnap,
          });
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [stageRef, viewportRef, visible]);

  if (!visible || !plan || !classification) {
    return null;
  }

  const commandTickerText = formatBlueprintCommandTicker({
    stepNumber,
    totalSteps,
    stepLabel,
    zTopMm: classification.activeZTop,
  });

  const pulseRadius = frame?.cursor
    ? 12 + Math.sin(frame.cursor.pulsePhase * Math.PI * 2) * 2.5
    : 13;

  return (
    <>
      <svg
        className="pointer-events-none absolute inset-0 z-[14] h-full w-full overflow-hidden"
        data-build-blueprint-overlay="true"
        aria-hidden="true"
      >
        {frame && (
          <>
            {/* Blueprint Sheet Technical Surface & Double Engineering Border */}
            {frame.outerSheetD && (
              <path
                d={frame.outerSheetD}
                fill="rgba(10, 28, 54, 0.24)"
                stroke="rgba(56, 189, 248, 0.50)"
                strokeWidth="1.35"
              />
            )}
            {frame.innerFrameD && (
              <path
                d={frame.innerFrameD}
                fill="none"
                stroke="rgba(56, 189, 248, 0.34)"
                strokeWidth="0.9"
              />
            )}
            {frame.frameTicksD && (
              <path
                d={frame.frameTicksD}
                fill="none"
                stroke="rgba(56, 189, 248, 0.42)"
                strokeWidth="0.85"
              />
            )}

            {/* Architectural / Engineering Grid Axes & A..E / 1..5 Callout Bubbles */}
            {frame.gridLinesD && (
              <path
                d={frame.gridLinesD}
                fill="none"
                stroke="rgba(56, 189, 248, 0.24)"
                strokeWidth="0.85"
                strokeDasharray="8 4 2 4"
              />
            )}
            {frame.gridBubbles.map(b => (
              <g key={b.id} transform={`translate(${b.cx.toFixed(1)}, ${b.cy.toFixed(1)})`}>
                <circle
                  cx="0"
                  cy="0"
                  r={b.r.toFixed(1)}
                  fill="rgba(8, 20, 40, 0.88)"
                  stroke="rgba(56, 189, 248, 0.68)"
                  strokeWidth="1.1"
                />
                <text
                  x="0"
                  y="3.3"
                  textAnchor="middle"
                  fill="#7dd3fc"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                >
                  {b.id}
                </text>
              </g>
            ))}

            {/* Overall Width (W mm) & Depth (D mm) Technical Dimensions */}
            {frame.dimLinesD && (
              <path
                d={frame.dimLinesD}
                fill="none"
                stroke="rgba(125, 211, 252, 0.56)"
                strokeWidth="1"
              />
            )}
            {frame.dimLabels.map(lbl => {
              const pillW = Math.max(46, lbl.text.length * 6.4 + 12);
              return (
                <g key={lbl.key} transform={`translate(${lbl.x.toFixed(1)}, ${lbl.y.toFixed(1)})`}>
                  <rect
                    x={(-pillW * 0.5).toFixed(1)}
                    y="-8.5"
                    width={pillW.toFixed(1)}
                    height="17"
                    rx="4"
                    fill="rgba(8, 18, 36, 0.90)"
                    stroke="rgba(56, 189, 248, 0.48)"
                    strokeWidth="0.9"
                  />
                  <text
                    x="0"
                    y="3.2"
                    textAnchor="middle"
                    fill="#bae6fd"
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {lbl.text}
                  </text>
                </g>
              );
            })}

            {/* 3D World-Space Bottom-Right Engineering Title Block */}
            {frame.titleBorderD && (
              <path
                d={frame.titleBorderD}
                fill="rgba(7, 18, 36, 0.66)"
                stroke="rgba(56, 189, 248, 0.60)"
                strokeWidth="1.15"
              />
            )}
            {frame.titleDividersD && (
              <path
                d={frame.titleDividersD}
                fill="none"
                stroke="rgba(56, 189, 248, 0.36)"
                strokeWidth="0.85"
              />
            )}
            {frame.titleRows.map(row => (
              <g
                key={row.id}
                transform={`translate(${row.x.toFixed(1)}, ${row.y.toFixed(1)}) rotate(${row.angleDeg.toFixed(1)})`}
              >
                <text
                  x="0"
                  y={(row.fontSize * 0.34).toFixed(1)}
                  fill={row.bold ? '#bae6fd' : '#7dd3fc'}
                  fontSize={row.fontSize.toFixed(1)}
                  fontWeight={row.bold ? '700' : '500'}
                  letterSpacing="0.3"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                >
                  {row.text}
                </text>
              </g>
            ))}

            {/* 2D Floor-Plan Silhouettes on z = zFloor (pending dashed -> built cyan -> active glowing) */}
            {frame.footprints.map(fp => {
              if (fp.status === 'pending') {
                return (
                  <g key={fp.key} data-blueprint-footprint-status="pending">
                    <path
                      d={fp.outerD}
                      fill="rgba(56, 189, 248, 0.035)"
                      stroke="rgba(125, 180, 255, 0.50)"
                      strokeWidth="1.15"
                      strokeDasharray="5 3.5"
                    />
                    {fp.innerD && (
                      <path
                        d={fp.innerD}
                        fill="none"
                        stroke="rgba(125, 180, 255, 0.44)"
                        strokeWidth="1.0"
                        strokeDasharray="4 3"
                      />
                    )}
                    {fp.crosshairD && (
                      <path
                        d={fp.crosshairD}
                        fill="none"
                        stroke="rgba(125, 180, 255, 0.35)"
                        strokeWidth="0.85"
                      />
                    )}
                  </g>
                );
              }

              if (fp.status === 'built') {
                return (
                  <g key={fp.key} data-blueprint-footprint-status="built">
                    <path
                      d={fp.outerD}
                      fill="rgba(56, 189, 248, 0.085)"
                      stroke="rgba(56, 189, 248, 0.78)"
                      strokeWidth="1.45"
                    />
                    {fp.innerD && (
                      <path
                        d={fp.innerD}
                        fill="none"
                        stroke="rgba(56, 189, 248, 0.68)"
                        strokeWidth="1.2"
                      />
                    )}
                    {fp.crosshairD && (
                      <path
                        d={fp.crosshairD}
                        fill="none"
                        stroke="rgba(56, 189, 248, 0.52)"
                        strokeWidth="0.95"
                      />
                    )}
                  </g>
                );
              }

              return (
                <g key={fp.key} data-blueprint-footprint-status="active">
                  <path
                    d={fp.outerD}
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.28)"
                    strokeWidth="5.5"
                  />
                  <path
                    d={fp.outerD}
                    fill="rgba(56, 189, 248, 0.17)"
                    stroke="#38bdf8"
                    strokeWidth="2.15"
                  />
                  {fp.innerD && (
                    <path
                      d={fp.innerD}
                      fill="none"
                      stroke="#7dd3fc"
                      strokeWidth="1.75"
                    />
                  )}
                  {fp.crosshairD && (
                    <path
                      d={fp.crosshairD}
                      fill="none"
                      stroke="#bae6fd"
                      strokeWidth="1.25"
                    />
                  )}
                </g>
              );
            })}

            {/* 4 Vertical 3D Laser Projection Guides rising from z = zFloor up to z = zTop */}
            {frame.elevationGuidesD && (
              <g data-blueprint-elevation-guides="true">
                <path
                  d={frame.elevationGuidesD}
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.25)"
                  strokeWidth="4.2"
                />
                <path
                  d={frame.elevationGuidesD}
                  fill="none"
                  stroke="#7dd3fc"
                  strokeWidth="1.45"
                  strokeDasharray="6 3"
                />
                {frame.elevationTopCapD && (
                  <path
                    d={frame.elevationTopCapD}
                    fill="none"
                    stroke="rgba(186, 230, 253, 0.45)"
                    strokeWidth="1.1"
                    strokeDasharray="3 3"
                  />
                )}
                {frame.guideEndpoints.map((pt, idx) => (
                  <circle
                    key={idx}
                    cx={pt.x.toFixed(1)}
                    cy={pt.y.toFixed(1)}
                    r={pt.top ? '2.8' : '2.3'}
                    fill={pt.top ? '#e0f2fe' : '#38bdf8'}
                  />
                ))}
              </g>
            )}

            {/* Virtual [Antigravity] CAD Crosshair Reticle + Live XYZ Coordinate Readout */}
            {frame.cursor && (
              <g
                transform={`translate(${frame.cursor.x.toFixed(1)}, ${frame.cursor.y.toFixed(1)})`}
                data-build-antigravity-cursor="true"
              >
                <circle
                  cx="0"
                  cy="0"
                  r={(pulseRadius + 4).toFixed(1)}
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.24)"
                  strokeWidth="1.2"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={pulseRadius.toFixed(1)}
                  fill="rgba(56, 189, 248, 0.08)"
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                />
                <line x1="-20" y1="0" x2="-8" y2="0" stroke="#bae6fd" strokeWidth="1.35" />
                <line x1="8" y1="0" x2="20" y2="0" stroke="#bae6fd" strokeWidth="1.35" />
                <line x1="0" y1="-20" x2="0" y2="-8" stroke="#bae6fd" strokeWidth="1.35" />
                <line x1="0" y1="8" x2="0" y2="20" stroke="#bae6fd" strokeWidth="1.35" />
                <circle cx="0" cy="0" r="5" fill="rgba(56, 189, 248, 0.35)" />
                <circle cx="0" cy="0" r="2.6" fill="#f0f9ff" />

                <g transform={frame.cursor.flipLeft ? 'translate(-182, -22)' : 'translate(16, -22)'}>
                  <rect
                    x="0"
                    y="0"
                    width="166"
                    height="36"
                    rx="8"
                    fill="rgba(9, 17, 32, 0.92)"
                    stroke="rgba(56, 189, 248, 0.68)"
                    strokeWidth="1.15"
                  />
                  <circle cx="11" cy="12" r="3" fill="#38bdf8" />
                  <text
                    x="19"
                    y="15.5"
                    fill="#e0f2fe"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    [Antigravity]
                  </text>
                  <text
                    x="10"
                    y="28.5"
                    fill="#7dd3fc"
                    fontSize="9.2"
                    fontWeight="500"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {frame.cursor.coordReadout}
                  </text>
                </g>
              </g>
            )}
          </>
        )}
      </svg>

      {/* Compact Monospace Technical Command Ticker above Replay Scrubber */}
      <div
        ref={tickerRef}
        className="pointer-events-none absolute inset-x-4 bottom-[122px] z-[15] flex justify-center"
      >
        <div
          className="flex max-w-[min(92%,560px)] items-center gap-2 rounded-xl border border-[#38bdf8]/40 bg-[#0a1324]/90 px-3 py-1 font-mono text-[12px] font-medium tracking-tight text-[#bae6fd] shadow-lg backdrop-blur-md"
          data-build-command-ticker="true"
        >
          <span className="inline-block size-2 shrink-0 rounded-full bg-[#38bdf8]" aria-hidden="true" />
          <span className="truncate">{commandTickerText}</span>
        </div>
      </div>
    </>
  );
}
