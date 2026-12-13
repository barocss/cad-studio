import { memo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Circle,
  Compass,
  Move3d,
  PenTool,
  RotateCw,
  Spline,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { QuickDrawTool } from '../sketch/modelessQuickDraw';
import { useStudioT } from '../i18n/StudioLocaleContext';

interface ModelessQuickDrawBarProps {
  readonly faceLabel: string;
  readonly activeTool: QuickDrawTool;
  readonly hasClosedProfile: boolean;
  readonly heightMm: number;
  readonly onChangeHeight: (nextMm: number) => void;
  readonly onSelectTool: (tool: QuickDrawTool) => void;
  readonly onLookNormal: () => void;
  readonly onExtrudeJoin: () => void;
  readonly onExtrudeCut: () => void;
  readonly onRevolve: () => void;
  readonly onLaunchFullExtrudeHandle: () => void;
  readonly onCancel: () => void;
}

/**
 * Compact floating Modeless On-Plane Quick Draw bar (#186 Wave 4 S3):
 * Keeps the 3D perspective camera untouched while sketching directly on any planar face,
 * offers optional `N` normal snap, and surfaces instant Extrude Join / Cut / Revolve / 3D Handle
 * actions the moment a closed shape is drawn (1-step ⌘Z Undo for sketch + solid).
 */
export const ModelessQuickDrawBar = memo(function ModelessQuickDrawBar({
  faceLabel,
  activeTool,
  hasClosedProfile,
  heightMm,
  onChangeHeight,
  onSelectTool,
  onLookNormal,
  onExtrudeJoin,
  onExtrudeCut,
  onRevolve,
  onLaunchFullExtrudeHandle,
  onCancel,
}: ModelessQuickDrawBarProps) {
  const t = useStudioT();
  const [heightDraft, setHeightDraft] = useState(String(heightMm));

  const handleHeightChange = (raw: string) => {
    setHeightDraft(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0.1) {
      onChangeHeight(parsed);
    }
  };

  return (
    <div
      role="toolbar"
      aria-label={t('quickDraw.barAria')}
      data-modeless-quick-draw-bar="true"
      data-quick-draw-has-profile={hasClosedProfile ? 'true' : 'false'}
      className="pointer-events-auto absolute top-14 left-1/2 z-30 flex -translate-x-1/2 flex-col gap-1.5 rounded-lg border border-primary/50 bg-[var(--studio-surface)]/95 px-3 py-2 shadow-xl backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 pr-1 text-[12.5px] font-semibold text-[var(--studio-accent-text)]">
          <PenTool className="size-4 shrink-0" aria-hidden="true" />
          <span>{t('quickDraw.title')}</span>
          <span className="rounded border border-border/70 bg-background/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {faceLabel}
          </span>
        </span>

        {/* 3-tool quick switcher: Rect (R) / Circle (C) / Line (L) */}
        <div className="flex items-center gap-1" role="group" aria-label={t('quickDraw.toolsAria')}>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'rectangle' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'rectangle'}
            data-quick-draw-tool="rectangle"
            className={
              'h-7 gap-1 px-2 text-[12px] font-medium ' +
              (activeTool === 'rectangle'
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            onClick={() => onSelectTool('rectangle')}
          >
            <Square className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolRect')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'circle' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'circle'}
            data-quick-draw-tool="circle"
            className={
              'h-7 gap-1 px-2 text-[12px] font-medium ' +
              (activeTool === 'circle'
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            onClick={() => onSelectTool('circle')}
          >
            <Circle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolCircle')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'polygon' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'polygon'}
            data-quick-draw-tool="polygon"
            className={
              'h-7 gap-1 px-2 text-[12px] font-medium ' +
              (activeTool === 'polygon'
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            onClick={() => onSelectTool('polygon')}
          >
            <Spline className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolLine')}</span>
          </Button>
        </div>

        {/* Optional N normal-to-plane snap */}
        <Button
          type="button"
          size="xs"
          variant="outline"
          data-quick-draw-normal="true"
          className="h-7 gap-1 px-2 text-[12px] text-foreground"
          onClick={onLookNormal}
        >
          <Compass className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('quickDraw.lookNormal')}</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label={t('quickDraw.cancel')}
          data-quick-draw-cancel="true"
          onClick={onCancel}
        >
          <X className="size-4 shrink-0" aria-hidden="true" />
        </Button>
      </div>

      {hasClosedProfile ? (
        <div
          className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5"
          data-quick-draw-solid-actions="true"
        >
          <label className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <span>{t('quickDraw.heightLabel')}</span>
            <Input
              type="number"
              min={0.5}
              step={1}
              value={heightDraft}
              aria-label={t('quickDraw.heightLabel')}
              data-quick-draw-height="true"
              className="h-7! w-16 px-1.5! text-right text-[12px]! [font-family:var(--mono)]"
              onChange={e => handleHeightChange(e.target.value)}
            />
            <span className="text-[11px] [font-family:var(--mono)]">mm</span>
          </label>
          <Button
            type="button"
            size="xs"
            variant="default"
            data-quick-draw-join="true"
            className="h-7 gap-1 px-2.5 text-[12px]"
            onClick={onExtrudeJoin}
          >
            <ArrowUpFromLine className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.extrudeJoin')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-quick-draw-cut="true"
            className="h-7 gap-1 border border-primary/50 px-2.5 text-[12px]"
            onClick={onExtrudeCut}
          >
            <ArrowDownToLine className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.extrudeCut')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-quick-draw-revolve="true"
            className="h-7 gap-1 px-2 text-[12px]"
            onClick={onRevolve}
          >
            <RotateCw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.revolve')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-quick-draw-handle="true"
            className="h-7 gap-1 px-2 text-[12px]"
            onClick={onLaunchFullExtrudeHandle}
          >
            <Move3d className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.dragHandle')}</span>
          </Button>
        </div>
      ) : (
        <p className="m-0 text-[12px] text-muted-foreground" data-quick-draw-hint="true">
          {t('quickDraw.drawHint')}
        </p>
      )}
    </div>
  );
});
