import type { RenderCamera } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { OrbitCamera } from '../viewport/camera';

export type BlueprintSegment3D = readonly [Vec3, Vec3];

export interface BlueprintGridAxis {
  readonly id: string;
  readonly orientation: 'vertical' | 'horizontal';
  readonly coord: number;
  readonly line: BlueprintSegment3D;
  readonly bubbleCenter: Vec3;
  readonly bubbleRadiusMm: number;
}

export type BlueprintPartFootprintKind = 'circular' | 'annular' | 'polygon';

export interface BlueprintPartFootprint {
  readonly key: string;
  readonly index: number;
  readonly kind: BlueprintPartFootprintKind;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly centerXY: readonly [number, number];
  readonly zFloor: number;
  readonly zTop: number;
  readonly outerLoop: readonly Vec3[];
  readonly innerLoop?: readonly Vec3[];
  readonly crosshair: readonly [BlueprintSegment3D, BlueprintSegment3D];
}

export interface BlueprintDimensionCallout {
  readonly axis: 'width' | 'depth';
  readonly valueMm: number;
  readonly label: string;
  readonly dimLine: BlueprintSegment3D;
  readonly extA: BlueprintSegment3D;
  readonly extB: BlueprintSegment3D;
  readonly tickA: BlueprintSegment3D;
  readonly tickB: BlueprintSegment3D;
  readonly labelWorld: Vec3;
}

export interface BlueprintTitleBlockRow {
  readonly id: 'brand' | 'project' | 'architect' | 'scale';
  readonly text: string;
  readonly anchorWorld: Vec3;
}

export interface BlueprintTitleBlock {
  readonly min: readonly [number, number];
  readonly max: readonly [number, number];
  readonly zFloor: number;
  readonly borderLoop: readonly Vec3[];
  readonly dividers: readonly BlueprintSegment3D[];
  readonly rows: readonly BlueprintTitleBlockRow[];
}

export interface BlueprintFloorPlan {
  readonly fileName: string;
  readonly cleanProjectName: string;
  readonly modelBounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly span: Vec3;
  readonly zFloor: number;
  readonly sheetBounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  };
  readonly innerFrameBounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  };
  readonly outerBorderLoop: readonly Vec3[];
  readonly innerFrameLoop: readonly Vec3[];
  readonly frameTicks: readonly BlueprintSegment3D[];
  readonly gridAxes: readonly BlueprintGridAxis[];
  readonly footprints: readonly BlueprintPartFootprint[];
  readonly dimensions: readonly BlueprintDimensionCallout[];
  readonly titleBlock: BlueprintTitleBlock;
}

export type BlueprintFootprintStatus = 'pending' | 'active' | 'built';

export interface ClassifiedBlueprintFootprint {
  readonly footprint: BlueprintPartFootprint;
  readonly status: BlueprintFootprintStatus;
  readonly liveZTop: number;
}

export interface BlueprintActivePartClassification {
  readonly items: readonly ClassifiedBlueprintFootprint[];
  readonly activeFootprint: BlueprintPartFootprint | null;
  readonly activeKeys: ReadonlySet<string>;
  readonly focusWorld: Vec3;
  readonly activeZTop: number;
  readonly elevationGuides: readonly [Vec3, Vec3][];
}

const SHOWREEL_FOV_Y = (32 * Math.PI) / 180;
const CIRCLE_SEGMENTS_OUTER = 32;
const CIRCLE_SEGMENTS_INNER = 24;
const MAX_HULL_VERTICES = 32;

function smootherStep(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function formatMmValue(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

function cleanBlueprintProjectName(rawFileName: string): string {
  const stripped = rawFileName
    .trim()
    .replace(/\.(?:barocad|bcad|step|stp|iges|igs|stl|3mf|obj|dxf|json)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return 'UNTITLED MODEL';
  const upper = stripped.toUpperCase();
  return upper.length > 26 ? `${upper.slice(0, 25)}…` : upper;
}

function makeRectLoop3D(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  z: number,
): readonly Vec3[] {
  return [
    [minX, minY, z],
    [maxX, minY, z],
    [maxX, maxY, z],
    [minX, maxY, z],
  ];
}

function makeCircleLoop3D(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  z: number,
  segments: number,
): readonly Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    out.push([cx + rx * Math.cos(theta), cy + ry * Math.sin(theta), z]);
  }
  return out;
}

function cross2D(
  o: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function computeConvexHull2D(
  rawPoints: readonly (readonly [number, number])[],
  scaleSpan: number,
): readonly (readonly [number, number])[] {
  if (rawPoints.length === 0) return [];
  const sorted = [...rawPoints].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const dedupTol = Math.max(1e-6, scaleSpan * 1e-5);
  const pts: (readonly [number, number])[] = [];
  for (const p of sorted) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > dedupTol) {
      pts.push(p);
    }
  }

  if (pts.length <= 2) {
    const p0 = pts[0]!;
    const p1 = pts[1] ?? p0;
    const pad = Math.max(0.5, scaleSpan * 0.01);
    const minX = Math.min(p0[0], p1[0]) - pad;
    const maxX = Math.max(p0[0], p1[0]) + pad;
    const minY = Math.min(p0[1], p1[1]) - pad;
    const maxY = Math.max(p0[1], p1[1]) + pad;
    return [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];
  }

  const collinearEps = Math.max(1e-7, scaleSpan * scaleSpan * 1e-6);
  const lower: (readonly [number, number])[] = [];
  for (const p of pts) {
    while (
      lower.length >= 2
      && cross2D(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= collinearEps
    ) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: (readonly [number, number])[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (
      upper.length >= 2
      && cross2D(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= collinearEps
    ) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];

  if (hull.length < 3) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    const pad = Math.max(0.4, scaleSpan * 0.01);
    if (maxX - minX < pad) {
      minX -= pad * 0.5;
      maxX += pad * 0.5;
    }
    if (maxY - minY < pad) {
      minY -= pad * 0.5;
      maxY += pad * 0.5;
    }
    return [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];
  }

  if (hull.length <= MAX_HULL_VERTICES) {
    return hull;
  }

  const sampled: (readonly [number, number])[] = [];
  for (let i = 0; i < MAX_HULL_VERTICES; i++) {
    const idx = Math.min(hull.length - 1, Math.floor((i * hull.length) / MAX_HULL_VERTICES));
    sampled.push(hull[idx]!);
  }
  return sampled;
}

function computeBodyFiniteBounds(body: BodyResult): { min: Vec3; max: Vec3 } | null {
  const pos = body.mesh?.positions;
  if (!pos || pos.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let found = false;

  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i]!;
    const y = pos[i + 1]!;
    const z = pos[i + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    found = true;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  if (!found) return null;
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

function extractPartFootprint(
  body: BodyResult,
  index: number,
  zFloor: number,
): BlueprintPartFootprint | null {
  const pos = body.mesh?.positions;
  if (!pos || pos.length < 3) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  const totalTriples = Math.floor(pos.length / 3);
  const sampleStride = totalTriples > 4096 ? Math.ceil(totalTriples / 2048) : 1;
  const xySample: (readonly [number, number])[] = [];
  let finiteCount = 0;

  for (let t = 0; t < totalTriples; t++) {
    const base = t * 3;
    const x = pos[base]!;
    const y = pos[base + 1]!;
    const z = pos[base + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    finiteCount += 1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (t % sampleStride === 0) {
      xySample.push([x, y]);
    }
  }

  if (finiteCount === 0) return null;

  const bw = maxX - minX;
  const bh = maxY - minY;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const maxSpan = Math.max(bw, bh, 1e-3);

  // Inspect radial symmetry around (cx, cy) to detect circular / annular parts (cylinders, domes, gears, bushings, rings)
  const N_SECTORS = 16;
  const sectorMaxR = new Float64Array(N_SECTORS);
  let minNonZeroR = Infinity;
  let maxOverallR = 0;

  if (bw > 1e-3 && bh > 1e-3 && Math.max(bw, bh) / Math.min(bw, bh) <= 1.12) {
    for (let t = 0; t < totalTriples; t++) {
      const base = t * 3;
      const x = pos[base]!;
      const y = pos[base + 1]!;
      const z = pos[base + 2]!;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r > maxOverallR) maxOverallR = r;
      if (r < minNonZeroR) minNonZeroR = r;
      if (r > maxSpan * 1e-3) {
        let ang = Math.atan2(dy, dx);
        if (ang < 0) ang += 2 * Math.PI;
        const sec = Math.min(N_SECTORS - 1, Math.floor((ang / (2 * Math.PI)) * N_SECTORS));
        if (r > sectorMaxR[sec]!) sectorMaxR[sec] = r;
      }
    }
  }

  let occupiedSectors = 0;
  let sumSectorMax = 0;
  for (let s = 0; s < N_SECTORS; s++) {
    if (sectorMaxR[s]! > 0) {
      occupiedSectors += 1;
      sumSectorMax += sectorMaxR[s]!;
    }
  }

  let isCircular = false;
  if (occupiedSectors >= 12 && maxOverallR > 1e-3) {
    const meanOuterR = sumSectorMax / occupiedSectors;
    let maxRelDev = 0;
    for (let s = 0; s < N_SECTORS; s++) {
      const r = sectorMaxR[s]!;
      if (r <= 0) continue;
      const relDev = Math.abs(r - meanOuterR) / Math.max(1e-6, meanOuterR);
      if (relDev > maxRelDev) maxRelDev = relDev;
    }
    if (maxRelDev <= 0.085) {
      isCircular = true;
    }
  }

  let kind: BlueprintPartFootprintKind = 'polygon';
  let outerLoop: readonly Vec3[];
  let innerLoop: readonly Vec3[] | undefined;

  if (isCircular) {
    const rx = bw * 0.5;
    const ry = bh * 0.5;
    const outerR = (rx + ry) * 0.5;
    outerLoop = makeCircleLoop3D(cx, cy, rx, ry, zFloor, CIRCLE_SEGMENTS_OUTER);
    if (
      Number.isFinite(minNonZeroR)
      && minNonZeroR >= outerR * 0.18
      && minNonZeroR <= outerR * 0.86
    ) {
      kind = 'annular';
      const ratio = minNonZeroR / Math.max(1e-6, outerR);
      innerLoop = makeCircleLoop3D(
        cx,
        cy,
        rx * ratio,
        ry * ratio,
        zFloor,
        CIRCLE_SEGMENTS_INNER,
      );
    } else {
      kind = 'circular';
    }
  } else {
    // Ensure extreme XY corners are always included in hull input even when strided
    if (sampleStride > 1) {
      for (let t = 0; t < totalTriples; t++) {
        const base = t * 3;
        const x = pos[base]!;
        const y = pos[base + 1]!;
        const z = pos[base + 2]!;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        if (x === minX || x === maxX || y === minY || y === maxY) {
          xySample.push([x, y]);
        }
      }
    }
    const hull2D = computeConvexHull2D(xySample, maxSpan);
    outerLoop = hull2D.map(([hx, hy]): Vec3 => [hx, hy, zFloor]);
  }

  const crossHalf = Math.max(1.4, Math.min(Math.max(bw, 2), Math.max(bh, 2)) * 0.14);
  const crosshair: readonly [BlueprintSegment3D, BlueprintSegment3D] = [
    [
      [cx - crossHalf, cy, zFloor],
      [cx + crossHalf, cy, zFloor],
    ],
    [
      [cx, cy - crossHalf, zFloor],
      [cx, cy + crossHalf, zFloor],
    ],
  ];

  const key = body.key && body.key.trim().length > 0 ? body.key : `body_${index}`;

  return {
    key,
    index,
    kind,
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    centerXY: [cx, cy],
    zFloor,
    zTop: maxZ,
    outerLoop,
    ...(innerLoop ? { innerLoop } : {}),
    crosshair,
  };
}

/**
 * Extracts a world-space 2D architectural/engineering blueprint sheet on `z = zFloor`
 * covering `fullBodies` (outer double border, grid axes `A..` & `1..`, authentic per-part
 * circular/annular/convex-hull 2D silhouettes, overall W/D mm dimensions, and non-overlapping
 * bottom-right ISO/ASME engineering Title Block). Returns `null` when no finite vertices exist.
 */
export function extractBlueprintFloorPlan(
  fullBodies: readonly BodyResult[],
  fileName: string,
): BlueprintFloorPlan | null {
  if (!fullBodies || fullBodies.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let hasFinite = false;

  for (const body of fullBodies) {
    const b = computeBodyFiniteBounds(body);
    if (!b) continue;
    hasFinite = true;
    if (b.min[0] < minX) minX = b.min[0];
    if (b.max[0] > maxX) maxX = b.max[0];
    if (b.min[1] < minY) minY = b.min[1];
    if (b.max[1] > maxY) maxY = b.max[1];
    if (b.min[2] < minZ) minZ = b.min[2];
    if (b.max[2] > maxZ) maxZ = b.max[2];
  }

  if (!hasFinite) return null;

  const rawSpanX = Math.max(0, maxX - minX);
  const rawSpanY = Math.max(0, maxY - minY);
  const rawSpanZ = Math.max(0, maxZ - minZ);
  const spanX = Math.max(1e-3, rawSpanX);
  const spanY = Math.max(1e-3, rawSpanY);
  const maxPlanSpan = Math.max(spanX, spanY, 12);
  const zFloor = minZ;

  const pad = Math.max(18, maxPlanSpan * 0.22);
  const titleBlockDepth = Math.max(22, maxPlanSpan * 0.23);
  const frameInset = Math.max(2.8, pad * 0.13);

  const sheetMinX = minX - pad * 1.12;
  const sheetMaxX = maxX + pad * 1.04;
  const sheetMaxY = maxY + pad * 1.12;
  // Reserve dedicated bottom band (`minY - pad * 0.62 - titleBlockDepth - frameInset`) so Title Block never overlaps footprints
  const sheetMinY = minY - pad * 0.64 - titleBlockDepth - frameInset;

  const innerMinX = sheetMinX + frameInset;
  const innerMaxX = sheetMaxX - frameInset;
  const innerMinY = sheetMinY + frameInset;
  const innerMaxY = sheetMaxY - frameInset;

  const outerBorderLoop = makeRectLoop3D(sheetMinX, sheetMinY, sheetMaxX, sheetMaxY, zFloor);
  const innerFrameLoop = makeRectLoop3D(innerMinX, innerMinY, innerMaxX, innerMaxY, zFloor);

  const frameTicks: BlueprintSegment3D[] = [];
  for (let i = 1; i <= 3; i++) {
    const fx = lerp(innerMinX, innerMaxX, i / 4);
    frameTicks.push(
      [[fx, sheetMaxY, zFloor], [fx, innerMaxY, zFloor]],
      [[fx, sheetMinY, zFloor], [fx, innerMinY, zFloor]],
    );
    const fy = lerp(innerMinY, innerMaxY, i / 4);
    frameTicks.push(
      [[sheetMinX, fy, zFloor], [innerMinX, fy, zFloor]],
      [[sheetMaxX, fy, zFloor], [innerMaxX, fy, zFloor]],
    );
  }

  // Architectural / Engineering Grid Axes: 4..6 vertical X-axes (A..F) and 4..5 horizontal Y-axes (1..5)
  const aspectXY = spanX / spanY;
  const numCols = aspectXY > 1.35 ? 6 : aspectXY < 0.68 ? 4 : 5;
  const numRows = aspectXY < 0.78 ? 5 : 4;
  const bubbleRadiusMm = Math.max(2.6, Math.min(pad * 0.16, maxPlanSpan * 0.036));
  const gridAxes: BlueprintGridAxis[] = [];

  const gridSpanX = rawSpanX >= 1 ? rawSpanX : maxPlanSpan * 0.5;
  const gridMinX = rawSpanX >= 1 ? minX : (minX + maxX) * 0.5 - gridSpanX * 0.5;
  const gridMaxX = gridMinX + gridSpanX;

  const gridSpanY = rawSpanY >= 1 ? rawSpanY : maxPlanSpan * 0.5;
  const gridMinY = rawSpanY >= 1 ? minY : (minY + maxY) * 0.5 - gridSpanY * 0.5;
  const gridMaxY = gridMinY + gridSpanY;

  const vLineMinY = minY - pad * 0.2;
  const vLineMaxY = maxY + pad * 0.54;
  const vBubbleY = vLineMaxY + bubbleRadiusMm;

  for (let i = 0; i < numCols; i++) {
    const x = lerp(gridMinX, gridMaxX, i / (numCols - 1));
    const id = String.fromCharCode(65 + i);
    gridAxes.push({
      id,
      orientation: 'vertical',
      coord: x,
      line: [
        [x, vLineMinY, zFloor],
        [x, vLineMaxY, zFloor],
      ],
      bubbleCenter: [x, vBubbleY, zFloor],
      bubbleRadiusMm,
    });
  }

  const hLineMinX = minX - pad * 0.54;
  const hLineMaxX = maxX + pad * 0.2;
  const hBubbleX = hLineMinX - bubbleRadiusMm;

  for (let j = 0; j < numRows; j++) {
    // Top-to-bottom standard drafting row order: 1 at top (gridMaxY) -> N at bottom (gridMinY)
    const y = lerp(gridMaxY, gridMinY, j / (numRows - 1));
    const id = String(j + 1);
    gridAxes.push({
      id,
      orientation: 'horizontal',
      coord: y,
      line: [
        [hLineMinX, y, zFloor],
        [hLineMaxX, y, zFloor],
      ],
      bubbleCenter: [hBubbleX, y, zFloor],
      bubbleRadiusMm,
    });
  }

  // Per-part 2D silhouettes on z = zFloor
  const footprints: BlueprintPartFootprint[] = [];
  for (let i = 0; i < fullBodies.length; i++) {
    const fp = extractPartFootprint(fullBodies[i]!, i, zFloor);
    if (fp) footprints.push(fp);
  }

  // Overall Width (W mm) & Depth (D mm) Dimension Callouts
  const tickHalf = Math.max(1.2, pad * 0.065);
  const widthDimY = minY - pad * 0.34;
  const extGap = Math.max(1.2, pad * 0.06);
  const widthCallout: BlueprintDimensionCallout = {
    axis: 'width',
    valueMm: Math.round(rawSpanX * 10) / 10,
    label: `${formatMmValue(rawSpanX)} mm`,
    dimLine: [
      [minX, widthDimY, zFloor],
      [maxX, widthDimY, zFloor],
    ],
    extA: [
      [minX, minY - extGap, zFloor],
      [minX, widthDimY - tickHalf, zFloor],
    ],
    extB: [
      [maxX, minY - extGap, zFloor],
      [maxX, widthDimY - tickHalf, zFloor],
    ],
    tickA: [
      [minX - tickHalf, widthDimY - tickHalf, zFloor],
      [minX + tickHalf, widthDimY + tickHalf, zFloor],
    ],
    tickB: [
      [maxX - tickHalf, widthDimY - tickHalf, zFloor],
      [maxX + tickHalf, widthDimY + tickHalf, zFloor],
    ],
    labelWorld: [(minX + maxX) * 0.5, widthDimY, zFloor],
  };

  const depthDimX = maxX + pad * 0.38;
  const depthCallout: BlueprintDimensionCallout = {
    axis: 'depth',
    valueMm: Math.round(rawSpanY * 10) / 10,
    label: `${formatMmValue(rawSpanY)} mm`,
    dimLine: [
      [depthDimX, minY, zFloor],
      [depthDimX, maxY, zFloor],
    ],
    extA: [
      [maxX + extGap, minY, zFloor],
      [depthDimX + tickHalf, minY, zFloor],
    ],
    extB: [
      [maxX + extGap, maxY, zFloor],
      [depthDimX + tickHalf, maxY, zFloor],
    ],
    tickA: [
      [depthDimX - tickHalf, minY - tickHalf, zFloor],
      [depthDimX + tickHalf, minY + tickHalf, zFloor],
    ],
    tickB: [
      [depthDimX - tickHalf, maxY - tickHalf, zFloor],
      [depthDimX + tickHalf, maxY + tickHalf, zFloor],
    ],
    labelWorld: [depthDimX, (minY + maxY) * 0.5, zFloor],
  };

  // Bottom-Right 3D World-Space Engineering Title Block (4-row full-width vertical stack, flush with inner frame)
  const innerWidth = innerMaxX - innerMinX;
  const tbWidth = Math.min(innerWidth * 0.66, Math.max(58, innerWidth * 0.50));
  const tbMaxX = innerMaxX;
  const tbMinX = tbMaxX - tbWidth;
  const tbMinY = innerMinY;
  const tbMaxY = tbMinY + titleBlockDepth;
  const tbRow1Y = tbMinY + titleBlockDepth * 0.25;
  const tbRow2Y = tbMinY + titleBlockDepth * 0.50;
  const tbRow3Y = tbMinY + titleBlockDepth * 0.75;

  const cleanProjectName = cleanBlueprintProjectName(fileName);
  const dimsSummary = `${formatMmValue(rawSpanX)}×${formatMmValue(rawSpanY)}×${formatMmValue(rawSpanZ)} mm`;
  const textInsetX = Math.max(1.5, tbWidth * 0.035);

  const titleBlock: BlueprintTitleBlock = {
    min: [tbMinX, tbMinY],
    max: [tbMaxX, tbMaxY],
    zFloor,
    borderLoop: makeRectLoop3D(tbMinX, tbMinY, tbMaxX, tbMaxY, zFloor),
    dividers: [
      [
        [tbMinX, tbRow3Y, zFloor],
        [tbMaxX, tbRow3Y, zFloor],
      ],
      [
        [tbMinX, tbRow2Y, zFloor],
        [tbMaxX, tbRow2Y, zFloor],
      ],
      [
        [tbMinX, tbRow1Y, zFloor],
        [tbMaxX, tbRow1Y, zFloor],
      ],
    ],
    rows: [
      {
        id: 'brand',
        text: 'BAROCSS 3D BUILD',
        anchorWorld: [tbMinX + textInsetX, (tbRow3Y + tbMaxY) * 0.5, zFloor],
      },
      {
        id: 'project',
        text: `PROJECT: ${cleanProjectName}`,
        anchorWorld: [tbMinX + textInsetX, (tbRow2Y + tbRow3Y) * 0.5, zFloor],
      },
      {
        id: 'architect',
        text: 'ARCHITECT: ANTIGRAVITY',
        anchorWorld: [tbMinX + textInsetX, (tbRow1Y + tbRow2Y) * 0.5, zFloor],
      },
      {
        id: 'scale',
        text: `SCALE 1:1 · ${dimsSummary}`,
        anchorWorld: [tbMinX + textInsetX, (tbMinY + tbRow1Y) * 0.5, zFloor],
      },
    ],
  };

  return {
    fileName,
    cleanProjectName,
    modelBounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
    span: [rawSpanX, rawSpanY, rawSpanZ],
    zFloor,
    sheetBounds: {
      minX: sheetMinX,
      maxX: sheetMaxX,
      minY: sheetMinY,
      maxY: sheetMaxY,
    },
    innerFrameBounds: {
      minX: innerMinX,
      maxX: innerMaxX,
      minY: innerMinY,
      maxY: innerMaxY,
    },
    outerBorderLoop,
    innerFrameLoop,
    frameTicks,
    gridAxes,
    footprints,
    dimensions: [widthCallout, depthCallout],
    titleBlock,
  };
}

function compute2DIoU(
  aMin: Vec3,
  aMax: Vec3,
  bMin: Vec3,
  bMax: Vec3,
): number {
  const ix0 = Math.max(aMin[0], bMin[0]);
  const iy0 = Math.max(aMin[1], bMin[1]);
  const ix1 = Math.min(aMax[0], bMax[0]);
  const iy1 = Math.min(aMax[1], bMax[1]);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const areaA = Math.max(1e-6, (aMax[0] - aMin[0]) * (aMax[1] - aMin[1]));
  const areaB = Math.max(1e-6, (bMax[0] - bMin[0]) * (bMax[1] - bMin[1]));
  return inter / Math.max(1e-6, areaA + areaB - inter);
}

function extractFourElevationCorners(fp: BlueprintPartFootprint): readonly (readonly [number, number])[] {
  const [cx, cy] = fp.centerXY;
  if (fp.kind === 'circular' || fp.kind === 'annular') {
    const rx = (fp.max[0] - fp.min[0]) * 0.5;
    const ry = (fp.max[1] - fp.min[1]) * 0.5;
    return [
      [cx - rx, cy],
      [cx + rx, cy],
      [cx, cy - ry],
      [cx, cy + ry],
    ];
  }

  if (fp.outerLoop.length === 4) {
    return fp.outerLoop.map(p => [p[0], p[1]] as const);
  }

  if (fp.outerLoop.length > 4) {
    const dirs: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const picked: (readonly [number, number])[] = [];
    const used = new Set<number>();
    for (const [qx, qy] of dirs) {
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < fp.outerLoop.length; i++) {
        if (used.has(i)) continue;
        const p = fp.outerLoop[i]!;
        const score = (p[0] - cx) * qx + (p[1] - cy) * qy;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        used.add(bestIdx);
        const pt = fp.outerLoop[bestIdx]!;
        picked.push([pt[0], pt[1]]);
      }
    }
    if (picked.length === 4) return picked;
  }

  return [
    [fp.min[0], fp.min[1]],
    [fp.max[0], fp.min[1]],
    [fp.max[0], fp.max[1]],
    [fp.min[0], fp.max[1]],
  ];
}

/**
 * Classifies every footprint in `plan.footprints` into `'pending'`, `'built'`, or `'active'`
 * for the current replay step's `activeBodies`, matching both exact body keys and intermediate
 * prefix-evaluation solids by 2D XY footprint overlap. Also computes the `[Antigravity]` cursor
 * `focusWorld` `[cx, cy, zTop]` and 4 vertical 3D `elevationGuides` from `zFloor` to `zTop`.
 */
export function classifyActiveRisingPart(
  plan: BlueprintFloorPlan,
  activeBodies: readonly BodyResult[],
  prevActiveKeys?: ReadonlySet<string>,
): BlueprintActivePartClassification {
  const activeBoundsList = activeBodies
    .map((body, activeOrder) => {
      const bounds = computeBodyFiniteBounds(body);
      return bounds ? { body, bounds, activeOrder } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const matchedByFpIndex = new Map<number, { readonly activeOrder: number; readonly zTop: number }>();
  const matchedActiveOrders = new Set<number>();

  // Pass 1: exact body.key match
  for (const entry of activeBoundsList) {
    const exactFp = plan.footprints.find(
      fp => !matchedByFpIndex.has(fp.index) && fp.key === entry.body.key,
    );
    if (exactFp) {
      matchedByFpIndex.set(exactFp.index, {
        activeOrder: entry.activeOrder,
        zTop: entry.bounds.max[2],
      });
      matchedActiveOrders.add(entry.activeOrder);
    }
  }

  // Pass 2: XY bounding-box IoU + centroid proximity match for intermediate prefix keys (e.g. b1 -> b8)
  const planDiag = Math.max(1, Math.hypot(plan.span[0], plan.span[1]));
  for (const entry of activeBoundsList) {
    if (matchedActiveOrders.has(entry.activeOrder)) continue;
    const abCx = (entry.bounds.min[0] + entry.bounds.max[0]) * 0.5;
    const abCy = (entry.bounds.min[1] + entry.bounds.max[1]) * 0.5;
    let bestFp: BlueprintPartFootprint | null = null;
    let bestScore = -Infinity;

    for (const fp of plan.footprints) {
      if (matchedByFpIndex.has(fp.index)) continue;
      const iou = compute2DIoU(entry.bounds.min, entry.bounds.max, fp.min, fp.max);
      const distNorm = Math.hypot(abCx - fp.centerXY[0], abCy - fp.centerXY[1]) / planDiag;
      if (iou <= 0.04 && distNorm > 0.35) continue;
      const score = iou * 2 - distNorm;
      if (score > bestScore) {
        bestScore = score;
        bestFp = fp;
      }
    }

    if (bestFp) {
      matchedByFpIndex.set(bestFp.index, {
        activeOrder: entry.activeOrder,
        zTop: entry.bounds.max[2],
      });
      matchedActiveOrders.add(entry.activeOrder);
    }
  }

  const orderedMatches = [...matchedByFpIndex.entries()]
    .map(([fpIndex, info]) => ({
      fp: plan.footprints.find(f => f.index === fpIndex)!,
      activeOrder: info.activeOrder,
      zTop: info.zTop,
    }))
    .filter(item => Boolean(item.fp))
    .sort((a, b) => a.activeOrder - b.activeOrder);

  const activeKeys = new Set<string>(orderedMatches.map(m => m.fp.key));

  let activeFpIndex = -1;
  if (orderedMatches.length > 0) {
    if (prevActiveKeys && prevActiveKeys.size > 0) {
      const newlyAdded = orderedMatches.filter(m => !prevActiveKeys.has(m.fp.key));
      if (newlyAdded.length > 0) {
        activeFpIndex = newlyAdded[newlyAdded.length - 1]!.fp.index;
      }
    }
    if (activeFpIndex < 0) {
      activeFpIndex = orderedMatches[orderedMatches.length - 1]!.fp.index;
    }
  }

  const items: ClassifiedBlueprintFootprint[] = plan.footprints.map(fp => {
    const match = matchedByFpIndex.get(fp.index);
    if (!match) {
      return {
        footprint: fp,
        status: 'pending',
        liveZTop: plan.zFloor,
      };
    }
    const status: BlueprintFootprintStatus = fp.index === activeFpIndex ? 'active' : 'built';
    return {
      footprint: fp,
      status,
      liveZTop: Math.max(plan.zFloor, match.zTop),
    };
  });

  const activeItem = items.find(it => it.status === 'active') ?? null;
  if (!activeItem) {
    const fallbackCenter: Vec3 = [
      (plan.modelBounds.min[0] + plan.modelBounds.max[0]) * 0.5,
      (plan.modelBounds.min[1] + plan.modelBounds.max[1]) * 0.5,
      plan.zFloor,
    ];
    return {
      items,
      activeFootprint: null,
      activeKeys,
      focusWorld: fallbackCenter,
      activeZTop: plan.zFloor,
      elevationGuides: [],
    };
  }

  const zTop = Math.max(plan.zFloor, activeItem.liveZTop);
  const corners = extractFourElevationCorners(activeItem.footprint);
  const elevationGuides: [Vec3, Vec3][] = corners.map(([x, y]) => [
    [x, y, plan.zFloor],
    [x, y, zTop],
  ]);

  return {
    items,
    activeFootprint: activeItem.footprint,
    activeKeys,
    focusWorld: [
      activeItem.footprint.centerXY[0],
      activeItem.footprint.centerXY[1],
      zTop,
    ],
    activeZTop: zTop,
    elevationGuides,
  };
}

/**
 * Computes the cinematic blueprint-to-3D rising camera trajectory across `progress01 in [0, 1]`:
 * - `0.0`: Near-top architectural blueprint plan view (`yaw = -90°`, `pitch ≈ 83.7°`, perspective `32°` FOV).
 * - `0.0 → 0.45`: Smoothly tilts down into rich 3D perspective (`pitch → 38.7°`, `yaw → -58°`) as parts rise from `zFloor`.
 * - `0.45 → 1.0`: Sweeps `yaw → -34.2°` (`-0.19π`) and settles `pitch → 35.1°` (`0.195π`) with hero 3D framing.
 */
export function computeShowreelCameraPose(
  plan: BlueprintFloorPlan,
  progress01: number,
  viewportAspect = 1.6,
): RenderCamera {
  const t = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
  const safeAspect = Number.isFinite(viewportAspect) && viewportAspect > 0.2 ? viewportAspect : 1.6;

  const yawStart = -Math.PI * 0.5;
  const yawMid = -(58 * Math.PI) / 180;
  const yawEnd = -Math.PI * 0.19;

  const pitchStart = Math.PI * 0.465;
  const pitchMid = Math.PI * 0.215;
  const pitchEnd = Math.PI * 0.195;

  let yaw: number;
  let pitch: number;
  if (t <= 0.45) {
    const u1 = smootherStep(t / 0.45);
    yaw = lerp(yawStart, yawMid, u1);
    pitch = lerp(pitchStart, pitchMid, u1);
  } else {
    const u2 = smootherStep((t - 0.45) / 0.55);
    yaw = lerp(yawMid, yawEnd, u2);
    pitch = lerp(pitchMid, pitchEnd, u2);
  }

  const sheetW = Math.max(10, plan.sheetBounds.maxX - plan.sheetBounds.minX);
  const sheetH = Math.max(10, plan.sheetBounds.maxY - plan.sheetBounds.minY);
  const sheetCx = (plan.sheetBounds.minX + plan.sheetBounds.maxX) * 0.5;
  const sheetCy = (plan.sheetBounds.minY + plan.sheetBounds.maxY) * 0.5;

  const modelCx = (plan.modelBounds.min[0] + plan.modelBounds.max[0]) * 0.5;
  const modelCy = (plan.modelBounds.min[1] + plan.modelBounds.max[1]) * 0.5;
  const modelMidZ = (plan.modelBounds.min[2] + plan.modelBounds.max[2]) * 0.5;

  const tanHalfFov = Math.tan(SHOWREEL_FOV_Y * 0.5);
  const sinHalfFov = Math.sin(SHOWREEL_FOV_Y * 0.5);

  const distPlan =
    Math.max(sheetH / (2 * tanHalfFov), sheetW / (2 * tanHalfFov * safeAspect)) * 1.24;
  const modelRadius = Math.hypot(plan.span[0], plan.span[1], plan.span[2]) * 0.5;
  const sheetRadius = Math.hypot(sheetW, sheetH) * 0.5;
  const heroRadius = Math.max(modelRadius * 1.32, sheetRadius * 0.82, 10);
  const distHero = (heroRadius / sinHalfFov) * (1.12 / Math.min(1, safeAspect));

  const uFrame = smootherStep(t);
  const target: [number, number, number] = [
    lerp(sheetCx, modelCx, uFrame),
    lerp(sheetCy, modelCy, uFrame),
    lerp(plan.zFloor + plan.span[2] * 0.08, modelMidZ, uFrame),
  ];
  const distance = Math.max(10, lerp(Math.max(distPlan, distHero * 0.94), distHero, uFrame));

  return {
    target,
    distance,
    yaw,
    pitch,
    fovY: SHOWREEL_FOV_Y,
    ortho: false,
  };
}

/**
 * Adaptive step duration (ms) so both 4-step parts and 16-step architectural/garden assemblies
 * play as a smooth ~5.5–8 second cinematic showreel when `blueprintShowreel` is active.
 */
export function computeShowreelStepDurationMs(
  checkpointCount: number,
  blueprintShowreel: boolean,
  fallbackStepMs = 520,
): number {
  if (!blueprintShowreel) return fallbackStepMs;
  const steps = Math.max(2, checkpointCount);
  return Math.max(480, Math.min(920, Math.round(6200 / steps)));
}

/**
 * Projects a 3D world point to viewport CSS pixels, returning `null` if behind the camera eye
 * (`dot(p - eye, forward) <= near * 1.2`) or outside finite screen bounds.
 */
export function projectWorldPointSafe(
  camera: OrbitCamera,
  p: Vec3,
  width: number,
  height: number,
): readonly [number, number] | null {
  if (
    !(width > 0 && height > 0)
    || !Number.isFinite(p[0])
    || !Number.isFinite(p[1])
    || !Number.isFinite(p[2])
  ) {
    return null;
  }

  if (!camera.ortho) {
    const { eye, forward } = camera.basis();
    const minDepth = Math.max(1e-3, camera.near() * 1.2);
    const depth =
      (p[0] - eye[0]) * forward[0]
      + (p[1] - eye[1]) * forward[1]
      + (p[2] - eye[2]) * forward[2];
    if (depth <= minDepth) return null;
  }

  const proj = camera.project(p, width, height);
  if (!Number.isFinite(proj[0]) || !Number.isFinite(proj[1])) return null;
  const maxCoord = Math.max(width, height) * 10;
  if (Math.abs(proj[0]) > maxCoord || Math.abs(proj[1]) > maxCoord) return null;
  return [proj[0], proj[1]];
}

/**
 * Clips a 3D world segment `[a, b]` against the camera's near plane (`near * 1.2`) before
 * perspective projection so lines partially behind the camera eye never produce inverted screen spikes.
 */
export function projectWorldSegmentClipped(
  camera: OrbitCamera,
  a: Vec3,
  b: Vec3,
  width: number,
  height: number,
): readonly [readonly [number, number], readonly [number, number]] | null {
  if (
    !(width > 0 && height > 0)
    || !Number.isFinite(a[0])
    || !Number.isFinite(a[1])
    || !Number.isFinite(a[2])
    || !Number.isFinite(b[0])
    || !Number.isFinite(b[1])
    || !Number.isFinite(b[2])
  ) {
    return null;
  }

  let p0: Vec3 = a;
  let p1: Vec3 = b;

  if (!camera.ortho) {
    const { eye, forward } = camera.basis();
    const minDepth = Math.max(1e-3, camera.near() * 1.2);
    const da =
      (a[0] - eye[0]) * forward[0]
      + (a[1] - eye[1]) * forward[1]
      + (a[2] - eye[2]) * forward[2];
    const db =
      (b[0] - eye[0]) * forward[0]
      + (b[1] - eye[1]) * forward[1]
      + (b[2] - eye[2]) * forward[2];

    if (da <= minDepth && db <= minDepth) {
      return null;
    }

    if (da <= minDepth) {
      const u = (minDepth - da) / Math.max(1e-9, db - da);
      p0 = [
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u,
        a[2] + (b[2] - a[2]) * u,
      ];
    } else if (db <= minDepth) {
      const u = (da - minDepth) / Math.max(1e-9, da - db);
      p1 = [
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u,
        a[2] + (b[2] - a[2]) * u,
      ];
    }
  }

  const s0 = camera.project(p0, width, height);
  const s1 = camera.project(p1, width, height);
  if (
    !Number.isFinite(s0[0])
    || !Number.isFinite(s0[1])
    || !Number.isFinite(s1[0])
    || !Number.isFinite(s1[1])
  ) {
    return null;
  }

  const maxCoord = Math.max(width, height) * 10;
  if (
    Math.abs(s0[0]) > maxCoord
    || Math.abs(s0[1]) > maxCoord
    || Math.abs(s1[0]) > maxCoord
    || Math.abs(s1[1]) > maxCoord
  ) {
    return null;
  }

  return [
    [s0[0], s0[1]],
    [s1[0], s1[1]],
  ];
}

export function formatBlueprintCommandTicker(opts: {
  readonly stepNumber: number;
  readonly totalSteps: number;
  readonly stepLabel: string;
  readonly zTopMm: number;
}): string {
  const safeStep = Math.max(1, Math.round(opts.stepNumber));
  const safeTotal = Math.max(safeStep, Math.round(opts.totalSteps));
  const cleanLabel = opts.stepLabel.trim() || 'SOLID_FEATURE';
  return `> [STEP ${safeStep}/${safeTotal}] ${cleanLabel} · Z_TOP=${formatMmValue(opts.zTopMm)}mm`;
}
