import type { ComponentProps } from 'react';
import { cn } from './utils';

export interface SliderProps extends Omit<ComponentProps<'input'>, 'type'> {
  /** Convenience handler invoked alongside `onChange` with the parsed numeric value. */
  onValueChange?: (value: number) => void;
}

/**
 * Precision Graphite & Cobalt range slider primitive (`@barocss/studio-ui/slider`).
 * Preserves native `<input type="range">` keyboard step/min/max/ARIA semantics
 * with unified track height and cobalt accent styling.
 */
function Slider({ className, onChange, onValueChange, ...props }: SliderProps) {
  return (
    <input
      type="range"
      data-slot="slider"
      className={cn(
        'h-1.5 w-full min-w-0 cursor-pointer appearance-auto accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      onChange={event => {
        onChange?.(event);
        const parsed = Number(event.currentTarget.value);
        if (Number.isFinite(parsed)) onValueChange?.(parsed);
      }}
      {...props}
    />
  );
}

export { Slider };
