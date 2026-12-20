/**
 * Production 2D Engineering Drawing Sheet Controls (`@barocss/cad-projection` v0.3.0):
 * - Detail View (`DETAIL A · 2:1` circular crop toggle, magnification, center/radius)
 * - ISO 128 Material Section Hatching (`Steel | Aluminum | Plastic | Brass`)
 * - Assembly BOM Table + Automatic Balloon Callouts (`#30863` per-parent qty mode)
 * All controls feed 1:1 into live `renderDrawingSheetSvg` preview, Vector PDF 1.4, and Layered DXF.
 */
import type { AssemblyBomMode } from '@barocss/cad/assembly';
import type { DrawingViews } from '@barocss/cad-model/drawing';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { SDK_ASSEMBLY_BOM_MODES } from '../../assembly/sdkAssemblyBridge';
import { useStudioLocale } from '../../i18n/StudioLocaleContext';
import { translateDrawing } from '../../i18n/drawingPanelsI18n';
import {
  buildSemanticPmiAnnotations,
  DEFAULT_PROJECTION_BOM_CONFIG,
  DEFAULT_PROJECTION_DETAIL_VIEW,
  hasActiveProductionSheetFeatures,
  PROJECTION_DETAIL_SCALES,
  PROJECTION_HATCH_MATERIALS,
  suggestDetailViewRegion,
  type ProjectionHatchMaterialChoice,
  type ProjectionSheetExportConfig,
} from './projectionSheetBridge';
import { CONTROL, FIELD } from './sheetShared';

export interface ProductionSheetControlsProps {
  readonly views: DrawingViews | null;
  readonly config: ProjectionSheetExportConfig;
  readonly onChange: (next: ProjectionSheetExportConfig) => void;
  readonly onExportPdf?: () => void;
  readonly onExportDxf?: () => void;
}

export function ProductionSheetControls({
  views,
  config,
  onChange,
  onExportPdf,
  onExportDxf,
}: ProductionSheetControlsProps) {
  const locale = useStudioLocale();
  const active = hasActiveProductionSheetFeatures(config);
  const { detailView, sectionHatchMaterial, bom } = config;
  const previewTab = config.previewTab ?? 'production';

  const toggleDetail = () => {
    if (detailView.enabled) {
      onChange({ ...config, detailView: { ...detailView, enabled: false } });
      return;
    }
    const suggested = suggestDetailViewRegion(views, detailView.parentId);
    onChange({
      ...config,
      previewTab: 'production',
      detailView: {
        ...detailView,
        enabled: true,
        ...suggested,
      },
    });
  };

  return (
    <div
      className="mt-2 flex min-w-0 flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2"
      data-production-sheet-panel="true"
      aria-label="Production Drawing Sheet Controls"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {translateDrawing(locale, 'prod.heading')}
        </span>
        {active && (
          <Badge variant="secondary" className="font-mono text-[9.5px]">
            SVG · PDF · DXF
          </Badge>
        )}
      </div>

      {/* 1. Detail View (DETAIL A · 2:1 circular crop) */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{translateDrawing(locale, 'prod.detailView', { id: detailView.id })}</span>
        <div className="flex items-center gap-1">
          {detailView.enabled && (
            <NativeSelect
              className="h-6 w-14 text-[10.5px]"
              aria-label="Detail view magnification scale"
              data-prod-detail-scale
              value={String(detailView.scale)}
              onChange={e => onChange({
                ...config,
                previewTab: 'production',
                detailView: { ...detailView, scale: Number(e.target.value) || 2 },
              })}
            >
              {PROJECTION_DETAIL_SCALES.map(s => (
                <option key={s} value={s}>{s}:1</option>
              ))}
            </NativeSelect>
          )}
          <Button
            type="button"
            size="xs"
            variant={detailView.enabled ? 'default' : 'outline'}
            aria-pressed={detailView.enabled}
            aria-label="Toggle Detail A view"
            data-prod-detail-toggle
            disabled={!views}
            onClick={toggleDetail}
          >
            {detailView.enabled
              ? `DETAIL ${detailView.id} · ${detailView.scale}:1`
              : translateDrawing(locale, 'prod.detailAction', { id: detailView.id })}
          </Button>
        </div>
      </div>

      {/* 2. ISO 128 Material Section Hatching */}
      <label className={FIELD}>
        <span>{translateDrawing(locale, 'prod.hatch')}</span>
        <NativeSelect
          className={CONTROL}
          aria-label="ISO 128 material section hatching"
          data-prod-hatch-material
          value={sectionHatchMaterial}
          onChange={e => onChange({
            ...config,
            previewTab: e.target.value !== 'none' ? 'production' : config.previewTab,
            sectionHatchMaterial: e.target.value as ProjectionHatchMaterialChoice,
          })}
        >
          {PROJECTION_HATCH_MATERIALS.map(opt => (
            <option key={opt.id} value={opt.id}>{opt.label}</option>
          ))}
        </NativeSelect>
      </label>

      {/* 3. Assembly BOM Table + Automatic Balloon Callouts */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{translateDrawing(locale, 'prod.bomAndBalloons')}</span>
        <div className="flex items-center gap-1">
          {bom.enabled && (
            <Button
              type="button"
              size="xs"
              variant={bom.showBalloons ? 'secondary' : 'outline'}
              aria-pressed={bom.showBalloons}
              aria-label="Toggle automatic balloon callouts"
              data-prod-balloons-toggle
              onClick={() => onChange({ ...config, previewTab: 'production', bom: { ...bom, showBalloons: !bom.showBalloons } })}
            >
              {translateDrawing(locale, 'prod.balloons')}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant={bom.enabled ? 'default' : 'outline'}
            aria-pressed={bom.enabled}
            aria-label="Toggle sheet BOM table"
            data-prod-bom-toggle
            disabled={!views}
            onClick={() => onChange({
              ...config,
              previewTab: !bom.enabled ? 'production' : config.previewTab,
              bom: { ...bom, enabled: !bom.enabled },
            })}
          >
            {bom.enabled ? translateDrawing(locale, 'prod.bomOn') : translateDrawing(locale, 'prod.addBom')}
          </Button>
        </div>
      </div>

      {bom.enabled && (
        <label className={FIELD}>
          <span>{translateDrawing(locale, 'prod.bomRollup')}</span>
          <NativeSelect
            className={CONTROL}
            aria-label="Sheet BOM rollup mode"
            data-prod-bom-mode
            value={bom.mode}
            onChange={e => onChange({
              ...config,
              previewTab: 'production',
              bom: { ...bom, mode: e.target.value as AssemblyBomMode },
            })}
          >
            {SDK_ASSEMBLY_BOM_MODES.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </NativeSelect>
        </label>
      )}

      {/* 4. ISO 10303-242 Semantic PMI / GD&T Feature Control Frames */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{translateDrawing(locale, 'prod.semanticPmi')}</span>
        <Button
          type="button"
          size="xs"
          variant={config.includeSemanticPmi ? 'default' : 'outline'}
          aria-pressed={Boolean(config.includeSemanticPmi)}
          aria-label="Include Semantic PMI in PDF and SVG drawing export"
          data-prod-pmi-toggle="true"
          disabled={!views}
          onClick={() => onChange({
            ...config,
            previewTab: !config.includeSemanticPmi ? 'production' : config.previewTab,
            includeSemanticPmi: !config.includeSemanticPmi,
          })}
        >
          {config.includeSemanticPmi ? translateDrawing(locale, 'prod.includeSemanticPmi') : translateDrawing(locale, 'prod.includePmi')}
        </Button>
      </div>

      {config.includeSemanticPmi && views && (
        <div
          className="flex flex-wrap items-center gap-1 rounded border border-border/60 bg-muted/20 px-1.5 py-1"
          data-prod-pmi-badges="true"
          aria-label="Active Semantic PMI GD&T Badges"
        >
          {buildSemanticPmiAnnotations(views).slice(0, 5).map((ann, idx) => (
            <Badge key={`${ann.kind}-${idx}`} variant="outline" className="font-mono text-[9px]">
              {ann.kind === 'datum'
                ? `Datum [${ann.label}]`
                : ann.kind === 'gdt'
                  ? `${ann.gdtKind.slice(0, 4).toUpperCase()} ${ann.toleranceMM}mm${ann.datumRefs?.length ? ` | ${ann.datumRefs.join('|')}` : ''}`
                  : `${ann.nominalMM}±${ann.plusToleranceMM ?? 0}`}
            </Badge>
          ))}
        </div>
      )}

      {active && (
        <div
          className="flex flex-col gap-1.5 rounded border border-border/70 bg-muted/30 px-2 py-1.5 text-[10.5px] leading-snug text-muted-foreground"
          data-prod-mode-notice="true"
        >
          <span>
            {translateDrawing(locale, 'prod.modeNotice')}
          </span>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant={previewTab === 'standard' ? 'secondary' : 'outline'}
              className={previewTab === 'standard' ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
              aria-pressed={previewTab === 'standard'}
              data-prod-return-standard="true"
              onClick={() => onChange({
                ...config,
                previewTab: 'standard',
              })}
            >
              {translateDrawing(locale, 'prod.standardSheet')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={previewTab === 'production' ? 'secondary' : 'outline'}
              className={previewTab === 'production' ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
              aria-pressed={previewTab === 'production'}
              data-prod-show-iso128="true"
              onClick={() => onChange({
                ...config,
                previewTab: 'production',
              })}
            >
              {translateDrawing(locale, 'prod.iso128Sheet')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-prod-reset-iso128="true"
              onClick={() => onChange({
                ...config,
                previewTab: 'production',
                detailView: DEFAULT_PROJECTION_DETAIL_VIEW,
                sectionHatchMaterial: 'none',
                bom: DEFAULT_PROJECTION_BOM_CONFIG,
                includeSemanticPmi: false,
              })}
            >
              {translateDrawing(locale, 'prod.resetIso128')}
            </Button>
          </div>
        </div>
      )}

      {active && (onExportPdf || onExportDxf) && (
        <div className="flex items-center gap-1 pt-0.5">
          {onExportPdf && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-prod-export-pdf
              onClick={onExportPdf}
            >
              PDF 1.4
            </Button>
          )}
          {onExportDxf && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-prod-export-dxf
              onClick={onExportDxf}
            >
              Layered DXF
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
