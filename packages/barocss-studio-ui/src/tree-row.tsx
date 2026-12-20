import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';

export interface TreeRowProps extends Omit<ComponentProps<'div'>, 'onSelect'> {
  label: ReactNode;
  meta?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  depth?: number;
  selected?: boolean;
  muted?: boolean;
  expandable?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onSelect?: () => void;
}

/**
 * Shared hierarchical Browser / Assembly Tree row (Mockup #14):
 * - Compact 25px height ("쫀쫀한" CAD tree rhythm)
 * - 8px indent per depth level
 * - 4px node dot for leaf items or thin 13px chevron for expandable nodes
 * - Full-row cohesive Active Row Highlight (#EFF6FF light / rgba(45,212,191,0.12) dark)
 *   with crisp 2px left vertical accent bar (#2563EB light / #2DD4BF dark)
 */
function TreeRow({
  label,
  meta,
  leading,
  actions,
  depth = 0,
  selected = false,
  muted = false,
  expandable = false,
  expanded = false,
  onToggleExpand,
  onSelect,
  className,
  style,
  ...props
}: TreeRowProps) {
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={expandable ? expanded : undefined}
      data-slot="tree-row"
      data-selected={selected ? 'true' : undefined}
      data-muted={muted ? 'true' : undefined}
      style={{ paddingLeft: `${6 + depth * 10}px`, ...style }}
      className={cn(
        'studio-tree-row group relative flex h-[25px] min-h-[25px] items-center gap-1.5 rounded-[5px] pr-1.5 text-[12px] transition-colors',
        selected
          ? 'bg-[var(--studio-accent-soft)] text-foreground font-semibold before:absolute before:top-0.5 before:bottom-0.5 before:left-0 before:w-[2px] before:rounded-full before:bg-[var(--studio-accent)]'
          : 'text-[var(--studio-ink-secondary)] hover:bg-[var(--studio-surface-hover)] hover:text-foreground',
        muted && 'opacity-50',
        className,
      )}
      {...props}
    >
      {expandable ? (
        <button
          type="button"
          aria-label={expanded ? 'Collapse' : 'Expand'}
          onClick={e => {
            e.stopPropagation();
            onToggleExpand?.();
          }}
          className="inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={cn('transition-transform duration-150', expanded && 'rotate-90')}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      ) : (
        <span aria-hidden="true" className="inline-flex size-3.5 shrink-0 items-center justify-center">
          <span
            className={cn(
              'size-[4px] rounded-full',
              selected ? 'bg-[var(--studio-accent)]' : 'bg-[var(--studio-border-strong)]',
            )}
          />
        </span>
      )}
      {leading && (
        <span
          className={cn(
            'inline-flex shrink-0 items-center',
            selected ? 'text-[var(--studio-accent)]' : 'text-muted-foreground',
          )}
        >
          {leading}
        </span>
      )}
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 border-0 bg-transparent py-0.5 text-left text-inherit outline-none focus-visible:underline"
      >
        <span className={cn('min-w-0 truncate', selected && 'font-semibold text-foreground')}>{label}</span>
        {meta && <span className="shrink-0 text-[11px] font-normal text-muted-foreground">{meta}</span>}
      </button>
      {actions && <div className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</div>}
    </div>
  );
}

export interface TreeFolderHeaderProps extends Omit<ComponentProps<'div'>, 'title'> {
  title: ReactNode;
  count?: number | string;
  expanded: boolean;
  onToggle: () => void;
  icon?: ReactNode;
}

/**
 * Collapsible top-level Browser Tree folder header (`▾ 📁 Origin`, `▾ 📁 Bodies (3)`, `▾ 📁 Sketches (2)` — Mockup #14).
 */
function TreeFolderHeader({
  title,
  count,
  expanded,
  onToggle,
  icon,
  className,
  ...props
}: TreeFolderHeaderProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      data-slot="tree-folder-header"
      onClick={onToggle}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
      className={cn(
        'browser-folder-header flex h-[25px] cursor-pointer select-none items-center gap-1.5 rounded-[5px] px-1.5 text-[12px] font-semibold text-foreground/90 transition-colors hover:bg-[var(--studio-surface-hover)] hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        className,
      )}
      {...props}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cn('shrink-0 text-muted-foreground transition-transform duration-150', expanded && 'rotate-90')}
      >
        <path d="m9 18 6-6-6-6" />
      </svg>
      {icon ?? (
        <svg
          width="13.5"
          height="13.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0 text-muted-foreground"
        >
          <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        </svg>
      )}
      {title}
      {count !== undefined && count !== null && count !== '' && (
        <span className="text-[11px] font-normal text-muted-foreground">({count})</span>
      )}
    </div>
  );
}

export { TreeRow, TreeFolderHeader };
