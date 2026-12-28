import { memo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, CheckCircle2, MousePointerClick, RotateCcw, X } from 'lucide-react';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { humanizeFaceName } from '../app/humanizeEntityIds';
import type { TnpReviewQueueItem } from '../app/tnpReviewQueue';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { useOverlayDismiss } from './overlayDismiss';

interface TnpReviewPopoverProps {
  readonly doc: StudioDoc;
  readonly items: readonly TnpReviewQueueItem[];
  readonly onHoverCandidate: (item: TnpReviewQueueItem, candidateRef: string | null) => void;
  readonly onRebindCandidate: (item: TnpReviewQueueItem, candidateRef: string) => void;
  readonly onAcceptAutoHealed?: (item: TnpReviewQueueItem) => void;
  readonly onRevertAutoHealed?: (item: TnpReviewQueueItem) => void;
  readonly onAcceptAllAutoHealed?: () => void;
  readonly onAutoReattachAllNeedsReview?: () => void;
  readonly onOpenFeatureForRepick?: (nodeIndex: number) => void;
  readonly onDismiss: () => void;
}

/**
 * Floating 1-click TopoKey v2 TNP Review Popover (#183, #199):
 * Surfaces BOTH `needs-review`/`unrecoverable` receipts AND `auto-healed` bindings
 * (`originalRef → resolvedRef`, confidence & margin, 3D viewport hover highlight)
 * with 1-click Accept, Revert, and Re-pick controls ("No Silent Misbinding").
 */
export const TnpReviewPopover = memo(function TnpReviewPopover({
  doc,
  items,
  onHoverCandidate,
  onRebindCandidate,
  onAcceptAutoHealed,
  onRevertAutoHealed,
  onAcceptAllAutoHealed,
  onAutoReattachAllNeedsReview,
  onOpenFeatureForRepick,
  onDismiss,
}: TnpReviewPopoverProps) {
  const t = useStudioT();
  const rootRef = useRef<HTMLElement>(null);
  const [repickOpenIds, setRepickOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  useOverlayDismiss({ open: items.length > 0, containerRef: rootRef, onDismiss });
  if (!items.length) return null;

  const autoHealedCount = items.filter(item => item.status === 'auto-healed').length;
  const needsReviewCount = items.length - autoHealedCount;
  const reattachableNeedsCount = items.filter(
    item => item.status !== 'auto-healed' && item.candidates.length > 0,
  ).length;

  const toggleRepick = (item: TnpReviewQueueItem, altCandidates: readonly string[]) => {
    if (altCandidates.length === 0) {
      onOpenFeatureForRepick?.(item.node);
      return;
    }
    setRepickOpenIds(prev => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  return (
    <section
      ref={rootRef}
      role="dialog"
      aria-label={t('tnpReview.title')}
      data-tnp-review-popover="true"
      className="pointer-events-auto absolute top-[calc(var(--chrome-top,166px)+10px)] right-[118px] z-30 flex w-[364px] max-w-[calc(100%-132px)] flex-col gap-2 rounded-lg border border-primary/50 bg-[var(--studio-surface)]/95 p-3 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {needsReviewCount > 0 ? (
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
          )}
          <h3 className="m-0 truncate text-[13px] font-semibold text-foreground">
            {t('tnpReview.title')}
          </h3>
          <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--studio-accent-text)]">
            {items.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {reattachableNeedsCount > 1 && onAutoReattachAllNeedsReview && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-tnp-reattach-all="true"
              className="h-6 border border-primary/60 bg-primary/15 px-2 text-[11.5px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/25"
              onClick={onAutoReattachAllNeedsReview}
            >
              {t('tnpReview.autoReattachAll')}
            </Button>
          )}
          {autoHealedCount > 1 && onAcceptAllAutoHealed && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-tnp-accept-all="true"
              className="h-6 border border-primary/60 bg-primary/15 px-2 text-[11.5px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/25"
              onClick={onAcceptAllAutoHealed}
            >
              {t('tnpReview.acceptAll')}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('tnpReview.dismiss')}
            data-tnp-dismiss="true"
            onClick={onDismiss}
          >
            <X className="size-4 shrink-0" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <p className="m-0 text-[12px] leading-snug text-muted-foreground">
        {needsReviewCount > 0 ? t('tnpReview.subtitle') : t('tnpReview.autoHealedSubtitle')}
      </p>

      <div className="flex max-h-[300px] flex-col gap-2 overflow-y-auto pr-0.5">
        {items.map(item => {
          const node = doc.nodes[item.node];
          const label = node
            ? featureLabel(node, item.node, doc.nodes)
            : item.featureKind
              ? `${item.featureKind} #${item.node + 1}`
              : `Feature #${item.node + 1}`;
          const pct = Math.max(0, Math.min(100, Math.round(item.confidence * 100)));
          const marginPct = Math.max(0, Math.min(100, Math.round(item.margin * 100)));
          const isAutoHealed = item.status === 'auto-healed' && Boolean(item.resolvedRef);
          const altCandidates = isAutoHealed
            ? item.candidates.filter(c => c !== item.resolvedRef)
            : item.candidates;
          const repickExpanded = repickOpenIds.has(item.id);

          return (
            <div
              key={item.id}
              data-tnp-review-item={item.id}
              data-tnp-status={item.status}
              data-tnp-feature-kind={item.featureKind ?? node?.kind}
              className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2.5"
              onMouseEnter={() => {
                if (isAutoHealed && item.resolvedRef) {
                  onHoverCandidate(item, item.resolvedRef);
                }
              }}
              onMouseLeave={() => {
                if (isAutoHealed) {
                  onHoverCandidate(item, null);
                }
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-semibold text-foreground">
                    {label}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      isAutoHealed
                        ? 'shrink-0 border-primary/60 bg-primary/15 px-1.5 py-0 text-[10.5px] font-semibold text-[var(--studio-accent-text)]'
                        : 'shrink-0 border-amber-600/40 dark:border-amber-400/60 bg-amber-500/15 px-1.5 py-0 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300'
                    }
                  >
                    {isAutoHealed ? t('tnpReview.statusAutoHealed') : t('tnpReview.statusNeedsReview')}
                  </Badge>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-medium text-[var(--studio-accent-text)]">
                  {t('tnpReview.confidenceMargin', { pct, margin: marginPct })}
                </span>
              </div>

              {isAutoHealed && item.resolvedRef ? (
                <>
                  <div
                    className="flex flex-wrap items-center gap-1 text-[12px] text-muted-foreground"
                    data-tnp-mapping={`${item.originalRef}->${item.resolvedRef}`}
                  >
                    <span className="font-mono text-muted-foreground line-through">
                      {humanizeFaceName(item.originalRef)}
                    </span>
                    <ArrowRight className="size-3.5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
                    <span className="font-mono font-medium text-foreground">
                      {humanizeFaceName(item.resolvedRef)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {onAcceptAutoHealed && (
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        data-tnp-accept="true"
                        className="h-7 gap-1 border border-primary/60 bg-primary/15 px-2 text-[12px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/25"
                        onClick={() => onAcceptAutoHealed(item)}
                      >
                        <Check className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('tnpReview.acceptBtn')}</span>
                      </Button>
                    )}
                    {onRevertAutoHealed && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-tnp-revert="true"
                        className="h-7 gap-1 px-2 text-[12px] font-medium text-foreground"
                        onClick={() => onRevertAutoHealed(item)}
                      >
                        <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('tnpReview.revertBtn')}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-tnp-repick="true"
                      className="h-7 gap-1 px-2 text-[12px] font-medium text-foreground"
                      onClick={() => toggleRepick(item, altCandidates)}
                    >
                      <MousePointerClick className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('tnpReview.repickBtn')}</span>
                    </Button>
                  </div>
                  {repickExpanded && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                      {altCandidates.map(cand => (
                        <Button
                          key={cand}
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-[12px] font-medium text-foreground"
                          data-tnp-candidate={cand}
                          onMouseEnter={() => onHoverCandidate(item, cand)}
                          onMouseLeave={() => onHoverCandidate(item, null)}
                          onFocus={() => onHoverCandidate(item, cand)}
                          onBlur={() => onHoverCandidate(item, null)}
                          onClick={() => onRebindCandidate(item, cand)}
                        >
                          <Check className="size-3.5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
                          <span>{humanizeFaceName(cand)}</span>
                        </Button>
                      ))}
                      {onOpenFeatureForRepick && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-tnp-open-feature="true"
                          className="h-7 px-2 text-[12px] text-[var(--studio-accent-text)]"
                          onClick={() => onOpenFeatureForRepick(item.node)}
                        >
                          {t('tnpReview.editFeatureBtn')}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="text-[12px] text-muted-foreground">
                    {t('tnpReview.originalRef', { ref: humanizeFaceName(item.originalRef) })}
                  </div>
                  {item.candidates.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {item.candidates.map((cand, idx) => (
                        <Button
                          key={cand}
                          type="button"
                          size="xs"
                          variant={idx === 0 ? 'secondary' : 'outline'}
                          className={
                            'h-7 gap-1 px-2 text-[12px] font-medium ' +
                            (idx === 0
                              ? 'border border-primary/60 bg-primary/15 text-[var(--studio-accent-text)] hover:bg-primary/25'
                              : 'text-foreground')
                          }
                          data-tnp-candidate={cand}
                          data-tnp-auto-reattach={idx === 0 ? cand : undefined}
                          onMouseEnter={() => onHoverCandidate(item, cand)}
                          onMouseLeave={() => onHoverCandidate(item, null)}
                          onFocus={() => onHoverCandidate(item, cand)}
                          onBlur={() => onHoverCandidate(item, null)}
                          onClick={() => onRebindCandidate(item, cand)}
                        >
                          <Check className="size-3.5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
                          <span>
                            {idx === 0
                              ? t('tnpReview.autoReattachBtn', { ref: humanizeFaceName(cand) })
                              : humanizeFaceName(cand)}
                          </span>
                        </Button>
                      ))}
                      {onOpenFeatureForRepick && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-tnp-open-feature="true"
                          className="h-7 px-2 text-[12px] text-[var(--studio-accent-text)]"
                          onClick={() => onOpenFeatureForRepick(item.node)}
                        >
                          {t('tnpReview.editFeatureBtn')}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <p className="m-0 text-[12px] text-amber-700 dark:text-amber-400">
                        {t('tnpReview.noCandidates')}
                      </p>
                      {onOpenFeatureForRepick && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          data-tnp-open-feature="true"
                          className="h-7 shrink-0 px-2 text-[12px] text-foreground"
                          onClick={() => onOpenFeatureForRepick(item.node)}
                        >
                          {t('tnpReview.repickBtn')}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});
