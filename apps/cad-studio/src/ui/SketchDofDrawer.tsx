import { useLayoutEffect, useState } from 'react';
import { samePick, type SketchPick, type SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { inspectConstraint, type ConstraintInspection, type ConstraintInspectionStore } from '../sketch/constraintInspection';
import type { SketchDofItem, SketchDofReport } from '../sketch/sketchDofReport';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';

interface SketchDofDrawerProps {
  readonly sketch: SketchState;
  readonly report: SketchDofReport;
  readonly inspection: ConstraintInspectionStore;
  readonly onFocusItem?: (item: SketchDofItem) => void;
}

const STATUS_BADGE_CLASS = Object.freeze({
  'fully-constrained': 'border-emerald-500/40 bg-emerald-500/15 text-[var(--ok)]',
  'under-constrained': 'border-amber-500/40 bg-amber-500/15 text-[var(--warn)]',
  'over-constrained': 'border-destructive/45 bg-destructive/15 text-destructive',
} as const);

/** Expandable Sketch Diagnostics / DOF drawer with click-to-select & zoom on every under-constrained item. */
export function SketchDofDrawer({ sketch, report, inspection, onFocusItem }: SketchDofDrawerProps) {
  const t = useStudioT();
  const [open, setOpen] = useState(() => report.status === 'over-constrained');
  const [activeSelection, setActiveSelection] = useState<{ sketch: SketchState; id: string } | null>(null);
  const picked = sketch.picked ?? [];
  const activeItemId =
    activeSelection &&
    activeSelection.sketch === sketch &&
    report.items.some(item => item.id === activeSelection.id)
      ? activeSelection.id
      : null;

  useLayoutEffect(() => () => {
    const current = inspection.get();
    if (current?.owner === sketch && current.target === 'mobility') inspection.set(null);
  }, [inspection, sketch]);

  const highlightPick = (entity: SketchPick | undefined, input: ConstraintInspection['input']) => {
    if (!entity) return;
    const current = inspection.get();
    if (current?.owner === sketch && current.target === 'mobility' && current.input === input && samePick(current.entity, entity)) {
      return;
    }
    inspectConstraint(inspection, { owner: sketch, target: 'mobility', entity, input });
  };

  const clearHighlight = (entity: SketchPick | undefined, input: ConstraintInspection['input']) => {
    if (!entity) return;
    const current = inspection.get();
    if (current?.owner === sketch && current.target === 'mobility' && current.input === input && samePick(current.entity, entity)) {
      inspection.set(null);
    }
  };

  const isSelected = (item: SketchDofItem): boolean => {
    if (item.pick && picked.some(p => samePick(p, item.pick!))) return true;
    return activeItemId === item.id;
  };

  const handleSelectItem = (item: SketchDofItem) => {
    setActiveSelection({ sketch, id: item.id });
    if (item.pick) {
      inspectConstraint(inspection, { owner: sketch, target: 'mobility', entity: item.pick, input: 'focus' });
    }
    onFocusItem?.(item);
  };

  return (
    <section
      className="min-w-0 overflow-hidden rounded-md border border-[var(--line-soft)] bg-[var(--bg-soft)]/50 p-2 mb-2"
      data-sketch-dof-report
      data-sketch-dof-status={report.status}
      data-sketch-dof-count={String(report.dof)}
      aria-label={t('sketch.dof.ariaRegion')}
    >
      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6 w-full min-w-0 flex-1 justify-between gap-1.5 px-1.5 text-[11px] font-semibold"
          aria-expanded={open}
          title={report.summaryLabel}
          data-sketch-dof-toggle
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
          }}
          onClick={() => setOpen(v => !v)}
        >
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <Icon name={open ? 'expand_more' : 'chevron_right'} small />
            <span className="truncate">{t('sketch.dof.title')}</span>
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${STATUS_BADGE_CLASS[report.status]}`}
            data-sketch-dof-status-pill
          >
            {report.status === 'under-constrained'
              ? t('sketch.dof.badgeDof', { count: report.dof })
              : report.status === 'over-constrained'
                ? t('sketch.dof.badgeConflict', { count: Math.max(1, report.redundantCount) })
                : t('sketch.dof.badgeDof', { count: 0 })}
          </span>
        </Button>
      </div>

      {open && (
        <div className="mt-1.5 space-y-1.5" data-sketch-dof-body>
          <span className="sr-only" data-sketch-dof-summary>{report.summaryLabel}</span>

          {report.status === 'fully-constrained' && report.items.length === 0 ? (
            <div className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-1.5 text-[11px] text-[var(--ok)]">
              {t('sketch.dof.fullyDefinedBanner')}
            </div>
          ) : report.items.length > 0 ? (
            <div className="space-y-1">
              <div className="px-1 text-[10px] text-[var(--muted)]">
                {t('sketch.dof.clickToZoom')}
              </div>
              <div
                className="max-h-40 space-y-1 overflow-y-auto pr-0.5"
                role="list"
                aria-label={t('sketch.dof.itemsAria')}
              >
                {report.items.map(item => {
                  const selected = isSelected(item);
                  const isConflict = item.kind === 'conflict';
                  return (
                    <div key={item.id} role="listitem">
                      <Button
                        type="button"
                        variant={selected ? 'secondary' : 'ghost'}
                        size="xs"
                        className={`h-auto w-full justify-between gap-2 px-2 py-1 text-left text-[11px] ${
                          isConflict ? 'text-destructive hover:text-destructive' : ''
                        } ${selected ? 'ring-1 ring-[var(--accent)]/60' : ''}`}
                        data-sketch-dof-item={item.id}
                        data-sketch-dof-kind={item.kind}
                        aria-pressed={selected}
                        title={item.bounds ? t('sketch.dof.itemZoomTitle', { label: item.label }) : item.detail}
                        onPointerEnter={() => highlightPick(item.pick, 'pointer')}
                        onPointerLeave={() => clearHighlight(item.pick, 'pointer')}
                        onFocus={() => highlightPick(item.pick, 'focus')}
                        onBlur={() => clearHighlight(item.pick, 'focus')}
                        onKeyDown={event => {
                          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
                        }}
                        onClick={() => handleSelectItem(item)}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <Icon
                            name={isConflict ? 'warning' : item.bounds ? 'filter_center_focus' : 'my_location'}
                            small
                          />
                          <span className="font-medium truncate">{item.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--muted)]">
                          {item.detail}
                        </span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="px-1 text-[11px] text-[var(--muted)]">
              {t('sketch.dof.addConstraintsHint')}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
