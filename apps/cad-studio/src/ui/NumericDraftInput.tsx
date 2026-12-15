import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';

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
  readonly ariaLabel: string;
  readonly className?: string;
  readonly dataAttr?: Readonly<Record<string, string>>;
  readonly onCommit: (next: number) => void;
}

/**
 * Buffered text-draft numeric input for CAD parameters (#363, #365).
 * Preserves intermediate strings (`""`, `"-"`, `"0."`, `"1"`) while typing,
 * commits valid finite values cleanly without snap-back, reverts invalid drafts on `blur`,
 * and cancels `Escape`-aborted edits back to the pre-focus value.
 */
export const NumericDraftInput = memo(function NumericDraftInput({
  value,
  rule = {},
  disabled = false,
  commitOnChange = false,
  ariaLabel,
  className,
  dataAttr,
  onCommit,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const lastEmittedRef = useRef<number | null>(null);
  const focusValueRef = useRef<number | null>(null);

  useEffect(() => {
    if (lastEmittedRef.current !== null && lastEmittedRef.current === value) {
      lastEmittedRef.current = null;
      return;
    }
    lastEmittedRef.current = null;
    setDraft(null);
  }, [value]);

  const emit = (next: number) => {
    if (next === value) return;
    lastEmittedRef.current = next;
    onCommit(next);
  };

  const commitOrRevert = (raw: string) => {
    const parsed = validateNumericDraft(raw, rule);
    setDraft(null);
    focusValueRef.current = null;
    if (parsed !== null && parsed !== value) {
      lastEmittedRef.current = null;
      onCommit(parsed);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitOrRevert(draft ?? formatNumericDraft(value));
      return;
    }
    if (e.key === 'Escape') {
      if (draft !== null) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.stopImmediatePropagation?.();
        const restore = focusValueRef.current;
        focusValueRef.current = null;
        lastEmittedRef.current = null;
        setDraft(null);
        if (commitOnChange && restore !== null && restore !== value) {
          onCommit(restore);
        }
      }
      return;
    }
    if (!disabled && rule.step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      const stepped = stepNumericDraft(
        draft ?? formatNumericDraft(value),
        value,
        e.key === 'ArrowUp' ? 1 : -1,
        rule,
      );
      if (stepped !== null) {
        setDraft(null);
        if (stepped !== value) {
          lastEmittedRef.current = null;
          onCommit(stepped);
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
        const raw = e.target.value;
        if (focusValueRef.current === null) focusValueRef.current = value;
        setDraft(raw);
        if (commitOnChange) {
          const parsed = validateNumericDraft(raw, rule);
          if (parsed !== null && parsed !== value) {
            emit(parsed);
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
