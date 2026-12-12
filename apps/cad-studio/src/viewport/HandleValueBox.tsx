import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import type { VisibleBox } from './GizmoMarks';

// Shapr3D / Plasticity-class cursor-anchored inline gizmo dimension input:
// Appears beside the active 3D handle during drag and immediately after click/release so users can type
// an exact dimension (e.g. `12.5` + Enter) without moving their eyes to the HUD; Esc cancels cleanly.

interface Props {
  label: string; value: number; unit: string;
  /** The handle's tip or cursor position and the viewport's size, px: the box sits beside it, clamped inside the viewport. */
  at: [number, number]; width: number; height: number;
  /** Visible canvas box not covered by docked panels; clamps the value box inside it when provided. */
  bounds?: VisibleBox | null;
  /** Auto-focus and select the box when opened via click/release on a handle. */
  autoFocus?: boolean;
  /** True while the pointer is actively dragging the 3D gizmo handle. */
  dragging?: boolean;
  onType(value: number): void;
}

const BOX_W = 224;
const BOX_H = 58;
const EDGE_PAD = 12;

/** Clamp floating HandleValueBox inside the visible viewport container with safe edge padding. */
export function clampHandleValueBoxPosition(
  at: readonly [number, number],
  width: number,
  height: number,
  bounds?: VisibleBox | null,
): { readonly left: number; readonly top: number } {
  const visLeft = Math.max(0, bounds?.left ?? 0);
  const visRight = Math.min(width, bounds?.right ?? width);
  const visTop = Math.max(0, bounds?.top ?? 0);
  const visBottom = Math.min(height, bounds?.bottom ?? height);
  const minLeft = visLeft + EDGE_PAD;
  const maxLeft = Math.max(minLeft, visRight - BOX_W - EDGE_PAD);
  const minTop = visTop + EDGE_PAD;
  const maxTop = Math.max(minTop, visBottom - BOX_H - EDGE_PAD);
  const fitsRight = at[0] + 18 + BOX_W <= visRight - EDGE_PAD;
  const fitsBelow = at[1] + 14 + BOX_H <= visBottom - EDGE_PAD;
  const left = Math.min(maxLeft, Math.max(minLeft, fitsRight ? at[0] + 18 : at[0] - 18 - BOX_W));
  const top = Math.min(maxTop, Math.max(minTop, fitsBelow ? at[1] + 14 : at[1] - 14 - BOX_H));
  return { left, top };
}

/** Pure helper: returns whether a keystroke starts an inline numeric entry while dragging a gizmo. */
export function isInlineNumericTriggerKey(key: string): boolean {
  return key.length === 1 && ((key >= '0' && key <= '9') || key === '-' || key === '.');
}

export function HandleValueBox({ label, value, unit, at, width, height, bounds, autoFocus = false, dragging = false, onType }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!autoFocus || dragging) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [autoFocus, dragging]);

  // Allow typing digits directly mid-drag (Plasticity / Shapr3D workflow) to focus and seed the inline box.
  useEffect(() => {
    if (!dragging) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (!isInlineNumericTriggerKey(event.key)) return;
      if (document.activeElement === inputRef.current) return;
      event.preventDefault();
      setDraft(event.key);
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dragging]);

  const rounded = Math.round(value * 1e4) / 1e4;
  const shown = draft ?? String(rounded);
  const { left, top } = clampHandleValueBoxPosition(at, width, height, bounds);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (draft.trim() !== '' && Number.isFinite(v) && v !== value) onType(v);
  };

  return (
    <div
      className="handle-value box-border absolute z-[9] flex w-[224px] flex-col gap-1 rounded-md border border-border bg-popover/95 px-2.5 py-1.5 text-popover-foreground shadow-md backdrop-blur-sm"
      style={{ left, top }}
      role="group"
      aria-label={`${label} value`}
      data-gizmo-inline-input="true"
      data-dragging={dragging ? 'true' : 'false'}
    >
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        <Input
          ref={inputRef}
          className="h-6 w-[78px] shrink-0 px-1.5 text-right font-mono text-xs"
          type="number"
          step="any"
          aria-label={label}
          data-gizmo-value-field="true"
          value={shown}
          onFocus={e => e.currentTarget.select()}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setDraft(null);
          }}
        />
        <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted-foreground">{unit}</span>
      </label>
      <span className="truncate text-[10px] leading-3 text-muted-foreground">
        {dragging ? 'Dragging · Type exact value · Enter applies' : 'Type value · Enter applies · Esc cancels'}
      </span>
    </div>
  );
}
