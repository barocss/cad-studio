import { memo } from 'react';
import { Layers, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DIRECT_INVERSE_MODE_KEY,
  type DirectInverseMode,
  type StudioDirectInverseState,
} from '../app/directEditInverseBridge';
import { useStudioT } from '../i18n/StudioLocaleContext';

interface DirectInverseHudChipProps {
  readonly inverse: StudioDirectInverseState;
  readonly onSelectMode: (key: typeof DIRECT_INVERSE_MODE_KEY, mode: DirectInverseMode) => void;
}

/**
 * Non-intrusive HUD badge & 1-click toggle chip for Wave 2 S1 (#183):
 * Shows the resolved Class 1 upstream parametric target (e.g. `Extrude.height (+0)`)
 * and lets the user toggle to `Direct Offset (+1)` in one click without adding history bloat.
 */
export const DirectInverseHudChip = memo(function DirectInverseHudChip({
  inverse,
  onSelectMode,
}: DirectInverseHudChipProps) {
  const t = useStudioT();
  const isParametric = inverse.activeMode === 'parametric';
  const badgeText = isParametric
    ? t('directEdit.inverse.badgeParametric', { target: inverse.targetLabel })
    : t('directEdit.inverse.badgeDirect');

  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/25 px-2.5 py-2"
      data-direct-inverse-chip="true"
      data-direct-inverse-active={inverse.activeMode}
      data-direct-inverse-target={inverse.targetLabel}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={
            'inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium ' +
            (isParametric ? 'text-[var(--studio-accent-text)]' : 'text-foreground')
          }
        >
          {isParametric ? (
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{badgeText}</span>
        </span>
        <span className="shrink-0 rounded border border-border/70 bg-background/60 px-1.5 py-0.5 text-[11px] font-semibold [font-family:var(--mono)] text-muted-foreground">
          {isParametric ? '+0' : '+1'}
        </span>
      </div>

      {inverse.canToggle && (
        <div
          className="grid grid-cols-2 gap-1"
          role="group"
          aria-label={badgeText}
        >
          <Button
            type="button"
            size="xs"
            variant={isParametric ? 'secondary' : 'outline'}
            className={
              'h-6 justify-center px-2 text-[12px] font-medium ' +
              (isParametric
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            aria-pressed={isParametric}
            data-direct-inverse-mode="parametric"
            onMouseDown={e => e.preventDefault()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onSelectMode(DIRECT_INVERSE_MODE_KEY, 'parametric');
            }}
          >
            {t('directEdit.inverse.modeParametric')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={!isParametric ? 'secondary' : 'outline'}
            className={
              'h-6 justify-center px-2 text-[12px] font-medium ' +
              (!isParametric
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            aria-pressed={!isParametric}
            data-direct-inverse-mode="direct-offset"
            onMouseDown={e => e.preventDefault()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onSelectMode(DIRECT_INVERSE_MODE_KEY, 'direct-offset');
            }}
          >
            {t('directEdit.inverse.modeDirect')}
          </Button>
        </div>
      )}
    </div>
  );
});
