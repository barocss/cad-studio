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
import {
  renderPdf,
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

export interface ProjectionSheetExportConfig {
  readonly sheetSize: SheetSizeName;
  readonly orientation: SheetOrientation;
  readonly dxfMode: DxfDrawingMode;
  readonly dxfUnits: DxfUnits;
  readonly autoCenterlines: boolean;
  readonly fills: boolean;
}

export const DEFAULT_PROJECTION_EXPORT_CONFIG: ProjectionSheetExportConfig = Object.freeze({
  sheetSize: 'A3',
  orientation: 'landscape',
  dxfMode: 'sheet',
  dxfUnits: 'mm',
  autoCenterlines: true,
  fills: false,
});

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

/** Converts Studio's active `DrawingViews` into a zero-copy `@barocss/cad-projection` `ProjectionDocument`. */
export function buildProjectionDocumentFromViews(
  views: DrawingViews,
  settings: DrawingSettings,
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
  return {
    views: projectionViews,
    diagnostics: [],
  };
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

/** Exports an ISO/ANSI pure-TS Vector PDF 1.4 engineering sheet via `@barocss/cad-projection/pdf`. */
export function exportProjectionVectorPdf(ctx: ProjectionExportContext): PdfRenderResult {
  const projection = buildProjectionDocumentFromViews(ctx.views, ctx.settings);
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
      titleBlock,
    },
  );
}

/** Exports a deterministic layered 2D DXF (`VISIBLE`/`HIDDEN`/`CENTER`/`DIM`/`SECTION_HATCH`/`BORDER`) via `@barocss/cad-projection/dxf`. */
export function exportProjectionLayeredDxf(
  ctx: ProjectionExportContext & { readonly version: DxfVersion },
): DxfDrawingExportResult {
  const fullProjection = buildProjectionDocumentFromViews(ctx.views, ctx.settings);
  // 1:1 CNC model space requires a single orthographic view (front view by convention).
  const projection = ctx.config.dxfMode === 'model'
    ? {
        views: fullProjection.views.filter(v => v.id === 'front').slice(0, 1).length
          ? fullProjection.views.filter(v => v.id === 'front').slice(0, 1)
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
