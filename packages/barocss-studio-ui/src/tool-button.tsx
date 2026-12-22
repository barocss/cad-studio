import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const toolButtonVariants = cva(
  'tool inline-flex items-center justify-center rounded-md border border-transparent bg-transparent p-0 text-[color:var(--text-2)] cursor-pointer transition-[background-color,border-color,color,opacity] duration-120 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35',
  {
    variants: {
      state: {
        idle: '',
        on: 'on bg-primary text-primary-foreground hover:bg-[var(--studio-accent-hover)] hover:text-primary-foreground',
        off: 'off opacity-75',
      },
      size: { default: '', tiny: 'tiny' },
    },
    defaultVariants: { state: 'idle', size: 'default' },
  },
);

function ToolIconButton({
  className,
  state,
  size,
  title,
  disabled,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof toolButtonVariants>) {
  const tipOff = (props as Record<string, unknown>)['data-tip-off'];
  const resolvedTitle =
    title ??
    ((disabled || state === 'off') && typeof tipOff === 'string' && tipOff.trim().length > 0
      ? tipOff
      : undefined);
  return (
    <button
      data-slot="tool-button"
      type="button"
      disabled={disabled}
      title={resolvedTitle}
      className={cn(toolButtonVariants({ state, size }), className)}
      {...props}
    />
  );
}

export { ToolIconButton, toolButtonVariants };
