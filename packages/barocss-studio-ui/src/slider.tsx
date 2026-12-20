import type { ComponentProps } from 'react';
import { cn } from './utils';

export interface SliderProps extends Omit<ComponentProps<'input'>, 'type'> {
  onValueChange?: (value: number) => void;
}

function Slider({ className, onChange, onValueChange, ...props }: SliderProps) {
  return (
    <input
      type="range"
      data-slot="slider"
      className={cn(
        'studio-range-slider h-1.5 w-full min-w-0 cursor-pointer appearance-none rounded-full bg-slate-200 accent-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-700',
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
