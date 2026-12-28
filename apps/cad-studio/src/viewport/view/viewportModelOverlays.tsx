import type React from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import { canvasPlaneToWorld } from '@barocss/cad-model/doc';
import { hasActiveExpressionEditor, tryInsertDimensionReference } from '../../app/expressionReferenceBridge';
import type { OrbitCamera } from '../camera';
import { PROPOSAL_ADDED, PROPOSAL_CHIP_STEP, PROPOSAL_REMOVED, proposalChips, type EdgeRef, type ThemeName, type ViewRenderer, type ViewState } from '../renderer';
import { ContinuityLocation } from '../ContinuityLocation';
import {
  computeCalloutPosition,
  ErrorDiagnosticCallout,
  ErrorDiagnosticSvgOverlay,
} from '../ErrorDiagnosticOverlay';
import { MeshDefectOverlay } from '../MeshDefectOverlay';
import { CurvatureComb } from '../CurvatureComb';
import { ConstructionPlanesOverlay } from '../constructionPlanes';
import { projectOverlaySegment } from '../curvatureCombSegments';
import { FeaBoundaryOverlay } from '../FeaBoundaryOverlay';
import { projectBodyEdgeOverlay } from '../edgeHighlightOverlay';
import { buildMateConnectorTriadFromFace, type MateTriadOrientation } from '../../assembly/mateConnectorTriad';
import { humanizeBrepFaceLabel } from '../../ui/brepFaceLabel';
import { CageMarks } from '../CageMarks';
import { contactStopMarks } from '../ContactStopMarks';
import { projectSelectOtherPreview } from '../selectOther';
import type { useStudioT } from '../../i18n/StudioLocaleContext';
import type { useViewportPointerInput, ViewportHover } from '../viewportPointerInput';
import type { ToolView, ViewportLiveProps, ViewportProps } from './viewportTypes';

type OverlayDragRef = ReturnType<typeof useViewportPointerInput>['overlay']['drag'];
type OverlayProjectorFn = ReturnType<typeof useViewportPointerInput>['overlay']['projector'];
import { ACCENT_OF, FRAME_AXES, FRAME_CHIP, frameAxisEnds, isFarOverlay } from './viewportHelpers';

export interface BuildPreSketchModelOverlaysArgs {
  props: ViewportProps;
  cam: OrbitCamera;
  c: HTMLCanvasElement;
  w: number;
  h: number;
  studioT: ReturnType<typeof useStudioT>;
  gizmoInteracting: React.MutableRefObject<boolean>;
  hover: React.MutableRefObject<ViewportHover>;
  offsetsOf: (p: ViewportProps) => ViewState['offsets'];
  renderedEdgeSelection: () => EdgeRef[];
  items: React.ReactNode[];
}

export function buildPreSketchModelOverlays({
  props,
  cam,
  c,
  w,
  h,
  studioT,
  gizmoInteracting,
  hover,
  offsetsOf,
  renderedEdgeSelection,
  items,
}: BuildPreSketchModelOverlaysArgs): React.ReactNode {
  if (props.centreOfMass) {
    const p = projectOverlaySegment(cam, props.centreOfMass, props.centreOfMass, w, h)?.[0];
    if (p) items.push(<g key="centre-of-mass" aria-label={studioT('vpOv.comAria')} data-position={props.centreOfMass.join(',')} pointerEvents="none">
      <circle cx={p[0]} cy={p[1]} r={7} fill="none" stroke="#ffc247" strokeWidth={2}/>
      <path d={`M${p[0]-10},${p[1]}h20M${p[0]},${p[1]-10}v20`} stroke="#ffc247" strokeWidth={2}/>
      <text x={p[0]+12} y={p[1]-10} fill="white" stroke="#191919" strokeWidth={3} paintOrder="stroke" fontSize={12}>COM · accepted</text>
    </g>);
  }
  if (props.placeOnFaceIndicator) {
    const ind = props.placeOnFaceIndicator;
    const tipLen = Math.max(8, Math.min(28, cam.distance * 0.08));
    const tip: Vec3 = [ind.point[0] + ind.normal[0] * tipLen, ind.point[1] + ind.normal[1] * tipLen, ind.point[2] + ind.normal[2] * tipLen];
    const tanTip: Vec3 = [ind.point[0] + ind.tangent[0] * (tipLen * 0.55), ind.point[1] + ind.tangent[1] * (tipLen * 0.55), ind.point[2] + ind.tangent[2] * (tipLen * 0.55)];
    const seg = projectOverlaySegment(cam, ind.point, tip, w, h);
    const tSeg = projectOverlaySegment(cam, ind.point, tanTip, w, h);
    if (seg) {
      const [p0, p1] = seg;
      const accent = ind.tracking ? '#38bdf8' : '#34d399';
      items.push(
        <g key="place-on-face-indicator" aria-label={studioT('vpOv.placeOnFaceAria')} data-place-on-face-target="true" pointerEvents="none">
          {tSeg && <line x1={tSeg[0][0]} y1={tSeg[0][1]} x2={tSeg[1][0]} y2={tSeg[1][1]} stroke="#f59e0b" strokeWidth={2} strokeDasharray="3 2" />}
          <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} stroke="#0f172a" strokeWidth={5} strokeLinecap="round" />
          <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} stroke={accent} strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={p0[0]} cy={p0[1]} r={5} fill={accent} stroke="#0f172a" strokeWidth={2} />
          <circle cx={p1[0]} cy={p1[1]} r={3} fill={accent} stroke="#0f172a" strokeWidth={1.5} />
        </g>,
      );
    }
  }

  if (props.curvatureComb && !props.modelUnavailable)
    items.push(<CurvatureComb key="curvature-comb" overlay={props.curvatureComb} projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)} />);
  if (props.feaBoundaryStudy && !props.sketch && !props.render && !props.modelUnavailable) {
    items.push(
      <FeaBoundaryOverlay
        key="fea-boundary-overlay"
        bodies={props.bodies}
        study={props.feaBoundaryStudy}
        cameraDistance={cam.distance}
        projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)}
      />,
    );
  }
  if (props.constructionPlanes?.length && !props.sketch && !props.modelUnavailable)
    items.push(<ConstructionPlanesOverlay key="construction-planes" planes={props.constructionPlanes} cam={cam} w={w} h={h} />);
  if (props.filletEndpoints && 'start' in props.filletEndpoints && !props.modelUnavailable) {
    const ends = props.filletEndpoints;
    items.push(<g key="fillet-endpoints" aria-label={studioT('vpOv.filletEndpointsAria')} pointerEvents="none">{[{label:'Start',at:ends.start},{label:'End',at:ends.end},...(ends.stations ?? [])].map(({label,at}) => {
      const p = projectOverlaySegment(cam, at, at, w, h)?.[0];
      const displayLabel = label === 'Start'
        ? studioT('entity.filletEndpoint.start')
        : label === 'End'
          ? studioT('entity.filletEndpoint.end')
          : label;
      return p ? <g key={label} data-fillet-endpoint={label === 'Start' || label === 'End' ? label : undefined} data-fillet-station={label.startsWith('Interior') ? label : undefined} data-position={at.join(',')} aria-label={`${label} endpoint`}><circle cx={p[0]} cy={p[1]} r={5} fill={label === 'Start' ? '#55d9ff' : '#ffc247'} stroke="#191919" strokeWidth={2}/><text x={p[0]+9} y={p[1]-9} fill="white" stroke="#191919" strokeWidth={3} paintOrder="stroke" fontSize={13}>{displayLabel}</text></g> : null;
    })}</g>);
  }
  // Issue #161: Crisp camera-projected SVG 3D edge hover & selection highlights (zero z-fighting,
  // overcomes WebGPU 1px physical line-list clamp on Retina displays; rendered below fillet/gizmo overlays).
  if (!props.sketch && !props.render && !props.modelUnavailable && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
    const overlayOffsets = offsetsOf(props);
    const selectedEdges = renderedEdgeSelection();
    const so = props.selectOtherPreview ?? null;
    const rawHoverEdge = gizmoInteracting.current
      ? null
      : so && !so.hidden && so.kind === 'edge' && so.bodyIndex !== undefined && so.edgeIndex !== undefined
        ? { body: so.bodyIndex, edge: so.edgeIndex }
        : hover.current.edge;
    const hoverEdge = rawHoverEdge && !selectedEdges.some(e => e.body === rawHoverEdge.body && e.edge === rawHoverEdge.edge)
      ? rawHoverEdge
      : null;
    const projectSeg = (a: Vec3, b: Vec3) => projectOverlaySegment(cam, a, b, w, h);

    if (hoverEdge) {
      const hoverOv = projectBodyEdgeOverlay({
        bodies: props.bodies,
        edgeRefs: [hoverEdge],
        projectSegment: projectSeg,
        hiddenBodies: props.hiddenBodies,
        offsets: overlayOffsets,
        transforms: props.transforms,
      });
      if (hoverOv.pathD) {
        items.push(
          <g key="viewport-edge-hover" data-viewport-edge-hover="true" aria-label={studioT('vpOv.hoveredEdgeAria')} pointerEvents="none">
            <path d={hoverOv.pathD} fill="none" stroke="#38bdf8" strokeOpacity={0.35} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
            <path d={hoverOv.pathD} fill="none" stroke="#38bdf8" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            {hoverOv.endpoints.map(([ex, ey], idx) => (
              <circle key={idx} cx={ex} cy={ey} r={3} fill="#e0f2fe" stroke="#0284c7" strokeWidth={1.5} />
            ))}
          </g>,
        );
      }
    }

    if (selectedEdges.length > 0) {
      const selOv = projectBodyEdgeOverlay({
        bodies: props.bodies,
        edgeRefs: selectedEdges,
        projectSegment: projectSeg,
        hiddenBodies: props.hiddenBodies,
        offsets: overlayOffsets,
        transforms: props.transforms,
      });
      if (selOv.pathD) {
        items.push(
          <g key="viewport-edge-selected" data-viewport-edge-selected="true" aria-label={studioT('vpOv.selectedEdgeAria')} pointerEvents="none">
            <path d={selOv.pathD} fill="none" stroke="#0f172a" strokeOpacity={0.82} strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" />
            <path d={selOv.pathD} fill="none" stroke="#60a5fa" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
            {selOv.endpoints.map(([ex, ey], idx) => (
              <circle key={idx} cx={ex} cy={ey} r={3.5} fill="#ffffff" stroke="#2563eb" strokeWidth={1.75} />
            ))}
          </g>,
        );
      }
    }
  }
  if (props.filletPickedEdgeHighlight && !props.modelUnavailable) {
    const segments = props.filletPickedEdgeHighlight;
    items.push(<g key="fillet-picked-edge-location" aria-label={studioT('vpOv.pickedFilletEdgeAria')} pointerEvents="none">
      {segments.map(([a, b], index) => {
        const segment = projectOverlaySegment(cam, a, b, w, h);
        return segment ? <g key={index}>
          <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#191919" strokeWidth={6} />
          <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#f472d0" strokeWidth={3} />
        </g> : null;
      })}
    </g>);
  }
  if (props.filletBottleneckHighlight && props.filletBottleneckHighlight.length > 0 && !props.modelUnavailable) {
    const segments = props.filletBottleneckHighlight;
    items.push(
      <g key="fillet-bottleneck-edges" data-fillet-bottleneck-edge="true" aria-label={studioT('vpOv.bottleneckFilletEdgeAria')} pointerEvents="none">
        {segments.map(([a, b], index) => {
          const segment = projectOverlaySegment(cam, a, b, w, h);
          return segment ? (
            <g key={index}>
              <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#191919" strokeWidth={7} strokeLinecap="round" />
              <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#ef4444" strokeWidth={4} strokeLinecap="round" />
              <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#f59e0b" strokeWidth={1.75} strokeDasharray="5 4" strokeLinecap="round" />
            </g>
          ) : null;
        })}
      </g>,
    );
  }
  if (props.explodeTrails && props.explodeTrails.length > 0 && !props.modelUnavailable) {
    items.push(
      <g key="assembly-explode-trails" data-explode-trail="true" aria-label={studioT('vpOv.explodeTrailsAria')} pointerEvents="none">
        {props.explodeTrails.map((trail, index) => {
          const segment = projectOverlaySegment(cam, trail.from, trail.to, w, h);
          return segment ? (
            <g key={`${trail.instanceId}-${index}`} data-explode-trail-id={trail.instanceId}>
              <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#0f172a" strokeOpacity={0.45} strokeWidth={2.75} strokeDasharray="6 4" strokeLinecap="round" />
              <line x1={segment[0][0]} y1={segment[0][1]} x2={segment[1][0]} y2={segment[1][1]} stroke="#38bdf8" strokeOpacity={0.92} strokeWidth={1.6} strokeDasharray="6 4" strokeLinecap="round" />
              <circle cx={segment[0][0]} cy={segment[0][1]} r={2.5} fill="#94a3b8" stroke="#0f172a" strokeWidth={0.8} />
              <circle cx={segment[1][0]} cy={segment[1][1]} r={3} fill="#38bdf8" stroke="#0f172a" strokeWidth={0.8} />
            </g>
          ) : null;
        })}
      </g>,
    );
  }
  if (props.continuityLocation && !props.modelUnavailable)
    items.push(<ContinuityLocation key="continuity-location" curve={props.continuityLocation} project={point => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null} />);
  let errorCallout: React.ReactNode = null;
  if (props.errorDiagnostic) {
    const diag = props.errorDiagnostic;
    const projectPt = (point: Vec3) => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null;
    const projectedAnchor = diag.anchorPoint
      ? projectPt([diag.anchorPoint[0], diag.anchorPoint[1], diag.anchorPoint[2]])
      : null;
    const studioEl = c.closest('.studio');
    const canvasRect = c.getBoundingClientRect();
    let safeTop = 56;
    let safeLeft = 16;
    let safeRight = w - 16;
    let safeBottom = h - 16;
    if (studioEl) {
      const chromeTop = parseFloat(getComputedStyle(studioEl).getPropertyValue('--chrome-top'));
      const topChrome = Array.from(studioEl.querySelectorAll('.topbar, nav.toolbar, .command-ribbon'), el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0 && r.bottom > canvasRect.top);
      const topLimit = Math.max(
        Number.isFinite(chromeTop) ? chromeTop : 0,
        ...topChrome.map(r => r.bottom - canvasRect.top),
      );
      if (topLimit > 0) safeTop = Math.max(safeTop, topLimit + 12);
      const leftChrome = Array.from(studioEl.querySelectorAll('.browser, .browser-dock'), el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0 && r.right > canvasRect.left && r.left < canvasRect.right);
      for (const r of leftChrome) safeLeft = Math.max(safeLeft, r.right - canvasRect.left + 12);
      const rightChrome = Array.from(studioEl.querySelectorAll('.dock, .dock-strip, .hud'), el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0 && r.left < canvasRect.right && r.right > canvasRect.left);
      for (const r of rightChrome) safeRight = Math.min(safeRight, r.left - canvasRect.left - 12);
      const bottomChrome = Array.from(studioEl.querySelectorAll('.history'), el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0 && r.top < canvasRect.bottom);
      for (const r of bottomChrome) safeBottom = Math.min(safeBottom, r.top - canvasRect.top - 12);
    }
    const pos = computeCalloutPosition(projectedAnchor, w, h, {
      top: safeTop,
      left: safeLeft,
      right: safeRight,
      bottom: safeBottom,
    });
    items.push(
      <ErrorDiagnosticSvgOverlay
        key="error-diagnostic"
        resolved={diag}
        projectSegment={(a, b) => projectOverlaySegment(cam, a, b, w, h)}
        projectPoint={projectPt}
        calloutAnchor={diag.origin !== 'hud' && projectedAnchor ? pos.leaderTarget : null}
      />,
    );
    // When the active feature HUD card already displays this exact diagnostic (`origin === 'hud'`),
    // suppress the duplicate viewport callout so it never clips behind the right HUD card or covers
    // inline dimension inputs (#515).
    if (diag.origin !== 'hud') {
      errorCallout = (
        <ErrorDiagnosticCallout
          key="error-diagnostic-callout"
          resolved={diag}
          position={{ left: pos.left, top: pos.top }}
          {...props.errorDiagnosticActions}
        />
      );
    }
  }
  if (props.meshDefectMarkers && props.meshDefectMarkers.length > 0) {
    items.push(
      <MeshDefectOverlay
        key="mesh-defect-overlay"
        markers={props.meshDefectMarkers}
        projectPoint={point => projectOverlaySegment(cam, point, point, w, h)?.[0] ?? null}
      />,
    );
  }
  return errorCallout;
}

export interface BuildMidModelOverlaysArgs {
  props: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  cam: OrbitCamera;
  w: number;
  h: number;
  engineLines: boolean;
  hover: React.MutableRefObject<ViewportHover>;
  mateTriadOrient: MateTriadOrientation;
  studioT: ReturnType<typeof useStudioT>;
  items: React.ReactNode[];
}

export function buildMidModelOverlays({
  props,
  propsRef,
  cam,
  w,
  h,
  engineLines,
  hover,
  mateTriadOrient,
  studioT,
  items,
}: BuildMidModelOverlaysArgs): void {
  const sk = props.sketch;
  const bb = props.boundsBox;
  if (bb && !sk) {
    const corner = (i: number): Vec3 => [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]], q = Array.from({ length: 8 }, (_, i) => cam.project(corner(i), w, h));
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const top = q.reduce((b, p) => p[1] < b[1] ? p : b, q[0]), tw = Math.max(60, bb.label.length * 7 + 14);
    const showChip = !engineLines || isFarOverlay([...bb.min, ...bb.max]);
    items.push(<g key="bbox" data-engine-lines={engineLines ? 12 : undefined}>{!engineLines && edges.map(([a, b]) => <line key={a + '-' + b} x1={q[a][0]} y1={q[a][1]} x2={q[b][0]} y2={q[b][1]} className="bbox-line" />)}
      {showChip && <><rect x={top[0] - tw / 2} y={top[1] - 30} width={tw} height={20} rx={4} className="dim-chip" /><text x={top[0]} y={top[1] - 16} textAnchor="middle" className="dim-text">{bb.label}</text></>}</g>);
  }
  // The cage being edited: the mirrored half faint, faces picked (n-gons tinted), edges (creases heavier, open
  // and non-manifold ones marked), vertices (poles ringed), all over the body.
  if (!sk && props.cage) items.push(<CageMarks key="cage" overlay={props.cage} project={q => cam.project(q as Vec3, w, h)} lines={!engineLines} />);
  // Drawings' underlays (O68): their polylines one path each, their texts placed and turned as projected.
  if (!sk) for (const u of props.underlays ?? []) {
    const d: string[] = [];
    if (!engineLines) for (const l of u.lines) l.forEach((p, k) => { const q = cam.project(p, w, h); d.push(`${k ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`); });
    items.push(<g key={'ul' + u.id} aria-label={`Underlay drawing ${u.id}`} className="underlay" data-engine-lines={engineLines ? u.lines.length : undefined}>{!engineLines && <path d={d.join('')} className="underlay-line" fill="none" />}
      {!engineLines && u.texts.map((t, k) => { const a = cam.project(t.at, w, h), b = cam.project([t.at[0] + t.dir[0], t.at[1] + t.dir[1], t.at[2] + t.dir[2]], w, h), c = cam.project([t.at[0] + t.up[0] * t.height, t.at[1] + t.up[1] * t.height, t.at[2] + t.up[2] * t.height], w, h);
        const size = Math.hypot(c[0] - a[0], c[1] - a[1]); return size >= 2 ? <text key={k} x={a[0]} y={a[1]} fontSize={size} className="underlay-text" transform={`rotate(${(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI).toFixed(2)} ${a[0].toFixed(1)} ${a[1].toFixed(1)})`}>{t.text.split('\n').map((ln, i) => <tspan key={i} x={a[0]} dy={i ? size * 1.25 : 0}>{ln}</tspan>)}</text> : null; })}</g>);
  }
  // A workspace map (RM9b): its voxels as small squares, one path a band of manipulability (blue low, red high).
  if (!sk && props.cloud?.length && engineLines) items.push(<g key="cloud" aria-label={studioT('vpOv.workspaceMapAria')} data-engine-points={props.cloud.length} />);
  else if (!sk && props.cloud?.length) {
    const bands = Array.from({ length: 8 }, () => [] as string[]);
    for (const c of props.cloud) { const q = cam.project(c.at, w, h); bands[Math.min(7, Math.floor(c.t * 8))].push(`M${(q[0] - 1.5).toFixed(1)} ${(q[1] - 1.5).toFixed(1)}h3v3h-3z`); }
    items.push(<g key="cloud" aria-label={studioT('vpOv.workspaceMapAria')}>{bands.map((d, k) => d.length ? <path key={k} d={d.join('')} fill={`hsl(${240 - k * 34} 80% 55%)`} fillOpacity={0.75} /> : null)}</g>);
  }
  // The selected curve's or surface's poles, the picked one ringed.
  if (!sk) (props.poles ?? []).forEach(p => {
    const q = cam.project(p.at, w, h), on = p.key === props.pickedPole;
    items.push(<circle key={'pole' + p.key} cx={q[0]} cy={q[1]} r={on ? 5.5 : 3.5} className={on ? 'pole-mark picked' : 'pole-mark'} />);
  });
  // The corner under the pointer, and the picked ones.
  for (const [k, vertex] of (props.pickedVertices ?? []).entries()) {
    const q = cam.project(vertex.at, w, h); items.push(<circle key={'vx' + k} cx={q[0]} cy={q[1]} r={6} className="vertex-mark selected" />);
  }
  const hoveredVertex = propsRef.current.modelUnavailable ? null : hover.current.vertex;
  let vertexSelected = false;
  if (hoveredVertex) for (const vertex of props.pickedVertices ?? []) {
    if (vertex.body === hoveredVertex.body && vertex.at[0] === hoveredVertex.at[0] && vertex.at[1] === hoveredVertex.at[1] && vertex.at[2] === hoveredVertex.at[2]) { vertexSelected = true; break; }
  }
  if (hoveredVertex && !sk && !vertexSelected) {
    const q = cam.project(hoveredVertex.at, w, h);
    const isScanPoint = props.bodies[hoveredVertex.body]?.family === 'point-cloud';
    if (isScanPoint) {
      const label = `${hoveredVertex.at[0].toFixed(1)}, ${hoveredVertex.at[1].toFixed(1)}, ${hoveredVertex.at[2].toFixed(1)} mm`;
      const tw = Math.max(76, label.length * 7.2 + 18);
      items.push(
        <g key="vertex-hover" className="scan-snap-mark" aria-label={studioT('vpOv.snappedScanPtAria')}>
          <circle cx={q[0]} cy={q[1]} r={7} className="vertex-mark hover" />
          <line x1={q[0] - 11} y1={q[1]} x2={q[0] - 4} y2={q[1]} className="vertex-mark hover" />
          <line x1={q[0] + 4} y1={q[1]} x2={q[0] + 11} y2={q[1]} className="vertex-mark hover" />
          <line x1={q[0]} y1={q[1] - 11} x2={q[0]} y2={q[1] - 4} className="vertex-mark hover" />
          <line x1={q[0]} y1={q[1] + 4} x2={q[0]} y2={q[1] + 11} className="vertex-mark hover" />
          <rect x={q[0] + 12} y={q[1] - 24} width={tw} height={20} rx={4} className="dim-chip" />
          <text x={q[0] + 12 + tw / 2} y={q[1] - 10} textAnchor="middle" className="dim-text">{label}</text>
        </g>,
      );
    } else {
      items.push(<circle key="vertex-hover" cx={q[0]} cy={q[1]} r={4} className="vertex-mark hover" />);
    }
  }
  // Onshape-style Hover Mate Connector Triad in Assemble mode (F: Flip Z, Q: Rotate 90°).
  if (props.assembleMateConnectors && !sk && !propsRef.current.modelUnavailable) {
    const targetFaceRef = hover.current.face ?? props.selection.faces[0] ?? null;
    const targetFace = targetFaceRef ? props.bodies[targetFaceRef.body]?.mesh.faces[targetFaceRef.face] : undefined;
    const triad = targetFace ? buildMateConnectorTriadFromFace(targetFace, mateTriadOrient) : null;
    if (triad) {
      const axisLen = Math.max(8, cam.distance * 0.12);
      const o2 = cam.project(triad.origin, w, h);
      const x2 = cam.project([triad.origin[0] + triad.xAxis[0] * axisLen, triad.origin[1] + triad.xAxis[1] * axisLen, triad.origin[2] + triad.xAxis[2] * axisLen], w, h);
      const y2 = cam.project([triad.origin[0] + triad.yAxis[0] * axisLen, triad.origin[1] + triad.yAxis[1] * axisLen, triad.origin[2] + triad.yAxis[2] * axisLen], w, h);
      const z2 = cam.project([triad.origin[0] + triad.zAxis[0] * axisLen * 1.25, triad.origin[1] + triad.zAxis[1] * axisLen * 1.25, triad.origin[2] + triad.zAxis[2] * axisLen * 1.25], w, h);
      const faceLabel = humanizeBrepFaceLabel(triad.faceName, studioT);
      const rotLabel = triad.quarterTurns ? ` · ${triad.quarterTurns * 90}°` : '';
      const flipLabel = triad.flipped ? ` · ${studioT('mate.triad.zFlipped')}` : '';
      const hintText = studioT('mate.triad.hint', { face: `${faceLabel}${flipLabel}${rotLabel}` });
      const chipW = Math.max(240, Math.ceil(hintText.length * 7.4 + 24));
      const chipX = Math.min(Math.max(12, o2[0] + 22), Math.max(12, w - chipW - 12));
      const chipY = Math.min(Math.max(12, o2[1] + 22), Math.max(12, h - 36));
      items.push(
        <g
          key="mate-connector-triad"
          aria-label={`Mate Connector on ${faceLabel}`}
          data-mate-connector-triad="true"
          data-flipped={triad.flipped ? 'true' : 'false'}
          data-quarter-turns={String(triad.quarterTurns)}
          pointerEvents="none"
        >
          <line x1={o2[0]} y1={o2[1]} x2={x2[0]} y2={x2[1]} stroke="#ef4444" strokeWidth={2.5} strokeLinecap="round" />
          <line x1={o2[0]} y1={o2[1]} x2={y2[0]} y2={y2[1]} stroke="#22c55e" strokeWidth={2.5} strokeLinecap="round" />
          <line x1={o2[0]} y1={o2[1]} x2={z2[0]} y2={z2[1]} stroke="#38bdf8" strokeWidth={3.2} strokeLinecap="round" />
          <circle cx={z2[0]} cy={z2[1]} r={3.5} fill="#38bdf8" stroke="#0b1120" strokeWidth={1.2} />
          <circle cx={o2[0]} cy={o2[1]} r={7.5} fill="rgba(56,189,248,0.2)" stroke="#ffffff" strokeWidth={2} />
          <circle cx={o2[0]} cy={o2[1]} r={3} fill="#38bdf8" />
          <rect x={chipX} y={chipY} width={chipW} height={22} rx={5} className="dim-chip" />
          <text x={chipX + chipW / 2} y={chipY + 14.5} textAnchor="middle" className="dim-text">{hintText}</text>
        </g>,
      );
    }
  }
}

export interface BuildPostMeasureModelOverlaysArgs {
  sourceProps: ViewportProps;
  props: ViewportProps;
  cam: OrbitCamera;
  w: number;
  h: number;
  engineLines: boolean;
  themeName: ThemeName;
  renderer: React.MutableRefObject<ViewRenderer | null>;
  drag: OverlayDragRef;
  toolView: () => ToolView;
  projector: OverlayProjectorFn;
  offsetsOf: (p: ViewportProps) => ViewState['offsets'];
  studioT: ReturnType<typeof useStudioT>;
  items: React.ReactNode[];
}

export function buildPostMeasureModelOverlays({
  sourceProps,
  props,
  cam,
  w,
  h,
  engineLines,
  themeName,
  renderer,
  drag,
  toolView,
  projector,
  offsetsOf,
  studioT,
  items,
}: BuildPostMeasureModelOverlaysArgs): void {
  const sk = props.sketch;
  // A proposal's volume chips (G12), where the renderer draws no labels (WebGL2, G16): at each material's box top, as the GPU's.
  const pr = props.proposal;
  // (Stacked over the two boxes' top, as the GPU's: they never meet.)
  if (pr && !sk && !renderer.current?.setOverlayLabels) for (const { side, at, stack, text } of proposalChips(pr)) {
    const q = cam.project(at, w, h), y = q[1] - 26 - stack * PROPOSAL_CHIP_STEP;
    const tw = text.length * 7 + 12, fill = side === 'added' ? PROPOSAL_ADDED : PROPOSAL_REMOVED;
    items.push(<g key={'proposal:' + side} aria-label={side === 'added' ? 'Material added' : 'Material removed'}><rect x={q[0] - tw / 2} y={y} width={tw} height={20} rx={4} style={{ fill }} />
      <text x={q[0]} y={y + 14} textAnchor="middle" className="dim-text" style={{ fill: '#ffffff' }}>{text}</text></g>);
  }
  // G13: frame axes stay at their projected origins; names occupy separate screen-space chips (WebGL2).
  if (props.frames?.length && !sk && !engineLines) {
    const placed: { x: number; y: number; width: number }[] = [], leaders: React.ReactNode[] = [], labels: React.ReactNode[] = [];
    const margin = 4, gap = 2, height = 16;
    for (const f of props.frames) {
      const q = cam.project(f.o, w, h), ends = frameAxisEnds(f, props.frameSize ?? 25), kind = f.kind ?? 'tool';
      const width = f.name.length * 7 + 8, preferredX = q[0] + 8, preferredY = q[1] - 22;
      const x = Math.max(margin, Math.min(Math.max(margin, w - margin - width), preferredX));
      const clampY = (y: number) => Math.max(margin, Math.min(Math.max(margin, h - margin - height), y));
      const overlappingX = placed.filter(b => x < b.x + b.width + gap && x + width + gap > b.x);
      const candidates = [...new Set([clampY(preferredY), ...overlappingX.flatMap(b => [clampY(b.y - height - gap), clampY(b.y + height + gap)])])];
      candidates.sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY) || a - b);
      // If the viewport cannot hold every chip, retain every name; no collision-free guarantee in that case.
      const y = candidates.find(y => overlappingX.every(b => y + height + gap <= b.y || y >= b.y + height + gap)) ?? clampY(preferredY);
      placed.push({ x, y, width });
      items.push(<g key={'frame:' + f.name} aria-label={`Frame triad ${f.name}`}>
        {FRAME_AXES.map(([axis, color]) => { const e = cam.project(ends[axis], w, h); return <line key={axis} x1={q[0]} y1={q[1]} x2={e[0]} y2={e[1]} style={{ stroke: color, strokeWidth: 2 }} />; })}</g>);
      if (x !== preferredX || y !== preferredY) leaders.push(<line key={'frame-label-leader:' + f.name} aria-label={`Frame label leader ${f.name}`} x1={q[0]} y1={q[1]} x2={Math.max(x, Math.min(x + width, q[0]))} y2={Math.max(y, Math.min(y + height, q[1]))} style={{ stroke: FRAME_CHIP[kind], strokeWidth: 1 }} />);
      labels.push(<g key={'frame-label:' + f.name} aria-label={`Frame label ${f.name}`}>
        <rect x={x} y={y} width={width} height={height} rx={3} style={{ fill: FRAME_CHIP[kind] }} />
        <text x={x + 4} y={y + 12} className="dim-text" style={{ fill: '#121315' }}>{f.name}</text>
      </g>);
    }
    // All axes and leaders precede every opaque chip and text, so no line can paint over a frame name.
    items.push(...leaders, ...labels);
  }
  if (props.tracePreview?.shapes.length) {
    const { plane, shapes } = props.tracePreview;
    const proj2d = (uv: readonly [number, number]): [number, number] | null => {
      const q = cam.project(canvasPlaneToWorld(plane, uv), w, h);
      return Number.isFinite(q[0]) && Number.isFinite(q[1]) ? [q[0], q[1]] : null;
    };
    const tracePaths: React.ReactNode[] = [];
    shapes.forEach((shape, idx) => {
      if (shape.kind !== 'polygon' || shape.points.length < 2) return;
      const pts: [number, number][] = [];
      for (let i = 0; i < shape.points.length; i++) {
        const p0 = shape.points[i];
        const p1 = shape.points[(i + 1) % shape.points.length];
        const q0 = proj2d(p0);
        if (q0) pts.push(q0);
        const bulge = shape.bulges?.[i] ?? 0;
        if (Math.abs(bulge) > 1e-6 && (shape.closed || i + 1 < shape.points.length)) {
          const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
          const chord = Math.hypot(dx, dy);
          if (chord > 1e-6) {
            const theta = 4 * Math.atan(bulge);
            const d = chord / (2 * Math.tan(theta / 2));
            const mx = (p0[0] + p1[0]) * 0.5 - (dy / chord) * d;
            const my = (p0[1] + p1[1]) * 0.5 + (dx / chord) * d;
            for (let s = 1; s < 8; s++) {
              const qb = proj2d([
                mx + (p0[0] - mx) * Math.cos((theta * s) / 8) - (p0[1] - my) * Math.sin((theta * s) / 8),
                my + (p0[0] - mx) * Math.sin((theta * s) / 8) + (p0[1] - my) * Math.cos((theta * s) / 8),
              ]);
              if (qb) pts.push(qb);
            }
          }
        }
      }
      if (pts.length >= 2) {
        const dStr = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + (shape.closed ? ' Z' : '');
        tracePaths.push(<path key={`trace:${idx}`} d={dStr} fill="rgba(34, 211, 238, 0.12)" stroke="#22d3ee" strokeWidth={2} />);
      }
    });
    if (tracePaths.length) items.push(<g key="canvas-trace-preview">{tracePaths}</g>);
  }
  const scOverlay = props.stepConnectionOverlay;
  if (!sk && scOverlay && (scOverlay.segments.length || scOverlay.points.length) && (!engineLines || isFarOverlay(scOverlay.segments) || isFarOverlay(scOverlay.points))) {
    const segs: React.ReactNode[] = [], pts: React.ReactNode[] = [];
    for (let i = 0; i + 5 < scOverlay.segments.length; i += 6) {
      const a = cam.project([scOverlay.segments[i], scOverlay.segments[i + 1], scOverlay.segments[i + 2]], w, h);
      const b = cam.project([scOverlay.segments[i + 3], scOverlay.segments[i + 4], scOverlay.segments[i + 5]], w, h);
      segs.push(<line key={'s' + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={ACCENT_OF[themeName]} strokeWidth={2.4} strokeLinecap="round" strokeOpacity={0.95} />);
    }
    for (let i = 0; i + 2 < scOverlay.points.length; i += 3) {
      const p = cam.project([scOverlay.points[i], scOverlay.points[i + 1], scOverlay.points[i + 2]], w, h);
      pts.push(<circle key={'p' + i} cx={p[0]} cy={p[1]} r={3.5} fill={ACCENT_OF[themeName]} fillOpacity={0.95} />);
    }
    items.push(<g key="steps-connections" aria-label={studioT('vpOv.stepConnLinksAria')}>{segs}{pts}</g>);
  }
  if (props.tool) items.push(<g key="tool" className="vp-tool">{props.tool.marks(toolView())}</g>);
  const dr = drag.current;
  if (dr.mode === 'box' && dr.x0 !== undefined) {
    const crossing = dr.x < dr.x0;
    const bx = Math.min(dr.x0, dr.x);
    const by = Math.min(dr.y0!, dr.y);
    const bw = Math.abs(dr.x - dr.x0);
    const bh = Math.abs(dr.y - dr.y0!);
    const hintLabel = crossing ? studioT('viewport.marquee.crossing') : studioT('viewport.marquee.window');
    const badgeW = Math.max(88, Math.round(hintLabel.length * 7.6 + 14));
    const badgeX = Math.max(6, Math.min(w - badgeW - 6, bx));
    const badgeY = by >= 24 ? by - 22 : by + 6;
    items.push(
      <g key="box" className="marquee-group" data-marquee-mode={crossing ? 'crossing' : 'window'}>
        <rect x={bx} y={by} width={bw} height={bh} className={crossing ? 'marquee crossing' : 'marquee'} />
        {(bw >= 12 || bh >= 12) && (
          <g className={crossing ? 'marquee-hint crossing' : 'marquee-hint'} transform={`translate(${badgeX}, ${badgeY})`}>
            <rect x={0} y={0} width={badgeW} height={18} rx={4} className="marquee-hint-bg" />
            <text x={7} y={12.5} className="marquee-hint-text">{hintLabel}</text>
          </g>
        )}
      </g>,
    );
  }
  if (dr.mode === 'lasso' && dr.lassoPoints && dr.lassoPoints.length >= 2) {
    const pts = [...dr.lassoPoints, [dr.x, dr.y] as const];
    const cls = dr.lassoMode === 'add' ? 'lasso add' : dr.lassoMode === 'remove' ? 'lasso remove' : 'lasso';
    items.push(<polygon key="lasso" points={pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} className={cls} />);
  }
  if (props.selectOtherPreview && !sk && !props.modelUnavailable) {
    const preview = projectSelectOtherPreview({
      candidate: props.selectOtherPreview,
      bodies: sourceProps.bodies,
      bodyOffsets: offsetsOf(sourceProps),
      bodyTransforms: sourceProps.transforms ?? undefined,
      instances: sourceProps.instances,
      instanceTransforms: sourceProps.instanceTransforms,
      project: q => cam.project(q, w, h),
    });
    if (preview) {
      items.push(
        <g key="select-other-preview" className="select-other-preview">
          {preview.trianglePaths && <path d={preview.trianglePaths} className="select-other-face" />}
          {preview.edges.map((seg, k) => (
            <line key={k} x1={seg[0]} y1={seg[1]} x2={seg[2]} y2={seg[3]} className="select-other-edge" />
          ))}
          {preview.point && <circle cx={preview.point[0]} cy={preview.point[1]} r={6} className="vertex-mark select-other-vertex" />}
        </g>
      );
    }
  }
  // Finished sketches waiting for a feature: their outlines, the picked closed ones filled (#445, #1191).
  if (!sk && props.profiles?.length) for (const p of props.profiles) {
    const rings = p.rings.map(r => r.map(v => cam.project(v, w, h)));
    const isRingClosed = (index: number) => p.ringClosed?.[index] !== false;
    const pickedRegionSet = p.pickedRegions?.length ? new Set(p.pickedRegions) : null;
    const fills = pickedRegionSet
      ? p.pickedRegions!.flatMap(index => rings[index] && isRingClosed(index) ? [rings[index]] : [])
      : rings.filter((_, index) => isRingClosed(index));
    items.push(<g key={'pf' + p.id} className={'profile' + (p.picked ? ' picked' : '') + (pickedRegionSet ? ' region-picked' : '')} data-profile={p.id} data-picked-regions={p.pickedRegions?.join(',')}>
      {p.picked && fills.length > 0 && <path d={fills.map(r => 'M' + r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('L') + 'Z').join('')} fillRule="evenodd" className="profile-fill" />}
      {rings.map((r, k) => isRingClosed(k)
        ? <polygon key={k} points={r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')} className={'profile-line' + (pickedRegionSet?.has(k) ? ' region-selected' : '')} data-region-index={k} data-region-selected={pickedRegionSet?.has(k) ? 'true' : undefined} />
        : <polyline key={k} points={r.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')} fill="none" className="profile-line profile-line-open" data-open-path="true" />)}</g>);
  }
  // Selected feature / sketch driving dimensions projected in 3D model view (#1329).
  if (!sk && props.modelDims?.length) for (const d of props.modelDims) {
    const p0 = cam.project(d.line[0], w, h), p1 = cam.project(d.line[1], w, h), anchor = cam.project(d.anchor, w, h);
    if (![p0[0], p0[1], p1[0], p1[1], anchor[0], anchor[1]].every(Number.isFinite)) continue;
    const chipW = Math.max(40, d.text.length * 7.6 + 16), chipH = 22;
    // Keep 3D dimension chip clear of the bottom-left status bar + CPU badge (.corner-left, #500, #535).
    const chipX = anchor[0];
    let chipY = anchor[1];
    if (chipY + chipH / 2 > h - 136 && chipX - chipW / 2 < 360) {
      chipY = Math.max(chipH / 2 + 16, h - 142 - chipH / 2);
    }
    const editingThis = !!props.modelDimEdit && props.modelDimEdit.sketchIndex === d.sketchIndex && props.modelDimEdit.key === d.key;
    items.push(
      <g key={'mdl-' + d.id} style={{ pointerEvents: 'none' }}>
        {d.extensions.map(([ea, eb], k) => {
          const q0 = cam.project(ea, w, h), q1 = cam.project(eb, w, h);
          if (![q0[0], q0[1], q1[0], q1[1]].every(Number.isFinite)) return null;
          return <line key={k} x1={q0[0]} y1={q0[1]} x2={q1[0]} y2={q1[1]} className="dim-ext" />;
        })}
        {Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 4 && (
          <line x1={p0[0]} y1={p0[1]} x2={p1[0]} y2={p1[1]} className="dim-line" />
        )}
      </g>,
    );
    items.push(
      <g
        key={'md-' + d.id}
        className={'dim driving model-dim' + (editingThis ? ' editing' : '')}
        data-model-dim={d.id}
        data-model-dim-key={d.key}
        data-model-dim-sketch={String(d.sketchIndex)}
        data-model-dim-label={d.label}
        data-model-dim-param={d.boundParameter ?? undefined}
        data-model-dim-expr={d.expr ?? undefined}
        data-dim-ref-source={`model:${d.id}`}
        onPointerDown={e => {
          e.stopPropagation();
          if (hasActiveExpressionEditor(`model:${d.id}`)) e.preventDefault();
        }}
        onMouseDown={e => {
          e.stopPropagation();
          if (hasActiveExpressionEditor(`model:${d.id}`)) e.preventDefault();
        }}
        onClick={e => {
          e.stopPropagation();
          e.preventDefault();
          if (tryInsertDimensionReference({
            sourceId: `model:${d.id}`,
            symbol: d.boundParameter ?? null,
            value: d.value,
            unitKind: d.kind,
            dependsOnParameters: d.dependsOn,
            payload: { sketchIndex: d.sketchIndex, key: d.key },
          })) {
            return;
          }
          props.onOpenModelDim?.(d);
        }}
        onDoubleClick={e => {
          e.stopPropagation();
          e.preventDefault();
          if (hasActiveExpressionEditor(`model:${d.id}`)) return;
          props.onOpenModelDim?.(d);
        }}
      >
        <rect
          className="dim-chip"
          x={chipX - chipW / 2}
          y={chipY - chipH / 2}
          width={chipW}
          height={chipH}
          rx={5}
          strokeWidth={1.3}
        />
        <text
          className="dim-text"
          x={chipX}
          y={chipY + 4}
          fontSize={12}
          textAnchor="middle"
        >
          {d.text}
        </text>
      </g>,
    );
  }
  // Collision-aware Contact Stop highlight and `0.00 mm Contact` badge (#1186).
  if (props.contactStopFeedback && !sk) {
    items.push(...contactStopMarks(props.contactStopFeedback, projector(), w, h));
  }
}

export interface BuildTnpAndReviewOverlaysArgs {
  props: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  cam: OrbitCamera;
  c: HTMLCanvasElement;
  w: number;
  h: number;
  items: React.ReactNode[];
}

export function buildTnpReviewAndTriadOverlays({
  props,
  propsRef,
  cam,
  c,
  w,
  h,
  items,
}: BuildTnpAndReviewOverlaysArgs): { basis: ReturnType<OrbitCamera['basis']>; isQuadSplit: boolean } {
  const sk = props.sketch;
  // 3D TNP broken/candidate topological reference ghost highlight & 1-click Re-Attach overlay (#1122)
  if (!sk && props.tnpGhostTargets?.length && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
    for (const ghostTarget of props.tnpGhostTargets) {
      const strokeColor =
        ghostTarget.tone === 'candidate-active'
          ? '#38bdf8'
          : ghostTarget.tone === 'auto-healed'
            ? '#2dd4bf'
            : '#f59e0b';
      const haloColor =
        ghostTarget.tone === 'candidate-active'
          ? 'rgba(56, 189, 248, 0.32)'
          : ghostTarget.tone === 'auto-healed'
            ? 'rgba(45, 212, 191, 0.28)'
            : 'rgba(245, 158, 11, 0.34)';
      const projectedLines: React.ReactNode[] = [];
      for (let sIdx = 0; sIdx < ghostTarget.segments.length; sIdx++) {
        const [p0, p1] = ghostTarget.segments[sIdx]!;
        const c0 = cam.project([p0[0], p0[1], p0[2]], w, h);
        const c1 = cam.project([p1[0], p1[1], p1[2]], w, h);
        if (!Number.isFinite(c0[0]) || !Number.isFinite(c0[1]) || !Number.isFinite(c1[0]) || !Number.isFinite(c1[1])) {
          continue;
        }
        projectedLines.push(
          <line
            key={`halo-${sIdx}`}
            x1={c0[0]}
            y1={c0[1]}
            x2={c1[0]}
            y2={c1[1]}
            stroke={haloColor}
            strokeWidth={ghostTarget.isPrimary ? 7 : 5}
            strokeLinecap="round"
          />,
          <line
            key={`dash-${sIdx}`}
            x1={c0[0]}
            y1={c0[1]}
            x2={c1[0]}
            y2={c1[1]}
            stroke={strokeColor}
            strokeWidth={ghostTarget.isPrimary ? 2.6 : 1.9}
            strokeDasharray="6 4"
            strokeLinecap="round"
          />,
        );
      }
      const anchorProj = cam.project(
        [ghostTarget.anchor[0], ghostTarget.anchor[1], ghostTarget.anchor[2]],
        w,
        h,
      );
      const anchorOnScreen =
        Number.isFinite(anchorProj[0]) &&
        Number.isFinite(anchorProj[1]) &&
        anchorProj[0] >= -32 &&
        anchorProj[0] <= w + 32 &&
        anchorProj[1] >= -32 &&
        anchorProj[1] <= h + 32;
      const badgeText = `${ghostTarget.featureLabel} → ${ghostTarget.candidateLabel}`;
      const badgeWidth = Math.min(260, Math.max(108, badgeText.length * 6.8 + 24));
      const bx = anchorOnScreen ? Math.max(12, Math.min(w - badgeWidth - 12, anchorProj[0] + 12)) : 0;
      const by = anchorOnScreen ? Math.max(12, Math.min(h - 36, anchorProj[1] - 26)) : 0;
      items.push(
        <g
          key={`tnp-ghost-${ghostTarget.id}`}
          className="vp-tnp-ghost"
          data-tnp-ghost-highlight={ghostTarget.id}
          data-tnp-ghost-tone={ghostTarget.tone}
        >
          <g style={{ pointerEvents: 'none' }}>{projectedLines}</g>
          {anchorOnScreen && (
            <>
              <circle
                cx={anchorProj[0]}
                cy={anchorProj[1]}
                r={ghostTarget.isPrimary ? 8 : 6}
                fill="none"
                stroke={strokeColor}
                strokeWidth={1.8}
                strokeDasharray="3 2"
                style={{ pointerEvents: 'none' }}
              />
              <circle
                cx={anchorProj[0]}
                cy={anchorProj[1]}
                r={3.2}
                fill={strokeColor}
                style={{ pointerEvents: 'none' }}
              />
              {ghostTarget.isPrimary && ghostTarget.reattachAction && props.onRebindTnpGhost && (
                <g
                  data-tnp-ghost-reattach={ghostTarget.candidateRef}
                  style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    props.onRebindTnpGhost?.(ghostTarget.reattachAction!);
                  }}
                >
                  <title>{badgeText}</title>
                  <rect
                    x={bx}
                    y={by}
                    width={badgeWidth}
                    height={22}
                    rx={6}
                    fill="#181b22"
                    fillOpacity={0.94}
                    stroke={strokeColor}
                    strokeWidth={1.3}
                  />
                  <text
                    x={bx + 9}
                    y={by + 14.5}
                    fill="#f1f5f9"
                    fontSize={11}
                    fontWeight={600}
                    fontFamily="system-ui, -apple-system, sans-serif"
                  >
                    {badgeText.length > 34 ? `${badgeText.slice(0, 33)}…` : badgeText}
                  </text>
                </g>
              )}
            </>
          )}
        </g>,
      );
    }
  }
  // 3D Spatial Review Pin markers projected onto the live viewport canvas (#87)
  if (!sk && props.reviewPins?.length && !(props.quadViewport && props.quadViewport.state.mode !== '1-up')) {
    for (const pin of props.reviewPins) {
      const pt = pin.anchor.point;
      const projected = cam.project([pt[0], pt[1], pt[2]], w, h);
      if (!Number.isFinite(projected[0]) || !Number.isFinite(projected[1])) continue;
      if (projected[0] < -24 || projected[0] > w + 24 || projected[1] < -24 || projected[1] > h + 24) continue;
      items.push(
        <g
          key={`review-pin-${pin.id}`}
          className={'vp-review-pin' + (pin.status === 'resolved' ? ' resolved' : '')}
          data-viewport-review-pin={String(pin.number)}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            props.onSelectReviewPin?.(pin);
          }}
        >
          <title>{`#${pin.number} (${pin.status}): ${pin.body}`}</title>
          <circle cx={projected[0]} cy={projected[1]} r={11} className="vp-review-pin-badge" />
          <text x={projected[0]} y={projected[1]} className="vp-review-pin-num">
            {pin.number}
          </text>
        </g>,
      );
    }
  }
  const isQuadSplit = Boolean(props.quadViewport && props.quadViewport.state.mode !== '1-up' && !sk && !props.render);
  // Axis triad, bottom-left, cleanly offset above the history bar, coordinate readout, and bottom-left status bar + CPU badge (#168, #964).
  // Hidden in Render workspace and Split Quad mode so views stay unobstructed.
  const basis = cam.basis();
  const { right, up } = basis;
  let triadBottomOffset = 184;
  const triadStage = c?.closest<HTMLElement>('.stage');
  const cornerLeftEl = triadStage?.querySelector<HTMLElement>('.corner-left');
  if (triadStage && cornerLeftEl) {
    const sr = triadStage.getBoundingClientRect();
    const cr = cornerLeftEl.getBoundingClientRect();
    if (cr.height > 0 && sr.height > 0) {
      const cornerOccupiedFromBottom = Math.max(0, sr.bottom - cr.top);
      triadBottomOffset = Math.max(triadBottomOffset, Math.ceil(cornerOccupiedFromBottom) + 40);
    }
  }
  const tx = 40, ty = Math.max(40, h - triadBottomOffset);
  if (!propsRef.current.render && !isQuadSplit) {
    ['#e5534b', '#57b26b', '#4f8ff7'].forEach((color, k) => {
      const a: Vec3 = [0, 0, 0]; a[k] = 1;
      const x = a[0] * right[0] + a[1] * right[1] + a[2] * right[2], y = -(a[0] * up[0] + a[1] * up[1] + a[2] * up[2]);
      items.push(<g key={'t' + k} className="vp-axis-triad" data-axis-triad={'XYZ'[k]}><line x1={tx} y1={ty} x2={tx + x * 20} y2={ty + y * 20} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
        <text x={tx + x * 27} y={ty + y * 27 + 3} fontSize={9} textAnchor="middle" fill={color} fontFamily="IBM Plex Mono">{'XYZ'[k]}</text></g>);
    });
  }
  return { basis, isQuadSplit };
}
