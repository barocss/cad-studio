import {
  applyCornerSmoothingG2,
  fitCubicBezierSegments,
  outlineStrokeToClosedProfile as coreOutlineStrokeToClosedProfile,
  simplifyPolylineRdp,
  type CornerSmoothingOutcome,
  type CornerSmoothingResult,
  type FittedCubicSegment,
  type OutlineStrokeOptions,
  type OutlineStrokeOutcome,
  type OutlineStrokeResult,
  type P2,
  type SketchShape,
  type StrokeCapStyle,
  type StrokeJoinStyle,
} from '@barocss/cad-model/sketch';
import {
  type CanvasVectorNetwork,
  type SymmetryAxis,
  type TangentSymmetryMode,
  type VectorNetworkSegment,
  type VectorNetworkVertex,
} from './canvasVectorNetwork';
import {
  computeSelectionBounds,
  computeShapeBounds,
  translateShape,
  type Bounds2D,
} from './sketch2dTransform';
import { ellipseError, reellipse } from '@barocss/cad-model/sketch/ellipse';
import { respline, splineEditError } from '@barocss/cad-model/sketch/spline';
import { srT } from './sketchReasonI18n';

/**
 * Pure 2D Vector Core Wave B Engine (Issue #119, deduplicated against @barocss/cad-model/sketch v0.5.1 #3565):
 * 1. G2 Curvature-Continuous Corner Smoothing (`applyCornerSmoothingG2`) — delegated to `@barocss/cad-model/sketch`
 * 2. Freehand Pencil Tool (`⇧P`) — RDP + Schneider Cubic Bézier fitting delegated to `@barocss/cad-model/sketch`
 * 3. Outline Stroke (`⇧⌘O`, `outlineStrokeToClosedProfile`) — delegated to `@barocss/cad-model/sketch`
 * 4. Smart Selection / Tidy Up + On-Canvas Uniform Gap Handles
 * 5. Proportional Scale Tool (`K`)
 */

/** Round outline stroke area (mm²) to at most 1 decimal place for clean UI display (#688). */
export function formatOutlineStrokeAreaMm2(areaMm2: number): number {
  if (!Number.isFinite(areaMm2) || areaMm2 <= 0) return 0;
  return Math.round(areaMm2 * 10) / 10;
}

/** Wraps core outlineStrokeToClosedProfile so UI toasts never display raw floating-point area (#688). */
export function outlineStrokeToClosedProfile(
  shape: SketchShape,
  options?: OutlineStrokeOptions,
): OutlineStrokeOutcome {
  const result = coreOutlineStrokeToClosedProfile(shape, options);
  if (!result.ok) return result;
  return {
    ...result,
    areaMm2: formatOutlineStrokeAreaMm2(result.areaMm2),
  };
}

export {
  applyCornerSmoothingG2,
  fitCubicBezierSegments,
  simplifyPolylineRdp,
  type CornerSmoothingOutcome,
  type CornerSmoothingResult,
  type FittedCubicSegment,
  type OutlineStrokeOptions,
  type OutlineStrokeOutcome,
  type OutlineStrokeResult,
  type StrokeCapStyle,
  type StrokeJoinStyle,
};

const EPS = 1e-6;

function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function dist2(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export interface FreehandPencilResult {
  readonly ok: true;
  readonly next: CanvasVectorNetwork;
  readonly vertexCount: number;
  readonly segmentCount: number;
  readonly closedLoop: boolean;
}

/**
 * Convert a freehand `Pencil (⇧P)` stroke into minimal smooth Cubic Bézier anchors & handles
 * directly inside the active `CanvasVectorNetwork` (auto-closing/welding when end lands near start,
 * and honoring active `symmetryAxis` mirroring).
 */
export function fitFreehandStrokeToVectorNetwork(
  net: CanvasVectorNetwork,
  rawPoints: readonly P2[],
  opts: {
    readonly errorTolMm?: number;
    readonly closeThresholdMm?: number;
    readonly symmetryAxis?: SymmetryAxis;
  } = {},
): FreehandPencilResult | { readonly ok: false; readonly reason: string } {
  if (rawPoints.length < 2) {
    return { ok: false, reason: srT('sketch.reason.pencilMinPoints') };
  }
  // Measure bounding diagonal for adaptive tolerance & auto-close threshold
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of rawPoints) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 1.0) {
    return { ok: false, reason: srT('sketch.reason.pencilTooShort') };
  }

  const closeThreshold = opts.closeThresholdMm ?? Math.max(3.5, Math.min(12, diag * 0.1));
  const shouldClose = rawPoints.length >= 6 && dist2(rawPoints[0], rawPoints[rawPoints.length - 1]) <= closeThreshold;
  const workingPoints: P2[] = shouldClose
    ? [...rawPoints.slice(0, -1), rawPoints[0]]
    : [...rawPoints];

  const errorTol = opts.errorTolMm ?? Math.max(1.2, Math.min(4.0, diag * 0.03));
  const fitted = fitCubicBezierSegments(workingPoints, errorTol);
  if (fitted.length === 0) {
    return { ok: false, reason: srT('sketch.reason.pencilFitFailed') };
  }

function appendVertex(
  net: CanvasVectorNetwork,
  pt: P2,
  tangentSymmetry: TangentSymmetryMode,
): { readonly next: CanvasVectorNetwork; readonly vertexId: string } {
  const id = `v${net.nextIdCounter}`;
  const vert: VectorNetworkVertex = { id, x: pt[0], y: pt[1], tangentSymmetry };
  return {
    next: { ...net, vertices: [...net.vertices, vert], nextIdCounter: net.nextIdCounter + 1 },
    vertexId: id,
  };
}

function appendCubicSegment(
  net: CanvasVectorNetwork,
  startVertexId: string,
  endVertexId: string,
  tangentStart: P2,
  tangentEnd: P2,
): CanvasVectorNetwork {
  const id = `s${net.nextIdCounter}`;
  const seg: VectorNetworkSegment = {
    id,
    startVertexId,
    endVertexId,
    kind: 'cubic-bezier',
    tangentStart,
    tangentEnd,
  };
  return { ...net, segments: [...net.segments, seg], nextIdCounter: net.nextIdCounter + 1 };
}

  const appendChain = (
    baseNet: CanvasVectorNetwork,
    segmentsToAdd: readonly FittedCubicSegment[],
    closeLoop: boolean,
  ): { next: CanvasVectorNetwork; addedVertices: number; addedSegments: number } => {
    let cur = baseNet;
    const vertIds: string[] = [];
    for (let i = 0; i < segmentsToAdd.length; i++) {
      const seg = segmentsToAdd[i];
      if (i === 0) {
        const added = appendVertex(cur, [round2(seg.p0[0]), round2(seg.p0[1])], 'angle');
        cur = added.next;
        vertIds.push(added.vertexId);
      }
      if (closeLoop && i === segmentsToAdd.length - 1 && vertIds.length >= 2) {
        vertIds.push(vertIds[0]);
      } else {
        const added = appendVertex(cur, [round2(seg.p3[0]), round2(seg.p3[1])], 'angle');
        cur = added.next;
        vertIds.push(added.vertexId);
      }
    }

    let addedSegments = 0;
    for (let i = 0; i < segmentsToAdd.length; i++) {
      const seg = segmentsToAdd[i];
      const startId = vertIds[i];
      const endId = vertIds[i + 1];
      if (!startId || !endId || startId === endId) continue;
      const tStart: P2 = [round2(seg.c1[0] - seg.p0[0]), round2(seg.c1[1] - seg.p0[1])];
      const tEnd: P2 = [round2(seg.c2[0] - seg.p3[0]), round2(seg.c2[1] - seg.p3[1])];
      cur = appendCubicSegment(cur, startId, endId, tStart, tEnd);
      addedSegments += 1;
    }

    const uniqueVertCount = closeLoop ? Math.max(0, vertIds.length - 1) : vertIds.length;
    return {
      next: { ...cur, activeVertexId: null, mirroredActiveVertexId: null, pendingOutHandle: null },
      addedVertices: uniqueVertCount,
      addedSegments,
    };
  };

  const primary = appendChain(net, fitted, shouldClose);
  let nextNet = primary.next;

  // Optional live mirror symmetry support (`y` or `x`)
  const sym = opts.symmetryAxis ?? 'off';
  if (sym !== 'off') {
    const mirrorPt = (p: P2): P2 => (sym === 'y' ? [-p[0], p[1]] : [p[0], -p[1]]);
    const mirroredSegs: FittedCubicSegment[] = fitted.map(s => ({
      p0: mirrorPt(s.p0),
      c1: mirrorPt(s.c1),
      c2: mirrorPt(s.c2),
      p3: mirrorPt(s.p3),
    }));
    nextNet = appendChain(nextNet, mirroredSegs, shouldClose).next;
  }

  return {
    ok: true,
    next: nextNet,
    vertexCount: primary.addedVertices,
    segmentCount: primary.addedSegments,
    closedLoop: shouldClose,
  };
}

// ---------------------------------------------------------------------------
// 4. Smart Selection / Tidy Up + On-Canvas Pink Gap Drag Handles
// ---------------------------------------------------------------------------

export interface TidyUpResult {
  readonly ok: true;
  readonly shapes: SketchShape[];
  readonly layout: 'row' | 'column' | 'grid';
  readonly gapX: number;
  readonly gapY: number;
}

/**
 * Snap `>= 3` (or `>= 2`) scattered selected shapes into a clean evenly spaced
 * horizontal row, vertical column, or 2D grid (`Tidy Up`).
 */
function isFiniteBounds2D(box: Bounds2D | null | undefined): box is Bounds2D {
  return Boolean(
    box &&
    Number.isFinite(box.minX) &&
    Number.isFinite(box.maxX) &&
    Number.isFinite(box.minY) &&
    Number.isFinite(box.maxY) &&
    Number.isFinite(box.cx) &&
    Number.isFinite(box.cy) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height),
  );
}

export function tidyUpShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  opts: { readonly defaultGapMm?: number } = {},
): TidyUpResult | { readonly ok: false; readonly reason: string } {
  if (opts.defaultGapMm !== undefined && !Number.isFinite(opts.defaultGapMm)) {
    return { ok: false, reason: srT('sketch.reason.tidyUpMinShapes') };
  }
  const items: { idx: number; box: Bounds2D }[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const box = computeShapeBounds(sh);
    if (isFiniteBounds2D(box)) items.push({ idx, box });
  }
  if (items.length < 2) {
    return { ok: false, reason: srT('sketch.reason.tidyUpMinShapes') };
  }

  const defaultGap = opts.defaultGapMm ?? 6;
  const minCx = Math.min(...items.map(i => i.box.cx));
  const maxCx = Math.max(...items.map(i => i.box.cx));
  const minCy = Math.min(...items.map(i => i.box.cy));
  const maxCy = Math.max(...items.map(i => i.box.cy));
  const spanX = maxCx - minCx;
  const spanY = maxCy - minCy;
  const avgW = items.reduce((s, i) => s + i.box.width, 0) / items.length;
  const avgH = items.reduce((s, i) => s + i.box.height, 0) / items.length;

  const isGrid =
    items.length >= 4 &&
    spanX > avgW * 0.75 &&
    spanY > avgH * 0.75 &&
    Math.min(spanX, spanY) / Math.max(spanX, spanY, 1) > 0.35;

  const out = [...shapes];

  if (isGrid) {
    // Cluster into rows sorted top-to-bottom (descending cy in Y-up CAD coords)
    const rowCount = Math.max(2, Math.round(Math.sqrt(items.length)));
    const colCount = Math.ceil(items.length / rowCount);
    const byYDesc = [...items].sort((a, b) => b.box.cy - a.box.cy);
    const rows: { idx: number; box: Bounds2D }[][] = [];
    for (let r = 0; r < byYDesc.length; r += colCount) {
      const slice = byYDesc.slice(r, r + colCount).sort((a, b) => a.box.cx - b.box.cx);
      rows.push(slice);
    }

    const colWidths = Array.from({ length: colCount }, (_, c) =>
      Math.max(1, ...rows.map(row => row[c]?.box.width ?? 0)),
    );
    const rowHeights = rows.map(row => Math.max(1, ...row.map(item => item.box.height)));

    const gapX = round2(defaultGap);
    const gapY = round2(defaultGap);
    const originX = Math.min(...items.map(i => i.box.minX));
    const originTopY = Math.max(...items.map(i => i.box.maxY));

    let curTopY = originTopY;
    for (let r = 0; r < rows.length; r++) {
      const rowH = rowHeights[r];
      const rowCy = curTopY - rowH * 0.5;
      let curLeftX = originX;
      for (let c = 0; c < rows[r].length; c++) {
        const item = rows[r][c];
        const colW = colWidths[c];
        const targetCx = curLeftX + colW * 0.5;
        const dx = targetCx - item.box.cx;
        const dy = rowCy - item.box.cy;
        out[item.idx] = translateShape(out[item.idx], dx, dy);
        curLeftX += colW + gapX;
      }
      curTopY -= rowH + gapY;
    }

    return { ok: true, shapes: out, layout: 'grid', gapX, gapY };
  }

  // 1D Horizontal Row vs Vertical Column
  const horizontal = spanX >= spanY;
  if (horizontal) {
    const sorted = [...items].sort((a, b) => a.box.minX - b.box.minX);
    const meanCy = sorted.reduce((s, i) => s + i.box.cy, 0) / sorted.length;
    const rawGaps: number[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      rawGaps.push(sorted[i + 1].box.minX - sorted[i].box.maxX);
    }
    const positiveAvg = rawGaps.reduce((s, g) => s + g, 0) / Math.max(1, rawGaps.length);
    const gapX = round2(positiveAvg >= 1 ? positiveAvg : defaultGap);

    let cursorX = sorted[0].box.minX;
    for (const item of sorted) {
      const dx = cursorX - item.box.minX;
      const dy = meanCy - item.box.cy;
      out[item.idx] = translateShape(out[item.idx], dx, dy);
      cursorX += item.box.width + gapX;
    }
    return { ok: true, shapes: out, layout: 'row', gapX, gapY: 0 };
  }

  // Vertical Column (top-to-bottom in Y-up CAD coords)
  const sorted = [...items].sort((a, b) => b.box.maxY - a.box.maxY);
  const meanCx = sorted.reduce((s, i) => s + i.box.cx, 0) / sorted.length;
  const rawGaps: number[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    rawGaps.push(sorted[i].box.minY - sorted[i + 1].box.maxY);
  }
  const positiveAvg = rawGaps.reduce((s, g) => s + g, 0) / Math.max(1, rawGaps.length);
  const gapY = round2(positiveAvg >= 1 ? positiveAvg : defaultGap);

  let cursorTopY = sorted[0].box.maxY;
  for (const item of sorted) {
    const dx = meanCx - item.box.cx;
    const dy = cursorTopY - item.box.maxY;
    out[item.idx] = translateShape(out[item.idx], dx, dy);
    cursorTopY -= item.box.height + gapY;
  }
  return { ok: true, shapes: out, layout: 'column', gapX: 0, gapY };
}

export interface SmartGapHandle {
  readonly axis: 'horizontal' | 'vertical';
  readonly index: number;
  readonly from: P2;
  readonly to: P2;
  readonly center: P2;
  readonly gapMm: number;
  readonly barLengthMm: number;
}

export interface SmartGapGroup {
  readonly axis: 'horizontal' | 'vertical';
  readonly uniformGapMm: number;
  readonly orderedShapeIndices: readonly number[];
  readonly handles: readonly SmartGapHandle[];
}

/**
 * Detect whether selected shapes (`>= 2`) form an evenly spaced horizontal row or vertical column
 * and emit interactive on-canvas pink gap handles between every adjacent pair.
 */
export function detectSmartGapHandles(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  toleranceMm = 1.5,
): SmartGapGroup | null {
  const items: { idx: number; box: Bounds2D }[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const box = computeShapeBounds(sh);
    if (box) items.push({ idx, box });
  }
  if (items.length < 2) return null;

  // Test horizontal row arrangement
  const byX = [...items].sort((a, b) => a.box.minX - b.box.minX);
  const hGaps: number[] = [];
  let hValid = true;
  for (let i = 0; i < byX.length - 1; i++) {
    const a = byX[i].box;
    const b = byX[i + 1].box;
    const gap = b.minX - a.maxX;
    const yOverlap = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    if (gap < -0.5 || yOverlap <= 0) {
      hValid = false;
      break;
    }
    hGaps.push(gap);
  }
  if (hValid && hGaps.length > 0) {
    const avgGap = hGaps.reduce((s, g) => s + g, 0) / hGaps.length;
    if (hGaps.every(g => Math.abs(g - avgGap) <= toleranceMm)) {
      const handles: SmartGapHandle[] = [];
      for (let i = 0; i < byX.length - 1; i++) {
        const a = byX[i].box;
        const b = byX[i + 1].box;
        const midX = (a.maxX + b.minX) * 0.5;
        const y0 = Math.max(a.minY, b.minY);
        const y1 = Math.min(a.maxY, b.maxY);
        const midY = (y0 + y1) * 0.5;
        const barLen = Math.max(4, (y1 - y0) * 0.45);
        handles.push({
          axis: 'horizontal',
          index: i,
          from: [a.maxX, midY],
          to: [b.minX, midY],
          center: [midX, midY],
          gapMm: round2(Math.max(0, hGaps[i])),
          barLengthMm: round2(barLen),
        });
      }
      return {
        axis: 'horizontal',
        uniformGapMm: round2(Math.max(0, avgGap)),
        orderedShapeIndices: byX.map(i => i.idx),
        handles,
      };
    }
  }

  // Test vertical column arrangement (top-to-bottom)
  const byY = [...items].sort((a, b) => b.box.maxY - a.box.maxY);
  const vGaps: number[] = [];
  let vValid = true;
  for (let i = 0; i < byY.length - 1; i++) {
    const a = byY[i].box;
    const b = byY[i + 1].box;
    const gap = a.minY - b.maxY;
    const xOverlap = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    if (gap < -0.5 || xOverlap <= 0) {
      vValid = false;
      break;
    }
    vGaps.push(gap);
  }
  if (vValid && vGaps.length > 0) {
    const avgGap = vGaps.reduce((s, g) => s + g, 0) / vGaps.length;
    if (vGaps.every(g => Math.abs(g - avgGap) <= toleranceMm)) {
      const handles: SmartGapHandle[] = [];
      for (let i = 0; i < byY.length - 1; i++) {
        const a = byY[i].box;
        const b = byY[i + 1].box;
        const midY = (a.minY + b.maxY) * 0.5;
        const x0 = Math.max(a.minX, b.minX);
        const x1 = Math.min(a.maxX, b.maxX);
        const midX = (x0 + x1) * 0.5;
        const barLen = Math.max(4, (x1 - x0) * 0.45);
        handles.push({
          axis: 'vertical',
          index: i,
          from: [midX, a.minY],
          to: [midX, b.maxY],
          center: [midX, midY],
          gapMm: round2(Math.max(0, vGaps[i])),
          barLengthMm: round2(barLen),
        });
      }
      return {
        axis: 'vertical',
        uniformGapMm: round2(Math.max(0, avgGap)),
        orderedShapeIndices: byY.map(i => i.idx),
        handles,
      };
    }
  }

  return null;
}

/**
 * Uniformly adjust spacing (`nextGapMm`) across all shapes in a Smart Gap row/column,
 * anchoring the first shape cleanly.
 */
export function applyUniformSmartGap(
  shapes: readonly SketchShape[],
  orderedShapeIndices: readonly number[],
  axis: 'horizontal' | 'vertical',
  nextGapMm: number,
): SketchShape[] {
  if (orderedShapeIndices.length < 2 || !Number.isFinite(nextGapMm)) return [...shapes];
  const clampedGap = Math.max(0, round2(nextGapMm));
  const out = [...shapes];
  const firstBox = computeShapeBounds(out[orderedShapeIndices[0]]);
  if (!isFiniteBounds2D(firstBox)) return out;

  if (axis === 'horizontal') {
    let cursorX = firstBox.maxX + clampedGap;
    for (let i = 1; i < orderedShapeIndices.length; i++) {
      const idx = orderedShapeIndices[i];
      const box = computeShapeBounds(out[idx]);
      if (!isFiniteBounds2D(box)) continue;
      const dx = cursorX - box.minX;
      out[idx] = translateShape(out[idx], dx, 0);
      cursorX += box.width + clampedGap;
    }
    return out;
  }

  let cursorTopY = firstBox.minY - clampedGap;
  for (let i = 1; i < orderedShapeIndices.length; i++) {
    const idx = orderedShapeIndices[i];
    const box = computeShapeBounds(out[idx]);
    if (!isFiniteBounds2D(box)) continue;
    const dy = cursorTopY - box.maxY;
    out[idx] = translateShape(out[idx], 0, dy);
    cursorTopY -= box.height + clampedGap;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Proportional Scale Tool (K) — Uniform Scaling Including Corner R, Text, Slot, Circle
// ---------------------------------------------------------------------------

/**
 * Scale a single `SketchShape` uniformly by exact `factor` around `anchor`:
 * - `Circle`: scales center + exact analytic radius `r * factor`
 * - `Slot`: scales endpoints + exact slot radius `r * factor`
 * - `Text`: scales anchor position + exact font size `size * factor`
 * - `Polygon` (including rounded Rects & G2 squircles): scales all vertices around `anchor`
 *   while preserving exact `bulges` (`tan(sweep/4)`), which scales every arc `Corner R` by exact `factor`!
 * - `Rectangle` / `Bezier`: scales all corner / pole coordinates around `anchor`.
 */
export function scaleShapeProportionally(
  shape: SketchShape,
  factor: number,
  anchor: P2,
): SketchShape {
  if (!Number.isFinite(factor) || !Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) {
    return shape;
  }
  const f = Math.max(0.05, Math.min(100, factor));
  if (Math.abs(f - 1) < EPS) return shape;
  const mapPt = (p: readonly [number, number]): [number, number] => [
    round2(anchor[0] + (p[0] - anchor[0]) * f),
    round2(anchor[1] + (p[1] - anchor[1]) * f),
  ];

  switch (shape.kind) {
    case 'circle':
      return {
        ...shape,
        c: mapPt(shape.c),
        r: Math.max(0.25, round2(shape.r * f)),
        expressions: undefined,
      };
    case 'rectangle':
      return {
        ...shape,
        a: mapPt(shape.a),
        b: mapPt(shape.b),
        expressions: undefined,
      };
    case 'slot':
      return {
        ...shape,
        a: mapPt(shape.a),
        b: mapPt(shape.b),
        r: Math.max(0.25, round2(shape.r * f)),
        expressions: undefined,
      };
    case 'polygon': {
      const nextCircles = shape.circles
        ? shape.circles.map(c => ({ ...c, c: mapPt(c.c), r: Math.max(0.25, round2(c.r * f)) }))
        : undefined;
      if (shape.ellipse) {
        const cand = {
          ...shape.ellipse,
          center: mapPt(shape.ellipse.center),
          rx: Math.max(0.25, round2(shape.ellipse.rx * f)),
          ry: Math.max(0.25, round2(shape.ellipse.ry * f)),
        };
        if (ellipseError(cand) === null) {
          const rebuilt = reellipse(shape, cand);
          return {
            ...rebuilt,
            ...(shape.fromEllipse ? { fromEllipse: true } : {}),
            ...(shape.construction ? { construction: true } : {}),
            ...(nextCircles ? { circles: nextCircles } : {}),
          };
        }
      }
      if (shape.spline) {
        const cand = {
          ...shape.spline,
          fit: shape.spline.fit.map(mapPt),
        };
        if (splineEditError(cand) === null) {
          const rebuilt = respline(shape, cand);
          return {
            ...rebuilt,
            ...(shape.fromSpline ? { fromSpline: true } : {}),
            ...(shape.construction ? { construction: true } : {}),
            ...(nextCircles ? { circles: nextCircles } : {}),
          };
        }
      }
      return {
        ...shape,
        points: shape.points.map(mapPt),
        // Uniform scaling preserves circular arc sweep angles exactly -> bulges stay identical & Corner R scales by f!
        ...(shape.beziers
          ? {
              beziers: shape.beziers.map(seg =>
                seg ? { cp1: mapPt(seg.cp1), cp2: mapPt(seg.cp2) } : null,
              ),
            }
          : {}),
        lengths: undefined,
        radii: undefined,
        expressions: undefined,
        ...(nextCircles ? { circles: nextCircles } : {}),
      };
    }
    case 'bezier':
      return {
        ...shape,
        poles: shape.poles.map(mapPt),
      };
    case 'text':
      return {
        ...shape,
        at: mapPt(shape.at),
        size: Math.max(1, round2(shape.size * f)),
      };
    default:
      return shape;
  }
}

/**
 * Proportionally scale all selected shapes around `anchor` (default: selection bounding-box center)
 * by exact `factor` (e.g. `1.5` = `1.5×`).
 */
export function scaleShapesProportionally(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  factor: number,
  anchor?: P2,
): SketchShape[] {
  if (!Number.isFinite(factor) || factor <= 0 || selectedIndices.length === 0) {
    return [...shapes];
  }
  const box = computeSelectionBounds(shapes, selectedIndices);
  if (!box) return [...shapes];
  const pivot: P2 = anchor ?? [box.cx, box.cy];
  const selSet = new Set(selectedIndices);
  return shapes.map((sh, i) => (selSet.has(i) ? scaleShapeProportionally(sh, factor, pivot) : sh));
}

export type { VectorNetworkSegment, VectorNetworkVertex };
