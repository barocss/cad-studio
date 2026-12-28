import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import type { ChangeEvent, ComponentProps } from 'react';
import { cn } from './utils';

type BaseCheckboxProps = Omit<ComponentProps<'input'>, 'type' | 'checked' | 'defaultChecked' | 'onChange' | 'value'>;

export interface CheckboxProps extends BaseCheckboxProps {
  value?: string | number | readonly string[];
  checked?: boolean | 'indeterminate';
  defaultChecked?: boolean | 'indeterminate';
  /** Convenience handler invoked alongside `onChange` with the next boolean state. */
  onCheckedChange?: (checked: boolean) => void;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
}

/**
 * Precision Graphite & Cobalt Radix/shadcn Checkbox (`@barocss/studio-ui/checkbox`).
 * Renders an accessible Radix checkbox with a crisp SVG checkmark indicator while
 * remaining compatible with both `onCheckedChange(boolean)` and legacy `onChange(event)` callers.
 */
function Checkbox({
  className,
  value,
  checked,
  defaultChecked,
  disabled,
  required,
  name,
  id,
  onChange,
  onCheckedChange,
  ...props
}: CheckboxProps) {
  const stringValue = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined;
  return (
    <CheckboxPrimitive.Root
      id={id}
      name={name}
      value={stringValue}
      checked={checked}
      defaultChecked={defaultChecked}
      disabled={disabled}
      required={required}
      data-slot="checkbox"
      onCheckedChange={nextState => {
        const nextChecked = nextState === true;
        onCheckedChange?.(nextChecked);
        if (onChange) {
          const targetShim = { checked: nextChecked, value: stringValue ?? 'on' };
          onChange({
            target: targetShim,
            currentTarget: targetShim,
          } as unknown as ChangeEvent<HTMLInputElement>);
        }
      }}
      className={cn(
        'peer inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-[var(--studio-border-strong)] bg-[var(--studio-field)] text-primary-foreground shadow-2xs transition-[border-color,background-color,box-shadow] duration-120 hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary',
        className,
      )}
      {...(props as ComponentProps<typeof CheckboxPrimitive.Root>)}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        {checked === 'indeterminate' ? (
          <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" className="size-2.5">
            <path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        ) : (
          <svg aria-hidden="true" viewBox="0 0 12 12" fill="none" className="size-3">
            <path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
