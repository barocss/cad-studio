import { isSharpFilletableEdge } from '../../app/bodySharpEdges';
import { rgbOf } from '@barocss/cad-model/app';
import type { Appearance } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { PaletteColors } from '../displayPolicy';
import type { ScalarMap } from '../scalarMaps';
import {
  clipHiddenEdgeSegment,
  computeHiddenEdgeDepthTolerance,
  type ScreenClipBounds,
} from '../cpuHiddenEdgeSubdivision';
import { extractMeshWireframeLines, isFacetedDisplayBody, type MeshWireframeData } from '../meshWireframeGeometry';
import {
  isBodyIsolatedOut,
  type DisplayMode,
  type ThemeName,
  type ViewState,
} from '../viewportSceneShared';
import {
  computeCpuCurvatureNorm,
  cross,
  dot,
  isBodyVisible,
  mix,
  placeBodyNormal,
  placeBodyPoint,
  sampleScalarMapColor,
  sub,
  unit,
  zebraIntegral,
  type CpuCurvatureState,
  type CpuDraftState,
  type CpuInstancePoseState,
  type CpuZebraState,
  type DepthAtFn,
  type DrawBody,
  type ProjectSegmentCssFn,
  type RGB,
} from './cpuCurvatureAndSection';

/** Internal raster cap: enough to verify shapes, bounded so a frame stays interactive on CPU. */
export const MAX_RASTER_PIXELS = 1_600_000;

export function rasterTriangle(
  px: Uint8ClampedArray,
  depth: Float32Array,
  w: number,
  h: number,
  scr: [number, number, number][],
  color: RGB,
  alpha: number,
  ortho: boolean,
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
export function rasterTriangleSmooth(
  px: Uint8ClampedArray,
  depth: Float32Array,
  w: number,
  h: number,
  scr: [number, number, number][],
  colors: [RGB, RGB, RGB],
  alpha: number,
  ortho: boolean,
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

export function rasterTriangleZebra(
  px: Uint8ClampedArray,
  depth: Float32Array,
  w: number,
  h: number,
  scr: [number, number, number][],
  world: [Vec3, Vec3, Vec3],
  normals: [Vec3, Vec3, Vec3],
  eye: Vec3,
  forward: Vec3,
  right: Vec3,
  up: Vec3,
  ortho: boolean,
  zebra: CpuZebraState,
  alpha: number,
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

export function strokeDepthSegment(
  ctx: CanvasRenderingContext2D,
  a: [number, number, number],
  b: [number, number, number],
  color: RGB,
  alpha: number,
  ortho: boolean,
  depthAt?: DepthAtFn,
  width = 1,
  dashedRear = false,
  clipBounds?: ScreenClipBounds,
): void {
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

export function isDisplayEdgeSharp(
  sharpEdgeCache: WeakMap<BodyResult, Int8Array>,
  body: BodyResult,
  edgeIndex: number,
): boolean {
  const edges = body.mesh.edges;
  if (edgeIndex < 0 || edgeIndex >= edges.length) return true;
  let mask = sharpEdgeCache.get(body);
  if (!mask || mask.length !== edges.length) {
    mask = new Int8Array(edges.length);
    for (let ei = 0; ei < edges.length; ei++) {
      const edgeObj = edges[ei];
      mask[ei] = !edgeObj || edgeObj.boundary || isSharpFilletableEdge(body, ei) ? 1 : 0;
    }
    sharpEdgeCache.set(body, mask);
  }
  return mask[edgeIndex] === 1;
}

export interface CpuRasterizeParams {
  px: Uint8ClampedArray;
  depth: Float32Array;
  w: number;
  h: number;
  drawBodies: readonly DrawBody[];
  view: ViewState;
  instancePose: CpuInstancePoseState;
  theme: PaletteColors;
  displayMode: DisplayMode;
  lineOnly: boolean;
  ortho: boolean;
  eye: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  light: Vec3;
  selectedFaces: ReadonlySet<string>;
  hoverFace: string | null;
  project: (p: Vec3) => [number, number, number];
  zebraAnalysis: CpuZebraState | null;
  draftAnalysis: CpuDraftState | null;
  curvatureAnalysis: CpuCurvatureState | null;
  scalarMapByBody: ReadonlyMap<string, ScalarMap>;
  resolveRenderAppearance: (d: DrawBody, view: ViewState) => Appearance | null;
  resolveFaceRenderAppearance: (d: DrawBody, view: ViewState, faceName: string | undefined) => Appearance | null;
  bodyAlpha: (d: DrawBody, view: ViewState, renderApp?: Appearance | null) => number;
}

export function rasterizeBodies(params: CpuRasterizeParams): void {
  const {
    px, depth, w, h, drawBodies, view, instancePose, theme, displayMode, lineOnly, ortho,
    eye, forward, right, up, light, selectedFaces, hoverFace, project,
    zebraAnalysis, draftAnalysis, curvatureAnalysis, scalarMapByBody,
    resolveRenderAppearance, resolveFaceRenderAppearance, bodyAlpha,
  } = params;

  for (const d of drawBodies) {
    if (!isBodyVisible(d, view)) continue;
    const renderApp = resolveRenderAppearance(d, view);
    const alpha = bodyAlpha(d, view, renderApp);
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
            return [s[0], s[1], ortho ? s[2] + solidBiasIndex * 1e-3 : s[2] * (1 + solidBiasIndex * 2e-5)];
          }
        : project;
    const customBodyColor = d.index >= 0 ? view.bodyColors?.get(d.index) : undefined;
    const base: RGB = renderApp
      ? rgbOf(renderApp.color)
      : (customBodyColor ?? (isSheet ? mix(theme.base, [0.56, 0.76, 0.94], 0.28) : theme.base));
    const sm = scalarMapByBody.get(d.body.key);
    if (!lineOnly && !wireContext) {
      if (zebraAnalysis) {
        const nrm = mesh.normals;
        for (let t = 0; t < idx.length; t += 3) {
          const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
          const w0 = placeBodyPoint([pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]], d, view, instancePose);
          const w1 = placeBodyPoint([pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]], d, view, instancePose);
          const w2 = placeBodyPoint([pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]], d, view, instancePose);
          const faceN = unit(cross(sub(w1, w0), sub(w2, w0)));
          const vertN = (v: number): Vec3 => {
            const o = v * 3;
            if (nrm && o + 2 < nrm.length && Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) > 1e-6) {
              return placeBodyNormal([nrm[o], nrm[o + 1], nrm[o + 2]], d, view, instancePose);
            }
            return faceN;
          };
          rasterTriangleZebra(
            px, depth, w, h,
            [projectBody(w0), projectBody(w1), projectBody(w2)],
            [w0, w1, w2],
            [vertN(i0), vertN(i1), vertN(i2)],
            eye, forward, right, up, ortho, zebraAnalysis, alpha,
          );
        }
      } else if (sm) {
        const sPos = sm.mesh?.positions ?? pos;
        const sIdx = sm.mesh?.indices ?? idx;
        const vals = sm.values;
        // Apply slight outward normal + view-depth bias on FEA scalar map surfaces so deformed
        // contours on slanted faces never Z-fight against coplanar geometry (#1998).
        const hasOverlayMesh = Boolean(sm.mesh);
        const normalBiasMm = hasOverlayMesh ? 0.015 : 0;
        const projectScalar = hasOverlayMesh
          ? (p: Vec3): [number, number, number] => {
              const s = projectBody(p);
              return [s[0], s[1], ortho ? s[2] - 0.025 : s[2] * 0.9988];
            }
          : projectBody;
        for (let t = 0; t < sIdx.length; t += 3) {
          const i0 = sIdx[t], i1 = sIdx[t + 1], i2 = sIdx[t + 2];
          const world = [i0, i1, i2].map(v => placeBodyPoint([sPos[v * 3], sPos[v * 3 + 1], sPos[v * 3 + 2]], d, view, instancePose));
          const rawFaceCross = cross(sub(world[1], world[0]), sub(world[2], world[0]));
          const rawFaceLen = Math.hypot(rawFaceCross[0], rawFaceCross[1], rawFaceCross[2]);
          const n: Vec3 = Number.isFinite(rawFaceLen) && rawFaceLen > 1e-12
            ? [rawFaceCross[0] / rawFaceLen, rawFaceCross[1] / rawFaceLen, rawFaceCross[2] / rawFaceLen]
            : [0, 0, 1];
          const biasedWorld: Vec3[] = normalBiasMm > 0
            ? world.map(p => [p[0] + n[0] * normalBiasMm, p[1] + n[1] * normalBiasMm, p[2] + n[2] * normalBiasMm])
            : world;
          const triIdx = t / 3;
          const scalar = sm.per === 'triangle'
            ? vals[triIdx]
            : (vals[i0] + vals[i1] + vals[i2]) / 3;
          const raw = sampleScalarMapColor(sm, scalar);
          const shade = 0.52 + 0.48 * Math.abs(dot(n, light));
          const color: RGB = [raw[0] * shade, raw[1] * shade, raw[2] * shade];
          rasterTriangle(px, depth, w, h, biasedWorld.map(projectScalar), color, alpha, ortho);
        }
      } else {
        for (let t = 0; t < idx.length; t += 3) {
          const vs = [idx[t], idx[t + 1], idx[t + 2]];
          const world = vs.map(v => placeBodyPoint([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d, view, instancePose));
          const rawFaceCross = cross(sub(world[1], world[0]), sub(world[2], world[0]));
          const rawFaceLen = Math.hypot(rawFaceCross[0], rawFaceCross[1], rawFaceCross[2]);
          const n: Vec3 = Number.isFinite(rawFaceLen) && rawFaceLen > 1e-12
            ? [rawFaceCross[0] / rawFaceLen, rawFaceCross[1] / rawFaceLen, rawFaceCross[2] / rawFaceLen]
            : [0, 0, 1];
          const face = Math.round(faceOf[vs[0]]);
          const mf = mesh.faces[face];
          const faceApp = resolveFaceRenderAppearance(d, view, mf?.name);
          const triAlpha = faceApp && typeof faceApp.opacity === 'number' && Number.isFinite(faceApp.opacity)
            ? Math.max(0.05, Math.min(1, faceApp.opacity))
            : alpha;
          const resolvedFaceBase: RGB = faceApp
            ? rgbOf(faceApp.color)
            : (d.index >= 0 ? (view.faceColors?.get(d.index)?.get(face) ?? base) : base);
          let color: RGB;
          if (draftAnalysis) {
            const pa = draftAnalysis.pullAxis;
            const pull: Vec3 =
              pa === 'x' ? [1, 0, 0]
                : pa === '-x' ? [-1, 0, 0]
                  : pa === 'y' ? [0, 1, 0]
                    : pa === '-y' ? [0, -1, 0]
                      : pa === '-z' ? [0, 0, -1]
                        : [0, 0, 1];
            // Draft angle relative to vertical wall parallel to pull: sin(draft) = dot(n, pull)
            const draftDeg = Math.asin(Math.max(-1, Math.min(1, dot(n, pull)))) * (180 / Math.PI);
            const req = Math.max(0.1, draftAnalysis.draftAngleDeg);
            color = draftDeg >= req
              ? [0.16, 0.78, 0.48] // positive sufficient draft (green)
              : draftDeg >= -0.05
                ? [0.95, 0.72, 0.16] // insufficient / vertical zero-draft wall (amber)
                : [0.92, 0.28, 0.28]; // negative undercut (red)
            const shade = 0.52 + 0.48 * Math.abs(dot(n, light));
            color = [color[0] * shade, color[1] * shade, color[2] * shade];
          } else if (curvatureAnalysis) {
            const curvNorm = computeCpuCurvatureNorm(
              mf,
              mesh.normals,
              [vs[0], vs[1], vs[2]],
              [world[0], world[1], world[2]],
              n,
              curvatureAnalysis.metric,
              curvatureAnalysis.scale,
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
            if (d.selected) color = mix(color, theme.selection, 0.28);
            if (d.index >= 0 && view.hoverBody === d.index) color = mix(color, theme.selectionHover, 0.12);
            if (d.index >= 0 && selectedFaces.has(`${d.index}:${face}`)) color = mix(color, theme.selection, 0.64);
            else if (d.index >= 0 && hoverFace === `${d.index}:${face}`) color = mix(color, theme.selectionHover, 0.3);
          }
          let smoothColors: [RGB, RGB, RGB] | null = null;
          if (mf && mf.kind !== 'plane' && mesh.normals && !draftAnalysis && !curvatureAnalysis) {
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
              const placedN = placeBodyNormal(rawN, d, view, instancePose);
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
                if (d.selected) c = mix(c, theme.selection, 0.28);
                if (d.index >= 0 && view.hoverBody === d.index) c = mix(c, theme.selectionHover, 0.12);
                if (d.index >= 0 && selectedFaces.has(`${d.index}:${face}`)) c = mix(c, theme.selection, 0.64);
                else if (d.index >= 0 && hoverFace === `${d.index}:${face}`) c = mix(c, theme.selectionHover, 0.3);
                return c;
              };
              smoothColors = [shadeVertex(vNorms[0]), shadeVertex(vNorms[1]), shadeVertex(vNorms[2])];
            }
          }
          const scr = world.map(projectBody);
          if (smoothColors) {
            rasterTriangleSmooth(px, depth, w, h, scr, smoothColors, triAlpha, ortho);
          } else {
            rasterTriangle(px, depth, w, h, scr, color, triAlpha, ortho);
          }
        }
      }
    } else if (lineOnly && displayMode !== 'wireframe') {
      // Depth-occluding silhouette fill for hidden-line modes (wireframe draws edges only, zero triangle fill, #402).
      for (let t = 0; t < idx.length; t += 3) {
        const world = [idx[t], idx[t + 1], idx[t + 2]].map(v =>
          placeBodyPoint([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], d, view, instancePose));
        rasterTriangle(px, depth, w, h, world.map(projectBody), theme.lineModeFill, 1, ortho);
      }
    }
  }
}

export interface CpuDrawEdgesParams {
  ctx: CanvasRenderingContext2D;
  drawBodies: readonly DrawBody[];
  view: ViewState;
  instancePose: CpuInstancePoseState;
  theme: PaletteColors;
  themeName: ThemeName;
  displayMode: DisplayMode;
  ortho: boolean;
  lineOnly: boolean;
  projectSegmentCss: ProjectSegmentCssFn;
  depthAt: DepthAtFn;
  clipBounds: ScreenClipBounds;
  sharpEdgeCache: WeakMap<BodyResult, Int8Array>;
  meshWireCache: WeakMap<Float32Array | Float64Array, MeshWireframeData>;
  scalarMapByBody?: ReadonlyMap<string, ScalarMap>;
}

export function drawBodyEdges(params: CpuDrawEdgesParams): void {
  const {
    ctx, drawBodies, view, instancePose, theme, themeName, displayMode, ortho, lineOnly,
    projectSegmentCss, depthAt, clipBounds, sharpEdgeCache, meshWireCache, scalarMapByBody,
  } = params;
  const selected = new Set(view.selectedEdges.map(e => `${e.body}:${e.edge}`));
  const hover = view.hoverEdge ? `${view.hoverEdge.body}:${view.hoverEdge.edge}` : null;
  const hideUnselectedEdges = (displayMode as string) === 'shaded';
  const isWireframe = displayMode === 'wireframe';
  const isXRay = displayMode === 'x-ray';
  const isHiddenDashed = displayMode === 'hidden-lines-dashed';
  const edgeDepthTest = isWireframe || isXRay ? undefined : depthAt;
  for (const d of drawBodies) {
    if (!isBodyVisible(d, view)) continue;
    const activeMap = scalarMapByBody?.get(d.body.key);
    const hasDeformedScalarOverlay = Boolean(activeMap?.mesh && activeMap.mesh.positions !== d.body.mesh.positions);
    const mesh = d.body.mesh;
    const lines = mesh.edgeLines, edgeOf = mesh.edgeOfSegment;
    const segCount = Math.floor(lines.length / 6);
    const edgeStride = edgeOf.length === segCount * 2 ? 2 : 1;
    for (let s = 0; s + 5 < lines.length; s += 6) {
      const edge = Math.round(edgeOf[(s / 6) * edgeStride]);
      const key = d.index >= 0 ? `${d.index}:${edge}` : '';
      const isSelected = selected.has(key);
      const isHover = hover === key;
      if (hasDeformedScalarOverlay && !isSelected && !isHover && !isWireframe) continue;
      if (hideUnselectedEdges && !isSelected && !isHover) continue;
      // Hide smooth G1 tangent seam wires in shaded-with-edges (matching WebGL2),
      // revealing them immediately on hover, selection, or wireframe mode.
      if (!isWireframe && !isSelected && !isHover && edge >= 0 && !isDisplayEdgeSharp(sharpEdgeCache, d.body, edge)) continue;
      const p0 = placeBodyPoint([lines[s], lines[s + 1], lines[s + 2]], d, view, instancePose);
      const p1 = placeBodyPoint([lines[s + 3], lines[s + 4], lines[s + 5]], d, view, instancePose);
      const seg = projectSegmentCss(p0, p1);
      if (!seg) continue;
      const [a, b] = seg;
      const isOpenBoundary = edge >= 0 && Boolean(mesh.edges[edge]?.boundary);
      if (isSelected) strokeDepthSegment(ctx, a, b, theme.selection, 1, ortho, undefined, 2.5, false, clipBounds);
      else if (isHover) strokeDepthSegment(ctx, a, b, theme.selectionHover, 1, ortho, undefined, 2, false, clipBounds);
      else if (isOpenBoundary) {
        const openColor: RGB = themeName === 'dark' ? [0.18, 0.85, 0.78] : [0.05, 0.62, 0.58];
        strokeDepthSegment(ctx, a, b, openColor, 0.95, ortho, edgeDepthTest, 1.8, false, clipBounds);
      } else {
        strokeDepthSegment(
          ctx, a, b,
          lineOnly ? theme.lineModeEdge : theme.edge,
          lineOnly ? 0.95 : isXRay ? 0.65 : 0.75,
          ortho, edgeDepthTest, 1, isHiddenDashed, clipBounds,
        );
      }
    }
    if (isFacetedDisplayBody(d.body, view.meshBodyKeys) && (view.showMeshWireframe !== false || isWireframe)) {
      let wire = meshWireCache.get(mesh.positions);
      if (!wire) {
        wire = extractMeshWireframeLines(mesh.positions, mesh.indices);
        meshWireCache.set(mesh.positions, wire);
      }
      const wireColor: RGB = themeName === 'dark' ? [0.37, 0.92, 0.83] : [0.22, 0.45, 0.78];
      const wireAlpha = isWireframe ? 0.85 : 0.55;
      const triEdges = wire.triangleEdges;
      for (let s = 0; s + 5 < triEdges.length; s += 6) {
        const p0 = placeBodyPoint([triEdges[s], triEdges[s + 1], triEdges[s + 2]], d, view, instancePose);
        const p1 = placeBodyPoint([triEdges[s + 3], triEdges[s + 4], triEdges[s + 5]], d, view, instancePose);
        const seg = projectSegmentCss(p0, p1);
        if (!seg) continue;
        strokeDepthSegment(ctx, seg[0], seg[1], wireColor, wireAlpha, ortho, edgeDepthTest, 0.85, false, clipBounds);
      }
      const openEdges = wire.openBoundaryEdges;
      for (let s = 0; s + 5 < openEdges.length; s += 6) {
        const p0 = placeBodyPoint([openEdges[s], openEdges[s + 1], openEdges[s + 2]], d, view, instancePose);
        const p1 = placeBodyPoint([openEdges[s + 3], openEdges[s + 4], openEdges[s + 5]], d, view, instancePose);
        const seg = projectSegmentCss(p0, p1);
        if (!seg) continue;
        strokeDepthSegment(ctx, seg[0], seg[1], [0.96, 0.62, 0.04], 0.95, ortho, edgeDepthTest, 2.0, false, clipBounds);
      }
    }
  }
}
