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
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { OrbitCamera } from './camera';
import { ACCENT, PALETTE, showsRearEdges, type PaletteColors } from './displayPolicy';
import type { FrameCost } from './frameCost';
import {
  displayModeStatus, isBodyIsolatedOut, isCpuDisplayModeSupported, lineDisplayMode, viewportPixelRatio,
  type DisplayMode, type DisplayModeStatus, type EdgeRef, type FaceRef, type InstanceItem,
  type OverlayLabels, type OverlayLines, type OverlayPoints, type SectionHatch, type ThemeName, type ViewRenderer,
  type ViewState,
} from './viewportSceneShared';

type RGB = [number, number, number];

/** Internal raster cap: enough to verify shapes, bounded so a frame stays interactive on CPU. */
const MAX_RASTER_PIXELS = 1_600_000;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

interface DrawBody {
  body: BodyResult;
  /** Index into the base bodies, or -1 for an instance body. */
  index: number;
  instanceId?: string;
  instanceBody?: number;
  selected: boolean;
}

export class CpuRenderer implements ViewRenderer {
  readonly backend = 'cpu' as const;
  aoEnabled = false;
  interacting = false;
  /** Optional surfaces called with real content that this backend does not draw yet. */
  readonly unsupportedFeatures = new Set<string>();

  private ctx: CanvasRenderingContext2D;
  private theme: PaletteColors = PALETTE.dark;
  private bodies: BodyResult[] = [];
  private instances: InstanceItem[] = [];
  private selectedInstances: readonly string[] = [];
  private view: ViewState | null = null;
  private overlayLineMap = new Map<string, OverlayLines>();
  private overlayPointMap = new Map<string, OverlayPoints>();
  private overlayLabelMap = new Map<string, OverlayLabels>();
  private sectionHatchLines: SectionHatch | null = null;
  private lastRender: { camera: OrbitCamera; view: ViewState } | null = null;
  private displayMode: DisplayMode = 'shaded-with-edges';
  /** Depth (view-space distance) of the last raster, at raster resolution. */
  private depth: Float32Array | null = null;
  private offscreen: HTMLCanvasElement | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('CPU renderer: 2D canvas context unavailable');
    this.ctx = ctx;
  }

  setTheme(name: ThemeName): void { this.theme = PALETTE[name]; }
  setBodies(results: BodyResult[]): void { this.bodies = results; }
  setState(view: ViewState): void { this.view = view; }
  trackFrameCost(_on: boolean): void { /* CPU backend does not count GPU frame cost. */ }
  frameCosts(): Partial<Record<DisplayMode, FrameCost>> { return {}; }
  dispose(): void { this.bodies = []; this.instances = []; this.depth = null; this.sectionHatchLines = null; }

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

  setInstances(items: InstanceItem[], selected: readonly string[]): void {
    this.instances = items; this.selectedInstances = selected;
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
  setDirect(items: unknown[]): void { this.unsupported('direct objects', items.length > 0); }
  setCanvases(canvases: readonly unknown[] | null): void { this.unsupported('reference canvases', !!canvases?.length); }
  setClip(clip: unknown): void { this.unsupported('section clip', !!clip); }
  setSectionHatch(hatch: SectionHatch | null): void {
    this.sectionHatchLines = hatch && hatch.length > 0 ? hatch : null;
  }
  setMould(view: unknown): void { this.unsupported('mould view', !!view); }
  setAnalysis(mode: unknown): void { this.unsupported('surface analysis', !!mode); }
  setScalarMaps(maps: readonly unknown[] | null): void { this.unsupported('scalar maps', !!maps?.length); }
  setThreads(lines: Float32Array): void { this.unsupported('thread rings', lines.length > 0); }
  setRegions(mesh: unknown): void { this.unsupported('hole regions', !!mesh); }
  setProposalOverlay(view: unknown): void { this.unsupported('proposal overlay', !!view); }
  setClearanceDisplay(display: unknown): void { this.unsupported('clearance display', !!display); }
  setPrintDisplay(display: unknown): void { this.unsupported('print display', !!display); }
  setCamDisplay(display: unknown): void { this.unsupported('CAM display', !!display); }
  setAnnotationDrawings(drawings: readonly unknown[] | null): void { this.unsupported('annotation drawings', !!drawings?.length); }
  setPcbDrawings(drawings: readonly unknown[] | null): void { this.unsupported('PCB drawings', !!drawings?.length); }
  setIsoclines(lines: readonly unknown[] | null): void { this.unsupported('isoclines', !!lines?.length); }
  setRender(settings: unknown): void { this.unsupported('render workspace look', !!settings); }

  // ---- geometry helpers ----

  /** A body-local point in the world: gizmo transform (column-major) then offset. */
  private place(p: Vec3, index: number, view: ViewState): Vec3 {
    let [x, y, z] = p;
    const m = index >= 0 ? view.transforms?.get(index) : undefined;
    if (m) {
      const nx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const ny = m[1] * x + m[5] * y + m[9] * z + m[13];
      const nz = m[2] * x + m[6] * y + m[10] * z + m[14];
      x = nx; y = ny; z = nz;
    }
    const o = index >= 0 ? view.offsets.get(index) : undefined;
    if (o) { x += o[0]; y += o[1]; z += o[2]; }
    return [x, y, z];
  }

  private drawBodies(view: ViewState): DrawBody[] {
    const out: DrawBody[] = this.bodies.map((body, index) => ({ body, index, selected: view.selectedBodies.includes(index) }));
    for (const item of this.instances) {
      item.bodies.forEach((body, instanceBody) => out.push({
        body, index: -1, instanceId: item.id, instanceBody,
        selected: this.selectedInstances.includes(item.id),
      }));
    }
    return out;
  }

  private bodyVisible(d: DrawBody, view: ViewState): boolean {
    if (d.index < 0) return true;
    if (view.hiddenBodies?.has(d.index)) return false;
    if (isBodyIsolatedOut(view, d.index) && view.isolationContextMode === 'hide') return false;
    return true;
  }

  private bodyAlpha(d: DrawBody, view: ViewState): number {
    let a = d.index >= 0 ? (view.bodyOpacities?.get(d.index) ?? 1) : 1;
    if (d.index >= 0 && view.ghostBodies.has(d.index)) a *= 0.35;
    if (d.index >= 0 && isBodyIsolatedOut(view, d.index)) a *= 0.15;
    if (view.displayMode === 'x-ray') a *= 0.3;
    return a;
  }

  bounds(visibleOnly = false): { min: Vec3; max: Vec3 } | null {
    const view = this.view;
    let min: Vec3 | null = null, max: Vec3 | null = null;
    for (const d of this.drawBodies(view ?? { selectedBodies: [], offsets: new Map(), ghostBodies: new Set(), hoverFace: null, hoverEdge: null, selectedFaces: [], selectedEdges: [] })) {
      if (visibleOnly && view && !this.bodyVisible(d, view)) continue;
      const b = d.body.mesh.bounds;
      const lo = view ? this.place(b.min, d.index, view) : b.min;
      const hi = view ? this.place(b.max, d.index, view) : b.max;
      if (!min || !max) { min = [...lo] as Vec3; max = [...hi] as Vec3; continue; }
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], lo[k], hi[k]); max[k] = Math.max(max[k], lo[k], hi[k]); }
    }
    return min && max ? { min, max } : null;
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

    const { eye, forward } = camera.basis();
    const light = unit([-0.45, 0.55, 0.7].map((v, k) => {
      const { right, up } = camera.basis();
      return right[k] * v + up[k] * [0.55, 0.7, -0.45][k] - forward[k] * 0.7;
    }) as Vec3);
    const lineOnly = lineDisplayMode(this.displayMode);
    const selectedFaces = new Set(view.selectedFaces.map(f => `${f.body}:${f.face}`));
    const hoverFace = view.hoverFace ? `${view.hoverFace.body}:${view.hoverFace.face}` : null;

    const project = (p: Vec3): [number, number, number] => {
      const [sx, sy] = camera.project(p, w, h);
      return [sx, sy, dot(sub(p, eye), forward)];
    };

    for (const d of this.drawBodies(view)) {
      if (!this.bodyVisible(d, view)) continue;
      const alpha = this.bodyAlpha(d, view);
      const wireContext = d.index >= 0 && isBodyIsolatedOut(view, d.index) && view.isolationContextMode === 'wireframe';
      const mesh = d.body.mesh;
      const pos = mesh.positions, idx = mesh.indices, faceOf = mesh.faceOfVertex;
      const base: RGB = (d.index >= 0 ? view.bodyColors?.get(d.index) : undefined) ?? this.theme.base;
      if (!lineOnly && !wireContext) {
        for (let t = 0; t < idx.length; t += 3) {
          const vs = [idx[t], idx[t + 1], idx[t + 2]];
          const world = vs.map(v => this.place([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d.index, view));
          const n = unit(cross(sub(world[1], world[0]), sub(world[2], world[0])));
          const face = Math.round(faceOf[vs[0]]);
          let color: RGB = d.index >= 0 ? (view.faceColors?.get(d.index)?.get(face) ?? base) : base;
          const shade = 0.38 + 0.62 * Math.abs(dot(n, light));
          color = [color[0] * shade, color[1] * shade, color[2] * shade];
          if (d.selected) color = mix(color, this.theme.selection, 0.28);
          if (d.index >= 0 && view.hoverBody === d.index) color = mix(color, this.theme.selectionHover, 0.12);
          if (d.index >= 0 && selectedFaces.has(`${d.index}:${face}`)) color = mix(color, this.theme.selection, 0.64);
          else if (d.index >= 0 && hoverFace === `${d.index}:${face}`) color = mix(color, this.theme.selectionHover, 0.3);
          const scr = world.map(project);
          this.rasterTriangle(px, depth, w, h, scr, color, alpha);
        }
      } else if (lineOnly && this.displayMode !== 'wireframe') {
        // Depth-occluding silhouette fill for hidden-line modes (wireframe draws edges only, zero triangle fill, #402).
        for (let t = 0; t < idx.length; t += 3) {
          const world = [idx[t], idx[t + 1], idx[t + 2]].map(v =>
            this.place([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d.index, view));
          this.rasterTriangle(px, depth, w, h, world.map(project), this.theme.lineModeFill, 1);
        }
      }
    }

    if (!this.offscreen) this.offscreen = document.createElement('canvas');
    this.offscreen.width = w; this.offscreen.height = h;
    this.offscreen.getContext('2d')!.putImageData(img, 0, 0);
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(this.offscreen, 0, 0, backW, backH);
    // Vector passes in CSS pixels.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toCss = (p: Vec3): [number, number, number] => {
      const [sx, sy] = camera.project(p, cssW, cssH);
      return [sx, sy, dot(sub(p, eye), forward)];
    };
    const depthAt = (sx: number, sy: number): number => {
      const rx = Math.round(sx / cssW * w), ry = Math.round(sy / cssH * h);
      if (rx < 0 || ry < 0 || rx >= w || ry >= h) return Infinity;
      return depth[ry * w + rx];
    };
    this.drawGrid(ctx, camera, toCss, depthAt);
    this.drawEdges(ctx, view, toCss, depthAt, lineOnly);
    this.drawOverlays(ctx, toCss);
  }

  private rasterTriangle(
    px: Uint8ClampedArray, depth: Float32Array, w: number, h: number,
    scr: [number, number, number][], color: RGB, alpha: number,
  ): void {
    const [a, b, c] = scr;
    if (a[2] <= 0 || b[2] <= 0 || c[2] <= 0) return;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    const r = Math.round(color[0] * 255), g = Math.round(color[1] * 255), bl = Math.round(color[2] * 255);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const w0 = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area;
        const w1 = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        // Perspective-correct-ish depth via reciprocal interpolation.
        const z = 1 / (w0 / a[2] + w1 / b[2] + w2 / c[2]);
        const i = y * w + x;
        if (z >= depth[i]) continue;
        const o = i * 4;
        if (alpha >= 0.999) {
          depth[i] = z; px[o] = r; px[o + 1] = g; px[o + 2] = bl; px[o + 3] = 255;
        } else {
          px[o] = Math.round(r * alpha + px[o] * (1 - alpha));
          px[o + 1] = Math.round(g * alpha + px[o + 1] * (1 - alpha));
          px[o + 2] = Math.round(bl * alpha + px[o + 2] * (1 - alpha));
          px[o + 3] = 255;
          if (alpha > 0.5) depth[i] = z;
        }
      }
    }
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D, camera: OrbitCamera,
    toCss: (p: Vec3) => [number, number, number], depthAt: (x: number, y: number) => number,
  ): void {
    const extent = Math.max(100, camera.distance * 1.2);
    const step = extent > 600 ? 100 : extent > 250 ? 50 : 10;
    const cx = Math.round(camera.target[0] / step) * step, cy = Math.round(camera.target[1] / step) * step;
    ctx.lineWidth = 1;
    for (let gx = cx - extent; gx <= cx + extent; gx += step) {
      this.strokeSegment(ctx, toCss([gx, cy - extent, 0]), toCss([gx, cy + extent, 0]), this.theme.grid, gx % (step * 5) === 0 ? 0.28 : 0.13, depthAt);
    }
    for (let gy = cy - extent; gy <= cy + extent; gy += step) {
      this.strokeSegment(ctx, toCss([cx - extent, gy, 0]), toCss([cx + extent, gy, 0]), this.theme.grid, gy % (step * 5) === 0 ? 0.28 : 0.13, depthAt);
    }
    // Axes through the origin.
    this.strokeSegment(ctx, toCss([-extent, 0, 0]), toCss([extent, 0, 0]), [0.85, 0.3, 0.3], 0.55, depthAt);
    this.strokeSegment(ctx, toCss([0, -extent, 0]), toCss([0, extent, 0]), [0.3, 0.75, 0.35], 0.55, depthAt);
  }

  private strokeSegment(
    ctx: CanvasRenderingContext2D, a: [number, number, number], b: [number, number, number],
    color: RGB, alpha: number, depthAt?: (x: number, y: number) => number, width = 1, dashedRear = false,
  ): void {
    if (a[2] <= 0 || b[2] <= 0) return;
    let occluded = false;
    if (depthAt) {
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
      occluded = mz > depthAt(mx, my) + Math.max(0.5, mz * 0.01);
      if (occluded && !dashedRear) return;
    }
    ctx.strokeStyle = `rgba(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)},${occluded ? alpha * 0.42 : alpha})`;
    ctx.lineWidth = width;
    if (occluded && dashedRear) ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    if (occluded && dashedRear) ctx.setLineDash([]);
  }

  private drawEdges(
    ctx: CanvasRenderingContext2D, view: ViewState,
    toCss: (p: Vec3) => [number, number, number], depthAt: (x: number, y: number) => number,
    lineOnly: boolean,
  ): void {
    const selected = new Set(view.selectedEdges.map(e => `${e.body}:${e.edge}`));
    const hover = view.hoverEdge ? `${view.hoverEdge.body}:${view.hoverEdge.edge}` : null;
    const hideUnselectedEdges = (this.displayMode as string) === 'shaded';
    const isWireframe = this.displayMode === 'wireframe';
    const isXRay = this.displayMode === 'x-ray';
    const isHiddenDashed = this.displayMode === 'hidden-lines-dashed';
    const edgeDepthTest = isWireframe || isXRay ? undefined : depthAt;
    for (const d of this.drawBodies(view)) {
      if (!this.bodyVisible(d, view)) continue;
      const mesh = d.body.mesh;
      const lines = mesh.edgeLines, edgeOf = mesh.edgeOfSegment;
      const segCount = Math.floor(lines.length / 6);
      const edgeStride = edgeOf.length === segCount * 2 ? 2 : 1;
      for (let s = 0; s + 5 < lines.length; s += 6) {
        const edge = Math.round(edgeOf[(s / 6) * edgeStride]);
        const key = d.index >= 0 ? `${d.index}:${edge}` : '';
        const isSelected = selected.has(key);
        const isHover = hover === key;
        if (hideUnselectedEdges && !isSelected && !isHover) continue;
        const a = toCss(this.place([lines[s], lines[s + 1], lines[s + 2]], d.index, view));
        const b = toCss(this.place([lines[s + 3], lines[s + 4], lines[s + 5]], d.index, view));
        if (isSelected) this.strokeSegment(ctx, a, b, this.theme.selection, 1, undefined, 2.5);
        else if (isHover) this.strokeSegment(ctx, a, b, this.theme.selectionHover, 1, undefined, 2);
        else this.strokeSegment(ctx, a, b, lineOnly ? this.theme.lineModeEdge : this.theme.edge, lineOnly ? 0.95 : isXRay ? 0.65 : 0.75, edgeDepthTest, 1, isHiddenDashed);
      }
    }
  }

  private drawOverlays(ctx: CanvasRenderingContext2D, toCss: (p: Vec3) => [number, number, number]): void {
    if (this.sectionHatchLines && this.sectionHatchLines.length > 0) {
      ctx.strokeStyle = this.theme === PALETTE.light ? 'rgba(37, 99, 235, 0.72)' : 'rgba(125, 180, 255, 0.78)';
      ctx.lineWidth = 1.15;
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      for (const entry of this.sectionHatchLines) {
        const seg = entry.segments;
        for (let s = 0; s + 5 < seg.length; s += 6) {
          const a = toCss([seg[s], seg[s + 1], seg[s + 2]]);
          const b = toCss([seg[s + 3], seg[s + 4], seg[s + 5]]);
          if (a[2] <= 0 || b[2] <= 0) continue;
          ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        }
      }
      ctx.stroke();
    }
    for (const lines of this.overlayLineMap.values()) {
      ctx.strokeStyle = lines.color; ctx.lineWidth = lines.width;
      ctx.globalAlpha = lines.opacity ?? 1;
      if (lines.dash) ctx.setLineDash([...lines.dash]);
      ctx.beginPath();
      const seg = lines.segments;
      for (let s = 0; s + 5 < seg.length; s += 6) {
        const a = toCss([seg[s], seg[s + 1], seg[s + 2]]);
        const b = toCss([seg[s + 3], seg[s + 4], seg[s + 5]]);
        if (a[2] <= 0 || b[2] <= 0) continue;
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    for (const points of this.overlayPointMap.values()) {
      ctx.fillStyle = points.color ?? '#e8b45a';
      ctx.globalAlpha = points.opacity ?? 1;
      const pos = points.positions;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const [x, y, z] = toCss([pos[i], pos[i + 1], pos[i + 2]]);
        if (z <= 0) continue;
        ctx.beginPath(); ctx.arc(x, y, points.size / 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    for (const labels of this.overlayLabelMap.values()) {
      ctx.font = '12px sans-serif'; ctx.fillStyle = labels.color;
      ctx.globalAlpha = labels.opacity ?? 1;
      for (const label of labels.labels) {
        const [x, y, z] = toCss([label.at[0], label.at[1], label.at[2]]);
        if (z <= 0) continue;
        ctx.fillText(label.text, x + (label.offset?.[0] ?? 0), y + (label.offset?.[1] ?? 0));
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---- picking (CPU raycast) ----

  private rayHit(
    x: number, y: number, camera: OrbitCamera, view: ViewState, instancesOnly: boolean,
  ): { d: DrawBody; face: number; dist: number; point: Vec3 } | null {
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    camera.aspect = cssW / cssH;
    const { origin, dir } = camera.ray((x / cssW) * 2 - 1, 1 - (y / cssH) * 2);
    let best: { d: DrawBody; face: number; dist: number; point: Vec3 } | null = null;
    for (const d of this.drawBodies(view)) {
      if (instancesOnly !== (d.index < 0)) continue;
      if (!this.bodyVisible(d, view)) continue;
      if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
      const mesh = d.body.mesh;
      const pos = mesh.positions, idx = mesh.indices, faceOf = mesh.faceOfVertex;
      for (let t = 0; t < idx.length; t += 3) {
        const vs = [idx[t], idx[t + 1], idx[t + 2]];
        const [a, b, c] = vs.map(v => this.place([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d.index, view));
        const e1 = sub(b, a), e2 = sub(c, a);
        const p = cross(dir, e2);
        const det = dot(e1, p);
        if (Math.abs(det) < 1e-12) continue;
        const inv = 1 / det;
        const tv = sub(origin, a);
        const u = dot(tv, p) * inv;
        if (u < -1e-9 || u > 1 + 1e-9) continue;
        const q = cross(tv, e1);
        const v = dot(dir, q) * inv;
        if (v < -1e-9 || u + v > 1 + 1e-9) continue;
        const dist = dot(e2, q) * inv;
        if (dist <= 0 || (best && dist >= best.dist)) continue;
        best = {
          d, face: Math.round(faceOf[vs[0]] ?? 0), dist,
          point: [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist, origin[2] + dir[2] * dist],
        };
      }
    }
    return best;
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
    const hit = this.pickEdgeIn(x, y, camera, view, radius, false, occlude);
    return hit ? { body: hit.d.index, edge: hit.edge } : null;
  }

  pickInstanceEdge(x: number, y: number, camera: OrbitCamera, radius = 6): { id: string; body: number; edge: number } | null {
    const view = this.view;
    if (!view) return null;
    const hit = this.pickEdgeIn(x, y, camera, view, radius, true, false);
    return hit?.d.instanceId ? { id: hit.d.instanceId, body: hit.d.instanceBody ?? 0, edge: hit.edge } : null;
  }

  private pickEdgeIn(
    x: number, y: number, camera: OrbitCamera, view: ViewState, radius: number, instancesOnly: boolean, occlude = false,
  ): { d: DrawBody; edge: number; dist: number } | null {
    const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
    camera.aspect = cssW / cssH;
    const eye = camera.eye();
    const forward = unit(sub(camera.target, eye));
    let best: { d: DrawBody; edge: number; dist: number; depth: number } | null = null;
    for (const d of this.drawBodies(view)) {
      if (instancesOnly !== (d.index < 0)) continue;
      if (!this.bodyVisible(d, view)) continue;
      if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
      const mesh = d.body.mesh;
      const lines = mesh.edgeLines, edgeOf = mesh.edgeOfSegment;
      const segCount = Math.floor(lines.length / 6);
      const edgeStride = edgeOf.length === segCount * 2 ? 2 : 1;
      for (let s = 0; s + 5 < lines.length; s += 6) {
        const a3 = this.place([lines[s], lines[s + 1], lines[s + 2]], d.index, view);
        const b3 = this.place([lines[s + 3], lines[s + 4], lines[s + 5]], d.index, view);
        const za = dot(sub(a3, eye), forward);
        const zb = dot(sub(b3, eye), forward);
        if (za <= 0 || zb <= 0) continue;
        const a = camera.project(a3, cssW, cssH), b = camera.project(b3, cssW, cssH);
        const abx = b[0] - a[0], aby = b[1] - a[1];
        const len2 = abx * abx + aby * aby;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / len2)) : 0;
        const px = a[0] + abx * t;
        const py = a[1] + aby * t;
        const dist = Math.hypot(x - px, y - py);
        if (dist > radius) continue;
        const depth = za + (zb - za) * t;
        if (occlude) {
          const tol = Math.max(0.25, depth * 0.01);
          // Confirm occlusion analytically via exact CPU raycast so hidden rear edges behind
          // solid faces never steal picks while visible front/silhouette edges stay crisp (#411).
          const hit = this.rayHit(px, py, camera, view, instancesOnly);
          if (hit) {
            const hitDepth = dot(sub(hit.point, eye), forward);
            if (depth > hitDepth + tol) continue;
          }
        }
        const edgeIdx = Math.round(edgeOf[(s / 6) * edgeStride]);
        if (!best || dist < best.dist - 1 || (dist <= best.dist + 1 && depth < best.depth)) {
          best = { d, edge: edgeIdx, dist, depth };
        }
      }
    }
    return best;
  }
}

export { ACCENT as CPU_ACCENT };
