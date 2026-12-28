// The drawing's EXPORT (O16: split from DrawingWorkspace, on shadcn's components): SVG, PDF, DXF (2000 or R12), a section's DXF alone.
import { useEffect, useRef, useState } from 'react';
import type { DxfUnits, DxfVersion } from '@barocss/cad';
import type { DxfDrawingMode } from '@barocss/cad-projection/dxf';
import type { SheetSizeName } from '@barocss/cad-projection/pdf';
import { allViewsFor, scaleLabel } from '@barocss/cad-model/drawing';
import { ALL_VIEW_IDS, VIEW_IDS, type DrawingSettings } from '@barocss/cad-model/drawing';
import type { PdfTextMode } from '@barocss/cad-model/drawing';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import { AuditDisclosure } from '../AuditDisclosure';
import { cadContractAttrs } from '../cadContract';
import { collectDrawingExportNotes } from './exportNotes';
import {
  DIMENSION_TEXT_HEIGHT_BOUNDS,
  PROJECTION_DXF_MODES,
  PROJECTION_DXF_UNITS,
  PROJECTION_SHEET_SIZE_OPTIONS,
  clampDimensionTextHeightMm,
  type ProjectionSheetExportConfig,
} from './projectionSheetBridge';
import { CONTROL, FIELD } from './sheetShared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../../i18n/studioI18n';
import { translateDrawing, translateDrawingViewLabel } from '../../i18n/drawingPanelsI18n';

type Sheet = ReturnType<typeof useDrawingSheet>;
export function ExportActions({ canExportDimensionCsv, exportDimensionCsv, canExportInspectionCsv, exportInspectionCsv, sheets = 1, sheet, canExportPdf, layout, views, cuts, settings, dxfVersion, setDxfVersion, pdfTextMode = 'text', setPdfTextMode, dxfCut, setDxfSection, exportSvg, exportPdf, exportDxf, exportSectionDxf, projectionExport, confirmation }: {
  /** 11 ④: how many sheets the drawing has (the PDF has them all; the SVG and the DXF are of the sheet shown). */ sheets?: number;
  canExportDimensionCsv: boolean; exportDimensionCsv(): void;
  canExportInspectionCsv: boolean; exportInspectionCsv(): void;
  sheet: Sheet['sheet']; canExportPdf: boolean; layout: Sheet['layout']; views: Sheet['views']; cuts: Sheet['cuts']; settings: DrawingSettings;
  dxfVersion: DxfVersion; setDxfVersion(v: DxfVersion): void; pdfTextMode?: PdfTextMode; setPdfTextMode?(m: PdfTextMode): void; dxfCut: Sheet['cuts'][number] | undefined; setDxfSection(id: string): void;
  confirmation: { format: string; messages: string[]; onCancel(): void; onConfirm(): void } | null;
  exportSvg(): void; exportPdf(): void; exportDxf(): void; exportSectionDxf(): void;
  projectionExport?: {
    config: ProjectionSheetExportConfig;
    onChange(next: ProjectionSheetExportConfig): void;
    stats: string | null;
    exportPdf(): void;
    exportDxf(): void;
  };
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  void allViewsFor;
  const shownViewIds = ALL_VIEW_IDS.filter(id => {
    if (!views?.[id]) return false;
    if (id === 'front' || id === 'top') return true;
    return settings.views ? settings.views.includes(id) : (VIEW_IDS as readonly string[]).includes(id);
  });
  const { compatNotes, allNotes, compatIds } = collectDrawingExportNotes(sheet, locale);
  const confirmPanel = useRef<HTMLDivElement>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const notifyExport = (label: string) => {
    setExportNotice(translateDrawing(locale, 'export.exportedNotice', { label }));
    if (noticeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(noticeTimer.current);
    if (typeof window !== 'undefined') {
      noticeTimer.current = window.setTimeout(() => { setExportNotice(null); noticeTimer.current = null; }, 4500);
    }
  };
  useEffect(() => () => {
    if (noticeTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(noticeTimer.current);
  }, []);
  const [dimTextDraft, setDimTextDraft] = useState<string | null>(null);
  const [dimTextError, setDimTextError] = useState<string | null>(null);
  const commitDimTextDraft = (raw: string) => {
    const trimmed = raw.trim();
    setDimTextDraft(null);
    if (!trimmed) { setDimTextError(null); return; }
    const v = Number(trimmed);
    if (!Number.isFinite(v)) {
      setDimTextError(t('drawing.dimText.rangeHint', { min: DIMENSION_TEXT_HEIGHT_BOUNDS.min, max: DIMENSION_TEXT_HEIGHT_BOUNDS.max }));
      return;
    }
    if (v < DIMENSION_TEXT_HEIGHT_BOUNDS.min || v > DIMENSION_TEXT_HEIGHT_BOUNDS.max) {
      setDimTextError(t('drawing.dimText.rangeHint', { min: DIMENSION_TEXT_HEIGHT_BOUNDS.min, max: DIMENSION_TEXT_HEIGHT_BOUNDS.max }));
      projectionExport?.onChange({
        ...projectionExport.config,
        dimensionTextHeightMm: clampDimensionTextHeightMm(v),
      });
      return;
    }
    setDimTextError(null);
    projectionExport?.onChange({
      ...projectionExport.config,
      dimensionTextHeightMm: clampDimensionTextHeightMm(v),
    });
  };
  const pendingFormat = confirmation?.format;
  useEffect(() => {
    if (pendingFormat) confirmPanel.current?.focus();
  }, [pendingFormat]);
  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{translateDrawing(locale, 'export.heading')}</div>
        <div className="dw-actions" data-drawing-quick-exports>
          <Button variant="default" disabled={!sheet} onClick={() => { exportSvg(); notifyExport(`SVG · ${settings.sheet}`); }} aria-label={t('drawExport.exportSvgAria')}><Icon name="download" small /> SVG</Button>
          <Button variant="secondary" disabled={!canExportPdf} onClick={() => { exportPdf(); notifyExport(sheets > 1 ? t('drawExport.pdfMultiNotice', { sheets }) : `PDF · ${settings.sheet}`); }} aria-label={t('drawExport.exportPdfAria')} title={sheets > 1 ? t('drawExport.exportPdfMultiTip', { sheets }) : t('drawExport.exportPdfSingleTip')}><Icon name="download" small /> PDF</Button>
          <Button variant="secondary" disabled={!sheet} onClick={() => { exportDxf(); notifyExport(`DXF (${dxfVersion === 'AC1015' ? '2000' : 'R12'})`); }} aria-label={t('drawExport.exportDxfAria')} title={t('drawExport.exportDxfTip')}><Icon name="download" small /> DXF</Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!canExportDimensionCsv}
            onClick={() => { exportDimensionCsv(); notifyExport(translateDrawing(locale, 'export.dimensionCsv')); }}
            aria-label={translateDrawing(locale, 'export.dimensionCsv')}
            title={canExportDimensionCsv ? t('drawing.export.dimensionCsvTip') : t('drawing.export.dimensionCsvDisabledTip')}
          >
            {translateDrawing(locale, 'export.dimensionCsv')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!canExportInspectionCsv}
            onClick={() => { exportInspectionCsv(); notifyExport(translateDrawing(locale, 'export.inspectionCsv')); }}
            aria-label={translateDrawing(locale, 'export.inspectionCsv')}
            title={canExportInspectionCsv ? t('drawing.export.inspectionCsvTip') : t('drawing.export.inspectionCsvDisabledTip')}
          >
            {translateDrawing(locale, 'export.inspectionCsv')}
          </Button>
          {setPdfTextMode && (
            <Select value={pdfTextMode} onValueChange={v => setPdfTextMode(v as PdfTextMode)}>
              <SelectTrigger size="sm" className={`${CONTROL} w-auto min-w-[118px]`} aria-label={t('drawExport.pdfTextModeAria')} title={t('drawExport.pdfTextModeTip')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="text">{translateDrawing(locale, 'export.pdfText')}</SelectItem>
                <SelectItem value="outline">{translateDrawing(locale, 'export.pdfOutline')}</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Select value={dxfVersion} onValueChange={v => setDxfVersion(v as DxfVersion)}>
            <SelectTrigger size="sm" className={`${CONTROL} w-auto min-w-[76px]`} aria-label={t('drawExport.dxfVersionAria')} title={t('drawExport.dxfVersionTip')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AC1015">2000</SelectItem>
              <SelectItem value="AC1009">R12</SelectItem>
            </SelectContent>
          </Select>
          {cuts.length > 1 && (
            <Select value={dxfCut?.id ?? cuts[0]?.id} onValueChange={v => setDxfSection(v)}>
              <SelectTrigger size="sm" className={`${CONTROL} w-auto min-w-[78px]`} aria-label={t('drawExport.sectionDxfSelectAria')} title={t('drawExport.sectionDxfSelectTip')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cuts.map(c => <SelectItem key={c.id} value={c.id}>{c.id}–{c.id}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {dxfCut && <Button variant="outline" size="sm" onClick={() => { exportSectionDxf(); notifyExport(t('drawExport.sectionNotice', { id: dxfCut.id })); }} aria-label={t('drawExport.exportSectionDxfAria')} title={t('drawExport.exportSectionDxfTip', { id: dxfCut.id })}><Icon name="download" small /> {dxfCut.id}–{dxfCut.id} DXF</Button>}
        </div>
        {exportNotice && (
          <div role="status" data-drawing-export-status className="mt-1 rounded-md border border-emerald-500/40 bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-[var(--ok)]">
            {exportNotice}
          </div>
        )}
        {projectionExport && (
          <div
            className="mt-2 flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2"
            data-projection-sdk-export
            aria-label={t('drawExport.vectorSheetAria')}
          >
            <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <span>{translateDrawing(locale, 'export.vectorSheet')}</span>
            </div>
            <label className={FIELD}>
              <span>{translateDrawing(locale, 'export.sheet')}</span>
              <Select
                value={projectionExport.config.sheetSize}
                onValueChange={v => projectionExport.onChange({
                  ...projectionExport.config,
                  sheetSize: v as SheetSizeName,
                })}
              >
                <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawExport.isoAnsiSheetSizeAria')} data-projection-sheet-size>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECTION_SHEET_SIZE_OPTIONS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className={FIELD}>
              <span>{translateDrawing(locale, 'export.dxfMode')}</span>
              <Select
                value={projectionExport.config.dxfMode}
                onValueChange={v => projectionExport.onChange({
                  ...projectionExport.config,
                  dxfMode: v as DxfDrawingMode,
                })}
              >
                <SelectTrigger size="sm" className="w-auto min-w-[148px] max-w-[70%] shrink-0" aria-label={t('drawExport.layeredDxfModeAria')} data-projection-dxf-mode>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECTION_DXF_MODES.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>{t(`drawExport.dxfMode.${opt.id}` as StudioMessageKey)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className={FIELD}>
              <span>{translateDrawing(locale, 'export.dxfUnits')}</span>
              <Select
                value={projectionExport.config.dxfUnits}
                onValueChange={v => projectionExport.onChange({
                  ...projectionExport.config,
                  dxfUnits: v as DxfUnits,
                })}
              >
                <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawExport.layeredDxfUnitsAria')} data-projection-dxf-units>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECTION_DXF_UNITS.map(opt => (
                    <SelectItem key={opt.id} value={opt.id}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className={FIELD}>
              <span>{translateDrawing(locale, 'export.dimText')}</span>
              <span className="num flex items-center gap-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  className="h-6 w-20 text-right font-mono text-[11px]"
                  aria-label={t('drawExport.dimTextHeightAria')}
                  aria-invalid={Boolean(dimTextError)}
                  data-projection-dim-text-height
                  value={dimTextDraft ?? String(projectionExport.config.dimensionTextHeightMm)}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => setDimTextDraft(e.target.value)}
                  onBlur={e => { if (dimTextDraft !== null) commitDimTextDraft(e.target.value); }}
                  onKeyDown={e => {
                    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDimTextDraft(null); setDimTextError(null); }
                    else if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); commitDimTextDraft(e.currentTarget.value); }
                  }}
                />
                <em>mm</em>
              </span>
            </label>
            {dimTextError && (
              <div role="alert" data-dim-text-error="true" className="text-[11px] leading-snug text-destructive">
                {dimTextError}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <Button
                type="button"
                size="xs"
                variant={projectionExport.config.autoCenterlines ? 'secondary' : 'ghost'}
                aria-pressed={projectionExport.config.autoCenterlines}
                data-projection-auto-centerlines
                onClick={() => projectionExport.onChange({
                  ...projectionExport.config,
                  autoCenterlines: !projectionExport.config.autoCenterlines,
                })}
              >
                {projectionExport.config.autoCenterlines
                  ? translateDrawing(locale, 'export.autoCenterlinesOn')
                  : translateDrawing(locale, 'export.autoCenterlinesOff')}
              </Button>
            </div>
            <div className="dw-actions pt-0.5">
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!views}
                data-export-projection-pdf
                aria-label={t('drawExport.exportVectorPdfAria')}
                title={t('drawExport.exportVectorPdfTip')}
                onClick={() => {
                  projectionExport.exportPdf();
                  notifyExport(t('drawExport.vectorPdfNotice', { size: projectionExport.config.sheetSize }));
                }}
              >
                <Icon name="download" small /> {translateDrawing(locale, 'export.vectorPdf')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!views}
                data-export-projection-dxf
                aria-label={t('drawExport.exportLayeredDxfAria')}
                title={t('drawExport.exportLayeredDxfTip')}
                onClick={() => {
                  projectionExport.exportDxf();
                  notifyExport(t('drawExport.layeredDxfNotice', { mode: projectionExport.config.dxfMode }));
                }}
              >
                <Icon name="download" small /> {translateDrawing(locale, 'export.layeredDxf')}
              </Button>
            </div>
            {projectionExport.stats && (
              <div
                role="status"
                data-projection-export-stats
                className="mono rounded border border-border/60 bg-background/70 px-1.5 py-1 text-[10px] leading-snug text-muted-foreground"
              >
                {projectionExport.stats}
              </div>
            )}
          </div>
        )}
        {confirmation && <div ref={confirmPanel} tabIndex={-1} className="dw-export-confirm" role="group" aria-label={t('drawExport.confirmAria')}>
          <ul>{confirmation.messages.map((message, i) => <li key={i}>{message}</li>)}</ul>
          <div className="dw-actions">
            <Button variant="ghost" onClick={confirmation.onCancel}>{t('drawExport.cancel')}</Button>
            <Button variant="default" onClick={confirmation.onConfirm}>{t('drawExport.confirmExportWithout', { format: confirmation.format })}</Button>
          </div>
        </div>}
        {sheet && (
          <div className="empty" {...cadContractAttrs({ status: 'ready' })}>
            {scaleLabel(layout!.scale)} · {settings.sheet} · {[
              ...shownViewIds.map(id => translateDrawingViewLabel(locale, id)),
              ...cuts.map(c => t('drawWs.caption.section', { id: `${c.id}–${c.id}` })),
              ...(sheet.details ?? []).map(d => t('drawWs.caption.detail', { id: d.id })),
            ].join(', ')}
          </div>
        )}
        <AuditDisclosure
          auditId="drawing-export-notes"
          kind="compat"
          compatIds={compatIds}
          count={compatNotes.length || undefined}
          ariaLabel={t('drawExport.compatNotesAria')}
          summary={compatNotes.length > 0 ? t('drawExport.compatSummary') : t('drawExport.formatNotesSummary')}
        >
          {allNotes.map(note => (
            <div key={note.id} className="cad-audit-item" role="note" aria-label={note.ariaLabel} data-cad-compat-id={note.id}>
              <strong>{note.label}:</strong>
              <span>{note.detail}</span>
            </div>
          ))}
        </AuditDisclosure>
  </>;
}
