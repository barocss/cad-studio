import { useImperativeHandle } from 'react';
import type React from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { SketchPlane, SketchState } from '@barocss/cad-model/sketch';
import type { OrbitCamera } from '../camera';
import type { ThemeName, ViewBackend, ViewRenderer, ViewState } from '../renderer';
import type { HiddenCursorHit } from '../hiddenUnderCursor';
import { recordCanvas } from '../recordVideo';
import type {
  RendererInstancesState,
  ViewportHandle,
  ViewportLiveProps,
  ViewportProps,
} from './viewportTypes';
import { instanceDisplayStatus } from './viewportHelpers';

export interface UseViewportHandleApiArgs {
  ref: React.ForwardedRef<ViewportHandle>;
  sourceProps: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  camera: React.MutableRefObject<OrbitCamera>;
  renderer: React.MutableRefObject<ViewRenderer | null>;
  rendererInstances: React.MutableRefObject<RendererInstancesState | null>;
  backend: ViewBackend | null;
  theme: React.MutableRefObject<ThemeName>;
  setThemeName: React.Dispatch<React.SetStateAction<ThemeName>>;
  ao: React.MutableRefObject<boolean>;
  turning: React.MutableRefObject<number>;
  settle: React.MutableRefObject<number>;
  animating: React.MutableRefObject<boolean>;
  frameCostOn: React.MutableRefObject<boolean>;
  focusPick: React.MutableRefObject<((focus: number | null) => void) | null>;
  setPickingFocus: React.Dispatch<React.SetStateAction<boolean>>;
  finishFocusPick: (focus: number | null) => void;
  setOrthographic: (orthographic: boolean) => void;
  syncDisplayedBodies: (r: ViewRenderer, p?: ViewportLiveProps) => void;
  viewState: () => ViewState;
  boundsForFit: () => { min: Vec3; max: Vec3 } | null | undefined;
  fitBounds: (bounds: { min: Vec3; max: Vec3 }) => void;
  request: () => void;
  frameSketch: (min: [number, number], max: [number, number], plane: SketchPlane) => void;
  frameActiveSketch: (min: [number, number], max: [number, number], plane: SketchPlane) => boolean;
  faceActiveSketch: () => void;
  startSketchPrimitiveAt: (owner: SketchState, at: [number, number]) => boolean;
  findHiddenUnderCursor: () => HiddenCursorHit | null;
}

export function useViewportHandleApi({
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
  startSketchPrimitiveAt,
  findHiddenUnderCursor,
}: UseViewportHandleApiArgs): void {
  useImperativeHandle(ref, () => ({
    camera: camera.current,
    startSketchPrimitiveAt,
    fit(box) {
      propsRef.current.onUserCameraInteract?.();
      const r = renderer.current;
      if (r && !box && !sourceProps.printActive) {
        syncDisplayedBodies(r);
        const insts = propsRef.current.instances ?? [];
        if (rendererInstances.current?.renderer !== r || rendererInstances.current.instances !== insts) {
          r.setInstances?.(insts, propsRef.current.instanceSelection ?? []);
          rendererInstances.current = { renderer: r, instances: insts };
        }
        r.setInstanceTransforms?.(propsRef.current.instanceTransforms ?? null);
      }
      const b = sourceProps.printActive ? boundsForFit() : box ?? boundsForFit();
      if (b) fitBounds(b);
      request();
    },
    fitIfOffscreen(box, options) {
      const el = canvas.current;
      const checkBox = box ?? boundsForFit();
      if (!el || !checkBox) return false;
      const w = el.clientWidth, h = el.clientHeight;
      if (!(w > 0 && h > 0)) return false;
      const rightInset = Math.max(0, Math.min(w - 160, options?.rightInsetPx ?? 0));
      const safeW = Math.max(160, w - rightInset);
      camera.current.aspect = w / Math.max(1, h);
      const inFullView = camera.current.isBoundsInView(checkBox, w, h);
      const inSafeView = rightInset > 0
        ? (() => {
            // Ensure the preview box center projects strictly inside the unobstructed region [0, safeW].
            const cx = 0.5 * (checkBox.min[0] + checkBox.max[0]);
            const cy = 0.5 * (checkBox.min[1] + checkBox.max[1]);
            const cz = 0.5 * (checkBox.min[2] + checkBox.max[2]);
            const proj = camera.current.project([cx, cy, cz], w, h);
            return Boolean(proj && proj[0] >= 16 && proj[0] <= safeW - 16 && proj[1] >= 16 && proj[1] <= h - 16);
          })()
        : true;
      if (inFullView && inSafeView) return false;
      const sceneBounds = boundsForFit();
      const targetBounds = sceneBounds && box
        ? {
            min: [
              Math.min(sceneBounds.min[0], box.min[0]),
              Math.min(sceneBounds.min[1], box.min[1]),
              Math.min(sceneBounds.min[2], box.min[2]),
            ] as Vec3,
            max: [
              Math.max(sceneBounds.max[0], box.max[0]),
              Math.max(sceneBounds.max[1], box.max[1]),
              Math.max(sceneBounds.max[2], box.max[2]),
            ] as Vec3,
          }
        : sceneBounds ?? checkBox;
      propsRef.current.onUserCameraInteract?.();
      fitBounds(targetBounds);
      request();
      return true;
    },
    setView(name) {
      ++turning.current;
      propsRef.current.onUserCameraInteract?.();
      propsRef.current.onHoverScalar?.(null);
      camera.current.setView(name);
      const bounds = boundsForFit();
      if (bounds) fitBounds(bounds);
      request();
    },
    frameSketch,
    frameActiveSketch,
    faceActiveSketch,
    toggleOrtho() { propsRef.current.onUserCameraInteract?.(); setOrthographic(!camera.current.ortho); request(); return camera.current.ortho; },
    getDisplayModeStatus() {
      const status = renderer.current?.getDisplayModeStatus?.() ?? null;
      return instanceDisplayStatus(status, renderer.current, !!propsRef.current.instances?.length);
    },
    setTheme(name) { theme.current = name; setThemeName(name); renderer.current?.setTheme(name); request(); },
    setAo(on) { ao.current = on; if (renderer.current) renderer.current.aoEnabled = on; request(); },
    setRenderStyle(style) { if (renderer.current) { renderer.current.renderStyle = style; request(); } },
    getRenderStyle() { return renderer.current?.renderStyle ?? 'cad'; },
    capture() {
      const r = renderer.current;
      if (!r?.capture) return Promise.resolve(null);
      r.render(camera.current, viewState());
      return r.capture();
    },
    async createRenderPathTrace(options) {
      const r = renderer.current, c = canvas.current;
      const allowOutside = Boolean(options?.allowOutsideRenderWorkspace);
      if ((!allowOutside && !propsRef.current.render) || !r?.createPathTrace || !c) {
        throw new Error(allowOutside ? 'Path tracing needs WebGPU.' : 'Path tracing needs the Render workspace and WebGPU.');
      }
      r.render(camera.current, viewState());
      const requestedWidth = typeof options?.width === 'number' && Number.isFinite(options.width)
        ? Math.max(320, Math.min(1280, Math.round(options.width)))
        : 640;
      const height = Math.max(1, Math.round(requestedWidth * c.clientHeight / Math.max(1, c.clientWidth)));
      const bounces = typeof options?.bounces === 'number' && Number.isFinite(options.bounces)
        ? Math.max(1, Math.min(8, Math.round(options.bounces)))
        : undefined;
      const session = await r.createPathTrace(camera.current, {
        width: requestedWidth,
        height,
        ...(bounces !== undefined ? { bounces } : {}),
        temporalReprojection: options?.temporalReprojection ?? true,
      });
      if (renderer.current !== r || (!allowOutside && !propsRef.current.render)) {
        session.dispose();
        throw new Error(allowOutside ? 'The viewport closed before path tracing was ready.' : 'The Render workspace closed before the still was ready.');
      }
      return session;
    },
    async syncRenderPathTraceCamera(session) {
      const r = renderer.current;
      if (!r?.syncPathTraceCamera) return;
      await r.syncPathTraceCamera(session, camera.current);
    },
    meshAssemblyGpuDrivenStats() {
      return renderer.current?.meshAssemblyGpuDrivenStats?.() ?? null;
    },
    recordVideo(count, fps, draw, postDraw) { return recordCanvas(canvas.current!, count, fps, draw, request, renderer.current?.drawNow ? () => renderer.current?.drawNow?.() : undefined, postDraw); },
    pickRenderFocus(done) {
      finishFocusPick(null);
      if (!propsRef.current.render || propsRef.current.sketch || !renderer.current?.pickSurfacePoint) { done(null); return () => undefined; }
      focusPick.current = done; setPickingFocus(true);
      return () => { if (focusPick.current === done) finishFocusPick(null); };
    },
    getCamera() { const c = camera.current; return { target: [...c.target] as [number, number, number], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }; },
    setCamera(v) { ++turning.current; const c = camera.current; c.target = [...v.target] as Vec3; c.distance = v.distance; c.yaw = v.yaw; c.pitch = v.pitch; c.roll = 0; c.fovY = v.fovY; setOrthographic(v.ortho); request(); },
    setAnimating(active) {
      animating.current = active;
      const r = renderer.current;
      if (!r) return;
      window.clearTimeout(settle.current);
      if (r.interacting !== active) {
        r.interacting = active;
        if (!active) request();
      }
    },
    get backend() { return backend; },
    overlayLines() { return renderer.current?.overlayLines?.() ?? {}; },
    overlayTexts() { return renderer.current?.overlayTexts?.() ?? {}; },
    computeDevice() { return renderer.current?.computeDevice?.() ?? null; },
    trackFrameCost(on) { frameCostOn.current = on; renderer.current?.trackFrameCost(on); request(); },
    frameCosts() { return renderer.current?.frameCosts() ?? {}; },
    findHiddenUnderCursor,
  }));
}
