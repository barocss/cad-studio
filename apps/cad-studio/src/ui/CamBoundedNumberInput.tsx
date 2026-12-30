import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  clampCamNumericInput,
  type CamNumericRange,
} from '../cam/camCutParamValidation';

export interface CamBoundedNumberInputProps {
  readonly value: number;
  readonly range: CamNumericRange;
  readonly step?: number;
  readonly fallback: number;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly dataAttr?: Record<string, string>;
  readonly onValueChange: (next: number) => void;
  readonly onClamped?: (edge: 'min' | 'max' | null) => void;
}

/**
 * Controlled numeric input for CAM parameters that enforces `[range.min, range.max]`
 * consistently across `onChange`, `onBlur`, and `Enter`:
 * - Negative numbers when `min >= 0` clamp immediately to `min` (never jumping to `max` or dropping `-`).
 * - Values above `max` clamp immediately to `max` (never allowing `Ø60`, `120000 RPM`, `450%`).
 * - Preserves max/min clamping banner across subsequent blur/Enter instead of clearing it (#1999).
 * - Partial positive prefixes (`< min`) remain editable until blur/Enter, then clamp to `min`.
 */
export function CamBoundedNumberInput({
  value,
  range,
  step: _step = 1,
  fallback,
  ariaLabel,
  className,
  dataAttr,
  onValueChange,
  onClamped,
}: CamBoundedNumberInputProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);
  const clampedDuringEditRef = useRef<'min' | 'max' | null>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitDraft = (raw: string) => {
    const res = clampCamNumericInput(raw, range, fallback);
    onValueChange(res.value);
    if (res.rawNumber !== null && res.rawNumber < 0 && range.min >= 0) {
      clampedDuringEditRef.current = 'min';
      onClamped?.('min');
    } else if (res.clamped !== null) {
      clampedDuringEditRef.current = res.clamped;
      onClamped?.(res.clamped);
    } else if (clampedDuringEditRef.current !== null) {
      // Preserve clamp notice raised during onChange (e.g. 999999 -> max) when user blurs/presses Enter (#1999).
      onClamped?.(clampedDuringEditRef.current);
    } else {
      onClamped?.(null);
    }
    setDraft(String(res.value));
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      className={className}
      {...dataAttr}
      onFocus={(e) => {
        setFocused(true);
        clampedDuringEditRef.current = null;
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          commitDraft(draft);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '' || raw.trim() === '-' || raw.trim() === '.') {
          return;
        }
        const res = clampCamNumericInput(raw, range, fallback);
        if (res.invalid || res.rawNumber === null) return;
        if (res.rawNumber < 0 && range.min >= 0) {
          clampedDuringEditRef.current = 'min';
          onValueChange(range.min);
          onClamped?.('min');
          setDraft(String(range.min));
          return;
        }
        if (res.rawNumber > range.max) {
          clampedDuringEditRef.current = 'max';
          onValueChange(range.max);
          onClamped?.('max');
          setDraft(String(range.max));
          return;
        }
        if (res.rawNumber >= range.min && res.rawNumber <= range.max) {
          clampedDuringEditRef.current = null;
          onValueChange(res.value);
          onClamped?.(null);
        }
      }}
    />
  );
}
