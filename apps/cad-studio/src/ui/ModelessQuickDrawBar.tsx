import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Circle,
  Compass,
  Maximize2,
  Move3d,
  Orbit,
  PenTool,
  RotateCw,
  Spline,
  Square,
  Waypoints,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  parseQuickDrawHeightDraft,
  QUICK_DRAW_MIN_HEIGHT_MM,
  resolveQuickDrawHeightOnBlur,
  syncQuickDrawHeightDraft,
  type QuickDrawTool,
} from '../sketch/modelessQuickDraw';
import { useStudioT } from '../i18n/StudioLocaleContext';

interface ModelessQuickDrawBarProps {
  readonly faceLabel: string;
  readonly activeTool: QuickDrawTool | null;
  readonly hasClosedProfile: boolean;
  readonly regionCount?: number;
  readonly totalAreaMm2?: number;
  readonly heightMm: number;
  readonly onChangeHeight: (nextMm: number) => void;
  readonly onSelectTool: (tool: QuickDrawTool) => void;
  readonly onLookNormal: () => void;
  readonly onPromoteToFullSketch: () => void;
  readonly onExtrudeJoin: () => void;
  readonly onExtrudeCut: () => void;
  readonly onRevolve: () => void;
  readonly onLaunchFullExtrudeHandle: () => void;
  readonly onCancel: () => void;
}

/**
 * Compact floating Modeless On-Plane Quick Draw bar (#186 Wave 4 S3, #198):
 * Keeps the 3D perspective camera untouched while sketching directly on any planar face,
 * offers Rect / Circle / Line-Polyline / 3-Pt Arc / Center Arc, optional `N` normal snap,
 * 1-click Promote to Full 2D Sketch preserving exact sketch geometry, and surfaces region
 * confirmation + instant Extrude Join / Cut / Revolve / 3D Handle actions (1-step ⌘Z Undo).
 */
export const ModelessQuickDrawBar = memo(function ModelessQuickDrawBar({
  faceLabel,
  activeTool,
  hasClosedProfile,
  regionCount = 0,
  totalAreaMm2 = 0,
  heightMm,
  onChangeHeight,
  onSelectTool,
  onLookNormal,
  onPromoteToFullSketch,
  onExtrudeJoin,
  onExtrudeCut,
  onRevolve,
  onLaunchFullExtrudeHandle,
  onCancel,
}: ModelessQuickDrawBarProps) {
  const t = useStudioT();
  const [heightDraft, setHeightDraft] = useState(String(heightMm));
  const heightFocusedRef = useRef(false);

  useEffect(() => {
    setHeightDraft(prev => syncQuickDrawHeightDraft(prev, heightMm, heightFocusedRef.current));
  }, [heightMm]);

  const parsedHeightDraft = parseQuickDrawHeightDraft(heightDraft);
  const isHeightDraftInvalid = parsedHeightDraft === null;

  const handleHeightChange = (raw: string) => {
    setHeightDraft(raw);
    const parsed = parseQuickDrawHeightDraft(raw);
    if (parsed !== null) {
      onChangeHeight(parsed);
    }
  };

  const handleHeightBlur = () => {
    heightFocusedRef.current = false;
    setHeightDraft(prev => resolveQuickDrawHeightOnBlur(prev, heightMm));
  };

  const toolClass = (tool: QuickDrawTool) =>
    'h-7 gap-1 px-2 text-[12px] font-medium ' +
    (activeTool === tool
      ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
      : 'text-muted-foreground');

  return (
    <div
      role="toolbar"
      aria-label={t('quickDraw.barAria')}
      data-modeless-quick-draw-bar="true"
      data-quick-draw-has-profile={hasClosedProfile ? 'true' : 'false'}
      data-quick-draw-region-count={String(regionCount)}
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

        {/* 5-tool quick switcher: Rect (R) / Circle (C) / Line-Poly (L) / 3-Pt Arc (A) / Center Arc (Q) */}
        <div className="flex items-center gap-1" role="group" aria-label={t('quickDraw.toolsAria')}>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'rectangle' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'rectangle'}
            data-quick-draw-tool="rectangle"
            className={toolClass('rectangle')}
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
            className={toolClass('circle')}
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
            className={toolClass('polygon')}
            onClick={() => onSelectTool('polygon')}
          >
            <Spline className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolLine')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'arc' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'arc'}
            data-quick-draw-tool="arc"
            className={toolClass('arc')}
            onClick={() => onSelectTool('arc')}
          >
            <Waypoints className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolArc')}</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTool === 'carc' ? 'secondary' : 'outline'}
            aria-pressed={activeTool === 'carc'}
            data-quick-draw-tool="carc"
            className={toolClass('carc')}
            onClick={() => onSelectTool('carc')}
          >
            <Orbit className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('quickDraw.toolCenterArc')}</span>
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

        {/* Promote to Full 2D Sketch preserving exact sketch geometry (#198) */}
        <Button
          type="button"
          size="xs"
          variant="outline"
          title={t('quickDraw.promoteFullSketchTip')}
          data-quick-draw-promote="true"
          className="h-7 gap-1 border-primary/50 px-2 text-[12px] font-medium text-[var(--studio-accent-text)]"
          onClick={onPromoteToFullSketch}
        >
          <Maximize2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('quickDraw.promoteFullSketch')}</span>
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
          {regionCount > 0 && (
            <span
              data-quick-draw-region-badge="true"
              className="inline-flex items-center rounded border border-primary/60 bg-primary/15 px-2 py-0.5 text-[12px] font-medium text-[var(--studio-accent-text)] [font-family:var(--mono)]"
            >
              {t('quickDraw.regionBadge', {
                count: String(regionCount),
                area: String(Math.round(totalAreaMm2)),
              })}
            </span>
          )}
          <label className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <span>{t('quickDraw.heightLabel')}</span>
            <Input
              type="number"
              min={QUICK_DRAW_MIN_HEIGHT_MM}
              step={0.1}
              value={heightDraft}
              aria-label={t('quickDraw.heightLabel')}
              aria-invalid={isHeightDraftInvalid || undefined}
              data-quick-draw-height="true"
              className={`h-7! w-16 px-1.5! text-right text-[12px]! [font-family:var(--mono)] ${
                isHeightDraftInvalid ? 'border-destructive focus-visible:ring-destructive' : ''
              }`}
              onFocus={() => {
                heightFocusedRef.current = true;
              }}
              onBlur={handleHeightBlur}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') {
                  e.preventDefault();
                  e.stopPropagation();
                  const parsed = parseQuickDrawHeightDraft(heightDraft);
                  if (parsed !== null) {
                    onChangeHeight(parsed);
                    onExtrudeJoin();
                  }
                } else if (e.key === 'Escape' || e.code === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCancel();
                }
              }}
              onChange={e => handleHeightChange(e.target.value)}
            />
            <span className="text-[11px] [font-family:var(--mono)]">mm</span>
          </label>
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={isHeightDraftInvalid}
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
            disabled={isHeightDraftInvalid}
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
