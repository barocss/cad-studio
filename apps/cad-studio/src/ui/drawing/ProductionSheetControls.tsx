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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SDK_ASSEMBLY_BOM_MODES } from '../../assembly/sdkAssemblyBridge';
import { useStudioT } from '../../i18n/StudioLocaleContext';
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
  /** Syncs interactive BOM table & balloons onto the active Standard Sheet without isolating the user (#1606). */
  readonly onSyncStandardBom?: (enabled: boolean, showBalloons: boolean) => void;
  readonly onExportPdf?: () => void;
  readonly onExportDxf?: () => void;
}

const HATCH_LABEL_KEY: Readonly<Partial<Record<ProjectionHatchMaterialChoice, Parameters<ReturnType<typeof useStudioT>>[0]>>> = Object.freeze({
  none: 'drawWs.prod.hatch.none',
  steel: 'drawWs.prod.hatch.steel',
  aluminum: 'drawWs.prod.hatch.aluminum',
  plastic: 'drawWs.prod.hatch.plastic',
  brass: 'drawWs.prod.hatch.brass',
});

export function ProductionSheetControls({
  views,
  config,
  onChange,
  onSyncStandardBom,
  onExportPdf,
  onExportDxf,
}: ProductionSheetControlsProps) {
  const t = useStudioT();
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
      aria-label={t('drawing.prod.panelAria')}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {t('drawing.prod.heading')}
        </span>
        {active && (
          <Badge variant="secondary" className="font-mono text-[9.5px]">
            SVG · PDF · DXF
          </Badge>
        )}
      </div>

      {/* 1. Detail View (DETAIL A · 2:1 circular crop) */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{t('drawing.prod.detailView', { id: detailView.id })}</span>
        <div className="flex items-center gap-1">
          {detailView.enabled && (
            <Select
              value={String(detailView.scale)}
              onValueChange={v => onChange({
                ...config,
                previewTab: 'production',
                detailView: { ...detailView, scale: Number(v) || 2 },
              })}
            >
              <SelectTrigger
                className="h-6 min-w-[72px] w-auto shrink-0 text-[11px]"
                aria-label={t('drawing.prod.detailScaleAria')}
                data-prod-detail-scale
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECTION_DETAIL_SCALES.map(s => (
                  <SelectItem key={s} value={String(s)} className="text-[11px]">{s}:1</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            type="button"
            size="xs"
            variant={detailView.enabled ? 'default' : 'outline'}
            aria-pressed={detailView.enabled}
            aria-label={t('drawing.prod.detailToggleAria', { id: detailView.id })}
            data-prod-detail-toggle
            disabled={!views}
            onClick={toggleDetail}
          >
            {detailView.enabled
              ? t('drawing.prod.detailActiveLabel', { id: detailView.id, scale: detailView.scale })
              : t('drawing.prod.detailAction', { id: detailView.id })}
          </Button>
        </div>
      </div>

      {/* 2. ISO 128 Material Section Hatching */}
      <label className={FIELD}>
        <span>{t('drawing.prod.hatch')}</span>
        <Select
          value={sectionHatchMaterial}
          onValueChange={v => onChange({
            ...config,
            previewTab: v !== 'none' ? 'production' : config.previewTab,
            sectionHatchMaterial: v as ProjectionHatchMaterialChoice,
          })}
        >
          <SelectTrigger
            className={CONTROL}
            aria-label={t('drawing.prod.hatchAria')}
            data-prod-hatch-material
            size="sm"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROJECTION_HATCH_MATERIALS.map(opt => {
              const key = HATCH_LABEL_KEY[opt.id];
              return <SelectItem key={opt.id} value={opt.id}>{key ? t(key) : opt.label}</SelectItem>;
            })}
          </SelectContent>
        </Select>
      </label>

      {/* 3. Assembly BOM Table + Automatic Balloon Callouts */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{t('drawing.prod.bomAndBalloons')}</span>
        <div className="flex items-center gap-1">
          {bom.enabled && (
            <Button
              type="button"
              size="xs"
              variant={bom.showBalloons ? 'secondary' : 'outline'}
              aria-pressed={bom.showBalloons}
              aria-label={t('drawing.prod.balloonsAria')}
              data-prod-balloons-toggle
              onClick={() => {
                const nextShowBalloons = !bom.showBalloons;
                onSyncStandardBom?.(bom.enabled, nextShowBalloons);
                onChange({ ...config, previewTab: onSyncStandardBom ? 'standard' : 'production', bom: { ...bom, showBalloons: nextShowBalloons } });
              }}
            >
              {t('drawing.prod.balloons')}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant={bom.enabled ? 'default' : 'outline'}
            aria-pressed={bom.enabled}
            aria-label={t('drawing.prod.bomToggleAria')}
            data-prod-bom-toggle
            disabled={!views}
            onClick={() => {
              const nextEnabled = !bom.enabled;
              onSyncStandardBom?.(nextEnabled, bom.showBalloons);
              onChange({
                ...config,
                // Keep interactive Standard Sheet active when BOM is synced onto it so dimensions, Section A–A, GD&T, and draggable BOM coexist (#1606).
                previewTab: onSyncStandardBom ? 'standard' : (nextEnabled ? 'production' : config.previewTab),
                bom: { ...bom, enabled: nextEnabled },
              });
            }}
          >
            {bom.enabled ? t('drawing.prod.bomOn') : t('drawing.prod.addBom')}
          </Button>
        </div>
      </div>

      {bom.enabled && (
        <label className={FIELD}>
          <span>{t('drawing.prod.bomRollup')}</span>
          <Select
            value={bom.mode}
            onValueChange={v => onChange({
              ...config,
              previewTab: 'production',
              bom: { ...bom, mode: v as AssemblyBomMode },
            })}
          >
            <SelectTrigger
              className={CONTROL}
              aria-label={t('drawing.prod.bomRollupAria')}
              data-prod-bom-mode
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SDK_ASSEMBLY_BOM_MODES.map(opt => (
                <SelectItem key={opt.id} value={opt.id}>
                  {opt.id === 'per-parent'
                    ? t('assemble.bom.perParent')
                    : opt.id === 'flat'
                      ? t('assemble.bom.flat')
                      : t('assemble.bom.indented')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}

      {/* 4. ISO 10303-242 Semantic PMI / GD&T Feature Control Frames */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] text-foreground">{t('drawing.prod.semanticPmi')}</span>
        <Button
          type="button"
          size="xs"
          variant={config.includeSemanticPmi ? 'default' : 'outline'}
          aria-pressed={Boolean(config.includeSemanticPmi)}
          aria-label={t('drawing.prod.pmiToggleAria')}
          data-prod-pmi-toggle="true"
          disabled={!views}
          onClick={() => onChange({
            ...config,
            previewTab: !config.includeSemanticPmi ? 'production' : config.previewTab,
            includeSemanticPmi: !config.includeSemanticPmi,
          })}
        >
          {config.includeSemanticPmi ? t('drawing.prod.includeSemanticPmi') : t('drawing.prod.includePmi')}
        </Button>
      </div>

      {config.includeSemanticPmi && views && (
        <div
          className="flex flex-wrap items-center gap-1 rounded border border-border/60 bg-muted/20 px-1.5 py-1"
          data-prod-pmi-badges="true"
          aria-label={t('drawing.prod.pmiBadgesAria')}
        >
          {buildSemanticPmiAnnotations(views).slice(0, 5).map((ann, idx) => (
            <Badge key={`${ann.kind}-${idx}`} variant="outline" className="font-mono text-[9px]">
              {ann.kind === 'datum'
                ? t('drawing.prod.datumBadge', { label: ann.label })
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
            {t('drawing.prod.modeNotice')}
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
              {t('drawing.prod.standardSheet')}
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
              {t('drawing.prod.iso128Sheet')}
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
              {t('drawing.prod.resetIso128')}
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
              {t('drawing.prod.exportPdf')}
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
              {t('drawing.prod.exportDxf')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
