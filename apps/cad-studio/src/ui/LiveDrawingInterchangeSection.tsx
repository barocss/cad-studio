import { useMemo, useState } from 'react';
import type {
  DrawingProjectionStandard,
  DrawingSheetSizeId,
} from '@barocss/cad-interop';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DRAWING_SHEET_SIZE_OPTIONS,
  LIVE_DRAWING_DEFAULTS,
  PROJECTION_STANDARD_OPTIONS,
  evaluateLiveDocDrawingAndInterchange,
} from './liveDrawingInterchangePanelModel';
import { GlbExportSection } from './GlbExportSection';
import { IgesInterchangeSection } from './IgesInterchangeSection';
import { StepAp242PmiSection } from './StepAp242PmiSection';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export interface LiveDrawingInterchangeSectionProps {
  readonly doc: StudioDoc;
}

type LiveDrawingSubMode = 'sheet-4view' | 'ap242-pmi' | 'iges-matrix' | 'glb-20';

function triggerTextDownload(filename: string, text: string, mime: string) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LiveDrawingInterchangeSection({
  doc,
}: LiveDrawingInterchangeSectionProps) {
  const t = useStudioT();
  const [subMode, setSubMode] = useState<LiveDrawingSubMode>('sheet-4view');
  const [sheetSize, setSheetSize] = useState<DrawingSheetSizeId>(
    LIVE_DRAWING_DEFAULTS.sheetSize,
  );
  const [projectionStandard, setProjectionStandard] =
    useState<DrawingProjectionStandard>(
      LIVE_DRAWING_DEFAULTS.projectionStandard,
    );
  const [showHiddenLines, setShowHiddenLines] = useState<boolean>(
    LIVE_DRAWING_DEFAULTS.showHiddenLines,
  );

  const evalRes = useMemo(() => {
    try {
      return evaluateLiveDocDrawingAndInterchange(doc, {
        sheetSize,
        projectionStandard,
        showHiddenLines,
      });
    } catch {
      return null;
    }
  }, [doc, sheetSize, projectionStandard, showHiddenLines]);

  const svgUri = useMemo(
    () =>
      evalRes
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(evalRes.sheetSvg)}`
        : '',
    [evalRes],
  );

  const resolvedDims =
    evalRes?.sheet.dimensions.filter(d => d.status === 'resolved').length ?? 0;

  return (
    <div
      className="flex flex-col gap-2.5"
      data-live-drawing-interchange-section="true"
    >
      <div className="grid grid-cols-4 gap-1">
        <Button
          type="button"
          size="xs"
          variant={subMode === 'sheet-4view' ? 'secondary' : 'outline'}
          onClick={() => setSubMode('sheet-4view')}
          data-cad-tab="drawing-sub-sheet"
        >
          {t('liveDraw.tab.fourView')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={subMode === 'ap242-pmi' ? 'secondary' : 'outline'}
          onClick={() => setSubMode('ap242-pmi')}
          data-cad-tab="drawing-sub-pmi"
        >
          {t('liveDraw.tab.ap242')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={subMode === 'iges-matrix' ? 'secondary' : 'outline'}
          onClick={() => setSubMode('iges-matrix')}
          data-cad-tab="drawing-sub-iges"
        >
          {t('liveDraw.tab.iges')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={subMode === 'glb-20' ? 'secondary' : 'outline'}
          onClick={() => setSubMode('glb-20')}
          data-cad-tab="drawing-sub-glb"
        >
          {t('liveDraw.tab.glb')}
        </Button>
      </div>
      {subMode === 'ap242-pmi' ? (
        <StepAp242PmiSection doc={doc} />
      ) : subMode === 'iges-matrix' ? (
        <IgesInterchangeSection />
      ) : subMode === 'glb-20' ? (
        <GlbExportSection doc={doc} />
      ) : (
        <>
          <InspectorSection
        title={t('liveDraw.sheet.title')}
        meta={
          evalRes && (
            <Badge variant="secondary" className="font-mono text-[10px]">
              {evalRes.sheet.sheet.id} · {evalRes.sheet.scaleLabel}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
            {t('liveDraw.sheet.format')}
            <Select
              value={sheetSize}
              onValueChange={v => setSheetSize(v as DrawingSheetSizeId)}
            >
              <SelectTrigger aria-label={t('liveDraw.sheet.formatAria')} className="h-6 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRAWING_SHEET_SIZE_OPTIONS.map(o => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
            {t('liveDraw.sheet.projection')}
            <Select
              value={projectionStandard}
              onValueChange={v => setProjectionStandard(v as DrawingProjectionStandard)}
            >
              <SelectTrigger aria-label={t('liveDraw.sheet.projectionAria')} className="h-6 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECTION_STANDARD_OPTIONS.map(o => (
                  <SelectItem key={o.id} value={o.id}>
                    {t(`liveDraw.sheet.proj.${o.id}` as StudioMessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <div className="grid grid-cols-3 gap-1">
            <Button
              type="button"
              size="xs"
              variant={showHiddenLines ? 'secondary' : 'outline'}
              onClick={() => setShowHiddenLines(v => !v)}
            >
              {showHiddenLines ? t('liveDraw.sheet.hiddenOn') : t('liveDraw.sheet.hiddenOff')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={!evalRes}
              onClick={() => {
                if (!evalRes) return;
                triggerTextDownload(
                  `studio-${sheetSize.toLowerCase()}.dxf`,
                  evalRes.dxfText,
                  'application/dxf',
                );
              }}
            >
              {t('liveDraw.sheet.exportDxf')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!evalRes}
              onClick={() => {
                if (!evalRes) return;
                triggerTextDownload(
                  'studio-active.step',
                  evalRes.stepText,
                  'application/step',
                );
              }}
            >
              {t('liveDraw.sheet.exportStep')}
            </Button>
          </div>
        </div>

        {evalRes && (
          <>
            <div className="overflow-hidden rounded border border-[var(--line-soft)] bg-white p-1">
              <img
                src={svgUri}
                alt={t('liveDraw.sheet.svgAlt', { size: sheetSize })}
                className="block h-auto w-full"
              />
            </div>
            <MetricGrid>
              <MetricCard
                label={t('liveDraw.sheet.viewsDims')}
                value={t('liveDraw.sheet.viewsDimsVal', {
                  views: evalRes.sheet.views.length,
                  resolved: resolvedDims,
                  total: evalRes.sheet.dimensions.length,
                })}
                wide
              />
              <MetricCard
                label={t('liveDraw.sheet.dxfEntities')}
                value={`${evalRes.dxfEntityCount} (${(evalRes.interchangeRows[1].bytes / 1024).toFixed(1)} KB)`}
              />
              <MetricCard
                label={t('liveDraw.sheet.solveTime')}
                value={`${evalRes.elapsedMs.toFixed(1)} ms`}
              />
            </MetricGrid>
          </>
        )}
      </InspectorSection>

      {evalRes && (
        <InspectorSection
          title={t('liveDraw.audit.title')}
          meta={
            <Badge variant="secondary" className="font-mono text-[10px]">
              {t('liveDraw.audit.meta', { bodies: evalRes.bodyCount, faces: evalRes.faceCount })}
            </Badge>
          }
        >
          <MetricGrid>
            {evalRes.interchangeRows.map(row => {
              const fidelityLabel =
                row.fidelity === 'Exact B-Rep'
                  ? t('liveDraw.audit.fidelity.exactBrep')
                  : row.fidelity === '2D Projected'
                    ? t('liveDraw.audit.fidelity.projected2d')
                    : t('liveDraw.audit.fidelity.meshFacets');
              const formatLabel = row.format === 'AutoCAD DXF' ? '2D DXF' : row.format;
              const localizedDetail = row.format === 'STEP AP214'
                ? t('assocDraw.interchange.analyticFaces', { count: evalRes.faceCount })
                : row.format === 'AutoCAD DXF'
                  ? t('assocDraw.interchange.entities', { count: evalRes.dxfEntityCount, scale: evalRes.sheet.scaleLabel })
                  : t('assocDraw.interchange.tris', { count: evalRes.triangleCount });
              return (
                <MetricCard
                  key={row.format}
                  label={`${formatLabel} (${fidelityLabel})`}
                  value={`${(row.bytes / 1024).toFixed(1)} KB · ${localizedDetail}`}
                  wide
                />
              );
            })}
          </MetricGrid>
        </InspectorSection>
      )}
        </>
      )}
    </div>
  );
}
