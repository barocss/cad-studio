import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  computeErrorBoxMaxHeightPx,
  ERROR_BOX_FOOTER_GAP_PX,
  getSheetPopoverZIndex,
  GUIDANCE_POPOVER_Z_INDEX,
  isPopoverAboveToolPanel,
  resolveSheetFloatingRect,
  TOOL_PANEL_Z_INDEX,
} from '../sheet/sheetOverlayLayering';
import type { CornerReliefStyle } from '@barocss/cad-sheet';
import { Badge } from '@/components/ui/badge';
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
import { NumericDraftInput } from './NumericDraftInput';
import {
  CONTOUR_PROFILE_PRESETS,
  CORNER_RELIEF_STYLE_OPTIONS,
  evaluateSheetReliefAndFlange,
  SHEET_RELIEF_FLANGE_DEFAULTS,
  type ContourProfilePresetId,
} from './sheetCornerReliefPanelModel';

export function SheetCornerReliefSection() {
  const t = useStudioT();
  const [reliefStyle, setReliefStyle] = useState<CornerReliefStyle>(
    SHEET_RELIEF_FLANGE_DEFAULTS.reliefStyle,
  );
  const [profileId, setProfileId] = useState<ContourProfilePresetId>(
    SHEET_RELIEF_FLANGE_DEFAULTS.profileId,
  );
  const [thicknessMM, setThicknessMM] = useState(
    SHEET_RELIEF_FLANGE_DEFAULTS.thicknessMM,
  );
  const [bendRadiusMM, setBendRadiusMM] = useState(
    SHEET_RELIEF_FLANGE_DEFAULTS.bendRadiusMM,
  );

  const res = useMemo(
    () => {
      const base = evaluateSheetReliefAndFlange({
        reliefStyle,
        profileId,
        thicknessMM,
        bendRadiusMM,
      });
      if (!base.valid || !base.contourSection) return base;
      const localizedStyle = t(`sheet.relief.style.${reliefStyle}` as StudioI18nKey);
      return evaluateSheetReliefAndFlange({
        reliefStyle,
        profileId,
        thicknessMM,
        bendRadiusMM,
        svgLabels: {
          title: t('sheet.relief.svgTitle', { style: localizedStyle }),
          blank: t('sheet.relief.svgBlank', { size: base.recommendedSizeMM.toFixed(1) }),
          contour: t('sheet.relief.svgContour', { count: base.contourSection.bends.length }),
          legend: t('sheet.relief.svgLegend'),
        },
      });
    },
    [reliefStyle, profileId, thicknessMM, bendRadiusMM, t],
  );

  const svgUri = useMemo(
    () =>
      res.previewSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.previewSvg)}`
        : '',
    [res.previewSvg],
  );

  const sheetLayerMeta = useMemo(() => {
    const popoverZ = getSheetPopoverZIndex();
    const abovePanel = isPopoverAboveToolPanel(popoverZ, TOOL_PANEL_Z_INDEX);
    const errorMaxH = computeErrorBoxMaxHeightPx(540, 48);
    const safePreviewRect = resolveSheetFloatingRect(
      { top: 72, left: 200, width: 260, height: 180 },
      {
        viewportWidth: 1280,
        viewportHeight: 800,
        recoveryBadgeRightPx: 140,
        recoveryBadgeBottomPx: 44,
        viewCubeReservePx: 140,
        footerReservePx: 56 + ERROR_BOX_FOOTER_GAP_PX,
      },
    );
    return { popoverZ: Math.max(popoverZ, GUIDANCE_POPOVER_Z_INDEX), abovePanel, errorMaxH, safePreviewRect };
  }, []);

  return (
    <div className="flex flex-col gap-2.5" data-sheet-corner-relief-section="true"
      data-sheet-panel-z={TOOL_PANEL_Z_INDEX}
      data-sheet-popover-z={sheetLayerMeta.popoverZ}
      data-sheet-popover-above={sheetLayerMeta.abovePanel ? 'true' : 'false'}
      data-sheet-error-max-h={sheetLayerMeta.errorMaxH}
      data-sheet-safe-left={sheetLayerMeta.safePreviewRect.left}>
      <InspectorSection
        title={t('sheet.relief.title')}
        meta={
          res.valid &&
          res.contourSection && (
            <Badge variant="secondary" className="font-mono text-[10px]">
              {t('sheet.relief.badge', {
                bends: res.contourSection.bends.length,
                pts: res.reliefLoopPointCount,
              })}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheet.relief.styleLabel')}</span>
              <Select
                value={reliefStyle}
                onValueChange={(v) => setReliefStyle(v as CornerReliefStyle)}
              >
                <SelectTrigger aria-label={t('sheet.relief.styleAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CORNER_RELIEF_STYLE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {t(`sheet.relief.style.${opt.id}` as StudioI18nKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheet.relief.profileLabel')}</span>
              <Select
                value={profileId}
                onValueChange={(v) => setProfileId(v as ContourProfilePresetId)}
              >
                <SelectTrigger aria-label={t('sheet.relief.profileAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONTOUR_PROFILE_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {t(`sheet.relief.profile.${p.id}` as StudioI18nKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheet.relief.thicknessLabel')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheet.relief.thicknessLabel')}
                rule={{ min: 0.5, max: 6, step: 0.5 }}
                value={thicknessMM}
                onCommit={setThicknessMM}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheet.relief.bendRadiusLabel')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheet.relief.bendRadiusLabel')}
                rule={{ min: 0.5, max: 10, step: 0.5 }}
                value={bendRadiusMM}
                onCommit={setBendRadiusMM}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid && res.singleRelief && res.contourSection ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('sheet.relief.minSize')}
                  value={`${res.recommendedSizeMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('sheet.relief.cutoutArea')}
                  value={`${res.totalCutoutAreaMM2.toFixed(1)} mm²`}
                />
                <MetricCard
                  label={t('sheet.relief.contourSegs')}
                  value={t('sheet.relief.contourSegsValue', { count: res.contourSection.segments.length })}
                />
                <MetricCard
                  label={t('sheet.relief.cutLength')}
                  value={`${res.singleRelief.cutLengthMM.toFixed(1)} mm`}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('sheet.relief.previewAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('sheet.relief.evalFailed')}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
