import type { ComponentProps } from 'react';
import { cn } from './utils';

export interface SwitchProps extends Omit<ComponentProps<'button'>, 'onChange' | 'type' | 'role'> {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}

/**
 * Precision Graphite & Cobalt accessible toggle switch (`@barocss/studio-ui/switch`).
 */
function Switch({ checked, onCheckedChange, className, disabled, onClick, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      data-state={checked ? 'checked' : 'unchecked'}
      disabled={disabled}
      onClick={event => {
        onClick?.(event);
        if (!disabled) onCheckedChange(!checked);
      }}
      className={cn(
        'studio-switch inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'is-checked bg-[var(--accent)]' : 'is-unchecked bg-slate-300 dark:bg-slate-600',
        className,
      )}
      {...props}
    >
      <span
        data-slot="switch-thumb"
        className={cn(
          'studio-switch-thumb pointer-events-none block size-3.5 rounded-full bg-white shadow-sm transition-transform duration-150',
          checked ? 'translate-x-3.5' : 'translate-x-0',
        )}
      />
    </button>
  );
}

export { Switch };
