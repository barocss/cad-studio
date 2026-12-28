import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { CornerReliefStyle } from '@barocss/cad-sheet';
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
import { StatusBanner } from '@/components/ui/panel';
import { NumericDraftInput } from './NumericDraftInput';
import type { ActiveSheetMetalSyncParams } from './sheetFormingPanelModel';
import {
  CORNER_RELIEF_STYLE_OPTIONS,
  LIVE_SHEET_NEST_DEFAULTS,
  SHEET_STOCK_PRESETS,
  evaluateLiveSheetNest,
  getSheetStockPreset,
  type SheetStockPresetId,
} from './liveSheetNestPanelModel';

function downloadDxfText(filename: string, text: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([text], { type: 'application/dxf;charset=ascii' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface LiveSheetNestSectionProps {
  readonly sheetWidthMM?: number;
  readonly sheetHeightMM?: number;
  readonly partWidthMM?: number;
  readonly partHeightMM?: number;
  readonly thicknessMM?: number;
  readonly bendRadiusMM?: number;
  readonly onSheetWidthChange?: (w: number) => void;
  readonly onSheetHeightChange?: (h: number) => void;
  readonly onPartWidthChange?: (w: number) => void;
  readonly onPartHeightChange?: (h: number) => void;
  readonly onSyncFromModel?: () => void;
  readonly syncNotice?: 'synced' | 'none' | null;
  readonly syncedModel?: ActiveSheetMetalSyncParams | null;
}

export function LiveSheetNestSection({
  sheetWidthMM,
  sheetHeightMM,
  partWidthMM,
  partHeightMM,
  thicknessMM,
  bendRadiusMM,
  onSheetWidthChange,
  onSheetHeightChange,
  onPartWidthChange,
  onPartHeightChange,
  onSyncFromModel,
  syncNotice,
  syncedModel,
}: LiveSheetNestSectionProps = {}) {
  const t = useStudioT();
  const [stockId, setStockId] = useState<SheetStockPresetId>(
    LIVE_SHEET_NEST_DEFAULTS.stockId,
  );
  const [localSheetW, setLocalSheetW] = useState<number>(600);
  const [localSheetH, setLocalSheetH] = useState<number>(400);
  const [localPartW, setLocalPartW] = useState<number>(180);
  const [localPartH, setLocalPartH] = useState<number>(130);
  const effSheetW = sheetWidthMM ?? localSheetW;
  const effSheetH = sheetHeightMM ?? localSheetH;
  const effPartW = partWidthMM ?? localPartW;
  const effPartH = partHeightMM ?? localPartH;
  const setEffSheetW = onSheetWidthChange ?? setLocalSheetW;
  const setEffSheetH = onSheetHeightChange ?? setLocalSheetH;
  const setEffPartW = onPartWidthChange ?? setLocalPartW;
  const setEffPartH = onPartHeightChange ?? setLocalPartH;

  const [batchMultiplier, setBatchMultiplier] = useState<number>(
    LIVE_SHEET_NEST_DEFAULTS.batchMultiplier,
  );
  const [kerfMM, setKerfMM] = useState<number>(LIVE_SHEET_NEST_DEFAULTS.kerfMM);
  const [partGapMM, setPartGapMM] = useState<number>(
    LIVE_SHEET_NEST_DEFAULTS.partGapMM,
  );
  const [grainLocked, setGrainLocked] = useState<boolean>(
    LIVE_SHEET_NEST_DEFAULTS.grainLocked,
  );
  const [reliefStyle, setReliefStyle] = useState<CornerReliefStyle>(
    LIVE_SHEET_NEST_DEFAULTS.reliefStyle,
  );

  const res = useMemo(
    () =>
      evaluateLiveSheetNest({
        stockId,
        sheetWidthMM: effSheetW,
        sheetHeightMM: effSheetH,
        partWidthMM: effPartW,
        partHeightMM: effPartH,
        batchMultiplier,
        kerfMM,
        partGapMM,
        grainLocked,
        reliefStyle,
        thicknessMM: thicknessMM ?? LIVE_SHEET_NEST_DEFAULTS.thicknessMM,
        bendRadiusMM: bendRadiusMM ?? LIVE_SHEET_NEST_DEFAULTS.bendRadiusMM,
      }),
    [stockId, effSheetW, effSheetH, effPartW, effPartH, batchMultiplier, kerfMM, partGapMM, grainLocked, reliefStyle, thicknessMM, bendRadiusMM],
  );

  const svgUri = useMemo(
    () =>
      res.sheetSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.sheetSvg)}`
        : '',
    [res.sheetSvg],
  );

  return (
    <div className="flex flex-col gap-2.5" data-live-sheet-nest-section="true">
      <InspectorSection
        title={t('sheetNest.title')}
        meta={
          <Badge variant="secondary" className="font-mono text-[10px]">
            {t('sheetNest.badge.util', { pct: res.utilizationPct.toFixed(1) })}
          </Badge>
        }
      >
        <div className="flex flex-col gap-1.5">
          {onSyncFromModel && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={onSyncFromModel}
              className="w-full"
              data-cad-action="sheet-nest-sync-active-body"
            >
              {t('sheetLab.syncFromModelBtn')}
            </Button>
          )}
          {syncNotice === 'synced' && syncedModel && (
            <StatusBanner tone="ok" className="text-[11px]">
              {t('sheetLab.syncSuccess', {
                name: syncedModel.sourceName,
                w: syncedModel.widthMM,
                h: syncedModel.heightMM,
                t: syncedModel.thicknessMM,
                r: syncedModel.bendRadiusMM,
                k: syncedModel.kFactor.toFixed(3),
              })}
            </StatusBanner>
          )}
          {syncNotice === 'none' && (
            <StatusBanner tone="warn" className="text-[11px]">
              {t('sheetLab.syncNoSheetBody')}
            </StatusBanner>
          )}
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetNest.field.stock')}</span>
            <Select
              value={stockId}
              onValueChange={(v) => {
                const nextId = v as SheetStockPresetId;
                setStockId(nextId);
                const presetMeta = getSheetStockPreset(nextId);
                setEffSheetW(presetMeta.widthMM);
                setEffSheetH(presetMeta.heightMM);
              }}
            >
              <SelectTrigger aria-label={t('sheetNest.aria.stock')} className="h-7 w-full text-[11px]" data-cad-field="sheet-nest-stock">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHEET_STOCK_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.sheetWidth')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.sheetWidth')}
                rule={{ min: 50 }}
                value={effSheetW}
                onCommit={setEffSheetW}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'sheet-nest-sheet-w' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.sheetHeight')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.sheetHeight')}
                rule={{ min: 50 }}
                value={effSheetH}
                onCommit={setEffSheetH}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'sheet-nest-sheet-h' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.partWidth')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.partWidth')}
                rule={{ min: 10 }}
                value={effPartW}
                onCommit={setEffPartW}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'sheet-nest-part-w' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetLab.nest.partHeight')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetLab.nest.partHeight')}
                rule={{ min: 10 }}
                value={effPartH}
                onCommit={setEffPartH}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'sheet-nest-part-h' }}
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetNest.field.kitQty')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetNest.field.kitQty')}
                rule={{ min: 1, max: 8, step: 1 }}
                value={batchMultiplier}
                onCommit={(v) => setBatchMultiplier(Math.round(v))}
                className="h-6 px-1.5 font-mono text-[11px]"
                dataAttr={{ 'data-cad-field': 'sheet-nest-qty' }}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetNest.field.gap')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetNest.field.gap')}
                rule={{ min: 1, max: 20, step: 1 }}
                value={partGapMM}
                onCommit={setPartGapMM}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetNest.field.kerf')}</span>
              <NumericDraftInput
                commitOnChange
                ariaLabel={t('sheetNest.field.kerf')}
                rule={{ min: 0.05, max: 2, step: 0.05 }}
                value={kerfMM}
                onCommit={setKerfMM}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('sheetNest.field.cornerRelief')}</span>
              <Select
                value={reliefStyle}
                onValueChange={(v) => setReliefStyle(v as CornerReliefStyle)}
              >
                <SelectTrigger aria-label={t('sheetNest.aria.cornerRelief')} className="h-6 w-full text-[10.5px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CORNER_RELIEF_STYLE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <div className="flex items-end">
              <Button
                type="button"
                size="xs"
                variant={grainLocked ? 'secondary' : 'outline'}
                onClick={() => setGrainLocked((v) => !v)}
                className="h-6 w-full"
              >
                {grainLocked ? t('sheetNest.grainLock') : t('sheetNest.grainFree')}
              </Button>
            </div>
          </div>

          {svgUri && (
            <div className="overflow-hidden rounded-md border border-[var(--line-soft)] bg-[#0f172a]">
              <img
                src={svgUri}
                alt={t('sheetNest.imgAlt', { pct: res.utilizationPct.toFixed(1) })}
                className="block h-auto w-full"
              />
            </div>
          )}

          <MetricGrid>
            <MetricCard
              label={t('sheetNest.metric.placedSheets')}
              value={t('sheetNest.value.placedSheets', { placed: res.placedCount, sheets: res.sheetCount })}
            />
            <MetricCard
              label={t('sheetNest.metric.cutPierces')}
              value={t('sheetNest.value.cutPierces', { meters: res.totalCutLengthM.toFixed(1), pierces: res.totalPierces })}
            />
            <MetricCard
              label={t('sheetNest.metric.minRelief')}
              value={`${res.reliefMinSizeMM.toFixed(1)} mm`}
            />
            <MetricCard
              label={t('sheetNest.metric.scrapShare')}
              value={`${res.scrapPct.toFixed(1)}%`}
            />
          </MetricGrid>

          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={!res.valid || !res.sheetDxf}
            onClick={() =>
              downloadDxfText(`nested-${stockId}.dxf`, res.sheetDxf)
            }
            className="w-full"
            data-cad-action="download-nested-dxf"
          >
            {t('sheetNest.exportDxf')}
          </Button>

          {res.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10.5px] text-destructive"
            >
              {res.error}
            </div>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
