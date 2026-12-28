/**
 * Direct bridge from Studio's Drawing Workspace to `@barocss/cad-projection/pdf`
 * and `@barocss/cad-projection/dxf` (`barocss/cad#94` SDK Absorption).
 *
 * Converts Studio's already-projected `DrawingViews` into a zero-copy `ProjectionDocument`
 * and exports deterministic ISO/ANSI Vector PDF 1.4 sheets and layered 2D DXF drawings
 * (`VISIBLE`, `HIDDEN`, `CENTER`, `DIM`, `SECTION_HATCH`, `BORDER`) in Sheet or 1:1 CNC Model mode.
 */
import type { DxfUnits, DxfVersion } from '@barocss/cad';
import type { AssemblyBomMode } from '@barocss/cad/assembly';
import type { DrawingSettings, DrawingViews, Resolved, SheetSection, SheetViewId } from '@barocss/cad-model/drawing';
import { sectionDepth, type SectionCut } from '@barocss/cad-model/drawing/section';
import { bodyMaterialOf, lookOf } from '@barocss/cad-model/app';
import { partCutList } from '@barocss/cad-model/app/cutList';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { effectiveBodyDensity, readCustomBodyDensity } from '../massSummary';
import { translateNodeChoiceLabel } from '../../i18n/fieldsRibbonI18n';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../../i18n/studioI18n';
import type { BodyResult } from '@barocss/cad-model/engine';
import { clipProjectionToRegion, renderDrawingSheetSvg, renderSvg, type SectionViewCallout } from '@barocss/cad-projection';
import {
  applyBreakViewToDocument,
  type BreakLineStyle,
  type BreakOrientation,
} from '@barocss/cad-projection/break-view';
import {
  DEFAULT_DIMENSION_TEXT_HEIGHT_MM,
  drawingPmiFromStepSemanticReport,
  ISO_128_HATCH_PRESETS,
  MAX_DIMENSION_TEXT_HEIGHT_MM,
  MIN_DIMENSION_TEXT_HEIGHT_MM,
  renderPdf,
  resolveDimensionTextHeightMm,
  SHEET_SIZES_MM,
  type DrawingBalloon,
  type DrawingBomRow,
  type DrawingDetailView,
  type DrawingDimension as ProjectionDrawingDimension,
  type DrawingPmiAnnotation,
  type DrawingProjectionAngle,
  type DrawingSectionHatch,
  type DrawingSheetInput,
  type DrawingTitleBlock,
  type PdfRenderResult,
  type SectionHatchMaterial,
  type SheetOrientation,
  type SheetSizeName,
  type StepSemanticPmiLike,
} from '@barocss/cad-projection/pdf';
import {
  exportDrawingDxf,
  type DxfDrawingExportResult,
  type DxfDrawingMode,
} from '@barocss/cad-projection/dxf';
import {
  drawingBomRowsFromAssemblyReport,
  evaluateStudioSdkAssemblyFast,
} from '../../assembly/sdkAssemblyBridge';

export const PROJECTION_SHEET_SIZE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'A4' as SheetSizeName, label: 'A4 (297×210 mm)' }),
  Object.freeze({ id: 'A3' as SheetSizeName, label: 'A3 (420×297 mm)' }),
  Object.freeze({ id: 'A2' as SheetSizeName, label: 'A2 (594×420 mm)' }),
  Object.freeze({ id: 'A1' as SheetSizeName, label: 'A1 (841×594 mm)' }),
  Object.freeze({ id: 'ANSI-A' as SheetSizeName, label: 'ANSI A (11×8.5 in)' }),
  Object.freeze({ id: 'ANSI-B' as SheetSizeName, label: 'ANSI B (17×11 in)' }),
  Object.freeze({ id: 'ANSI-C' as SheetSizeName, label: 'ANSI C (22×17 in)' }),
  Object.freeze({ id: 'ANSI-D' as SheetSizeName, label: 'ANSI D (34×22 in)' }),
] as const);

export const PROJECTION_DXF_MODES = Object.freeze([
  Object.freeze({ id: 'sheet' as DxfDrawingMode, label: 'Sheet (ISO/ANSI border)' }),
  Object.freeze({ id: 'model' as DxfDrawingMode, label: '1:1 CNC Model Space' }),
] as const);

export const PROJECTION_DXF_UNITS = Object.freeze([
  Object.freeze({ id: 'mm' as DxfUnits, label: 'mm' }),
  Object.freeze({ id: 'in' as DxfUnits, label: 'in' }),
] as const);

export const PROJECTION_BREAK_ORIENTATIONS = Object.freeze([
  Object.freeze({ id: 'vertical' as BreakOrientation, label: 'Vertical (shorten X)' }),
  Object.freeze({ id: 'horizontal' as BreakOrientation, label: 'Horizontal (shorten Y)' }),
] as const);

export const PROJECTION_BREAK_STYLES = Object.freeze([
  Object.freeze({ id: 'zigzag' as BreakLineStyle, label: 'Zig-Zag' }),
  Object.freeze({ id: 'curved' as BreakLineStyle, label: 'Curved' }),
  Object.freeze({ id: 'straight' as BreakLineStyle, label: 'Straight' }),
] as const);

export interface ProjectionBreakViewConfig {
  readonly enabled: boolean;
  readonly viewId: SheetViewId;
  readonly orientation: BreakOrientation;
  readonly start: number;
  readonly end: number;
  readonly gap: number;
  readonly style: BreakLineStyle;
}

export const DEFAULT_PROJECTION_BREAK_VIEW: ProjectionBreakViewConfig = Object.freeze({
  enabled: false,
  viewId: 'front',
  orientation: 'vertical',
  start: 0,
  end: 0,
  gap: 3,
  style: 'zigzag',
});

export const DIMENSION_TEXT_HEIGHT_BOUNDS = Object.freeze({
  min: MIN_DIMENSION_TEXT_HEIGHT_MM,
  max: MAX_DIMENSION_TEXT_HEIGHT_MM,
  default: DEFAULT_DIMENSION_TEXT_HEIGHT_MM,
});

export const PROJECTION_HATCH_MATERIALS = Object.freeze([
  Object.freeze({ id: 'none' as const, label: 'Off' }),
  Object.freeze({ id: 'steel' as SectionHatchMaterial, label: 'Steel (ISO 128 · 45°)' }),
  Object.freeze({ id: 'aluminum' as SectionHatchMaterial, label: 'Aluminum (Paired 45°)' }),
  Object.freeze({ id: 'plastic' as SectionHatchMaterial, label: 'Plastic (Cross 45°/-45°)' }),
  Object.freeze({ id: 'brass' as SectionHatchMaterial, label: 'Brass (Alt Solid/Dashed)' }),
] as const);

export type ProjectionHatchMaterialChoice = 'none' | SectionHatchMaterial;

export const PROJECTION_DETAIL_SCALES = Object.freeze([2, 3, 4] as const);

export interface ProjectionDetailViewConfig {
  readonly enabled: boolean;
  readonly id: string;
  readonly parentId: SheetViewId;
  readonly scale: number;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

export const DEFAULT_PROJECTION_DETAIL_VIEW: ProjectionDetailViewConfig = Object.freeze({
  enabled: false,
  id: 'A',
  parentId: 'front',
  scale: 2,
  cx: 0,
  cy: 0,
  radius: 12,
});

export interface ProjectionBomConfig {
  readonly enabled: boolean;
  readonly showBalloons: boolean;
  readonly mode: AssemblyBomMode;
}

export const DEFAULT_PROJECTION_BOM_CONFIG: ProjectionBomConfig = Object.freeze({
  enabled: false,
  showBalloons: true,
  mode: 'per-parent',
});

export interface ProjectionSheetExportConfig {
  readonly sheetSize: SheetSizeName;
  readonly orientation: SheetOrientation;
  readonly dxfMode: DxfDrawingMode;
  readonly dxfUnits: DxfUnits;
  readonly autoCenterlines: boolean;
  readonly fills: boolean;
  readonly dimensionTextHeightMm: number;
  readonly breakView: ProjectionBreakViewConfig;
  readonly detailView: ProjectionDetailViewConfig;
  readonly sectionHatchMaterial: ProjectionHatchMaterialChoice;
  readonly bom: ProjectionBomConfig;
  readonly includeSemanticPmi?: boolean;
  /** Non-destructive canvas tab toggle between interactive Standard Sheet and ISO 128 Production Sheet preview (#969). */
  readonly previewTab?: 'standard' | 'production';
}

export const DEFAULT_PROJECTION_EXPORT_CONFIG: ProjectionSheetExportConfig = Object.freeze({
  sheetSize: 'A4',
  orientation: 'landscape',
  dxfMode: 'sheet',
  dxfUnits: 'mm',
  autoCenterlines: true,
  fills: false,
  dimensionTextHeightMm: DEFAULT_DIMENSION_TEXT_HEIGHT_MM,
  breakView: DEFAULT_PROJECTION_BREAK_VIEW,
  detailView: DEFAULT_PROJECTION_DETAIL_VIEW,
  sectionHatchMaterial: 'none',
  bom: DEFAULT_PROJECTION_BOM_CONFIG,
  includeSemanticPmi: false,
  previewTab: 'production',
});

/** True when any Production Sheet feature (Detail View, ISO 128 Hatch, BOM/Balloons, or Semantic PMI) is active. */
export function hasActiveProductionSheetFeatures(config: ProjectionSheetExportConfig | undefined): boolean {
  if (!config) return false;
  return Boolean(
    config.detailView?.enabled
    || (config.sectionHatchMaterial && config.sectionHatchMaterial !== 'none')
    || config.bom?.enabled
    || config.includeSemanticPmi,
  );
}

/**
 * Static SVG previews (Break View / Production Sheet) may only replace the interactive drawing
 * canvas while in idle `select` mode; any dimension/annotation placement tool (`linear`, `radius`,
 * `diameter`, `angle`, `note`, etc.) or active interactive session must keep the live `<svg>` mounted (#734).
 */
export function shouldShowStaticDrawingPreview(
  tool: string,
  hasActiveInteraction = false,
): boolean {
  return tool === 'select' && !hasActiveInteraction;
}

/**
 * Extracts ISO 10303-242 Semantic PMI / GD&T annotations (Datums + Feature Control Frames)
 * from the active `StudioDoc` (or STEP AP242 semantic PMI report) via `drawingPmiFromStepSemanticReport`.
 */
export function buildSemanticPmiAnnotations(
  views: DrawingViews | null | undefined,
  doc?: StudioDoc,
  explicitReport?: StepSemanticPmiLike,
): readonly DrawingPmiAnnotation[] {
  if (explicitReport) {
    return drawingPmiFromStepSemanticReport(explicitReport);
  }
  const front = views?.front;
  const widthMm = front?.min && front?.max ? Math.max(1, front.max[0] - front.min[0]) : 64;
  const heightMm = front?.min && front?.max ? Math.max(1, front.max[1] - front.min[1]) : 32;
  const hasHole = Boolean(doc?.nodes.some(n => n.kind === 'hole'));
  const synthesized: StepSemanticPmiLike = {
    datums: [
      { label: 'A', targetFaceNames: ['bottom'] },
      { label: 'B', targetFaceNames: ['front'] },
    ],
    tolerances: [
      { kind: 'flatness', name: 'Datum A Flatness', toleranceMM: 0.05, targetFaceNames: ['bottom'] },
      {
        kind: 'perpendicularity',
        name: 'Wall Perpendicularity',
        toleranceMM: 0.08,
        datumRefs: ['A'],
        targetFaceNames: ['front'],
      },
      ...(hasHole
        ? [{
            kind: 'position' as const,
            name: 'Mounting Bore Position',
            toleranceMM: 0.12,
            diameterZone: true,
            materialCondition: 'MMC' as const,
            datumRefs: ['A', 'B'],
            targetFaceNames: ['hole'],
          }]
        : []),
    ],
    dimensions: [
      { kind: 'linear', name: 'Overall Width', nominalMM: Number(widthMm.toFixed(2)), plusToleranceMM: 0.1, minusToleranceMM: 0.1, targetFaceNames: ['front'] },
      { kind: 'linear', name: 'Overall Height', nominalMM: Number(heightMm.toFixed(2)), plusToleranceMM: 0.1, minusToleranceMM: 0.1, targetFaceNames: ['front'] },
    ],
  };
  return drawingPmiFromStepSemanticReport(synthesized);
}

function countClippedDetailEdges(
  proj: NonNullable<DrawingViews['front']>,
  cx: number,
  cy: number,
  radius: number,
): { readonly total: number; readonly visible: number } {
  if (!(radius > 0.5)) return { total: 0, visible: 0 };
  try {
    const clipped = clipProjectionToRegion(proj, { shape: 'circle', center: [cx, cy], radius });
    const visible = clipped.edges.filter(e => e.pieces.some(p => p.visible)).length;
    return { total: clipped.edges.length, visible };
  } catch {
    return { total: 0, visible: 0 };
  }
}

/** Suggests a guaranteed non-empty circular Detail A crop around an interior hole/feature or upper-right corner of the parent view (#969). */
export function suggestDetailViewRegion(
  views: DrawingViews | null | undefined,
  parentId: SheetViewId = 'front',
): { readonly cx: number; readonly cy: number; readonly radius: number } {
  const proj = views?.[parentId] ?? views?.front;
  if (!proj?.min || !proj?.max) return { cx: 0, cy: 0, radius: 10 };
  const [minX, minY] = proj.min;
  const [maxX, maxY] = proj.max;
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) {
    return { cx: 0, cy: 0, radius: 10 };
  }
  const w = Math.max(1e-3, maxX - minX);
  const h = Math.max(1e-3, maxY - minY);
  const roundHalf = (v: number) => Math.round(v * 2) / 2;
  const minSpan = Math.min(w, h);
  const maxSpan = Math.max(w, h);
  const baseRadius = Math.max(4, roundHalf(Math.max(minSpan * 0.65, Math.min(minSpan * 0.35 + 2, maxSpan * 0.18))));

  const candidates: Array<{ cx: number; cy: number; radius: number }> = [];

  // 1. Prefer interior feature / hole edges (projected circles or interior wall lines away from outer box borders).
  const epsX = w * 0.04;
  const epsY = h * 0.04;
  const interiorXs: number[] = [];
  const interiorYs: number[] = [];
  for (const edge of proj.edges) {
    for (const piece of edge.pieces) {
      const c = piece.curve as {
        readonly a?: readonly [number, number];
        readonly b?: readonly [number, number];
        readonly center?: readonly [number, number];
        readonly points?: readonly (readonly [number, number])[];
      };
      const pts: Array<readonly [number, number]> = [];
      if (c.center) pts.push(c.center);
      if (c.a) pts.push(c.a);
      if (c.b) pts.push(c.b);
      if (c.points?.length) pts.push(c.points[0]!, c.points[c.points.length - 1]!);
      for (const [px, py] of pts) {
        const inX = px > minX + epsX && px < maxX - epsX;
        const inY = py > minY + epsY && py < maxY - epsY;
        if (inX || inY) {
          interiorXs.push(inX ? px : (minX + maxX) / 2);
          interiorYs.push(inY ? py : (minY + maxY) / 2);
        }
      }
    }
  }
  if (interiorXs.length > 0) {
    const avgX = interiorXs.reduce((acc, v) => acc + v, 0) / interiorXs.length;
    const avgY = interiorYs.reduce((acc, v) => acc + v, 0) / interiorYs.length;
    candidates.push({
      cx: roundHalf(avgX),
      cy: roundHalf(avgY),
      radius: Math.max(baseRadius, roundHalf(minSpan * 0.7)),
    });
  }

  // 2. Upper-right boundary corner (guaranteed to intersect top & right visible walls + any corner fillet/chamfer).
  const cornerInset = Math.min(baseRadius * 0.45, minSpan * 0.35);
  candidates.push({
    cx: roundHalf(maxX - cornerInset),
    cy: roundHalf(maxY - cornerInset),
    radius: baseRadius,
  });

  // 3. View center with progressively wider radii so thin/wide plates always capture real geometry.
  const midX = roundHalf((minX + maxX) / 2);
  const midY = roundHalf((minY + maxY) / 2);
  candidates.push(
    { cx: midX, cy: midY, radius: Math.max(baseRadius, roundHalf(minSpan * 0.75)) },
    { cx: midX, cy: midY, radius: Math.max(baseRadius, roundHalf(maxSpan * 0.32)) },
    { cx: midX, cy: midY, radius: Math.max(baseRadius, roundHalf(maxSpan * 0.55)) },
  );

  let bestFallback: { cx: number; cy: number; radius: number } | null = null;
  for (const cand of candidates) {
    const counts = countClippedDetailEdges(proj, cand.cx, cand.cy, cand.radius);
    if (counts.visible >= 1 && counts.total >= 2) return cand;
    if (counts.visible >= 1 && !bestFallback) bestFallback = cand;
    if (counts.total >= 1 && !bestFallback) bestFallback = cand;
  }
  return bestFallback ?? candidates[candidates.length - 1]!;
}

const HATCH_PATTERN_SEQUENCE: readonly { readonly angleDeg: number; readonly spacingMm: number }[] = Object.freeze([
  { angleDeg: 45, spacingMm: 2.6 },
  { angleDeg: -45, spacingMm: 2.8 },
  { angleDeg: 30, spacingMm: 3.1 },
  { angleDeg: -30, spacingMm: 3.0 },
  { angleDeg: 60, spacingMm: 2.5 },
  { angleDeg: -60, spacingMm: 2.9 },
]);

function extractEdgeOwnerKey(edgeName: string | undefined): string {
  if (!edgeName) return 'base';
  const dot = edgeName.indexOf('.');
  const head = dot >= 0 ? edgeName.slice(0, dot) : edgeName;
  const slash = head.lastIndexOf('/');
  if (slash >= 0) return head.slice(0, slash);
  const pipe = edgeName.indexOf('|');
  const first = pipe >= 0 ? edgeName.slice(0, pipe) : edgeName;
  const fDot = first.indexOf('.');
  return fDot > 0 ? first.slice(0, fDot) : 'base';
}

function sampleEdgePoints2D(edge: DrawingViews['front']['edges'][number]): [number, number][] {
  const pts: [number, number][] = [];
  if (!Array.isArray(edge.pieces)) return pts;
  for (const piece of edge.pieces) {
    const c = piece.curve;
    if (!c) continue;
    if (c.kind === 'line') {
      pts.push([c.a[0], c.a[1]], [c.b[0], c.b[1]]);
    } else if (c.kind === 'arc') {
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const t = c.t0 + ((c.t1 - c.t0) * i) / steps;
        pts.push([
          c.center[0] + c.u[0] * Math.cos(t) + c.v[0] * Math.sin(t),
          c.center[1] + c.u[1] * Math.cos(t) + c.v[1] * Math.sin(t),
        ]);
      }
    } else if (c.kind === 'polyline' && Array.isArray(c.points)) {
      for (const p of c.points) pts.push([p[0], p[1]]);
    }
  }
  return pts;
}

function convexHull2D(rawPoints: readonly [number, number][]): [number, number][] {
  if (rawPoints.length < 3) return [];
  const pts = [...rawPoints].sort((a, b) => a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function pointInRing2D(pt: readonly [number, number], ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const hit = ((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function ringAbsArea(ring: readonly (readonly [number, number])[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(area) * 0.5;
}

/**
 * Builds ISO 128 section hatch overlays clipped tightly to each distinct body/instance silhouette
 * (never one giant bounding box spanning empty air between `Base` and `Block`!) and alternating
 * hatch angles per part (#1768).
 */
export function buildProjectionSectionHatches(
  views: DrawingViews,
  material: ProjectionHatchMaterialChoice | undefined,
): readonly DrawingSectionHatch[] {
  if (!material || material === 'none') return [];
  const viewId = views.front ? 'front' : views.top ? 'top' : views.right ? 'right' : null;
  const proj = viewId ? views[viewId] : undefined;
  if (!viewId || !proj?.min || !proj?.max) return [];
  const [minX, minY] = proj.min;
  const [maxX, maxY] = proj.max;
  if (!(maxX > minX) || !(maxY > minY)) return [];

  const pointsByOwner = new Map<string, [number, number][]>();
  if (Array.isArray(proj.edges)) {
    for (const edge of proj.edges) {
      const owner = extractEdgeOwnerKey(edge.name);
      const pts = sampleEdgePoints2D(edge);
      if (!pts.length) continue;
      const bucket = pointsByOwner.get(owner);
      if (bucket) bucket.push(...pts);
      else pointsByOwner.set(owner, pts);
    }
  }

  const preset = ISO_128_HATCH_PRESETS[material] ?? ISO_128_HATCH_PRESETS.steel;
  const hatches: DrawingSectionHatch[] = [];
  let idx = 0;
  for (const [, pts] of pointsByOwner) {
    const hull = convexHull2D(pts);
    if (hull.length < 3 || ringAbsArea(hull) < 1e-2) continue;
    const alt = pointsByOwner.size > 1
      ? HATCH_PATTERN_SEQUENCE[idx % HATCH_PATTERN_SEQUENCE.length]!
      : { angleDeg: preset.angleDeg, spacingMm: preset.spacingMm };
    hatches.push({
      viewId,
      loops: [hull],
      material,
      angleDeg: alt.angleDeg,
      spacingMm: alt.spacingMm,
    });
    idx++;
  }
  return hatches;
}

/** Builds deterministic `DrawingDetailView[]` when the Production Detail A view is enabled, auto-recovering empty crops (#969). */
export function buildProjectionDetails(
  views: DrawingViews,
  detail: ProjectionDetailViewConfig | undefined,
): readonly DrawingDetailView[] {
  if (!detail?.enabled) return [];
  const parentId = views[detail.parentId] ? detail.parentId : 'front';
  const parentProj = views[parentId] ?? views.front;
  const suggested = suggestDetailViewRegion(views, parentId);
  let cx = detail.cx;
  let cy = detail.cy;
  let radius = detail.radius > 0.5 ? detail.radius : suggested.radius;
  if (parentProj && countClippedDetailEdges(parentProj, cx, cy, radius).total === 0) {
    cx = suggested.cx;
    cy = suggested.cy;
    radius = suggested.radius;
  }
  const scale = detail.scale > 1 ? detail.scale : 2;
  return [
    {
      id: detail.id || 'A',
      parentId,
      region: { shape: 'circle', center: [cx, cy], radius },
      scale,
      label: `DETAIL ${detail.id || 'A'} · ${scale}:1`,
    },
  ];
}

function truncateBomDescription(raw: string, maxLen = 34): string {
  const s = raw.trim();
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function shortenPartNumber(raw: string): string {
  const s = raw.trim();
  const stripped = s.replace(/^PART-STUDIO-\d+---/i, '');
  if (stripped && stripped !== s) return stripped.length > 16 ? `${stripped.slice(0, 15).trimEnd()}…` : stripped;
  return s.length > 18 ? `${s.slice(0, 17).trimEnd()}…` : s;
}

function visibleEdgeAnchorForOwner(
  proj: DrawingViews['front'],
  row: DrawingBomRow,
  ownerFallbackIndex: number,
  totalRows: number,
): readonly [number, number] | null {
  if (!Array.isArray(proj.edges) || proj.edges.length === 0) return null;
  const descLower = (row.description ?? row.name ?? '').toLowerCase();
  const partLower = (row.partNumber ?? '').toLowerCase().replace(/^part-studio-\d+---/i, '');
  const matchTokens = [descLower, partLower]
    .flatMap(str => str.split(/[^a-z0-9]+/i))
    .filter(tok => tok.length >= 2 && tok !== 'part' && tok !== 'studio');

  let bestAny: { mid: [number, number]; len: number } | null = null;
  let bestMatched: { mid: [number, number]; len: number } | null = null;
  const ownerCandidates: Array<{ owner: string; mid: [number, number]; len: number }> = [];

  for (const edge of proj.edges) {
    if (!Array.isArray(edge.pieces)) continue;
    const owner = extractEdgeOwnerKey(edge.name);
    const ownerLower = owner.toLowerCase();
    const edgeLower = (edge.name ?? '').toLowerCase();
    const isRowMatch = matchTokens.some(tok => ownerLower.includes(tok) || edgeLower.includes(tok));
    for (const piece of edge.pieces) {
      if (!piece.visible) continue;
      const c = piece.curve;
      if (!c) continue;
      let mid: [number, number] | null = null;
      let len = 0;
      if (c.kind === 'line') {
        len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
        mid = [(c.a[0] + c.b[0]) * 0.5, (c.a[1] + c.b[1]) * 0.5];
      } else if (c.kind === 'arc') {
        const r = (Math.hypot(c.u[0], c.u[1]) + Math.hypot(c.v[0], c.v[1])) * 0.5;
        len = r * Math.abs(c.t1 - c.t0);
        const tm = (c.t0 + c.t1) * 0.5;
        mid = [
          c.center[0] + c.u[0] * Math.cos(tm) + c.v[0] * Math.sin(tm),
          c.center[1] + c.u[1] * Math.cos(tm) + c.v[1] * Math.sin(tm),
        ];
      }
      if (!mid || len < 1e-4) continue;
      if (!bestAny || len > bestAny.len) bestAny = { mid, len };
      if (isRowMatch && (!bestMatched || len > bestMatched.len)) bestMatched = { mid, len };
      ownerCandidates.push({ owner, mid, len });
    }
  }
  if (bestMatched) return bestMatched.mid;
  // Distribute fallback anchors across distinct edge owners so balloon leaders land on solid geometry, never empty air (#1768).
  const distinctOwners = new Map<string, { mid: [number, number]; len: number }>();
  for (const cand of ownerCandidates) {
    const prev = distinctOwners.get(cand.owner);
    if (!prev || cand.len > prev.len) distinctOwners.set(cand.owner, { mid: cand.mid, len: cand.len });
  }
  const ownerList = [...distinctOwners.values()];
  if (ownerList.length >= totalRows && ownerList[ownerFallbackIndex]) {
    return ownerList[ownerFallbackIndex]!.mid;
  }
  if (ownerList.length > 0) {
    return ownerList[ownerFallbackIndex % ownerList.length]!.mid;
  }
  return bestAny?.mid ?? null;
}

/** Builds ISO/ANSI Parts List (`DrawingBomRow[]`) & automatic circular `DrawingBalloon[]` callouts (`#30863` per-parent mode supported). */
export function buildProjectionBomAndBalloons(
  views: DrawingViews,
  doc: StudioDoc | undefined,
  bodies: readonly BodyResult[] | undefined,
  bomConfig: ProjectionBomConfig | undefined,
  fallbackTitle: string,
  balloonOffsets?: Readonly<Record<string, readonly [number, number]>>,
): { readonly bom: readonly DrawingBomRow[]; readonly balloons: readonly DrawingBalloon[] } {
  if (!bomConfig?.enabled) return { bom: [], balloons: [] };

  let bom: readonly DrawingBomRow[] = [];
  const hasFrameMembers = Boolean(bodies?.some(b => Boolean(b.cutPiece)));
  if (doc && hasFrameMembers && bodies && bomConfig.mode === 'flat') {
    const cutList = partCutList(doc, bodies as BodyResult[], doc.drawing?.titleBlock?.material?.trim() || 'Aluminium 6061');
    if (cutList && cutList.rows.length > 0) {
      bom = cutList.rows.map((r, idx) => {
        const endA = r.ends[0].mitre !== null ? `${Math.round(r.ends[0].mitre)}°` : '0°';
        const endB = r.ends[1].mitre !== null ? `${Math.round(r.ends[1].mitre)}°` : '0°';
        const lenMm = Math.round(r.longPoint * 10) / 10;
        const desc = truncateBomDescription(`${r.section} L=${lenMm} (${endA}/${endB})`, 34);
        return {
          item: String(idx + 1),
          itemNumber: String(idx + 1),
          partNumber: `FRM-${String(idx + 1).padStart(2, '0')}`,
          description: desc,
          name: desc,
          material: r.material ?? cutList.material,
          quantity: r.quantity,
          perParentQuantity: r.quantity,
          massGrams: Math.round(r.mass * 10) / 10,
        };
      });
    }
  }
  if (bom.length === 0 && doc) {
    const evalAsm = evaluateStudioSdkAssemblyFast(doc, bodies ?? [], {
      assemblyName: fallbackTitle,
      bomMode: bomConfig.mode,
    });
    if (evalAsm && evalAsm.bom.rows.length > 0) {
      const effectiveMat = resolveDrawingEffectiveMaterialLabel(doc, bodies, loadStudioLocale());
      // Truncate overly long descriptions/part numbers so BOM columns never collide (#1684, #1768).
      bom = drawingBomRowsFromAssemblyReport(evalAsm.bom).map(row => ({
        ...row,
        partNumber: shortenPartNumber(row.partNumber),
        description: truncateBomDescription(row.description ?? row.name ?? '', 26),
        name: truncateBomDescription(row.name ?? row.description ?? '', 26),
        material: row.material && row.material.trim() && row.material.trim() !== '—'
          ? translateNodeChoiceLabel(loadStudioLocale(), row.material)
          : (doc?.drawing?.titleBlock?.material?.trim() || effectiveMat || translateNodeChoiceLabel(loadStudioLocale(), 'Aluminium 6061')),
      }));
    }
  }
  if (bom.length === 0) {
    const count = Math.max(1, bodies?.length ?? 1);
    const totalMass = totalDrawingMassGrams(bodies, doc);
    const locale = loadStudioLocale();
    const effectiveMat = resolveDrawingEffectiveMaterialLabel(doc, bodies, locale);
    const bomRowMaterial = doc?.drawing?.titleBlock?.material?.trim() || effectiveMat || translateNodeChoiceLabel(locale, 'Aluminium 6061');
    bom = Array.from({ length: count }, (_, i) => ({
      item: String(i + 1),
      itemNumber: String(i + 1),
      partNumber: `PART-${String(i + 1).padStart(2, '0')}`,
      description: count > 1 ? `${fallbackTitle} #${i + 1}` : fallbackTitle,
      name: count > 1 ? `${fallbackTitle} #${i + 1}` : fallbackTitle,
      material: bomRowMaterial,
      quantity: 1,
      perParentQuantity: 1,
      ...(totalMass !== undefined ? { massGrams: Math.round((totalMass / count) * 10) / 10 } : {}),
    }));
  }

  if (!bomConfig.showBalloons) return { bom, balloons: [] };
  const proj = views.front ?? views.top ?? views.right;
  if (!proj?.min || !proj?.max) return { bom, balloons: [] };
  const [minX, minY] = proj.min;
  const [maxX, maxY] = proj.max;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const balloons: DrawingBalloon[] = bom.slice(0, 8).map((row, idx) => {
    const itemKey = String(row.item ?? row.itemNumber ?? idx + 1);
    const snapped = visibleEdgeAnchorForOwner(proj, row, idx, Math.min(bom.length, 8));
    const t = bom.length <= 1 ? 0.5 : (idx + 0.5) / Math.min(bom.length, 8);
    const anchor: readonly [number, number] = snapped ?? [
      minX + spanX * (0.2 + 0.6 * t),
      minY + spanY * (idx % 2 === 0 ? 0.82 : 0.64),
    ];
    const customOffset = balloonOffsets?.[itemKey];
    return {
      item: itemKey,
      viewId: 'front',
      anchor,
      terminator: 'dot',
      ...(customOffset ? { offsetMm: customOffset } : {}),
    };
  });
  return { bom, balloons };
}

/** Clamp user-entered dimension text height cleanly to ISO/ASME bounds `[1, 50]` mm. */
export function clampDimensionTextHeightMm(value: number): number {
  return resolveDimensionTextHeightMm(value);
}

/**
 * Scales dimension `<text font-size="...">` inside `data-dim="..."` `<g>` groups in live sheet SVG
 * markup so changing `Dim text (mm)` updates the live Drawing Viewport immediately 1:1 with PDF/DXF.
 */
export function applyDimensionTextHeightToSheetMarkup(markup: string, heightMm: number): string {
  const clamped = clampDimensionTextHeightMm(heightMm);
  if (Math.abs(clamped - DEFAULT_DIMENSION_TEXT_HEIGHT_MM) < 1e-4 || !markup) return markup;
  return markup.replace(
    /(<g\b[^>]*\bdata-dim="[^"]*"[^>]*>)([\s\S]*?)(<\/g>)/g,
    (_full, open: string, inner: string, close: string) =>
      `${open}${inner.replace(/font-size="([0-9.]+)"/g, `font-size="${clamped}"`)}${close}`,
  );
}

/** Validates that an enabled Break View config has strictly ordered `[start, end]` and `0 <= gap < end - start`. */
export function validateBreakViewConfig(bv: ProjectionBreakViewConfig | undefined): string | null {
  if (!bv?.enabled) return null;
  if (!Number.isFinite(bv.start) || !Number.isFinite(bv.end)) return 'Start and End must be finite numbers.';
  if (!(bv.end > bv.start)) return 'End must be greater than Start.';
  if (!Number.isFinite(bv.gap) || bv.gap < 0) return 'Gap must be 0 or greater.';
  if (!(bv.gap < bv.end - bv.start)) return 'Gap must be smaller than the removed span (End − Start).';
  return null;
}

/** Computes a clean middle-third `[start, end, gap]` range from the target projected view's extents. */
export function suggestBreakViewRange(
  views: DrawingViews | null | undefined,
  viewId: SheetViewId,
  orientation: BreakOrientation,
): { readonly start: number; readonly end: number; readonly gap: number } {
  const proj = views?.[viewId] ?? views?.front;
  if (!proj?.min || !proj?.max) return { start: -10, end: 10, gap: 4 };
  const axis = orientation === 'vertical' ? 0 : 1;
  const lo = proj.min[axis];
  const hi = proj.max[axis];
  const span = hi - lo;
  if (!Number.isFinite(span) || span <= 1e-3) return { start: -10, end: 10, gap: 4 };
  const roundHalf = (v: number) => Math.round(v * 2) / 2;
  const start = roundHalf(lo + span * 0.34);
  const end = roundHalf(lo + span * 0.66);
  const safeEnd = end > start + 1 ? end : roundHalf(start + Math.max(2, span * 0.3));
  const rawGap = roundHalf(Math.max(1, (safeEnd - start) * 0.25));
  const gap = Math.min(rawGap, Math.max(0.5, roundHalf((safeEnd - start) * 0.6)));
  return { start, end: safeEnd, gap };
}

const ORDERED_VIEW_KEYS: readonly SheetViewId[] = Object.freeze([
  'front',
  'top',
  'right',
  'iso',
  'dimetric',
  'trimetric',
]);

/**
 * Sums valid body masses (grams) for title-block display and PDF/DXF metadata (#1464).
 * When `doc` is provided, computes mass from each body's effective assigned material density
 * (including custom density and physical mass overrides) rather than stale default Aluminum mass.
 */
export function totalDrawingMassGrams(
  bodies: readonly BodyResult[] | null | undefined,
  doc?: StudioDoc | null,
  defaultDensity = 2.7,
): number | undefined {
  if (!bodies?.length) return undefined;
  let total = 0;
  let hasAny = false;
  for (const body of bodies) {
    if (doc) {
      if (lookOf(doc, body).hidden) continue;
      if (body.topology?.kind === 'sheet') continue;
      const overrideMassKg = doc.bodies?.[body.key]?.physicalOverride?.massKg;
      if (typeof overrideMassKg === 'number' && Number.isFinite(overrideMassKg) && overrideMassKg > 0) {
        total += overrideMassKg * 1000;
        hasAny = true;
        continue;
      }
      if (typeof body.volume === 'number' && Number.isFinite(body.volume) && body.volume > 0) {
        const density = effectiveBodyDensity(doc, body, defaultDensity);
        if (density !== null && Number.isFinite(density) && density > 0) {
          total += (body.volume / 1000) * density;
          hasAny = true;
          continue;
        }
      }
    }
    if (typeof body.mass === 'number' && Number.isFinite(body.mass) && body.mass > 0) {
      total += body.mass;
      hasAny = true;
    }
  }
  return hasAny ? Math.round(total * 10) / 10 : undefined;
}

/**
 * Resolves the title-block mass (grams) for the active drawing scope (#1783).
 * In `'assembly'` scope, sums all non-plate BOM lines (full assembly mass) when BOM data is available,
 * falling back to `totalDrawingMassGrams(bodies, doc)` for single-part drawings.
 */
export function resolveDrawingScopeMassGrams(
  scope: { readonly kind: string } | null | undefined,
  bodies: readonly BodyResult[] | null | undefined,
  doc?: StudioDoc | null,
  bom?: { readonly lines: readonly { readonly mass?: number; readonly plate?: unknown }[] } | null,
): number | undefined {
  if (scope?.kind === 'assembly' && bom?.lines?.length) {
    let total = 0;
    let hasAny = false;
    for (const line of bom.lines) {
      if (line.plate) continue;
      if (typeof line.mass === 'number' && Number.isFinite(line.mass) && line.mass > 0) {
        total += line.mass;
        hasAny = true;
      }
    }
    if (hasAny) return Math.round(total * 10) / 10;
  }
  return totalDrawingMassGrams(bodies, doc);
}

/**
 * Resolves the effective human-readable material label for the drawing's target solid body(ies) (#1464, #2018).
 * When no per-body material override is saved (`mat.unresolved !== undefined`), falls back to the
 * active Studio session material (`fallbackMaterialId`) or `mat.material.label` (`Aluminium 6061`)
 * so ISO 128 and standard title blocks match the part's displayed mass density (`62.4 g` -> `알루미늄 6061`).
 */
export function resolveDrawingEffectiveMaterialLabel(
  doc: StudioDoc | null | undefined,
  bodies: readonly BodyResult[] | null | undefined,
  locale: StudioLocale = 'en',
  fallbackMaterialId?: string,
): string | undefined {
  if (!doc || !bodies?.length) return undefined;
  const labels = new Set<string>();
  for (const body of bodies) {
    if (lookOf(doc, body).hidden || body.topology?.kind === 'sheet') continue;
    const customDensity = readCustomBodyDensity(doc, body);
    const mat = bodyMaterialOf(doc, body);
    const fallbackMat = !mat.invalid && mat.unresolved === undefined
      ? null
      : (fallbackMaterialId
          ? bodyMaterialOf({ ...doc, bodies: { [body.key]: { material: fallbackMaterialId } } }, body)
          : null);
    const resolvedRawLabel = !mat.invalid && mat.unresolved === undefined
      ? mat.material.label
      : (fallbackMat && !fallbackMat.invalid && fallbackMat.unresolved === undefined
          ? fallbackMat.material.label
          : (!mat.invalid ? mat.material?.label : undefined));
    const baseLabel = resolvedRawLabel
      ? translateNodeChoiceLabel(locale, resolvedRawLabel)
      : undefined;
    if (customDensity !== undefined) {
      const customText = `${baseLabel ?? studioT(locale, 'inspector.material.customLabel')} (${customDensity} g/cm³)`;
      labels.add(customText);
    } else if (baseLabel) {
      labels.add(baseLabel);
    }
  }
  if (labels.size === 0) return undefined;
  if (labels.size === 1) return [...labels][0];
  return studioT(locale, 'inspector.material.mixedMaterials');
}

/** Formats grams cleanly for title-block UI and metadata cells. */
export function formatMassGrams(massGrams: number | undefined): string | undefined {
  if (massGrams === undefined || !Number.isFinite(massGrams) || massGrams <= 0) return undefined;
  if (massGrams >= 1000) return `${(massGrams / 1000).toFixed(2)} kg`;
  return `${massGrams.toFixed(1)} g`;
}

/** Canonical ISO 128 view ID for a projected Section cut (e.g. `SECTION A-A`). */
export function projectionSectionViewId(sectionId: string): string {
  const clean = sectionId.trim().toUpperCase() || 'A';
  return `SECTION ${clean}-${clean}`;
}

const SECTION_CALLOUT_PARENT_VIEWS: Readonly<Record<'front' | 'top' | 'right', readonly ('front' | 'top' | 'right')[]>> = Object.freeze({
  front: ['top', 'right'],
  top: ['front', 'right'],
  right: ['front', 'top'],
});

const DEFAULT_SECTION_CUT_PAD_MM = 6;
const MIN_SECTION_DIM_CLEARANCE_MM = 10;

export type ProjectionSectionInput = SheetSection | SectionCut;

function normalizeValidSectionInputs(
  cuts: readonly ProjectionSectionInput[] | undefined,
): readonly SheetSection[] {
  if (!cuts?.length) return [];
  const out: SheetSection[] = [];
  for (const cut of cuts) {
    if ('result' in cut) {
      if (cut.result.ok) {
        out.push({
          ...cut,
          projection: cut.result.projection,
          rings: cut.result.rings,
          ringBodies: cut.result.ringBodies,
          circleHatch: cut.result.circleHatch,
        });
      }
    } else if (cut.projection) {
      out.push(cut);
    }
  }
  return out;
}

/**
 * Converts Studio's active `DrawingViews` (plus any valid `SheetSection` / `SectionCut` views such as `SECTION A-A`)
 * into a `@barocss/cad-projection` `ProjectionDocument`, applying Break View when enabled (#1830).
 */
export function buildProjectionDocumentFromViews(
  views: DrawingViews,
  settings: DrawingSettings,
  breakView?: ProjectionBreakViewConfig,
  cuts?: readonly ProjectionSectionInput[],
): DrawingSheetInput['projection'] {
  const allowed = settings.views?.length
    ? new Set<string>(['front', 'top', ...settings.views])
    : new Set<string>(['front', 'top', 'right', 'iso']);
  const projectionViews: Array<{ id: string; projection: DrawingViews['front'] }> = [];
  for (const key of ORDERED_VIEW_KEYS) {
    if (!allowed.has(key)) continue;
    const proj = views[key];
    if (!proj) continue;
    projectionViews.push({ id: key, projection: proj });
  }
  if (!projectionViews.length && views.front) {
    projectionViews.push({ id: 'front', projection: views.front });
  }
  // Preserve active section views (e.g. SECTION A-A) when switching to ISO 128 production sheet (#1830).
  const validCuts = normalizeValidSectionInputs(cuts);
  for (const cut of validCuts) {
    const id = projectionSectionViewId(cut.id);
    if (projectionViews.some(v => v.id === id)) continue;
    if (projectionViews.length >= 6) {
      // Drop pictorial views first if needed to fit within computeSheetLayout's 6-view cap.
      const pictorialIdx = projectionViews.findIndex(v => v.id === 'trimetric' || v.id === 'dimetric' || v.id === 'iso');
      if (pictorialIdx >= 0) projectionViews.splice(pictorialIdx, 1);
      else break;
    }
    projectionViews.push({ id, projection: cut.projection });
  }
  const baseDoc: DrawingSheetInput['projection'] = {
    views: projectionViews,
    diagnostics: [],
  };
  if (breakView?.enabled && validateBreakViewConfig(breakView) === null) {
    const targetId = projectionViews.some(v => v.id === breakView.viewId)
      ? breakView.viewId
      : projectionViews[0]?.id;
    if (targetId) {
      return applyBreakViewToDocument(baseDoc, targetId, {
        orientation: breakView.orientation,
        start: breakView.start,
        end: breakView.end,
        gap: breakView.gap,
        style: breakView.style,
        showBreakLines: true,
      });
    }
  }
  return baseDoc;
}

/**
 * Builds ISO 128 section hatches and cutting-plane callouts (`A-A`) for active `SheetSection` / `SectionCut` views
 * so Section A-A geometry, hatching, and parent-view cut lines are preserved on ISO 128 sheets (#1830).
 */
export function buildProjectionSectionsForIso128(
  views: DrawingViews,
  settings: DrawingSettings,
  cuts: readonly ProjectionSectionInput[] | undefined,
  material: ProjectionHatchMaterialChoice | undefined,
  includedViewIds: ReadonlySet<string>,
): {
  readonly sectionHatches: readonly DrawingSectionHatch[];
  readonly sectionCallouts: readonly SectionViewCallout[];
} {
  const validCuts = normalizeValidSectionInputs(cuts);
  if (validCuts.length === 0) {
    return {
      sectionHatches: buildProjectionSectionHatches(views, material),
      sectionCallouts: [],
    };
  }

  const effectiveMaterial: SectionHatchMaterial = material && material !== 'none' ? material : 'steel';
  const preset = ISO_128_HATCH_PRESETS[effectiveMaterial] ?? ISO_128_HATCH_PRESETS.steel;
  const sectionHatches: DrawingSectionHatch[] = [];
  const sectionCallouts: SectionViewCallout[] = [];

  for (const cut of validCuts) {
    const secViewId = projectionSectionViewId(cut.id);
    if (!cut.hideHatch && cut.rings.length > 0 && includedViewIds.has(secViewId)) {
      const ringsByOwner = new Map<string, (readonly (readonly [number, number])[])[]>();
      const ringBodies = (cut as { readonly ringBodies?: readonly string[] }).ringBodies;
      cut.rings.forEach((ring, ri) => {
        if (ring.length < 3) return;
        const key = ringBodies?.[ri] || '__single__';
        const list = ringsByOwner.get(key);
        if (list) list.push(ring);
        else ringsByOwner.set(key, [ring]);
      });
      let bodyIdx = 0;
      for (const [, bodyRings] of ringsByOwner) {
        // Partition rings into outer contours and enclosed inner holes so cavities stay unhatched (#1768).
        const sorted = [...bodyRings].sort((a, b) => ringAbsArea(b) - ringAbsArea(a));
        const outers: (readonly (readonly [number, number])[])[] = [];
        const holes: (readonly (readonly [number, number])[])[] = [];
        for (const r of sorted) {
          const samplePt = r[0]!;
          const insideAnyOuter = outers.some(o => pointInRing2D(samplePt, o));
          if (insideAnyOuter) holes.push(r);
          else outers.push(r);
        }
        const alt = ringsByOwner.size > 1
          ? HATCH_PATTERN_SEQUENCE[bodyIdx % HATCH_PATTERN_SEQUENCE.length]!
          : { angleDeg: preset.angleDeg, spacingMm: preset.spacingMm };
        sectionHatches.push({
          viewId: secViewId,
          loops: outers,
          ...(holes.length ? { holes } : {}),
          material: effectiveMaterial,
          angleDeg: alt.angleDeg,
          spacingMm: alt.spacingMm,
        });
        bodyIdx++;
      }
    }
    if (cut.dir) continue;
    const candidates = SECTION_CALLOUT_PARENT_VIEWS[cut.view] ?? ['top', 'front'];
    const showing = candidates.find(id => includedViewIds.has(id) && views[id]);
    if (!showing) continue;
    const pr = views[showing];
    if (!pr?.min || !pr?.max) continue;
    const { k, sign, d } = sectionDepth(cut.view, settings.orientation);
    const plane = sign * cut.at;
    const across = Math.abs(pr.up[k]) > 0.5;
    const arrowDir: readonly [number, number] = [
      d[0] * pr.right[0] + d[1] * pr.right[1] + d[2] * pr.right[2],
      d[0] * pr.up[0] + d[1] * pr.up[1] + d[2] * pr.up[2],
    ];
    if (across) {
      const yCut = pr.up[k] * plane;
      sectionCallouts.push({
        kind: 'stepped-section',
        viewId: showing,
        label: cut.id,
        path: [
          [pr.min[0] - DEFAULT_SECTION_CUT_PAD_MM, yCut],
          [pr.max[0] + DEFAULT_SECTION_CUT_PAD_MM, yCut],
        ],
        arrowDirection: arrowDir,
      });
    } else {
      const xCut = pr.right[k] * plane;
      sectionCallouts.push({
        kind: 'stepped-section',
        viewId: showing,
        label: cut.id,
        path: [
          [xCut, pr.min[1] - DEFAULT_SECTION_CUT_PAD_MM],
          [xCut, pr.max[1] + DEFAULT_SECTION_CUT_PAD_MM],
        ],
        arrowDirection: arrowDir,
      });
    }
  }

  return { sectionHatches, sectionCallouts };
}

/**
 * Projects existing standard-sheet user/auto dimensions (`sheet.resolved`) onto the ISO 128 sheet
 * and offsets vertical auto-dimensions away from horizontal section cut lines (`A-A`) sharing the
 * same X margin so labels and cut-line arrows never overlap (#1830).
 */
export function buildProjectionDimensions(
  views: DrawingViews,
  resolvedDimensions: readonly Resolved[] | undefined,
  includedViewIds: ReadonlySet<string>,
  sectionCallouts: readonly SectionViewCallout[] = [],
): readonly ProjectionDrawingDimension[] {
  if (!resolvedDimensions?.length) return [];
  const out: ProjectionDrawingDimension[] = [];

  for (const r of resolvedDimensions) {
    if (!r.ok) continue;
    const rawViewId = r.dim.view;
    const viewId = rawViewId.startsWith('section:')
      ? projectionSectionViewId(rawViewId.slice('section:'.length))
      : rawViewId;
    if (!includedViewIds.has(viewId)) continue;

    if (r.kind === 'linear') {
      const axis = r.dim.orient;
      const [ax, ay] = r.a;
      const [bx, by] = r.b;
      const [px, py] = r.dim.place;
      let offset = 10;
      if (axis === 'horizontal') {
        const hiY = Math.max(ay, by);
        const loY = Math.min(ay, by);
        offset = py >= (loY + hiY) * 0.5
          ? Math.max(6, py - hiY)
          : -Math.max(6, loY - py);
      } else if (axis === 'vertical') {
        const hiX = Math.max(ax, bx);
        const loX = Math.min(ax, bx);
        offset = px >= (loX + hiX) * 0.5
          ? Math.max(6, px - hiX)
          : -Math.max(6, loX - px);

        // Avoid overlap with horizontal section cut line (e.g. A-A on Top view) sharing the same X margin (#1830).
        const proj = views[viewId as SheetViewId];
        if (proj?.min && proj?.max) {
          const minY = Math.min(ay, by);
          const maxY = Math.max(ay, by);
          for (const callout of sectionCallouts) {
            if (callout.kind !== 'stepped-section' || callout.viewId !== viewId || callout.path.length < 2) continue;
            const c0 = callout.path[0]!;
            const c1 = callout.path[callout.path.length - 1]!;
            const isHorizontalCut = Math.abs(c1[1] - c0[1]) < 1e-3;
            if (!isHorizontalCut) continue;
            const cutY = c0[1];
            if (cutY < minY - 4 || cutY > maxY + 4) continue;
            if (offset < 0) {
              const cutLeftPad = Math.max(0, proj.min[0] - Math.min(c0[0], c1[0]));
              const dimLeftX = loX + offset;
              const cutLeftX = proj.min[0] - cutLeftPad;
              if (Math.abs(dimLeftX - cutLeftX) < MIN_SECTION_DIM_CLEARANCE_MM) {
                const neededX = cutLeftX - MIN_SECTION_DIM_CLEARANCE_MM;
                offset = Math.min(offset, neededX - loX);
              }
            } else {
              const cutRightPad = Math.max(0, Math.max(c0[0], c1[0]) - proj.max[0]);
              const dimRightX = hiX + offset;
              const cutRightX = proj.max[0] + cutRightPad;
              if (Math.abs(dimRightX - cutRightX) < MIN_SECTION_DIM_CLEARANCE_MM) {
                const neededX = cutRightX + MIN_SECTION_DIM_CLEARANCE_MM;
                offset = Math.max(offset, neededX - hiX);
              }
            }
          }
        }
      } else {
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          const nx = -dy / len;
          const ny = dx / len;
          const raw = (px - ax) * nx + (py - ay) * ny;
          offset = Math.abs(raw) >= 4 ? raw : (raw >= 0 ? 8 : -8);
        }
      }
      out.push({
        kind: 'linear',
        viewId,
        p1: r.a,
        p2: r.b,
        axis,
        offset,
        label: r.text,
      });
    } else if (r.kind === 'diameter' || r.kind === 'radius') {
      const [px, py] = r.dim.place;
      const angleDeg = Math.atan2(py - r.center[1], px - r.center[0]) * (180 / Math.PI);
      out.push({
        kind: r.kind,
        viewId,
        center: r.center,
        radius: r.radius,
        angleDeg: Number.isFinite(angleDeg) ? angleDeg : 45,
        label: r.text,
      });
    }
  }
  return out;
}

export interface BreakViewPreviewResult {
  readonly svg: string;
  readonly collapsedMm: number;
  readonly error: string | null;
}

/** Renders the active Break View as crisp live vector SVG (`@barocss/cad-projection` `renderSvg`) matching PDF & DXF exports 1:1. */
export function renderProjectionBreakViewSvg(
  views: DrawingViews | null | undefined,
  settings: DrawingSettings,
  config: ProjectionSheetExportConfig,
): BreakViewPreviewResult | null {
  const bv = config.breakView;
  if (!bv.enabled || !views) return null;
  const validationError = validateBreakViewConfig(bv);
  if (validationError) {
    return { svg: '', collapsedMm: 0, error: validationError };
  }
  try {
    const fullDoc = buildProjectionDocumentFromViews(views, settings, bv);
    const targetView = fullDoc.views.find(v => v.id === bv.viewId) ?? fullDoc.views[0];
    if (!targetView) return { svg: '', collapsedMm: 0, error: 'No projected view available.' };
    const svg = renderSvg(
      { views: [targetView], diagnostics: [] },
      {
        hiddenLines: settings.hidden,
        semanticMetadata: true,
        viewLabels: true,
        width: 960,
        height: 600,
      },
    );
    const collapsedMm = Math.max(0, Math.round((bv.end - bv.start - bv.gap) * 10) / 10);
    return { svg, collapsedMm, error: null };
  } catch (err) {
    return {
      svg: '',
      collapsedMm: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Formats a calendar date in the user's local timezone as `YYYY-MM-DD`. */
export function formatLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Resolves the production sheet date in local time.
 * If a caller supplies a UTC-formatted today string (`toISOString().slice(0, 10)`) that differs
 * from local today by timezone offset, normalize it to local `YYYY-MM-DD`.
 */
export function resolveProductionSheetDate(
  inputDate: string | undefined,
  now: Date = new Date(),
): string {
  const localToday = formatLocalIsoDate(now);
  const trimmed = inputDate?.trim();
  if (!trimmed) return localToday;
  const utcToday = now.toISOString().slice(0, 10);
  if (trimmed === utcToday && localToday !== utcToday) return localToday;
  return trimmed;
}

/** Builds a rich `@barocss/cad-projection` `DrawingTitleBlock` synchronized with Studio's sheet metadata and BOM rows. */
export function buildProjectionTitleBlock(
  settings: DrawingSettings,
  opts: {
    readonly title: string;
    readonly date: string;
    readonly scaleLabel?: string;
    readonly massGrams?: number;
    readonly sheetLabel?: string;
    readonly material?: string;
    readonly bom?: readonly DrawingBomRow[];
  },
): DrawingTitleBlock {
  const tb = settings.titleBlock;
  const firstBom = opts.bom?.[0];
  const partNumber = tb?.number?.trim() || firstBom?.partNumber?.trim() || undefined;
  const material = tb?.material?.trim() || opts.material?.trim() || firstBom?.material?.trim() || undefined;
  const projectionAngle: DrawingProjectionAngle = settings.projection === 'first' ? 'first-angle' : 'third-angle';
  const massText = formatMassGrams(opts.massGrams);
  const revision = settings.revision?.trim() || '-';
  return Object.freeze({
    title: opts.title,
    ...(partNumber ? { partNumber } : {}),
    ...(material ? { material } : {}),
    ...(tb?.drawnBy ? { author: tb.drawnBy } : {}),
    ...(tb?.organization ? { organization: tb.organization } : {}),
    revision,
    date: resolveProductionSheetDate(opts.date),
    units: settings.units === 'inch' ? 'in' : 'mm',
    ...(opts.scaleLabel ? { scaleLabel: opts.scaleLabel } : {}),
    ...(massText ? { mass: massText } : {}),
    ...(opts.massGrams !== undefined ? { massGrams: opts.massGrams } : {}),
    ...(opts.sheetLabel ? { sheet: opts.sheetLabel } : {}),
    projectionAngle,
  });
}

export interface ProjectionExportContext {
  readonly views: DrawingViews;
  readonly settings: DrawingSettings;
  readonly config: ProjectionSheetExportConfig;
  readonly title: string;
  readonly date: string;
  readonly resolvedScale?: number;
  readonly scaleLabel?: string;
  readonly massGrams?: number;
  readonly material?: string;
  readonly sheetLabel?: string;
  readonly doc?: StudioDoc;
  readonly bodies?: readonly BodyResult[];
  /** Existing resolved user & auto dimensions from the standard sheet to preserve on ISO 128 sheets (#1830). */
  readonly resolvedDimensions?: readonly Resolved[];
  /** Active cut sections (e.g. Section A-A) from the standard sheet to preserve on ISO 128 sheets (#1830). */
  readonly cuts?: readonly ProjectionSectionInput[];
  /** User-dragged balloon badge offsets (sheet mm from anchor) keyed by item number (#1768). */
  readonly balloonOffsets?: Readonly<Record<string, readonly [number, number]>>;
}

/**
 * Resolves the effective drawing scale for production sheet SVG/PDF/DXF output so Auto scale
 * matches the active sheet layout instead of re-deriving a different bare-view scale.
 */
export function resolveProjectionSheetScale(
  ctx: Pick<ProjectionExportContext, 'settings' | 'resolvedScale' | 'scaleLabel'> & Partial<Pick<ProjectionExportContext, 'config' | 'cuts'>>,
): number | 'auto' {
  const explicit = ctx.settings.scale;
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) return explicit;
  // When extra columns/rows (Detail view column, Section views, BOM, or PMI table) shrink the ISO 128
  // drawing rect relative to the bare 4-view standard sheet, let computeSheetLayout auto-fit cleanly.
  if (
    (ctx.cuts?.length ?? 0) > 0
    || ctx.config?.detailView.enabled
    || ctx.config?.bom.enabled
    || ctx.config?.includeSemanticPmi
  ) {
    return 'auto';
  }
  const resolved = ctx.resolvedScale;
  if (typeof resolved === 'number' && Number.isFinite(resolved) && resolved > 0) return resolved;
  if (ctx.scaleLabel) {
    const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(ctx.scaleLabel);
    if (match) {
      const num = Number(match[1]);
      const den = Number(match[2]);
      const ratio = num / den;
      if (Number.isFinite(ratio) && ratio > 0) return ratio;
    }
  }
  return 'auto';
}

function buildProductionSheetExtras(
  ctx: ProjectionExportContext,
  projection: DrawingSheetInput['projection'],
) {
  const includedViewIds = new Set(projection.views.map(v => v.id));
  const details = buildProjectionDetails(ctx.views, ctx.config.detailView);
  const { sectionHatches, sectionCallouts } = buildProjectionSectionsForIso128(
    ctx.views,
    ctx.settings,
    ctx.cuts,
    ctx.config.sectionHatchMaterial,
    includedViewIds,
  );
  const dimensions = buildProjectionDimensions(
    ctx.views,
    ctx.resolvedDimensions,
    includedViewIds,
    sectionCallouts,
  );
  const { bom, balloons } = buildProjectionBomAndBalloons(
    ctx.views,
    ctx.doc,
    ctx.bodies,
    ctx.config.bom,
    ctx.title,
    ctx.balloonOffsets,
  );
  const pmi = ctx.config.includeSemanticPmi
    ? buildSemanticPmiAnnotations(ctx.views, ctx.doc)
    : [];
  return { details, sectionHatches, sectionCallouts, dimensions, bom, balloons, pmi };
}

function resolveEffectiveProjectionMassGrams(
  ctx: ProjectionExportContext,
  bom: readonly DrawingBomRow[],
): number | undefined {
  if (ctx.massGrams !== undefined && Number.isFinite(ctx.massGrams) && ctx.massGrams > 0) {
    return ctx.massGrams;
  }
  let bomTotal = 0;
  let hasBomMass = false;
  for (const row of bom) {
    if (typeof row.massGrams === 'number' && Number.isFinite(row.massGrams) && row.massGrams > 0) {
      bomTotal += row.massGrams;
      hasBomMass = true;
    }
  }
  return hasBomMass ? Math.round(bomTotal * 10) / 10 : undefined;
}

/** Renders a full ISO/ANSI drawing sheet SVG (`renderDrawingSheetSvg`) with 1:1 parity for Break View, Detail A, ISO 128 Hatch, Sections, Dimensions, BOM/Balloons, Semantic PMI & `dimensionTextHeightMm`. */
export function exportProjectionSheetSvg(ctx: ProjectionExportContext): string {
  const projection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView, ctx.cuts);
  const extras = buildProductionSheetExtras(ctx, projection);
  const effectiveScale = resolveProjectionSheetScale(ctx);
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: effectiveScale === 'auto' ? undefined : ctx.scaleLabel,
    massGrams: resolveEffectiveProjectionMassGrams(ctx, extras.bom),
    material: ctx.material,
    sheetLabel: ctx.sheetLabel,
    bom: extras.bom,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return renderDrawingSheetSvg(
    {
      projection,
      titleBlock,
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
      ...(extras.pmi.length ? { pmi: extras.pmi } : {}),
    },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: effectiveScale,
      projectionAngle,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      fills: ctx.config.fills,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(extras.details.length ? { details: extras.details } : {}),
      ...(extras.sectionHatches.length ? { sectionHatches: extras.sectionHatches } : {}),
      ...(extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
      ...(extras.bom.length ? { bom: extras.bom } : {}),
      ...(extras.balloons.length ? { balloons: extras.balloons } : {}),
      ...(extras.pmi.length ? { pmi: extras.pmi } : {}),
      titleBlock,
    },
  );
}

/** Exports an ISO/ANSI pure-TS Vector PDF 1.4 engineering sheet via `@barocss/cad-projection/pdf` (1:1 parity with live SVG & DXF). */
export function exportProjectionVectorPdf(ctx: ProjectionExportContext): PdfRenderResult {
  const projection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView, ctx.cuts);
  const extras = buildProductionSheetExtras(ctx, projection);
  const effectiveScale = resolveProjectionSheetScale(ctx);
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: effectiveScale === 'auto' ? undefined : ctx.scaleLabel,
    massGrams: resolveEffectiveProjectionMassGrams(ctx, extras.bom),
    material: ctx.material,
    sheetLabel: ctx.sheetLabel,
    bom: extras.bom,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return renderPdf(
    {
      projection,
      titleBlock,
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
      ...(extras.pmi.length ? { pmi: extras.pmi } : {}),
    },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: effectiveScale,
      projectionAngle,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      fills: ctx.config.fills,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(extras.details.length ? { details: extras.details } : {}),
      ...(extras.sectionHatches.length ? { sectionHatches: extras.sectionHatches } : {}),
      ...(extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
      ...(extras.bom.length ? { bom: extras.bom } : {}),
      ...(extras.balloons.length ? { balloons: extras.balloons } : {}),
      ...(extras.pmi.length ? { pmi: extras.pmi } : {}),
      titleBlock,
    },
  );
}

/** Exports a deterministic layered 2D DXF (`VISIBLE`/`HIDDEN`/`CENTER`/`DIM`/`SECTION_HATCH`/`BORDER`) via `@barocss/cad-projection/dxf`. */
export function exportProjectionLayeredDxf(
  ctx: ProjectionExportContext & { readonly version: DxfVersion },
): DxfDrawingExportResult {
  const fullProjection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView, ctx.cuts);
  // 1:1 CNC model space requires a single orthographic view (broken target view or front view by convention).
  const preferredId = ctx.config.breakView.enabled ? ctx.config.breakView.viewId : 'front';
  const projection = ctx.config.dxfMode === 'model'
    ? {
        views: fullProjection.views.filter(v => v.id === preferredId).slice(0, 1).length
          ? fullProjection.views.filter(v => v.id === preferredId).slice(0, 1)
          : fullProjection.views.slice(0, 1),
        diagnostics: [],
      }
    : fullProjection;
  const extras = buildProductionSheetExtras(ctx, projection);
  const effectiveScale = resolveProjectionSheetScale(ctx);
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: effectiveScale === 'auto' ? undefined : ctx.scaleLabel,
    massGrams: resolveEffectiveProjectionMassGrams(ctx, extras.bom),
    material: ctx.material,
    sheetLabel: ctx.sheetLabel,
    bom: extras.bom,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return exportDrawingDxf(
    {
      projection,
      titleBlock,
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
    },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: effectiveScale,
      projectionAngle,
      version: ctx.version,
      mode: ctx.config.dxfMode,
      units: ctx.config.dxfUnits,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
      ...(extras.dimensions.length ? { dimensions: extras.dimensions } : {}),
      ...(ctx.config.dxfMode === 'sheet' && extras.details.length ? { details: extras.details } : {}),
      ...(extras.sectionHatches.length ? { sectionHatches: extras.sectionHatches } : {}),
      ...(ctx.config.dxfMode === 'sheet' && extras.sectionCallouts.length ? { sectionCallouts: extras.sectionCallouts } : {}),
      ...(ctx.config.dxfMode === 'sheet' && extras.bom.length ? { bom: extras.bom } : {}),
      ...(ctx.config.dxfMode === 'sheet' && extras.balloons.length ? { balloons: extras.balloons } : {}),
      titleBlock: ctx.config.dxfMode === 'sheet' ? titleBlock : false,
    },
  );
}

/** Concise telemetry readout for a vector PDF 1.4 export. */
export function formatProjectionPdfSummary(result: PdfRenderResult, sheetSize: SheetSizeName): string {
  const kb = (result.stats.byteLength / 1024).toFixed(1);
  const dims = SHEET_SIZES_MM[sheetSize];
  return `PDF 1.4 · ${sheetSize} (${dims.widthMm}×${dims.heightMm} mm) · ${result.scaleLabel} · ${result.stats.visiblePaths} vis / ${result.stats.hiddenPaths} hid / ${result.stats.centerlinePaths} ctr · ${kb} KB`;
}

/** Concise telemetry readout for a layered 2D DXF export. */
export function formatProjectionDxfSummary(
  result: DxfDrawingExportResult,
  mode: DxfDrawingMode,
  units: DxfUnits,
): string {
  const ver = result.version === 'AC1015' ? 'AC1015' : 'R12';
  const modeLabel = mode === 'model' ? '1:1 model' : 'sheet';
  const { VISIBLE, HIDDEN, CENTER, BORDER } = result.layerCounts;
  return `DXF ${ver} (${modeLabel}, ${units}) · VISIBLE ${VISIBLE} · HIDDEN ${HIDDEN} · CENTER ${CENTER} · BORDER ${BORDER}`;
}
