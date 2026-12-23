import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Kbd } from './atoms';
import {
  formatRemainingMinutes,
  type GuidedTutorialProgress,
  type GuidedTutorialStepId,
} from '../app/guidedTutorial';

export interface GuidedTutorialOverlayProps {
  open: boolean;
  progress: GuidedTutorialProgress;
  onSelectStep: (stepId: GuidedTutorialStepId) => void;
  onToggleManualComplete: (stepId: GuidedTutorialStepId) => void;
  onRunStepAction: (stepId: GuidedTutorialStepId) => void;
  onReset: () => void;
  onDismiss: (remember: boolean) => void;
}

export function GuidedTutorialOverlay({
  open,
  progress,
  onSelectStep,
  onToggleManualComplete,
  onRunStepAction,
  onReset,
  onDismiss,
}: GuidedTutorialOverlayProps) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.code === 'Escape' || event.key === 'Escape') {
        onDismiss(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onDismiss]);

  if (!open) return null;

  const activeItem =
    progress.steps.find((item) => item.active) ??
    progress.steps.find((item) => !item.completed) ??
    progress.steps[progress.steps.length - 1];

  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-label="3-Minute Guided Tutorial"
      data-testid="guided-tutorial-overlay"
      className="fixed bottom-12 right-4 z-[45] w-[340px] max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold tracking-tight text-foreground">
              3-Min Guided Tutorial
            </span>
            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--studio-accent-text)]">
              {progress.completedCount}/{progress.totalCount}
            </span>
          </div>
          <div className="text-[11px] text-muted-foreground">
            {progress.allCompleted
              ? 'All 6 CAD workflow steps completed'
              : formatRemainingMinutes(progress.remainingSeconds)}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand tutorial' : 'Minimize tutorial'}
          >
            {collapsed ? 'Expand' : 'Hide'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onDismiss(false)}
            aria-label="Close tutorial"
          >
            ✕
          </Button>
        </div>
      </div>

      {/* Segmented progress bar — avoids inline style={{ width }} */}
      <div className="grid grid-cols-6 gap-1 px-3 pt-2" aria-label={`Progress ${progress.percent}%`}>
        {progress.steps.map((item) => (
          <div
            key={item.step.id}
            className={
              item.completed
                ? 'h-1.5 rounded-full bg-primary transition-colors'
                : item.active
                  ? 'h-1.5 rounded-full bg-primary/45 transition-colors'
                  : 'h-1.5 rounded-full bg-muted transition-colors'
            }
          />
        ))}
      </div>

      {!collapsed && (
        <div className="p-3 space-y-2.5">
          <ol className="space-y-1">
            {progress.steps.map((item) => {
              const isCurrent = item.step.id === activeItem?.step.id;
              return (
                <li key={item.step.id}>
                  <Button
                    type="button"
                    variant={isCurrent ? 'secondary' : 'ghost'}
                    size="xs"
                    className="w-full justify-between px-2 py-1 h-auto text-left font-normal"
                    onClick={() => onSelectStep(item.step.id)}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={
                          item.completed
                            ? 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground'
                            : isCurrent
                              ? 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary text-[10px] font-semibold text-[var(--studio-accent-text)]'
                              : 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border text-[10px] text-muted-foreground'
                        }
                      >
                        {item.completed ? '✓' : item.step.order}
                      </span>
                      <span
                        className={
                          item.completed
                            ? 'truncate text-xs text-muted-foreground line-through'
                            : 'truncate text-xs text-foreground'
                        }
                      >
                        {item.step.title}
                      </span>
                    </span>
                    {item.step.shortcut && <Kbd>{item.step.shortcut}</Kbd>}
                  </Button>
                </li>
              );
            })}
          </ol>

          {activeItem && (
            <div className="rounded-md border border-border/70 bg-muted/35 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Step {activeItem.step.order}: {activeItem.step.shortTitle}
                </span>
                {activeItem.completed && (
                  <span className="text-[10px] font-medium text-[var(--studio-accent-text)]">
                    {activeItem.autoCompleted ? 'Detected' : 'Checked'}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-foreground/90">
                {activeItem.step.instruction}
              </p>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {activeItem.step.hint}
              </p>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={() => onRunStepAction(activeItem.step.id)}
                >
                  {activeItem.step.actionLabel}
                </Button>
                {!activeItem.autoCompleted && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onToggleManualComplete(activeItem.step.id)}
                  >
                    {activeItem.completed ? 'Uncheck' : 'Mark done'}
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onDismiss(true)}
            >
              Don&apos;t show again
            </Button>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={onReset}
              >
                Reset
              </Button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
