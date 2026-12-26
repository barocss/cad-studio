import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { BoundedDisplayMesh, CylinderDisplayTier } from '@barocss/cad-model/engine';
import { isDefaultPlane } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../camera';
import { Renderer, type EdgeRef, type ThemeName, type ViewBackend, type ViewRenderer, type ViewState } from '../renderer';
import { GpuRenderer } from '../gpuRenderer';
import type { PeekHiddenTarget } from '../viewportSceneShared';
import { viewportRecoveryHost } from '../viewportRecovery';
import { directBezierDisplay } from '../directBezierDisplay';
import { orthographicSketchScale } from '../sketchOutlinePick';
import { sweepCylinderScale } from '../cylinderProjection';
import { copyInspectionCamera } from '../../app/namedInspection';
import { pmiFacingKey, pmiLabels } from '../pmiGeometry';
import type { PmiGpuCommit } from '../pmiGpuBounds';
import { getVisiblePanes, type ViewportPaneProjection } from '../quadViewportLayout';
import type { PaneCameraGesture } from '../../ui/QuadViewportOverlay';
import { DEFAULT_SIX_DOF_PREFERENCES } from '../navigationPreferences';
import { publishSixDofRuntimeStatus, registerSixDofWebHidRequester } from '../sixDofStatusStore';
import type { StudioSixDofController } from '../sixDofViewportController';
import type { ViewportHover } from '../viewportPointerInput';
import type {
  FrameTicker,
  RendererInstancesState,
  SelectedBandRailState,
  UploadedBodiesState,
  UploadedDirectState,
  ViewportLiveProps,
  ViewportProps,
} from './viewportTypes';
import {
  bumpTicker,
  displayModeScope,
  NO_BODIES,
  NO_DIRECT,
  NO_DIRECT_SELECTION,
} from './viewportHelpers';

export interface UseViewportRendererArgs {
  canvas: React.RefObject<HTMLCanvasElement | null>;
  camera: React.MutableRefObject<OrbitCamera>;
  props: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  ticker: FrameTicker;
  hover: React.MutableRefObject<ViewportHover>;
  theme: React.MutableRefObject<ThemeName>;
  ao: React.MutableRefObject<boolean>;
  frameCostOn: React.MutableRefObject<boolean>;
  turning: React.MutableRefObject<number>;
  settle: React.MutableRefObject<number>;
  animating: React.MutableRefObject<boolean>;
  gizmoInteracting: React.MutableRefObject<boolean>;
  requestRef: React.MutableRefObject<() => void>;
  getDragModeRef: React.MutableRefObject<() => string | null>;
  setOrthographic: (orthographic: boolean) => void;
  pmiGpuCommit: React.MutableRefObject<PmiGpuCommit | null>;
  composeArcSweepExterior: (mesh: BodyResult['mesh']) => BodyResult['mesh'];
}

export function useViewportRenderer({
  canvas,
  camera,
  props,
  propsRef,
  ticker,
  hover,
  theme,
  ao,
  frameCostOn,
  turning,
  settle,
  animating,
  gizmoInteracting,
  requestRef,
  getDragModeRef,
  setOrthographic,
  pmiGpuCommit,
  composeArcSweepExterior,
}: UseViewportRendererArgs) {
  const renderer = useRef<ViewRenderer | null>(null);
  const [backend, setBackend] = useState<ViewBackend | null>(null);
  const [startupBackend, setStartupBackend] = useState<ViewBackend>(() => {
    const asked = new URLSearchParams(location.search).get('renderer');
    return asked === 'cpu' ? 'cpu' : asked === 'webgl2' || !('gpu' in navigator) ? 'webgl2' : 'webgpu';
  });
  const [error, setError] = useState<string | null>(null);

  const frame = useRef(0);
  const rendererBodies = useRef<BodyResult[]>(NO_BODIES);
  const uploadedBodies = useRef<UploadedBodiesState | null>(null);
  const uploadedDirect = useRef<UploadedDirectState | null>(null);
  const selectedBandRail = useRef<SelectedBandRailState | null>(null);
  const rendererInstances = useRef<RendererInstancesState | null>(null);

  const setGizmoInteracting = (active: boolean) => {
    if (gizmoInteracting.current === active) return;
    gizmoInteracting.current = active;
    if (renderer.current) {
      renderer.current.interacting = active || animating.current;
    }
  };

  // While the camera moves (orbit, pan, zoom), frames leave out ambient occlusion; 180 ms after the last
  // move a full frame is drawn with it, the same as before. (One function, kept for the component's life.)
  const moving = useRef(() => {
    ++turning.current;
    propsRef.current.onUserCameraInteract?.();
    const r = renderer.current; if (!r) return;
    r.interacting = true; window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (renderer.current) {
        renderer.current.interacting = animating.current;
        if (!animating.current) requestRef.current();
      }
    }, 180);
  });

  // (R1b: the bodies' offsets made once for the transforms or offsets they come from — viewState runs in each frame and hover.)
  const offsetsMemo = useRef<{ from: unknown; map: ViewState['offsets'] } | null>(null);
  const offsetsOf = (p: ViewportProps): ViewState['offsets'] => {
    const from = p.transforms ?? p.offsets, had = offsetsMemo.current;
    if (had && had.from === from) return had.map;
    const map = p.transforms ? new Map([...p.transforms].map(([k, m]) => [k, [m[12], m[13], m[14]] as Vec3])) : p.offsets ?? new Map();
    offsetsMemo.current = { from, map };
    return map;
  };

  const bandRail = (hit: EdgeRef | null) => {
    const upload = uploadedBodies.current, p = propsRef.current;
    if (!hit || !p.bandRailPicking || p.modelUnavailable || p.pickFilter === 'face' || p.pickFilter === 'body' || upload?.source !== p.bodies
      || upload.index !== hit.body || upload.bodies === upload.source || p.hiddenBodies?.has(hit.body)) return undefined;
    return upload.source[hit.body]?.mesh.bandDetail?.rails[hit.edge];
  };

  const readSelectedBandRail = () => {
    const selected = selectedBandRail.current, p = propsRef.current;
    return selected && selected.selection === p.selection && p.bodies[selected.hit.body]?.mesh === selected.mesh && bandRail(selected.hit)
      ? selected.hit : null;
  };

  const renderedEdgeSelection = () => {
    const rail = readSelectedBandRail();
    return rail ? [rail] : propsRef.current.selection.edges;
  };

  const selectBandRail = (hit: EdgeRef | null) => {
    const rail = bandRail(hit), p = propsRef.current;
    if (!hit || !rail) {
      if (selectedBandRail.current) { selectedBandRail.current = null; requestRef.current(); }
      return false;
    }
    const mesh = p.bodies[hit.body]?.mesh;
    if (!mesh) {
      if (selectedBandRail.current) { selectedBandRail.current = null; requestRef.current(); }
      return false;
    }
    selectedBandRail.current = { hit, mesh, selection: p.selection };
    requestRef.current();
    return true;
  };

  const viewState = (): ViewState => {
    const p = propsRef.current;
    const so = p.modelUnavailable ? null : p.selectOtherPreview ?? null;
    const soPeek: PeekHiddenTarget | null | undefined = so && (so.hidden || so.ghost) && so.bodyIndex !== undefined && so.bodyKey
      ? (so.kind === 'instance-face' && so.instanceId
          ? { kind: 'instance-body', instanceId: so.instanceId, bodyIndex: so.bodyIndex, bodyKey: so.bodyKey, state: so.hidden ? 'hidden' : 'ghost' }
          : { kind: 'body', bodyIndex: so.bodyIndex, bodyKey: so.bodyKey, state: so.hidden ? 'hidden' : 'ghost' })
      : p.peekTarget;
    return {
      displayMode: p.displayMode,
      displayModeUnsupported: displayModeScope(p),
      showMeshWireframe: p.showMeshWireframe ?? true,
      // Suppress the 3D XY world floor grid when sketching on a non-default plane (XZ/YZ/face):
      // viewing the XY floor edge-on projects a dense horizontal band across the canvas center (#583).
      showGrid: (p.showGrid ?? true) && !(p.sketch && !isDefaultPlane(p.sketch.plane)),
      gridUnit: p.units === 'inch' ? 'inch' : 'mm',
      meshBodyKeys: p.meshBodyKeys,
      isolatedInstances: displayModeScope(p) ? undefined : p.isolatedInstances,
      isolatedBodies: displayModeScope(p) ? undefined : p.isolatedBodies,
      isolationContextMode: p.isolationContextMode,
      peekTarget: soPeek,
      hoverFace: p.modelUnavailable || gizmoInteracting.current ? null : so && !so.hidden && so.kind === 'face' && so.bodyIndex !== undefined && so.faceIndex !== undefined ? { body: so.bodyIndex, face: so.faceIndex } : hover.current.face,
      hoverEdge: p.modelUnavailable || gizmoInteracting.current ? null : so && !so.hidden && so.kind === 'edge' && so.bodyIndex !== undefined && so.edgeIndex !== undefined ? { body: so.bodyIndex, edge: so.edgeIndex } : hover.current.edge,
      selectedFaces: p.selection.faces, selectedEdges: renderedEdgeSelection(), selectedBodies: p.selection.bodies,
      // (Both renderers draw a dragged body by its matrix, its turn too — G16 for WebGL2; the offsets keep its move.)
      offsets: offsetsOf(p),
      transforms: p.transforms ?? undefined, ghostBodies: p.ghost, bodyOpacities: p.bodyOpacities, bodyColors: p.bodyColors, bodyMaterials: p.bodyMaterials, bodyLookKeys: p.bodyLookKeys, faceColors: p.faceColors, hiddenBodies: p.hiddenBodies,
      hoverBody: p.modelUnavailable ? undefined : (so && !so.hidden && so.kind === 'body' && so.bodyIndex !== undefined ? so.bodyIndex : p.hoverBody ?? undefined),
    };
  };

  const syncDisplayedBodies = (r: ViewRenderer, p = propsRef.current) => {
    const source = p.bodies, view = canvas.current, cam = camera.current;
    let tier = -1, index = -1, packet: CylinderDisplayTier | BoundedDisplayMesh | undefined;
    const loft = source.length === 1 ? source[0]?.mesh?.loftDetail : undefined;
    const refined = source.length === 1 ? (loft && 'error' in loft ? loft : source[0]?.mesh?.arcSweepDetail) : undefined;
    const exterior = source.length === 1 && !refined && !!source[0]?.mesh?.arcSweepExteriorDetail;
    const cylinder = source.length === 1 ? source[0]?.mesh?.cylinderDetail : undefined;
    const ordinarySurfaceView = !p.render && !p.analysis && !p.scalarMaps?.length && !p.mould && !p.proposal && !p.sketch && !p.cage && !p.tool
      && !p.clip && !p.ghost.size && !p.instances?.length && !p.offsets?.size && !p.transforms?.size && !p.printActive && !p.camActive;
    const showSmoothTurns = ordinarySurfaceView && source.some(({ mesh }) => mesh.loftDetail && 'kind' in mesh.loftDetail);
    const cylinderZoomBranch = Boolean(view && (cylinder?.sweep
      ? !p.render && !p.analysis && !p.scalarMaps?.length && !p.mould && !p.proposal && !p.sketch && !p.cage && !p.tool
      : cam.ortho && Math.PI / 2 - cam.pitch < 0.001)
      && (p.displayMode ?? 'shaded-with-edges') === 'shaded-with-edges'
      && !displayModeScope(p) && !p.clip && !p.offsets?.size && !p.transforms?.size
      && !p.instances?.length && !p.ghost.size && !p.printActive && !p.camActive);
    if ((refined || exterior) && ordinarySurfaceView) {
      index = 0;
      tier = 0;
      packet = refined;
    } else if (cylinderZoomBranch) {
      const scale = cylinder?.sweep ? sweepCylinderScale(cam, view!.clientWidth, view!.clientHeight, cylinder.sweep)
        : orthographicSketchScale(cam, view!.clientWidth, view!.clientHeight);
      const bandIndex = !cylinder?.sweep && p.bandRailPicking && !p.modelUnavailable
        ? source.findIndex((body, i) => body.mesh.bandDetail && !p.hiddenBodies?.has(i)) : -1;
      const detail = bandIndex >= 0 ? source[bandIndex].mesh.bandDetail : cylinder;
      if (scale !== undefined && detail && (!cylinder || cylinder.baseChordErrorMM * scale > 0.25)) {
        index = bandIndex >= 0 ? bandIndex : 0;
        const found = detail.tiers.findIndex(candidate => candidate.chordErrorMM * scale <= 0.25);
        tier = found >= 0 ? found : detail.tiers.length - 1;
        packet = detail.tiers[tier];
      }
    }
    const allowSmooth = !p.analysis && !p.scalarMaps?.length && !p.mould && !p.cage;
    const smoothFor = (body: BodyResult, i: number) => {
      if (!allowSmooth || i === index) return undefined;
      if (body.mesh.smoothDetail) return body.mesh.smoothDetail;
      // #1498: Keep 3-section Smooth Loft detail mesh active during live preview (when p.ghost.size > 0 or multi-body).
      if (body.mesh.loftDetail && !p.render && !p.sketch && !p.clip) return body.mesh.loftDetail;
      if (!cylinderZoomBranch && body.mesh.cylinderDetail?.tiers.length) {
        return body.mesh.cylinderDetail.tiers[body.mesh.cylinderDetail.tiers.length - 1];
      }
      return undefined;
    };
    const smoothDisplayKey = allowSmooth
      ? source.map((body, i) => (smoothFor(body, i) ? '1' : '0')).join('')
      : '';
    const hasSmoothDisplay = smoothDisplayKey.includes('1');
    const current = uploadedBodies.current;
    if (current?.renderer === r && current.source === source && current.index === index && current.tier === tier
      && current.showSmoothTurns === showSmoothTurns && current.smoothDisplayKey === smoothDisplayKey) {
      if (selectedBandRail.current && !readSelectedBandRail()) selectedBandRail.current = null;
      return;
    }
    const bodies = index < 0 && !showSmoothTurns && !hasSmoothDisplay ? source : source.map((body, i) => {
      const turn = body.mesh.loftDetail;
      if (showSmoothTurns && turn && 'kind' in turn) return { ...body, mesh: { ...body.mesh, ...turn } };
      if (i === index) {
        const mesh = packet ? { ...body.mesh, ...packet } : composeArcSweepExterior(body.mesh);
        return mesh === body.mesh ? body : { ...body, mesh };
      }
      const smooth = smoothFor(body, i);
      return smooth ? { ...body, mesh: { ...body.mesh, ...smooth } } : body;
    });
    const previousEdge = hover.current.edge;
    const priorRail = previousEdge && current?.index === previousEdge.body && current.bodies !== current.source
      && current.source[previousEdge.body]?.mesh.bandDetail?.rails[previousEdge.edge];
    r.setBodies(bodies);
    rendererBodies.current = source;
    uploadedBodies.current = { renderer: r, source, bodies, index, tier, showSmoothTurns, smoothDisplayKey };
    if (selectedBandRail.current && !readSelectedBandRail()) selectedBandRail.current = null;
    if (priorRail && !bandRail(hover.current.edge)) hover.current = { ...hover.current, edge: null };
    r.setState(viewState());
  };

  const syncDirect = (r: ViewRenderer, p = propsRef.current) => {
    const view = canvas.current;
    const scale = view && !p.sketch ? orthographicSketchScale(camera.current, view.clientWidth, view.clientHeight) : undefined;
    const items = directBezierDisplay(p.direct ?? NO_DIRECT, scale), selected = p.directSelection ?? NO_DIRECT_SELECTION;
    const previous = uploadedDirect.current;
    if (previous?.renderer === r && previous.items === items && previous.selected === selected) return;
    r.setDirect?.(items, selected);
    uploadedDirect.current = { renderer: r, items, selected };
  };

  // (R1: which texts face the eye is checked in each frame — it was in each render, the viewport rendering every frame.)
  const pmiFacing = useRef('');
  const applyPmiLabels = () => {
    const r = renderer.current, p = propsRef.current; if (!r?.setOverlayLabels) return;
    const forward = camera.current.basis().forward;
    pmiFacing.current = p.annotations?.length ? pmiFacingKey(p.annotations, forward) : '';
    const l = p.annotations?.length ? pmiLabels(p.annotations, forward, p.annotationSelected ?? null) : null;
    r.setOverlayLabels('pmi:text', l?.plain.labels.length ? l.plain : null); r.setOverlayLabels('pmi:text:selected', l?.selected ?? null);
    pmiGpuCommit.current = l && p.annotations && canvas.current ? { items: p.annotations, selected: p.annotationSelected ?? null, renderer: r, canvas: canvas.current, facingKey: pmiFacing.current, owners: l.owners } : null;
  };

  const paneCamerasRef = useRef<Map<string, {
    cam: OrbitCamera;
    projection: ViewportPaneProjection;
    ortho: boolean;
    boundsKey: string;
    userMoved: boolean;
  }>>(new Map());
  const paneCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const ensurePaneCamera = useCallback((
    paneId: string,
    projection: ViewportPaneProjection,
    ortho: boolean,
    cssW: number,
    cssH: number,
  ): OrbitCamera => {
    const bounds = renderer.current?.bounds();
    const boundsKey = bounds
      ? `${bounds.min.map(v => v.toFixed(1)).join(',')}|${bounds.max.map(v => v.toFixed(1)).join(',')}`
      : 'default';
    const existing = paneCamerasRef.current.get(paneId);
    if (
      existing &&
      existing.projection === projection &&
      existing.ortho === ortho &&
      (existing.userMoved || existing.boundsKey === boundsKey)
    ) {
      existing.cam.aspect = cssW / Math.max(1, cssH);
      return existing.cam;
    }
    const cam = new OrbitCamera();
    cam.aspect = cssW / Math.max(1, cssH);
    cam.ortho = ortho;
    cam.setView(projection === 'perspective' ? 'iso' : projection);
    if (bounds) {
      cam.fit(bounds.min, bounds.max);
    } else {
      cam.target = [...camera.current.target] as Vec3;
      cam.distance = camera.current.distance;
    }
    paneCamerasRef.current.set(paneId, {
      cam,
      projection,
      ortho,
      boundsKey,
      userMoved: false,
    });
    return cam;
  }, [camera]);

  const handleRegisterPaneCanvas = useCallback((paneId: string, el: HTMLCanvasElement | null) => {
    if (el) {
      paneCanvasesRef.current.set(paneId, el);
      requestRef.current();
    } else {
      paneCanvasesRef.current.delete(paneId);
    }
  }, [requestRef]);

  const handleResetPaneCamera = useCallback((paneId: string) => {
    paneCamerasRef.current.delete(paneId);
    requestRef.current();
  }, [requestRef]);

  const handlePaneCameraGesture = useCallback((paneId: string, gesture: PaneCameraGesture) => {
    const entry = paneCamerasRef.current.get(paneId);
    if (!entry) return;
    entry.userMoved = true;
    if (gesture.kind === 'orbit') {
      entry.cam.orbit(gesture.dx, gesture.dy);
    } else if (gesture.kind === 'pan') {
      entry.cam.pan(gesture.dx, gesture.dy, Math.max(1, gesture.height));
    } else if (gesture.kind === 'zoom') {
      entry.cam.zoom(gesture.factor ?? 1, gesture.ndcX ?? 0, gesture.ndcY ?? 0);
    }
    requestRef.current();
  }, [requestRef]);

  const projectWorldInPane = useCallback((
    paneId: string,
    worldPt: readonly [number, number, number],
    width: number,
    height: number,
  ): readonly [number, number] | null => {
    const entry = paneCamerasRef.current.get(paneId);
    if (!entry) return null;
    const [x, y] = entry.cam.project([worldPt[0], worldPt[1], worldPt[2]], width, height);
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] as const : null;
  }, []);

  const lastOrbitOverlayBump = useRef(0);
  const request = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const r = renderer.current; if (!r) return;
      // (The annotations' texts as facing the eye: set again in the frame which ones face it changes.)
      const p = propsRef.current;
      syncDisplayedBodies(r, p);
      syncDirect(r, p);
      if (p.annotations?.length && r.setOverlayLabels && pmiFacingKey(p.annotations, camera.current.basis().forward) !== pmiFacing.current) applyPmiLabels();
      const splitQuad = p.quadViewport && p.quadViewport.state.mode !== '1-up' && !p.sketch && !p.render && r.renderPaneToCanvas;
      if (splitQuad) {
        const vs = viewState();
        const visible = getVisiblePanes(p.quadViewport!.state);
        for (const pane of visible) {
          const targetCanvas = paneCanvasesRef.current.get(pane.id);
          if (!targetCanvas) continue;
          const pw = Math.max(1, targetCanvas.clientWidth);
          const ph = Math.max(1, targetCanvas.clientHeight);
          const paneCam = ensurePaneCamera(pane.id, pane.projection, pane.ortho, pw, ph);
          r.renderPaneToCanvas!(paneCam, vs, targetCanvas);
        }
      } else {
        r.render(camera.current, viewState());
      }
      if (p.onInspectionCamera) {
        const c = camera.current;
        p.onInspectionCamera({ target: [...c.target] as Vec3, distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho });
      }
      // During pure 3D camera Orbit/Pan/Zoom (no active sketch/gizmo/tool), keep WebGPU rendering at full
      // native rAF while throttling React SVG overlay reconciliation (triad + ViewCube) to ~30Hz (#168).
      const dragMode = getDragModeRef.current();
      const pureCameraMove =
        (dragMode === 'orbit' || dragMode === 'pan' || dragMode === 'zoom') &&
        !p.sketch &&
        !p.tool &&
        !p.handles?.length;
      if (pureCameraMove) {
        const now = performance.now();
        if (now - lastOrbitOverlayBump.current >= 32) {
          lastOrbitOverlayBump.current = now;
          bumpTicker(ticker);
        }
      } else {
        lastOrbitOverlayBump.current = 0;
        bumpTicker(ticker);
      }
    });
  };
  requestRef.current = request;

  /** Turns the camera (eased, about a quarter second, or instant under prefers-reduced-motion) to look at the target from direction `from`. */
  const lookFrom = (from: Vec3) => {
    propsRef.current.onUserCameraInteract?.();
    const c = camera.current, y0 = c.yaw, p0 = c.pitch;
    const { yaw: targetYaw, pitch } = OrbitCamera.resolveLookFromAngles(from);
    let dy = targetYaw - y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const t0 = performance.now(), id = ++turning.current, r0 = c.roll;
    const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reducedMotion()) {
      c.yaw = y0 + dy; c.pitch = pitch; c.roll = 0; request();
      return;
    }
    const step = () => {
      if (id !== turning.current) return;
      if (reducedMotion()) {
        c.yaw = y0 + dy; c.pitch = pitch; c.roll = 0; request();
        return;
      }
      const t = Math.min(1, (performance.now() - t0) / 260), e = 1 - (1 - t) ** 3;
      c.yaw = y0 + dy * e; c.pitch = p0 + (pitch - p0) * e; c.roll = r0 * (1 - e); request();
      if (t < 1) requestAnimationFrame(step);
    };
    step();
  };

  const inspectionApplied = useRef<object | null>(null);
  useLayoutEffect(() => {
    const transaction = props.inspectionTransaction, r = renderer.current;
    if (!transaction) {
      if (inspectionApplied.current && r) { r.setState(viewState()); request(); }
      inspectionApplied.current = null; return;
    }
    if (!r || inspectionApplied.current === transaction.token) return;
    const next = copyInspectionCamera(transaction.camera);
    if (!next) return; // App admits only validated camera transactions.
    ++turning.current; // A pending ViewCube animation must not overwrite this explicit action.
    const c = camera.current;
    c.target = [...next.target] as Vec3; c.distance = next.distance;
    c.yaw = next.yaw; c.pitch = next.pitch; c.fovY = next.fovY;
    setOrthographic(next.ortho);
    // Fit and pointer consumers see the same committed mask before the next event/frame.
    r.setState(viewState());
    inspectionApplied.current = transaction.token;
    request();
  }, [props.inspectionTransaction, backend]);

  useEffect(() => {
    const cam = camera.current;
    const nav = props.navigationPreferences;
    const nextFree = Boolean(nav?.freeOrbit);
    const keepHorizon = nav?.keepHorizonLevel ?? true;
    const prevFree = cam.freeOrbit;
    cam.freeOrbit = nextFree;
    cam.viewAngleLock = {
      yaw: Boolean(nav?.viewAngleLock?.yaw),
      pitch: Boolean(nav?.viewAngleLock?.pitch),
      roll: Boolean(nav?.viewAngleLock?.roll || keepHorizon),
    };
    if (prevFree && !nextFree) {
      cam.roll = 0;
      cam.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, cam.pitch));
    }
    if (keepHorizon) {
      cam.levelHorizon();
    }
    request();
  }, [
    props.navigationPreferences?.freeOrbit,
    props.navigationPreferences?.viewAngleLock,
    props.navigationPreferences?.keepHorizonLevel,
  ]);

  // Lazy-mount live 6-DoF controller (WebHID / OpenAxis) ONLY when enabled (#3876, #385).
  const sixDofControllerRef = useRef<StudioSixDofController | null>(null);
  const sixDofEnabled = Boolean(props.navigationPreferences?.sixDof?.enabled);
  const sixDofTransport = props.navigationPreferences?.sixDof?.transport ?? DEFAULT_SIX_DOF_PREFERENCES.transport;
  const sixDofOpenAxisUrl = props.navigationPreferences?.sixDof?.openAxisUrl ?? DEFAULT_SIX_DOF_PREFERENCES.openAxisUrl;
  const sixDofTransSens = props.navigationPreferences?.sixDof?.translationSensitivity ?? DEFAULT_SIX_DOF_PREFERENCES.translationSensitivity;
  const sixDofRotSens = props.navigationPreferences?.sixDof?.rotationSensitivity ?? DEFAULT_SIX_DOF_PREFERENCES.rotationSensitivity;
  const sixDofDeadzone = props.navigationPreferences?.sixDof?.deadzone ?? DEFAULT_SIX_DOF_PREFERENCES.deadzone;
  const sixDofInvertZoom = props.navigationPreferences?.sixDof?.invertZoom ?? DEFAULT_SIX_DOF_PREFERENCES.invertZoom;
  const sixDofKeepHorizon = props.navigationPreferences?.keepHorizonLevel ?? true;
  const sixDofStopZoom = props.navigationPreferences?.stopZoomAtModel ?? true;
  const sixDofFreeOrbit = Boolean(props.navigationPreferences?.freeOrbit);
  const sixDofLockYaw = Boolean(props.navigationPreferences?.viewAngleLock?.yaw);
  const sixDofLockPitch = Boolean(props.navigationPreferences?.viewAngleLock?.pitch);
  const sixDofLockRoll = Boolean(props.navigationPreferences?.viewAngleLock?.roll);

  useEffect(() => {
    if (!sixDofEnabled) {
      const existing = sixDofControllerRef.current;
      sixDofControllerRef.current = null;
      registerSixDofWebHidRequester(null);
      if (existing) void existing.dispose();
      publishSixDofRuntimeStatus({
        active: false,
        connectionState: 'idle',
        activeTransport: null,
        deviceCount: 0,
        activeDeviceName: null,
      });
      return;
    }

    const runtimeConfig = {
      sixDof: {
        enabled: true,
        transport: sixDofTransport,
        openAxisUrl: sixDofOpenAxisUrl,
        translationSensitivity: sixDofTransSens,
        rotationSensitivity: sixDofRotSens,
        deadzone: sixDofDeadzone,
        invertZoom: sixDofInvertZoom,
      },
      keepHorizonLevel: sixDofKeepHorizon,
      stopZoomAtModel: sixDofStopZoom,
      freeOrbit: sixDofFreeOrbit,
      viewAngleLock: { yaw: sixDofLockYaw, pitch: sixDofLockPitch, roll: sixDofLockRoll },
    };

    if (sixDofControllerRef.current) {
      sixDofControllerRef.current.updateConfig(runtimeConfig);
      return;
    }

    let cancelled = false;
    void import('../sixDofViewportController').then(({ createStudioSixDofController }) => {
      if (cancelled) return;
      const ctrl = createStudioSixDofController({
        host: {
          getCamera: () => camera.current,
          getViewportHeight: () => Math.max(1, canvas.current?.clientHeight ?? 600),
          pickCenterSurfaceDistance: () => {
            const c = canvas.current;
            const r = renderer.current;
            if (!c || !r) return null;
            const hit = r.pickSurfacePoint?.(c.clientWidth / 2, c.clientHeight / 2, camera.current);
            if (!hit) return null;
            const eye = camera.current.eye();
            return Math.hypot(hit[0] - eye[0], hit[1] - eye[1], hit[2] - eye[2]);
          },
          isSketchMode: () => Boolean(propsRef.current.sketch),
          isWindowFocused: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
          onCameraMoved: () => {
            moving.current();
            request();
          },
        },
        config: runtimeConfig,
        onStatusChange: status => publishSixDofRuntimeStatus(status),
      });
      sixDofControllerRef.current = ctrl;
      registerSixDofWebHidRequester(() => ctrl.requestWebHidDevice());
      publishSixDofRuntimeStatus(ctrl.getStatus());
    });

    return () => {
      cancelled = true;
    };
  }, [
    sixDofEnabled,
    sixDofTransport,
    sixDofOpenAxisUrl,
    sixDofTransSens,
    sixDofRotSens,
    sixDofDeadzone,
    sixDofInvertZoom,
    sixDofKeepHorizon,
    sixDofStopZoom,
    sixDofFreeOrbit,
    sixDofLockYaw,
    sixDofLockPitch,
    sixDofLockRoll,
  ]);

  useEffect(() => () => {
    const existing = sixDofControllerRef.current;
    sixDofControllerRef.current = null;
    registerSixDofWebHidRequester(null);
    if (existing) void existing.dispose();
  }, []);

  // WebGPU (the @barocss/gpu viewer) when the browser has it, else WebGL2, else the CPU software
  // renderer (#388); ?renderer=webgl2|cpu forces one of the fallbacks.
  useEffect(() => {
    const target = canvas.current!;
    let live = true, observer: ResizeObserver | null = null, recoveryOwner: object | null = null;
    let ownedRenderer: ViewRenderer | null = null;
    const start = (r: ViewRenderer, name: ViewBackend) => {
      if (!live) { r.dispose?.(); return; }
      const owner = recoveryOwner = {};
      ownedRenderer = renderer.current = r;
      r.setRecoveryHost?.(viewportRecoveryHost(() => live && recoveryOwner === owner, notice => propsRef.current.onRecoveryNotice?.(notice)));
      r.setTheme(theme.current); r.aoEnabled = ao.current; r.trackFrameCost(frameCostOn.current); r.setRequestHost?.(() => requestRef.current());
      observer = new ResizeObserver(request); observer.observe(target);
      setBackend(name);
    };
    if (startupBackend === 'webgpu') {
      void GpuRenderer.create(target).then(r => start(r, 'webgpu'), () => {
        // A canvas that has acquired a WebGPU context cannot acquire WebGL2.
        if (live) setStartupBackend('webgl2');
      });
    } else if (startupBackend === 'cpu') {
      void import('../cpuRenderer').then(({ CpuRenderer }) => {
        if (!live) return;
        try { start(new CpuRenderer(target), 'cpu'); } catch (e) { setError(String(e)); }
      }, e => { if (live) setError(String(e)); });
    } else {
      // A canvas that has acquired a WebGL2 context cannot acquire a 2D context, so the CPU
      // fallback needs a fresh canvas element swapped in for the failed one.
      try { start(new Renderer(target), 'webgl2'); } catch { if (live) setStartupBackend('cpu'); }
    }
    return () => {
      live = false; recoveryOwner = null; observer?.disconnect(); ownedRenderer?.dispose?.();
      if (renderer.current === ownedRenderer) renderer.current = null;
    };
  }, [startupBackend]);

  // A new pixel ratio (the window on another screen, the page zoomed) draws again at the new resolution.
  useEffect(() => {
    let query: MediaQueryList | null = null;
    const watch = () => { query?.removeEventListener('change', changed); query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); query.addEventListener('change', changed); };
    const changed = () => { watch(); request(); };
    watch(); addEventListener('resize', request);
    return () => { query?.removeEventListener('change', changed); removeEventListener('resize', request); };
  }, []);

  return {
    renderer,
    backend,
    startupBackend,
    error,
    rendererBodies,
    uploadedBodies,
    uploadedDirect,
    selectedBandRail,
    rendererInstances,
    setGizmoInteracting,
    moving,
    offsetsOf,
    bandRail,
    readSelectedBandRail,
    renderedEdgeSelection,
    selectBandRail,
    viewState,
    syncDisplayedBodies,
    syncDirect,
    applyPmiLabels,
    lookFrom,
    request,
    handleRegisterPaneCanvas,
    handleResetPaneCamera,
    handlePaneCameraGesture,
    projectWorldInPane,
  };
}
