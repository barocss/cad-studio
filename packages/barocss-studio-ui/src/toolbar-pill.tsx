import type { ButtonHTMLAttributes, ComponentProps, MouseEvent, ReactNode } from 'react';
import { cn } from './utils';

export interface FloatingPillToolbarProps extends ComponentProps<'div'> {
  compact?: boolean;
}

/**
 * Top Floating Pill Toolbar container (Mockups #02, #04, #05, #12).
 * Elevated single-pill CAD workbench command bar with 1px architectural hairline border.
 */
function FloatingPillToolbar({ compact = false, className, children, ...props }: FloatingPillToolbarProps) {
  return (
    <div
      data-slot="floating-pill-toolbar"
      className={cn(
        'studio-floating-pill inline-flex max-w-[calc(100vw-80px)] items-center gap-1 border border-[var(--line-soft,#E2E8F0)] bg-[var(--studio-elevated,#FFFFFF)] text-[var(--studio-ink,#1E293B)] shadow-[0_8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md',
        compact ? 'min-h-[40px] rounded-full px-2.5 py-1' : 'min-h-[54px] rounded-[16px] px-2.5 py-1.5',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface PillToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  icon: ReactNode;
  label: ReactNode;
  active?: boolean;
  layout?: 'stacked' | 'inline';
  hasMenu?: boolean;
  menuOnly?: boolean;
  menuOpen?: boolean;
  onMenuToggle?: (event: MouseEvent<HTMLButtonElement>) => void;
  menuAriaLabel?: string;
  title?: string;
}

/**
 * Floating Pill Tool Item (Mockups #02, #05, #12):
 * - Uniform `#334155` (light) / `#CBD5E1` (dark) architectural slate ink at rest.
 * - Soft `#EFF6FF` (light) / `rgba(45,212,191,0.14)` (dark) active state + 2px bottom accent bar.
 * - Optional integrated dropdown caret (`hasMenu`) without floating stray chevrons.
 */
function PillToolButton({
  icon,
  label,
  active = false,
  layout = 'stacked',
  hasMenu = false,
  menuOnly = false,
  menuOpen = false,
  onMenuToggle,
  menuAriaLabel,
  disabled,
  className,
  onClick,
  ...props
}: PillToolButtonProps) {
  const isHighlighted = active || menuOpen;
  if (hasMenu && !menuOnly && onMenuToggle) {
    return (
      <div
        data-slot="pill-tool-split"
        data-state={isHighlighted ? 'on' : 'idle'}
        className={cn(
          'studio-pill-tool-split group relative inline-flex shrink-0 items-stretch overflow-hidden rounded-[10px] border transition-colors',
          isHighlighted
            ? 'border-[#C7D9FE] bg-[#EEF4FF] text-[#1D4ED8] dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
            : 'border-transparent text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-white/[0.07] dark:hover:text-[#F8FAFC]',
          disabled && 'opacity-45 pointer-events-none',
          className,
        )}
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            'inline-flex cursor-pointer select-none border-0 bg-transparent text-inherit outline-none focus-visible:ring-1 focus-visible:ring-ring',
            layout === 'inline'
              ? 'h-[32px] flex-row items-center gap-1.5 rounded-l-[9px] pl-2.5 pr-1 text-[12px] font-medium'
              : 'min-h-[44px] min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-l-[9px] pl-2.5 pr-1 py-1 text-[11px] font-medium',
          )}
          {...props}
        >
          <span className="inline-flex shrink-0 items-center justify-center">{icon}</span>
          <span className={cn('whitespace-nowrap leading-tight tracking-[-0.01em]', isHighlighted && 'font-semibold')}>{label}</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-label={menuAriaLabel ?? 'More options'}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={onMenuToggle}
          className="inline-flex w-[18px] min-w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-r-[9px] border-0 border-l border-transparent bg-transparent p-0 text-current opacity-70 transition-[opacity,background-color,border-color] group-hover:border-black/[0.08] hover:bg-black/[0.05] hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring dark:group-hover:border-white/10 dark:hover:bg-white/[0.06]"
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={cn('size-[10px] shrink-0 transition-transform duration-150', menuOpen && 'rotate-180')}
          >
            <path d="m3 4.5 3 3 3-3" />
          </svg>
        </button>
        {active && layout === 'inline' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-current"
          />
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      data-slot="pill-tool-button"
      data-state={isHighlighted ? 'on' : 'idle'}
      disabled={disabled}
      aria-pressed={menuOnly ? undefined : active}
      aria-haspopup={hasMenu ? 'menu' : undefined}
      aria-expanded={hasMenu ? menuOpen : undefined}
      onClick={menuOnly && onMenuToggle ? onMenuToggle : onClick}
      className={cn(
        'studio-pill-tool relative inline-flex shrink-0 cursor-pointer select-none rounded-[10px] border bg-transparent transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring',
        layout === 'inline'
          ? 'h-[32px] flex-row items-center gap-1.5 px-2.5 text-[12px] font-medium'
          : 'min-h-[46px] min-w-[52px] flex-col items-center justify-center gap-0.5 px-2.5 py-1 text-[11px] font-medium',
        isHighlighted
          ? 'border-[#C7D9FE] bg-[#EEF4FF] font-semibold text-[#1D4ED8] dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
          : 'border-transparent text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-white/[0.07] dark:hover:text-[#F8FAFC]',
        disabled && 'opacity-45 pointer-events-none',
        className,
      )}
      {...props}
    >
      <span className="inline-flex shrink-0 items-center justify-center">{icon}</span>
      <span className="inline-flex items-center gap-0.5 whitespace-nowrap leading-tight tracking-[-0.01em]">
        <span>{label}</span>
        {hasMenu && (
          <svg
            width="9"
            height="9"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={cn('opacity-65 transition-transform duration-150', menuOpen && 'rotate-180')}
          >
            <path d="m3 4.5 3 3 3-3" />
          </svg>
        )}
      </span>
      {active && layout === 'inline' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-current"
        />
      )}
    </button>
  );
}

function PillDivider({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      aria-hidden="true"
      data-slot="pill-divider"
      className={cn('mx-1 h-6 w-px shrink-0 bg-[var(--line-soft,#E2E8F0)]', className)}
      {...props}
    />
  );
}

export interface PillPrimaryCtaProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode;
}

/**
 * Primary trailing CTA inside the Floating Pill (`✓ Finish Sketch` in Mockups #05, #11, #12).
 */
function PillPrimaryCta({ icon, className, children, ...props }: PillPrimaryCtaProps) {
  return (
    <button
      type="button"
      data-slot="pill-primary-cta"
      className={cn(
        'studio-pill-primary-cta inline-flex h-[34px] shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 rounded-[10px] border-0 bg-[#2563EB] px-3.5 text-[12px] font-semibold text-white dark:bg-[#2DD4BF] dark:text-[#0F172A] shadow-xs transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-45',
        className,
      )}
      {...props}
    >
      {icon ?? (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      )}
      <span className="whitespace-nowrap">{children}</span>
    </button>
  );
}

/**
 * Mockup #12 Section 02 Expanded Dropdown Popover (`min-width: 240px`, `border-radius: 8px~10px`, `32px` items).
 */
function ToolbarPopoverMenu({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="menu"
      data-slot="toolbar-popover-menu"
      className={cn(
        'studio-toolbar-popover min-w-[248px] max-w-[320px] max-h-[min(520px,calc(100vh-132px))] overflow-y-auto rounded-[10px] border border-[var(--line-soft,#E2E8F0)] bg-[var(--studio-elevated,#FFFFFF)] p-1.5 text-[12px] text-[var(--studio-ink,#1E293B)] shadow-[0_14px_34px_rgba(15,23,42,0.15)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function ToolbarPopoverSection({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="toolbar-popover-section"
      className={cn(
        'px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-[0.06em] text-muted-foreground uppercase',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function ToolbarPopoverDivider({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="separator"
      data-slot="toolbar-popover-divider"
      className={cn('my-1 h-px bg-border/75', className)}
      {...props}
    />
  );
}

function ToolbarShortcutChip({ className, children, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="toolbar-shortcut-chip"
      className={cn(
        'inline-flex h-[18px] shrink-0 items-center justify-center rounded-[4px] border border-border/80 bg-muted/65 px-1.5 font-sans text-[10px] font-medium tracking-tight text-muted-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </kbd>
  );
}

export interface ToolbarPopoverItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode;
  shortcut?: ReactNode;
  description?: ReactNode;
  active?: boolean;
  checked?: boolean;
}

/**
 * Mockup #12 Section 02 Popover Menu Row (`32px` min-height, thin icon, label, trailing shortcut chip).
 */
function ToolbarPopoverItem({
  icon,
  shortcut,
  description,
  active = false,
  checked = false,
  disabled,
  className,
  children,
  ...props
}: ToolbarPopoverItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      data-slot="toolbar-popover-item"
      data-state={active ? 'on' : 'idle'}
      disabled={disabled}
      className={cn(
        'studio-toolbar-popover-item flex min-h-[32px] w-full cursor-pointer select-none items-center justify-between gap-2.5 rounded-[7px] border-0 px-2.5 py-1 text-left text-[12px] font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring',
        active
          ? 'bg-[var(--studio-accent-soft,#EFF6FF)] font-semibold text-[var(--studio-accent-text,#2563EB)]'
          : 'bg-transparent text-[var(--studio-ink,#1E293B)] hover:bg-[var(--studio-surface-hover,#F1F5F9)] hover:text-[var(--studio-ink,#0F172A)]',
        disabled && 'opacity-45 cursor-not-allowed hover:bg-transparent',
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        {icon && <span className="inline-flex size-4 shrink-0 items-center justify-center opacity-90">{icon}</span>}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate leading-snug">{children}</span>
          {description && (
            <span className="truncate text-[10.5px] font-normal leading-tight text-muted-foreground">
              {description}
            </span>
          )}
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1.5">
        {checked && (
          <span className="text-[11px] font-semibold text-[var(--studio-accent-text,#2563EB)]" aria-hidden="true">
            ✓
          </span>
        )}
        {shortcut ? (
          typeof shortcut === 'string' ? <ToolbarShortcutChip>{shortcut}</ToolbarShortcutChip> : shortcut
        ) : null}
      </span>
    </button>
  );
}

export {
  FloatingPillToolbar,
  PillToolButton,
  PillDivider,
  PillPrimaryCta,
  ToolbarPopoverMenu,
  ToolbarPopoverSection,
  ToolbarPopoverDivider,
  ToolbarPopoverItem,
  ToolbarShortcutChip,
};
