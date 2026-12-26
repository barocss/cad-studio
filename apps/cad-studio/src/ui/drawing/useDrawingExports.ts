import { useEffect, useMemo, useRef, useState } from 'react';
import type { DxfVersion, DxfWriteResult } from '@barocss/cad';
import { currentSheetDimensionsCsv } from '@barocss/cad-model/drawing/currentSheetDimensionsCsv';
import { MIN_HOLE_ON_PAPER_MM, autoLayout, frontByInformation, layoutSheet, sectionExtents } from '@barocss/cad-model/drawing';
import { capAndClampAutoDimensions } from './drawingAutoDimFit';
import { reorient, turnSections } from '@barocss/cad-model/drawing/reorient';
import { drawsMadeOnly } from '@barocss/cad-model/drawing';
import { sheetSections } from '@barocss/cad-model/drawing';
import { buildSheets } from '@barocss/cad-model/drawing/sheetSet';
import { sheetName } from '@barocss/cad-model/drawing';
import type { DrawingSettings, SheetViewId } from '@barocss/cad-model/drawing';
import { scaleLabel, type Orientation } from '@barocss/cad-model/drawing';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { isRefusal } from '@barocss/cad-model/engine';
import { sectionDxf, sheetDxf } from '@barocss/cad-model/io/dxf';
import { pdfMissing, sheetsPdf, type PdfTextMode } from '@barocss/cad-model/drawing';
import { sheetSvg } from '@barocss/cad-model/drawing';
import type { EngineClient } from '../../engine/client';
import { downloadBytes } from '../files';
import { today, type useDrawingSheet } from '../useDrawingSheet';
import { occurrenceLossText, occurrenceLosses } from './occurrenceLoss';
import {
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  exportProjectionLayeredDxf,
  exportProjectionVectorPdf,
  formatProjectionDxfSummary,
  formatProjectionPdfSummary,
  resolveDrawingScopeMassGrams,
  type ProjectionSheetExportConfig,
} from './projectionSheetBridge';
import { SIDE_NAMES } from './sheetShared';
import { getAutoDimToastVerdict } from '../../drawing/drawingSheetLayersState';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { sheetsPdfWithUnicodeOutlines } from './unicodeOutlinePdf';
import { applyDrawingSheetPresentation, type SectionPresentationMap } from './sectionPresentation';
import { WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from '../../app/workspacePaletteCommands';

type SheetPipeline = ReturnType<typeof useDrawingSheet>;
type ExportFormat = 'SVG' | 'PDF' | 'DXF';

const DEFAULT_SHEET_VIEWS: readonly SheetViewId[] = ['front', 'top', 'right', 'iso'];

/** Keep user-shown views (such as `right`) after Auto-Dim layout instead of silently dropping them. */
export function preserveViewsAfterAutoLayout(
  prev: DrawingSettings,
  next: DrawingSettings,
  dropped: readonly string[],
): { settings: DrawingSettings; preserved: string[] } {
  if (!dropped.length) return { settings: next, preserved: [] };
  const prevShown = new Set<string>(prev.views ?? DEFAULT_SHEET_VIEWS);
  const preserved = dropped.filter(v => prevShown.has(v));
  if (!preserved.length || !next.views) return { settings: next, preserved };
  const merged = Array.from(new Set([...next.views, ...preserved])) as SheetViewId[];
  return {
    settings: { ...next, views: merged },
    preserved,
  };
}

/** Determines whether the current drawing sheet can export its Dimension CSV (#665). */
export function isDimensionCsvReady(params: {
  readonly hasSheet: boolean;
  readonly hasLayout: boolean;
  readonly busy: boolean;
  readonly projectionCurrent: boolean;
  readonly sourceCurrent: boolean;
  readonly hasScope: boolean;
  readonly scopeKind: 'part' | 'assembly' | undefined;
  readonly dimensionCount: number;
}): boolean {
  return params.hasSheet
    && params.hasLayout
    && !params.busy
    && params.projectionCurrent
    && params.sourceCurrent
    && params.hasScope
    && (params.scopeKind === 'part' || params.dimensionCount > 0);
}

export interface UseDrawingExportsParams {
  engine: EngineClient;
  sheetPipeline: SheetPipeline;
  wholeSettings: DrawingSettings;
  settings: DrawingSettings;
  current: number;
  sheetTotal: number;
  drawingSetWantsBom: boolean;
  sourceCurrent: boolean;
  fileName: string;
  lostOccurrences: ReturnType<typeof occurrenceLosses>;
  dxfSection: string | null;
  sectionPresentation?: SectionPresentationMap;
  projectionActionOwner: object;
  liveProjectionAction: { current: object };
  commitWhole: (next: DrawingSettings) => boolean;
  onChange: (next: DrawingSettings) => boolean;
  onToast: (error: FriendlyError) => void;
}

export interface AutoDimensionToastInput {
  readonly locale: ReturnType<typeof loadStudioLocale>;
  readonly placedCount: number;
  readonly sheet: string;
  readonly scale: number;
  readonly overall: number;
  readonly levels: number;
  readonly holePositions: number;
  readonly callouts: number;
  readonly keptCount: number;
  readonly issuesLeft: number;
  readonly sideNote?: string;
  readonly viewNote?: string;
  readonly detail: string;
}

/**
 * Formats the Drawing Auto-Dimension completion toast using the actual applied sheet & scale
 * (after `capAndClampAutoDimensions` auto-fit) and localized EN/KO labels (#1358).
 */
export function formatAutoDimensionToast(input: AutoDimensionToastInput): FriendlyError {
  const { locale, placedCount, sheet, scale, overall, levels, holePositions, callouts, keptCount, issuesLeft, sideNote = '', viewNote = '', detail } = input;
  const where = `${sheet} ${scaleLabel(scale)}${sideNote}${viewNote}`;
  const title = studioT(locale, 'drawing.autoDim.placedTitle', { count: placedCount, where });
  const parts: string[] = [
    studioT(locale, 'drawing.autoDim.breakdown', {
      overall,
      steps: levels,
      holes: holePositions,
      callouts,
    }),
  ];
  if (keptCount > 0) {
    parts.push(studioT(locale, 'drawing.autoDim.kept', { count: keptCount }));
  }
  if (issuesLeft > 0) {
    parts.push(studioT(locale, 'drawing.autoDim.issuesLeft', { count: issuesLeft }));
  }
  return { title, hint: parts.join(' · '), detail };
}

/** Pure export, auto-dimension, and reorientation hook slice extracted from `DrawingWorkspace.tsx` (#915). */
export function useDrawingExports({
  engine,
  sheetPipeline,
  wholeSettings,
  settings,
  current,
  sheetTotal,
  drawingSetWantsBom,
  sourceCurrent,
  fileName,
  lostOccurrences,
  dxfSection,
  sectionPresentation,
  projectionActionOwner,
  liveProjectionAction,
  commitWhole,
  onChange,
  onToast,
}: UseDrawingExportsParams) {
  const {
    source, scopeRead, scope, model, currentModel, bodies, views, projectionCurrent, busy,
    title, cuts, layout, elements, callout, calloutsFor, fitMissOf, threads,
    wantsBom, bom, tableContentOf, weldJoints, bodyFaces, bodyMassSources, sheet,
  } = sheetPipeline;

  const sheetSuffix = sheetTotal > 1 ? `-sheet-${current + 1}` : '';
  const exportableSheet = !wantsBom || bom ? sheet : null;
  const canExportPdf = !!sheet && (!drawingSetWantsBom || !!bom);
  const dimensionCsvReady = isDimensionCsvReady({
    hasSheet: !!sheet,
    hasLayout: !!layout,
    busy,
    projectionCurrent,
    sourceCurrent,
    hasScope: !!scopeRead.scope,
    scopeKind: scope.kind,
    dimensionCount: sheet?.dimensions?.length ?? 0,
  });
  const dimensionCsvOwner = useMemo(() => ({}), [projectionActionOwner, sheet, layout, dimensionCsvReady, fileName]);
  const liveDimensionCsvOwner = useRef(dimensionCsvOwner);
  liveDimensionCsvOwner.current = dimensionCsvOwner;

  const exportDimensionCsv = () => {
    const currentCsv = () => dimensionCsvReady && liveDimensionCsvOwner.current === dimensionCsvOwner
      && liveProjectionAction.current === projectionActionOwner && currentModel.current === model;
    if (!currentCsv() || !sheet) {
      onToast({ title: 'Dimension CSV not written', hint: 'Wait for the current base-part sheet to finish updating. Nothing was downloaded.', detail: '' });
      return;
    }
    try {
      const result = currentSheetDimensionsCsv({ resolved: sheet.dimensions, settings, wholeSettings, sheetNumber: current + 1 });
      if (!result.ok) {
        onToast({ title: 'Dimension CSV not written', hint: result.error, detail: 'Nothing was downloaded. Unsupported dimensions are not silently omitted.' });
        return;
      }
      const bytes = new TextEncoder().encode(result.csv);
      if (!currentCsv()) return;
      downloadBytes(bytes, `${fileName}-sheet-${current + 1}-dimensions.csv`, 'text/csv;charset=utf-8');
    } catch (error) {
      onToast({ title: 'Dimension CSV not written', hint: 'The current sheet could not be serialized. Nothing was downloaded.', detail: error instanceof Error ? error.message : String(error) });
    }
  };

  const [dxfVersion, setDxfVersion] = useState<DxfVersion>('AC1015');
  const [pdfTextMode, setPdfTextMode] = useState<PdfTextMode>('outline');
  const [projectionConfig, setProjectionConfig] = useState<ProjectionSheetExportConfig>(() => ({
    ...DEFAULT_PROJECTION_EXPORT_CONFIG,
    sheetSize: settings.sheet === 'A3' ? 'A3' : 'A4',
  }));
  useEffect(() => {
    const targetSize = settings.sheet === 'A3' ? 'A3' : 'A4';
    setProjectionConfig(prev =>
      (prev.sheetSize === 'A4' || prev.sheetSize === 'A3') && prev.sheetSize !== targetSize
        ? { ...prev, sheetSize: targetSize }
        : prev,
    );
  }, [settings.sheet]);
  const [projectionExportStats, setProjectionExportStats] = useState<string | null>(null);
  const [exportLoss, setExportLoss] = useState<{ format: ExportFormat; sheet: NonNullable<typeof sheet>; name: string; settings: DrawingSettings; version?: DxfVersion; messages: string[]; write: () => void } | null>(null);
  const exportConfirmation = sheet && exportLoss?.sheet === sheet && exportLoss.name === fileName && exportLoss.settings === wholeSettings && (exportLoss.version === undefined || exportLoss.version === dxfVersion) && !busy ? exportLoss : null;

  const confirmExport = (format: ExportFormat, messages: string[], write: () => void) => {
    if (!sheet) return;
    if (messages.length) setExportLoss({ format, sheet, name: fileName, settings: wholeSettings, ...(format === 'DXF' ? { version: dxfVersion } : {}), messages, write });
    else { setExportLoss(null); write(); }
  };

  const exportSvg = () => {
    if (!exportableSheet) return;
    try {
      const locale = loadStudioLocale();
      const styled = applyDrawingSheetPresentation(exportableSheet, {
        sectionPresentation,
        layout,
        sections: cuts,
        t: (k, p) => studioT(locale, k, p),
      }) ?? exportableSheet;
      const bytes = new TextEncoder().encode(sheetSvg(styled, title));
      confirmExport('SVG', lostOccurrences.map(occurrenceLossText), () =>
        downloadBytes(bytes, `${fileName}${sheetSuffix}.svg`, 'image/svg+xml'));
    } catch (error) {
      setExportLoss(null);
      onToast({ title: 'SVG not written', hint: 'Remove the unsupported character from the drawing text, then export again. Nothing was downloaded.', detail: error instanceof Error ? error.message : String(error) });
    }
  };

  const exportPdf = () => {
    if (!sheet || !canExportPdf) return;
    const rawAll = sheetTotal > 1 && views ? buildSheets(views, wholeSettings, { title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, ...(bom ? { bom } : {}) }, cuts).map(x => x.sheet) : [sheet];
    const exportLocale = loadStudioLocale();
    const all = rawAll.map(page =>
      applyDrawingSheetPresentation(page, {
        sectionPresentation,
        layout: page === sheet ? layout : undefined,
        sections: cuts,
        t: (k, p) => studioT(exportLocale, k, p),
      }) ?? page,
    );
    const missingFits = all.flatMap((page, index) => page.dimensions.flatMap(dimension => {
      if (!dimension.ok || dimension.kind !== 'diameter') return [];
      const reason = fitMissOf(dimension.dim.edge, 2 * dimension.radius);
      return reason ? [`${sheetName(wholeSettings, index)}: ${dimension.text}. ${reason}`] : [];
    }));
    if (missingFits.length) {
      onToast({ title: 'PDF not written', hint: 'Load fit rows for the listed dimensions, then export again.', detail: missingFits.join('\n') });
      return;
    }
    const losses = scope.kind === 'assembly' ? all.flatMap((page, index) => occurrenceLosses(page.dimensions, model.instances)
      .map(loss => `${sheetName(wholeSettings, index)} · ${occurrenceLossText(loss)}`)) : [];
    confirmExport('PDF', losses, () => {
      const locale = loadStudioLocale();
      if (pdfTextMode === 'outline' || all.some(page => pdfMissing(page, { textMode: 'text' }).length > 0)) {
        // Always route drawings containing non-ASCII/Hangul glyphs through Unicode vector outlines
        // so Korean title blocks & BOM text never degrade to '?' in exported PDFs (#1968, #601).
        const rendered = sheetsPdfWithUnicodeOutlines(all, title);
        downloadBytes(rendered.bytes, `${fileName}.pdf`, 'application/pdf');
        if (rendered.unresolvedChars.length) {
          onToast({
            title: studioT(locale, 'drawing.pdfSubstitutedTitle'),
            hint: studioT(locale, 'drawing.pdfSubstitutedHint', {
              chars: rendered.unresolvedChars.map(c => `“${c}”`).join(' '),
              replacement: studioT(locale, 'drawing.pdfSubstitutedBoxes'),
            }),
            detail: '',
          });
        }
        return;
      }
      downloadBytes(sheetsPdf(all, title, { textMode: pdfTextMode }), `${fileName}.pdf`, 'application/pdf');
      const missing = [...new Set(all.flatMap(page => pdfMissing(page, { textMode: pdfTextMode })))];
      if (missing.length) {
        onToast({
          title: studioT(locale, 'drawing.pdfSubstitutedTitle'),
          hint: studioT(locale, 'drawing.pdfSubstitutedHint', {
            chars: missing.map(c => `“${c}”`).join(' '),
            replacement: studioT(locale, 'drawing.pdfSubstitutedQuestionMarks'),
          }),
          detail: '',
        });
      }
    });
  };

  useEffect(() => {
    const onWorkspaceCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail) return;
      if (detail.subAction === 'export-drawing-pdf') exportPdf();
      else if (detail.subAction === 'export-drawing-svg') exportSvg();
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
  });

  const autoDimension = async () => {
    if (!views || !sourceCurrent || scope.kind === 'assembly') return;
    const owner = projectionActionOwner;
    let base = { views, settings, sections: cuts };
    const pick = frontByInformation(views, settings);
    if (pick) {
      const ts = turnSections(settings, pick.orientation), list = Array.isArray(ts) ? ts : [];
      const r = await engine.drawing(model, { tangentEdges: !!settings.tangent, ...(list.length ? { sections: list } : {}), ...(pick.orientation !== 'y-' ? { orientation: pick.orientation as 'x+' } : {}), made: drawsMadeOnly(settings), ...(scope.kind === 'part' && scope.body ? { body: scope.body } : {}) });
      if (currentModel.current !== model || liveProjectionAction.current !== owner) return;
      const turned = r.ok ? reorient(views, r.views, settings, pick.orientation, bodyMassSources) : null;
      if (r.ok && turned?.ok) base = { views: r.views, settings: turned.settings, sections: sheetSections(r.sections ?? []) };
    }
    let result: ReturnType<typeof autoLayout>;
    try {
      result = autoLayout({ views: base.views, settings: base.settings, elements, ...calloutsFor(base.views), fitMiss: fitMissOf, meta: { title, date: today(), threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, ...(bom ? { bom } : {}) }, ...(base.sections.length ? { sections: base.sections } : {}) });
    } catch (error) {
      if (!isRefusal(error, 'VIEWS_DONT_FIT')) throw error;
      onToast({ title: 'Could not lay out the drawing', hint: error.message.replace(/^\[VIEWS_DONT_FIT\] /, ''), detail: '' });
      return;
    }
    const { report } = result;
    const kept = preserveViewsAfterAutoLayout(base.settings, result.settings, report.dropped);
    const capped = capAndClampAutoDimensions(kept.settings, base.views, base.sections);
    const next = capped.settings;
    if (!onChange(next)) return;
    const a = report.dimensions.added, n = a.overall + a.levels + a.holePositions + a.pitches + a.callouts + report.dimensions.keys;
    const renderedCount = next.dimensions?.length ?? 0;
    const locale = loadStudioLocale();
    const verdict = getAutoDimToastVerdict(n, renderedCount);
    if (verdict === 'warning-not-rendered') {
      onToast({ title: studioT(locale, 'drawing.autoDim.notRenderedTitle'), hint: studioT(locale, 'drawing.autoDim.notRenderedHint'), detail: '' });
      return;
    }
    const localizeViewId = (id: string) => {
      const lower = id.trim().toLowerCase();
      if (lower === 'front') return studioT(locale, 'drawWs.caption.front');
      if (lower === 'top') return studioT(locale, 'drawWs.caption.top');
      if (lower === 'right') return studioT(locale, 'drawWs.caption.right');
      if (lower === 'iso' || lower === 'isometric') return studioT(locale, 'drawWs.caption.iso');
      if (lower === 'dimetric') return studioT(locale, 'drawWs.caption.dimetric');
      if (lower === 'trimetric') return studioT(locale, 'drawWs.caption.trimetric');
      return id;
    };
    const side = base.views !== views && pick ? `, ${SIDE_NAMES[pick.orientation]} (${pick.why})` : '';
    const viewNote = kept.preserved.length
      ? studioT(locale, 'drawWs.autoDim.keptViews', { views: kept.preserved.map(localizeViewId).join(' · ') })
      : report.dropped.length
        ? studioT(locale, 'drawWs.autoDim.withoutViews', { views: report.dropped.map(localizeViewId).join(' · ') })
        : '';
    const appliedSheet = next.sheet ?? report.sheet;
    const finalLayout = layoutSheet(base.views, next, sectionExtents(next, base.sections));
    const appliedScale = Number.isFinite(finalLayout.scale) && finalLayout.scale > 0
      ? finalLayout.scale
      : (typeof next.scale === 'number' && Number.isFinite(next.scale) && next.scale > 0
          ? next.scale
          : report.scale);
    const notes = [...report.dimensions.skipped.map(x => `${x.what} (${x.view}): ${x.why}`), ...report.left.map(x => x.message), ...(report.readable ? [] : [`The smallest hole is under ${MIN_HOLE_ON_PAPER_MM} mm on paper at this scale: a larger sheet reads better.`])];
    onToast(formatAutoDimensionToast({
      locale,
      placedCount: renderedCount > 0 ? renderedCount : n,
      sheet: appliedSheet,
      scale: appliedScale,
      overall: a.overall,
      levels: a.levels,
      holePositions: a.holePositions + a.pitches,
      callouts: a.callouts,
      keptCount: report.dimensions.kept,
      issuesLeft: report.left.length,
      sideNote: side,
      viewNote,
      detail: notes.join('\n'),
    }));
  };

  const turnTo = async (o: Orientation) => {
    if (!views || !sourceCurrent || o === (settings.orientation ?? 'y-')) return;
    const owner = projectionActionOwner;
    const r = await engine.drawing(model, { tangentEdges: !!settings.tangent, ...(o !== 'y-' ? { orientation: o as 'x+' } : {}), made: drawsMadeOnly(settings), ...(scope.kind === 'part' && scope.body ? { body: scope.body } : {}) });
    if (currentModel.current !== model || liveProjectionAction.current !== owner) return;
    if (!r.ok) { onToast({ title: 'Could not turn the drawing', hint: r.error, detail: '' }); return; }
    const t = reorient(views, r.views, wholeSettings, o, bodyMassSources);
    if (!t.ok) { onToast({ title: 'The drawing was not turned', hint: t.message, detail: t.code === 'ORIENTATION_REMAP_FAILED' ? t.failed.map(f => `${f.dim}: ${f.was} → ${f.now}`).join('\n') : '' }); return; }
    if (!commitWhole(t.settings)) return;
    if (t.moved.length) onToast({ title: `Front now seen from ${SIDE_NAMES[o]}`, hint: `Annotations moved with their axes: ${t.moved.map(m => `${m.from} → ${m.to}`).join(', ')}.`, detail: '' });
  };

  const dxfFailed = (e: unknown) => onToast({ title: 'Could not write the DXF', hint: 'Nothing was downloaded.', detail: e instanceof Error ? e.message : String(e) });
  const notifyR12Report = (report: DxfWriteResult['report']) => {
    if (!report.r12) return;
    const x = report.r12, n = x.ellipses + x.splines;
    onToast({ title: 'DXF R12 written', hint: `${n ? `${n} curve${n > 1 ? 's' : ''} as polylines within 0.001 mm; ` : ''}${x.hatches ? 'hatching as lines; ' : ''}no line weights or units in R12 (the drawing is in mm).`, detail: '' });
  };

  const exportDxf = () => {
    if (!exportableSheet || !layout) return;
    confirmExport('DXF', lostOccurrences.map(occurrenceLossText), () => {
      try {
        const r = sheetDxf(exportableSheet, layout, dxfVersion);
        downloadBytes(r.bytes, `${fileName}${sheetSuffix}.dxf`, 'image/vnd.dxf');
        notifyR12Report(r.report);
      } catch (e) { dxfFailed(e); }
    });
  };

  const dxfCut = cuts.find(c => c.id === dxfSection) ?? cuts[0];
  const exportSectionDxf = () => {
    if (!dxfCut) return;
    try {
      const r = sectionDxf(dxfCut, dxfVersion);
      downloadBytes(r.bytes, `${fileName}-section-${dxfCut.id}-${dxfCut.id}.dxf`, 'image/vnd.dxf');
      notifyR12Report(r.report);
    } catch (e) { dxfFailed(e); }
  };

  const massGrams = useMemo(() => resolveDrawingScopeMassGrams(sheetPipeline.scope, bodies, model, sheetPipeline.bom), [sheetPipeline.scope, bodies, model, sheetPipeline.bom]);
  const sheetLabelText = sheetTotal > 1 ? `${current + 1} / ${sheetTotal}` : '1 / 1';

  const exportProjectionPdf = () => {
    if (!views) return;
    try {
      const result = exportProjectionVectorPdf({
        views,
        settings,
        config: projectionConfig,
        title,
        date: today(),
        resolvedScale: layout?.scale,
        scaleLabel: layout ? scaleLabel(layout.scale) : undefined,
        massGrams,
        sheetLabel: sheetLabelText,
        doc: model,
        bodies: sheetPipeline.bodies,
        resolvedDimensions: sheet?.dimensions,
        cuts: sheetPipeline.cuts,
      });
      downloadBytes(result.bytes, `${fileName}-${projectionConfig.sheetSize.toLowerCase()}.pdf`, 'application/pdf');
      setProjectionExportStats(formatProjectionPdfSummary(result, projectionConfig.sheetSize));
    } catch (error) {
      onToast({
        title: 'Vector PDF export failed',
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    }
  };

  const exportProjectionDxf = () => {
    if (!views) return;
    try {
      const result = exportProjectionLayeredDxf({
        views,
        settings,
        config: projectionConfig,
        version: dxfVersion,
        title,
        date: today(),
        resolvedScale: layout?.scale,
        scaleLabel: layout ? scaleLabel(layout.scale) : undefined,
        massGrams,
        sheetLabel: sheetLabelText,
        doc: model,
        bodies: sheetPipeline.bodies,
        resolvedDimensions: sheet?.dimensions,
        cuts: sheetPipeline.cuts,
      });
      const modeTag = projectionConfig.dxfMode === 'model' ? '1to1-model' : projectionConfig.sheetSize.toLowerCase();
      downloadBytes(result.bytes, `${fileName}-${modeTag}.dxf`, 'image/vnd.dxf');
      setProjectionExportStats(formatProjectionDxfSummary(result, projectionConfig.dxfMode, projectionConfig.dxfUnits));
      notifyR12Report(result.report);
    } catch (error) {
      dxfFailed(error);
    }
  };

  return {
    exportableSheet,
    canExportPdf,
    dimensionCsvReady,
    exportDimensionCsv,
    dxfVersion,
    setDxfVersion,
    pdfTextMode,
    setPdfTextMode,
    projectionConfig,
    setProjectionConfig,
    projectionExportStats,
    exportProjectionPdf,
    exportProjectionDxf,
    exportConfirmation,
    setExportLoss,
    exportSvg,
    exportPdf,
    exportDxf,
    dxfCut,
    exportSectionDxf,
    autoDimension,
    turnTo,
  };
}
