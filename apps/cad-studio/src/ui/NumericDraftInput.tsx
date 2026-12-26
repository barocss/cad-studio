import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';
import { handleNumericFieldDraftEdit } from '../features/plastic/sheetPlasticInputGuards';

export interface NumericDraftRule {
  readonly min?: number;
  readonly max?: number;
  readonly exclusiveMin?: number;
  readonly exclusiveMax?: number;
  readonly step?: number;
}

export function formatNumericDraft(value: number): string {
  return Number.isFinite(value) ? String(value) : '0';
}

export function validateNumericDraft(raw: string, rule: NumericDraftRule = {}): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  if (rule.min !== undefined && n < rule.min) return null;
  if (rule.max !== undefined && n > rule.max) return null;
  if (rule.exclusiveMin !== undefined && !(n > rule.exclusiveMin)) return null;
  if (rule.exclusiveMax !== undefined && !(n < rule.exclusiveMax)) return null;
  return n;
}

/** Step a numeric draft value by ±step while respecting validation bounds. */
export function stepNumericDraft(
  currentText: string,
  fallbackValue: number,
  direction: 1 | -1,
  rule: NumericDraftRule,
): number | null {
  if (!rule.step) return null;
  const base = validateNumericDraft(currentText, {}) ?? fallbackValue;
  const candidate = Math.round((base + direction * rule.step) * 1e6) / 1e6;
  return validateNumericDraft(String(candidate), rule);
}

export interface NumericDraftInputProps {
  readonly value: number;
  readonly rule?: NumericDraftRule;
  readonly disabled?: boolean;
  /**
   * When true (e.g. inside `NodeEditor` where edits sit in a local draft until `Apply`),
   * valid finite inputs notify `onCommit` immediately during typing while preserving the
   * user's raw text buffer (`""`, `"-"`, `"0."`, `"1.0"`), enabling 1-click Apply/Reset (#365).
   */
  readonly commitOnChange?: boolean;
  /**
   * Tolerance when matching an incoming `value` prop back to our own most recent emission,
   * preventing snap-back on derived/round-tripped fields like thick-sheet BD/BA (#369).
   */
  readonly commitTolerance?: number;
  /** Invoked whenever `Escape`, `blur`, or `Enter` reverts an invalid/rejected draft back to `value` (#369). */
  readonly onRevert?: () => void;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly dataAttr?: Readonly<Record<string, string>>;
  /** Return `false` if domain-level validation rejects the value (keeps draft editable and clears on revert). */
  readonly onCommit: (next: number) => boolean | void;
  /** Optional Enter-key commit callback invoked after valid `onCommit` so enclosing editors can apply immediately (#2036). */
  readonly onSubmit?: (next: number, opener?: HTMLElement | null) => void;
}

/**
 * Buffered text-draft numeric input for CAD parameters (#363, #365, #369).
 * Preserves intermediate strings (`""`, `"-"`, `"0."`, `"1"`) while typing,
 * commits valid finite values cleanly without snap-back, reverts invalid/rejected drafts
 * on `blur` or `Escape` (notifying `onRevert`), and preserves focus text across derived round-trips.
 */
export const NumericDraftInput = memo(function NumericDraftInput({
  value,
  rule = {},
  disabled = false,
  commitOnChange = false,
  commitTolerance = 0,
  onRevert,
  ariaLabel,
  className,
  dataAttr,
  onCommit,
  onSubmit,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const lastEmittedRef = useRef<number | null>(null);
  const focusValueRef = useRef<number | null>(null);

  useEffect(() => {
    if (lastEmittedRef.current !== null && Math.abs(lastEmittedRef.current - value) <= commitTolerance) {
      lastEmittedRef.current = null;
      return;
    }
    lastEmittedRef.current = null;
    setDraft(null);
  }, [value, commitTolerance]);

  const emit = (next: number) => {
    if (next === value) return true;
    lastEmittedRef.current = next;
    const accepted = onCommit(next);
    if (accepted === false) {
      lastEmittedRef.current = null;
      return false;
    }
    return true;
  };

  const commitOrRevert = (raw: string, submitAfterCommit = false, opener?: HTMLElement | null) => {
    const parsed = validateNumericDraft(raw, rule);
    setDraft(null);
    focusValueRef.current = null;
    if (parsed === null) {
      onRevert?.();
      return;
    }
    if (parsed === value) {
      onRevert?.();
      if (submitAfterCommit) onSubmit?.(parsed, opener);
      return;
    }
    lastEmittedRef.current = null;
    const accepted = onCommit(parsed);
    if (accepted === false) {
      onRevert?.();
      return;
    }
    if (submitAfterCommit) onSubmit?.(parsed, opener);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    const code = e.code;
    if (code === 'Enter' || code === 'NumpadEnter' || (!code && e.key === 'Enter')) {
      e.preventDefault();
      e.stopPropagation();
      commitOrRevert(draft ?? formatNumericDraft(value), true, e.currentTarget);
      return;
    }
    if (code === 'Escape' || (!code && e.key === 'Escape')) {
      if (draft !== null) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.stopImmediatePropagation?.();
        const restore = focusValueRef.current;
        focusValueRef.current = null;
        lastEmittedRef.current = null;
        setDraft(null);
        onRevert?.();
        if (commitOnChange && restore !== null && restore !== value) {
          onCommit(restore);
        }
      }
      return;
    }
    const isArrowUp = code === 'ArrowUp' || (!code && e.key === 'ArrowUp');
    const isArrowDown = code === 'ArrowDown' || (!code && e.key === 'ArrowDown');
    if (!disabled && rule.step && (isArrowUp || isArrowDown)) {
      e.preventDefault();
      e.stopPropagation();
      const stepped = stepNumericDraft(
        draft ?? formatNumericDraft(value),
        value,
        isArrowUp ? 1 : -1,
        rule,
      );
      if (stepped !== null) {
        setDraft(null);
        if (stepped !== value) {
          lastEmittedRef.current = null;
          const accepted = onCommit(stepped);
          if (accepted === false) onRevert?.();
        } else {
          onRevert?.();
        }
      }
    }
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      disabled={disabled}
      aria-label={ariaLabel}
      value={draft ?? formatNumericDraft(value)}
      className={className}
      {...dataAttr}
      onFocus={() => {
        if (focusValueRef.current === null) focusValueRef.current = value;
      }}
      onChange={e => {
        const previous = draft ?? formatNumericDraft(value);
        const edit = handleNumericFieldDraftEdit(previous, e.target.value);
        const raw = edit.draftValue;
        if (focusValueRef.current === null) focusValueRef.current = value;
        setDraft(raw);
        if (commitOnChange && !edit.isIncomplete) {
          const parsed = validateNumericDraft(raw, rule);
          if (parsed !== null) {
            if (parsed !== value) emit(parsed);
            else onRevert?.();
          }
        }
      }}
      onBlur={() => {
        if (draft !== null) commitOrRevert(draft);
        else focusValueRef.current = null;
      }}
      onKeyDown={handleKeyDown}
    />
  );
});
