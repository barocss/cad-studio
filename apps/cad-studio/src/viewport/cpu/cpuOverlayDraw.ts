import type { Vec3 } from '@barocss/cad-model/engine';
import type { OrbitCamera } from '../camera';
import { PALETTE, type PaletteColors } from '../displayPolicy';
import type { ClearanceDisplay } from '../clearanceDisplay';
import type { OverlayDrawing } from '../overlayDrawing';
import type { ScreenClipBounds } from '../cpuHiddenEdgeSubdivision';
import type {
  DisplayMode,
  OverlayLabels,
  OverlayLines,
  OverlayPoints,
  SectionHatch,
} from '../viewportSceneShared';
import type {
  DepthAtFn,
  DirectCurve,
  ProjectCssFn,
  ProjectSegmentCssFn,
  RGB,
} from './cpuCurvatureAndSection';
import { strokeDepthSegment } from './cpuRasterizer';

export function drawCpuGrid(
  ctx: CanvasRenderingContext2D,
  camera: OrbitCamera,
  theme: PaletteColors,
  ortho: boolean,
  projectSegmentCss: ProjectSegmentCssFn,
  depthAt: DepthAtFn,
  clipBounds: ScreenClipBounds,
): void {
  const extent = Math.max(100, camera.distance * 1.2);
  const step = extent > 600 ? 100 : extent > 250 ? 50 : 10;
  const cx = Math.round(camera.target[0] / step) * step, cy = Math.round(camera.target[1] / step) * step;
  ctx.lineWidth = 1;
  for (let gx = cx - extent; gx <= cx + extent; gx += step) {
    const seg = projectSegmentCss([gx, cy - extent, 0], [gx, cy + extent, 0]);
    if (seg) strokeDepthSegment(ctx, seg[0], seg[1], theme.grid, gx % (step * 5) === 0 ? 0.28 : 0.13, ortho, depthAt, 1, false, clipBounds);
  }
  for (let gy = cy - extent; gy <= cy + extent; gy += step) {
    const seg = projectSegmentCss([cx - extent, gy, 0], [cx + extent, gy, 0]);
    if (seg) strokeDepthSegment(ctx, seg[0], seg[1], theme.grid, gy % (step * 5) === 0 ? 0.28 : 0.13, ortho, depthAt, 1, false, clipBounds);
  }
  // Axes through the origin.
  const xAxis = projectSegmentCss([-extent, 0, 0], [extent, 0, 0]);
  if (xAxis) strokeDepthSegment(ctx, xAxis[0], xAxis[1], [0.85, 0.3, 0.3], 0.55, ortho, depthAt, 1, false, clipBounds);
  const yAxis = projectSegmentCss([0, -extent, 0], [0, extent, 0]);
  if (yAxis) strokeDepthSegment(ctx, yAxis[0], yAxis[1], [0.3, 0.75, 0.35], 0.55, ortho, depthAt, 1, false, clipBounds);
}

/** Render world-space Print/CAM OverlayDrawings on the 2D CPU canvas (#545). */
export function drawCpuOverlayDrawings(
  ctx: CanvasRenderingContext2D,
  toCss: ProjectCssFn,
  projectSegmentCss: ProjectSegmentCssFn,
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

export interface CpuOverlayState {
  theme: PaletteColors;
  displayMode: DisplayMode;
  ortho: boolean;
  sectionHatchLines: SectionHatch | null;
  directCurves: readonly DirectCurve[];
  printDrawings: readonly OverlayDrawing[];
  camDrawings: readonly OverlayDrawing[];
  pcbDrawings: readonly OverlayDrawing[];
  clearanceDisplay: ClearanceDisplay | null;
  interferenceBoxes: readonly { readonly min: Vec3; readonly max: Vec3 }[];
  overlayLineMap: ReadonlyMap<string, OverlayLines>;
  overlayPointMap: ReadonlyMap<string, OverlayPoints>;
  overlayLabelMap: ReadonlyMap<string, OverlayLabels>;
}

export function drawCpuOverlays(
  ctx: CanvasRenderingContext2D,
  state: CpuOverlayState,
  toCss: ProjectCssFn,
  projectSegmentCss: ProjectSegmentCssFn,
  depthAt: DepthAtFn,
  clipBounds: ScreenClipBounds,
): void {
  const {
    theme, displayMode, ortho, sectionHatchLines, directCurves,
    printDrawings, camDrawings, pcbDrawings, clearanceDisplay,
    interferenceBoxes, overlayLineMap, overlayPointMap, overlayLabelMap,
  } = state;

  if (sectionHatchLines && sectionHatchLines.length > 0) {
    // Depth-test section hatch lines against the rasterized Z-buffer so cut-cap hatch strokes
    // never bleed onto uncut outer walls or top faces when partially or fully occluded (#1754).
    const hatchColor: RGB = theme === PALETTE.light ? [37 / 255, 99 / 255, 235 / 255] : [125 / 255, 180 / 255, 1];
    const hatchAlpha = theme === PALETTE.light ? 0.72 : 0.78;
    const isWireframe = displayMode === 'wireframe';
    const isXRay = displayMode === 'x-ray';
    const hatchDepthTest = isWireframe || isXRay ? undefined : depthAt;
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    for (const entry of sectionHatchLines) {
      const seg = entry.segments;
      for (let s = 0; s + 5 < seg.length; s += 6) {
        const clipped = projectSegmentCss([seg[s], seg[s + 1], seg[s + 2]], [seg[s + 3], seg[s + 4], seg[s + 5]]);
        if (!clipped) continue;
        strokeDepthSegment(ctx, clipped[0], clipped[1], hatchColor, hatchAlpha, ortho, hatchDepthTest, 1.15, false, clipBounds);
      }
    }
  }
  if (directCurves.length > 0) {
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    for (const curve of directCurves) {
      ctx.strokeStyle = curve.selected
        ? '#f59e0b'
        : curve.preview
          ? (theme === PALETTE.light ? '#0284c7' : '#38bdf8')
          : (theme === PALETTE.light ? '#0369a1' : '#38bdf8');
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
  if (printDrawings.length > 0) drawCpuOverlayDrawings(ctx, toCss, projectSegmentCss, printDrawings);
  if (camDrawings.length > 0) drawCpuOverlayDrawings(ctx, toCss, projectSegmentCss, camDrawings);
  if (pcbDrawings.length > 0) drawCpuOverlayDrawings(ctx, toCss, projectSegmentCss, pcbDrawings);
  if (clearanceDisplay?.overlays.length) {
    // Render clearance & overlap overlays directly on CPU backend so ?renderer=cpu matches WebGL2/WebGPU red overlap highlights (#1695).
    ctx.save();
    ctx.setLineDash([]);
    for (const overlay of clearanceDisplay.overlays) {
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
      const isVolumeOverlap = overlay.state === 'overlap';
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
        if (!ortho && (p0[2] <= 0 || p1[2] <= 0 || p2[2] <= 0)) continue;
        if (!Number.isFinite(p0[0]) || !Number.isFinite(p1[0]) || !Number.isFinite(p2[0])) continue;
        const cross2D = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
        if (Math.abs(cross2D) < 1e-4) continue;
        if (!isVolumeOverlap) {
          // Surface clearance decal: depth-test against the solid Z-buffer so facing surfaces
          // hidden behind their own solid body never bleed onto the back/front solid silhouette (#2061).
          const cx = (p0[0] + p1[0] + p2[0]) / 3;
          const cy = (p0[1] + p1[1] + p2[1]) / 3;
          const cz = (p0[2] + p1[2] + p2[2]) / 3;
          const tol = ortho ? 0.75 : Math.max(0.6, Math.abs(cz) * 0.015);
          const sampleVisible = (sx: number, sy: number, sz: number) => sz <= depthAt(sx, sy) + tol;
          const visCenter = sampleVisible(cx, cy, cz);
          const vis0 = sampleVisible(p0[0] * 0.7 + cx * 0.3, p0[1] * 0.7 + cy * 0.3, p0[2] * 0.7 + cz * 0.3);
          const vis1 = sampleVisible(p1[0] * 0.7 + cx * 0.3, p1[1] * 0.7 + cy * 0.3, p1[2] * 0.7 + cz * 0.3);
          const vis2 = sampleVisible(p2[0] * 0.7 + cx * 0.3, p2[1] * 0.7 + cy * 0.3, p2[2] * 0.7 + cz * 0.3);
          if (!visCenter && !vis0 && !vis1 && !vis2) continue;
        }
        // Normalize screen-space winding to positive orientation so Canvas 2D's non-zero winding
        // fill rule never cancels overlapping front/back subpaths into transparent holes (#2061).
        ctx.moveTo(p0[0], p0[1]);
        if (cross2D > 0) {
          ctx.lineTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
        } else {
          ctx.lineTo(p2[0], p2[1]);
          ctx.lineTo(p1[0], p1[1]);
        }
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.restore();
  }
  if (interferenceBoxes.length > 0) {
    // Vivid translucent red (#ef4444) 3D overlap volume highlight in CPU renderer (#1625).
    const boxFaces: readonly (readonly [number, number, number, number])[] = [
      [0, 1, 2, 3], [4, 5, 6, 7],
      [0, 1, 5, 4], [2, 3, 7, 6],
      [0, 3, 7, 4], [1, 2, 6, 5],
    ];
    ctx.save();
    ctx.setLineDash([]);
    for (const box of interferenceBoxes) {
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
  for (const lines of overlayLineMap.values()) {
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
  for (const points of overlayPointMap.values()) {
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
  for (const labels of overlayLabelMap.values()) {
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
