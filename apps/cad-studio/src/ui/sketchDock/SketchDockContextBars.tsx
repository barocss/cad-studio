import type { SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import type { CanvasVectorTool } from '../../sketch/canvasVectorNetwork';
import type {
  FloatingConstraintAction,
  ModifyInlinePillKind,
} from '../../sketch/sketchToolDockModel';
import type {
  AdaptiveConstraintEvaluation,
  AdaptiveConstraintId,
  ConstraintConflictAlternative,
} from '../../sketch/constraintContextBar';
import {
  canCloseActiveOpenSketchChain,
  hasActiveOpenSketchChain,
} from '../../sketch/sketchUxV2';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import {
  ACTIVE_SEG_CLS,
  IDLE_SEG_CLS,
  type SketchDockFlyoutId,
} from './sketchDockHelpers';

export interface SketchDockContextBarsProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly activeModifyPill: ModifyInlinePillKind;
  readonly openFlyout: SketchDockFlyoutId;
  readonly regularPolygonSides: number;
  readonly onChangeRegularPolygonSides?: (sides: number) => void;
  readonly onInsertRegularPolygon?: (sides?: number) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onFinishOpenChain?: () => void;
  readonly onCloseOpenChain?: () => void;
  readonly adaptiveConstraints: AdaptiveConstraintEvaluation;
  readonly constraintConflict: {
    readonly reason: string;
    readonly conflictIds: readonly string[];
    readonly conflictLabels: readonly string[];
    readonly alternative: ConstraintConflictAlternative;
  } | null;
  readonly onApplyConstraintAlternative?: (alternative: ConstraintConflictAlternative) => void;
  readonly onDismissConstraintConflict?: () => void;
  readonly onApplyAdaptiveConstraint?: (constraintId: AdaptiveConstraintId) => void;
  readonly onApplyFloatingConstraint?: (action: FloatingConstraintAction) => void;
  readonly inkBeautifyEnabled: boolean;
  readonly onToggleInkBeautify?: () => void;
}

export function SketchDockContextBars({
  sketch,
  activeCanvasMode,
  activeModifyPill,
  openFlyout,
  regularPolygonSides,
  onChangeRegularPolygonSides,
  onInsertRegularPolygon,
  onChangeCanvasMode,
  onFinishOpenChain,
  onCloseOpenChain,
  adaptiveConstraints,
  constraintConflict,
  onApplyConstraintAlternative,
  onDismissConstraintConflict,
  onApplyAdaptiveConstraint,
  onApplyFloatingConstraint,
  inkBeautifyEnabled,
  onToggleInkBeautify,
}: SketchDockContextBarsProps) {
  const t = useStudioT();

  return (
    <>
      {/* Regular Polygon Inline Option Pill (Sides 3–64 + Click-Drag / Origin Insert — #639) */}
      {activeCanvasMode === 'regular-polygon' && activeModifyPill === null && openFlyout === null && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-2 rounded-full border border-primary/50 bg-popover/96 px-3 py-1 text-[12px] shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.shape.regularPolygon')}
          data-sketch-regular-polygon-bar="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <label className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
            <span>{t('sketch.regularPolygon.sides')}</span>
            <Input
              type="number"
              min={3}
              max={64}
              step={1}
              aria-label={t('sketch.regularPolygon.sidesAria')}
              data-regular-polygon-sides-input="true"
              value={regularPolygonSides}
              className="h-6 w-14 px-1.5 font-mono text-[12px]"
              onChange={e => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  onChangeRegularPolygonSides?.(Math.max(3, Math.min(64, Math.round(n))));
                }
              }}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onInsertRegularPolygon?.(regularPolygonSides);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onChangeCanvasMode(null);
                }
              }}
            />
          </label>
          <span className="hidden text-[12px] text-muted-foreground sm:inline">
            · {t('sketch.regularPolygon.hint', { sides: regularPolygonSides })}
          </span>
          {onInsertRegularPolygon && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-[26px] rounded-full border border-primary/55 px-2.5 text-[12px] font-medium text-foreground"
              data-regular-polygon-insert="true"
              onClick={() => onInsertRegularPolygon(regularPolygonSides)}
            >
              {t('sketch.regularPolygon.insertBtn')}
            </Button>
          )}
        </div>
      )}

      {/* Active Open-Chain Helper Pill (Line / Arc mid-draw: 1-click End Line / Close Loop + precision Tab hint) */}
      {!activeCanvasMode && activeModifyPill === null && openFlyout === null && hasActiveOpenSketchChain(sketch) && sketch.shape?.kind === 'polygon' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1.5 rounded-full border border-primary/50 bg-popover/96 px-3 py-1 text-[12px] shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.openPolyline')}
          data-sketch-open-chain-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-mono text-[11.5px] font-medium text-[var(--studio-accent-text)]">
            {t('sketch.openChain.pointsBadge', { count: sketch.shape.points.length })}
          </span>
          <span className="hidden text-[11.5px] text-muted-foreground sm:inline">
            · {t('sketch.openChain.precisionHint')}
          </span>
          {onFinishOpenChain && sketch.shape.points.length >= 2 && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-border/80" aria-hidden="true" />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="h-[26px] gap-1 rounded-full border border-primary/55 px-2.5 text-[12px] font-medium text-foreground"
                data-sketch-end-chain="true"
                onClick={() => onFinishOpenChain()}
              >
                <span>✓ {t('sketch.openChain.endBtn')}</span>
                <ShortcutKeys keys="Enter" />
              </Button>
            </>
          )}
          {onCloseOpenChain && canCloseActiveOpenSketchChain(sketch) && (
            <Button
              type="button"
              size="xs"
              variant="default"
              className="h-[26px] rounded-full px-2.5 text-[12px] font-medium"
              data-sketch-close-chain="true"
              onClick={() => onCloseOpenChain()}
            >
              ◎ {t('sketch.openChain.closeBtn')}
            </Button>
          )}
        </div>
      )}

      {/* Stacked Adaptive Constraint Context Bar + Conflict Refusal Banner (#202, #534, #538) */}
      {(constraintConflict || (adaptiveConstraints.hasSelection && activeModifyPill === null && activeCanvasMode !== 'fillet' && openFlyout === null)) && (
        <div className="sketch-floating-constraint-pill pointer-events-none flex flex-col items-center gap-1.5">
          {constraintConflict && (
            <div
              role="alert"
              data-constraint-conflict-banner="true"
              data-conflict-count={String(constraintConflict.conflictIds.length)}
              className="pointer-events-auto flex max-w-[min(92vw,780px)] flex-wrap items-center gap-2 rounded-lg border border-red-500/60 bg-popover/98 px-3 py-2 text-[12px] shadow-xl backdrop-blur-md"
            >
              <span className="font-semibold text-red-600 dark:text-red-400" aria-hidden="true">⚠</span>
              <span className="font-semibold text-red-800 dark:text-red-300">{t('sketch.constraint.conflictTitle')}</span>
              <span className="text-muted-foreground">{constraintConflict.reason}</span>
              {constraintConflict.conflictLabels.length > 0 && (
                <span
                  data-constraint-conflict-set="true"
                  className="rounded border border-red-500/40 bg-red-500/10 dark:bg-red-500/15 px-1.5 py-0.5 font-mono text-[11px] text-red-700 dark:text-red-200"
                >
                  {t('sketch.constraint.conflictSetLabel')} {constraintConflict.conflictLabels.join(', ')}
                </span>
              )}
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-constraint-conflict-alternative="true"
                className="h-7 border border-primary/60 px-2.5 text-[12px] font-medium text-[var(--studio-accent-text)]"
                onClick={() => onApplyConstraintAlternative?.(constraintConflict.alternative)}
              >
                {t(constraintConflict.alternative.labelKey)}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-constraint-conflict-dismiss="true"
                className="h-7 px-2 text-[12px] text-muted-foreground"
                onClick={() => onDismissConstraintConflict?.()}
              >
                {t('sketch.constraint.dismissConflict')}
              </Button>
            </div>
          )}

          {adaptiveConstraints.hasSelection && activeModifyPill === null && activeCanvasMode !== 'fillet' && openFlyout === null && (
            <div
              className="pointer-events-auto flex max-w-[min(94vw,860px)] flex-wrap items-center gap-1 rounded-xl border border-border/90 bg-popover/95 px-2.5 py-1.5 shadow-lg backdrop-blur-md"
              role="toolbar"
              aria-label={t('sketch.constraint.barAria')}
              data-floating-constraint-pill="true"
              data-adaptive-constraint-bar="true"
              data-enabled-constraint-count={String(adaptiveConstraints.enabledItems.length)}
            >
              <span className="px-1.5 text-[12px] font-medium text-muted-foreground">
                {t('sketch.dock.selectedCount', { count: adaptiveConstraints.pickedCount })}
              </span>
              {adaptiveConstraints.enabledItems.map(item => (
                <Button
                  key={item.id}
                  type="button"
                  size="xs"
                  variant={item.alreadyApplied ? 'secondary' : 'ghost'}
                  className={
                    'h-7 gap-1 rounded-full px-2.5 text-[12px] font-medium ' +
                    (item.alreadyApplied
                      ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                      : 'text-foreground hover:border-primary/50 hover:bg-primary/10')
                  }
                  title={t(item.labelKey)}
                  data-floating-constraint={item.id}
                  data-constraint-item={item.id}
                  data-constraint-enabled="true"
                  aria-pressed={Boolean(item.alreadyApplied)}
                  onClick={() => {
                    if (onApplyAdaptiveConstraint) {
                      onApplyAdaptiveConstraint(item.id);
                    } else {
                      onApplyFloatingConstraint?.({
                        id: item.id as FloatingConstraintAction['id'],
                        label: t(item.labelKey),
                        shortLabel: t(item.shortLabelKey),
                        glyph: item.glyph,
                        hint: t(item.labelKey),
                      });
                    }
                  }}
                >
                  <span aria-hidden="true">{item.glyph}</span>
                  <span>{t(item.shortLabelKey)}</span>
                </Button>
              ))}
              {adaptiveConstraints.disabledItems.length > 0 && (
                <span className="mx-0.5 h-4 w-px bg-border/70" aria-hidden="true" />
              )}
              {adaptiveConstraints.disabledItems.map(item => {
                const reasonText = item.disabledReasonKey ? t(item.disabledReasonKey) : '';
                return (
                  <span
                    key={item.id}
                    title={reasonText}
                    data-constraint-item={item.id}
                    data-constraint-enabled="false"
                    data-constraint-reason={reasonText}
                    className="inline-flex"
                  >
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled
                      className="h-7 gap-1 rounded-full px-2 text-[12px] text-muted-foreground/55 opacity-60"
                      aria-label={`${t(item.labelKey)} — ${reasonText}`}
                    >
                      <span aria-hidden="true">{item.glyph}</span>
                      <span>{t(item.shortLabelKey)}</span>
                    </Button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Stage 3.2: Freehand Pencil Ink Beautifier Pill (`⇧P` — auto-recognizes Line, Circle, Arc, Rectangle) */}
      {activeCanvasMode === 'pencil' && (
        <div
          className="pointer-events-auto mt-1 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.inkBeautify.label')}
          data-sketch-ink-beautify-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-medium text-muted-foreground">{t('sketch.inkBeautify.label')}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={inkBeautifyEnabled}
            data-sketch-ink-beautify-toggle="true"
            className={`h-[27px] rounded-full px-2.5 text-[12px] ${inkBeautifyEnabled ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            onClick={() => onToggleInkBeautify?.()}
          >
            {inkBeautifyEnabled ? t('sketch.inkBeautify.on') : t('sketch.inkBeautify.off')}
          </Button>
          <span className="hidden text-[11.5px] text-muted-foreground sm:inline">
            {inkBeautifyEnabled ? t('sketch.inkBeautify.hintOn') : t('sketch.inkBeautify.hintOff')}
          </span>
        </div>
      )}
    </>
  );
}
