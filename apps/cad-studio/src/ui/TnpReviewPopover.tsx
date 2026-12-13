import { memo } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { humanizeFaceName } from '../app/humanizeEntityIds';
import type { TnpReviewQueueItem } from '../app/tnpReviewQueue';
import { useStudioT } from '../i18n/StudioLocaleContext';

interface TnpReviewPopoverProps {
  readonly doc: StudioDoc;
  readonly items: readonly TnpReviewQueueItem[];
  readonly onHoverCandidate: (item: TnpReviewQueueItem, candidateRef: string | null) => void;
  readonly onRebindCandidate: (item: TnpReviewQueueItem, candidateRef: string) => void;
  readonly onDismiss: () => void;
}

/**
 * Floating 1-click TopoKey v2 TNP Review Popover (#183):
 * Appears whenever an upstream edit emits `needs-review` / `unrecoverable` receipts,
 * letting the user hover top-3 candidate faces/edges on the 3D viewport and rebind in 1 click.
 */
export const TnpReviewPopover = memo(function TnpReviewPopover({
  doc,
  items,
  onHoverCandidate,
  onRebindCandidate,
  onDismiss,
}: TnpReviewPopoverProps) {
  const t = useStudioT();
  if (!items.length) return null;

  return (
    <section
      aria-label={t('tnpReview.title')}
      data-tnp-review-popover="true"
      className="pointer-events-auto absolute top-3 right-3 z-30 flex w-[340px] max-w-[calc(100%-24px)] flex-col gap-2 rounded-lg border border-primary/50 bg-[var(--studio-surface)]/95 p-3 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <AlertTriangle className="size-4 shrink-0 text-amber-400" aria-hidden="true" />
          <h3 className="m-0 truncate text-[13px] font-semibold text-foreground">
            {t('tnpReview.title')}
          </h3>
          <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--studio-accent-text)]">
            {items.length}
          </span>
        </div>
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

      <p className="m-0 text-[12px] leading-snug text-muted-foreground">
        {t('tnpReview.subtitle')}
      </p>

      <div className="flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-0.5">
        {items.map(item => {
          const node = doc.nodes[item.node];
          const label = node ? featureLabel(node, item.node, doc.nodes) : `Feature #${item.node + 1}`;
          const pct = Math.max(0, Math.min(100, Math.round(item.confidence * 100)));
          return (
            <div
              key={item.id}
              data-tnp-review-item={item.id}
              className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12.5px] font-semibold text-foreground">
                  {label}
                </span>
                <span className="shrink-0 text-[11px] font-medium text-[var(--studio-accent-text)]">
                  {t('tnpReview.confidence', { pct })}
                </span>
              </div>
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
                          ? 'border border-primary/60 text-foreground'
                          : 'text-foreground')
                      }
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
                </div>
              ) : (
                <p className="m-0 text-[12px] text-amber-400">
                  {t('tnpReview.noCandidates')}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});
