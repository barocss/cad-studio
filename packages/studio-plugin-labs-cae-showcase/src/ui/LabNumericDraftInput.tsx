import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { Input as BaseInput } from '@barocss/studio-ui/input';

export interface LabNumericBounds {
  readonly min?: number;
  readonly max?: number;
}

export type LabNumericInvalidReason =
  | 'ok'
  | 'empty'
  | 'non-finite'
  | 'below-min'
  | 'above-max';

export interface LabNumericDraftResult {
  readonly valid: boolean;
  readonly reason: LabNumericInvalidReason;
  readonly parsed: number | null;
  readonly clamped: number;
}

export function parseLabNumericBound(bound: number | string | undefined): number | undefined {
  if (bound === undefined || bound === '') return undefined;
  const n = typeof bound === 'number' ? bound : Number(bound);
  return Number.isFinite(n) ? n : undefined;
}

export function clampLabNumericValue(rawNumber: number, bounds: LabNumericBounds): number {
  let out = rawNumber;
  if (bounds.min !== undefined && out < bounds.min) out = bounds.min;
  if (bounds.max !== undefined && out > bounds.max) out = bounds.max;
  return out;
}

/**
 * Pure draft evaluator for Engineering Labs numeric inputs:
 * - Never mutates raw user text while typing (`""`, `"-"`, `"-10"`, `"550"`).
 * - Enforces BOTH `min` and `max` bounds and finite numeric parsing.
 * - Produces the exact clamped value to commit on blur / Enter.
 */
export function evaluateLabNumericDraft(
  raw: string,
  bounds: LabNumericBounds,
  fallback: number,
): LabNumericDraftResult {
  const safeFallback = clampLabNumericValue(Number.isFinite(fallback) ? fallback : (bounds.min ?? 0), bounds);
  const trimmed = raw.trim();
  if (
    trimmed === '' ||
    trimmed === '-' ||
    trimmed === '+' ||
    trimmed === '.' ||
    trimmed === '-.' ||
    trimmed === '+.'
  ) {
    return {
      valid: false,
      reason: 'empty',
      parsed: null,
      clamped: safeFallback,
    };
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n)) {
    return {
      valid: false,
      reason: 'non-finite',
      parsed: null,
      clamped: safeFallback,
    };
  }
  if (bounds.min !== undefined && n < bounds.min) {
    return {
      valid: false,
      reason: 'below-min',
      parsed: n,
      clamped: clampLabNumericValue(n, bounds),
    };
  }
  if (bounds.max !== undefined && n > bounds.max) {
    return {
      valid: false,
      reason: 'above-max',
      parsed: n,
      clamped: clampLabNumericValue(n, bounds),
    };
  }
  return {
    valid: true,
    reason: 'ok',
    parsed: n,
    clamped: n,
  };
}

function formatRangeHint(bounds: LabNumericBounds): string | undefined {
  if (bounds.min !== undefined && bounds.max !== undefined) {
    return `${bounds.min} ~ ${bounds.max}`;
  }
  if (bounds.min !== undefined) {
    return `≥ ${bounds.min}`;
  }
  if (bounds.max !== undefined) {
    return `≤ ${bounds.max}`;
  }
  return undefined;
}

function createSyntheticNumericChangeEvent(
  nextStr: string,
  el: HTMLInputElement | null,
): ChangeEvent<HTMLInputElement> {
  const target = el
    ? Object.create(el, {
        value: { value: nextStr, enumerable: true },
        valueAsNumber: { value: Number(nextStr), enumerable: true },
      })
    : ({
        value: nextStr,
        valueAsNumber: Number(nextStr),
      } as HTMLInputElement);
  return {
    target,
    currentTarget: target,
    type: 'change',
    bubbles: true,
    cancelable: false,
    defaultPrevented: false,
    eventPhase: 0,
    isTrusted: false,
    nativeEvent: new Event('change'),
    timeStamp: Date.now(),
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
    persist: () => {},
    preventDefault: () => {},
    stopPropagation: () => {},
  } as ChangeEvent<HTMLInputElement>;
}

export type LabNumericDraftInputProps = Omit<ComponentProps<'input'>, 'type'> & {
  readonly type?: 'number' | 'text';
};

/**
 * Shared buffered draft numeric input for all Engineering Labs solvers.
 * Keeps raw string `draft` while focused so typing `-10`, `-50`, `0`, or clearing
 * never snaps back to min/default and concatenates digits (`-10 -> 4010`).
 * Shows inline destructive border + `aria-invalid` when out of `[min, max]` or non-finite,
 * and clamps to `[min, max]` only on `onBlur` or `Enter`.
 */
export function LabNumericDraftInput({
  value,
  min,
  max,
  step,
  className,
  title,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: LabNumericDraftInputProps) {
  const minBound = parseLabNumericBound(min);
  const maxBound = parseLabNumericBound(max);
  const bounds = useMemo<LabNumericBounds>(
    () => ({ min: minBound, max: maxBound }),
    [minBound, maxBound],
  );
  const numericValue = typeof value === 'number' ? value : Number(value ?? 0);
  const displayValue = Number.isFinite(numericValue) ? String(numericValue) : '';

  const [draft, setDraft] = useState<string>(displayValue);
  const [focused, setFocused] = useState<boolean>(false);
  const lastValidRef = useRef<number>(
    Number.isFinite(numericValue) ? numericValue : (minBound ?? 0),
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (Number.isFinite(numericValue)) {
      lastValidRef.current = numericValue;
    }
    if (!focused) {
      setDraft(displayValue);
    }
  }, [displayValue, focused, numericValue]);

  const draftEval = useMemo(
    () => evaluateLabNumericDraft(draft, bounds, lastValidRef.current),
    [draft, bounds],
  );
  const isInvalid = focused && !draftEval.valid;
  const rangeHint = formatRangeHint(bounds);
  const effectiveTitle = isInvalid && rangeHint ? (title ? `${title} (${rangeHint})` : rangeHint) : title;

  const commitDraft = () => {
    const res = evaluateLabNumericDraft(draft, bounds, lastValidRef.current);
    const next = res.clamped;
    const nextStr = String(next);
    lastValidRef.current = next;
    setDraft(nextStr);
    if (onChange && (next !== numericValue || !res.valid)) {
      onChange(createSyntheticNumericChangeEvent(nextStr, inputRef.current));
    }
  };

  const handleFocus = (e: FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    if (Number.isFinite(numericValue)) {
      lastValidRef.current = numericValue;
    }
    onFocus?.(e);
  };

  const handleBlur = (e: FocusEvent<HTMLInputElement>) => {
    setFocused(false);
    commitDraft();
    onBlur?.(e);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    const res = evaluateLabNumericDraft(raw, bounds, lastValidRef.current);
    if (res.valid && res.parsed !== null) {
      lastValidRef.current = res.parsed;
      onChange?.(e);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commitDraft();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(displayValue);
      inputRef.current?.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const stepNum = parseLabNumericBound(step) ?? 1;
      if (stepNum > 0) {
        e.preventDefault();
        const base = draftEval.parsed ?? lastValidRef.current;
        const delta = e.key === 'ArrowUp' ? stepNum : -stepNum;
        const rawNext = Number((base + delta).toPrecision(12));
        const next = clampLabNumericValue(rawNext, bounds);
        const nextStr = String(next);
        lastValidRef.current = next;
        setDraft(nextStr);
        onChange?.(createSyntheticNumericChangeEvent(nextStr, inputRef.current));
      }
    }
    onKeyDown?.(e);
  };

  const invalidClass = isInvalid
    ? 'border-destructive text-destructive focus-visible:border-destructive focus-visible:ring-destructive/35'
    : '';
  const mergedClassName = [className, invalidClass].filter(Boolean).join(' ');

  return (
    <BaseInput
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="decimal"
      value={draft}
      title={effectiveTitle}
      aria-invalid={isInvalid ? 'true' : undefined}
      data-lab-numeric-input="true"
      data-min={minBound !== undefined ? String(minBound) : undefined}
      data-max={maxBound !== undefined ? String(maxBound) : undefined}
      data-numeric-out-of-range={isInvalid ? draftEval.reason : undefined}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      className={mergedClassName}
    />
  );
}

/**
 * Drop-in `Input` wrapper for Labs showcase panels:
 * automatically upgrades `type="number"` inputs to `LabNumericDraftInput` while
 * forwarding all non-numeric inputs directly to `@barocss/studio-ui/input`.
 */
export function Input(props: ComponentProps<'input'>) {
  if (props.type === 'number') {
    return <LabNumericDraftInput {...(props as LabNumericDraftInputProps)} />;
  }
  return <BaseInput {...props} />;
}
