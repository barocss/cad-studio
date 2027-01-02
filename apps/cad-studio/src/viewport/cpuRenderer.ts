// CPU software renderer for the studio viewport (#388).
//
// The third ViewRenderer backend beside WebGPU (`gpuRenderer.ts`) and WebGL2 (`renderer.ts`):
// no GPU at all. Bodies' tessellation meshes are rasterized into an ImageData with a depth
// buffer in plain TypeScript, edges/grid/overlays are drawn as 2D-canvas vectors depth-checked
// against that buffer, and picking is a CPU raycast. Shading is a flat clay look on purpose —
// this backend exists so the whole studio (rendering + mouse interaction) can be verified on
// GPU-less machines (headless CI, VDI, servers), not to match the GPU look.
//
// Selected with `?renderer=cpu`; also the last-resort fallback when neither WebGPU nor WebGL2
// can start. Optional ViewRenderer surfaces this backend does not draw (direct objects,
// section clip, mould, analysis maps, proposal overlay, …) are explicit no-ops recorded in
// `unsupportedFeatures` instead of silently pretending to work.
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { Appearance, RenderSettings } from '@barocss/cad-model/doc';
import type { BodyResult, DirectDisplay, Vec3 } from '@barocss/cad-model/engine';
import { resolveBaseBodyRenderAppearance, resolveInstanceBodyRenderAppearance } from './renderAppearanceResolve';
import { normalizeUnifiedMaterial } from './unifiedMaterialSchema';
import type { OrbitCamera } from './camera';
import { ACCENT, PALETTE, showsRearEdges, type PaletteColors } from './displayPolicy';
import type { FrameCost } from './frameCost';
import type { Analysis } from './analysis';
import type { ScalarMap } from './scalarMaps';
import type { ClearanceDisplay } from './clearanceDisplay';
import type { PrintDisplay } from './printDisplay';
import { PrintOverlayGeometry } from './printOverlayGeometry';
import type { CamDisplay } from './camDisplay';
import { CamOverlayGeometry } from './camOverlayGeometry';
import type { OverlayDrawing } from './overlayDrawing';
import {
  clipSegmentToNearPlane3D,
  type ScreenClipBounds,
} from './cpuHiddenEdgeSubdivision';
import type { MeshWireframeData } from './meshWireframeGeometry';
import {
  displayModeStatus, isBodyIsolatedOut, isCpuDisplayModeSupported, lineDisplayMode, viewportPixelRatio,
  type DisplayMode, type DisplayModeStatus, type EdgeRef, type FaceRef, type InstanceItem,
  type OverlayLabels, type OverlayLines, type OverlayPoints, type SectionClip, type SectionHatch, type ThemeName, type ViewRenderer,
  type ViewState,
} from './viewportSceneShared';
import { isValidSectionClip } from './sectionView';
import {
  collectDrawBodies,
  computeCpuCurvatureNorm,
  computeDrawBodiesBounds,
  dot,
  isPointClippedBySection,
  parseCpuAnalysisMode,
  sub,
  unit,
  type CpuCurvatureState,
  type CpuDraftState,
  type CpuInstancePoseState,
  type CpuZebraState,
  type DirectCurve,
  type DrawBody,
} from './cpu/cpuCurvatureAndSection';
import { pickDirectCurve, pickEdgeInBodies, rayHitBodies, type CpuRayHit } from './cpu/cpuPicking';
import { drawBodyEdges, MAX_RASTER_PIXELS, rasterizeBodies } from './cpu/cpuRasterizer';
import { drawCpuGrid, drawCpuOverlays } from './cpu/cpuOverlayDraw';

export { computeCpuCurvatureNorm, isPointClippedBySection };

export class CpuRenderer implements ViewRenderer {
  readonly backend = 'cpu' as const;
  aoEnabled = false;
  interacting = false;
  /** Optional surfaces called with real content that this backend does not draw yet. */
  readonly unsupportedFeatures = new Set<string>();

  private ctx: CanvasRenderingContext2D;
  private theme: PaletteColors = PALETTE.dark;
  private themeName: ThemeName = 'dark';
  private bodies: BodyResult[] = [];
  private instances: InstanceItem[] = [];
  private selectedInstances: readonly string[] = [];
  private instanceTransforms: ReadonlyMap<string, Float64Array> | null = null;
  private instancePreview: { id: string; matrix: Float64Array } | null = null;
  private view: ViewState | null = null;
  private overlayLineMap = new Map<string, OverlayLines>();
  private overlayPointMap = new Map<string, OverlayPoints>();
  private overlayLabelMap = new Map<string, OverlayLabels>();
  private interferenceBoxes: readonly { readonly min: Vec3; readonly max: Vec3 }[] = [];
  private clearanceDisplay: ClearanceDisplay | null = null;
  private clip: SectionClip | null = null;
  private sectionHatchLines: SectionHatch | null = null;
  private directCurves: DirectCurve[] = [];
  private scalarMapByBody = new Map<string, ScalarMap>();
  private zebraAnalysis: CpuZebraState | null = null;
  private draftAnalysis: CpuDraftState | null = null;
  private curvatureAnalysis: CpuCurvatureState | null = null;
  private printOverlay = new PrintOverlayGeometry();
  private printDrawings: OverlayDrawing[] = [];
  private camOverlay = new CamOverlayGeometry();
  private camDrawings: OverlayDrawing[] = [];
  private pcbDrawings: OverlayDrawing[] = [];
  private lastRender: { camera: OrbitCamera; view: ViewState } | null = null;
  private renderSettings: RenderSettings | null = null;
  private displayMode: DisplayMode = 'shaded-with-edges';
  /** Depth (view-space distance) of the last raster, at raster resolution. */
  private depth: Float32Array | null = null;
  private currentOrtho = false;
  private offscreen: HTMLCanvasElement | null = null;
  private meshWireCache = new WeakMap<Float32Array | Float64Array, MeshWireframeData>();
  private readonly sharpEdgeCache = new WeakMap<BodyResult, Int8Array>();

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('CPU renderer: 2D canvas context unavailable');
    this.ctx = ctx;
  }

  setTheme(name: ThemeName): void { this.themeName = name; this.theme = PALETTE[name]; }
  setBodies(results: BodyResult[]): void { this.bodies = results; }
  setState(view: ViewState): void { this.view = view; }
  trackFrameCost(_on: boolean): void { /* CPU backend does not count GPU frame cost. */ }
  frameCosts(): Partial<Record<DisplayMode, FrameCost>> { return {}; }
  dispose(): void {
    this.bodies = [];
    this.instances = [];
    this.depth = null;
    this.clip = null;
    this.sectionHatchLines = null;
    this.directCurves = [];
    this.zebraAnalysis = null;
    this.printDrawings = [];
    this.camDrawings = [];
    this.clearanceDisplay = null;
  }

  getDisplayModeStatus(): DisplayModeStatus {
    const view = this.view ?? { displayMode: this.displayMode };
    const requested = view.displayMode ?? 'shaded-with-edges';
    const cpuSupported = isCpuDisplayModeSupported(requested);
    return displayModeStatus(
      view,
      this.displayMode,
      cpuSupported ? undefined : studioT(loadStudioLocale(), 'viewport.cpu.displayModeFallback'),
    );
  }

  // ---- optional surfaces: real ones first, then explicit no-ops ----

  setInstances(items: InstanceItem[], selected: readonly string[] = []): void {
    this.instances = items; this.selectedInstances = selected ?? [];
  }
  setInstanceTransforms(transforms: ReadonlyMap<string, Float64Array> | null): void {
    this.instanceTransforms = transforms;
  }
  setInstancePreview(preview: { id: string; matrix: Float64Array } | null): void {
    this.instancePreview = preview;
  }
  setOverlayLines(key: string, lines: OverlayLines | null): void {
    if (lines) this.overlayLineMap.set(key, lines); else this.overlayLineMap.delete(key);
  }
  setOverlayPoints(key: string, points: OverlayPoints | null): void {
    if (points) this.overlayPointMap.set(key, points); else this.overlayPointMap.delete(key);
  }
  setOverlayLabels(key: string, labels: OverlayLabels | null): void {
    if (labels) this.overlayLabelMap.set(key, labels); else this.overlayLabelMap.delete(key);
  }
  setInterferenceBoxes(boxes: readonly { readonly min: Vec3; readonly max: Vec3 }[] | null): void {
    this.interferenceBoxes = boxes ? [...boxes] : [];
  }
  overlayLines(): Record<string, number> {
    return Object.fromEntries([...this.overlayLineMap].map(([k, v]) => [k, Math.floor(v.segments.length / 6)]));
  }
  overlayTexts(): Record<string, string[]> {
    return Object.fromEntries([...this.overlayLabelMap].map(([k, v]) => [k, v.labels.map(l => l.text)]));
  }
  capture(): Promise<Blob> {
    return new Promise((resolve, reject) => this.canvas.toBlob(
      b => (b ? resolve(b) : reject(new Error('CPU renderer capture failed'))), 'image/png'));
  }
  drawNow(): void { if (this.lastRender) this.render(this.lastRender.camera, this.lastRender.view); }

  private unsupported(name: string, active: boolean): void {
    if (!active || this.unsupportedFeatures.has(name)) return;
    this.unsupportedFeatures.add(name);
    // eslint-disable-next-line no-console -- one diagnostic per missing CPU surface, by design (#388)
    console.warn(`[cpu-renderer] ${name} is not drawn by the CPU backend yet`);
  }

  setDirect(items: DirectDisplay[], selected: readonly string[] = []): void {
    this.directCurves = [];
    let hasUnsupported = false;
    for (const it of items) {
      const positions = it?.positions;
      if (it?.preview) {
        if (positions && positions.length >= 6) {
          this.directCurves.push({ id: it.id, segments: positions, selected: false, preview: true });
        }
        continue;
      }
      const isSurface = it?.kind === 'surface' && !!it.indices?.length;
      if (isSurface || !positions || positions.length < 6) {
        hasUnsupported = true;
        continue;
      }
      this.directCurves.push({ id: it.id, segments: positions, selected: selected.includes(it.id), preview: false });
    }
    if (hasUnsupported) this.unsupported('direct objects', true);
  }

  pickDirect(x: number, y: number, cam: OrbitCamera): string | null {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    return pickDirectCurve(this.directCurves, x, y, w, h, cam);
  }

  setCanvases(canvases: readonly unknown[] | null): void { this.unsupported('reference canvases', !!canvases?.length); }
  setClip(clip: SectionClip | null): void {
    if (!clip || !Array.isArray(clip.planes) || clip.planes.length === 0) {
      this.clip = null;
      return;
    }
    if (!isValidSectionClip(clip)) {
      this.clip = null;
      return;
    }
    this.clip = clip;
  }
  setSectionHatch(hatch: SectionHatch | null): void {
    this.sectionHatchLines = hatch && hatch.length > 0 ? hatch : null;
  }
  setMould(view: unknown): void { this.unsupported('mould view', !!view); }
  setAnalysis(mode: Analysis | null): void {
    const parsed = parseCpuAnalysisMode(mode);
    this.zebraAnalysis = parsed.zebra;
    this.draftAnalysis = parsed.draft;
    this.curvatureAnalysis = parsed.curvature;
    if (parsed.unsupported) this.unsupported('surface analysis', true);
  }
  setScalarMaps(maps: readonly ScalarMap[] | null): void {
    this.scalarMapByBody.clear();
    if (!maps?.length) return;
    for (const m of maps) this.scalarMapByBody.set(m.body, m);
  }
  setThreads(lines: Float32Array): void { this.unsupported('thread rings', lines.length > 0); }
  setRegions(mesh: unknown): void { this.unsupported('hole regions', !!mesh); }
  setProposalOverlay(view: unknown): void { this.unsupported('proposal overlay', !!view); }
  setClearanceDisplay(display: ClearanceDisplay | null): void {
    this.clearanceDisplay = display;
  }
  setPrintDisplay(display: PrintDisplay | null): void {
    this.printDrawings = this.printOverlay.update(display);
  }
  setCamDisplay(display: CamDisplay | null): void {
    this.camDrawings = this.camOverlay.update(display);
  }
  setAnnotationDrawings(drawings: readonly unknown[] | null): void { this.unsupported('annotation drawings', !!drawings?.length); }
  setPcbDrawings(drawings: readonly OverlayDrawing[] | null): void {
    this.pcbDrawings = drawings?.length ? [...drawings] : [];
  }
  setIsoclines(lines: readonly unknown[] | null): void { this.unsupported('isoclines', !!lines?.length); }
  setRender(settings: RenderSettings | null): void {
    this.renderSettings = settings;
    this.unsupportedFeatures.delete('render workspace look');
  }

  // ---- geometry & appearance helpers ----

  private instancePoseState(): CpuInstancePoseState {
    return { transforms: this.instanceTransforms, preview: this.instancePreview };
  }

  private drawBodies(view: ViewState): DrawBody[] {
    return collectDrawBodies(this.bodies, this.instances, this.selectedInstances, view);
  }

  private resolveRenderAppearance(d: DrawBody, view: ViewState): Appearance | null {
    if (!this.renderSettings) return null;
    if (d.index >= 0) {
      return resolveBaseBodyRenderAppearance(
        this.renderSettings,
        d.body.key,
        view.bodyColors?.get(d.index) ?? null,
        view.bodyMaterials?.get(d.index) ?? null,
        view.bodyLookKeys?.get(d.index) ?? null,
      );
    }
    if (d.instanceId) {
      return resolveInstanceBodyRenderAppearance(this.renderSettings, d.instanceId, d.body.key, null, null, null);
    }
    return null;
  }

  private resolveFaceRenderAppearance(d: DrawBody, view: ViewState, faceName: string | undefined): Appearance | null {
    if (!this.renderSettings || !faceName) return null;
    let found: Appearance | undefined = this.renderSettings.appearances[`face:${d.body.key}:${faceName}`];
    if (!found && d.index >= 0) {
      const lookKey = view.bodyLookKeys?.get(d.index);
      if (lookKey) {
        found = this.renderSettings.appearances[`face:${lookKey}:${faceName}`];
      }
    }
    if (!found) return null;
    const normalized = normalizeUnifiedMaterial(found);
    return {
      ...found,
      color: normalized.color,
      metallic: normalized.metallic,
      roughness: normalized.roughness,
      opacity: normalized.opacity,
      transmission: normalized.transmission,
      ior: normalized.ior,
      clearcoat: normalized.clearcoat,
      film: normalized.film,
    };
  }

  private bodyAlpha(d: DrawBody, view: ViewState, renderApp?: Appearance | null): number {
    let a = d.index >= 0 ? (view.bodyOpacities?.get(d.index) ?? 1) : 1;
    const app = renderApp !== undefined ? renderApp : this.resolveRenderAppearance(d, view);
    if (app) {
      const normalized = normalizeUnifiedMaterial(app);
      if (normalized.opacity < 1) {
        a *= normalized.opacity;
      }
    }
    if (d.index >= 0 && view.ghostBodies.has(d.index)) a *= 0.35;
    if (d.index >= 0 && isBodyIsolatedOut(view, d.index)) a *= 0.15;
    if (view.displayMode === 'x-ray') a *= 0.3;
    return a;
  }

  bounds(visibleOnly = false): { min: Vec3; max: Vec3 } | null {
    const fallbackView: ViewState = this.view ?? {
      selectedBodies: [],
      offsets: new Map(),
      ghostBodies: new Set(),
      hoverFace: null,
      hoverEdge: null,
      selectedFaces: [],
      selectedEdges: [],
    };
    return computeDrawBodiesBounds(
      this.drawBodies(fallbackView),
      fallbackView,
      this.view,
      this.instancePoseState(),
      visibleOnly,
    );
  }

  // ---- rendering ----

  render(camera: OrbitCamera, view: ViewState): void {
    this.lastRender = { camera, view };
    this.view = view;
    const status = this.getDisplayModeStatus();
    if (status.supported) this.displayMode = status.effective;
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    const dpr = viewportPixelRatio();
    const backW = Math.round(cssW * dpr), backH = Math.round(cssH * dpr);
    if (this.canvas.width !== backW || this.canvas.height !== backH) {
      this.canvas.width = backW; this.canvas.height = backH;
    }
    camera.aspect = cssW / cssH;
    // Raster resolution: backing size, capped; the offscreen is upscaled to the canvas.
    const scale = Math.min(1, Math.sqrt(MAX_RASTER_PIXELS / (backW * backH)));
    const w = Math.max(1, Math.round(backW * scale)), h = Math.max(1, Math.round(backH * scale));
    const img = new ImageData(w, h);
    const px = img.data;
    const depth = new Float32Array(w * h).fill(Infinity);
    this.depth = depth;
    this.currentOrtho = camera.ortho;
    // Background gradient.
    const top = this.theme.bgTop, bottom = this.theme.bgBottom;
    for (let y = 0; y < h; y++) {
      const t = h > 1 ? y / (h - 1) : 0;
      const r = Math.round((top[0] + (bottom[0] - top[0]) * t) * 255);
      const g = Math.round((top[1] + (bottom[1] - top[1]) * t) * 255);
      const b = Math.round((top[2] + (bottom[2] - top[2]) * t) * 255);
      let o = y * w * 4;
      for (let x = 0; x < w; x++, o += 4) { px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255; }
    }

    const { eye, forward, right, up } = camera.basis();
    const light = unit([-0.45, 0.55, 0.7].map((v, k) => (
      right[k] * v + up[k] * [0.55, 0.7, -0.45][k] - forward[k] * 0.7
    )) as Vec3);
    const lineOnly = lineDisplayMode(this.displayMode);
    const selectedFaces = new Set(view.selectedFaces.map(f => `${f.body}:${f.face}`));
    const hoverFace = view.hoverFace ? `${view.hoverFace.body}:${view.hoverFace.face}` : null;
    const drawBodies = this.drawBodies(view);
    const instancePose = this.instancePoseState();

    const project = (p: Vec3): [number, number, number] => {
      const [sx, sy] = camera.project(p, w, h);
      return [sx, sy, dot(sub(p, eye), forward)];
    };

    rasterizeBodies({
      px, depth, w, h, drawBodies, view, instancePose,
      theme: this.theme, displayMode: this.displayMode, lineOnly, ortho: this.currentOrtho,
      eye, forward, right, up, light, selectedFaces, hoverFace, project,
      zebraAnalysis: this.zebraAnalysis, draftAnalysis: this.draftAnalysis,
      curvatureAnalysis: this.curvatureAnalysis, scalarMapByBody: this.scalarMapByBody,
      resolveRenderAppearance: (d, v) => this.resolveRenderAppearance(d, v),
      resolveFaceRenderAppearance: (d, v, faceName) => this.resolveFaceRenderAppearance(d, v, faceName),
      bodyAlpha: (d, v, renderApp) => this.bodyAlpha(d, v, renderApp),
    });

    if (!this.offscreen) this.offscreen = document.createElement('canvas');
    this.offscreen.width = w; this.offscreen.height = h;
    this.offscreen.getContext('2d')!.putImageData(img, 0, 0);
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(this.offscreen, 0, 0, backW, backH);
    // Vector passes in CSS pixels.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const nearZ = camera.ortho ? -Infinity : Math.max(0.05, camera.near());
    const clipBounds: ScreenClipBounds = { minX: -16, minY: -16, maxX: cssW + 16, maxY: cssH + 16 };
    const toCss = (p: Vec3): [number, number, number] => {
      const z = dot(sub(p, eye), forward);
      if (!Number.isFinite(z) || (!camera.ortho && z < nearZ)) return [NaN, NaN, z];
      const [sx, sy] = camera.project(p, cssW, cssH);
      return [sx, sy, z];
    };
    const projectSegmentCss = (p0: Vec3, p1: Vec3): [[number, number, number], [number, number, number]] | null => {
      const z0 = dot(sub(p0, eye), forward);
      const z1 = dot(sub(p1, eye), forward);
      if (!Number.isFinite(z0) || !Number.isFinite(z1)) return null;
      if (camera.ortho) {
        const [ax, ay] = camera.project(p0, cssW, cssH);
        const [bx, by] = camera.project(p1, cssW, cssH);
        if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) return null;
        return [[ax, ay, z0], [bx, by, z1]];
      }
      const clipped = clipSegmentToNearPlane3D(p0, p1, z0, z1, nearZ);
      if (!clipped) return null;
      const [ax, ay] = camera.project(clipped.a, cssW, cssH);
      const [bx, by] = camera.project(clipped.b, cssW, cssH);
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) return null;
      return [[ax, ay, clipped.za], [bx, by, clipped.zb]];
    };
    const depthAt = (sx: number, sy: number): number => {
      const rx = Math.round(sx / cssW * w), ry = Math.round(sy / cssH * h);
      if (rx < 0 || ry < 0 || rx >= w || ry >= h) return Infinity;
      return depth[ry * w + rx];
    };

    if (view.showGrid !== false) {
      drawCpuGrid(ctx, camera, this.theme, this.currentOrtho, projectSegmentCss, depthAt, clipBounds);
    }
    drawBodyEdges({
      ctx, drawBodies, view, instancePose,
      theme: this.theme, themeName: this.themeName, displayMode: this.displayMode,
      ortho: this.currentOrtho, lineOnly, projectSegmentCss, depthAt, clipBounds,
      sharpEdgeCache: this.sharpEdgeCache, meshWireCache: this.meshWireCache,
      scalarMapByBody: this.scalarMapByBody,
    });
    drawCpuOverlays(
      ctx,
      {
        theme: this.theme,
        displayMode: this.displayMode,
        ortho: this.currentOrtho,
        sectionHatchLines: this.sectionHatchLines,
        directCurves: this.directCurves,
        printDrawings: this.printDrawings,
        camDrawings: this.camDrawings,
        pcbDrawings: this.pcbDrawings,
        clearanceDisplay: this.clearanceDisplay,
        interferenceBoxes: this.interferenceBoxes,
        overlayLineMap: this.overlayLineMap,
        overlayPointMap: this.overlayPointMap,
        overlayLabelMap: this.overlayLabelMap,
      },
      toCss,
      projectSegmentCss,
      depthAt,
      clipBounds,
    );
  }

  // ---- picking (CPU raycast) ----

  private rayHit(x: number, y: number, camera: OrbitCamera, view: ViewState, instancesOnly: boolean): CpuRayHit | null {
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    return rayHitBodies(this.drawBodies(view), this.instancePoseState(), this.clip, x, y, cssW, cssH, camera, view, instancesOnly);
  }

  pickFace(x: number, y: number, camera: OrbitCamera, view: ViewState): FaceRef | null {
    const hit = this.rayHit(x, y, camera, view, false);
    return hit ? { body: hit.d.index, face: hit.face } : null;
  }

  pickSurfacePoint(x: number, y: number, camera: OrbitCamera): Vec3 | null {
    const view = this.view;
    if (!view) return null;
    const base = this.rayHit(x, y, camera, view, false);
    const inst = this.rayHit(x, y, camera, view, true);
    const hit = base && inst ? (base.dist <= inst.dist ? base : inst) : base ?? inst;
    return hit?.point ?? null;
  }

  pickInstanceFace(x: number, y: number, camera: OrbitCamera): { id: string; body: number; face: number } | null {
    const view = this.view;
    if (!view) return null;
    const hit = this.rayHit(x, y, camera, view, true);
    return hit?.d.instanceId ? { id: hit.d.instanceId, body: hit.d.instanceBody ?? 0, face: hit.face } : null;
  }

  pickInstance(x: number, y: number, camera: OrbitCamera): string | null {
    return this.pickInstanceFace(x, y, camera)?.id ?? null;
  }

  pickEdge(x: number, y: number, camera: OrbitCamera, view: ViewState, radius = 6, frontOnly?: boolean): EdgeRef | null {
    const occlude = frontOnly ?? !showsRearEdges(view.displayMode ?? this.displayMode);
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    const hit = pickEdgeInBodies(
      this.drawBodies(view), this.instancePoseState(), this.clip, x, y, cssW, cssH, camera, view, radius, false, occlude,
    );
    return hit ? { body: hit.d.index, edge: hit.edge } : null;
  }

  pickInstanceEdge(x: number, y: number, camera: OrbitCamera, radius = 6): { id: string; body: number; edge: number } | null {
    const view = this.view;
    if (!view) return null;
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    const hit = pickEdgeInBodies(
      this.drawBodies(view), this.instancePoseState(), this.clip, x, y, cssW, cssH, camera, view, radius, true, false,
    );
    return hit?.d.instanceId ? { id: hit.d.instanceId, body: hit.d.instanceBody ?? 0, edge: hit.edge } : null;
  }
}

export { ACCENT as CPU_ACCENT };
