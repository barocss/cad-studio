import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

export interface ProgressiveHeaderState {
  readonly hasModifiedAdvanced: boolean;
  readonly modifiedBadgeLabel: string | null;
  readonly hasDisabledReason: boolean;
}

/** Computes header badge/warning visibility for a collapsed-by-default advanced section. */
export function computeProgressiveHeaderState(options: {
  readonly advancedModifiedCount?: number;
  readonly disabledReason?: string | null;
}): ProgressiveHeaderState {
  const count = Math.max(0, Math.floor(options.advancedModifiedCount ?? 0));
  const hasDisabledReason = Boolean(options.disabledReason?.trim());
  return {
    hasModifiedAdvanced: count > 0,
    modifiedBadgeLabel: count > 0 ? `${count} modified` : null,
    hasDisabledReason,
  };
}

export interface ProgressivePanelProps {
  /** Short sentence telling the user what input or selection is needed right now. */
  readonly nextInput?: string | null;
  /** Reason shown when the primary confirm/apply action is disabled. */
  readonly disabledReason?: string | null;
  /** Primary (most common) controls rendered open by default. */
  readonly children: ReactNode;
  /** Optional advanced controls rendered inside a collapsed-by-default Collapsible disclosure. */
  readonly advanced?: ReactNode;
  /** Summary label for the collapsible advanced section. */
  readonly advancedLabel?: string;
  /** Count of advanced fields deviating from their default values (shown in the collapsed header). */
  readonly advancedModifiedCount?: number;
  /** Whether the advanced section starts expanded (defaults to `false`). */
  readonly defaultAdvancedOpen?: boolean;
  /** Optional `data-progressive-panel` identifier for tests and telemetry. */
  readonly panelId?: string;
  readonly className?: string;
}

/**
 * Shared progressive-disclosure container for Studio inspector/tool panels:
 * 1. Keeps the primary path open and uncluttered.
 * 2. Surfaces a crisp "next input" guidance sentence at the top.
 * 3. Collapses advanced options by default while showing a modified-count badge when non-default.
 * 4. Shows an explicit reason when the primary confirm action is disabled.
 */
export function ProgressivePanel({
  nextInput,
  disabledReason,
  children,
  advanced,
  advancedLabel = 'Advanced options',
  advancedModifiedCount = 0,
  defaultAdvancedOpen = false,
  panelId,
  className,
}: ProgressivePanelProps) {
  const headerState = computeProgressiveHeaderState({ advancedModifiedCount, disabledReason });
  const trimmedNext = nextInput?.trim();
  const trimmedDisabled = disabledReason?.trim();

  return (
    <div
      className={className ? `flex min-w-0 flex-col gap-2 ${className}` : 'flex min-w-0 flex-col gap-2'}
      data-progressive-panel={panelId ?? 'true'}
    >
      {trimmedNext && (
        <p
          className="rounded border border-border/70 bg-muted/40 px-2 py-1 text-[11px] leading-snug text-muted-foreground"
          data-progressive-next-input="true"
        >
          {trimmedNext}
        </p>
      )}

      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>

      {headerState.hasDisabledReason && trimmedDisabled && (
        <p
          className="text-[11px] leading-snug text-amber-600 dark:text-amber-400"
          role="status"
          data-progressive-disabled-reason="true"
        >
          {trimmedDisabled}
        </p>
      )}

      {advanced && (
        <Collapsible
          defaultOpen={defaultAdvancedOpen}
          className="group rounded-md border border-border/70 bg-background/50"
          data-progressive-advanced="true"
        >
          <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] font-medium text-foreground select-none">
            <span>{advancedLabel}</span>
            {headerState.modifiedBadgeLabel && (
              <Badge
                variant="secondary"
                className="font-mono text-[9.5px]"
                data-progressive-modified-badge="true"
              >
                {headerState.modifiedBadgeLabel}
              </Badge>
            )}
          </CollapsibleTrigger>
          <CollapsibleContent className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 px-2 py-2">
            {advanced}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
