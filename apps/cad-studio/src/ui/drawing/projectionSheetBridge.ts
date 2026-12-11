/**
 * Direct bridge from Studio's Drawing Workspace to `@barocss/cad-projection/pdf`
 * and `@barocss/cad-projection/dxf` (`barocss/cad#94` SDK Absorption).
 *
 * Converts Studio's already-projected `DrawingViews` into a zero-copy `ProjectionDocument`
 * and exports deterministic ISO/ANSI Vector PDF 1.4 sheets and layered 2D DXF drawings
 * (`VISIBLE`, `HIDDEN`, `CENTER`, `DIM`, `SECTION_HATCH`, `BORDER`) in Sheet or 1:1 CNC Model mode.
 */
import type { DxfUnits, DxfVersion } from '@barocss/cad';
import type { DrawingSettings, DrawingViews, SheetViewId } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';
import { renderDrawingSheetSvg, renderSvg } from '@barocss/cad-projection';
import {
  applyBreakViewToDocument,
  type BreakLineStyle,
  type BreakOrientation,
} from '@barocss/cad-projection/break-view';
import {
  DEFAULT_DIMENSION_TEXT_HEIGHT_MM,
  MAX_DIMENSION_TEXT_HEIGHT_MM,
  MIN_DIMENSION_TEXT_HEIGHT_MM,
  renderPdf,
  resolveDimensionTextHeightMm,
  SHEET_SIZES_MM,
  type DrawingProjectionAngle,
  type DrawingSheetInput,
  type DrawingTitleBlock,
  type PdfRenderResult,
  type SheetOrientation,
  type SheetSizeName,
} from '@barocss/cad-projection/pdf';
import {
  exportDrawingDxf,
  type DxfDrawingExportResult,
  type DxfDrawingMode,
} from '@barocss/cad-projection/dxf';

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

export interface ProjectionSheetExportConfig {
  readonly sheetSize: SheetSizeName;
  readonly orientation: SheetOrientation;
  readonly dxfMode: DxfDrawingMode;
  readonly dxfUnits: DxfUnits;
  readonly autoCenterlines: boolean;
  readonly fills: boolean;
  readonly dimensionTextHeightMm: number;
  readonly breakView: ProjectionBreakViewConfig;
}

export const DEFAULT_PROJECTION_EXPORT_CONFIG: ProjectionSheetExportConfig = Object.freeze({
  sheetSize: 'A3',
  orientation: 'landscape',
  dxfMode: 'sheet',
  dxfUnits: 'mm',
  autoCenterlines: true,
  fills: false,
  dimensionTextHeightMm: DEFAULT_DIMENSION_TEXT_HEIGHT_MM,
  breakView: DEFAULT_PROJECTION_BREAK_VIEW,
});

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

/** Sums valid body masses (grams) for title-block display and PDF/DXF metadata. */
export function totalDrawingMassGrams(bodies: readonly BodyResult[] | null | undefined): number | undefined {
  if (!bodies?.length) return undefined;
  let total = 0;
  let hasAny = false;
  for (const body of bodies) {
    if (typeof body.mass === 'number' && Number.isFinite(body.mass) && body.mass > 0) {
      total += body.mass;
      hasAny = true;
    }
  }
  return hasAny ? Math.round(total * 10) / 10 : undefined;
}

/** Formats grams cleanly for title-block UI and metadata cells. */
export function formatMassGrams(massGrams: number | undefined): string | undefined {
  if (massGrams === undefined || !Number.isFinite(massGrams) || massGrams <= 0) return undefined;
  if (massGrams >= 1000) return `${(massGrams / 1000).toFixed(2)} kg`;
  return `${massGrams.toFixed(1)} g`;
}

/** Converts Studio's active `DrawingViews` into a `@barocss/cad-projection` `ProjectionDocument`, applying Break View when enabled. */
export function buildProjectionDocumentFromViews(
  views: DrawingViews,
  settings: DrawingSettings,
  breakView?: ProjectionBreakViewConfig,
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

/** Builds a rich `@barocss/cad-projection` `DrawingTitleBlock` synchronized with Studio's sheet metadata. */
export function buildProjectionTitleBlock(
  settings: DrawingSettings,
  opts: {
    readonly title: string;
    readonly date: string;
    readonly scaleLabel?: string;
    readonly massGrams?: number;
    readonly sheetLabel?: string;
  },
): DrawingTitleBlock {
  const tb = settings.titleBlock;
  const projectionAngle: DrawingProjectionAngle = settings.projection === 'first' ? 'first-angle' : 'third-angle';
  const massText = formatMassGrams(opts.massGrams);
  return Object.freeze({
    title: opts.title,
    ...(tb?.number ? { partNumber: tb.number } : {}),
    ...(tb?.material ? { material: tb.material } : {}),
    ...(tb?.drawnBy ? { author: tb.drawnBy } : {}),
    ...(tb?.organization ? { organization: tb.organization } : {}),
    ...(settings.revision ? { revision: settings.revision } : {}),
    date: opts.date,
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
  readonly scaleLabel?: string;
  readonly massGrams?: number;
  readonly sheetLabel?: string;
}

/** Renders a full ISO/ANSI drawing sheet SVG (`renderDrawingSheetSvg`) applying both Break View & `dimensionTextHeightMm`. */
export function exportProjectionSheetSvg(ctx: ProjectionExportContext): string {
  const projection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView);
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: ctx.scaleLabel,
    massGrams: ctx.massGrams,
    sheetLabel: ctx.sheetLabel,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return renderDrawingSheetSvg(
    { projection, titleBlock },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: ctx.settings.scale ?? 'auto',
      projectionAngle,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
      titleBlock,
    },
  );
}

/** Exports an ISO/ANSI pure-TS Vector PDF 1.4 engineering sheet via `@barocss/cad-projection/pdf`. */
export function exportProjectionVectorPdf(ctx: ProjectionExportContext): PdfRenderResult {
  const projection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView);
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: ctx.scaleLabel,
    massGrams: ctx.massGrams,
    sheetLabel: ctx.sheetLabel,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return renderPdf(
    { projection, titleBlock },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: ctx.settings.scale ?? 'auto',
      projectionAngle,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      fills: ctx.config.fills,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
      titleBlock,
    },
  );
}

/** Exports a deterministic layered 2D DXF (`VISIBLE`/`HIDDEN`/`CENTER`/`DIM`/`SECTION_HATCH`/`BORDER`) via `@barocss/cad-projection/dxf`. */
export function exportProjectionLayeredDxf(
  ctx: ProjectionExportContext & { readonly version: DxfVersion },
): DxfDrawingExportResult {
  const fullProjection = buildProjectionDocumentFromViews(ctx.views, ctx.settings, ctx.config.breakView);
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
  const titleBlock = buildProjectionTitleBlock(ctx.settings, {
    title: ctx.title,
    date: ctx.date,
    scaleLabel: ctx.scaleLabel,
    massGrams: ctx.massGrams,
    sheetLabel: ctx.sheetLabel,
  });
  const projectionAngle: DrawingProjectionAngle = ctx.settings.projection === 'first' ? 'first-angle' : 'third-angle';
  return exportDrawingDxf(
    { projection, titleBlock },
    {
      sheet: ctx.config.sheetSize,
      orientation: ctx.config.orientation,
      scale: ctx.settings.scale ?? 'auto',
      projectionAngle,
      version: ctx.version,
      mode: ctx.config.dxfMode,
      units: ctx.config.dxfUnits,
      hiddenLines: ctx.settings.hidden,
      autoCenterlines: ctx.config.autoCenterlines,
      dimensionTextHeightMm: clampDimensionTextHeightMm(ctx.config.dimensionTextHeightMm),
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
