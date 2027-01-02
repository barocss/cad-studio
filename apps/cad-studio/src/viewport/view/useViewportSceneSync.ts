import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { RenderCamera } from '@barocss/cad-model/doc';
import type { OrbitCamera } from '../camera';
import type {
  DisplayModeStatus,
  EdgeRef,
  ThemeName,
  ViewBackend,
  ViewRenderer,
  ViewState,
} from '../renderer';
import { GpuRenderer } from '../gpuRenderer';
import { analysisKeyOf } from '../analysis';
import { camStockBounds } from '../camOverlayGeometry';
import { pmiDrawings } from '../pmiGeometry';
import { printSceneBounds } from '../printProjection';
import { resolvePickPixel } from '../pickPixelCoords';
import { CAGE_LINE_KEYS, cageLines, cagePoints } from '../CageMarks';
import { buildInterferenceOverlaySegments } from '../../assembly/liveJointInterference';
import { shallowOverlayEqual } from '../../app/modelHash';
import type {
  FrameTriad,
  InstanceFace,
  RendererInstancesState,
  UploadedBodiesState,
  UploadedDirectState,
  ViewportLiveProps,
  ViewportProps,
} from './viewportTypes';
import {
  ACCENT_OF,
  BBOX_LOOK,
  boxSegments,
  chipLook,
  cloudPoints,
  displayModeScope,
  FRAME_AXES,
  FRAME_CHIP,
  frameAxisEnds,
  instanceDisplayStatus,
  isFarOverlay,
  polylineSegments,
  sameInstanceFaces,
  UNDERLAY_LOOK,
  UNDERLAY_TEXT_LOOK,
  underlayLabel,
} from './viewportHelpers';

export interface UseViewportSceneSyncArgs {
  sourceProps: ViewportProps;
  props: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  camera: React.MutableRefObject<OrbitCamera>;
  renderer: React.MutableRefObject<ViewRenderer | null>;
  backend: ViewBackend | null;
  theme: React.MutableRefObject<ThemeName>;
  themeName: ThemeName;
  setThemeName: React.Dispatch<React.SetStateAction<ThemeName>>;
  frameCostOn: React.MutableRefObject<boolean>;
  fitted: React.MutableRefObject<boolean>;
  uploadedBodies: React.MutableRefObject<UploadedBodiesState | null>;
  uploadedDirect: React.MutableRefObject<UploadedDirectState | null>;
  rendererInstances: React.MutableRefObject<RendererInstancesState | null>;
  request: () => void;
  requestRef: React.MutableRefObject<() => void>;
  viewState: () => ViewState;
  syncDisplayedBodies: (r: ViewRenderer, p?: ViewportLiveProps) => void;
  syncDirect: (r: ViewRenderer, p?: ViewportLiveProps) => void;
  applyPmiLabels: () => void;
  bandRail: (hit: EdgeRef | null) => { name: string } | undefined;
  readSelectedBandRail: () => EdgeRef | null;
  boundsForFit: () => { min: Vec3; max: Vec3 } | null | undefined;
  fitBounds: (bounds: { min: Vec3; max: Vec3 }) => void;
  setOrthographic: (orthographic: boolean) => void;
  measureOverlayKey: string;
  regionMesh: (regions: NonNullable<ViewportProps['regions']>) => NonNullable<Parameters<NonNullable<ViewRenderer['setRegions']>>[0]>;
}

export function useViewportSceneSync({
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
}: UseViewportSceneSyncArgs) {
  const [displayStatus, setDisplayStatus] = useState<DisplayModeStatus | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const printCamera = useRef<{ original: RenderCamera; summary: number | null } | null>(null);

  useEffect(() => {
    const r = renderer.current; if (!r) return;
    syncDisplayedBodies(r);
    if (!sourceProps.printActive && !fitted.current && (props.bodies.length || props.skeletonBounds)) {
      const b = boundsForFit();
      if (b) { fitBounds(b); fitted.current = true; }
    }
    r.setState(viewState()); request();
  }, [props.bodies, props.skeletonBounds, backend]);

  useEffect(() => {
    const c = camera.current;
    if (sourceProps.printActive) {
      if (!printCamera.current) printCamera.current = { original: { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }, summary: null };
      if (sourceProps.printDisplay && printCamera.current.summary !== sourceProps.printDisplay.summaryKey) {
        const box = printSceneBounds(sourceProps.bodies, sourceProps.printDisplay.summary.modelToBed, sourceProps.hiddenBodies);
        if (box) { c.aspect = canvas.current!.clientWidth / Math.max(1, canvas.current!.clientHeight); c.fit(box.min, box.max); printCamera.current.summary = sourceProps.printDisplay.summaryKey; }
      }
    } else if (printCamera.current) {
      const old = printCamera.current.original; c.target = [...old.target] as Vec3; c.distance = old.distance; c.yaw = old.yaw; c.pitch = old.pitch; c.fovY = old.fovY; setOrthographic(old.ortho); printCamera.current = null;
    }
    request();
  }, [sourceProps.printActive, sourceProps.printDisplay?.summaryKey, backend]);

  // (G23 CNC: the stock and the part framed once per package and setup; the camera as it was when the preview closes.)
  const camCamera = useRef<{ original: RenderCamera; key: string | null } | null>(null);
  const camKey = props.camDisplay ? `${props.camDisplay.packageKey}:${props.camDisplay.setupIndex}` : null;
  useEffect(() => {
    const c = camera.current;
    if (props.camActive) {
      if (!camCamera.current) camCamera.current = { original: { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }, key: null };
      const stock = props.camDisplay?.package.stock;
      if (camKey && camCamera.current.key !== camKey && stock && !('refused' in stock)) {
        const box = camStockBounds(stock), body = renderer.current?.bounds();
        if (body) for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], body.min[k]); box.max[k] = Math.max(box.max[k], body.max[k]); }
        c.aspect = canvas.current!.clientWidth / Math.max(1, canvas.current!.clientHeight); c.fit(box.min, box.max); camCamera.current.key = camKey;
      }
    } else if (camCamera.current) {
      const old = camCamera.current.original; c.target = [...old.target] as Vec3; c.distance = old.distance; c.yaw = old.yaw; c.pitch = old.pitch; c.fovY = old.fovY; setOrthographic(old.ortho); camCamera.current = null;
    }
    request();
  }, [props.camActive, camKey, backend]);

  const displayScope = displayModeScope(props), hasInstances = !!props.instances?.length;
  useEffect(() => { if (backend) props.onBackend?.(backend); }, [backend, props.onBackend]);
  useEffect(() => { renderer.current?.setState(viewState()); request(); }, [props.modelUnavailable, props.selection, props.ghost, props.bodyOpacities, props.offsets, props.transforms, props.bodyColors, props.bodyMaterials, props.bodyLookKeys, props.faceColors, props.hiddenBodies, props.hoverBody, props.displayMode, props.showMeshWireframe, props.showGrid, props.sketch?.plane, props.units, props.meshBodyKeys, props.isolatedInstances, props.isolatedBodies, props.isolationContextMode, props.peekTarget, props.selectOtherPreview, displayScope, hasInstances, backend]);

  // (Handles and gizmos are new objects on every render of the app: drawn again only when they move.)
  const overlayRef = useRef<{ gizmo: ViewportProps['gizmo']; handles: ViewportProps['handles']; gen: number }>({
    gizmo: props.gizmo,
    handles: props.handles,
    gen: 0,
  });
  if (
    !shallowOverlayEqual(overlayRef.current.gizmo, props.gizmo)
    || !shallowOverlayEqual(overlayRef.current.handles, props.handles)
  ) {
    overlayRef.current = { gizmo: props.gizmo, handles: props.handles, gen: overlayRef.current.gen + 1 };
  }
  const overlayGen = overlayRef.current.gen;
  useEffect(() => { request(); }, [props.sketch, overlayGen, props.tool, props.tracePreview, props.skeletonBounds, props.quadViewport?.state, props.reviewPins, props.feaBoundaryStudy, props.constructionPlanes]);
  useEffect(() => { renderer.current?.setRender?.(props.render ?? null); request(); }, [props.render, backend]);
  useEffect(() => { renderer.current?.setAnalysis?.(props.analysis ?? null); request(); }, [analysisKeyOf(props.analysis ?? null), backend]);
  useEffect(() => { renderer.current?.setThreads?.(props.threads ?? new Float32Array()); request(); }, [props.threads, backend]);
  useEffect(() => { renderer.current?.setRegions?.(props.regions?.length ? regionMesh(props.regions) : null); request(); }, [props.regions, backend]);
  useEffect(() => { const r = renderer.current; if (r) syncDirect(r); request(); }, [props.direct, props.directSelection, backend]);
  useEffect(() => { renderer.current?.setCanvases?.(props.canvases ?? null); request(); }, [props.canvases, backend]);
  useEffect(() => { renderer.current?.setClearanceDisplay?.(props.clearance ?? null); request(); }, [props.clearance, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r) return;
    try {
      if (props.printDisplay && !r.setPrintDisplay) throw new Error('This renderer does not support print layers.');
      r.setPrintDisplay?.(props.printDisplay ?? null); setPrintError(null);
    } catch (error) { setPrintError(`Print layers (${backend ?? 'renderer'}) unavailable: ${error instanceof Error ? error.message : String(error)}`); }
    request();
  }, [props.printDisplay, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r) return;
    try {
      if (props.camDisplay && !r.setCamDisplay) throw new Error('This renderer does not support the CNC preview.');
      r.setCamDisplay?.(props.camDisplay ?? null); setCamError(null);
    } catch (error) { setCamError(`CNC preview (${backend ?? 'renderer'}) unavailable: ${error instanceof Error ? error.message : String(error)}`); }
    request();
  }, [props.camDisplay, backend]);

  // (G24: the annotations' lines and heads on either renderer; their texts as WebGPU's planar labels, facing the eye when a
  // plane is nearly edge-on — rebuilt only when which ones face it changes. WebGL2 draws the texts in the SVG overlay.)
  useEffect(() => { renderer.current?.setAnnotationDrawings?.(props.annotations?.length ? pmiDrawings(props.annotations, props.annotationSelected ?? null) : null); request(); }, [props.annotations, props.annotationSelected, backend]);
  useEffect(() => { renderer.current?.setPcbDrawings?.(props.pcbDrawings?.length ? props.pcbDrawings : null); request(); }, [props.pcbDrawings, backend]);
  useEffect(() => {
    const r = renderer.current;
    if (r instanceof GpuRenderer) { r.setMeshAssembly(props.meshAssembly ?? []); request(); }
  }, [props.meshAssembly, backend]);
  useEffect(() => { applyPmiLabels(); request(); }, [props.annotations, props.annotationSelected, backend]);
  useEffect(() => {
    const r = renderer.current, instances = props.instances ?? [];
    r?.setInstances?.(instances, props.instanceSelection ?? []);
    rendererInstances.current = r ? { renderer: r, instances } : null;
    request();
  }, [props.instances, props.instanceSelection, backend]);
  useEffect(() => { renderer.current?.setContactLinks?.(props.contactLinks ?? []); request(); }, [props.contactLinks, backend]);
  useEffect(() => {
    if (props.theme !== 'light' && props.theme !== 'dark') return;
    theme.current = props.theme;
    setThemeName(props.theme);
    renderer.current?.setTheme(props.theme);
    request();
  }, [props.theme, backend]);

  useEffect(() => { renderer.current?.setConnectionHighlights?.(props.connectionHighlights ?? null); request(); }, [props.connectionHighlights, backend]);
  useEffect(() => { request(); }, [props.contactStopFeedback, backend]);
  useEffect(() => { renderer.current?.setInstancePreview?.(props.instancePreview ?? null); request(); }, [props.instancePreview, backend]);
  useEffect(() => { renderer.current?.setInstanceTransforms?.(props.instanceTransforms ?? null); request(); }, [props.instanceTransforms, backend]);
  useEffect(() => {
    try {
      renderer.current?.setClip?.(props.clip ?? null);
    } catch (error) {
      // eslint-disable-next-line no-console -- diagnostic surface for invalid section clip rejection
      console.warn('Viewport setClip rejected invalid clip state:', error);
    }
    request();
  }, [props.clip, backend]);
  useEffect(() => { renderer.current?.setSectionHatch?.(props.sectionHatch ?? null); request(); }, [props.sectionHatch, backend]);
  useEffect(() => { renderer.current?.setScalarMaps?.(props.scalarMaps ?? null); request(); }, [props.scalarMaps, backend]);
  useEffect(() => { renderer.current?.setMould?.(props.mould ?? null); request(); }, [props.mould, backend]);
  useEffect(() => { renderer.current?.setIsoclines?.(props.isoclines ?? null); request(); }, [props.isoclines, backend]);
  useEffect(() => { renderer.current?.setProposalOverlay?.(props.proposal ?? null); request(); }, [props.proposal, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r || !props.onDisplayModeStatus) return;
    // Read after the render/analysis/clip setters above, before the requested frame.
    r.setState(viewState());
    const status = r.getDisplayModeStatus?.();
    if (status) {
      const next = instanceDisplayStatus(status, r, hasInstances)!;
      setDisplayStatus(previous => previous?.requested === next.requested && previous.effective === next.effective && previous.supported === next.supported && previous.reason === next.reason ? previous : next);
      props.onDisplayModeStatus(next);
    }
  }, [props.displayMode, displayScope, props.clip, hasInstances, props.onDisplayModeStatus, backend]);

  // (G16, for the flow: the same probes on either renderer — the frame's pixels at world points or over a grid, the edge and
  // the direct object a pick finds at a world point.)
  useEffect(() => {
    if (!import.meta.env?.DEV) return;
    const grab = async () => {
      const blob = await renderer.current?.capture?.(); if (!blob) return null;
      const bmp = await createImageBitmap(blob), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      return { data: g.getImageData(0, 0, bmp.width, bmp.height).data, width: bmp.width, height: bmp.height };
    };
    const at = (img: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) => {
      const i = (Math.min(img.height - 1, Math.max(0, Math.round(y))) * img.width + Math.min(img.width - 1, Math.max(0, Math.round(x)))) * 4;
      return [img.data[i], img.data[i + 1], img.data[i + 2]];
    };
    const screen = (p: Vec3) => camera.current.project(p, canvas.current!.clientWidth, canvas.current!.clientHeight);
    const w = window as unknown as Record<string, unknown>;
    w.__studioPixels = async (points: Vec3[]) => {
      const img = await grab(); if (!img) return null;
      const k = img.width / Math.max(1, canvas.current!.clientWidth);
      return points.map(p => { const q = screen(p); return at(img, q[0] * k, q[1] * k); });
    };
    w.__studioFrame = async (n: number) => {
      const img = await grab(); if (!img) return null;
      const out: number[] = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push(...at(img, ((i + 0.5) / n) * img.width, ((j + 0.5) / n) * img.height));
      return out;
    };
    w.__studioEdgeAt = (p: Vec3, radius = 6) => {
      const r = renderer.current; if (!r) return null;
      const q = screen(p), hit = r.pickEdge(q[0], q[1], camera.current, viewState(), radius);
      if (!hit) return null;
      const m = uploadedBodies.current?.bodies[hit.body]?.mesh, segs: number[][] = [];
      if (m) for (let s = 0; s < m.edgeLines.length; s += 6) if (m.edgeOfSegment[s / 3] === hit.edge) segs.push([...m.edgeLines.subarray(s, s + 6)]);
      return { ...hit, segments: segs, ...(bandRail(hit) ? { rail: bandRail(hit)!.name } : {}) };
    };
    w.__studioSelectedBandRail = () => bandRail(readSelectedBandRail())?.name ?? null;
    w.__studioCylinderDisplayBytes = () => propsRef.current.bodies[0]?.mesh.cylinderDetail?.tiers.map(packet =>
      packet.positions.byteLength + packet.normals.byteLength + packet.faceOfVertex.byteLength + packet.indices.byteLength + packet.edgeLines.byteLength + packet.edgeOfSegment.byteLength);
    w.__studioSweepCylinderMesh = () => {
      const mesh = uploadedBodies.current?.bodies[0]?.mesh;
      return mesh ? Array.from(mesh.positions) : null;
    };
    w.__studioLoftDisplay = (index = 0) => {
      const upload = uploadedBodies.current, original = upload?.source[index]?.mesh, current = upload?.bodies[index]?.mesh;
      const detail = original?.loftDetail;
      if (!detail || !original || current?.positions !== detail.positions) return null;
      return { ...('kind' in detail ? { kind: detail.kind } : { error: detail.error }),
        triangles: current.indices.length / 3, baseTriangles: original.indices.length / 3 };
    };
    w.__studioSurfacePoint = (point: Vec3) => {
      const q = screen(point);
      return renderer.current?.pickSurfacePoint?.(q[0], q[1], camera.current) ?? null;
    };
    w.__studioEye = () => camera.current.eye();
    w.__studioCamera = () => { const c = camera.current; return { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch, fovY: c.fovY, ortho: c.ortho }; };
    w.__studioCameraBasis = () => { const c = camera.current, b = c.basis(); return { ...b, roll: c.roll, freeOrbit: c.freeOrbit, viewAngleLock: { ...c.viewAngleLock } }; };
    // (O10, for the flow: tracking on or off, and the last frame tracked in each display mode.)
    w.__studioFrameCost = (on?: boolean) => { if (on !== undefined) { frameCostOn.current = on; renderer.current?.trackFrameCost(on); requestRef.current(); } return renderer.current?.frameCosts() ?? {}; };
    w.__studioTechnicalSectionStats = () => renderer.current?.technicalSectionStats?.() ?? null;
    w.__studioDirectAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickDirect?.(q[0], q[1], camera.current) ?? null; };
    w.__studioDirectSegments = (id: string) => {
      const item = uploadedDirect.current?.items.find(candidate => candidate.id === id && candidate.kind === 'curve');
      return item ? Array.from(item.positions) : null;
    };
    w.__studioInstanceAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickInstanceFace?.(q[0], q[1], camera.current) ?? null; };
    w.__studioPickPixelAt = (p: Vec3) => { const q = screen(p); const c = canvas.current; return c ? resolvePickPixel(q[0], q[1], c.clientWidth, c.clientHeight, c.width, c.height) : null; };
    w.__studioInstanceEdgeAt = (p: Vec3) => { const q = screen(p); return renderer.current?.pickInstanceEdge?.(q[0], q[1], camera.current) ?? null; };
    w.__studioProject = (p: Vec3) => screen(p);
    // (RS2, for the flow: the links marked in contact as a motion plays.)
    w.__studioContactLinks = () => [...(propsRef.current.contactLinks ?? [])];
    w.__studioStepConnections = () => ({
      highlights: propsRef.current.connectionHighlights ?? null,
      overlay: propsRef.current.stepConnectionOverlay ?? null,
    });
  }, [backend]);

  // G7: the bounding box, the measure line, the underlays' polylines and the SubD cage's edges as engine lines on WebGPU —
  // made when they change (tracked by numeric equality + generation counter without stringifying each render), not projected every frame;
  // WebGL2 keeps them SVG. Their looks as styles.css drew them.
  const sketching = !!props.sketch, bb = props.boundsBox;
  const bbCoordsRef = useRef<{ coords: readonly [number, number, number, number, number, number] | null; gen: number }>({ coords: null, gen: 0 });
  const nextBbCoords: readonly [number, number, number, number, number, number] | null = bb && !sketching
    ? [bb.min[0], bb.min[1], bb.min[2], bb.max[0], bb.max[1], bb.max[2]]
    : null;
  if (!sameSixNumbers(bbCoordsRef.current.coords, nextBbCoords)) {
    bbCoordsRef.current = { coords: nextBbCoords, gen: bbCoordsRef.current.gen + 1 };
  }
  const bbGen = bbCoordsRef.current.gen;
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const b = bbCoordsRef.current.coords;
    r.setOverlayLines('bbox', b ? { segments: new Float64Array(boxSegments(b)), ...BBOX_LOOK } : null); request();
  }, [bbGen, backend]);

  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    // Measurement arrows, witness ticks, angle arcs, diameter arrows & interactive click-to-drive pills
    // render uniformly in crisp SVG on both WebGPU & WebGL2 (#292), so keep GPU measure line clear.
    r.setOverlayLines('measure', null); request();
  }, [measureOverlayKey, themeName, backend]);

  // G15: the box's size as chips (the SVG's colours a theme), engine labels on WebGPU — over the
  // scene at full strength, as the SVG drew them.
  // Far-from-origin overlays (>= 65536 mm) keep label chips in SVG so GPU relative raster stays active for lines/points.
  const bbLabel = bb && !sketching ? bb.label : '';
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    const b = bbCoordsRef.current.coords;
    // (Above the box in the world — 0.4 of its diagonal over its top's centre, clear of its far corner — as the SVG chip sat above it on screen.)
    const lift = b ? 0.4 * Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) : 0;
    r.setOverlayLabels('bbox:label', b && !isFarOverlay(b) ? { labels: [{ text: bbLabel, at: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[5] + lift], size: 12, align: [0.5, 1], offset: [0, -4] }], ...chipLook(themeName), over: true } : null); request();
  }, [bbGen, bbLabel, themeName, backend]);

  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    r.setOverlayLabels('measure:label', null); request();
  }, [measureOverlayKey, themeName, backend]);

  const activePcbFitLabels = props.pcbFitLabels?.length && !sketching ? props.pcbFitLabels : null;
  const pcbFitLabelsRef = useRef<{ items: ViewportProps['pcbFitLabels'] | null; gen: number }>({ items: null, gen: 0 });
  if (!shallowOverlayEqual(pcbFitLabelsRef.current.items, activePcbFitLabels)) {
    pcbFitLabelsRef.current = { items: activePcbFitLabels, gen: pcbFitLabelsRef.current.gen + 1 };
  }
  const pcbFitLabelsGen = pcbFitLabelsRef.current.gen;
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLabels) return;
    const list = pcbFitLabelsRef.current.items ?? [];
    r.setOverlayLabels('pcb:fit', list.length
      ? { labels: list.map(item => ({ text: item.text, at: [item.at[0], item.at[1], item.at[2]] as Vec3, size: 11, align: [0.5, 1] as const, offset: [0, -6] as const })), ...chipLook(themeName), over: true }
      : null);
    request();
  }, [pcbFitLabelsGen, themeName, backend]);

  // G13: the frames' triads and names as engine lines and labels on WebGPU, over the scene; made when the pose moves them
  // (tracked structurally without per-render JSON serialization).
  const frames = props.frames, frameSize = props.frameSize ?? 25;
  const activeFrames = frames?.length && !sketching ? frames : null;
  const framesRef = useRef<{ frames: readonly FrameTriad[] | null; frameSize: number; gen: number }>({ frames: null, frameSize, gen: 0 });
  if (framesRef.current.frameSize !== frameSize || !shallowOverlayEqual(framesRef.current.frames, activeFrames)) {
    framesRef.current = { frames: activeFrames, frameSize, gen: framesRef.current.gen + 1 };
  }
  const framesGen = framesRef.current.gen;
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines || !r.setOverlayLabels) return;
    const list = framesRef.current.frames ?? [];
    // (The names first, the axes after them: drawn later, an axis that turns under its name stays seen over the chip.)
    for (const kind of ['tool', 'sensor'] as const) {
      const labels = list.filter(f => (f.kind ?? 'tool') === kind).map(f => ({ text: f.name, at: f.o, size: 11, align: [0, 1] as const, offset: [8, -6] as const }));
      r.setOverlayLabels('frames:' + kind, labels.length ? { labels, color: '#121315', chip: { fill: FRAME_CHIP[kind], padding: 3 }, over: true } : null);
    }
    for (const [axis, color] of FRAME_AXES) {
      const segments = list.flatMap(f => [...f.o, ...frameAxisEnds(f, frameSize)[axis]]);
      r.setOverlayLines('frames:' + axis, segments.length ? { segments, color, width: 2, over: true } : null);
    }
    // Render Camera FOV frustums & LiDAR scan cones for named sensor frames (#1719).
    const fovSegments: number[] = [];
    for (const f of list) {
      if ((f.kind ?? 'tool') !== 'sensor') continue;
      const lower = f.name.toLowerCase();
      const axes = frameAxisEnds(f, 1);
      const ux: Vec3 = [axes.x[0] - f.o[0], axes.x[1] - f.o[1], axes.x[2] - f.o[2]];
      const uy: Vec3 = [axes.y[0] - f.o[0], axes.y[1] - f.o[1], axes.y[2] - f.o[2]];
      const uz: Vec3 = [axes.z[0] - f.o[0], axes.z[1] - f.o[1], axes.z[2] - f.o[2]];
      const pt = (sx: number, sy: number, sz: number): Vec3 => [
        f.o[0] + ux[0] * sx + uy[0] * sy + uz[0] * sz,
        f.o[1] + ux[1] * sx + uy[1] * sy + uz[1] * sz,
        f.o[2] + ux[2] * sx + uy[2] * sy + uz[2] * sz,
      ];
      if (/cam|camera|rgb|depth/.test(lower)) {
        const d = frameSize * 2.2;
        const hw = d * 0.55;
        const hh = d * 0.36;
        const c0 = pt(-hw, -hh, d);
        const c1 = pt(hw, -hh, d);
        const c2 = pt(hw, hh, d);
        const c3 = pt(-hw, hh, d);
        fovSegments.push(...f.o, ...c0, ...f.o, ...c1, ...f.o, ...c2, ...f.o, ...c3);
        fovSegments.push(...c0, ...c1, ...c1, ...c2, ...c2, ...c3, ...c3, ...c0);
      } else if (/lidar|laser|scan/.test(lower)) {
        const rScan = frameSize * 2.0;
        const zRing = frameSize * 0.35;
        const segs = 16;
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2;
          const a1 = ((i + 1) / segs) * Math.PI * 2;
          const p0 = pt(Math.cos(a0) * rScan, Math.sin(a0) * rScan, zRing);
          const p1 = pt(Math.cos(a1) * rScan, Math.sin(a1) * rScan, zRing);
          fovSegments.push(...p0, ...p1);
          if (i % 4 === 0) fovSegments.push(...f.o, ...p0);
        }
      }
    }
    r.setOverlayLines('frames:fov', fovSegments.length ? { segments: fovSegments, color: '#38bdf8', width: 1.25, over: true } : null);
    request();
  }, [framesGen, frameSize, backend]);

  // (DEV, for the flow: the frames drawn, each's origin and axis ends in the world.)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __studioFrameTriads: () => unknown }).__studioFrameTriads = () => (framesRef.current.frames ?? []).map(f => ({ name: f.name, kind: f.kind ?? 'tool', o: f.o, ...frameAxisEnds(f, frameSize) }));
  });

  const underlayKeys = useRef<string[]>([]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const keys: string[] = [];
    if (!sketching) for (const u of props.underlays ?? []) {
      keys.push('underlay:' + u.id); r.setOverlayLines('underlay:' + u.id, { segments: polylineSegments(u.lines), ...UNDERLAY_LOOK });
      // (Its texts on the drawing's plane at their height, G15: anchored at the first line's baseline-left, as SVG set them.)
      if (r.setOverlayLabels && u.texts.length) { keys.push('underlay:text:' + u.id); r.setOverlayLabels('underlay:text:' + u.id, { labels: u.texts.map(underlayLabel), ...UNDERLAY_TEXT_LOOK }); }
    }
    for (const k of underlayKeys.current) if (!keys.includes(k)) { if (k.startsWith('underlay:text:')) r.setOverlayLabels?.(k, null); else r.setOverlayLines(k, null); }
    underlayKeys.current = keys; request();
  }, [props.underlays, sketching, backend]);

  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const lines = props.cage && !sketching ? cageLines(props.cage) : [], points = props.cage && !sketching && r.setOverlayPoints ? cagePoints(props.cage) : [];
    for (const k of CAGE_LINE_KEYS) {
      if (!lines.some(l => l[0] === k)) r.setOverlayLines(k, null);
      if (!points.some(p => p[0] === k)) r.setOverlayPoints?.(k, null);
    }
    for (const [k, l] of lines) r.setOverlayLines(k, l);
    for (const [k, p] of points) r.setOverlayPoints!(k, p);
    request();
  }, [props.cage, sketching, backend]);

  // G8: the workspace map's voxels as engine points (squares of 3, their band's colour), depth-tested with their hidden
  // ones faint, made when the map changes; SVG on WebGL2.
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayPoints) return;
    r.setOverlayPoints('cloud', props.cloud?.length && !sketching ? cloudPoints(props.cloud) : null); request();
  }, [props.cloud, sketching, backend]);

  const scOverlay = props.stepConnectionOverlay;
  const activeScSegs = scOverlay && !sketching && scOverlay.segments.length ? scOverlay.segments : null;
  const activeScPts = scOverlay && !sketching && scOverlay.points.length ? scOverlay.points : null;
  const scSegRef = useRef<{ values: readonly number[] | null; gen: number }>({ values: null, gen: 0 });
  const scPtRef = useRef<{ values: readonly number[] | null; gen: number }>({ values: null, gen: 0 });
  if (!sameQuantizedNumbers(scSegRef.current.values, activeScSegs)) {
    scSegRef.current = { values: activeScSegs, gen: scSegRef.current.gen + 1 };
  }
  if (!sameQuantizedNumbers(scPtRef.current.values, activeScPts)) {
    scPtRef.current = { values: activeScPts, gen: scPtRef.current.gen + 1 };
  }
  const scSegGen = scSegRef.current.gen;
  const scPtGen = scPtRef.current.gen;
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayLines) return;
    const segs = scSegRef.current.values;
    r.setOverlayLines('steps:connections:lines', segs && segs.length && !isFarOverlay(segs)
      ? { segments: new Float64Array(segs), color: ACCENT_OF[themeName], width: 2.4, opacity: 0.95, over: true } : null);
    request();
  }, [scSegGen, themeName, backend]);
  useEffect(() => {
    const r = renderer.current; if (!r?.setOverlayPoints) return;
    const pts = scPtRef.current.values;
    r.setOverlayPoints('steps:connections:points', pts && pts.length && !isFarOverlay(pts)
      ? { positions: new Float32Array(pts), color: ACCENT_OF[themeName], size: 7, shape: 'circle', opacity: 0.95, over: true } : null);
    request();
  }, [scPtGen, themeName, backend]);

  useEffect(() => {
    const r = renderer.current; if (!r) return;
    const boxes = !sketching && props.interferenceHighlights?.length ? props.interferenceHighlights : null;
    r.setInterferenceBoxes?.(boxes);
    if (r.setOverlayLines) {
      r.setOverlayLines(
        'interference:clash',
        boxes ? { segments: buildInterferenceOverlaySegments(boxes), color: '#ef4444', width: 2.8, opacity: 1, over: true } : null,
      );
    }
    request();
  }, [props.interferenceHighlights, sketching, backend]);

  // (By content: the list is rebuilt on every render; the last one is kept while its content is the same.)
  const instanceFacesRef = useRef<readonly InstanceFace[]>([]);
  if (!sameInstanceFaces(instanceFacesRef.current, props.instanceFaces ?? [])) instanceFacesRef.current = props.instanceFaces ?? [];
  const instanceFaces = instanceFacesRef.current;
  useEffect(() => { renderer.current?.setInstanceFaces?.([...instanceFaces]); request(); }, [instanceFaces, props.instances, backend]);

  return {
    displayStatus,
    printError,
    camError,
  };
}

function sameSixNumbers(
  a: readonly [number, number, number, number, number, number] | null,
  b: readonly [number, number, number, number, number, number] | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5];
}

function sameQuantizedNumbers(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.round(a[i] * 1e4) !== Math.round(b[i] * 1e4)) return false;
  }
  return true;
}
