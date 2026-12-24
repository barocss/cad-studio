import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';

/**
 * Segmented dock tab bar (`role="tablist"`) for top-level CAD studio panels
 * (e.g., `Tree | Specs | Versions` or `Properties | Display | Labs`).
 */
function DockTabs({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="tablist"
      data-slot="dock-tabs"
      className={cn(
        'flex gap-0.5 rounded-[8px] border border-border/70 bg-[var(--studio-field)] p-0.5',
        className,
      )}
      {...props}
    />
  );
}

export interface DockTabProps extends ComponentProps<'button'> {
  active?: boolean;
  badge?: ReactNode;
  cadTabId?: string;
}

function DockTab({ active = false, badge, cadTabId, className, children, ...props }: DockTabProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-slot="dock-tab"
      data-state={active ? 'active' : 'inactive'}
      data-cad-tab={cadTabId}
      className={cn(
        'inline-flex h-[26px] min-w-0 flex-[1_1_auto] overflow-hidden text-ellipsis cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] border-0 px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        active
          ? 'bg-[var(--studio-surface-active)] font-semibold text-foreground shadow-2xs'
          : 'bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        className,
      )}
      {...props}
    >
      {children}
      {badge !== undefined && badge !== null && badge !== false && (
        <span
          data-slot="dock-tab-badge"
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground"
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export interface InspectorSectionProps extends Omit<ComponentProps<'section'>, 'title'> {
  title?: ReactNode;
  meta?: ReactNode;
}

/**
 * Structured flat CAD inspector section (Mockup #15) with uppercase 10.5px header,
 * optional trailing metadata/actions, and 1px hairline top divider when stacked.
 */
function InspectorSection({ title, meta, className, children, ...props }: InspectorSectionProps) {
  return (
    <section
      data-slot="inspector-section"
      className={cn(
        'insp-flat-section flex flex-col gap-2 [&+&]:border-t [&+&]:border-border/70 [&+&]:pt-2.5',
        className,
      )}
      {...props}
    >
      {(title || meta) && (
        <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-x-2 gap-y-1">
          {title && (
            <span className="min-w-0 flex-1 basis-[140px] whitespace-normal break-words text-[10.5px] leading-snug font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              {title}
            </span>
          )}
          {meta && <div className="flex shrink-0 items-center gap-1">{meta}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export interface InspectorFieldRowProps extends ComponentProps<'div'> {
  label: ReactNode;
  htmlFor?: string;
  error?: ReactNode;
}

/**
 * 2-column horizontal CAD parameter row (`88px` label + `1fr` control, 32px target height — Mockups #02 & #15).
 */
function InspectorFieldRow({ label, htmlFor, error, className, children, ...props }: InspectorFieldRowProps) {
  return (
    <div data-slot="inspector-field-row" className={cn('flex flex-col gap-1', className)} {...props}>
      <div className="insp-field-grid grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="truncate text-[12px] font-medium text-muted-foreground">
            {label}
          </label>
        ) : (
          <span className="truncate text-[12px] font-medium text-muted-foreground">{label}</span>
        )}
        <div className="min-w-0">{children}</div>
      </div>
      {error ? (
        <span className="text-[11px] leading-tight text-destructive" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export interface PickTargetChipProps extends ComponentProps<'div'> {
  icon?: ReactNode;
  trailing?: ReactNode;
}

/**
 * Pick-Target Chip Selector (Mockup #15 Section 02):
 * Soft sky/teal selection target pill (`#0284C7` light / `#2DD4BF` dark) with crisp 1.25px target link glyph.
 */
function PickTargetChip({ icon, trailing, className, children, ...props }: PickTargetChipProps) {
  return (
    <div
      data-slot="pick-target-chip"
      className={cn(
        'pick-target-chip inline-flex max-w-full min-h-[26px] items-center gap-1.5 rounded-[7px] border px-2 py-0.5 text-[11.5px] font-medium leading-snug',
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
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 opacity-85"
          aria-hidden="true"
        >
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </div>
  );
}

/** 2-column compact engineering telemetry grid (`Mass`, `Volume`, `Surface`, `COM`, wide `Bounds`). */
function MetricGrid({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="metric-grid" className={cn('grid grid-cols-2 gap-1.5', className)} {...props} />;
}

export interface MetricCardProps extends ComponentProps<'div'> {
  label: ReactNode;
  value: ReactNode;
  wide?: boolean;
  action?: ReactNode;
}

function MetricCard({ label, value, wide = false, action, className, ...props }: MetricCardProps) {
  return (
    <div
      data-slot="metric-card"
      data-wide={wide ? 'true' : undefined}
      className={cn(
        'flex min-w-0 rounded-[7px] border border-border/60 bg-[var(--studio-field)] px-2.5 py-1.5',
        wide ? 'col-span-2 flex-row items-center justify-between gap-2' : 'flex-col gap-0.5',
        className,
      )}
      {...props}
    >
      <div className="min-w-0">
        <span className="block text-[10.5px] leading-tight font-medium text-muted-foreground">{label}</span>
        <b
          className={cn(
            'block text-[12px] leading-snug font-semibold text-foreground tabular-nums',
            wide ? 'whitespace-normal break-words' : 'truncate',
          )}
        >
          {value}
        </b>
      </div>
      {action}
    </div>
  );
}

/** 3-slot inline toggle strip for quick CAD visibility/display toggles (`Visible`, `Ghost`, `Box`). */
function TogglePillBar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="toggle-pill-bar"
      className={cn('grid grid-cols-3 gap-1.5', className)}
      {...props}
    />
  );
}

export interface TogglePillProps extends Omit<ComponentProps<'input'>, 'type'> {
  label: ReactNode;
  compact?: boolean;
}

function TogglePill({ label, checked, compact = false, className, ...props }: TogglePillProps) {
  return (
    <label
      data-slot="toggle-pill"
      data-state={checked ? 'on' : 'off'}
      className={cn(
        'inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-md border font-medium transition-colors',
        compact ? 'h-6 px-2 text-[11px]' : 'h-7 px-2 text-[11.5px]',
        checked
          ? 'border-[var(--studio-accent-border)] bg-[var(--studio-accent-soft)] font-semibold text-[var(--studio-accent-text)]'
          : 'border-border bg-secondary text-foreground/85 hover:border-[var(--studio-border-strong)] hover:text-foreground',
        className,
      )}
    >
      <input type="checkbox" checked={checked} className="size-3.5 cursor-pointer accent-[var(--studio-accent)]" {...props} />
      <span>{label}</span>
    </label>
  );
}

function ThinDisclosureChevron({ open }: { open?: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn(
        'insp-disclosure-chevron shrink-0 text-muted-foreground transition-transform duration-150',
        open && 'rotate-90',
      )}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export interface InspectorDisclosureProps extends Omit<ComponentProps<'div'>, 'title'> {
  title: ReactNode;
  summaryValue?: ReactNode;
  open: boolean;
  onToggle: () => void;
  toggleDataAttr?: Record<string, string | boolean | undefined>;
}

/**
 * Unified flat hairline collapsible disclosure section (`Print Face`, `Body`, `Appearance`, `Material & Mass`).
 */
function InspectorDisclosure({
  title,
  summaryValue,
  open,
  onToggle,
  toggleDataAttr,
  className,
  children,
  ...props
}: InspectorDisclosureProps) {
  return (
    <div
      data-slot="inspector-disclosure"
      data-state={open ? 'open' : 'closed'}
      className={cn('insp-hairline-disclosure border-t border-border/70', className)}
      {...props}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        {...toggleDataAttr}
        className="insp-hairline-trigger flex h-8 w-full cursor-pointer select-none items-center justify-between gap-2 rounded-[6px] border-0 bg-transparent px-1 text-left text-[12px] font-medium text-foreground/90 transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <ThinDisclosureChevron open={open} />
          <span className="truncate">{title}</span>
        </span>
        {summaryValue !== undefined && summaryValue !== null && summaryValue !== false && (
          <span className="max-w-[140px] shrink-0 truncate text-[11.5px] font-normal text-muted-foreground tabular-nums">
            {summaryValue}
          </span>
        )}
      </button>
      <div className={cn("insp-hairline-content flex-col gap-2 pt-1 pb-2.5 pl-1", open ? "flex" : "hidden")} hidden={!open}>
        {children}
      </div>
    </div>
  );
}

export interface InspectorAccordionProps extends ComponentProps<'details'> {
  summary: ReactNode;
  summaryMeta?: ReactNode;
}

/**
 * Unified native `<details>` CAD disclosure section (`Inertia details`, `Diagnostics`, `Edge continuity`)
 * matching `InspectorDisclosure`'s clean flat hairline rhythm (zero heavy outer box border).
 */
function InspectorAccordion({ summary, summaryMeta, className, children, ...props }: InspectorAccordionProps) {
  return (
    <details
      data-slot="inspector-accordion"
      className={cn('insp-hairline-accordion group border-t border-border/70', className)}
      {...props}
    >
      <summary className="insp-hairline-trigger flex h-8 cursor-pointer list-none select-none items-center justify-between gap-2 rounded-[6px] px-1 text-[12px] font-medium text-foreground/90 transition-colors hover:bg-accent/70 hover:text-foreground [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-90"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
          <span className="min-w-0 truncate">{summary}</span>
        </span>
        {summaryMeta !== undefined && summaryMeta !== null && (
          <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground tabular-nums">{summaryMeta}</span>
        )}
      </summary>
      <div className="insp-hairline-content flex flex-col gap-1.5 pt-1 pb-2.5 pl-4 pr-1">{children}</div>
    </details>
  );
}

export interface InspectorDrawerHeaderProps extends Omit<ComponentProps<'div'>, 'title'> {
  title: ReactNode;
  subtitle?: ReactNode;
  onHelp?: () => void;
  onClose?: () => void;
  helpLabel?: string;
  closeLabel?: string;
  actions?: ReactNode;
}

/**
 * Mockup #15 `48px` Sticky Right Inspector Drawer Header (`Active Edit: Fillet`, breadcrumb subtitle, `?` & `×`).
 */
function InspectorDrawerHeader({
  title,
  subtitle,
  onHelp,
  onClose,
  helpLabel = 'Help',
  closeLabel = 'Close',
  actions,
  className,
  ...props
}: InspectorDrawerHeaderProps) {
  return (
    <div
      data-slot="inspector-drawer-header"
      className={cn(
        'insp-drawer-header flex min-h-[48px] shrink-0 items-center justify-between gap-2 border-b border-border/75 px-3.5 py-2',
        className,
      )}
      {...props}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold leading-tight text-foreground">{title}</div>
        {subtitle && (
          <div className="mt-0.5 truncate text-[11px] font-normal leading-tight text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        {onHelp && (
          <button
            type="button"
            aria-label={helpLabel}
            title={helpLabel}
            onClick={onHelp}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" />
              <path d="M9.4 9.3a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.3-2.6 3.8" />
              <circle cx="12" cy="17.2" r="0.6" fill="currentColor" />
            </svg>
          </button>
        )}
        {onClose && (
          <button
            type="button"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

export interface InspectorStickyFooterProps extends ComponentProps<'div'> {
  leading?: ReactNode;
}

/**
 * Mockup #05 & #15 `52px` Sticky Inspector Action Footer (`[Cancel]` + `[Apply]` / `[Finish Sketch]`).
 */
function InspectorStickyFooter({ leading, className, children, ...props }: InspectorStickyFooterProps) {
  return (
    <div
      data-slot="inspector-sticky-footer"
      className={cn(
        'insp-sticky-footer flex w-full min-h-[52px] shrink-0 items-center justify-between gap-2 border-t border-border/75 bg-[var(--studio-elevated)] px-3.5 py-2',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-1.5">{leading}</div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export interface CadPrefixUnitInputProps extends Omit<ComponentProps<'input'>, 'prefix'> {
  prefixLabel?: ReactNode;
  unit?: ReactNode;
  invalid?: boolean;
  errorText?: ReactNode;
  onStep?: (delta: 1 | -1) => void;
  trailingSlot?: ReactNode;
  wrapperClassName?: string;
}

/**
 * Mockup #15 Section 02 Single-Box Integrated Numeric Field (`Radius: 8.00 mm ▲▼`):
 * - Inline muted prefix (`Radius:`), tabular value, inline unit (`mm`, `deg`), and vertical `▲/▼` steppers.
 * - Clean focus ring (`#2563EB` light / `#2DD4BF` dark) and destructive error border + helper message.
 */
function CadPrefixUnitInput({
  prefixLabel,
  unit,
  invalid = false,
  errorText,
  onStep,
  trailingSlot,
  disabled,
  className,
  wrapperClassName,
  ...props
}: CadPrefixUnitInputProps) {
  return (
    <div data-slot="cad-prefix-unit-wrap" className={cn('flex w-full min-w-0 flex-col gap-1', wrapperClassName)}>
      <div
        data-slot="cad-prefix-unit-input"
        data-invalid={invalid ? 'true' : undefined}
        className={cn(
          'cad-prefix-unit-box inline-flex h-[32px] w-full min-w-0 items-center overflow-hidden rounded-[7px] border border-border bg-[var(--studio-field)] transition-[border-color,box-shadow] duration-120 hover:border-[var(--studio-border-strong)] focus-within:border-[var(--studio-accent,#2563EB)] focus-within:ring-2 focus-within:ring-[var(--studio-accent,#2563EB)]/22',
          invalid && 'border-destructive focus-within:border-destructive focus-within:ring-destructive/25',
          disabled && 'opacity-55 pointer-events-none',
        )}
      >
        {prefixLabel && (
          <span className="shrink-0 select-none pl-2.5 pr-1 text-[12px] font-normal text-muted-foreground">
            {prefixLabel}
          </span>
        )}
        <input
          disabled={disabled}
          aria-invalid={invalid || undefined}
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent px-2 py-0 text-[12px] font-medium text-foreground tabular-nums outline-none placeholder:text-muted-foreground/75 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
            prefixLabel && 'pl-1',
            className,
          )}
          {...props}
        />
        {unit && (
          <span className="shrink-0 select-none pr-2 text-[11px] font-normal text-muted-foreground">
            {unit}
          </span>
        )}
        {trailingSlot}
        {onStep && !disabled && (
          <span className="flex h-full w-[19px] shrink-0 flex-col border-l border-border/70 bg-muted/30">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Increment"
              onClick={() => onStep(1)}
              className="flex flex-1 cursor-pointer items-center justify-center border-0 bg-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m3 7.5 3-3 3 3" />
              </svg>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Decrement"
              onClick={() => onStep(-1)}
              className="flex flex-1 cursor-pointer items-center justify-center border-0 border-t border-border/60 bg-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m3 4.5 3 3 3-3" />
              </svg>
            </button>
          </span>
        )}
      </div>
      {errorText ? (
        <span className="text-[11px] leading-tight text-destructive" role="alert">
          {errorText}
        </span>
      ) : null}
    </div>
  );
}

export interface PickTargetSelectorProps extends ComponentProps<'div'> {
  label: ReactNode;
  onClear?: () => void;
  clearAriaLabel?: string;
  addLabel?: ReactNode;
  onAdd?: () => void;
}

/**
 * Mockup #15 Section 01 & 02 Pick-Target Chip + Dashed `+ Add Edges` Action Pair.
 */
function PickTargetSelector({
  label,
  onClear,
  clearAriaLabel = 'Clear selection',
  addLabel,
  onAdd,
  className,
  ...props
}: PickTargetSelectorProps) {
  return (
    <div data-slot="pick-target-selector" className={cn('flex flex-wrap items-center gap-1.5', className)} {...props}>
      <PickTargetChip
        trailing={
          onClear ? (
            <button
              type="button"
              aria-label={clearAriaLabel}
              onClick={onClear}
              className="ml-0.5 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-current opacity-70 hover:opacity-100"
            >
              ×
            </button>
          ) : undefined
        }
      >
        {label}
      </PickTargetChip>
      {addLabel && onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex h-[26px] shrink-0 cursor-pointer items-center gap-1 rounded-[7px] border border-dashed border-border bg-transparent px-2.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:border-[var(--studio-accent,#2563EB)] hover:text-foreground"
        >
          {addLabel}
        </button>
      )}
    </div>
  );
}

export interface SliderWithReadoutProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  ariaLabel?: string;
  onValueChange: (next: number) => void;
  onDragEnd?: () => void;
  className?: string;
}

/**
 * Mockup #15 Section 01 & 02 Slider with Range Labels (`0.1` .. `25.0`) + Paired Readout Pill (`8.00 mm`).
 */
function SliderWithReadout({
  min,
  max,
  step = 0.1,
  value,
  unit = 'mm',
  ariaLabel,
  onValueChange,
  onDragEnd,
  className,
}: SliderWithReadoutProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const outOfRange = Number.isFinite(value) && (value < min - 1e-9 || value > max + 1e-9);
  const hasFraction = Number.isFinite(value) && Math.abs(value - Math.round(value)) > 1e-6;
  const cleanDecimal = (v: number): string => {
    const r = Math.round(v * 100) / 100;
    return Object.is(r, -0) ? '0' : String(r);
  };
  const formatted = Number.isInteger(step)
    ? (hasFraction ? cleanDecimal(value) : String(Math.round(value)))
    : value.toFixed(step < 0.5 ? 2 : 1);
  return (
    <div data-slot="slider-with-readout" data-out-of-range={outOfRange ? 'true' : undefined} className={cn('flex items-center gap-2.5 pt-0.5', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <input
          type="range"
          aria-label={ariaLabel}
          min={min}
          max={max}
          step={step}
          value={clamped}
          onChange={e => {
            const parsed = Number(e.currentTarget.value);
            if (Number.isFinite(parsed)) onValueChange(parsed);
          }}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          onBlur={onDragEnd}
          className="studio-range-slider h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-[var(--studio-accent,#2563EB)] focus-visible:outline-none dark:bg-slate-700"
        />
        <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
          <span>{min}</span>
          <span>{max}</span>
        </div>
      </div>
      <span
        data-out-of-range={outOfRange ? 'true' : undefined}
        className={cn(
          'inline-flex h-[26px] shrink-0 items-center justify-center rounded-[6px] border px-2 text-[11.5px] font-medium tabular-nums',
          outOfRange
            ? 'border-destructive/70 bg-destructive/10 text-destructive'
            : 'border-border bg-[var(--studio-field)] text-foreground',
        )}
      >
        {formatted}{unit === '°' ? '°' : unit ? ` ${unit}` : ''}
      </span>
    </div>
  );
}

export interface InspectorCalloutProps extends ComponentProps<'div'> {
  tone?: 'info' | 'warning' | 'error';
}

/**
 * Mockup #15 Section 02 Inline Status Callout Banner (`info` blue tint `ⓘ`, `warning` amber tint `⚠`, `error` red tint).
 */
function InspectorCallout({ tone = 'info', className, children, ...props }: InspectorCalloutProps) {
  return (
    <div
      role="status"
      data-slot="inspector-callout"
      data-tone={tone}
      className={cn(
        'insp-callout flex items-start gap-2 rounded-[7px] border px-2.5 py-1.5 text-[11.5px] leading-snug',
        tone === 'info' &&
          'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A] dark:border-[#1E4E5F] dark:bg-[#11262E] dark:text-[#A5F3FC]',
        tone === 'warning' &&
          'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] dark:border-[#78350F] dark:bg-[#2A1C08] dark:text-[#FDE68A]',
        tone === 'error' &&
          'border-red-300 bg-red-50 text-red-900 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200',
        className,
      )}
      {...props}
    >
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {tone === 'info' ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m10.3 3.9-8.1 14A2 2 0 0 0 3.9 21h16.2a2 2 0 0 0 1.7-3.1l-8.1-14a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export interface InspectorToggleRowProps extends ComponentProps<'div'> {
  label: ReactNode;
  control: ReactNode;
}

/**
 * Mockups #05 & #15 Clean 30px Horizontal Toggle / Checkbox Row (`Tangent Propagation`, `Grid Snap`, `Construction`).
 */
function InspectorToggleRow({ label, control, className, ...props }: InspectorToggleRowProps) {
  return (
    <div
      data-slot="inspector-toggle-row"
      className={cn('flex min-h-[28px] items-center justify-between gap-2 text-[12px]', className)}
      {...props}
    >
      <span className="min-w-0 truncate font-medium text-foreground/90">{label}</span>
      <span className="inline-flex shrink-0 items-center">{control}</span>
    </div>
  );
}

function ContextActionGrid({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="context-action-grid"
      className={cn('grid grid-cols-2 gap-1.5', className)}
      {...props}
    />
  );
}

export interface ContextActionTileProps extends ComponentProps<'button'> {
  icon?: ReactNode;
  primary?: boolean;
  shortcut?: string;
}

function ContextActionTile({ icon, primary = false, shortcut, className, children, ...props }: ContextActionTileProps) {
  return (
    <button
      type="button"
      data-slot="context-action-tile"
      className={cn(
        'inline-flex h-[30px] min-w-0 cursor-pointer select-none items-center justify-between gap-1.5 rounded-[7px] border px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45',
        primary
          ? 'border-[var(--studio-accent-border,#93C5FD)] bg-[var(--studio-accent-soft,#EFF6FF)] font-semibold text-[var(--studio-accent-text,#2563EB)] hover:opacity-92'
          : 'border-border bg-[var(--studio-field)] text-foreground hover:border-[var(--studio-border-strong)] hover:bg-accent/60',
        className,
      )}
      {...props}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {icon && <span className="inline-flex shrink-0 items-center opacity-90">{icon}</span>}
        <span className="truncate">{children}</span>
      </span>
      {shortcut && (
        <span className="shrink-0 font-mono text-[10px] font-normal text-muted-foreground opacity-80">{shortcut}</span>
      )}
    </button>
  );
}

export {
  DockTabs,
  DockTab,
  InspectorSection,
  InspectorFieldRow,
  PickTargetChip,
  MetricGrid,
  MetricCard,
  TogglePillBar,
  TogglePill,
  InspectorDisclosure,
  InspectorAccordion,
  InspectorDrawerHeader,
  InspectorStickyFooter,
  CadPrefixUnitInput,
  PickTargetSelector,
  SliderWithReadout,
  InspectorCallout,
  InspectorToggleRow,
  ContextActionGrid,
  ContextActionTile,
};
