import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, forwardRef, memo } from 'react';
import type { SketchShape } from '@barocss/cad-model/sketch';
import type { Vec3 } from '@barocss/cad-model/engine';
import { composeArcSweepExterior } from '@barocss/cad-model/engine/arcSweepExteriorDetail';
import { regionMesh } from '@barocss/cad-model/app/holeRegion';
import type { CageMode, CageSelection, StudioCage } from '@barocss/cad-model/subd/cageEdit';
import type { CageValidation } from '@barocss/cad';
import { countRender } from '../devRenders';
import { usePrintViewport } from './usePrintViewport';
import { useViewportSketchFraming } from './useViewportSketchFraming';
import { OrbitCamera } from './camera';
import { modelFitArea } from './modelFitArea';
import { mergeBounds } from '../skeleton/skeletonBounds';
import { boundsOfProfilesAndPlanes } from './viewportSceneShared';
import { printSceneBounds } from './printProjection';
import type { ThemeName } from './renderer';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { MeasureOverlay } from './measureOverlayModel';
import { useSketchLengthLabelLayout } from './sketchLengthLabelLayout';
import { useStoreValue } from '../state/valueStore';
import { useViewportPointerInput, type ViewportHover } from './viewportPointerInput';
import { DEFAULT_MOUSE_GESTURE_PREFERENCES } from './mouseGestureRing';
import { MouseGestureRingOverlay } from './MouseGestureRingOverlay';
import { pmiFacingKey } from './pmiGeometry';
import { pmiGpuTextBounds, type PmiGpuCommit } from './pmiGpuBounds';
import { pmiSvgCameraKey, pmiSvgTextBounds, type PmiSvgCommit } from './pmiSvgBounds';

import type { MeasureDriveEditState, ViewportHandle, ViewportLiveProps, ViewportProps } from './view/viewportTypes';
import { bumpTicker, FrameOverlay, frameTicker, NO_CONSTRAINT_INSPECTION } from './view/viewportHelpers';
import { useViewportRenderer } from './view/useViewportRenderer';
import { useViewportSceneSync } from './view/useViewportSceneSync';
import { useViewportOverlays } from './view/useViewportOverlays';
import { useViewportHandleApi } from './view/useViewportHandleApi';

export type { SketchTool, SketchShape, SketchAnchor, SketchState, Make } from '@barocss/cad-model/sketch';
export type { FeatureHandle, TransformGizmo } from './gizmo';
export { DRAG_TYPE, instancePickFields } from './viewportPointerInput';
export type {
  ViewportHandle,
  ViewportProps,
  Spot,
  FrameTriad,
  ToolView,
  ViewportTool,
} from './view/viewportTypes';
export {
  displayModeScope,
  snapshotInstanceIsolation,
  instanceDisplayStatus,
  frameAxisEnds,
} from './view/viewportHelpers';

export interface CageOverlay {
  cage: StudioCage; mode: CageMode; pickDepth?: 'front' | 'back'; sel: CageSelection; validation: CageValidation;
  /** Keep accumulating/toggling picks without holding Shift (#2003). */
  multiSelect?: boolean;
  /** Frozen influence weights for the active proportional gesture. */
  influence?: readonly number[];
  /** The mirrored half (drawn faint), when the cage is one half. */
  mirrored?: StudioCage | null;
}

import { lazyNamed } from '../app/resilientLazy';
const QuadViewportOverlay = lazyNamed(() => import('../ui/QuadViewportOverlay'), 'QuadViewportOverlay');

export const Viewport = memo(forwardRef<ViewportHandle, ViewportProps>(function Viewport(sourceProps, ref) {
  countRender('Viewport');
  const constraintInspection = useStoreValue(sourceProps.constraintInspection ?? NO_CONSTRAINT_INSPECTION);
  const props = usePrintViewport(sourceProps);
  const studioT = useStudioT();

  const [measureDriveEdit, setMeasureDriveEdit] = useState<MeasureDriveEditState | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // (O10: tracking asked for before the renderer is made applies to it once it is.)
  const frameCostOn = useRef(false);
  const resolveInitialTheme = (): ThemeName => {
    if (props.theme === 'light' || props.theme === 'dark') return props.theme;
    if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light') return 'light';
    return 'dark';
  };
  const theme = useRef<ThemeName>(resolveInitialTheme());
  const ao = useRef(true);
  /** The theme as state, for the overlay lines whose colour follows it (G7). */
  const [themeName, setThemeName] = useState<ThemeName>(resolveInitialTheme);
  const camera = useRef(new OrbitCamera());
  const hover = useRef<ViewportHover>({ face: null, edge: null });
  const turning = useRef(0);
  const settle = useRef(0);
  const animating = useRef(false);
  const gizmoInteracting = useRef(false);
  const requestRef = useRef<() => void>(() => undefined);
  const getDragModeRef = useRef<() => string | null>(() => null);
  const pmiSvgCommit = useRef<PmiSvgCommit | null>(null);
  const pmiGpuCommit = useRef<PmiGpuCommit | null>(null);
  const fitted = useRef(false);

  const ticker = useMemo(frameTicker, []);
  const redrawOverlay = useCallback(() => bumpTicker(ticker), [ticker]);
  const lengthLabelLayout = useSketchLengthLabelLayout(props.sketch, redrawOverlay);

  const nonPickableBodies = useMemo(() => {
    const hasIso = !!(props.isolatedInstances?.length || props.isolatedBodies?.size);
    if (!props.docGhostBodies?.size && !hasIso) return props.hiddenBodies;
    const out = new Set<number>(props.hiddenBodies ?? []);
    if (props.docGhostBodies) for (const i of props.docGhostBodies) out.add(i);
    if (hasIso) {
      for (let i = 0; i < props.bodies.length; i++) if (!props.isolatedBodies?.has(i)) out.add(i);
    }
    return out;
  }, [props.hiddenBodies, props.docGhostBodies, props.isolatedInstances, props.isolatedBodies, props.bodies.length]);

  const rawOnCommitDirect3dPullOutRef = useRef(props.onCommitDirect3dPullOut);
  rawOnCommitDirect3dPullOutRef.current = props.onCommitDirect3dPullOut;
  const handleCommitDirect3dPullOut = useCallback((
    session: Parameters<NonNullable<ViewportProps['onCommitDirect3dPullOut']>>[0],
    offsetVec: Vec3,
  ) => {
    const pinned = rawOnCommitDirect3dPullOutRef.current?.(session, offsetVec) ?? null;
    if (pinned && pinned.canDriveDistance && propsRef.current.onDrivePinnedMeasure) {
      const initial = pinned.expression
        ? `=${pinned.expression}`
        : String(Math.round(pinned.valueMm * 1000) / 1000);
      setMeasureDriveEdit({ key: `pinned:${pinned.id}`, draft: initial, error: null });
    }
    return pinned;
  }, []);

  const handleDimPullOutPlace = useCallback((dimKey: string, offsetPx: number, offsetMm: number, shape?: SketchShape) => {
    const bareKey = dimKey.startsWith('done:') ? dimKey.slice(dimKey.indexOf(':', 5) + 1) : dimKey;
    lengthLabelLayout.setKeyOffset?.(dimKey, offsetPx);
    if (bareKey !== dimKey) lengthLabelLayout.setKeyOffset?.(bareKey, offsetPx);
    if (shape?.kind === 'polygon' && /^len(\d+)$/.test(bareKey)) {
      const idx = Number(bareKey.slice(3));
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < shape.points.length) {
        lengthLabelLayout.setPolygonOffset?.(shape, idx, offsetMm);
      }
    }
    propsRef.current.onDimEdit?.(dimKey);
  }, [lengthLabelLayout]);

  const propsRef = useRef<ViewportLiveProps>({
    ...props,
    nonPickableBodies,
    onDimPullOutPlace: handleDimPullOutPlace,
    onCommitDirect3dPullOut: handleCommitDirect3dPullOut,
  });
  propsRef.current = {
    ...props,
    nonPickableBodies,
    onDimPullOutPlace: handleDimPullOutPlace,
    onCommitDirect3dPullOut: handleCommitDirect3dPullOut,
  };

  const setOrthographic = (orthographic: boolean) => {
    const c = camera.current;
    if (c.ortho === orthographic) return;
    propsRef.current.onHoverScalar?.(null);
    c.ortho = orthographic;
    propsRef.current.onProjectionChange?.(orthographic);
  };

  const focusPick = useRef<((focus: number | null) => void) | null>(null);
  const [pickingFocus, setPickingFocus] = useState(false);
  const finishFocusPick = (focus: number | null) => {
    const done = focusPick.current; focusPick.current = null; setPickingFocus(false);
    if (canvas.current) canvas.current.style.cursor = '';
    done?.(focus);
  };

  const fitBounds = (bounds: { min: Vec3; max: Vec3 }) => {
    const p = propsRef.current;
    p.onHoverScalar?.(null);
    const view = canvas.current, c = camera.current;
    if (!view) return;
    c.aspect = view.clientWidth / Math.max(1, view.clientHeight);
    const area = p.sketch || p.render || sourceProps.printActive || sourceProps.camActive ? undefined : modelFitArea(view);
    c.fit(bounds.min, bounds.max, area);
  };

  const {
    renderer,
    backend,
    startupBackend,
    error,
    rendererBodies,
    uploadedBodies,
    uploadedDirect,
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
  } = useViewportRenderer({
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
  });

  const input = useViewportPointerInput({
    canvas,
    camera,
    propsRef,
    rendering: {
      renderer,
      rendererBodies,
      rendererInstances,
      syncDisplayedBodies,
      syncDirect,
      isBandRail: hit => !!bandRail(hit),
      selectBandRail,
      request,
      requestRef,
      moving,
      setGizmoInteracting,
      viewState,
      hover,
      pmiTextBounds: () => {
        const r = renderer.current, c = canvas.current, items = propsRef.current.annotations;
        if (r?.setOverlayLabels) {
          if (!c || !items) return new Map();
          return pmiGpuTextBounds(
            pmiGpuCommit.current,
            {
              items,
              selected: propsRef.current.annotationSelected ?? null,
              renderer: r,
              canvas: c,
              facingKey: pmiFacingKey(items, camera.current.basis().forward),
            },
            key => r.overlayLabelBounds?.(key, camera.current) ?? null,
          );
        }
        if (!r || !c || !items) return new Map();
        return pmiSvgTextBounds(
          pmiSvgCommit.current,
          { items, renderer: r, canvas: c, cameraKey: pmiSvgCameraKey(camera.current, c) },
          camera.current,
        );
      },
      bodiesForMeshPicking: () => {
        const uploaded = uploadedBodies.current, source = propsRef.current.bodies;
        // The surface packets retain canonical selection indices. The sheet-band packet has its own rails.
        const mesh = source[0]?.mesh;
        if (uploaded?.source === source && (uploaded.showSmoothTurns || uploaded.smoothDisplayKey.includes('1') || mesh?.loftDetail || mesh?.arcSweepDetail || mesh?.arcSweepExteriorDetail)) return uploaded.bodies;
        return source;
      },
    },
    focus: { focusPick, finishFocusPick },
  });
  const { cancelGizmo } = input;
  const { drag } = input.overlay;
  getDragModeRef.current = () => drag.current.mode;

  const gizmoSessionKey = props.gizmo?.sessionKey, gizmoPresent = !!props.gizmo;
  useLayoutEffect(() => {
    const d = drag.current;
    if (d.mode === 'gizmo' && d.gizmo && (!gizmoPresent || !Object.is(gizmoSessionKey, d.sessionKey))) cancelGizmo('session-change');
    input.checkWorldAngleSource();
  }, [gizmoPresent, gizmoSessionKey, props.handles]);
  useEffect(() => () => cancelGizmo('unmount'), []);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    if (props.spacePanActive) {
      if (drag.current.mode !== 'pan') c.style.cursor = 'grab';
    } else if (c.style.cursor === 'grab' || c.style.cursor === 'grabbing') {
      c.style.cursor = '';
    }
  }, [props.spacePanActive]);
  const renderActive = !!props.render && !props.sketch;
  useEffect(() => {
    if (!renderActive) {
      const done = focusPick.current; focusPick.current = null; setPickingFocus(false);
      if (canvas.current) canvas.current.style.cursor = '';
      done?.(null);
    }
  }, [renderActive]);
  useEffect(() => () => { const done = focusPick.current; focusPick.current = null; done?.(null); }, []);
  useEffect(input.listenForSketchKeys, []);

  const activeMeasureOverlay: MeasureOverlay | null = props.measureOverlay
    ?? (props.measureLine
      ? { kind: 'distance', a: props.measureLine.a, b: props.measureLine.b, valueMm: 0, label: props.measureLine.label }
      : null);
  const measureOverlayKey = activeMeasureOverlay
    ? activeMeasureOverlay.kind === 'angle'
      ? `angle:${activeMeasureOverlay.vertex.join(',')}:${activeMeasureOverlay.label}`
      : `${activeMeasureOverlay.kind}:${activeMeasureOverlay.a.join(',')}:${activeMeasureOverlay.b.join(',')}:${activeMeasureOverlay.label}`
    : '';
  useEffect(() => {
    setMeasureDriveEdit(prev => (prev && !prev.key.startsWith('pinned:') && prev.key !== measureOverlayKey ? null : prev));
  }, [measureOverlayKey]);

  const boundsForFit = () => {
    const p = propsRef.current;
    if (sourceProps.printActive) {
      return sourceProps.printDisplay && printSceneBounds(sourceProps.bodies, sourceProps.printDisplay.summary.modelToBed, sourceProps.hiddenBodies);
    }
    const bodyBounds = renderer.current?.bounds(!p.sketch && !p.render && !sourceProps.camActive) ?? null;
    const skelBounds = !p.sketch ? (p.skeletonBounds ?? null) : null;
    const sketchPlaneBounds = !p.sketch
      ? boundsOfProfilesAndPlanes(p.profiles, bodyBounds ? undefined : p.constructionPlanes)
      : null;
    return mergeBounds(mergeBounds(bodyBounds, skelBounds), sketchPlaneBounds);
  };

  const { displayStatus, printError, camError } = useViewportSceneSync({
    sourceProps,
    props,
    propsRef,
    canvas,
    camera,
    renderer,
    backend,
    theme,
    themeName,
    setThemeName,
    frameCostOn,
    fitted,
    uploadedBodies,
    uploadedDirect,
    rendererInstances,
    request,
    requestRef,
    viewState,
    syncDisplayedBodies,
    syncDirect,
    applyPmiLabels,
    bandRail,
    readSelectedBandRail,
    boundsForFit,
    fitBounds,
    setOrthographic,
    measureOverlayKey,
    regionMesh,
  });

  const sketching = !!props.sketch;
  const { sketchRail, frameSketch, frameActiveSketch, faceActiveSketch } = useViewportSketchFraming(
    canvas,
    camera,
    sketching,
    props.sketch?.plane,
    () => propsRef.current.sketch?.plane,
    requestRef,
    Boolean(props.navigationPreferences?.autoLookAtSketch),
  );

  useViewportHandleApi({
    ref,
    sourceProps,
    propsRef,
    canvas,
    camera,
    renderer,
    rendererInstances,
    backend,
    theme,
    setThemeName,
    ao,
    turning,
    settle,
    animating,
    frameCostOn,
    focusPick,
    setPickingFocus,
    finishFocusPick,
    setOrthographic,
    syncDisplayedBodies,
    viewState,
    boundsForFit,
    fitBounds,
    request,
    frameSketch,
    frameActiveSketch,
    faceActiveSketch,
    startSketchPrimitiveAt: input.startSketchPrimitiveAt,
    findHiddenUnderCursor: input.findHiddenUnderCursor,
  });

  const sketchTool = props.sketch?.tool;
  useEffect(input.resetSketchTool, [sketchTool, !!props.sketch]);

  const { drawOverlay } = useViewportOverlays({
    sourceProps,
    props,
    propsRef,
    canvas,
    camera,
    renderer,
    themeName,
    studioT,
    constraintInspection,
    nonPickableBodies,
    sketchRail,
    lengthLabelLayout,
    pmiSvgCommit,
    hover,
    gizmoInteracting,
    turning,
    offsetsOf,
    renderedEdgeSelection,
    lookFrom,
    request,
    redrawOverlay,
    input,
    activeMeasureOverlay,
    measureOverlayKey,
    measureDriveEdit,
    setMeasureDriveEdit,
  });

  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  // Prevent macOS trackpad pinch (`ctrlKey` / `metaKey` wheel) from triggering browser page zoom (#128 / #378).
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el) return;
    const preventPinchBrowserZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    el.addEventListener('wheel', preventPinchBrowserZoom, { passive: false });
    return () => el.removeEventListener('wheel', preventPinchBrowserZoom);
  }, []);

  return (
    <div ref={viewportContainerRef} className="viewport" data-focus-scope="viewport" tabIndex={-1} data-renderer={backend ?? undefined} data-focus-picking={pickingFocus || undefined}
      data-drag-select-mode={props.dragSelectMode ?? 'box'}
      data-display-mode-requested={props.requestedDisplayMode ?? props.displayMode ?? 'shaded-with-edges'}
      data-display-mode-effective={displayStatus?.effective ?? props.displayMode ?? 'shaded-with-edges'}
      data-display-mode-supported={props.displayModeReason ? false : displayStatus?.supported}
      data-display-mode-reason={props.displayModeReason ?? displayStatus?.reason}
      {...input.placementHandlers}>
      <canvas key={startupBackend} ref={canvas} className="vp-canvas" {...input.canvasHandlers} aria-label="3D viewport. Right-drag to orbit, middle-drag to pan, wheel to zoom." />
      <FrameOverlay ticker={ticker} draw={drawOverlay} />
      {props.quadViewport && !props.sketch && !props.render && (
        <Suspense fallback={null}>
          <QuadViewportOverlay
            state={props.quadViewport.state}
            geometryBufferCount={props.quadViewport.geometryBufferCount}
            viewBackend={backend}
            onChangeState={props.quadViewport.onChangeState}
            onRegisterPaneCanvas={handleRegisterPaneCanvas}
            onPaneCameraGesture={handlePaneCameraGesture}
            onResetPaneCamera={handleResetPaneCamera}
            projectWorldInPane={projectWorldInPane}
          />
        </Suspense>
      )}
      {input.gestureRing && (
        <MouseGestureRingOverlay
          state={input.gestureRing}
          preferences={props.mouseGesturePreferences ?? DEFAULT_MOUSE_GESTURE_PREFERENCES}
          availability={props.gestureSlotAvailability}
          lastCommandLabel={props.gestureLastCommandLabel}
        />
      )}
      {props.curvatureProbe && props.curvatureProbe.screenX !== undefined && props.curvatureProbe.screenY !== undefined && !props.sketch && (
        <div
          data-curvature-probe="true"
          className="pointer-events-none absolute z-30 rounded-md border border-border/80 bg-popover/95 px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-md backdrop-blur-sm"
          style={{
            left: `${Math.min(Math.max(12, props.curvatureProbe.screenX + 16), Math.max(12, (canvas.current?.clientWidth ?? 800) - 210))}px`,
            top: `${Math.min(Math.max(12, props.curvatureProbe.screenY + 16), Math.max(12, (canvas.current?.clientHeight ?? 600) - 96))}px`,
          }}
        >
          <div className="mb-0.5 flex items-center justify-between gap-3 font-semibold">
            <span>{studioT('analysis.curvature.minRadius')}</span>
            <span className="mono text-primary">
              {props.curvatureProbe.minRadiusMm !== null
                ? `${props.curvatureProbe.minRadiusMm.toFixed(2)} mm`
                : studioT('analysis.curvature.flatRadius')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mono text-[10.5px] text-muted-foreground">
            <span>κ₁ {props.curvatureProbe.k1.toFixed(4)} mm⁻¹</span>
            <span>κ₂ {props.curvatureProbe.k2.toFixed(4)} mm⁻¹</span>
            <span>H {props.curvatureProbe.meanH.toFixed(4)} mm⁻¹</span>
            <span>K {props.curvatureProbe.gaussianK.toFixed(4)} mm⁻²</span>
          </div>
        </div>
      )}
      {error && <div className="vp-error" role="alert">{error}</div>}
      {printError && <div className="vp-error" role="alert">{printError}</div>}
      {camError && <div className="vp-error" role="alert">{camError}</div>}
    </div>
  );
}));
