import type { ComponentProps, CSSProperties } from 'react';
import { cn } from './utils';

const NATIVE_SELECT_CHEVRON_BG =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none'%3E%3Cpath d='M4.25 6.25L8 10L11.75 6.25' stroke='%238b93a5' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;

function NativeSelect({ className, style, ...props }: ComponentProps<'select'>) {
  const mergedStyle: CSSProperties = {
    appearance: 'none',
    WebkitAppearance: 'none',
    MozAppearance: 'none',
    backgroundImage: NATIVE_SELECT_CHEVRON_BG,
    backgroundPosition: 'right 0.375rem center',
    backgroundSize: '0.875rem 0.875rem',
    backgroundRepeat: 'no-repeat',
    ...style,
  };
  return (
    <select
      data-slot="native-select"
      className={cn(
        'h-7 w-full min-w-0 cursor-pointer appearance-none truncate rounded-md border border-input bg-[var(--studio-field)] bg-no-repeat pl-2 pr-7 text-[12px] text-foreground transition-[border-color,box-shadow,background-color] duration-120 outline-none hover:border-[var(--studio-border-strong)] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-55',
        className,
      )}
      style={mergedStyle}
      {...props}
    />
  );
}

export { NativeSelect };
