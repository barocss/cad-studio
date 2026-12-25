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
import { isSharpFilletableEdge } from '../app/bodySharpEdges';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { rgbOf } from '@barocss/cad-model/app';
import type { Appearance, RenderSettings } from '@barocss/cad-model/doc';
import type { DirectDisplay } from '@barocss/cad-model/engine/direct';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { resolveBaseBodyRenderAppearance, resolveInstanceBodyRenderAppearance } from './renderAppearanceResolve';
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
  clipHiddenEdgeSegment,
  clipSegmentToNearPlane3D,
  computeHiddenEdgeDepthTolerance,
  type ScreenClipBounds,
} from './cpuHiddenEdgeSubdivision';
import { extractMeshWireframeLines, isFacetedDisplayBody, type MeshWireframeData } from './meshWireframeGeometry';
import {
  displayModeStatus, isBodyIsolatedOut, isCpuDisplayModeSupported, lineDisplayMode, viewportPixelRatio,
  type DisplayMode, type DisplayModeStatus, type EdgeRef, type FaceRef, type InstanceItem,
  type OverlayLabels, type OverlayLines, type OverlayPoints, type SectionClip, type SectionHatch, type ThemeName, type ViewRenderer,
  type ViewState,
} from './viewportSceneShared';
import { isValidSectionClip } from './sectionView';

type ExactCurvatureSurface = {
  kind?: string;
  r?: number;
  R?: number;
  half?: number;
  halfAngle?: number;
};

/**
 * Computes normalized curvature intensity in `[0, 1]` for CPU Curvature Analysis across
 * all 4 metrics (`mean`, `gaussian`, `max`, `min`), using exact analytic principal curvatures
 * `(k1, k2)` when available (cylinders/linear fillets have `k2 = 0` so Gaussian `K = 0` and
 * Min `κ₂ = 0`, while spheres have `k1 = k2 = 1/R` so `K = 1/R² > 0`) and a 2×2 Weingarten
 * shape-operator estimate from triangle vertex normals as fallback.
 */
export function computeCpuCurvatureNorm(
  face: { kind?: string; radius?: number; exact?: unknown } | undefined,
  normals: Float32Array | undefined,
  verts: readonly [number, number, number],
  world: readonly [Vec3, Vec3, Vec3],
  faceNormal: Vec3,
  metric: string,
  scale: number,
): number {
  const safeScale = Math.max(0.05, Number.isFinite(scale) ? scale : 1);
  let k1 = 0;
  let k2 = 0;
  const exact = face?.exact as ExactCurvatureSurface | undefined;
  const faceRadius = face && typeof face.radius === 'number' && Number.isFinite(face.radius) && face.radius > 1e-6
    ? face.radius
    : undefined;

  if (!face || exact?.kind === 'plane' || face.kind === 'plane') {
    k1 = 0;
    k2 = 0;
  } else if (exact?.kind === 'sphere') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) {
      k1 = 1 / r;
      k2 = 1 / r;
    }
  } else if (exact?.kind === 'cylinder') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) {
      k1 = 1 / r;
      k2 = 0;
    }
  } else if (exact?.kind === 'cone') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const half = typeof exact.half === 'number' ? exact.half : typeof exact.halfAngle === 'number' ? exact.halfAngle : 0;
    if (r) {
      k1 = Math.abs(Math.cos(half)) / r;
      k2 = 0;
    }
  } else if (exact?.kind === 'torus') {
    const minor = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const major = typeof exact.R === 'number' && Number.isFinite(exact.R) && exact.R > 1e-6 ? exact.R : undefined;
    if (minor) {
      k1 = 1 / minor;
      k2 = major ? 1 / (major + minor) : 0;
    }
  } else if (normals) {
    // 2×2 Weingarten shape operator on the triangle tangent plane so tessellated cylinders/fillets
    // without `face.exact` still yield `k2 ≈ 0` (and thus Gaussian K ≈ 0, Min κ₂ ≈ 0).
    const readN = (vi: number): Vec3 => {
      const nx = normals[vi * 3], ny = normals[vi * 3 + 1], nz = normals[vi * 3 + 2];
      const mag = Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz) ? Math.hypot(nx, ny, nz) : 0;
      return mag > 1e-6 ? [nx / mag, ny / mag, nz / mag] : faceNormal;
    };
    const n0 = readN(verts[0]);
    const n1 = readN(verts[1]);
    const n2 = readN(verts[2]);
    const e1 = sub(world[1], world[0]);
    const e2 = sub(world[2], world[0]);
    const e1Len = Math.hypot(e1[0], e1[1], e1[2]);
    if (e1Len > 1e-6) {
      const u: Vec3 = [e1[0] / e1Len, e1[1] / e1Len, e1[2] / e1Len];
      const e2DotU = dot(e2, u);
      const vRaw: Vec3 = [e2[0] - e2DotU * u[0], e2[1] - e2DotU * u[1], e2[2] - e2DotU * u[2]];
      const vLen = Math.hypot(vRaw[0], vRaw[1], vRaw[2]);
      if (vLen > 1e-6) {
        const v: Vec3 = [vRaw[0] / vLen, vRaw[1] / vLen, vRaw[2] / vLen];
        const dn1 = sub(n1, n0);
        const dn2 = sub(n2, n0);
        const s11 = dot(dn1, u) / e1Len;
        const s21 = dot(dn1, v) / e1Len;
        const s12Raw = (dot(dn2, u) - e2DotU * s11) / vLen;
        const s22 = (dot(dn2, v) - e2DotU * s21) / vLen;
        const s12 = 0.5 * (s21 + s12Raw);
        const tr = s11 + s22;
        const disc = Math.sqrt(Math.max(0, (s11 - s22) * (s11 - s22) + 4 * s12 * s12));
        const p1 = Math.abs(0.5 * (tr + disc));
        const p2 = Math.abs(0.5 * (tr - disc));
        k1 = Math.max(p1, p2);
        k2 = Math.min(p1, p2);
        // Suppress tiny tessellation noise along the zero-curvature generator of ruled surfaces.
        if (k1 > 1e-4 && k2 < k1 * 0.05) k2 = 0;
      } else if (faceRadius) {
        k1 = 1 / faceRadius;
        k2 = 0;
      }
    } else if (faceRadius) {
      k1 = 1 / faceRadius;
      k2 = 0;
    }
  } else if (faceRadius) {
    // Fallback for curved faces with a single analytic radius (cylinders, linear fillets): k2 = 0.
    k1 = 1 / faceRadius;
    k2 = 0;
  }

  if (metric === 'gaussian') {
    const gaussianK = Math.abs(k1 * k2);
    return Math.min(1, (gaussianK * safeScale) / 0.04);
  }
  if (metric === 'max' || metric === 'radius') {
    const kMax = Math.max(Math.abs(k1), Math.abs(k2));
    return Math.min(1, (kMax * safeScale) / 0.2);
  }
  if (metric === 'min') {
    const kMin = Math.min(Math.abs(k1), Math.abs(k2));
    return Math.min(1, (kMin * safeScale) / 0.2);
  }
  const meanH = 0.5 * (Math.abs(k1) + Math.abs(k2));
  return Math.min(1, (meanH * safeScale) / 0.2);
}

/** Returns true when a world-space point lies on the cut-away side of an active section clip. */
export function isPointClippedBySection(
  clip: SectionClip | null,
  px: number,
  py: number,
  pz: number,
  instancesOnly: boolean,
  instanceId?: string,
): boolean {
  if (!clip || clip.planes.length === 0) return false;
  if (!instancesOnly && clip.bodies === false) return false;
  if (instancesOnly && instanceId && clip.planes.length === 1 && clip.excludedInstances?.includes(instanceId)) {
    return false;
  }
  const eps = 1e-4;
  if (clip.cutout) {
    return clip.planes.every(p => p.normal[0] * px + p.normal[1] * py + p.normal[2] * pz < p.offset - eps);
  }
  return clip.planes.some(p => p.normal[0] * px + p.normal[1] * py + p.normal[2] * pz < p.offset - eps);
}

type RGB = [number, number, number];

/** Internal raster cap: enough to verify shapes, bounded so a frame stays interactive on CPU. */
const MAX_RASTER_PIXELS = 1_600_000;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function parseHexRgb(hex: string, fallback: RGB = [0.55, 0.58, 0.62]): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function sampleScalarMapColor(map: ScalarMap, value: number): RGB {
  const stops = map.legend.stops;
  if (!Number.isFinite(value) || stops.length === 0) return parseHexRgb(map.missing ?? '#6e7681');
  if (value <= stops[0][0]) return parseHexRgb(map.below ?? stops[0][1]);
  const last = stops.length - 1;
  if (value >= stops[last][0]) return parseHexRgb(map.above ?? stops[last][1]);
  for (let i = 0; i < last; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (value <= v1) {
      const span = v1 - v0;
      const t = span > 1e-12 ? Math.max(0, Math.min(1, (value - v0) / span)) : 0;
      return mix(parseHexRgb(c0), parseHexRgb(c1), t);
    }
  }
  return parseHexRgb(stops[last][1]);
}

interface CpuZebraState {
  axis: 'horizontal' | 'vertical' | 'diagonal';
  stripeCount: number;
  contrast: number;
}

/** Analytically integrated 50% square-wave antiderivative matching `@barocss/gpu` Zebra stripes. */
function zebraIntegral(x: number): number {
  const fl = Math.floor(x);
  return 0.5 * fl + Math.min(x - fl, 0.5);
}

/** Fast slab test against a padded world AABB (handles 0-thickness planar open surfaces cleanly, #479). */
function rayHitsAabb(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  maxDist: number,
): boolean {
  const pad = 1e-3;
  const loX = minX - pad, hiX = maxX + pad;
  const loY = minY - pad, hiY = maxY + pad;
  const loZ = minZ - pad, hiZ = maxZ + pad;
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-12) {
    if (ox < loX || ox > hiX) return false;
  } else {
    const inv = 1 / dx;
    let t0 = (loX - ox) * inv, t1 = (hiX - ox) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < loY || oy > hiY) return false;
  } else {
    const inv = 1 / dy;
    let t0 = (loY - oy) * inv, t1 = (hiY - oy) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < loZ || oz > hiZ) return false;
  } else {
    const inv = 1 / dz;
    let t0 = (loZ - oz) * inv, t1 = (hiZ - oz) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  return tMax >= 0;
}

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
  private directCurves: { id: string; segments: Float32Array; selected: boolean; preview: boolean }[] = [];
  private scalarMapByBody = new Map<string, ScalarMap>();
  private zebraAnalysis: CpuZebraState | null = null;
  private draftAnalysis: { pullAxis: 'x' | 'y' | 'z' | '-x' | '-y' | '-z'; draftAngleDeg: number } | null = null;
  private curvatureAnalysis: { scale: number; metric: string } | null = null;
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

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('CPU renderer: 2D canvas context unavailable');
    this.ctx = ctx;
  }

  private themeName: ThemeName = 'dark';
  private meshWireCache = new WeakMap<Float32Array | Float64Array, MeshWireframeData>();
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
    if (this.directCurves.length === 0) return null;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    let bestId: string | null = null;
    let bestD2 = 64; // 8px tolerance
    for (const curve of this.directCurves) {
      if (curve.preview) continue;
      const seg = curve.segments;
      for (let s = 0; s + 5 < seg.length; s += 6) {
        const a = cam.project([seg[s], seg[s + 1], seg[s + 2]], w, h);
        const b = cam.project([seg[s + 3], seg[s + 4], seg[s + 5]], w, h);
        if (!Number.isFinite(a[0]) || !Number.isFinite(b[0]) || a[2] <= 0 || b[2] <= 0) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len2 = dx * dx + dy * dy;
        const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
        const px = a[0] + t * dx - x, py = a[1] + t * dy - y;
        const d2 = px * px + py * py;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestId = curve.id;
        }
      }
    }
    return bestId;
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
    this.zebraAnalysis = null;
    this.draftAnalysis = null;
    this.curvatureAnalysis = null;
    if (!mode) return;
    if (mode === 'zebra') {
      this.zebraAnalysis = { axis: 'horizontal', stripeCount: 12, contrast: 1 };
      return;
    }
    if (mode === 'draft') {
      this.draftAnalysis = { pullAxis: 'z', draftAngleDeg: 2 };
      return;
    }
    if (mode === 'curvature') {
      this.curvatureAnalysis = { scale: 1, metric: 'mean' };
      return;
    }
    if (typeof mode === 'object') {
      if (mode.kind === 'zebra') {
        this.zebraAnalysis = {
          axis: mode.axis ?? 'horizontal',
          stripeCount: Math.max(1, mode.stripeCount ?? 12),
          contrast: Math.max(0, Math.min(1, mode.contrast ?? 1)),
        };
        return;
      }
      if (mode.kind === 'draft') {
        this.draftAnalysis = {
          pullAxis: mode.pullAxis ?? 'z',
          draftAngleDeg: Math.max(0, mode.draftAngle ?? 2),
        };
        return;
      }
      if (mode.kind === 'curvature') {
        this.curvatureAnalysis = {
          scale: Math.max(0.05, mode.curvatureScale ?? 1),
          metric: mode.curvatureMetric ?? 'mean',
        };
        return;
      }
    }
    this.unsupported('surface analysis', true);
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

  // ---- geometry helpers ----

  /** Active column-major 4×4 transform for a body or placed assembly instance (#520). */
  private matrixOf(d: DrawBody, view: ViewState): Float64Array | undefined {
    if (d.index >= 0) return view.transforms?.get(d.index);
    const id = d.instanceId;
    if (!id) return undefined;
    const pose = this.instanceTransforms?.get(id);
    const drag = this.instancePreview?.id === id ? this.instancePreview.matrix : undefined;
    if (drag && pose) {
      const out = new Float64Array(16);
      for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 4; row++) {
          out[col * 4 + row] =
            drag[row] * pose[col * 4]
            + drag[4 + row] * pose[col * 4 + 1]
            + drag[8 + row] * pose[col * 4 + 2]
            + drag[12 + row] * pose[col * 4 + 3];
        }
      }
      return out;
    }
    return drag ?? pose;
  }

  /** A body-local or placed-instance point in the world: transform (column-major) then offset. */
  private place(p: Vec3, d: DrawBody, view: ViewState): Vec3 {
    let [x, y, z] = p;
    const m = this.matrixOf(d, view);
    if (m) {
      const nx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const ny = m[1] * x + m[5] * y + m[9] * z + m[13];
      const nz = m[2] * x + m[6] * y + m[10] * z + m[14];
      x = nx; y = ny; z = nz;
    }
    const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
    if (o) { x += o[0]; y += o[1]; z += o[2]; }
    return [x, y, z];
  }

  private placeNormal(n: Vec3, d: DrawBody, view: ViewState): Vec3 {
    const m = this.matrixOf(d, view);
    if (!m) return unit(n);
    return unit([
      m[0] * n[0] + m[4] * n[1] + m[8] * n[2],
      m[1] * n[0] + m[5] * n[1] + m[9] * n[2],
      m[2] * n[0] + m[6] * n[1] + m[10] * n[2],
    ]);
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
    const direct = this.renderSettings.appearances[`face:${d.body.key}:${faceName}`];
    if (direct) return direct;
    if (d.index >= 0) {
      const lookKey = view.bodyLookKeys?.get(d.index);
      if (lookKey) {
        const byLook = this.renderSettings.appearances[`face:${lookKey}:${faceName}`];
        if (byLook) return byLook;
      }
    }
    return null;
  }

  private bodyAlpha(d: DrawBody, view: ViewState, renderApp?: Appearance | null): number {
    let a = d.index >= 0 ? (view.bodyOpacities?.get(d.index) ?? 1) : 1;
    const app = renderApp !== undefined ? renderApp : this.resolveRenderAppearance(d, view);
    if (app && typeof app.opacity === 'number' && Number.isFinite(app.opacity) && app.opacity < 1) {
      a *= Math.max(0.05, Math.min(1, app.opacity));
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
    let min: Vec3 | null = null, max: Vec3 | null = null;
    for (const d of this.drawBodies(fallbackView)) {
      if (visibleOnly && this.view && !this.bodyVisible(d, this.view)) continue;
      const b = d.body.mesh.bounds;
      const xs: [number, number] = [b.min[0], b.max[0]];
      const ys: [number, number] = [b.min[1], b.max[1]];
      const zs: [number, number] = [b.min[2], b.max[2]];
      for (let ix = 0; ix < 2; ix++) {
        for (let iy = 0; iy < 2; iy++) {
          for (let iz = 0; iz < 2; iz++) {
            const p = this.place([xs[ix], ys[iy], zs[iz]], d, fallbackView);
            if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
            if (!min || !max) {
              min = [p[0], p[1], p[2]];
              max = [p[0], p[1], p[2]];
            } else {
              for (let k = 0; k < 3; k++) {
                if (p[k] < min[k]) min[k] = p[k];
                if (p[k] > max[k]) max[k] = p[k];
              }
            }
          }
        }
      }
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

    const project = (p: Vec3): [number, number, number] => {
      const [sx, sy] = camera.project(p, w, h);
      return [sx, sy, dot(sub(p, eye), forward)];
    };

    for (const d of this.drawBodies(view)) {
      if (!this.bodyVisible(d, view)) continue;
      const renderApp = this.resolveRenderAppearance(d, view);
      const alpha = this.bodyAlpha(d, view, renderApp);
      const wireContext = d.index >= 0 && isBodyIsolatedOut(view, d.index) && view.isolationContextMode === 'wireframe';
      const mesh = d.body.mesh;
      const pos = mesh.positions, idx = mesh.indices, faceOf = mesh.faceOfVertex;
      const isSheet = d.body.family === 'surface' || d.body.topology?.kind === 'sheet';
      // Bias open sheet/surface bodies slightly closer in view-space depth so 0 mm Copy Surface never Z-fights its parent solid face (#1439).
      const solidBiasIndex = !isSheet && d.index > 0 ? (d.index % 16) : 0;
      const projectBody = isSheet
        ? (p: Vec3): [number, number, number] => {
            const s = project(p);
            return [s[0], s[1], s[2] * 0.9985];
          }
        : solidBiasIndex > 0
          ? (p: Vec3): [number, number, number] => {
              const s = project(p);
              // Tiny deterministic per-body depth bias breaks coplanar Z-fighting between overlapping solids before Boolean (#1904).
              return [s[0], s[1], this.currentOrtho ? s[2] + solidBiasIndex * 1e-3 : s[2] * (1 + solidBiasIndex * 2e-5)];
            }
          : project;
      const customBodyColor = d.index >= 0 ? view.bodyColors?.get(d.index) : undefined;
      const base: RGB = renderApp
        ? rgbOf(renderApp.color)
        : (customBodyColor ?? (isSheet ? mix(this.theme.base, [0.56, 0.76, 0.94], 0.28) : this.theme.base));
      const zebra = this.zebraAnalysis;
      const sm = this.scalarMapByBody.get(d.body.key);
      if (!lineOnly && !wireContext) {
        if (zebra) {
          const nrm = mesh.normals;
          for (let t = 0; t < idx.length; t += 3) {
            const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
            const w0 = this.place([pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]], d, view);
            const w1 = this.place([pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]], d, view);
            const w2 = this.place([pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]], d, view);
            const faceN = unit(cross(sub(w1, w0), sub(w2, w0)));
            const vertN = (v: number): Vec3 => {
              const o = v * 3;
              if (nrm && o + 2 < nrm.length && Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) > 1e-6) {
                return this.placeNormal([nrm[o], nrm[o + 1], nrm[o + 2]], d, view);
              }
              return faceN;
            };
            this.rasterTriangleZebra(
              px, depth, w, h,
              [projectBody(w0), projectBody(w1), projectBody(w2)],
              [w0, w1, w2],
              [vertN(i0), vertN(i1), vertN(i2)],
              eye, forward, right, up, camera.ortho, zebra, alpha,
            );
          }
        } else if (sm) {
          const sPos = sm.mesh?.positions ?? pos;
          const sIdx = sm.mesh?.indices ?? idx;
          const vals = sm.values;
          for (let t = 0; t < sIdx.length; t += 3) {
            const i0 = sIdx[t], i1 = sIdx[t + 1], i2 = sIdx[t + 2];
            const world = [i0, i1, i2].map(v => this.place([sPos[v * 3], sPos[v * 3 + 1], sPos[v * 3 + 2]], d, view));
            const rawFaceCross = cross(sub(world[1], world[0]), sub(world[2], world[0]));
            const rawFaceLen = Math.hypot(rawFaceCross[0], rawFaceCross[1], rawFaceCross[2]);
            const n: Vec3 = Number.isFinite(rawFaceLen) && rawFaceLen > 1e-12
              ? [rawFaceCross[0] / rawFaceLen, rawFaceCross[1] / rawFaceLen, rawFaceCross[2] / rawFaceLen]
              : [0, 0, 1];
            const triIdx = t / 3;
            const scalar = sm.per === 'triangle'
              ? vals[triIdx]
              : (vals[i0] + vals[i1] + vals[i2]) / 3;
            const raw = sampleScalarMapColor(sm, scalar);
            const shade = 0.52 + 0.48 * Math.abs(dot(n, light));
            const color: RGB = [raw[0] * shade, raw[1] * shade, raw[2] * shade];
            this.rasterTriangle(px, depth, w, h, world.map(projectBody), color, alpha);
          }
        } else {
          for (let t = 0; t < idx.length; t += 3) {
            const vs = [idx[t], idx[t + 1], idx[t + 2]];
            const world = vs.map(v => this.place([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d, view));
            const rawFaceCross = cross(sub(world[1], world[0]), sub(world[2], world[0]));
            const rawFaceLen = Math.hypot(rawFaceCross[0], rawFaceCross[1], rawFaceCross[2]);
            const n: Vec3 = Number.isFinite(rawFaceLen) && rawFaceLen > 1e-12
              ? [rawFaceCross[0] / rawFaceLen, rawFaceCross[1] / rawFaceLen, rawFaceCross[2] / rawFaceLen]
              : [0, 0, 1];
            const face = Math.round(faceOf[vs[0]]);
            const mf = mesh.faces[face];
            const faceApp = this.resolveFaceRenderAppearance(d, view, mf?.name);
            const triAlpha = faceApp && typeof faceApp.opacity === 'number' && Number.isFinite(faceApp.opacity)
              ? Math.max(0.05, Math.min(1, faceApp.opacity))
              : alpha;
            const resolvedFaceBase: RGB = faceApp
              ? rgbOf(faceApp.color)
              : (d.index >= 0 ? (view.faceColors?.get(d.index)?.get(face) ?? base) : base);
            let color: RGB;
            if (this.draftAnalysis) {
              const pa = this.draftAnalysis.pullAxis;
              const pull: Vec3 =
                pa === 'x' ? [1, 0, 0]
                  : pa === '-x' ? [-1, 0, 0]
                    : pa === 'y' ? [0, 1, 0]
                      : pa === '-y' ? [0, -1, 0]
                        : pa === '-z' ? [0, 0, -1]
                          : [0, 0, 1];
              // Draft angle relative to vertical wall parallel to pull: sin(draft) = dot(n, pull)
              const draftDeg = Math.asin(Math.max(-1, Math.min(1, dot(n, pull)))) * (180 / Math.PI);
              const req = Math.max(0.1, this.draftAnalysis.draftAngleDeg);
              color = draftDeg >= req
                ? [0.16, 0.78, 0.48] // positive sufficient draft (green)
                : draftDeg >= -0.05
                  ? [0.95, 0.72, 0.16] // insufficient / vertical zero-draft wall (amber)
                  : [0.92, 0.28, 0.28]; // negative undercut (red)
              const shade = 0.52 + 0.48 * Math.abs(dot(n, light));
              color = [color[0] * shade, color[1] * shade, color[2] * shade];
            } else if (this.curvatureAnalysis) {
              const curvNorm = computeCpuCurvatureNorm(
                mf,
                mesh.normals,
                [vs[0], vs[1], vs[2]],
                [world[0], world[1], world[2]],
                n,
                this.curvatureAnalysis.metric,
                this.curvatureAnalysis.scale,
              );
              color = curvNorm <= 0.02
                ? [0.22, 0.45, 0.88] // planar / zero curvature (cobalt blue)
                : curvNorm < 0.5
                  ? mix([0.16, 0.78, 0.68], [0.28, 0.82, 0.36], curvNorm * 2) // low-to-medium curvature (cyan -> green)
                  : mix([0.95, 0.72, 0.16], [0.92, 0.26, 0.26], (curvNorm - 0.5) * 2); // high curvature (amber -> red)
              const shade = 0.52 + 0.48 * Math.abs(dot(n, light));
              color = [color[0] * shade, color[1] * shade, color[2] * shade];
            } else {
              color = resolvedFaceBase;
              const shade = 0.38 + 0.62 * Math.abs(dot(n, light));
              color = [color[0] * shade, color[1] * shade, color[2] * shade];
              if (d.selected) color = mix(color, this.theme.selection, 0.28);
              if (d.index >= 0 && view.hoverBody === d.index) color = mix(color, this.theme.selectionHover, 0.12);
              if (d.index >= 0 && selectedFaces.has(`${d.index}:${face}`)) color = mix(color, this.theme.selection, 0.64);
              else if (d.index >= 0 && hoverFace === `${d.index}:${face}`) color = mix(color, this.theme.selectionHover, 0.3);
            }
            let smoothColors: [RGB, RGB, RGB] | null = null;
            if (mf && mf.kind !== 'plane' && mesh.normals && !this.draftAnalysis && !this.curvatureAnalysis) {
              const baseColor = resolvedFaceBase;
              const vNorms: Vec3[] = [];
              let distinct = false;
              for (let k = 0; k < 3; k++) {
                const vi = vs[k];
                const nx = mesh.normals[vi * 3];
                const ny = mesh.normals[vi * 3 + 1];
                const nz = mesh.normals[vi * 3 + 2];
                const nMag = Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz) ? Math.hypot(nx, ny, nz) : 0;
                const rawN: Vec3 = nMag > 1e-6 ? [nx, ny, nz] : n;
                const placedN = this.placeNormal(rawN, d, view);
                const pMag = Math.hypot(placedN[0], placedN[1], placedN[2]);
                const vn: Vec3 = Number.isFinite(pMag) && pMag > 1e-6
                  ? [placedN[0] / pMag, placedN[1] / pMag, placedN[2] / pMag]
                  : n;
                vNorms.push(vn);
                if (k > 0 && dot(vn, vNorms[0]) < 0.9999) distinct = true;
              }
              if (distinct) {
                const shadeVertex = (vn: Vec3): RGB => {
                  const s = 0.38 + 0.62 * Math.abs(dot(vn, light));
                  let c: RGB = [baseColor[0] * s, baseColor[1] * s, baseColor[2] * s];
                  if (d.selected) c = mix(c, this.theme.selection, 0.28);
                  if (d.index >= 0 && view.hoverBody === d.index) c = mix(c, this.theme.selectionHover, 0.12);
                  if (d.index >= 0 && selectedFaces.has(`${d.index}:${face}`)) c = mix(c, this.theme.selection, 0.64);
                  else if (d.index >= 0 && hoverFace === `${d.index}:${face}`) c = mix(c, this.theme.selectionHover, 0.3);
                  return c;
                };
                smoothColors = [shadeVertex(vNorms[0]), shadeVertex(vNorms[1]), shadeVertex(vNorms[2])];
              }
            }
            const scr = world.map(projectBody);
            if (smoothColors) {
              this.rasterTriangleSmooth(px, depth, w, h, scr, smoothColors, triAlpha);
            } else {
              this.rasterTriangle(px, depth, w, h, scr, color, triAlpha);
            }
          }
        }
      } else if (lineOnly && this.displayMode !== 'wireframe') {
        // Depth-occluding silhouette fill for hidden-line modes (wireframe draws edges only, zero triangle fill, #402).
        for (let t = 0; t < idx.length; t += 3) {
          const world = [idx[t], idx[t + 1], idx[t + 2]].map(v =>
            this.place([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d, view));
          this.rasterTriangle(px, depth, w, h, world.map(projectBody), this.theme.lineModeFill, 1);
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
    const nearZ = camera.ortho ? -Infinity : Math.max(0.05, camera.near());
    const clipBounds: ScreenClipBounds = {
      minX: -16,
      minY: -16,
      maxX: cssW + 16,
      maxY: cssH + 16,
    };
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
        if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) {
          return null;
        }
        return [[ax, ay, z0], [bx, by, z1]];
      }
      const clipped = clipSegmentToNearPlane3D(p0, p1, z0, z1, nearZ);
      if (!clipped) return null;
      const [ax, ay] = camera.project(clipped.a, cssW, cssH);
      const [bx, by] = camera.project(clipped.b, cssW, cssH);
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) {
        return null;
      }
      return [[ax, ay, clipped.za], [bx, by, clipped.zb]];
    };
    const depthAt = (sx: number, sy: number): number => {
      const rx = Math.round(sx / cssW * w), ry = Math.round(sy / cssH * h);
      if (rx < 0 || ry < 0 || rx >= w || ry >= h) return Infinity;
      return depth[ry * w + rx];
    };
    if (view.showGrid !== false) {
      this.drawGrid(ctx, camera, projectSegmentCss, depthAt, clipBounds);
    }
    this.drawEdges(ctx, view, projectSegmentCss, depthAt, lineOnly, clipBounds);
    this.drawOverlays(ctx, toCss, projectSegmentCss, depthAt, clipBounds);
  }

  private rasterTriangle(
    px: Uint8ClampedArray, depth: Float32Array, w: number, h: number,
    scr: [number, number, number][], color: RGB, alpha: number,
  ): void {
    const [a, b, c] = scr;
    const ortho = this.currentOrtho;
    if (!Number.isFinite(a[2]) || !Number.isFinite(b[2]) || !Number.isFinite(c[2])) return;
    if (!ortho && (a[2] <= 0 || b[2] <= 0 || c[2] <= 0)) return;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    const invArea = 1 / area;
    const invZa = ortho ? 0 : 1 / a[2], invZb = ortho ? 0 : 1 / b[2], invZc = ortho ? 0 : 1 / c[2];
    const za = a[2], zb = b[2], zc = c[2];
    const dw0dx = (b[1] - c[1]) * invArea;
    const dw0dy = (c[0] - b[0]) * invArea;
    const dw1dx = (c[1] - a[1]) * invArea;
    const dw1dy = (a[0] - c[0]) * invArea;
    const r = Math.round(color[0] * 255), g = Math.round(color[1] * 255), bl = Math.round(color[2] * 255);
    const opaque = alpha >= 0.999;
    const oneMinusAlpha = 1 - alpha;
    const rAlpha = r * alpha, gAlpha = g * alpha, bAlpha = bl * alpha;
    let w0Row = ((b[0] - minX) * (c[1] - minY) - (b[1] - minY) * (c[0] - minX)) * invArea;
    let w1Row = ((c[0] - minX) * (a[1] - minY) - (c[1] - minY) * (a[0] - minX)) * invArea;
    for (let y = minY; y <= maxY; y++) {
      let w0 = w0Row;
      let w1 = w1Row;
      let i = y * w + minX;
      for (let x = minX; x <= maxX; x++, w0 += dw0dx, w1 += dw1dx, i++) {
        if (w0 < -1e-6 || w1 < -1e-6) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < -1e-6) continue;
        // Orthographic projection is affine so view-space depth interpolates linearly; harmonic 1/z
        // underestimates interior depth on wide rear triangles and punches holes through front walls (#1887).
        const z = ortho ? (w0 * za + w1 * zb + w2 * zc) : 1 / (w0 * invZa + w1 * invZb + w2 * invZc);
        if (z >= depth[i]) continue;
        const o = i * 4;
        if (opaque) {
          depth[i] = z; px[o] = r; px[o + 1] = g; px[o + 2] = bl; px[o + 3] = 255;
        } else {
          px[o] = (rAlpha + px[o] * oneMinusAlpha + 0.5) | 0;
          px[o + 1] = (gAlpha + px[o + 1] * oneMinusAlpha + 0.5) | 0;
          px[o + 2] = (bAlpha + px[o + 2] * oneMinusAlpha + 0.5) | 0;
          px[o + 3] = 255;
          if (alpha > 0.5) depth[i] = z;
        }
      }
      w0Row += dw0dy;
      w1Row += dw1dy;
    }
  }

  /** Gouraud smooth-shaded triangle rasterizer for curved B-Rep surfaces (e.g. smooth Dome, fillets, cylinders; #1380). */
  private rasterTriangleSmooth(
    px: Uint8ClampedArray, depth: Float32Array, w: number, h: number,
    scr: [number, number, number][], colors: [RGB, RGB, RGB], alpha: number,
  ): void {
    const [a, b, c] = scr;
    const ortho = this.currentOrtho;
    if (!Number.isFinite(a[2]) || !Number.isFinite(b[2]) || !Number.isFinite(c[2])) return;
    if (!ortho && (a[2] <= 0 || b[2] <= 0 || c[2] <= 0)) return;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    const invArea = 1 / area;
    const invZa = ortho ? 0 : 1 / a[2], invZb = ortho ? 0 : 1 / b[2], invZc = ortho ? 0 : 1 / c[2];
    const za = a[2], zb = b[2], zc = c[2];
    const dw0dx = (b[1] - c[1]) * invArea;
    const dw0dy = (c[0] - b[0]) * invArea;
    const dw1dx = (c[1] - a[1]) * invArea;
    const dw1dy = (a[0] - c[0]) * invArea;
    const [c0, c1, c2] = colors;
    let w0Row = ((b[0] - minX) * (c[1] - minY) - (b[1] - minY) * (c[0] - minX)) * invArea;
    let w1Row = ((c[0] - minX) * (a[1] - minY) - (c[1] - minY) * (a[0] - minX)) * invArea;
    for (let y = minY; y <= maxY; y++) {
      let w0 = w0Row;
      let w1 = w1Row;
      let i = y * w + minX;
      for (let x = minX; x <= maxX; x++, w0 += dw0dx, w1 += dw1dx, i++) {
        if (w0 < -1e-6 || w1 < -1e-6) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < -1e-6) continue;
        const z = ortho ? (w0 * za + w1 * zb + w2 * zc) : 1 / (w0 * invZa + w1 * invZb + w2 * invZc);
        if (z >= depth[i]) continue;
        const r = Math.round(Math.max(0, Math.min(1, w0 * c0[0] + w1 * c1[0] + w2 * c2[0])) * 255);
        const g = Math.round(Math.max(0, Math.min(1, w0 * c0[1] + w1 * c1[1] + w2 * c2[1])) * 255);
        const bl = Math.round(Math.max(0, Math.min(1, w0 * c0[2] + w1 * c1[2] + w2 * c2[2])) * 255);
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
      w0Row += dw0dy;
      w1Row += dw1dy;
    }
  }

  private rasterTriangleZebra(
    px: Uint8ClampedArray, depth: Float32Array, w: number, h: number,
    scr: [number, number, number][],
    world: [Vec3, Vec3, Vec3],
    normals: [Vec3, Vec3, Vec3],
    eye: Vec3, forward: Vec3, right: Vec3, up: Vec3,
    ortho: boolean, zebra: CpuZebraState, alpha: number,
  ): void {
    const [a, b, c] = scr;
    if (!Number.isFinite(a[2]) || !Number.isFinite(b[2]) || !Number.isFinite(c[2])) return;
    if (!ortho && (a[2] <= 0 || b[2] <= 0 || c[2] <= 0)) return;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;

    const invAz = ortho ? 0 : 1 / a[2], invBz = ortho ? 0 : 1 / b[2], invCz = ortho ? 0 : 1 / c[2];
    const [w0p, w1p, w2p] = world;
    const [n0, n1, n2] = normals;
    const axisCode = zebra.axis === 'vertical' ? 1 : zebra.axis === 'diagonal' ? 2 : 0;
    const stripeCount = zebra.stripeCount;
    const lo = 0.5 * (1 - zebra.contrast);
    const hi = 0.5 * (1 + zebra.contrast);
    const fw = 0.03;
    const halfFw = 0.5 * fw;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const b0 = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area;
        const b1 = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area;
        const b2 = 1 - b0 - b1;
        if (b0 < -1e-6 || b1 < -1e-6 || b2 < -1e-6) continue;
        const z = ortho ? (b0 * a[2] + b1 * b[2] + b2 * c[2]) : 1 / (b0 * invAz + b1 * invBz + b2 * invCz);
        const i = y * w + x;
        if (z >= depth[i]) continue;

        const u0 = ortho ? b0 : b0 * invAz * z;
        const u1 = ortho ? b1 : b1 * invBz * z;
        const u2 = 1 - u0 - u1;

        let nx = n0[0] * u0 + n1[0] * u1 + n2[0] * u2;
        let ny = n0[1] * u0 + n1[1] * u1 + n2[1] * u2;
        let nz = n0[2] * u0 + n1[2] * u1 + n2[2] * u2;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen; ny /= nLen; nz /= nLen;

        let vx: number, vy: number, vz: number;
        if (ortho) {
          vx = -forward[0]; vy = -forward[1]; vz = -forward[2];
        } else {
          const wx = w0p[0] * u0 + w1p[0] * u1 + w2p[0] * u2;
          const wy = w0p[1] * u0 + w1p[1] * u1 + w2p[1] * u2;
          const wz = w0p[2] * u0 + w1p[2] * u1 + w2p[2] * u2;
          vx = eye[0] - wx; vy = eye[1] - wy; vz = eye[2] - wz;
          const vLen = Math.hypot(vx, vy, vz) || 1;
          vx /= vLen; vy /= vLen; vz /= vLen;
        }

        let ndv = nx * vx + ny * vy + nz * vz;
        if (ndv < 0) { nx = -nx; ny = -ny; nz = -nz; ndv = -ndv; }

        const rxw = 2 * ndv * nx - vx;
        const ryw = 2 * ndv * ny - vy;
        const rzw = 2 * ndv * nz - vz;

        const rvx = rxw * right[0] + ryw * right[1] + rzw * right[2];
        const rvy = rxw * up[0] + ryw * up[1] + rzw * up[2];
        const rvz = -(rxw * forward[0] + ryw * forward[1] + rzw * forward[2]);

        let coord: number;
        if (axisCode === 1) {
          coord = Math.atan2(rvx, Math.hypot(rvy, rvz)) / Math.PI + 0.5;
        } else if (axisCode === 2) {
          const diag = (rvx + rvy) * Math.SQRT1_2;
          const perp = (rvx - rvy) * Math.SQRT1_2;
          coord = Math.atan2(diag, Math.hypot(perp, rvz)) / Math.PI + 0.5;
        } else {
          coord = Math.atan2(rvy, Math.hypot(rvx, rvz)) / Math.PI + 0.5;
        }

        const phase = coord * stripeCount;
        const stripe = Math.max(0, Math.min(1, (zebraIntegral(phase + halfFw) - zebraIntegral(phase - halfFw)) / fw));
        const shade = Math.round(Math.max(0, Math.min(1, lo + (hi - lo) * stripe)) * 255);

        const o = i * 4;
        if (alpha >= 0.999) {
          depth[i] = z; px[o] = shade; px[o + 1] = shade; px[o + 2] = shade; px[o + 3] = 255;
        } else {
          px[o] = Math.round(shade * alpha + px[o] * (1 - alpha));
          px[o + 1] = Math.round(shade * alpha + px[o + 1] * (1 - alpha));
          px[o + 2] = Math.round(shade * alpha + px[o + 2] * (1 - alpha));
          px[o + 3] = 255;
          if (alpha > 0.5) depth[i] = z;
        }
      }
    }
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D, camera: OrbitCamera,
    projectSegmentCss: (p0: Vec3, p1: Vec3) => [[number, number, number], [number, number, number]] | null,
    depthAt: (x: number, y: number) => number,
    clipBounds: ScreenClipBounds,
  ): void {
    const extent = Math.max(100, camera.distance * 1.2);
    const step = extent > 600 ? 100 : extent > 250 ? 50 : 10;
    const cx = Math.round(camera.target[0] / step) * step, cy = Math.round(camera.target[1] / step) * step;
    ctx.lineWidth = 1;
    for (let gx = cx - extent; gx <= cx + extent; gx += step) {
      const seg = projectSegmentCss([gx, cy - extent, 0], [gx, cy + extent, 0]);
      if (seg) this.strokeSegment(ctx, seg[0], seg[1], this.theme.grid, gx % (step * 5) === 0 ? 0.28 : 0.13, depthAt, 1, false, clipBounds);
    }
    for (let gy = cy - extent; gy <= cy + extent; gy += step) {
      const seg = projectSegmentCss([cx - extent, gy, 0], [cx + extent, gy, 0]);
      if (seg) this.strokeSegment(ctx, seg[0], seg[1], this.theme.grid, gy % (step * 5) === 0 ? 0.28 : 0.13, depthAt, 1, false, clipBounds);
    }
    // Axes through the origin.
    const xAxis = projectSegmentCss([-extent, 0, 0], [extent, 0, 0]);
    if (xAxis) this.strokeSegment(ctx, xAxis[0], xAxis[1], [0.85, 0.3, 0.3], 0.55, depthAt, 1, false, clipBounds);
    const yAxis = projectSegmentCss([0, -extent, 0], [0, extent, 0]);
    if (yAxis) this.strokeSegment(ctx, yAxis[0], yAxis[1], [0.3, 0.75, 0.35], 0.55, depthAt, 1, false, clipBounds);
  }

  private strokeSegment(
    ctx: CanvasRenderingContext2D, a: [number, number, number], b: [number, number, number],
    color: RGB, alpha: number, depthAt?: (x: number, y: number) => number, width = 1, dashedRear = false,
    clipBounds?: ScreenClipBounds,
  ): void {
    const ortho = this.currentOrtho;
    if ((!ortho && (a[2] <= 0 || b[2] <= 0)) || !Number.isFinite(a[0]) || !Number.isFinite(b[0]) || !Number.isFinite(a[2]) || !Number.isFinite(b[2])) return;
    if (depthAt && !dashedRear) {
      const visible = clipHiddenEdgeSegment(
        { x: a[0], y: a[1], z: a[2] },
        { x: b[0], y: b[1], z: b[2] },
        depthAt,
        undefined,
        clipBounds,
        ortho,
      );
      if (visible.length === 0) return;
      ctx.strokeStyle = `rgba(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)},${alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const seg of visible) {
        ctx.moveTo(seg.start.x, seg.start.y);
        ctx.lineTo(seg.end.x, seg.end.y);
      }
      ctx.stroke();
      return;
    }
    let occluded = false;
    if (depthAt) {
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const mz = ortho ? (a[2] + b[2]) * 0.5 : (2 * a[2] * b[2]) / (a[2] + b[2]);
      occluded = mz > depthAt(mx, my) + computeHiddenEdgeDepthTolerance(mz);
      if (occluded && !dashedRear) return;
    }
    ctx.strokeStyle = `rgba(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)},${occluded ? alpha * 0.42 : alpha})`;
    ctx.lineWidth = width;
    if (occluded && dashedRear) ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    if (occluded && dashedRear) ctx.setLineDash([]);
  }

  private readonly sharpEdgeCache = new WeakMap<BodyResult, Int8Array>();

  private isDisplayEdgeSharp(body: BodyResult, edgeIndex: number): boolean {
    const edges = body.mesh.edges;
    if (edgeIndex < 0 || edgeIndex >= edges.length) return true;
    let mask = this.sharpEdgeCache.get(body);
    if (!mask || mask.length !== edges.length) {
      mask = new Int8Array(edges.length);
      for (let ei = 0; ei < edges.length; ei++) {
        const edgeObj = edges[ei];
        mask[ei] = !edgeObj || edgeObj.boundary || isSharpFilletableEdge(body, ei) ? 1 : 0;
      }
      this.sharpEdgeCache.set(body, mask);
    }
    return mask[edgeIndex] === 1;
  }

  private drawEdges(
    ctx: CanvasRenderingContext2D, view: ViewState,
    projectSegmentCss: (p0: Vec3, p1: Vec3) => [[number, number, number], [number, number, number]] | null,
    depthAt: (x: number, y: number) => number,
    lineOnly: boolean,
    clipBounds: ScreenClipBounds,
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
        // Hide smooth G1 tangent seam wires in shaded-with-edges (matching WebGL2),
        // revealing them immediately on hover, selection, or wireframe mode.
        if (!isWireframe && !isSelected && !isHover && edge >= 0 && !this.isDisplayEdgeSharp(d.body, edge)) continue;
        const p0 = this.place([lines[s], lines[s + 1], lines[s + 2]], d, view);
        const p1 = this.place([lines[s + 3], lines[s + 4], lines[s + 5]], d, view);
        const seg = projectSegmentCss(p0, p1);
        if (!seg) continue;
        const [a, b] = seg;
        const isOpenBoundary = edge >= 0 && Boolean(mesh.edges[edge]?.boundary);
        if (isSelected) this.strokeSegment(ctx, a, b, this.theme.selection, 1, undefined, 2.5, false, clipBounds);
        else if (isHover) this.strokeSegment(ctx, a, b, this.theme.selectionHover, 1, undefined, 2, false, clipBounds);
        else if (isOpenBoundary) {
          const openColor: RGB = this.themeName === 'dark' ? [0.18, 0.85, 0.78] : [0.05, 0.62, 0.58];
          this.strokeSegment(ctx, a, b, openColor, 0.95, edgeDepthTest, 1.8, false, clipBounds);
        } else this.strokeSegment(ctx, a, b, lineOnly ? this.theme.lineModeEdge : this.theme.edge, lineOnly ? 0.95 : isXRay ? 0.65 : 0.75, edgeDepthTest, 1, isHiddenDashed, clipBounds);
      }
      if (isFacetedDisplayBody(d.body, view.meshBodyKeys) && (view.showMeshWireframe !== false || isWireframe)) {
        let wire = this.meshWireCache.get(mesh.positions);
        if (!wire) {
          wire = extractMeshWireframeLines(mesh.positions, mesh.indices);
          this.meshWireCache.set(mesh.positions, wire);
        }
        const wireColor: RGB = this.themeName === 'dark' ? [0.37, 0.92, 0.83] : [0.22, 0.45, 0.78];
        const wireAlpha = isWireframe ? 0.85 : 0.55;
        const triEdges = wire.triangleEdges;
        for (let s = 0; s + 5 < triEdges.length; s += 6) {
          const p0 = this.place([triEdges[s], triEdges[s + 1], triEdges[s + 2]], d, view);
          const p1 = this.place([triEdges[s + 3], triEdges[s + 4], triEdges[s + 5]], d, view);
          const seg = projectSegmentCss(p0, p1);
          if (!seg) continue;
          this.strokeSegment(ctx, seg[0], seg[1], wireColor, wireAlpha, edgeDepthTest, 0.85, false, clipBounds);
        }
        const openEdges = wire.openBoundaryEdges;
        for (let s = 0; s + 5 < openEdges.length; s += 6) {
          const p0 = this.place([openEdges[s], openEdges[s + 1], openEdges[s + 2]], d, view);
          const p1 = this.place([openEdges[s + 3], openEdges[s + 4], openEdges[s + 5]], d, view);
          const seg = projectSegmentCss(p0, p1);
          if (!seg) continue;
          this.strokeSegment(ctx, seg[0], seg[1], [0.96, 0.62, 0.04], 0.95, edgeDepthTest, 2.0, false, clipBounds);
        }
      }
    }
  }

  /** Render world-space Print/CAM OverlayDrawings on the 2D CPU canvas (#545). */
  private drawOverlayDrawings(
    ctx: CanvasRenderingContext2D,
    toCss: (p: Vec3) => [number, number, number],
    projectSegmentCss: (p0: Vec3, p1: Vec3) => [[number, number, number], [number, number, number]] | null,
    drawings: readonly OverlayDrawing[],
  ): void {
    for (const d of drawings) {
      const pos = d.positions;
      if (!pos.length) continue;
      const [r, g, b] = d.color;
      const rgba = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${d.opacity ?? 1})`;
      if (d.topology === 'triangles' || d.indices) {
        // Render translucent triangle overlays (tool flute/shank, machined cut floor/walls, overcut, remaining stock) cleanly on CPU (#1072).
        const isSolidHighlight = d.name.startsWith('tool:') || d.name === 'overcut' || d.name === 'machined';
        const isRemainingStock = d.name === 'remaining';
        const step = isSolidHighlight ? 1 : 4;
        const fillAlpha = (d.opacity ?? 0.5) * (d.name === 'machined' ? 0.72 : isSolidHighlight ? 0.55 : 0.22);
        const strokeAlpha = (d.opacity ?? 0.5) * (d.name === 'machined' ? 0.35 : isSolidHighlight ? 0.85 : 0.18);
        ctx.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${fillAlpha})`;
        ctx.strokeStyle = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${strokeAlpha})`;
        ctx.lineWidth = isSolidHighlight ? 0.85 : 0.6;
        const idx = d.indices;
        const norms = d.normals;
        const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(pos.length / 9);
        if (isRemainingStock) {
          // Fill uncut top triangles individually without bottom-cap / cross-cell winding overlap so cut regions visibly open up.
          for (let t = 0; t < triCount; t += 2) {
            const i0 = (idx ? idx[t * 3] : t * 3) * 3;
            if (norms && norms[i0 + 2] < 0.2) continue;
            const i1 = (idx ? idx[t * 3 + 1] : t * 3 + 1) * 3;
            const i2 = (idx ? idx[t * 3 + 2] : t * 3 + 2) * 3;
            const a = toCss([pos[i0], pos[i0 + 1], pos[i0 + 2]]);
            const bPt = toCss([pos[i1], pos[i1 + 1], pos[i1 + 2]]);
            const c = toCss([pos[i2], pos[i2 + 1], pos[i2 + 2]]);
            if (!Number.isFinite(a[0]) || !Number.isFinite(bPt[0]) || !Number.isFinite(c[0])) continue;
            ctx.beginPath();
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(bPt[0], bPt[1]);
            ctx.lineTo(c[0], c[1]);
            ctx.closePath();
            ctx.fill();
          }
          continue;
        }
        ctx.beginPath();
        for (let t = 0; t < triCount; t += step) {
          const i0 = (idx ? idx[t * 3] : t * 3) * 3;
          const i1 = (idx ? idx[t * 3 + 1] : t * 3 + 1) * 3;
          const i2 = (idx ? idx[t * 3 + 2] : t * 3 + 2) * 3;
          const a = toCss([pos[i0], pos[i0 + 1], pos[i0 + 2]]);
          const bPt = toCss([pos[i1], pos[i1 + 1], pos[i1 + 2]]);
          const c = toCss([pos[i2], pos[i2 + 1], pos[i2 + 2]]);
          if (!Number.isFinite(a[0]) || !Number.isFinite(bPt[0]) || !Number.isFinite(c[0])) continue;
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(bPt[0], bPt[1]);
          ctx.lineTo(c[0], c[1]);
          ctx.closePath();
        }
        ctx.fill();
        if (isSolidHighlight) ctx.stroke();
        continue;
      }
      ctx.strokeStyle = rgba;
      ctx.lineWidth = d.width ?? 1.25;
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      for (let s = 0; s + 5 < pos.length; s += 6) {
        const seg = projectSegmentCss([pos[s], pos[s + 1], pos[s + 2]], [pos[s + 3], pos[s + 4], pos[s + 5]]);
        if (!seg) continue;
        ctx.moveTo(seg[0][0], seg[0][1]);
        ctx.lineTo(seg[1][0], seg[1][1]);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  private drawOverlays(
    ctx: CanvasRenderingContext2D,
    toCss: (p: Vec3) => [number, number, number],
    projectSegmentCss: (p0: Vec3, p1: Vec3) => [[number, number, number], [number, number, number]] | null,
    depthAt: (x: number, y: number) => number,
    clipBounds: ScreenClipBounds,
  ): void {
    if (this.sectionHatchLines && this.sectionHatchLines.length > 0) {
      // Depth-test section hatch lines against the rasterized Z-buffer so cut-cap hatch strokes
      // never bleed onto uncut outer walls or top faces when partially or fully occluded (#1754).
      const hatchColor: RGB = this.theme === PALETTE.light ? [37 / 255, 99 / 255, 235 / 255] : [125 / 255, 180 / 255, 1];
      const hatchAlpha = this.theme === PALETTE.light ? 0.72 : 0.78;
      const isWireframe = this.displayMode === 'wireframe';
      const isXRay = this.displayMode === 'x-ray';
      const hatchDepthTest = isWireframe || isXRay ? undefined : depthAt;
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      for (const entry of this.sectionHatchLines) {
        const seg = entry.segments;
        for (let s = 0; s + 5 < seg.length; s += 6) {
          const clipped = projectSegmentCss([seg[s], seg[s + 1], seg[s + 2]], [seg[s + 3], seg[s + 4], seg[s + 5]]);
          if (!clipped) continue;
          this.strokeSegment(ctx, clipped[0], clipped[1], hatchColor, hatchAlpha, hatchDepthTest, 1.15, false, clipBounds);
        }
      }
    }
    if (this.directCurves.length > 0) {
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      for (const curve of this.directCurves) {
        ctx.strokeStyle = curve.selected
          ? '#f59e0b'
          : curve.preview
            ? (this.theme === PALETTE.light ? '#0284c7' : '#38bdf8')
            : (this.theme === PALETTE.light ? '#0369a1' : '#38bdf8');
        ctx.lineWidth = curve.selected ? 2.6 : 2.0;
        ctx.beginPath();
        const seg = curve.segments;
        for (let s = 0; s + 5 < seg.length; s += 6) {
          const clipped = projectSegmentCss([seg[s], seg[s + 1], seg[s + 2]], [seg[s + 3], seg[s + 4], seg[s + 5]]);
          if (!clipped) continue;
          ctx.moveTo(clipped[0][0], clipped[0][1]); ctx.lineTo(clipped[1][0], clipped[1][1]);
        }
        ctx.stroke();
      }
    }
    if (this.printDrawings.length > 0) this.drawOverlayDrawings(ctx, toCss, projectSegmentCss, this.printDrawings);
    if (this.camDrawings.length > 0) this.drawOverlayDrawings(ctx, toCss, projectSegmentCss, this.camDrawings);
    if (this.pcbDrawings.length > 0) this.drawOverlayDrawings(ctx, toCss, projectSegmentCss, this.pcbDrawings);
    if (this.clearanceDisplay?.overlays.length) {
      // Render clearance & overlap overlays directly on CPU backend so ?renderer=cpu matches WebGL2/WebGPU red overlap highlights (#1695).
      ctx.save();
      ctx.setLineDash([]);
      for (const overlay of this.clearanceDisplay.overlays) {
        const pos = overlay.positions;
        const idx = overlay.indices;
        const M = overlay.model;
        if (!pos.length || idx.length < 3 || M.length < 16) continue;
        const triCount = Math.floor(idx.length / 3);
        const step = triCount > 12000 ? Math.ceil(triCount / 12000) : 1;
        const baseAlpha = overlay.state === 'overlap'
          ? Math.max(0.42, Math.min(0.68, overlay.opacity))
          : Math.max(0.24, Math.min(0.55, overlay.opacity));
        ctx.fillStyle = overlay.state === 'overlap'
          ? `rgba(240, 33, 32, ${baseAlpha})`
          : overlay.state === 'touching'
            ? `rgba(66, 168, 240, ${baseAlpha})`
            : overlay.state === 'designed'
              ? `rgba(148, 163, 184, ${baseAlpha})`
              : `rgba(250, 138, 31, ${baseAlpha})`;
        ctx.beginPath();
        for (let t = 0; t < triCount; t += step) {
          const i0 = idx[t * 3]! * 3;
          const i1 = idx[t * 3 + 1]! * 3;
          const i2 = idx[t * 3 + 2]! * 3;
          const p0 = toCss([
            M[0]! * pos[i0]! + M[4]! * pos[i0 + 1]! + M[8]! * pos[i0 + 2]! + M[12]!,
            M[1]! * pos[i0]! + M[5]! * pos[i0 + 1]! + M[9]! * pos[i0 + 2]! + M[13]!,
            M[2]! * pos[i0]! + M[6]! * pos[i0 + 1]! + M[10]! * pos[i0 + 2]! + M[14]!,
          ]);
          const p1 = toCss([
            M[0]! * pos[i1]! + M[4]! * pos[i1 + 1]! + M[8]! * pos[i1 + 2]! + M[12]!,
            M[1]! * pos[i1]! + M[5]! * pos[i1 + 1]! + M[9]! * pos[i1 + 2]! + M[13]!,
            M[2]! * pos[i1]! + M[6]! * pos[i1 + 1]! + M[10]! * pos[i1 + 2]! + M[14]!,
          ]);
          const p2 = toCss([
            M[0]! * pos[i2]! + M[4]! * pos[i2 + 1]! + M[8]! * pos[i2 + 2]! + M[12]!,
            M[1]! * pos[i2]! + M[5]! * pos[i2 + 1]! + M[9]! * pos[i2 + 2]! + M[13]!,
            M[2]! * pos[i2]! + M[6]! * pos[i2 + 1]! + M[10]! * pos[i2 + 2]! + M[14]!,
          ]);
          if (p0[2] <= 0 || p1[2] <= 0 || p2[2] <= 0) continue;
          if (!Number.isFinite(p0[0]) || !Number.isFinite(p1[0]) || !Number.isFinite(p2[0])) continue;
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.closePath();
        }
        ctx.fill();
      }
      ctx.restore();
    }
    if (this.interferenceBoxes.length > 0) {
      // Vivid translucent red (#ef4444) 3D overlap volume highlight in CPU renderer (#1625).
      const boxFaces: readonly (readonly [number, number, number, number])[] = [
        [0, 1, 2, 3], [4, 5, 6, 7],
        [0, 1, 5, 4], [2, 3, 7, 6],
        [0, 3, 7, 4], [1, 2, 6, 5],
      ];
      ctx.save();
      ctx.setLineDash([]);
      for (const box of this.interferenceBoxes) {
        const [x0, y0, z0] = box.min;
        const [x1, y1, z1] = box.max;
        const corners: Vec3[] = [
          [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
          [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
        ];
        const projected = corners.map(c => toCss(c));
        ctx.fillStyle = 'rgba(239, 68, 68, 0.36)';
        for (const [a, b, c, d] of boxFaces) {
          const pa = projected[a]!, pb = projected[b]!, pc = projected[c]!, pd = projected[d]!;
          if (pa[2] <= 0 || pb[2] <= 0 || pc[2] <= 0 || pd[2] <= 0) continue;
          if (!Number.isFinite(pa[0]) || !Number.isFinite(pb[0]) || !Number.isFinite(pc[0]) || !Number.isFinite(pd[0])) continue;
          ctx.beginPath();
          ctx.moveTo(pa[0], pa[1]);
          ctx.lineTo(pb[0], pb[1]);
          ctx.lineTo(pc[0], pc[1]);
          ctx.lineTo(pd[0], pd[1]);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }
    for (const lines of this.overlayLineMap.values()) {
      ctx.strokeStyle = lines.color; ctx.lineWidth = lines.width;
      ctx.globalAlpha = lines.opacity ?? 1;
      if (lines.dash) ctx.setLineDash([...lines.dash]);
      ctx.beginPath();
      const seg = lines.segments;
      for (let s = 0; s + 5 < seg.length; s += 6) {
        const clipped = projectSegmentCss([seg[s], seg[s + 1], seg[s + 2]], [seg[s + 3], seg[s + 4], seg[s + 5]]);
        if (!clipped) continue;
        ctx.moveTo(clipped[0][0], clipped[0][1]); ctx.lineTo(clipped[1][0], clipped[1][1]);
      }
      ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    for (const points of this.overlayPointMap.values()) {
      ctx.fillStyle = points.color ?? '#e8b45a';
      ctx.globalAlpha = points.opacity ?? 1;
      const pos = points.positions;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const [x, y, z] = toCss([pos[i], pos[i + 1], pos[i + 2]]);
        if (!Number.isFinite(x) || z <= 0) continue;
        ctx.beginPath(); ctx.arc(x, y, points.size / 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    for (const labels of this.overlayLabelMap.values()) {
      ctx.font = '12px sans-serif'; ctx.fillStyle = labels.color;
      ctx.globalAlpha = labels.opacity ?? 1;
      for (const label of labels.labels) {
        const [x, y, z] = toCss([label.at[0], label.at[1], label.at[2]]);
        if (!Number.isFinite(x) || z <= 0) continue;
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
    const ox = origin[0], oy = origin[1], oz = origin[2];
    const dx = dir[0], dy = dir[1], dz = dir[2];
    let bestD: DrawBody | null = null;
    let bestFace = 0;
    let bestDist = Infinity;
    for (const d of this.drawBodies(view)) {
      if (instancesOnly !== (d.index < 0)) continue;
      if (!this.bodyVisible(d, view)) continue;
      if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
      const mesh = d.body.mesh;
      const m = this.matrixOf(d, view);
      const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
      const offX = o ? o[0] : 0, offY = o ? o[1] : 0, offZ = o ? o[2] : 0;

      // O(1) world-AABB pre-cull skips entire high-tessellation bodies missed by the ray (#479).
      const bMin = mesh.bounds.min, bMax = mesh.bounds.max;
      let minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number;
      if (!m) {
        minX = bMin[0] + offX; minY = bMin[1] + offY; minZ = bMin[2] + offZ;
        maxX = bMax[0] + offX; maxY = bMax[1] + offY; maxZ = bMax[2] + offZ;
      } else {
        minX = Infinity; minY = Infinity; minZ = Infinity;
        maxX = -Infinity; maxY = -Infinity; maxZ = -Infinity;
        const xs = [bMin[0], bMax[0]], ys = [bMin[1], bMax[1]], zs = [bMin[2], bMax[2]];
        for (let ix = 0; ix < 2; ix++) {
          for (let iy = 0; iy < 2; iy++) {
            for (let iz = 0; iz < 2; iz++) {
              const cx = xs[ix], cy = ys[iy], cz = zs[iz];
              const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12] + offX;
              const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13] + offY;
              const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14] + offZ;
              if (wx < minX) minX = wx;
              if (wy < minY) minY = wy;
              if (wz < minZ) minZ = wz;
              if (wx > maxX) maxX = wx;
              if (wy > maxY) maxY = wy;
              if (wz > maxZ) maxZ = wz;
            }
          }
        }
      }
      if (!rayHitsAabb(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, bestDist)) continue;

      const pos = mesh.positions, idx = mesh.indices, faceOf = mesh.faceOfVertex;
      const m0 = m ? m[0] : 0, m1 = m ? m[1] : 0, m2 = m ? m[2] : 0;
      const m4 = m ? m[4] : 0, m5 = m ? m[5] : 0, m6 = m ? m[6] : 0;
      const m8 = m ? m[8] : 0, m9 = m ? m[9] : 0, m10 = m ? m[10] : 0;
      const m12 = m ? m[12] : 0, m13 = m ? m[13] : 0, m14 = m ? m[14] : 0;

      // Zero-allocation scalar Möller–Trumbore intersection (#479).
      for (let t = 0; t < idx.length; t += 3) {
        const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
        const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
        let ax: number, ay: number, az: number;
        let bx: number, by: number, bz: number;
        let cx: number, cy: number, cz: number;
        if (!m) {
          ax = pos[p0] + offX; ay = pos[p0 + 1] + offY; az = pos[p0 + 2] + offZ;
          bx = pos[p1] + offX; by = pos[p1 + 1] + offY; bz = pos[p1 + 2] + offZ;
          cx = pos[p2] + offX; cy = pos[p2 + 1] + offY; cz = pos[p2 + 2] + offZ;
        } else {
          const x0 = pos[p0], y0 = pos[p0 + 1], z0 = pos[p0 + 2];
          ax = m0 * x0 + m4 * y0 + m8 * z0 + m12 + offX;
          ay = m1 * x0 + m5 * y0 + m9 * z0 + m13 + offY;
          az = m2 * x0 + m6 * y0 + m10 * z0 + m14 + offZ;
          const x1 = pos[p1], y1 = pos[p1 + 1], z1 = pos[p1 + 2];
          bx = m0 * x1 + m4 * y1 + m8 * z1 + m12 + offX;
          by = m1 * x1 + m5 * y1 + m9 * z1 + m13 + offY;
          bz = m2 * x1 + m6 * y1 + m10 * z1 + m14 + offZ;
          const x2 = pos[p2], y2 = pos[p2 + 1], z2 = pos[p2 + 2];
          cx = m0 * x2 + m4 * y2 + m8 * z2 + m12 + offX;
          cy = m1 * x2 + m5 * y2 + m9 * z2 + m13 + offY;
          cz = m2 * x2 + m6 * y2 + m10 * z2 + m14 + offZ;
        }
        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const tvx = ox - ax, tvy = oy - ay, tvz = oz - az;
        const u = (tvx * px + tvy * py + tvz * pz) * inv;
        if (u < -1e-9 || u > 1 + 1e-9) continue;
        const qx = tvy * e1z - tvz * e1y;
        const qy = tvz * e1x - tvx * e1z;
        const qz = tvx * e1y - tvy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < -1e-9 || u + v > 1 + 1e-9) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (dist <= 0 || dist >= bestDist) continue;
        if (this.clip && isPointClippedBySection(this.clip, ox + dx * dist, oy + dy * dist, oz + dz * dist, instancesOnly, d.instanceId)) {
          continue;
        }
        bestD = d;
        bestFace = Math.round(faceOf[i0] ?? 0);
        bestDist = dist;
      }
    }
    if (!bestD) return null;
    return {
      d: bestD,
      face: bestFace,
      dist: bestDist,
      point: [ox + dx * bestDist, oy + dy * bestDist, oz + dz * bestDist],
    };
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
    const eyeX = eye[0], eyeY = eye[1], eyeZ = eye[2];
    const fwdX = forward[0], fwdY = forward[1], fwdZ = forward[2];

    // Deduplicate candidate segments per (body, edge) BEFORE occlusion raycasts so high-tessellation
    // curved/filleted edges run at most 1 analytic raycast per edge candidate instead of per segment (#479).
    type Candidate = { d: DrawBody; edge: number; dist: number; depth: number; px: number; py: number };
    const candidates = new Map<string, Candidate>();
    const r2 = radius * radius;
    const tmpA: Vec3 = [0, 0, 0];
    const tmpB: Vec3 = [0, 0, 0];

    for (const d of this.drawBodies(view)) {
      if (instancesOnly !== (d.index < 0)) continue;
      if (!this.bodyVisible(d, view)) continue;
      if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
      const mesh = d.body.mesh;
      const lines = mesh.edgeLines, edgeOf = mesh.edgeOfSegment;
      const segCount = Math.floor(lines.length / 6);
      const edgeStride = edgeOf.length === segCount * 2 ? 2 : 1;
      const m = this.matrixOf(d, view);
      const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
      const offX = o ? o[0] : 0, offY = o ? o[1] : 0, offZ = o ? o[2] : 0;
      const bodyPrefix = d.index >= 0 ? `${d.index}:` : `i:${d.instanceId ?? ''}:${d.instanceBody ?? 0}:`;

      for (let s = 0; s + 5 < lines.length; s += 6) {
        let ax = lines[s], ay = lines[s + 1], az = lines[s + 2];
        let bx = lines[s + 3], by = lines[s + 4], bz = lines[s + 5];
        if (m) {
          const nax = m[0] * ax + m[4] * ay + m[8] * az + m[12];
          const nay = m[1] * ax + m[5] * ay + m[9] * az + m[13];
          const naz = m[2] * ax + m[6] * ay + m[10] * az + m[14];
          ax = nax; ay = nay; az = naz;
          const nbx = m[0] * bx + m[4] * by + m[8] * bz + m[12];
          const nby = m[1] * bx + m[5] * by + m[9] * bz + m[13];
          const nbz = m[2] * bx + m[6] * by + m[10] * bz + m[14];
          bx = nbx; by = nby; bz = nbz;
        }
        ax += offX; ay += offY; az += offZ;
        bx += offX; by += offY; bz += offZ;
        if (this.clip && isPointClippedBySection(this.clip, (ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, instancesOnly, d.instanceId)) {
          continue;
        }

        const za = (ax - eyeX) * fwdX + (ay - eyeY) * fwdY + (az - eyeZ) * fwdZ;
        const zb = (bx - eyeX) * fwdX + (by - eyeY) * fwdY + (bz - eyeZ) * fwdZ;
        if (!camera.ortho && (za <= 0 || zb <= 0)) continue;
        tmpA[0] = ax; tmpA[1] = ay; tmpA[2] = az;
        tmpB[0] = bx; tmpB[1] = by; tmpB[2] = bz;
        const a = camera.project(tmpA, cssW, cssH), b = camera.project(tmpB, cssW, cssH);
        const abx = b[0] - a[0], aby = b[1] - a[1];
        const len2 = abx * abx + aby * aby;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / len2)) : 0;
        const px = a[0] + abx * t;
        const py = a[1] + aby * t;
        const ddx = x - px, ddy = y - py;
        const dist2 = ddx * ddx + ddy * ddy;
        if (dist2 > r2) continue;
        const dist = Math.sqrt(dist2);
        // Perspective-correct depth interpolation along screen-space t (#496):
        // linear `za + (zb - za) * t` strictly overestimates depth on oblique edges
        // (Jensen's inequality), causing visible front/boundary edges to self-occlude.
        const depth = camera.ortho
          ? za + (zb - za) * t
          : (za * zb) / ((1 - t) * zb + t * za);
        const edgeIdx = Math.round(edgeOf[(s / 6) * edgeStride]);
        const key = `${bodyPrefix}${edgeIdx}`;
        const prev = candidates.get(key);
        if (!prev || dist < prev.dist - 0.5 || (dist <= prev.dist + 0.5 && depth < prev.depth)) {
          candidates.set(key, { d, edge: edgeIdx, dist, depth, px, py });
        }
      }
    }

    if (candidates.size === 0) return null;
    const ordered = [...candidates.values()].sort((a, b) => {
      if (Math.abs(a.dist - b.dist) > 1) return a.dist - b.dist;
      return a.depth - b.depth;
    });

    if (!occlude) {
      const top = ordered[0];
      return { d: top.d, edge: top.edge, dist: top.dist };
    }

    for (const c of ordered) {
      const tol = Math.max(0.25, c.depth * 0.01);
      // Confirm occlusion analytically via exact CPU raycast so hidden rear edges behind
      // solid faces never steal picks while visible front/silhouette/boundary edges stay crisp (#411, #496).
      const hit = this.rayHit(c.px, c.py, camera, view, instancesOnly);
      if (hit) {
        const edgeFaces = c.d.body.mesh.edges[c.edge]?.faces;
        const hitOwnEdgeFace = hit.d === c.d && edgeFaces !== undefined
          && (hit.face === edgeFaces[0] || hit.face === edgeFaces[1]);
        if (!hitOwnEdgeFace) {
          const hitDepth = (hit.point[0] - eyeX) * fwdX + (hit.point[1] - eyeY) * fwdY + (hit.point[2] - eyeZ) * fwdZ;
          if (c.depth > hitDepth + tol) continue;
        }
      }
      return { d: c.d, edge: c.edge, dist: c.dist };
    }
    return null;
  }
}

export { ACCENT as CPU_ACCENT };
