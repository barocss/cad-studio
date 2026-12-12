import type { ComponentProps } from 'react';
import { cn } from './utils';

export interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type'> {
  /** Convenience handler invoked alongside `onChange` with the next boolean state. */
  onCheckedChange?: (checked: boolean) => void;
}

/**
 * Precision Graphite & Cobalt checkbox primitive (`@barocss/studio-ui/checkbox`).
 * Preserves native `<input type="checkbox">` keyboard, label, and ARIA contracts
 * while centralizing size, focus ring, and cobalt accent styling.
 */
function Checkbox({ className, onChange, onCheckedChange, ...props }: CheckboxProps) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        'size-3.5 shrink-0 cursor-pointer rounded-[3px] border border-input bg-[var(--studio-field)] accent-[var(--accent)] transition-[border-color,box-shadow] duration-120 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      onChange={event => {
        onChange?.(event);
        onCheckedChange?.(event.currentTarget.checked);
      }}
      {...props}
    />
  );
}

export { Checkbox };
