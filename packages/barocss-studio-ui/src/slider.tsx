import * as SliderPrimitive from '@radix-ui/react-slider';
import { useMemo, type ChangeEvent, type ComponentProps, type FocusEventHandler, type PointerEventHandler } from 'react';
import { cn } from './utils';

type BaseSliderProps = Omit<
  ComponentProps<'input'>,
  'type' | 'value' | 'defaultValue' | 'min' | 'max' | 'step' | 'onChange' | 'onPointerUp' | 'onPointerCancel' | 'onBlur' | 'dir'
>;

export interface SliderProps extends BaseSliderProps {
  value?: number | string | readonly number[];
  defaultValue?: number | string | readonly number[];
  min?: number | string;
  max?: number | string;
  step?: number | string;
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  onPointerUp?: PointerEventHandler<HTMLElement>;
  onPointerCancel?: PointerEventHandler<HTMLElement>;
  onBlur?: FocusEventHandler<HTMLElement>;
  dir?: 'ltr' | 'rtl';
}

function toFiniteNumber(raw: number | string | undefined, fallback: number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function normalizeValueArray(
  raw: number | string | readonly number[] | undefined,
): number[] | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    const list = raw.filter(v => typeof v === 'number' && Number.isFinite(v));
    return list.length > 0 ? list : undefined;
  }
  const n = toFiniteNumber(raw as number | string, Number.NaN);
  return Number.isFinite(n) ? [n] : undefined;
}

function resolveRadixStep(raw: number | string | undefined, minNum: number, maxNum: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim() !== '' && raw !== 'any') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const span = Math.abs(maxNum - minNum);
  if (span > 0 && span <= 2) return 0.01;
  if (span > 2 && span <= 20) return 0.05;
  return 0.1;
}

/**
 * Precision Graphite & Cobalt Radix/shadcn Slider (`@barocss/studio-ui/slider`).
 * Renders an accessible filled-track slider while staying compatible with both
 * `onValueChange(number)` and legacy input-style `onChange(event)` callers.
 */
function Slider({
  className,
  value,
  defaultValue,
  min = 0,
  max = 100,
  step,
  disabled,
  name,
  id,
  dir,
  onValueChange,
  onValueCommit,
  onChange,
  onPointerUp,
  onPointerCancel,
  onBlur,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-valuetext': ariaValueText,
  'aria-invalid': ariaInvalid,
  title,
  ...props
}: SliderProps) {
  const minNum = toFiniteNumber(min, 0);
  const maxNum = toFiniteNumber(max, 100);
  const safeMax = maxNum > minNum ? maxNum : minNum + 1;
  const resolvedStep = resolveRadixStep(step, minNum, safeMax);
  const normalizedValue = normalizeValueArray(value);
  const normalizedDefault = normalizeValueArray(defaultValue);

  const normalizedValueKey = normalizedValue ? normalizedValue.join(',') : '';
  const normalizedDefaultKey = normalizedDefault ? normalizedDefault.join(',') : '';

  const clampedValue = useMemo(
    () => (normalizedValueKey === '' ? undefined : normalizedValueKey.split(',').map(v => Math.min(safeMax, Math.max(minNum, Number(v))))),
    [normalizedValueKey, minNum, safeMax],
  );
  const clampedDefault = useMemo(
    () => (normalizedDefaultKey === '' ? undefined : normalizedDefaultKey.split(',').map(v => Math.min(safeMax, Math.max(minNum, Number(v))))),
    [normalizedDefaultKey, minNum, safeMax],
  );

  const emitChange = (next: number) => {
    onValueChange?.(next);
    if (onChange) {
      const targetShim = { value: String(next), valueAsNumber: next };
      onChange({
        target: targetShim,
        currentTarget: targetShim,
      } as unknown as ChangeEvent<HTMLInputElement>);
    }
  };

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      dir={dir}
      min={minNum}
      max={safeMax}
      step={resolvedStep}
      disabled={disabled}
      name={name}
      title={title}
      value={clampedValue}
      defaultValue={clampedValue === undefined ? (clampedDefault ?? [minNum]) : undefined}
      onValueChange={vals => {
        const next = vals[0];
        if (typeof next === 'number' && Number.isFinite(next)) emitChange(next);
      }}
      onValueCommit={vals => {
        const next = vals[0];
        if (typeof next === 'number' && Number.isFinite(next)) onValueCommit?.(next);
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={cn(
        'studio-radix-slider relative flex h-5 w-full min-w-0 touch-none select-none items-center data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
        className,
      )}
      {...(props as ComponentProps<typeof SliderPrimitive.Root>)}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-slate-300/80 dark:bg-slate-700/90"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute h-full rounded-full bg-primary"
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-valuetext={ariaValueText}
        aria-invalid={ariaInvalid}
        onBlur={onBlur}
        className="block size-3.5 shrink-0 cursor-pointer rounded-full border-2 border-primary bg-background shadow-sm transition-[transform,box-shadow] duration-100 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none"
      />
    </SliderPrimitive.Root>
  );
}

export { Slider };
