// ISO 128-24 Break View UI wired directly to `@barocss/cad-projection/break-view`
// (`applyBreakViewToDocument`) for live Drawing SVG preview, Vector PDF 1.4, and Layered DXF export.
import type { DrawingViews, SheetViewId } from '@barocss/cad-model/drawing';
import type { BreakLineStyle, BreakOrientation } from '@barocss/cad-projection/break-view';
import { Badge } from '@/components/ui/badge';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../../i18n/studioI18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DEFAULT_PROJECTION_BREAK_VIEW,
  PROJECTION_BREAK_ORIENTATIONS,
  PROJECTION_BREAK_STYLES,
  suggestBreakViewRange,
  validateBreakViewConfig,
  type ProjectionBreakViewConfig,
} from './projectionSheetBridge';
import { CONTROL, FIELD } from './sheetShared';

const BREAK_VIEW_TARGETS: readonly { readonly id: SheetViewId; readonly labelKey: StudioMessageKey }[] = Object.freeze([
  Object.freeze({ id: 'front', labelKey: 'drawing.breakView.viewFront' }),
  Object.freeze({ id: 'top', labelKey: 'drawing.breakView.viewTop' }),
  Object.freeze({ id: 'right', labelKey: 'drawing.breakView.viewRight' }),
]);

export interface BreakViewControlProps {
  readonly views: DrawingViews | null;
  readonly value: ProjectionBreakViewConfig;
  readonly onChange: (next: ProjectionBreakViewConfig) => void;
  readonly onExportPdf?: () => void;
  readonly onExportDxf?: () => void;
}

export function BreakViewControl({
  views,
  value,
  onChange,
  onExportPdf,
  onExportDxf,
}: BreakViewControlProps) {
  const validationError = validateBreakViewConfig(value);

  const t = useStudioT();
  const toggleEnabled = () => {
    if (value.enabled) {
      onChange({ ...value, enabled: false });
      return;
    }
    const needsRange = !(value.end > value.start) || !(value.gap < value.end - value.start);
    const suggested = needsRange ? suggestBreakViewRange(views, value.viewId, value.orientation) : null;
    onChange({
      ...value,
      enabled: true,
      ...(suggested ?? {}),
    });
  };

  const changeOrientation = (orientation: BreakOrientation) => {
    const suggested = suggestBreakViewRange(views, value.viewId, orientation);
    onChange({
      ...value,
      orientation,
      ...suggested,
    });
  };

  const changeView = (viewId: SheetViewId) => {
    const suggested = suggestBreakViewRange(views, viewId, value.orientation);
    onChange({
      ...value,
      viewId,
      ...suggested,
    });
  };

  const updateNumber = (key: 'start' | 'end' | 'gap', raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    onChange({ ...value, [key]: num });
  };

  return (
    <div
      className="mt-2 flex min-w-0 flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2"
      data-break-view-panel="true"
      aria-label={t('drawBreak.panelAria')}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
          {t('drawing.breakView.heading')}
        </span>
        <div className="flex items-center gap-1">
          {value.enabled && (
            <Badge variant={validationError ? 'destructive' : 'secondary'} className="font-mono text-[9.5px]">
              {validationError ? t('drawing.breakView.invalid') : t(`drawBreak.style.${value.style}` as StudioMessageKey)}
            </Badge>
          )}
          <Button
            type="button"
            size="xs"
            variant={value.enabled ? 'default' : 'outline'}
            aria-pressed={value.enabled}
            aria-label={t('drawBreak.toggleAria')}
            data-break-view-toggle
            disabled={!views}
            onClick={toggleEnabled}
          >
            {value.enabled ? t('drawing.breakView.enabled') : t('drawing.breakView.enable')}
          </Button>
        </div>
      </div>

      {value.enabled && (
        <div className="flex min-w-0 flex-col gap-1.5 pt-0.5">
          <label className={FIELD}>
            <span>{t('drawing.breakView.view')}</span>
            <Select
              value={value.viewId}
              onValueChange={v => changeView(v as SheetViewId)}
            >
              <SelectTrigger
                className={CONTROL}
                aria-label={t('drawBreak.targetAria')}
                data-break-view-target
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BREAK_VIEW_TARGETS.map(opt => (
                  <SelectItem key={opt.id} value={opt.id}>{t(opt.labelKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className={FIELD}>
            <span>{t('drawing.breakView.orientation')}</span>
            <Select
              value={value.orientation}
              onValueChange={v => changeOrientation(v as BreakOrientation)}
            >
              <SelectTrigger
                className={CONTROL}
                aria-label={t('drawBreak.orientationAria')}
                data-break-view-orientation
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECTION_BREAK_ORIENTATIONS.map(opt => (
                  <SelectItem key={opt.id} value={opt.id}>{t(`drawBreak.orient.${opt.id}` as StudioMessageKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className={FIELD}>
            <span>{t('drawing.breakView.isoStyle')}</span>
            <Select
              value={value.style}
              onValueChange={v => onChange({ ...value, style: v as BreakLineStyle })}
            >
              <SelectTrigger
                className={CONTROL}
                aria-label={t('drawBreak.styleAria')}
                data-break-view-style
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECTION_BREAK_STYLES.map(opt => (
                  <SelectItem key={opt.id} value={opt.id}>{t(`drawBreak.style.${opt.id}` as StudioMessageKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-3 gap-1">
            <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-muted-foreground">
              <span>{t('drawing.breakView.startMm')}</span>
              <Input
                type="number"
                step="0.5"
                aria-label={t('drawBreak.startAria')}
                data-break-view-start
                value={value.start}
                onChange={e => updateNumber('start', e.target.value)}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-muted-foreground">
              <span>{t('drawing.breakView.endMm')}</span>
              <Input
                type="number"
                step="0.5"
                aria-label={t('drawBreak.endAria')}
                data-break-view-end
                value={value.end}
                onChange={e => updateNumber('end', e.target.value)}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-muted-foreground">
              <span>{t('drawing.breakView.gapMm')}</span>
              <Input
                type="number"
                step="0.5"
                min="0"
                aria-label={t('drawBreak.gapAria')}
                data-break-view-gap
                value={value.gap}
                onChange={e => updateNumber('gap', e.target.value)}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {validationError && (
            <div className="rounded bg-destructive/15 px-1.5 py-1 text-[10px] text-destructive" role="alert">
              {validationError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {onExportPdf && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={Boolean(validationError) || !views}
                data-break-view-export-pdf
                onClick={onExportPdf}
              >
                PDF 1.4
              </Button>
            )}
            {onExportDxf && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={Boolean(validationError) || !views}
                data-break-view-export-dxf
                onClick={onExportDxf}
              >
                DXF
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                const suggested = suggestBreakViewRange(views, value.viewId, value.orientation);
                onChange({ ...DEFAULT_PROJECTION_BREAK_VIEW, enabled: true, viewId: value.viewId, orientation: value.orientation, ...suggested });
              }}
            >
              {t('drawing.breakView.autoFit')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
